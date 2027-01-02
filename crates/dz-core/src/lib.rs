//! Acteur `Player` : seul propriétaire de la file d'attente et de la logique de lecture.
//! L'UI envoie des commandes ; l'état de lecture est lu via des atomiques (`Shared`).

use std::collections::HashMap;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use dz_api::{format_label, Cipher, DeezerClient, ListenContext, Quality, TrackInfo};
use dz_audio::{Engine, EngineEvent, MediaSource, Shared};
use dz_stream::{ChunkDecryptor, Passthrough, Spliced, StreamCancel, StreamReader};
use tokio::runtime::Handle;
use tokio::sync::mpsc::{self, UnboundedSender};
use tokio::sync::Notify;

/// État de lecture consultable à tout moment (par exemple quand la fenêtre est rouverte depuis l'icône).
#[derive(Debug, Clone, Default, Serialize)]
pub struct Snapshot {
    pub queue: Vec<TrackInfo>,
    pub index: usize,
    pub current: Option<TrackInfo>,
    /// Volume courant (0.0 à 1.0).
    pub volume: f32,
    /// Le Flow est en cours (file continue renouvelée automatiquement).
    pub flow: bool,
    /// Origine de la file en cours, envoyée avec ses écoutes (voir `ListenContext`).
    pub context: Option<ListenContext>,
}

/// Mode de répétition.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RepeatMode {
    Off,
    /// Répète toute la file.
    All,
    /// Répète le titre en cours.
    One,
}

mod listens;
pub use listens::set_listen_store;

/// Le rapport d'écoute n'est pas arrivé chez Deezer : pas de connexion, limite de requêtes, session à rouvrir. Il peut
/// être renvoyé sans risque de compter l'écoute deux fois (après un délai dépassé, il a pu arriver : pas renvoyé).
fn not_delivered(e: &dz_api::DeezerError) -> bool {
    match e {
        // Réponse « trop de requêtes » (429) ou serveur indisponible (502, 503, 504) : Deezer n'a pas traité l'écoute,
        // on peut la renvoyer sans doublon. Pas 500 : la requête a pu être traitée en partie.
        dz_api::DeezerError::Http(h) => {
            // Réponse illisible : en pratique une page de portail Wi-Fi (la requête n'est jamais arrivée chez Deezer).
            // Avant, l'écoute était tenue pour envoyée et effacée.
            // Seulement une réponse complète qui n'est pas du JSON (page de portail) : une coupure en pleine réponse est
            // aussi classée « décodage » par reqwest, et Deezer avait alors peut-être déjà compté l'écoute.
            let portal_page = h.is_decode() && std::error::Error::source(h).is_some_and(|s| s.is::<serde_json::Error>());
            h.is_connect() || portal_page || h.status().is_some_and(|s| matches!(s.as_u16(), 429 | 502 | 503 | 504))
        }
        dz_api::DeezerError::Gateway(g) => g.to_ascii_uppercase().contains("QUOTA"),
        dz_api::DeezerError::InvalidArl | dz_api::DeezerError::SessionExpired | dz_api::DeezerError::Unreachable => true,
        _ => false,
    }
}

/// Identifiant des sources locales (fichier / URL de test).
pub const LOCAL_ID: i64 = i64::MAX;

/// Fournit (si disponible) le déchiffreur pour un titre. Voir `dz_stream::ChunkDecryptor`.
pub type DecryptorFactory = Arc<dyn Fn(i64) -> Option<Arc<dyn ChunkDecryptor>> + Send + Sync>;

#[derive(Debug, Clone)]
pub enum PlayerCmd {
    /// Lance une file de titres (les infos affichables voyagent avec : pas de requête par titre), lancée depuis `context`.
    /// `ordered` : dernière écoute reprise, déjà dans son ordre aléatoire ; elle n'est pas mélangée de nouveau.
    PlayQueue { tracks: Vec<TrackInfo>, index: usize, context: Option<ListenContext>, ordered: bool },
    /// Lance le Flow : une file « infinie » qui se renouvelle toute seule (Deezer n'en renvoie que 12 à la fois).
    PlayFlow { tracks: Vec<TrackInfo>, context: Option<ListenContext> },
    /// (interne) Nouveaux titres du Flow reçus en arrière-plan ; liste vide = la demande a échoué.
    FlowMore { tracks: Vec<TrackInfo> },
    /// Réglages du Flow changés : le titre en cours et ceux ajoutés à la main restent, la suite est remplacée.
    FlowRenew { tracks: Vec<TrackInfo> },
    /// (interne) Fiche complète d'un titre redemandée en arrière-plan (tous les artistes crédités).
    Enrich { info: TrackInfo },
    /// (interne) Fiches des titres suivants reçues en une seule demande (voir `enrich_ahead`), en un seul message.
    EnrichMany { infos: Vec<TrackInfo> },
    /// (interne) Pochette d'un titre remplacée : celle donnée par Deezer n'existait plus (voir `check_cover`).
    CoverFixed { id: i64, cover: String },
    /// Ajoute à la fin de la file, ou juste après le titre en cours (`next`).
    QueueAdd { tracks: Vec<TrackInfo>, next: bool },
    /// « Lire à partir de » : le titre en cours continue, puis `tracks` dans l'ordre (la suite de la file est remplacée),
    /// lancés depuis `context`.
    ContinueWith { tracks: Vec<TrackInfo>, context: Option<ListenContext> },
    /// Épisodes de podcast à reprendre là où ils en étaient (numéro décalé, position en ms), au départ de chacun.
    ResumeAt { positions: Vec<(i64, u64)> },
    /// `id` : le titre que l'interface montrait à cette place (la file a pu changer depuis, voir `Actor::place_of`).
    QueueRemove { index: usize, id: i64 },
    QueueMove { from: usize, to: usize, id: i64 },
    QueuePlay { index: usize, id: i64 },
    PlayFile { path: String },
    PlayUrl { url: String },
    Pause,
    Resume,
    Seek { ms: u64 },
    Next,
    Prev,
    Stop,
    /// Choisit le périphérique de sortie audio (`None` = celui du système).
    OutputDevice(Option<String>),
    /// Rouvre la sortie audio actuelle à la même position (iOS, après une interruption).
    ReopenOutput,
    /// Ferme le titre en cours : arrêt, file vidée, rien à reprendre (contrairement à `Stop`).
    Close,
    /// Le réseau est revenu : la musique qui l'attend repart tout de suite (voir `Actor::net_wait`).
    NetworkBack,
    Volume(f32),
    /// Change la qualité ; la piste en cours est rechargée à la même position.
    Quality(Quality),
    Shuffle(bool),
    Repeat(RepeatMode),
    /// (interne) Écoutes reçues par Deezer (`done`) ; `failed` : envoi interrompu, nouvel essai plus tard.
    ListensSent { done: Vec<(i64, u64)>, failed: bool },
    /// (interne) Écoute reçue par Deezer pendant un envoi : retirée du fichier tout de suite.
    ListenAccepted { key: (i64, u64) },
    /// Changement de profil : l'écoute en cours se termine (elle revient au profil qui s'en va, la suite du titre ne compte
    /// pour personne) et les écoutes en attente partent ; `done` est prévenu quand plus rien ne part.
    EndListen(Arc<Notify>),
}

/// Événements pour l'UI (émis en une fois par changement de piste, pas à chaque tick).
#[derive(Debug, Clone)]
pub enum CoreEvent {
    Track(TrackInfo),
    Error(String),
    Stopped,
    /// Le titre en cours a été fermé (file vidée) : l'interface masque la barre du lecteur.
    Closed,
    /// La file a changé de contenu ou d'ordre.
    Queue { tracks: Vec<TrackInfo>, index: usize },
    /// Seul le titre en cours a changé dans la file.
    QueueIndex(usize),
    /// Petite modification de la file : seuls les titres concernés voyagent (pas toute la file, qui peut faire des milliers de titres).
    QueueEdit(QueueEdit),
    /// Deezer a reçu au moins une écoute : « Écouté récemment » et l'historique ont changé, l'interface les relit.
    Listened,
}

/// Modification de la file, à appliquer telle quelle par l'interface ; `index` = position du titre en cours après coup.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "op", rename_all = "lowercase")]
pub enum QueueEdit {
    Insert { at: usize, tracks: Vec<TrackInfo>, index: usize },
    Remove { at: usize, index: usize },
    Move { from: usize, to: usize, index: usize },
    /// Un titre mis à jour (artistes complétés, pochette réparée) : lui seul voyage, comme sur iPhone. Avant, toute la
    /// file était renvoyée (1 à 3 Mo avec des milliers de titres) à chaque petite correction.
    Update { track: TrackInfo, index: usize },
}

#[derive(Debug, thiserror::Error)]
pub enum PlayerError {
    #[error("file de commandes pleine ou player arrêté")]
    Unavailable,
}

#[derive(Debug, thiserror::Error)]
enum ResolveError {
    #[error(transparent)]
    Api(#[from] dz_api::DeezerError),
    #[error(
        "ce flux est chiffré ({0:?}) et aucun déchiffreur n'est configuré : \
         la lecture des titres Deezer n'est pas disponible dans cette version"
    )]
    Encrypted(Cipher),
}

impl ResolveError {
    /// Refus propre au titre (retiré, droits, pays) : le suivant peut se lire. Réseau, session ou licence en cause : non, il
    /// échouerait pareil.
    fn is_refusal(&self) -> bool {
        use dz_api::DeezerError::{EmptyResults, MediaRefused, NoMediaSource};
        matches!(self, ResolveError::Api(NoMediaSource | MediaRefused(_) | EmptyResults))
    }

    /// Réseau coupé ou Deezer injoignable : un nouvel essai a un sens. Session refusée ou titre en cause : non.
    fn is_unreachable(&self) -> bool {
        use dz_api::DeezerError::{Http, Unreachable};
        matches!(self, ResolveError::Api(Http(_) | Unreachable))
    }

    /// Panne qui peut passer toute seule : la musique l'attend. Demande refusée (fichier d'un podcast retiré : 404) : non.
    fn may_come_back(&self) -> bool {
        match self {
            ResolveError::Api(dz_api::DeezerError::Http(e)) => !e.status().is_some_and(|s| s.is_client_error() && s.as_u16() != 429),
            e => e.is_unreachable(),
        }
    }

    /// Ce que l'app affiche quand la musique attend (voir `Actor::net_wait`) : Deezer répond mal, trop lentement, ou pas du tout.
    fn waiting(&self) -> &'static str {
        match self {
            ResolveError::Api(dz_api::DeezerError::Http(e)) if e.is_timeout() => "Réseau trop faible : la musique reprendra toute seule.",
            ResolveError::Api(dz_api::DeezerError::Http(e)) if e.is_status() || e.is_decode() => "Deezer a un problème : la musique reprendra toute seule.",
            _ => "Réseau coupé : la musique reprendra toute seule.",
        }
    }
}

/// Titres refusés sautés à la suite, au plus : un refus de tout le compte ne fait pas défiler la file entière.
const MAX_SKIPS: usize = 5;

#[derive(Clone)]
pub struct PlayerHandle {
    tx: mpsc::Sender<PlayerCmd>,
    pub shared: Arc<Shared>,
    /// Notifié sur play/pause/seek/changement de piste (pas à chaque tick).
    pub changed: Arc<Notify>,
    snapshot: Arc<std::sync::Mutex<Snapshot>>,
}

impl PlayerHandle {
    /// Titre en cours seulement, sans copier la file (fenêtres de l'icône et de la pochette).
    pub fn current(&self) -> Option<TrackInfo> {
        self.snapshot.lock().ok().and_then(|s| s.current.clone())
    }

    /// Origine de la file en cours (voir `Snapshot::context`), sans recopier la file.
    pub fn context(&self) -> Option<ListenContext> {
        self.snapshot.lock().ok().and_then(|s| s.context.clone())
    }

    pub fn snapshot(&self) -> Snapshot {
        let mut s = self.snapshot.lock().map(|s| s.clone()).unwrap_or_default();
        s.volume = f32::from_bits(self.shared.volume.load(Ordering::Relaxed));
        s
    }

    /// Volume appliqué sans file de messages : effet immédiat sur le son.
    pub fn set_volume(&self, v: f32) {
        self.shared.volume.store(v.clamp(0.0, 1.0).to_bits(), Ordering::Relaxed);
    }

    /// Durée du fondu enchaîné (0 = désactivé) ; effet dès la prochaine transition.
    pub fn set_crossfade(&self, ms: u64) {
        self.shared.crossfade_ms.store(ms.min(12_000), Ordering::Relaxed);
    }

    /// Gain en dB (−10 à +12 ; négatif = son plus faible) ; effet immédiat.
    pub fn set_boost_db(&self, db: f32) {
        let gain = 10f32.powf(db.clamp(-10.0, 12.0) / 20.0);
        self.shared.boost.store(gain.to_bits(), Ordering::Relaxed);
    }

    /// Égaliseur 5 bandes (60 Hz, 230 Hz, 910 Hz, 3,6 kHz, 14 kHz) : gains en dB (-12 à +12) ; effet immédiat.
    pub fn set_eq_bands(&self, gains: &[f32]) {
        for (i, slot) in self.shared.eq.iter().enumerate() {
            let db = gains.get(i).copied().unwrap_or(0.0);
            slot.store((db.clamp(-12.0, 12.0) * 10.0).round() as i32, Ordering::Relaxed);
        }
    }

    /// Description de la sortie audio ouverte (nom, fréquence, canaux) ; vide si aucune.
    pub fn output_info(&self) -> String {
        self.shared.out_info.lock().map(|s| s.clone()).unwrap_or_default()
    }

    /// Pause immédiate (le callback audio lit le drapeau), puis mise à jour de l'état côté moteur.
    pub fn pause(&self) -> Result<(), PlayerError> {
        self.shared.paused.store(true, Ordering::Relaxed);
        self.shared.playing.store(false, Ordering::Relaxed);
        self.changed.notify_waiters();
        self.send(PlayerCmd::Pause)
    }

    pub fn resume(&self) -> Result<(), PlayerError> {
        // Titre demandé pendant la pause, pas encore obtenu : l'ancien reste muet en attendant. Avant, on en entendait un bout.
        if !self.shared.preparing.load(Ordering::Relaxed) {
            self.shared.paused.store(false, Ordering::Relaxed);
        }
        // Moteur vide (file terminée, titre en échec) : « en lecture » seulement une fois le titre relancé.
        if self.shared.current_id.load(Ordering::Relaxed) != 0 && !self.shared.idle.load(Ordering::Relaxed) {
            self.shared.playing.store(true, Ordering::Relaxed);
        }
        self.changed.notify_waiters();
        self.send(PlayerCmd::Resume)
    }

    pub fn send(&self, cmd: PlayerCmd) -> Result<(), PlayerError> {
        self.tx.try_send(cmd).map_err(|_| PlayerError::Unavailable)
    }
}

/// À appeler depuis un contexte tokio.
pub fn spawn_player(
    api: Arc<DeezerClient>,
    decryptors: Option<DecryptorFactory>,
    events: UnboundedSender<CoreEvent>,
) -> PlayerHandle {
    let (tx, rx) = mpsc::channel(32);
    let (etx, erx) = mpsc::unbounded_channel();
    let engine = Engine::start(etx);
    let changed = Arc::new(Notify::new());
    let snapshot = Arc::new(std::sync::Mutex::new(Snapshot::default()));
    let cmd_tx = tx.clone();
    let handle = PlayerHandle { tx, shared: engine.shared.clone(), changed: changed.clone(), snapshot: snapshot.clone() };

    let actor = Actor {
        cmd_tx, flow: false, flow_fetching: false, flow_retry: None,
        api, decryptors, engine, events, changed, snap: snapshot,
        quality: Quality::Flac, shuffle: false, repeat: RepeatMode::Off, original: Vec::new(), rng: seed(), prefetched_idx: None, retries: 0, recover_at: None, net_wait: None, cut: false, cut_at: 0, unreadable: 0, loaded_at: 0, prefetch_after: None, queue: Vec::new(), index: 0, infos: HashMap::new(), prefetched: None, enriched: std::collections::HashSet::new(), ahead_asked: std::collections::HashSet::new(), covers_checked: std::collections::HashSet::new(),
        skipped: 0,
        formats: HashMap::new(), listens: listens::Tracker::load(), listen_waiters: Vec::new(), restart: false, reload_id: None, loading: None, opening: None, resume_at: HashMap::new(), streams: Vec::new(),
        context: None, added: std::collections::HashSet::new(),
    };
    tokio::spawn(actor.run(rx, erx));
    handle
}

struct Actor {
    /// Pour que les tâches de fond (Flow) renvoient leur résultat à l'acteur.
    cmd_tx: mpsc::Sender<PlayerCmd>,
    /// Flow en cours : la file est complétée automatiquement avant la fin.
    flow: bool,
    flow_fetching: bool,
    /// Suite de Flow pas reçue : quand la redemander.
    flow_retry: Option<Instant>,
    api: Arc<DeezerClient>,
    decryptors: Option<DecryptorFactory>,
    engine: Engine,
    events: UnboundedSender<CoreEvent>,
    changed: Arc<Notify>,
    snap: Arc<std::sync::Mutex<Snapshot>>,
    quality: Quality,
    shuffle: bool,
    repeat: RepeatMode,
    /// Ordre d'origine de la file, conservé tant que l'aléatoire est actif.
    original: Vec<i64>,
    rng: u64,
    prefetched_idx: Option<usize>,
    /// Reprises automatiques déjà tentées pour le titre en cours (coupure réseau).
    retries: u8,
    recover_at: Option<Instant>,
    /// Musique arrêtée faute de réseau, pas par l'utilisateur : depuis quand, et prochain essai (voir `maybe_rejoin`).
    net_wait: Option<(Instant, Instant)>,
    /// Flux du titre en cours coupé : seule la réserve du moteur joue encore.
    cut: bool,
    /// Position (ms) de la dernière coupure du titre en cours.
    cut_at: u64,
    /// Titres impossibles à ouvrir passés à la suite (voir `EngineEvent::Error`).
    unreadable: usize,
    /// Position (ms) du moteur quand le dernier titre lui a été confié (voir `PlayerCmd::Quality`).
    loaded_at: u64,
    /// Préparation du titre suivant ratée faute de réseau : pas retentée avant cet instant.
    prefetch_after: Option<Instant>,
    queue: Vec<i64>,
    index: usize,
    infos: HashMap<i64, TrackInfo>,
    prefetched: Option<i64>,
    /// Titres dont la fiche complète a déjà été redemandée (une seule fois par session).
    enriched: std::collections::HashSet<i64>,
    /// Titres déjà demandés par `enrich_ahead` (une seule fois chacun).
    ahead_asked: std::collections::HashSet<i64>,
    /// Titres dont la pochette a déjà été vérifiée (une seule fois par session, voir `check_cover`).
    covers_checked: std::collections::HashSet<i64>,
    /// Format reçu de Deezer pour chaque titre lu en streaming (le rapport d'écoute le donne).
    formats: HashMap<i64, String>,
    /// Écoutes signalées à Deezer (voir `listens` et `track_listen`).
    listens: listens::Tracker,
    /// Attendent la fin des envois d'écoutes (changement de profil, voir `EndListen`).
    listen_waiters: Vec<Arc<Notify>>,
    /// Le titre audible recommence (répétition, retour au début) : c'est une nouvelle écoute.
    restart: bool,
    /// Titres refusés sautés par le dernier chargement (voir `play_current`).
    skipped: usize,
    /// Titre rechargé à la même position (coupure réseau, changement de qualité) : la même écoute continue.
    reload_id: Option<i64>,
    /// Titre confié au moteur et pas encore audible : le départ d'un autre titre, remplacé pendant son ouverture, est ignoré.
    loading: Option<i64>,
    /// Titre confié au moteur et pas encore ouvert (voir `PlayerCmd::Resume`).
    opening: Option<i64>,
    /// Épisodes à reprendre à une position (voir `PlayerCmd::ResumeAt` ; 0 : depuis le début), oubliés une fois partis.
    resume_at: HashMap<i64, u64>,
    /// Flux réseau confiés au moteur audio (titre en cours, suivant préchargé). Le moteur lit et traite les commandes
    /// sur le même thread : une lecture bloquée sur un réseau figé le rendait sourd (suivant, stop) jusqu'à ~1 min 30.
    /// Ils sont annulés quand ils sont remplacés ou arrêtés, ce qui rend la main au moteur tout de suite.
    streams: Vec<(i64, StreamCancel)>,
    /// D'où la file a été lancée (voir `ListenContext`), donné à chacune de ses écoutes.
    context: Option<ListenContext>,
    /// Titres ajoutés à la file à la main : ils ne viennent pas de `context` (le lecteur web les envoie sans lui non plus).
    added: std::collections::HashSet<i64>,
}

struct Resolved {
    src: Box<dyn MediaSource>,
    ext: Option<String>,
    info: TrackInfo,
    /// Lecture limitée à l'aperçu de 30 s (flux complet chiffré, pas de déchiffreur).
    preview: bool,
    /// Annulation du flux réseau, voir `Actor::streams`.
    cancel: Option<StreamCancel>,
}

/// Demandes qui remplacent une lecture encore en préparation (voir `Actor::run_cmd`). Abandonnée au milieu, une
/// préparation ne laisse rien à moitié : le titre d'avant continue tant que le nouveau n'est pas prêt. « Précédent »,
/// lecture et pause n'en font pas partie : ils dépendent du titre qui joue (position, reprise), donc ils attendent.
fn supersedes(cmd: &PlayerCmd) -> bool {
    matches!(
        cmd,
        PlayerCmd::PlayQueue { .. }
            | PlayerCmd::PlayFlow { .. }
            | PlayerCmd::QueuePlay { .. }
            | PlayerCmd::Next
            | PlayerCmd::PlayFile { .. }
            | PlayerCmd::PlayUrl { .. }
            | PlayerCmd::Stop
            | PlayerCmd::Close
    )
}

/// Commandes qui peuvent recharger le titre (reprise ou retour au début sur moteur vide, autre qualité) : lentes sur réseau
/// faible, elles s'effacent devant une demande de lecture (voir `race`). Avant, « précédent » en fin de file bloquait le
/// titre touché ensuite jusqu'à la fin de son rechargement.
fn reloads(cmd: &PlayerCmd) -> bool {
    matches!(cmd, PlayerCmd::Resume | PlayerCmd::Prev | PlayerCmd::Quality(_))
}

/// Attend `work` en lisant les commandes qui arrivent : une demande de lecture (voir `supersedes`) l'abandonne et est
/// renvoyée (`Some(Some(c))`) ; les autres sont gardées dans `later`, pour après. `Some(None)` : canal fermé.
async fn race(
    work: impl std::future::Future<Output = ()>,
    rx: &mut mpsc::Receiver<PlayerCmd>,
    later: &mut Vec<PlayerCmd>,
) -> Option<Option<PlayerCmd>> {
    tokio::pin!(work);
    loop {
        tokio::select! {
            biased;
            _ = &mut work => return None,
            c = rx.recv() => match c {
                Some(c) if supersedes(&c) => return Some(Some(c)),
                Some(c) => later.push(c),
                None => return Some(None),
            },
        }
    }
}

/// Réveil de la boucle du lecteur en pause ou à l'arrêt : en pratique jamais (une commande ou un événement arrive avant).
const IDLE_TICK_S: u64 = 24 * 3600;

/// Musique arrêtée faute de réseau : elle repart seule s'il revient dans ce délai (voir `Actor::net_wait`).
const NET_WAIT: Duration = Duration::from_secs(600);
/// Entre deux essais pendant cette attente : le réseau peut être coupé sans que le système le dise (box sans internet).
const NET_RETRY: Duration = Duration::from_secs(15);

/// Suite de Flow pas reçue : redemandée après ce délai (voir `Actor::flow_retry`).
const FLOW_RETRY: Duration = Duration::from_secs(15);

/// Titre demandé à Deezer : noté jusqu'à sa réponse, même abandonné en route (voir `Shared::preparing`).
struct Preparing(Arc<Shared>);

impl Preparing {
    fn start(shared: &Arc<Shared>) -> Self {
        shared.preparing.store(true, Ordering::Relaxed);
        Self(shared.clone())
    }
}

impl Drop for Preparing {
    fn drop(&mut self) {
        self.0.preparing.store(false, Ordering::Relaxed);
    }
}

impl Actor {
    async fn run(mut self, mut rx: mpsc::Receiver<PlayerCmd>, mut erx: mpsc::UnboundedReceiver<EngineEvent>) {
        // Préchargement du titre suivant et reprise après coupure : vérifiés chaque seconde pendant la lecture. En pause
        // ou à l'arrêt, rien à préparer : plus de réveil du tout (une commande ou un événement du moteur relance la boucle).
        let mut next_tick = tokio::time::Instant::now() + Duration::from_secs(1);
        loop {
            let busy = self.busy();
            let soonest = tokio::time::Instant::now() + Duration::from_secs(if busy { 1 } else { IDLE_TICK_S });
            if next_tick > soonest {
                next_tick = soonest;
            }
            tokio::select! {
                cmd = rx.recv() => match cmd {
                    Some(PlayerCmd::Next) => {
                        let held = self.skip_queued_nexts(&mut rx);
                        match held {
                            // Autre commande déjà arrivée derrière les « suivant » : traitée après, dans l'ordre, comme avant.
                            Some(c) => {
                                // Commande qui remplace la lecture (album cliqué, arrêt…) déjà arrivée derrière : le titre
                                // « suivant » n'est plus chargé. Avant, il jouait un instant avant l'album choisi.
                                if !supersedes(&c) {
                                    self.on_cmd(PlayerCmd::Next).await;
                                }
                                if !self.run_cmd(c, &mut rx).await {
                                    return;
                                }
                            }
                            None => {
                                if !self.run_cmd(PlayerCmd::Next, &mut rx).await {
                                    return;
                                }
                            }
                        }
                    }
                    Some(c) => {
                        if !self.run_cmd(c, &mut rx).await {
                            return;
                        }
                    }
                    None => return,
                },
                Some(ev) = erx.recv() => if !self.run_event(ev, &mut rx).await { return },
                _ = tokio::time::sleep_until(next_tick) => {
                    // Relance après coupure : abandonnée si une demande de lecture arrive (voir `run_event`).
                    let mut waiting = Vec::new();
                    self.skipped = 0;
                    let work = async {
                        self.maybe_recover().await;
                        self.maybe_rejoin().await;
                    };
                    let replaced = race(work, &mut rx, &mut waiting).await;
                    if !self.after_race(replaced, waiting, &mut rx).await {
                        return;
                    }
                    if self.flow_retry.is_some_and(|at| Instant::now() >= at) {
                        self.top_up_flow();
                    }
                    // Préparation du titre suivant (réseau, parfois lente) : une commande qui arrive pendant ce temps
                    // (suivant, saut, pause…) passe avant. La préparation est abandonnée et refaite au tour suivant.
                    // Avant, les commandes attendaient la fin de la préparation (jusqu'à une minute sur réseau faible).
                    // Commandes internes (artistes complétés, pochette réparée, suite du Flow, écoutes envoyées) : gardées
                    // pour après, sans abandonner la préparation (sur réseau lent, elle pouvait ne jamais aboutir).
                    let mut later = Vec::new();
                    // Événement du moteur (coupure réseau, sortie perdue, fin de titre) : la préparation est abandonnée pour le
                    // traiter tout de suite. Avant, il attendait la fin de la préparation (jusqu'à une minute sur réseau mort).
                    let mut engine_ev = None;
                    let interrupted = {
                        let prefetch = self.maybe_prefetch();
                        tokio::pin!(prefetch);
                        loop {
                            tokio::select! {
                                _ = &mut prefetch => break None,
                                cmd = rx.recv() => match cmd {
                                    Some(c @ (PlayerCmd::Enrich { .. } | PlayerCmd::EnrichMany { .. } | PlayerCmd::CoverFixed { .. } | PlayerCmd::FlowMore { .. } | PlayerCmd::ListensSent { .. } | PlayerCmd::ListenAccepted { .. })) => later.push(c),
                                    other => break Some(other),
                                },
                                Some(ev) = erx.recv() => {
                                    engine_ev = Some(ev);
                                    break None;
                                }
                            }
                        }
                    };
                    if engine_ev.is_some() {
                        self.prefetched = None;
                        self.prefetched_idx = None;
                    }
                    for c in later {
                        self.on_cmd(c).await;
                    }
                    if let Some(ev) = engine_ev {
                        if !self.run_event(ev, &mut rx).await {
                            return;
                        }
                    }
                    if let Some(cmd) = interrupted {
                        self.prefetched = None;
                        self.prefetched_idx = None;
                        match cmd {
                            Some(c) => if !self.run_cmd(c, &mut rx).await { return },
                            None => return,
                        }
                    }
                    let busy = self.busy();
                    next_tick = tokio::time::Instant::now() + Duration::from_secs(if busy { 1 } else { IDLE_TICK_S });
                }
            }
            self.track_listen().await;
            self.changed.notify_waiters();
        }
    }

    /// Suit l'écoute en cours (appelé après chaque commande ou événement, et chaque seconde en lecture) : le temps où
    /// le son joue est additionné ; au changement de titre, à l'arrêt ou quand le titre recommence, l'écoute est
    /// signalée à Deezer comme le fait l'app officielle. Seuls les titres Deezer lus en streaming comptent.
    async fn track_listen(&mut self) {
        let cur = self.engine.shared.current_id.load(Ordering::Relaxed);
        let playing = self.engine.shared.playing.load(Ordering::Relaxed);
        let restart = std::mem::take(&mut self.restart);
        // Fin du fondu enchaîné (voir dz-audio) : lue à chaque nouveau départ, qu'elle serve ou non, pour ne jamais être
        // ajoutée plus tard à une autre écoute.
        if restart {
            self.listens.set_fade_tail(self.engine.shared.fade_tail_ms.swap(0, Ordering::Relaxed));
        }
        // Compte ou profil ouvert : l'écoute lui revient, et n'est envoyée que sur sa session.
        let user = self.api.session().await.map_or(0, |s| s.user_id);
        let pos = self.engine.shared.position_ms.load(Ordering::Relaxed);
        let (formats, infos, context, added) = (&self.formats, &self.infos, &self.context, &self.added);
        // Titres Deezer seulement : pas les MP3 importés (identifiant négatif, comme sur iPhone) ni les fichiers locaux.
        self.listens.observe(cur, playing, restart, user, pos, |id| {
            let from = if added.contains(&id) { None } else { context.clone() };
            (id > 0 && id != LOCAL_ID).then(|| formats.get(&id).map(|f| (f.clone(), infos.get(&id).map_or(0, |i| i.duration_s), from))).flatten()
        });
        self.send_listens(user);
    }

    /// Envoie les écoutes du profil ouvert qui attendent ; prévient ceux qui attendent la fin des envois (changement de
    /// profil, voir `EndListen`) dès que plus rien ne part.
    fn send_listens(&mut self, user: u64) {
        let Some(batch) = self.listens.due(user) else {
            if !self.listens.is_sending() {
                for done in self.listen_waiters.drain(..) {
                    done.notify_one();
                }
            }
            return;
        };
        let (api, tx, events) = (self.api.clone(), self.cmd_tx.clone(), self.events.clone());
        tokio::spawn(async move {
            let (mut failed, mut sent) = (false, false);
            for l in batch {
                // Profil changé pendant l'envoi : la suite attend que celui qui a écouté soit rouvert.
                if l.user != 0 && api.session().await.map(|s| s.user_id) != Some(l.user) {
                    break;
                }
                match api.log_listen(l.id, &l.format, l.started_at, l.listened_s, user, l.context.as_ref()).await {
                    // Pas arrivée chez Deezer (pas de connexion, limite de requêtes, session à rouvrir) : elle reste dans
                    // le fichier pour un prochain essai.
                    Err(e) if not_delivered(&e) => {
                        failed = true;
                        break;
                    }
                    // Reçue, refusée par Deezer, ou délai dépassé (elle a pu arriver : la renvoyer la compterait deux fois) :
                    // retirée du fichier tout de suite. Avant, tout le lot n'en sortait qu'à la fin : l'app quittée en plein
                    // envoi renvoyait au lancement suivant celles déjà reçues (comptées deux fois).
                    r => {
                        sent |= r.is_ok();
                        let _ = tx.send(PlayerCmd::ListenAccepted { key: (l.id, l.started_at) }).await;
                    }
                }
            }
            let _ = tx.send(PlayerCmd::ListensSent { done: Vec::new(), failed }).await;
            if sent {
                let _ = events.send(CoreEvent::Listened);
            }
        });
    }

    /// Exécute une commande. Demande de lecture (voir `supersedes`) : la préparation du titre (réseau, parfois très lente)
    /// est abandonnée dès qu'une autre demande de lecture arrive, qui passe tout de suite ; les autres commandes reçues
    /// pendant ce temps passent après elle, dans leur ordre d'arrivée. Avant, chaque demande attendait que la précédente
    /// soit prête : sur réseau faible, le titre touché d'abord s'affichait et jouait un instant avant le suivant.
    /// Faux : plus aucune commande ne viendra.
    async fn run_cmd(&mut self, mut cmd: PlayerCmd, rx: &mut mpsc::Receiver<PlayerCmd>) -> bool {
        loop {
            if !supersedes(&cmd) && !reloads(&cmd) {
                self.on_cmd(cmd).await;
                return true;
            }
            let mut later = Vec::new();
            self.skipped = 0;
            let replaced = race(self.on_cmd(cmd), rx, &mut later).await;
            self.run_later(later, replaced.as_ref().and_then(Option::as_ref)).await;
            match replaced {
                None => return true,
                Some(None) => return false,
                Some(Some(c)) => cmd = c,
            }
        }
    }

    /// Événement du moteur (fin de titre, saut dans un titre fini, titre préparé perdu) : le rechargement qu'il déclenche
    /// peut être lent sur réseau faible. Une demande de lecture arrivée pendant ce temps l'abandonne et passe tout de suite.
    /// Avant, elle attendait la fin du rechargement (jusqu'à ~1 min). Faux : canal fermé.
    async fn run_event(&mut self, ev: EngineEvent, rx: &mut mpsc::Receiver<PlayerCmd>) -> bool {
        self.skipped = 0;
        let mut later = Vec::new();
        let replaced = race(self.on_engine(ev), rx, &mut later).await;
        self.after_race(replaced, later, rx).await
    }

    /// Commandes arrivées pendant un chargement. Le titre chargé a été sauté : une position demandée (reprise au lancement)
    /// était pour lui, le suivant part de son début. Pareil s'il a été remplacé (`by`) : avant, un autre titre touché pendant la
    /// reprise du lancement sautait à la position de l'ancien.
    /// « Lecture » appuyé pendant ce chargement : il le demandait déjà, rien n'est rechargé. Avant, un 2e appui sur réseau
    /// faible rechargeait l'ancien titre, et celui touché ensuite attendait jusqu'à 10 s. `by` : la demande qui a remplacé le
    /// chargement ; « précédent » d'avant elle ne vaut plus rien, sauf suivi de « suivant ».
    async fn run_later(&mut self, mut later: Vec<PlayerCmd>, by: Option<&PlayerCmd>) {
        if self.skipped > 0 || by.is_some() {
            later.retain(|c| !matches!(c, PlayerCmd::Seek { .. }));
        }
        // Ce titre vient d'échouer faute de réseau (et n'est pas en train de s'ouvrir) : « lecture » garde l'attente. Avant, elle
        // l'arrêtait, et la musique promise ne repartait pas.
        let opening = self.opening.is_some() && self.opening == self.queue.get(self.index).copied();
        let waiting = self.net_wait.is_some() && !opening;
        for c in later {
            match c {
                PlayerCmd::Resume => {
                    self.engine.resume();
                    if waiting {
                        self.wait_for_network();
                    }
                }
                PlayerCmd::Prev if by.is_some_and(|b| !matches!(b, PlayerCmd::Next)) => {}
                c => self.on_cmd(c).await,
            }
        }
    }

    /// Suite de `race` : commandes gardées pour après, puis la demande de lecture qui a interrompu. Faux : canal fermé.
    async fn after_race(&mut self, replaced: Option<Option<PlayerCmd>>, later: Vec<PlayerCmd>, rx: &mut mpsc::Receiver<PlayerCmd>) -> bool {
        self.run_later(later, replaced.as_ref().and_then(Option::as_ref)).await;
        match replaced {
            None => true,
            Some(None) => false,
            Some(Some(c)) => self.run_cmd(c, rx).await,
        }
    }

    fn error(&self, msg: impl ToString) {
        let _ = self.events.send(CoreEvent::Error(msg.to_string()));
    }

    /// Remplace la file et lance le titre `index`. `flow` est noté avant le chargement du titre : abandonné par « suivant »,
    /// il ne l'était jamais, et le Flow s'arrêtait après ses premiers titres.
    async fn play_queue(&mut self, tracks: Vec<TrackInfo>, index: usize, context: Option<ListenContext>, flow: bool, ordered: bool) {
        self.context = context;
        if let Ok(mut s) = self.snap.lock() {
            s.context = self.context.clone();
        }
        self.added.clear();
        self.set_flow(flow);
        self.index = index.min(tracks.len() - 1);
        self.queue = tracks.iter().map(|t| t.id).collect();
        self.forget_old_infos();
        self.seed_infos(tracks);
        self.original.clear();
        self.retries = 0;
        // Avant, une file reprise était mélangée une 2e fois : l'ordre affiché changeait, et des titres déjà écoutés revenaient.
        if self.shuffle && !ordered {
            self.apply_shuffle(true);
        }
        self.reset_prefetch();
        self.emit_queue();
        self.enrich_ahead(); // pendant la préparation du premier titre
        self.play_current().await;
    }

    async fn on_cmd(&mut self, cmd: PlayerCmd) {
        // L'utilisateur décide (pause, autre lecture) : plus de reprise automatique en attente (voir `maybe_rejoin`).
        if supersedes(&cmd) || matches!(cmd, PlayerCmd::Pause | PlayerCmd::Resume | PlayerCmd::Prev) {
            self.net_wait = None;
        }
        if supersedes(&cmd) || matches!(cmd, PlayerCmd::Resume) {
            self.unreadable = 0; // demande de l'utilisateur : les titres illisibles d'avant ne comptent plus
        }
        match cmd {
            PlayerCmd::PlayFlow { tracks, context } => {
                if tracks.is_empty() {
                    return;
                }
                self.play_queue(tracks, 0, context, true, false).await;
            }
            PlayerCmd::EnrichMany { infos } => {
                for info in infos {
                    // Fiche complète déjà reçue : pas redemandée seule à son lancement (avant, une requête de plus par
                    // titre joué, pour la même réponse). Seules celles qui ont un feat changent quelque chose.
                    self.enriched.insert(info.id);
                    if info.artists.len() > 1 || info.explicit {
                        Box::pin(self.on_cmd(PlayerCmd::Enrich { info })).await;
                    } else {
                        // Gardée aussi, pour son jeton de lecture : avant, il était jeté puis redemandé seul à Deezer au « suivant ».
                        self.seed_infos(vec![info]);
                    }
                }
            }
            PlayerCmd::Enrich { info } => {
                let id = info.id;
                let before = self.infos.get(&id).map(|i| (i.artist.clone(), i.explicit));
                self.seed_infos(vec![info]); // la liste d'artistes la plus complète l'emporte
                let Some(now) = self.infos.get(&id).cloned() else { return };
                if before.is_some_and(|(artist, explicit)| artist == now.artist && explicit == now.explicit) {
                    return; // rien de nouveau
                }
                // Titre affiché en ce moment : le lecteur, la barre et la zone de lecture du système se mettent à jour. Celui de la
                // file, pas celui qu'on entend encore : avant, l'ancien titre revenait à l'écran pendant le chargement du suivant.
                if self.queue.get(self.index) == Some(&id) {
                    if let Ok(mut s) = self.snap.lock() {
                        s.current = Some(now.clone());
                    }
                    let _ = self.events.send(CoreEvent::Track(now.clone()));
                }
                self.emit_edit(QueueEdit::Update { track: now, index: self.index });
            }
            PlayerCmd::CoverFixed { id, cover } => {
                let Some(info) = self.infos.get_mut(&id) else { return };
                info.cover_url = Some(cover);
                let now = info.clone();
                // Titre affiché en ce moment : grand lecteur, mini-lecteur et écran verrouillé prennent la bonne pochette.
                if self.queue.get(self.index) == Some(&id) {
                    if let Ok(mut s) = self.snap.lock() {
                        s.current = Some(now.clone());
                    }
                    let _ = self.events.send(CoreEvent::Track(now.clone()));
                }
                self.emit_edit(QueueEdit::Update { track: now, index: self.index });
            }
            PlayerCmd::FlowMore { tracks } => {
                self.flow_fetching = false;
                if !self.flow {
                    return;
                }
                // Sans doublon avec ce qui est déjà dans la file.
                let fresh: Vec<TrackInfo> = tracks.into_iter().filter(|t| !self.queue.contains(&t.id)).collect();
                if fresh.is_empty() {
                    // Rien reçu (réseau) : redemandé pendant ce titre. Avant, seulement au titre suivant : sur le dernier, Flow s'arrêtait.
                    self.flow_retry = Some(Instant::now() + FLOW_RETRY);
                    return;
                }
                let ids: Vec<i64> = fresh.iter().map(|t| t.id).collect();
                self.seed_infos(fresh);
                let at = self.queue.len();
                self.queue.extend(ids.iter().copied());
                let added = self.infos_of(&ids);
                if !self.original.is_empty() {
                    self.original.extend(ids);
                }
                self.reset_prefetch();
                self.emit_edit(QueueEdit::Insert { at, tracks: added, index: self.index });
                self.enrich_ahead(); // titres ajoutés (suite du Flow, ajout à la file)
            }
            PlayerCmd::FlowRenew { tracks } => {
                if !self.flow || tracks.is_empty() || self.queue.is_empty() {
                    return;
                }
                let next = (self.index + 1).min(self.queue.len());
                let kept: Vec<i64> = self.queue.drain(next..).filter(|id| self.added.contains(id)).collect();
                self.queue.extend(kept);
                let fresh: Vec<i64> = tracks.iter().map(|t| t.id).filter(|id| !self.queue.contains(id)).collect();
                self.queue.extend(fresh);
                self.seed_infos(tracks);
                if !self.original.is_empty() {
                    self.original = self.queue.clone();
                }
                self.reset_prefetch();
                self.emit_queue();
                self.enrich_ahead();
            }
            PlayerCmd::PlayQueue { tracks, index, context, ordered } => {
                if tracks.is_empty() {
                    return;
                }
                // Flow repris au lancement de l'app (file gardée, partie du Flow) : il se renouvelle comme avant. Avant, il
                // s'arrêtait après les titres gardés.
                let flow = context.as_ref().and_then(|c| c.page()).is_some_and(|(kind, _)| kind == "flow");
                self.play_queue(tracks, index, context, flow, ordered).await;
            }
            PlayerCmd::QueueAdd { tracks, next } => {
                if tracks.is_empty() {
                    return;
                }
                if self.queue.is_empty() {
                    return Box::pin(self.on_cmd(PlayerCmd::PlayQueue { tracks, index: 0, context: None, ordered: false })).await;
                }
                let ids: Vec<i64> = tracks.iter().map(|t| t.id).collect();
                self.added.extend(ids.iter().copied());
                self.seed_infos(tracks);
                let at = if next { (self.index + 1).min(self.queue.len()) } else { self.queue.len() };
                let cur = self.queue.get(self.index).copied();
                self.queue.splice(at..at, ids.iter().copied());
                let added = self.infos_of(&ids);
                if !self.original.is_empty() {
                    // Aléatoire : « lire ensuite » reste juste après le titre en cours une fois l'aléatoire coupé. Avant, ces titres
                    // passaient tout à la fin de la file.
                    let after = if next { self.original.iter().position(|id| Some(*id) == cur).map(|i| i + 1) } else { None };
                    let at = after.unwrap_or(self.original.len());
                    self.original.splice(at..at, ids);
                }
                self.reset_prefetch();
                self.emit_edit(QueueEdit::Insert { at, tracks: added, index: self.index });
                self.enrich_ahead(); // titres ajoutés (suite du Flow, ajout à la file)
            }
            PlayerCmd::ResumeAt { positions } => self.resume_at.extend(positions),
            PlayerCmd::ContinueWith { tracks, context } => {
                if tracks.is_empty() {
                    return;
                }
                if self.queue.is_empty() {
                    return Box::pin(self.on_cmd(PlayerCmd::PlayQueue { tracks, index: 0, context, ordered: false })).await;
                }
                let cur = self.queue[self.index.min(self.queue.len() - 1)];
                // L'écoute en cours garde le contexte noté à son départ ; les suivantes viennent de cette page.
                self.context = context;
                if let Ok(mut s) = self.snap.lock() {
                    s.context = self.context.clone();
                }
                self.added.clear();
                self.set_flow(false);
                self.queue = std::iter::once(cur).chain(tracks.iter().map(|t| t.id)).collect();
                self.index = 0;
                self.original.clear();
                // Aléatoire : le titre choisi passe quand même juste après, le reste est mélangé.
                if self.shuffle && self.queue.len() > 2 {
                    self.original = self.queue.clone();
                    for i in (3..self.queue.len()).rev() {
                        let j = 2 + (self.next_random() % (i as u64 - 1)) as usize;
                        self.queue.swap(i, j);
                    }
                }
                self.forget_old_infos();
                self.seed_infos(tracks);
                self.reset_prefetch();
                self.emit_queue();
                self.enrich_ahead();
            }
            PlayerCmd::QueueRemove { index, id } => {
                // Le titre en cours ne se retire pas (on passerait au suivant avec « suivant »).
                let Some(index) = self.place_of(index, id).filter(|&i| i != self.index) else { return };
                let id = self.queue.remove(index);
                if index < self.index {
                    self.index -= 1;
                }
                if let Some(p) = self.original.iter().position(|&x| x == id) {
                    self.original.remove(p);
                }
                self.reset_prefetch();
                self.emit_edit(QueueEdit::Remove { at: index, index: self.index });
            }
            PlayerCmd::QueueMove { from, to, id } => {
                let Some(at) = self.place_of(from, id) else { return };
                let mut to = to.min(self.queue.len() - 1);
                if at != from {
                    // Titre décalé depuis : sa destination l'est d'autant, sans passer devant le titre en cours.
                    to = (to + at).saturating_sub(from);
                    if at > self.index {
                        to = to.max(self.index + 1);
                    }
                    to = to.min(self.queue.len() - 1);
                }
                let from = at;
                if from == to {
                    return;
                }
                let id = self.queue.remove(from);
                self.queue.insert(to, id);
                // Le titre en cours reste le même : on recalcule son index.
                if from == self.index {
                    self.index = to;
                } else if from < self.index && to >= self.index {
                    self.index -= 1;
                } else if from > self.index && to <= self.index {
                    self.index += 1;
                }
                self.reset_prefetch();
                self.emit_edit(QueueEdit::Move { from, to, index: self.index });
            }
            PlayerCmd::QueuePlay { index, id } => {
                let index = self.place_of(index, id).unwrap_or(index);
                if index < self.queue.len() {
                    self.index = index;
                    self.retries = 0;
                    // Titre visé déjà préparé : le moteur passe dessus directement, sans le retélécharger.
                    self.play_prefetched_or_current().await;
                    self.emit_index();
                }
            }
            PlayerCmd::PlayFile { path } => {
                let p = std::path::Path::new(&path);
                let ext = p.extension().and_then(|e| e.to_str()).map(str::to_lowercase);
                match std::fs::File::open(p) {
                    Ok(f) => {
                        let title = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or(path.clone());
                        self.start_local(Box::new(f), ext, title);
                    }
                    Err(e) => self.error(format!("{path}: {e}")),
                }
            }
            PlayerCmd::PlayUrl { url } => {
                let ext = url.split(['?', '#']).next().and_then(|u| u.rsplit('.').next()).map(str::to_lowercase);
                let reader = StreamReader::spawn(&Handle::current(), self.api.http().clone(), url.clone(), Arc::new(Passthrough));
                let cancel = reader.cancel_handle();
                self.start_local(Box::new(reader), ext, url);
                self.streams.push((LOCAL_ID, cancel));
            }
            PlayerCmd::Pause => self.engine.pause(),
            PlayerCmd::NetworkBack => {
                if let Some((_, next)) = self.net_wait.as_mut() {
                    *next = Instant::now();
                }
            }
            PlayerCmd::Resume => {
                let sh = &self.engine.shared;
                // Titre déjà confié au moteur, qui l'ouvre encore : avant, un 2e appui le chargeait une 2e fois.
                let opening = self.opening.is_some() && self.opening == self.queue.get(self.index).copied();
                if sh.idle.load(Ordering::Relaxed) && !opening && self.queue.get(self.index).is_some() {
                    // Plus rien dans le moteur (file terminée, titre en échec) : une simple reprise ne jouait rien. Le titre
                    // affiché est rechargé, à sa position s'il n'était pas fini, sinon depuis le début.
                    self.reload_idle().await;
                } else {
                    self.engine.resume();
                }
            }
            PlayerCmd::Seek { ms } => {
                // Moteur bloqué sur un réseau figé : il lâche son attente pour ce saut. Avant, le saut l'attendait (jusqu'à ~50 s
                // sans son), même vers un endroit déjà reçu. Pas pendant l'ouverture du titre : elle échouerait.
                let now = self.queue.get(self.index).copied().filter(|_| self.opening.is_none());
                let stuck: Vec<_> = self.streams.iter().filter(|(s, _)| Some(*s) == now).filter_map(|(_, c)| Some((c.clone(), c.waiting()?))).collect();
                self.engine.seek(ms);
                stuck.iter().for_each(|(c, wait)| c.interrupt(*wait));
            }
            PlayerCmd::Volume(v) => self.engine.set_volume(v),
            PlayerCmd::Quality(q) => {
                if q == self.quality {
                    return;
                }
                self.quality = q;
                self.prefetched = None;
                // Suivant déjà préparé dans l'ancienne qualité : lâché, il sera refait dans la nouvelle.
                self.engine.clear_next();
                // Titre Deezer qui joue : rechargé dans la nouvelle qualité, à la même position. En pause, il n'est pas
                // rechargé (le rechargement relançait la musique toute seule) : la qualité vaut à partir du titre suivant.
                let paused = self.engine.shared.paused.load(Ordering::Relaxed);
                // Ni un épisode ni un MP3 importé : une seule qualité, ils étaient rechargés pour rien.
                let playing_deezer = !paused && self
                    .queue
                    .get(self.index)
                    .is_some_and(|&id| id > 0 && !dz_api::is_episode(id) && self.engine.shared.current_id.load(Ordering::Relaxed) == id);
                if playing_deezer {
                    self.reload_id = self.queue.get(self.index).copied();
                    self.play_current().await;
                    // Position au moment où il est remplacé : il jouait encore pendant la demande. Avant, celle d'avant la demande : sur
                    // réseau lent, il reculait de plusieurs secondes.
                    if self.loaded_at > 1000 && self.reload_id.is_some() {
                        self.engine.seek(self.loaded_at);
                    }
                }
            }
            PlayerCmd::Stop => {
                self.recover_at = None; // avant, arrêtée juste après une coupure, la musique repartait
                self.engine.stop();
                self.cancel_streams();
                self.restart = true; // l'écoute s'arrête là
                let _ = self.events.send(CoreEvent::Stopped);
            }
            PlayerCmd::OutputDevice(name) => self.engine.set_device(name),
            PlayerCmd::ReopenOutput => self.engine.reopen_output(),
            PlayerCmd::Close => {
                self.set_flow(false);
                self.engine.stop();
                self.cancel_streams();
                self.restart = true; // l'écoute s'arrête là
                self.queue.clear();
                self.original.clear();
                self.index = 0;
                self.prefetched = None;
                self.prefetched_idx = None;
                self.retries = 0;
                self.recover_at = None;
                self.forget_old_infos();
                if let Ok(mut s) = self.snap.lock() {
                    s.current = None;
                }
                self.emit_queue();
                let _ = self.events.send(CoreEvent::Closed);
            }
            PlayerCmd::Shuffle(on) => {
                if on != self.shuffle {
                    self.shuffle = on;
                    self.apply_shuffle(on);
                    self.reset_prefetch();
                    self.emit_queue();
                }
            }
            PlayerCmd::ListensSent { done, failed } => self.listens.sent(&done, failed),
            PlayerCmd::ListenAccepted { key } => self.listens.accepted(key),
            // Fait au relevé qui suit cette commande (voir `track_listen`) ; `done` est prévenu par `send_listens`.
            PlayerCmd::EndListen(done) => {
                self.listens.end_current();
                self.listen_waiters.push(done);
            }
            PlayerCmd::Repeat(mode) => {
                self.repeat = mode;
                self.reset_prefetch();
                self.sync_loop();
            }
            PlayerCmd::Next => {
                if let Some(i) = self.skip_index() {
                    self.index = i;
                    self.play_prefetched_or_current().await;
                } else if self.queue.get(self.index).is_some_and(|&id| {
                    self.opening != Some(id) && self.engine.shared.current_id.load(Ordering::Relaxed) != id
                }) {
                    // Dernier titre de la file encore en chargement, que ce « suivant » vient d'interrompre (Flow, dont la suite
                    // n'est pas encore là) : relancé. Avant, plus rien ne se lançait et la musique s'arrêtait.
                    self.play_current().await;
                }
            }
            PlayerCmd::Prev => {
                // Comme la plupart des lecteurs : > 3 s => retour au début, sinon piste précédente.
                if self.engine.shared.position_ms.load(Ordering::Relaxed) > 3000 || self.index == 0 {
                    if self.engine.shared.idle.load(Ordering::Relaxed) && self.queue.get(self.index).is_some() {
                        // Plus rien dans le moteur (fin de file) : un retour à 0 ne faisait rien, le titre est relancé.
                        self.retries = 0;
                        self.play_current().await;
                    } else {
                        self.engine.seek(0);
                        self.restart = true;
                    }
                } else {
                    self.index -= 1;
                    self.play_current().await;
                }
            }
        }
    }

    /// Certaines listes de Deezer (Flow, mixes, accueil…) ne donnent que l'artiste principal d'un titre. Quand un titre lancé
    /// n'a qu'un artiste connu, on redemande sa fiche complète en arrière-plan (une fois par session) : un feat apparaît alors
    /// dans le lecteur sans retarder la lecture.
    /// Vérifie, une fois par titre, que sa pochette existe encore chez Deezer ; sinon la remplace par celle de l'album.
    fn check_cover(&mut self, id: i64) {
        // Épisode : sa pochette est celle du podcast (rien à réparer depuis un album).
        if id <= 0 || id == LOCAL_ID || dz_api::is_episode(id) || self.covers_checked.contains(&id) {
            return;
        }
        let Some((url, album)) = self.infos.get(&id).and_then(|i| Some((i.cover_url.clone()?, i.album_id))) else { return };
        // Titre téléchargé : sa pochette est un fichier du téléphone, rien à vérifier chez Deezer (avant, ses essais
        // attendaient ~2 min pour rien). Pas retenu comme vérifié : joué plus tard depuis Deezer, il le sera.
        if !url.starts_with("http") {
            return;
        }
        self.covers_checked.insert(id);
        let (api, tx) = (self.api.clone(), self.cmd_tx.clone());
        tokio::spawn(async move {
            // Refaite après 10 s, 30 s puis 90 s si rien n'a été trouvé : un réseau faible au mauvais moment laissait sinon
            // l'image vide (carré gris) jusqu'au relancement de l'app, le titre étant déjà marqué vérifié. Une pochette
            // bonne ou déjà cherchée sans succès est retenue par `repaired_track_cover` : ces essais-là ne coûtent rien
            // (ou une petite requête).
            for wait in [0, 10, 30, 90] {
                tokio::time::sleep(std::time::Duration::from_secs(wait)).await;
                if let Some(cover) = api.repaired_track_cover(&url, album, id).await {
                    let _ = tx.send(PlayerCmd::CoverFixed { id, cover }).await;
                    return;
                }
            }
        });
    }

    /// Artistes complets (feats) des 100 prochains titres de la file, en une seule requête, dès que la file est connue (et à
    /// chaque suite du Flow). Flow, mixes et accueil ne donnent que l'artiste principal : avant, chaque titre n'était complété
    /// qu'à son lancement, et son feat apparaissait un instant après le titre. Chaque titre n'est demandé qu'une fois ici.
    fn enrich_ahead(&mut self) {
        let ids: Vec<i64> = self
            .queue
            .iter()
            .skip(self.index)
            .take(100)
            .copied()
            .filter(|&id| {
                id > 0 && id != LOCAL_ID && !dz_api::is_episode(id) && !self.enriched.contains(&id) && !self.ahead_asked.contains(&id)
                    // Album, playlist, recherche… donnent déjà tous les artistes : rien à demander pour ces titres. Avant, chaque
                    // file lancée redemandait jusqu'à 100 fiches pour ne rien y changer.
                    && !self.infos.get(&id).is_some_and(|i| i.full_artists || i.artists.len() > 1)
            })
            .collect();
        if ids.is_empty() {
            return;
        }
        if self.ahead_asked.len() > 5000 {
            self.ahead_asked.clear();
        }
        self.ahead_asked.extend(ids.iter().copied());
        let (api, tx) = (self.api.clone(), self.cmd_tx.clone());
        tokio::spawn(async move {
            // Session pas encore ouverte (lecture relancée dès l'ouverture de l'app) : attendue 10 s. Avant, la demande était oubliée,
            // et chaque titre refaisait la sienne à son lancement. Jamais ouverte d'ici : sur un réseau figé, cette demande de fond
            // ferait attendre la vraie ouverture au retour du réseau.
            for _ in 0..20 {
                if api.session().await.is_some() {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(500)).await;
            }
            if api.session().await.is_none() {
                return;
            }
            if let Ok(Ok(infos)) = tokio::time::timeout(Duration::from_secs(10), api.tracks_info(&ids)).await {
                // Un seul message pour toutes : avant, jusqu'à 100 (un par titre avec un feat) pouvaient remplir la file de
                // 32 commandes pendant un chargement, et pause, suivant ou saut étaient refusés.
                let _ = tx.send(PlayerCmd::EnrichMany { infos }).await;
            }
        });
    }

    fn maybe_enrich(&mut self, id: i64) {
        // Épisode : sa fiche est déjà complète (pas d'artistes à compléter).
        if id <= 0 || id == LOCAL_ID || dz_api::is_episode(id) || self.enriched.contains(&id) {
            return;
        }
        self.enriched.insert(id);
        if self.infos.get(&id).is_some_and(|i| i.full_artists || i.artists.len() > 1) {
            return; // déjà complet
        }
        let (api, tx) = (self.api.clone(), self.cmd_tx.clone());
        tokio::spawn(async move {
            if let Ok(Ok(info)) = tokio::time::timeout(Duration::from_secs(10), api.track_info(id)).await {
                let _ = tx.send(PlayerCmd::Enrich { info }).await;
            }
        });
    }

    /// Mémorise les infos affichables de titres. Une fiche déjà connue garde ce qui a été résolu pour la lecture
    /// (jeton, qualité, titre de remplacement), et la liste d'artistes la plus complète des deux : certaines listes
    /// de Deezer ne donnent que l'artiste principal, et la première vue ne doit pas cacher un feat vu ensuite.
    fn seed_infos(&mut self, tracks: Vec<TrackInfo>) {
        for mut t in tracks {
            if let Some(old) = self.infos.get(&t.id) {
                if t.track_token.is_none() {
                    t.track_token = old.track_token.clone();
                    t.fallback_id = old.fallback_id;
                    t.restricted = old.restricted;
                }
                // Qualité du flux en cours (« FLAC »…) : seule la lecture la connaît, une fiche redemandée ne l'a pas.
                t.quality = t.quality.or_else(|| old.quality.clone());
                if old.artists.len() > t.artists.len() {
                    t.artists = old.artists.clone();
                    t.artist = old.artist.clone();
                    t.artist_id = old.artist_id;
                }
                t.full_artists |= old.full_artists;
                t.explicit |= old.explicit;
                t.release_date = t.release_date.or_else(|| old.release_date.clone());
                t.added_at = t.added_at.or_else(|| old.added_at.clone());
                t.cover_url = t.cover_url.or_else(|| old.cover_url.clone());
            }
            // Titre lancé depuis la page, qui n'a pas les jetons : celui reçu avec sa liste. Avant, chaque titre lancé redemandait
            // sa fiche à Deezer avant de jouer.
            t.track_token = t.track_token.or_else(|| dz_api::known_token(t.id));
            // Fiche venue de Deezer avec une pochette supprimée déjà réparée : la réparée reste (sinon la fiche
            // complète redemandée après le début du titre remettait la pochette blanche).
            self.api.apply_cover_fixes(std::slice::from_mut(&mut t));
            self.infos.insert(t.id, t);
        }
    }

    /// Nouvelle file : on oublie les infos des titres qui n'en font plus partie (sinon chaque playlist lancée
    /// s'ajoute en mémoire pour toute la session). Le titre audible est gardé : il est encore affiché.
    fn forget_old_infos(&mut self) {
        let keep: std::collections::HashSet<i64> = self.queue.iter().copied().collect();
        let audible = self.engine.shared.current_id.load(Ordering::Relaxed);
        self.infos.retain(|id, _| keep.contains(id) || *id == audible);
        // Fiches oubliées : leurs artistes complétés aussi. Avant, ces titres restaient notés « déjà complétés » : revenus
        // dans une file (fréquent avec Flow), ils n'étaient plus redemandés et s'affichaient sans leurs feats.
        let infos = &self.infos;
        self.enriched.retain(|id| infos.contains_key(id));
        self.ahead_asked.retain(|id| infos.contains_key(id));
    }

    fn emit_queue(&self) {
        let tracks: Vec<TrackInfo> = self.queue.iter().filter_map(|id| self.infos.get(id).cloned()).collect();
        if let Ok(mut s) = self.snap.lock() {
            s.queue = tracks.clone();
            s.index = self.index;
        }
        let _ = self.events.send(CoreEvent::Queue { tracks, index: self.index });
    }

    fn infos_of(&self, ids: &[i64]) -> Vec<TrackInfo> {
        ids.iter().filter_map(|id| self.infos.get(id).cloned()).collect()
    }

    /// Envoie une modification de la file et l'applique à l'état consultable (même résultat qu'un `emit_queue`, sans tout recopier).
    fn emit_edit(&self, edit: QueueEdit) {
        if let Ok(mut g) = self.snap.lock() {
            let s = &mut *g;
            apply_edit(&mut s.queue, &mut s.index, &edit);
        }
        let _ = self.events.send(CoreEvent::QueueEdit(edit));
    }

    fn emit_index(&self) {
        if let Ok(mut s) = self.snap.lock() {
            s.index = self.index;
        }
        let _ = self.events.send(CoreEvent::QueueIndex(self.index));
    }

    /// Place actuelle du titre `id`, que l'interface montrait à `index`. Les retraits et déplacements demandés pendant un
    /// chargement attendent (voir `race`) : l'interface montre encore l'ancienne file. Avant, seule la place comptait, et sur
    /// réseau lent le titre d'à côté était lancé, retiré ou déplacé. Titre présent deux fois : l'exemplaire le plus proche.
    fn place_of(&self, index: usize, id: i64) -> Option<usize> {
        let same = self.queue.iter().enumerate().filter(|(_, &q)| q == id);
        same.map(|(i, _)| i).min_by_key(|i| i.abs_diff(index))
    }

    /// Index du titre qui suit naturellement (fin de piste), selon le mode de répétition.
    /// Titre visé par le bouton « suivant » : il ignore « répéter le titre » mais respecte « répéter tout ».
    fn skip_index(&self) -> Option<usize> {
        if self.index + 1 < self.queue.len() {
            Some(self.index + 1)
        } else if self.repeats_queue() && !self.queue.is_empty() {
            Some(0)
        } else {
            None
        }
    }

    /// « Suivant » appuyé plusieurs fois pendant un chargement (réseau) : les appuis déjà en attente font avancer la file
    /// sans rien charger, et seul le titre final l'est. Avant, chaque appui chargeait un titre aussitôt quitté. Renvoie la
    /// première autre commande trouvée, à traiter ensuite (dans l'ordre).
    fn skip_queued_nexts(&mut self, rx: &mut mpsc::Receiver<PlayerCmd>) -> Option<PlayerCmd> {
        loop {
            match rx.try_recv() {
                Ok(PlayerCmd::Next) => {
                    if let Some(i) = self.skip_index() {
                        self.index = i;
                    }
                }
                Ok(other) => return Some(other),
                Err(_) => return None,
            }
        }
    }

    fn next_index(&self) -> Option<usize> {
        let len = self.queue.len();
        if len == 0 {
            return None;
        }
        // Flow, podcast : pas de bouton « répéter ». Avant, « répéter le titre » resté allumé y rejouait sans fin le même titre.
        let episode = self.queue.get(self.index).copied().is_some_and(dz_api::is_episode);
        match self.repeat {
            RepeatMode::One if !self.flow && !episode => Some(self.index),
            RepeatMode::All if !self.flow && !(episode && len == 1) => Some((self.index + 1) % len),
            _ => (self.index + 1 < len).then_some(self.index + 1),
        }
    }

    /// « Répéter tout », sauf dans Flow, qui n'a pas ce bouton. Avant, resté allumé d'un album, « suivant » sur le dernier titre
    /// reçu y revenait au tout premier.
    fn repeats_queue(&self) -> bool {
        self.repeat == RepeatMode::All && !self.flow
    }

    /// Flow : quand il reste 4 titres ou moins, on en demande de nouveaux en arrière-plan (sans bloquer la lecture).
    fn top_up_flow(&mut self) {
        if !self.flow || self.flow_fetching || self.queue.len().saturating_sub(self.index + 1) > 4 {
            return;
        }
        self.flow_fetching = true;
        self.flow_retry = None;
        let (api, tx) = (self.api.clone(), self.cmd_tx.clone());
        tokio::spawn(async move {
            let tracks = tokio::time::timeout(Duration::from_secs(15), api.flow()).await.ok().and_then(Result::ok).unwrap_or_default();
            let _ = tx.send(PlayerCmd::FlowMore { tracks }).await;
        });
    }

    /// La file ou le mode a changé : la piste suivante déjà préparée n'est plus la bonne.
    fn reset_prefetch(&mut self) {
        // Toujours le suivant (ajout en fin de file, autre titre déplacé ou retiré…) : gardé. Avant, il était jeté puis
        // retéléchargé (jusqu'à 30 Mo en FLAC).
        if let (Some(i), Some(id)) = (self.prefetched_idx, self.prefetched) {
            if self.next_index() == Some(i) && self.queue.get(i) == Some(&id) {
                return;
            }
        }
        self.prefetched = None;
        self.prefetched_idx = None;
        self.engine.clear_next();
    }

    fn next_random(&mut self) -> u64 {
        // xorshift64* : suffisant pour mélanger une file d'attente.
        self.rng ^= self.rng >> 12;
        self.rng ^= self.rng << 25;
        self.rng ^= self.rng >> 27;
        self.rng.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }

    /// Active (titre courant en tête, reste mélangé) ou désactive (ordre d'origine) l'aléatoire.
    fn apply_shuffle(&mut self, on: bool) {
        if self.queue.is_empty() {
            return;
        }
        let cur = self.queue[self.index.min(self.queue.len() - 1)];
        if on {
            if self.original.is_empty() {
                self.original = self.queue.clone();
            }
            let mut rest: Vec<i64> = self.queue.iter().copied().enumerate().filter(|(i, _)| *i != self.index).map(|(_, id)| id).collect();
            for i in (1..rest.len()).rev() {
                let j = (self.next_random() % (i as u64 + 1)) as usize;
                rest.swap(i, j);
            }
            self.queue = std::iter::once(cur).chain(rest).collect();
            self.index = 0;
        } else if !self.original.is_empty() {
            self.queue = std::mem::take(&mut self.original);
            self.index = self.queue.iter().position(|&q| q == cur).unwrap_or(0);
        }
    }

    /// Active ou coupe le Flow, en le notant aussi dans l'état lisible depuis l'interface.
    fn set_flow(&mut self, on: bool) {
        self.flow = on;
        if let Ok(mut s) = self.snap.lock() {
            s.flow = on;
        }
    }

    fn start_local(&mut self, src: Box<dyn MediaSource>, ext: Option<String>, title: String) {
        self.set_flow(false);
        self.queue.clear();
        self.prefetched = None;
        let info = TrackInfo {
            id: LOCAL_ID, title, artist: "Source locale".into(), album: String::new(),
            duration_s: 0, cover_url: None, track_token: None, quality: None, added_at: None, release_date: None, fallback_id: None, restricted: false, artist_id: 0, album_id: 0, artists: Vec::new(), full_artists: true, disk: 0, explicit: false,
        };
        self.infos.insert(LOCAL_ID, info);
        self.cancel_streams();
        self.loading = Some(LOCAL_ID);
        self.engine.load(LOCAL_ID, src, ext);
    }

    /// Annule tous les flux réseau confiés au moteur (voir `streams`).
    fn cancel_streams(&mut self) {
        self.opening = None;
        for (_, c) in self.streams.drain(..) {
            c.cancel();
        }
    }

    /// Le titre demandé, `id`, n'a pas pu être chargé : l'ancien est arrêté. Sa fin, peut-être déjà annoncée par le moteur, est
    /// ignorée comme pendant un chargement (voir `loading`). Avant, elle faisait avancer la file : le titre demandé était sauté.
    fn stop_for(&mut self, id: i64) {
        self.engine.stop();
        self.cancel_streams();
        self.loading = Some(id);
    }

    /// Joue le titre `index` de la file. S'il est déjà préparé (à partir de 80 % du titre en cours), le moteur passe
    /// directement dessus, avec ce qui est déjà téléchargé ; sinon il est chargé normalement.
    async fn play_prefetched_or_current(&mut self) {
        let id = self.queue.get(self.index).copied();
        let info = id.and_then(|id| self.infos.get(&id).cloned());
        match info {
            Some(info) if self.prefetched == id && self.prefetched_idx == Some(self.index) => {
                // Même annonce que `play_current` (titre prêt) avant le son.
                let _ = self.events.send(CoreEvent::Track(info));
                self.opening = id; // un 2e « suivant » aussitôt après ne le recharge pas (voir `PlayerCmd::Next`)
                self.engine.skip_next();
                // Titre quitté encore en téléchargement sur un réseau figé : le moteur l'attendait, sourd à ce saut (jusqu'à
                // 50 s) alors que le suivant était prêt. Annulé après l'envoi du saut : le moteur le trouve en se réveillant.
                self.streams.retain(|(s, c)| {
                    let keep = Some(*s) == id;
                    if !keep {
                        c.cancel();
                    }
                    keep
                });
            }
            _ => self.play_current().await,
        }
    }

    /// Lance le titre de la file. Refusé par Deezer : le suivant. Avant, la musique s'arrêtait dessus jusqu'à un appui sur
    /// « suivant ».
    async fn play_current(&mut self) {
        self.skipped = 0;
        while let Some(next) = self.load_current().await {
            self.skipped += 1;
            self.error("Titre indisponible sur Deezer, passage au suivant");
            self.index = next;
            self.emit_index();
        }
    }

    /// Titre à essayer à la place de celui de la file, que Deezer refuse.
    fn after_refusal(&self) -> Option<usize> {
        let (len, all) = (self.queue.len(), self.repeats_queue());
        let after = |i: usize| if i < len { Some(i) } else { all.then_some(i % len) };
        // Rechargement du titre entendu (coupure, saut, qualité) : sa position serait appliquée au suivant.
        if self.skipped >= MAX_SKIPS || self.reload_id.is_some() && self.reload_id == self.queue.get(self.index).copied() {
            return None;
        }
        // Un titre de la file joue encore : sauté seulement en avançant (« suivant »). Un titre choisi plus loin, ou
        // « précédent » : la lecture en cours continue, comme avant.
        if let Some(pos) = self.still_playing() {
            if after(pos + 1 + self.skipped) != Some(self.index) {
                return None;
            }
        }
        after(self.index + 1).filter(|&i| i != self.index)
    }

    /// Place dans la file du titre qu'on entend encore, s'il n'est pas celui demandé.
    fn still_playing(&self) -> Option<usize> {
        let sh = &self.engine.shared;
        let playing = sh.current_id.load(Ordering::Relaxed);
        if playing == 0 || Some(&playing) == self.queue.get(self.index) || sh.idle.load(Ordering::Relaxed) {
            return None;
        }
        // Titre deux fois dans la file : la copie d'où l'on avance (« suivant »), sinon la première. Avant, toujours la
        // première : suivant raté, la file repartait de là.
        let (len, back) = (self.queue.len(), self.skipped + 1);
        let before = (self.index + len * back).checked_sub(back)? % len.max(1);
        if self.queue.get(before) == Some(&playing) { Some(before) } else { self.queue.iter().position(|&q| q == playing) }
    }

    /// Charge le titre de la file. Refusé par Deezer : la place du titre à essayer à la place (voir `after_refusal`).
    async fn load_current(&mut self) -> Option<usize> {
        let &id = self.queue.get(self.index)?;
        // Relance après coupure encore prévue (précédent, lecture, suivant pendant l'attente) : ce chargement la remplace.
        // Avant, elle rechargeait le titre une 2e fois, à la position d'avant la coupure (précédent → retour à 2:05).
        self.recover_at = None;
        self.prefetched = None;
        // En pause avant cette demande (et non pendant) : voir `left_paused`.
        let paused = self.engine.shared.paused.load(Ordering::Relaxed);
        let resolved = {
            let _preparing = Preparing::start(&self.engine.shared);
            self.resolve(id).await
        };
        match resolved {
            Ok(r) => {
                if r.preview {
                    self.error("Lecture complète indisponible : aperçu de 30 s (flux Deezer chiffré).");
                }
                let _ = self.events.send(CoreEvent::Track(r.info));
                self.maybe_enrich(id);
                // Annulés seulement maintenant que le nouveau titre est prêt : si sa résolution échoue, l'ancien continue.
                self.cancel_streams();
                self.streams.extend(r.cancel.map(|c| (id, c)));
                self.loading = Some(id);
                self.opening = Some(id);
                self.loaded_at = self.engine.shared.position_ms.load(Ordering::Relaxed);
                self.engine.load(id, r.src, r.ext);
                // Épisode commencé : il reprend où il en était.
                if let Some(ms) = self.resume_at.remove(&id).filter(|&ms| ms > 0) {
                    self.engine.seek(ms);
                }
            }
            Err(e) => {
                if let Some(next) = e.is_refusal().then(|| self.after_refusal()).flatten() {
                    return Some(next);
                }
                // Même titre deux fois de suite, « suivant » raté : le moteur ne l'ouvre plus. Avant, lecture ne le retentait pas.
                if self.opening == Some(id) {
                    self.opening = None;
                }
                // Réseau en cause et plus rien à entendre : la musique repartira seule. Dit une fois, pas à chaque essai.
                let again = self.net_wait.is_some(); // essai de plus pendant l'attente (voir `maybe_rejoin`)
                // Titre redemandé pendant qu'il joue (qualité changée, retouché dans la file) : il continue, rien à attendre. Avant, il
                // était coupé et retéléchargé au retour du réseau. Flux coupé (`cut`) : seule la réserve joue encore, on attend.
                let sh = &self.engine.shared;
                let heard = !self.cut && sh.current_id.load(Ordering::Relaxed) == id && !sh.idle.load(Ordering::Relaxed);
                // Même demandé pendant une pause : avant, il n'attendait pas, et la musique ne partait jamais au retour du réseau. Le
                // titre en pause, de la même file ou non, est alors quitté.
                let left_paused = paused && e.may_come_back() && self.still_playing().is_some();
                let still = self.still_playing().filter(|_| !left_paused);
                let wait = e.may_come_back() && !heard && still.is_none();
                if !wait {
                    self.net_wait = None;
                }
                // Le titre demandé n'a pas pu être chargé (réseau coupé, changement de réseau…) : si un autre titre
                // joue encore, la file revient dessus, pour que l'interface ne montre pas un titre qu'on n'entend pas.
                let playing = self.engine.shared.current_id.load(Ordering::Relaxed);
                // Titre fini ou lâché par le moteur (`idle`) : il ne joue plus, la file reste sur le titre demandé. Avant, elle
                // revenait sur lui : réseau coupé à la fin d'un titre, un appui sur lecture rejouait l'ancien depuis le début.
                let idle = self.engine.shared.idle.load(Ordering::Relaxed);
                if wait && again && idle {
                    // Déjà arrêté et annoncé au premier échec : l'arrêt, refait à chaque essai, remettait la position à zéro un instant.
                } else if let Some(pos) = still {
                    self.index = pos;
                    self.emit_index();
                    if let Some(info) = self.infos.get(&playing) {
                        let _ = self.events.send(CoreEvent::Track(info.clone()));
                    }
                } else if playing == id && idle {
                    // Relance d'un titre (moteur vide) impossible : rien ne joue.
                    self.engine.shared.playing.store(false, Ordering::Relaxed);
                    // Redemandé depuis le début : la position de sa dernière écoute est oubliée. Avant, au retour du réseau, un
                    // titre fini ne repartait jamais, et « précédent » pendant l'attente reprenait au milieu.
                    if self.reload_id != Some(id) {
                        self.engine.seek(0);
                    }
                    // L'interface montrait un autre titre (« suivant », puis « précédent », sans réseau) : elle revient sur lui.
                    if self.snap.lock().is_ok_and(|s| s.index != self.index) {
                        self.emit_index();
                        if let Some(info) = self.infos.get(&id) {
                            let _ = self.events.send(CoreEvent::Track(info.clone()));
                        }
                    }
                } else if playing != 0 && playing != id && idle {
                    // L'ancien titre était fini : sa fin est annoncée d'abord (avancée d'un épisode gardée), puis le titre demandé,
                    // que l'interface n'a pas encore reçu si c'est un enchaînement. Un appui sur lecture le retente.
                    let _ = self.events.send(CoreEvent::Stopped);
                    self.emit_index();
                    if let Some(info) = self.infos.get(&id) {
                        let _ = self.events.send(CoreEvent::Track(info.clone()));
                    }
                    self.stop_for(id);
                } else if playing != id {
                    // Le titre qui jouait n'est plus dans la file (autre album, recherche…) : il est arrêté, l'interface
                    // montre le titre demandé en pause, et un appui sur lecture le retente (moteur vide, voir `Resume`).
                    // Avant, l'ancien son continuait derrière la pochette du titre qui ne s'était pas lancé.
                    self.stop_for(id);
                    let _ = self.events.send(CoreEvent::Stopped);
                    if left_paused {
                        self.emit_index();
                    }
                    // Titres sautés, ou titre en pause de la même file : l'interface ne montre pas encore celui-ci.
                    if let Some(info) = self.infos.get(&id).filter(|_| self.skipped > 0 || left_paused) {
                        let _ = self.events.send(CoreEvent::Track(info.clone()));
                    }
                }
                // Rechargement raté : une prochaine lecture de ce titre sera bien une nouvelle écoute.
                self.reload_id = None;
                if !wait {
                    self.error(e);
                } else if !again {
                    self.error(e.waiting());
                }
                if wait {
                    self.engine.shared.paused.store(false, Ordering::Relaxed); // lecture demandée : la pause d'avant est finie
                    self.wait_for_network();
                }
            }
        }
        None
    }

    async fn resolve(&mut self, id: i64) -> Result<Resolved, ResolveError> {
        #[cfg(test)]
        if tests::REFUSED.contains(&id) {
            return Err(dz_api::DeezerError::NoMediaSource.into());
        }
        #[cfg(test)]
        if tests::OFFLINE.contains(&id) {
            return Err(dz_api::DeezerError::Unreachable.into());
        }
        // Épisode de podcast : un simple fichier chez l'hébergeur du podcast, non chiffré. Pas d'écoute comptée chez Deezer
        // (aucun format retenu, voir `track_listen`) : ce n'est pas un titre.
        if dz_api::is_episode(id) {
            // Pubs insérées par l'hébergeur (Megaphone, Audiomeans) : retirées du fichier lu, voir `Spliced`.
            let (url, cuts) = self.api.episode_stream(id).await?;
            let mut info = match self.infos.get(&id) {
                Some(info) => info.clone(),
                None => self.api.episode_info(id).await?,
            };
            let ext = url.split(['?', '#']).next().and_then(|u| u.rsplit_once('.')).map(|(_, e)| e.to_lowercase()).filter(|e| e.len() <= 4);
            info.quality = Some(ext.as_deref().unwrap_or("mp3").to_uppercase());
            self.infos.insert(id, info.clone());
            let reader = StreamReader::spawn(&Handle::current(), self.api.http().clone(), url, Arc::new(Passthrough));
            let cancel = Some(reader.cancel_handle());
            let src: Box<dyn MediaSource> = if cuts.is_empty() { Box::new(reader) } else { Box::new(Spliced::new(reader, cuts)) };
            return Ok(Resolved { src, ext: ext.or(Some("mp3".into())), info, preview: false, cancel });
        }
        // Jeton gardé en mémoire depuis une lecture précédente : il peut avoir expiré (environ 24 h).
        let cached = self.infos.get(&id).filter(|i| i.track_token.is_some()).cloned();
        // Récupération rapide (essais en parallèle) si Deezer refuse le titre ; `stream_id` est celui d'un titre de remplacement
        // si Deezer en impose un (il sert à la clé de déchiffrement).
        let resolved = self.api.media_with_recovery(id, cached, self.quality).await?;
        let (media, stream_id, mut info) = (resolved.media, resolved.stream_id, resolved.info);

        // Chiffrement inconnu (nouveau type chez Deezer) : avant, il recevait quand même le déchiffreur par blocs de Deezer
        // (son illisible, puis 2 nouvelles tentatives et une erreur). Il passe maintenant par l'aperçu de 30 s, comme un flux
        // chiffré sans déchiffreur (même règle que l'app iPhone).
        let known: Option<Arc<dyn ChunkDecryptor>> = match &media.cipher {
            Cipher::None => Some(Arc::new(Passthrough)),
            Cipher::BlockStripe => self.decryptors.as_ref().and_then(|f| f(stream_id)),
            Cipher::Other(_) => None,
        };
        let other = media.cipher.clone();
        let dec: Arc<dyn ChunkDecryptor> = match known {
            Some(d) => d,
            None => {
                // Repli : l'aperçu public de 30 s n'est pas chiffré.
                return match self.api.preview_url(id).await {
                    Ok(url) => {
                        info.quality = Some("Aperçu 30 s".into());
                        self.infos.insert(id, info.clone());
                        let reader = StreamReader::spawn(
                            &Handle::current(), self.api.http().clone(), url, Arc::new(Passthrough),
                        );
                        let cancel = Some(reader.cancel_handle());
                        Ok(Resolved { src: Box::new(reader), ext: Some("mp3".into()), info, preview: true, cancel })
                    }
                    Err(_) => Err(ResolveError::Encrypted(other)),
                };
            }
        };
        info.quality = Some(format_label(&media.format));
        self.api.apply_cover_fixes(std::slice::from_mut(&mut info));
        self.infos.insert(id, info.clone());
        // Au-delà de 500 titres, la table est vidée sauf le titre audible et le suivant préparé. Avant, elle l'était en
        // entier, et le suivant perdait son format : son écoute n'était jamais signalée à Deezer.
        if self.formats.len() > 500 {
            let audible = self.engine.shared.current_id.load(Ordering::Relaxed);
            let next = self.prefetched;
            self.formats.retain(|k, _| *k == audible || Some(*k) == next);
        }
        self.formats.insert(id, media.format.clone());
        let ext = if media.format.to_ascii_uppercase().starts_with("FLAC") { "flac" } else { "mp3" };
        let reader = StreamReader::spawn(&Handle::current(), self.api.http().clone(), media.url, dec);
        let cancel = Some(reader.cancel_handle());
        Ok(Resolved { src: Box::new(reader), ext: Some(ext.into()), info, preview: false, cancel })
    }

    async fn on_engine(&mut self, ev: EngineEvent) {
        // Titre confié au moteur qui n'a pas pu s'ouvrir (0 : aucune sortie audio) : un appui sur lecture le retente. Avant, lu
        // dans `StateChanged`, l'échec d'un titre déjà remplacé comptait aussi : son remplaçant était chargé deux fois.
        let unopened = matches!(&ev, EngineEvent::Error { id, .. } if *id == 0 || self.opening == Some(*id));
        if unopened {
            self.opening = None;
        }
        match ev {
            EngineEvent::TrackStarted { id } => {
                if self.opening == Some(id) {
                    self.opening = None;
                }
                // Départ d'un titre déjà remplacé (autre titre demandé pendant qu'il s'ouvrait) : ni annoncé, ni suivi par la
                // file. Avant, il s'affichait à la place du titre demandé et comptait comme son départ (chargement arrêté
                // avant que le son arrive).
                if self.loading.is_some_and(|l| l != id) && self.prefetched != Some(id) {
                    return;
                }
                self.loading = None;
                self.net_wait = None;
                self.unreadable = 0;
                // Relance prévue de ce même titre, coupé avant sa première demi-seconde (le moteur annonce l'erreur, puis le départ) :
                // gardée. Avant, elle était oubliée et la file passait au suivant.
                if self.prefetched == Some(id) || self.queue.get(self.index) != Some(&id) {
                    self.recover_at = None;
                }
                if self.recover_at.is_none() {
                    self.cut = false;
                }
                // Plus le suivant de la file (retiré, « Lire ensuite », aléatoire…) alors que le moteur l'enchaînait déjà : le vrai
                // suivant part tout de suite. Avant, il jouait en entier, et la file sautait les titres placés avant lui.
                let next = self.next_index().and_then(|i| self.queue.get(i)).copied();
                let expected = [self.prefetched, self.queue.get(self.index).copied(), next].contains(&Some(id));
                if id != LOCAL_ID && !self.queue.is_empty() && !(expected && self.queue.contains(&id)) {
                    if self.next_index().is_none() {
                        self.engine.stop();
                        self.cancel_streams();
                    }
                    return Box::pin(self.on_engine(EngineEvent::Finished { id })).await;
                }
                // Épisode préparé d'avance (enchaîné après le précédent) : il reprend aussi où il en était.
                if let Some(ms) = self.resume_at.remove(&id).filter(|&ms| ms > 0) {
                    self.engine.seek(ms);
                }
                // Nouveau départ du titre (y compris le même, répété) ; un rechargement à la même position n'en est pas un.
                if self.reload_id.take() != Some(id) {
                    self.restart = true;
                    self.retries = 0; // vrai nouveau départ (une reprise après coupure garde son compte de tentatives)
                }
                if self.prefetched == Some(id) {
                    // Transition gapless : la file avance toute seule, jusqu'à l'index préparé.
                    if let Some(i) = self.prefetched_idx.take() {
                        self.index = i;
                    }
                    self.prefetched = None;
                } else if self.queue.get(self.index) != Some(&id) {
                    // Titre en double dans la file : la copie en cours est gardée (on sautait à la première).
                    // Suivant déjà préparé par le moteur mais oublié ici (titre demandé entre-temps, raté) : la copie qui suit, pas la
                    // première.
                    let next = self.next_index().filter(|&i| self.queue[i] == id);
                    if let Some(pos) = next.or_else(|| self.queue.iter().position(|&q| q == id)) {
                        self.index = pos;
                    }
                }
                // Flux d'un titre qui n'est plus ni joué ni préparé : le moteur les a lâchés, on oublie leur poignée.
                let next = self.prefetched;
                self.streams.retain(|(s, _)| *s == id || Some(*s) == next);
                self.emit_index();
                self.top_up_flow();
                self.maybe_enrich(id); // enchaînement automatique : même vérification des artistes
                self.check_cover(id);
                if let Some(info) = self.infos.get(&id) {
                    if let Ok(mut s) = self.snap.lock() {
                        s.current = Some(info.clone());
                    }
                    let _ = self.events.send(CoreEvent::Track(info.clone()));
                }
            }
            EngineEvent::Finished { .. } if self.recover_at.is_some() => {} // fin factice due à la coupure
            EngineEvent::Finished { .. } if self.net_wait.is_some() => self.wait_for_network(), // pareil, le réseau étant attendu
            // Fin de l'ancien titre, arrivée pendant le chargement de celui demandé : la file est déjà la nouvelle. Avant, elle
            // avançait d'un cran, et le 2e titre de l'album touché partait à la place du 1er.
            // Même titre redemandé juste avant sa fin : pareil (le départ du nouveau remet `loading` à zéro avant sa propre fin).
            EngineEvent::Finished { .. } if self.loading.is_some() => {}
            EngineEvent::Finished { .. } => {
                // Préchargement raté (ou fin de file) : on tente quand même d'enchaîner.
                if let Some(i) = self.next_index() {
                    self.index = i;
                    self.play_prefetched_or_current().await;
                } else {
                    // Fin de la file : l'écoute du dernier titre se termine là et part tout de suite. Avant, elle attendait
                    // le titre suivant ou le lancement suivant (absente de « Écoutés récemment » en attendant).
                    self.restart = true;
                    let _ = self.events.send(CoreEvent::Stopped);
                }
            }
            EngineEvent::StateChanged => {} // la boucle notifie `changed` après chaque événement
            // Le titre préparé n'était plus disponible dans le moteur : chargement normal du titre demandé.
            // Saut dans un titre déjà entièrement décodé (sa dernière demi-seconde, ou suivant déjà enchaîné) : le moteur l'a
            // arrêté, il est rechargé à la position voulue (même écoute). Avant, le saut était ignoré.
            // En pause : la reprise le recharge (voir `Resume`).
            EngineEvent::SeekFailed { .. } if self.engine.shared.paused.load(Ordering::Relaxed) => self.opening = None,
            EngineEvent::SeekFailed { ms } => {
                if self.queue.get(self.index).is_some() {
                    self.reload_id = self.queue.get(self.index).copied();
                    self.retries = 0;
                    self.prefetched = None;
                    self.prefetched_idx = None;
                    self.play_current().await;
                    self.engine.seek(ms);
                }
            }
            EngineEvent::SkipFailed => {
                self.prefetched = None;
                self.prefetched_idx = None;
                self.play_current().await;
            }
            EngineEvent::DeviceLost => {
                self.error("Sortie audio perdue (casque ou périphérique débranché ?). Lecture en pause : appuie sur lecture pour reprendre.");
            }
            // Flux annulé volontairement (autre titre, arrêt) : rien à signaler.
            EngineEvent::Error { msg, .. } if msg.contains(dz_stream::CANCELLED) => {}
            EngineEvent::Error { id, msg } => {
                // Titre Deezer en cours interrompu (coupure réseau…) : on retente, 2 fois au plus. Les MP3 importés
                // (identifiant négatif) aussi : avant, `id > 0` les excluait alors qu'ils passent par le même flux.
                let current = self.queue.get(self.index) == Some(&id);
                // Le titre a avancé depuis la coupure d'avant : ses tentatives repartent. Avant, la 3e coupure d'un titre ou d'un
                // long épisode, même bien plus tard, passait au suivant. Un fichier abîmé, lui, échoue toujours au même endroit.
                if current {
                    let pos = self.engine.shared.position_ms.load(Ordering::Relaxed);
                    if pos.abs_diff(self.cut_at) > 10_000 {
                        self.retries = 0;
                    }
                    self.cut_at = pos;
                    self.cut = true;
                }
                if current && id != 0 && self.retries < 2 && self.recover_at.is_none() {
                    self.retries += 1;
                    self.recover_at = Some(Instant::now() + Duration::from_millis(1200));
                    if self.net_wait.is_none() {
                        self.error("Lecture interrompue, nouvelle tentative…");
                    }
                } else if self.net_wait.is_none() {
                    // Impossible à ouvrir (épisode retiré par son hébergeur, fichier abîmé) : le moteur n'annonce aucune fin. Avant, la
                    // musique s'arrêtait là, même avec des titres après. Pas en pause, ni sans fin si plus rien ne s'ouvre.
                    let sh = &self.engine.shared;
                    if current && unopened && self.unreadable < MAX_SKIPS && sh.idle.load(Ordering::Relaxed) && !sh.paused.load(Ordering::Relaxed) {
                        self.reload_id = None; // ses nouvelles tentatives : voir `after_refusal`
                        if let Some(next) = self.after_refusal() {
                            self.unreadable += 1;
                            self.retries = 0;
                            self.error("Titre illisible, passage au suivant.");
                            self.index = next;
                            self.emit_index();
                            return self.play_current().await;
                        }
                    }
                    self.error(msg);
                } else if current && self.recover_at.is_none() {
                    self.wait_for_network(); // ouverture ratée pendant l'attente : prochain essai dans `NET_RETRY`
                }
            }
        }
    }

    /// Réveil chaque seconde : lecture en cours, ou relance après coupure en attente (sauf en pause : elle attend la
    /// reprise, plus de réveil pour rien).
    fn busy(&self) -> bool {
        let sh = &self.engine.shared;
        ((self.recover_at.is_some() || self.net_wait.is_some()) && !sh.paused.load(Ordering::Relaxed)) || sh.playing.load(Ordering::Relaxed)
    }

    /// Relance le titre en cours (nouvelle adresse de flux, jeton frais) à la position où il s'est arrêté.
    async fn maybe_recover(&mut self) {
        let Some(at) = self.recover_at else { return };
        if Instant::now() < at {
            return;
        }
        // En pause (appui de l'utilisateur, sortie perdue) : la relance attend la reprise. Avant, elle relançait la
        // musique malgré la pause.
        if self.engine.shared.paused.load(Ordering::Relaxed) {
            return;
        }
        self.recover_at = None;
        let pos = self.engine.shared.position_ms.load(Ordering::Relaxed);
        self.infos.remove(&self.queue.get(self.index).copied().unwrap_or(0)).map(|mut i| {
            i.track_token = None; // force une résolution fraîche
            i
        }).map(|i| self.infos.insert(i.id, i));
        self.reload_id = self.queue.get(self.index).copied();
        self.play_current().await;
        // Réseau absent : la position attend avec lui. Avant, l'épisode ou le titre repartait de 0:00 à son retour.
        if pos > 1000 && (self.reload_id.is_some() || self.net_wait.is_some()) {
            self.engine.seek(pos);
        }
    }

    /// Plus rien dans le moteur (file terminée, titre en échec) : une simple reprise ne jouait rien. Le titre affiché est
    /// rechargé, à sa position s'il n'était pas fini, sinon depuis le début.
    async fn reload_idle(&mut self) {
        let sh = &self.engine.shared;
        // Durée du titre d'avant, si celui-ci ne s'est pas encore ouvert : elle ne compte pas. Avant, une reprise à 45 min était
        // comparée aux 3 min d'une chanson, et repartait du début.
        let opened = self.queue.get(self.index) == Some(&sh.current_id.load(Ordering::Relaxed));
        let (pos, dur) = (sh.position_ms.load(Ordering::Relaxed), if opened { sh.duration_ms.load(Ordering::Relaxed) } else { 0 });
        // Durée inconnue (0) : rien n'a encore joué depuis l'ouverture, la position est celle de la reprise demandée.
        // Avant, reprise ratée (réseau) puis nouvel appui : le titre repartait de 0:00.
        let resume_at = (pos > 1000 && (dur == 0 || pos + 2000 < dur)).then_some(pos);
        if resume_at.is_some() {
            self.reload_id = self.queue.get(self.index).copied(); // même écoute, pas une nouvelle
        }
        self.retries = 0;
        self.play_current().await;
        if let Some(pos) = resume_at {
            self.engine.seek(pos);
        }
        self.emit_index();
    }

    /// Musique arrêtée faute de réseau : elle repartira seule (voir `maybe_rejoin`). `NET_WAIT` compte depuis le premier échec.
    fn wait_for_network(&mut self) {
        let now = Instant::now();
        let since = self.net_wait.map_or(now, |(since, _)| since);
        self.net_wait = (now - since < NET_WAIT).then_some((since, now + NET_RETRY));
    }

    /// Attente du réseau : nouvel essai toutes les `NET_RETRY`, ou dès son retour (voir `NetworkBack`). Avant, la musique
    /// coupée par une longue panne ne repartait jamais seule. Une pause ou une autre lecture y met fin (voir `on_cmd`).
    async fn maybe_rejoin(&mut self) {
        let Some((since, next)) = self.net_wait else { return };
        if since.elapsed() >= NET_WAIT || self.engine.shared.paused.load(Ordering::Relaxed) {
            self.net_wait = None;
            return;
        }
        if Instant::now() < next || self.recover_at.is_some() {
            return;
        }
        // Coupé dans ses 2 dernières secondes : fini, la file continue. Rechargé, il repartait de 0:00 (voir `reload_idle`).
        let sh = &self.engine.shared;
        let (id, pos, dur) = (sh.current_id.load(Ordering::Relaxed), sh.position_ms.load(Ordering::Relaxed), sh.duration_ms.load(Ordering::Relaxed));
        if dur > 0 && pos > 1000 && pos + 2000 >= dur && self.queue.get(self.index) == Some(&id) {
            self.net_wait = None;
            self.loading = None;
            return self.on_engine(EngineEvent::Finished { id }).await;
        }
        // Titre trouvé : le temps que son début arrive. Il met fin à l'attente en partant (voir `TrackStarted`).
        self.net_wait = Some((since, Instant::now() + 4 * NET_RETRY));
        self.reload_idle().await;
    }

    /// À 80 % de la piste (ou à `fondu + 10 s` de la fin), prépare la suivante pour une transition sans coupure.
    /// Titre suivant = titre en cours (« Répéter le titre », ou file d'un seul titre en « Répéter tout ») : le moteur le
    /// rejoue lui-même depuis le début avec ce qu'il a déjà reçu (voir `Engine::set_loop`), rien n'est préparé. Avant, il
    /// était redemandé et retéléchargé en entier à chaque tour. Vrai dans ce cas.
    fn sync_loop(&mut self) -> bool {
        let looping = self.next_index() == Some(self.index);
        self.engine.set_loop(looping);
        if looping && self.prefetched.is_some() {
            self.prefetched = None;
            self.prefetched_idx = None;
            self.engine.clear_next();
        }
        looping
    }

    async fn maybe_prefetch(&mut self) {
        if self.sync_loop() {
            return;
        }
        let sh = &self.engine.shared;
        let (pos, dur) = (sh.position_ms.load(Ordering::Relaxed), sh.duration_ms.load(Ordering::Relaxed));
        let xf = sh.crossfade_ms.load(Ordering::Relaxed);
        let due = pos * 100 >= dur * 80 || (xf > 0 && dur.saturating_sub(pos) <= xf + 10_000);
        if dur == 0 || !sh.playing.load(Ordering::Relaxed) || !due {
            return;
        }
        let Some(next_i) = self.next_index() else { return };
        let Some(&next) = self.queue.get(next_i) else { return };
        if self.prefetched == Some(next) {
            return;
        }
        // Titre en cours pas encore entièrement reçu : tout le débit lui reste. Avant, sur un réseau tout juste assez rapide,
        // le suivant en prenait la moitié et la fin du titre était hachée.
        let now = self.queue.get(self.index).copied();
        if self.streams.iter().any(|(s, c)| Some(*s) == now && !c.received()) {
            return;
        }
        if self.prefetch_after.is_some_and(|at| Instant::now() < at) {
            return;
        }
        self.prefetched = Some(next); // même s'il est refusé : pas redemandé à chaque tour
        self.prefetched_idx = Some(next_i);
        let failed_before = self.prefetch_after.take().is_some();
        match self.resolve(next).await {
            Ok(r) => {
                // Un ancien préchargement (autre titre) est remplacé par celui-ci dans le moteur.
                // Gardés : le titre audible et celui de la file (chargé mais pas encore audible).
                let audible = self.engine.shared.current_id.load(Ordering::Relaxed);
                let current = self.queue.get(self.index).copied();
                self.streams.retain(|(s, c)| {
                    let keep = *s == audible || Some(*s) == current;
                    if !keep {
                        c.cancel();
                    }
                    keep
                });
                // Pas de fondu avec un podcast : reprendre l'épisode à sa position coupait la fin du titre, les voix se mêlaient.
                let talk = dz_api::is_episode(next) || current.is_some_and(dz_api::is_episode);
                let first = r.cancel.clone();
                self.streams.extend(r.cancel.map(|c| (next, c)));
                self.engine.queue_next(next, r.src, r.ext, move || !talk && first.as_ref().is_none_or(StreamCancel::started));
            }
            Err(e) => {
                // Réseau coupé : retentée 5 s plus tard. Avant, une seule fois : même revenu avant la fin du titre, le réseau ne
                // servait à rien (blanc entre les deux titres, pas de fondu, ou musique arrêtée).
                if e.is_unreachable() {
                    self.prefetched = None;
                    self.prefetched_idx = None;
                    self.prefetch_after = Some(Instant::now() + Duration::from_secs(5));
                }
                if !failed_before {
                    self.error(format!("préchargement: {e}"));
                }
            }
        }
    }
}

/// Applique une modification à une copie de la file (l'interface fait exactement la même chose de son côté).
pub fn apply_edit(queue: &mut Vec<TrackInfo>, index: &mut usize, edit: &QueueEdit) {
    match edit {
        QueueEdit::Insert { at, tracks, index: i } => {
            let at = (*at).min(queue.len());
            queue.splice(at..at, tracks.iter().cloned());
            *index = *i;
        }
        QueueEdit::Remove { at, index: i } => {
            if *at < queue.len() {
                queue.remove(*at);
            }
            *index = *i;
        }
        QueueEdit::Move { from, to, index: i } => {
            if *from < queue.len() && *to < queue.len() {
                let t = queue.remove(*from);
                queue.insert(*to, t);
            }
            *index = *i;
        }
        QueueEdit::Update { track, index: i } => {
            for t in queue.iter_mut().filter(|t| t.id == track.id) {
                *t = track.clone();
            }
            *index = *i;
        }
    }
}

fn seed() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0x9E37_79B9_7F4A_7C15)
        | 1
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Épisode repris : la position demandée est appliquée à son départ, une seule fois.
    #[tokio::test]
    async fn an_episode_resumes_once_at_its_position() {
        let ep = dz_api::EPISODE_BASE + 5;
        let mut a = actor(vec![ep], 0);
        a.on_cmd(PlayerCmd::ResumeAt { positions: vec![(ep, 90_000)] }).await;
        assert_eq!(a.resume_at.get(&ep), Some(&90_000));
        a.on_engine(EngineEvent::TrackStarted { id: ep }).await;
        assert!(a.resume_at.is_empty());
    }

    /// « Lire à partir de » : le titre en cours reste, la suite devient la liste choisie, dans l'ordre (ou mélangée après le
    /// titre choisi en aléatoire).
    #[tokio::test]
    async fn continue_with_keeps_the_current_track_and_replaces_what_follows() {
        let mut a = actor(vec![-1, -2, -3], 1);
        a.on_cmd(PlayerCmd::ContinueWith { tracks: vec![track(-7), track(-8)], context: None }).await;
        assert_eq!((a.queue.clone(), a.index), (vec![-2, -7, -8], 0));
        let mut a = actor(vec![-1, -2], 0);
        a.shuffle = true;
        a.on_cmd(PlayerCmd::ContinueWith { tracks: (5..30).map(|i| track(-i)).collect(), context: None }).await;
        assert_eq!((a.queue[0], a.queue[1], a.queue.len()), (-1, -5, 26));
        let mut rest = a.queue[2..].to_vec();
        rest.sort_unstable_by(|x, y| y.cmp(x));
        assert_eq!(rest, (6..30).map(|i| -i).collect::<Vec<_>>());
        assert_eq!(a.original, std::iter::once(-1).chain((5..30).map(|i| -i)).collect::<Vec<_>>());
    }

    /// Départ d'un titre remplacé pendant son ouverture : ignoré (avant, la file y revenait et l'app l'affichait à la place
    /// du titre demandé) ; celui du titre demandé compte normalement.
    #[tokio::test]
    async fn a_replaced_track_starting_late_is_ignored() {
        let mut a = actor(vec![-1, -2], 1);
        a.loading = Some(-2);
        a.on_engine(EngineEvent::TrackStarted { id: -1 }).await;
        assert_eq!((a.index, a.restart, a.loading), (1, false, Some(-2)));
        a.on_engine(EngineEvent::TrackStarted { id: -2 }).await;
        assert_eq!((a.index, a.restart, a.loading), (1, true, None));
    }

    /// « Lecture » deux fois, ou « suivant » sur le dernier titre encore en chargement. Titres refusés : un essai de
    /// chargement laisse une erreur, rien ne part sur le réseau.
    #[tokio::test]
    async fn play_twice_loads_once_and_next_on_the_last_track_keeps_loading_it() {
        let mut a = actor(vec![-400], 0);
        let (tx, mut rx) = mpsc::unbounded_channel();
        a.events = tx;
        let mut tried = || std::iter::from_fn(|| rx.try_recv().ok()).any(|e| matches!(e, CoreEvent::Error(_)));
        a.engine.shared.idle.store(true, Ordering::Relaxed);
        a.run_later(vec![PlayerCmd::Resume], None).await;
        a.run_later(vec![PlayerCmd::Resume, PlayerCmd::Prev], Some(&PlayerCmd::Stop)).await;
        assert!(!tried(), "appuis pendant un chargement : pas un de plus");
        a.opening = Some(-400);
        a.on_cmd(PlayerCmd::Resume).await;
        a.on_cmd(PlayerCmd::Next).await;
        assert!(!tried(), "le moteur ouvre déjà ce titre");
        a.engine.shared.idle.store(true, Ordering::Relaxed);
        a.on_engine(EngineEvent::Error { id: -9, msg: dz_stream::CANCELLED.into() }).await; // titre remplacé avant
        a.on_cmd(PlayerCmd::Resume).await;
        assert!(!tried(), "l'échec d'un autre titre ne compte pas");
        a.on_engine(EngineEvent::Error { id: -400, msg: dz_stream::CANCELLED.into() }).await;
        a.on_cmd(PlayerCmd::Resume).await;
        assert!(tried(), "ouverture ratée : un appui le retente");
        a.engine.shared.current_id.store(-5, Ordering::Relaxed); // l'ancien titre
        a.on_cmd(PlayerCmd::Next).await;
        assert!(tried(), "dernier titre pas encore lancé : relancé");
        a.engine.shared.current_id.store(-400, Ordering::Relaxed);
        a.on_cmd(PlayerCmd::Next).await;
        assert!(!tried(), "dernier titre en cours : rien après lui");
        // Dernier titre déjà préparé : « suivant » deux fois de suite y passe sans le recharger.
        let mut a = actor(vec![-5, -400], 0);
        let (tx, mut rx) = mpsc::unbounded_channel();
        a.events = tx;
        a.seed_infos(vec![track(-5), track(-400)]);
        (a.prefetched, a.prefetched_idx) = (Some(-400), Some(1));
        a.engine.shared.current_id.store(-5, Ordering::Relaxed);
        a.on_cmd(PlayerCmd::Next).await;
        a.on_cmd(PlayerCmd::Next).await;
        assert!(!std::iter::from_fn(|| rx.try_recv().ok()).any(|e| matches!(e, CoreEvent::Error(_))));
    }

    /// Coupure avant la première demi-seconde : erreur, départ, fin. Le titre est retenté, pas sauté.
    #[tokio::test]
    async fn a_track_cut_before_it_is_heard_is_tried_again() {
        let mut a = actor(vec![-1, -2], 0);
        a.on_engine(EngineEvent::Error { id: -1, msg: "coupé".into() }).await;
        a.on_engine(EngineEvent::TrackStarted { id: -1 }).await;
        a.on_engine(EngineEvent::Finished { id: -1 }).await;
        assert!(a.index == 0 && a.recover_at.is_some());
        // Suivant enchaîné entre-temps : plus rien à retenter.
        (a.prefetched, a.prefetched_idx) = (Some(-2), Some(1));
        a.on_engine(EngineEvent::TrackStarted { id: -2 }).await;
        assert!(a.index == 1 && a.recover_at.is_none());
    }

    /// Suivant retiré de la file alors que le moteur l'enchaînait déjà : le vrai suivant part, ou la lecture s'arrête.
    #[tokio::test]
    async fn a_removed_track_that_starts_anyway_gives_way_to_the_next_one() {
        let mut a = actor(vec![-1, -400], 0);
        let (tx, mut rx) = mpsc::unbounded_channel();
        a.events = tx;
        a.on_engine(EngineEvent::TrackStarted { id: -9 }).await;
        assert_eq!(a.index, 1);
        while rx.try_recv().is_ok() {}
        a.loading = None;
        a.on_engine(EngineEvent::TrackStarted { id: -9 }).await;
        assert!(matches!(rx.try_recv(), Ok(CoreEvent::Stopped)));
    }

    /// File modifiée pendant que le moteur enchaînait déjà l'ancien suivant : le titre ajouté part, rien n'est sauté.
    #[tokio::test]
    async fn a_track_added_as_the_next_one_starts_is_not_skipped() {
        let mut a = actor(vec![-1, -2, -3], 0);
        (a.prefetched, a.prefetched_idx) = (Some(-2), Some(1));
        a.on_cmd(PlayerCmd::QueueAdd { tracks: vec![track(-9)], next: true }).await;
        a.on_engine(EngineEvent::TrackStarted { id: -2 }).await;
        assert_eq!((a.queue[a.index], a.index), (-9, 1));
        // Suivant normal, préparé ou non : la file avance d'un cran.
        let mut a = actor(vec![-1, -2, -3], 0);
        a.on_engine(EngineEvent::TrackStarted { id: -2 }).await;
        assert_eq!(a.index, 1);
    }

    /// Titre touché de nouveau juste avant sa fin : la fin de l'ancienne lecture ne fait pas avancer la file.
    #[tokio::test]
    async fn the_same_track_asked_again_as_it_ends_is_not_skipped() {
        let mut a = actor(vec![-1, -2], 0);
        a.loading = Some(-1);
        a.on_engine(EngineEvent::Finished { id: -1 }).await;
        assert_eq!(a.index, 0);
        a.on_engine(EngineEvent::TrackStarted { id: -1 }).await;
        a.on_engine(EngineEvent::Finished { id: -1 }).await;
        assert_eq!(a.index, 1);
    }

    /// Même titre deux fois de suite, réseau coupé : lecture retente à chaque appui.
    #[tokio::test]
    async fn the_same_track_twice_can_still_be_retried() {
        let mut a = actor(vec![-400, -400], 0);
        let (tx, mut rx) = mpsc::unbounded_channel();
        a.events = tx;
        a.seed_infos(vec![track(-400)]);
        (a.prefetched, a.prefetched_idx) = (Some(-400), Some(1));
        a.engine.shared.current_id.store(-400, Ordering::Relaxed);
        a.engine.shared.idle.store(true, Ordering::Relaxed);
        a.on_cmd(PlayerCmd::Next).await;
        a.on_engine(EngineEvent::SkipFailed).await;
        while rx.try_recv().is_ok() {}
        a.on_cmd(PlayerCmd::Resume).await;
        assert!(std::iter::from_fn(|| rx.try_recv().ok()).any(|e| matches!(e, CoreEvent::Error(_))));
    }

    /// Fin de l'ancien titre pendant le chargement du nouveau : la file n'avance pas.
    #[tokio::test]
    async fn the_old_track_ending_while_the_new_one_loads_is_ignored() {
        let mut a = actor(vec![-10, -11], 0);
        a.loading = Some(-10);
        a.on_engine(EngineEvent::Finished { id: -5 }).await;
        assert_eq!((a.index, a.loading), (0, Some(-10)));
        // Ancien titre sorti de la file pendant qu'il jouait (retiré, « Lire à partir de ») : à sa fin, la suite s'enchaîne.
        a.loading = None;
        a.on_engine(EngineEvent::Finished { id: -5 }).await;
        assert_eq!(a.index, 1);
    }

    /// « Suivant » vers un titre déjà prêt, réseau figé sur le titre en cours : son téléchargement est annulé, pas celui du suivant.
    #[tokio::test]
    async fn skipping_to_a_ready_track_cancels_the_one_left() {
        let mut a = actor(vec![-1, -2], 0);
        a.seed_infos(vec![track(-1), track(-2)]);
        let open = |a: &Actor| StreamReader::spawn(&Handle::current(), a.api.http().clone(), "http://127.0.0.1:9/x".into(), Arc::new(Passthrough));
        let (left, ready) = (open(&a), open(&a));
        a.streams = vec![(-1, left.cancel_handle()), (-2, ready.cancel_handle())];
        (a.prefetched, a.prefetched_idx) = (Some(-2), Some(1));
        a.on_cmd(PlayerCmd::QueuePlay { index: 1, id: -2 }).await;
        assert_eq!(a.streams.iter().map(|s| s.0).collect::<Vec<_>>(), [-2]);
        let mut left = left;
        let e = tokio::task::spawn_blocking(move || std::io::Read::read(&mut left, &mut [0; 4]).unwrap_err()).await.unwrap();
        assert_eq!(e.to_string(), dz_stream::CANCELLED);
    }

    /// Flow : marqué avant le chargement de son premier titre (abandonné par « suivant », il reste un Flow), et de nouveau
    /// quand sa file gardée est reprise ; une autre page ne l'est pas.
    #[tokio::test]
    async fn flow_is_marked_before_loading_and_when_its_queue_is_restored() {
        let mut a = actor(vec![], 0);
        {
            let mut play = Box::pin(a.on_cmd(PlayerCmd::PlayFlow { tracks: vec![track(-1), track(-2)], context: None }));
            assert!(futures_now(&mut play).is_none(), "titre encore en chargement");
        }
        assert!(a.flow);
        for (kind, flow) in [("album", false), ("flow", true)] {
            let mut play = Box::pin(a.on_cmd(PlayerCmd::PlayQueue { tracks: vec![track(-1)], index: 0, context: ListenContext::from_page(kind, 7), ordered: false }));
            let _ = futures_now(&mut play);
            drop(play);
            assert_eq!(a.flow, flow, "{kind}");
        }
    }

    /// Avance un travail une seule fois, sans l'attendre.
    fn futures_now<F: std::future::Future + Unpin>(f: &mut F) -> Option<F::Output> {
        match std::pin::Pin::new(f).poll(&mut std::task::Context::from_waker(std::task::Waker::noop())) {
            std::task::Poll::Ready(v) => Some(v),
            std::task::Poll::Pending => None,
        }
    }

    fn actor(queue: Vec<i64>, index: usize) -> Actor {
        let (etx, _erx) = mpsc::unbounded_channel();
        let (ctx, _crx) = mpsc::unbounded_channel();
        let (cmd_tx, _cmd_rx) = mpsc::channel(4);
        Actor {
            cmd_tx,
            flow: false,
            flow_fetching: false,
            flow_retry: None,
            api: Arc::new(DeezerClient::new().unwrap()),
            decryptors: None,
            engine: Engine::start(etx),
            events: ctx,
            changed: Arc::new(Notify::new()),
            snap: Arc::new(std::sync::Mutex::new(Snapshot::default())),
            quality: Quality::Flac,
            shuffle: false,
            repeat: RepeatMode::Off,
            original: Vec::new(),
            rng: seed(),
            prefetched_idx: None,
            retries: 0,
            unreadable: 0,
            loaded_at: 0,
            recover_at: None,
            net_wait: None,
            cut: false,
            cut_at: 0,
            prefetch_after: None,
            queue,
            index,
            infos: HashMap::new(),
            prefetched: None,
            enriched: std::collections::HashSet::new(), ahead_asked: std::collections::HashSet::new(),
            covers_checked: std::collections::HashSet::new(),
            formats: HashMap::new(),
            listens: listens::Tracker::load(),
            listen_waiters: Vec::new(),
            restart: false,
            skipped: 0,
            reload_id: None,
            loading: None,
            opening: None,
            resume_at: HashMap::new(),
            streams: Vec::new(),
            context: None,
            added: std::collections::HashSet::new(),
        }
    }

    /// Relance lente abandonnée pour une demande de lecture ; les autres commandes arrivées entre-temps sont gardées.
    #[tokio::test]
    async fn race_drops_slow_work_for_a_play_request_and_keeps_other_commands() {
        let (tx, mut rx) = mpsc::channel(8);
        tx.send(PlayerCmd::Pause).await.unwrap();
        tx.send(PlayerCmd::Stop).await.unwrap();
        let mut later = Vec::new();
        let replaced = race(std::future::pending::<()>(), &mut rx, &mut later).await;
        assert!(matches!(replaced, Some(Some(PlayerCmd::Stop))));
        assert!(matches!(later.as_slice(), [PlayerCmd::Pause]));
    }

    #[tokio::test]
    async fn next_index_follows_repeat_mode() {
        let mut a = actor(vec![1, 2, 3], 2);
        assert_eq!(a.next_index(), None); // fin de file
        a.repeat = RepeatMode::All;
        assert_eq!(a.next_index(), Some(0)); // retour au début
        a.repeat = RepeatMode::One;
        assert_eq!(a.next_index(), Some(2)); // même titre
        a.index = 0;
        a.repeat = RepeatMode::Off;
        assert_eq!(a.next_index(), Some(1));
        // Flow et podcasts : jamais le même en boucle, même réglage resté allumé.
        let episode = dz_api::EPISODE_BASE + 1;
        for mode in [RepeatMode::One, RepeatMode::All] {
            a.repeat = mode;
            (a.flow, a.queue, a.index) = (true, vec![1, 2, 3], 0);
            assert_eq!(a.next_index(), Some(1));
            (a.flow, a.queue) = (false, vec![episode]);
            assert_eq!(a.next_index(), None);
            a.queue = vec![episode, 2];
            assert_eq!(a.next_index(), Some(1));
        }
    }

    /// Titre remplacé pendant son chargement : la position demandée pour lui ne s'applique pas au nouveau.
    #[tokio::test]
    async fn a_position_does_not_outlive_its_track() {
        for by in [None, Some(PlayerCmd::Next)] {
            let mut a = actor(vec![1, 2], 0);
            a.run_later(vec![PlayerCmd::Seek { ms: 5000 }], by.as_ref()).await;
            for _ in 0..100 {
                if a.engine.shared.position_ms.load(Ordering::Relaxed) == 5000 { break }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            assert_eq!(a.engine.shared.position_ms.load(Ordering::Relaxed), if by.is_none() { 5000 } else { 0 });
        }
    }

    /// Coupures réseau d'un même titre : 2 tentatives au même endroit, et de nouveau 2 s'il a avancé entre-temps.
    #[tokio::test]
    async fn retries_come_back_once_the_track_has_moved_on() {
        let mut a = actor(vec![5], 0);
        let mut cut = async |ms: u64| {
            a.engine.shared.position_ms.store(ms, Ordering::Relaxed);
            a.recover_at = None;
            a.on_engine(EngineEvent::Error { id: 5, msg: "réseau".into() }).await;
            a.recover_at.is_some()
        };
        assert!(cut(60_000).await && cut(60_500).await && !cut(61_000).await, "fichier abîmé : abandonné");
        assert!(cut(120_000).await && cut(200_000).await && cut(300_000).await, "le titre avance : toujours relancé");
    }

    #[tokio::test]
    async fn queued_next_presses_only_move_the_index() {
        let mut a = actor(vec![1, 2, 3, 4, 5], 0);
        let (tx, mut rx) = mpsc::channel(8);
        for c in [PlayerCmd::Next, PlayerCmd::Next, PlayerCmd::Pause, PlayerCmd::Next] {
            tx.send(c).await.unwrap();
        }
        // Deux appuis en attente : la file avance de deux, la pause est rendue (le dernier « suivant » attend son tour).
        assert!(matches!(a.skip_queued_nexts(&mut rx), Some(PlayerCmd::Pause)));
        assert_eq!(a.index, 2);
        // Fin de file sans « répéter tout » : on reste sur le dernier titre.
        a.index = 3;
        assert!(a.skip_queued_nexts(&mut rx).is_none());
        assert_eq!(a.index, 4);
        tx.send(PlayerCmd::Next).await.unwrap();
        assert!(a.skip_queued_nexts(&mut rx).is_none());
        assert_eq!(a.index, 4);
    }

    /// Titres que `resolve` refuse dans les tests, comme Deezer (aucun réseau ici : les autres échouent par le réseau).
    pub const REFUSED: std::ops::RangeInclusive<i64> = -499..=-400;
    /// Titres que `resolve` ne peut pas joindre dans les tests, réseau coupé.
    pub const OFFLINE: std::ops::RangeInclusive<i64> = -599..=-500;

    /// File lue après l'échec : place, et nombre de titres sautés.
    async fn skips(a: &mut Actor) -> (usize, usize) {
        let (tx, mut rx) = mpsc::unbounded_channel();
        a.events = tx;
        a.play_current().await;
        let skipped = std::iter::from_fn(|| rx.try_recv().ok()).filter(|e| matches!(e, CoreEvent::Error(m) if m.starts_with("Titre indisponible"))).count();
        (a.index, skipped)
    }

    /// Musique coupée par le réseau : elle l'attend et repart seule, sauf si l'utilisateur a décidé autre chose.
    #[tokio::test]
    async fn music_cut_by_the_network_waits_for_it() {
        let mut a = actor(vec![-500], 0);
        let (tx, mut rx) = mpsc::unbounded_channel();
        a.events = tx;
        let mut told = || std::iter::from_fn(|| rx.try_recv().ok()).filter(|e| matches!(e, CoreEvent::Error(_))).count();
        a.engine.shared.idle.store(true, Ordering::Relaxed);
        a.play_current().await;
        let (since, next) = a.net_wait.expect("le réseau est attendu");
        assert!(a.busy() && next > Instant::now() && told() == 1);
        // Pas encore l'heure ; réseau revenu : essai tout de suite, raté sans second message, et le délai compte du premier échec.
        a.maybe_rejoin().await;
        assert_eq!(a.net_wait, Some((since, next)));
        a.on_cmd(PlayerCmd::NetworkBack).await;
        a.maybe_rejoin().await;
        assert!(a.net_wait.is_some_and(|(s, n)| s == since && n > next) && told() == 0);
        // Pause : plus rien ne repart. Le titre part : l'attente est finie.
        a.on_cmd(PlayerCmd::Pause).await;
        assert!(a.net_wait.is_none());
        a.net_wait = Some((since, next));
        a.on_engine(EngineEvent::TrackStarted { id: -500 }).await;
        assert!(a.net_wait.is_none());
        // Titre jamais commencé : arrêt annoncé une seule fois, pas à chaque essai.
        let mut a = actor(vec![-500], 0);
        let (tx, mut rx) = mpsc::unbounded_channel();
        a.events = tx;
        let mut stops = || std::iter::from_fn(|| rx.try_recv().ok()).filter(|e| matches!(e, CoreEvent::Stopped)).count();
        a.engine.shared.idle.store(true, Ordering::Relaxed);
        a.play_current().await;
        assert_eq!(stops(), 1);
        a.on_cmd(PlayerCmd::NetworkBack).await;
        a.maybe_rejoin().await;
        assert!(stops() == 0 && a.net_wait.is_some());
        // Coupé juste avant sa fin : le suivant part, au lieu du même depuis le début.
        for (pos, index) in [(199_000, 1), (100_000, 0)] {
            let mut a = actor(vec![-500, -501], 0);
            let sh = a.engine.shared.clone();
            sh.current_id.store(-500, Ordering::Relaxed);
            sh.duration_ms.store(200_000, Ordering::Relaxed);
            sh.position_ms.store(pos, Ordering::Relaxed);
            sh.idle.store(true, Ordering::Relaxed);
            a.net_wait = Some((Instant::now(), Instant::now()));
            a.maybe_rejoin().await;
            assert_eq!(a.index, index, "{pos}");
        }
        // Titre refusé, pas de coupure : rien à attendre. Délai dépassé : abandon.
        let mut a = actor(vec![-400], 0);
        a.play_current().await;
        assert!(a.net_wait.is_none());
        a.net_wait = Instant::now().checked_sub(NET_WAIT).map(|t| (t, t));
        a.maybe_rejoin().await;
        assert!(a.net_wait.is_none());
    }

    /// Titre qu'on entend, redemandé sans réseau (qualité changée, retouché dans la file) : il continue, sans attente ni
    /// rechargement au retour du réseau. Son flux coupé, seule la réserve du moteur joue encore : le réseau est bien attendu.
    #[tokio::test]
    async fn only_a_cut_track_waits_for_the_network() {
        for cut in [false, true] {
            let mut a = actor(vec![-500, -501], 0);
            let sh = a.engine.shared.clone();
            sh.current_id.store(-500, Ordering::Relaxed);
            sh.idle.store(false, Ordering::Relaxed);
            if cut {
                // Coupé avant sa première demi-seconde : l'erreur est annoncée, puis le départ.
                a.on_engine(EngineEvent::Error { id: -500, msg: "x".into() }).await;
                a.on_engine(EngineEvent::TrackStarted { id: -500 }).await;
                a.recover_at = Some(Instant::now());
                a.maybe_recover().await;
            } else {
                a.play_current().await;
            }
            assert_eq!(a.net_wait.is_some(), cut);
        }
        // Demandé pendant une pause : il attend le réseau aussi, et la pause est finie.
        let mut a = actor(vec![-500], 0);
        a.engine.shared.paused.store(true, Ordering::Relaxed);
        a.play_current().await;
        assert!(a.net_wait.is_some() && !a.engine.shared.paused.load(Ordering::Relaxed));
        // Pareil quand le titre en pause est dans la même file : l'app montre le titre demandé, pas celui en pause.
        for (paused, index) in [(true, 1), (false, 0)] {
            let mut a = actor(vec![-500, -501], 1);
            let (tx, mut rx) = mpsc::unbounded_channel();
            a.events = tx;
            a.seed_infos(vec![track(-501)]);
            let sh = a.engine.shared.clone();
            sh.current_id.store(-500, Ordering::Relaxed);
            sh.idle.store(false, Ordering::Relaxed);
            sh.paused.store(paused, Ordering::Relaxed);
            a.play_current().await;
            assert_eq!((a.net_wait.is_some(), a.index), (paused, index));
            let shown = std::iter::from_fn(|| rx.try_recv().ok()).any(|e| matches!(e, CoreEvent::Track(t) if t.id == -501));
            assert_eq!(shown, paused);
        }
        // Relancé après la coupure, il joue de nouveau normalement.
        let mut a = actor(vec![-500], 0);
        a.on_engine(EngineEvent::Error { id: -500, msg: "x".into() }).await;
        a.recover_at = None;
        a.on_engine(EngineEvent::TrackStarted { id: -500 }).await;
        a.engine.shared.current_id.store(-500, Ordering::Relaxed);
        a.engine.shared.idle.store(false, Ordering::Relaxed);
        a.play_current().await;
        assert!(a.net_wait.is_none());
    }

    /// « Lecture » appuyé pendant un chargement qui échoue faute de réseau : l'attente continue, même après une pause. Titre
    /// confié au moteur, qui l'ouvre encore : rien ne change.
    #[tokio::test]
    async fn play_pressed_during_a_failed_load_keeps_waiting() {
        for later in [vec![PlayerCmd::Resume], vec![PlayerCmd::Pause, PlayerCmd::Resume]] {
            let mut a = actor(vec![-500], 0);
            a.play_current().await;
            a.run_later(later, None).await;
            assert!(a.net_wait.is_some());
            tokio::time::sleep(Duration::from_millis(100)).await;
            assert!(a.busy(), "la pause est finie");
        }
        let mut a = actor(vec![-500], 0);
        a.play_current().await;
        a.run_later(vec![PlayerCmd::Resume, PlayerCmd::Pause], None).await;
        assert!(a.net_wait.is_none());
        let mut a = actor(vec![-500], 0);
        let wait = (Instant::now(), Instant::now() + 4 * NET_RETRY);
        (a.net_wait, a.opening) = (Some(wait), Some(-500));
        a.run_later(vec![PlayerCmd::Resume], None).await;
        assert_eq!(a.net_wait, Some(wait));
    }

    /// Moteur vide, sur le titre `id` arrêté à `pos`.
    fn stopped_at(a: &Actor, id: i64, pos: u64, dur: u64) {
        let sh = &a.engine.shared;
        sh.current_id.store(id, Ordering::Relaxed);
        sh.position_ms.store(pos, Ordering::Relaxed);
        sh.duration_ms.store(dur, Ordering::Relaxed);
        sh.idle.store(true, Ordering::Relaxed);
    }

    /// Le moteur, sur son propre fil, a mis la position à `ms` (il ouvre parfois la sortie audio d'abord : jusqu'à 3 s).
    async fn reaches(a: &Actor, ms: u64) -> bool {
        for _ in 0..30 {
            tokio::time::sleep(Duration::from_millis(100)).await;
            if a.engine.shared.position_ms.load(Ordering::Relaxed) == ms {
                return true;
            }
        }
        false
    }

    /// Sans réseau, un titre fini relancé, ou « précédent » : l'attente vise le début du titre, et l'interface le montre.
    #[tokio::test]
    async fn a_track_asked_again_without_network_waits_from_its_start() {
        let mut a = actor(vec![-500], 0);
        stopped_at(&a, -500, 200_000, 200_000);
        a.on_cmd(PlayerCmd::Resume).await;
        assert!(reaches(&a, 0).await);
        a.on_cmd(PlayerCmd::NetworkBack).await;
        a.maybe_rejoin().await;
        assert!(a.net_wait.is_some(), "pas pris pour un titre qui vient de finir");

        let mut a = actor(vec![-500], 0);
        stopped_at(&a, -500, 125_000, 200_000);
        a.play_current().await;
        a.on_cmd(PlayerCmd::Prev).await;
        assert!(reaches(&a, 0).await);

        let mut a = actor(vec![-500, -501], 0);
        stopped_at(&a, -500, 1_000, 200_000);
        a.on_cmd(PlayerCmd::Next).await;
        assert_eq!(a.snap.lock().unwrap().index, 1);
        a.on_cmd(PlayerCmd::Prev).await;
        assert_eq!(a.snap.lock().unwrap().index, 0);
    }

    /// Reprise à 45 min dont l'ouverture échoue, puis plus de réseau : la position n'est pas perdue, même si le titre d'avant était
    /// bien plus court.
    #[tokio::test]
    async fn a_resumed_position_survives_a_network_cut() {
        let mut a = actor(vec![-500], 0);
        stopped_at(&a, -1, 2_700_000, 180_000);
        a.recover_at = Some(Instant::now());
        a.maybe_recover().await;
        assert!(reaches(&a, 2_700_000).await);
        assert!(a.net_wait.is_some());
        a.reload_idle().await;
        assert!(reaches(&a, 2_700_000).await);
    }

    /// Ouverture ratée pendant l'attente du réseau : elle continue. Réseau revenu : essai tout de suite.
    #[tokio::test]
    async fn waiting_for_the_network_survives_a_failed_opening() {
        let mut a = actor(vec![-500], 0);
        let now = Instant::now();
        let far = now + 4 * NET_RETRY;
        a.net_wait = Some((now, far));
        a.retries = 2;
        a.on_engine(EngineEvent::Error { id: -500, msg: "x".into() }).await;
        assert!(a.net_wait.is_some_and(|(since, next)| since == now && next < far));
        a.net_wait = Some((now, far));
        a.on_cmd(PlayerCmd::NetworkBack).await;
        assert!(a.net_wait.is_some_and(|(_, next)| next < far));
    }

    /// Fichier impossible à ouvrir : trois essais, puis le titre suivant ; pas en pause, et jamais sans fin.
    #[tokio::test]
    async fn an_unreadable_file_does_not_stop_the_queue() {
        // `tries` : essais déjà ratés. L'ouverture du titre `id` échoue.
        async fn fail(a: &mut Actor, id: i64, tries: u8) {
            a.engine.shared.idle.store(true, Ordering::Relaxed);
            a.engine.shared.position_ms.store(0, Ordering::Relaxed);
            (a.opening, a.retries, a.recover_at) = (Some(id), tries, None);
            a.on_engine(EngineEvent::Error { id, msg: "x".into() }).await;
        }
        let mut a = actor(vec![-1, -2, -3], 0);
        fail(&mut a, -1, 1).await;
        assert!(a.index == 0 && a.recover_at.is_some());
        fail(&mut a, -1, 2).await;
        assert_eq!((a.index, a.retries), (1, 0));
        a.engine.shared.paused.store(true, Ordering::Relaxed);
        fail(&mut a, -2, 2).await;
        assert_eq!(a.index, 1);
        // Fin de file, puis « répéter tout » avec rien de lisible.
        a.engine.shared.paused.store(false, Ordering::Relaxed);
        a.index = 2;
        fail(&mut a, -3, 2).await;
        assert_eq!(a.index, 2);
        a.repeat = RepeatMode::All;
        a.unreadable = 0;
        for _ in 0..20 {
            let id = a.queue[a.index];
            fail(&mut a, id, 2).await;
        }
        assert_eq!(a.unreadable, MAX_SKIPS);
    }

    /// Titre deux fois dans la file, préparé par le moteur mais oublié par la file : elle avance à la bonne copie.
    #[tokio::test]
    async fn a_track_queued_twice_goes_on_from_the_right_copy() {
        let mut a = actor(vec![2, 1, 2, 3], 1);
        a.on_engine(EngineEvent::TrackStarted { id: 2 }).await;
        assert_eq!(a.index, 2);
    }

    /// Lecture appuyée pendant que le titre demandé arrive : celui en pause ne repart pas en attendant.
    #[tokio::test]
    async fn play_during_a_request_keeps_the_old_track_silent() {
        let a = actor(vec![1], 0);
        let sh = a.engine.shared.clone();
        let (tx, mut rx) = mpsc::channel(4);
        let handle = PlayerHandle { tx, shared: sh.clone(), changed: a.changed.clone(), snapshot: a.snap.clone() };
        sh.current_id.store(1, Ordering::Relaxed);
        sh.idle.store(false, Ordering::Relaxed);
        for silent in [true, false] {
            sh.paused.store(true, Ordering::Relaxed);
            let request = silent.then(|| Preparing::start(&sh));
            handle.resume().unwrap();
            assert_eq!((sh.paused.load(Ordering::Relaxed), sh.playing.load(Ordering::Relaxed)), (silent, true));
            assert!(matches!(rx.try_recv(), Ok(PlayerCmd::Resume)));
            drop(request);
        }
    }

    /// Titre refusé par Deezer : la file passe au suivant ; une erreur de réseau (-1), elle, l'arrête.
    #[tokio::test]
    async fn a_refused_track_is_skipped() {
        assert_eq!(skips(&mut actor(vec![-400, -401, -1, -2], 0)).await, (2, 2));
        // Fin de file : arrêt sur le dernier ; « Répéter tout » : retour au début ; file d'un seul titre : aucun saut.
        assert_eq!(skips(&mut actor(vec![-1, -400], 1)).await, (1, 0));
        let mut a = actor(vec![-1, -400], 1);
        a.repeat = RepeatMode::All;
        assert_eq!(skips(&mut a).await, (0, 1));
        let mut a = actor(vec![-400], 0);
        a.repeat = RepeatMode::All;
        assert_eq!(skips(&mut a).await, (0, 0));
        // Tout est refusé : arrêt après quelques titres.
        assert_eq!(skips(&mut actor((400..420).map(|i| -i).collect(), 0)).await, (MAX_SKIPS, MAX_SKIPS));
        // Rechargement à une position : jamais le suivant, il démarrerait à cette position.
        let mut a = actor(vec![-400, -1], 0);
        a.reload_id = Some(-400);
        assert_eq!(skips(&mut a).await, (0, 0));
    }

    /// Reprise au lancement sur un titre refusé : sa position n'est pas donnée au suivant.
    #[tokio::test]
    async fn a_position_asked_for_a_skipped_track_is_dropped() {
        for (first, kept) in [(-400, 0), (-1, 60_000)] {
            let mut a = actor(vec![], 0);
            let (tx, mut rx) = mpsc::channel(4);
            tx.send(PlayerCmd::Seek { ms: 60_000 }).await.unwrap();
            let play = PlayerCmd::PlayQueue { tracks: vec![track(first), track(-2)], index: 0, context: None, ordered: false };
            a.run_cmd(play, &mut rx).await;
            while let Ok(c) = rx.try_recv() {
                a.on_cmd(c).await;
            }
            tokio::time::sleep(Duration::from_millis(200)).await;
            assert_eq!(a.engine.shared.position_ms.load(Ordering::Relaxed), kept, "{first}");
        }
    }

    /// Un titre joue encore : « suivant » saute les titres refusés, un titre choisi plus loin ou avant laisse la lecture.
    #[tokio::test]
    async fn a_refused_track_is_skipped_only_when_moving_forward() {
        let playing = |index| {
            let a = actor(vec![-402, -1, -400, -401, -2, -403, -3], index);
            a.engine.shared.current_id.store(-1, Ordering::Relaxed);
            a.engine.shared.idle.store(false, Ordering::Relaxed);
            a
        };
        // Arrivé sur -2 (réseau absent dans le test) : retour au titre entendu, après deux sauts.
        assert_eq!(skips(&mut playing(2)).await, (1, 2));
        assert_eq!(skips(&mut playing(5)).await, (1, 0));
        assert_eq!(skips(&mut playing(0)).await, (1, 0));
        // Titre entendu (-1) deux fois dans la file : c'est la copie juste avant qui compte, pas la première.
        let mut a = playing(4);
        a.queue = vec![-1, -3, -4, -1, -400, -2];
        assert_eq!(skips(&mut a).await, (3, 1));
        let mut a = playing(0);
        a.queue = vec![-400, -1, -2, -1];
        a.repeat = RepeatMode::All;
        assert_eq!(skips(&mut a).await.1, 1);
    }

    /// Saut raté sur réseau coupé : en pause, rien n'est rechargé avant l'appui sur lecture.
    #[tokio::test]
    async fn a_failed_seek_reloads_only_when_playing() {
        let mut a = actor(vec![-400], 0);
        let (tx, mut rx) = mpsc::unbounded_channel();
        a.events = tx;
        a.opening = Some(-400);
        for paused in [true, false] {
            a.engine.shared.paused.store(paused, Ordering::Relaxed);
            a.on_engine(EngineEvent::SeekFailed { ms: 5000 }).await;
            assert_eq!(a.opening, None);
            assert_eq!(rx.try_recv().is_err(), paused, "rechargé seulement en lecture");
        }
    }

    /// Réseau coupé à la fin d'un titre : la file reste sur le suivant, pas sur celui qui vient de finir.
    #[tokio::test]
    async fn a_failed_next_track_does_not_go_back_to_a_finished_one() {
        let mut a = actor(vec![-100, -200, -300], 0);
        let sh = a.engine.shared.clone();
        sh.current_id.store(-100, Ordering::Relaxed);
        sh.idle.store(true, Ordering::Relaxed); // laissé par le moteur à la fin du titre
        let (tx, mut rx) = mpsc::unbounded_channel();
        a.events = tx;
        a.seed_infos(vec![track(-200)]);
        a.on_engine(EngineEvent::Finished { id: -100 }).await;
        assert_eq!(a.index, 1);
        // La fin de l'ancien d'abord, puis le titre demandé : l'interface l'affiche, en pause.
        let seen: Vec<CoreEvent> = std::iter::from_fn(|| rx.try_recv().ok()).filter(|e| !matches!(e, CoreEvent::Error(_))).collect();
        assert!(matches!(&seen[..], [CoreEvent::Stopped, CoreEvent::QueueIndex(1), CoreEvent::Track(t)] if t.id == -200), "{seen:?}");
        // Cette fin, relue après l'échec du titre demandé : il n'est pas sauté.
        a.on_engine(EngineEvent::Finished { id: -100 }).await;
        assert_eq!(a.index, 1);
    }

    /// « Lire ensuite » en aléatoire : toujours juste après le titre en cours une fois l'aléatoire coupé.
    #[tokio::test]
    async fn play_next_stays_next_when_shuffle_is_turned_off() {
        let mut a = actor(vec![-1, -2, -3, -4], 1);
        a.apply_shuffle(true);
        a.on_cmd(PlayerCmd::QueueAdd { tracks: vec![track(-9)], next: true }).await;
        assert_eq!(a.queue[1], -9);
        a.apply_shuffle(false);
        assert_eq!((a.queue.clone(), a.index), (vec![-1, -2, -9, -3, -4], 1));
    }

    #[tokio::test]
    async fn shuffle_keeps_current_first_and_restores_order() {
        let ids: Vec<i64> = (1..=50).collect();
        let mut a = actor(ids.clone(), 9); // titre courant : 10
        a.apply_shuffle(true);
        assert_eq!(a.queue[0], 10);
        assert_eq!(a.index, 0);
        let mut sorted = a.queue.clone();
        sorted.sort();
        assert_eq!(sorted, ids, "aucun titre perdu ni dupliqué");
        assert_ne!(a.queue, ids, "la file doit être mélangée");

        a.index = 7; // on a avancé dans la file mélangée
        let cur = a.queue[7];
        a.apply_shuffle(false);
        assert_eq!(a.queue, ids, "ordre d'origine rétabli");
        assert_eq!(a.queue[a.index], cur, "on reste sur le même titre");
    }

    /// Dernière écoute reprise, aléatoire allumé : même ordre, même place. Autre file lancée : mélangée.
    #[tokio::test]
    async fn a_resumed_queue_keeps_its_shuffled_order() {
        let ids: Vec<i64> = (1..=50).map(|i| -i).collect();
        for ordered in [true, false] {
            let mut a = actor(vec![-1], 0);
            a.shuffle = true;
            let tracks = ids.iter().map(|&id| track(id)).collect();
            a.on_cmd(PlayerCmd::PlayQueue { tracks, index: 20, context: None, ordered }).await;
            assert_eq!((a.queue == ids, a.index), (ordered, if ordered { 20 } else { 0 }));
            assert_eq!(a.queue[a.index], -21, "le titre demandé");
        }
    }

    #[tokio::test]
    async fn upcoming_tracks_get_their_featured_artists_in_one_request() {
        let mut a = actor(vec![1, 2, 3, 4, 5], 1);
        let mut alone = track(5); // album, playlist… : un seul artiste, et Deezer l'a confirmé
        alone.full_artists = true;
        a.seed_infos(vec![alone]);
        a.seed_infos(vec![track(5)]); // revu ensuite dans le Flow : toujours confirmé
        let mut feat = track(3);
        feat.artists = vec![dz_api::ArtistRef { id: 1, name: "A".into() }, dz_api::ArtistRef { id: 2, name: "B".into() }];
        a.seed_infos(vec![track(1), track(2), feat, track(4)]);
        a.enrich_ahead();
        let mut asked: Vec<i64> = a.ahead_asked.iter().copied().collect();
        asked.sort_unstable();
        assert_eq!(asked, vec![2, 4], "titres à venir seulement, sans ceux qui ont déjà leurs feats");
        a.enrich_ahead();
        assert_eq!(a.ahead_asked.len(), 2, "jamais redemandés");
    }

    #[tokio::test]
    async fn a_track_back_in_a_new_queue_is_asked_again_for_its_feats() {
        let mut a = actor(vec![1, 2], 0);
        a.seed_infos(vec![track(1), track(2)]);
        a.enrich_ahead();
        a.enriched.insert(2);
        a.queue = vec![3]; // autre liste : les fiches de 1 et 2 sont oubliées
        a.forget_old_infos();
        assert!(!a.ahead_asked.contains(&2) && !a.enriched.contains(&2), "oubliés avec leur fiche");
        a.queue = vec![2]; // le titre revient (Flow suivant)
        a.seed_infos(vec![track(2)]);
        a.enrich_ahead();
        assert!(a.ahead_asked.contains(&2), "redemandé : ses feats reviennent avec la file");
    }

    fn track(id: i64) -> TrackInfo {
        TrackInfo {
            id, title: format!("t{id}"), artist: String::new(), album: String::new(), duration_s: 1, cover_url: None, track_token: None,
            quality: None, added_at: None, release_date: None, fallback_id: None, restricted: false, artist_id: 0, album_id: 0, artists: Vec::new(), full_artists: false, disk: 0, explicit: false,
        }
    }

    #[tokio::test]
    async fn flow_more_appends_only_new_tracks_while_flow_is_active() {
        let mut a = actor(vec![1, 2, 3], 0);
        // Hors Flow : la réception tardive de titres est ignorée.
        a.on_cmd(PlayerCmd::FlowMore { tracks: vec![track(9)] }).await;
        assert_eq!(a.queue, vec![1, 2, 3]);
        // En Flow : ajout sans doublon.
        a.flow = true;
        a.flow_fetching = true;
        a.on_cmd(PlayerCmd::FlowMore { tracks: vec![track(2), track(4), track(5)] }).await;
        assert_eq!(a.queue, vec![1, 2, 3, 4, 5]);
        assert!(!a.flow_fetching, "la demande est terminée");
        // Un échec (liste vide) libère aussi le drapeau.
        a.flow_fetching = true;
        a.on_cmd(PlayerCmd::FlowMore { tracks: vec![] }).await;
        assert!(!a.flow_fetching && a.flow_retry.is_some(), "redemandée pendant le titre");
        // « Répéter tout » resté allumé d'un album : sur le dernier titre reçu, Flow ne revient pas au premier.
        (a.repeat, a.index) = (RepeatMode::All, a.queue.len() - 1);
        assert_eq!(a.skip_index(), None);
        // Fermer le titre arrête le Flow.
        a.on_cmd(PlayerCmd::Close).await;
        assert!(!a.flow && a.queue.is_empty());
    }

    #[tokio::test]
    async fn new_flow_settings_replace_only_what_comes_next() {
        let mut a = actor(vec![1, 2, 3, 4], 1);
        // Plus en Flow (autre lecture lancée entre-temps) : rien ne change.
        a.on_cmd(PlayerCmd::FlowRenew { tracks: vec![track(9)] }).await;
        assert_eq!(a.queue, vec![1, 2, 3, 4]);
        a.flow = true;
        a.on_cmd(PlayerCmd::QueueAdd { tracks: vec![track(7)], next: false }).await;
        a.on_cmd(PlayerCmd::FlowRenew { tracks: vec![track(2), track(8), track(9)] }).await;
        assert_eq!((a.queue.clone(), a.index), (vec![1, 2, 7, 8, 9], 1));
    }

    /// Les modifications envoyées donnent exactement la même file que l'envoi complet.
    #[tokio::test]
    async fn queue_edits_rebuild_the_same_queue_as_a_full_send() {
        let mut a = actor(vec![1, 2, 3, 4, 5, 6], 2);
        a.seed_infos((1..=6).map(track).collect());
        let mut copy: Vec<TrackInfo> = a.infos_of(&a.queue.clone());
        let mut idx = a.index;
        if let Ok(mut s) = a.snap.lock() {
            s.queue = copy.clone();
            s.index = idx;
        }
        let (tx, mut rx) = mpsc::unbounded_channel();
        a.events = tx;
        a.on_cmd(PlayerCmd::QueueMove { from: 0, to: 4, id: 1 }).await;
        a.on_cmd(PlayerCmd::QueueRemove { index: 0, id: a.queue[0] }).await; // avant le titre en cours : son index recule
        a.on_cmd(PlayerCmd::QueueAdd { tracks: vec![track(7), track(8)], next: true }).await;
        a.on_cmd(PlayerCmd::QueueAdd { tracks: vec![track(9)], next: false }).await;
        a.on_cmd(PlayerCmd::QueueMove { from: 5, to: 0, id: a.queue[5] }).await;
        a.flow = true;
        a.on_cmd(PlayerCmd::FlowMore { tracks: vec![track(10), track(2)] }).await;
        let mut edits = 0;
        while let Ok(ev) = rx.try_recv() {
            if let CoreEvent::QueueEdit(e) = ev {
                apply_edit(&mut copy, &mut idx, &e);
                edits += 1;
            }
        }
        assert_eq!(edits, 6);
        assert_eq!(copy.iter().map(|t| t.id).collect::<Vec<_>>(), a.queue, "même file côté interface");
        assert_eq!(idx, a.index, "même titre en cours");
        let snap = a.snap.lock().unwrap().clone();
        assert_eq!(snap.queue.iter().map(|t| t.id).collect::<Vec<_>>(), a.queue, "état consultable à jour");
        assert_eq!(snap.index, a.index);
    }

    /// Cas réel (« Bracelet », Heuss L'enfoiré feat. Timar) : vu d'abord sans le feat, puis avec dans l'album.
    #[tokio::test]
    async fn richer_artist_list_wins_and_resolved_token_is_kept() {
        let mut a = actor(vec![], 0);
        let mut first = track(7);
        first.artist = "Heuss L'enfoiré".into();
        first.artists = vec![dz_api::ArtistRef { id: 1, name: "Heuss L'enfoiré".into() }];
        first.track_token = Some("jeton".into());
        a.seed_infos(vec![first]);
        let mut album_row = track(7);
        album_row.artist = "Heuss L'enfoiré, Timar".into();
        album_row.artists = vec![
            dz_api::ArtistRef { id: 1, name: "Heuss L'enfoiré".into() },
            dz_api::ArtistRef { id: 2, name: "Timar".into() },
        ];
        a.seed_infos(vec![album_row]);
        let t = &a.infos[&7];
        assert_eq!(t.artist, "Heuss L'enfoiré, Timar", "le feat apparaît");
        assert_eq!(t.track_token.as_deref(), Some("jeton"), "le jeton déjà résolu est gardé");
        // Dans l'autre sens : une liste plus pauvre vue ensuite ne fait pas disparaître le feat.
        let mut poor = track(7);
        poor.artist = "Heuss L'enfoiré".into();
        poor.artists = vec![dz_api::ArtistRef { id: 1, name: "Heuss L'enfoiré".into() }];
        a.seed_infos(vec![poor]);
        assert_eq!(a.infos[&7].artist, "Heuss L'enfoiré, Timar");
    }

    /// Artistes ou pochette de l'ancien titre, reçus pendant le chargement du suivant : il ne revient pas à l'écran.
    #[tokio::test]
    async fn late_details_of_the_old_track_do_not_bring_it_back() {
        let mut a = actor(vec![-1, -2], 1);
        let (tx, mut rx) = mpsc::unbounded_channel();
        a.events = tx;
        a.seed_infos(vec![track(-1), track(-2)]);
        a.engine.shared.current_id.store(-1, Ordering::Relaxed); // encore entendu
        for (id, shown) in [(-1, false), (-2, true)] {
            for cmd in [
                PlayerCmd::Enrich { info: TrackInfo { artist: "A, B".into(), full_artists: true, ..track(id) } },
                PlayerCmd::CoverFixed { id, cover: "x".into() },
            ] {
                a.on_cmd(cmd).await;
                assert_eq!(std::iter::from_fn(|| rx.try_recv().ok()).any(|e| matches!(e, CoreEvent::Track(_))), shown);
            }
        }
    }

    /// Touche « Stop » juste après une coupure : la reprise prévue est annulée.
    #[tokio::test]
    async fn stop_cancels_a_planned_recovery() {
        let mut a = actor(vec![-500], 0);
        a.recover_at = Some(Instant::now());
        a.on_cmd(PlayerCmd::Stop).await;
        assert!(a.recover_at.is_none());
    }

    /// Cas réel : « California (feat. WIXO & LA2S) » lancé depuis une liste qui ne donnait que Ghost Killer Track.
    #[tokio::test]
    async fn enrich_adds_the_feat_to_the_track_on_screen() {
        let mut a = actor(vec![9], 0);
        let mut poor = track(9);
        poor.artist = "Ghost Killer Track".into();
        poor.artists = vec![dz_api::ArtistRef { id: 1, name: "Ghost Killer Track".into() }];
        poor.track_token = Some("jeton".into());
        poor.quality = Some("FLAC".into());
        a.seed_infos(vec![poor]);
        let (tx, mut rx) = mpsc::unbounded_channel();
        a.events = tx;
        let mut rich = track(9);
        rich.artist = "Ghost Killer Track, WIXO & LA2S".into();
        rich.artists = vec![dz_api::ArtistRef { id: 1, name: "Ghost Killer Track".into() }, dz_api::ArtistRef { id: 2, name: "WIXO & LA2S".into() }];
        a.on_cmd(PlayerCmd::Enrich { info: rich.clone() }).await;
        assert_eq!(a.infos[&9].artist, "Ghost Killer Track, WIXO & LA2S");
        assert_eq!(a.infos[&9].quality.as_deref(), Some("FLAC"), "qualité de lecture gardée");
        let mut shown = None;
        while let Ok(ev) = rx.try_recv() {
            if let CoreEvent::Track(t) = ev { shown = Some(t.artist); }
        }
        assert_eq!(shown.as_deref(), Some("Ghost Killer Track, WIXO & LA2S"), "le lecteur reçoit la fiche complète");
        // Une deuxième fois, rien de nouveau : aucun événement.
        a.on_cmd(PlayerCmd::Enrich { info: rich }).await;
        assert!(!std::iter::from_fn(|| rx.try_recv().ok()).any(|e| matches!(e, CoreEvent::Track(_))));
    }

    #[tokio::test]
    async fn tracks_of_the_batch_are_not_asked_again_one_by_one() {
        let mut a = actor(vec![1, 2], 0);
        a.seed_infos(vec![track(1), track(2)]);
        let mut feat = track(2);
        feat.artists = vec![dz_api::ArtistRef { id: 1, name: "A".into() }, dz_api::ArtistRef { id: 2, name: "B".into() }];
        feat.artist = "A, B".into();
        let mut solo = track(1);
        solo.track_token = Some("jeton".into());
        a.on_cmd(PlayerCmd::EnrichMany { infos: vec![solo, feat] }).await;
        assert_eq!(a.infos[&1].track_token.as_deref(), Some("jeton"), "jeton gardé, même sans feat");
        assert!(a.enriched.contains(&1) && a.enriched.contains(&2), "plus redemandés à leur lancement");
        assert_eq!(a.infos[&2].artist, "A, B", "le feat est appliqué");
        // Explicite appris pour un titre d'un seul artiste (file gardée par une version d'avant) : l'écran le reçoit, une fois.
        let (tx, mut rx) = mpsc::unbounded_channel();
        a.events = tx;
        for told in [true, false] {
            a.on_cmd(PlayerCmd::EnrichMany { infos: vec![TrackInfo { explicit: true, ..track(1) }] }).await;
            assert_eq!(std::iter::from_fn(|| rx.try_recv().ok()).count() > 0, told);
        }
        assert!(a.infos[&1].explicit);
    }

    #[tokio::test]
    async fn repeat_one_lets_the_engine_replay_the_track_itself() {
        let mut a = actor(vec![1, 2], 0);
        a.repeat = RepeatMode::One;
        assert!(a.sync_loop());
        assert!(a.engine.shared.loop_current.load(Ordering::Relaxed));
        a.repeat = RepeatMode::Off;
        assert!(!a.sync_loop());
        assert!(!a.engine.shared.loop_current.load(Ordering::Relaxed));
        let mut b = actor(vec![7], 0);
        b.repeat = RepeatMode::All;
        assert!(b.sync_loop(), "file d'un seul titre en « Répéter tout »");
    }

    #[tokio::test]
    async fn new_queue_forgets_infos_of_tracks_no_longer_queued() {
        let mut a = actor(vec![1, 2, 3], 0);
        a.seed_infos(vec![track(1), track(2), track(3)]);
        a.queue = vec![2];
        a.forget_old_infos();
        assert_eq!(a.infos.len(), 1);
        assert!(a.infos.contains_key(&2));
        a.queue.clear();
        a.forget_old_infos();
        assert!(a.infos.is_empty());
    }

    /// Modifications demandées pendant un chargement lent, appliquées après : l'interface montrait encore l'ancienne file.
    #[tokio::test]
    async fn delayed_queue_edits_follow_the_track_not_the_place() {
        let mut a = actor(vec![1, 2, 3, 4, 5, 6, 3], 0);
        let edits = vec![
            PlayerCmd::QueueRemove { index: 1, id: 2 },
            PlayerCmd::QueueRemove { index: 3, id: 4 },       // avant : 5 partait à sa place
            PlayerCmd::QueueMove { from: 5, to: 2, id: 6 },   // devant le premier 3
            PlayerCmd::QueueRemove { index: 1, id: 2 },       // déjà retiré : rien
        ];
        a.run_later(edits, None).await;
        assert_eq!(a.queue, vec![1, 6, 3, 5, 3]);
        assert_eq!(a.place_of(6, 3), Some(4), "titre présent deux fois : le plus proche");
        assert_eq!(a.place_of(2, 3), Some(2));
    }

    #[tokio::test]
    async fn queue_edits_keep_the_current_track() {
        let mut a = actor(vec![1, 2, 3, 4, 5], 2); // en cours : 3
        a.on_cmd(PlayerCmd::QueueMove { from: 0, to: 4, id: 1 }).await; // 1 passe en dernier
        assert_eq!(a.queue, vec![2, 3, 4, 5, 1]);
        assert_eq!(a.queue[a.index], 3);
        a.on_cmd(PlayerCmd::QueueMove { from: 4, to: 0, id: 1 }).await; // 1 revient en tête
        assert_eq!(a.queue, vec![1, 2, 3, 4, 5]);
        assert_eq!(a.queue[a.index], 3);
        a.on_cmd(PlayerCmd::QueueMove { from: 2, to: 4, id: 3 }).await; // on déplace le titre en cours
        assert_eq!(a.queue[a.index], 3);
        a.on_cmd(PlayerCmd::QueueRemove { index: a.index, id: 3 }).await; // impossible
        assert_eq!(a.queue.len(), 5);
        let before = a.queue[a.index];
        a.on_cmd(PlayerCmd::QueueRemove { index: 0, id: 1 }).await;
        assert_eq!(a.queue.len(), 4);
        assert_eq!(a.queue[a.index], before, "retirer avant le titre en cours ne le change pas");
    }
}
