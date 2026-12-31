// Fenêtre pochette (ouverte depuis le grand lecteur) : la pochette du titre en cours, à la taille voulue, dans une
// fenêtre normale (elle passe derrière les autres apps). Au survol : précédent, lecture / pause, suivant, fermer, revenir au lecteur. Aucune logique métier.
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
try {
  const t = localStorage.getItem("theme");
  if (t && t !== "violet") document.documentElement.dataset.theme = t;
} catch { /* ignoré */ }

const ICONS = {
  play: ["solid", '<path d="M4.35 5.14v13.72a1 1 0 0 0 1.5.86l11.04-6.86a1 1 0 0 0 0-1.72L5.85 4.28A1 1 0 0 0 4.35 5.14z"/>'],
  pause: ["solid", '<rect x="6" y="4.5" width="4.2" height="15" rx="1.4"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.4"/>'],
  "skip-forward": ["solid", '<path d="M2.6 7.06v9.88a1 1 0 0 0 1.53.85L11 13.42v3.52a1 1 0 0 0 1.53.85l8.04-4.94a1 1 0 0 0 0-1.7L12.53 6.21A1 1 0 0 0 11 7.06v3.52L4.13 6.21A1 1 0 0 0 2.6 7.06z"/>'],
  "skip-back": ["solid", '<path d="M2.6 7.06v9.88a1 1 0 0 0 1.53.85L11 13.42v3.52a1 1 0 0 0 1.53.85l8.04-4.94a1 1 0 0 0 0-1.7L12.53 6.21A1 1 0 0 0 11 7.06v3.52L4.13 6.21A1 1 0 0 0 2.6 7.06z"/>'],
  x: ["line", '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'],
  maximize: ["line", '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 3v4a2 2 0 0 1-2 2H3"/>'],
};
function setIcon(el, name) {
  const [kind, body] = ICONS[name];
  el.dataset.icon = name;
  el.innerHTML = `<svg viewBox="0 0 24 24" class="ic ${kind}" aria-hidden="true">${body}</svg>`;
}
document.querySelectorAll("[data-icon]").forEach((el) => setIcon(el, el.dataset.icon));

const FALLBACK = "data:image/svg+xml," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c77dff"/><stop offset="1" stop-color="#6d28d9"/></linearGradient></defs><rect width="512" height="512" fill="url(#g)"/><path d="M200 150a14 14 0 0 1 11-13.7l120-26A14 14 0 0 1 348 124v186a52 52 0 1 1-28-46V157l-92 20v173a52 52 0 1 1-28-46z" fill="#fff" fill-opacity=".95" transform="translate(-6 18)"/></svg>');
// Pochette nette même en grande fenêtre : la version 1000 px.
const big = (url) => (url ? url.replace("250x250", "1000x1000").replace("500x500", "1000x1000") : null);

let playing = false;
let anchor = null; // dernière position reçue du lecteur, extrapolée localement pendant la lecture

// Contenu explicite (Réglages › Lecture de la fenêtre principale), suivi en direct.
const applyExplicit = () => { try { document.documentElement.classList.toggle("explicit", localStorage.getItem("explicit") === "1"); } catch { /* ignoré */ } };
applyExplicit();
window.addEventListener("storage", (e) => { if (e.key === "explicit") applyExplicit(); });

let shownId = null;
function setTrack(t) {
  // Autre titre : l'ancienne position n'est plus extrapolée (la barre attend celle du nouveau).
  if ((t ? t.id : null) !== shownId) { shownId = t ? t.id : null; anchor = null; paintLine(); }
  $("art").src = (t && big(t.cover_url)) || FALLBACK;
  // MP3 importé : la pochette choisie sur cet ordinateur, comme dans la fenêtre principale (si c'est toujours lui).
  localCover(t).then((own) => { if (own && shownId === t.id) $("art").src = own; });
  $("title").textContent = t ? t.title : tr("Rien en lecture");
  $("title").classList.toggle("xp-before", !!t && !!t.explicit);
  $("artist").textContent = t ? t.artist : "";
  $("hud").classList.toggle("off", !t);
  if (!t) { anchor = null; paintLine(); }
}
function setPlaying(p) {
  playing = p;
  setIcon($("toggle"), p ? "pause" : "play");
}
const setFill = (frac) => {
  const f = Math.min(1, Math.max(0, frac));
  $("fill").style.transform = `scaleX(${f})`;
  $("knob").style.left = `${f * 100}%`; // le rond suit la fin de la partie écoutée
};
function paintLine() {
  if (seeking) return; // la barre suit le pointeur
  const dur = anchor ? anchor.dur : 0;
  const pos = !anchor ? 0 : anchor.playing ? anchor.pos + (Date.now() - anchor.at) : anchor.pos;
  setFill(dur ? pos / dur : 0);
}
// Barre mise à jour seulement pendant la lecture, fenêtre visible et survolée (ailleurs, rien ne tourne).
let timer = 0;
const IS_MAC = document.documentElement.classList.contains("mac");
const hovering = () => document.body.matches(IS_MAC ? ".hover" : ":hover");
// Barre avancée d'un pixel à la fois (un pas toutes les 16 à 250 ms selon la durée du titre). Avant : à chaque image de
// l'écran, jusqu'à 240 fois par seconde sur un écran 240 Hz, pour une barre qui avance d'un pixel toutes les ~0,5 s.
function tick() {
  paintLine();
  const step = (anchor ? anchor.dur : 0) / Math.max($("seek").clientWidth, 1);
  timer = setTimeout(tick, Math.min(250, Math.max(16, step)));
}
function syncTimer() {
  const want = !!(anchor && anchor.playing) && !document.hidden && hovering();
  if (want && !timer) timer = setTimeout(tick, 0);
  else if (!want && timer) { clearTimeout(timer); timer = 0; }
}
document.addEventListener("visibilitychange", syncTimer);
// Mac : survol suivi à la main. Une fenêtre qui n'est pas au premier plan ne reçoit pas les mouvements de la souris :
// les commandes n'apparaissaient qu'après un clic. Rust relève donc la position du pointeur et prévient la page
// (« cover://hover ») ; les mouvements reçus par la page comptent aussi. Pointeur sur la pochette = commandes affichées.
function setHover(on) {
  if (document.body.classList.contains("hover") === on) return;
  document.body.classList.toggle("hover", on);
  if (on) paintLine();
  syncTimer();
}
if (IS_MAC) {
  listen("cover://hover", (e) => setHover(!!e.payload));
  document.addEventListener("pointermove", () => setHover(true));
  document.addEventListener("pointerdown", () => setHover(true));
  document.documentElement.addEventListener("pointerleave", () => { if (!seeking) setHover(false); });
  document.addEventListener("mouseleave", () => { if (!seeking) setHover(false); });
} else {
  document.body.addEventListener("pointerenter", () => { paintLine(); syncTimer(); });
  document.body.addEventListener("pointerleave", syncTimer);
}

// Barre de progression : cliquer ou glisser. Elle suit le pointeur à chaque image (la fenêtre principale aussi), le son
// saute au relâchement.
let seeking = null;
function previewSeek(e) {
  const r = $("seek").getBoundingClientRect();
  const frac = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  seeking.ms = Math.round(frac * anchor.dur);
  setFill(frac);
  if (!seeking.frame) seeking.frame = requestAnimationFrame(() => { seeking.frame = 0; invoke("seek_preview", { ms: seeking.ms }).catch(() => {}); });
}
$("seek").addEventListener("pointerdown", (e) => {
  if (!anchor || !anchor.dur || e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  $("seek").setPointerCapture(e.pointerId);
  seeking = { ms: 0, frame: 0 };
  document.body.classList.add("seeking");
  previewSeek(e);
});
$("seek").addEventListener("pointermove", (e) => { if (seeking) previewSeek(e); });
function endSeek(apply) {
  if (!seeking) return;
  const { ms, frame } = seeking;
  cancelAnimationFrame(frame);
  seeking = null;
  document.body.classList.remove("seeking");
  if (apply) {
    anchor = { ...anchor, pos: ms, at: Date.now() };
    invoke("seek", { ms }).catch(() => {});
  } else {
    invoke("seek_preview", { ms: null }).catch(() => {}); // geste annulé : la fenêtre principale revient à la vraie position
  }
  paintLine();
}
$("seek").addEventListener("pointerup", () => endSeek(true));
$("seek").addEventListener("pointercancel", () => endSeek(false));

$("prev").onclick = () => invoke("prev");
$("next").onclick = () => invoke("next");
$("toggle").onclick = () => { const will = !playing; setPlaying(will); invoke(will ? "resume" : "pause"); };
// Croix : la pochette se ferme et la fenêtre principale revient (l'app continue de jouer).
$("close").onclick = () => invoke("close_cover_window", { reopen: true });
$("expand").onclick = () => invoke("close_cover_window", { reopen: true });
// Coin en bas à droite : agrandir ou réduire, toujours en carré (le coin en haut à gauche reste en place).
// Taille demandée au plus une fois par image ; le côté suit le déplacement moyen du pointeur en diagonale.
let resize = null, wanted = null;
$("grip").addEventListener("pointerdown", (e) => {
  e.preventDefault();
  e.stopPropagation();
  $("grip").setPointerCapture(e.pointerId);
  resize = { x: e.screenX, y: e.screenY, side: Math.min(window.innerWidth, window.innerHeight) };
  document.body.classList.add("resizing");
});
$("grip").addEventListener("pointermove", (e) => {
  if (!resize) return;
  const first = wanted === null;
  wanted = resize.side + ((e.screenX - resize.x) + (e.screenY - resize.y)) / 2;
  if (first) requestAnimationFrame(() => { const s = wanted; wanted = null; if (s !== null) invoke("resize_cover", { size: s }).catch(() => {}); });
});
const endResize = () => { resize = null; document.body.classList.remove("resizing"); };
$("grip").addEventListener("pointerup", endResize);
$("grip").addEventListener("pointercancel", endResize);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") invoke("close_cover_window", { reopen: true });
  else if (e.key === " ") { e.preventDefault(); if (!e.repeat) $("toggle").click(); } // touche maintenue : une seule bascule
});

(async () => {
  setTrack(null);
  setPlaying(false);
  listen("player://track", (e) => setTrack(e.payload));
  // Pause : la position est figée là où elle en était (la barre ne recule pas jusqu'au dernier relevé).
  listen("player://stopped", () => { setPlaying(false); if (anchor) { if (anchor.playing) anchor.pos += Date.now() - anchor.at; anchor.at = Date.now(); anchor.playing = false; } syncTimer(); });
  listen("player://closed", () => { setTrack(null); setPlaying(false); });
  const ch = new Channel();
  ch.onmessage = (p) => {
    setPlaying(!!p.playing);
    anchor = { pos: p.position_ms, dur: p.duration_ms, playing: !!p.playing, at: Date.now() };
    if (seeking) return;
    if (hovering()) paintLine();
    syncTimer();
  };
  invoke("subscribe_progress", { onProgress: ch }).catch(() => {});
  try {
    const snap = await invoke("player_now"); // titre en cours seulement (pas toute la file)
    if (snap.current) setTrack(snap.current);
  } catch { /* ignoré */ }
  if (firstLoad()) invoke("cover_ready"); // la fenêtre n'apparaît qu'une fois prête (pas de flash)
})();
