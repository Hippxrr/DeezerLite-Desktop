//! Intégration OS : stockage de l'`arl` dans le keyring natif.
//! TODO: contrôles médias via `souvlaki` (MPRIS / SMTC / MediaPlayer) relayés vers `PlayerCmd`.

use keyring::Entry;

// Nom interne du coffre d'identifiants : volontairement inchangé (le renommer déconnecterait l'utilisateur).
const SERVICE: &str = "deezer-lite";
const USER: &str = "arl";

#[derive(Debug, thiserror::Error)]
pub enum OsError {
    #[error("keyring: {0}")]
    Keyring(#[from] keyring::Error),
}

pub fn save_arl(arl: &str) -> Result<(), OsError> {
    Entry::new(SERVICE, USER)?.set_password(arl)?;
    Ok(())
}

pub fn load_arl() -> Result<Option<String>, OsError> {
    match Entry::new(SERVICE, USER)?.get_password() {
        Ok(p) => Ok(Some(p)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.into()),
    }
}

pub fn delete_arl() -> Result<(), OsError> {
    match Entry::new(SERVICE, USER)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.into()),
    }
}

// ------------------------------------------------------------ contrôles médias

use std::ffi::c_void;
use std::time::Duration;

use souvlaki::{MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, MediaPosition, PlatformConfig};

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum MediaCmd {
    Play,
    Pause,
    Toggle,
    Next,
    Previous,
    Stop,
    SeekTo(Duration),
}

#[derive(Debug, thiserror::Error)]
#[error("contrôles médias: {0}")]
pub struct MediaError(String);

/// Intégration SMTC (Windows) / MPRIS (Linux) / MediaPlayer (macOS).
pub struct Media {
    controls: MediaControls,
    /// Dernier état envoyé (lecture, position) : renvoyé après les infos du titre, qui l'effacent sur macOS.
    last: Option<(bool, Duration)>,
    /// Titre affiché (son numéro Deezer).
    track: Option<i64>,
    /// Moment du dernier état envoyé (position extrapolée en lecture).
    sent_at: Option<std::time::Instant>,
    /// Arrêt affiché (fin de la file) : seule une reprise de la lecture ou un nouveau titre le remplace.
    stopped: bool,
    /// Infos du titre envoyées en dernier (titre, artiste, album, pochette, durée).
    meta: Option<(String, String, String, Option<String>, Duration)>,
    /// macOS : jusqu'à cet instant, la position est renvoyée à chaque état (voir `set_state`). La pochette arrive après
    /// le titre et la bibliothèque la renvoie avec l'ancienne position : le Centre de contrôle prenait ce retard.
    artwork_wait: Option<std::time::Instant>,
}

/// macOS : les appels à MediaPlayer créent des objets « à libérer plus tard » ; sur les fils de tokio, sans pool de
/// libération, ils ne l'étaient jamais (mémoire qui grossissait à chaque titre et à chaque mise à jour).
fn pooled<R>(f: impl FnOnce() -> R) -> R {
    #[cfg(target_os = "macos")]
    {
        objc2::rc::autoreleasepool(|_| f())
    }
    #[cfg(not(target_os = "macos"))]
    {
        f()
    }
}

impl Media {
    /// `hwnd` : handle de la fenêtre principale (requis sous Windows).
    pub fn new(hwnd: Option<*mut c_void>, on_cmd: impl Fn(MediaCmd) + Send + 'static) -> Result<Self, MediaError> {
        let mut controls = MediaControls::new(PlatformConfig {
            dbus_name: "deezer_lite",
            display_name: "Deezer Lite",
            hwnd,
        })
        .map_err(|e| MediaError(format!("{e:?}")))?;
        controls
            .attach(move |ev: MediaControlEvent| {
                let cmd = match ev {
                    MediaControlEvent::Play => MediaCmd::Play,
                    MediaControlEvent::Pause => MediaCmd::Pause,
                    MediaControlEvent::Toggle => MediaCmd::Toggle,
                    MediaControlEvent::Next => MediaCmd::Next,
                    MediaControlEvent::Previous => MediaCmd::Previous,
                    MediaControlEvent::Stop => MediaCmd::Stop,
                    MediaControlEvent::SetPosition(MediaPosition(d)) => MediaCmd::SeekTo(d),
                    _ => return,
                };
                on_cmd(cmd);
            })
            .map_err(|e| MediaError(format!("{e:?}")))?;
        Ok(Self { controls, last: None, track: None, sent_at: None, stopped: false, meta: None, artwork_wait: None })
    }

    /// `id` : numéro du titre. Un autre titre repart de 0:00 ; le même (artistes ou pochette complétés) garde sa position.
    pub fn set_track(&mut self, id: i64, title: &str, artist: &str, album: &str, cover_url: Option<&str>, duration: Duration) {
        // Mêmes infos que celles déjà affichées : rien à renvoyer. Avant, elles partaient 2 à 4 fois par titre, et la
        // pochette était remise (ou retéléchargée) à chaque fois.
        let meta = (title.to_owned(), artist.to_owned(), album.to_owned(), cover_url.map(str::to_owned), duration);
        if self.track == Some(id) && self.meta.as_ref() == Some(&meta) {
            return;
        }
        self.meta = Some(meta);
        // macOS : pochette téléchargée en arrière-plan, la position est recalée sur les 15 s suivantes (au plus 3 envois).
        self.artwork_wait = cover_url.filter(|_| cfg!(target_os = "macos")).map(|_| std::time::Instant::now() + Duration::from_secs(15));
        let controls = &mut self.controls;
        pooled(|| {
            let _ = controls.set_metadata(MediaMetadata {
                title: Some(title),
                artist: Some(artist),
                album: Some(album),
                cover_url,
                duration: (!duration.is_zero()).then_some(duration),
            });
        });
        // Nouveau titre : 0:00 (avant, la position du titre précédent restait affichée jusqu'à 5 s). Les infos du titre
        // effacent l'état sur macOS : il est renvoyé tout de suite.
        self.stopped = false;
        let same = self.track.replace(id) == Some(id);
        if let Some((playing, _)) = self.last {
            let position = if same { self.expected() } else { Duration::ZERO };
            self.send_state(playing, position);
        }
    }

    pub fn set_state(&mut self, playing: bool, position: Duration) {
        // Titre fermé (croix, déconnexion, voir `closed`) : rien à montrer. Avant, un état arrivé juste après l'arrêt remettait « En
        // pause » avec l'ancien titre, et Lecture ne faisait rien.
        if self.track.is_none() {
            return;
        }
        // Fin de la file : l'arrêt reste affiché. Avant, l'état « en pause » envoyé juste après le remplaçait.
        if self.stopped && !playing {
            return;
        }
        self.stopped = false;
        // Le système fait avancer la position tout seul pendant la lecture : envoyée seulement si l'état change ou si la
        // position s'écarte de la sienne (saut, nouveau titre). Avant : un appel au système à chaque seconde de lecture.
        if let Some((was_playing, _)) = self.last {
            let expected = self.expected();
            let drift = if expected > position { expected - position } else { position - expected };
            // macOS, juste après un nouveau titre avec pochette : renvoyée quand même, pour corriger le retard pris quand la
            // pochette arrive (avant, il restait jusqu'à la pause ou au saut suivant).
            let artwork_pending = self.artwork_wait.is_some_and(|until| std::time::Instant::now() < until);
            if was_playing == playing && drift < Duration::from_millis(1500) && !artwork_pending {
                return;
            }
        }
        self.send_state(playing, position);
    }

    /// Position que le système affiche en ce moment : la dernière envoyée, plus le temps écoulé en lecture.
    fn expected(&self) -> Duration {
        match (self.last, self.sent_at) {
            (Some((true, at)), Some(sent)) => at + sent.elapsed(),
            (Some((_, at)), _) => at,
            _ => Duration::ZERO,
        }
    }

    fn send_state(&mut self, playing: bool, position: Duration) {
        self.last = Some((playing, position));
        self.sent_at = Some(std::time::Instant::now());
        let progress = Some(MediaPosition(position));
        let controls = &mut self.controls;
        pooled(|| {
            let _ = controls.set_playback(if playing {
                MediaPlayback::Playing { progress }
            } else {
                MediaPlayback::Paused { progress }
            });
        });
    }

    pub fn stopped(&mut self) {
        self.last = None;
        self.sent_at = None;
        self.stopped = true;
        self.meta = None; // titre relancé ensuite : ses infos sont renvoyées
        let controls = &mut self.controls;
        pooled(|| {
            let _ = controls.set_playback(MediaPlayback::Stopped);
        });
    }

    /// Titre fermé (croix, déconnexion, effacement) : plus rien d'affiché, et les états suivants sont ignorés jusqu'au
    /// prochain titre (voir `set_state`).
    pub fn closed(&mut self) {
        self.stopped();
        self.track = None;
    }
}

/// Fenêtre invisible permanente servant d'ancre à SMTC : la vraie fenêtre de l'app peut être
/// détruite (mise en zone de notification) sans casser les touches média.
/// À appeler depuis le thread principal (une fenêtre appartient au thread qui la crée).
#[cfg(windows)]
pub fn create_helper_hwnd() -> Option<*mut c_void> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{CreateWindowExW, WS_POPUP};
    let class: Vec<u16> = "STATIC\0".encode_utf16().collect();
    let title: Vec<u16> = "Deezer Lite (media)\0".encode_utf16().collect();
    // SAFETY: appel Win32 avec des chaînes UTF-16 terminées par NUL et des paramètres nuls valides.
    let hwnd = unsafe {
        CreateWindowExW(
            0, class.as_ptr(), title.as_ptr(), WS_POPUP, 0, 0, 0, 0,
            std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null(),
        )
    };
    (!hwnd.is_null()).then_some(hwnd as *mut c_void)
}

#[cfg(not(windows))]
pub fn create_helper_hwnd() -> Option<*mut c_void> {
    None
}

/// Taille (en pixels) de la petite icône du système, selon l'échelle d'affichage (16 à 100 %, 24 à 150 %, 32 à 200 %).
#[cfg(windows)]
pub fn small_icon_size() -> u32 {
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSMICON};
    // SAFETY: simple lecture d'une métrique système.
    let n = unsafe { GetSystemMetrics(SM_CXSMICON) };
    if n > 0 { n as u32 } else { 16 }
}

#[cfg(not(windows))]
pub fn small_icon_size() -> u32 {
    16
}

/// Icône d'une fenêtre, lue dans un fichier .ico : la petite (barre de titre) et la grande (Alt+Tab, et barre des tâches
/// quand l'app n'a pas de raccourci). Avant, Tauri ne donnait que la petite.
#[cfg(windows)]
pub fn set_window_icon(hwnd: *mut c_void, ico: &std::path::Path) {
    use windows_sys::Win32::UI::HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi};
    use windows_sys::Win32::UI::WindowsAndMessaging::*;
    // Icônes déjà lues, gardées : une fenêtre créée ou un choix déjà vu n'en charge pas de nouvelles.
    static LOADED: std::sync::Mutex<Vec<(std::path::PathBuf, i32, isize)>> = std::sync::Mutex::new(Vec::new());
    let Ok(mut loaded) = LOADED.lock() else { return };
    let path = wide(ico);
    // SAFETY: `path` finit par zéro et vit jusqu'au retour ; une fenêtre fermée entre-temps fait échouer les appels, sans plus.
    unsafe {
        let mut icons = Vec::new();
        let dpi = GetDpiForWindow(hwnd).max(96);
        for (kind, metric) in [(ICON_SMALL, SM_CXSMICON), (ICON_BIG, SM_CXICON)] {
            let size = GetSystemMetricsForDpi(metric, dpi);
            let known = loaded.iter().find(|(p, s, _)| p == ico && *s == size).map(|(_, _, icon)| *icon);
            let icon = known.unwrap_or_else(|| LoadImageW(std::ptr::null_mut(), path.as_ptr(), IMAGE_ICON, size, size, LR_LOADFROMFILE) as isize);
            if icon == 0 {
                continue;
            }
            if known.is_none() {
                loaded.push((ico.to_path_buf(), size, icon));
            }
            icons.push((kind, icon));
        }
        // Liste rendue avant l'envoi : il attend le fil de la fenêtre, qui peut lui-même attendre cette liste.
        drop(loaded);
        for (kind, icon) in icons {
            SendMessageW(hwnd, WM_SETICON, kind as usize, icon);
        }
    }
}

/// Même icône sur les raccourcis de l'app (menu Démarrer, Bureau, barre des tâches). C'est celle du menu Démarrer que Windows 11
/// montre dans la barre des tâches, même app ouverte. Avant, ce raccourci prenait l'icône de l'exe, que Windows garde en cache :
/// après une mise à jour, la barre montrait encore l'ancienne. Un raccourci absent, ou qui ouvre un autre programme que celui-ci,
/// n'est pas touché. `windows` : fenêtres ouvertes, dont le bouton est refait après un changement. Sur un fil à part ; deux choix
/// rapides passent l'un après l'autre, et c'est toujours le dernier qui reste.
#[cfg(windows)]
pub fn set_shortcuts_icon(links: Vec<std::path::PathBuf>, ico: std::path::PathBuf, windows: Vec<isize>) -> std::thread::JoinHandle<()> {
    static WANTED: std::sync::Mutex<Option<std::path::PathBuf>> = std::sync::Mutex::new(None);
    static BUSY: std::sync::Mutex<()> = std::sync::Mutex::new(());
    if let Ok(mut wanted) = WANTED.lock() {
        *wanted = Some(ico);
    }
    std::thread::spawn(move || {
        use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
        let _one_at_a_time = BUSY.lock();
        let Some(ico) = WANTED.lock().ok().and_then(|w| w.clone()) else { return };
        let Ok(exe) = std::env::current_exe() else { return };
        // SAFETY: COM n'est initialisé que pour ce fil, qui s'arrête juste après.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        }
        let mut changed = false;
        for link in links.iter().filter(|l| l.exists()) {
            changed |= set_shortcut_icon(link, &exe, &ico).unwrap_or(false);
        }
        if changed {
            let _ = refresh_taskbar_buttons(&windows);
        }
    })
}

/// Retire puis remet le bouton de chaque fenêtre affichée : sans ça, la barre des tâches ne relit l'icône qu'au prochain lancement.
#[cfg(windows)]
fn refresh_taskbar_buttons(windows: &[isize]) -> windows::core::Result<()> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
    use windows::Win32::UI::Shell::{ITaskbarList, TaskbarList};
    use windows_sys::Win32::UI::WindowsAndMessaging::IsWindowVisible;
    // SAFETY: COM est initialisé sur ce fil ; une fenêtre fermée entre-temps n'est plus visible, ou l'appel échoue.
    unsafe {
        let bar: ITaskbarList = CoCreateInstance(&TaskbarList, None, CLSCTX_INPROC_SERVER)?;
        bar.HrInit()?;
        for w in windows.iter().map(|w| *w as *mut c_void).filter(|w| IsWindowVisible(*w) != 0) {
            bar.DeleteTab(HWND(w))?;
            bar.AddTab(HWND(w))?;
        }
    }
    Ok(())
}

/// `Ok(true)` : raccourci changé.
#[cfg(windows)]
fn set_shortcut_icon(link: &std::path::Path, exe: &std::path::Path, ico: &std::path::Path) -> windows::core::Result<bool> {
    use windows::core::{Interface, PCWSTR};
    use windows::Win32::System::Com::{CoCreateInstance, IPersistFile, CLSCTX_INPROC_SERVER, STGM_READWRITE};
    use windows::Win32::UI::Shell::{IShellLinkW, SHChangeNotify, ShellLink, SHCNE_UPDATEITEM, SHCNF_PATHW};
    let (link, ico) = (wide(link), wide(ico));
    let text = |b: &[u16]| String::from_utf16_lossy(&b[..b.iter().position(|c| *c == 0).unwrap_or(b.len())]);
    // SAFETY: textes finis par zéro, vivants jusqu'au retour ; COM est initialisé sur ce fil.
    unsafe {
        let shell: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
        let file: IPersistFile = shell.cast()?;
        file.Load(PCWSTR(link.as_ptr()), STGM_READWRITE)?;
        let (mut target, mut now, mut index) = ([0u16; 1024], [0u16; 1024], 0);
        shell.GetPath(&mut target, std::ptr::null_mut(), 0)?;
        shell.GetIconLocation(&mut now, &mut index)?;
        if !text(&target).eq_ignore_ascii_case(&exe.to_string_lossy()) || text(&now) == text(&ico) {
            return Ok(false);
        }
        shell.SetIconLocation(PCWSTR(ico.as_ptr()), 0)?;
        file.Save(PCWSTR(link.as_ptr()), true)?;
        SHChangeNotify(SHCNE_UPDATEITEM, SHCNF_PATHW, Some(link.as_ptr().cast()), None);
    }
    Ok(true)
}

#[cfg(all(test, windows))]
mod icon_tests {
    use super::*;
    use windows::core::{Interface, PCWSTR};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, IPersistFile, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{IShellLinkW, ShellLink};

    fn ico() -> std::path::PathBuf {
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../src-tauri/icons/app-white.ico")
    }

    #[test]
    fn window_gets_both_icons() {
        use windows_sys::Win32::UI::WindowsAndMessaging::{SendMessageW, ICON_BIG, ICON_SMALL, WM_GETICON};
        let hwnd = create_helper_hwnd().unwrap();
        set_window_icon(hwnd, &ico());
        for kind in [ICON_SMALL, ICON_BIG] {
            // SAFETY: fenêtre créée par ce test, sur ce fil.
            assert_ne!(unsafe { SendMessageW(hwnd, WM_GETICON, kind as usize, 0) }, 0);
        }
    }

    #[test]
    fn only_our_shortcut_changes() {
        let dir = std::env::temp_dir().join(format!("dz-icon-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (link, exe) = (dir.join("essai.lnk"), std::env::current_exe().unwrap());
        // SAFETY: COM initialisé sur ce fil ; textes finis par zéro et vivants pendant les appels.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let shell: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).unwrap();
            shell.SetPath(PCWSTR(wide(&exe).as_ptr())).unwrap();
            shell.cast::<IPersistFile>().unwrap().Save(PCWSTR(wide(&link).as_ptr()), true).unwrap();
        }
        assert!(!set_shortcut_icon(&link, std::path::Path::new("C:/autre.exe"), &ico()).unwrap());
        assert!(set_shortcut_icon(&link, &exe, &ico()).unwrap());
        assert!(!set_shortcut_icon(&link, &exe, &ico()).unwrap(), "déjà posée : rien à refaire");
        std::fs::remove_dir_all(&dir).unwrap();
    }
}

#[cfg(windows)]
fn wide(path: &std::path::Path) -> Vec<u16> {
    use std::os::windows::ffi::OsStrExt;
    path.as_os_str().encode_wide().chain(Some(0)).collect()
}

/// Fenêtre qu'on ne voit nulle part : entièrement recouverte par d'autres, ou sur un autre bureau virtuel. WebView2 ne le dit pas à la
/// page (elle se croit visible), contrairement au moteur web de macOS. Dans le doute, `false` : une animation continue pour rien,
/// plutôt qu'une page figée sous les yeux. Mêmes règles que Chrome pour les fenêtres qui laissent voir à travers.
#[cfg(windows)]
pub fn window_covered(hwnd: *mut c_void) -> bool {
    use windows_sys::Win32::Foundation::{HWND, RECT};
    use windows_sys::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS};
    use windows_sys::Win32::Graphics::Gdi::{CombineRgn, CreateRectRgnIndirect, DeleteObject, GetWindowRgnBox, SetRectRgn, NULLREGION, RGN_AND, RGN_DIFF};
    use windows_sys::Win32::UI::WindowsAndMessaging::*;
    // SAFETY: lectures seules ; une fenêtre fermée entre-temps fait échouer l'appel, sans plus. Les régions sont rendues à la fin.
    unsafe {
        let cloaked = |w: HWND| {
            let mut v = 0u32;
            DwmGetWindowAttribute(w, DWMWA_CLOAKED as u32, (&mut v as *mut u32).cast(), 4) == 0 && v != 0
        };
        // Bords visibles, sans l'ombre ni les marges invisibles de redimensionnement.
        let bounds = |w: HWND| {
            let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
            (DwmGetWindowAttribute(w, DWMWA_EXTENDED_FRAME_BOUNDS as u32, (&mut r as *mut RECT).cast(), size_of::<RECT>() as u32) == 0).then_some(r)
        };
        let opaque = |w: HWND| {
            let style = GetWindowLongW(w, GWL_EXSTYLE) as u32;
            let (mut key, mut alpha, mut flags) = (0, 0, 0);
            let mut region = RECT { left: 0, top: 0, right: 0, bottom: 0 };
            IsWindowVisible(w) != 0 && IsIconic(w) == 0 && style & (WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW) == 0
                && (style & WS_EX_LAYERED == 0 || GetLayeredWindowAttributes(w, &mut key, &mut alpha, &mut flags) != 0 && flags == LWA_ALPHA && alpha == 255)
                && GetWindowRgnBox(w, &mut region) == 0 && !cloaked(w)
        };
        if IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 || GetForegroundWindow() == hwnd {
            return false; // cachée ou réduite : la page le sait déjà
        }
        if cloaked(hwnd) {
            return true;
        }
        let Some(mine) = bounds(hwnd) else { return false };
        // Ce qui dépasse des écrans ne se voit pas non plus.
        let (x, y) = (GetSystemMetrics(SM_XVIRTUALSCREEN), GetSystemMetrics(SM_YVIRTUALSCREEN));
        let (seen, other) = (CreateRectRgnIndirect(&mine), CreateRectRgnIndirect(&mine));
        SetRectRgn(other, x, y, x + GetSystemMetrics(SM_CXVIRTUALSCREEN), y + GetSystemMetrics(SM_CYVIRTUALSCREEN));
        CombineRgn(seen, seen, other, RGN_AND);
        let mut covered = false;
        // De la fenêtre juste au-dessus jusqu'à celle du dessus. Nombre limité : l'ordre peut changer pendant la lecture.
        let mut w = GetWindow(hwnd, GW_HWNDPREV);
        for _ in 0..2000 {
            if w.is_null() || covered {
                break;
            }
            if let Some(r) = opaque(w).then(|| bounds(w)).flatten() {
                SetRectRgn(other, r.left, r.top, r.right, r.bottom);
                covered = CombineRgn(seen, seen, other, RGN_DIFF) == NULLREGION;
            }
            w = GetWindow(w, GW_HWNDPREV);
        }
        DeleteObject(seen);
        DeleteObject(other);
        covered
    }
}

// ------------------------------------------------------------ volume principal du système

/// Volume principal du système (0.0 à 1.0) ; `None` si indisponible. Windows : Core Audio (périphérique de lecture par défaut) ;
/// macOS : CoreAudio. Appel léger mais à éviter dans une boucle serrée.
#[cfg(windows)]
pub fn system_volume() -> Option<f32> {
    // SAFETY: appels COM standards ; l'interface est libérée à la fin de la fonction.
    unsafe { win_volume::endpoint()?.GetMasterVolumeLevelScalar().ok() }
}

/// Règle le volume principal du système (0.0 à 1.0). Renvoie `false` si impossible.
#[cfg(windows)]
pub fn set_system_volume(v: f32) -> bool {
    // SAFETY: idem ; le pointeur de contexte d'événement est nul (permis par l'API).
    unsafe { win_volume::endpoint().is_some_and(|e| e.SetMasterVolumeLevelScalar(v.clamp(0.0, 1.0), std::ptr::null()).is_ok()) }
}

/// Windows : `on_volume` est appelé quand le volume principal change (touches, mélangeur, autre sortie par défaut), et
/// `on_default` quand la sortie par défaut change. Windows prévient lui-même : plus aucun relevé régulier. Renvoie
/// `false` si Windows refuse (le relevé régulier reste alors en place).
#[cfg(windows)]
pub fn watch_audio(on_volume: impl Fn() + Send + Sync + 'static, on_default: impl Fn() + Send + Sync + 'static) -> bool {
    win_watch::start(std::sync::Arc::new(on_volume), std::sync::Arc::new(on_default))
}

#[cfg(windows)]
mod win_watch {
    use std::sync::{mpsc, Arc, Mutex};
    use windows::core::{implement, Result, PCWSTR};
    use windows::Win32::Foundation::PROPERTYKEY;
    use windows::Win32::Media::Audio::Endpoints::{IAudioEndpointVolume, IAudioEndpointVolumeCallback, IAudioEndpointVolumeCallback_Impl};
    use windows::Win32::Media::Audio::{
        eConsole, eRender, EDataFlow, ERole, IMMDeviceEnumerator, IMMNotificationClient, IMMNotificationClient_Impl, MMDeviceEnumerator,
        AUDIO_VOLUME_NOTIFICATION_DATA, DEVICE_STATE,
    };
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};

    type Callback = Arc<dyn Fn() + Send + Sync>;

    /// Volume de la sortie par défaut changé.
    #[implement(IAudioEndpointVolumeCallback)]
    struct VolumeWatch(Callback);

    impl IAudioEndpointVolumeCallback_Impl for VolumeWatch_Impl {
        fn OnNotify(&self, _data: *mut AUDIO_VOLUME_NOTIFICATION_DATA) -> Result<()> {
            (self.0)();
            Ok(())
        }
    }

    /// Sortie par défaut changée : prévient l'app et fait suivre le volume sur la nouvelle sortie.
    #[implement(IMMNotificationClient)]
    struct DeviceWatch {
        moved: Mutex<mpsc::Sender<()>>,
        on_default: Callback,
    }

    impl IMMNotificationClient_Impl for DeviceWatch_Impl {
        fn OnDeviceStateChanged(&self, _id: &PCWSTR, _state: DEVICE_STATE) -> Result<()> {
            Ok(())
        }
        fn OnDeviceAdded(&self, _id: &PCWSTR) -> Result<()> {
            Ok(())
        }
        fn OnDeviceRemoved(&self, _id: &PCWSTR) -> Result<()> {
            Ok(())
        }
        fn OnDefaultDeviceChanged(&self, flow: EDataFlow, role: ERole, _id: &PCWSTR) -> Result<()> {
            if flow == eRender && role == eConsole {
                (self.on_default)();
                if let Ok(tx) = self.moved.lock() {
                    let _ = tx.send(());
                }
            }
            Ok(())
        }
        fn OnPropertyValueChanged(&self, _id: &PCWSTR, _key: &PROPERTYKEY) -> Result<()> {
            Ok(())
        }
    }

    /// Fil dédié qui garde les abonnements toute la vie de l'app, et qui passe le suivi du volume sur chaque nouvelle
    /// sortie par défaut.
    pub(super) fn start(on_volume: Callback, on_default: Callback) -> bool {
        let (ready_tx, ready_rx) = mpsc::channel();
        let spawned = std::thread::Builder::new().name("dz-audiowatch".into()).spawn(move || {
            // SAFETY: appels COM standards sur ce fil (initialisé en multithread) ; les objets vivent jusqu'à la fin du fil.
            unsafe {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
                let Ok(enumerator) = CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL) else {
                    let _ = ready_tx.send(false);
                    return;
                };
                let (tx, rx) = mpsc::channel();
                let client: IMMNotificationClient = DeviceWatch { moved: Mutex::new(tx), on_default }.into();
                if enumerator.RegisterEndpointNotificationCallback(&client).is_err() {
                    let _ = ready_tx.send(false);
                    return;
                }
                let callback: IAudioEndpointVolumeCallback = VolumeWatch(on_volume.clone()).into();
                let mut volume = follow(&enumerator, &callback);
                let _ = ready_tx.send(true);
                while rx.recv().is_ok() {
                    if let Some(old) = volume.take() {
                        let _ = old.UnregisterControlChangeNotify(&callback);
                    }
                    volume = follow(&enumerator, &callback);
                    on_volume(); // autre sortie : son volume est peut-être différent
                }
            }
        });
        spawned.is_ok() && ready_rx.recv().unwrap_or(false)
    }

    /// Abonnement au volume de la sortie par défaut actuelle.
    unsafe fn follow(enumerator: &IMMDeviceEnumerator, callback: &IAudioEndpointVolumeCallback) -> Option<IAudioEndpointVolume> {
        let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole).ok()?;
        let volume: IAudioEndpointVolume = device.Activate(CLSCTX_ALL, None).ok()?;
        volume.RegisterControlChangeNotify(callback).ok()?;
        Some(volume)
    }
}

#[cfg(windows)]
mod win_volume {
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{eConsole, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};

    /// Contrôle du volume du périphérique de lecture par défaut.
    pub(super) unsafe fn endpoint() -> Option<IAudioEndpointVolume> {
        // Le thread est peut-être déjà initialisé (autre mode COM) : l'erreur éventuelle est sans conséquence.
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
        let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole).ok()?;
        device.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None).ok()
    }
}

/// Photo HEIC (iPhone) que le moteur de la fenêtre ne sait pas lire : lue par Windows (extension « Extensions d'image
/// HEIF » de Microsoft, rien n'est ajouté à l'app), réduite pour que son petit côté fasse au plus `short_side` px, et
/// rendue en PNG (sans perte). `None` : extension absente ou fichier illisible.
#[cfg(windows)]
pub fn heic_to_png(data: &[u8], short_side: u32) -> Option<Vec<u8>> {
    // SAFETY: appels COM sur des objets créés et gardés dans la fonction ; tampons de la bonne taille.
    unsafe { win_image::heic_to_png(data, short_side).ok() }
}

#[cfg(not(windows))]
pub fn heic_to_png(_data: &[u8], _short_side: u32) -> Option<Vec<u8>> {
    None
}

#[cfg(windows)]
mod win_image {
    use windows::core::{Error, Result};
    use windows::Win32::Foundation::E_FAIL;
    use windows::Win32::Graphics::Imaging::*;
    use windows::Win32::System::Com::StructuredStorage::CreateStreamOnHGlobal;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, STATFLAG_NONAME, STREAM_SEEK_SET};

    pub(super) unsafe fn heic_to_png(data: &[u8], short_side: u32) -> Result<Vec<u8>> {
        // Le thread est peut-être déjà initialisé (autre mode COM) : l'erreur éventuelle est sans conséquence.
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let factory: IWICImagingFactory = CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER)?;
        let input = factory.CreateStream()?;
        input.InitializeFromMemory(data)?;
        // Le décodeur HEIF de Windows applique la rotation enregistrée dans la photo (portrait reste portrait).
        let decoder = factory.CreateDecoderFromStream(&input, std::ptr::null(), WICDecodeMetadataCacheOnDemand)?;
        let frame = decoder.GetFrame(0)?;
        let (mut w, mut h) = (0u32, 0u32);
        frame.GetSize(&mut w, &mut h)?;
        let k = (short_side as f64 / w.min(h).max(1) as f64).min(1.0);
        let scaler = factory.CreateBitmapScaler()?;
        scaler.Initialize(&frame, ((w as f64 * k).round() as u32).max(1), ((h as f64 * k).round() as u32).max(1), WICBitmapInterpolationModeHighQualityCubic)?;
        let output = CreateStreamOnHGlobal(Default::default(), true)?;
        let encoder = factory.CreateEncoder(&GUID_ContainerFormatPng, std::ptr::null())?;
        encoder.Initialize(&output, WICBitmapEncoderNoCache)?;
        let mut target = None;
        encoder.CreateNewFrame(&mut target, std::ptr::null_mut())?;
        let target = target.ok_or_else(|| Error::from(E_FAIL))?;
        target.Initialize(None)?;
        target.WriteSource(&scaler, std::ptr::null())?;
        target.Commit()?;
        encoder.Commit()?;
        let mut stat = Default::default();
        output.Stat(&mut stat, STATFLAG_NONAME)?;
        output.Seek(0, STREAM_SEEK_SET, None)?;
        let mut png = vec![0u8; stat.cbSize as usize];
        let mut read = 0u32;
        output.Read(png.as_mut_ptr().cast(), png.len() as u32, Some(&mut read)).ok()?;
        png.truncate(read as usize);
        Ok(png)
    }
}

/// macOS : CoreAudio (volume principal de la sortie par défaut, celui des touches du clavier), quelques microsecondes.
/// Avant : un processus `osascript` lancé à chaque lecture et à chaque réglage (jusqu'à 25 par seconde en faisant glisser
/// le curseur). Il reste en secours si la sortie ne se laisse pas lire ainsi.
#[cfg(target_os = "macos")]
pub fn system_volume() -> Option<f32> {
    // Sortie connue de CoreAudio mais sans volume réglable (HDMI, certains DAC USB) : `osascript` n'en saurait pas plus,
    // et un processus lancé à chaque notification les retardait toutes.
    if mac_volume::has_device() {
        return mac_volume::get();
    }
    mac_volume::get().or_else(|| {
        let out = std::process::Command::new("osascript").args(["-e", "output volume of (get volume settings)"]).output().ok()?;
        let n: f32 = String::from_utf8_lossy(&out.stdout).trim().parse().ok()?; // « missing value » si le périphérique n'a pas de volume
        Some((n / 100.0).clamp(0.0, 1.0))
    })
}

#[cfg(target_os = "macos")]
pub fn set_system_volume(v: f32) -> bool {
    // Sortie sans volume réglable : refusé (le volume interne prend le relais). `osascript` répondait « réussi » sans
    // rien faire : le curseur n'agissait plus et le son restait au maximum.
    if mac_volume::has_device() {
        return mac_volume::set(v.clamp(0.0, 1.0));
    }
    let n = (v.clamp(0.0, 1.0) * 100.0).round() as u32;
    let script = format!("set volume output volume {n}");
    std::process::Command::new("osascript").arg("-e").arg(script).status().is_ok_and(|s| s.success())
}

/// macOS : `on_change` est appelé (sur un fil de CoreAudio) quand le volume principal change (touches, Centre de
/// contrôle, autre app) ou quand la sortie par défaut change. Remplace le relevé régulier : aucun réveil sans changement.
/// Un nouvel appel remplace le précédent `on_change`. `false` : impossible, il faut relever le volume soi-même.
#[cfg(target_os = "macos")]
pub fn watch_system_volume(on_change: impl Fn() + Send + Sync + 'static) -> bool {
    mac_volume::watch(Box::new(on_change))
}

/// Une sortie audio est connue de CoreAudio (même si son volume n'est pas réglable : HDMI, certains DAC USB).
#[cfg(target_os = "macos")]
pub fn has_output_device() -> bool {
    mac_volume::has_device()
}

#[cfg(target_os = "macos")]
mod mac_volume {
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
    use std::sync::Mutex;

    #[repr(C)]
    struct Address {
        selector: u32,
        scope: u32,
        element: u32,
    }

    type Listener = unsafe extern "C" fn(object: u32, count: u32, addresses: *const Address, client: *mut c_void) -> i32;

    #[link(name = "CoreAudio", kind = "framework")]
    extern "C" {
        fn AudioObjectGetPropertyData(object: u32, address: *const Address, qualifier_size: u32, qualifier: *const c_void, size: *mut u32, data: *mut c_void) -> i32;
        fn AudioObjectAddPropertyListener(object: u32, address: *const Address, listener: Listener, client: *mut c_void) -> i32;
    }

    // Volume « principal » d'une sortie (celui de macOS, quel que soit le nombre de canaux) : services d'AudioToolbox.
    #[link(name = "AudioToolbox", kind = "framework")]
    extern "C" {
        fn AudioHardwareServiceGetPropertyData(object: u32, address: *const Address, qualifier_size: u32, qualifier: *const c_void, size: *mut u32, data: *mut c_void) -> i32;
        fn AudioHardwareServiceSetPropertyData(object: u32, address: *const Address, qualifier_size: u32, qualifier: *const c_void, size: u32, data: *const c_void) -> i32;
        fn AudioHardwareServiceAddPropertyListener(object: u32, address: *const Address, listener: Listener, client: *mut c_void) -> i32;
        fn AudioHardwareServiceRemovePropertyListener(object: u32, address: *const Address, listener: Listener, client: *mut c_void) -> i32;
    }

    const fn code(s: &[u8; 4]) -> u32 {
        u32::from_be_bytes(*s)
    }
    const SYSTEM_OBJECT: u32 = 1; // kAudioObjectSystemObject
    const DEFAULT_OUTPUT: Address = Address { selector: code(b"dOut"), scope: code(b"glob"), element: 0 };
    const MAIN_VOLUME: Address = Address { selector: code(b"vmvc"), scope: code(b"outp"), element: 0 };

    fn default_device() -> Option<u32> {
        let mut id: u32 = 0;
        let mut size = std::mem::size_of::<u32>() as u32;
        // SAFETY: lecture d'un AudioObjectID (u32) dans une variable de la bonne taille.
        let status = unsafe { AudioObjectGetPropertyData(SYSTEM_OBJECT, &DEFAULT_OUTPUT, 0, std::ptr::null(), &mut size, (&mut id as *mut u32).cast()) };
        (status == 0 && id != 0).then_some(id)
    }

    pub(super) fn has_device() -> bool {
        default_device().is_some()
    }

    pub(super) fn get() -> Option<f32> {
        let device = default_device()?;
        let mut v: f32 = 0.0;
        let mut size = std::mem::size_of::<f32>() as u32;
        // SAFETY: lecture d'un Float32 dans une variable de la bonne taille.
        let status = unsafe { AudioHardwareServiceGetPropertyData(device, &MAIN_VOLUME, 0, std::ptr::null(), &mut size, (&mut v as *mut f32).cast()) };
        (status == 0).then(|| v.clamp(0.0, 1.0))
    }

    pub(super) fn set(v: f32) -> bool {
        let Some(device) = default_device() else { return false };
        // SAFETY: écriture d'un Float32 lu depuis une variable vivante pendant l'appel.
        unsafe { AudioHardwareServiceSetPropertyData(device, &MAIN_VOLUME, 0, std::ptr::null(), std::mem::size_of::<f32>() as u32, (&v as *const f32).cast()) == 0 }
    }

    type Callback = Box<dyn Fn() + Send + Sync>;
    static CALLBACK: Mutex<Option<Callback>> = Mutex::new(None);
    /// Sortie dont le volume est suivi (0 : aucune).
    static WATCHED: AtomicU32 = AtomicU32::new(0);
    static INSTALLED: AtomicBool = AtomicBool::new(false);

    unsafe extern "C" fn changed(_object: u32, _count: u32, _addresses: *const Address, _client: *mut c_void) -> i32 {
        if let Ok(cb) = CALLBACK.lock() {
            if let Some(cb) = cb.as_ref() {
                cb();
            }
        }
        0
    }

    /// Autre sortie par défaut : le suivi passe sur elle, et le volume affiché est relu.
    unsafe extern "C" fn default_changed(_object: u32, _count: u32, _addresses: *const Address, _client: *mut c_void) -> i32 {
        follow_default();
        // SAFETY: même contrat que `changed`.
        unsafe { changed(0, 0, std::ptr::null(), std::ptr::null_mut()) }
    }

    fn follow_default() {
        let device = default_device().unwrap_or(0);
        let old = WATCHED.swap(device, Ordering::AcqRel);
        if old == device {
            return;
        }
        // SAFETY: écouteurs enregistrés avec la même fonction et le même pointeur (nul) ; un retrait refusé est sans effet.
        unsafe {
            if old != 0 {
                AudioHardwareServiceRemovePropertyListener(old, &MAIN_VOLUME, changed, std::ptr::null_mut());
            }
            if device != 0 && AudioHardwareServiceAddPropertyListener(device, &MAIN_VOLUME, changed, std::ptr::null_mut()) != 0 {
                WATCHED.store(0, Ordering::Release);
            }
        }
    }

    pub(super) fn watch(on_change: Callback) -> bool {
        if let Ok(mut cb) = CALLBACK.lock() {
            *cb = Some(on_change);
        }
        if INSTALLED.swap(true, Ordering::AcqRel) {
            return true;
        }
        // SAFETY: fonction de rappel `extern "C"` statique, pointeur client nul.
        if unsafe { AudioObjectAddPropertyListener(SYSTEM_OBJECT, &DEFAULT_OUTPUT, default_changed, std::ptr::null_mut()) } != 0 {
            INSTALLED.store(false, Ordering::Release);
            return false;
        }
        // Sortie actuelle sans volume réglable (HDMI…) : rien à suivre pour l'instant, le suivi passera sur la prochaine sortie
        // par défaut. Avant, l'écouteur de sortie était réinstallé à l'appel suivant (notifications en double) et un relevé
        // régulier tournait en plus.
        follow_default();
        true
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn system_volume() -> Option<f32> {
    None
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn set_system_volume(_v: f32) -> bool {
    false
}

#[cfg(all(test, windows))]
mod image_tests {
    use super::*;

    #[test]
    fn unreadable_data_gives_none() {
        assert!(heic_to_png(b"pas une image", 600).is_none());
    }

    /// Photo réelle (extension HEIF de Windows installée) : `DZ_HEIC=photo.heic cargo test -p dz-os heic -- --ignored`.
    #[test]
    #[ignore]
    fn heic_becomes_a_smaller_png() {
        let path = std::env::var("DZ_HEIC").expect("DZ_HEIC : chemin d'une photo HEIC");
        let png = heic_to_png(&std::fs::read(path).unwrap(), 600).expect("HEIC lu par Windows");
        assert_eq!(&png[1..4], b"PNG");
        let size = |at: usize| u32::from_be_bytes(png[at..at + 4].try_into().unwrap());
        let (w, h) = (size(16), size(20));
        assert_eq!(w.min(h), 600, "petit côté réduit à 600 px ({w} x {h})");
    }
}

#[cfg(test)]
mod volume_tests {
    use super::*;

    /// Les tests changent le volume réel du système : l'un après l'autre. En même temps, chacun relisait le volume changé
    /// par l'autre (échec au hasard), et le volume pouvait rester décalé de 2 %.
    static SYSTEM_VOLUME: std::sync::Mutex<()> = std::sync::Mutex::new(());

    /// Sur une machine avec une sortie audio : la lecture donne une valeur valide et un petit réglage est relu (puis restauré).
    #[test]
    fn system_volume_round_trip() {
        let _turn = SYSTEM_VOLUME.lock().unwrap_or_else(|e| e.into_inner());
        let Some(original) = system_volume() else {
            eprintln!("pas de volume système lisible : test ignoré");
            return;
        };
        assert!((0.0..=1.0).contains(&original), "volume hors limites : {original}");
        let target = if original > 0.5 { original - 0.02 } else { original + 0.02 };
        assert!(set_system_volume(target), "réglage refusé");
        let read = system_volume().unwrap();
        assert!((read - target).abs() < 0.02, "relu {read}, demandé {target}");
        assert!(set_system_volume(original));
        let back = system_volume().unwrap();
        assert!((back - original).abs() < 0.02, "volume non restauré : {back} au lieu de {original}");
    }

    /// Windows prévient bien l'app d'un changement du volume principal (réglé ici de 2 %, puis remis).
    #[cfg(windows)]
    #[test]
    fn volume_changes_are_notified() {
        let _turn = SYSTEM_VOLUME.lock().unwrap_or_else(|e| e.into_inner());
        use std::sync::atomic::{AtomicUsize, Ordering};
        let Some(original) = system_volume() else {
            eprintln!("pas de volume système lisible : test ignoré");
            return;
        };
        static CALLS: AtomicUsize = AtomicUsize::new(0);
        assert!(watch_audio(|| { CALLS.fetch_add(1, Ordering::SeqCst); }, || {}), "abonnement refusé");
        let target = if original > 0.5 { original - 0.02 } else { original + 0.02 };
        assert!(set_system_volume(target));
        let start = std::time::Instant::now();
        while CALLS.load(Ordering::SeqCst) == 0 && start.elapsed() < std::time::Duration::from_secs(2) {
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        assert!(set_system_volume(original));
        assert!(CALLS.load(Ordering::SeqCst) > 0, "aucune notification de volume");
    }

    /// De vraies petites fenêtres, montrées une seconde en haut à gauche : à lancer à la main (`--ignored`).
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn a_window_is_covered_only_when_nothing_of_it_shows() {
        use windows_sys::Win32::UI::WindowsAndMessaging::*;
        let class: Vec<u16> = "STATIC\0".encode_utf16().collect();
        // SAFETY: fenêtres de ce test, créées, déplacées et détruites sur ce fil.
        unsafe {
            let open = |style: u32, x, w| {
                let h = CreateWindowExW(style | WS_EX_NOACTIVATE | WS_EX_TOPMOST, class.as_ptr(), class.as_ptr(), WS_POPUP, x, 40, w, 120,
                    std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null());
                ShowWindow(h, SW_SHOWNOACTIVATE);
                h
            };
            let mine = open(0, 40, 200);
            let now = |what: &str, want: bool| {
                std::thread::sleep(std::time::Duration::from_millis(60));
                assert_eq!(window_covered(mine), want, "{what}");
            };
            now("seule", false);
            let over = open(0, 140, 200);
            now("à moitié recouverte", false);
            let left = open(0, 40, 100);
            now("recouverte par deux fenêtres côte à côte", true);
            SetWindowPos(left, std::ptr::null_mut(), 40, 40, 90, 120, SWP_NOZORDER | SWP_NOACTIVATE);
            now("une bande de 10 pixels visible", false);
            ShowWindow(left, SW_HIDE);
            SetWindowPos(over, std::ptr::null_mut(), 30, 30, 260, 160, SWP_NOZORDER | SWP_NOACTIVATE);
            now("recouverte par une plus grande", true);
            SetWindowLongW(over, GWL_EXSTYLE, GetWindowLongW(over, GWL_EXSTYLE) | WS_EX_LAYERED as i32);
            SetLayeredWindowAttributes(over, 0, 128, LWA_ALPHA);
            now("par une fenêtre transparente", false);
            SetLayeredWindowAttributes(over, 0, 255, LWA_ALPHA);
            now("la même, opaque", true);
            SetWindowPos(mine, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            now("repassée devant", false);
            SetWindowPos(over, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            now("de nouveau derrière", true);
            let start = std::time::Instant::now();
            for _ in 0..200 {
                window_covered(mine);
            }
            println!("durée d'un contrôle : {:?}", start.elapsed() / 200);
            for h in [mine, over, left] {
                DestroyWindow(h);
            }
        }
    }
}
