//! Écoutes signalées à Deezer, comme le fait l'app officielle : historique, statistiques (My Deezer Month, récap de
//! l'année), « Écoutés récemment », ce que Flow apprend.
//!
//! Rien ne doit se perdre ni compter deux fois :
//! - l'écoute en cours est gardée sur le disque (toutes les 30 s une fois qu'elle compte, et à chaque pause) : si l'app est fermée de force ou
//!   plante, elle est signalée au lancement suivant ;
//! - une écoute que Deezer n'a pas pu recevoir (pas de réseau) attend dans le fichier et repart plus tard (30 jours
//!   au plus), seulement sur le compte ou le profil qui l'a écoutée ;
//! - une écoute ne quitte le fichier qu'une fois acceptée par Deezer.

use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use dz_api::{serde_json, ListenContext};
use serde::{Deserialize, Serialize};

/// Fichier des écoutes, posé par l'app au démarrage (avant `spawn_player`). Sans lui, rien n'est gardé sur le disque.
static STORE: OnceLock<PathBuf> = OnceLock::new();

/// Emplacement du fichier des écoutes (dans les données de l'app, pas dans un cache que le système peut vider).
pub fn set_listen_store(path: PathBuf) {
    let _ = STORE.set(path);
}

/// En dessous, l'écoute ne compte pas (comme dans l'app officielle) ; un titre plus court compte s'il est écouté à 90 %.
const MIN_LISTEN: Duration = Duration::from_secs(30);
/// L'écoute en cours est réécrite sur le disque au plus toutes les 30 s une fois qu'elle compte (et à chaque pause ou
/// changement de titre). Avant, toutes les 10 s dès le début : ~360 écritures par heure de lecture, chacune réveillant
/// aussi l'antivirus et la surveillance des thèmes. Comme sur iPhone, au prix d'au plus 30 s sous-comptées après un plantage.
const SAVE_EVERY: Duration = Duration::from_secs(30);
/// Après un envoi raté (réseau), nouvel essai 2 min plus tard, ou dès l'écoute suivante.
const RETRY_AFTER: Duration = Duration::from_secs(120);
/// Au-delà, une écoute jamais envoyée est abandonnée.
const MAX_AGE_S: u64 = 30 * 24 * 3600;
const MAX_PENDING: usize = 1000;
/// Écoutes envoyées d'un coup.
const BATCH: usize = 50;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub(crate) struct Listen {
    pub id: i64,
    pub format: String,
    /// Début de l'écoute (secondes Unix).
    pub started_at: u64,
    /// Temps où le son a réellement joué (secondes).
    pub listened_s: u64,
    /// Durée du titre (secondes, 0 si inconnue).
    #[serde(default)]
    pub duration_s: u64,
    /// Compte ou profil qui écoutait (0 : pas encore connu).
    #[serde(default)]
    pub user: u64,
    /// D'où le titre a été lancé (voir `ListenContext`) ; absent des écoutes gardées avant son ajout.
    #[serde(default)]
    pub context: Option<ListenContext>,
}

impl Listen {
    fn key(&self) -> (i64, u64) {
        (self.id, self.started_at)
    }

    fn counts(&self) -> bool {
        let min = if self.duration_s > 0 { MIN_LISTEN.min(Duration::from_secs(self.duration_s) * 9 / 10) } else { MIN_LISTEN };
        self.listened_s > 0 && Duration::from_secs(self.listened_s) >= min
    }
}

#[derive(Default, Serialize, Deserialize)]
struct Saved {
    current: Option<Listen>,
    #[serde(default)]
    pending: Vec<Listen>,
}

/// Écoute en cours : le temps joué est compté à la seconde près entre deux observations.
struct Live {
    listen: Listen,
    played: Duration,
    last: Instant,
    /// Position dans le titre à la dernière observation : un son bloqué (réseau lent) ou une mise en veille de
    /// l'ordinateur pendant la lecture ne comptent pas comme écoutés.
    last_pos: u64,
    playing: bool,
    /// Déjà assez écoutée pour compter : elle a été gardée sur le disque à ce moment-là.
    counted: bool,
}

pub(crate) struct Tracker {
    live: Option<Live>,
    pending: Vec<Listen>,
    sending: bool,
    retry_at: Option<Instant>,
    saved_at: Option<Instant>,
    dirty: bool,
    path: Option<PathBuf>,
    /// Titre dont la suite ne compte pour personne (écoute arrêtée par un changement de profil), jusqu'au titre suivant.
    skip: Option<i64>,
    /// Fin du fondu enchaîné à ajouter à l'écoute qui se termine à la prochaine observation (voir `set_fade_tail`).
    fade_tail: Duration,
    /// Changement de profil : l'écoute en cours se termine à la prochaine observation (voir `end_current`).
    end_here: bool,
}

/// Temps entendu depuis le dernier relevé (`elapsed`). Pendant l'écoute : pas plus que l'avance de la position (son
/// bloqué ; un saut ne compte pas plus que le temps réel). À sa fin (autre titre, répétition, arrêt), la position peut
/// déjà être celle du titre suivant : ce qui restait du titre sert aussi de limite, et la fin du fondu enchaîné
/// (`fade_tail`, titre sortant encore audible sous le suivant) s'ajoute. Avant, ces secondes étaient perdues : avec un
/// fondu de 10 s, un titre de 35 s écouté en entier comptait 25 s (jamais envoyé), et sans fondu un titre de 15 s
/// n'était parfois pas compté.
fn heard(elapsed: Duration, last_pos: u64, pos: u64, duration_s: u64, ending: bool, fade_tail: Duration) -> Duration {
    let advanced = pos.saturating_sub(last_pos);
    if !ending {
        return elapsed.min(Duration::from_millis(advanced));
    }
    let left = (duration_s * 1000).saturating_sub(last_pos);
    elapsed.min(Duration::from_millis(advanced.max(left))) + fade_tail
}

fn now_s() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

impl Tracker {
    /// Reprend le fichier : une écoute en cours au moment d'une fermeture brutale rejoint celles à envoyer.
    pub fn load() -> Self {
        Self::open(STORE.get().cloned())
    }

    fn open(path: Option<PathBuf>) -> Self {
        let saved: Saved = path
            .as_ref()
            .and_then(|p| std::fs::read(p).ok())
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        let mut pending = saved.pending;
        let had_current = saved.current.is_some();
        pending.extend(saved.current.filter(Listen::counts));
        let mut t = Self {
            live: None, pending, sending: false, retry_at: None, saved_at: None, dirty: had_current, path,
            skip: None, fade_tail: Duration::ZERO, end_here: false,
        };
        t.trim();
        t.save(true);
        t
    }

    /// Suit le titre audible `cur` (0 : rien), à la position `pos_ms`. `restart` : le même titre recommence
    /// (répétition, retour au début) ou la lecture est arrêtée. `info` : format, durée et origine d'un titre lu en
    /// streaming (`None` : ne compte pas — aperçu, fichier local…).
    pub fn observe(&mut self, cur: i64, playing: bool, restart: bool, user: u64, pos_ms: u64, info: impl Fn(i64) -> Option<(String, u64, Option<ListenContext>)>) {
        let now = Instant::now();
        let fade_tail = std::mem::take(&mut self.fade_tail);
        // Changement de profil (voir `end_current`) : l'écoute se termine ici, et la suite de ce titre ne compte pour personne.
        let profile_change = std::mem::take(&mut self.end_here);
        if restart || self.skip.is_some_and(|id| id != cur) {
            self.skip = None;
        }
        if profile_change {
            self.skip = Some(cur);
        }
        let restart = restart || profile_change;
        if let Some(l) = self.live.as_mut() {
            let ending = l.listen.id != cur || restart;
            if l.playing {
                // Temps écoulé, mais pas plus que ce que la lecture a avancé (son bloqué, veille) ; une avance par saut
                // (recherche) ne compte pas plus que le temps réel. À la fin de l'écoute, voir `heard`.
                l.played += heard(now - l.last, l.last_pos, pos_ms, l.listen.duration_s, ending, fade_tail);
            }
            l.last = now;
            l.last_pos = pos_ms;
            let was_playing = l.playing;
            l.playing = playing;
            l.listen.listened_s = l.played.as_secs();
            if l.listen.user == 0 {
                l.listen.user = user;
            }
            self.dirty = true;
            if !ending {
                // Mis en pause, ou assez écoutée pour compter : gardée sur le disque tout de suite (l'app peut être
                // fermée juste après) ; sinon toutes les 30 s.
                let crossed = !l.counted && l.listen.counts();
                l.counted |= crossed;
                // Pas encore assez écoutée pour compter : rien à garder (elle ne serait pas envoyée), sauf à la pause.
                if !l.counted && !(was_playing && !playing) {
                    return;
                }
                self.save((was_playing && !playing) || crossed);
                return;
            }
        }
        let mut changed = false;
        if let Some(done) = self.live.take() {
            changed = true;
            if done.listen.counts() {
                self.pending.push(done.listen);
                self.retry_at = None; // nouvelle écoute : on retente aussi celles en attente
                self.trim();
            }
        }
        if cur > 0 && self.skip != Some(cur) {
            if let Some((format, duration_s, context)) = info(cur) {
                let listen = Listen { id: cur, format, started_at: now_s(), listened_s: 0, duration_s, user, context };
                self.live = Some(Live { listen, played: Duration::ZERO, last: now, last_pos: pos_ms, playing, counted: false });
                changed = true;
            }
        }
        // Rien de nouveau (aucune écoute en cours : fichier local, aperçu, arrêt) : pas d'écriture.
        if changed {
            self.dirty = true;
            self.save(true);
        }
    }

    /// Fin du fondu enchaîné (titre sortant encore audible sous le suivant, voir dz-audio `fade_tail_ms`) : ajoutée à
    /// l'écoute qui se termine à la prochaine observation.
    pub fn set_fade_tail(&mut self, ms: u64) {
        self.fade_tail = Duration::from_millis(ms);
    }

    /// Changement de profil : l'écoute en cours se termine à la prochaine observation (elle revient au profil qui s'en
    /// va), la suite du titre ne compte pour personne, et les écoutes en attente sont retentées tout de suite.
    pub fn end_current(&mut self) {
        self.end_here = true;
        self.retry_at = None;
    }

    pub fn is_sending(&self) -> bool {
        self.sending
    }

    /// Écoute reçue par Deezer pendant un envoi : retirée du fichier tout de suite (voir `send_listens` dans lib.rs).
    pub fn accepted(&mut self, key: (i64, u64)) {
        self.pending.retain(|l| l.key() != key);
        self.dirty = true;
        self.save(true);
    }

    /// Écoutes du compte ou profil `user` à envoyer maintenant (aucune si un envoi est en cours ou en attente d'un nouvel essai).
    pub fn due(&mut self, user: u64) -> Option<Vec<Listen>> {
        if self.sending || user == 0 || self.retry_at.is_some_and(|t| Instant::now() < t) {
            return None;
        }
        // Écoute dont le compte n'a jamais été connu (toute la lecture sans réseau) : envoyée sur le compte ouvert.
        let batch: Vec<Listen> = self.pending.iter().filter(|l| l.user == user || l.user == 0).take(BATCH).cloned().collect();
        if batch.is_empty() {
            return None;
        }
        self.sending = true;
        Some(batch)
    }

    /// Résultat d'un envoi : `done` quittent le fichier ; `failed` : réessayer plus tard.
    pub fn sent(&mut self, done: &[(i64, u64)], failed: bool) {
        self.sending = false;
        self.pending.retain(|l| !done.contains(&l.key()));
        self.retry_at = failed.then(|| Instant::now() + RETRY_AFTER);
        self.dirty = true;
        self.save(true);
    }

    /// Écoutes trop anciennes ou trop nombreuses (des mois hors ligne) : abandonnées, les plus anciennes d'abord.
    fn trim(&mut self) {
        let oldest = now_s().saturating_sub(MAX_AGE_S);
        self.pending.retain(|l| l.started_at >= oldest);
        if self.pending.len() > MAX_PENDING {
            let extra = self.pending.len() - MAX_PENDING;
            self.pending.drain(..extra);
        }
    }

    /// Écrit le fichier (`force`, ou 30 s après la dernière fois) ; fichier temporaire puis renommé : jamais à moitié écrit.
    pub fn save(&mut self, force: bool) {
        let Some(path) = self.path.as_ref() else { return };
        if !self.dirty || (!force && self.saved_at.is_some_and(|t| t.elapsed() < SAVE_EVERY)) {
            return;
        }
        let saved = Saved { current: self.live.as_ref().map(|l| l.listen.clone()), pending: self.pending.clone() };
        let Ok(bytes) = serde_json::to_vec(&saved) else { return };
        let tmp = path.with_extension("tmp");
        if std::fs::write(&tmp, bytes).is_ok() && std::fs::rename(&tmp, path).is_ok() {
            self.dirty = false;
            self.saved_at = Some(Instant::now());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn info(_: i64) -> Option<(String, u64, Option<ListenContext>)> {
        Some(("MP3_128".into(), 200, ListenContext::from_page("album", 302127)))
    }

    fn temp(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("dz-listens-{name}-{}.json", std::process::id()));
        let _ = std::fs::remove_file(&p);
        p
    }

    /// Position passée aux observations des tests (fixe : `play` recule la précédente d'autant).
    const P: u64 = 10_000_000;

    /// Fait comme si `secs` secondes de son avaient joué depuis la dernière observation.
    fn play(t: &mut Tracker, secs: u64) {
        if let Some(l) = t.live.as_mut() {
            l.last -= Duration::from_secs(secs);
            l.last_pos -= secs * 1000;
        }
    }

    #[test]
    fn a_stalled_stream_does_not_count_as_listened() {
        let mut t = Tracker::open(None);
        t.observe(1, true, false, 7, P, info);
        if let Some(l) = t.live.as_mut() {
            l.last -= Duration::from_secs(40); // 40 s passées…
            l.last_pos -= 10_000; // … mais seulement 10 s de son
        }
        t.observe(0, false, false, 7, P, info);
        assert!(t.pending.is_empty(), "10 s réellement entendues : ne compte pas");
    }

    #[test]
    fn only_listens_of_30_s_count_and_pauses_are_not_counted() {
        let mut t = Tracker::open(None);
        t.observe(1, true, false, 7, P, info);
        play(&mut t, 20);
        t.observe(1, false, false, 7, P, info); // pause après 20 s
        play(&mut t, 25); // pause : ne compte pas
        t.observe(1, true, false, 7, P, info);
        play(&mut t, 5);
        t.observe(2, true, false, 7, P, info); // titre suivant : 25 s en tout, ne compte pas
        assert!(t.pending.is_empty());
        play(&mut t, 31);
        t.observe(0, false, false, 7, P, info);
        assert_eq!(t.pending.len(), 1);
        assert_eq!((t.pending[0].id, t.pending[0].listened_s, t.pending[0].user), (2, 31, 7));
        assert_eq!(t.pending[0].context.as_ref().map(|c| c.t.as_str()), Some("album_page"), "origine gardée avec l'écoute");
    }

    #[test]
    fn short_tracks_count_when_almost_fully_played() {
        let mut t = Tracker::open(None);
        t.observe(1, true, false, 7, P, |_| Some(("MP3_128".into(), 20, None)));
        play(&mut t, 19);
        t.observe(0, false, false, 7, P, info);
        assert_eq!(t.pending.len(), 1);
    }

    #[test]
    fn repeat_of_the_same_track_is_a_new_listen() {
        let mut t = Tracker::open(None);
        t.observe(1, true, false, 7, P, info);
        play(&mut t, 200);
        t.observe(1, true, true, 7, P, info); // répétition : même titre, nouvelle écoute
        play(&mut t, 40);
        t.observe(1, true, false, 7, P, info); // simple tic : même écoute
        t.observe(0, false, false, 7, P, info);
        let times: Vec<u64> = t.pending.iter().map(|l| l.listened_s).collect();
        assert_eq!(times, vec![200, 40]);
    }

    #[test]
    fn previews_and_local_files_do_not_count() {
        let mut t = Tracker::open(None);
        t.observe(1, true, false, 7, P, |_| None);
        play(&mut t, 100);
        t.observe(0, false, false, 7, P, info);
        assert!(t.pending.is_empty());
    }

    #[test]
    fn listen_in_progress_survives_a_crash() {
        let p = temp("crash");
        let mut t = Tracker::open(Some(p.clone()));
        t.observe(1, true, false, 7, P, info);
        play(&mut t, 45);
        t.observe(1, false, false, 7, P, info); // pause : écrit sur le disque
        drop(t); // l'app est tuée
        let t = Tracker::open(Some(p.clone()));
        assert_eq!(t.pending.len(), 1);
        assert_eq!(t.pending[0].listened_s, 45);
        // Relancée une 2e fois sans rien écouter : toujours une seule écoute, pas de doublon.
        let t = Tracker::open(Some(p.clone()));
        assert_eq!(t.pending.len(), 1);
        let _ = std::fs::remove_file(&p);
    }

    #[test]
    fn failed_sends_wait_and_are_kept_until_accepted() {
        let p = temp("retry");
        let mut t = Tracker::open(Some(p.clone()));
        t.observe(1, true, false, 7, P, info);
        play(&mut t, 60);
        t.observe(0, false, false, 7, P, info);
        let batch = t.due(7).unwrap();
        assert!(t.due(7).is_none(), "pas deux envois en même temps");
        t.sent(&[], true); // pas de réseau
        assert!(t.due(7).is_none(), "nouvel essai plus tard");
        assert_eq!(Tracker::open(Some(p.clone())).pending.len(), 1, "gardée sur le disque");
        t.retry_at = None;
        assert!(t.due(8).is_none(), "jamais envoyée sur un autre compte ou profil");
        let batch2 = t.due(7).unwrap();
        assert_eq!(batch, batch2);
        t.sent(&[batch2[0].key()], false);
        assert!(t.pending.is_empty());
        assert!(Tracker::open(Some(p.clone())).pending.is_empty(), "retirée du disque une fois acceptée");
        let _ = std::fs::remove_file(&p);
    }

    #[test]
    fn crossfade_and_last_second_count_for_the_outgoing_track() {
        // Titre de 35 s, fondu de 10 s : relevé à 24,5 s, suivant annoncé 0,5 s plus tard (position 0:00), sortant encore
        // audible 10 s. Avant : 24 s, jamais envoyé.
        let mut t = Tracker::open(None);
        t.observe(1, true, false, 7, 0, |_| Some(("MP3_128".into(), 35, None)));
        if let Some(l) = t.live.as_mut() {
            l.last -= Duration::from_millis(24_500);
        }
        t.observe(1, true, false, 7, 24_500, info);
        if let Some(l) = t.live.as_mut() {
            l.last -= Duration::from_millis(500);
        }
        t.set_fade_tail(10_000);
        t.observe(2, true, true, 7, 0, info);
        assert_eq!(t.pending.len(), 1, "écouté en entier : compté malgré le fondu");
        assert_eq!(t.pending[0].listened_s, 35);
    }

    #[test]
    fn profile_change_ends_the_listen_and_the_rest_of_the_track_does_not_count() {
        let mut t = Tracker::open(None);
        t.observe(1, true, false, 7, P, info);
        play(&mut t, 40);
        t.end_current();
        t.observe(1, true, false, 7, P, info); // changement de profil : écoute close pour le profil 7
        assert_eq!((t.pending.len(), t.pending[0].user, t.pending[0].listened_s), (1, 7, 40));
        assert!(t.live.is_none(), "la suite du titre ne compte pour personne");
        t.observe(1, true, false, 8, P, info);
        assert!(t.live.is_none());
        t.observe(2, true, false, 8, P, info); // titre suivant : nouvelle écoute, pour le nouveau profil
        assert_eq!(t.live.as_ref().map(|l| l.listen.user), Some(8));
    }

    #[test]
    fn each_accepted_listen_leaves_the_file_at_once() {
        let p = temp("accepted");
        let mut t = Tracker::open(Some(p.clone()));
        for id in [1, 2] {
            t.observe(id, true, false, 7, P, info);
            play(&mut t, 60);
        }
        t.observe(0, false, false, 7, P, info);
        let batch = t.due(7).unwrap();
        assert_eq!(batch.len(), 2);
        t.accepted(batch[0].key());
        // App quittée avant la fin de l'envoi : seule celle pas encore reçue repart au lancement suivant.
        assert_eq!(Tracker::open(Some(p.clone())).pending, vec![batch[1].clone()]);
        let _ = std::fs::remove_file(&p);
    }

    #[test]
    fn listener_unknown_at_start_is_filled_in_later() {
        let mut t = Tracker::open(None);
        t.observe(1, true, false, 0, P, info); // session pas encore ouverte
        play(&mut t, 40);
        t.observe(1, true, false, 7, P, info);
        t.observe(0, false, false, 7, P, info);
        assert_eq!(t.pending[0].user, 7);
    }
}
