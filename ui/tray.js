// Fenêtre flottante de l'icône : contrôles de lecture, volume, ouvrir, quitter. Aucune logique métier : tout passe par les commandes.
const { invoke, Channel } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const $ = (id) => document.getElementById(id);
translatePage(); followLanguage();
// Pochette choisie sur cet ordinateur pour un MP3 importé (numéro négatif), lue dans la base des pochettes de l'app
// (la même que la fenêtre principale) ; `null` sinon.
// Connexion rouverte si le moteur web la coupe (veille, redémarrage de son service de stockage), comme dans la fenêtre
// principale : avant, la pochette d'un MP3 importé ne s'affichait plus jusqu'à la réouverture de cette fenêtre.
const openCoverDb = () => new Promise((resolve) => {
  try {
    const req = indexedDB.open("deezer-lite-covers", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("covers");
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => { coverDb = openCoverDb(); };
      resolve(db);
    };
    req.onerror = () => resolve(null);
  } catch { resolve(null); }
});
let coverDb = openCoverDb();
let coverUrl = null; // adresse `blob:` de la pochette affichée, rendue quand une autre la remplace
const readCover = (db, key) => new Promise((done) => {
  try {
    const r = db.transaction("covers").objectStore("covers").get(key);
    r.onsuccess = () => done(r.result ?? null);
    r.onerror = () => done(null);
  } catch (e) { done(e && e.name === "InvalidStateError" ? "closed" : null); }
});
async function localCover(t) {
  if (!t || !(t.id < 0)) return null;
  let db = await coverDb;
  if (!db) return null;
  let v = await readCover(db, `mp3cover:${t.id}`);
  if (v === "closed") { coverDb = openCoverDb(); db = await coverDb; v = db ? await readCover(db, `mp3cover:${t.id}`) : null; }
  if (v === "closed" || !v) return null;
  // Image rangée comme Blob (texte pour les anciennes) : une adresse à afficher.
  if (v instanceof Blob) {
    if (coverUrl) URL.revokeObjectURL(coverUrl);
    coverUrl = URL.createObjectURL(v);
    return coverUrl;
  }
  return v;
}

// Même thème que la fenêtre principale (le stockage est partagé entre les fenêtres de l'application).
function applyTheme() {
  try {
    const t = localStorage.getItem("theme");
    if (t && t !== "violet") document.documentElement.dataset.theme = t;
    else delete document.documentElement.dataset.theme;
  } catch { /* ignoré */ }
}
applyTheme();

const ICONS = {
  play: ["solid", '<path d="M4.35 5.14v13.72a1 1 0 0 0 1.5.86l11.04-6.86a1 1 0 0 0 0-1.72L5.85 4.28A1 1 0 0 0 4.35 5.14z"/>'],
  pause: ["solid", '<rect x="6" y="4.5" width="4.2" height="15" rx="1.4"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.4"/>'],
  "skip-forward": ["solid", '<path d="M2.6 7.06v9.88a1 1 0 0 0 1.53.85L11 13.42v3.52a1 1 0 0 0 1.53.85l8.04-4.94a1 1 0 0 0 0-1.7L12.53 6.21A1 1 0 0 0 11 7.06v3.52L4.13 6.21A1 1 0 0 0 2.6 7.06z"/>'],
  "skip-back": ["solid", '<path d="M2.6 7.06v9.88a1 1 0 0 0 1.53.85L11 13.42v3.52a1 1 0 0 0 1.53.85l8.04-4.94a1 1 0 0 0 0-1.7L12.53 6.21A1 1 0 0 0 11 7.06v3.52L4.13 6.21A1 1 0 0 0 2.6 7.06z"/>'],
  "volume-2": ["line", '<path class="f" d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>'],
  "volume-1": ["line", '<path class="f" d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>'],
  "volume-x": ["line", '<path class="f" d="M11 5 6 9H2v6h4l5 4z"/><path d="m22 9-6 6"/><path d="m16 9 6 6"/>'],
  shuffle: ["line", '<defs><mask id="__ID__" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24"><rect width="24" height="24" fill="#fff"/><path d="M3 17C10.5 17 11.5 7 17.5 7" stroke="#000" stroke-width="5" fill="none"><animate attributeName="d" values="M3 17C10.5 17 11.5 7 17.5 7;M3 12C10.5 12 11.5 7 17.5 7;M3 17.6C10.5 17.6 11.5 7 17.5 7;M3 16.8C10.5 16.8 11.5 7 17.5 7;M3 17C10.5 17 11.5 7 17.5 7" dur=".66s" begin="indefinite" fill="freeze" calcMode="spline" keyTimes="0;.24;.6;.8;1" keySplines=".4 0 .6 1;.3 0 .4 1;.4 0 .6 1;.4 0 .6 1"/><animate attributeName="stroke-opacity" values="1;0;1;1;1" dur=".66s" begin="indefinite" fill="freeze" calcMode="spline" keyTimes="0;.24;.6;.8;1" keySplines=".4 0 .6 1;.3 0 .4 1;.4 0 .6 1;.4 0 .6 1"/></path></mask></defs><path mask="url(#__ID__)" d="M3 7C10.5 7 11.5 17 17.5 17"><animate attributeName="d" values="M3 7C10.5 7 11.5 17 17.5 17;M3 12C10.5 12 11.5 17 17.5 17;M3 6.4C10.5 6.4 11.5 17 17.5 17;M3 7.2C10.5 7.2 11.5 17 17.5 17;M3 7C10.5 7 11.5 17 17.5 17" dur=".66s" begin="indefinite" fill="freeze" calcMode="spline" keyTimes="0;.24;.6;.8;1" keySplines=".4 0 .6 1;.3 0 .4 1;.4 0 .6 1;.4 0 .6 1"/></path><path class="fh" d="M21.2 17 16.6 13.4v7.2z"/><path d="M3 17C10.5 17 11.5 7 17.5 7"><animate attributeName="d" values="M3 17C10.5 17 11.5 7 17.5 7;M3 12C10.5 12 11.5 7 17.5 7;M3 17.6C10.5 17.6 11.5 7 17.5 7;M3 16.8C10.5 16.8 11.5 7 17.5 7;M3 17C10.5 17 11.5 7 17.5 7" dur=".66s" begin="indefinite" fill="freeze" calcMode="spline" keyTimes="0;.24;.6;.8;1" keySplines=".4 0 .6 1;.3 0 .4 1;.4 0 .6 1;.4 0 .6 1"/></path><path class="fh" d="M21.2 7 16.6 3.4v7.2z"/>'],
  repeat: ["line", '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>'],
  "repeat-1": ["line", '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/><path d="M11 10h1v4"/>'],
  "thumb-down": ["line", '<path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/>'],
  wand: ["line", '<path d="m21.6 3.6-1.3-1.2a1.2 1.2 0 0 0-1.7 0L2.4 18.6a1.2 1.2 0 0 0 0 1.7l1.3 1.3a1.2 1.2 0 0 0 1.7 0L21.6 5.4a1.2 1.2 0 0 0 0-1.8"/><path d="m14 7 3 3"/><path d="M5 6v4"/><path d="M19 14v4"/><path d="M10 2v2"/><path d="M7 8H3"/><path d="M21 16h-4"/><path d="M11 3H9"/>'],
  x: ["line", '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'],
  power: ["line", '<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/>'],
  "external-link": ["line", '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>'],
};
let iconSeq = 0;
function setIcon(el, name) {
  const [kind, raw] = ICONS[name];
  const body = raw.replaceAll("__ID__", `ic${++iconSeq}`); // identifiant propre à chaque icône (masque de l'aléatoire)
  el.dataset.icon = name;
  el.innerHTML = `<svg viewBox="0 0 24 24" class="ic ${kind}" aria-hidden="true">${body}</svg>`;
}
document.querySelectorAll("[data-icon]").forEach((el) => setIcon(el, el.dataset.icon));

const FALLBACK = "data:image/svg+xml," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#fff" fill-opacity=".08"/><path d="M200 150a14 14 0 0 1 11-13.7l120-26A14 14 0 0 1 348 124v186a52 52 0 1 1-28-46V157l-92 20v173a52 52 0 1 1-28-46z" fill="#fff" fill-opacity=".4" transform="translate(-6 18)"/></svg>');

let playing = false, hasTrack = false, lastVolume = 50;

// Position dans le titre : mesure reçue du lecteur + extrapolation locale (la fenêtre est détruite à la fermeture, aucun coût en arrière-plan).
let anchor = null, dragging = false, pendingSeek = null; // pendingSeek : {ms, until} — position demandée, en attendant que le lecteur la confirme
const fmt = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const nowPos = () => { if (!anchor) return 0; const p = anchor.playing ? anchor.pos + (Date.now() - anchor.at) : anchor.pos; return Math.min(anchor.dur || p, Math.max(0, p)); };
function paintSeek(pos = nowPos()) {
  const dur = anchor ? anchor.dur : 0;
  const bar = $("tseek");
  bar.max = String(Math.max(1, dur));
  bar.value = String(Math.min(pos, dur));
  bar.style.setProperty("--p", `${dur ? (pos / dur) * 100 : 0}%`);
  $("tcur").textContent = fmt(pos);
  $("ttot").textContent = fmt(dur);
  bar.setAttribute("aria-valuetext", tr("{0} sur {1}", fmt(pos), fmt(dur))); // lu par le lecteur d'écran (pas des millisecondes)
  $("seekbox").classList.toggle("off", !hasTrack || !dur);
}
// Minuteur actif seulement pendant la lecture, fenêtre visible : en pause ou masquée, aucun réveil.
let seekTimer = 0;
function syncSeekTimer() {
  const want = !!(anchor && anchor.playing) && !document.hidden;
  if (want && !seekTimer) seekTimer = setInterval(() => { if (!dragging && !remoteOn()) paintSeek(); }, 250);
  else if (!want && seekTimer) { clearInterval(seekTimer); seekTimer = 0; }
}
document.addEventListener("visibilitychange", syncSeekTimer);
// Glissement dans l'autre fenêtre : position visée affichée en direct ({ ms, until }), jusqu'à la confirmation du lecteur.
let remote = null, remoteTimer = 0;
const remoteOn = () => !!remote && Date.now() < remote.until;
// Notre propre glissement : la position visée part vers la fenêtre principale, au plus une fois par image.
let previewMs = null, previewSent = false;
const sendPreview = (ms) => {
  const first = previewMs === null;
  previewMs = ms;
  if (first) requestAnimationFrame(() => { const x = previewMs; previewMs = null; if (x !== null) { previewSent = true; invoke("seek_preview", { ms: x }).catch(() => {}); } });
};
$("tseek").addEventListener("pointerdown", () => { dragging = true; });
// Flèches du clavier : 5 s par appui, comme la barre de la fenêtre principale (avant, 1 ms, un saut envoyé à chaque fois).
$("tseek").addEventListener("keydown", (e) => {
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key) || !anchor || !anchor.dur) return;
  e.preventDefault();
  const ms = Math.min(anchor.dur, Math.max(0, nowPos() + (e.key === "ArrowRight" || e.key === "ArrowUp" ? 5000 : -5000)));
  e.target.value = String(ms);
  e.target.dispatchEvent(new Event("change"));
});
$("tseek").addEventListener("input", (e) => {
  const v = Number(e.target.value);
  e.target.style.setProperty("--p", `${(v / Number(e.target.max)) * 100}%`);
  $("tcur").textContent = fmt(v);
  sendPreview(v);
});
$("tseek").addEventListener("change", (e) => {
  const ms = Number(e.target.value);
  dragging = false;
  previewMs = null;
  previewSent = false; // le saut lui-même confirmera la position à la fenêtre principale
  // Retour visuel immédiat : le curseur reste à la position relâchée, sans attendre le lecteur ni revenir en arrière.
  if (anchor) { anchor.pos = ms; anchor.at = Date.now(); }
  pendingSeek = { ms, until: Date.now() + 1500 };
  paintSeek(ms);
  invoke("seek", { ms });
});
window.addEventListener("pointerup", () => {
  dragging = false;
  // Relâché sans changement (curseur revenu à sa place) : la fenêtre principale abandonne l'aperçu.
  setTimeout(() => {
    if (!previewSent) return;
    previewMs = null; previewSent = false;
    invoke("seek_preview", { ms: null }).catch(() => {});
    paintSeek();
  }, 120);
});
listen("player://seek-preview", (e) => {
  const { ms, src } = e.payload;
  if (src === "tray" || dragging) return;
  clearTimeout(remoteTimer);
  if (ms === null || !anchor || !anchor.dur) { remote = null; paintSeek(); return; }
  remote = { ms, until: Date.now() + 4000 };
  remoteTimer = setTimeout(() => { remote = null; paintSeek(); }, 4100);
  paintSeek(ms);
});

// Aléatoire / répétition : même mémoire que la fenêtre principale (le stockage est partagé, elle se met à jour toute seule).
let shuffle = false, repeat = "off";
try {
  shuffle = localStorage.getItem("shuffle") === "1";
  const r = localStorage.getItem("repeat");
  if (["off", "all", "one"].includes(r)) repeat = r;
} catch { /* ignoré */ }
const REPEAT_LABEL = { off: tr("Répéter : désactivé"), all: tr("Répéter la file"), one: tr("Répéter le titre") };
function paintModes() {
  $("shuffle").classList.toggle("active", shuffle);
  $("shuffle").setAttribute("aria-pressed", String(shuffle));
  $("shuffle").setAttribute("aria-label", shuffle ? tr("Aléatoire : activé") : tr("Aléatoire : désactivé"));
  $("repeat").classList.toggle("active", repeat !== "off");
  setIcon($("repeat"), repeat === "one" ? "repeat-1" : "repeat");
  $("repeat").setAttribute("aria-label", REPEAT_LABEL[repeat]);
}
$("shuffle").onclick = () => {
  shuffle = !shuffle;
  try { localStorage.setItem("shuffle", shuffle ? "1" : "0"); } catch { /* ignoré */ }
  paintModes();
  // Les deux traits se rejoignent puis se recroisent (comme dans la fenêtre principale et sur iPhone).
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) document.querySelectorAll('[data-icon="shuffle"] animate').forEach((a) => a.beginElement());
  invoke("set_shuffle", { enabled: shuffle });
};
$("repeat").onclick = () => {
  repeat = { off: "all", all: "one", one: "off" }[repeat];
  try { localStorage.setItem("repeat", repeat); } catch { /* ignoré */ }
  paintModes();
  invoke("set_repeat", { mode: repeat });
};
// Fenêtre gardée cachée puis réutilisée (voir `hide_tray`) : les réglages changés entre-temps dans la fenêtre principale
// sont suivis ici (l'événement « storage » vient des autres fenêtres). Avant, elle se rouvrait avec l'ancien aléatoire,
// l'ancienne répétition et l'ancien thème, et un clic envoyait le mauvais état.
window.addEventListener("storage", (e) => {
  if (e.key === "theme") { applyTheme(); return; }
  if (e.key === "explicit") { applyExplicit(); return; }
  if (e.key === "flow_on") { applyFlow(); return; }
  if (e.key === "flow_bans") { readDisliked(); paintDislike(); return; }
  if (e.key !== "shuffle" && e.key !== "repeat") return;
  try {
    shuffle = localStorage.getItem("shuffle") === "1";
    const r = localStorage.getItem("repeat");
    repeat = ["off", "all", "one"].includes(r) ? r : "off";
  } catch { return; }
  paintModes();
});

// Contenu explicite (Réglages › Lecture de la fenêtre principale).
function applyExplicit() {
  try { document.documentElement.classList.toggle("explicit", localStorage.getItem("explicit") === "1"); } catch { /* ignoré */ }
}
applyExplicit();

// Flow en cours : « Je n'aime pas » et « Personnaliser Flow » à la place de répéter et mélanger, comme dans le grand lecteur (mêmes
// règles dans style.css). Avant, ces deux boutons restaient affichés ici, sans effet sur le Flow.
function applyFlow() {
  try { document.documentElement.classList.toggle("flow-on", localStorage.getItem("flow_on") === "1"); } catch { /* ignoré */ }
}
applyFlow();
const disliked = new Set();
let refusing = false; // double-clic : voir `toggleDislike` dans main.js
// Même liste que la fenêtre principale (voir `readDisliked` dans main.js).
function readDisliked() {
  disliked.clear();
  try { for (const id of JSON.parse(localStorage.getItem("flow_bans")) || []) disliked.add(id); } catch { /* ignoré */ }
}
readDisliked();
function markDisliked(id, on) {
  readDisliked();
  if (on) disliked.add(id); else disliked.delete(id);
  try { localStorage.setItem("flow_bans", JSON.stringify([...disliked])); } catch { /* ignoré */ }
  paintDislike();
}
function paintDislike() {
  $("fdislike").classList.toggle("on", disliked.has(trayTrackId));
  $("fdislike").disabled = !(trayTrackId > 0);
}
// Fait ici, pas par la fenêtre principale : sur Mac, elle peut être fermée. Elle suit par le stockage partagé.
$("fdislike").onclick = async () => {
  if (refusing || !(trayTrackId > 0)) return;
  refusing = true;
  const id = trayTrackId, banned = !disliked.has(id);
  markDisliked(id, banned);
  if (banned) invoke("next").catch(() => {});
  try { await invoke("ban", { id, artist: false, banned }); } catch { markDisliked(id, !banned); }
  refusing = false;
};
$("fflow").onclick = () => {
  try { localStorage.setItem("open_flow_styles", String(Date.now())); } catch { /* ignoré */ }
  invoke("open_main");
};

let trayTrackId = null;
function setTrack(t) {
  hasTrack = !!t;
  $("title").textContent = t ? t.title : tr("Rien en lecture");
  $("title").classList.toggle("xp-before", !!t && !!t.explicit);
  $("artist").textContent = t ? t.artist : "";
  $("cover").src = t && t.cover_url ? t.cover_url : FALLBACK;
  // MP3 importé : la pochette choisie sur cet ordinateur, comme dans la fenêtre principale (si c'est toujours lui).
  const id = t ? t.id : null;
  localCover(t).then((own) => { if (own && trayTrackId === id) $("cover").src = own; });
  trayTrackId = id;
  paintDislike();
  document.querySelector(".controls").classList.toggle("off", !hasTrack);
  if (!t) { anchor = null; paintSeek(0); } else paintSeek();
  syncSeekTimer();
}
function setPlaying(p) { playing = p; setIcon($("toggle"), p ? "pause" : "play"); }
const volIcon = (v) => (v === 0 ? "volume-x" : v < 50 ? "volume-1" : "volume-2");
let volKept = 0;
function paintVolume(v) {
  clearTimeout(volKept); // niveau à remettre après une coupure : voir main.js
  if (v > 0) volKept = setTimeout(() => { lastVolume = v; }, 1000);
  $("volume").value = v;
  $("volume").style.setProperty("--p", `${v}%`);
  setIcon($("mute"), volIcon(v));
}

$("prev").onclick = () => invoke("prev");
$("next").onclick = () => invoke("next");
$("toggle").onclick = () => { const will = !playing; setPlaying(will); invoke(will ? "resume" : "pause"); };
$("open").onclick = () => invoke("open_main");
$("quit").onclick = () => invoke("quit_app");
let volTouched = 0;
let volFrame = 0, volWanted = 0;
$("volume").oninput = (e) => {
  const v = Number(e.target.value); volTouched = Date.now(); paintVolume(v);
  volWanted = v / 100;
  if (!volFrame) volFrame = requestAnimationFrame(() => { volFrame = 0; invoke("set_volume", { volume: volWanted }); });
};
$("mute").onclick = () => {
  const v = Number($("volume").value);
  if (v > 0) { lastVolume = v; paintVolume(0); invoke("set_volume", { volume: 0 }); }
  else { paintVolume(lastVolume || 50); invoke("set_volume", { volume: (lastVolume || 50) / 100 }); }
};
document.addEventListener("keydown", (e) => { if (e.key === "Escape") invoke("close_tray"); });

(async () => {
  paintModes();
  setTrack(null);
  setPlaying(false);
  paintVolume(50);
  listen("player://track", (e) => setTrack(e.payload));
  listen("player://stopped", () => { setPlaying(false); if (anchor) { anchor.pos = nowPos(); anchor.at = Date.now(); anchor.playing = false; } syncSeekTimer(); });
  // Volume du système modifié (mode « lié ») : le curseur suit, sauf pendant un geste en cours.
  listen("player://volume", (e) => { if (Date.now() - volTouched > 800) paintVolume(Math.round(Number(e.payload) * 100)); });
  listen("player://closed", () => { setTrack(null); setPlaying(false); });
  const ch = new Channel();
  ch.onmessage = (p) => {
    setPlaying(!!p.playing);
    // Une mesure encore ancienne (avant que le lecteur ait traité le saut) ne doit pas ramener le curseur en arrière.
    if (pendingSeek) {
      if (Date.now() > pendingSeek.until || Math.abs(p.position_ms - pendingSeek.ms) < 1500) pendingSeek = null;
      else { anchor && (anchor.dur = p.duration_ms); return; }
    }
    anchor = { pos: p.position_ms, dur: p.duration_ms, playing: !!p.playing, at: Date.now() };
    // Saut lancé depuis la fenêtre principale confirmé : affichage normal.
    if (remote && Math.abs(p.position_ms - remote.ms) < 1500) { remote = null; clearTimeout(remoteTimer); }
    if (!dragging && !remoteOn()) paintSeek();
    syncSeekTimer();
  };
  invoke("subscribe_progress", { onProgress: ch }).catch(() => {});
  try {
    const snap = await invoke("player_now"); // titre en cours et volume seulement (pas toute la file)
    if (snap.current) setTrack(snap.current);
    paintVolume(Math.round(snap.volume * 100));
  } catch { /* ignoré */ }
  if (firstLoad()) invoke("tray_ready"); // la fenêtre n'apparaît qu'une fois prête
})();
