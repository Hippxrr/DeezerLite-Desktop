// Le frontend ne fait que du rendu : toute la logique vit dans les crates `dz-*`.
// Pas de fenêtre de console, y compris en version de développement.
#![windows_subsystem = "windows"]

#[cfg(target_os = "macos")]
mod cover_hover;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use dz_api::{Quality, Card, Collection, DeezerClient, SearchResults, TrackInfo};
use dz_core::{spawn_player, CoreEvent, PlayerCmd, PlayerHandle, RepeatMode};
use dz_os::{Media, MediaCmd};
use dz_theme::{ThemeEngine, ThemeWatcher};
use serde::Serialize;
use tauri::ipc::Channel;
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tokio::time::MissedTickBehavior;

#[derive(Debug, thiserror::Error)]
enum IpcError {
    #[error(transparent)]
    Player(#[from] dz_core::PlayerError),
    #[error(transparent)]
    Theme(#[from] dz_theme::ThemeError),
    #[error(transparent)]
    Os(#[from] dz_os::OsError),
    #[error(transparent)]
    Api(#[from] dz_api::DeezerError),
    #[error("{0}")]
    Other(String),
}

impl Serialize for IpcError {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}

/// `Media` contient des handles natifs ; on ne l'utilise que derrière ce Mutex.
struct MediaCell(Mutex<Option<Media>>);
// SAFETY: accès exclusivement via le Mutex ci-dessus ; SMTC accepte les appels depuis n'importe quel thread.
unsafe impl Send for MediaCell {}
unsafe impl Sync for MediaCell {}

struct AppState {
    api: Arc<DeezerClient>,
    player: PlayerHandle,
    theme: ThemeEngine,
    _watcher: Mutex<Option<ThemeWatcher>>,
    /// Arrêt demandé de l'envoi d'un MP3 (voir `cancel_personal_upload`).
    stop_upload: Mutex<Arc<tokio::sync::Notify>>,
}

// ---------- Commandes : fire-and-forget, retour immédiat ----------

/// `from` : page d'où la lecture part (`["album", id]`, `["playlist", id]`, `["artist", id]`), envoyée à Deezer avec
/// chaque écoute (voir `ListenContext`). `ordered` : dernière écoute reprise dans son ordre (voir `PlayerCmd::PlayQueue`).
#[tauri::command]
fn play_queue(state: State<'_, AppState>, tracks: Vec<TrackInfo>, index: usize, from: Option<(String, i64)>, ordered: Option<bool>) -> Result<(), IpcError> {
    PLAY_GEN.fetch_add(1, Ordering::SeqCst);
    let context = from.and_then(|(kind, id)| dz_api::ListenContext::from_page(&kind, id));
    Ok(state.player.send(PlayerCmd::PlayQueue { tracks, index, context, ordered: ordered.unwrap_or(false) })?)
}

/// Page d'où vient la file en cours (`["album", id]`…, comme pour `play_queue`), gardée par la page avec la dernière
/// écoute : la file reprise au lancement repart avec. Avant, sans : ses écoutes ne remontaient pas l'album ou la playlist
/// dans « Écouté récemment ».
#[tauri::command]
fn play_from(state: State<'_, AppState>) -> Option<(String, i64)> {
    let context = state.player.context()?;
    context.page().map(|(kind, id)| (kind.to_string(), id))
}

/// Numéro de la dernière demande de lecture. Flow, qui attend Deezer, ne lance plus rien si une autre lecture a été
/// demandée entre-temps (avant, sur un réseau lent, il remplaçait l'album lancé juste après).
static PLAY_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
/// Demande de lecture encore en attente de Deezer pendant laquelle une pause a été demandée (voir `launch`).
static PAUSED_PLAY: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Pause et lecture demandées par l'utilisateur (page, touches du clavier, icône, menu du Mac).
fn pause_player(player: &PlayerHandle) -> Result<(), dz_core::PlayerError> {
    PAUSED_PLAY.store(PLAY_GEN.load(Ordering::SeqCst), Ordering::SeqCst);
    player.pause()
}

fn resume_player(player: &PlayerHandle) -> Result<(), dz_core::PlayerError> {
    PAUSED_PLAY.store(0, Ordering::SeqCst);
    player.resume()
}

/// Lance la file de la demande `play`, reçue de Deezer ; en pause si l'utilisateur l'a demandée pendant l'attente. Avant, la
/// musique partait quand même.
fn launch(player: &PlayerHandle, play: u64, cmd: PlayerCmd) -> Result<(), dz_core::PlayerError> {
    player.send(cmd)?;
    if PAUSED_PLAY.load(Ordering::SeqCst) == play {
        return pause_player(player);
    }
    Ok(())
}

/// Volume principal et sortie par défaut suivis par les notifications de Windows (voir `dz_os::watch_audio`).
#[cfg(windows)]
static AUDIO_WATCHED: AtomicBool = AtomicBool::new(false);

/// Windows : nombre de fois où la fenêtre principale a été cachée par sa croix : une destruction prévue ne vise que la dernière.
static MAIN_HIDES: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Fenêtre principale réduite, au dernier événement envoyé à la page (voir `WindowEvent::Resized`).
static MAIN_MINIMIZED: AtomicBool = AtomicBool::new(false);

static UI_LOADED: AtomicBool = AtomicBool::new(false);

/// Faux au premier chargement de l'interface, vrai quand elle est recréée (réouverture depuis l'icône) :
/// dans ce cas, l'interface restaure là où l'utilisateur en était.
#[tauri::command]
fn ui_reopened() -> bool {
    UI_LOADED.swap(true, Ordering::Relaxed)
}

/// État de lecture courant : l'interface le redemande quand la fenêtre est recréée depuis l'icône.
// Asynchrone : la lecture du volume du système (`osascript` sur Mac) ne fige plus l'interface.
/// Titre en cours et volume seulement : les fenêtres de l'icône et de la pochette n'affichent que ça. Avant, elles
/// recevaient toute la file (1,4 Mo pour 3 000 titres), et la fenêtre de l'icône attendait cette réponse pour apparaître.
#[tauri::command]
async fn player_now(state: State<'_, AppState>) -> Result<serde_json::Value, IpcError> {
    Ok(serde_json::json!({ "current": state.player.current(), "volume": displayed_volume(&state) }))
}

#[tauri::command]
async fn player_snapshot(state: State<'_, AppState>) -> Result<dz_core::Snapshot, IpcError> {
    let mut snap = state.player.snapshot();
    snap.volume = displayed_volume(&state);
    Ok(snap)
}

/// Ouvre la fenêtre de l'icône sans passer par un clic sur l'icône (position par défaut : coin de l'écran).
/// Affiche la fenêtre de l'icône une fois sa page prête. Sa place est recalculée juste avant : passée sur un écran
/// à une autre échelle d'affichage, elle a pu être redimensionnée et décalée.
#[tauri::command]
fn tray_ready(window: tauri::WebviewWindow) {
    let anchor = TRAY_ANCHOR.lock().ok().and_then(|g| *g);
    place_tray_popup(window.app_handle(), &window, anchor);
    let _ = window.show();
    let _ = window.set_focus();
}

#[tauri::command]
fn close_tray(app: AppHandle) {
    hide_tray(&app); // cachée, réutilisée au prochain clic (voir `hide_tray`)
}

#[tauri::command]
fn open_main(app: AppHandle) {
    close_tray(app.clone());
    tauri::async_runtime::spawn(async move { show_main(&app) });
}

const COVER_LABEL: &str = "cover";
/// Taille et place de la fenêtre pochette, gardées pendant la session pour la réouvrir pareil. Mac : en points (les
/// pixels changent d'un écran à l'autre : Retina et écran externe), ailleurs en pixels physiques.
static COVER_SHAPE: Mutex<Option<((u32, u32), (i32, i32))>> = Mutex::new(None);
/// Fichier où elles sont gardées d'un lancement à l'autre (quelques octets, réécrit à la fermeture de la fenêtre). Mac :
/// nouveau nom pour les valeurs en points (l'ancien fichier, en pixels, aurait rouvert la fenêtre deux fois trop grande).
#[cfg(target_os = "macos")]
const COVER_SHAPE_FILE: &str = "cover-window-points.json";
#[cfg(not(target_os = "macos"))]
const COVER_SHAPE_FILE: &str = "cover-window.json";

/// Fenêtre pochette, ouverte depuis le grand lecteur : la pochette seule, redimensionnable. Fenêtre normale : elle passe
/// derrière les autres apps comme n'importe quelle fenêtre.
/// La fenêtre principale est réduite pendant ce temps.
// Asynchrone : créer une fenêtre depuis une commande synchrone fige Windows (la boucle de messages est bloquée).
#[tauri::command]
async fn open_cover_window(app: AppHandle) {
    if let Some(w) = app.get_webview_window(COVER_LABEL) {
        let _ = w.show();
        let _ = w.set_focus();
    } else {
        let mut builder = WebviewWindowBuilder::new(&app, COVER_LABEL, WebviewUrl::App("cover.html".into()))
            // Fenêtre presque toujours en arrière-plan : le premier clic agit (lecture, déplacement) au lieu de
            // seulement l'activer.
            .accept_first_mouse(true)
            .title("Deezer Lite")
            .inner_size(300.0, 300.0)
            .decorations(false)
            // Taille changée seulement par le coin de la page, toujours en carré (les bords du système la déformaient).
            .resizable(false)
            // Fond transparent : la page dessine une pochette aux coins arrondis.
            .transparent(true)
            .shadow(false)
            .visible(false); // affichée par la page elle-même quand elle est prête (pas de flash)
        // WebView2 refuse deux fenêtres qui partagent un profil avec des options différentes : on reprend celles de la fenêtre principale.
        if let Some(args) = app.config().app.windows.first().and_then(|w| w.additional_browser_args.clone()) {
            builder = builder.additional_browser_args(&args);
        }
        let shape = COVER_SHAPE.lock().ok().and_then(|g| *g);
        if shape.is_none() {
            builder = builder.center();
        }
        let Ok(win) = builder.build() else { return };
        apply_app_icon(&app);
        // macOS : une fenêtre qui n'est pas au premier plan ne reçoit pas les mouvements de la souris, et les commandes
        // de la pochette n'apparaissaient qu'après un clic. AppKit prévient l'app quand la souris entre ou sort de la
        // fenêtre, même en arrière-plan (voir `cover_hover`). Avant : la position du pointeur était relevée toutes les
        // 60 ms (16 réveils par seconde).
        #[cfg(target_os = "macos")]
        {
            let w = win.clone();
            let _ = win.run_on_main_thread(move || {
                let Ok(ns_window) = w.ns_window() else { return };
                let page = w.clone();
                cover_hover::install(ns_window, move |inside| {
                    let _ = page.emit_to(COVER_LABEL, "cover://hover", inside);
                });
            });
        }
        // Position d'abord, puis taille : la taille reste la bonne d'un écran à l'autre. Mac : en points.
        if let Some(((w, h), (x, y))) = shape {
            #[cfg(target_os = "macos")]
            {
                let visible = on_screen_points(&app, x as f64 + w as f64 / 2.0, y as f64 + h as f64 / 2.0);
                if visible {
                    let _ = win.set_position(tauri::LogicalPosition::new(x as f64, y as f64));
                }
                let _ = win.set_size(tauri::LogicalSize::new(w as f64, h as f64));
                if !visible {
                    let _ = win.center();
                }
            }
            #[cfg(not(target_os = "macos"))]
            {
                let visible = on_screen(&app, x + w as i32 / 2, y + h as i32 / 2);
                if visible {
                    let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
                }
                let _ = win.set_size(tauri::PhysicalSize::new(w, h));
                if !visible {
                    let _ = win.center();
                }
            }
        }
    }
    if let Some(main) = app.get_webview_window("main") {
        let was_fullscreen = main.is_fullscreen().unwrap_or(false);
        if was_fullscreen {
            let _ = main.set_fullscreen(false);
            FS_BUSY_UNTIL.store(now_ms() + FS_ANIMATION_MS, Ordering::Relaxed); // une autre demande pendant l'animation est ignorée
        }
        let _ = main.minimize();
        // macOS : la sortie du plein écran est animée, et une réduction demandée pendant l'animation est ignorée (la
        // fenêtre principale restait affichée derrière la pochette). Nouvel essai toutes les 100 ms, 2 s au plus.
        for _ in 0..20 {
            if !was_fullscreen || main.is_minimized().unwrap_or(true) {
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
            let _ = main.minimize();
        }
    }
}

/// Comme `on_screen`, en points (Mac : coordonnées communes à tous les écrans, quelle que soit leur densité).
#[cfg(target_os = "macos")]
fn on_screen_points(app: &AppHandle, x: f64, y: f64) -> bool {
    app.available_monitors()
        .map(|ms| {
            ms.iter().any(|m| {
                let scale = m.scale_factor();
                let p = m.position().to_logical::<f64>(scale);
                let s = m.size().to_logical::<f64>(scale);
                x >= p.x && y >= p.y && x < p.x + s.width && y < p.y + s.height
            })
        })
        .unwrap_or(true)
}

/// Le point (pixels physiques) est-il sur un des écrans branchés ? Une fenêtre rouverte à une place gardée sur un
/// écran débranché depuis s'ouvrait hors de vue.
fn on_screen(app: &AppHandle, x: i32, y: i32) -> bool {
    app.available_monitors()
        .map(|ms| {
            ms.iter().any(|m| {
                let (p, s) = (m.position(), m.size());
                x >= p.x && y >= p.y && x < p.x + s.width as i32 && y < p.y + s.height as i32
            })
        })
        .unwrap_or(true)
}

/// Fenêtre pochette redimensionnée par son coin : toujours carrée, entre 140 points et la plus petite dimension de l'écran.
#[tauri::command]
fn resize_cover(window: tauri::WebviewWindow, size: f64) {
    let max = window
        .current_monitor()
        .ok()
        .flatten()
        .map(|m| (m.size().width.min(m.size().height) as f64 / m.scale_factor()) - 40.0)
        .unwrap_or(1000.0)
        .max(140.0);
    let side = size.clamp(140.0, max);
    let _ = window.set_size(tauri::LogicalSize::new(side, side));
}

/// Affiche la fenêtre pochette une fois sa page prête.
#[tauri::command]
fn cover_ready(window: tauri::WebviewWindow) {
    let _ = window.show();
    let _ = window.set_focus();
}

/// La fenêtre est-elle en plein écran (pris ou quitté hors de l'app : bouton du système, raccourci) ?
#[tauri::command]
fn is_fullscreen(window: tauri::WebviewWindow) -> bool {
    window.is_fullscreen().unwrap_or(false)
}

/// Ferme la fenêtre pochette ; `reopen` : rouvre aussi la fenêtre principale (bouton « revenir au lecteur »).
#[tauri::command]
async fn close_cover_window(app: AppHandle, reopen: bool) {
    // Fenêtre principale ramenée d'abord, la petite fenêtre fermée ensuite : fermée en premier, elle emportait parfois
    // la commande qu'elle venait d'envoyer (c'est elle qui l'appelle), et la fenêtre principale restait réduite.
    if reopen {
        show_main(&app);
    }
    if let Some(w) = app.get_webview_window(COVER_LABEL) {
        let _ = w.close();
    }
}

/// Taille et place de la fenêtre pochette, gardées pour les prochains lancements.
fn save_cover_shape(app: &AppHandle) {
    let Some(shape) = COVER_SHAPE.lock().ok().and_then(|g| *g) else { return };
    if let Ok(bytes) = serde_json::to_vec(&shape) {
        let _ = std::fs::write(config_dir(app).join(COVER_SHAPE_FILE), bytes);
    }
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
fn queue_add(state: State<'_, AppState>, tracks: Vec<TrackInfo>, next: bool) -> Result<(), IpcError> {
    Ok(state.player.send(PlayerCmd::QueueAdd { tracks, next })?)
}

/// « Lire à partir de » : le titre en cours continue, puis `tracks` dans l'ordre (la suite de la file est remplacée), lancés
/// depuis `from` (comme pour `play_queue`).
#[tauri::command]
fn continue_with(state: State<'_, AppState>, tracks: Vec<TrackInfo>, from: Option<(String, i64)>) -> Result<(), IpcError> {
    // Nouvelle demande de lecture : un Flow encore en attente ne remplace pas la suite choisie.
    PLAY_GEN.fetch_add(1, Ordering::SeqCst);
    let context = from.and_then(|(kind, id)| dz_api::ListenContext::from_page(&kind, id));
    Ok(state.player.send(PlayerCmd::ContinueWith { tracks, context })?)
}

#[tauri::command]
fn queue_remove(state: State<'_, AppState>, index: usize, id: i64) -> Result<(), IpcError> {
    Ok(state.player.send(PlayerCmd::QueueRemove { index, id })?)
}

#[tauri::command]
fn queue_move(state: State<'_, AppState>, from: usize, to: usize, id: i64) -> Result<(), IpcError> {
    Ok(state.player.send(PlayerCmd::QueueMove { from, to, id })?)
}

#[tauri::command]
fn queue_play(state: State<'_, AppState>, index: usize, id: i64) -> Result<(), IpcError> {
    // Nouvelle demande de lecture : un Flow encore en attente ne remplace plus le titre choisi (avant, il le coupait).
    PLAY_GEN.fetch_add(1, Ordering::SeqCst);
    Ok(state.player.send(PlayerCmd::QueuePlay { index, id })?)
}

/// Fondu enchaîné en ms (0 = désactivé). Appliqué directement, sans file de messages.
#[tauri::command]
fn set_crossfade(state: State<'_, AppState>, ms: u64) -> Result<(), IpcError> {
    state.player.set_crossfade(ms);
    Ok(())
}

/// Sortie audio passée en mode mains libres (casque Bluetooth en qualité téléphone) : son nom, et les apps qui utilisent
/// le micro en ce moment selon Windows (souvent la cause : une app qui ouvre le micro bascule le casque dans ce mode).
#[derive(Serialize)]
struct HandsFree {
    device: String,
    mic_apps: Vec<String>,
}

/// `None` : sortie normale, ou aucune ouverte. Appelé toutes les quelques secondes par l'interface (fenêtre visible).
#[tauri::command]
fn hands_free(state: State<'_, AppState>) -> Option<HandsFree> {
    let info = state.player.output_info(); // « nom · 48000 Hz · 2 canaux »
    let mut parts = info.split(" · ");
    let device = parts.next().filter(|d| !d.is_empty())?.to_owned();
    let rate: u32 = parts.next()?.trim_end_matches(" Hz").parse().ok()?;
    // En mode mains libres, Windows passe la sortie Bluetooth en 8 ou 16 kHz (mono), contre 44,1 ou 48 kHz sinon.
    (rate <= 16_000).then(|| HandsFree { device, mic_apps: mic_apps() })
}

/// Apps qui utilisent le micro en ce moment, d'après le registre de Windows (celui de l'icône de micro de la barre des
/// tâches) : une app en train de l'utiliser a une heure de début, et pas encore d'heure de fin.
#[cfg(windows)]
fn mic_apps() -> Vec<String> {
    use winreg::{enums::HKEY_CURRENT_USER, RegKey};
    const STORE: &str = r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone";
    let Ok(store) = RegKey::predef(HKEY_CURRENT_USER).open_subkey(STORE) else { return Vec::new() };
    let in_use = |key: &RegKey| {
        key.get_value::<u64, _>("LastUsedTimeStart").is_ok_and(|t| t > 0) && key.get_value::<u64, _>("LastUsedTimeStop").is_ok_and(|t| t == 0)
    };
    let mut apps = Vec::new();
    for name in store.enum_keys().flatten() {
        let Ok(key) = store.open_subkey(&name) else { continue };
        if name == "NonPackaged" {
            // Apps classiques : chemin de l'exécutable, « \ » remplacés par « # » (« C:#…#Discord.exe »).
            for exe in key.enum_keys().flatten() {
                if key.open_subkey(&exe).is_ok_and(|k| in_use(&k)) {
                    let file = exe.rsplit('#').next().unwrap_or(&exe);
                    let stem = if file.to_ascii_lowercase().ends_with(".exe") { &file[..file.len() - 4] } else { file };
                    apps.push(stem.to_owned());
                }
            }
        } else if in_use(&key) {
            // Apps du Store : « Éditeur.NomDeLApp_identifiant ».
            let id = name.split('_').next().unwrap_or(&name);
            apps.push(id.rsplit('.').next().unwrap_or(id).to_owned());
        }
    }
    apps.sort();
    apps.dedup();
    apps
}

#[cfg(not(windows))]
fn mic_apps() -> Vec<String> {
    Vec::new()
}

/// Paroles d'un titre, de la première source de `sources` qui en a : celles allumées, dans l'ordre du réglage,
/// ou la seule choisie pour ce titre. Une erreur de Deezer, ou de la source choisie, reste une erreur (l'interface ne la garde pas
/// comme « pas de paroles »). LRCLIB ou Genius injoignable : on passe à la suivante ; si aucune n'en a, c'est une erreur aussi :
/// avant, une coupure à ce moment-là passait pour « pas de paroles » pendant 30 min.
#[tauri::command]
async fn lyrics(state: State<'_, AppState>, id: i64, sources: Vec<String>, query: dz_api::LyricsQuery, duration: u64) -> Result<Option<dz_api::Lyrics>, IpcError> {
    let mut unreachable = None;
    for source in &sources {
        let found = match source.as_str() {
            "deezer" => Ok(state.api.lyrics(id).await?),
            "lrclib" => state.api.lyrics_lrclib(&query, duration).await,
            "genius" => state.api.lyrics_genius(&query).await,
            _ => continue,
        };
        unreachable = match found {
            Ok(Some(l)) => return Ok(Some(l)),
            Err(e) if sources.len() == 1 => return Err(e.into()),
            // En panne ou trop sollicité (5xx, 429), réponse illisible : injoignable aussi, l'essai suivant peut réussir.
            Err(dz_api::DeezerError::Http(h))
                if h.is_connect() || h.is_timeout() || h.is_request() || h.is_decode() || h.status().is_some_and(|s| s.is_server_error() || s.as_u16() == 429) =>
            {
                Some(dz_api::DeezerError::Http(h))
            }
            _ => unreachable,
        };
    }
    unreachable.map_or(Ok(None), |e| Err(e.into()))
}

/// macOS : entrée ou sortie du plein écran en cours (animation de macOS, moins d'une seconde) jusqu'à cet instant (ms).
static FS_BUSY_UNTIL: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
/// Durée de cette animation ; aucune sur Windows.
const FS_ANIMATION_MS: u64 = if cfg!(target_os = "macos") { 1000 } else { 0 };

/// Plein écran réel de la fenêtre (sans barre de titre ni barre des tâches). `on = None` : bascule. Renvoie le nouvel état.
#[tauri::command]
fn set_fullscreen(window: tauri::WebviewWindow, on: Option<bool>) -> Result<bool, IpcError> {
    let current = window.is_fullscreen().unwrap_or(false);
    let want = on.unwrap_or(!current);
    // Déjà dans l'état voulu, ou animation de macOS en cours : rien de plus. Deux demandes mêlées (Échap et la flèche
    // du lecteur en même temps…) cassaient la fenêtre : bloquée, sans barre de titre ni les 3 boutons.
    if want == current || now_ms() < FS_BUSY_UNTIL.load(Ordering::Relaxed) {
        return Ok(current);
    }
    FS_BUSY_UNTIL.store(now_ms() + FS_ANIMATION_MS, Ordering::Relaxed);
    if let Err(e) = window.set_fullscreen(want) {
        // Refusé : pas d'animation en cours, la demande suivante passe tout de suite.
        FS_BUSY_UNTIL.store(0, Ordering::Relaxed);
        return Err(IpcError::Other(e.to_string()));
    }
    Ok(want)
}

/// Photo HEIC (iPhone) choisie comme pochette : le moteur de la fenêtre ne la lit pas, Windows la convertit en PNG sans
/// perte, réduite à la taille utile (en-tête `x-short` : petit côté en px). Octets bruts dans les deux sens (pas de JSON).
#[tauri::command]
async fn convert_heic(request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, IpcError> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
        return Err(IpcError::Other("Image attendue.".into()));
    };
    let short = request.headers().get("x-short").and_then(|v| v.to_str().ok()).and_then(|v| v.parse().ok()).unwrap_or(1200);
    let data = data.clone();
    let png = tauri::async_runtime::spawn_blocking(move || dz_os::heic_to_png(&data, short)).await.ok().flatten();
    png.map(tauri::ipc::Response::new).ok_or_else(|| IpcError::Other("Photo HEIC illisible.".into()))
}

// ---- MP3 importés (Bibliothèque › MP3), comme sur le site de Deezer.

/// Titre, artiste et album écrits dans un MP3 (début du fichier, octets bruts), pour préremplir la fenêtre d'import.
#[tauri::command]
fn mp3_tags(request: tauri::ipc::Request<'_>) -> serde_json::Value {
    let (title, artist, album) = match request.body() {
        tauri::ipc::InvokeBody::Raw(data) => dz_api::read_mp3_tags(data),
        _ => (None, None, None),
    };
    serde_json::json!({ "title": title, "artist": artist, "album": album })
}

/// Pochette rangée dans un MP3 (JPEG ou PNG), pour la fenêtre d'import. Vide : aucune.
#[tauri::command]
fn mp3_cover(request: tauri::ipc::Request<'_>) -> tauri::ipc::Response {
    let cover = match request.body() {
        tauri::ipc::InvokeBody::Raw(data) => dz_api::read_mp3_cover(data),
        _ => None,
    };
    tauri::ipc::Response::new(cover.unwrap_or_default())
}

fn header_text(request: &tauri::ipc::Request<'_>, name: &str) -> String {
    let raw = request.headers().get(name).and_then(|v| v.to_str().ok()).unwrap_or("");
    url::form_urlencoded::parse(format!("v={raw}").as_bytes()).next().map(|(_, v)| v.into_owned()).unwrap_or_default()
}

/// Envoie un MP3 sur le compte. Corps : taille de la pochette (4 octets), la pochette (JPEG, peut être absente), puis le
/// MP3. Nom et artiste (en-têtes `x-title`, `x-artist`, encodés) et pochette sont écrits dans le fichier avant l'envoi :
/// Deezer les reprend, et ils apparaissent partout. Renvoie l'identifiant du nouveau titre.
/// La progression (0 à 100) est envoyée à la fenêtre par « upload://progress » ; `cancel_personal_upload` arrête l'envoi.
#[tauri::command]
async fn personal_upload(app: AppHandle, state: State<'_, AppState>, request: tauri::ipc::Request<'_>) -> Result<i64, IpcError> {
    // Un nouveau par envoi : un arrêt cliqué trop tard, une fois l'envoi d'avant fini, ne coupe pas celui-ci.
    let stop = Arc::new(tokio::sync::Notify::new());
    *state.stop_upload.lock().unwrap_or_else(|e| e.into_inner()) = stop.clone();
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
        return Err(IpcError::Other("Fichier attendu.".into()));
    };
    let bad = || IpcError::Other("Fichier illisible.".into());
    let len = u32::from_be_bytes(data.get(..4).ok_or_else(bad)?.try_into().map_err(|_| bad())?) as usize;
    let cover = data.get(4..4 + len).ok_or_else(bad)?;
    let mp3 = data.get(4 + len..).ok_or_else(bad)?;
    // Sans autre choix, la pochette du fichier reste (lue avant la coupe, qui retire l'étiquette). Avant, elle était effacée.
    let own = if cover.is_empty() { dz_api::read_mp3_cover(mp3) } else { None };
    let cover = own.as_deref().unwrap_or(cover);
    // Le choix du fichier peut laisser passer autre chose (sur Mac, il ignore le type demandé) : envoyé sous le nom
    // « .mp3 », un M4A ou un WAV donnait un titre cassé chez Deezer.
    if !dz_api::is_mp3(mp3) {
        return Err(IpcError::Other("Ce fichier n'est pas un MP3.".into()));
    }
    let title = header_text(&request, "x-title");
    let artist = header_text(&request, "x-artist");
    if title.trim().is_empty() {
        return Err(IpcError::Other("Donne un nom au MP3.".into()));
    }
    // Partie choisie (en-têtes `x-start` / `x-end`, en ms) : coupée entre deux trames entières avant l'envoi.
    let start: u64 = header_text(&request, "x-start").parse().unwrap_or(0);
    let end: Option<u64> = header_text(&request, "x-end").parse().ok();
    let cut;
    let audio = if start > 0 || end.is_some() {
        cut = dz_api::cut_mp3(mp3, start, end).ok_or_else(|| IpcError::Other("Rien à garder dans la partie choisie.".into()))?;
        &cut[..]
    } else {
        mp3
    };
    // Album facultatif : « MP3 » sinon (Deezer refuse ensuite toute modification sans album).
    let album = header_text(&request, "x-album");
    let album = if album.trim().is_empty() { "MP3" } else { album.trim() };
    let tagged = dz_api::tag_mp3(audio, title.trim(), artist.trim(), album, (!cover.is_empty()).then_some(cover));
    let file = header_text(&request, "x-file");
    let last = AtomicU64::new(0);
    let progress = move |sent: u64, total: u64| {
        let now = sent * 100 / total.max(1);
        if last.swap(now, Ordering::Relaxed) != now {
            let _ = app.emit("upload://progress", now);
        }
    };
    let results = tokio::select! {
        // Un arrêt demandé pendant la préparation du fichier est lu en premier : rien ne part.
        biased;
        () = stop.notified() => return Err(IpcError::Other("Envoi arrêté.".into())),
        r = state.api.upload_personal_song(&file, tagged, progress) => r?,
    };
    // Réponse du serveur : le numéro de l'envoi (le titre a le même, en négatif).
    let id = match &results {
        serde_json::Value::String(s) => s.trim().parse::<i64>().ok(),
        serde_json::Value::Number(n) => n.as_i64(),
        _ => None,
    };
    Ok(id.map_or(0, |n| -n.abs()))
}

/// Arrête l'envoi du MP3 en cours (`personal_upload` échoue alors avec « Envoi arrêté. »).
#[tauri::command]
fn cancel_personal_upload(state: State<'_, AppState>) {
    state.stop_upload.lock().unwrap_or_else(|e| e.into_inner()).notify_one();
}

/// Change le nom, l'artiste et l'album d'un MP3 importé.
#[tauri::command]
async fn personal_update(state: State<'_, AppState>, id: i64, title: String, artist: String, album: String) -> Result<(), IpcError> {
    Ok(state.api.update_personal_song(id, title.trim(), artist.trim(), album.trim()).await?)
}

/// Supprime un MP3 importé du compte, et d'abord des titres aimés et des playlists où il est.
#[tauri::command]
async fn personal_delete(state: State<'_, AppState>, id: i64) -> Result<bool, IpcError> {
    Ok(state.api.delete_personal_song_everywhere(id).await?)
}

/// Envoie une pochette (JPEG) à Deezer pour une playlist. `playlist_id = 0` : la playlist « Titres aimés » du compte.
#[tauri::command]
async fn playlist_upload_cover(state: State<'_, AppState>, request: tauri::ipc::Request<'_>) -> Result<(), IpcError> {
    // Image envoyée telle quelle (octets bruts), numéro de la playlist dans l'en-tête `x-playlist`.
    let tauri::ipc::InvokeBody::Raw(jpeg) = request.body() else {
        return Err(IpcError::Other("Image attendue.".into()));
    };
    let jpeg = jpeg.clone();
    let playlist_id: u64 = header_text(&request, "x-playlist").trim().parse().unwrap_or(0);
    let id = if playlist_id == 0 {
        let s = match state.api.session().await {
            Some(s) => s,
            None => state.api.init_session().await?,
        };
        if s.loved_playlist_id == 0 {
            return Err(IpcError::Other("Deezer n'a pas indiqué l'identifiant de tes Titres aimés.".into()));
        }
        s.loved_playlist_id
    } else {
        playlist_id
    };
    let result = state.api.playlist_set_picture(id, jpeg).await;
    if let Err(e) = &result {
        log_error_line(&format!("pochette envoyée à Deezer (playlist {id}) : {e}"));
    }
    Ok(result?)
}

/// Remet la pochette d'origine (celle de Deezer) d'une de tes playlists, sur ton compte.
#[tauri::command]
async fn playlist_reset_cover(state: State<'_, AppState>, playlist_id: u64) -> Result<(), IpcError> {
    let result = state.api.playlist_reset_picture(playlist_id).await;
    if let Err(e) = &result {
        log_error_line(&format!("pochette d'origine sur Deezer (playlist {playlist_id}) : {e}"));
    }
    Ok(result?)
}

#[tauri::command]
async fn playlist_remove(state: State<'_, AppState>, playlist_id: u64, track_ids: Vec<i64>) -> Result<(), IpcError> {
    Ok(state.api.playlist_remove(playlist_id, &track_ids).await?)
}

#[tauri::command]
async fn playlist_delete(state: State<'_, AppState>, id: u64) -> Result<(), IpcError> {
    Ok(state.api.playlist_delete(id).await?)
}

#[tauri::command]
async fn playlist_add(state: State<'_, AppState>, playlist_id: u64, track_ids: Vec<i64>) -> Result<usize, IpcError> {
    Ok(state.api.playlist_add(playlist_id, &track_ids).await?)
}

/// Enregistre l'ordre des titres d'une playlist (`track_ids` : toute la playlist, dans le nouvel ordre).
#[tauri::command]
async fn playlist_reorder(state: State<'_, AppState>, playlist_id: u64, track_ids: Vec<i64>) -> Result<(), IpcError> {
    Ok(state.api.playlist_reorder(playlist_id, &track_ids).await?)
}

/// Crédits du titre selon Deezer (artistes, composition, paroles, production…).
#[tauri::command]
async fn credits(state: State<'_, AppState>, id: i64, album_id: u64) -> Result<dz_api::Credits, IpcError> {
    Ok(state.api.credits(id, album_id).await?)
}

#[tauri::command]
async fn playlist_create(state: State<'_, AppState>, title: String, track_ids: Vec<i64>, public: Option<bool>) -> Result<u64, IpcError> {
    let title = title.trim();
    if title.is_empty() {
        return Err(IpcError::Other("le nom de la playlist est vide".into()));
    }
    // Privée sauf choix contraire (comme avant).
    Ok(state.api.playlist_create(title, public.unwrap_or(false), &track_ids).await?)
}

/// Renomme une de ses playlists chez Deezer (description et visibilité gardées).
#[tauri::command]
async fn playlist_rename(state: State<'_, AppState>, playlist_id: u64, title: String) -> Result<(), IpcError> {
    Ok(state.api.playlist_rename(playlist_id, &title).await?)
}

/// Rend une de ses playlists publique ou privée (titre et description gardés).
#[tauri::command]
async fn playlist_set_public(state: State<'_, AppState>, playlist_id: u64, public: bool) -> Result<(), IpcError> {
    Ok(state.api.playlist_set_public(playlist_id, public).await?)
}

macro_rules! simple_cmd {
    ($name:ident, $cmd:expr) => {
        #[tauri::command]
        fn $name(state: State<'_, AppState>) -> Result<(), IpcError> {
            Ok(state.player.send($cmd)?)
        }
    };
}
simple_cmd!(next, PlayerCmd::Next);
simple_cmd!(prev, PlayerCmd::Prev);
/// Croix du lecteur : un Flow encore en attente ne relance plus la musique après (avant, elle repartait toute seule).
#[tauri::command]
fn close_track(state: State<'_, AppState>) -> Result<(), IpcError> {
    PLAY_GEN.fetch_add(1, Ordering::SeqCst);
    Ok(state.player.send(PlayerCmd::Close)?)
}

#[tauri::command]
fn pause(state: State<'_, AppState>) -> Result<(), IpcError> {
    Ok(pause_player(&state.player)?)
}

#[tauri::command]
fn resume(state: State<'_, AppState>) -> Result<(), IpcError> {
    Ok(resume_player(&state.player)?)
}
#[tauri::command]
fn seek(state: State<'_, AppState>, ms: u64) -> Result<(), IpcError> {
    Ok(state.player.send(PlayerCmd::Seek { ms })?)
}

// ---- Volume : propre à l'application (défaut) ou lié au volume principal du système (Windows / macOS).
static VOLUME_LINKED: AtomicBool = AtomicBool::new(false);
/// Volume interne du lecteur (bits f32) mis de côté pendant que le volume système est utilisé.
static APP_VOLUME_BACKUP: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
/// Numéro de la tâche de suivi du volume système en cours (une nouvelle valeur arrête l'ancienne).
static VOLUME_WATCH_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
static SYSTEM_VOLUME_WRITER: std::sync::OnceLock<std::sync::mpsc::Sender<f32>> = std::sync::OnceLock::new();
/// Mac : volume du système impossible à régler sur la sortie actuelle (HDMI, certains DAC USB) : le volume interne du lecteur
/// prend le relais, à la dernière valeur du curseur (`LAST_SLIDER`). Sinon il reste au maximum.
static NO_SYSTEM_VOLUME: AtomicBool = AtomicBool::new(false);
static LAST_SLIDER: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0x3f80_0000); // 1.0

/// Volume interne en mode « volume du système » : au maximum, sauf sortie sans volume réglable.
fn linked_internal_volume(player: &PlayerHandle) {
    player.set_volume(if NO_SYSTEM_VOLUME.load(Ordering::Relaxed) { f32::from_bits(LAST_SLIDER.load(Ordering::Relaxed)) } else { 1.0 });
}

/// Envoie un réglage au volume système : un thread dédié applique toujours la dernière valeur reçue (au plus ~25 fois par seconde),
/// ce qui évite d'enchaîner des centaines d'appels pendant qu'on fait glisser le curseur.
fn send_system_volume(v: f32, player: &PlayerHandle) {
    let tx = SYSTEM_VOLUME_WRITER.get_or_init(|| {
        let (tx, rx) = std::sync::mpsc::channel::<f32>();
        let player = player.clone();
        let _ = std::thread::Builder::new().name("dz-sysvol".into()).spawn(move || {
            while let Ok(first) = rx.recv() {
                let latest = rx.try_iter().last().unwrap_or(first);
                let ok = dz_os::set_system_volume(latest);
                // Mac, refusé (sortie sans volume réglable) : le volume interne prend le relais ; accepté : il revient au maximum.
                if cfg!(target_os = "macos") {
                    NO_SYSTEM_VOLUME.store(!ok, Ordering::Relaxed);
                    if VOLUME_LINKED.load(Ordering::Relaxed) {
                        linked_internal_volume(&player);
                    }
                }
                std::thread::sleep(Duration::from_millis(40));
            }
        });
        tx
    });
    let _ = tx.send(v);
}

#[tauri::command]
fn set_volume(app: AppHandle, state: State<'_, AppState>, volume: f32) -> Result<(), IpcError> {
    let volume = volume.clamp(0.0, 1.0);
    if VOLUME_LINKED.load(Ordering::Relaxed) {
        LAST_SLIDER.store(volume.to_bits(), Ordering::Relaxed);
        send_system_volume(volume, &state.player); // seul le volume du système agit (sauf sortie sans volume réglable)
    } else {
        state.player.set_volume(volume);
    }
    // Les autres fenêtres (fenêtre principale / mini-lecteur) suivent tout de suite ; celle qui bouge le curseur ignore son propre écho.
    let _ = app.emit("player://volume", volume);
    Ok(())
}

/// Volume affiché par les curseurs : celui du système en mode « lié », sinon celui du lecteur.
fn displayed_volume(state: &AppState) -> f32 {
    if VOLUME_LINKED.load(Ordering::Relaxed) {
        if let Some(v) = dz_os::system_volume() {
            return v;
        }
    }
    f32::from_bits(state.player.shared.volume.load(Ordering::Relaxed))
}

/// Barre de progression en cours de glissement dans une fenêtre : les autres affichent la position visée en direct.
/// Le son ne bouge qu'au relâchement (`seek`) ; `ms = None` = glissement abandonné.
#[tauri::command]
fn seek_preview(app: AppHandle, webview: tauri::Webview, ms: Option<u64>) {
    let _ = app.emit("player://seek-preview", serde_json::json!({ "ms": ms, "src": webview.label() }));
}

/// Choisit le mode du volume : `system = true` lie les curseurs au volume principal du système (Windows / macOS).
/// Renvoie le volume à afficher. Impossible (volume système illisible) : le mode reste « application » et une erreur est renvoyée.
// Asynchrone : même raison que `player_snapshot`.
#[tauri::command]
async fn set_volume_mode(app: AppHandle, state: State<'_, AppState>, system: bool) -> Result<f32, IpcError> {
    if system == VOLUME_LINKED.load(Ordering::Relaxed) {
        return Ok(displayed_volume(&state));
    }
    if system {
        let current = dz_os::system_volume();
        // Mac démarré sur une sortie sans volume réglable (HDMI, certains DAC USB) : le mode est quand même activé, le
        // volume interne prend le relais jusqu'à une sortie réglable. Avant, l'app restait en volume interne toute la
        // session, même après être passée aux haut-parleurs ou aux AirPods.
        #[cfg(target_os = "macos")]
        let fallback = current.is_none() && dz_os::has_output_device();
        #[cfg(not(target_os = "macos"))]
        let fallback = false;
        let sys = match current {
            Some(v) => v,
            None if fallback => f32::from_bits(state.player.shared.volume.load(Ordering::Relaxed)),
            None => return Err(IpcError::Other("Le volume du système n'est pas accessible sur cet appareil.".into())),
        };
        NO_SYSTEM_VOLUME.store(fallback, Ordering::Relaxed);
        LAST_SLIDER.store(sys.to_bits(), Ordering::Relaxed); // repris par une sortie sans volume réglable
        APP_VOLUME_BACKUP.store(state.player.shared.volume.load(Ordering::Relaxed), Ordering::Relaxed);
        linked_internal_volume(&state.player); // au maximum, ou le volume interne sur une sortie sans volume réglable
        VOLUME_LINKED.store(true, Ordering::Relaxed);
        // Suivi : si le volume du système change (touches du clavier, mélangeur Windows…), les curseurs suivent. Le
        // système prévient l'app (Windows : `dz_os::watch_audio`, Mac : `dz_os::watch_system_volume`) : rien à relever. Avant, un
        // relevé régulier fenêtre ouverte, et le curseur ne suivait qu'avec ce retard.
        let gen = VOLUME_WATCH_GEN.fetch_add(1, Ordering::Relaxed) + 1;
        #[cfg(windows)]
        if AUDIO_WATCHED.load(Ordering::Relaxed) {
            let v = displayed_volume(&state);
            let _ = app.emit("player://volume", v);
            return Ok(v);
        }
        let handle = app.clone();
        // Mac : macOS prévient l'app à chaque changement de volume (ou de sortie) : aucun relevé régulier.
        #[cfg(target_os = "macos")]
        {
            let notify = app.clone();
            let player = state.player.clone();
            let last = Mutex::new(None::<f32>);
            let native = dz_os::watch_system_volume(move || {
                if !VOLUME_LINKED.load(Ordering::Relaxed) {
                    return;
                }
                // Autre sortie : avec ou sans volume réglable, le volume interne suit (voir `NO_SYSTEM_VOLUME`).
                let v = dz_os::system_volume();
                NO_SYSTEM_VOLUME.store(v.is_none(), Ordering::Relaxed);
                // Volume réglé ailleurs (touches, Centre de contrôle) : c'est lui que reprendra une sortie sans volume réglable.
                // Avant, elle repartait de la dernière valeur touchée dans l'app (ou de 100 %), curseur resté sur l'ancienne.
                if let Some(v) = v {
                    LAST_SLIDER.store(v.to_bits(), Ordering::Relaxed);
                }
                linked_internal_volume(&player);
                if notify.webview_windows().is_empty() {
                    return;
                }
                // Sortie sans volume réglable : les curseurs montrent le volume interne qui prend le relais.
                let v = v.unwrap_or_else(|| f32::from_bits(LAST_SLIDER.load(Ordering::Relaxed)));
                let Ok(mut last) = last.lock() else { return };
                if last.map_or(true, |l: f32| (l - v).abs() > 0.005) {
                    *last = Some(v);
                    let _ = notify.emit("player://volume", v);
                }
            });
            if native {
                let _ = (gen, handle);
                let v = displayed_volume(&state);
                let _ = app.emit("player://volume", v);
                return Ok(v);
            }
        }
        tauri::async_runtime::spawn(async move {
            let mut last: Option<f32> = None;
            while VOLUME_LINKED.load(Ordering::Relaxed) && VOLUME_WATCH_GEN.load(Ordering::Relaxed) == gen {
                // Aucune fenêtre visible (app dans la zone de notification, ou fenêtres réduites ou cachées) : aucun
                // curseur à mettre à jour, on ne lit pas le volume et on se réveille bien moins souvent. La valeur est
                // relue au retour.
                let idle = handle
                    .webview_windows()
                    .values()
                    .all(|w| w.is_minimized().unwrap_or(false) || !w.is_visible().unwrap_or(true));
                if idle {
                    last = None;
                    tokio::time::sleep(Duration::from_secs(5)).await;
                    continue;
                }
                // Mac : chaque lecture peut lancer un processus (`osascript`) ; toutes les 3 s suffisent.
                tokio::time::sleep(Duration::from_millis(if cfg!(target_os = "macos") { 3000 } else { 900 })).await;
                let Ok(Some(v)) = tauri::async_runtime::spawn_blocking(dz_os::system_volume).await else { continue };
                if last.map_or(true, |l| (l - v).abs() > 0.005) {
                    last = Some(v);
                    let _ = handle.emit("player://volume", v);
                }
            }
        });
    } else {
        VOLUME_LINKED.store(false, Ordering::Relaxed);
        VOLUME_WATCH_GEN.fetch_add(1, Ordering::Relaxed); // arrête le suivi
        state.player.set_volume(f32::from_bits(APP_VOLUME_BACKUP.load(Ordering::Relaxed)).clamp(0.0, 1.0));
    }
    let v = displayed_volume(&state);
    let _ = app.emit("player://volume", v);
    Ok(v)
}

/// Périphériques de sortie audio : {devices: [...], default: nom | null}.
#[tauri::command]
async fn list_output_devices() -> Result<serde_json::Value, IpcError> {
    let (devices, default) = tauri::async_runtime::spawn_blocking(dz_audio::list_output_devices)
        .await
        .map_err(|e| IpcError::Other(e.to_string()))?;
    Ok(serde_json::json!({ "devices": devices, "default": default }))
}

/// Choisit le périphérique de sortie (`null` = celui du système). Le titre en cours continue sur le nouveau périphérique.
#[tauri::command]
fn set_output_device(state: State<'_, AppState>, name: Option<String>) -> Result<(), IpcError> {
    let name = name.filter(|n| !n.trim().is_empty());
    Ok(state.player.send(PlayerCmd::OutputDevice(name))?)
}

/// Égaliseur 5 bandes (60 Hz, 230 Hz, 910 Hz, 3,6 kHz, 14 kHz) : gains en dB (-12 à +12).
#[tauri::command]
fn set_eq(state: State<'_, AppState>, bands: Vec<f32>) -> Result<(), IpcError> {
    state.player.set_eq_bands(&bands);
    Ok(())
}

#[tauri::command]
fn set_boost(state: State<'_, AppState>, db: f32) -> Result<(), IpcError> {
    state.player.set_boost_db(db);
    Ok(())
}

#[tauri::command]
fn set_shuffle(state: State<'_, AppState>, enabled: bool) -> Result<(), IpcError> {
    Ok(state.player.send(PlayerCmd::Shuffle(enabled))?)
}

#[tauri::command]
fn set_repeat(state: State<'_, AppState>, mode: RepeatMode) -> Result<(), IpcError> {
    Ok(state.player.send(PlayerCmd::Repeat(mode))?)
}

#[tauri::command]
fn set_quality(state: State<'_, AppState>, quality: Quality) -> Result<(), IpcError> {
    Ok(state.player.send(PlayerCmd::Quality(quality))?)
}

#[tauri::command]
async fn search(state: State<'_, AppState>, query: String) -> Result<SearchResults, IpcError> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(SearchResults::default());
    }
    Ok(state.api.search_all(q).await?)
}

#[tauri::command]
async fn light_card(state: State<'_, AppState>, kind: String, id: u64) -> Result<Card, IpcError> {
    Ok(state.api.card(&kind, id).await?)
}

#[tauri::command]
async fn home_sections(state: State<'_, AppState>) -> Result<Vec<dz_api::Section>, IpcError> {
    let mut sections = state.api.home_sections().await?;
    // Playlist « Coups de cœur » proposée par Deezer (« Écouté récemment »…) : c'est la carte Titres aimés (même page,
    // même pochette, même épingle). Ouverte comme une playlist ordinaire, elle s'affichait vide.
    let loved = state.api.session().await.map_or(0, |s| s.loved_playlist_id);
    if loved != 0 {
        for c in sections.iter_mut().flat_map(|s| s.items.iter_mut()).filter(|c| c.kind == "playlist" && c.id == loved) {
            c.kind = "loved";
            c.id = 0;
        }
    }
    Ok(sections)
}

#[tauri::command]
async fn page_view(state: State<'_, AppState>, path: String) -> Result<dz_api::PageView, IpcError> {
    Ok(state.api.page_view(&path).await?)
}

#[tauri::command]
async fn open_mix(state: State<'_, AppState>, key: String) -> Result<Collection, IpcError> {
    Ok(state.api.mix(&key).await?)
}

#[tauri::command]
async fn user_playlists(state: State<'_, AppState>) -> Result<Vec<Card>, IpcError> {
    Ok(state.api.user_playlists().await?)
}

#[tauri::command]
async fn user_albums(state: State<'_, AppState>) -> Result<Vec<Card>, IpcError> {
    Ok(state.api.user_albums().await?)
}

#[tauri::command]
async fn user_artists(state: State<'_, AppState>) -> Result<Vec<Card>, IpcError> {
    Ok(state.api.user_artists().await?)
}

/// Page d'un podcast, avec `nb` épisodes à partir de `start` (un épisode est un titre, voir `dz_api::EPISODE_BASE`).
#[tauri::command]
async fn podcast(state: State<'_, AppState>, id: u64, start: u32, nb: u32) -> Result<dz_api::Podcast, IpcError> {
    Ok(state.api.podcast(id, start, nb).await?)
}

/// Podcasts suivis par le compte.
#[tauri::command]
async fn user_podcasts(state: State<'_, AppState>) -> Result<Vec<Card>, IpcError> {
    Ok(state.api.user_podcasts().await?)
}

/// Derniers épisodes des podcasts suivis (Bibliothèque › Podcasts).
#[tauri::command]
async fn latest_episodes(state: State<'_, AppState>) -> Result<Vec<TrackInfo>, IpcError> {
    Ok(state.api.latest_episodes().await?)
}

/// Fiches d'épisodes (Bibliothèque › Podcasts › En cours), dans l'ordre demandé.
#[tauri::command]
async fn episodes_info(state: State<'_, AppState>, ids: Vec<i64>) -> Result<Vec<TrackInfo>, IpcError> {
    Ok(state.api.tracks_info(&ids).await?)
}

/// Option Podcasts : éteinte, aucun podcast n'est demandé à Deezer (accueil, genres, recherche).
#[tauri::command]
fn set_podcasts(state: State<'_, AppState>, on: bool) {
    state.api.set_podcasts(on);
}

/// Rangée « Écouté récemment » masquée dans Réglages : l'historique des écoutes n'est pas demandé avec l'accueil.
#[tauri::command]
fn set_recent(state: State<'_, AppState>, on: bool) {
    state.api.set_recent(on);
}

/// Suit (ou ne suit plus) un podcast.
#[tauri::command]
async fn set_podcast_favorite(state: State<'_, AppState>, id: u64, on: bool) -> Result<(), IpcError> {
    Ok(state.api.set_podcast_favorite(id, on).await?)
}

/// Épisodes à reprendre là où ils en étaient (`[id, ms]`), à leur départ (voir `PlayerCmd::ResumeAt`).
#[tauri::command]
fn resume_at(state: State<'_, AppState>, positions: Vec<(i64, u64)>) -> Result<(), IpcError> {
    Ok(state.player.send(PlayerCmd::ResumeAt { positions })?)
}

/// Positions des épisodes partagées par le compte Deezer (voir `DeezerClient::sync_episodes`).
#[tauri::command]
async fn sync_episodes(state: State<'_, AppState>, user: u64, marks: Vec<dz_api::EpisodeMark>) -> Result<Vec<dz_api::EpisodeMark>, IpcError> {
    Ok(state.api.sync_episodes(user, &marks).await?)
}

/// Dates de sortie (« AAAA-MM-JJ ») pour des titres dont la liste ne les contient pas ; l'interface les ajoute après coup.
#[tauri::command]
async fn track_dates(state: State<'_, AppState>, ids: Vec<i64>) -> Result<std::collections::HashMap<i64, String>, IpcError> {
    Ok(state.api.track_dates(&ids).await?)
}

#[tauri::command]
async fn loved_ids(state: State<'_, AppState>) -> Result<Vec<i64>, IpcError> {
    Ok(state.api.loved_ids().await?)
}

#[tauri::command]
async fn loved_tracks(state: State<'_, AppState>) -> Result<Vec<TrackInfo>, IpcError> {
    Ok(state.api.loved_tracks().await?)
}

#[tauri::command]
async fn flow(state: State<'_, AppState>) -> Result<Vec<TrackInfo>, IpcError> {
    Ok(state.api.flow().await?)
}

/// Lance le Flow en continu : 12 titres tout de suite, puis la suite est demandée automatiquement avant la fin.
/// Lance le mix inspiré d'un titre (« Mixes inspirés par » de l'accueil).
#[tauri::command]
async fn play_track_mix(state: State<'_, AppState>, id: i64) -> Result<(), IpcError> {
    let play = PLAY_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    let tracks = state.api.track_mix(id).await?;
    if tracks.is_empty() {
        return Err(IpcError::Other("Deezer n'a pas de mix pour ce titre".into()));
    }
    // Autre lecture demandée pendant l'attente (réseau lent) : elle garde la main, comme pour Flow.
    if PLAY_GEN.load(Ordering::SeqCst) != play {
        return Ok(());
    }
    let context = dz_api::ListenContext::from_page("trackmix", id);
    Ok(launch(&state.player, play, PlayerCmd::PlayQueue { tracks, index: 0, context, ordered: false })?)
}

/// Titre lancé depuis la recherche : son mix (titres du même style) ajouté à la suite, comme l'app Deezer. Appelé une
/// fois le titre lancé ; rien n'est ajouté si une autre lecture a été demandée pendant l'attente de Deezer.
#[tauri::command]
async fn follow_with_mix(state: State<'_, AppState>, id: i64) -> Result<(), IpcError> {
    let play = PLAY_GEN.load(Ordering::SeqCst);
    let rest: Vec<TrackInfo> = state.api.track_mix(id).await?.into_iter().filter(|t| t.id != id).collect();
    if rest.is_empty() || PLAY_GEN.load(Ordering::SeqCst) != play {
        return Ok(());
    }
    Ok(state.player.send(PlayerCmd::QueueAdd { tracks: rest, next: false })?)
}

#[tauri::command]
async fn play_flow(state: State<'_, AppState>) -> Result<(), IpcError> {
    let play = PLAY_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    let tracks = state.api.flow().await?;
    if PLAY_GEN.load(Ordering::SeqCst) != play {
        return Ok(());
    }
    // Le Flow de ce compte (session forcément ouverte : Flow vient d'arriver).
    let user = state.api.session().await.map_or(0, |s| s.user_id);
    let context = dz_api::ListenContext::from_page("flow", user as i64);
    Ok(launch(&state.player, play, PlayerCmd::PlayFlow { tracks, context })?)
}

/// Artiste refusé : la suite du Flow est redemandée, le titre en cours continue.
#[tauri::command]
async fn renew_flow(state: State<'_, AppState>) -> Result<(), IpcError> {
    let tracks = state.api.flow().await?;
    Ok(state.player.send(PlayerCmd::FlowRenew { tracks })?)
}

/// Styles de la page « Personnaliser Flow » ; `all` : toute la liste proposée (« Tout voir »).
#[tauri::command]
async fn flow_styles(state: State<'_, AppState>, all: bool) -> Result<dz_api::FlowStyles, IpcError> {
    Ok(state.api.flow_styles(all).await?)
}

/// Enregistre tous les styles inclus : numéro, activé, touché par l'utilisateur. `None` : retour aux styles de Deezer.
#[tauri::command]
async fn set_flow_styles(state: State<'_, AppState>, styles: Option<Vec<(String, bool, bool)>>) -> Result<(), IpcError> {
    match styles {
        Some(styles) => state.api.set_flow_styles(styles).await?,
        None => state.api.reset_flow_styles().await?,
    }
    Ok(())
}

/// Styles d'un titre reçu du Flow (vide : pas du Flow, ou inconnus).
#[tauri::command]
fn flow_styles_of(state: State<'_, AppState>, id: i64) -> Vec<String> {
    state.api.flow_styles_of(id)
}

/// Musique faite par IA écartée de Flow et des mix : réglage du compte Deezer. `on` absent : seulement lu.
#[tauri::command]
async fn ai_filter(state: State<'_, AppState>, on: Option<bool>) -> Result<bool, IpcError> {
    Ok(match on {
        Some(on) => state.api.set_ai_filter(on).await?,
        None => state.api.ai_filter().await?,
    })
}

/// Le réseau est revenu : la musique qui l'attendait repart tout de suite.
#[tauri::command]
fn network_back(state: State<'_, AppState>) -> Result<(), IpcError> {
    Ok(state.player.send(PlayerCmd::NetworkBack)?)
}

/// « Je n'aime pas » : Deezer ne recommande plus ce titre, ou cet artiste (`artist`) ; ou de nouveau (`banned` faux).
#[tauri::command]
async fn ban(state: State<'_, AppState>, id: i64, artist: bool, banned: bool) -> Result<(), IpcError> {
    if artist { state.api.ban_artist(id, banned).await? } else { state.api.ban_track(id, banned).await? }
    Ok(())
}

/// Titres et artistes refusés, ici ou dans l'app officielle.
#[tauri::command]
async fn refused(state: State<'_, AppState>) -> Result<dz_api::RefusedList, IpcError> {
    Ok(state.api.refused().await?)
}

#[tauri::command]
async fn open_collection(state: State<'_, AppState>, kind: String, id: u64) -> Result<Collection, IpcError> {
    // La playlist « Coups de cœur » ouverte par son numéro (recherche, épingle d'avant…) : la page Titres aimés.
    let loved = state.api.session().await.map_or(0, |s| s.loved_playlist_id);
    let (kind, id) = if kind == "playlist" && id != 0 && id == loved { ("loved".to_owned(), 0) } else { (kind, id) };
    let result = state.api.collection(&kind, id).await;
    for n in dz_api::drain_notes() {
        log_error_line(&n); // visibles dans Réglages > Infos
    }
    Ok(result?)
}

/// Album ou artiste ajouté aux favoris (cœur de sa page) ou retiré.
#[tauri::command]
async fn set_favorite(state: State<'_, AppState>, kind: String, id: u64, on: bool) -> Result<(), IpcError> {
    state.api.set_favorite(&kind, id, on).await?;
    Ok(())
}

#[tauri::command]
async fn set_liked(state: State<'_, AppState>, id: i64, liked: bool) -> Result<(), IpcError> {
    if liked {
        state.api.like_track(id).await?;
    } else {
        state.api.unlike_track(id).await?;
    }
    Ok(())
}

#[tauri::command]
fn load_theme(state: State<'_, AppState>) -> Result<String, IpcError> {
    Ok(state.theme.load()?)
}

#[derive(Serialize)]
struct SessionInfo {
    user_id: u64,
    hq: bool,
    lossless: bool,
    /// Nom et photo du profil ouvert (compte solo, ou profil choisi d'un compte Famille).
    name: String,
    picture: Option<String>,
    /// Offre écrite par Deezer (« Deezer Famille »…) et, pour un compte rattaché à une famille, le prénom du titulaire.
    offer: Option<String>,
    family_owner: Option<String>,
    /// Playlist des titres aimés sur Deezer (0 : inconnue), pour copier son lien.
    loved_playlist_id: u64,
}

impl From<dz_api::Session> for SessionInfo {
    fn from(s: dz_api::Session) -> Self {
        Self {
            user_id: s.user_id,
            hq: s.hq,
            lossless: s.lossless,
            name: s.name,
            picture: s.picture,
            offer: s.offer,
            family_owner: s.family_owner,
            loved_playlist_id: s.loved_playlist_id,
        }
    }
}

/// Compte Famille : profil à rouvrir à la connexion (celui choisi la dernière fois ; `null` : le titulaire).
/// À appeler avant `auto_login` / la connexion.
#[tauri::command]
fn set_profile(state: State<'_, AppState>, id: Option<u64>) {
    state.api.set_profile(id);
}

/// Profils que l'on peut ouvrir ; compte solo : le compte seul.
#[tauri::command]
async fn profiles(state: State<'_, AppState>) -> Result<Vec<dz_api::Profile>, IpcError> {
    Ok(state.api.profiles().await?)
}

/// Ouvre un profil du compte Famille. Refusé : le profil d'avant reste ouvert et l'erreur l'explique.
#[tauri::command]
async fn switch_profile(state: State<'_, AppState>, id: u64) -> Result<SessionInfo, IpcError> {
    // Écoutes du profil qui s'en va : l'écoute en cours se termine là (la suite du titre ne compte pour personne) et ce qui
    // attend part tant que sa session est ouverte (3 s au plus ; aucune attente s'il n'y a rien). Avant, elles attendaient
    // que ce profil soit rouvert.
    let ended = Arc::new(tokio::sync::Notify::new());
    if state.player.send(PlayerCmd::EndListen(ended.clone())).is_ok() {
        let _ = tokio::time::timeout(Duration::from_secs(3), ended.notified()).await;
    }
    Ok(state.api.switch_profile(id).await?.into())
}

/// Identifiant enregistré repris par `arm_saved_login` : `auto_login` ne le repose pas (le reposer oublie le cookie de
/// session, qu'une demande a peut-être déjà ouverte entre-temps).
static ARL_ARMED: AtomicBool = AtomicBool::new(false);

/// Lancement : l'identifiant enregistré est repris tout de suite, sans réseau. L'app s'affiche sur sa dernière copie et la
/// session s'ouvre d'elle-même à la première demande (ou par `auto_login`). `false` : aucun identifiant enregistré.
#[tauri::command]
async fn arm_saved_login(state: State<'_, AppState>) -> Result<bool, IpcError> {
    let Some(arl) = dz_os::load_arl()? else { return Ok(false) };
    state.api.set_arl(&arl)?;
    ARL_ARMED.store(true, Ordering::Relaxed);
    Ok(true)
}

/// Valide l'arl via `getUserData`, puis le range dans le keyring de l'OS.
#[tauri::command]
async fn login_with_arl(state: State<'_, AppState>, arl: String) -> Result<SessionInfo, IpcError> {
    state.api.set_arl(&arl)?;
    let session = state.api.init_session().await?;
    // Identifiant pas enregistré : la session ouverte pour le vérifier est oubliée (sinon une fenêtre rouverte plus
    // tard la reprendrait comme si la connexion avait réussi).
    if let Err(e) = dz_os::save_arl(arl.trim()) {
        state.api.clear_session().await;
        return Err(e.into());
    }
    Ok(session.into())
}

/// Cherche le cookie `arl` de Deezer dans la fenêtre de connexion.
/// macOS : `cookies_for_url` de WebKit compare le domaine du cookie (« .deezer.com », avec un point) à celui de l'adresse
/// (« www.deezer.com ») : égalité stricte, donc il ne trouve jamais le cookie. On lit tous les cookies et on filtre nous-mêmes.
#[cfg(target_os = "macos")]
fn find_arl(win: &tauri::WebviewWindow, _url: &tauri::Url) -> Option<String> {
    let cookies = win.cookies().ok()?;
    cookies
        .iter()
        .find(|c| {
            c.name() == "arl"
                && !c.value().is_empty()
                && c.domain().is_some_and(|d| {
                    let d = d.trim_start_matches('.');
                    d == "deezer.com" || d.ends_with(".deezer.com")
                })
        })
        .map(|c| c.value().to_owned())
}

#[cfg(not(target_os = "macos"))]
fn find_arl(win: &tauri::WebviewWindow, url: &tauri::Url) -> Option<String> {
    let cookies = win.cookies_for_url(url.clone()).ok()?;
    cookies.iter().find(|c| c.name() == "arl" && !c.value().is_empty()).map(|c| c.value().to_owned())
}

/// Profil temporaire de la fenêtre de connexion : supprimé un peu après sa fermeture (réussie, annulée ou expirée).
fn cleanup_login_profile() {
    let profile = std::env::temp_dir().join("deezer-lite-login-profile");
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(3)).await;
        let _ = std::fs::remove_dir_all(profile);
    });
}

/// Ouvre la page de connexion Deezer dans une fenêtre dédiée et récupère le cookie `arl`
/// dès qu'il apparaît. Le mot de passe n'est jamais vu par l'application. La fenêtre est
/// sans accès IPC (URL externe, hors des capabilities) et en navigation privée.
#[tauri::command]
async fn login_with_web(app: AppHandle, state: State<'_, AppState>) -> Result<SessionInfo, IpcError> {
    const LABEL: &str = "deezer-login";
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.set_focus();
        return Err(IpcError::Other("la fenêtre de connexion est déjà ouverte".into()));
    }
    let login_url: tauri::Url = "https://www.deezer.com/login"
        .parse()
        .map_err(|e: url::ParseError| IpcError::Other(e.to_string()))?;
    let cookie_url: tauri::Url = "https://www.deezer.com/"
        .parse()
        .map_err(|e: url::ParseError| IpcError::Other(e.to_string()))?;

    let builder = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::External(login_url))
        .title("Log in to Deezer")
        // Toujours en anglais, comme la page de connexion de l'app : Deezer choisit la langue selon le pays (« /fr/login/ »).
        .initialization_script(
            r#"if (location.host === "account.deezer.com" && /^\/(?!en\/)[a-z-]{2,5}\/login/.test(location.pathname)) location.replace(location.pathname.replace(/^\/[a-z-]+/, "/en") + location.search + location.hash);"#,
        )
        .inner_size(480.0, 720.0)
        .incognito(true);
    // Sous macOS le profil est déjà isolé par le mode privé ; le dossier dédié n'existe que sous Windows / Linux.
    #[cfg(not(target_os = "macos"))]
    let builder = builder.data_directory(std::env::temp_dir().join("deezer-lite-login-profile"));
    let win = builder.build().map_err(|e| IpcError::Other(e.to_string()))?;
    apply_app_icon(&app);

    let deadline = std::time::Instant::now() + Duration::from_secs(300);
    let arl = loop {
        tokio::time::sleep(Duration::from_millis(750)).await;
        if app.get_webview_window(LABEL).is_none() {
            cleanup_login_profile();
            return Err(IpcError::Other("connexion annulée".into()));
        }
        if std::time::Instant::now() > deadline {
            let _ = win.close();
            cleanup_login_profile();
            return Err(IpcError::Other("délai de connexion dépassé".into()));
        }
        if let Some(arl) = find_arl(&win, &cookie_url) {
            break arl;
        }
    };
    let _ = win.close();
    cleanup_login_profile();

    state.api.set_arl(&arl)?;
    let session = state.api.init_session().await?;
    if let Err(e) = dz_os::save_arl(&arl) {
        state.api.clear_session().await; // même raison que pour la connexion par arl
        return Err(e.into());
    }
    Ok(session.into())
}

/// Les 5 dernières écoutes de l'historique officiel de Deezer (compte ou profil ouvert).
#[tauri::command]
async fn recent_listens(state: State<'_, AppState>) -> Result<Vec<dz_api::RecentListen>, IpcError> {
    Ok(state.api.recent_listens(5).await?)
}

#[derive(serde::Deserialize)]
struct CoverItem {
    id: i64,
    cover_url: String,
    album_id: u64,
}

#[derive(Serialize)]
struct CoverFix {
    id: i64,
    cover_url: String,
}

/// Vérifie les pochettes d'une page, après son affichage : renvoie celles à remplacer.
#[tauri::command]
async fn check_covers(state: State<'_, AppState>, items: Vec<CoverItem>) -> Result<Vec<CoverFix>, IpcError> {
    let list = items.into_iter().map(|i| (i.id, i.cover_url, i.album_id)).collect();
    Ok(state.api.check_covers(list).await.into_iter().map(|(id, cover_url)| CoverFix { id, cover_url }).collect())
}

/// Enregistre une image préparée par l'app dans le dossier Téléchargements et renvoie son chemin.
#[tauri::command]
async fn save_image(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, IpcError> {
    // Image envoyée telle quelle (octets bruts), nom dans l'en-tête `x-name`. Asynchrone : plus sur le fil de la fenêtre.
    let tauri::ipc::InvokeBody::Raw(jpeg) = request.body() else {
        return Err(IpcError::Other("Image attendue.".into()));
    };
    let name = header_text(&request, "x-name");
    let dir = app.path().download_dir().map_err(|e| IpcError::Other(e.to_string()))?;
    // Nom choisi par l'app, jamais un chemin.
    let name = std::path::Path::new(&name).file_name().map(PathBuf::from).unwrap_or_else(|| PathBuf::from("image.jpg"));
    // Toujours une image .jpg (c'est ce qui est envoyé) : jamais un fichier d'un autre type dans Téléchargements.
    // Nom déjà pris : « nom (2).jpg ». Avant, l'autre fichier était écrasé.
    let stem = name.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let path = (1..).map(|n| dir.join(if n == 1 { format!("{stem}.jpg") } else { format!("{stem} ({n}).jpg") })).find(|p| !p.exists()).unwrap_or_default();
    std::fs::write(&path, jpeg).map_err(|e| IpcError::Other(e.to_string()))?;
    Ok(path.display().to_string())
}

/// Pochette choisie sur cet ordinateur pour un MP3 importé, montrée par les contrôles médias du système : (numéro du
/// titre, adresse du fichier). Gardée ici : chaque annonce du titre par le lecteur renvoie ses infos au système.
static MEDIA_COVER: Mutex<Option<(i64, String)>> = Mutex::new(None);

/// Pochette d'un MP3 importé (octets JPEG, numéro du titre dans `x-id`) : aussi dans les contrôles médias du système, comme
/// dans l'app. Avant, ils montraient celle de Deezer (souvent aucune).
#[tauri::command]
async fn media_cover(
    app: AppHandle,
    state: State<'_, AppState>,
    media: State<'_, Arc<MediaCell>>,
    request: tauri::ipc::Request<'_>,
) -> Result<(), IpcError> {
    let tauri::ipc::InvokeBody::Raw(jpeg) = request.body() else {
        return Err(IpcError::Other("Image attendue.".into()));
    };
    let id: i64 = header_text(&request, "x-id").parse().unwrap_or(0);
    // Autre titre entre-temps : rien à changer.
    let Some(t) = state.player.snapshot().current.filter(|t| t.id == id && id < 0) else { return Ok(()) };
    let dir = app.path().app_cache_dir().map_err(|e| IpcError::Other(e.to_string()))?;
    std::fs::create_dir_all(&dir).map_err(|e| IpcError::Other(e.to_string()))?;
    let path = dir.join(format!("media-cover-{}.jpg", id.unsigned_abs()));
    std::fs::write(&path, jpeg).map_err(|e| IpcError::Other(e.to_string()))?;
    let url = format!("file://{}", path.display());
    if let Ok(mut c) = MEDIA_COVER.lock() {
        *c = Some((id, url.clone()));
    }
    if let Ok(mut g) = media.0.lock() {
        if let Some(md) = g.as_mut() {
            md.set_track(t.id, &t.title, &t.artist, &t.album, Some(&url), Duration::from_secs(t.duration_s));
        }
    }
    Ok(())
}

/// Récap mensuel officiel de Deezer (My Deezer Month) : le mois demandé, ou le dernier disponible.
#[tauri::command]
async fn month_stats(state: State<'_, AppState>, year: Option<u32>, month: Option<u32>) -> Result<Option<dz_api::MonthStats>, IpcError> {
    Ok(state.api.month_stats(year.zip(month)).await?)
}

/// Dernier mois dont le récap est prêt (année, mois), sans charger le récap.
#[tauri::command]
async fn latest_month_recap(state: State<'_, AppState>) -> Result<Option<(u32, u32)>, IpcError> {
    Ok(state.api.latest_month_recap().await?)
}

/// Récap annuel officiel de Deezer (My Deezer Year) de l'année en cours, rédigé en `lang` (« fr »). `None` : pas de récap.
#[tauri::command]
async fn year_stats(state: State<'_, AppState>, lang: String) -> Result<Option<dz_api::YearStats>, IpcError> {
    Ok(state.api.year_stats(&lang).await?)
}

// ---------- Stats › Tout : les écoutes depuis le début (export des données du compte, voir `dz_api::History`)

/// Écoutes importées, un fichier par profil.
fn history_dir(app: &AppHandle) -> PathBuf {
    config_dir(app).join("history")
}

/// Fichier du profil ouvert. Lancée sans réseau, l'app ne connaît pas encore un compte sans profils : son fichier est
/// alors le seul.
async fn history_file(app: &AppHandle, api: &DeezerClient) -> Option<PathBuf> {
    let dir = history_dir(app);
    if let Some(user) = api.session().await.map(|s| s.user_id).or_else(|| api.wanted_profile()) {
        return Some(dir.join(format!("{user}.json")));
    }
    let mut files = std::fs::read_dir(dir).ok()?.flatten().map(|f| f.path()).filter(|p| p.extension().is_some_and(|e| e == "json"));
    files.next().filter(|_| files.next().is_none())
}

#[derive(Serialize)]
struct HistoryPage {
    /// Dernier import d'un fichier (secondes Unix).
    imported: u64,
    /// Place prise sur l'ordinateur, en octets.
    size: u64,
    #[serde(flatten)]
    stats: dz_api::HistoryStats,
}

/// Stats d'une année (0 : toutes), en minutes ou en écoutes. `None` : aucun fichier importé. Calculées ici, sans réseau.
/// `zone` : heure locale, voir `dz_api::History::stats`.
#[tauri::command]
async fn history_stats(
    app: AppHandle, state: State<'_, AppState>, year: u32, by_time: bool, zone: Vec<(u64, i32)>,
) -> Result<Option<HistoryPage>, IpcError> {
    let Some(file) = history_file(&app, &state.api).await else { return Ok(None) };
    let read = tauri::async_runtime::spawn_blocking(move || {
        let stats = dz_api::History::from_json(&std::fs::read(&file).ok()?)?.stats(year, by_time, &zone)?;
        // Réécrit à chaque import, jamais autrement : sa date est celle du dernier.
        let meta = std::fs::metadata(&file).ok()?;
        let imported = meta.modified().ok()?.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
        Some(HistoryPage { imported, size: meta.len(), stats })
    });
    read.await.map_err(|e| IpcError::Other(e.to_string()))
}

/// Ajoute les écoutes du fichier à celles déjà gardées, et renvoie le nombre de nouvelles. Fichier choisi à la main : ses
/// octets ; sinon, celui que Deezer a préparé, téléchargé ici.
#[tauri::command]
async fn import_history(app: AppHandle, state: State<'_, AppState>, request: tauri::ipc::Request<'_>) -> Result<u32, IpcError> {
    let user = state.api.ensure_session().await?.user_id;
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => bytes.clone(),
        _ => state.api.download_export().await?,
    };
    let dir = history_dir(&app);
    let file = dir.join(format!("{user}.json"));
    let old = file.clone();
    let other = |e: std::io::Error| IpcError::Other(e.to_string());
    let read = tauri::async_runtime::spawn_blocking(move || {
        let mut history = match std::fs::read(&old) {
            Ok(b) => dz_api::History::from_json(&b).unwrap_or_default(),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => dz_api::History::default(),
            // Illisible pour l'instant : rien n'est écrit par-dessus les écoutes déjà gardées.
            Err(e) => return Err(IpcError::Other(e.to_string())),
        };
        let added = history.import(&bytes)?;
        Ok((added, history.to_json()?))
    });
    let (added, json) = read.await.map_err(|e| IpcError::Other(e.to_string()))??;
    // Déconnexion ou autre profil entre-temps : rien n'est écrit.
    if state.api.session().await.map(|s| s.user_id) != Some(user) {
        return Err(IpcError::Other("Profil changé : recommence.".into()));
    }
    let tmp = file.with_extension("tmp");
    std::fs::create_dir_all(&dir).and_then(|()| std::fs::write(&tmp, json)).and_then(|()| std::fs::rename(&tmp, &file)).map_err(other)?;
    Ok(added)
}

#[tauri::command]
async fn delete_history(app: AppHandle, state: State<'_, AppState>) -> Result<(), IpcError> {
    if let Some(file) = history_file(&app, &state.api).await {
        std::fs::remove_file(file).map_err(|e| IpcError::Other(e.to_string()))?;
    }
    Ok(())
}

/// Image et page d'une ligne de classement (« artist », « track » ou « album »). `None` : rien de sûr chez Deezer.
#[tauri::command]
async fn history_link(state: State<'_, AppState>, kind: String, title: String, artist: String, isrc: String) -> Result<Option<dz_api::HistoryLink>, IpcError> {
    Ok(state.api.history_link(&kind, &title, &artist, &isrc).await?)
}

#[tauri::command]
async fn export_state(state: State<'_, AppState>) -> Result<dz_api::ExportState, IpcError> {
    Ok(state.api.export_state().await?)
}

#[tauri::command]
async fn export_needs_code(state: State<'_, AppState>) -> Result<bool, IpcError> {
    Ok(state.api.export_needs_code().await?)
}

/// Fait envoyer par Deezer, par mail, le code à donner à `verify_export_code`.
#[tauri::command]
async fn send_export_code(state: State<'_, AppState>) -> Result<(), IpcError> {
    Ok(state.api.send_export_code().await?)
}

#[tauri::command]
async fn verify_export_code(state: State<'_, AppState>, code: u32) -> Result<(), IpcError> {
    Ok(state.api.verify_export_code(code).await?)
}

/// Demande à Deezer de préparer le fichier (plusieurs jours).
#[tauri::command]
async fn request_export(state: State<'_, AppState>) -> Result<(), IpcError> {
    Ok(state.api.request_export().await?)
}

/// Au démarrage : rouvre la session avec l'arl du keyring. `None` => afficher le login.
#[tauri::command]
/// `verify` : « Vérifier la connexion » des réglages, la session est redemandée à Deezer même si elle est ouverte.
async fn auto_login(state: State<'_, AppState>, verify: Option<bool>) -> Result<Option<SessionInfo>, IpcError> {
    // Fenêtre rouverte depuis l'icône : la session est toujours ouverte (sur le bon profil) ; pas de reconnexion.
    if let (false, Some(s)) = (verify.unwrap_or(false), state.api.session().await) {
        if state.api.wanted_profile().is_none_or(|id| id == s.user_id) {
            return Ok(Some(s.into()));
        }
    }
    // Plus d'identifiant ou identifiant refusé : la session gardée en mémoire est oubliée aussi, sinon une fenêtre
    // rouverte plus tard la reprendrait comme si elle était encore valable.
    let Some(arl) = dz_os::load_arl()? else {
        state.api.clear_session().await;
        return Ok(None);
    };
    // Déjà repris au lancement (voir `arm_saved_login`) : pas reposé.
    if !ARL_ARMED.swap(false, Ordering::Relaxed) || verify.unwrap_or(false) {
        state.api.set_arl(&arl)?;
    }
    match state.api.init_session().await {
        Ok(s) => Ok(Some(s.into())),
        Err(dz_api::DeezerError::InvalidArl) => {
            state.api.clear_session().await;
            dz_os::delete_arl()?;
            Ok(None)
        }
        Err(e) => Err(e.into()),
    }
}

/// Déconnexion complète : arrêt et file vidée, identifiant retiré du trousseau, cookies / session / caches oubliés en mémoire.
#[tauri::command]
async fn logout(app: AppHandle, state: State<'_, AppState>) -> Result<(), IpcError> {
    // Un Flow encore en attente ne remplit plus la file après la déconnexion.
    PLAY_GEN.fetch_add(1, Ordering::SeqCst);
    let _ = state.player.send(PlayerCmd::Close);
    let deleted = dz_os::delete_arl();
    state.api.clear_session().await; // même si le trousseau a échoué : la session en mémoire est oubliée
    let _ = std::fs::remove_dir_all(history_dir(&app)); // écoutes importées : rien du compte ne reste
    Ok(deleted?)
}

/// Réglages > Session > « Effacer toutes les données » : identifiant Deezer retiré du coffre du système (Gestionnaire
/// d'identifiants, Trousseau), puis dossiers de l'app supprimés (réglages, thèmes, écoutes en attente, pochettes
/// réparées, cache, données de la fenêtre). L'app se ferme ensuite : plus rien n'est réécrit.
#[tauri::command]
async fn wipe_data(app: AppHandle, state: State<'_, AppState>) -> Result<(), IpcError> {
    let _ = state.player.send(PlayerCmd::Close);
    let deleted = dz_os::delete_arl();
    state.api.clear_session().await;
    deleted?;
    // L'icône choisie est dans les données effacées : les raccourcis reprennent celle de l'exe, sinon ils n'en auraient plus.
    #[cfg(windows)]
    if let Ok(exe) = std::env::current_exe() {
        let _ = dz_os::set_shortcuts_icon(app_shortcuts(&app), exe, Vec::new()).join();
    }
    let path = app.path();
    let mut dirs = vec![config_dir(&app)];
    dirs.extend(path.app_data_dir().ok());
    dirs.extend(path.app_local_data_dir().ok());
    dirs.extend(path.app_cache_dir().ok());
    // Données de la fenêtre (stockage local de la page) : ~/Library/WebKit/<identifiant> sur Mac.
    // Aussi ses cookies (HTTPStorages) et l'état de fenêtre gardé par macOS.
    #[cfg(target_os = "macos")]
    if let Ok(home) = path.home_dir() {
        let id = &app.config().identifier;
        dirs.push(home.join("Library/WebKit").join(id));
        dirs.push(home.join("Library/HTTPStorages").join(id));
        dirs.push(home.join("Library/HTTPStorages").join(format!("{id}.binarycookies")));
        dirs.push(home.join("Library/Saved Application State").join(format!("{id}.savedState")));
    }
    for dir in &dirs {
        if dir.is_file() {
            let _ = std::fs::remove_file(dir);
        } else {
            let _ = std::fs::remove_dir_all(dir);
        }
    }
    // Windows : les données de la fenêtre (WebView2) restent verrouillées tant que l'app tourne ; ce qui n'a pas pu
    // être effacé l'est juste après sa fermeture, par une commande lancée en arrière-plan, sans fenêtre.
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let left: Vec<String> = dirs.iter().filter(|d| d.exists()).map(|d| format!("rmdir /s /q \"{}\"", d.display())).collect();
        if !left.is_empty() {
            let script = format!("ping 127.0.0.1 -n 4 > nul & {}", left.join(" & "));
            // `raw_arg` : le script passe tel quel. Avec `args`, ses guillemets étaient transformés en \" que cmd ne
            // comprend pas : rmdir échouait à chaque fois et les données de la fenêtre restaient sur le disque.
            let _ = std::process::Command::new("cmd").arg("/C").raw_arg(&script).creation_flags(0x0800_0000).spawn();
        }
    }
    // Mac : la fenêtre (WebKit, processus à part) peut réécrire ses fichiers jusqu'à sa fermeture ; ce qui reste est
    // effacé juste après, en arrière-plan (chemins passés en arguments, sans souci de guillemets).
    #[cfg(target_os = "macos")]
    {
        let left: Vec<&std::path::PathBuf> = dirs.iter().filter(|d| d.exists()).collect();
        if !left.is_empty() {
            let _ = std::process::Command::new("/bin/sh").arg("-c").arg("sleep 3; rm -rf \"$@\"").arg("sh").args(left).spawn();
        }
    }
    app.exit(0);
    Ok(())
}

// ---------- Télémétrie de lecture : ancre + extrapolation côté UI ----------

#[derive(Serialize, Clone)]
struct Progress {
    position_ms: u64,
    duration_ms: u64,
    playing: bool,
    /// Horodatage (ms epoch) de la mesure, pour que l'UI extrapole sans dérive.
    sent_at_ms: u64,
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// Une seule souscription : message sur changement d'état + resync 1 Hz en lecture.
/// Entre deux messages, l'UI avance la barre avec requestAnimationFrame.
/// Abonnement en cours par fenêtre : une fenêtre rouverte (même nom) remplace l'ancien suivi au lieu de l'empiler.
static PROGRESS_SUBS: Mutex<Vec<(String, u64)>> = Mutex::new(Vec::new());
static PROGRESS_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn progress_sub_alive(label: &str, gen: u64) -> bool {
    PROGRESS_SUBS.lock().map_or(true, |s| s.iter().any(|(l, g)| l == label && *g == gen))
}

#[tauri::command]
async fn subscribe_progress(
    app: AppHandle,
    webview: tauri::Webview,
    state: State<'_, AppState>,
    on_progress: Channel<Progress>,
) -> Result<(), IpcError> {
    let p = state.player.clone();
    let label = webview.label().to_string();
    let gen = PROGRESS_GEN.fetch_add(1, Ordering::Relaxed) + 1;
    if let Ok(mut s) = PROGRESS_SUBS.lock() {
        s.retain(|(l, _)| *l != label);
        s.push((label.clone(), gen));
    }
    tauri::async_runtime::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(1));
        tick.set_missed_tick_behavior(MissedTickBehavior::Delay);
        let mut first = true;
        // Dernier envoi : (lecture, durée, position, moment).
        let mut last: Option<(bool, u64, u64, std::time::Instant)> = None;
        #[cfg(windows)]
        let mut was_covered = false;
        loop {
            // Rappel de la position chaque seconde seulement en lecture ; en pause, on attend le prochain changement d'état
            // (aucun réveil toutes les secondes pour rien).
            let changed = p.changed.notified();
            tokio::pin!(changed);
            changed.as_mut().enable();
            let playing = p.shared.playing.load(Ordering::Relaxed);
            tokio::select! {
                _ = async {}, if first => { first = false; }
                _ = tick.tick(), if playing => {}
                // Changement d'état (le lecteur prévient aussi chaque seconde en lecture) : le rappel repart de là,
                // pour ne pas envoyer deux positions par seconde.
                _ = &mut changed => { tick.reset(); }
                // En pause, rien ne réveille un suivi remplacé : il vérifie quand même toutes les 30 s s'il sert encore.
                _ = tokio::time::sleep(Duration::from_secs(30)) => {}
            }
            // Fenêtre fermée (mini-lecteur détruit) ou abonnement remplacé : le suivi s'arrête.
            if !progress_sub_alive(&label, gen) || app.get_webview_window(&label).is_none() { break; }
            let msg = Progress {
                position_ms: p.shared.position_now(),
                duration_ms: p.shared.duration_ms.load(Ordering::Relaxed),
                playing: p.shared.playing.load(Ordering::Relaxed),
                sent_at_ms: now_ms(),
            };
            // Fenêtre cachée ou réduite (Mac : fermée avec la croix, elle n'est que cachée) : seulement les vrais
            // changements (pause, autre titre, saut), pas le rappel de chaque seconde. Avant, la page était réveillée chaque
            // seconde pendant des heures d'écoute en arrière-plan. Elle extrapole la position elle-même entre deux envois.
            // Un rappel toutes les 30 s quand même : c'est en le recevant qu'elle enregistre la position. Avant, l'app quittée
            // fenêtre cachée, un podcast reprenait là où la fenêtre avait été cachée.
            let hidden = app
                .get_webview_window(&label)
                .is_some_and(|w| !w.is_visible().unwrap_or(true) || w.is_minimized().unwrap_or(false));
            // Fenêtre entièrement recouverte par une autre : la page s'endort aussi (vagues, barre). Avant, tout y tournait encore.
            // Visible, même en partie ou sur un 2e écran, rien ne change. Regardé en lecture seulement : en pause, rien ne bouge.
            #[cfg(windows)]
            let hidden = {
                let main = app.get_webview_window("main").filter(|_| label == "main" && msg.playing && !hidden);
                let covered = main.and_then(|w| w.hwnd().ok()).is_some_and(|h| dz_os::window_covered(h.0));
                if covered != was_covered {
                    was_covered = covered;
                    let _ = app.emit_to("main", "window://covered", covered);
                }
                hidden || covered
            };
            if hidden {
                if let Some((was_playing, dur, pos, at)) = last {
                    let expected = if was_playing { pos + at.elapsed().as_millis() as u64 } else { pos };
                    if was_playing == msg.playing
                        && dur == msg.duration_ms
                        && msg.position_ms.abs_diff(expected) < 2000
                        && at.elapsed() < Duration::from_secs(30)
                    {
                        continue;
                    }
                }
            }
            last = Some((msg.playing, msg.duration_ms, msg.position_ms, std::time::Instant::now()));
            if on_progress.send(msg).is_err() {
                break; // webview détruite
            }
        }
    });
    Ok(())
}

// ---- Diagnostic : journal des incidents (en mémoire, 40 lignes) et rapport copiable. Rien n'est envoyé nulle part.
static STARTED: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
static ERROR_LOG: Mutex<std::collections::VecDeque<String>> = Mutex::new(std::collections::VecDeque::new());

/// Retire d'un message ce qui pourrait être sensible avant de le garder ou de le montrer :
/// paramètres d'adresse (jetons) et longues suites de caractères qui ressemblent à un identifiant.
fn sanitize(msg: &str) -> String {
    // 1) « …?cle=valeur » : on garde l'adresse, on coupe les paramètres.
    let mut no_query = String::with_capacity(msg.len());
    let mut skipping = false;
    let mut prev: Option<char> = None;
    let mut chars = msg.chars().peekable();
    while let Some(c) = chars.next() {
        let before = std::mem::replace(&mut prev, Some(c));
        if skipping {
            if c.is_whitespace() || matches!(c, ')' | '"' | '\'' | ']' | '>') {
                skipping = false;
                no_query.push_str("?…");
                no_query.push(c);
            }
            continue;
        }
        // Paramètres d'adresse seulement (« page?cle=… », collé des deux côtés) : le « ? » d'une phrase (« Pas de son ? ») reste.
        let glued = |x: Option<char>| x.is_some_and(|x| !x.is_whitespace());
        if c == '?' && glued(before) && glued(chars.peek().copied()) {
            skipping = true;
            continue;
        }
        no_query.push(c);
    }
    if skipping {
        no_query.push_str("?…");
    }
    // 2) suites de 28 caractères ou plus faites de lettres, chiffres et - _ = % + : probablement un jeton.
    let mut out = String::with_capacity(no_query.len());
    let mut run = String::new();
    let flush = |run: &mut String, out: &mut String| {
        if run.chars().count() >= 28 {
            out.push_str("[…]");
        } else {
            out.push_str(run);
        }
        run.clear();
    };
    for c in no_query.chars() {
        if c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '=' | '%' | '+') {
            run.push(c);
        } else {
            flush(&mut run, &mut out);
            out.push(c);
        }
    }
    flush(&mut run, &mut out);
    out
}

fn log_error_line(msg: &str) {
    let up = STARTED.get().map_or(0, |t| t.elapsed().as_secs());
    let line = format!("[+{:02}:{:02}:{:02}] {}", up / 3600, up % 3600 / 60, up % 60, sanitize(msg));
    if let Ok(mut g) = ERROR_LOG.lock() {
        if g.len() >= 40 {
            g.pop_front();
        }
        g.push_back(line);
    }
}

/// L'interface signale une erreur (affichée à l'utilisateur ou inattendue) : elle rejoint le journal de diagnostic.
#[tauri::command]
fn log_error(msg: String) {
    log_error_line(&msg.chars().take(400).collect::<String>());
}

#[tauri::command]
fn clear_error_log() {
    if let Ok(mut g) = ERROR_LOG.lock() {
        g.clear();
    }
}

#[derive(Serialize)]
struct Diagnostics {
    version: String,
    os: String,
    arch: &'static str,
    webview: String,
    config_dir: String,
    audio_out: String,
    /// « en cours », « en pause » ou « à l'arrêt ».
    playback: &'static str,
    /// « Titre — Artiste » du titre en cours, s'il y en a un.
    track: Option<String>,
    /// Position du titre dans la file (à partir de 1) et taille de la file.
    position: usize,
    queue_len: usize,
    /// Le Flow est en cours : la file est renouvelée automatiquement, sa taille n'a donc pas de fin.
    flow: bool,
    uptime_s: u64,
    errors: Vec<String>,
}

/// Version du système, lue sans ouvrir de fenêtre de console.
fn os_version() -> String {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        if let Ok(o) = std::process::Command::new("cmd").args(["/C", "ver"]).creation_flags(0x0800_0000).output() {
            let t = String::from_utf8_lossy(&o.stdout).trim().to_owned();
            if !t.is_empty() {
                return t;
            }
        }
        "Windows".into()
    }
    // Lue directement auprès de macOS. Avant, un processus `sw_vers` était lancé à chaque ouverture des Infos.
    #[cfg(target_os = "macos")]
    {
        let v = objc2_foundation::NSProcessInfo::processInfo().operatingSystemVersion();
        format!("macOS {}.{}.{}", v.majorVersion, v.minorVersion, v.patchVersion)
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        std::env::consts::OS.to_owned()
    }
}

#[tauri::command]
async fn diagnostics(app: AppHandle, state: State<'_, AppState>) -> Result<Diagnostics, IpcError> {
    let os = tauri::async_runtime::spawn_blocking(os_version).await.unwrap_or_default();
    let snap = state.player.snapshot();
    Ok(Diagnostics {
        version: app.package_info().version.to_string(),
        os,
        arch: std::env::consts::ARCH,
        webview: tauri::webview_version().unwrap_or_else(|_| "inconnu".into()),
        config_dir: config_dir(&app).display().to_string(),
        audio_out: state.player.output_info(),
        playback: if snap.current.is_none() {
            "à l'arrêt"
        } else if state.player.shared.paused.load(Ordering::Relaxed) {
            "en pause"
        } else {
            "en cours"
        },
        track: snap.current.as_ref().map(|t| if t.artist.is_empty() { t.title.clone() } else { format!("{} — {}", t.title, t.artist) }),
        position: if snap.current.is_some() { snap.index + 1 } else { 0 },
        queue_len: snap.queue.len(),
        flow: snap.flow,
        uptime_s: STARTED.get().map_or(0, |t| t.elapsed().as_secs()),
        errors: ERROR_LOG.lock().map(|g| g.iter().cloned().collect()).unwrap_or_default(),
    })
}

/// Dossiers du cache de la fenêtre : images déjà affichées (pochettes, photos), gardées pour s'afficher tout de suite.
/// Ni réglages, ni historique, ni session : ceux-là sont ailleurs (stockage de la page, dossier des données).
fn web_cache_dirs(app: &AppHandle) -> Vec<PathBuf> {
    #[cfg(windows)]
    {
        let base = app.path().app_local_data_dir().map(|d| d.join("EBWebView").join("Default"));
        base.map(|b| vec![b.join("Cache"), b.join("Code Cache")]).unwrap_or_default()
    }
    // macOS : ~/Library/Caches/<identifiant> (le stockage de la page, lui, est dans ~/Library/WebKit).
    #[cfg(not(windows))]
    {
        app.path().app_cache_dir().map(|d| vec![d]).unwrap_or_default()
    }
}

fn dir_size(dir: &std::path::Path) -> u64 {
    std::fs::read_dir(dir)
        .map(|it| {
            it.flatten()
                .map(|e| match e.file_type() {
                    Ok(t) if t.is_dir() => dir_size(&e.path()),
                    Ok(_) => e.metadata().map_or(0, |m| m.len()),
                    Err(_) => 0,
                })
                .sum()
        })
        .unwrap_or(0)
}

/// Taille du cache de la fenêtre, en octets.
#[tauri::command]
async fn cache_size(app: AppHandle) -> Result<u64, IpcError> {
    let dirs = web_cache_dirs(&app);
    tauri::async_runtime::spawn_blocking(move || dirs.iter().map(|d| dir_size(d)).sum())
        .await
        .map_err(|e| IpcError::Other(e.to_string()))
}

/// Vide le cache de la fenêtre (images déjà affichées) ; renvoie la taille qui reste. Rien d'autre n'est touché.
#[tauri::command]
async fn clear_cache(app: AppHandle, webview: tauri::Webview) -> Result<u64, IpcError> {
    // Windows : WebView2 verrouille ses fichiers ; c'est lui qui vide son cache disque (et seulement lui).
    #[cfg(windows)]
    {
        let (tx, rx) = tokio::sync::oneshot::channel::<bool>();
        webview
            .with_webview(move |wv| unsafe {
                use webview2_com::{ClearBrowsingDataCompletedHandler, Microsoft::Web::WebView2::Win32::*};
                use windows_core::Interface;
                let mut tx = Some(tx);
                let done = ClearBrowsingDataCompletedHandler::create(Box::new(move |r| {
                    if let Some(tx) = tx.take() {
                        let _ = tx.send(r.is_ok());
                    }
                    Ok(())
                }));
                // En cas d'échec, `done` est lâché sans être appelé : l'attente ci-dessous reçoit une erreur.
                let _ = (|| -> windows_core::Result<()> {
                    wv.controller()
                        .CoreWebView2()?
                        .cast::<ICoreWebView2_13>()?
                        .Profile()?
                        .cast::<ICoreWebView2Profile2>()?
                        .ClearBrowsingData(COREWEBVIEW2_BROWSING_DATA_KINDS_DISK_CACHE, &done)
                })();
            })
            .map_err(|e| IpcError::Other(e.to_string()))?;
        if !matches!(rx.await, Ok(true)) {
            return Err(IpcError::Other("Le cache n'a pas pu être vidé.".into()));
        }
    }
    // macOS : les fichiers du cache sont supprimés (WebKit les retélécharge quand il ne les trouve plus).
    #[cfg(not(windows))]
    {
        let _ = &webview;
        let dirs = web_cache_dirs(&app);
        let _ = tauri::async_runtime::spawn_blocking(move || {
            for dir in dirs {
                for e in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
                    // Pochettes des commandes média (`media-cover-…`, `media-default.png`) gardées : affichées par le Centre
                    // de contrôle depuis ce dossier, elles disparaissaient jusqu'au titre suivant (ou au relancement).
                    if e.file_name().to_string_lossy().starts_with("media-") {
                        continue;
                    }
                    let p = e.path();
                    let _ = if p.is_dir() { std::fs::remove_dir_all(&p) } else { std::fs::remove_file(&p) };
                }
            }
        })
        .await;
    }
    cache_size(app).await
}

/// Ouvre le dossier des données de l'application dans l'explorateur de fichiers.
#[tauri::command]
fn open_data_folder(app: AppHandle) -> Result<(), IpcError> {
    let dir = config_dir(&app);
    std::fs::create_dir_all(&dir).map_err(|e| IpcError::Other(e.to_string()))?;
    #[cfg(windows)]
    let r = std::process::Command::new("explorer").arg(&dir).spawn();
    #[cfg(target_os = "macos")]
    let r = std::process::Command::new("open").arg(&dir).spawn();
    #[cfg(not(any(windows, target_os = "macos")))]
    let r = std::process::Command::new("xdg-open").arg(&dir).spawn();
    r.map(|_| ()).map_err(|e| IpcError::Other(e.to_string()))
}

fn config_dir(app: &AppHandle) -> PathBuf {
    app.path().app_config_dir().unwrap_or_else(|_| PathBuf::from("."))
}

/// Icônes au choix (Réglages > Apparence) ; la première est celle de l'exe. Dessinées par tools/make_icon.py.
#[cfg(windows)]
const APP_ICONS: [(&str, &[u8]); 4] = [
    ("black-violet", include_bytes!("../icons/app-black-violet.ico")),
    ("violet", include_bytes!("../icons/app-violet.ico")),
    ("white", include_bytes!("../icons/app-white.ico")),
    ("black-white", include_bytes!("../icons/app-black-white.ico")),
];
#[cfg(windows)]
const APP_ICON_FILE: &str = "app-icon.txt";

/// Icône choisie, lue ici et pas dans la page : elle est posée avant que la page soit chargée.
#[cfg(windows)]
fn chosen_icon(app: &AppHandle) -> (&'static str, &'static [u8]) {
    let name = std::fs::read_to_string(config_dir(app).join(APP_ICON_FILE)).unwrap_or_default();
    APP_ICONS.into_iter().find(|(n, _)| *n == name).unwrap_or(APP_ICONS[0])
}

/// Pose l'icône choisie sur les fenêtres ouvertes et les raccourcis (Windows). Appelée au lancement et pour chaque fenêtre créée.
#[cfg(windows)]
fn apply_app_icon(app: &AppHandle) {
    let (name, bytes) = chosen_icon(app);
    // La taille dans le nom : un dessin changé par une mise à jour a un autre nom, et Windows ne ressort pas l'ancien de son cache.
    let path = config_dir(app).join(format!("icon-{name}-{}.ico", bytes.len()));
    if !path.exists() && std::fs::write(&path, bytes).is_err() {
        return;
    }
    let mut windows = Vec::new();
    for (label, w) in app.webview_windows() {
        if label != TRAY_LABEL {
            if let Ok(hwnd) = w.hwnd() {
                dz_os::set_window_icon(hwnd.0, &path);
                windows.push(hwnd.0 as isize);
            }
        }
    }
    dz_os::set_shortcuts_icon(app_shortcuts(app), path, windows);
}

#[cfg(windows)]
fn app_shortcuts(app: &AppHandle) -> Vec<PathBuf> {
    let mut links = Vec::new();
    if let Ok(roaming) = app.path().data_dir() {
        links.push(roaming.join(r"Microsoft\Windows\Start Menu\Programs\Deezer Lite\Deezer Lite.lnk"));
        links.push(roaming.join(r"Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\Deezer Lite.lnk"));
    }
    links.extend(app.path().desktop_dir().map(|d| d.join("Deezer Lite.lnk")));
    links
}

#[cfg(not(windows))]
fn apply_app_icon(_: &AppHandle) {}

#[tauri::command]
fn app_icon(app: AppHandle) -> &'static str {
    #[cfg(windows)]
    return chosen_icon(&app).0;
    #[cfg(not(windows))]
    {
        let _ = app;
        ""
    }
}

#[tauri::command]
fn set_app_icon(app: AppHandle, name: String) -> Result<(), IpcError> {
    #[cfg(windows)]
    std::fs::write(config_dir(&app).join(APP_ICON_FILE), &name).map_err(|e| IpcError::Other(e.to_string()))?;
    #[cfg(not(windows))]
    let _ = name;
    apply_app_icon(&app);
    Ok(())
}

const RELEASES: &str = "https://github.com/Hippxrr/DeezerLite-Desktop/releases";
/// Installateur de la nouvelle version trouvée (voir `check_update`) ; vide : la page des versions.
static UPDATE_FILE: std::sync::Mutex<String> = std::sync::Mutex::new(String::new());

#[derive(Serialize)]
struct Update {
    version: String,
    notes: String,
}

/// Version plus récente publiée sur GitHub, avec ses nouveautés ; `None` : l'app est à jour.
#[tauri::command]
async fn check_update(app: AppHandle, state: State<'_, AppState>) -> Result<Option<Update>, IpcError> {
    let r = state.api.latest_release().await?;
    if !dz_api::is_newer(&r.version, &app.package_info().version.to_string()) {
        return Ok(None);
    }
    let kind = if cfg!(target_os = "macos") { ".dmg" } else { "-setup.exe" };
    let file = r.files.into_iter().find(|f| f.starts_with(RELEASES) && f.ends_with(kind));
    if let Ok(mut u) = UPDATE_FILE.lock() {
        *u = file.unwrap_or_default();
    }
    Ok(Some(Update { version: r.version, notes: r.notes }))
}

/// Télécharge cet installateur avec le navigateur. L'adresse ne vient pas de la page : elle ne peut rien ouvrir d'autre.
#[tauri::command]
fn open_update() -> Result<(), IpcError> {
    let file = UPDATE_FILE.lock().map(|u| u.clone()).unwrap_or_default();
    open_in_browser(&if file.is_empty() { format!("{RELEASES}/latest") } else { file })
}

/// Invitation au serveur Discord, la même que sur iPhone, sans date de fin (une app installée ne peut pas changer de lien).
#[tauri::command]
fn open_discord() -> Result<(), IpcError> {
    open_in_browser("https://discord.gg/rqD8pPm49Q")
}

fn open_in_browser(url: &str) -> Result<(), IpcError> {
    #[cfg(windows)]
    let r = std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", url]).spawn();
    #[cfg(target_os = "macos")]
    let r = std::process::Command::new("open").arg(url).spawn();
    #[cfg(not(any(windows, target_os = "macos")))]
    let r = std::process::Command::new("xdg-open").arg(url).spawn();
    r.map(|_| ()).map_err(|e| IpcError::Other(e.to_string()))
}

/// Version de l'application (celle du setup installé).
#[tauri::command]
fn app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

static TRAY_OK: AtomicBool = AtomicBool::new(false);

/// Forme de la fenêtre principale, mémorisée tant que l'application tourne : quand la fenêtre est détruite (mode arrière-plan)
/// puis rouverte depuis l'icône, elle retrouve la même taille, la même position et le même état (agrandie ou non).
/// Au tout premier démarrage (et après un redémarrage complet), la fenêtre s'ouvre agrandie (voir `tauri.conf.json`).
#[derive(Clone, Copy)]
struct WinShape {
    maximized: bool,
    /// Taille et position (pixels physiques) de la fenêtre non agrandie.
    normal: Option<((u32, u32), (i32, i32))>,
}
static WIN_SHAPE: Mutex<Option<WinShape>> = Mutex::new(None);

fn remember_shape(window: &tauri::Window) {
    if window.is_minimized().unwrap_or(false) || window.is_fullscreen().unwrap_or(false) {
        return; // fenêtre réduite ou en plein écran : rien à retenir pour la réouverture
    }
    let maximized = window.is_maximized().unwrap_or(false);
    let Ok(mut g) = WIN_SHAPE.lock() else { return };
    let prev = g.as_ref().and_then(|s| s.normal);
    let normal = if maximized {
        prev
    } else {
        match (window.inner_size(), window.outer_position()) {
            (Ok(s), Ok(p)) if s.width > 200 && s.height > 150 && p.x > -10_000 => Some(((s.width, s.height), (p.x, p.y))),
            _ => prev,
        }
    };
    *g = Some(WinShape { maximized, normal });
}

/// Rouvre (ou recrée) la fenêtre principale.
fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.emit("window://state", false); // cachée par la croix : la page se réveille
        #[cfg(not(target_os = "macos"))]
        {
            // Réduite depuis longtemps, Windows ne la remettait pas toujours au premier plan (il bloque le vol de focus) :
            // brièvement « au premier plan » pour qu'elle passe devant, puis normale.
            let _ = w.set_always_on_top(true);
            let _ = w.set_focus();
            let _ = w.set_always_on_top(false);
        }
        #[cfg(target_os = "macos")]
        {
            let _ = w.set_focus();
            // L'app elle-même passe au premier plan (fenêtre ramenée du Dock pendant son animation).
            let _ = app.show();
            // Pendant l'animation de sortie du Dock, macOS ignore la demande de focus : redemandée une fois finie (sinon
            // le clavier restait sur l'autre app).
            let w = w.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_millis(350)).await;
                let _ = w.set_focus();
            });
        }
        return;
    }
    if let Some(cfg) = app.config().app.windows.first() {
        let shape = WIN_SHAPE.lock().ok().and_then(|g| *g);
        if let Ok(b) = WebviewWindowBuilder::from_config(app, cfg) {
            // Forme précédente : on crée la fenêtre cachée, on la remet comme avant, puis on l'affiche (pas de saut visible).
            let b = match shape {
                #[cfg(target_os = "macos")]
                Some(s) => b.maximized(s.maximized).visible(false),
                #[cfg(not(target_os = "macos"))]
                Some(_) => b.visible(false),
                None => b,
            };
            if let Ok(w) = b.build() {
                apply_app_icon(app);
                if let Some(s) = shape {
                    #[cfg(not(target_os = "macos"))]
                    {
                        if let Some(((width, height), (x, y))) = s.normal {
                            // Position d'abord, puis taille : déplacée sur un écran à une autre mise à l'échelle, la fenêtre
                            // est redimensionnée par le système ; la taille donnée ensuite reste donc la bonne (avant, elle
                            // revenait 1,5 fois trop grande ou trop petite). Haut de la fenêtre (sa barre de titre) sur un écran
                            // branché : sinon, au centre.
                            let visible = on_screen(app, x + width as i32 / 2, y + 20);
                            if visible {
                                let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
                            }
                            let _ = w.set_size(tauri::PhysicalSize::new(width, height));
                            if !visible {
                                let _ = w.center();
                            }
                        }
                        // Agrandie : remise d'abord à sa place normale, puis agrandie sur cet écran (avant, toujours sur l'écran
                        // principal), et elle reprend sa taille normale au retour.
                        if s.maximized {
                            let _ = w.maximize();
                        }
                    }
                    #[cfg(target_os = "macos")]
                    if !s.maximized {
                        if let Some(((width, height), (x, y))) = s.normal {
                            let _ = w.set_size(tauri::PhysicalSize::new(width, height));
                            // Haut de la fenêtre (sa barre de titre) sur un écran branché : sinon, au centre.
                            if on_screen(app, x + width as i32 / 2, y + 20) {
                                let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
                            } else {
                                let _ = w.center();
                            }
                        }
                    }
                    let _ = w.show();
                }
                // Mac, fenêtre recréée : au premier plan, avec le clavier.
                #[cfg(target_os = "macos")]
                let _ = w.set_focus();
            }
        }
    }
}

const TRAY_LABEL: &str = "tray";
/// Rectangle de l'icône lors de la dernière ouverture de la fenêtre de l'icône (`None` : ouverte sans clic sur l'icône).
static TRAY_ANCHOR: Mutex<Option<(i32, i32, i32, i32)>> = Mutex::new(None);
const TRAY_W: f64 = 320.0;
const TRAY_H: f64 = 416.0;
static TRAY_FOCUSED: AtomicBool = AtomicBool::new(false);
static TRAY_FOCUS_AT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
/// Fermeture de la petite fenêtre par perte du focus : le clic sur l'icône qui l'a causée ne doit pas la rouvrir.
static TRAY_CLOSED_AT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
/// Nombre de fois où la fenêtre de l'icône a été cachée : une destruction prévue ne vise que la dernière fois.
static TRAY_HIDES: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Fenêtre de l'icône cachée au lieu d'être détruite, puis détruite après 60 s sans être rouverte. Avant, elle était
/// recréée (sa page rechargée) à chaque clic droit sur l'icône.
fn hide_tray(app: &AppHandle) {
    let Some(w) = app.get_webview_window(TRAY_LABEL) else { return };
    TRAY_CLOSED_AT.store(now_ms(), Ordering::Relaxed);
    let _ = w.hide();
    let gen = TRAY_HIDES.fetch_add(1, Ordering::Relaxed) + 1;
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(60)).await;
        if TRAY_HIDES.load(Ordering::Relaxed) != gen {
            return;
        }
        if let Some(w) = app.get_webview_window(TRAY_LABEL) {
            if !w.is_visible().unwrap_or(true) {
                let _ = w.destroy();
            }
        }
    });
}

/// Ouvre (ou referme) la petite fenêtre de l'icône, juste au-dessus de celle-ci.
/// `anchor` : rectangle de l'icône en pixels physiques (x, y, largeur, hauteur).
fn toggle_tray_popup(app: &AppHandle, anchor: Option<(i32, i32, i32, i32)>) {
    if let Some(w) = app.get_webview_window(TRAY_LABEL) {
        if w.is_visible().unwrap_or(false) {
            hide_tray(app);
            return;
        }
        // Le clic sur l'icône a d'abord fait perdre le focus à la petite fenêtre (cachée) : il ne la rouvre pas.
        if now_ms().saturating_sub(TRAY_CLOSED_AT.load(Ordering::Relaxed)) < 400 {
            return;
        }
        // Gardée cachée depuis la dernière fois : réaffichée tout de suite, sans recharger sa page.
        TRAY_FOCUSED.store(false, Ordering::Relaxed);
        if let Ok(mut g) = TRAY_ANCHOR.lock() {
            *g = anchor;
        }
        place_tray_popup(app, &w, anchor);
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    // Le clic sur l'icône a d'abord fait perdre le focus à la petite fenêtre : il ne la rouvre pas.
    if now_ms().saturating_sub(TRAY_CLOSED_AT.load(Ordering::Relaxed)) < 400 {
        return;
    }
    TRAY_FOCUSED.store(false, Ordering::Relaxed);
    if let Ok(mut g) = TRAY_ANCHOR.lock() {
        *g = anchor;
    }
    let mut builder = WebviewWindowBuilder::new(app, TRAY_LABEL, WebviewUrl::App("tray.html".into()))
        .title("Deezer Lite")
        .inner_size(TRAY_W, TRAY_H)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false); // affichée par la page elle-même quand elle est prête (pas de flash blanc)
    // WebView2 refuse deux fenêtres qui partagent un profil avec des options différentes : on reprend celles de la fenêtre principale.
    if let Some(args) = app.config().app.windows.first().and_then(|w| w.additional_browser_args.clone()) {
        builder = builder.additional_browser_args(&args);
    }
    let built = builder.build();
    let Ok(win) = built else { return };
    place_tray_popup(app, &win, anchor);
}

/// Place la fenêtre de l'icône : centrée sous (ou au-dessus de) l'icône, ramenée dans l'écran de l'icône, à l'échelle
/// d'affichage de cet écran (pas celle de l'écran principal : avec deux écrans à des échelles
/// différentes, elle s'ouvrait décalée).
fn place_tray_popup(app: &AppHandle, win: &tauri::WebviewWindow, anchor: Option<(i32, i32, i32, i32)>) {
    const W: f64 = TRAY_W;
    const H: f64 = TRAY_H;
    let (ax, ay, aw, ah) = anchor.unwrap_or((0, 0, 0, 0));
    let monitor = app
        .monitor_from_point((ax + aw / 2) as f64, (ay + ah / 2) as f64)
        .ok()
        .flatten()
        .or_else(|| app.primary_monitor().ok().flatten());
    if let Some(m) = monitor {
        let scale = m.scale_factor();
        let (w, h) = ((W * scale) as i32, (H * scale) as i32);
        let (mx, my, mw, mh) = (m.position().x, m.position().y, m.size().width as i32, m.size().height as i32);
        let gap = (10.0 * scale) as i32;
        let mut x = if anchor.is_some() { ax + aw / 2 - w / 2 } else { mx + mw - w - gap };
        let mut y = if anchor.is_some() { ay - h - gap } else { my + mh - h - gap * 4 };
        if y < my + gap { y = ay + ah + gap; } // barre des tâches en haut
        x = x.clamp(mx + gap, (mx + mw - w - gap).max(mx + gap));
        y = y.clamp(my + gap, (my + mh - h - gap).max(my + gap));
        // Mac : position donnée en points. En pixels, elle était convertie avec la densité de l'écran où la petite
        // fenêtre se trouvait, pas celle de l'icône : sur un Retina avec un écran externe, elle s'ouvrait au mauvais
        // endroit, voire sur l'autre écran.
        #[cfg(target_os = "macos")]
        let _ = win.set_position(tauri::LogicalPosition::new(x as f64 / scale, y as f64 / scale));
        #[cfg(not(target_os = "macos"))]
        let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
    }
}

/// Version de l'icône pré-dessinée à la taille exacte demandée par Windows (évite le flou d'une mise à l'échelle).
fn tray_icon_image() -> Option<tauri::image::Image<'static>> {
    #[cfg(target_os = "macos")]
    let n = 44; // barre de menus : 22 pt, soit 44 px en Retina
    #[cfg(not(target_os = "macos"))]
    let n = dz_os::small_icon_size();
    let bytes: &[u8] = match n {
        0..=16 => include_bytes!("../icons/tray-16.png"),
        17..=20 => include_bytes!("../icons/tray-20.png"),
        21..=24 => include_bytes!("../icons/tray-24.png"),
        25..=32 => include_bytes!("../icons/tray-32.png"),
        33..=40 => include_bytes!("../icons/tray-40.png"),
        41..=48 => include_bytes!("../icons/tray-48.png"),
        _ => include_bytes!("../icons/tray-64.png"),
    };
    tauri::image::Image::from_bytes(bytes).ok()
}

/// Langue de l'app (« fr » ou « en ») : textes écrits par Deezer et menus du Mac. L'interface, elle, se traduit toute seule.
#[tauri::command]
fn set_language(app: AppHandle, state: State<'_, AppState>, lang: String) {
    let changed = state.api.lang() != lang;
    state.api.set_language(&lang);
    if changed && cfg!(target_os = "macos") {
        if let Err(e) = app_menu(&app, lang == "en").and_then(|m| app.set_menu(m)) {
            log_error_line(&format!("menu indisponible : {e}"));
        }
    }
}

/// Menu de l'application sous macOS : « Quitter » (Cmd+Q) quitte vraiment (sinon l'app resterait dans la barre de menus)
/// et le menu Édition rend Cmd+C / Cmd+V / Cmd+A utilisables dans les champs de saisie.
fn app_menu(app: &AppHandle, en: bool) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
    let t = |fr: &'static str, english: &'static str| if en { english } else { fr };
    let quit = MenuItem::with_id(app, "quit-app", t("Quitter Deezer Lite", "Quit Deezer Lite"), true, Some("CmdOrCtrl+Q"))?;
    let app_menu = Submenu::with_items(
        app,
        "Deezer Lite",
        true,
        &[&PredefinedMenuItem::hide(app, None)?, &PredefinedMenuItem::hide_others(app, None)?, &PredefinedMenuItem::separator(app)?, &quit],
    )?;
    let edit = Submenu::with_items(
        app,
        t("Édition", "Edit"),
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    // Commandes de lecture, comme dans Musique : visibles dans la barre des menus, et leurs raccourcis marchent depuis toutes
    // les fenêtres de l'app. Avant, seule Espace existait (gérée par la page). Lecture/Pause sans raccourci ici : Espace
    // empêcherait de taper un espace dans la recherche ; la page la gère toujours.
    let controls = Submenu::with_items(
        app,
        t("Commandes", "Controls"),
        true,
        &[
            &MenuItem::with_id(app, "cmd-play", t("Lecture/Pause", "Play/Pause"), true, None::<&str>)?,
            &MenuItem::with_id(app, "cmd-next", t("Suivant", "Next"), true, Some("CmdOrCtrl+Right"))?,
            &MenuItem::with_id(app, "cmd-prev", t("Précédent", "Previous"), true, Some("CmdOrCtrl+Left"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "cmd-vol-up", t("Augmenter le volume", "Increase Volume"), true, Some("CmdOrCtrl+Up"))?,
            &MenuItem::with_id(app, "cmd-vol-down", t("Baisser le volume", "Decrease Volume"), true, Some("CmdOrCtrl+Down"))?,
        ],
    )?;
    // Fenêtre : Zoom et Plein écran (⌃⌘F) natifs du Mac, en plus de Réduire et Fermer.
    let window = Submenu::with_items(
        app,
        t("Fenêtre", "Window"),
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
            &PredefinedMenuItem::fullscreen(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;
    Menu::with_items(app, &[&app_menu, &edit, &controls, &window])
}

fn setup_app_menu(app: &AppHandle) -> tauri::Result<()> {
    app.set_menu(app_menu(app, false)?)?; // en français jusqu'à ce que l'interface donne la langue (voir `set_language`)
    app.on_menu_event(|app, ev| {
        let state = app.state::<AppState>();
        let player = &state.player;
        // Pas de 1/16, comme les touches de volume du Mac.
        let volume_by = |step: f32| {
            let v = (displayed_volume(&state) + step).clamp(0.0, 1.0);
            let _ = set_volume(app.clone(), app.state::<AppState>(), v);
        };
        match ev.id().as_ref() {
            "quit-app" => app.exit(0),
            "cmd-play" => {
                let _ = if player.shared.playing.load(Ordering::Relaxed) { pause_player(player) } else { resume_player(player) };
            }
            "cmd-next" => {
                let _ = player.send(PlayerCmd::Next);
            }
            "cmd-prev" => {
                let _ = player.send(PlayerCmd::Prev);
            }
            "cmd-vol-up" => volume_by(1.0 / 16.0),
            "cmd-vol-down" => volume_by(-1.0 / 16.0),
            _ => {}
        }
    });
    Ok(())
}

fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    // Zone de notification : logo violet seul, sans fond (simplifié jusqu'à 24 px), identique quel que soit le choix d'icône de l'application
    // (lisible sur une barre des tâches claire comme sombre).
    let icon = tray_icon_image()
        .or_else(|| tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png")).ok())
        .or_else(|| app.default_window_icon().cloned())
        .ok_or_else(|| tauri::Error::AssetNotFound("icône".into()))?;

    TrayIconBuilder::with_id("tray")
        .icon(icon)
        // Icône « modèle » : macOS la dessine lui-même en noir ou en blanc selon la barre des menus, comme ses propres
        // icônes (le logo garde sa forme). Avant, le logo violet en couleur, moins lisible sur certains fonds.
        .icon_as_template(true)
        .tooltip("Deezer Lite")
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, ev| {
            let TrayIconEvent::Click { button, button_state: MouseButtonState::Up, rect, .. } = ev else { return };
            let app = tray.app_handle().clone();
            match button {
                // Clic gauche : on rouvre la fenêtre principale.
                MouseButton::Left => {
                    tauri::async_runtime::spawn(async move { show_main(&app) });
                }
                // Clic droit : petite fenêtre de contrôle dans le style de l'application.
                MouseButton::Right => {
                    // Échelle de l'écran où se trouve l'icône (celui du pointeur), pas celle de l'écran principal :
                    // avec deux écrans à des échelles différentes, la fenêtre s'ouvrait décalée.
                    let monitor = app
                        .cursor_position()
                        .ok()
                        .and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten())
                        .or_else(|| app.primary_monitor().ok().flatten());
                    let scale = monitor.map_or(1.0, |m| m.scale_factor());
                    let pos = rect.position.to_physical::<i32>(scale);
                    let size = rect.size.to_physical::<i32>(scale);
                    tauri::async_runtime::spawn(async move { toggle_tray_popup(&app, Some((pos.x, pos.y, size.width, size.height))) });
                }
                _ => {}
            }
        })
        .build(app)?;
    TRAY_OK.store(true, Ordering::Relaxed);
    Ok(())
}

fn main() {
    STARTED.get_or_init(std::time::Instant::now);
    // Runtime asynchrone sobre : 2 threads de travail (au lieu d'un par cœur, avec leur pile mémoire).
    if let Ok(rt) = tokio::runtime::Builder::new_multi_thread().worker_threads(2).thread_name("dz-async").enable_all().build() {
        tauri::async_runtime::set(rt.handle().clone());
        std::mem::forget(rt); // doit vivre autant que le processus
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let app = app.clone();
            tauri::async_runtime::spawn(async move { show_main(&app) });
        }))
        // Fenêtre réduite : on prévient la page pour qu'elle arrête toute animation et tout minuteur.
        .on_window_event(|window, event| {
            // Mac, croix rouge : la fenêtre principale est seulement cachée (l'app reste ouverte en arrière-plan, la musique
            // continue), comme Musique. Détruite puis recréée, elle ne revenait plus sur Mac (ni par la pochette, ni par
            // l'icône, ni par le Dock). ⌘Q ou « Quitter » ferment vraiment l'app.
            if cfg!(target_os = "macos") && window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    if window.is_fullscreen().unwrap_or(false) {
                        // Plein écran (bouton vert) : cachée tout de suite, elle laissait un écran noir à sa place. On
                        // sort d'abord du plein écran, puis on la cache une fois l'animation de macOS finie.
                        let _ = window.set_fullscreen(false);
                        FS_BUSY_UNTIL.store(now_ms() + FS_ANIMATION_MS, Ordering::Relaxed); // une autre demande pendant l'animation est ignorée
                        let w = window.clone();
                        tauri::async_runtime::spawn(async move {
                            // Fin de l'animation : la taille ne change plus depuis 100 ms (au plus 1,5 s d'attente).
                            let mut last = None;
                            let mut still = 0;
                            for _ in 0..30 {
                                tokio::time::sleep(Duration::from_millis(50)).await;
                                let size = w.outer_size().ok();
                                still = if size == last { still + 1 } else { 0 };
                                last = size;
                                if still >= 2 {
                                    break;
                                }
                            }
                            let _ = w.hide();
                        });
                    } else {
                        let _ = window.hide();
                    }
                }
            }
            if window.label() == TRAY_LABEL {
                match event {
                    tauri::WindowEvent::Focused(true) => {
                        TRAY_FOCUSED.store(true, Ordering::Relaxed);
                        TRAY_FOCUS_AT.store(now_ms(), Ordering::Relaxed);
                    }
                    // On ignore le « perte de focus » initial : on ne referme qu'après avoir eu le focus.
                    // Marge de 600 ms : Windows peut rendre brièvement le focus à une autre fenêtre à l'ouverture.
                    tauri::WindowEvent::Focused(false)
                        if TRAY_FOCUSED.load(Ordering::Relaxed) && now_ms().saturating_sub(TRAY_FOCUS_AT.load(Ordering::Relaxed)) > 600 =>
                    {
                        hide_tray(window.app_handle());
                    }
                    _ => {}
                }
            }
            // Windows, croix de la fenêtre principale : cachée au lieu d'être détruite, et détruite seulement après 5 min sans être
            // rouverte. Avant, la rouvrir depuis l'icône rechargeait toute l'interface (une seconde environ). La mémoire de
            // la page est rendue au-delà de 5 min, une fois le lecteur vide : c'est la page qui enregistre la file et la
            // position. Avant, détruite en pause, l'écoute reprise depuis l'icône n'était plus enregistrée.
            // Sans icône dans la zone de notification (elle n'a pas pu être créée) : la croix ferme l'app, comme avant. Cachée,
            // la fenêtre ne se rouvrait par rien, et la musique continuait 5 min sans fenêtre.
            if cfg!(not(target_os = "macos")) && window.label() == "main" && TRAY_OK.load(Ordering::Relaxed) {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                    // La page se met en veille. Avant, WebView2 la croyait visible : barre, animations et paroles tournaient pour rien.
                    let _ = window.emit("window://state", true);
                    let gen = MAIN_HIDES.fetch_add(1, Ordering::Relaxed) + 1;
                    let w = window.clone();
                    tauri::async_runtime::spawn(async move {
                        loop {
                            tokio::time::sleep(Duration::from_secs(300)).await;
                            if MAIN_HIDES.load(Ordering::Relaxed) != gen || w.is_visible().unwrap_or(true) {
                                return;
                            }
                            if w.state::<AppState>().player.current().is_none() {
                                let _ = w.destroy();
                                return;
                            }
                        }
                    });
                }
            }
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Moved(_)) {
                remember_shape(window);
            }
            // Fenêtre pochette fermée : sa taille et sa place sont gardées pour les prochains lancements.
            if window.label() == COVER_LABEL && matches!(event, tauri::WindowEvent::Destroyed) {
                save_cover_shape(window.app_handle());
            }
            if window.label() == COVER_LABEL && matches!(event, tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Moved(_)) {
                if let (Ok(size), Ok(pos)) = (window.inner_size(), window.outer_position()) {
                    if size.width > 0 && size.height > 0 {
                        // Mac : gardées en points (voir `COVER_SHAPE`).
                        #[cfg(target_os = "macos")]
                        let ((w, h), (x, y)) = {
                            let scale = window.scale_factor().unwrap_or(1.0);
                            let (s, p) = (size.to_logical::<f64>(scale), pos.to_logical::<f64>(scale));
                            ((s.width.round() as u32, s.height.round() as u32), (p.x.round() as i32, p.y.round() as i32))
                        };
                        #[cfg(not(target_os = "macos"))]
                        let ((w, h), (x, y)) = ((size.width, size.height), (pos.x, pos.y));
                        if let Ok(mut g) = COVER_SHAPE.lock() {
                            *g = Some(((w, h), (x, y)));
                        }
                    }
                }
            }
            if let tauri::WindowEvent::Resized(_) = event {
                if window.label() == "main" {
                    // Seulement quand l'état change (réduite ou non). Avant, à chaque pas d'un redimensionnement à la souris.
                    let minimized = window.is_minimized().unwrap_or(false);
                    if MAIN_MINIMIZED.swap(minimized, Ordering::Relaxed) != minimized {
                        let _ = window.emit("window://state", minimized);
                    }
                }
            }
        })
        .setup(|app| {
            let dir = config_dir(app.handle());
            std::fs::create_dir_all(&dir)?;
            apply_app_icon(app.handle());

            let api = Arc::new(DeezerClient::new().map_err(|e| IpcError::Other(e.to_string()))?);
            // Écoutes en cours ou pas encore reçues par Deezer : gardées ici (app fermée, plantage, pas de réseau).
            dz_core::set_listen_store(dir.join("listens.json"));
            // Pochettes supprimées chez Deezer et déjà remplacées : gardées d'un lancement à l'autre.
            // Ancien fichier oublié : il pouvait donner à tous les titres d'un album retiré la pochette de l'un d'eux.
            let _ = std::fs::remove_file(dir.join("cover-fixes.json"));
            api.use_cover_fixes_file(dir.join("covers.json"));
            // Taille et place de la fenêtre pochette choisies la dernière fois (voir `COVER_SHAPE_FILE`).
            if let Some(shape) = std::fs::read(dir.join(COVER_SHAPE_FILE)).ok().and_then(|b| serde_json::from_slice(&b).ok()) {
                if let Ok(mut g) = COVER_SHAPE.lock() {
                    *g = Some(shape);
                }
            }
            let (ev_tx, mut ev_rx) = tokio::sync::mpsc::unbounded_channel::<CoreEvent>();
            // spawn_player utilise tokio::spawn : on l'exécute dans le runtime de Tauri.
            let player = tauri::async_runtime::block_on(async {
                spawn_player(api.clone(), Some(Arc::new(|id| Some(dz_decrypt::decryptor(id)))), ev_tx)
            });

            // --- Contrôles médias Windows (SMTC)
            // Ancre SMTC indépendante de la fenêtre principale (qui peut être détruite).
            let hwnd = dz_os::create_helper_hwnd();
            let cmd_player = player.clone();
            let media = Media::new(hwnd, move |c| {
                let _ = match c {
                    // Pause et lecture immédiates (le son suit tout de suite, même si le lecteur attend le réseau).
                    MediaCmd::Play => resume_player(&cmd_player),
                    MediaCmd::Pause => pause_player(&cmd_player),
                    MediaCmd::Toggle => {
                        if cmd_player.shared.playing.load(Ordering::Relaxed) { pause_player(&cmd_player) } else { resume_player(&cmd_player) }
                    }
                    MediaCmd::Next => cmd_player.send(PlayerCmd::Next),
                    MediaCmd::Previous => cmd_player.send(PlayerCmd::Prev),
                    MediaCmd::Stop => cmd_player.send(PlayerCmd::Stop),
                    MediaCmd::SeekTo(d) => cmd_player.send(PlayerCmd::Seek { ms: d.as_millis() as u64 }),
                };
            })
            .map_err(|e| log_error_line(&format!("contrôles médias du système indisponibles : {e}"))) // visible dans Réglages > Infos (pas de console)
            .ok();
            let media = Arc::new(MediaCell(Mutex::new(media)));
            // Windows : image des contrôles médias pour un titre sans pochette (MP3 importé sans image) : sans elle, Windows gardait la
            // pochette du titre précédent.
            let default_cover = if cfg!(target_os = "macos") {
                None
            } else {
                app.path().app_cache_dir().ok().and_then(|dir| {
                    std::fs::create_dir_all(&dir).ok()?;
                    let path = dir.join("media-default.png");
                    std::fs::write(&path, include_bytes!("../icons/128x128@2x.png")).ok()?;
                    Some(format!("file://{}", path.display()))
                })
            };

            // --- Relais des événements du player vers l'UI et SMTC
            let handle = app.handle().clone();
            let m = media.clone();
            tauri::async_runtime::spawn(async move {
                while let Some(ev) = ev_rx.recv().await {
                    match ev {
                        CoreEvent::Track(info) => {
                            for n in dz_api::drain_notes() {
                                log_error_line(&n); // par ex. « titre 123 : récupéré via … en 420 ms »
                            }
                            if let Ok(mut g) = m.0.lock() {
                                if let Some(md) = g.as_mut() {
                                    md.set_track(
                                        info.id,
                                        &info.title,
                                        &info.artist,
                                        &info.album,
                                        // Pochette choisie ici pour un MP3 importé, sinon celle de Deezer.
                                        MEDIA_COVER
                                            .lock()
                                            .ok()
                                            .and_then(|c| c.clone())
                                            .filter(|(id, _)| *id == info.id)
                                            .map(|(_, url)| url)
                                            .as_deref()
                                            .or(info.cover_url.as_deref())
                                            .or(default_cover.as_deref()),
                                        Duration::from_secs(info.duration_s),
                                    );
                                }
                            }
                            let _ = handle.emit("player://track", info);
                        }
                        CoreEvent::Error(msg) => {
                            for n in dz_api::drain_notes() {
                                log_error_line(&n);
                            }
                            log_error_line(&msg);
                            let _ = handle.emit("player://error", msg);
                        }
                        CoreEvent::Queue { tracks, index } => {
                            // Envoyée en texte JSON, lu par `JSON.parse` dans la page. Avant, la file passait par un
                            // `serde_json::Value`, puis Tauri l'insérait comme du code à analyser : pour 3 000 titres (1,4 Mo),
                            // ~17 ms côté Rust et ~43 ms de page bloquée juste après le clic, contre ~5 ms en tout.
                            #[derive(serde::Serialize)]
                            struct QueuePayload<'a> {
                                tracks: &'a [TrackInfo],
                                index: usize,
                            }
                            if let Ok(text) = serde_json::to_string(&QueuePayload { tracks: &tracks, index }) {
                                let _ = handle.emit("player://queue", text);
                            }
                        }
                        CoreEvent::QueueEdit(e) => {
                            let _ = handle.emit("player://queue-edit", e);
                        }
                        CoreEvent::QueueIndex(index) => {
                            let _ = handle.emit("player://queue-index", index);
                        }
                        CoreEvent::Listened => {
                            let _ = handle.emit("player://listened", ());
                        }
                        CoreEvent::Stopped | CoreEvent::Closed => {
                            if let Ok(mut g) = m.0.lock() {
                                if let Some(md) = g.as_mut() {
                                    if matches!(ev, CoreEvent::Closed) { md.closed() } else { md.stopped() }
                                }
                            }
                            let _ = handle.emit("player://stopped", ());
                            if matches!(ev, CoreEvent::Closed) {
                                let _ = handle.emit("player://closed", ());
                            }
                        }
                    }
                }
            });

            // --- Synchronisation de l'état SMTC (changement d'état + 1 Hz)
            let p = player.clone();
            let m = media.clone();
            tauri::async_runtime::spawn(async move {
                let mut tick = tokio::time::interval(Duration::from_secs(5));
                // Après une longue pause, pas de rafale de tours manqués à la reprise : le rythme repart de là.
                tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
                let mut last: Option<(bool, u64)> = None;
                loop {
                    // En lecture : changement d'état ou toutes les 5 s. En pause ou à l'arrêt, plus rien ne bouge :
                    // on attend le prochain changement d'état, sans se réveiller toutes les 5 s pour rien.
                    // Attente armée avant de lire l'état : un changement arrivé entre-temps n'est pas manqué.
                    let changed = p.changed.notified();
                    tokio::pin!(changed);
                    changed.as_mut().enable();
                    if p.shared.playing.load(Ordering::Relaxed) {
                        tokio::select! { _ = tick.tick() => {}, _ = &mut changed => {} }
                    } else {
                        changed.await;
                    }
                    let playing = p.shared.playing.load(Ordering::Relaxed);
                    let pos = Duration::from_millis(p.shared.position_now());
                    // Windows extrapole lui-même la position : inutile de la renvoyer si rien n'a changé (>2 s d'écart).
                    let key = (playing, pos.as_secs() / 2);
                    if last == Some(key) && !playing {
                        continue;
                    }
                    last = Some(key);
                    if let Ok(mut g) = m.0.lock() {
                        if let Some(md) = g.as_mut() {
                            md.set_state(playing, pos);
                        }
                    }
                }
            });

            // --- Hot-reload des thèmes
            let handle = app.handle().clone();
            let watcher = ThemeEngine::new(&dir)
                .watch(move |res| match res {
                    Ok(css) => {
                        let _ = handle.emit("theme://changed", css);
                    }
                    Err(e) => {
                        let _ = handle.emit("theme://error", e.to_string());
                    }
                })
                .map_err(|e| IpcError::Other(e.to_string()))?;

            // Windows prévient quand le volume principal ou la sortie par défaut change : plus de relevé régulier.
            #[cfg(windows)]
            {
                let shared = player.shared.clone();
                let notify = app.handle().clone();
                let last = Mutex::new(None::<f32>);
                let changed = player.shared.clone();
                let watched = dz_os::watch_audio(
                    move || {
                        if !VOLUME_LINKED.load(Ordering::Relaxed) {
                            return;
                        }
                        let Some(v) = dz_os::system_volume() else { return };
                        let Ok(mut last) = last.lock() else { return };
                        if last.map_or(true, |l: f32| (l - v).abs() > 0.005) {
                            *last = Some(v);
                            let _ = notify.emit("player://volume", v);
                        }
                    },
                    move || changed.default_output_changed(),
                );
                shared.default_watched.store(watched, Ordering::Relaxed);
                AUDIO_WATCHED.store(watched, Ordering::Relaxed);
            }
            app.manage(AppState {
                api,
                player,
                theme: ThemeEngine::new(&dir),
                _watcher: Mutex::new(Some(watcher)),
                stop_upload: Mutex::default(),
            });
            app.manage(media);
            if cfg!(target_os = "macos") {
                if let Err(e) = setup_app_menu(app.handle()) {
                    log_error_line(&format!("menu indisponible : {e}"));
                }
            }
            if let Err(e) = setup_tray(app.handle()) {
                log_error_line(&format!("icône de la zone de notification ou de la barre des menus indisponible : {e}"));
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            sync_episodes, app_icon, set_app_icon, app_version, check_update, open_update, open_discord, renew_flow, flow_styles, set_flow_styles, flow_styles_of, ai_filter, network_back, credits, playlist_reorder, cancel_personal_upload, latest_month_recap, set_language, ban, refused, seek_preview, playlist_remove, playlist_upload_cover, mp3_tags, mp3_cover, personal_upload, personal_update, personal_delete, convert_heic, playlist_reset_cover, set_fullscreen, track_dates, play_flow, set_volume_mode, diagnostics, log_error, clear_error_log, open_data_folder, cache_size, clear_cache, list_output_devices, set_output_device, set_eq, play_queue, tray_ready, close_tray, open_main, open_cover_window, cover_ready, close_cover_window, is_fullscreen, resize_cover, quit_app, player_snapshot, player_now, loved_ids, arm_saved_login, ui_reopened, queue_add, continue_with, resume_at, podcast, user_podcasts, latest_episodes, episodes_info, set_podcasts, set_recent, set_podcast_favorite, queue_remove, queue_move, queue_play, playlist_delete, set_crossfade, hands_free, lyrics, playlist_add, playlist_create, playlist_rename, playlist_set_public, pause, resume, next, prev, close_track, seek, set_volume,
            search, light_card, home_sections, page_view, open_mix, user_playlists, user_albums, user_artists, loved_tracks, flow, open_collection,
            set_liked, set_favorite, set_quality, set_boost, set_shuffle, set_repeat, load_theme, login_with_arl, login_with_web, auto_login, month_stats, year_stats, history_stats, import_history, delete_history, history_link, export_state, export_needs_code, send_export_code, verify_export_code, request_export, recent_listens, wipe_data, check_covers, save_image, media_cover, play_track_mix, follow_with_mix, play_from, logout, subscribe_progress,
            set_profile, profiles, switch_profile
        ])
        .build(tauri::generate_context!())
        .expect("erreur au lancement de Tauri")
        .run(|app, event| {
            // macOS : un clic sur l'icône du Dock, quand plus aucune fenêtre n'est ouverte, la rouvre.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { has_visible_windows, .. } = &event {
                // Fenêtre pochette ouverte (fenêtre visible) mais principale réduite, cachée ou fermée : on la ramène aussi.
                if !*has_visible_windows
                    || app.get_webview_window("main").map_or(true, |w| w.is_minimized().unwrap_or(false) || !w.is_visible().unwrap_or(true))
                {
                    show_main(app);
                }
            }
            // Quitter avec la fenêtre pochette ouverte ne passe pas par sa fermeture : sa forme était oubliée.
            if matches!(event, tauri::RunEvent::Exit) {
                save_cover_shape(app);
            }
            // Fermer la fenêtre détruit la WebView (gros poste de RAM) ; l'audio continue dans Rust.
            if let tauri::RunEvent::ExitRequested { api, code, .. } = event {
                if code.is_none() && TRAY_OK.load(Ordering::Relaxed) {
                    api.prevent_exit();
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::sanitize;

    #[test]
    fn sanitize_strips_url_parameters_and_long_tokens() {
        let m = "http: error sending request for url (https://www.deezer.com/ajax/gw-light.php?method=song.getListData&api_token=AbCdEfGhIjKlMnOpQrStUvWxYz012345&cid=123)";
        let c = sanitize(m);
        assert!(!c.contains("api_token") && !c.contains("AbCdEf"), "{c}");
        assert!(c.contains("https://www.deezer.com/ajax/gw-light.php?…"), "{c}");
        let t = sanitize("jeton 0123456789abcdef0123456789abcdef0123 fin");
        assert_eq!(t, "jeton […] fin");
        // Les messages ordinaires restent lisibles.
        assert_eq!(sanitize("Lecture interrompue, nouvelle tentative…"), "Lecture interrompue, nouvelle tentative…");
        assert_eq!(sanitize("Pas de son ? Vérifie la sortie audio."), "Pas de son ? Vérifie la sortie audio.");
        assert_eq!(sanitize("Titre introuvable?"), "Titre introuvable?");
        assert_eq!(sanitize("périphérique audio: aucun périphérique de sortie"), "périphérique audio: aucun périphérique de sortie");
    }
}
