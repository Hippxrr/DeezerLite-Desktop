// Rendu uniquement. Aucune logique métier : tout passe par les commandes Rust.
const tauri = window.__TAURI__;
const $ = (id) => document.getElementById(id);
translatePage();

// Départ de l'écran d'ouverture : l'app (ou la connexion) est déjà affichée dessous ; les lignes du logo filent vers la droite
// (voir style.css), puis l'écran est retiré. Une seule fois, même si plusieurs appels arrivent.
let splashLeaving = false;
function leaveSplash() {
  const s = $("splash");
  if (s.hidden || splashLeaving) return;
  splashLeaving = true;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  s.classList.add("p1");
  if (reduce) { setTimeout(() => { s.hidden = true; }, 320); return; }
  setTimeout(() => s.classList.add("p2"), 180);
  setTimeout(() => s.classList.add("p3"), 380);
  setTimeout(() => { s.hidden = true; }, 560);
}

if (!tauri) {
  $("login").hidden = true;
  $("splash").hidden = true;
  $("not-tauri").hidden = false;
} else {
  // Après l'évaluation complète du fichier (ICONS et h() doivent exister).
  queueMicrotask(() => {
    try { start(); }
    catch (e) {
      // Erreur fatale au démarrage : plutôt qu'un écran vide, on affiche la page de connexion avec le message.
      console.error(e);
      $("splash").hidden = true; $("app").hidden = true; $("login").hidden = false;
      $("login-msg").textContent = english(() => tr("Erreur au démarrage de l'interface. Ferme puis rouvre l'application."));
    }
  });
}

// Création DOM sûre (textContent uniquement, jamais innerHTML).
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el[k] = v;
    else if (k === "style") el.style.cssText = v; // CSSOM : autorisé par la CSP, contrairement à setAttribute("style")
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
}


// Icônes vectorielles (jeu de formes de type « Lucide », 24x24). Chaînes constantes : pas de données externes.
const ICONS = {
  play: ["solid", '<path d="M4.35 5.14v13.72a1 1 0 0 0 1.5.86l11.04-6.86a1 1 0 0 0 0-1.72L5.85 4.28A1 1 0 0 0 4.35 5.14z"/>'],
  pause: ["solid", '<rect x="6" y="4.5" width="4.2" height="15" rx="1.4"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.4"/>'],
  "skip-forward": ["solid", '<path d="M2.6 7.06v9.88a1 1 0 0 0 1.53.85L11 13.42v3.52a1 1 0 0 0 1.53.85l8.04-4.94a1 1 0 0 0 0-1.7L12.53 6.21A1 1 0 0 0 11 7.06v3.52L4.13 6.21A1 1 0 0 0 2.6 7.06z"/>'],
  "skip-back": ["solid", '<path d="M2.6 7.06v9.88a1 1 0 0 0 1.53.85L11 13.42v3.52a1 1 0 0 0 1.53.85l8.04-4.94a1 1 0 0 0 0-1.7L12.53 6.21A1 1 0 0 0 11 7.06v3.52L4.13 6.21A1 1 0 0 0 2.6 7.06z"/>'],
  // Comme sur iPhone : deux traits en S qui se croisent (animés quand on active ou coupe l'aléatoire, voir `toggleShuffle`).
  shuffle: ["line", '<defs><mask id="__ID__" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24"><rect width="24" height="24" fill="#fff"/><path d="M3 17C10.5 17 11.5 7 17.5 7" stroke="#000" stroke-width="5" fill="none"><animate attributeName="d" values="M3 17C10.5 17 11.5 7 17.5 7;M3 12C10.5 12 11.5 7 17.5 7;M3 17.6C10.5 17.6 11.5 7 17.5 7;M3 16.8C10.5 16.8 11.5 7 17.5 7;M3 17C10.5 17 11.5 7 17.5 7" dur=".66s" begin="indefinite" fill="freeze" calcMode="spline" keyTimes="0;.24;.6;.8;1" keySplines=".4 0 .6 1;.3 0 .4 1;.4 0 .6 1;.4 0 .6 1"/><animate attributeName="stroke-opacity" values="1;0;1;1;1" dur=".66s" begin="indefinite" fill="freeze" calcMode="spline" keyTimes="0;.24;.6;.8;1" keySplines=".4 0 .6 1;.3 0 .4 1;.4 0 .6 1;.4 0 .6 1"/></path></mask></defs><path mask="url(#__ID__)" d="M3 7C10.5 7 11.5 17 17.5 17"><animate attributeName="d" values="M3 7C10.5 7 11.5 17 17.5 17;M3 12C10.5 12 11.5 17 17.5 17;M3 6.4C10.5 6.4 11.5 17 17.5 17;M3 7.2C10.5 7.2 11.5 17 17.5 17;M3 7C10.5 7 11.5 17 17.5 17" dur=".66s" begin="indefinite" fill="freeze" calcMode="spline" keyTimes="0;.24;.6;.8;1" keySplines=".4 0 .6 1;.3 0 .4 1;.4 0 .6 1;.4 0 .6 1"/></path><path class="fh" d="M21.2 17 16.6 13.4v7.2z"/><path d="M3 17C10.5 17 11.5 7 17.5 7"><animate attributeName="d" values="M3 17C10.5 17 11.5 7 17.5 7;M3 12C10.5 12 11.5 7 17.5 7;M3 17.6C10.5 17.6 11.5 7 17.5 7;M3 16.8C10.5 16.8 11.5 7 17.5 7;M3 17C10.5 17 11.5 7 17.5 7" dur=".66s" begin="indefinite" fill="freeze" calcMode="spline" keyTimes="0;.24;.6;.8;1" keySplines=".4 0 .6 1;.3 0 .4 1;.4 0 .6 1;.4 0 .6 1"/></path><path class="fh" d="M21.2 7 16.6 3.4v7.2z"/>'],
  repeat: ["line", '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>'],
  "repeat-1": ["line", '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/><path d="M11 10h1v4"/>'],
  "back-15": ["line", '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><text class="f" x="12.2" y="15" font-size="7.5" font-weight="700" text-anchor="middle">15</text>'],
  "forward-30": ["line", '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><text class="f" x="11.8" y="15" font-size="7.5" font-weight="700" text-anchor="middle">30</text>'],
  // Barre latérale et réglages
  "list-music": ["line", '<path d="M21 15V6"/><circle cx="18.5" cy="15.5" r="2.5"/><path d="M12 12H3"/><path d="M16 6H3"/><path d="M12 18H3"/>'],
  disc: ["line", '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="2.5"/>'],
  chart: ["line", '<path d="M5 20v-7"/><path d="M12 20V4"/><path d="M19 20V10"/>'],
  gear: ["line", '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>'],
  power: ["line", '<path d="M12 2.5v9"/><path d="M18.4 6.6a9 9 0 1 1-12.8 0"/>'],
  "chevron-right": ["line", '<path d="m9 18 6-6-6-6"/>'],
  discord: ["solid", '<path d="M20.317 4.3698a19.7913 19.7913 0 0 0 -4.8851 -1.5152 .0741 .0741 0 0 0 -.0785 .0371c-.211 .3753 -.4447 .8648 -.6083 1.2495 -1.8447 -.2762 -3.68 -.2762 -5.4868 0 -.1636 -.3933 -.4058 -.8742 -.6177 -1.2495a.077 .077 0 0 0 -.0785 -.037 19.7363 19.7363 0 0 0 -4.8852 1.515 .0699 .0699 0 0 0 -.0321 .0277C.5334 9.0458 -.319 13.5799 .0992 18.0578a.0824 .0824 0 0 0 .0312 .0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777 .0777 0 0 0 .0842 -.0276c.4616 -.6304 .8731 -1.2952 1.226 -1.9942a.076 .076 0 0 0 -.0416 -.1057c-.6528 -.2476 -1.2743 -.5495 -1.8722 -.8923a.077 .077 0 0 1 -.0076 -.1277c.1258 -.0943 .2517 -.1923 .3718 -.2914a.0743 .0743 0 0 1 .0776 -.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739 .0739 0 0 1 .0785 .0095c.1202 .099 .246 .1981 .3728 .2924a.077 .077 0 0 1 -.0066 .1276 12.2986 12.2986 0 0 1 -1.873 .8914 .0766 .0766 0 0 0 -.0407 .1067c.3604 .698 .7719 1.3628 1.225 1.9932a.076 .076 0 0 0 .0842 .0286c1.961 -.6067 3.9495 -1.5219 6.0023 -3.0294a.077 .077 0 0 0 .0313 -.0552c.5004 -5.177 -.8382 -9.6739 -3.5485 -13.6604a.061 .061 0 0 0 -.0312 -.0286zM8.02 15.3312c-1.1825 0 -2.1569 -1.0857 -2.1569 -2.419 0 -1.3332 .9555 -2.4189 2.157 -2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332 -.9555 2.4189 -2.1569 2.4189zm7.9748 0c-1.1825 0 -2.1569 -1.0857 -2.1569 -2.419 0 -1.3332 .9554 -2.4189 2.1569 -2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332 -.946 2.4189 -2.1568 2.4189Z"/>'],
  "arrow-out": ["line", '<path d="M7 17 17 7M8.5 7H17v8.5"/>'],
  calendar: ["line", '<rect x="3" y="4.5" width="18" height="16.5" rx="3"/><path d="M3 10h18M8 2.5v4M16 2.5v4"/>'],
  panel: ["line", '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9.5 4v16"/>'],
  tiles: ["line", '<rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5"/>'],
  image: ["line", '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="1.8"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>'],
  sparkles: ["line", '<path d="m12 3 1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3z"/>'],
  headphones: ["line", '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>'],
  ban: ["line", '<circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/>'],
  refresh: ["line", '<path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/>'],
  trash: ["line", '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>'],
  folder: ["line", '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9L9.6 3.9A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>'],
  wave: ["line", '<path d="M2 10v4"/><path d="M6 6v12"/><path d="M10 3v18"/><path d="M14 8v8"/><path d="M18 5v14"/><path d="M22 10v4"/>'],
  fade: ["line", '<circle cx="9" cy="12" r="6.5"/><circle cx="15" cy="12" r="6.5"/>'],
  align: ["line", '<path d="M3 6h18"/><path d="M7 12h10"/><path d="M5 18h14"/>'],
  explicit: ["line", '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M14.5 8H10v8h4.5M10 12h3.8"/>'],
  heart: ["line", '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>'],
  "heart-fill": ["both", '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>'],
  "volume-2": ["line", '<path class="f" d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>'],
  "volume-1": ["line", '<path class="f" d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>'],
  "volume-x": ["line", '<path class="f" d="M11 5 6 9H2v6h4l5 4z"/><path d="m22 9-6 6"/><path d="m16 9 6 6"/>'],
  "chevron-down": ["line", '<path d="m6 9 6 6 6-6"/>'],
  "chevron-left": ["line", '<path d="m15 18-6-6 6-6"/>'],
  list: ["line", '<path d="M9 6h12"/><path d="M9 12h12"/><path d="M9 18h12"/><circle class="f" cx="4" cy="6" r="1.6"/><circle class="f" cx="4" cy="12" r="1.6"/><circle class="f" cx="4" cy="18" r="1.6"/>'],
  lyrics: ["line", '<path d="M14 14a2 2 0 0 0 2-2V8h-2"/><path d="M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z"/><path d="M8 14a2 2 0 0 0 2-2V8H8"/>'],
  "thumb-down": ["line", '<path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/>'],
  sliders: ["line", '<path d="M21 4h-7"/><path d="M10 4H3"/><path d="M21 12h-9"/><path d="M8 12H3"/><path d="M21 20h-5"/><path d="M12 20H3"/><path d="M14 2v4"/><path d="M8 10v4"/><path d="M16 18v4"/>'],
  minus: ["line", '<path d="M5 12h14"/>'],
  plus: ["line", '<path d="M5 12h14"/><path d="M12 5v14"/>'],
  mic: ["solid", '<rect x="8.5" y="2.5" width="7" height="12" rx="3.5"/><path d="M5.5 11a1 1 0 0 1 2 0 4.5 4.5 0 0 0 9 0 1 1 0 0 1 2 0 6.5 6.5 0 0 1-5.5 6.42V20h2.5a1 1 0 0 1 0 2h-7a1 1 0 0 1 0-2H11v-2.58A6.5 6.5 0 0 1 5.5 11z"/>'],
  music: ["solid", '<ellipse cx="8.3" cy="17.3" rx="3.7" ry="2.9" transform="rotate(-18 8.3 17.3)"/><rect x="10.4" y="3.2" width="2.1" height="14.4" rx="1"/><path d="M11.4 3.2c.3 2.1 1.6 3.4 3.2 4.4 1.6 1 3 2.1 3 4.6 0 .9-.2 1.7-.5 2.4 1.4-1.3 2.2-2.9 2.2-4.6 0-2.8-1.9-4.1-3.6-5.2-1.4-.9-2.3-1.7-2.5-3h-1.8z"/>'],
  more: ["solid", '<circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/>'],
  search: ["line", '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>'],
  "chevron-up": ["line", '<path d="m18 15-6-6-6 6"/>'],
  x: ["line", '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'],
  share: ["line", '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="m16 6-4-4-4 4"/><path d="M12 2v13"/>'],
  lock: ["line", '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'],
  globe: ["line", '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>'],
  pip: ["line", '<path d="M21 9V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4"/><rect x="12" y="13" width="10" height="7" rx="2"/>'],
  globe: ["line", '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.6 2.5 4 5.6 4 9s-1.4 6.5-4 9c-2.6-2.5-4-5.6-4-9s1.4-6.5 4-9z"/>'],
  wand: ["line", '<path d="m21.6 3.6-1.3-1.2a1.2 1.2 0 0 0-1.7 0L2.4 18.6a1.2 1.2 0 0 0 0 1.7l1.3 1.3a1.2 1.2 0 0 0 1.7 0L21.6 5.4a1.2 1.2 0 0 0 0-1.8"/><path d="m14 7 3 3"/><path d="M5 6v4"/><path d="M19 14v4"/><path d="M10 2v2"/><path d="M7 8H3"/><path d="M21 16h-4"/><path d="M11 3H9"/>'],
  cpu: ["line", '<rect x="5" y="5" width="14" height="14" rx="2.5"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>'],
  "check-circle": ["line", '<circle cx="12" cy="12" r="9"/><path d="m8.2 12.3 2.6 2.6 5-5.4"/>'],
  "minus-circle": ["line", '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>'],
  "play-next": ["line", '<path d="M3 6h18"/><path d="M12 12h9"/><path d="M12 18h9"/><path class="f" d="m3 10.5 5.5 4-5.5 4z"/>'],
  "list-plus": ["line", '<path d="M3 6h18"/><path d="M3 12h11"/><path d="M3 18h8"/><path d="M18 13v7"/><path d="M14.5 16.5h7"/>'],
  arrows: ["line", '<path d="M7 20V5"/><path d="m3.5 8.5 3.5-3.5 3.5 3.5"/><path d="M17 4v15"/><path d="m20.5 15.5-3.5 3.5-3.5-3.5"/>'],
  // Menus du clic droit : les mêmes dessins que sur iPhone.
  pin: ["line", '<path d="M12 17v5"/><path d="M9 3h6"/><path d="M10 3v7l-3.5 3.5V17h11v-3.5L14 10V3"/>'],
  "pin-off": ["line", '<path d="M12 17v5"/><path d="M9 3h6"/><path d="M10 3v7l-3.5 3.5V17h11v-3.5L14 10V3"/><path d="M3 21 21 3"/>'],
  undo: ["line", '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'],
  upload: ["line", '<path d="M12 21v-9"/><path d="m8.5 15.5 3.5-3.5 3.5 3.5"/><path d="M6.5 18H6a4.5 4.5 0 0 1-.6-9 7 7 0 0 1 13.4 1.2A4 4 0 0 1 18 18h-.5"/>'],
  "eye-off": ["line", '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M3 21 21 3"/>'],
  "play-from": ["line", '<path d="M12 6h9"/><path d="M12 12h9"/><path d="M3 18h18"/><path class="f" d="m3 5.5 5.5 4-5.5 4z"/>'],
  link: ["line", '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'],
  "heart-off": ["line", '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/><path d="M3 21 21 3"/>'],
  users: ["line", '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0"/><path d="M16 4.2a4 4 0 0 1 0 7.6"/><path d="M19 14.8a7 7 0 0 1 3 6.2"/>'],
  singer: ["line", '<path d="m11 7.6-6 8.2a1 1 0 0 0 .1 1.3l.8.8a1 1 0 0 0 1.3.1L15.1 12"/><path d="M16.5 21.2C15.5 20.5 14.4 20 13 20c-2 0-3.9 2.4-6 2s-2.8-3.4-1.5-4.5"/><circle cx="16" cy="7" r="5"/>'],
  pencil: ["line", '<path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z"/><path d="m15 5 4 4"/>'],
  "log-out": ["line", '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>'],
  clock: ["line", '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'],
  grip: ["solid", '<circle cx="9" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="15" cy="18" r="1.4"/>'],
  infinity: ["line", '<path d="M6 16c5 0 7-8 12-8a4 4 0 0 1 0 8c-5 0-7-8-12-8a4 4 0 1 0 0 8"/>'],
  // Catégories des réglages
  palette: ["line", '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.9 1.8-1.9 0-.5-.2-.9-.5-1.3-.3-.3-.5-.8-.5-1.3 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4c0-4.3-4-7.7-9-7.7z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10.5" cy="7" r="1.2"/><circle cx="15" cy="7.5" r="1.2"/>'],
  house: ["line", '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9v11h14V9"/><path d="M10 20v-6h4v6"/>'],
  library: ["line", '<rect x="3" y="9" width="18" height="12" rx="2.5"/><path d="M5.5 5.5h13"/><path d="M8 2.5h8"/>'],
  user: ["line", '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'],
  info: ["line", '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.5v.01"/>'],
  expand: ["line", '<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/>'],
  shrink: ["line", '<path d="M4 14h6v6"/><path d="M20 10h-6V4"/><path d="M14 10l7-7"/><path d="M3 21l7-7"/>'],
};
let iconSeq = 0;
// Modèle de chaque icône préparé une fois, puis copié. Avant, chaque icône était refaite à partir de son texte : 9 000
// analyses pour une playlist de 3 000 titres, environ la moitié du temps de construction de la liste.
const iconTemplates = new Map();
function setIcon(el, name) {
  const [kind, raw] = ICONS[name];
  if (el.dataset.icon === name && el.firstElementChild) return; // déjà affichée : rien à redessiner
  el.dataset.icon = name;
  if (raw.includes("__ID__")) { // identifiant propre à chaque icône (masque) : pas de modèle commun
    el.innerHTML = `<svg viewBox="0 0 24 24" class="ic ${kind}" aria-hidden="true">${raw.replaceAll("__ID__", `ic${++iconSeq}`)}</svg>`;
    return;
  }
  let tpl = iconTemplates.get(name);
  if (!tpl) {
    const t = document.createElement("template");
    t.innerHTML = `<svg viewBox="0 0 24 24" class="ic ${kind}" aria-hidden="true">${raw}</svg>`;
    tpl = t.content.firstElementChild;
    iconTemplates.set(name, tpl);
  }
  el.replaceChildren(tpl.cloneNode(true));
}
function iconEl(name, cls = "big-ic") {
  const e = h("span", { class: cls });
  setIcon(e, name);
  return e;
}

// Pochette de remplacement pour tout ce qui n'a pas d'image : une note grise, presque transparente pour suivre chaque thème.
// Avant, une feuille violette en dégradé, quel que soit le thème.
const FALLBACK_COVER = "data:image/svg+xml," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#fff" fill-opacity=".08"/><path d="M200 150a14 14 0 0 1 11-13.7l120-26A14 14 0 0 1 348 124v186a52 52 0 1 1-28-46V157l-92 20v173a52 52 0 1 1-28-46z" fill="#fff" fill-opacity=".4" transform="translate(-6 18)"/></svg>');

function start() {
  const { invoke, Channel } = tauri.core;
  const { listen } = tauri.event;
  const IS_MAC = document.documentElement.classList.contains("mac"); // posée par platform.js

  // Windows : casque Bluetooth passé en mode mains libres (qualité téléphone), souvent parce qu'une app utilise son micro : bandeau en
  // haut de l'app tant que ça dure, avec l'app en cause si Windows la connaît. Vérifié toutes les 4 s, fenêtre visible
  // seulement. Masqué à la main : jusqu'au prochain changement (autre sortie, autre app, ou problème réglé puis revenu).
  const hfBar = h("div", { class: "hf-banner", role: "status", hidden: true });
  document.body.append(hfBar);
  let hfShown = "", hfDismissed = "";
  let minimized = false; // fenêtre réduite, ou cachée par sa croix (dite par Rust : WebView2 la croit toujours visible)
  async function checkHandsFree() {
    if (document.hidden || minimized) return;
    let hf = null;
    try { hf = await invoke("hands_free"); } catch { return; }
    const key = hf ? `${hf.device}|${hf.mic_apps.join(",")}` : "";
    if (key === hfShown) return;
    hfShown = key;
    if (!hf) hfDismissed = "";
    if (!hf || key === hfDismissed) { hfBar.hidden = true; return; }
    const who = hf.mic_apps.length
      ? tr("{0} utilise son micro. Ferme cette app ou coupe son micro", hf.mic_apps.join(", "))
      : tr("une app utilise sans doute son micro. Ferme-la ou coupe son micro");
    hfBar.replaceChildren(
      h("span", {}, tr("« {0} » est en mode mains libres (qualité téléphone) : {1}, ou choisis la sortie « Écouteurs » dans Réglages › Son.", hf.device, who)),
      h("button", { class: "hf-close", "aria-label": tr("Masquer"), onclick: () => { hfDismissed = key; hfBar.hidden = true; } }, "✕"));
    hfBar.hidden = false;
  }
  if (!IS_MAC) {
    setInterval(checkHandsFree, 4000);
    document.addEventListener("visibilitychange", checkHandsFree);
    checkHandsFree();
  }

  document.querySelectorAll("[data-icon]").forEach((el) => setIcon(el, el.dataset.icon));
  // Raccourcis du navigateur (WebView2) bloqués : F5 ou Ctrl+R rechargeaient toute l'interface (fenêtre d'import perdue,
  // envoi en cours jamais affiché), Ctrl+P ouvrait l'impression, Ctrl+F la recherche du navigateur. Les raccourcis de
  // l'app passent toujours (seule l'action du navigateur est empêchée).
  if (!IS_MAC) window.addEventListener("keydown", (e) => {
    const k = e.key.toLowerCase();
    if (e.key === "F5" || (e.ctrlKey && !e.altKey && (k === "r" || k === "p" || k === "f"))) e.preventDefault();
  }, { capture: true });
  let anchor = null;          // dernière mesure de lecture envoyée par Rust
  let current = null;         // piste en cours
  const liked = new Set();    // ids des titres aimés
  const stack = [];           // historique de navigation
  const QUALITIES = [
    { id: "flac", short: "FLAC", name: "FLAC", desc: tr("Sans perte, jusqu'à 1411 kbps"), needs: "lossless" },
    { id: "mp3_320", short: "320", name: "MP3 320", desc: tr("Haute qualité, 320 kbps"), needs: "hq" },
    { id: "mp3_128", short: "128", name: "MP3 128", desc: tr("Standard, 128 kbps (économise la bande passante)"), needs: null },
  ];
  let rights = { lossless: false, hq: false };
  let quality = "mp3_128";
  const allowed = (q) => !q.needs || rights[q.needs];
  const bestAllowed = () => QUALITIES.find(allowed).id;
  let renderToken = 0;        // invalide les rendus asynchrones périmés

  const fmt = (ms) => {
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };
  // Date de sortie (album), nombre de titres et durée totale d'une page (playlist, album, titres aimés…), comme sur iPhone.
  const tracksSummary = (tracks, date) => {
    const s = tracks.reduce((a, t) => a + (t.duration_s || 0), 0);
    const hours = Math.floor(s / 3600), mins = Math.floor((s % 3600) / 60);
    const length = hours ? `${hours} h ${String(mins).padStart(2, "0")} min` : `${Math.max(mins, s > 0 ? 1 : 0)} min`;
    return `${date ? `${fmtDate(date)} · ` : ""}${tracks.length > 1 ? tr("{0} titres", tracks.length) : tr("1 titre")} · ${length}`;
  };
  const big = (url) => (url ? url.replace("250x250", "1000x1000").replace("500x500", "1000x1000") : null);
  // Messages d'erreur lisibles : les erreurs brutes du moteur (« http: error sending request… ») deviennent des phrases claires.
  // Formulations précises de reqwest, hyper et rustls. Pas de « connect » ou « réseau » seuls : ils attrapaient « déconnecté ».
  const ERROR_CAUSES = [
    [["timed out", "deadline has elapsed"], "Connexion trop faible : Deezer n'a pas répondu à temps."],
    [["dns error", "failed to lookup address", "network is unreachable", "network is down", "deezer injoignable"], "Pas de connexion internet, ou Deezer est injoignable."],
    [["certificate", "tls handshake", "handshake failure"], "Connexion sécurisée impossible (portail Wi-Fi, VPN ou date de l'ordinateur ?)."],
    [["connection refused", "host is unreachable", "no route to host"], "Deezer est injoignable sur ce réseau (VPN, Wi-Fi qui bloque ?)."],
    [["connection reset", "connection closed", "connection aborted", "broken pipe", "reset by peer", "unexpected eof", "connection was not connected", "incompletemessage"], "Connexion coupée pendant l'échange avec Deezer. Réessaie."],
    [["error decoding response body"], "Réponse illisible de Deezer (portail Wi-Fi à valider, maintenance ?)."],
    [["error sending request", "error trying to connect", "request or response body error"], "Impossible de joindre Deezer. Vérifie ta connexion internet puis réessaie."],
    [["flux interrompu avant la fin"], "Lecture arrêtée : la connexion a coupé avant la fin du titre."],
    [["os error 28", "os error 112"], "Le disque de l'ordinateur est plein."],
    [["data_error"], "Introuvable chez Deezer (contenu retiré ?)."],
    [["valid_token_required", "need_user_auth", "invalid csrf", "invalid api token"], "Session Deezer à renouveler. Réessaie ; si ça continue, reconnecte-toi."],
  ];
  const ERROR_KINDS = { "erreur gateway: ": "Erreur de Deezer :", "json: ": "Réponse inattendue de Deezer :", "décodage: ": "Fichier audio abîmé ou illisible :",
    "périphérique audio: ": "Sortie audio indisponible :", "http: ": "Erreur de réseau :" };
  function friendly(e) {
    const raw = String((e && e.message) || e || "").trim();
    const m = raw.toLowerCase();
    // Un message par cause, comme sur iPhone : avant, tout problème de réseau donnait le même, et la vraie raison restait inconnue.
    // « HTTP status server error (503 Service Unavailable) » : le numéro est gardé.
    const status = /http status [a-z ]*error \((\d{3})/.exec(m)?.[1];
    if (status === "429" || m.includes("quota")) return tr("Trop de demandes à Deezer d'un coup. Réessaie dans un instant.");
    if (status?.[0] === "5") return tr("Deezer est en panne pour le moment : HTTP {0}", status);
    if (status === "404" || status === "410") return tr("Fichier ou page introuvable sur le serveur : HTTP {0}", status);
    if (status) return tr("Le serveur a refusé la demande : HTTP {0}", status);
    const cause = ERROR_CAUSES.find(([keys]) => keys.some((k) => m.includes(k)));
    if (cause) return tr(cause[1]);
    if (m.includes("arl invalide")) return tr("Ton identifiant de connexion est invalide ou a expiré. Reconnecte-toi.");
    if (m.includes("session expirée")) return tr("Ta session a expiré. Reconnecte-toi.");
    if (m.includes("keyring")) return tr("Impossible d'accéder au {0} pour enregistrer ta connexion.", IS_MAC ? tr("trousseau du Mac") : tr("Gestionnaire d'identifiants Windows"));
    if (m.includes("a refusé ce titre")) return tr("Deezer refuse ce titre pour le moment (droits, pays ou licence). Réessaie dans un instant. Détail : {0}", raw.split("refusé ce titre :").pop().trim());
    if (m.includes("licence de lecture")) return tr("Ta licence de lecture Deezer a expiré. Réessaie, ou reconnecte-toi si ça continue.");
    if (m.includes("aucune source média")) return tr("Ce titre n'est pas disponible à l'écoute pour le moment (droits, région ou licence Deezer). Réessaie dans un instant.");
    if (m.includes("gateway sans")) return tr("Deezer a répondu de façon inattendue. Réessaie dans un instant.");
    // Cause inconnue : le détail reste, précédé de ce qui a échoué, sans l'adresse (elle peut porter un jeton de session).
    const kind = Object.entries(ERROR_KINDS).find(([k]) => m.startsWith(k));
    if (kind) return `${tr(kind[1])} ${trText(raw.slice(kind[0].length).replace(/ for url \([^)]*\)?/g, ""))}`;
    if (m.includes("connexion annulée")) return tr("Connexion annulée.");
    if (m.includes("délai de connexion")) return tr("Le délai de connexion est dépassé. Réessaie.");
    return raw ? trText(raw) : tr("Une erreur est survenue.");
  }
  const logErr = (e) => { try { invoke("log_error", { msg: String((e && e.message) || e || "") }).catch(() => {}); } catch { /* ignoré */ } };
  const err = (e) => { logErr(e); toast(friendly(e)); };
  // Dernier filet de sécurité : une erreur inattendue ne doit jamais rester silencieuse ni bloquer l'interface.
  let lastGlobalErr = 0;
  const onGlobal = (e) => {
    console.error(e);
    logErr(e);
    if (Date.now() - lastGlobalErr < 5000) return;
    lastGlobalErr = Date.now();
    toast(tr("Une erreur inattendue est survenue. Si ça se reproduit, ferme puis rouvre l'application."));
  };
  window.addEventListener("error", onGlobal);
  window.addEventListener("unhandledrejection", (ev) => { ev.preventDefault(); onGlobal(ev.reason); });

  let toastTimer;
  // Grand lecteur ouvert : le message s'affiche dedans. Avant, il restait caché derrière.
  const placeToast = () => ($("full").hidden ? $("floats") : $("full")).prepend($("toast"));
  function toast(msg) {
    const t = $("toast");
    placeToast();
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 7000);
  }

  // ------------------------------------------------------------ thème / session
  function applyTheme(css) {
    $("user-theme").textContent = css;
    const layout = getComputedStyle(document.documentElement).getPropertyValue("--layout").replace(/"/g, "").trim();
    document.documentElement.dataset.layout = layout || "normal";
  }

  // Faute dans theme.toml : l'app s'ouvre sans lui et le dit une fois affichée. Avant, elle restait sur l'écran de démarrage.
  let themeError = null;
  const badTheme = (e) => { logErr(e); toast(tr("Thème illisible : {0}", (e && e.message) || e)); };

  // Profils vus sur le compte connecté, gardés pour reconnaître un autre compte (session expirée, app relancée, puis connexion
  // avec un autre) : rien de l'ancien ne reste. Avant, le nouveau voyait ses épinglés, ses recherches et sa dernière écoute.
  function noteAccount(ids) {
    let known = [];
    try { known = JSON.parse(localStorage.getItem("account_ids") || "[]"); } catch { /* illisible : comme la première fois */ }
    if (known.length && !ids.some((id) => known.includes(id))) {
      known = [];
      pendingRestore = null;
      forgetLastSession();
      forgetAccountLocalData();
    }
    try { localStorage.setItem("account_ids", JSON.stringify([...new Set([...known, ...ids])])); } catch { /* ignoré */ }
  }

  // Qualités permises par l'abonnement, puis celle choisie (ou la meilleure permise).
  function applyRights(info) {
    rights = { lossless: !!info.lossless, hq: !!info.hq };
    let saved = null;
    try { saved = localStorage.getItem("quality"); } catch { /* stockage indisponible */ }
    const q = QUALITIES.find((x) => x.id === saved);
    setQuality(q && allowed(q) ? q.id : bestAllowed(), false);
  }
  // Session relue, app déjà affichée. Avant, un nouvel abonnement n'était pris en compte qu'au lancement suivant.
  function refreshSession(info) {
    // Profil retiré du compte : Deezer a ouvert le titulaire. Les positions d'épisodes affichées deviennent les siennes.
    const other = sessionInfo?.user_id !== info.user_id;
    if (other) saveEpisodeProgress();
    sessionInfo = info; sessionCheck = "";
    if (other) { loadEpisodeProgress(); syncEpisodes(); }
    if (rights.lossless !== !!info.lossless || rights.hq !== !!info.hq) applyRights(info);
  }

  function showApp(info) {
    noteAccount([info.user_id]);
    // Autre compte qu'avant (session expirée, puis nouvelle connexion) : rien de l'ancien compte ne reste.
    if (sessionInfo && sessionInfo.user_id !== info.user_id) {
      profileGen++; liked.clear(); clearDisliked(); forgetPlaylists(true); recoSections = null; recentCache = null; profiles = []; profilesKnown = false;
      favorites.album = favorites.artist = null; // avant, les cœurs des albums et artistes de l'ancien compte restaient
    }
    sessionInfo = info; sessionCheck = "";
    loadEpisodeProgress();
    leaveSplash();
    $("login").hidden = true;
    $("app").hidden = false;
    if (themeError) { badTheme(themeError); themeError = null; }
    paintSide(); paintUser();
    loadLiked();
    myPlaylists().catch(() => {}); // préchargées : « Ajouter à une playlist » s'ouvre sans attendre (raté : redemandées à l'ouverture)
    loadProfiles();
    applyRights(info);
    syncModes();
    invoke("set_podcasts", { on: podcastsOn }).catch(() => {}); // option éteinte : aucun podcast demandé à Deezer
    syncEpisodes();
    tellRecent();
    applyCrossfade(crossfade, false);
    applyBoost(boostDb, false);
    applyEq(false);
    applyDevice(outDevice, false);
    // Fenêtre recréée depuis l'icône de la zone de notification : on retrouve le titre en cours et la file.
    applyVolumeMode(volumeMode === "system", false).then(() => invoke("player_snapshot")).then((snap) => {
      queueTracks = snap.queue; queueIndex = snap.index;
      flowOn = !!snap.flow; // fenêtre recréée pendant un Flow
      paintFlow();
      askedFlowStyles();
      if (snap.current) {
        setTrack(snap.current);
        saveWholeQueueSoon(); // a pu changer sans cette fenêtre
        // Avant, oubliée : la file enregistrée ensuite n'avait plus d'origine, et Flow s'arrêtait après une relance.
        invoke("play_from").then((f) => { queueFrom = f ?? null; }).catch(() => {});
        try { queueName = JSON.parse(localStorage.getItem("last_queue"))?.name ?? null; } catch { /* ignoré */ }
      } else restoreLastSession(); // app relancée : la dernière écoute revient, en pause
      // Volume : celui du lecteur (50 % à chaque démarrage complet, puis le dernier choix tant que l'app reste lancée) ou celui du système en mode « lié ».
      paintVolume(Math.round(snap.volume * 100));
    }).catch(() => {});
    stack.length = 0;
    // Réouverture depuis l'icône : on revient là où on était (vue, onglet, recherche, défilement).
    // Toutes les vues de `go` : avant, sans les podcasts ni les Réglages, une seule d'elles ramenait à l'accueil.
    const nav = restoreNav; restoreNav = null;
    const valid = nav && Array.isArray(nav.stack) && nav.stack.length && nav.stack.every((e) => ["home", "search", "library", "collection", "page", "podcasts", "podcast", "settings"].includes(e.view));
    if (valid) {
      stack.push(...nav.stack);
      pendingScroll = Number(nav.scroll) || 0;
      const top = stack[stack.length - 1];
      go(top.view, top.params, false);
    } else {
      startPage === "search" ? go("search") : startPage === "library" ? go("library", { tab: "playlists" }) : go("home");
    }
  }

  // ---- Profils d'un compte Deezer Famille : « Qui écoute ? » à la première connexion, puis Réglages > Session.
  // Le profil choisi est gardé sur cet appareil et rouvert à chaque lancement (le cœur l'ouvre dès la connexion).
  let profiles = [], profilesKnown = false;
  // Change à chaque changement de profil : une réponse demandée pour le profil d'avant est ignorée à son arrivée.
  let profileGen = 0;
  // Liste complète des titres aimés reçue (lancement, page « Titres aimés ») : elle remplace celle d'ici, pour qu'un titre
  // retiré ailleurs (iPhone, site) perde aussi son cœur. Avant, les titres n'étaient qu'ajoutés : un retrait fait ailleurs
  // ne se voyait jamais. Un « j'aime » fait ici pendant la demande : la liste reçue peut être dépassée, on ne fait qu'ajouter.
  let likeEdits = 0;
  // Numéro de modification (`likeEdits`) du dernier j'aime ou retrait fait ici, par titre : compté au clic et à la
  // réponse de Deezer (le cœur de Deezer met sa liste à jour seulement après).
  const editedAt = new Map();
  const noteLikeEdit = (id) => { likeEdits++; editedAt.set(id, likeEdits); };
  function applyLoved(tracks, editsAtStart) {
    // Titres changés ici pendant la demande : la liste reçue peut être dépassée, leur état d'ici est gardé.
    const keep = [...editedAt].filter(([, n]) => n > editsAtStart).map(([id]) => [id, liked.has(id)]);
    liked.clear();
    tracks.forEach((t) => liked.add(t.id));
    for (const [id, on] of keep) on ? liked.add(id) : liked.delete(id);
    refreshHearts();
  }
  function loadLiked() {
    const gen = profileGen, edits = likeEdits;
    // D'abord les numéros seulement (requête légère) : les cœurs s'allument tout de suite. Avant, les fiches complètes de
    // tous les titres aimés (30 requêtes pour 3 000 titres) passaient avant l'accueil, pour n'en utiliser que les numéros.
    invoke("loved_ids").then((ids) => { if (gen === profileGen && ids.length) applyLoved(ids.map((id) => ({ id })), edits); }).catch(() => {});
    // Puis la liste complète, une fois l'accueil affiché : la page Titres aimés s'ouvre ensuite sans attendre (le cœur la
    // garde 5 min), et elle corrige les cœurs si les numéros n'ont pas pu être lus.
    setTimeout(() => {
      if (gen !== profileGen) return;
      const later = likeEdits;
      invoke("loved_tracks").then((t) => { if (gen === profileGen) applyLoved(t, later); }).catch(err);
    }, 4000);
  }
  const savedProfileId = () => { try { return Number(localStorage.getItem("profile_id")) || null; } catch { return null; } };
  // ---- Dernière copie de l'accueil et des playlists : l'app s'affiche dessus au lancement, sans attendre Deezer (comme sur
  // iPhone). Rangée avec son compte et son profil, réécrite après chaque chargement, effacée à la déconnexion.
  const COPY_KEY = "startup_copy";
  let copyTimer = 0;
  function saveStartupCopy() {
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      if (!sessionInfo || !recoSections) return;
      const copy = { user: sessionInfo.user_id, profile: savedProfileId(), info: sessionInfo, home: recoSections, playlists: playlistsCache };
      try { localStorage.setItem(COPY_KEY, JSON.stringify(copy)); } catch { /* stockage plein : pas de copie, démarrage comme avant */ }
    }, 1000);
  }
  function readStartupCopy() {
    try {
      const c = JSON.parse(localStorage.getItem(COPY_KEY) ?? "null");
      return c && c.info && Array.isArray(c.home) && c.profile === savedProfileId() ? c : null;
    } catch { return null; }
  }
  const clearStartupCopy = () => { try { localStorage.removeItem(COPY_KEY); } catch { /* ignoré */ } };
  const saveProfileId = (id) => { try { if (id) localStorage.setItem("profile_id", String(id)); else localStorage.removeItem("profile_id"); } catch { /* ignoré */ } };
  const currentProfile = () => profiles.find((p) => p.current) ?? null;
  async function loadProfiles() {
    try { profiles = await invoke("profiles"); } catch { return; } // hors ligne : rien à proposer
    profilesKnown = true;
    paintUser();
    noteAccount(profiles.map((p) => p.id));
    // Réglages ouverts : la rubrique Session montre aussitôt le profil.
    const top = stack[stack.length - 1];
    if (top && top.view === "settings" && document.getElementById("settings")) go("settings", top.params, false);
    // Choix laissé par un autre compte (connexion après expiration…) : oublié sans message, et plus redemandé à Deezer.
    // Un choix présent dans la liste reste (liste incomplète vue d'un profil enfant : il y est toujours).
    const kept = savedProfileId();
    if (kept && !profiles.some((p) => p.id === kept)) { saveProfileId(null); invoke("set_profile", { id: null }).catch(() => {}); }
    if (profiles.length < 2) return;
    const saved = savedProfileId();
    if (!saved) { openProfilePicker(true); return; }
    // Profil choisi devenu inaccessible (retiré du compte…) : le titulaire est ouvert, on redemande.
    if (currentProfile()?.id !== saved) {
      saveProfileId(null);
      toast(tr("Ton profil n'est plus accessible : {0} est ouvert.", currentProfile()?.name ?? tr("le profil principal")));
      openProfilePicker(true);
    }
  }
  async function switchProfile(p) {
    if (p.current) { saveProfileId(p.id); return true; }
    try {
      if (isEpisode(current)) noteEpisode(current, episodePos(current), true); // l'épisode en cours reste à l'ancien profil
      sessionInfo = await invoke("switch_profile", { id: p.id });
      noteAccount(profiles.map((q) => q.id)); // un profil créé depuis le lancement en fait partie
      profileGen++;
      loadEpisodeProgress();
      saveProfileId(p.id);
      syncEpisodes();
      profiles = await invoke("profiles").catch(() => profiles);
      paintUser();
      // Tout ce qui venait du profil d'avant est rechargé : titres aimés, playlists, recommandations, vue affichée.
      liked.clear(); clearDisliked();
      loadLiked();
      forgetPlaylists(true); paintSide(); myPlaylists().catch(() => {});
      recoSections = null;
      recentCache = null;
      favorites.album = favorites.artist = null; // albums et artistes favoris : ceux du nouveau profil
      const top = stack[stack.length - 1];
      // « Mon mois » : le nouveau profil n'a peut-être pas de récap pour le mois affiché ; on repart du dernier.
      if (top && top.view === "library" && top.params?.tab === "month") top.params = { tab: "month" };
      if (top) go(top.view, top.params, false);
      toast(tr("Profil : {0}", p.name));
      return true;
    } catch (e) { err(e); return false; }
  }
  // Photo du profil, ou son initiale sur la couleur du thème.
  function profileAvatar(p, cls = "pf-avatar") {
    return p.picture_url ? h("img", { class: cls, src: p.picture_url, alt: "" }) : h("span", { class: `${cls} pf-initial` }, (p.name || "?").slice(0, 1).toUpperCase());
  }
  // Fenêtre « Qui écoute ? ». `first` : à la connexion ; fermée sans choisir, le profil ouvert est gardé.
  function openProfilePicker(first = false) {
    // Ouverture automatique (connexion), éventuellement retardée : seulement si elle a encore un sens (app affichée,
    // compte Famille, aucun choix fait entre-temps). Sinon, après une déconnexion, elle s'ouvrait sur l'écran de connexion.
    if (first && ($("app").hidden || profiles.length < 2 || savedProfileId())) return;
    // Une autre fenêtre est ouverte (confirmation…) : on attend qu'elle se ferme, sans l'interrompre.
    if (document.getElementById("modal")) { if (first) setTimeout(() => openProfilePicker(true), 600); return; }
    let busy = false;
    let release = () => {};
    const close = () => { overlay.remove(); release(); if (first && !savedProfileId() && currentProfile()) saveProfileId(currentProfile().id); };
    const grid = h("div", { class: "pf-grid" }, profiles.map((p) => h("button", { class: "pf-item" + (p.current ? " current" : ""),
      onclick: async () => {
        if (busy) return;
        busy = true; overlay.classList.add("busy");
        const ok = await switchProfile(p);
        busy = false; overlay.classList.remove("busy");
        if (ok) close();
      } },
      profileAvatar(p), h("span", { class: "pf-name" }, p.name),
      h("span", { class: "pf-tag" }, p.current ? tr("Profil ouvert") : p.kid ? tr("Enfant") : p.main ? tr("Titulaire") : ""))));
    const overlay = h("div", { id: "modal", onclick: (e) => { if (outside(e)) close(); } },
      h("div", { class: "modal-box pf-box", role: "dialog", "aria-label": tr("Qui écoute ?") },
        h("h3", {}, tr("Qui écoute ?")), grid,
        h("div", { class: "modal-actions" }, h("button", { type: "button", class: "btn glass", onclick: close }, first ? tr("Plus tard") : tr("Fermer")))));
    overlay.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } });
    document.body.append(overlay);
    release = trapFocus(overlay);
    overlay.querySelector(".pf-item.current, .pf-item")?.focus();
  }

  async function setQuality(id, persist = true) {
    quality = id;
    if (persist) { try { localStorage.setItem("quality", id); } catch { /* ignoré */ } }
    try { await invoke("set_quality", { quality: id }); } catch (e) { err(e); }
  }

  // `msg` : une fonction, pour que son texte soit fait en anglais (voir `english`).
  function showLogin(msg = () => "") {
    leaveSplash();
    $("app").hidden = true;
    $("login").hidden = false;
    $("login-msg").textContent = english(msg);
  }

  // ------------------------------------------------------------ composants

  // Taille des cartes en grille (accueil et Bibliothèque), réglable de 80 à 260 px ; 190 px par défaut.
  const CARD_MIN = 80, CARD_MAX = 260, CARD_DEFAULT = 190;
  let cardSize = CARD_DEFAULT;
  try { const v = Number(localStorage.getItem("card_size")); if (v >= CARD_MIN && v <= CARD_MAX) cardSize = Math.round(v); } catch { /* ignoré */ }
  const applyCardSize = (px) => document.documentElement.style.setProperty("--card-size", `${px}px`);
  applyCardSize(cardSize);

  // Disposition des cartes : « cards » (grille) ou « list » (une par ligne). Accueil : « tiles » par défaut (petites
  // tuiles : les recommandations se voient sans défiler), « grid » (grandes pochettes) ou « list ».
  const store = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignoré */ } };
  const layoutOf = (where) => {
    let v = null;
    try { v = localStorage.getItem(`layout_${where}`); } catch { /* ignoré */ }
    return v === "list" ? "list" : where !== "home" ? "cards" : v === "grid" ? "grid" : "tiles";
  };
  function setLayout(where, v) {
    try { localStorage.setItem(`layout_${where}`, v); } catch { /* ignoré */ }
    refreshCardViews();
  }
  // Réaffiche ce qui montre des cartes (accueil, Bibliothèque, page d'une collection) après un changement d'apparence.
  function refreshCardViews() {
    renderHomeItems();
    paintReco(); // les recommandations suivent la disposition de l'accueil
    paintSide(); // noms et pochettes choisis ici
    const top = stack[stack.length - 1];
    if (top && (top.view === "library" || top.view === "collection")) redraw(top.view, top.params);
  }

  // Pochettes personnalisées (playlists, Titres aimés, Flow) : une image choisie sur l'ordinateur, gardée sur cet appareil
  // seulement (réduite à 600 px). Rien n'est envoyé à Deezer.
  const COVER_KINDS = new Set(["playlist", "loved", "flow", "mp3"]);
  // ---- Pochettes choisies sur cet ordinateur (playlists, titres aimés, Flow, MP3). Rangées dans la base de la page
  // (IndexedDB : des centaines de Mo possibles), comme images. L'app ne garde qu'une adresse vers chacune (`blob:`) :
  // l'image reste sur le disque tant qu'elle n'est pas affichée. Avant, toutes étaient chargées en mémoire au démarrage,
  // sous forme de texte (data URL).
  const coverMem = new Map();   // clé → adresse à afficher (`blob:`, ou `data:` pour une ancienne pas encore convertie)
  const coverBlobs = new Map(); // clé → image (Blob), pour l'envoyer à Deezer sans la relire
  // Image texte (data URL) → Blob ; `null` si illisible.
  function dataUrlToBlob(s) {
    try {
      const comma = s.indexOf(",");
      const type = /^data:([^;,]+)/.exec(s)?.[1] || "image/jpeg";
      const bin = atob(s.slice(comma + 1));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Blob([bytes], { type });
    } catch { return null; }
  }
  // Adresse affichée pour une valeur de la base (Blob, ou texte d'avant la conversion).
  function showCover(k, v) {
    if (v instanceof Blob) { coverBlobs.set(k, v); coverMem.set(k, URL.createObjectURL(v)); }
    else if (v) { coverBlobs.delete(k); coverMem.set(k, v); }
    else { coverBlobs.delete(k); coverMem.delete(k); }
  }
  const forgetUrl = (u) => { if (typeof u === "string" && u.startsWith("blob:")) URL.revokeObjectURL(u); };
  // Connexion rouverte si le moteur web la coupe (veille, redémarrage de son service de stockage) : avant, chaque
  // pochette enregistrée ensuite échouait (« disque plein ») jusqu'à ce qu'on quitte l'app.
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
  const isCoverKey = (k) => k.startsWith("cover:") || k.startsWith("mp3cover:");
  // Chargées au démarrage, avant le premier affichage ; celles encore dans l'ancien stockage y sont transférées.
  const coversReady = (async () => {
    const old = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && isCoverKey(k)) old.push(k);
      }
    } catch { /* stockage indisponible */ }
    const db = await coverDb;
    if (db) {
      const moved = await new Promise((done) => {
        try {
          const tx = db.transaction("covers", "readwrite"), store = tx.objectStore("covers");
          for (const k of old) { const v = localStorage.getItem(k); if (v) store.put(v, k); }
          const cur = store.openCursor();
          cur.onsuccess = () => { const c = cur.result; if (c) { showCover(String(c.key), c.value); c.continue(); } };
          tx.oncomplete = () => done(true);
          tx.onerror = tx.onabort = () => done(false);
        } catch { done(false); }
      });
      if (moved) old.forEach((k) => { try { localStorage.removeItem(k); } catch { /* ignoré */ } });
    }
    // Sans base (ou transfert raté) : les anciennes restent lisibles là où elles sont.
    for (const k of old) {
      if (!coverMem.has(k)) { try { const v = localStorage.getItem(k); if (v) coverMem.set(k, v); } catch { /* ignoré */ } }
    }
    // Pochettes encore rangées en texte : converties en images, une fois (en arrière-plan, sans retarder l'affichage).
    if (db) {
      const texts = [...coverMem.entries()].filter(([, v]) => typeof v === "string" && v.startsWith("data:"));
      setTimeout(() => { texts.forEach(([k, v]) => { if (coverMem.get(k) === v) coverSet(k, v); }); }, 3000);
    }
  })();
  // Affichage déjà fait avant leur chargement (connexion manuelle…) : redessiné avec elles.
  coversReady.then(() => { if (!$("app").hidden) refreshCardViews(); });
  const coverGet = (k) => coverMem.get(k) ?? null;
  // Enregistre une pochette (ou la retire : `data` null). Visible tout de suite ; `false` si le disque refuse (plein).
  // `data` : image en texte (data URL) ou Blob.
  async function coverSet(k, data) {
    const beforeUrl = coverMem.get(k), beforeBlob = coverBlobs.get(k);
    let db = await coverDb;
    // Rangée comme image dans la base ; sans base, en texte dans l'ancien stockage (seule forme qu'il accepte).
    const value = data && db && typeof data === "string" ? dataUrlToBlob(data) || data : data;
    showCover(k, value);
    const write = (db) => new Promise((done) => {
      try {
        const tx = db.transaction("covers", "readwrite");
        if (value) tx.objectStore("covers").put(value, k); else tx.objectStore("covers").delete(k);
        tx.oncomplete = () => done(true);
        tx.onerror = tx.onabort = () => done(false);
      } catch (e) { done(e && e.name === "InvalidStateError" ? "closed" : false); }
    });
    let ok = db ? await write(db)
      : (() => { try { if (typeof value === "string") localStorage.setItem(k, value); else if (!value) localStorage.removeItem(k); else return false; return true; } catch { return false; } })();
    // Connexion coupée sans prévenir : rouverte, et un nouvel essai.
    if (ok === "closed") { coverDb = openCoverDb(); db = await coverDb; ok = db ? (await write(db)) === true : false; }
    if (db) { try { localStorage.removeItem(k); } catch { /* ignoré */ } } // copie de l'ancien stockage, s'il en restait une
    if (ok) {
      if (beforeUrl !== coverMem.get(k)) forgetUrl(beforeUrl);
    } else {
      // Refusé : l'image d'avant revient (son adresse est toujours valable).
      if (coverMem.get(k) !== beforeUrl) forgetUrl(coverMem.get(k));
      if (beforeUrl) coverMem.set(k, beforeUrl); else coverMem.delete(k);
      if (beforeBlob) coverBlobs.set(k, beforeBlob); else coverBlobs.delete(k);
    }
    return ok;
  }
  // Octets de l'image choisie (envoi à Deezer).
  async function coverBytes(k) {
    const blob = coverBlobs.get(k);
    if (blob) return new Uint8Array(await blob.arrayBuffer());
    const data = coverMem.get(k);
    if (!data || !data.startsWith("data:")) return null;
    const bin = atob(data.slice(data.indexOf(",") + 1));
    return Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  }
  const customCover = (c) => (COVER_KINDS.has(c.kind) ? coverGet(`cover:${itemKey(c)}`) : null);
  // Choix d'une image sur l'ordinateur, recadrée en carré centré et réduite à `max` px, encodée en JPEG.
  // Tout se passe en mémoire : aucun fichier temporaire ; l'image décodée et la toile sont libérées aussitôt.
  // Résout `null` si la fenêtre de choix est fermée sans fichier (rien ne reste en attente).
  // Mac, image décodée : par `createImageBitmap`, sinon par une balise image (selon la version de Safari, le HEIC des photos
  // d'iPhone n'est lu que par elle).
  async function decodeImageMac(file) {
    try { return await createImageBitmap(file); } catch { /* essai suivant */ }
    // En adresse « data: » : la règle de sécurité de l'app bloque les images « blob: » (le secours ne marchait jamais).
    const url = await blobToDataUrl(file);
    if (!url) throw new Error(tr("Image illisible"));
    const img = new Image();
    img.src = url;
    await img.decode();
    return await createImageBitmap(img);
  }
  // Windows, image décodée par le moteur de la fenêtre. Photo HEIC (iPhone), qu'il ne sait pas lire : convertie par Windows (sans
  // perte, petit côté réduit à `max`) ; extension HEIF de Windows absente : erreur « heic » (message dédié).
  async function decodeImage(file, max) {
    if (IS_MAC) return decodeImageMac(file);
    try { return await createImageBitmap(file); } catch (e) {
      if (!/\.hei[cf]$/i.test(file.name) && !/hei[cf]/i.test(file.type)) throw e;
    }
    let png;
    try { png = await invoke("convert_heic", new Uint8Array(await file.arrayBuffer()), { headers: { "x-short": String(max) } }); }
    catch { throw new Error("heic"); }
    return createImageBitmap(new Blob([png]));
  }
  // Cadrage d'une image, comme sur iPhone : glisser pour la placer, molette (ou pincement du pavé tactile) ou curseur pour
  // zoomer, flèches du clavier pour la déplacer et + / - pour zoomer. L'aperçu carré montre exactement ce qui sera gardé.
  // Résout le carré choisi, en pixels de l'image ({ x, y, side }), ou null si on annule.
  // Grande photo (iPhone : 24 à 48 Mpx) ramenée à 2000 px de côté avant le cadrage : en pleine taille, elle prenait 100
  // à 200 Mo et chaque mouvement du cadrage la redessinait entière (ça ramait). Les pochettes font au plus 1200 px.
  async function shrinkImage(bmp, max = 2000) {
    const side = Math.max(bmp.width, bmp.height);
    if (side <= max) return bmp;
    const k = max / side, cv = document.createElement("canvas");
    cv.width = Math.round(bmp.width * k);
    cv.height = Math.round(bmp.height * k);
    const g = cv.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(bmp, 0, 0, cv.width, cv.height);
    bmp.close?.();
    return await createImageBitmap(cv);
  }
  function cropImage(bmp) {
    return new Promise((resolve) => {
      const VIEW = 300, MAX_ZOOM = 5, dpr = window.devicePixelRatio || 1, full = Math.min(bmp.width, bmp.height);
      let zoom = 1, cx = bmp.width / 2, cy = bmp.height / 2; // centre du carré, en pixels de l'image
      const view = h("canvas", { class: "crop-view", width: Math.round(VIEW * dpr), height: Math.round(VIEW * dpr), tabindex: "0",
        "aria-label": tr("Cadrage de l'image : glisse ou flèches pour la placer, molette ou + et - pour zoomer") });
      const ctx = view.getContext("2d");
      const side = () => full / zoom;
      const draw = () => {
        // L'image couvre toujours tout le carré : pas de bord vide.
        const s = side(), half = s / 2;
        cx = Math.min(Math.max(cx, half), bmp.width - half);
        cy = Math.min(Math.max(cy, half), bmp.height - half);
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(bmp, cx - half, cy - half, s, s, 0, 0, view.width, view.height);
      };
      const slider = h("input", { type: "range", class: "crop-zoom", min: "1", max: String(MAX_ZOOM), step: "0.01", value: "1", "aria-label": "Zoom",
        oninput: (e) => { zoom = Number(e.target.value); draw(); } });
      const setZoom = (z) => { zoom = Math.min(MAX_ZOOM, Math.max(1, z)); slider.value = String(zoom); draw(); };
      let drag = null;
      view.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, cx, cy }; view.setPointerCapture(e.pointerId); });
      view.addEventListener("pointermove", (e) => {
        if (!drag) return;
        const k = side() / VIEW; // pixels de l'image par pixel d'écran
        cx = drag.cx - (e.clientX - drag.x) * k;
        cy = drag.cy - (e.clientY - drag.y) * k;
        draw();
      });
      const endDrag = () => { drag = null; };
      view.addEventListener("pointerup", endDrag);
      view.addEventListener("pointercancel", endDrag);
      // Pincement du pavé tactile : la molette avec Ctrl, par petits pas.
      view.addEventListener("wheel", (e) => { e.preventDefault(); setZoom(zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002))); }, { passive: false });
      // Pincement du pavé tactile : sur Mac, la vue web envoie des événements « gesture » (pas la molette avec Ctrl).
      let pinchFrom = 1;
      view.addEventListener("gesturestart", (e) => { e.preventDefault(); pinchFrom = zoom; });
      view.addEventListener("gesturechange", (e) => { e.preventDefault(); setZoom(pinchFrom * e.scale); });
      view.addEventListener("keydown", (e) => {
        const step = side() * 0.05;
        const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
        if (move) { e.preventDefault(); cx += move[0]; cy += move[1]; draw(); }
        else if (e.key === "+" || e.key === "=") setZoom(zoom * 1.1);
        else if (e.key === "-") setZoom(zoom / 1.1);
      });
      let release = () => {};
      const close = (v) => { overlay.remove(); release(); resolve(v); };
      const choose = () => { const s = side(); close({ x: cx - s / 2, y: cy - s / 2, side: s }); };
      const cancel = h("button", { type: "button", class: "btn glass", onclick: () => close(null) }, tr("Annuler"));
      const ok = h("button", { type: "button", class: "btn primary", onclick: choose }, tr("Choisir"));
      const overlay = h("div", { id: "modal", onclick: (e) => { if (outside(e)) close(null); } },
        h("div", { class: "modal-box crop-box", role: "dialog", "aria-label": tr("Cadrer la pochette") },
          h("h3", {}, tr("Cadrer la pochette")), view, slider,
          h("p", { class: "modal-text" }, tr("Glisse pour placer l'image, molette ou curseur pour zoomer.")),
          h("div", { class: "modal-actions" }, cancel, ok)));
      overlay.addEventListener("keydown", (e) => {
        if (e.key === "Escape") { e.stopPropagation(); close(null); }
        else if (e.key === "Enter" && e.target === view) { e.preventDefault(); choose(); }
      });
      document.body.append(overlay);
      release = trapFocus(overlay);
      draw();
      view.focus();
    });
  }
  // `onFile` : appelée une fois le fichier choisi (sa lecture peut prendre un moment).
  function chooseImage(max, quality, onFile) {
    return new Promise((resolve) => {
      // HEIC (photos d'iPhone) : lu par Windows, ou par le moteur de la fenêtre sur Mac ; AVIF : lu par ce moteur. Puis convertis comme les autres.
      const input = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp,image/gif,image/bmp,image/heic,image/heif,image/avif,.heic,.heif,.avif" });
      input.addEventListener("cancel", () => resolve(null), { once: true });
      input.onchange = async () => {
        const file = input.files && input.files[0];
        input.value = ""; // le fichier n'est plus référencé
        if (!file) return resolve(null);
        onFile?.();
        // Le sélecteur du Mac ignore `accept` : ce qui n'est pas une image, ou dépasse 50 Mo, est refusé avant d'être lu.
        // Avant, le fichier était chargé en entier en mémoire (une vidéo choisie par erreur figeait la fenêtre).
        const isImage = file.type.startsWith("image/") || /\.(heic|heif|avif|png|jpe?g|webp|gif|bmp)$/i.test(file.name);
        if (IS_MAC && (!isImage || file.size > 50 * 1024 * 1024)) {
          toast(tr("Image illisible : choisis un fichier PNG, JPEG, HEIC, WebP ou GIF de moins de 50 Mo."));
          return resolve(null);
        }
        let bmp = null;
        const cv = document.createElement("canvas");
        try {
          // Photo HEIC lue par Windows : un peu plus grande que la taille finale, pour garder du détail en zoomant au cadrage.
          bmp = await shrinkImage(await decodeImage(file, Math.min(max * 2, 2000)));
          // Cadrage choisi (comme sur iPhone) ; fenêtre fermée sans choisir : rien n'est changé.
          const area = await cropImage(bmp);
          if (!area) return resolve(null);
          const size = Math.min(max, Math.round(area.side));
          cv.width = cv.height = size;
          const out = cv.getContext("2d");
          out.imageSmoothingQuality = "high";
          out.drawImage(bmp, area.x, area.y, area.side, area.side, 0, 0, size, size);
          const blob = await new Promise((r) => cv.toBlob(r, "image/jpeg", quality));
          resolve(blob);
        } catch (e) {
          toast(e?.message === "heic"
            ? tr("Photo HEIC illisible : installe « Extensions d'image HEIF » (gratuite, Microsoft Store), puis réessaie.")
            : tr("Image illisible : choisis un fichier PNG, JPEG, HEIC, WebP ou GIF."));
          resolve(null);
        } finally {
          bmp?.close?.(); // libère l'image décodée
          cv.width = cv.height = 0; // libère la mémoire de la toile
        }
      };
      input.click();
    });
  }
  const blobToDataUrl = (blob) => new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.onerror = () => r(null); fr.readAsDataURL(blob); });

  // Tes playlists : pochette changée chez Deezer (app Deezer, site, autres appareils), comme sur iPhone. Avant, gardée dans
  // l'app seulement, puis envoyée à part après confirmation. Les autres (Titres aimés, Flow, MP3, playlists suivies) : dans
  // l'app seulement. Une playlist épinglée ne dit pas à qui elle est : on regarde aussi la liste de tes playlists.
  const coverOnDeezer = (c) => c.kind === "playlist" && (c.owned || (playlistsCache || []).some((p) => p.id === c.id && p.owned));

  // Pochette d'une de tes playlists envoyée chez Deezer, et gardée aussi dans l'app (même image) : affichée tout de suite,
  // sans attendre l'envoi ni la liste rechargée. Refusée : l'ancienne revient, message affiché. `true` si Deezer l'a prise.
  // shortcut: changée ensuite ailleurs (app Deezer, site), l'app garde celle envoyée d'ici jusqu'à « Rétablir la pochette
  // d'origine » ou un nouveau changement ; à revoir si ça gêne (comparer avec celle de Deezer au rechargement).
  async function sendCover(c, blob) {
    const data = await blobToDataUrl(blob);
    if (!data) { toast(tr("Image illisible.")); return false; }
    const key = `cover:${itemKey(c)}`;
    // L'image d'avant elle-même (pas son adresse d'affichage, qui ne vaut que pour cette session), pour la remettre.
    const shown = coverMem.get(key);
    const before = coverBlobs.get(key) ?? (typeof shown === "string" && shown.startsWith("data:") ? shown : null);
    if (!(await coverSet(key, data))) { toast(tr("Pochette impossible à enregistrer : le disque est peut-être plein.")); return false; }
    refreshCardViews();
    try {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      await invoke("playlist_upload_cover", bytes, { headers: { "x-playlist": String(c.id) } });
      forgetPlaylists(); // la pochette Deezer a changé : liste rechargée à la prochaine utilisation
      return true;
    } catch (e) {
      await coverSet(key, before);
      refreshCardViews();
      toast(tr("Envoi impossible : {0}", friendly(e)));
      return false;
    }
  }

  // « Changer la pochette… » : chez Deezer pour tes playlists (voir `coverOnDeezer`), sinon dans l'app. `then` : appelé
  // une fois enregistrée dans l'app.
  async function pickCover(c, then = null) {
    // Playlist épinglée, liste de tes playlists pas encore chargée : chargée d'abord, pour savoir si elle est à toi.
    if (c.kind === "playlist" && !c.owned && !playlistsCache) await myPlaylists().catch(() => {});
    const deezer = coverOnDeezer(c);
    const blob = await chooseImage(deezer ? 1200 : 600, deezer ? 0.9 : 0.86); // chez Deezer : qualité du site
    if (!blob) return;
    if (deezer) {
      if (await sendCover(c, blob)) toast(tr("Pochette de « {0} » changée", titleOf(c)));
      return;
    }
    const data = await blobToDataUrl(blob);
    if (!data) { toast(tr("Image illisible.")); return; }
    if (!(await coverSet(`cover:${itemKey(c)}`, data))) { toast(tr("Pochette impossible à enregistrer : le disque est peut-être plein.")); return; }
    toast(tr("Pochette de « {0} » changée", titleOf(c)));
    refreshCardViews();
    then?.();
  }

  // Titres aimés : image envoyée à Deezer seulement (pas enregistrée dans l'app), à l'essai. La pochette affichée dans
  // l'app reste celle choisie ici. Tes playlists, elles, changent chez Deezer avec « Changer la pochette… ».
  async function sendOtherImageToDeezer() {
    const blob = await chooseImage(1200, 0.9); // qualité du site Deezer
    if (!blob) return;
    const ok = await askConfirm(tr("Envoyer cette image à Deezer ?"),
      tr("Elle deviendra la pochette de « {0} » sur ton compte Deezer (app officielle, site, autres appareils). La pochette affichée dans cette app ne change pas.", lovedTitle())
        + tr(" Pour Coups de cœur, l'app Deezer affiche l'image dans les listes, pas en haut de la page."),
      tr("Envoyer"));
    if (!ok) return;
    toast(tr("Envoi de l'image à Deezer…"));
    try {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      await invoke("playlist_upload_cover", bytes, { headers: { "x-playlist": "0" } });
      toast(tr("Image envoyée à Deezer pour « {0} »", lovedTitle()));
    } catch (e) { toast(tr("Envoi impossible : {0}", friendly(e))); }
  }
  // Pochettes de playlists qui ne sont plus dans ta bibliothèque (supprimées ou plus suivies, ici ou dans l'app Deezer) :
  // leur image est effacée pour ne rien laisser traîner. Une playlist épinglée à l'accueil garde la sienne. Compte
  // Famille (ou profils pas encore connus) : rien n'est effacé, chaque profil a ses playlists et les pochettes sont
  // gardées pour tous sur cet appareil.
  // Pochettes des playlists qui ont quitté ta bibliothèque depuis la liste d'avant.
  // Seulement celles-là : une playlist d'ailleurs (recherche, recommandations) garde la pochette choisie (avant, elle
  // était effacée au rafraîchissement suivant).
  function cleanupCovers(playlists, previous) {
    if (!Array.isArray(playlists) || !playlists.length || !Array.isArray(previous)) return; // en échec : on ne touche à rien
    if (!profilesKnown || profiles.length > 1) return;
    const keep = new Set([...playlists, ...homeItems, ...sideMine.pins].filter((p) => p.kind === "playlist").map((p) => String(p.id)));
    const gone = new Set(previous.filter((p) => p.kind === "playlist").map((p) => String(p.id)).filter((id) => !keep.has(id)));
    if (!gone.size) return;
    for (const k of [...coverMem.keys()]) {
      const m = /^cover:playlist:(.+)$/.exec(k);
      if (m && gone.has(m[1])) coverSet(k, null);
    }
  }
  // « Rétablir la pochette d'origine » : chez Deezer pour tes playlists (celle que Deezer génère, partout), comme sur
  // iPhone ; sinon dans l'app. Avant, dans l'app d'abord, puis « Aussi sur Deezer ? » si elle y avait été envoyée.
  async function resetCover(c) {
    if (!coverOnDeezer(c)) {
      await coverSet(`cover:${itemKey(c)}`, null); // avant, sans attendre : l'écran était redessiné avec l'ancienne image
      refreshCardViews();
      toast(tr("Pochette d'origine rétablie dans l'app"));
      return;
    }
    try {
      await invoke("playlist_reset_cover", { playlistId: c.id });
      await coverSet(`cover:${itemKey(c)}`, null);
      forgetPlaylists();
      refreshCardViews(); // la pochette affichée vient de Deezer : on la recharge
      toast(tr("Pochette d'origine de « {0} » rétablie", titleOf(c)));
    } catch (e) { toast(tr("Impossible sur Deezer : {0}", friendly(e))); }
  }
  // Titres aimés : leur pochette de l'app envoyée à Deezer, à l'essai (Deezer n'autorise sans doute pas à la
  // personnaliser). Sans pochette choisie, on choisit d'abord l'image. Tes playlists, elles, changent chez Deezer avec
  // « Changer la pochette… » ; Flow n'est pas une playlist : rien à envoyer.
  async function sendCoverToDeezer(c) {
    if (!customCover(c)) { pickCover(c, () => sendCoverToDeezer(c)); return; } // pas encore d'image : on la choisit, puis on propose l'envoi
    const ok = await askConfirm(tr("Essayer d'envoyer à Deezer ?"),
      tr("Deezer ne permet sans doute pas de personnaliser l'image de tes Titres aimés : c'est un essai. S'il l'accepte, elle remplacera le cœur dans l'app Deezer, sur le site et sur tous tes appareils."),
      tr("Envoyer"));
    if (!ok) return;
    toast(tr("Envoi de la pochette à Deezer…"));
    try {
      const bytes = await coverBytes(`cover:${itemKey(c)}`);
      if (!bytes) throw new Error(tr("Image introuvable."));
      await invoke("playlist_upload_cover", bytes, { headers: { "x-playlist": "0" } });
      toast(tr("Deezer a accepté la pochette de tes Titres aimés"));
    } catch (e) {
      toast(tr("Deezer n'accepte pas d'image pour les Titres aimés ({0}). La pochette reste visible dans cette app.", friendly(e)));
    }
  }
  // Nom de « Titres aimés » choisi sur cet appareil (rien n'est envoyé à Deezer), comme sur iPhone : utilisé partout où
  // ils apparaissent (cartes, page, menus, messages).
  const LOVED_TITLE = tr("Titres aimés");
  // Pages renommables sur cet appareil : clé du nom gardé et nom d'origine.
  const LOCAL_TITLES = { loved: ["loved_title", LOVED_TITLE], mp3: ["mp3_title", "MP3"] };
  const localTitle = (kind) => {
    const [key, base] = LOCAL_TITLES[kind];
    try { return localStorage.getItem(key) || base; } catch { return base; }
  };
  const lovedTitle = () => localTitle("loved");
  const titleOf = (c) => (LOCAL_TITLES[c.kind] ? localTitle(c.kind) : c.title);
  // Sous-titre d'une carte. Album, mix d'un titre, podcast : un nom, jamais traduit (l'artiste « Rose » devenait « Pink »).
  const subOf = (c) => (["album", "trackmix", "podcast"].includes(c.kind) ? c.subtitle : trText(c.subtitle));
  async function renameLocal(kind) {
    const [key, base] = LOCAL_TITLES[kind];
    const name = await askText(tr("Renommer"), base, { value: localTitle(kind), action: tr("Renommer"), allowEmpty: true });
    if (name === null) return;
    const title = name.trim().slice(0, 60);
    try { if (!title || title === base) localStorage.removeItem(key); else localStorage.setItem(key, title); } catch { /* ignoré */ }
    refreshCardViews();
  }

  // Une de ses playlists : renommée chez Deezer, le nom change partout.
  async function renamePlaylist(c) {
    const title = await askText(tr("Renommer"), c.title, { value: c.title, action: tr("Renommer") });
    if (!title || title === c.title) return;
    try {
      await invoke("playlist_rename", { playlistId: c.id, title });
      playlistsCache?.forEach((p) => { if (p.id === c.id) p.title = title; });
      forgetPlaylists();
      refreshPins([{ kind: "playlist", id: c.id, title }]);
      c.title = title; // après : `c` peut être la tuile de l'accueil elle-même, et le changement n'était pas enregistré
      toast(tr("Playlist renommée"));
      refreshCardViews();
    } catch (e) { err(e); }
  }
  // Ce que fait « Renommer… » sur cette carte ; `null` : pas renommable.
  const renamer = (c) => (LOCAL_TITLES[c.kind] ? () => renameLocal(c.kind)
    : c.kind === "playlist" && c.owned && c.id > 0 ? () => renamePlaylist(c) : null);

  const coverMenu = (c) => !COVER_KINDS.has(c.kind) ? [] : [
    { sep: true },
    ...(renamer(c) ? [{ icon: "pencil", label: tr("Renommer…"), onclick: renamer(c) }] : []),
    { icon: "image", label: tr("Changer la pochette…"), onclick: () => pickCover(c) },
    // Tes playlists : toujours proposée (sa pochette a pu être changée chez Deezer, ici ou ailleurs).
    ...(customCover(c) || coverOnDeezer(c) ? [{ icon: "undo", label: tr("Rétablir la pochette d'origine"), onclick: () => resetCover(c) }] : []),
    ...(c.kind === "loved" ? [
      { icon: "upload", label: tr("Envoyer cette pochette à Deezer…"), onclick: () => sendCoverToDeezer(c) },
      { icon: "upload", label: tr("Envoyer une autre image à Deezer…"), onclick: () => sendOtherImageToDeezer() },
    ] : []),
  ];

  // Contenu de l'accueil, géré par clic droit sur une carte. Mémorisé dans la WebView.
  // Par défaut : Flow et Titres aimés ; le reste s'ajoute par clic droit.
  const DEFAULT_HOME = [
    { kind: "flow", id: 0, title: "Flow", subtitle: "", cover_url: null },
    { kind: "loved", id: 0, title: tr("Titres aimés"), subtitle: "", cover_url: null },
  ];
  let homeItems = DEFAULT_HOME;
  try {
    const raw = localStorage.getItem("home_items_v3");
    if (raw !== null) homeItems = JSON.parse(raw).filter((p) => p && p.kind && p.title);
  } catch { homeItems = DEFAULT_HOME; }
  const itemKey = (c) => `${c.kind}:${c.key || c.id}`;
  const onHome = (c) => homeItems.some((p) => itemKey(p) === itemKey(c));
  function toggleHome(c) {
    homeItems = onHome(c) ? homeItems.filter((p) => itemKey(p) !== itemKey(c))
      : [...homeItems, { kind: c.kind, id: c.id, title: c.title, subtitle: c.subtitle, cover_url: c.cover_url ?? null, owned: !!c.owned, key: c.key ?? "" }];
    try { localStorage.setItem("home_items_v3", JSON.stringify(homeItems)); } catch { /* ignoré */ }
    renderHomeItems();
    if (reco.hidePinned) paintReco(); // épinglé ou retiré : il quitte ou retrouve « Écouté récemment »
    const top = stack[stack.length - 1];
    if (top && top.view === "library") redraw("library", top.params); // la carte change d'endroit
  }
  // Pochette ou nom changés sur Deezer (playlist éditoriale qui change d'image…) : l'élément de l'accueil suit. La même
  // image à une autre taille ne compte pas comme un changement.
  const PIN_KINDS = new Set(["playlist", "album", "artist"]);
  const samePicture = (a, b) => (a ?? "").split("/").slice(0, -1).join("/") === (b ?? "").split("/").slice(0, -1).join("/");
  // `counts` : nombre de titres des playlists aussi (liste de tes playlists seulement : ailleurs, il est écrit autrement).
  function refreshPins(cards, counts = false) {
    refreshSidePins(cards);
    let changed = false;
    for (const c of cards) {
      if (!PIN_KINDS.has(c.kind)) continue;
      const i = homeItems.findIndex((p) => itemKey(p) === itemKey(c));
      if (i < 0) continue;
      const p = homeItems[i];
      const cover = c.cover_url && !samePicture(c.cover_url, p.cover_url) ? c.cover_url : p.cover_url;
      const title = c.title || p.title;
      const subtitle = counts && c.kind === "playlist" ? c.subtitle : p.subtitle;
      if (cover === p.cover_url && title === p.title && subtitle === p.subtitle) continue;
      homeItems[i] = { ...p, cover_url: cover, title, subtitle };
      changed = true;
    }
    if (!changed) return;
    try { localStorage.setItem("home_items_v3", JSON.stringify(homeItems)); } catch { /* ignoré */ }
    renderHomeItems();
  }
  function refreshSidePins(cards) {
    let changed = false;
    sideMine.pins = sideMine.pins.map((p) => {
      const c = cards.find((x) => itemKey(x) === itemKey(p));
      const cover = c?.cover_url && !samePicture(c.cover_url, p.cover_url) ? c.cover_url : p.cover_url, title = c?.title || p.title;
      if (cover === p.cover_url && title === p.title) return p;
      changed = true;
      return { ...p, cover_url: cover, title };
    });
    if (changed) saveSide();
  }
  // Fiches redemandées à Deezer au plus une fois par heure, l'une après l'autre (l'app peut rester ouverte des jours).
  let pinsCheckedAt = 0, pinsChecking = false;
  async function refreshPinCovers() {
    if (pinsChecking) return;
    const due = Date.now() - pinsCheckedAt > 3600000;
    const list = homeItems.filter((c) => PIN_KINDS.has(c.kind) && (due || !c.cover_url));
    pinsChecking = true;
    let reached = false;
    for (const p of list) {
      try {
        const fresh = await invoke("light_card", { kind: p.kind, id: p.id });
        refreshPins([{ kind: p.kind, id: p.id, key: p.key, title: fresh.title, cover_url: fresh.cover_url }]);
        reached = true;
      } catch { /* sans réseau, ou élément retiré de Deezer : il garde sa pochette */ }
    }
    pinsChecking = false;
    if (due && reached) pinsCheckedAt = Date.now();
  }
  // Accueil déjà affiché, puis relu (titre écouté, pochette changée…) : les images déjà là resservent, sans le fondu d'arrivée.
  // Avant, toutes les rangées disparaissaient et réapparaissaient à chaque fois.
  function swapShelves(host, nodes) {
    if (host.querySelector(".shelf")) {
      // Sauf celles qui n'ont pas pu se charger (réseau coupé) : recréées, elles sont redemandées.
      const shown = [...host.querySelectorAll("img")].filter((x) => !x.complete || x.naturalWidth);
      for (const node of nodes) {
        node.classList.remove("fade-in");
        for (const img of node.querySelectorAll("img")) {
          const i = shown.findIndex((x) => x.src === img.src);
          if (i >= 0) img.replaceWith(shown.splice(i, 1)[0]);
        }
      }
    }
    host.replaceChildren(...nodes);
  }
  function renderHomeItems() {
    const host = document.getElementById("home-items");
    if (!host) return;
    // Podcast épinglé, option éteinte : pas affiché (gardé pour quand elle sera rallumée).
    const items = podcastsOn ? homeItems : homeItems.filter((c) => c.kind !== "podcast" && c.kind !== "podcasts");
    swapShelves(host, [items.length ? shelf("", items, `home-row ${{ list: "as-list", grid: "as-grid", tiles: "as-tiles" }[layoutOf("home")]}`, true)
      : h("p", { class: "empty" }, tr("Clic droit sur une playlist, un album ou un artiste de la Bibliothèque pour l'ajouter ici."))]);
  }

  // Menu contextuel (clic droit, touche Menu ou Maj+F10), et ses sous-menus ouverts à côté.
  // Aucun menu ouvert : rien à faire. Appelée à chaque défilement : avant, elle parcourait la page à chaque fois.
  function closeCtx() { const m = document.getElementById("ctx"); if (!m) return; m.remove(); closeSub(); }
  function closeSub() { document.querySelectorAll(".ctx-sub").forEach((m) => m.remove()); document.querySelectorAll("#ctx .open").forEach((b) => b.classList.remove("open")); }

  /**
   * Menu contextuel (clic droit, touche Menu ou Maj+F10).
   * items : { label, onclick, icon?, danger?, disabled? } | { sep: true } | { label, submenu: async () => items }
   *   | { top: items } : boutons côte à côte, icône au-dessus du nom, en haut du menu.
   * Un sous-menu (« Ajouter à une playlist », artistes…) s'ouvre collé à droite du menu (à gauche s'il n'y a pas la place),
   * sans fermer le menu principal.
   */
  // `anchor` : position imposée {x, y} (par ex. à droite d'un bouton) au lieu de celle du pointeur.
  function showMenu(e, items, anchor = null) {
    e.preventDefault();
    closeCtx();
    const rect = e.currentTarget.getBoundingClientRect();
    const keyboard = e.clientX === 0 && e.clientY === 0;
    const x = anchor ? anchor.x : keyboard ? rect.left + 20 : e.clientX, y = anchor ? anchor.y : keyboard ? rect.top + 20 : e.clientY;
    const menu = h("div", { id: "ctx", class: "ctx-menu", role: "menu" });
    fillMenu(menu, items);
    document.body.append(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`;
    menu.querySelector("button:not(:disabled)")?.focus();
  }

  function fillMenu(menu, list) {
    const row = (it) => {
      if (it.top) return h("div", { class: "ctx-top" }, it.top.map(row));
      if (it.sep) return h("div", { class: "sep" });
      if (it.note) return h("div", { class: "note" }, it.note);
      const b = h("button", { role: "menuitem", class: it.danger ? "danger" : "", disabled: it.disabled, "aria-haspopup": it.submenu ? "menu" : null,
        onclick: (ev) => {
          ev.stopPropagation();
          if (it.submenu) openSub(menu, b, it);
          else { closeCtx(); it.onclick?.(); }
        },
        onkeydown: (ev) => {
          if (ev.key === "ArrowRight" && it.submenu) { ev.preventDefault(); openSub(menu, b, it, true); return; }
          // Flèches haut et bas : d'un choix à l'autre, en boucle. Avant, seule la touche Tab bougeait dans le menu.
          if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
          ev.preventDefault();
          const all = [...menu.querySelectorAll("button:not(:disabled)")];
          all[(all.indexOf(b) + (ev.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
        } },
        it.icon ? iconEl(it.icon, "ctx-ic") : null, h("span", {}, it.label), it.submenu ? h("span", { class: "chev-r" }, "›") : null);
      return b;
    };
    menu.replaceChildren(...list.map(row));
  }

  async function openSub(parent, btn, it, focus = false) {
    if (btn.classList.contains("open")) { closeSub(); return; } // deuxième clic : on referme
    closeSub();
    btn.classList.add("open");
    const sub = h("div", { class: "ctx-menu ctx-sub", role: "menu",
      onkeydown: (ev) => { if (ev.key === "ArrowLeft") { ev.preventDefault(); ev.stopPropagation(); closeSub(); btn.focus(); } } });
    const place = () => {
      const p = parent.getBoundingClientRect(), b = btn.getBoundingClientRect(), r = sub.getBoundingClientRect();
      let left = p.right + 6;
      if (left + r.width > innerWidth - 8) left = Math.max(8, p.left - r.width - 6); // pas la place à droite : à gauche
      sub.style.left = `${left}px`;
      sub.style.top = `${Math.max(8, Math.min(b.top - 6, innerHeight - r.height - 8))}px`;
    };
    fillMenu(sub, [{ note: tr("Chargement…") }]);
    document.body.append(sub);
    place();
    try {
      const list = await it.submenu();
      if (!sub.isConnected) return; // menu fermé entre-temps
      fillMenu(sub, list.length ? list : [{ note: tr("Rien ici.") }]);
      place();
      if (focus) sub.querySelector("button:not(:disabled)")?.focus();
    } catch (er) { closeCtx(); err(er); }
  }

  // Clic à côté d'une fenêtre : appuyé et relâché dehors. Avant, un texte sélectionné à la souris et relâché hors du cadre la
  // fermait, et la saisie était perdue.
  let pressed = null;
  document.addEventListener("pointerdown", (e) => { pressed = e.target; }, true);
  const outside = (e) => e.target === e.currentTarget && pressed === e.target;

  // Fenêtre de dialogue ouverte : le reste de la page ne reçoit plus le clavier (Tab passait aux boutons derrière).
  // Renvoie de quoi tout rendre à la fermeture.
  function trapFocus(overlay) {
    const before = document.activeElement;
    const others = [...document.body.children].filter((el) => el !== overlay && !el.inert);
    others.forEach((el) => { el.inert = true; });
    overlay.tabIndex = -1; // un clic dans la fenêtre y garde le clavier : avant, Échap ne la fermait plus
    return () => {
      others.forEach((el) => { el.inert = false; });
      // Ouverte depuis une autre fenêtre (recadrage d'une pochette) : elle retrouve le clavier. Avant, Échap ne la fermait plus.
      if (before?.closest("#modal")) before.focus();
    };
  }

  // Fenêtre à titre, avec « Fermer » (et d'autres boutons à sa droite). `stay` : un clic à côté ne la ferme pas.
  function openDialog(title, body, { actions = [], cls = "refused-box", stay = () => false } = {}) {
    let release = () => {};
    const close = () => { overlay.remove(); release(); };
    const button = h("button", { type: "button", class: "btn glass", onclick: close }, tr("Fermer"));
    const overlay = h("div", { id: "modal", onclick: (e) => { if (outside(e) && !stay()) close(); } },
      h("div", { class: `modal-box ${cls}`, role: "dialog", "aria-label": title }, h("h3", {}, title), body, h("div", { class: "modal-actions" }, button, ...actions)));
    overlay.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } });
    document.body.append(overlay);
    release = trapFocus(overlay);
    button.focus();
    return close;
  }

  // ---- champ de saisie modal (window.prompt n'existe pas dans la fenêtre de l'application)
  // `value` : texte de départ (sélectionné) ; `action` : libellé du bouton de validation.
  // `allowEmpty` : un champ vidé renvoie "" (au lieu de `null`, comme Annuler).
  function askText(title, placeholder = "", { value = "", action = tr("Créer"), allowEmpty = false } = {}) {
    return new Promise((resolve) => {
      const input = h("input", { type: "text", placeholder, value, maxlength: "120", spellcheck: "false" });
      let release = () => {};
      const close = (v) => { overlay.remove(); release(); resolve(v); };
      const overlay = h("div", { id: "modal", onclick: (e) => { if (outside(e)) close(null); } },
        h("form", { class: "modal-box", onsubmit: (e) => { e.preventDefault(); close(input.value.trim() || (allowEmpty ? "" : null)); } },
          h("h3", {}, title), input,
          h("div", { class: "modal-actions" },
            h("button", { type: "button", class: "btn glass", onclick: () => close(null) }, tr("Annuler")),
            h("button", { type: "submit", class: "btn primary" }, action))));
      overlay.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(null); } });
      document.body.append(overlay);
      release = trapFocus(overlay);
      input.focus();
      input.select();
    });
  }

  // Nouvelle playlist : son nom, sa visibilité (privée par défaut) et sa pochette (facultative, envoyée chez Deezer une
  // fois la playlist créée). Avant, la pochette se changeait seulement après la création.
  function askPlaylist() {
    return new Promise((resolve) => {
      const input = h("input", { type: "text", placeholder: tr("Nom de la playlist"), maxlength: "120", spellcheck: "false" });
      let cover = null;
      // Le carré est le bouton : une icône, puis l'image choisie. Avant, un aperçu violet à côté d'un long bouton.
      const drop = h("button", { type: "button", class: "mini-link", hidden: true, onclick: () => {
        cover = null; choose.replaceChildren(iconEl("image")); drop.hidden = true; choose.focus();
      } }, tr("Retirer"));
      const choose = h("button", { type: "button", class: "pl-cover", title: tr("Choisir la pochette…"), "aria-label": tr("Choisir la pochette…"), onclick: async () => {
        const blob = await chooseImage(1200, 0.9); // qualité du site Deezer
        if (!blob) return;
        cover = blob; choose.replaceChildren(h("img", { src: (await blobToDataUrl(blob)) ?? FALLBACK_COVER, alt: "" })); drop.hidden = false;
      } }, iconEl("image"));
      let isPublic = false;
      const priv = h("button", { type: "button", class: "active", onclick: () => pick(false) }, tr("Privée"));
      const pub = h("button", { type: "button", onclick: () => pick(true) }, tr("Publique"));
      const note = h("p", { class: "modal-text" }, tr("Visible par toi seulement."));
      const pick = (v) => {
        isPublic = v;
        priv.classList.toggle("active", !v);
        pub.classList.toggle("active", v);
        note.textContent = v ? tr("Tout le monde peut l'ouvrir avec son lien.") : tr("Visible par toi seulement.");
      };
      let release = () => {};
      const close = (v) => { overlay.remove(); release(); resolve(v); };
      const overlay = h("div", { id: "modal", onclick: (e) => { if (outside(e)) close(null); } },
        h("form", { class: "modal-box", onsubmit: (e) => { e.preventDefault(); const name = input.value.trim(); close(name ? { name, isPublic, cover } : null); } },
          h("h3", {}, tr("Nouvelle playlist")),
          h("div", { class: "pl-form" }, h("div", { class: "pl-art" }, choose, drop),
            h("div", { class: "pl-side" }, input, h("div", { class: "seg seg-small" }, priv, pub), note)),
          h("div", { class: "modal-actions" },
            h("button", { type: "button", class: "btn glass", onclick: () => close(null) }, tr("Annuler")),
            h("button", { type: "submit", class: "btn primary" }, tr("Créer")))));
      overlay.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(null); } });
      document.body.append(overlay);
      release = trapFocus(overlay);
      input.focus();
    });
  }

  function askConfirm(title, message, confirmLabel = tr("Confirmer"), danger = false) {
    return new Promise((resolve) => {
      let release = () => {};
      const close = (v) => { overlay.remove(); release(); resolve(v); };
      const cancel = h("button", { type: "button", class: "btn glass", onclick: () => close(false) }, tr("Annuler"));
      const ok = h("button", { type: "button", class: "btn " + (danger ? "danger" : "primary"), onclick: () => close(true) }, confirmLabel);
      const overlay = h("div", { id: "modal", onclick: (e) => { if (outside(e)) close(false); } },
        h("div", { class: "modal-box", role: "alertdialog", "aria-label": title },
          h("h3", {}, title), h("p", { class: "modal-text" }, message), h("div", { class: "modal-actions" }, cancel, ok)));
      overlay.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(false); } });
      document.body.append(overlay);
      release = trapFocus(overlay);
      (danger ? cancel : ok).focus(); // par prudence, le bouton sélectionné d'office n'est jamais « Supprimer »
    });
  }

  // Mes playlists, gardées en mémoire : le sous-menu « Ajouter à une playlist » s'affiche aussitôt, et la liste est
  // rafraîchie en arrière-plan si elle a plus de 2 minutes (une playlist créée ailleurs apparaît à l'ouverture suivante).
  let playlistsCache = null, playlistsAt = 0, sideTimer = 0, listGen = 0;
  function myPlaylists() {
    const gen = profileGen, mine = listGen;
    const load = () => invoke("user_playlists").then((pl) => {
      if (gen !== profileGen) return playlistsCache ?? []; // liste du profil d'avant
      if (mine !== listGen) return playlistsCache ?? pl; // demandée avant une création ou une suppression : déjà dépassée
      const before = playlistsCache;
      playlistsCache = pl; playlistsAt = Date.now(); cleanupCovers(pl, before); refreshPins(pl, true);
      paintSide();
      saveStartupCopy();
      return pl;
    });
    if (!playlistsCache) return load();
    if (Date.now() - playlistsAt > 120000) load().catch(() => {});
    return Promise.resolve(playlistsCache);
  }
  // La barre latérale les montre : relues peu après (création, suppression, nouvelle pochette), si rien ne l'a déjà fait.
  // La liste connue reste affichée en attendant, et si Deezer ne répond pas. `all` : autre compte ou profil, rien n'est gardé.
  const forgetPlaylists = (all = false) => {
    forgetPlaylistPages();
    if (all) playlistsCache = null;
    playlistsAt = 0; listGen++;
    clearTimeout(sideTimer);
    sideTimer = setTimeout(() => { if (!playlistsAt && !$("app").hidden) myPlaylists().catch(() => {}); }, 1500);
  };

  async function deletePlaylist(c) {
    const yes = await askConfirm(tr("Supprimer « {0} » ?", titleOf(c)),
      tr("La playlist sera supprimée définitivement de ton compte Deezer. Cette action est irréversible."), tr("Supprimer"), true);
    if (!yes) return;
    try {
      await invoke("playlist_delete", { id: c.id });
      playlistsCache = playlistsCache?.filter((p) => p.id !== c.id) ?? null;
      forgetPlaylists();
      coverSet(`cover:${itemKey(c)}`, null); // sa pochette personnalisée part avec elle
      if (onHome(c)) homeItems = homeItems.filter((p) => itemKey(p) !== itemKey(c));
      saveHome(); renderHomeItems();
      sideMine.pins = sideMine.pins.filter((p) => itemKey(p) !== itemKey(c)); saveSide();
      toast(tr("Playlist « {0} » supprimée", titleOf(c)));
      const top = stack[stack.length - 1];
      if (top && (top.view === "library" || top.view === "home")) redraw(top.view, top.params);
      else if (top && top.view === "collection" && top.params.kind === "playlist" && top.params.id === c.id) {
        if (stack.length > 1) back(); else { stack.length = 0; go("home"); } // ouverte depuis la barre latérale : aucune page derrière
      }
    } catch (e) { err(e); }
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch {
      const ta = h("textarea", { style: "position:fixed;opacity:0" });
      ta.value = text; document.body.append(ta); ta.select();
      const ok = document.execCommand("copy"); ta.remove(); return ok;
    }
  }

  // Menu d'un titre : file d'attente, favoris, playlists, navigation, lien.
  // ---- Podcasts (Réglages › Lecture › Podcasts, éteint par défaut) : recherche, accueil, Bibliothèque, page d'un podcast.
  // Un épisode voyage comme un titre : son numéro Deezer décalé de 2^52 (voir `dz_api::EPISODE_BASE`), son podcast à la
  // place de l'album (`album_id`).
  const EPISODE_BASE = 2 ** 52;
  const isEpisode = (t) => !!t && t.id >= EPISODE_BASE;
  let podcastsOn = false;
  try { podcastsOn = localStorage.getItem("podcasts") === "1"; } catch { /* ignoré */ }
  // Où en est chaque épisode (ms) ; -1 : écouté jusqu'au bout. Écrit au plus toutes les 10 s pendant l'écoute.
  // Propre à chaque profil (comme sur iPhone) : lue à l'ouverture de la session et à chaque changement de profil.
  let episodeProgress = {}, episodeKey = null;
  // Pour chaque position : `[quand (s), envoyée à Deezer]` (voir `syncEpisodes`). Sans position ici : remise à « non écouté »,
  // à effacer aussi chez Deezer.
  let episodeSync = {};
  const syncKey = () => episodeKey.replace(":", "_sync:");
  function loadEpisodeProgress() {
    episodeKey = `episode_progress:${sessionInfo?.user_id ?? 0}`;
    try { episodeProgress = JSON.parse(localStorage.getItem(episodeKey) || "{}") || {}; } catch { episodeProgress = {}; }
    try { episodeSync = JSON.parse(localStorage.getItem(syncKey()) || "{}") || {}; } catch { episodeSync = {}; }
  }
  let progressSavedAt = 0;
  const saveEpisodeProgress = () => {
    progressSavedAt = Date.now();
    if (!episodeKey) return; // pas encore de session : rien à garder
    // shortcut: jamais élagué (quelques octets par épisode écouté), à limiter si la liste devient grosse.
    try { localStorage.setItem(episodeKey, JSON.stringify(episodeProgress)); localStorage.setItem(syncKey(), JSON.stringify(episodeSync)); } catch { /* ignoré */ }
  };
  // Position changée ici. Toujours après la dernière connue, datée par Deezer : sinon, avec une horloge un peu en retard sur la
  // sienne, notre ancienne position revenait.
  const touchEpisode = (id) => { episodeSync[id] = [Math.max(Math.floor(Date.now() / 1000), (episodeSync[id]?.[0] ?? 0) + 1), false]; };
  window.addEventListener("pagehide", saveEpisodeProgress);
  const episodeShown = new Map(); // épisodes affichés dans une page de podcast (pour remettre à jour leur ligne)
  function episodeState(t) {
    if (unavailable(t)) return tr("Indisponible");
    const p = episodeProgress[t.id];
    if (p === -1) return tr("Écouté");
    const total = (t.duration_s || 0) * 1000;
    if (p >= 10000 && total > 0) return tr("Reste {0} min", Math.max(1, Math.round((total - p) / 60000)));
    return "";
  }
  // `pod` : listes de plusieurs podcasts (Bibliothèque), le nom du podcast avant la date.
  const episodeSub = (t, pod = false) => [pod ? t.album : "", fmtDate(t.release_date), episodeState(t)].filter(Boolean).join(" · ");
  function paintEpisode(id) {
    const t = episodeShown.get(id);
    if (t) document.querySelectorAll(`.episode[data-tid="${id}"] .ep-state`).forEach((el) => { el.textContent = episodeSub(t, !!el.dataset.pod); });
  }
  // Dernière position reçue de l'épisode en cours (seulement sans saut) : la seule sûre au changement de titre, où la
  // position du titre suivant peut déjà être arrivée.
  let episodeAt = null;
  const episodePos = (t) => (episodeAt && episodeAt.id === t.id ? episodeAt.ms + (episodeAt.playing ? performance.now() - episodeAt.at : 0) : 0);
  // Position d'un épisode (changement de titre, pause, arrêt, et régulièrement pendant l'écoute).
  function noteEpisode(t, ms, force = false) {
    if (!isEpisode(t) || pendingRestore || episodeWait === t.id) return;
    const total = (t.duration_s || 0) * 1000;
    const done = total > 0 && ms >= total - 30000;
    // Quitté dans ses 10 premières secondes : l'avancée gardée ne bouge pas (épisode fini relancé puis quitté aussitôt :
    // il reste écouté).
    if (!done && ms < 10000) {
      if (episodeMarked && ms + 1000 < episodeMarked.at) episodeMarked = null; // épisode relancé du début
      return;
    }
    if (!done && episodeMarked?.id === t.id && ms < episodeMarked.until) return;
    const value = done ? -1 : Math.round(ms);
    if (episodeProgress[t.id] === value) return;
    delete episodeProgress[t.id]; // remis à la fin : l'ordre des clés est celui de la dernière écoute (« En cours »)
    episodeProgress[t.id] = value;
    touchEpisode(t.id);
    if (force || done || Date.now() - progressSavedAt > 10000) { saveEpisodeProgress(); paintEpisode(t.id); }
    // Envoyée à la pause et au changement d'épisode ; pendant l'écoute, une fois par minute : l'app peut être quittée sans pause.
    if (force || done || Date.now() - episodesSyncedAt > 60000) syncEpisodes();
  }
  // Épisode en cours marqué à la main : sa position n'est plus notée avant `until` (écouté : jusqu'à ce qu'on le quitte ;
  // non écouté : 10 s de plus). Avant, la position reçue juste après annulait le choix.
  let episodeMarked = null;
  function markEpisode(t, played) {
    if (current?.id === t.id) episodeMarked = { id: t.id, at: episodePos(t), until: played ? Infinity : episodePos(t) + 10000 };
    delete episodeProgress[t.id];
    if (played) episodeProgress[t.id] = -1;
    touchEpisode(t.id);
    if (current?.id !== t.id) resumeEpisodes([t]); // déjà dans la file : il ne reprendra pas à son ancienne position
    saveEpisodeProgress();
    paintEpisode(t.id);
    syncEpisodes();
  }
  // Épisodes lancés : chacun reprend là où il en était (à partir de 10 s), les autres depuis le début. Attendu avant la
  // lecture : le lecteur doit connaître la position avant d'ouvrir l'épisode.
  function resumeEpisodes(tracks) {
    const positions = tracks.filter(isEpisode).map((t) => [t.id, (episodeProgress[t.id] ?? 0) >= 10000 ? episodeProgress[t.id] : 0]);
    return positions.length ? invoke("resume_at", { positions }).catch(() => {}) : Promise.resolve();
  }

  // Positions partagées par le compte Deezer (iPhone, PC, Mac, apps Deezer) : les nôtres partent, les plus récentes reviennent.
  // Jamais attendu par une action ; sans réseau, tout part à la prochaine occasion.
  let episodesSyncedAt = 0, episodesSyncing = false, episodesAgain = false;
  // Épisode qui vient de (re)partir : sa position n'est pas notée avant la réponse de Deezer, et une plus récente, d'un autre
  // appareil, est prise même en lecture. Avant, relancé après une écoute ailleurs, il effaçait cette position plus avancée.
  let episodeLive = null, episodeWait = null;
  function episodeStarts() {
    episodeLive = current.id;
    if (episodeMarked?.far) episodeMarked = null; // marqué sur un autre appareil, mais réécouté ici
    if (!podcastsOn || !episodeKey || (!episodesSyncing && Date.now() - episodesSyncedAt < 3000)) return;
    episodeWait = current.id;
    if (!episodesSyncing) syncEpisodes();
  }
  async function syncEpisodes() {
    if (!podcastsOn || !episodeKey) return;
    if (episodesSyncing) { episodesAgain = true; return; }
    episodesSyncing = true; episodesSyncedAt = Date.now();
    const key = episodeKey;
    const asked = new Map(Object.keys({ ...episodeProgress, ...episodeSync }).map((k) => [Number(k),
      { id: Number(k), ms: episodeProgress[k] ?? 0, at: episodeSync[k]?.[0] ?? 0, sent: episodeSync[k]?.[1] ?? false }]));
    try {
      // Le profil à qui sont ces positions, pas celui de la session : Rust refuse si ce n'est plus le même.
      const changes = await invoke("sync_episodes", { user: Number(key.split(":")[1]), marks: [...asked.values()] });
      if (key === episodeKey && changes.length) applyEpisodes(changes, asked);
    } catch { /* la prochaine fois */ }
    if (episodeWait) {
      const id = episodeWait; episodeWait = null;
      if (current?.id === id) noteEpisode(current, episodePos(current), !anchor?.playing);
    }
    episodesSyncing = false;
    if (episodesAgain) { episodesAgain = false; syncEpisodes(); }
  }
  function applyEpisodes(changes, asked) {
    const moved = [];
    for (const { id, ms, at, sent } of changes) {
      const was = asked.get(id) ?? { ms: 0, at: 0 }, ours = was.ms === ms;
      // Changée ici pendant l'échange : elle reste, et partira après celle de Deezer.
      if ((episodeProgress[id] ?? 0) !== was.ms || (episodeSync[id]?.[0] ?? 0) !== was.at) {
        if (episodeSync[id]) episodeSync[id][0] = Math.max(episodeSync[id][0], at + 1);
        continue;
      }
      const here = current?.id === id;
      // En train d'être écouté ici : c'est cette écoute qui compte. Datée après celle reçue : avant, avec une horloge en retard
      // de 30 s, la pause ramenait à la position de l'autre appareil.
      if (!ours && here && anchor?.playing && episodeWait !== id) {
        if (episodeProgress[id] && episodeMarked?.id !== id) episodeSync[id] = [at + 1, false];
        continue;
      }
      if (ms) { episodeProgress[id] = ms; episodeSync[id] = [at, sent]; } else { delete episodeProgress[id]; delete episodeSync[id]; }
      if (ours) continue;
      moved.push(id);
      // Dernière écoute gardée pour la relance : à cette position aussi, même si l'app est fermée avant la lecture.
      try { if (ms >= 10000 && JSON.parse(localStorage.getItem("last_pos"))?.id === id) localStorage.setItem("last_pos", JSON.stringify({ id, ms })); } catch { /* ignoré */ }
      // En pause ici, écouté ailleurs depuis : lecture reprendra à la nouvelle position. Sinon, l'ancienne l'aurait remplacée.
      if (here && ms >= 10000) {
        if (anchor) seekTo(ms);
        episodeAt = { id, ms, playing: !!anchor?.playing, at: performance.now() };
        episodeMarked = null; // fini ailleurs puis réécouté : avant, la suite de l'écoute ici n'était plus notée
      } else if (here && !anchor?.playing) episodeMarked = { id, at: episodePos(current), until: ms < 0 ? Infinity : episodePos(current) + 10000, far: true };
    }
    if (moved.length) {
      // « En cours » suit l'ordre des dernières écoutes, tous appareils confondus.
      const when = ([k]) => episodeSync[k]?.[0] ?? 0;
      episodeProgress = Object.fromEntries(Object.entries(episodeProgress).sort((a, b) => when(a) - when(b)));
      resumeEpisodes(moved.filter((id) => id !== current?.id || !anchor).map((id) => ({ id }))); // ceux déjà dans la file
      moved.forEach(paintEpisode);
      const top = stack[stack.length - 1];
      if (top?.view === "podcasts") redraw(top.view, top.params);
    }
    saveEpisodeProgress();
  }
  // Retour dans la fenêtre : un épisode a pu être écouté ailleurs entre-temps.
  window.addEventListener("focus", () => { if (Date.now() - episodesSyncedAt > 60000) syncEpisodes(); });

  // `playFrom` : « Lire à partir de », seulement dans une liste de plusieurs titres (album, playlist…).
  async function newPlaylist(trackIds) {
    const r = await askPlaylist();
    if (!r) return;
    try {
      const id = await invoke("playlist_create", { title: r.name, trackIds, public: r.isPublic });
      forgetPlaylists(); toast(tr("Playlist « {0} » créée", r.name));
      const top = stack[stack.length - 1];
      if (top?.view === "library" && (top.params.tab ?? "playlists") === "playlists") redraw("library", top.params); // la page affichée la montre aussi
      else myPlaylists().catch(() => {});
      // À part : la création ne l'attend pas.
      if (r.cover) sendCover({ kind: "playlist", id, owned: true, title: r.name }, r.cover);
    } catch (e) { err(e); }
  }
  // « Ajouter à une playlist » : les siennes seulement. Avant, celles d'autres personnes, suivies, y étaient aussi : Deezer refusait.
  // `done` : appelé une fois une playlist choisie.
  async function playlistChoices(ids, done = null) {
    const pls = (await myPlaylists()).filter((p) => p.owned);
    return [
      { label: tr("＋  Nouvelle playlist…"), onclick: () => { done?.(); newPlaylist(ids); } },
      ...(pls.length ? [{ sep: true }] : []),
      ...pls.map((p) => ({ label: p.title, onclick: async () => {
        done?.();
        try {
          const added = await invoke("playlist_add", { playlistId: p.id, trackIds: ids }); // sans ceux qui y étaient déjà
          forgetPlaylistPages();
          toast(added > 1 ? tr("{0} titres ajoutés à « {1} »", added, p.title) : tr("Ajouté à « {0} »", p.title));
          // Sa page est ouverte : relue. Avant, le titre y manquait jusqu'à la visite suivante.
          const top = stack[stack.length - 1];
          if (top?.view === "collection" && top.params.kind === "playlist" && top.params.id === p.id) redraw(top.view, top.params);
        }
        catch (e) { err(e); }
      } })),
    ];
  }
  function trackMenu(t, playFrom = null) {
    const isLiked = liked.has(t.id);
    // Titre pas encore sorti ou retiré : il ne peut pas entrer dans la file (il ne se lancerait pas).
    // Comme sur iPhone, ce qui n'a pas de sens pour un titre n'est pas montré. Avant, c'était écrit en gris.
    // « Ajouter à la file d'attente » (en fin de file) retiré, comme sur iPhone : « Lire ensuite » suffit.
    const listen = unavailable(t) ? [] : [
      { icon: "play-next", label: tr("Lire ensuite"), onclick: () => queueAdd(t) },
      ...(playFrom ? [{ icon: "play-from", label: tr("Lire à partir de"), onclick: playFrom }] : []),
      { sep: true },
    ];
    // Épisode de podcast : ni « J'aime », ni playlist, ni artiste ; son podcast à la place de l'album.
    if (isEpisode(t)) {
      const played = episodeProgress[t.id] === -1;
      return [
        ...listen,
        { icon: "check-circle", label: played ? tr("Marquer comme non écouté") : tr("Marquer comme écouté"), onclick: () => markEpisode(t, !played) },
        ...(t.album_id ? [{ icon: "mic", label: tr("Aller au podcast"), onclick: () => { $("full").hidden || closeFull(); go("podcast", { id: t.album_id }); } }] : []),
        { icon: "link", label: tr("Copier le lien"), onclick: async () => toast((await copyText(`https://www.deezer.com/episode/${t.id - EPISODE_BASE}`)) ? tr("Lien copié") : tr("Copie impossible")) },
      ];
    }
    const like = { icon: isLiked ? "heart-off" : "heart", label: isLiked ? tr("Retirer") : tr("J'aime"), onclick: () => toggleLike(t.id, t) };
    const several = t.artists && t.artists.filter((a) => a.id).length > 1;
    // Même ordre que sur iPhone. MP3 importé : ni crédits ni lien, « J'aime » reste seul et passe dans la liste.
    return [
      ...(t.id > 0 ? [{ top: [like,
        { icon: "users", label: tr("Crédits"), onclick: () => openCredits(t) },
        { icon: "link", label: tr("Copier le lien"), onclick: async () => toast((await copyText(`https://www.deezer.com/track/${t.id}`)) ? tr("Lien copié") : tr("Copie impossible")) },
      ] }] : [{ ...like, label: isLiked ? tr("Ne plus aimer") : tr("J'aime") }]),
      { sep: true },
      ...listen,
      { icon: "list-plus", label: tr("Ajouter à une playlist"), submenu: () => playlistChoices([t.id]) },
      ...(t.album_id || several || t.artist_id ? [{ sep: true }] : []),
      // `histAs` : depuis la recherche, c'est l'artiste ou l'album ouvert qui rejoint l'historique (pas le titre, qui n'a pas été lancé).
      ...(t.album_id ? [{ icon: "library", label: tr("Aller à l'album"),
        histAs: { t: "card", c: { kind: "album", id: t.album_id, title: t.album, subtitle: `Album · ${t.artist}`, cover_url: t.cover_url ?? null } },
        onclick: () => { $("full").hidden || closeFull(); go("collection", { kind: "album", id: t.album_id }); } }] : []),
      ...(several
        ? [{ icon: "singer", label: tr("Aller à l'artiste"), submenu: async () => t.artists.filter((a) => a.id).map((a) => ({ label: a.name,
            histAs: { t: "card", c: { kind: "artist", id: a.id, title: a.name, subtitle: tr("Artiste"), cover_url: null } },
            onclick: () => { $("full").hidden || closeFull(); go("collection", { kind: "artist", id: a.id }); } })) }]
        : t.artist_id ? [{ icon: "singer", label: tr("Aller à l'artiste"),
            histAs: { t: "card", c: { kind: "artist", id: t.artist_id, title: (t.artists && t.artists[0] && t.artists[0].name) || t.artist, subtitle: tr("Artiste"), cover_url: null } },
            onclick: () => { $("full").hidden || closeFull(); go("collection", { kind: "artist", id: t.artist_id }); } }] : []),
      // Titre en cours de Flow seulement, comme sur iPhone.
      ...(flowOn && t.id > 0 && t.id === current?.id ? [{ sep: true }, { icon: "thumb-down", label: tr("Ne plus recommander"), submenu: async () => [
        { label: disliked.has(t.id) ? tr("Ce titre  ✓") : tr("Ce titre"), onclick: () => toggleDislike(t) }, { sep: true }, ...refuseArtists(t)] },
      { icon: "sliders", label: tr("Personnaliser Flow…"), onclick: openFlowStyles }] : []),
    ];
  }

  // Résultat de recherche : choisir une action dans son menu (aller à l'artiste, ajouter à la file…) compte comme un clic,
  // il rejoint donc l'historique. Les sous-menus (playlists, artistes) sont enveloppés de la même façon.
  // Une action peut indiquer elle-même ce qui doit être retenu (`histAs`, ex. l'artiste ouvert depuis un titre).
  function withPick(items, pick) {
    return items.map((it) => (!it || it.sep || it.disabled ? it : {
      ...it,
      top: it.top && withPick(it.top, pick),
      onclick: it.onclick && ((...a) => { pick(it.histAs); return it.onclick(...a); }),
      submenu: it.submenu && (async () => withPick(await it.submenu(), pick)),
    }));
  }
  // Entrée d'historique créée sans image (artiste ouvert depuis le menu d'un titre) : elle prend celle de la page ouverte.
  function fillHistoryCover(kind, id, cover) {
    if (!cover) return;
    try {
      const a = JSON.parse(localStorage.getItem("search_history") || "[]");
      let changed = false;
      for (const e of Array.isArray(a) ? a : []) {
        if (e && e.t === "card" && e.c && e.c.kind === kind && String(e.c.id) === String(id) && !e.c.cover_url) { e.c.cover_url = cover; changed = true; }
      }
      if (!changed) return;
      const json = JSON.stringify(a);
      localStorage.setItem("search_history", json);
    } catch { /* historique illisible : rien à compléter */ }
  }

  // Menu d'une carte (accueil).
  function showCtx(e, c, onPick = null) {
    const items = [{ icon: onHome(c) ? "pin-off" : "pin", label: onHome(c) ? tr("Retirer de l'accueil") : tr("Ajouter à l'accueil"), onclick: () => toggleHome(c) }, ...(SIDE_KINDS.has(c.kind) ? [sideToggleItem(c)] : [])];
    const top = stack[stack.length - 1];
    if (top && top.view === "library" && !e.target.closest?.("#side") && localStorage.getItem(libOrderKey(top.params.tab ?? "playlists"))) {
      items.push({ sep: true }, { icon: "arrows", label: tr("Rétablir l'ordre d'origine"), onclick: () => { try { localStorage.removeItem(libOrderKey(top.params.tab ?? "playlists")); } catch { /* ignoré */ } paintSide(); redraw("library", top.params); } });
    }
    items.push(...coverMenu(c));
    // Lien deezer.com : une playlist privée ne s'ouvre que pour son propriétaire.
    if (["album", "playlist", "artist", "podcast"].includes(c.kind) && c.id > 0) {
      const path = c.kind === "podcast" ? "show" : c.kind;
      items.push({ sep: true }, { icon: "link", label: tr("Copier le lien"), onclick: async () => toast((await copyText(`https://www.deezer.com/${path}/${c.id}`)) ? tr("Lien copié") : tr("Copie impossible")) });
    }
    if (c.kind === "playlist" && c.owned) items.push({ sep: true }, { icon: "trash", label: tr("Supprimer la playlist…"), danger: true, onclick: () => deletePlaylist(c) });
    showMenu(e, onPick ? withPick(items, () => onPick({ t: "card", c })) : items);
  }
  document.addEventListener("click", () => { closeCtx(); document.querySelectorAll(".sort-menu").forEach((m) => m.remove()); });
  document.addEventListener("scroll", (e) => { if (e.target instanceof Element && (e.target.closest(".ctx-menu") || e.target.id === "lyrics")) return; closeCtx(); }, true);
  window.addEventListener("blur", closeCtx);

  // ---- Contenu explicite (Réglages › Lecture, éteint par défaut), présenté comme dans l'app Deezer : « E » après le titre dans
  // les listes, devant lui dans les lecteurs, « EXPLICIT » sur la page d'un album. Les marques sont toujours dans la page,
  // cachées par le style sans la classe `explicit` : le réglage agit tout de suite, sans rien recharger ni demander à Deezer.
  let explicitOn = false;
  try { explicitOn = localStorage.getItem("explicit") === "1"; } catch { /* ignoré */ }
  document.documentElement.classList.toggle("explicit", explicitOn);
  const explicitMark = (t, look = "") => (t.explicit ? h("span", { class: `xp ${look}`, role: "img", "aria-label": tr("Explicite"), title: tr("Explicite") }) : null);

  const LOVED_CARD = { kind: "loved", id: 0, title: tr("Titres aimés"), subtitle: "", cover_url: null };

  // ---- MP3 importés (Bibliothèque › MP3) : envoyés sur le compte Deezer, comme sur son site. Le nom, l'artiste et la
  // pochette choisis sont écrits dans le fichier avant l'envoi : Deezer les reprend, ils apparaissent partout (ordinateur,
  // téléphone, site). Un MP3 déjà envoyé : nom et artiste modifiables chez Deezer ; sa pochette, que Deezer ne permet pas
  // de changer, est gardée sur cet appareil.
  const MP3_CARD = { kind: "mp3", id: 0, title: "MP3", subtitle: "", cover_url: null };
  // Podcasts (option) : une carte parmi les playlists, comme les MP3 ; sa page montre les épisodes en cours, les derniers
  // épisodes et les podcasts suivis.
  const PODCASTS_CARD = { kind: "podcasts", id: 0, title: "Podcasts", subtitle: "", cover_url: null };
  const mp3CoverKey = (id) => `mp3cover:${id}`;
  // Pochette d'un titre : celle choisie ici pour un MP3 importé, sinon celle de Deezer.
  function trackCover(t) {
    if (t && t.id < 0) { const own = coverGet(mp3CoverKey(t.id)); if (own) return own; }
    return t?.cover_url ?? null;
  }
  // Pochette rangée dans un MP3, recadrée en carré et réduite à 600 px (JPEG) ; `null` si illisible.
  async function squareJpeg(blob) {
    try {
      const bmp = await createImageBitmap(blob), side = Math.min(bmp.width, bmp.height), size = Math.min(side, 600);
      const cv = document.createElement("canvas");
      cv.width = cv.height = size;
      const g = cv.getContext("2d");
      g.imageSmoothingQuality = "high";
      g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
      bmp.close();
      return await new Promise((r) => cv.toBlob(r, "image/jpeg", 0.9));
    } catch { return null; }
  }
  function chooseMp3File() {
    return new Promise((resolve) => {
      const input = h("input", { type: "file", accept: "audio/mpeg,audio/mp3,.mp3" });
      input.addEventListener("cancel", () => resolve(null), { once: true });
      input.onchange = () => { const f = input.files && input.files[0]; input.value = ""; resolve(f || null); };
      input.click();
    });
  }
  // Fenêtre nom (obligatoire), artiste et pochette (avec le cadrage). Résout { title, artist, cover } (`cover` : image
  // choisie, ou rien si elle n'a pas changé), ou null si on annule.
  // `original` (modification) : pochette de Deezer, proposée en retour quand une pochette a été choisie ici.
  const fmtCut = (sec) => {
    const t = Math.round(Math.max(sec, 0) * 10); // dixièmes : 59,96 s s'affiche « 1:00.0 », pas « 0:60.0 »
    return `${Math.floor(t / 600)}:${((t % 600) / 10).toFixed(1).padStart(4, "0")}`;
  };
  // Temps écrit au clavier : « 1:23.4 », « 1:23,4 », « 83 » (secondes) ou « 1:02:03 » ; `null` si ce n'en est pas un.
  const parseCut = (text) => {
    const parts = text.replace(/,/g, ".").split(":").map((p) => (/^\s*\d+\.?\d*\s*$/.test(p) ? Number(p) : NaN));
    return parts.length <= 3 && parts.every(Number.isFinite) ? parts.reduce((t, p) => t * 60 + p, 0) : null;
  };
  // `file` (import) : partie à garder, avec écoute pour placer le début et la fin.
  function mp3Dialog(heading, action, { title = "", artist = "", album = "", cover = null, coverSize = 1000, original, note = "", pickLabel = tr("Choisir la pochette…"), file = null } = {}) {
    return new Promise((resolve) => {
      let picked = null;
      let reset = false;
      const canReset = original !== undefined;
      const name = h("input", { type: "text", value: title, placeholder: tr("Nom du titre"), maxlength: "120", spellcheck: "false" });
      const who = h("input", { type: "text", value: artist, placeholder: tr("Artiste"), maxlength: "120", spellcheck: "false" });
      const disc = h("input", { type: "text", value: album, placeholder: tr("Facultatif"), maxlength: "120", spellcheck: "false" });
      const thumb = h("img", { class: "mp3-thumb", src: cover || FALLBACK_COVER, alt: "" });
      const pick = h("button", { type: "button", class: "btn glass", onclick: async () => {
        // Image en cours de lecture (HEIC…) : pas d'envoi avant. Avant, le MP3 pouvait partir sans elle.
        const blob = await chooseImage(coverSize, 0.9, () => { save.disabled = true; });
        save.disabled = false;
        if (blob) { picked = blob; reset = false; thumb.src = await blobToDataUrl(blob); back.hidden = !canReset; }
      } }, pickLabel);
      const back = h("button", { type: "button", class: "btn glass", hidden: !canReset || cover === original, onclick: () => {
        picked = null; reset = true; thumb.src = original || FALLBACK_COVER; back.hidden = true;
      } }, tr("Pochette d'origine"));
      const missing = h("p", { class: "mp3-missing", hidden: true }, tr("Donne un nom au titre."));
      let cut = null;
      let range = () => null; // partie choisie en ms (`null` : le fichier entier)
      let stopPreview = () => {};
      if (file) {
        // Découpe façon iPhone : forme d'onde, partie gardée teintée et encadrée entre deux poignées, trait de lecture pendant
        // l'écoute, repères de temps dessous, et le temps en grand au-dessus.
        const src = URL.createObjectURL(file);
        const audio = new Audio(src);
        audio.preload = "metadata";
        let dur = 0, from = 0, to = 0, stopAt = Infinity, frame = 0;
        const BARS = 72;
        const bars = Array.from({ length: BARS }, () => h("i", { style: "--v: .12" }));
        const box = h("div", { class: "trim-sel" });
        const handle = (side, label) => h("button", { type: "button", class: `trim-h ${side}`, "aria-label": label, role: "slider" }, h("span"));
        const left = handle("l", tr("Début")), right = handle("r", tr("Fin"));
        const head = h("div", { class: "trim-head", hidden: true });
        const trim = h("div", { class: "trim" }, h("div", { class: "trim-bars" }, bars), box, left, right, head);
        const scale = h("div", { class: "trim-scale" });
        // Début et fin : à écrire au clavier. Pris à chaque touche ; Entrée valide le temps, sans envoyer le MP3.
        const timeField = (side, label) => h("input", { type: "text", spellcheck: "false", "aria-label": label,
          onfocus: (e) => e.target.select(),
          oninput: (e) => { const t = parseCut(e.target.value); if (t != null) set(side, t); },
          onblur: () => show(),
          onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); e.target.blur(); } } });
        const fromField = timeField("l", tr("Début")), toField = timeField("r", tr("Fin"));
        // Où on en est, en grand : la position de l'écoute, la poignée tenue, sinon la durée gardée. Avant, seulement
        // « 0:32 gardées » en petit : on ne savait pas où en était l'écoute.
        const caption = h("div", { class: "trim-cap" }), big = h("div", { class: "trim-big" });
        let grabbed = null; // poignée tenue : "l" (début) ou "r" (fin)
        const readout = () => {
          const [cap, t] = grabbed ? [grabbed === "l" ? tr("Début") : tr("Fin"), grabbed === "l" ? from : to]
            : !audio.paused ? [tr("En écoute"), audio.currentTime] : [tr("Durée gardée"), to - from];
          if (caption.textContent !== cap) caption.textContent = cap;
          const text = fmtCut(t);
          if (big.textContent !== text) big.textContent = text;
        };
        // Repères (0:00, 0:30, 1:00…), six au plus, refaits quand la durée est connue ou corrigée.
        const marks = () => {
          const step = [5, 10, 15, 30, 60, 120, 300, 600].find((s) => dur / s <= 6) ?? 900;
          const list = [];
          for (let t = 0; t < dur; t += step) {
            list.push(h("span", { style: `--x: ${pct(t)}` }, `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`));
          }
          scale.replaceChildren(...list);
        };
        const listen = h("button", { type: "button", class: "btn glass" }, tr("Écouter"));
        const pct = (t) => `${(dur ? t / dur : 0) * 100}%`;
        const show = () => {
          box.style.left = pct(from);
          box.style.right = `calc(100% - ${pct(to)})`;
          left.style.left = pct(from);
          right.style.left = pct(to);
          bars.forEach((b, i) => b.classList.toggle("out", (i + 0.5) / BARS * dur < from || (i + 0.5) / BARS * dur > to));
          left.setAttribute("aria-valuetext", fmtCut(from));
          right.setAttribute("aria-valuetext", fmtCut(to));
          // Pas pendant la frappe : le texte serait réécrit sous le curseur.
          if (document.activeElement !== fromField) fromField.value = fmtCut(from);
          if (document.activeElement !== toField) toField.value = fmtCut(to);
          readout();
        };
        const follow = () => {
          head.hidden = audio.paused;
          head.style.left = pct(audio.currentTime);
          readout();
          if (!audio.paused) frame = requestAnimationFrame(follow);
        };
        const play = (at, until) => {
          if (anchor && anchor.playing) togglePlay(); // la musique en cours s'arrête pendant l'écoute
          audio.currentTime = Math.max(0, at);
          stopAt = until;
          audio.play().catch(() => {});
        };
        listen.onclick = () => (audio.paused ? play(from, to) : audio.pause());
        audio.ontimeupdate = () => { if (audio.currentTime >= stopAt) audio.pause(); };
        audio.onplay = () => { listen.textContent = "Pause"; cancelAnimationFrame(frame); follow(); };
        audio.onpause = () => { listen.textContent = tr("Écouter"); cancelAnimationFrame(frame); head.hidden = true; readout(); };
        // Au moins 1 s gardée. Poignée lâchée : écoute à cet endroit (depuis le début, ou les 3 s avant la fin).
        const set = (side, t) => {
          if (side === "l") from = Math.min(Math.max(0, t), to - 1);
          else to = Math.max(Math.min(dur, t), from + 1);
          show();
        };
        const listenAt = (side) => (side === "l" ? play(from, to) : play(Math.max(from, to - 3), to));
        for (const [el, side] of [[left, "l"], [right, "r"]]) {
          el.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            el.setPointerCapture(e.pointerId);
            audio.pause();
            grabbed = side;
            el.classList.add("grabbed");
            readout();
            document.activeElement?.blur?.(); // temps en cours de frappe : il suit la poignée
            const width = trim.getBoundingClientRect().width;
            let x = e.clientX, at = e.timeStamp;
            // Rapide, la poignée suit la souris exactement ; lent, jusqu'à 10 fois plus fin (comme sur iPhone).
            const move = (ev) => {
              const dx = ev.clientX - x, speed = Math.abs(dx) / Math.max(ev.timeStamp - at, 1) * 1000;
              x = ev.clientX; at = ev.timeStamp;
              const fast = Math.min(Math.max((speed - 20) / 200, 0), 1);
              set(side, (side === "l" ? from : to) + dx / width * dur * (0.1 + 0.9 * fast));
            };
            const stop = () => {
              el.removeEventListener("pointermove", move);
              el.removeEventListener("pointerup", up);
              el.removeEventListener("pointercancel", stop);
              grabbed = null;
              el.classList.remove("grabbed");
              readout();
            };
            const up = () => { stop(); listenAt(side); };
            el.addEventListener("pointermove", move);
            el.addEventListener("pointerup", up);
            el.addEventListener("pointercancel", stop);
          });
          // Clavier : flèches = 0,1 s (Maj : 1 s).
          el.addEventListener("keydown", (e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            set(side, (side === "l" ? from : to) + (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 1 : 0.1));
          });
        }
        // Clic dans le cadre : écoute à partir de là.
        trim.addEventListener("click", (e) => {
          if (e.target.closest(".trim-h") || !dur) return;
          const r = trim.getBoundingClientRect();
          const t = ((e.clientX - r.left) / r.width) * dur;
          if (t >= from && t < to) play(t, to);
        });
        cut = h("div", { class: "mp3-cut", hidden: true },
          h("div", { class: "mp3-cut-head" }, h("span", {}, tr("Couper")), listen),
          h("div", { class: "trim-readout" }, caption, big),
          trim,
          scale,
          h("div", { class: "mp3-cut-times" }, h("label", {}, tr("Début"), fromField), h("label", {}, tr("Fin"), toField)),
          h("p", { class: "trim-hint" }, tr("Glisse lentement pour être précis, ou écris le temps. Lâche une poignée pour écouter à cet endroit, ou clique sur la piste.")));
        audio.onloadedmetadata = () => {
          if (dur || !Number.isFinite(audio.duration) || audio.duration < 2) return; // déjà connue, ou inconnue : le fichier part entier
          dur = to = audio.duration;
          show();
          marks();
          cut.hidden = false;
        };
        // Forme d'onde : le son décodé à basse fréquence (8 kHz suffit pour des barres), un pic par barre.
        file.arrayBuffer().then((data) => new OfflineAudioContext(1, 1, 8000).decodeAudioData(data)).then((buf) => {
          const ch = buf.getChannelData(0), step = Math.max(1, Math.floor(ch.length / BARS));
          const peaks = bars.map((_, i) => {
            let m = 0;
            for (let j = i * step, end = Math.min(ch.length, j + step); j < end; j += 4) m = Math.max(m, Math.abs(ch[j]));
            return m;
          });
          // Durée exacte, celle du son décodé (la même que pour la coupe) : celle du lecteur audio n'est qu'une estimation
          // pour un débit variable sans en-tête, et la coupe tombait à côté. Aussi quand elle n'était pas encore connue.
          if (buf.duration >= 2 && Math.abs(buf.duration - dur) > 0.05) {
            const atEnd = !dur || to >= dur - 0.05;
            dur = buf.duration;
            to = atEnd ? dur : Math.min(to, dur);
            from = Math.min(from, Math.max(0, to - 1));
            show();
            marks();
            cut.hidden = false;
          }
          const top = Math.max(...peaks) || 1;
          bars.forEach((b, i) => b.style.setProperty("--v", String(Math.max(0.12, Math.sqrt(peaks[i] / top)))));
        }).catch(() => { /* forme d'onde indisponible : barres plates, la découpe marche quand même */ });
        range = () => {
          if (!dur || (from < 0.05 && to > dur - 0.05)) return null;
          return { start: Math.round(from * 1000), end: to > dur - 0.05 ? null : Math.round(to * 1000) };
        };
        stopPreview = () => { cancelAnimationFrame(frame); audio.pause(); audio.removeAttribute("src"); audio.load(); URL.revokeObjectURL(src); };
      }
      let release = () => {};
      const save = h("button", { type: "submit", class: "btn primary" }, action);
      const close = (v) => { stopPreview(); overlay.remove(); release(); resolve(v); };
      const overlay = h("div", { id: "modal", onclick: (e) => { if (outside(e)) close(null); } },
        h("form", { class: "modal-box mp3-box", onsubmit: (e) => {
          e.preventDefault();
          if (save.disabled) return;
          if (!name.value.trim()) { missing.hidden = false; name.focus(); return; }
          close({ title: name.value.trim(), artist: who.value.trim(), album: disc.value.trim(), cover: picked, reset, cut: range() });
        } },
          h("h3", {}, heading),
          h("label", { class: "mp3-field" }, h("span", {}, tr("Nom")), name),
          missing,
          h("label", { class: "mp3-field" }, h("span", {}, tr("Artiste")), who),
          h("label", { class: "mp3-field" }, h("span", {}, "Album"), disc),
          h("div", { class: "mp3-cover" }, thumb, pick, back),
          cut,
          note ? h("p", { class: "mp3-note" }, note) : null,
          h("div", { class: "modal-actions" },
            h("button", { type: "button", class: "btn glass", onclick: () => close(null) }, tr("Annuler")), save)));
      overlay.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(null); } });
      document.body.append(overlay);
      release = trapFocus(overlay);
      name.focus();
      name.select();
    });
  }
  // Page MP3 affichée : rechargée (le nouveau titre peut mettre quelques secondes à apparaître chez Deezer).
  function refreshMp3Page(again = false) {
    const top = stack[stack.length - 1];
    if (top && top.view === "collection" && top.params.kind === "mp3") redraw("collection", top.params);
    if (again) setTimeout(() => refreshMp3Page(), 4000);
  }
  async function importMp3() {
    const file = await chooseMp3File();
    if (!file) return;
    // Le sélecteur de fichiers du Mac ignore le type demandé : seul un .mp3 est accepté (le contenu est vérifié à l'envoi).
    if (!/\.mp3$/i.test(file.name)) { toast(tr("Choisis un fichier MP3.")); return; }
    let tags = {};
    let cover = null;
    // 4 Mo : la pochette est rangée avec le nom, au début du fichier (une plus grosse est quand même envoyée, sans être montrée).
    try {
      const head = new Uint8Array(await file.slice(0, 4 << 20).arrayBuffer());
      tags = await invoke("mp3_tags", head);
      const image = await invoke("mp3_cover", head);
      if (image.byteLength) cover = await blobToDataUrl(new Blob([image]));
    } catch { /* sans étiquette */ }
    const r = await mp3Dialog(tr("Importer un MP3"), tr("Importer"),
      { title: tags.title || file.name.replace(/\.mp3$/i, ""), artist: tags.artist || sessionInfo?.name || "", album: tags.album || "", cover, file });
    if (!r) return;
    if (upload) { toast(tr("Un MP3 est déjà en cours d'envoi.")); return; }
    showUpload(r.title);
    try {
      const chosen = r.cover ? new Uint8Array(await r.cover.arrayBuffer()) : new Uint8Array(0);
      const mp3 = new Uint8Array(await file.arrayBuffer());
      // Corps : taille de la pochette (4 octets), la pochette, puis le MP3 (octets bruts, sans conversion).
      const body = new Uint8Array(4 + chosen.length + mp3.length);
      new DataView(body.buffer).setUint32(0, chosen.length);
      body.set(chosen, 4);
      body.set(mp3, 4 + chosen.length);
      if (upload.stopped) throw "Envoi arrêté."; // arrêté pendant la lecture du fichier : rien n'est parti
      const id = await invoke("personal_upload", body, { headers: {
        "x-title": encodeURIComponent(r.title), "x-artist": encodeURIComponent(r.artist), "x-album": encodeURIComponent(r.album),
        "x-file": encodeURIComponent(file.name),
        ...(r.cut ? { "x-start": String(r.cut.start) } : {}), ...(r.cut && r.cut.end != null ? { "x-end": String(r.cut.end) } : {}) } });
      // Pochette gardée aussi sur cet ordinateur : elle s'affiche tout de suite, même si Deezer ne la reprend pas. Avant, le
      // titre restait alors sans pochette.
      const own = r.cover ?? (cover ? await squareJpeg(dataUrlToBlob(cover)) : null);
      if (id < 0 && own) await coverSet(mp3CoverKey(id), await blobToDataUrl(own));
      toast(tr("« {0} » importé", r.title));
      refreshMp3Page(true);
    } catch (e) { toast(String(e).includes("Envoi arrêté") ? tr("Envoi arrêté.") : tr("Envoi impossible : {0}", friendly(e))); }
    finally { upload.el.remove(); upload = null; }
  }
  // Envoi en cours, au-dessus du lecteur quelle que soit la page : avancée et « Arrêter ». Avant, seulement « Envoi du MP3… ».
  let upload = null;
  function showUpload(title) {
    const state = h("span", {}, tr("Préparation du MP3…")), pct = h("span", { class: "up-pct" }, "0 %");
    const bar = h("div", { class: "up-bar" }, h("i"));
    const stop = h("button", { type: "button", class: "btn glass", onclick: () => {
      upload.stopped = true; stop.disabled = true;
      invoke("cancel_personal_upload").catch(err);
    } }, tr("Arrêter"));
    const el = h("div", { class: "upload", role: "status" }, h("div", { class: "up-text" }, h("div", { class: "up-title" }, title), h("div", { class: "up-sub" }, state, pct), bar), stop);
    upload = { el, stopped: false, paint: (p) => {
      // Arrêt cliqué avant que le cœur ait reçu le fichier : il ne l'a pas vu, on le redemande.
      if (upload.stopped) invoke("cancel_personal_upload").catch(() => {});
      state.textContent = p < 100 ? tr("Envoi du MP3…") : tr("Deezer enregistre le MP3…");
      pct.textContent = `${p} %`;
      bar.style.setProperty("--p", `${p}%`);
    } };
    $("floats").append(el);
  }
  async function editMp3(t) {
    const r = await mp3Dialog(tr("Modifier le MP3"), tr("Enregistrer"), { title: t.title, artist: t.artist, album: t.album, cover: trackCover(t), coverSize: 600,
      original: t.cover_url ?? null,
      pickLabel: tr("Pochette sur cet ordinateur…"),
      note: tr("Pochette visible seulement sur cet ordinateur : Deezer ne permet pas de changer celle d'un MP3 déjà envoyé (l'app Deezer, le site et ton téléphone gardent l'ancienne). Pour la changer partout, réimporte le MP3 avec la nouvelle pochette.") });
    if (!r) return;
    try {
      // Champ vidé : l'artiste et l'album d'avant restent (Deezer refuse une modification sans eux).
      if (r.title !== t.title || (r.artist && r.artist !== t.artist) || (r.album && r.album !== t.album)) {
        await invoke("personal_update", { id: t.id, title: r.title, artist: r.artist || t.artist || "-", album: r.album || t.album || "MP3" });
      }
      if (r.reset) coverSet(mp3CoverKey(t.id), null);
      if (r.cover) {
        const data = await blobToDataUrl(r.cover);
        if (!data || !(await coverSet(mp3CoverKey(t.id), data))) {
          toast(tr("Pochette impossible à enregistrer : le disque est peut-être plein."));
          refreshMp3Page();
          return;
        }
      }
      toast(r.cover ? tr("MP3 modifié · pochette changée sur cet ordinateur seulement") : tr("MP3 modifié"));
      refreshMp3Page();
    } catch (e) { toast(tr("Modification impossible : {0}", friendly(e))); }
  }
  const deletingMp3 = new Set();
  async function deleteMp3(t) {
    if (deletingMp3.has(t.id)) return false;
    const yes = await askConfirm(tr("Supprimer « {0} » ?", t.title),
      tr("Le MP3 sera supprimé de ton compte Deezer (ici, sur ton téléphone et sur le site), et retiré de tes titres aimés et de tes playlists. Cette action est irréversible."), tr("Supprimer"), true);
    if (!yes) return false;
    if (deletingMp3.has(t.id)) return false;
    deletingMp3.add(t.id);
    toast(tr("Suppression du MP3…"));
    try {
      const everywhere = await invoke("personal_delete", { id: t.id });
      coverSet(mp3CoverKey(t.id), null);
      // Plus aimé : le cœur s'éteint partout (et une liste des titres aimés en retard ne le rallume pas).
      noteLikeEdit(t.id);
      if (liked.has(t.id)) { liked.delete(t.id); refreshHearts(); }
      if (lovedPage && alive(lovedPage.token)) lovedPage.drop(t.id);
      // Avant, un retrait raté restait caché derrière « MP3 supprimé ».
      toast(everywhere ? tr("MP3 supprimé") : tr("MP3 supprimé, mais peut-être encore dans une playlist ou tes titres aimés."));
      return true;
    } catch (e) { err(e); return false; } finally { deletingMp3.delete(t.id); }
  }
  const FLOW_CARD = { kind: "flow", id: 0, title: "Flow", subtitle: "", cover_url: null };
  // Flow en cours : sa carte sur l'accueil le montre (même petite vague que le titre en cours des listes, voir `playingMark`), et un
  // appui dessus met en pause ou reprend au lieu de relancer un nouveau Flow. Suivi ici : chaque lecture passe par `askPlay`.
  let flowOn = false;
  const paintFlow = () => {
    document.documentElement.classList.toggle("flow-on", flowOn);
    try { localStorage.setItem("flow_on", flowOn ? "1" : "0"); } catch { /* ignoré */ } // suivi par la fenêtre de l'icône (voir tray.js)
    paintSkips();
  };
  // Vagues sorties de l'écran en faisant défiler : arrêtées, comme sur iPhone. Avant, elles tournaient sans être vues.
  const onScreen = new IntersectionObserver((all) => all.forEach((x) => x.target.classList.toggle("unseen", !x.isIntersecting)));
  const watched = (el) => { onScreen.observe(el); return el; };

  // Change à chaque lecture demandée : l'échec d'une demande dépassée (Flow lent, puis un autre titre) n'affiche plus de
  // message pour une action abandonnée.
  let playAsk = 0;
  // Flow ou mix demandé à Deezer, pas encore arrivé : ce qui joue en attendant est-il un Flow ? (`null` : rien d'attendu)
  let flowBefore = null;
  // `name` : d'où vient la nouvelle file, montré dans la file d'attente (« de … »).
  let queueName = null;
  function askPlay(cmd, args, then, failed, name = null) {
    const mine = ++playAsk;
    const wasFlow = flowBefore ?? flowOn, wasName = queueName;
    if (cmd !== "queue_play") queueName = name;
    // Titre de la file : elle ne change pas, Flow non plus. Avant, il passait pour arrêté, et sa carte en relançait un nouveau.
    flowOn = cmd === "queue_play" ? wasFlow : cmd === "play_flow" || args?.from?.[0] === "flow"; // ou file du Flow reprise au lancement
    flowBefore = cmd === "play_flow" || cmd === "play_track_mix" ? wasFlow : null;
    paintFlow();
    return invoke(cmd, args).then((r) => {
      if (mine === playAsk) flowBefore = null;
      return then?.(r);
    }).catch((e) => {
      if (mine !== playAsk) return;
      flowBefore = null;
      flowOn = wasFlow; // lecture refusée : ce qui jouait continue
      queueName = wasName;
      paintFlow();
      if (failed) failed();
      err(e);
    });
  }

  function openCard(c) {
    // La dernière écoute affichée au lancement reste reprenable si le lancement échoue (elle est oubliée dès qu'un
    // titre démarre vraiment, voir « player://track »).
    // Flow déjà en cours : pause ou reprise (avant, un nouveau Flow repartait de zéro).
    if (c.kind === "flow") return flowOn && current ? togglePlay() : askPlay("play_flow");
    if (c.kind === "trackmix") return askPlay("play_track_mix", { id: c.id }, null, null, `Mix · ${c.title}`);
    if (c.kind === "mix") return go("collection", { kind: "mix", id: 0, key: c.key });
    if (c.kind === "channel") return go("page", { path: c.key, title: c.title });
    if (c.kind === "podcast") return go("podcast", { id: c.id });
    if (c.kind === "podcasts") return go("podcasts", {});
    return go("collection", { kind: c.kind, id: c.id });
  }

  function card(c, drag = false, onPick = null) {
    const own = customCover(c);
    const art = h("div", { class: "art" }, own ? h("img", { src: own, alt: "" }) : c.cover_url ? h("img", { src: c.cover_url, alt: "", loading: "lazy" })
      : c.kind === "loved" ? h("div", { class: "heart-art" }, iconEl("heart-fill")) : c.kind === "mp3" ? h("div", { class: "heart-art mp3-art" }, iconEl("music")) : c.kind === "podcasts" ? h("div", { class: "heart-art" }, iconEl("mic")) : c.kind === "flow" ? h("div", { class: "flow-art" }, iconEl("infinity"))
        : h("img", { src: FALLBACK_COVER, alt: "", loading: "lazy" }));
    if (c.kind === "flow") art.append(playingMark()); // montré seulement sur l'accueil, Flow en cours (voir style.css)
    // Mix à pochette en mosaïque (md5 « a-b-c », composée par le serveur d'images de Deezer) : son nom est écrit sur la bande
    // unie du haut, comme dans l'app officielle. Avant, cette bande restait vide.
    if (!own && c.kind === "mix" && (c.cover_url?.split("/").slice(-2, -1)[0] ?? "").includes("-")) {
      art.append(h("div", { class: "mix-name", "aria-hidden": "true" }, c.title));
    }
    const open = () => {
      if (onPick) onPick({ t: "card", c });
      openCard(c);
    };
    const main = h("button", { class: "card-main", onclick: open },
      art, h("div", { class: "t" }, titleOf(c)), h("div", { class: "s" }, subOf(c)));
    const el = h("div", { class: "card" + (c.kind === "artist" ? " round" : ""), "data-key": itemKey(c), oncontextmenu: (e) => showCtx(e, c, onPick) }, main);
    // Créé au premier survol (ou au clavier) : l'accueil a des dizaines de cartes, il s'affiche sans attendre ces boutons.
    if (PLAYABLE.has(c.kind)) {
      const add = () => {
        if (el.querySelector(".card-play")) return;
        const b = h("button", { class: "play-btn", "aria-label": tr("Lire « {0} »", titleOf(c)), onclick: () => { if (onPick) onPick({ t: "card", c }); playCard(c); } });
        setIcon(b, "play");
        el.append(h("div", { class: "card-play" }, b));
      };
      el.addEventListener("pointerenter", add, { once: true });
      el.addEventListener("focusin", add, { once: true });
    }
    return el;
  }
  // Bouton lecture d'une carte (au survol) : la page est lue dans son ordre de tri, sans l'ouvrir. Une autre lecture demandée
  // pendant le chargement l'emporte.
  const PLAYABLE = new Set(["playlist", "album", "loved", "mp3", "mix"]);
  let cardAsk = 0;
  async function playCard(c) {
    const mine = ++cardAsk, asked = playAsk;
    try {
      const page = c.kind === "mix" ? await invoke("open_mix", { key: c.key }) : await invoke("open_collection", { kind: c.kind, id: c.id });
      if (mine !== cardAsk || asked !== playAsk) return;
      if (!page.tracks.length) { toast(tr("Aucun titre à lire ici")); return; }
      await play(sorted(page.tracks, savedSort(page.kind, page.tracks.some((t) => t.added_at))), 0, playFrom(page));
    } catch (e) { if (mine === cardAsk) err(e); }
  }


  // Après un glissement : le relâchement ne doit pas déclencher l'ouverture de la carte.
  function swallowClick() {
    const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    window.addEventListener("click", swallow, true);
    setTimeout(() => window.removeEventListener("click", swallow, true), 0);
  }

  // Rangée horizontale qu'on attrape à la souris pour la faire défiler ; lâchée en mouvement, elle continue sur son élan. Au doigt
  // et au pavé tactile, le système le fait déjà. Rien n'est écouté hors d'un appui.
  function dragScroll(row) {
    let coast = 0;
    row.addEventListener("dragstart", (e) => e.preventDefault()); // sinon l'image partait avec la souris
    row.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.pointerType !== "mouse" || row.scrollWidth <= row.clientWidth) return;
      const x0 = e.clientX, left = row.scrollLeft, stop = new AbortController(), on = (type, f) => window.addEventListener(type, f, { signal: stop.signal });
      let moved = false, x = x0, at = e.timeStamp, speed = 0; // pixels par milliseconde
      const end = (ev) => {
        stop.abort();
        if (!moved) return;
        document.body.classList.remove("sorting");
        if (ev.type === "pointerup") swallowClick();
        if (ev.timeStamp - at > 60 || matchMedia("(prefers-reduced-motion: reduce)").matches) return; // immobile avant d'être lâchée
        let last = performance.now(), pos = row.scrollLeft;
        const step = (now) => {
          const dt = Math.min(now - last, 40);
          last = now; pos -= speed * dt; speed *= 0.996 ** dt; row.scrollLeft = pos;
          if (Math.abs(speed) > 0.03 && pos > 0 && pos < row.scrollWidth - row.clientWidth) coast = requestAnimationFrame(step);
        };
        coast = requestAnimationFrame(step);
        // Clic (une flèche de la rangée) ou molette : ils ont la main sur l'élan.
        for (const type of ["pointerdown", "wheel"]) window.addEventListener(type, () => cancelAnimationFrame(coast), { once: true, capture: true, passive: true });
      };
      on("pointermove", (ev) => {
        if (!ev.buttons) { end(ev); return; } // relâchée hors de la fenêtre
        if (!moved && Math.abs(ev.clientX - x0) < 7) return;
        if (!moved) { moved = true; document.body.classList.add("sorting"); }
        const dt = ev.timeStamp - at;
        if (dt > 0) { speed = speed * 0.4 + ((ev.clientX - x) / dt) * 0.6; x = ev.clientX; at = ev.timeStamp; }
        row.scrollLeft = left - (ev.clientX - x0);
      });
      on("pointerup", end); on("pointercancel", end); on("blur", end);
    });
  }

  // ---- Glisser-déposer maison (pointeur) : plus fiable que le glisser-déposer natif de la fenêtre sous Windows.
  // `container` contient des `.card` portant `data-key` ; `onMove(deKey, versKey, apres)` est appelé au relâchement.
  // `sel` et `scroller` : ce qui se glisse et ce qui défile (barre latérale : ses entrées, sa liste).
  function makeSortable(container, onMove, sel = ".card", scroller = $("view")) {
    let st = null;
    const items = () => [...container.querySelectorAll(`:scope > ${sel}`)];
    const clearMarks = () => container.querySelectorAll(".drop-before,.drop-after").forEach((x) => x.classList.remove("drop-before", "drop-after"));
    container.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const el = e.target.closest(sel);
      if (!el || el.parentElement !== container) return;
      st = { el, x0: e.clientX, y0: e.clientY, scroll0: scroller.scrollTop, end: scroller.scrollHeight - scroller.clientHeight, active: false, over: null, after: false };
    });
    // Les écouteurs sont posés sur le document : on les retire dès que la grille a quitté la page (sinon ils s'accumulent à chaque affichage).
    const detach = () => {
      document.removeEventListener("pointermove", moveH);
      document.removeEventListener("pointerup", upH);
      document.removeEventListener("pointercancel", cancelH);
    };
    const moveH = (e) => {
      if (!container.isConnected) { finish(e, false); detach(); return; }
      if (!st) return;
      if (!st.active) {
        if (Math.hypot(e.clientX - st.x0, e.clientY - st.y0) < 7) return;
        st.active = true;
        st.el.classList.add("dragging");
        document.body.classList.add("sorting");
      }
      st.el.style.setProperty("--dx", `${e.clientX - st.x0}px`);
      st.el.style.setProperty("--dy", `${e.clientY - st.y0 + (scroller.scrollTop - st.scroll0)}px`);
      // Défilement automatique près des bords de la zone.
      const vr = scroller.getBoundingClientRect(), edge = sel === ".card" ? 70 : 34;
      if (e.clientY < vr.top + edge) scroller.scrollBy({ top: -16, behavior: "instant" });
      else if (e.clientY > vr.bottom - edge && scroller.scrollTop < st.end) scroller.scrollBy({ top: 16, behavior: "instant" });
      // Cible : la carte sous le pointeur, sinon la plus proche.
      const others = items().filter((c) => c !== st.el);
      let over = document.elementFromPoint(e.clientX, e.clientY)?.closest(sel);
      if (!over || over.parentElement !== container || over === st.el) {
        let best = Infinity; over = null;
        for (const c of others) {
          const r = c.getBoundingClientRect();
          const d = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
          if (d < best) { best = d; over = c; }
        }
      }
      clearMarks();
      st.over = over;
      if (over) {
        const r = over.getBoundingClientRect();
        st.after = sel !== ".card" || container.classList.contains("as-list") ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2;
        over.classList.add(st.after ? "drop-after" : "drop-before");
      }
    };
    const finish = (e, apply) => {
      if (!st) return;
      const s = st; st = null;
      if (!s.active) return;
      s.el.classList.remove("dragging");
      s.el.style.removeProperty("--dx"); s.el.style.removeProperty("--dy");
      document.body.classList.remove("sorting");
      clearMarks();
      swallowClick();
      if (apply && s.over) onMove(s.el.dataset.key, s.over.dataset.key, s.after);
    };
    // Page redessinée pendant le glissement : le tri est annulé proprement (la page restait « en tri » : curseur, sélection).
    const upH = (e) => { if (!container.isConnected) { finish(e, false); detach(); return; } finish(e, true); };
    const cancelH = (e) => { if (!container.isConnected) { finish(e, false); detach(); return; } finish(e, false); };
    document.addEventListener("pointermove", moveH);
    document.addEventListener("pointerup", upH);
    document.addEventListener("pointercancel", cancelH);
  }

  // Déplace l'élément `from` avant/après l'élément `to` (clés) dans une liste de cartes.
  function moveByKey(list, from, to, after) {
    const i = list.findIndex((c) => itemKey(c) === from);
    if (i < 0 || from === to) return list;
    const next = [...list];
    const [item] = next.splice(i, 1);
    const j = next.findIndex((c) => itemKey(c) === to);
    next.splice(j < 0 ? next.length : after ? j + 1 : j, 0, item);
    return next;
  }

  // Ordre personnalisé d'un onglet de la Bibliothèque (mémorisé ; les nouveautés arrivent en tête).
  const libOrderKey = (tab) => `lib_order:${tab}`;
  function applyLibOrder(tab, cards) {
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem(libOrderKey(tab)) ?? "[]"); } catch { saved = []; }
    if (!Array.isArray(saved) || !saved.length) return cards;
    const rank = new Map(saved.map((k, i) => [k, i]));
    const known = cards.filter((c) => rank.has(itemKey(c))).sort((a, b) => rank.get(itemKey(a)) - rank.get(itemKey(b)));
    const fresh = cards.filter((c) => !rank.has(itemKey(c)));
    return [...fresh, ...known];
  }
  const saveLibOrder = (tab, cards) => { try { localStorage.setItem(libOrderKey(tab), JSON.stringify(cards.map(itemKey))); } catch { /* ignoré */ } };

  // Pochettes d'albums supprimées chez Deezer (son serveur d'images renvoie alors son image vide, grise) : vérifiées en
  // arrière-plan une fois affichées, et remplacées par la pochette actuelle de l'album. Chaque image n'est vérifiée
  // qu'une fois (retenue sur le disque), comme celles des titres.
  // Album déjà vérifié pendant cette session : pochette de remplacement, `null` si la sienne est bonne ou introuvable,
  // ou la vérification en cours (le même album affiché deux fois l'attend au lieu de rester gris).
  // (avant : chaque affichage de l'accueil, d'une recherche ou d'un retour redemandait tout à Deezer).
  const albumCoverChecked = new Map();
  function repairAlbumCovers(cards, apply) {
    const ok = cards.filter((c) => c.kind === "album" && c.id > 0 && c.cover_url && !customCover(c));
    // Identifiant négatif = carte d'album pour `check_covers`.
    const todo = [...new Map(ok.filter((c) => !albumCoverChecked.has(c.id)).map((c) => [c.id, { id: -c.id, cover_url: c.cover_url, album_id: c.id }])).values()];
    if (todo.length) {
      const req = invoke("check_covers", { items: todo }).then((fixes) => new Map(fixes.map((f) => [-f.id, f.cover_url])));
      for (const it of todo) {
        albumCoverChecked.set(it.album_id, req.then((m) => m.get(it.album_id) ?? null));
        req.then((m) => albumCoverChecked.set(it.album_id, m.get(it.album_id) ?? null), () => albumCoverChecked.delete(it.album_id));
      }
    }
    for (const c of ok) {
      Promise.resolve(albumCoverChecked.get(c.id)).then((fixed) => {
        if (!fixed) return;
        // Même taille que l'image d'origine (la pochette réparée gardée vient peut-être d'un autre endroit).
        const sized = fixed.replace(/\/\d+x\d+-/, c.cover_url.match(/\/\d+x\d+-/)?.[0] ?? "$&");
        if (sized !== c.cover_url) { c.cover_url = sized; apply(c); }
      }, () => {});
    }
  }

  function shelf(title, cards, rowClass = "", drag = false, onPick = null) {
    if (!cards.length) return null;
    const row = h("div", { class: `row ${rowClass}`.trim() }, cards.map((c) => card(c, drag, onPick)));
    repairAlbumCovers(cards, (c) => {
      row.querySelectorAll(`.card[data-key="${CSS.escape(itemKey(c))}"] .art img`).forEach((img) => { img.src = c.cover_url; });
    });
    if (drag) {
      makeSortable(row, (from, to, after) => {
        homeItems = moveByKey(homeItems, from, to, after);
        saveHome();
        renderHomeItems();
      });
    } else dragScroll(row);
    return h("section", { class: "shelf fade-in" }, title ? shelfHead(title, row) : null, row);
  }
  // Titre d'une rangée, et deux flèches pour la faire défiler à la souris (au survol ; éteintes au bout). Avant, sans molette
  // horizontale ni pavé tactile, la fin d'une rangée était difficile à atteindre.
  function shelfHead(title, row) {
    const arrow = (icon, label, way) => {
      const b = h("button", { class: "icon-btn", tabindex: "-1", "aria-label": label, onclick: () => row.scrollBy({ left: way * row.clientWidth * 0.8, behavior: "smooth" }) });
      setIcon(b, icon);
      return b;
    };
    const prev = arrow("chevron-left", tr("Défiler vers la gauche"), -1), next = arrow("chevron-right", tr("Défiler vers la droite"), 1);
    const nav = h("div", { class: "shelf-nav" }, prev, next);
    const update = () => {
      const end = row.scrollWidth - row.clientWidth;
      nav.classList.toggle("on", end > 4);
      prev.disabled = row.scrollLeft < 4;
      next.disabled = row.scrollLeft > end - 4;
    };
    row.addEventListener("scroll", update, { passive: true });
    const head = h("div", { class: "shelf-head" }, h("h2", {}, title), nav);
    // Mesuré au survol de la rangée seulement : rien à calculer pendant l'affichage de la page.
    queueMicrotask(() => head.parentElement?.addEventListener("pointerenter", update));
    return head;
  }

  // Bouton « … » d'une ligne de titre : même menu que le clic droit.
  function moreBtn(t, menu = () => trackMenu(t)) {
    const b = h("button", { class: "row-more", "aria-label": tr("Plus d'options"), "aria-haspopup": "true",
      onclick: (e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); showMenu(e, menu(), { x: r.right, y: r.bottom + 4 }); } });
    setIcon(b, "more");
    return b;
  }

  function heart(t) {
    const id = t.id;
    const b = h("button", { class: "heart" + (liked.has(id) ? " on" : ""), "data-id": id, "aria-label": tr("Aimer"),
      onclick: (e) => { e.stopPropagation(); toggleLike(id, t); } });
    setIcon(b, liked.has(id) ? "heart-fill" : "heart");
    return b;
  }

  // Numéro du dernier appui sur « j'aime » de chaque titre : un envoi refusé ne défait l'affichage que s'il est le
  // dernier (sinon il effaçait le choix plus récent, pourtant bien enregistré chez Deezer).
  const likeGen = new Map();
  // Ce que Deezer a vraiment pour un cœur dont un envoi est en cours : un échec remet cet état. Avant, il remettait l'inverse
  // de son clic : deux clics rapides refusés tous les deux (réseau coupé) laissaient un cœur plein sur un titre jamais aimé.
  const heartsSent = new Map(); // clé → { real, pending }
  function heartSending(key, now) {
    const s = heartsSent.get(key) ?? { real: now, pending: 0 };
    s.pending++;
    heartsSent.set(key, s);
  }
  // Envoi terminé (`accepted` : état accepté par Deezer, absent s'il a refusé). Rend l'état à remettre, sinon `null`.
  function heartSent(key, accepted) {
    const s = heartsSent.get(key);
    if (!s) return null;
    s.pending--;
    if (accepted !== undefined) s.real = accepted;
    if (s.pending) return null;
    heartsSent.delete(key);
    return accepted === undefined ? s.real : null;
  }
  async function toggleLike(id, track) {
    if (id >= EPISODE_BASE) return; // pas de « J'aime » pour un épisode de podcast
    const want = !liked.has(id);
    noteLikeEdit(id);
    const gen = (likeGen.get(id) ?? 0) + 1;
    likeGen.set(id, gen);
    heartSending(`track:${id}`, !want);
    want ? liked.add(id) : liked.delete(id);
    refreshHearts();
    // « Titres aimés » affichés : le titre y arrive aussitôt (retiré si Deezer refuse). Avant, seulement une fois la page rouverte.
    if (want && lovedPage && alive(lovedPage.token)) lovedPage.add(track);
    try {
      await invoke("set_liked", { id, liked: want });
      heartSent(`track:${id}`, want);
      // « Titres aimés » affichés : le titre disparaît aussitôt (sauf s'il a été réaimé entre-temps).
      if (!want && likeGen.get(id) === gen && lovedPage && alive(lovedPage.token)) lovedPage.drop(id);
    }
    catch (e) {
      const real = heartSent(`track:${id}`);
      if (real !== null) {
        real ? liked.add(id) : liked.delete(id);
        refreshHearts();
        if (!real && lovedPage && alive(lovedPage.token)) lovedPage.drop(id);
      }
      err(e);
    } finally {
      noteLikeEdit(id); // réponse arrivée : une liste demandée avant reste dépassée pour ce titre
    }
  }
  let lovedPage = null; // { token, drop, add } tant que la page « Titres aimés » est affichée

  function refreshHearts() {
    document.querySelectorAll(".heart").forEach((b) => {
      const on = liked.has(Number(b.dataset.id));
      b.classList.toggle("on", on);
      setIcon(b, on ? "heart-fill" : "heart");
    });
    refreshFullHeart();
  }
  // ---- « Je n'aime pas », en Flow : titre suivant tout de suite, et Deezer ne recommande plus ce titre, ou cet artiste.
  // Titres refusés : toute la liste est partagée avec la fenêtre de l'icône par le stockage (elle est recréée à chaque ouverture ou
  // presque). Avant, seul le dernier refus passait : son pouce restait éteint sur un titre refusé ici, et un clic le refusait encore.
  const disliked = new Set();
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
  function clearDisliked() {
    disliked.clear();
    try { localStorage.removeItem("flow_bans"); } catch { /* ignoré */ }
  }
  function paintDislike() {
    for (const b of [$("fdislike"), $("bdislike")]) {
      b.classList.toggle("on", !!current && disliked.has(current.id));
      b.disabled = !(current?.id > 0); // MP3 importé
    }
  }
  let refusing = false; // double-clic : refus et annulation partaient ensemble, sans ordre garanti chez Deezer
  // Revenu sur le titre, un second clic annule le refus.
  async function toggleDislike(t) {
    if (refusing) return;
    refusing = true;
    const banned = !disliked.has(t.id);
    markDisliked(t.id, banned);
    // Flow déjà passé au titre suivant pendant que le menu était ouvert : rien à sauter.
    if (banned && current?.id === t.id) invoke("next").catch(err);
    try {
      await invoke("ban", { id: t.id, artist: false, banned });
      toast(banned ? tr("Flow ne proposera plus ce titre") : tr("Flow pourra reproposer ce titre"));
    } catch (e) { markDisliked(t.id, !banned); err(e); }
    refusing = false;
  }
  const creditedArtists = (t) => {
    const known = (t.artists || []).filter((a) => a.id);
    return known.length || !t.artist_id ? known : [{ id: t.artist_id, name: t.artist }];
  };
  async function refuseArtist(a) {
    const his = (t) => creditedArtists(t).some((x) => x.id === a.id);
    // Au premier titre d'un autre artiste, choisi dans la file. Pas d'après `current` une fois la suite renouvelée : le nouveau
    // titre, encore en chargement, n'y est pas, et il serait sauté aussi.
    if (current && his(current)) {
      const to = queueTracks.findIndex((t, i) => i > queueIndex && !his(t));
      (to < 0 ? invoke("next") : invoke("queue_play", { index: to, id: queueTracks[to].id })).catch(err);
    }
    try {
      await invoke("ban", { id: a.id, artist: true, banned: true });
      toast(tr("Flow ne proposera plus {0}", a.name));
    } catch (e) { err(e); return; }
    if (!flowOn) return;
    // Sans réponse : l'artiste est refusé quand même, seuls les quelques titres déjà reçus restent.
    invoke("renew_flow").catch(logErr);
  }
  const refuseArtists = (t) => creditedArtists(t).map((a) => ({ label: a.name, onclick: () => refuseArtist(a) }));

  // Cœur du grand lecteur seulement (changement de titre : les cœurs des lignes ne changent pas).
  function refreshFullHeart() {
    paintDislike();
    const fh = $("fheart");
    if (current) { fh.dataset.id = current.id; const on = liked.has(current.id); setIcon(fh, on ? "heart-fill" : "heart"); fh.classList.toggle("on", on); }
  }

  // « 2025-05-16 » -> « 16 mai 2025 » ; année seule si le jour est inconnu ; « Aujourd'hui » / « Hier » pour les sorties récentes.
  const MOIS = LANG === "fr" ? ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]
    : ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function fmtDate(d) {
    const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/.exec(d || "");
    if (!m) return "";
    const [, y, mo, da] = m;
    if (!mo || mo === "00") return y;
    // Sortie du jour ou de la veille : un mot plutôt qu'une date.
    if (da && da !== "00") {
      const iso = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
      const now = new Date(), yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
      const key = `${y}-${mo}-${da}`;
      if (key === iso(now)) return tr("Aujourd'hui");
      if (key === iso(yest)) return tr("Hier");
    }
    return `${da && da !== "00" ? `${Number(da)} ` : ""}${MOIS[Number(mo) - 1] ?? ""} ${y}`.trim();
  }

  // Complète les dates de sortie manquantes (la plupart des pages Deezer ne les donnent pas) sans retarder l'affichage de la liste.
  function fillDates(tracks, box) {
    const missing = [...new Set(tracks.filter((t) => !t.release_date).map((t) => t.id))];
    if (!missing.length) return;
    invoke("track_dates", { ids: missing }).then((dates) => {
      for (const t of tracks) if (!t.release_date && dates[t.id]) t.release_date = dates[t.id];
      if (!box.isConnected) return;
      box.querySelectorAll(".track").forEach((row) => {
        const d = dates[row.dataset.tid];
        const cell = row.querySelector(".tdate");
        if (d && cell && !cell.textContent) { cell.textContent = fmtDate(d); cell.title = tr("Date de sortie : {0}", d); }
        if (d && row.classList.contains("unavail")) {
          const t = tracks.find((x) => String(x.id) === row.dataset.tid);
          const ts = row.querySelector(".ts");
          if (t && ts) { ts.textContent = unavailableLabel(t); row.title = unavailableLabel(t); }
        }
      });
    }).catch(() => {});
  }

  // Un seul comparateur pour les tris alphabétiques : `localeCompare(…, "fr")` en recrée un à chaque comparaison sur
  // Mac (des dizaines de milliers pour trier une grande liste, jusqu'à une seconde de blocage).
  const frColl = new Intl.Collator("fr");
  const norm = (x) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  function trackList(tracks, queue = tracks, onPick = null, extra = null, from = null, pick = null) {
    const box = trackListBox(tracks, queue, onPick, extra, from, pick);
    fillDates(tracks, box);
    checkCovers(tracks, box);
    return box;
  }

  // Pochettes supprimées chez Deezer : vérifiées en arrière-plan une fois la liste affichée (chaque image une seule
  // fois), et remplacées dans les lignes sans recharger la page.
  function checkCovers(tracks, box) {
    const items = tracks.filter((t) => t.cover_url && t.id > 0).map((t) => ({ id: t.id, cover_url: t.cover_url, album_id: t.album_id ?? 0 }));
    if (!items.length) return;
    invoke("check_covers", { items }).then((fixes) => {
      for (const f of fixes) {
        tracks.filter((t) => t.id === f.id).forEach((t) => { t.cover_url = f.cover_url; });
        box.querySelectorAll(`.track[data-tid="${f.id}"] img`).forEach((img) => { img.src = f.cover_url; });
      }
    }).catch(() => {}); // sans réseau : les pochettes restent comme elles sont
  }

  // Titre pas encore sorti, ou retiré, sans édition de remplacement : grisé, et un clic ne fait rien.
  const unavailable = (t) => !!t.restricted && !t.fallback_id;
  // « Sortie le 21 nov. 2026 » pour un titre annoncé, « Indisponible » pour un titre retiré.
  function unavailableLabel(t) {
    const d = /^\d{4}-\d{2}-\d{2}/.exec(t.release_date || "")?.[0];
    const today = new Date();
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    return d && d > iso ? tr("Sortie le {0}", fmtDate(d)) : tr("Indisponible");
  }

  // Album dans son ordre : numéro devant chaque titre (de 1 à chaque CD) et « CD 1 », « CD 2 »… au-dessus de chaque CD
  // s'il y en a plusieurs, comme dans l'app Deezer. CD inconnu pour certains titres : une seule numérotation, sans CD.
  function numberDiscs(box, tracks) {
    const disks = new Set(tracks.map((t) => t.disk ?? 0));
    const split = disks.size > 1 && !disks.has(0);
    const counts = new Map();
    [...box.children].forEach((row, i) => {
      const d = split ? tracks[i].disk : 0;
      const n = (counts.get(d) ?? 0) + 1;
      counts.set(d, n);
      row.querySelector(".tt > span").textContent = `${n}. ${tracks[i].title}`;
      if (split && n === 1) row.before(h("h3", { class: "disc" }, `CD ${d}`));
    });
  }

  // Sélection de plusieurs titres d'une page : « Sélectionner », ou Ctrl/⌘ + clic et Maj + clic comme dans l'explorateur de fichiers.
  // Une barre d'actions au-dessus du lecteur agit sur les titres cochés, dans l'ordre affiché. Les ronds sont dessinés par le
  // style de la liste : cocher un titre ne refait aucune ligne.
  let picking = null; // sélection en cours sur la page affichée
  function trackPicker({ host, order, loved, remove }) {
    const ids = new Set();
    let bar = null, last = null;
    // La liste est parcourue une seule fois. Avant, une fois par titre : « Tout cocher » figeait une longue liste.
    const mark = (list, on) => {
      const which = new Set(list);
      which.forEach((id) => (on ? ids.add(id) : ids.delete(id)));
      host.querySelectorAll(".track").forEach((r) => { if (which.has(Number(r.dataset.tid))) { r.classList.toggle("picked", on); r.setAttribute("aria-selected", String(on)); } });
    };
    const shown = () => [...host.querySelectorAll(".track")].filter((r) => !r.hidden).map((r) => Number(r.dataset.tid));
    const picked = () => { const left = new Set(ids); return order().filter((t) => left.delete(t.id)); }; // un titre deux fois dans la liste : une seule fois
    const button = (icon, label, onclick, cls = "") => h("button", { type: "button", class: `pick-btn ${cls}`.trim(), title: label, "aria-label": label, disabled: !ids.size, onclick }, iconEl(icon), h("span", {}, label));
    const paint = () => {
      const list = picked(), n = list.length, allLiked = n > 0 && list.every((t) => liked.has(t.id));
      const ask = (title, f) => async () => { if (await askConfirm(title, n > 1 ? tr("{0} titres sont concernés.", n) : tr("1 titre est concerné."), tr("Retirer"), true)) { me.stop(); f(); } };
      const unlike = ask(tr("Retirer des titres aimés ?"), () => likeMany(list, false));
      bar.replaceChildren(...[
        h("button", { type: "button", class: "icon-btn", "aria-label": tr("Terminer la sélection"), title: tr("Terminer la sélection"), onclick: () => me.stop() }, iconEl("x")),
        h("span", { class: "pick-count" }, n > 1 ? tr("{0} titres", n) : n ? tr("1 titre") : tr("Aucun titre")),
        h("button", { type: "button", class: "mini-link", onclick: () => me.all() }, shown().every((id) => ids.has(id)) ? tr("Tout décocher") : tr("Tout cocher")),
        h("span", { class: "pick-sep" }),
        button("play-next", tr("Lire ensuite"), () => {
          const ready = list.filter((t) => !unavailable(t));
          me.stop();
          if (ready.length) queueAdd(...ready); else toast(tr("Aucun de ces titres n'est encore disponible"));
        }),
        button("list-plus", tr("Ajouter à une playlist"), async (e) => {
          e.stopPropagation(); // avant, ce même clic, arrivé à la page, refermait le menu aussitôt ouvert
          const at = e.currentTarget.getBoundingClientRect(), x = at.left, y = at.top - 8;
          try {
            const items = await playlistChoices(list.map((t) => t.id), () => me.stop());
            if (picking === me) showMenu({ preventDefault() {}, currentTarget: bar, clientX: x, clientY: y }, items, { x, y });
          } catch (er) { err(er); }
        }),
        loved ? null : allLiked ? button("heart-fill", tr("Ne plus aimer"), unlike) : button("heart", tr("Aimer"), () => { me.stop(); likeMany(list, true); }),
        loved ? button("minus-circle", tr("Retirer"), unlike, "danger") : remove ? button("minus-circle", tr("Retirer"), ask(tr("Retirer de la playlist ?"), () => remove(list.map((t) => t.id))), "danger") : null,
      ].filter(Boolean));
    };
    const me = {
      on: false,
      start() {
        if (me.on) return;
        picking?.stop();
        picking = me; me.on = true; last = null;
        bar = h("div", { class: "pick-bar", role: "toolbar", "aria-label": tr("Titres sélectionnés") });
        host.classList.add("picking");
        $("floats").append(bar);
        paint();
      },
      stop() {
        if (!me.on) return;
        picking = null; me.on = false;
        mark(ids, false);
        host.classList.remove("picking");
        bar.remove();
      },
      all() { const list = shown(), on = !list.every((id) => ids.has(id)); mark(list, on); paint(); },
      click(id, range) {
        me.start();
        const list = shown(), a = list.indexOf(last), b = list.indexOf(id);
        // Maj : tous les titres entre le dernier cliqué et celui-ci.
        if (range && a >= 0) mark(list.slice(Math.min(a, b), Math.max(a, b) + 1), true); else mark([id], !ids.has(id));
        last = id;
        paint();
      },
    };
    return me;
  }
  // Plusieurs titres aimés, ou plus aimés : quatre envois à la fois, arrêtés au premier refus de Deezer.
  async function likeMany(tracks, want) {
    const gen = profileGen, todo = tracks.filter((t) => liked.has(t.id) !== want && t.id < EPISODE_BASE);
    for (let i = 0; i < todo.length && gen === profileGen; i += 4) {
      const group = todo.slice(i, i + 4);
      await Promise.all(group.map((t) => toggleLike(t.id, t)));
      if (group.some((t) => liked.has(t.id) !== want)) return;
    }
    if (gen === profileGen && todo.length > 1) toast(want ? tr("{0} titres ajoutés à tes titres aimés", todo.length) : tr("{0} titres retirés de tes titres aimés", todo.length));
  }

  // « Ranger les titres » d'une de ses playlists : une liste à glisser (ou flèches haut et bas du clavier). Rien ne part chez Deezer
  // avant « Enregistrer ».
  function openPlaylistOrder(c, onDone) {
    let entries = c.tracks.map((t, i) => ({ key: String(i), t })); // sa place de départ : un même titre peut y être deux fois
    const list = h("div", { class: "refused order-list" });
    const moved = () => entries.some((e, i) => e.key !== String(i));
    const save = h("button", { type: "button", class: "btn primary", disabled: true, onclick: () => { close(); onDone(entries.map((e) => e.t)); } }, tr("Enregistrer"));
    const at = (key) => entries.findIndex((e) => e.key === key);
    const row = (key) => list.querySelector(`[data-key="${key}"]`);
    const move = (from, to, after) => {
      if (from === to) return;
      const [e] = entries.splice(at(from), 1);
      entries.splice(at(to) + (after ? 1 : 0), 0, e);
      row(to)[after ? "after" : "before"](row(from));
      save.disabled = !moved();
    };
    list.append(...entries.map(({ key, t }) => h("div", { class: "dz-row order-row", "data-key": key, tabindex: "0",
      onkeydown: (e) => {
        const way = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0, next = way && entries[at(key) + way];
        if (!way) return;
        e.preventDefault(); e.stopPropagation(); // avant, le volume changeait aussi
        if (next) { move(key, next.key, way > 0); row(key).focus(); }
      } },
      iconEl("grip", "grip"), h("img", { class: "dz-thumb", src: trackCover(t) ?? FALLBACK_COVER, alt: "", loading: "lazy", decoding: "async" }),
      h("span", { class: "dz-name" }, t.title, h("small", {}, t.artist)))));
    makeSortable(list, move, ".order-row", list);
    const close = openDialog(tr("Ranger les titres"), list, { actions: [save], stay: moved });
  }

  // Titre en cours : sa pochette assombrie et une petite vague à la couleur du thème, comme sur iPhone (figée en pause).
  const playingMark = () => watched(h("span", { class: "hist-on" }, h("span", { class: "eq wave" + (anchor && anchor.playing ? "" : " paused") }, h("i"), h("i"), h("i"), h("i"), h("i"))));

  function trackListBox(tracks, queue, onPick, extra, from = null, pick = null) {
    return h("div", { class: "tracks", role: "list" }, tracks.map((t) => {
      const off = unavailable(t);
      // Dans la recherche, une action du menu du titre l'ajoute aussi à l'historique.
      const playFrom = Array.isArray(queue) && queue.length > 1 ? () => continueFrom(queue, queue.indexOf(t), from) : null;
      const base = () => (extra ? [...trackMenu(t, playFrom), ...extra(t)] : trackMenu(t, playFrom));
      const menu = () => (onPick ? withPick(base(), (as) => onPick(as ?? { t: "track", track: t })) : base());
      // Ligne : un élément de liste qu'on peut sélectionner (Entrée / Espace = lecture), pas un bouton. Dans un bouton,
      // le cœur et le « … » étaient invisibles pour les lecteurs d'écran (le contenu d'un bouton est lu comme du texte).
      return h("div", { class: "track" + (current && current.id === t.id ? " active" : "") + (off ? " unavail" : ""), "data-tid": t.id,
        role: "listitem", tabindex: "0", "aria-disabled": off ? "true" : null,
        title: off ? unavailableLabel(t) : null,
        onkeydown: (e) => {
          // Arrêtée ici : avant, l'écouteur global recevait aussi l'Espace et faisait pause/lecture en plus du clic.
          if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) { e.preventDefault(); e.stopPropagation(); e.currentTarget.click(); }
        },
        // Sur le titre en cours, un clic met en pause / reprend au lieu de relancer depuis le début.
        onclick: (e) => {
          if (pick && (pick.on || e.ctrlKey || e.metaKey || e.shiftKey)) { pick.click(t.id, e.shiftKey); return; }
          if (off) return;
          if (onPick) onPick({ t: "track", track: t });
          // `queue` peut aussi être la façon de lancer le titre (recherche, voir `playWithMix`).
          current && current.id === t.id ? togglePlay() : typeof queue === "function" ? queue(t) : play(queue, queue.indexOf(t), from);
        },
        oncontextmenu: (e) => showMenu(e, menu()) },
        h("div", { class: "t-art" },
          h("img", { src: trackCover(t) ?? FALLBACK_COVER, alt: "", loading: "lazy" }),
          iconEl("play", "t-play"), current?.id === t.id ? playingMark() : null),
        h("div", { style: "min-width:0" }, h("div", { class: t.explicit ? "tt with-xp" : "tt" }, h("span", {}, t.title), explicitMark(t)), h("div", { class: "ts" }, off ? unavailableLabel(t) : `${t.artist} · ${t.album}`)),
        h("span", { class: "tdate", title: t.release_date ? tr("Date de sortie : {0}", t.release_date) : "" }, fmtDate(t.release_date)),
        h("span", { class: "td" }, fmt(t.duration_s * 1000)),
        heart(t), moreBtn(t, menu));
    }));
  }

  // Icône lecture/pause affichée sur la pochette au survol : pause pour le titre en cours de lecture.
  // Seulement les lignes concernées : celles qui montrent « pause » et celles du titre en cours. Avant, toutes les lignes
  // de la page étaient parcourues, plusieurs fois par changement de titre ou par pause (une liste de 3 000 titres).
  function refreshRowIcons() {
    // Vague ajoutée à la ligne qui devient celle du titre en cours, et seulement à elle (jusqu'à 3 000 lignes dans la page).
    document.querySelectorAll(".track.active > .t-art:not(:has(.hist-on))").forEach((a) => a.append(playingMark()));
    const playingId = current && anchor && anchor.playing ? current.id : null;
    document.querySelectorAll('.track .t-play[data-icon="pause"]').forEach((ico) => {
      if (Number(ico.closest(".track").dataset.tid) !== playingId) setIcon(ico, "play");
    });
    if (playingId === null) return;
    document.querySelectorAll(`.track[data-tid="${playingId}"] .t-play`).forEach((ico) => {
      if (ico.dataset.icon !== "pause") setIcon(ico, "pause");
    });
  }

  // Tris : nom, comparateur, puis le nom des deux sens. « - » à la fin de la clé gardée : le second sens. Avant, un seul sens,
  // sauf pour les dates, qui prenaient deux lignes du menu chacune.
  // Date inconnue (0 ou vide) : à la fin dans les deux sens.
  const byDate = (of) => (a, b, way) => { const x = of(a), y = of(b); return !x || !y ? (x ? -1 : y ? 1 : 0) : (x < y ? 1 : x > y ? -1 : 0) * way; };
  const byText = (of) => (a, b, way) => frColl.compare(of(a), of(b)) * way;
  const SORTS = {
    original: [tr("Ordre d'origine"), null, tr("Ordre normal"), tr("Ordre inversé")],
    added: [tr("Date d'ajout"), byDate((t) => t.added_at), tr("Récents d'abord"), tr("Anciens d'abord")],
    release: [tr("Date de sortie"), byDate((t) => t.release_date), tr("Récents d'abord"), tr("Anciens d'abord")],
    title: [tr("Titre"), byText((t) => t.title), tr("De A à Z"), tr("De Z à A")],
    artist: [tr("Artiste"), (a, b, way) => frColl.compare(a.artist, b.artist) * way || frColl.compare(a.title, b.title), tr("De A à Z"), tr("De Z à A")],
    album: ["Album", byText((t) => t.album), tr("De A à Z"), tr("De Z à A")],
    duration: [tr("Durée"), (a, b, way) => (a.duration_s - b.duration_s) * way, tr("Courts d'abord"), tr("Longs d'abord")],
  };
  const sortOf = (key) => [key.replace("-", ""), key.endsWith("-")]; // [critère, second sens]
  // `dated` : les titres de la liste portent une date d'ajout (playlists) : le tri par date d'ajout est alors proposé.
  const sortKeysFor = (kind, dated = false) => [...(kind === "loved" ? ["added"] : dated ? ["original", "added"] : ["original"]), "release", "title", "artist", "album", "duration"];
  const OLD_SORTS = { date_desc: "added", date_asc: "added-", release_desc: "release", release_asc: "release-" }; // clés des versions d'avant
  function savedSort(kind, dated = false) {
    let v = null;
    try { v = localStorage.getItem(`sort:${kind}`); } catch { /* ignoré */ }
    v = OLD_SORTS[v] ?? v;
    return v && sortKeysFor(kind, dated).includes(sortOf(v)[0]) ? v : kind === "loved" ? "added" : "original";
  }
  const sorted = (tracks, key) => {
    const [by, back] = sortOf(key), cmp = SORTS[by][1];
    return cmp ? [...tracks].sort((a, b) => cmp(a, b, back ? -1 : 1)) : back ? [...tracks].reverse() : tracks;
  };

  // Titres pas encore sortis ou retirés : retirés de la file jouée (ils ne se lancent pas) ; on part du premier titre
  // lisible à partir de celui demandé.
  // `from` : page d'où la lecture part (voir `playFrom`), envoyée à Deezer avec chaque écoute.
  const play = (tracks, index, from = null) => {
    if (tracks.some(unavailable)) {
      const order = [...tracks.slice(index), ...tracks.slice(0, index)];
      const start = order.find((t) => !unavailable(t));
      if (!start) { toast(tr("Aucun de ces titres n'est encore disponible")); return Promise.resolve(); }
      tracks = tracks.filter((t) => !unavailable(t));
      index = tracks.indexOf(start);
    }
    pendingRestore = null;
    return resumeEpisodes(tracks).then(() => askPlay("play_queue", { tracks, index, from: from?.ctx ?? null }, null, null, from?.name));
  };
  // Recherche : le titre choisi seul, puis son mix (titres du même style) une fois lancé, comme l'app Deezer. Avant, la
  // suite était les autres résultats, qui ont seulement un nom proche. Mix introuvable : le titre joue seul.
  // « Lire à partir de » : le titre en cours continue, puis la liste à partir de `index`, dans l'ordre (la suite de la file
  // est remplacée). Rien en cours, ou dernière écoute pas encore relancée : la liste est lancée là.
  const continueFrom = (tracks, index, from = null) => {
    if (!current || pendingRestore) return play(tracks, index, from);
    const rest = tracks.slice(index).filter((t) => !unavailable(t));
    if (!rest.length) return Promise.resolve();
    const mine = ++playAsk; // un mix encore attendu est abandonné : son échec ne rallume plus la carte Flow
    return resumeEpisodes(rest).then(() => invoke("continue_with", { tracks: rest, from: from?.ctx ?? null })).then(() => {
      // Le lecteur arrête Flow. Avant, sa carte restait allumée et mettait en pause au lieu de le relancer.
      if (mine === playAsk) { flowOn = false; flowBefore = null; queueName = from?.name ?? null; paintFlow(); }
      toast(tr("Ensuite : {0}", rest[0].title));
    }).catch(err);
  };
  const playWithMix = (t) => {
    pendingRestore = null;
    // Épisode de podcast : il reprend où il en était, sans mix. Avant, relancé d'ici, il repartait de zéro et sa position était perdue.
    const mix = isEpisode(t) ? undefined : () => invoke("follow_with_mix", { id: t.id }).catch(() => {});
    return resumeEpisodes([t]).then(() => askPlay("play_queue", { tracks: [t], index: 0 }, mix, null, mix ? `Mix · ${t.title}` : null));
  };

  // ------------------------------------------------------------ navigation
  // Où en est l'utilisateur (vue, paramètres, défilement) : sauvegardé pour la réouverture de la fenêtre.
  let pendingScroll = 0, restoreNav = null, uiReopened = false;
  let startPage = "home"; // Réglages › Apparence : page montrée au lancement
  try { startPage = localStorage.getItem("start_page") ?? "home"; } catch { /* ignoré */ }
  function saveNav() {
    if ($("app").hidden || !stack.length) return;
    try { localStorage.setItem("nav", JSON.stringify({ stack: stack.slice(-20), scroll: Math.round($("view").scrollTop) })); } catch { /* ignoré */ }
  }
  let navTimer;
  $("view").addEventListener("scroll", () => { clearTimeout(navTimer); navTimer = setTimeout(saveNav, 400); }, { passive: true });
  window.addEventListener("pagehide", saveNav);
  window.addEventListener("beforeunload", saveNav);

  // Retour en arrière : la page précédente revient à sa position, et une page d'artiste ou d'album vue il y a peu est
  // réaffichée telle quelle au lieu d'être redemandée à Deezer (avant : un délai, puis tout en haut de la page).
  let viaBack = false;
  const backCache = new Map();
  const backKey = (p) => `${profileGen}:${p.kind}:${p.id ?? ""}:${p.key ?? ""}`;
  // Playlist modifiée hors de sa page (titres ajoutés, nom, pochette) : sa page gardée n'est plus à jour.
  const forgetPlaylistPages = () => { for (const k of backCache.keys()) if (k.includes(":playlist:")) backCache.delete(k); };

  function go(view, params = {}, push = true) {
    const fromBack = viaBack;
    viaBack = false;
    if (push && stack.length) stack[stack.length - 1].scroll = Math.round($("view").scrollTop);
    if (push) stack.push({ view, params });
    // Défilement à remettre pour CETTE navigation (une autre lancée entre-temps ne le prend ni ne l'efface).
    const want = fromBack ? (stack[stack.length - 1].scroll || 0) : pendingScroll;
    pendingScroll = 0;
    const entry = stack[stack.length - 1];
    saveNav();
    $("back").hidden = stack.length < 2;
    markSide();
    const token = ++renderToken;
    picking?.stop();
    const root = $("view");
    // Page de titres : sa forme en attendant Deezer, montrée seulement si l'attente se voit (voir `.skel`). Avant, une page vide.
    root.replaceChildren(...(entry.view === "collection" ? [h("div", { class: "skel" + (params.kind === "artist" ? " round" : ""), "aria-hidden": "true" },
      h("div", { class: "skel-head" }, h("i"), h("div", {}, h("i"), h("i"))), ...Array.from({ length: 6 }, () => h("div", { class: "skel-row" }, h("i"), h("i"))))] : []));
    root.scrollTop = 0;
    const r = { home, search, library, collection, page, settings, podcast, podcasts }[entry.view];
    Promise.resolve().then(() => r(root, entry.params, token, fromBack, want))
      // Sans animation (le défilement doux de la page partait du haut).
      .then((rest) => {
        if (!want || !alive(token)) return;
        const put = () => root.scrollTo({ top: want, behavior: "instant" });
        put();
        // Accueil encore trop court (recommandations en route) : sa place est retrouvée à leur arrivée, sauf si on a défilé
        // entre-temps. Avant, il restait en haut.
        const at = root.scrollTop;
        if (at < want - 1) rest?.loaded?.then(() => { if (alive(token) && root.scrollTop === at) put(); });
      })
      .catch((e) => {
        if (token !== renderToken) return;
        // Page vide ou en chargement : on affiche l'erreur avec un bouton pour réessayer (sinon on garde ce qui est déjà
        // affiché, avec une bulle). Avant, les deux à la fois.
        if (root.children.length && !root.querySelector(":scope > .skel")) err(e);
        else {
          logErr(e);
          root.replaceChildren(h("div", { class: "view-error" },
            h("p", {}, friendly(e)),
            h("button", { class: "btn glass", onclick: () => go(entry.view, entry.params, false) }, tr("Réessayer"))));
        }
      });
  }

  // Page actuelle redessinée sur place (carte ajoutée à l'accueil, ordre rétabli, retour du réseau…) : même position.
  function redraw(view, params) {
    pendingScroll = Math.round($("view").scrollTop);
    go(view, params, false);
  }

  const back = () => { if (stack.length > 1) { stack.pop(); viaBack = true; go(stack[stack.length - 1].view, stack[stack.length - 1].params, false); } };
  const alive = (t) => t === renderToken;

  // ------------------------------------------------------------ barre latérale
  // Les pages, puis les playlists du compte (déjà préchargées au lancement : rien de plus n'est demandé à Deezer). À gauche
  // ou à droite (Réglages › Apparence) ; fenêtre étroite : les icônes et les pochettes seules (voir style.css).
  // Avant, trois onglets en haut, et les albums, artistes et stats cachés derrière « Bibliothèque ».
  // Tout se range en glissant ; un clic droit ajoute ou retire (une page, une playlist, un album, un artiste…).
  const SIDE_PAGES = {
    home: [tr("Accueil"), "house", () => go("home")],
    search: [tr("Rechercher"), "search", () => go("search")],
    flow: ["Flow", "infinity", () => openCard(FLOW_CARD)],
    loved: [tr("Titres aimés"), "heart", () => go("collection", { kind: "loved", id: 0 })],
    playlists: ["Playlists", "list-music", () => go("library", { tab: "playlists" })],
    albums: ["Albums", "disc", () => go("library", { tab: "albums" })],
    artists: [tr("Artistes"), "user", () => go("library", { tab: "artists" })],
    mp3: ["MP3", "music", () => go("collection", { kind: "mp3", id: 0 })],
    podcasts: ["Podcasts", "mic", () => go("podcasts")], // seulement si l'option Podcasts est allumée
    month: ["Stats", "chart", () => go("library", { tab: "month" })],
    create: [tr("Nouvelle playlist"), "plus", () => newPlaylist([])],
  };
  const sideName = (k) => (k === "loved" ? titleOf(LOVED_CARD) : k === "mp3" ? titleOf(MP3_CARD) : SIDE_PAGES[k][0]);
  const SIDE_KEYS = Object.keys(SIDE_PAGES), sideShown = (k) => !sideHidden.includes(k) && (k !== "podcasts" || podcastsOn);
  // Pages : ordre et entrées masquées, gardés sur cet appareil. `sideAll` : toutes ses playlists, ou seulement celles choisies.
  let sideOrder, sideHidden, sideAll;
  // Éléments du compte : ajoutés (`pins`), playlists retirées (`off`), ordre choisi. Effacés à la déconnexion.
  let sideMine;
  const asList = (a) => (Array.isArray(a) ? a : []);
  function readSide() {
    const read = (k) => { try { return JSON.parse(localStorage.getItem(k) ?? "null") ?? {}; } catch { return {}; } };
    const a = read("side_pages"), b = read("side_items");
    const kept = [...new Set(asList(a.order).filter((k) => SIDE_KEYS.includes(k)))];
    sideOrder = [...kept, ...SIDE_KEYS.filter((k) => !kept.includes(k))];
    sideHidden = Array.isArray(a.hidden) ? a.hidden.filter((k) => SIDE_KEYS.includes(k)) : ["flow", "mp3"];
    sideAll = a.all !== false;
    sideMine = { pins: asList(b.pins).filter((c) => c && c.kind && c.title), off: asList(b.off), order: asList(b.order) };
  }
  readSide();
  function saveSide() {
    store("side_pages", JSON.stringify({ order: sideOrder, hidden: sideHidden, all: sideAll }));
    store("side_items", JSON.stringify(sideMine));
    paintSide();
    if (settingsTab === "side" && document.getElementById("settings")) settingsPaint?.(); // changée depuis la barre : le réglage suit
  }
  const setSidePage = (k, on) => { sideHidden = sideHidden.filter((x) => x !== k); if (!on) sideHidden.push(k); saveSide(); };
  // Playlists et éléments montrés sous les pages. Sans ordre choisi : les ajoutés, puis l'ordre de la page Playlists.
  function sideItems() {
    const mine = sideAll ? applyLibOrder("playlists", playlistsCache ?? []).filter((c) => !sideMine.off.includes(itemKey(c))) : [];
    const pinned = sideMine.pins.filter((p) => (podcastsOn || p.kind !== "podcast") && !mine.some((c) => itemKey(c) === itemKey(p)));
    const rank = new Map(sideMine.order.map((k, i) => [k, i]));
    return [...pinned, ...mine].map((c, i) => [rank.get(itemKey(c)) ?? i - 1e6, c]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  }
  const SIDE_KINDS = new Set(["playlist", "album", "artist", "podcast"]);
  const onSide = (c) => sideItems().some((x) => itemKey(x) === itemKey(c));
  function toggleSide(c) {
    const k = itemKey(c), on = onSide(c);
    sideMine.pins = sideMine.pins.filter((p) => itemKey(p) !== k);
    sideMine.off = sideMine.off.filter((x) => x !== k);
    const listed = sideAll && (playlistsCache ?? []).some((p) => itemKey(p) === k);
    if (on && listed) sideMine.off.push(k);
    if (!on && !listed) sideMine.pins.unshift({ kind: c.kind, id: c.id, title: c.title, subtitle: c.subtitle ?? "", cover_url: c.cover_url ?? null, owned: !!c.owned, key: c.key ?? "" });
    saveSide();
  }
  const sideToggleItem = (c) => ({ icon: "panel", label: onSide(c) ? tr("Retirer de la barre latérale") : tr("Ajouter à la barre latérale"), onclick: () => toggleSide(c) });
  let sideRight = false;
  try { sideRight = localStorage.getItem("side") === "right"; } catch { /* ignoré */ }
  const applySide = () => document.documentElement.classList.toggle("side-right", sideRight);
  applySide();
  function paintSide() {
    const item = (key, label, art, onclick, oncontextmenu, cls = "") => h("button", { class: `side-item ${cls}`.trim(), "data-view": key, "data-key": key, title: label, onclick, oncontextmenu }, art, h("span", {}, label));
    const open = (f) => () => { stack.length = 0; f(); };
    $("tabs").replaceChildren(...sideOrder.filter(sideShown).map((k) => item(k, sideName(k), iconEl(SIDE_PAGES[k][1], "side-ic"),
      ["flow", "create"].includes(k) ? SIDE_PAGES[k][2] : open(SIDE_PAGES[k][2]), (e) => sideMenu(e, k))));
    const host = $("side-list"), top = host.scrollTop;
    host.replaceChildren(...sideItems().map((c) => item(itemKey(c), titleOf(c),
      h("img", { src: customCover(c) ?? c.cover_url?.replace(/\/\d+x\d+-/, "/120x120-") ?? FALLBACK_COVER, alt: "", loading: "lazy", decoding: "async" }), open(() => openCard(c)), (e) => showCtx(e, c), c.kind === "artist" ? "round" : "")));
    host.scrollTop = top;
    markSide();
  }
  // Clic droit sur une page, ou sur un endroit vide de la barre.
  function sideMenu(e, k = null) {
    showMenu(e, [...(k ? [{ icon: "panel", label: tr("Retirer de la barre latérale"), onclick: () => setSidePage(k, false) }] : []),
      { icon: "pencil", label: tr("Modifier la barre latérale…"), onclick: () => openSettings("side") }]);
  }
  $("side").addEventListener("contextmenu", (e) => { if (!e.defaultPrevented) sideMenu(e); });
  makeSortable($("tabs"), (from, to, after) => {
    sideOrder = moveByKey(sideOrder.map((id) => ({ kind: "p", key: id })), `p:${from}`, `p:${to}`, after).map((x) => x.key);
    saveSide();
  }, ".side-item", $("tabs"));
  makeSortable($("side-list"), (from, to, after) => {
    // Ce qui n'est pas affiché (playlists masquées, autre profil) garde sa place. Avant, son ordre était oublié.
    const shown = moveByKey(sideItems(), from, to, after).map(itemKey), old = sideMine.order;
    let i = 0;
    sideMine.order = [...shown.filter((k) => !old.includes(k)), ...old].map((k) => (shown.includes(k) ? shown[i++] : k));
    saveSide();
  }, ".side-item", $("side-list"));
  // Page affichée : son entrée est allumée, sinon celle d'où l'on est parti (un album ouvert depuis « Albums »).
  function markSide() {
    const key = ({ view, params: p }) => (view === "library" ? p?.tab ?? "playlists" : view === "podcast" ? `podcast:${p.id}` : view !== "collection" ? view : ["loved", "mp3"].includes(p.kind) ? p.kind : `${p.kind}:${p.id}`);
    const items = [...$("side").querySelectorAll(".side-item")];
    const at = stack[stack.length - 1];
    const on = at && at.view !== "settings" && [at, stack[0]].map(key).map((k) => items.find((b) => b.dataset.view === k)).find(Boolean);
    for (const b of items) { if (b === on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); }
    $("settings-btn").classList.toggle("active", at?.view === "settings");
  }
  // Compte ouvert, en bas : change de profil (compte Famille), sinon ouvre Réglages › Compte.
  function paintUser() {
    const p = currentProfile() ?? { name: sessionInfo?.name || tr("Mon compte") };
    $("side-user").replaceChildren(profileAvatar(p, "side-avatar"), h("span", {}, p.name));
    $("side-user").title = profiles.length > 1 ? tr("Changer de profil") : p.name;
  }

  // ---- Accueil
  // ---- Recommandations Deezer sur l'accueil : catégories activables et réordonnables.
  const RECO_KINDS = [
    ["recent", tr("Écouté récemment")], ["followed", tr("Playlists suivies")], ["new-releases", tr("Nouveautés pour toi")],
    ["playlists-for-you", tr("Playlists pour toi")], ["mixes", tr("Mixes pour toi")], ["track-mixes", tr("Mixes inspirés par")], ["on-repeat", tr("En boucle chez toi")],
    ["similar-artists", tr("Parce que tu aimes…")], ["genres", tr("Tes genres favoris")], ["curated", tr("Sélections de la rédaction")],
    ["podcasts", "Podcasts"], // montrés seulement si l'option Podcasts est allumée
  ];
  const RECO_LABEL = Object.fromEntries(RECO_KINDS);
  let reco = { enabled: true, order: RECO_KINDS.map((k) => k[0]), hidden: [], curatedMax: 4, hidePinned: false };
  try {
    const saved = JSON.parse(localStorage.getItem("reco") ?? "null");
    if (saved && typeof saved === "object") {
      reco.enabled = saved.enabled !== false;
      reco.hidePinned = saved.hidePinned === true;
      const known = new Set(RECO_KINDS.map((k) => k[0]));
      const order = (Array.isArray(saved.order) ? saved.order : []).filter((k) => known.has(k));
      reco.order = [...new Set([...order, ...RECO_KINDS.map((k) => k[0])])];
      reco.hidden = (Array.isArray(saved.hidden) ? saved.hidden : []).filter((k) => known.has(k));
      const m = Number(saved.curatedMax);
      if (Number.isInteger(m) && m >= 0 && m <= 12) reco.curatedMax = m;
    }
  } catch { /* réglages illisibles : valeurs par défaut */ }
  const recentShown = () => reco.enabled && !reco.hidden.includes("recent");
  // « Écouté récemment » masquée : le cœur ne demande plus l'historique des écoutes avec l'accueil.
  function tellRecent() { invoke("set_recent", { on: recentShown() }).catch(() => {}); }
  const saveReco = () => { try { localStorage.setItem("reco", JSON.stringify(reco)); } catch { /* ignoré */ } tellRecent(); };
  // Catégories choisies. Option Podcasts éteinte : la leur ne compte pas ; avant, tout masquer laissait l'accueil demandé à
  // Deezer pour elle, alors que rien ne s'affichait.
  const recoKinds = () => reco.order.filter((k) => !reco.hidden.includes(k) && (k !== "podcasts" || podcastsOn));
  // Au moins une catégorie visible ? Sinon inutile de contacter Deezer pour l'accueil.
  const recoAnyVisible = () => reco.enabled && recoKinds().some((k) => !(k === "curated" && reco.curatedMax === 0));
  // Après un changement de réglage : on charge si on vient d'avoir quelque chose à afficher, sinon on réaffiche simplement.
  function applyRecoChange() {
    // Toutes les catégories décochées = recommandations désactivées : l'interrupteur général suit.
    if (reco.enabled && !recoKinds().length) reco.enabled = false;
    saveReco();
    if (recoAnyVisible() && !recoSections) refreshRecoView(); else paintReco();
  }
  let recoSections = null;   // dernières sections reçues (pour réafficher sans recharger après un changement de réglage)

  function recoShelves(secs) {
    const out = [];
    let curated = 0;
    for (const kind of reco.order) {
      if (reco.hidden.includes(kind) || (kind === "podcasts" && !podcastsOn)) continue;
      for (const s of secs.filter((x) => x.kind === kind)) {
        if (kind === "curated" && ++curated > reco.curatedMax) break;
        // Option Podcasts éteinte : leurs cartes, glissées parfois dans d'autres rangées, sont écartées.
        // En option : ce qui est déjà épinglé en haut de l'accueil n'est pas répété dans « Écouté récemment ».
        const items = s.items.filter((c) => (podcastsOn || c.kind !== "podcast") && !(kind === "recent" && reco.hidePinned && onHome(c)));
        if (!items.length) continue;
        const el = kind === "track-mixes" ? mixGrid(s.title, items) : layoutOf("home") === "list" ? listShelf(s.title, items) : shelf(s.title, items);
        const title = el?.querySelector("h2");
        if (title) {
          title.classList.add("menu-hint");
          title.oncontextmenu = (e) => showMenu(e, [{ icon: "eye-off", label: tr("Masquer « {0} » de l'accueil", RECO_LABEL[kind]), onclick: () => { reco.hidden.push(kind); saveReco(); paintReco(); } }]);
        }
        out.push(el);
      }
    }
    return out;
  }
  // « Mixes inspirés par » : 3 lignes qui défilent sur le côté ; un appui lance le mix du titre.
  function mixGrid(title, cards) {
    const grid =
      // Titre en cours : son nom à la couleur du thème, comme dans une playlist. Avant, rien ne montrait le titre lancé
      // depuis cette rangée.
      h("div", { class: "mix-grid" }, cards.map((c) => h("button", { class: "mix-item" + (current && current.id === c.id ? " active" : ""), "data-tid": c.id, onclick: () => openCard(c) },
        h("img", { src: c.cover_url ?? FALLBACK_COVER, alt: "", loading: "lazy" }),
        h("div", { class: "mix-text" }, h("div", { class: "mix-title" }, c.title), h("div", { class: "mix-sub" }, c.subtitle)))));
    dragScroll(grid);
    return h("section", { class: "shelf fade-in" }, shelfHead(title, grid), grid);
  }
  const unfolded = new Set(); // rangées dépliées : elles le restent quand l'accueil se relit (avant, elles se repliaient, la page sautait)
  // Accueil en liste : une section de recommandations en liste, limitée aux 6 premiers éléments (bouton pour voir le reste).
  function listShelf(title, cards, shown = 6) {
    if (!cards.length) return null;
    const list = h("div", { class: "row as-list" });
    const more = h("button", { class: "mini-link list-more" });
    const fill = (all) => {
      list.replaceChildren(...(all ? cards : cards.slice(0, shown)).map((c) => card(c)));
      const rest = cards.length - shown;
      more.hidden = rest <= 0;
      more.textContent = all ? tr("Voir moins") : tr("Voir les {0} autre{1}", rest, rest > 1 ? "s" : "");
      more.onclick = () => { if (all) unfolded.delete(title); else unfolded.add(title); fill(!all); };
    };
    fill(unfolded.has(title));
    repairAlbumCovers(cards, (c) => {
      list.querySelectorAll(`.card[data-key="${CSS.escape(itemKey(c))}"] .art img`).forEach((img) => { img.src = c.cover_url; });
    });
    return h("section", { class: "shelf fade-in" }, title ? h("h2", {}, title) : null, list, more);
  }
  function paintReco() {
    const host = document.getElementById("reco");
    if (!host) return;
    if (!reco.enabled || !recoSections) { host.replaceChildren(); return; }
    // Rangées redessinées (carte épinglée, rangée masquée…) : chacune reste où on l'avait fait défiler.
    const rows = () => [...host.querySelectorAll(".shelf")].map((s) => [s.querySelector("h2")?.textContent, s.querySelector(".row, .mix-grid")]);
    const at = new Map(rows().map(([name, row]) => [name, row?.scrollLeft]));
    swapShelves(host, recoShelves(recoSections));
    for (const [name, row] of rows()) if (row && at.get(name)) row.scrollLeft = at.get(name);
  }
  async function loadReco(token) {
    const host = document.getElementById("reco");
    if (!host) return;
    if (!recoAnyVisible()) { host.replaceChildren(); return; }
    try {
      const secs = await invoke("home_sections");
      if (!alive(token)) return;
      // Identiques à celles déjà affichées (gardées 5 min par le cœur) : rien n'est redessiné (avant, tout l'accueil
      // l'était deux fois à chaque visite, images comprises).
      const same = JSON.stringify(secs) === JSON.stringify(recoSections);
      recoSections = secs;
      saveStartupCopy();
      if (!same) paintReco();
      refreshPins(secs.flatMap((s) => s.items));
    } catch (e) {
      // Recommandations déjà affichées (relues après une écoute, retour sur l'accueil) : elles restent, comme sur iPhone.
      // Avant, le message d'erreur les remplaçait.
      if (alive(token) && !recoSections) host.replaceChildren(h("p", { class: "hint reco-err" }, tr("Recommandations indisponibles : {0}", friendly(e))));
    }
  }

  // Page d'un genre (ouverte depuis « Tes genres favoris »).
  async function page(root, p, token) {
    const v = await invoke("page_view", { path: p.path });
    if (!alive(token)) return;
    root.replaceChildren(h("div", { class: "fade-in" },
      h("h1", { class: "page-title" }, v.title || p.title || "Genre"),
      ...v.sections.map((s) => shelf(s.title, s.items)),
      v.sections.length ? null : h("p", { class: "empty" }, tr("Rien à afficher ici."))));
  }

  // Nouveau récap du mois de Deezer : annoncé sur l'accueil jusqu'à ce qu'on l'ouvre, comme sur iPhone. Deezer le publie au début du
  // mois, sans jour fixe : une petite demande par jour au plus, du 1er au 10, tant qu'il n'est pas arrivé.
  let recapAuto = true;
  try { recapAuto = localStorage.getItem("recap_auto") !== "0"; } catch { /* ignoré */ }
  const recapKey = () => `recap:${currentProfile()?.id ?? sessionInfo?.user_id}`; // chaque profil a le sien
  const readRecap = (k) => { try { return JSON.parse(localStorage.getItem(k)) ?? {}; } catch { return {}; } };
  function recapSeen(y, m) {
    const k = recapKey(), r = readRecap(k), code = y * 100 + m;
    if (code > (r.seen ?? 0)) store(k, JSON.stringify({ ...r, seen: code }));
  }
  async function announceRecap(host, token) {
    const now = new Date(), y = now.getFullYear(), m = now.getMonth() + 1, day = now.getDate();
    const [ry, rm] = m === 1 ? [y - 1, 12] : [y, m - 1], expected = ry * 100 + rm; // celui du mois dernier
    const k = recapKey(), r = readRecap(k), today = `${y}-${m}-${day}`;
    if (!recapAuto || (r.seen ?? 0) >= expected) return;
    if ((r.ready ?? 0) < expected) {
      if (day > 10 || r.asked === today) return;
      let last;
      try { last = await invoke("latest_month_recap"); } catch { return; } // hors ligne : redemandé à la prochaine visite
      const ready = !!last && last[0] * 100 + last[1] >= expected;
      store(k, JSON.stringify({ ...readRecap(k), asked: today, ...(ready ? { ready: expected } : {}) }));
      if (!ready || !alive(token) || k !== recapKey() || (readRecap(k).seen ?? 0) >= expected) return;
    }
    const name = MONTH_NAMES[rm - 1];
    host.replaceChildren(h("button", { class: "recap fade-in", onclick: () => { store("stats_period", "month"); go("library", { tab: "month" }); } },
      iconEl("calendar"), tr([4, 8, 10].includes(rm) ? "Ton mois d'{0}" : "Ton mois de {0}", name), iconEl("chevron-right"))); // avril, août, octobre
  }
  async function home(root, _p, token) {
    root.append(h("h1", { class: "page-title" }, tr("Accueil")), h("div", { id: "recap" }), h("div", { id: "home-items" }), h("div", { id: "reco" }));
    renderHomeItems();
    announceRecap(root.querySelector("#recap"), token);
    let rest = null;
    if (recoAnyVisible()) {
      if (recoSections) paintReco(); else rest = {};
      const load = loadReco(token);
      if (rest) rest.loaded = load; // la page est encore courte : voir `go`
    }

    refreshPinCovers();
    return rest;
  }

  // ---- Recherche
  // Dernières recherches (10 min) : une lettre effacée, une recherche de l'historique ou un retour sur la page s'affichent tout
  // de suite, sans rien redemander à Deezer.
  const keptSearches = new Map();
  const searchKey = (q) => `${profileGen}|${podcastsOn}|${q}`;
  const keptSearch = (q) => { const k = keptSearches.get(searchKey(q)); return k && Date.now() - k.at < 600000 ? k.found : null; };
  // Dernière sortie d'un artiste, lue sur sa page (gardée le temps de la session : pas de nouvelle requête à chaque lettre).
  const latestCache = new Map();
  function artistLatest(id) {
    if (!latestCache.has(id)) {
      const pending = invoke("open_collection", { kind: "artist", id }).then((c) => c.latest ?? null).catch(() => { latestCache.delete(id); return null; });
      latestCache.set(id, pending);
    }
    return latestCache.get(id);
  }
  // Fiche de l'artiste recherché : sa photo (clic = sa page), puis sa dernière sortie quand elle arrive.
  function topArtistCard(c, remember) {
    const latestHost = h("div", {});
    const box = h("section", { class: "top-artist fade-in" },
      h("button", { class: "ta-main", onclick: () => { remember({ t: "card", c }); openCard(c); }, oncontextmenu: (e) => showCtx(e, c, remember) },
        h("img", { class: "ta-photo", src: c.cover_url || FALLBACK_COVER, alt: "" }),
        h("div", { class: "ta-txt" }, h("div", { class: "ta-name" }, c.title), h("div", { class: "ta-sub" }, trText(c.subtitle) || tr("Artiste"))),
        h("span", { class: "chev-r", "aria-hidden": "true" }, "›")),
      latestHost);
    artistLatest(c.id).then((l) => {
      if (!l || !box.isConnected) return;
      latestHost.replaceChildren(h("div", { class: "ta-sep" }),
        h("button", { class: "ta-latest fade-in", onclick: () => { remember({ t: "card", c: l }); go("collection", { kind: "album", id: l.id }); },
          oncontextmenu: (e) => showCtx(e, l, remember) },
          h("img", { src: l.cover_url || FALLBACK_COVER, alt: "" }),
          h("div", { class: "ta-txt" }, h("span", { class: "ta-badge" }, tr("Dernière sortie")), h("div", { class: "ta-l-title" }, l.title, explicitMark(l, "full")),
            l.subtitle ? h("div", { class: "ta-sub" }, trText(l.subtitle)) : null)));
    });
    return box;
  }

  // Bibliothèque cherchée sur l'ordinateur : playlists, albums, artistes, titres aimés, MP3. Relue une fois par visite de la
  // recherche ; ce qui n'a pas pu l'être (pas de réseau) garde sa dernière liste.
  let lib = { gen: -1, parts: {} };
  const plain = (x) => norm(x).replace(/œ/g, "oe").split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(" ");
  async function readLibrary() {
    if (lib.gen !== profileGen) lib = { gen: profileGen, parts: {} };
    const mine = lib;
    const entry = (it, title, more) => { const t = plain(title); return { it, title: t, text: `${t} ${plain(more)}` }; };
    const cards = (list) => list.map((c) => entry(c, titleOf(c), c.kind === "album" ? c.subtitle : ""));
    const tracks = (list) => list.map((t) => entry(t, t.title, `${t.artist} ${t.album}`));
    const read = { artists: () => invoke("user_artists").then(cards), albums: () => invoke("user_albums").then(cards), playlists: () => myPlaylists().then(cards),
      loved: () => invoke("loved_tracks").then(tracks), mp3: () => invoke("open_collection", { kind: "mp3", id: 0 }).then((c) => tracks(c.tracks)) };
    const done = await Promise.allSettled(Object.entries(read).map(async ([k, f]) => { mine.parts[k] = await f(); }));
    const failed = done.find((d) => d.status === "rejected");
    if (failed && !Object.keys(mine.parts).length) throw failed.reason;
  }
  // Ce qui contient tous les mots : les noms qui commencent par la recherche, ceux qui la contiennent, puis le reste (artiste, album).
  function findInLibrary(q) {
    const whole = plain(q), words = whole.split(" ").filter(Boolean);
    const best = (list) => {
      const rank = [[], [], []];
      if (words.length) for (const e of list) if (words.every((w) => e.text.includes(w))) rank[e.title.startsWith(whole) ? 0 : e.title.includes(whole) ? 1 : 2].push(e.it);
      return rank.flat();
    };
    const part = (...keys) => keys.flatMap((k) => lib.parts[k] ?? []);
    const seen = new Set();
    return { cards: best(part("artists", "albums", "playlists")), tracks: best(part("loved", "mp3")).filter((t) => !seen.has(t.id) && seen.add(t.id)).slice(0, 200) };
  }

  async function search(root, p, token) {
    const out = h("div", {});
    let inLib = !!p.lib, reading = null; // lecture de la Bibliothèque, une fois par visite
    const input = h("input", { type: "search", placeholder: tr("Artistes, titres, albums, playlists"), autocomplete: "off", value: p.q ?? "" });
    const where = [[false, "Deezer"], [true, tr("Bibliothèque")]].map(([v, name]) => h("button", { "aria-pressed": String(v === inLib), class: v === inLib ? "active" : "", onclick: () => {
      inLib = v;
      where.forEach((b, i) => { const on = !!i === v; b.classList.toggle("active", on); b.setAttribute("aria-pressed", String(on)); });
      out.replaceChildren();
      run(); input.focus();
    } }, name));
    root.append(h("h1", { class: "page-title" }, tr("Rechercher")), h("div", { class: "searchbar" }, iconEl("search", "search-ic"), input), h("div", { class: "seg seg-small" }, ...where), out);
    const libraryFound = (q) => {
      const { cards, tracks } = findInLibrary(q);
      return [cards.length ? shelf(tr("Artistes, albums et playlists"), cards, "", false, remember) : null,
        tracks.length ? h("section", { class: "shelf fade-in" }, h("h2", {}, tr("Titres")), trackList(tracks, tracks, remember, null, { name: tr("Bibliothèque"), ctx: null })) : null].filter(Boolean);
    };
    let timer;
    // Historique : ce sur quoi on a cliqué (titre, album, artiste, playlist) et les recherches validées par Entrée ; stocké sur cet appareil.
    const histKey = (e) => (e.t === "q" ? `q:${e.q.toLowerCase()}` : e.t === "track" ? `t:${e.track.id}` : `c:${itemKey(e.c)}`);
    const readHist = () => {
      try {
        const a = JSON.parse(localStorage.getItem("search_history") || "[]");
        return (Array.isArray(a) ? a : []).map((e) => (typeof e === "string" ? { t: "q", q: e } : e))
          .filter((e) => e && ((e.t === "q" && typeof e.q === "string") || (e.t === "track" && e.track && e.track.id != null) || (e.t === "card" && e.c)));
      } catch { return []; }
    };
    const writeHist = (a) => { try { localStorage.setItem("search_history", JSON.stringify(a.slice(0, 12))); } catch { /* ignoré */ } };
    const remember = (e) => writeHist([e, ...readHist().filter((x) => histKey(x) !== histKey(e))]);
    const showHist = () => {
      // Podcast cherché avant, option éteinte : pas affiché (gardé pour quand elle sera rallumée).
      const items = readHist().filter((e) => podcastsOn || !(e.t === "card" && e.c && e.c.kind === "podcast"));
      if (!items.length) { out.replaceChildren(); return; }
      const rows = items.map((e) => {
        const k = histKey(e);
        const thumb = e.t === "q" ? iconEl("clock", "hist-ic")
          : h("img", { class: "hist-cover" + (e.t === "card" && e.c.kind === "artist" ? " round" : ""), alt: "", src: (e.t === "track" ? trackCover(e.track) : customCover(e.c) ?? e.c.cover_url) || FALLBACK_COVER }); // pochettes choisies ici aussi
        const label = e.t === "q" ? e.q : e.t === "track" ? e.track.title : e.c.title;
        const sub = e.t === "q" ? "" : e.t === "track" ? tr("Titre · {0}", e.track.artist) : subOf(e.c) || ({ artist: tr("Artiste"), album: "Album", playlist: "Playlist" }[e.c.kind] ?? "");
        const drop = () => { writeHist(readHist().filter((x) => histKey(x) !== k)); showHist(); };
        const ctx = (ev) => {
          const rm = { icon: "x", label: tr("Retirer de l'historique"), onclick: drop };
          const base = e.t === "track" ? trackMenu(e.track)
            : e.t === "card" ? [{ icon: onHome(e.c) ? "pin-off" : "pin", label: onHome(e.c) ? tr("Retirer de l'accueil") : tr("Ajouter à l'accueil"), onclick: () => toggleHome(e.c) }] : [];
          showMenu(ev, [...base, ...(base.length ? [{ sep: true }] : []), rm]);
        };
        // Titre en cours : marqué sur sa pochette (assombrie, barres animées), comme dans la file.
        const isCur = e.t === "track" && current && current.id === e.track.id;
        const art = e.t !== "track" ? thumb : h("span", { class: "hist-art" }, thumb,
          playingMark());
        return h("div", { class: "hist-row" + (isCur ? " active" : ""), "data-tid": e.t === "track" ? e.track.id : null, oncontextmenu: ctx },
          h("button", { class: "hist-item", onclick: () => {
            if (e.t === "q") { remember(e); input.value = e.q; run(); input.focus(); }
            else if (e.t === "track") { remember(e); playWithMix(e.track); } // suivi de son mix, comme dans les résultats (avant : joué seul)
            else { remember(e); openCard(e.c); }
          } }, art, h("div", { class: "hist-txt" }, h("div", { class: "hist-t" }, label), sub ? h("div", { class: "hist-s" }, sub) : null)),
          h("button", { class: "icon-btn hist-del", "aria-label": tr("Retirer « {0} » de l'historique", label), onclick: () => { writeHist(readHist().filter((x) => histKey(x) !== k)); showHist(); } }, iconEl("x", "hist-ic")));
      });
      out.replaceChildren(h("section", { class: "shelf fade-in hist" },
        h("div", { class: "hist-head" }, h("h2", {}, tr("Récents")),
          h("button", { class: "hist-clear", onclick: clearHist }, tr("Tout effacer"))),
        h("div", { class: "hist-rows" }, ...rows)));
    };
    // « Tout effacer » : les lignes partent l'une après l'autre, très vite, comme sur l'iPhone. Avant, tout le bloc
    // disparaissait d'un coup. Une recherche tapée entre-temps garde ses résultats.
    const clearHist = () => {
      writeHist([]);
      const rows = [...out.querySelectorAll(".hist-row")];
      if (!rows.length || matchMedia("(prefers-reduced-motion: reduce)").matches) { showHist(); return; }
      rows.forEach((r, i) => { r.style.animationDelay = `${i * 40}ms`; r.classList.add("hist-out"); });
      setTimeout(() => { if (!input.value.trim()) showHist(); }, rows.length * 40 + 220);
    };
    // Dix titres, les autres sur demande. Avant, Deezer en donnait 24 et seuls 10 se voyaient.
    const firstTracks = (all) => {
      const list = trackList(all.slice(0, 10), playWithMix, remember);
      const more = all.length > 10 ? h("button", { class: "btn glass more-tracks", onclick: () => { more.remove(); list.replaceWith(trackList(all, playWithMix, remember)); } }, tr("Voir plus")) : null;
      return [list, more];
    };
    let seq = 0; // numéro de la dernière recherche : une réponse plus ancienne qui arrive en retard est ignorée
    const run = async () => {
      if (!alive(token)) return; // page quittée entre-temps : sinon les paramètres de la nouvelle page étaient écrasés
      const q = input.value.trim();
      const mine = ++seq;
      stack[stack.length - 1].params = { q, lib: inLib };
      if (!q) { out.classList.remove("loading"); showHist(); return; }
      // Pas de faux blocs de chargement : on garde les résultats précédents (atténués) jusqu'à l'arrivée des nouveaux.
      if (out.querySelector(".hist") || out.querySelector(".empty")) out.replaceChildren();
      else if (!keptSearch(q)) out.classList.add("loading");
      try {
        if (inLib) {
          await (reading ??= readLibrary().catch((e) => { reading = null; throw e; }));
          if (!alive(token) || mine !== seq) return;
          out.classList.remove("loading");
          const found = libraryFound(q);
          out.replaceChildren(...(found.length ? found : [h("p", { class: "empty" }, tr("Aucun résultat pour « {0} »", q))]));
          return;
        }
        let r = keptSearch(q);
        if (!r) {
          const key = searchKey(q);
          r = await invoke("search", { query: q });
          if (keptSearches.size >= 20) keptSearches.clear();
          keptSearches.set(key, { at: Date.now(), found: r });
        }
        if (!alive(token) || mine !== seq) return;
        out.classList.remove("loading");
        const pods = podcastsOn ? r.podcasts || [] : [];
        const empty = !(r.tracks.length || r.albums.length || r.artists.length || r.playlists.length || pods.length);
        // Comme sur iPhone : l'artiste recherché en tête (photo, dernière sortie), puis les titres, les albums,
        // les playlists, et les autres artistes à la fin.
        // Artiste cherché, choisi par le cœur (nom sans tirets ni accents, petites fautes tolérées, le plus suivi parmi les
        // noms proches) : « booskap » donne Booska-P. Rien pour un titre de chanson.
        const top = r.top_artist ? r.artists.find((a) => a.id === r.top_artist.id) ?? r.top_artist : null;
        // Sections absentes (null) retirées : `replaceChildren` les afficherait sinon en texte « null ».
        out.replaceChildren(...[
          empty ? h("p", { class: "empty" }, tr("Aucun résultat pour « {0} »", q)) : null,
          top ? topArtistCard(top, remember) : null,
          r.tracks.length ? h("section", { class: "shelf fade-in" }, h("h2", {}, tr("Titres")), ...firstTracks(r.tracks)) : null,
          shelf("Albums", r.albums, "", false, remember), shelf("Playlists", r.playlists, "", false, remember),
          pods.length ? shelf("Podcasts", pods, "", false, remember) : null,
          shelf(tr("Artistes"), r.artists.filter((a) => a !== top), "", false, remember)].filter(Boolean));
      } catch (e) { if (mine !== seq || !alive(token)) return; out.classList.remove("loading"); err(e);
        const error = h("div", { class: "view-error" }, h("p", {}, friendly(e)), h("button", { class: "btn glass", onclick: run }, tr("Réessayer")));
        out.replaceChildren(error);
        if (inLib) return;
        // Deezer injoignable : ce qui est trouvé dans la Bibliothèque déjà lue, sous le message.
        await (reading ??= readLibrary().catch(() => { reading = null; }));
        if (alive(token) && mine === seq) out.replaceChildren(error, ...libraryFound(q));
      }
    };
    input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(run, inLib ? 120 : keptSearch(input.value.trim()) ? 0 : 350); });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { clearTimeout(timer); const q = input.value.trim(); if (q) remember({ t: "q", q }); run(); } });
    input.focus();
    if (p.q) await run(); else showHist();
  }

  // ---- Bibliothèque
  // Page d'un podcast : pochette, description, « Suivre », puis ses épisodes du plus récent au plus ancien (50 à la fois).
  // Un clic lance l'épisode, qui reprend là où il en était ; la suite de la file, ce sont les épisodes plus anciens.
  async function podcast(root, p, token) {
    const pageSize = 50;
    const page = await invoke("podcast", { id: p.id, start: 0, nb: pageSize });
    if (!alive(token)) return;
    let episodes = page.episodes;
    let following = page.favorite;
    const from = { ctx: ["podcast", p.id], name: page.card.title };
    const follow = h("button", {});
    const paintFollow = () => { follow.className = "btn " + (following ? "glass" : "primary"); follow.textContent = following ? tr("✓  Suivi") : tr("＋  Suivre"); };
    let changing = false; // un envoi à la fois : avant, deux clics rapides sans réseau laissaient « Suivi » à tort
    follow.onclick = async () => {
      if (changing) return;
      changing = true;
      const on = !following;
      following = on; paintFollow();
      try { await invoke("set_podcast_favorite", { id: p.id, on }); toast(on ? tr("Podcast suivi") : tr("Podcast retiré")); }
      catch (e) { following = !on; paintFollow(); err(e); }
      finally { changing = false; }
    };
    paintFollow();
    const list = h("div", { class: "tracks", role: "list" });
    const more = h("button", { class: "btn glass" }, tr("Plus d'épisodes"));
    const fill = () => {
      list.replaceChildren(...episodes.map((t, i) => episodeRow(t, () => play(episodes, i, from),
        episodes.length > 1 ? () => continueFrom(episodes, i, from) : null)));
      more.hidden = episodes.length >= page.total;
    };
    more.onclick = async () => {
      more.disabled = true;
      try {
        const next = await invoke("podcast", { id: p.id, start: episodes.length, nb: pageSize });
        // Épisode publié entre-temps : la liste a glissé, ceux déjà là ne sont pas répétés.
        const known = new Set(episodes.map((t) => t.id));
        episodes = [...episodes, ...next.episodes.filter((t) => !known.has(t.id))];
        if (alive(token)) fill();
      } catch (e) { err(e); } finally { more.disabled = false; }
    };
    fill();
    root.replaceChildren(h("div", { class: "fade-in" },
      h("div", { class: "detail", oncontextmenu: (e) => showCtx(e, page.card) },
        h("img", { src: page.card.cover_url ?? FALLBACK_COVER, alt: "" }),
        h("div", {}, h("p", { class: "hint" }, page.card.subtitle), h("h1", {}, page.card.title),
          // Description repliée sur 3 lignes ; un clic la déplie.
          page.description ? h("p", { class: "hint podcast-desc", title: tr("Clic : tout afficher"), onclick: (e) => e.currentTarget.classList.toggle("open") }, page.description) : null,
          h("div", { class: "act-row" }, follow, linkButton(`https://www.deezer.com/show/${p.id}`)))),
      list, h("div", { class: "more-row" }, more)));
  }
  // Ligne d'un épisode : comme celle d'un titre, avec la date et ce qu'il reste à écouter (ou « Écouté ») sous son nom.
  function episodeRow(t, onPlay, playFrom, pod = false) {
    const off = unavailable(t);
    episodeShown.set(t.id, t);
    return h("div", { class: "track episode" + (current && current.id === t.id ? " active" : "") + (off ? " unavail" : ""), "data-tid": t.id,
      role: "listitem", tabindex: "0", "aria-disabled": off ? "true" : null,
      onkeydown: (e) => {
        if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) { e.preventDefault(); e.stopPropagation(); e.currentTarget.click(); }
      },
      onclick: () => { if (off) return; current && current.id === t.id ? togglePlay() : onPlay(); },
      oncontextmenu: (e) => showMenu(e, trackMenu(t, playFrom)) },
      h("div", { class: "t-art" }, h("img", { src: t.cover_url ?? FALLBACK_COVER, alt: "", loading: "lazy" }), iconEl("play", "t-play"), current?.id === t.id ? playingMark() : null),
      h("div", { style: "min-width:0" }, h("div", { class: "tt" }, t.title), h("div", { class: "ts ep-state", "data-pod": pod ? "1" : null }, episodeSub(t, pod))),
      h("span", { class: "tdate" }),
      h("span", { class: "td" }, fmt(t.duration_s * 1000)),
      h("span", {}),
      moreBtn(t, () => trackMenu(t, playFrom)));
  }

  // Bibliothèque › Podcasts, comme sur Deezer : épisodes en cours (les 20 derniers commencés), derniers épisodes des
  // podcasts suivis, puis ces podcasts. Une rangée d'épisodes qui échoue est simplement absente.
  async function podcasts(root, p, token) {
    const body = h("div", {});
    root.replaceChildren(h("h1", { class: "page-title" }, "Podcasts"), body);
    if (Date.now() - episodesSyncedAt > 5000) syncEpisodes(); // la page s'affiche sans l'attendre, et se redessine si une position arrive
    return podcastsTab(body, token);
  }
  // Fiches d'épisodes déjà reçues : une demande chacune à Deezer, jusqu'à 20 à chaque visite de la page avant.
  const episodeCards = new Map();
  async function podcastsTab(body, token) {
    const ids = Object.keys(episodeProgress).reverse().filter((k) => episodeProgress[k] >= 10000).slice(0, 20).map(Number);
    const missing = ids.filter((id) => !episodeCards.has(id));
    const [mine, news] = await Promise.all([
      invoke("user_podcasts"),
      invoke("latest_episodes").catch(() => []),
      missing.length ? invoke("episodes_info", { ids: missing }).then((list) => list.forEach((t) => episodeCards.set(t.id, t))).catch(() => {}) : null,
    ]);
    if (!alive(token)) return;
    const ongoing = ids.map((id) => episodeCards.get(id)).filter((t) => t && episodeProgress[t.id] >= 10000), latest = news.slice(0, 10);
    const rows = (title, list) => (list.length ? h("section", { class: "shelf fade-in" }, h("h2", {}, title),
      h("div", { class: "tracks", role: "list" }, list.map((t, i) => episodeRow(t, () => play(list, i), null, true)))) : null);
    body.replaceChildren(...[rows(tr("En cours"), ongoing), rows(tr("Derniers épisodes"), latest),
      !mine.length ? h("p", { class: "empty" }, tr("Aucun podcast suivi. Ouvre un podcast et clique sur « Suivre »."))
        : h("section", { class: "shelf fade-in" }, ongoing.length || latest.length ? h("h2", {}, tr("Podcasts suivis")) : null,
          h("div", { class: "grid" + (layoutOf("library") === "list" ? " as-list" : "") }, mine.map((x) => card(x))))].filter(Boolean));
  }

  let libKept = { gen: -1 }; // albums et artistes de la Bibliothèque, tels que reçus
  async function library(root, p, token) {
    const tabs = { playlists: "Playlists", albums: "Albums", artists: tr("Artistes"), month: "Stats" };
    const tab = tabs[p.tab] ? p.tab : "playlists";
    const body = h("div", {});
    root.append(h("h1", { class: "page-title" }, tabs[tab]), body); // Avant, quatre onglets ici : ils sont dans la barre latérale.
    if (tab === "month") return statsPage(body, p, token);
    const kept = tab === "playlists" ? playlistsCache && JSON.stringify(playlistsCache) : libKept.gen === profileGen ? libKept[tab] : null;
    const paint = (c, again = false) => {
      // Une playlist affichée à l'accueil n'apparaît plus dans la Bibliothèque ; albums et artistes : tous, même épinglés
      // (comme sur iPhone). Avant, un album ou un artiste aimé puis épinglé semblait absent.
      let list = applyLibOrder(tab, (tab === "playlists" ? [FLOW_CARD, LOVED_CARD, MP3_CARD, ...(podcastsOn ? [PODCASTS_CARD] : []), ...c] : c).filter((x) => tab !== "playlists" || !onHome(x)));
      if (!list.length) { body.replaceChildren(h("p", { class: "empty" }, tr("Rien ici pour le moment."))); }
      else {
        const grid = h("div", { class: "grid" + (again ? "" : " fade-in") + (layoutOf("library") === "list" ? " as-list" : "") + (tab === "artists" ? " no-sub" : "") }, list.map((x) => card(x)));
        repairAlbumCovers(list, (c) => {
          grid.querySelectorAll(`.card[data-key="${CSS.escape(itemKey(c))}"] .art img`).forEach((img) => { img.src = c.cover_url; });
        });
        // Glisse une carte pour la déplacer : l'ordre est mémorisé pour cet onglet.
        makeSortable(grid, (from, to, after) => {
          list = moveByKey(list, from, to, after);
          saveLibOrder(tab, list);
          if (tab === "playlists") paintSide();
          grid.replaceChildren(...list.map((x) => card(x)));
        });
        body.replaceChildren(grid);
      }
    };
    const load = async () => {
      try {
        const c = await invoke({ playlists: "user_playlists", albums: "user_albums", artists: "user_artists" }[tab]);
        // Avant, la liste d'une page déjà quittée était gardée quand même : un cœur ajouté entre-temps s'éteignait, et les
        // favoris d'un profil passaient dans un autre.
        if (!alive(token)) return;
        const text = JSON.stringify(c); // avant tout dessin : les pochettes réparées changent les cartes
        if (tab === "albums" || tab === "artists") favorites[tab === "albums" ? "album" : "artist"] = Promise.resolve(new Set(c.map((x) => x.id)));
        refreshPins(c, tab === "playlists");
        if (tab === "playlists") { cleanupCovers(c, playlistsCache); playlistsCache = c; playlistsAt = Date.now(); paintSide(); saveStartupCopy(); }
        else libKept = { ...(libKept.gen === profileGen ? libKept : { gen: profileGen }), [tab]: text };
        if (text !== kept) paint(c, !!kept);
      } catch (e) {
        if (!alive(token)) return; // erreur d'une page déjà quittée : rien
        if (kept) return err(e); // la liste connue reste affichée
        logErr(e);
        // Avant, une bulle de quelques secondes, puis une page vide sans moyen de réessayer.
        body.replaceChildren(h("div", { class: "view-error" }, h("p", {}, friendly(e)),
          h("button", { class: "btn glass", onclick: () => go("library", p, false) }, tr("Réessayer"))));
      }
    };
    // La dernière liste connue tout de suite, relue derrière et redessinée seulement si Deezer en donne une autre. Avant, une
    // page vide à chaque visite, le temps que Deezer réponde.
    if (!kept) return load();
    paint(JSON.parse(kept));
    load();
  }

  // ---- Mon mois : le récap mensuel officiel de Deezer (My Deezer Month), mois par mois avec les flèches.
  const MONTH_NAMES = [tr("janvier"), tr("février"), tr("mars"), tr("avril"), tr("mai"), tr("juin"), tr("juillet"), tr("août"), tr("septembre"), tr("octobre"), tr("novembre"), tr("décembre")];
  const PERIODS = { morning: tr("le matin"), afternoon: tr("l'après-midi"), evening: tr("le soir"), night: tr("la nuit") };
  const fmtMinutes = (m) => (m >= 600 ? `${Math.round(m / 60).toLocaleString(LOCALE)} h` : m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m} min`);
  const loadImage = (url) => new Promise((done) => {
    if (!url) { done(null); return; }
    const img = new Image();
    img.crossOrigin = "anonymous"; // sinon l'image finale ne pourrait pas être exportée
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = url;
  });
  // Pochette du titre en cours, en grand (1500 px si Deezer l'a), dans Téléchargements.
  async function saveCover(t) {
    const url = big(trackCover(t)), img = await loadImage(url?.replace("1000x1000", "1500x1500")) ?? await loadImage(url);
    if (!img) { toast(tr("Pochette indisponible pour le moment")); return; }
    try {
      const cv = document.createElement("canvas");
      cv.width = img.naturalWidth; cv.height = img.naturalHeight;
      cv.getContext("2d").drawImage(img, 0, 0);
      const blob = await new Promise((done) => cv.toBlob(done, "image/jpeg", 0.95));
      const name = `${t.artist} - ${t.title}`.replace(/[\\/:*?"<>|\x00-\x1f]+/g, " ").trim().slice(0, 120);
      await invoke("save_image", new Uint8Array(await blob.arrayBuffer()), { headers: { "x-name": encodeURIComponent(`${name}.jpg`) } });
      toast(tr("Pochette enregistrée dans Téléchargements"));
    } catch (e) { toast(tr("Enregistrement impossible : {0}", friendly(e))); }
  }
  // Stats : le récap du mois, celui de l'année ou tout depuis le début, au choix (le dernier choix est gardé).
  function statsPage(body, p, token) {
    let saved = null;
    try { saved = localStorage.getItem("stats_period"); } catch { /* ignoré */ }
    const period = p.period ?? (saved === "year" || saved === "all" ? saved : "month");
    const pick = (k) => () => {
      try { localStorage.setItem("stats_period", k); } catch { /* ignoré */ }
      const params = { tab: "month", period: k };
      stack[stack.length - 1].params = params;
      go("library", params, false);
    };
    const inner = h("div", {});
    body.replaceChildren(
      h("div", { class: "seg seg-small" },
        h("button", { class: period === "month" ? "active" : "", onclick: pick("month") }, tr("Mois")),
        h("button", { class: period === "year" ? "active" : "", onclick: pick("year") }, tr("Année")),
        h("button", { class: period === "all" ? "active" : "", onclick: pick("all") }, tr("Tout"))),
      inner);
    return period === "all" ? allStats(inner, p, token) : period === "year" ? yearStats(inner, token) : monthStats(inner, p, token);
  }

  // ---- Stats › Tout : les écoutes depuis le début, lues dans l'export de données du compte (comme sur iPhone). Deezer ne
  // donne autrement que les 100 dernières écoutes et les récaps. Tout est calculé ici ; seules les images viennent de Deezer.
  const WEEK_DAYS = [tr("lundi"), tr("mardi"), tr("mercredi"), tr("jeudi"), tr("vendredi"), tr("samedi"), tr("dimanche")];
  const MONTH_SHORT = MONTH_NAMES.map((_, m) => new Date(Date.UTC(2024, m, 1)).toLocaleDateString(LOCALE, { month: "short", timeZone: "UTC" }));
  const fmtCount = (n) => n.toLocaleString(LOCALE);
  // Les dates du fichier sont l'heure affichée, comptée comme en UTC.
  const historyDay = (at, options = { day: "numeric" }, timeZone = "UTC") => new Date(at * 1000).toLocaleDateString(LOCALE, { ...options, month: "long", year: "numeric", timeZone }).replace(/^1 /, LANG === "fr" ? "1er " : "1 ");
  // Décalages de l'heure de l'ordinateur depuis 2007 (année de Deezer), changements d'heure compris : [secondes Unix, décalage].
  // Les dates du fichier sont en heure universelle.
  const historyZone = () => {
    const offset = (at) => -new Date(at * 1000).getTimezoneOffset() * 60;
    const list = [[0, offset(1167609600)]];
    let last = list[0][1];
    for (let day = 1167609600; day < Date.now() / 1000; day += 86400) {
      if (offset(day + 86400) === last) continue;
      let at = day;
      while (offset(at) === last) at += 900;
      list.push([at, last = offset(at)]);
    }
    return list;
  };
  // Images et pages déjà cherchées ; `null` : rien de sûr chez Deezer.
  const historyLinks = new Map();
  // Import ou demande à Deezer en cours, et page à recalculer après : partagés, la page peut être quittée puis rouverte
  // pendant le téléchargement. Avant, elle proposait alors de le relancer, et restait sans les écoutes une fois fini.
  let historyBusy = false, historyReload = null, historyPaint = null;
  let historyAsk = 0;

  async function allStats(body, p, token) {
    if (!body.children.length) body.replaceChildren(h("p", { class: "empty" }, tr("Calcul de tes stats…")));
    // Année (0 : toutes), unité et onglet, gardés avec la page : retrouvés avec « Retour ».
    const year = p.hy ?? 0, byTime = p.ht ?? true, charting = !!p.hc;
    const ask = ++historyAsk;
    let s;
    try { s = await invoke("history_stats", { year, byTime, zone: historyZone() }); }
    catch (e) {
      if (alive(token)) {
        body.replaceChildren(h("p", { class: "empty" }, tr("Stats indisponibles : {0}", friendly(e))),
          h("button", { class: "btn glass", onclick: () => allStats(body, p, token) }, tr("Réessayer")));
      }
      return;
    }
    if (!alive(token) || ask !== historyAsk) return; // remplacée par un autre choix
    const reload = () => { if (alive(token)) allStats(body, p, token); };
    historyReload = reload;
    if (!s) { body.replaceChildren(exportCard(true)); return; }
    const set = (change) => () => { Object.assign(p, change); saveNav(); reload(); };
    const value = (n) => (byTime ? fmtMinutes(n) : fmtCount(n));
    const plays = (n) => tr("{0} écoute{1}", fmtCount(n), n > 1 ? "s" : "");
    const tile = (v, label, note) => h("div", { class: "mm-tile" }, h("div", { class: "mm-value" }, v), h("div", { class: "mm-label" }, label), note ? h("div", { class: "mm-note" }, note) : null);

    // Barres : la plus haute en toutes lettres au-dessus, ou celle survolée ; valeur écrite sur chacune quand il y a la place.
    const bars = (title, values, names, axis) => {
      const top = Math.max(1, ...values), best = values.indexOf(Math.max(...values));
      const label = (i) => `${names[i]} · ${byTime ? fmtMinutes(values[i]) : plays(values[i])}`;
      const line = h("p", { class: "hs-peak" }, tr("Le plus : {0}", label(best)));
      return h("section", { class: "shelf" }, h("h2", {}, title), line,
        h("div", { class: "hs-bars", onmouseleave: () => { line.textContent = tr("Le plus : {0}", label(best)); } }, values.map((v, i) =>
          h("div", { class: `hs-col${i === best ? " best" : ""}`, title: label(i), onmouseenter: () => { line.textContent = label(i); } },
            h("span", { class: "hs-val" }, values.length <= 12 && v ? (byTime ? `${fmtCount(Math.round(v / 60))} h` : fmtCount(v)) : ""),
            h("span", { class: "hs-bar", style: v ? `height:max(2px, calc((100% - 34px) * ${v / top}))` : "height:0" }),
            h("span", { class: "hs-name" }, axis(i))))));
    };
    const calendar = () => {
      const rows = [];
      for (let m = 0, start = 0; m < 12; m++) {
        const len = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
        rows.push(h("div", { class: "yy-row" },
          h("span", { class: "yy-month" }, MONTH_SHORT[m]),
          h("div", { class: "yy-days" }, s.days.slice(start, start + len).map((d, i) =>
            h("span", { class: `yy-day ${d === 0 ? "d0" : d === 5 ? "" : `hs-l${d}`}`, title: `${i + 1} ${MONTH_NAMES[m]}` })))));
        start += len;
      }
      return h("section", { class: "shelf" }, h("h2", {}, tr("Jour par jour")), h("div", { class: "yy-cal" }, h("div", { class: "yy-grid" }, rows),
        h("div", { class: "yy-legend" }, h("span", { class: "yy-key" }, tr("Moins"), ["d0", "hs-l1", "hs-l2", "hs-l3", "hs-l4"].map((c) => h("span", { class: `yy-day ${c}` })), tr("Plus")))));
    };

    // Classements, un à la fois. Image et page demandées seulement pour les lignes qui arrivent à l'écran.
    const lists = [[tr("Artistes"), "artist", s.top_artists], [tr("Titres"), "track", s.top_tracks], ["Albums", "album", s.top_albums]];
    const rankHost = h("div", {}), rankSeg = h("div", { class: "seg seg-small" });
    const seen = new IntersectionObserver((entries) => entries.forEach((e) => { if (e.isIntersecting) { seen.unobserve(e.target); e.target.find(); } }));
    // Temps et écoutes, celui du classement d'abord ; temps inconnu de Deezer : les écoutes seules.
    const both = (t) => {
      const values = [plays(t.plays)];
      if (t.minutes) values[byTime ? "unshift" : "push"](fmtMinutes(t.minutes));
      return values.join(" · ");
    };
    const rankRow = (kind, t, i) => {
      // Un titre a aussi son code : « Intro » de deux albums du même artiste sont deux lignes.
      const key = `${kind}|${t.title}|${t.artist}${kind === "track" ? `|${t.isrc}` : ""}`;
      const img = h("img", { src: FALLBACK_COVER, alt: "", class: kind === "artist" ? "round" : null });
      const row = h("button", { class: "mm-track", disabled: true },
        h("span", { class: "mm-rank" }, String(i + 1)), img,
        h("div", { class: "mm-text" }, h("div", { class: "mm-name" }, t.title),
          h("div", { class: "mm-sub" }, kind === "artist" ? tr("Depuis {0}", historyDay(t.since, {})) : t.artist)),
        h("span", { class: "mm-sub" }, both(t)));
      const show = (link) => {
        if (!link) return;
        if (link.picture) img.src = link.picture;
        row.disabled = false;
        row.onclick = () => go("collection", { kind: kind === "artist" ? "artist" : "album", id: link.id });
      };
      if (historyLinks.has(key)) show(historyLinks.get(key));
      else {
        row.find = async () => {
          // Réseau absent ou trop de demandes : pas retenu, redemandé au prochain affichage.
          try { historyLinks.set(key, await invoke("history_link", { kind, title: t.title, artist: t.artist, isrc: t.isrc })); }
          catch {
            // Un second essai, si la ligne est encore à l'écran. Avant, elle restait sans image, et son bouton inactif.
            if (!row.retried) { row.retried = true; setTimeout(() => { if (row.isConnected) seen.observe(row); }, 5000); }
            return;
          }
          show(historyLinks.get(key));
        };
        seen.observe(row);
      }
      return row;
    };
    const showRank = (i, all = false) => {
      p.hr = i;
      [...rankSeg.children].forEach((b, k) => b.classList.toggle("active", k === i));
      const [, kind, list] = lists[i];
      seen.disconnect();
      rankHost.replaceChildren(h("div", { class: "mm-tracks" }, (all ? list : list.slice(0, 10)).map((t, n) => rankRow(kind, t, n))));
      if (list.length > 10) rankHost.append(h("button", { class: "btn glass hs-more", onclick: () => showRank(i, !all) }, all ? tr("Voir moins") : tr("Voir plus")));
    };
    lists.forEach(([label], i) => rankSeg.append(h("button", { onclick: () => showRank(i) }, label)));
    showRank(p.hr ?? 0);

    const updateHost = h("div", {});
    const actions = h("div", { class: "set-actions hs-actions" },
      // Le même bouton déplie et replie. Avant, il disparaissait, et la carte ne se refermait plus.
      h("button", { class: "btn glass", onclick: (e) => {
        const open = !updateHost.firstChild;
        updateHost.replaceChildren(...(open ? [exportCard(false)] : []));
        e.currentTarget.textContent = open ? tr("Replier la mise à jour") : tr("Mettre à jour mes données");
      } }, tr("Mettre à jour mes données")),
      h("button", { class: "btn glass danger-btn", onclick: async () => {
        // Un import en cours les remettrait juste après.
        if (historyBusy) { toast(tr("Attends la fin de la mise à jour.")); return; }
        if (!await askConfirm(tr("Supprimer ces données ?"), tr("Les écoutes sont effacées de cet ordinateur, pas de Deezer."), tr("Supprimer"), true)) return;
        try { await invoke("delete_history"); } catch (e) { err(e); return; }
        Object.assign(p, { hy: 0 }); saveNav(); reload();
      } }, tr("Supprimer ces données ({0})", fmtMo(s.size))));
    const perDay = Math.floor(s.plays / Math.max(1, s.listened_days));
    body.replaceChildren(h("div", { class: "mm" },
      h("h1", { class: "hs-title" }, year ? String(year) : tr("Depuis le début")),
      h("p", { class: "hs-date" }, tr("Stats au {0}", historyDay(s.imported, { day: "numeric" }, undefined)),
        // Ce que le fichier contient vraiment : un vieux fichier importé aujourd'hui s'arrête bien avant.
        s.plays ? h("span", {}, tr("Écoutes du {0} au {1}", historyDay(s.first), historyDay(s.last))) : null),
      h("div", { class: "hs-picks" },
        s.years.length > 1 ? h("div", { class: "seg seg-small hs-years" }, [0, ...[...s.years].reverse()].map((y) =>
          h("button", { class: y === year ? "active" : "", onclick: set({ hy: y }) }, y ? String(y) : tr("Toutes")))) : null,
        h("div", { class: "seg seg-small" },
          h("button", { class: byTime ? "active" : "", onclick: set({ ht: true }) }, tr("Temps")),
          h("button", { class: byTime ? "" : "active", onclick: set({ ht: false }) }, tr("Écoutes"))),
        s.plays ? h("div", { class: "seg seg-small" },
          h("button", { class: charting ? "" : "active", onclick: set({ hc: false }) }, tr("Résumé")),
          h("button", { class: charting ? "active" : "", onclick: set({ hc: true }) }, tr("Graphiques"))) : null),
      ...(!s.plays ? [h("p", { class: "empty" }, tr("Aucune écoute cette année-là."))] : !charting ? [
        h("div", { class: "mm-tiles" },
          tile(fmtMinutes(s.minutes), tr("d'écoute")),
          tile(fmtMinutes(s.minutes_per_day), tr("par jour en moyenne"), tr("{0} les jours d'écoute", fmtMinutes(Math.floor(s.minutes / Math.max(1, s.listened_days))))),
          tile(fmtCount(s.plays), tr("écoutes"), tr("{0} par jour d'écoute", fmtCount(perDay))),
          tile(fmtCount(s.artists), tr("artistes"), year ? tr("dont {0} découverts", fmtCount(s.discovered)) : null),
          tile(fmtCount(s.tracks), tr("titres différents"), `${fmtCount(s.albums)} albums`),
          tile(fmtCount(s.listened_days), tr("jours d'écoute"), tr("{0} d'affilée au plus", fmtCount(s.streak))),
          tile(value(s.best_day_value), tr("Jour record"), historyDay(s.best_day))),
        h("section", { class: "shelf" }, h("h2", {}, tr("Tes classements")), rankSeg, rankHost),
      ] : [
        year ? bars(tr("Par mois"), s.by_month, MONTH_NAMES, (i) => MONTH_SHORT[i])
          : s.years.length > 1 ? bars(tr("Par année"), s.by_year, s.years, (i) => String(s.years[i])) : null,
        year ? calendar() : null,
        bars(tr("Par heure"), s.by_hour, s.by_hour.map((_, i) => `${i} h – ${i + 1} h`), (i) => (i % 3 ? "" : `${i} h`)),
        bars(tr("Par jour de la semaine"), s.by_weekday, WEEK_DAYS, (i) => WEEK_DAYS[i].slice(0, 3)),
      ]).filter(Boolean),
      s.untimed ? h("p", { class: "hint mm-foot" }, tr("Deezer n'a pas donné la durée de {0} : {1}, mais pas dans le temps d'écoute.", plays(s.untimed), s.untimed > 1 ? tr("elles sont comptées") : tr("elle est comptée"))) : null,
      actions, updateHost,
      h("p", { class: "hint mm-foot" }, tr("Calculé sur cet ordinateur à partir de tes données Deezer. Une écoute compte à partir de 30 secondes."))));
  }

  // Demande des données à Deezer, récupération du fichier quand il est prêt, ou import d'un fichier déjà reçu.
  // `first` : rien d'importé encore, avec l'explication.
  function exportCard(first) {
    const box = h("div", { class: "hs-export" });
    let state = null, failure = "";
    const button = (label, act, main = false) => h("button", { class: `btn ${main ? "primary" : "glass"}`, disabled: historyBusy, onclick: act }, label);
    const run = async (work) => {
      if (historyBusy) return;
      historyBusy = true; failure = ""; paint();
      try { await work(); } catch (e) { logErr(e); failure = friendly(e); }
      historyBusy = false; paint();
      if (historyPaint !== paint) historyPaint?.(); // page rouverte entre-temps : ses boutons se rallument aussi
    };
    const check = async () => {
      failure = ""; paint();
      try { state = await invoke("export_state"); } catch (e) { logErr(e); failure = friendly(e); }
      paint();
    };
    const added = (n) => { toast(n > 1 ? tr("{0} écoutes ajoutées", fmtCount(n)) : n ? tr("1 écoute ajoutée") : tr("Aucune nouvelle écoute dans ce fichier")); historyReload?.(); };
    const start = (download) => run(async () => {
      // Un code déjà donné (téléchargement coupé juste après) n'est pas redemandé.
      if (await invoke("export_needs_code")) {
        await invoke("send_export_code");
        const code = await askText(tr("Code que Deezer vient de t'envoyer par mail"), "Code", { action: tr("Valider") });
        if (code === null) return;
        if (!/^\d{1,9}$/.test(code.replace(/\s/g, ""))) throw new Error(tr("Code incorrect."));
        await invoke("verify_export_code", { code: Number(code.replace(/\s/g, "")) });
      }
      if (download) { added(await invoke("import_history")); return; }
      await invoke("request_export");
      // Demande reçue : notée même si l'état ne se relit pas. Avant, le bouton restait, pour une seule demande par mois.
      state = { requested: true, available: false };
      state = await invoke("export_state").catch(() => state);
    });
    const pickFile = () => {
      const input = h("input", { type: "file", accept: ".xlsx" });
      input.onchange = () => {
        const file = input.files && input.files[0];
        if (!file) return;
        run(async () => {
          // Le sélecteur du Mac ignore `accept` : refusé avant d'être chargé en mémoire.
          if (!/\.xlsx$/i.test(file.name) || file.size > 100 * 1024 * 1024) throw new Error(tr("Choisis le fichier .xlsx envoyé par Deezer."));
          added(await invoke("import_history", new Uint8Array(await file.arrayBuffer())));
        });
      };
      input.click();
    };
    function paint() {
      box.replaceChildren(...[
        first ? h("h2", {}, tr("Tes stats depuis le début")) : null,
        first ? h("p", {}, tr("Deezer garde tout ton historique, mais ne le donne que dans un fichier de tes données. Demande-le ici : l'app le récupère quand il est prêt et calcule tes stats sur cet ordinateur.")) : null,
        state?.available ? h("p", { class: "hs-strong" }, tr("Ton fichier est prêt."))
          : state?.requested ? h("p", { class: "hs-strong" }, tr("Deezer prépare ton fichier : ça prend souvent plusieurs jours. Reviens ici plus tard.")) : null,
        state && !state.requested ? h("p", { class: "hint" }, tr("Deezer peut t'envoyer un code par mail, et n'accepte qu'une demande tous les 30 jours.")) : null,
        failure ? h("p", { class: "hs-strong hs-fail" }, failure) : null,
        historyBusy || (!state && !failure) ? h("p", { class: "hint" }, tr("Un instant…")) : null,
        h("div", { class: "set-actions hs-actions" },
          state?.available ? button(tr("Récupérer mon historique"), () => start(true), true) : null,
          state && !state.requested ? button(tr("Demander mes données à Deezer"), () => start(false), !state.available) : null,
          !state && failure ? button(tr("Réessayer"), check) : null,
          button(tr("Importer le fichier reçu par mail"), pickFile)),
      ].filter(Boolean));
    }
    historyPaint = paint;
    check();
    return box;
  }

  // ---- Mon année : le récap annuel officiel de Deezer (My Deezer Year) de l'année en cours, rédigé par Deezer.
  async function yearStats(body, token) {
    body.replaceChildren(h("p", { class: "empty" }, tr("Chargement de ton année…")));
    let s;
    try { s = await invoke("year_stats", { lang: LANG }); }
    catch (e) {
      if (alive(token)) {
        body.replaceChildren(h("p", { class: "empty" }, tr("Récap indisponible : {0}", friendly(e))),
          h("button", { class: "btn glass", onclick: () => yearStats(body, token) }, tr("Réessayer")));
      }
      return;
    }
    if (!alive(token)) return;
    if (!s) { body.replaceChildren(h("p", { class: "empty" }, tr("Pas encore de récap de l'année : Deezer le publie en fin d'année."))); return; }
    const tile = (f) => h("div", { class: "mm-tile" },
      f.label ? h("div", { class: "mm-label" }, f.label) : null,
      h("div", { class: "mm-value" }, f.value),
      f.note ? h("div", { class: "mm-note" }, f.note) : null);
    const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
    // Calendrier : un carré par jour depuis le 1er janvier, une ligne par mois (0 sans écoute, 1 écouté, 2 jour record,
    // 3 pas encore compté par Deezer).
    const calendar = () => {
      const rows = [];
      let start = 0;
      for (let m = 0; m < 12 && start < s.days.length; m++) {
        const len = new Date(s.year || new Date().getFullYear(), m + 1, 0).getDate();
        const days = s.days.slice(start, start + len);
        rows.push(h("div", { class: "yy-row" },
          h("span", { class: "yy-month" }, s.month_names[m] ?? ""),
          h("div", { class: "yy-days" }, days.map((d) => h("span", { class: `yy-day d${d}` })))));
        start += len;
      }
      const codes = new Set(s.days);
      const legend = (cls, text) => h("span", { class: "yy-key" }, h("span", { class: `yy-day ${cls}` }), text);
      return h("div", { class: "yy-cal" },
        h("div", { class: "yy-grid" }, rows),
        h("div", { class: "yy-legend" },
          legend("d1", tr("Écouté")),
          codes.has(2) ? legend("d2", tr("Jour record")) : null,
          codes.has(0) ? legend("d0", tr("Sans écoute")) : null,
          codes.has(3) ? legend("d3", tr("Pas encore compté")) : null));
    };
    const top = s.top_artist;
    // Classements : artistes, titres ou albums, un à la fois (avant : les trois à la suite).
    const lists = [[tr("Artistes"), s.top_artists, true], [tr("Titres"), s.top_tracks, false], ["Albums", s.top_albums, false]].filter((l) => l[1].length);
    const rankHost = h("div", {});
    const rankSeg = h("div", { class: "seg seg-small" });
    const showRank = (i) => {
      [...rankSeg.children].forEach((b, k) => b.classList.toggle("active", k === i));
      const [, items, round] = lists[i];
      rankHost.replaceChildren(h("div", { class: "mm-tracks" }, items.map((t, n) =>
        h("div", { class: "mm-track" },
          h("span", { class: "mm-rank" }, String(n + 1)),
          h("img", { src: t.picture_url ?? FALLBACK_COVER, alt: "", class: round ? "round" : null }),
          h("div", { class: "mm-text" }, h("div", { class: "mm-name" }, t.title), t.subtitle ? h("div", { class: "mm-sub" }, t.subtitle) : null),
          h("span", { class: "mm-sub" }, t.detail)))));
    };
    lists.forEach(([label], i) => rankSeg.append(h("button", { onclick: () => showRank(i) }, label)));
    if (lists.length) showRank(0);
    const hours = Math.round(s.minutes / 60).toLocaleString(LOCALE);
    const numbers = [...s.figures, ...(s.calendar ? [s.calendar] : [])];
    // Dans l'ordre : le temps d'écoute en grand (heures et minutes), les chiffres, l'artiste n°1, les classements, le rythme
    // (habitudes et calendrier), les moments forts et les genres. Avant : tout à la suite, minutes seulement.
    body.replaceChildren(h("div", { class: "mm fade-in" },
      h("div", { class: "yy-hero" },
        h("div", { class: "yy-hero-kicker" }, `MY DEEZER YEAR${s.year ? ` ${s.year}` : ""}`),
        s.minutes ? h("div", { class: "yy-hero-hours" }, `${hours} h`) : null,
        s.minutes ? h("div", { class: "yy-hero-sub" }, tr("d'écoute · {0} minutes", s.minutes.toLocaleString(LOCALE))) : null,
        s.minutes_note ? h("div", { class: "yy-hero-note" }, s.minutes_note) : null,
        s.rank ? h("div", { class: "yy-hero-rank" }, s.rank) : null),
      numbers.length ? h("div", { class: "mm-tiles" }, numbers.map(tile)) : null,
      top ? h("section", { class: "shelf" }, h("h2", {}, tr("Ton artiste n°1")),
        h("div", { class: "yy-top" },
          h("img", { class: "yy-top-face", src: top.artist.picture_url ?? FALLBACK_COVER, alt: "" }),
          h("div", { class: "yy-top-text" },
            h("div", { class: "yy-top-name" }, top.artist.title),
            top.artist.subtitle ? h("div", { class: "mm-note" }, top.artist.subtitle) : null),
          h("div", { class: "yy-top-parts" }, [top.album, top.track].filter(Boolean).map((x) =>
            h("div", { class: "yy-part" }, h("img", { src: x.picture_url ?? FALLBACK_COVER, alt: "" }),
              h("div", {}, h("div", { class: "mm-sub" }, x.label), h("div", { class: "mm-name" }, x.title))))))) : null,
      lists.length ? h("section", { class: "shelf" }, h("h2", {}, tr("Tes classements")), lists.length > 1 ? rankSeg : null, rankHost) : null,
      s.habits.length || s.days.length ? h("section", { class: "shelf" }, h("h2", {}, tr("Ton rythme")),
        s.habits.length ? h("div", { class: "yy-habits" }, s.habits.map((x) =>
          h("div", { class: "yy-habit" }, h("span", { class: "mm-sub" }, x.label), h("strong", {}, cap(x.value))))) : null,
        s.days.length ? calendar() : null) : null,
      s.moments.length ? h("section", { class: "shelf" }, h("h2", {}, tr("Tes moments forts")),
        h("div", { class: "yy-moments" }, s.moments.map((m) =>
          h("div", { class: "yy-moment" },
            h("img", { src: m.picture_url ?? FALLBACK_COVER, alt: "" }),
            h("div", {},
              m.label ? h("div", { class: "mm-sub" }, m.label) : null,
              h("div", { class: "mm-name" }, m.title),
              m.subtitle ? h("div", { class: "mm-sub" }, m.subtitle) : null,
              m.detail ? h("div", { class: "mm-note yy-accent" }, m.detail) : null))))) : null,
      s.genres.length || s.top_genre ? h("section", { class: "shelf" }, h("h2", {}, s.genres_title ?? tr("Tes genres")),
        s.top_genre ? h("p", { class: "yy-top-genre" }, tr("Ton genre n°1 : {0}", s.top_genre)) : null,
        s.genres.length ? h("div", { class: "yy-chips" }, s.genres.map((g) => h("span", { class: "yy-chip" + (g === s.top_genre ? " on" : "") }, g))) : null) : null,
      h("p", { class: "hint mm-foot" }, tr("Statistiques officielles de Deezer (My Deezer Year), mises à jour par Deezer."))));
  }

  async function monthStats(body, p, token) {
    body.replaceChildren(h("p", { class: "empty" }, tr("Chargement de ton mois…")));
    let s;
    try { s = await invoke("month_stats", p.y && p.m ? { year: p.y, month: p.m } : {}); }
    catch (e) {
      // Message et « Réessayer » (avant, une page vide).
      if (alive(token)) {
        body.replaceChildren(h("p", { class: "empty" }, tr("Récap indisponible : {0}", friendly(e))),
          h("button", { class: "btn glass", onclick: () => monthStats(body, p, token) }, tr("Réessayer")));
      }
      return;
    }
    if (!alive(token)) return;
    if (!s) { body.replaceChildren(h("p", { class: "empty" }, tr("Pas encore de récap : Deezer le prépare après au moins un quart d'heure d'écoute dans le mois."))); return; }
    recapSeen(s.year, s.month);
    const at = s.months.findIndex(([y, m]) => y === s.year && m === s.month);
    const older = at >= 0 ? s.months[at + 1] : null;
    const newer = at > 0 ? s.months[at - 1] : null;
    const open = (ym) => () => { const params = { tab: "month", y: ym[0], m: ym[1] }; stack[stack.length - 1].params = params; go("library", params, false); };
    const name = MONTH_NAMES[s.month - 1] ?? "";
    const diff = s.previous_minutes ? Math.round((s.minutes - s.previous_minutes) / s.previous_minutes * 100) : null;
    const tile = (value, label, note) => h("div", { class: "mm-tile" }, h("div", { class: "mm-value" }, value), h("div", { class: "mm-label" }, label), note ? h("div", { class: "mm-note" }, note) : null);
    const maxGenre = Math.max(1, ...s.top_genres.map((g) => g.minutes));
    const artist = (a, title, note) => h("button", { class: "mm-artist", onclick: () => go("collection", { kind: "artist", id: a.id }) },
      h("img", { src: a.picture_url ?? FALLBACK_COVER, alt: "" }), h("div", { class: "mm-name" }, title), h("div", { class: "mm-sub" }, note));
    const artists = h("div", { class: "mm-artists" }), moreArtists = h("button", { class: "btn glass hs-more", hidden: s.top_artists.length <= 5 });
    const showArtists = (all) => {
      artists.replaceChildren(...s.top_artists.slice(0, all ? undefined : 5).map((a, i) => artist(a, `${i + 1}. ${a.name}`, fmtMinutes(a.minutes))));
      moreArtists.textContent = all ? tr("Voir moins") : tr("Voir plus");
      moreArtists.onclick = () => showArtists(!all);
    };
    showArtists(false);
    body.replaceChildren(h("div", { class: "mm fade-in" },
      h("div", { class: "mm-head" },
        h("button", { class: "icon-btn", "aria-label": tr("Mois précédent"), disabled: !older, onclick: older ? open(older) : null }, "‹"),
        h("h1", {}, `${name.charAt(0).toUpperCase()}${name.slice(1)} ${s.year}`),
        h("button", { class: "icon-btn", "aria-label": tr("Mois suivant"), disabled: !newer, onclick: newer ? open(newer) : null }, "›")),
      h("div", { class: "mm-tiles" },
        tile(fmtMinutes(s.minutes), tr("d'écoute"),
          [diff !== null ? tr("{0}{1} % par rapport au mois d'avant", diff >= 0 ? "+" : "−", Math.abs(diff)) : null,
            s.average_minutes ? tr("Moyenne sur Deezer : {0}", fmtMinutes(s.average_minutes)) : null].filter(Boolean).join(" · ")),
        tile(s.streams.toLocaleString(LOCALE), tr("écoutes")),
        tile(s.tracks.toLocaleString(LOCALE), tr("titres différents"), s.discovered ? tr("dont {0} découverts", s.discovered) : null),
        tile(s.artists.toLocaleString(LOCALE), tr("artistes"))),
      s.period ? h("p", { class: "mm-period" }, tr("Tu écoutes surtout {0}.", PERIODS[s.period] ?? s.period)) : null,
      s.top_artists.length ? h("section", { class: "shelf" }, h("h2", {}, tr("Tes artistes du mois")), artists, moreArtists) : null,
      s.fan ? h("section", { class: "shelf" }, h("h2", {}, tr("Ton rang de fan")),
        h("button", { class: "mm-tile mm-fan", onclick: () => go("collection", { kind: "artist", id: s.fan.id }) },
          h("img", { src: s.fan.picture_url ?? FALLBACK_COVER, alt: "" }),
          h("div", { class: "mm-text" }, h("div", { class: "mm-name" }, s.fan.name), h("div", { class: "mm-sub" }, tr("N° {0} sur {1} fans", fmtCount(s.fan.rank), fmtCount(s.fan.fans)))))) : null,
      s.new_artists.length ? h("section", { class: "shelf" }, h("h2", {}, tr("Tes découvertes du mois")),
        h("div", { class: "mm-artists" }, s.new_artists.map((a) =>
          artist(a, a.name, `${new Date(a.date).toLocaleDateString(LOCALE, { day: "numeric", month: "short", timeZone: "UTC" })} · ${fmtMinutes(a.minutes)}`)))) : null,
      s.top_tracks.length ? h("section", { class: "shelf" }, h("h2", {}, tr("Tes titres du mois")),
        h("div", { class: "mm-tracks" }, s.top_tracks.map((t, i) =>
          h("button", { class: "mm-track", disabled: !t.album_id, onclick: () => go("collection", { kind: "album", id: t.album_id }) },
            h("span", { class: "mm-rank" }, String(i + 1)),
            h("img", { src: t.cover_url ?? FALLBACK_COVER, alt: "" }),
            h("div", { class: "mm-text" }, h("div", { class: "mm-name" }, t.title), h("div", { class: "mm-sub" }, t.artist)),
            h("span", { class: "mm-sub" }, tr("{0} écoute{1}", t.streams, t.streams > 1 ? "s" : "")))))) : null,
      s.top_genres.length ? h("section", { class: "shelf" }, h("h2", {}, tr("Tes genres")),
        h("div", { class: "mm-genres" }, s.top_genres.map((g) =>
          h("div", { class: "mm-genre" },
            h("div", { class: "mm-genre-row" }, h("span", {}, g.name), h("span", { class: "mm-sub" }, fmtMinutes(g.minutes))),
            h("div", { class: "mm-bar" }, h("span", { style: `width:${Math.round(g.minutes / maxGenre * 100)}%` })))))) : null,
      h("p", { class: "hint mm-foot" }, tr("Statistiques officielles de Deezer (My Deezer Month), mises à jour par Deezer."))));
  }

  // ---- Barre d'actions des pages (cœur d'un album ou d'un artiste, lien, aléatoire)
  // Albums et artistes favoris (Bibliothèque) : leurs identifiants, lus une fois par type et par profil.
  const favorites = { album: null, artist: null };
  // Dernier envoi par album ou artiste : le suivant l'attend. Avant, ajouter puis retirer vite pouvait arriver à l'envers
  // chez Deezer (album gardé en favori, cœur vide).
  const favoriteSends = new Map();
  function favoriteIds(kind) {
    favorites[kind] ??= invoke(kind === "album" ? "user_albums" : "user_artists")
      .then((list) => new Set(list.map((c) => c.id)))
      .catch(() => { favorites[kind] = null; return new Set(); });
    return favorites[kind];
  }
  function favButton(kind, id) {
    const b = h("button", { class: "icon-act", "data-fav": `${kind}:${id}` });
    const paint = (on) => {
      b.classList.toggle("on", on);
      setIcon(b, on ? "heart-fill" : "heart");
      b.setAttribute("aria-label", on ? tr("Retirer de ta bibliothèque") : tr("Ajouter à ta bibliothèque"));
      b.title = b.getAttribute("aria-label");
    };
    paint(false);
    favoriteIds(kind).then((ids) => paint(ids.has(id)));
    b.onclick = async () => {
      // Ce que montre le cœur décide. Avant, vide faute de liste (réseau, clic trop tôt), il retirait un album déjà gardé.
      const on = !b.classList.contains("on");
      const ids = await favoriteIds(kind);
      if (on && ids.has(id)) { paint(true); return; }
      on ? ids.add(id) : ids.delete(id);
      paint(on);
      const key = `${kind}:${id}`, gen = profileGen;
      heartSending(key, !on);
      const send = (favoriteSends.get(key) ?? Promise.resolve()).then(() => {
        // Autre profil ouvert pendant l'attente de l'envoi d'avant : celui-ci irait chez lui.
        if (gen !== profileGen) throw tr("le profil Deezer a changé : rien n'a été envoyé");
        return invoke("set_favorite", { kind, id, on });
      });
      favoriteSends.set(key, send.catch(() => {}));
      try {
        await send;
        heartSent(key, on);
        libKept = { gen: -1 };
        toast(on ? tr("Ajouté à ta bibliothèque") : tr("Retiré de ta bibliothèque"));
      } catch (e) {
        const real = heartSent(key);
        if (real !== null) { real ? ids.add(id) : ids.delete(id); paint(real); }
        err(e);
      }
    };
    return b;
  }
  // Une de ses playlists : publique (globe) ou privée (cadenas) ; un clic change. Le bouton lien, caché tant qu'elle
  // est privée (son lien ne s'ouvre pour personne d'autre), suit.
  function visibilityButton(c, link) {
    const b = h("button", { class: "icon-act" });
    const paint = () => {
      setIcon(b, c.public ? "globe" : "lock");
      b.setAttribute("aria-label", c.public ? tr("Publique : clic pour la rendre privée") : tr("Privée : clic pour la rendre publique"));
      b.title = b.getAttribute("aria-label");
      if (link) link.hidden = !c.public;
    };
    paint();
    b.onclick = async () => {
      if (b.disabled) return; // un seul changement à la fois
      b.disabled = true;
      const want = !c.public;
      try {
        await invoke("playlist_set_public", { playlistId: c.id, public: want });
        c.public = want;
        paint();
        toast(want ? tr("Playlist publique") : tr("Playlist privée"));
      } catch (e) { err(e); }
      b.disabled = false;
    };
    return b;
  }

  function linkButton(url) {
    const b = h("button", { class: "icon-act", "aria-label": tr("Copier le lien"), title: tr("Copier le lien"),
      onclick: async () => toast((await copyText(url)) ? tr("Lien copié") : tr("Copie impossible")) });
    setIcon(b, "share");
    return b;
  }
  function shuffleButton(onclick) {
    const b = h("button", { class: "shuffle-big", "aria-label": tr("Aléatoire"), title: tr("Aléatoire"), onclick });
    setIcon(b, "shuffle");
    return b;
  }

  // Page d'où partent les lectures d'une liste : Deezer la reçoit avec chaque écoute et en tire « Écouté récemment ».
  // Titres aimés : leur playlist Deezer. Les autres listes (mix, MP3) n'en ont pas.
  // `name` : le nom de la page, montré dans la file (« de … »).
  const playFrom = (c) => ({ name: titleOf(c), ctx: c.kind === "loved" ? (sessionInfo?.loved_playlist_id ? ["playlist", sessionInfo.loved_playlist_id] : null)
    : ["album", "playlist", "artist"].includes(c.kind) && c.id > 0 ? [c.kind, c.id] : null });

  // Clic droit sur l'en-tête d'une page : le même menu que sur sa carte (accueil, barre latérale, pochette, lien…). Avant,
  // seulement « Renommer » sur le nom et la pochette à changer. Épinglée d'ici, la page garde le sous-titre et la taille
  // d'image d'une carte.
  const pageMenu = (c, key = "") => (e) => {
    const n = c.tracks.length;
    showCtx(e, { ...c, key, cover_url: c.cover_url?.replace("/1000x1000-", "/500x500-") ?? null,
      subtitle: c.kind === "artist" ? "Artiste" : c.kind === "playlist" ? (n > 1 ? `${n} titres` : n ? "1 titre" : "Playlist")
        : ["loved", "mp3"].includes(c.kind) ? "" : (c.subtitle ?? "").replace(/^(Album|Mix) · /, "") });
  };

  // ---- Détail (playlist / album / artiste)
  // Page artiste, comme dans l'application d'origine : titres populaires, dernière sortie, discographie, similaires.
  function renderArtist(root, c) {
    const top = c.tracks;
    let all = false;
    const popHost = h("div", {});
    const paintPop = () => {
      const shown = all ? top : top.slice(0, 5);
      popHost.replaceChildren(...[trackList(shown, top, null, null, playFrom(c)),
        top.length > 5 ? h("button", { class: "btn glass more-tracks", onclick: () => { all = !all; paintPop(); } }, all ? tr("Réduire") : tr("Afficher les {0} titres", top.length)) : null].filter(Boolean));
    };
    paintPop();

    const byGroup = (g) => c.albums.filter((a) => a.group === g);
    const latest = c.latest;
    // Comme l'app Deezer : la photo de l'artiste sur toute la largeur, son nom en grand dessus, puis le cœur (artiste
    // suivi) et le lien. Avant, une photo ronde et « Lecture » / « Aléatoire ».
    const photo = c.cover_url ? c.cover_url.replace(/\/\d+x\d+-/, "/1000x1000-") : FALLBACK_COVER;
    const fans = trText((c.subtitle ?? "").replace(/^Artiste · /, ""));
    root.replaceChildren(h("div", { class: "fade-in" },
      h("div", { class: "artist-hero", oncontextmenu: pageMenu(c) },
        h("img", { src: photo, alt: "", onerror: (e) => { if (c.cover_url && e.target.src !== c.cover_url) e.target.src = c.cover_url; } }),
        h("div", { class: "artist-hero-text" }, h("h1", {}, c.title), fans ? h("p", {}, fans) : null)),
      h("div", { class: "act-row" }, favButton("artist", c.id), linkButton(`https://www.deezer.com/artist/${c.id}`)),
      latest ? h("section", { class: "shelf" }, h("h2", {}, tr("Dernière sortie")),
        h("button", { class: "latest", onclick: () => go("collection", { kind: "album", id: latest.id }) },
          h("img", { src: latest.cover_url ?? FALLBACK_COVER, alt: "" }),
          h("div", {}, h("div", { class: "l-sub" }, trText(latest.subtitle)), h("div", { class: "l-title" }, latest.title),
            h("span", { class: "btn glass" }, tr("Voir la sortie"))))) : null,
      top.length ? h("section", { class: "shelf" }, h("h2", {}, tr("Titres populaires")), popHost) : null,
      shelf("Albums", byGroup("album")),
      shelf(tr("Singles et EP"), byGroup("single")),
      shelf("Compilations", byGroup("compilation")),
      shelf(tr("Apparaît dans"), c.appears_on ?? []),
      shelf(tr("Artistes similaires"), c.related)));
  }

  async function collection(root, p, token, fromBack = false, want = 0) {
    const edits = likeEdits;
    // Gardés pour le retour en arrière : 10 min, et 2 min pour une playlist (elle a pu changer sur un autre appareil). Avant,
    // revenir d'un album à sa playlist la retéléchargeait en entier.
    const keep = ["artist", "album", "playlist", "mix"].includes(p.kind);
    const hit = keep && fromBack ? backCache.get(backKey(p)) : null;
    const c = hit && Date.now() - hit.at < (p.kind === "playlist" ? 2 : 10) * 60_000 ? hit.c
      : p.kind === "mix" ? await invoke("open_mix", { key: p.key }) : await invoke("open_collection", { kind: p.kind, id: p.id });
    if (!alive(token)) return;
    if (keep) {
      backCache.delete(backKey(p));
      backCache.set(backKey(p), { c, at: hit && c === hit.c ? hit.at : Date.now() });
      while (backCache.size > 12) backCache.delete(backCache.keys().next().value);
    }
    if (p.kind === "artist" || p.kind === "album") fillHistoryCover(p.kind, p.id, c.cover_url);
    refreshPins([{ kind: p.kind, id: p.id, key: p.key, title: c.title, cover_url: c.cover_url }]);
    if (c.kind === "loved") applyLoved(c.tracks, edits);
    if (c.kind === "artist") { renderArtist(root, c); return; }
    const dated = c.tracks.some((t) => t.added_at);
    let key = savedSort(c.kind, dated);
    // Titres aimés : aucun cœur sur les lignes (tous le sont, il se répétait sur chaque ligne), comme sur l'iPhone ; le
    // clic droit garde « Retirer des titres aimés ».
    const listHost = h("div", { class: c.kind === "loved" ? "no-hearts" : null });
    // Menu de tri maison (le <select> natif s'affiche avec le style du système).
    const label = h("span", {});
    const wayText = h("span", {});
    const paintSort = () => { const [by, back] = sortOf(key); label.textContent = SORTS[by][0]; wayText.textContent = SORTS[by][back ? 3 : 2]; };
    const setSort = (k) => {
      key = k;
      try { localStorage.setItem(`sort:${c.kind}`, key); } catch { /* ignoré */ }
      paintSort();
      renderList();
    };
    const wayBtn = h("button", { class: "sort-btn", "aria-label": tr("Changer de sens"), title: tr("Changer de sens"), onclick: () => setSort(key.endsWith("-") ? key.slice(0, -1) : `${key}-`) }, iconEl("arrows", "way-ic"), wayText);
    paintSort();
    const wrap = h("div", { class: "sort-wrap" });
    const sortBtn = h("button", { class: "sort-btn", "aria-haspopup": "listbox", "aria-label": tr("Trier par"), onclick: (e) => { e.stopPropagation(); toggleSortMenu(); } },
      label, h("span", { class: "chev", "aria-hidden": "true" }, "▾"));
    wrap.append(sortBtn);
    function toggleSortMenu() {
      const open = wrap.querySelector(".sort-menu");
      if (open) { open.remove(); sortBtn.setAttribute("aria-expanded", "false"); return; }
      const menu = h("div", { class: "sort-menu", role: "listbox" }, sortKeysFor(c.kind, dated).map((k) =>
        h("button", { role: "option", "aria-selected": String(k === sortOf(key)[0]), onclick: (e) => {
          e.stopPropagation();
          menu.remove();
          sortBtn.setAttribute("aria-expanded", "false");
          sortBtn.focus();
          if (k !== sortOf(key)[0]) setSort(k);
        } }, h("span", {}, SORTS[k][0]), h("span", { class: "check" }, k === sortOf(key)[0] ? "✓" : ""))),
        // Ses playlists : l'ordre lui-même se change, pour tout le monde sur Deezer.
        ownList && c.tracks.length > 1 ? h("button", { class: "sort-order", onclick: (e) => { e.stopPropagation(); menu.remove(); sortBtn.setAttribute("aria-expanded", "false"); reorder(); } }, h("span", {}, tr("Ranger les titres…"))) : null);
      wrap.append(menu);
      sortBtn.setAttribute("aria-expanded", "true");
      menu.querySelector('[aria-selected="true"]')?.focus();
    }
    const ordered = () => sorted(c.tracks, key);
    const ownList = c.kind === "playlist" && c.owned;
    // Nouvel ordre affiché tout de suite ; l'ancien revient si Deezer le refuse.
    const reorder = () => openPlaylistOrder(c, async (order) => {
      const before = c.tracks;
      const paint = (tracks) => { built = null; c.tracks = tracks; setSort("original"); };
      paint(order);
      try {
        await invoke("playlist_reorder", { playlistId: c.id, trackIds: order.map((t) => t.id) });
        toast(tr("Ordre enregistré"));
      } catch (e) { if (alive(token) && c.tracks === order) paint(before); err(e); }
    });
    // Recherche dans la liste : insensible aux accents et à la casse (voir `norm`) ; chaque mot doit se trouver dans le titre, les artistes ou l'album.
    let query = "";
    const count = h("span", { class: "filter-count" });
    const input = h("input", { type: "search", placeholder: tr("Rechercher dans cette liste"), "aria-label": tr("Rechercher un titre, un artiste ou un album dans cette liste"),
      autocomplete: "off", spellcheck: "false",
      // Rendu une fois la frappe posée (150 ms) : avant, chaque lettre reconstruisait toute la liste.
      oninput: (e) => {
        query = e.target.value;
        clearTimeout(filterTimer);
        filterTimer = setTimeout(() => { renderList(); filterBox.closest(".sortbar")?.scrollIntoView({ block: "nearest" }); }, 150);
      },
      onkeydown: (e) => { if (e.key === "Escape" && query) { e.stopPropagation(); input.value = ""; query = ""; renderList(); } } });
    const filterBox = h("div", { class: "filter-box" }, iconEl("search", "filter-ic"), input, count);
    let filterTimer = 0, listed = false;
    // Liste construite une fois par tri (et à chaque titre retiré) ; la recherche ne fait que masquer les lignes qui ne
    // correspondent pas. Avant, chaque recherche reconstruisait toute la liste (~100 ms pour 3 000 titres).
    let built = null;
    const noMatch = h("p", { class: "empty", hidden: true });
    function renderList() {
      if (!c.tracks.length) {
        built = null;
        count.textContent = "";
        listHost.replaceChildren(h("p", { class: "empty" }, c.kind === "mp3" ? tr("Aucun MP3 pour l'instant : importe le premier avec « Importer un MP3 ».") : tr("Aucun titre.")));
        return;
      }
      if (!built || built.key !== key || built.count !== c.tracks.length) {
        const order = ordered();
        // Dates et pochettes réparées : demandées au premier affichage seulement (elles restent dans les titres) ; avant,
        // chaque lettre tapée, chaque tri et chaque titre retiré les redemandaient à Deezer pour toute la liste.
        const make = listed ? trackListBox : trackList;
        // Longue liste vue depuis le haut : le premier écran tout de suite, le reste juste après son affichage. Avant, 3 000 titres
        // retenaient la page 0,15 s (près d'une seconde sur un PC lent).
        const whole = c.kind === "album" || order.length < 400 || (!listed && want) || root.scrollTop > 600;
        pick.stop(); // lignes refaites : les titres cochés aussi seraient à refaire
        listed = true;
        // La recherche ne filtre que l'affichage : lancer un titre trouvé met toute la liste (dans l'ordre de tri) dans la file.
        const rows = (list, make) => make(list, order, null, extraMenu, playFrom(c), pick);
        const mine = built = { key, count: c.tracks.length, order, hay: null, box: rows(whole ? order : order.slice(0, 100), whole ? make : trackListBox) };
        if (!whole) {
          // Appelée avant toute action qui a besoin de toutes les lignes (retrait, recherche, sélection).
          mine.finish = () => {
            mine.finish = null;
            mine.box.append(...rows(order.slice(100), trackListBox).children);
            if (make === trackList) { fillDates(order, mine.box); checkCovers(order, mine.box); }
            refreshRowIcons(); // titre en cours parmi elles : son icône « pause »
          };
          requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => { if (built === mine && alive(token)) mine.finish?.(); })));
        }
        if (c.kind === "album" && key === "original") numberDiscs(built.box, order);
        listHost.replaceChildren(built.box, noMatch);
      }
      applyFilter();
    }
    // Recherche dans la liste : chaque mot doit se trouver dans le titre, les artistes ou l'album.
    function applyFilter() {
      const words = norm(query).split(/\s+/).filter(Boolean);
      if (words.length) built.finish?.();
      built.hay ??= built.order.map((t) => norm(`${t.title} ${t.artist} ${t.album}`));
      // Lignes des titres seulement (pas les « CD 2 » d'un album, masqués pendant une recherche).
      const rows = built.box.querySelectorAll(":scope > .track");
      built.box.querySelectorAll(":scope > .disc").forEach((d) => { d.hidden = words.length > 0; });
      let shown = 0;
      for (let i = 0; i < rows.length; i++) {
        const ok = !words.length || words.every((w) => built.hay[i].includes(w));
        if (rows[i].hidden === ok) rows[i].hidden = !ok;
        if (ok) shown++;
      }
      count.textContent = query.trim() ? tr("{0} sur {1}", shown, c.tracks.length) : "";
      noMatch.hidden = shown > 0;
      if (!shown) noMatch.textContent = tr("Aucun résultat pour « {0} »", query.trim());
    }
    // Un titre retiré (plus aimé, ou enlevé de la playlist) disparaît tout de suite, sans recharger la page.
    // Résumé de l'en-tête (nombre de titres, durée) recalculé aussi : avant, il gardait l'ancien nombre.
    // Seules ses lignes partent, dans la liste déjà affichée (la même que celle donnée aux lignes pour la lecture). Avant, toute
    // la liste était refaite à chaque titre : 100 titres retirés d'un coup la refaisaient 100 fois.
    const drop = (...ids) => {
      const gone = new Set(ids);
      const keep = (list) => { let n = 0; for (const t of list) if (!gone.has(t.id)) list[n++] = t; list.length = n; };
      if (built) {
        built.finish?.();
        if (built.order !== c.tracks) keep(built.order);
        built.hay = null;
        built.box.querySelectorAll(":scope > .track").forEach((row) => { if (gone.has(Number(row.dataset.tid))) row.remove(); });
      }
      keep(c.tracks);
      if (built) built.count = c.tracks.length;
      show(c.tracks);
    };
    const add = (t) => { if (!c.tracks.some((x) => x.id === t.id)) show([{ ...t, added_at: Math.floor(Date.now() / 1000) }, ...c.tracks]); };
    const show = (tracks) => {
      c.tracks = tracks;
      renderList();
      const sum = root.querySelector(".detail-sum");
      if (sum && alive(token)) sum.textContent = tracksSummary(c.tracks, c.release_date); // page quittée : cet en-tête est celui d'une autre
    };
    if (c.kind === "loved") lovedPage = { token, drop, add };
    const pick = trackPicker({
      host: listHost, order: () => { built?.finish?.(); return built?.order ?? []; }, loved: c.kind === "loved",
      remove: c.kind === "loved" ? null : ownList ? async (ids) => {
        try { await invoke("playlist_remove", { playlistId: c.id, trackIds: ids }); drop(...ids); toast(ids.length > 1 ? tr("{0} titres retirés de « {1} »", ids.length, titleOf(c)) : tr("Retiré de « {0} »", titleOf(c))); }
        catch (e) { err(e); }
      } : null,
    });
    // Sa propre playlist : on peut en retirer un titre depuis son menu.
    const extraMenu = c.kind === "mp3" ? (t) => [{ sep: true }, { icon: "pencil", label: tr("Modifier…"), onclick: () => editMp3(t) },
      { icon: "trash", label: tr("Supprimer du compte…"), danger: true, onclick: async () => { if (await deleteMp3(t)) drop(t.id); } }]
      : c.kind === "playlist" && c.owned ? (t) => [{ sep: true }, { icon: "minus-circle", label: tr("Retirer de cette playlist"), danger: true, onclick: async () => {
      try { await invoke("playlist_remove", { playlistId: c.id, trackIds: [t.id] }); drop(t.id); toast(tr("Retiré de « {0} »", titleOf(c))); }
      catch (e) { err(e); }
    } }] : null;
    renderList();
    // Album sans image chez Deezer (image vide, grise) : la pochette de ses titres, s'ils en ont une, tout de suite.
    const EMPTY_PIC = "d41d8cd98f00b204e9800998ecf8427e";
    if (c.kind === "album" && (!c.cover_url || c.cover_url.includes(EMPTY_PIC))) {
      const own = c.tracks.find((t) => t.cover_url && !t.cover_url.includes(EMPTY_PIC))?.cover_url;
      if (own) c.cover_url = own.replace(/\/\d+x\d+-/, "/1000x1000-");
    }
    if (c.kind === "album") {
      repairAlbumCovers([{ kind: "album", id: c.id, cover_url: c.cover_url }], (fixed) => {
        if (!alive(token)) return;
        c.cover_url = fixed.cover_url;
        const img = root.querySelector(".detail-cover");
        if (img) img.src = fixed.cover_url;
      });
    }

    root.replaceChildren(h("div", { class: "fade-in" },
      h("div", { class: "detail", oncontextmenu: pageMenu(c, p.key) },
        customCover(c) ? h("img", { src: customCover(c), alt: "", title: tr("Clic droit : changer la pochette") })
          : c.cover_url ? h("img", { src: c.cover_url, alt: "", class: "detail-cover" })
          : c.kind === "loved" ? h("div", { class: "ph loved-cover" }, iconEl("heart-fill"))
          : c.kind === "mp3" ? h("div", { class: "ph loved-cover mp3-art" }, iconEl("music"))
          : h("img", { src: FALLBACK_COVER, alt: "" }),
        // Titres aimés et MP3 : leur sous-titre (« Playlist · 808 titres ») répétait le nombre de titres écrit juste sous
        // le nom, comme sur l'iPhone il n'est plus affiché.
        h("div", {}, c.kind === "loved" || c.kind === "mp3" ? null
          // Album : le nom de ses artistes mène à leur page, chacun la sienne. Avant, un simple texte.
          : c.kind === "album" && c.artists?.length ? h("p", { class: "hint" }, "Album · ", ...c.artists.flatMap((a, i) => [i ? ", " : null,
            h("button", { class: "artist-link", onclick: () => go("collection", { kind: "artist", id: a.id }) }, a.title)]))
          : h("p", { class: "hint" }, trText(c.subtitle)),
          // Un seul titre explicite suffit, comme chez Deezer.
          c.kind === "album" && c.tracks.some((t) => t.explicit) ? h("span", { class: "xp word" }, "EXPLICIT") : null,
          h("h1", renamer(c) ? { title: tr("Clic droit : renommer") } : {}, titleOf(c)),
          c.kind !== "artist" && c.tracks.length ? h("p", { class: "hint detail-sum" }, tracksSummary(c.tracks, c.release_date)) : null,
          // Comme l'app Deezer : cœur (album), lien, et l'aléatoire en grand à droite. Avant, « Lecture », « Aléatoire » et
          // « Copier le lien » en gros boutons (la recherche dans la liste est juste en dessous, avec le tri).
          c.tracks.length || c.kind === "mp3" ? h("div", { class: "act-row" },
            c.kind === "album" && c.id > 0 ? favButton("album", c.id) : null,
            // Ses playlists : publique ou privée, et le lien seulement quand elle est publique. Titres aimés : le lien de leur
            // playlist Deezer (avant, aucun).
            ...(c.kind === "playlist" && c.owned && c.id > 0 ? (() => {
              const link = linkButton(`https://www.deezer.com/playlist/${c.id}`);
              return [visibilityButton(c, link), link];
            })() : [["album", "playlist"].includes(c.kind) && c.id > 0 ? linkButton(`https://www.deezer.com/${c.kind}/${c.id}`)
              : c.kind === "loved" && sessionInfo?.loved_playlist_id ? linkButton(`https://www.deezer.com/playlist/${sessionInfo.loved_playlist_id}`) : null]),
            c.kind === "mp3" ? h("button", { class: "btn glass", onclick: importMp3 }, tr("＋  Importer un MP3")) : null,
            c.tracks.length ? shuffleButton(() => {
              // Mode aléatoire allumé, comme sur iPhone. Avant, la liste était mélangée à part : le bouton du lecteur restait éteint,
              // et le couper ne rendait pas l'ordre de la page (celui du tri choisi).
              if (!shuffle) toggleShuffle();
              play(ordered(), Math.floor(Math.random() * c.tracks.length), playFrom(c));
            }) : null) : null)),
      c.tracks.length > 1 ? h("div", { class: "sortbar" }, wrap, wayBtn,
        h("button", { class: "sort-btn", onclick: () => pick.start() }, iconEl("check-circle", "way-ic"), h("span", {}, tr("Sélectionner"))), filterBox) : null,
      listHost,
      shelf("Albums", c.albums)));
  }

  // ------------------------------------------------------------ lecteur
  // ---- Fond du lecteur plein écran : pochette floue (défaut) ou couleurs tirées de la pochette.
  let fullBgMode = "blur";
  try { const m = localStorage.getItem("full_bg"); if (m === "colors") fullBgMode = m; } catch { /* ignoré */ }
  const colorCache = new Map();
  let bgToken = 0;

  // Deux couleurs dominantes d'une pochette (teinte la plus présente, pondérée par saturation et luminosité). Null si illisible.
  function coverColors(url) {
    if (colorCache.has(url)) return Promise.resolve(colorCache.get(url));
    return new Promise((resolve) => {
      const done = (v) => { if (colorCache.size > 60) colorCache.clear(); colorCache.set(url, v); resolve(v); };
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onerror = () => done(null);
      img.onload = () => {
        try {
          const n = 32, cv = document.createElement("canvas");
          cv.width = cv.height = n;
          const g = cv.getContext("2d", { willReadFrequently: true });
          g.drawImage(img, 0, 0, n, n);
          const d = g.getImageData(0, 0, n, n).data;
          const B = 12, bk = Array.from({ length: B }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
          let tr = 0, tg = 0, tb = 0;
          for (let i = 0; i < d.length; i += 4) {
            const r = d[i] / 255, gg = d[i + 1] / 255, b = d[i + 2] / 255;
            tr += r; tg += gg; tb += b;
            const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), l = (mx + mn) / 2, c = mx - mn;
            if (c < 0.12 || l < 0.1 || l > 0.93) continue; // gris, noir et blanc ne donnent pas de couleur
            const sat = c / (1 - Math.abs(2 * l - 1));
            let h = c === 0 ? 0 : mx === r ? ((gg - b) / c) % 6 : mx === gg ? (b - r) / c + 2 : (r - gg) / c + 4;
            h = (h * 60 + 360) % 360;
            const w = sat * (1 - Math.abs(2 * l - 1)) + 0.02, k = Math.floor(h / (360 / B)) % B;
            bk[k].w += w; bk[k].r += r * w; bk[k].g += gg * w; bk[k].b += b * w;
          }
          const ranked = bk.map((x, i) => ({ ...x, i })).filter((x) => x.w > 0).sort((a, b) => b.w - a.w);
          const toHsl = (r, gg, b) => {
            const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), l = (mx + mn) / 2, c = mx - mn;
            const s2 = c === 0 ? 0 : c / (1 - Math.abs(2 * l - 1));
            let h = c === 0 ? 0 : mx === r ? ((gg - b) / c) % 6 : mx === gg ? (b - r) / c + 2 : (r - gg) / c + 4;
            return [(h * 60 + 360) % 360, s2, l];
          };
          let c1, c2;
          if (!ranked.length) {
            // Pochette sans couleur (noir et blanc) : gris foncé neutre.
            const [h] = toHsl(tr, tg, tb);
            c1 = `hsl(${h.toFixed(0)} 8% 22%)`; c2 = `hsl(${h.toFixed(0)} 8% 14%)`;
          } else {
            const a = ranked[0];
            const [h1, s1] = toHsl(a.r / a.w, a.g / a.w, a.b / a.w);
            // Deuxième couleur : une autre teinte assez éloignée, sinon la même en plus sombre.
            const far = ranked.slice(1).find((x) => { const dd = Math.abs(x.i - a.i); return Math.min(dd, B - dd) >= 2 && x.w > a.w * 0.25; });
            c1 = `hsl(${h1.toFixed(0)} ${Math.min(80, s1 * 100).toFixed(0)}% 36%)`;
            if (far) {
              const [h2, s2] = toHsl(far.r / far.w, far.g / far.w, far.b / far.w);
              c2 = `hsl(${h2.toFixed(0)} ${Math.min(75, s2 * 100).toFixed(0)}% 28%)`;
            } else {
              c2 = `hsl(${h1.toFixed(0)} ${Math.min(70, s1 * 100).toFixed(0)}% 20%)`;
            }
          }
          done([c1, c2]);
        } catch { done(null); } // image « contaminée » (pas de CORS) ou canvas indisponible
      };
      img.src = url;
    });
  }

  function applyFullBg(art) {
    const f = $("full"), bg = $("full-bg"), token = ++bgToken;
    f.dataset.bg = fullBgMode;
    const blur = () => { f.dataset.bg = "blur"; bg.style.backgroundImage = art ? `url("${art}")` : ""; };
    if (fullBgMode !== "colors" || !art) { blur(); f.style.removeProperty("--bg1"); f.style.removeProperty("--bg2"); return; }
    bg.style.backgroundImage = "";
    coverColors(art).then((cols) => {
      if (token !== bgToken) return; // un autre titre est arrivé entre-temps
      if (!cols) { blur(); return; } // repli : pochette floue
      f.style.setProperty("--bg1", cols[0]);
      f.style.setProperty("--bg2", cols[1]);
    });
  }
  function chooseFullBg(mode) {
    fullBgMode = mode;
    try { localStorage.setItem("full_bg", mode); } catch { /* ignoré */ }
    applyFullBg(current ? trackCover(current) : null);
  }

  function setTrack(info) {
    // Même titre renvoyé avec ses infos complétées (artistes, pochette réparée) : ses paroles restent. Avant, elles
    // revenaient à « Chargement… » et remontaient en haut quelques secondes après le début (Flow, mixes).
    const sameTrack = current?.id === info.id && !!info.id;
    if (!sameTrack) seekGuard = null; // saut dans le titre d'avant : son temps restait affiché 2 s sous le nouveau
    // Épisode de podcast quitté (fini ou remplacé) : sa position est gardée.
    // Et rendue au lecteur pour y revenir (« précédent », file, touches du clavier) : avant, il l'oubliait après le premier
    // départ, l'épisode repartait de zéro et sa position était remplacée 10 s plus tard.
    if (current && current.id !== info.id && isEpisode(current)) {
      noteEpisode(current, episodePos(current), true);
      episodeMarked = null;
      if (!pendingRestore) resumeEpisodes([current]);
    }
    current = info;
    $("dock").hidden = false; // la barre n'apparaît qu'au premier son
    const art = trackCover(info);
    $("dock-title").textContent = info.title;
    $("dock-title").classList.toggle("xp-before", !!info.explicit);
    const sub = info.artist;
    $("dock-artist").textContent = sub;
    $("dock-cover").hidden = false;
    $("dock-cover").src = art ?? FALLBACK_COVER;
    $("full-title").textContent = info.title;
    $("full-title").classList.toggle("xp-before", !!info.explicit);
    fitFullTitle();
    $("full-artist").textContent = sub;
    // Sans pochette : la pochette de remplacement (jamais celle du titre précédent).
    $("full-cover").src = art ? big(art) : FALLBACK_COVER;
    applyFullBg(art);
    // Seulement l'ancienne et la nouvelle ligne (avant : toutes les lignes de la page à chaque titre).
    document.querySelectorAll(".track.active").forEach((t) => { if (Number(t.dataset.tid) !== info.id) t.classList.remove("active"); });
    document.querySelectorAll(".mix-item.active").forEach((m) => { if (Number(m.dataset.tid) !== info.id) m.classList.remove("active"); });
    document.querySelectorAll(`.mix-item[data-tid="${info.id}"]`).forEach((m) => m.classList.add("active"));
    document.querySelectorAll(".hist-row.active").forEach((r) => { if (Number(r.dataset.tid) !== info.id) r.classList.remove("active"); });
    document.querySelectorAll(`.hist-row[data-tid="${info.id}"]`).forEach((r) => r.classList.add("active"));
    document.querySelectorAll(`.track[data-tid="${info.id}"]`).forEach((t) => {
      t.classList.add("active");
      // Pochette réparée par le cœur (l'ancienne n'existait plus chez Deezer) : la ligne la prend aussi.
      const img = art ? t.querySelector("img") : null;
      if (img && img.getAttribute("src") !== art && img.getAttribute("src") !== FALLBACK_COVER) img.src = art;
    });
    refreshRowIcons();
    applyFullLayout(); // bouton des paroles masqué pour un fichier importé
    if (!sameTrack) {
      lyricsData = null;
      lyricsFor = null; // redemandées pour ce titre, maintenant ou au retour (`lyricsCatchUp`)
      if (lyricsOn && !$("full").hidden) loadLyrics(); // lecteur fermé : chargées à son ouverture (voir `openFull`)
    }
    refreshFullHeart(); // avant : tous les cœurs de la page étaient refaits à chaque titre
  }

  // ---- Progression de lecture
  // Barre du bas : un minuteur la met à jour 4 fois par seconde (la page reste immobile le reste du temps).
  // Lecteur plein écran : une mise à jour par image, pour une avance fluide de la grande barre.
  let drag = null;                    // { ratio } pendant un glissement
  // Glissement en cours dans le mini-lecteur : on affiche la position qu'il vise ({ ms, until }), jusqu'à la confirmation du lecteur.
  let remote = null, remoteTimer = 0;
  const remoteOn = () => !!remote && Date.now() < remote.until;
  // Position visée pendant notre propre glissement, envoyée au plus une fois par image au mini-lecteur.
  let previewMs = null;
  const sendPreview = (ms) => {
    const first = previewMs === null;
    previewMs = ms;
    if (first) requestAnimationFrame(() => { const x = previewMs; previewMs = null; if (x !== null) invoke("seek_preview", { ms: x }).catch(() => {}); });
  };
  const barW = { dock: 0, full: 0 };
  let timeTimer = null, hiddenDoc = false, covered = false, bgMode = false; // covered : fenêtre recouverte par une autre (Windows, dit par Rust)
  let recoStale = false; // écoute reçue fenêtre cachée ou grand lecteur ouvert : accueil et dernières écoutes à relire au retour
  function refreshStale() {
    if (!recoStale || bgMode || !$("full").hidden) return;
    recoStale = false;
    if (recentShown()) refreshRecoView();
    reloadRecent?.();
  }
  const tCache = ["", ""];
  const clamp01 = (x) => Math.min(1, Math.max(0, x));

  function paintTime(pos, dur) {
    const c = fmt(pos), d = fmt(dur);
    if (c === tCache[0] && d === tCache[1]) return;
    if (c !== tCache[0]) { $("cur").textContent = $("fcur").textContent = c; tCache[0] = c; }
    if (d !== tCache[1]) { $("dur").textContent = $("fdur").textContent = d; tCache[1] = d; }
    // Lu par le lecteur d'écran sur les barres de progression (elles n'annonçaient rien).
    const text = tr("{0} sur {1}", c, d);
    $("bar").setAttribute("aria-valuetext", text);
    $("fbar").setAttribute("aria-valuetext", text);
  }
  // Positionne la barre VISIBLE (le lecteur plein écran recouvre entièrement la barre du bas).
  function setStatic(ratio) {
    if (!$("full").hidden) {
      $("ffill").style.transform = `scaleX(${ratio})`;
      $("fthumb").style.transform = `translateX(${ratio * barW.full}px)`;
    } else {
      $("fill").style.transform = `scaleX(${ratio})`;
      $("thumb").style.transform = `translateX(${ratio * barW.dock}px)`;
    }
  }
  // Lecteur plein écran ouvert : la barre avance pixel par pixel (seul le transform change, aucun recalcul de mise en
  // page). Barre du bas : 4 pas par seconde suffisent.
  let timeRaf = 0, lyricsAt = 0;
  function stopTimer() { clearTimeout(timeTimer); cancelAnimationFrame(timeRaf); timeTimer = null; timeRaf = 0; }
  function startTimer() {
    if (timeTimer !== null) return;
    const tick = () => {
      timeRaf = 0;
      if (!anchor || !anchor.playing || bgMode) { timeTimer = null; return; }
      const full = !$("full").hidden;
      if (!drag && !remoteOn() && anchor.duration_ms) {
        const pos = currentPos();
        setStatic(clamp01(pos / anchor.duration_ms));
        paintTime(pos, anchor.duration_ms);
        const now = Date.now();
        if (lyricsOn && full && now - lyricsAt >= 120) { lyricsAt = now; syncLyrics(pos); }
      }
      // Lecteur plein écran : un pas quand la barre avance d'un pixel (au plus toutes les 120 ms avec les paroles, qui
      // suivent la chanson). Avant : à chaque image de l'écran, jusqu'à 144 fois par seconde, pour un pixel toutes les
      // 120 ms environ.
      if (full) {
        const step = anchor.duration_ms / Math.max(barW.full, 1);
        timeTimer = setTimeout(tick, Math.min(lyricsOn ? 120 : 250, Math.max(16, step)));
      } else timeTimer = setTimeout(tick, 250);
    };
    timeTimer = setTimeout(tick, 0);
  }
  function syncProgress() {
    if (drag || remoteOn()) return;
    if (!anchor || !anchor.duration_ms) { setStatic(0); paintTime(0, anchor ? anchor.duration_ms : 0); stopTimer(); return; }
    const dur = anchor.duration_ms, pos = currentPos();
    setStatic(clamp01(pos / dur));
    paintTime(pos, dur);
    if (lyricsOn && !$("full").hidden) syncLyrics(pos);
    if (anchor.playing && !bgMode) startTimer(); else stopTimer();
  }
  function setBg() {
    const on = minimized || hiddenDoc || covered;
    if (on === bgMode) return;
    bgMode = on;
    document.documentElement.classList.toggle("bg", on);
    if (on) stopTimer(); else syncProgress();
    refreshStale();
  }
  // Les largeurs de barre changent (fenêtre redimensionnée, lecteur plein écran ouvert ou fermé) : on recale.
  new ResizeObserver(() => { barW.dock = $("bar").clientWidth; barW.full = $("fbar").clientWidth; syncProgress(); }).observe($("bar"));
  new ResizeObserver(() => { barW.dock = $("bar").clientWidth; barW.full = $("fbar").clientWidth; syncProgress(); }).observe($("fbar"));
  document.addEventListener("visibilitychange", () => { hiddenDoc = document.hidden; setBg(); lyricsCatchUp(); });

  // Saut (barre, ligne des paroles). Dernière écoute pas encore relancée : le lecteur est vide, la position est gardée
  // pour la reprise. Avant, lecture repartait de l'ancienne position.
  function seekTo(ms) {
    if (anchor) anchor = { ...anchor, position_ms: ms, sent_at_ms: Date.now() };
    episodeWait = null; // déplacé à la main : ce choix compte tout de suite
    optimisticUntil = Date.now() + 500;
    seekGuard = { ms, until: Date.now() + 1500 }; // ignore les positions d'avant le seek
    if (pendingRestore) pendingRestore.ms = ms;
    else invoke("seek", { ms }).catch(err);
    syncProgress();
  }
  // Recule ou avance dans le titre en cours (flèches du clavier, −15 s / +30 s d'un podcast).
  function jump(ms) {
    if (anchor?.duration_ms) seekTo(Math.min(anchor.duration_ms - 1, Math.max(0, currentPos() + ms)));
  }
  function seekFrom(barEl) {
    const ratioAt = (e) => {
      const r = barEl.getBoundingClientRect();
      return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    };
    // Lecture arrêtée pendant le glissement (`player://stopped` remet `anchor` à null) : plus rien à suivre. Avant, chaque
    // mouvement levait une erreur et affichait « Une erreur inattendue… ».
    const commit = (ratio) => { if (anchor) seekTo(Math.floor(ratio * anchor.duration_ms)); };
    const follow = (ratio) => {
      if (!anchor) return;
      drag.ratio = ratio;
      setStatic(ratio);
      paintTime(ratio * anchor.duration_ms, anchor.duration_ms);
      sendPreview(Math.floor(ratio * anchor.duration_ms));
    };
    barEl.addEventListener("pointerdown", (e) => {
      if (!anchor || !anchor.duration_ms || e.button !== 0) return;
      if (IS_MAC) e.preventDefault(); // pas de sélection du texte voisin pendant le glissement
      barEl.setPointerCapture(e.pointerId);
      barEl.classList.add("dragging");
      drag = { ratio: 0 };
      follow(ratioAt(e));
    });
    barEl.addEventListener("pointermove", (e) => { if (drag) follow(ratioAt(e)); });
    const end = (e, apply) => {
      if (!drag) return;
      const ratio = e ? ratioAt(e) : drag.ratio;
      drag = null;
      previewMs = null; // un aperçu encore en attente ne doit pas partir après le relâchement
      barEl.classList.remove("dragging");
      if (apply && anchor) commit(ratio);
      else { invoke("seek_preview", { ms: null }).catch(() => {}); syncProgress(); }
    };
    barEl.addEventListener("pointerup", (e) => end(e, true));
    barEl.addEventListener("pointercancel", () => end(null, false));
    // Clavier : ← → = ±5 s
    barEl.addEventListener("keydown", (e) => {
      if (!anchor || !anchor.duration_ms || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      e.preventDefault(); e.stopPropagation();
      const ms = Math.min(anchor.duration_ms - 1, Math.max(0, currentPos() + (e.key === "ArrowRight" ? 5000 : -5000)));
      commit(ms / anchor.duration_ms);
    });
  }

  // Mises à jour optimistes : l'interface réagit au clic sans attendre le retour du moteur.
  let optimisticUntil = 0;
  let seekGuard = null;
  const currentPos = () => (anchor ? Math.min(anchor.position_ms + (anchor.playing ? Date.now() - anchor.sent_at_ms : 0), anchor.duration_ms || Infinity) : 0);
  const setPlayIcon = (playing) => {
    [$("toggle"), $("ftoggle")].forEach((b) => setIcon(b, playing ? "pause" : "play"));
    $("full").classList.toggle("is-paused", !playing); // pochette réduite en pause, pleine taille en lecture
    // Barres animées du titre en cours dans la file : arrêtées en pause (avant, seulement au prochain affichage de la file).
    document.querySelectorAll("#queue-list .eq, .hist-on .eq").forEach((e) => e.classList.toggle("paused", !playing));
    refreshRowIcons();
  };

  // Aléatoire et répétition (mémorisés, renvoyés au lecteur à chaque connexion).
  let shuffle = false, repeat = "off";
  try {
    shuffle = localStorage.getItem("shuffle") === "1";
    const r = localStorage.getItem("repeat");
    if (["off", "all", "one"].includes(r)) repeat = r;
  } catch { /* ignoré */ }
  const REPEAT_LABEL = { off: tr("Répéter : désactivé"), all: tr("Répéter la file"), one: tr("Répéter le titre") };
  function paintModes() {
    for (const id of ["shuffle", "fshuffle"]) {
      $(id).classList.toggle("active", shuffle);
      $(id).setAttribute("aria-pressed", String(shuffle));
      $(id).setAttribute("aria-label", shuffle ? tr("Aléatoire : activé") : tr("Aléatoire : désactivé"));
    }
    for (const id of ["repeat", "frepeat"]) {
      $(id).classList.toggle("active", repeat !== "off");
      setIcon($(id), repeat === "one" ? "repeat-1" : "repeat");
      $(id).setAttribute("aria-label", REPEAT_LABEL[repeat]);
    }
  }
  function toggleShuffle() {
    shuffle = !shuffle;
    try { localStorage.setItem("shuffle", shuffle ? "1" : "0"); } catch { /* ignoré */ }
    paintModes();
    // Les deux traits se rejoignent puis se recroisent avec un rebond (comme sur iPhone).
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) document.querySelectorAll('[data-icon="shuffle"] animate').forEach((a) => a.beginElement());
    invoke("set_shuffle", { enabled: shuffle }).catch(err);
  }
  function cycleRepeat() {
    repeat = { off: "all", all: "one", one: "off" }[repeat];
    try { localStorage.setItem("repeat", repeat); } catch { /* ignoré */ }
    paintModes();
    paintSkips();
    invoke("set_repeat", { mode: repeat }).catch(err);
  }
  // La fenêtre flottante de l'icône peut changer ces réglages : on suit (l'événement « storage » vient des autres fenêtres).
  window.addEventListener("storage", (e) => {
    if (e.key === "open_flow_styles") { askedFlowStyles(); return; }
    if (e.key === "flow_bans") { readDisliked(); paintDislike(); return; } // « Je n'aime pas » dans la fenêtre de l'icône
    if (e.key !== "shuffle" && e.key !== "repeat") return;
    try {
      shuffle = localStorage.getItem("shuffle") === "1";
      const r = localStorage.getItem("repeat");
      repeat = ["off", "all", "one"].includes(r) ? r : "off";
    } catch { return; }
    paintModes();
    paintSkips();
  });
  function syncModes() {
    paintModes();
    invoke("set_shuffle", { enabled: shuffle }).catch(() => {});
    invoke("set_repeat", { mode: repeat }).catch(() => {});
  }
  // ---- Dernière écoute retrouvée au relancement : la file, le titre et la position, en pause ; lecture la reprend là.
  // Gardées dans le stockage de la page (effacées à la déconnexion). La file : au plus 500 titres autour du titre en cours.
  let pendingRestore = null;
  // Page d'où vient la file en cours (voir `play_from`), gardée avec elle : la file reprise repart avec son contexte d'écoute.
  let queueFrom = null;
  let lastPosSaved = 0;
  let resumeOnLaunch = true; // Réglages › Son › Reprendre la dernière écoute
  try { resumeOnLaunch = localStorage.getItem("resume_on_launch") !== "0"; } catch { /* ignoré */ }
  let queueHistory = true; // Réglages › Lecture › Historique dans la file : « Déjà joués » au-dessus du titre en cours
  try { queueHistory = localStorage.getItem("queue_history") !== "0"; } catch { /* ignoré */ }
  // File enregistrée dans un moment creux (voir « player://queue-index »), et rattrapée à la fermeture de la page.
  let queueSaveAsk = 0, queueFrame = 0;
  function saveLastQueueSoon() {
    if (queueSaveAsk) return;
    const run = () => { queueSaveAsk = 0; saveLastQueue(); };
    queueSaveAsk = window.requestIdleCallback ? requestIdleCallback(run, { timeout: 2000 }) : setTimeout(run, 500);
  }
  window.addEventListener("pagehide", () => { if (queueSaveAsk) saveLastQueue(); saveLastPos(true); });
  function saveLastQueue() {
    if (pendingRestore || !queueTracks.length) return;
    storeQueue(queueTracks, queueIndex, queueFrom, queueName);
  }
  // Réécrits à chaque titre : au plus 500 titres autour de celui en cours, dont le premier est à la place `start` de la file.
  function storeQueue(tracks, index, from, name) {
    const start = tracks.length > QUEUE_PIECE ? Math.max(0, index - 100) : 0;
    try { localStorage.setItem("last_queue", JSON.stringify({ tracks: tracks.slice(start, start + QUEUE_PIECE), index: index - start, start, total: tracks.length, from, name })); } catch { /* ignoré */ }
  }
  // File plus longue : gardée aussi en entier, dans la base du moteur web (`localStorage` est limité à 5 Mo), et seulement
  // quand elle change. Avant, le reste était perdu : reprise, une playlist de milliers de titres s'arrêtait au bout de 400.
  const QUEUE_PIECE = 500;
  const queueStore = (mode, run) => new Promise((resolve) => {
    try {
      const req = indexedDB.open("deezer-lite-queue", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("queue");
      req.onerror = () => resolve(null);
      req.onsuccess = () => {
        const db = req.result, done = (v) => { db.close(); resolve(v); };
        try {
          const tx = db.transaction("queue", mode), r = run(tx.objectStore("queue"));
          tx.oncomplete = () => done(r.result ?? null);
          tx.onabort = () => done(null);
        } catch { done(null); }
      };
    } catch { resolve(null); }
  });
  let wholeSaveAsk = 0;
  function saveWholeQueueSoon() {
    if (wholeSaveAsk) return;
    const run = () => {
      wholeSaveAsk = 0;
      if (queueTracks.length > QUEUE_PIECE) queueStore("readwrite", (s) => s.put(queueTracks, "last"));
    };
    wholeSaveAsk = window.requestIdleCallback ? requestIdleCallback(run, { timeout: 2000 }) : setTimeout(run, 500);
  }
  function forgetLastSession() {
    try { localStorage.removeItem("last_queue"); localStorage.removeItem("last_pos"); } catch { /* ignoré */ }
    if (wholeSaveAsk) (window.cancelIdleCallback ?? clearTimeout)(wholeSaveAsk);
    wholeSaveAsk = 0;
    queueStore("readwrite", (s) => s.delete("last"));
  }
  function saveLastPos(force = false) {
    // Toutes les 30 s environ pendant la lecture (la pause, la fermeture et l'arrêt l'enregistrent tout de suite). 29 : fenêtre
    // cachée, le rappel arrive toutes les 30 s, et un rien trop tôt il aurait été ignoré.
    if (pendingRestore || !current || (!force && Date.now() - lastPosSaved < 29000)) return;
    const ms = Math.round(currentPos());
    if (force && !ms) return; // lecteur arrêté (touche Stop) : sa position est à zéro, celle déjà gardée reste
    lastPosSaved = Date.now();
    try { localStorage.setItem("last_pos", JSON.stringify({ id: current.id, ms })); } catch { /* ignoré */ }
  }
  function restoreLastSession() {
    if (!resumeOnLaunch) return;
    let q = null, p = null;
    try { q = JSON.parse(localStorage.getItem("last_queue")); p = JSON.parse(localStorage.getItem("last_pos")); } catch { return; }
    const t = q && Array.isArray(q.tracks) ? q.tracks[q.index] : null;
    if (!t) return;
    let ms = p && p.id === t.id ? Number(p.ms) || 0 : 0;
    // Titre gardé à sa toute fin (file écoutée jusqu'au bout) : il repart du début. Avant, la reprise y sautait et rien ne
    // jouait : il fallait un 2e appui.
    if (t.duration_s && ms + 2000 >= t.duration_s * 1000) ms = 0;
    pendingRestore = { tracks: q.tracks, index: q.index, ms, from: q.from ?? null, name: q.name ?? null, shuffle };
    queueName = pendingRestore.name;
    queueTracks = q.tracks; queueIndex = q.index;
    setTrack(t);
    anchor = { position_ms: ms, duration_ms: (t.duration_s || 0) * 1000, playing: false, sent_at_ms: Date.now() };
    setPlayIcon(false);
    syncProgress();
    renderQueue();
    // `total` : une file de 500 titres pile est déjà entière. Avant, une ancienne plus longue, encore dans la base, la remplaçait.
    if (q.start > 0 || (q.start === 0 && q.tracks.length === QUEUE_PIECE && q.total !== QUEUE_PIECE)) widenLastSession(q, pendingRestore);
  }
  // Le reste de la file reprise, lu sans retarder l'ouverture. File gardée différente (app fermée entre les deux écritures) :
  // le morceau reste.
  let widening = null; // lecture en cours : un appui sur lecture l'attend (voir `resumeLastSession`)
  function widenLastSession(q, r) {
    const read = queueStore("readonly", (s) => s.get("last")).then((all) => {
      if (pendingRestore !== r || !Array.isArray(all) || all.length <= q.tracks.length || !q.tracks.every((t, i) => all[q.start + i]?.id === t.id)) return;
      all.splice(q.start, q.tracks.length, ...q.tracks);
      r.tracks = queueTracks = all;
      r.index = queueIndex = q.start + q.index;
      renderQueue();
    }).catch(() => {}); // lecture jamais bloquée par une file illisible
    widening = Promise.race([read, new Promise((go) => setTimeout(go, 500))]).then(() => { widening = null; });
  }
  // Dernière écoute pas encore relancée : le lecteur n'a pas encore de file, elle n'existe que dans la page. Ajouts,
  // retraits et déplacements sont faits sur elle (et gardés pour la reprise). Avant, un ajout lançait le titre ajouté
  // tout de suite, et l'appui suivant sur lecture remplaçait tout par l'ancienne file.
  // `change(tracks, index)` modifie la liste et renvoie l'index du titre en cours.
  function editPending(change) {
    const r = pendingRestore;
    const tracks = r.tracks.slice();
    const index = change(tracks, r.index);
    if (!tracks[index]) return;
    const same = tracks[index].id === r.tracks[r.index].id;
    pendingRestore = { ...r, tracks, index, ms: same ? r.ms : 0 };
    queueTracks = tracks; queueIndex = index;
    storeQueue(tracks, index, r.from, r.name);
    saveWholeQueueSoon();
    renderQueue();
  }
  // Titres placés juste après celui en cours.
  function queueAdd(...tracks) {
    const done = () => toast(tracks.length > 1 ? tr("{0} titres seront écoutés juste après", tracks.length) : tr("Sera écouté juste après"));
    if (pendingRestore) {
      editPending((q, i) => { q.splice(i + 1, 0, ...tracks); return i; });
      done();
      return;
    }
    resumeEpisodes(tracks).then(() => invoke("queue_add", { tracks, next: true })).then(done).catch(err);
  }
  // `id` : le titre de la ligne (la file du moteur a pu changer depuis son affichage).
  function queueMove(from, to, id) {
    if (!pendingRestore) { invoke("queue_move", { from, to, id }).catch(err); return; }
    editPending((q, cur) => {
      q.splice(to, 0, ...q.splice(from, 1));
      if (from === cur) return to;
      if (from < cur && to >= cur) return cur - 1;
      if (from > cur && to <= cur) return cur + 1;
      return cur;
    });
  }
  function queueRemove(i, id) {
    if (!pendingRestore) { invoke("queue_remove", { index: i, id }).catch(err); return; }
    if (i === pendingRestore.index) return; // le titre gardé lui-même reste (c'est lui que lecture reprend)
    editPending((q, cur) => { q.splice(i, 1); return i < cur ? cur - 1 : cur; });
  }

  // Reprise de la dernière écoute : même file, même titre (`step` : titre suivant ou précédent), même position.
  function resumeLastSession(step = 0) {
    if (widening) { widening.then(() => resumeLastSession(step)); return; }
    const r = pendingRestore;
    if (!r) return; // 2e appui pendant cette attente
    pendingRestore = null;
    // « Suivant » au bout de la file répétée : le premier titre. Avant, le dernier était relancé.
    const index = repeat === "all" && r.index + step >= r.tracks.length ? 0 : Math.min(r.tracks.length - 1, Math.max(0, r.index + step));
    // Saut traité une fois le titre chargé.
    // Refusée (pas de réseau…) : la dernière écoute reste reprenable. Avant, elle était oubliée et l'appui suivant sur
    // lecture ne faisait plus rien.
    // Épisodes de la file reprise : chacun repart où il en était (le titre gardé, lui, à la position gardée).
    // Dans l'ordre affiché, sauf si l'aléatoire vient d'être allumé : là, la file est mélangée.
    resumeEpisodes(step === 0 ? r.tracks.filter((_, i) => i !== index) : r.tracks).then(() =>
      askPlay("play_queue", { tracks: r.tracks, index, from: r.from, ordered: r.shuffle === shuffle }, () => (step === 0 && r.ms > 1000 ? invoke("seek", { ms: r.ms }) : null),
        () => { if (!pendingRestore) pendingRestore = r; }, r.name));
  }

  function togglePlay() {
    if (pendingRestore) { resumeLastSession(); return; }
    const will = !(anchor && anchor.playing);
    if (anchor) anchor = { ...anchor, position_ms: currentPos(), sent_at_ms: Date.now(), playing: will };
    optimisticUntil = Date.now() + 500;
    setPlayIcon(will);
    if (!will) saveLastPos(true); // la réponse du lecteur trouve déjà « en pause » ici : elle ne l'enregistrerait pas
    syncProgress();
    invoke(will ? "resume" : "pause").catch(err);
  }

  // ------------------------------------------------------------ champ de recherche, ↓
  // Le premier résultat (ou la première recherche récente). Avant, le bouton le plus proche sous le champ : avec la barre
  // latérale, c'était un bouton du mini lecteur, ou la croix qui efface une recherche récente.
  function focusBelow() {
    [...$("view").querySelectorAll(".ta-main, .track, .card-main, .hist-item")].find((e) => e.offsetParent !== null)?.focus();
  }

  document.addEventListener("keydown", (e) => {
    if ($("app").hidden) return;
    const typing = e.target instanceof HTMLInputElement && e.target.type !== "range";
    // La fenêtre de saisie gère ses propres touches. Un bouton cliqué puis retiré (« Autoriser ») lui fait perdre le focus :
    // Échap lui est renvoyé. Avant, il ne faisait plus rien.
    const modal = [...document.querySelectorAll("#modal")].pop();
    if (modal) {
      if (e.key === "Escape" && !modal.contains(e.target)) {
        if (document.getElementById("ctx")) closeCtx(); else modal.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      }
      return;
    }
    // Plein écran : F11 ; sur Mac aussi ⌃⌘F, le raccourci de macOS (F11 y affiche le bureau).
    if ((e.key === "F11" && !$("full").hidden) || (IS_MAC && e.metaKey && e.ctrlKey && e.key.toLowerCase() === "f")) { e.preventDefault(); setOsFullscreen(!osFullscreen); return; }
    // ⌘, : les Réglages, comme dans toutes les apps du Mac.
    // Grand lecteur ouvert : refermé d'abord. Avant, les Réglages s'ouvraient derrière lui, invisibles.
    if (IS_MAC && e.metaKey && !e.ctrlKey && !e.altKey && e.key === ",") { e.preventDefault(); if (!$("full").hidden) closeFull(); openSettings(); return; }
    // Échap : d'abord ce qui flotte par-dessus (menu, tri, volume, file d'attente), puis le plein écran, puis le lecteur
    // ou la page. Avant, le plein écran ou la file se fermaient en laissant un menu ouvert.
    if (e.key === "Escape") {
      if (document.getElementById("ctx")) { closeCtx(); return; }
      const sm = document.querySelector(".sort-menu"); if (sm) { sm.remove(); return; }
      if (volPopEl) { closeVolPop(); return; }
      if (picking && $("full").hidden) { picking.stop(); return; }
      if (!queueEl.hidden && queueEl.classList.contains("open")) { closeQueue(); return; }
      // Mac : plein écran quitté seulement depuis le grand lecteur. Ailleurs (app entière en plein écran par le bouton vert),
      // Échap revient à la page précédente : avant, il faisait sortir du plein écran depuis n'importe quelle page.
      if (osFullscreen && !(IS_MAC && $("full").hidden)) { setOsFullscreen(false); return; }
      if (!$("full").hidden) closeFull(); else back();
      return;
    }
    // Champ de recherche : ↓ (seule) va aux résultats. Les autres champs (volume en %) et ⇧↓ / ⌘↓ gardent leur rôle.
    if (typing) { if (e.key === "ArrowDown" && e.target.type === "search" && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); focusBelow(); } return; }
    if (picking && (IS_MAC ? e.metaKey : e.ctrlKey) && e.key.toLowerCase() === "a") { e.preventDefault(); picking.all(); return; }
    // Combinaisons avec une touche de modification (raccourcis du système, sélection…) : pas pour la navigation de l'app.
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // Espace maintenue : une seule bascule.
    if (e.key === " " && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); if (!e.repeat) togglePlay(); }
    // ← → : recule / avance de 10 s dans le titre en cours ; ↑ ↓ : volume ±5 %. Avant, les flèches parcouraient les boutons
    // comme Tab. Curseurs (volume…) et menu contextuel (sous-menus) gardent leurs flèches ; maintenue, la touche répète.
    else if (e.key.startsWith("Arrow") && e.target.type !== "range" && !e.target.closest?.(".ctx-menu")) {
      e.preventDefault();
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        applyVolume(Math.min(100, Math.max(0, Number($("volume").value) + (e.key === "ArrowUp" ? 5 : -5))));
      } else jump(e.key === "ArrowRight" ? 10000 : -10000);
    }
  });


  // ------------------------------------------------------------ fichier d'attente
  let queueTracks = [], queueIndex = 0, qDrag = null, qDragId = 0, queueTimer;
  const queueEl = $("queue");

  let showPast = false;
  // Lignes affichées par section (titres déjà joués, à suivre) : une file de milliers de titres ne reconstruit pas
  // des milliers de lignes à chaque changement de titre. « Afficher plus » en ajoute 200.
  const Q_PAGE = 200;
  let pastShown = Q_PAGE, nextShown = Q_PAGE;
  const qMore = (count, onclick) => h("button", { class: "q-toggle q-more", onclick }, h("span", {}, tr("Afficher {0} titre{1} de plus · {2} restant{3}", Math.min(count, Q_PAGE), count > 1 ? "s" : "", count, count > 1 ? "s" : "")));
  const fmtLong = (sec) => { const m = Math.round(sec / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m} min`; };

  function queueRow(t, i) {
    const clear = () => row.classList.remove("drop-above", "drop-below");
    const over = (e) => {
      if (qDrag === null) return;
      e.preventDefault();
      const r = row.getBoundingClientRect(), below = e.clientY > r.top + r.height / 2;
      row.classList.toggle("drop-below", below); row.classList.toggle("drop-above", !below);
    };
    const isCur = i === queueIndex;
    const row = h("div", { class: "q-row" + (isCur ? " current" : "") + (i < queueIndex ? " past" : ""), draggable: "true", "data-i": i,
      // Atteinte au clavier (Tab), lancée avec Entrée ou Espace comme une ligne de titre. Avant, seul « Retirer » l'était.
      tabindex: "0",
      onkeydown: (e) => {
        if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) { e.preventDefault(); e.stopPropagation(); row.click(); }
      },
      onclick: () => (isCur ? togglePlay() : pendingRestore ? resumeLastSession(i - pendingRestore.index) : askPlay("queue_play", { index: i, id: t.id })),
      oncontextmenu: (e) => showMenu(e, trackMenu(t)),
      ondragstart: (e) => { qDrag = i; qDragId = t.id; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(i)); row.classList.add("dragging"); },
      ondragend: () => { qDrag = null; row.classList.remove("dragging"); $("queue-list").querySelectorAll(".drop-above,.drop-below").forEach((r) => r.classList.remove("drop-above", "drop-below")); },
      // Dès l'arrivée sur la ligne : lâché vite, avant le premier « dragover », le titre revenait à sa place.
      ondragenter: over,
      ondragover: over,
      ondragleave: clear,
      ondrop: (e) => {
        e.preventDefault();
        if (qDrag === null) return;
        const r = row.getBoundingClientRect();
        let to = i + (e.clientY > r.top + r.height / 2 ? 1 : 0);
        if (qDrag < to) to -= 1;
        const from = qDrag, id = qDragId; qDrag = null; clear();
        if (to !== from) queueMove(from, to, id);
      } },
      iconEl("grip", "grip"),
      h("img", { src: trackCover(t) ?? FALLBACK_COVER, alt: "", loading: "lazy", decoding: "async" }),
      h("div", { style: "min-width:0" }, h("div", { class: t.explicit ? "qt with-xp" : "qt" }, h("span", {}, t.title), explicitMark(t)), h("div", { class: "qs" }, t.artist)),
      isCur ? watched(h("span", { class: "eq" + (anchor && anchor.playing ? "" : " paused"), "aria-label": tr("En cours de lecture") }, h("i"), h("i"), h("i")))
        : h("span", { class: "qd" }, fmt(t.duration_s * 1000)));
    if (!isCur) {
      const x = h("button", { class: "icon-btn qx", "aria-label": tr("Retirer de la file"), onclick: (e) => { e.stopPropagation(); queueRemove(i, t.id); } });
      setIcon(x, "x");
      row.append(x);
    }
    return row;
  }

  // Suivant du grand lecteur grisé au dernier titre de la file (sans répétition de la file ni Flow), comme sur iPhone.
  // Pas appelée au démarrage : la file n'existe pas encore (voir `queueTracks`).
  function paintSkips() {
    $("fnext").disabled = !(flowOn || repeat === "all" || queueIndex + 1 < queueTracks.length);
  }

  function renderQueue() {
    paintSkips();
    if (queueEl.hidden) return;
    const list = $("queue-list"), keep = list.scrollTop, n = queueTracks.length;
    const upcoming = Math.max(0, n - queueIndex - 1);
    $("queue-sub").textContent = n ? tr("{0} titre{1} · {2} restantes", n, n > 1 ? "s" : "", fmtLong(queueTracks.slice(queueIndex).reduce((a, t) => a + t.duration_s, 0))) : "";
    if (!n || !queueTracks[queueIndex]) { list.replaceChildren(h("p", { class: "q-empty" }, tr("La file d'attente est vide."))); return; }
    const rows = [];
    // Historique masqué dans les réglages : la file commence au titre en cours.
    if (queueIndex > 0 && queueHistory) {
      const tg = h("button", { class: "q-toggle", "aria-expanded": String(showPast), onclick: () => { showPast = !showPast; renderQueue(); } },
        h("span", {}, tr("Déjà joués · {0}", queueIndex)));
      tg.append(iconEl("chevron-down", "q-chev"));
      rows.push(tg);
      if (showPast) {
        // Les plus récents d'abord à l'écran (juste au-dessus du titre en cours) ; les plus anciens à la demande.
        const from = Math.max(0, queueIndex - pastShown);
        if (from > 0) rows.push(qMore(from, () => { pastShown += Q_PAGE; renderQueue(); }));
        for (let i = from; i < queueIndex; i++) rows.push(queueRow(queueTracks[i], i));
      }
    }
    rows.push(h("div", { class: "q-label" }, tr("En cours de lecture")), queueRow(queueTracks[queueIndex], queueIndex));
    const source = flowOn ? "Flow" : queueName;
    rows.push(h("div", { class: "q-label" }, upcoming ? tr("À suivre · {0}", upcoming) : tr("À suivre"), source ? h("small", {}, tr("de {0}", source)) : null));
    if (!upcoming) rows.push(h("p", { class: "q-empty" }, tr("Rien à suivre. Ajoute des titres avec un clic droit.")));
    else {
      const end = Math.min(n, queueIndex + 1 + nextShown);
      for (let i = queueIndex + 1; i < end; i++) rows.push(queueRow(queueTracks[i], i));
      if (end < n) rows.push(qMore(n - end, () => { nextShown += Q_PAGE; renderQueue(); }));
    }
    list.replaceChildren(...rows);
    list.scrollTop = keep;
  }

  function openQueue() {
    clearTimeout(queueTimer);
    pastShown = nextShown = Q_PAGE; // à chaque ouverture : les 200 premiers de chaque section
    queueEl.hidden = false;
    renderQueue();
    requestAnimationFrame(() => {
      queueEl.classList.add("open");
      $("queue-list").scrollTop = 0; // « En cours » est affiché tout en haut : les titres passés sont repliés
    });
  }
  function closeQueue() {
    queueEl.classList.remove("open");
    clearTimeout(queueTimer);
    queueTimer = setTimeout(() => { queueEl.hidden = true; }, 380);
  }
  const toggleQueue = () => (queueEl.hidden || !queueEl.classList.contains("open") ? openQueue() : closeQueue());

  // ------------------------------------------------------------ paroles
  let lyricsOn = false, lyricsData = null, lyricsFor = null, lyricIdx = -1;
  const isPreview = () => !!current && typeof current.quality === "string" && current.quality.startsWith("Aperçu");
  const lyricsSynced = () => !!lyricsData && lyricsData.synced && !isPreview();
  try {
    lyricsOn = localStorage.getItem("lyrics") === "1";
  } catch { /* ignoré */ }
  const lyricsCache = new Map();
  const LYRICS_NAMES = { deezer: "Deezer", lrclib: "LRCLIB", genius: "Genius" };
  // Toutes les sources, dans l'ordre choisi, et celles éteintes (Réglages > Son). Au départ, Deezer seul est allumé.
  // « lyrics_backups » : réglage d'avant (« 2e source », « 3e source »), repris s'il avait été touché.
  let lyricsOrder = Object.keys(LYRICS_NAMES), lyricsOff = ["lrclib", "genius"];
  try {
    const known = (l) => [...new Set(l)].filter((s) => Object.hasOwn(LYRICS_NAMES, s));
    const saved = JSON.parse(localStorage.getItem("lyrics_sources") ?? "null");
    const before = JSON.parse(localStorage.getItem("lyrics_backups") ?? "null");
    if (Array.isArray(saved?.order) && Array.isArray(saved.off)) {
      lyricsOrder = known([...saved.order, ...lyricsOrder]);
      lyricsOff = known(saved.off);
    } else if (Array.isArray(before)) {
      lyricsOrder = known(["deezer", ...before, ...lyricsOrder]);
      lyricsOff = lyricsOff.filter((s) => !before.includes(s));
    }
  } catch { /* ignoré */ }
  function setLyricsSources(order, off) {
    lyricsOrder = order;
    lyricsOff = off;
    try { localStorage.setItem("lyrics_sources", JSON.stringify({ order, off })); } catch { /* ignoré */ }
    lyricsFor = null; // titre en cours : redemandé dans le nouvel ordre à l'ouverture du lecteur
  }
  // Décalage des paroles de LRCLIB, en millisecondes (négatif : plus tôt). La copie gardée reste telle quelle : le réglage
  // changé vaut aussitôt, sans rien redemander.
  let lrclibShift = -100;
  try {
    const saved = Number(localStorage.getItem("lrclib_shift") ?? -100);
    if (Number.isInteger(saved)) lrclibShift = Math.max(-2000, Math.min(2000, saved));
  } catch { /* ignoré */ }
  function setLrclibShift(ms) {
    lrclibShift = ms;
    try { localStorage.setItem("lrclib_shift", String(ms)); } catch { /* ignoré */ }
    lyricsFor = null; // titre en cours : ses lignes sont refaites à l'ouverture du lecteur
  }
  const shiftLyrics = (data) => (data?.synced && data.source === "lrclib"
    ? { ...data, lines: data.lines.map((l) => ({ ...l, ms: Math.max(0, l.ms + lrclibShift) })) } : data);
  // Source choisie pour un titre (clic droit sur le bouton Paroles), tant que l'app reste ouverte.
  const lyricsChosen = new Map();
  const lyricsSources = (id) => (lyricsChosen.has(id) ? [lyricsChosen.get(id)] : lyricsOrder.filter((s) => !lyricsOff.includes(s)));
  // Paroles gardées par titre et par sources : changer de source n'affiche jamais celles de l'autre.
  const lyricsKey = (id) => `${id}|${lyricsSources(id)}`;
  // Lignes affichées, sans les mentions au-dessus (voir `syncLyrics`).
  let lyricRows = [];

  // ---- Lecteur plein écran : boutons affichés (réglable dans Réglages > Apparence, mémorisé sur cet appareil).
  const FULL_ITEMS = [["fheart", tr("Aimer")], ["frepeat", tr("Répéter")], ["fshuffle", tr("Aléatoire")], ["flyrics", tr("Paroles")], ["fqueue", tr("File d'attente")], ["fvol", "Volume"]];
  let fullHidden = new Set();
  try {
    const a = JSON.parse(localStorage.getItem("full_hidden") || "[]");
    if (Array.isArray(a)) fullHidden = new Set(a.filter((k) => FULL_ITEMS.some((i) => i[0] === k)));
  } catch { /* ignoré */ }
  // Alignement des commandes : « center » (lecture au centre, sous le milieu de la barre) ou « left » (disposition d'origine, à gauche).
  let fullAlign = "center";
  try { if (localStorage.getItem("full_align") === "left") fullAlign = "left"; } catch { /* ignoré */ }
  function setFullAlign(a) {
    fullAlign = a;
    try { localStorage.setItem("full_align", a); } catch { /* ignoré */ }
    applyFullLayout();
  }
  // MP3 importés dans Deezer (identifiant négatif) et fichiers de l'ordinateur : pas de paroles possibles.
  const isLocalTrack = (t) => !!t && (t.id <= 0 || t.id === 9223372036854775807);
  // Épisode de podcast : pas de paroles non plus.
  const lyricsAvailable = () => !isLocalTrack(current) && !isEpisode(current) && !fullHidden.has("flyrics");
  function applyFullLayout() {
    $("full").dataset.align = fullAlign;
    const pod = isEpisode(current);
    const local = isLocalTrack(current) || pod;
    for (const [id] of FULL_ITEMS) {
      const el = id === "fvol" ? document.querySelector("#full .fvol") : $(id);
      // Épisode de podcast : ni paroles ni « J'aime » ; masqués comme un bouton retiré dans les réglages (pas de trou).
      if (el) el.hidden = fullHidden.has(id) || (id === "flyrics" && local) || (pod && ["fheart", "frepeat", "fshuffle"].includes(id));
    }
    // Podcast : −15 s / +30 s à la place de répéter et aléatoire, dans la barre aussi.
    for (const id of ["jback", "jfwd", "fjback", "fjfwd"]) $(id).hidden = !pod;
    for (const id of ["repeat", "shuffle"]) $(id).hidden = pod;
    paintLyricsToggle();
  }
  function toggleFullItem(id) {
    if (fullHidden.has(id)) fullHidden.delete(id); else fullHidden.add(id);
    try { localStorage.setItem("full_hidden", JSON.stringify([...fullHidden])); } catch { /* ignoré */ }
    applyFullLayout();
    if (id === "flyrics" && lyricsOn && lyricsAvailable() && !$("full").hidden) loadLyrics();
  }
  applyFullLayout(); // au démarrage : boutons masqués selon les préférences enregistrées

  function paintLyricsToggle() {
    // Le panneau des paroles n'occupe le lecteur que si elles sont possibles pour ce titre et que le bouton n'est pas masqué.
    $("full").classList.toggle("lyrics-on", lyricsOn && lyricsAvailable()); fitFullTitle(); // autre taille de titre avec les paroles
    $("flyrics").classList.toggle("active", lyricsOn);
    $("flyrics").setAttribute("aria-pressed", String(lyricsOn));
  }

  function renderLyrics() {
    const el = $("lyrics");
    lyricIdx = -1; lyricsHeld = false;
    if (!lyricsData || !lyricsData.lines.length) {
      const names = lyricsSources(lyricsFor).map((s) => LYRICS_NAMES[s]);
      const last = names.pop();
      el.replaceChildren(h("p", { class: "ly-note" }, last ? tr("Pas de paroles sur {0}{1}.", names.length ? tr("{0} ni ", names.join(", ")) : "", last) : tr("Toutes les sources de paroles sont désactivées.")));
      return;
    }
    const synced = lyricsSynced();
    const last = lyricsData.lines.length - 1;
    const rows = lyricsData.lines.map((l, i) => {
      // Passage sans voix : trois points qui s'allument un à un jusqu'à la reprise du chant (voir `syncLyrics`), comme sur iPhone.
      const dots = synced && !l.text.trim() && i < last;
      return h("p", { class: dots ? "sync ly-break" : synced ? "sync" : "plain", "aria-label": dots ? tr("Passage sans voix") : null,
        onclick: synced ? () => { lyricsHeld = false; seekTo(l.ms); } : null }, ...(dots ? [h("i"), h("i"), h("i")] : [l.text.trim() || "♪"]));
    });
    lyricRows = [...rows];
    if (lyricsData.copyright) rows.push(h("p", { class: "ly-note ly-copy" }, lyricsData.copyright));
    // L'aperçu de 30 s est un extrait du milieu du morceau : les horodatages des paroles ne correspondent pas.
    if (lyricsData.synced && isPreview()) rows.unshift(h("p", { class: "ly-note" }, tr("Extrait de 30 s : paroles non synchronisées.")));
    // Mention de la source, en haut, quand les paroles ne viennent pas de Deezer.
    if (lyricsData.source !== "deezer") rows.unshift(h("p", { class: "ly-note ly-src" }, tr("Paroles : {0}", LYRICS_NAMES[lyricsData.source])));
    el.replaceChildren(...rows);
    el.scrollTop = 0;
  }

  async function loadLyrics() {
    // Fenêtre réduite ou cachée : rien n'est demandé (personne ne les lit) ; elles le sont au retour (`lyricsCatchUp`).
    if (!lyricsOn || !current || !lyricsAvailable() || document.hidden || minimized) return;
    const id = current.id, key = lyricsKey(id);
    lyricsFor = id;
    lyricsData = null; // celles d'avant (autre source) : gardées, elles empêchaient le nouvel essai au retour du réseau
    $("lyrics").replaceChildren(h("p", { class: "ly-note" }, tr("Chargement des paroles…")));
    // Réponses gardées pour la session ; « pas de paroles » seulement 30 min (Deezer en ajoute, l'app reste ouverte
    // des jours), et une erreur (réseau) jamais : avant, elle passait pour « pas de paroles » jusqu'à la fermeture.
    const hit = lyricsCache.get(key);
    let failed = false;
    let data = hit && (hit.data || Date.now() - hit.at < 30 * 60 * 1000) ? hit.data : undefined;
    if (data === undefined) {
      // Titre et artiste envoyés à LRCLIB et Genius seulement s'ils sont allumés (ou choisis pour ce titre). La durée, qui
      // sert à trouver la bonne version, n'est pas envoyée.
      const t = current;
      const ask = { id, sources: lyricsSources(id), query: { title: t.title || "", artist: t.artist || "" }, duration: Math.round(t.duration_s || 0) };
      const deezerTrack = id > 0 && id !== 9223372036854775807; // pas de recherche pour un fichier local
      try { data = deezerTrack ? await invoke("lyrics", ask) : null; } catch { data = null; failed = true; }
      if (!failed) {
        if (lyricsCache.size >= 200) lyricsCache.clear();
        lyricsCache.set(key, { data, at: Date.now() });
      }
    }
    if (lyricsFor !== id || lyricsKey(id) !== key || !lyricsOn) return; // autre titre, ou autre source choisie entre-temps
    if (failed) {
      $("lyrics").replaceChildren(h("p", { class: "ly-note" }, tr("Impossible de charger les paroles. Vérifie ta connexion.")));
      return;
    }
    lyricsData = shiftLyrics(data);
    renderLyrics();
    syncLyrics(currentPos()); // en pause aussi : avant, aucune ligne allumée jusqu'à la reprise
  }
  // Clic droit sur le bouton Paroles : source pour le titre en cours, comme l'appui long sur iPhone.
  function lyricsMenu(e) {
    if (!current) { e.preventDefault(); return; }
    const id = current.id;
    const shown = lyricsChosen.get(id) ?? (lyricsFor === id ? lyricsData?.source : null) ?? lyricsSources(id)[0] ?? "deezer";
    showMenu(e, [{ note: tr("Paroles") }, ...Object.entries(LYRICS_NAMES).map(([source, name]) => ({
      label: h("span", { class: "ctx-radio" }, h("span", { class: "ctx-check", "aria-hidden": "true" }, shown === source ? "✓" : ""), name),
      onclick: () => {
        if (current?.id !== id) return; // titre changé, menu resté ouvert
        lyricsChosen.set(id, source);
        // Demandée exprès : réessayée même si la réponse d'avant était vide.
        if (!lyricsCache.get(lyricsKey(id))?.data) lyricsCache.delete(lyricsKey(id));
        setLyricsOn(true);
      },
    }))]);
  }
  function setLyricsOn(on) {
    lyricsOn = on;
    try { localStorage.setItem("lyrics", on ? "1" : "0"); } catch { /* ignoré */ }
    paintLyricsToggle();
    if (on) loadLyrics();
  }
  // Retour dans la fenêtre (ou plus réduite) : paroles du titre en cours si elles n'ont pas été demandées entre-temps.
  function lyricsCatchUp() {
    if (lyricsOn && current && !$("full").hidden && lyricsFor !== current.id) loadLyrics();
  }
  // Paroles pas chargées faute de réseau : nouvel essai quand la connexion revient.
  addEventListener("online", () => { if (lyricsOn && current && lyricsFor === current.id && !lyricsData) loadLyrics(); });

  // Met en avant la ligne en cours et la centre (recherche dichotomique : appelée à chaque image).
  // Texte déplacé à la main : il reste là 4 s après le dernier geste, puis revient à la ligne en cours. Avant, il y revenait à
  // chaque nouvelle ligne : impossible de lire la suite.
  let lyricsHeld = false, lyricsHoldTimer = 0;
  const centerLyric = (behavior) => {
    const box = $("lyrics"), line = lyricRows[lyricIdx];
    if (line) box.scrollTo({ top: line.offsetTop - box.clientHeight / 2 + line.clientHeight / 2, behavior });
  };
  const holdLyrics = () => {
    if (!lyricsSynced()) return;
    lyricsHeld = true;
    clearTimeout(lyricsHoldTimer);
    lyricsHoldTimer = setTimeout(() => { if (lyricsHeld) { lyricsHeld = false; centerLyric("smooth"); } }, 4000);
  };
  for (const name of ["wheel", "touchmove"]) $("lyrics").addEventListener(name, holdLyrics, { passive: true });
  function syncLyrics(pos) {
    if (!lyricsSynced() || $("full").hidden) return;
    const L = lyricsData.lines;
    let lo = 0, hi = L.length - 1, idx = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (L[mid].ms <= pos) { idx = mid; lo = mid + 1; } else hi = mid - 1; }
    if (L[idx + 1] && lyricRows[idx]?.classList.contains("ly-break")) {
      lyricRows[idx].dataset.lit = String(Math.min(3, 1 + Math.floor((pos - L[idx].ms) / (L[idx + 1].ms - L[idx].ms) * 3)));
    }
    if (idx === lyricIdx) return;
    lyricRows[lyricIdx]?.classList.remove("on");
    // Paroles qui viennent de s'afficher (aucune ligne avant) : directement à la bonne ligne. Avant, le texte défilait
    // depuis le début jusqu'à elle.
    const first = lyricIdx < 0;
    lyricIdx = idx;
    const line = lyricRows[idx];
    if (!line) return;
    line.classList.add("on");
    if (!lyricsHeld || first) centerLyric(first ? "auto" : "smooth");
  }

  // ------------------------------------------------------------ réglages : thèmes et fondu enchaîné
  // Couleurs unies, écrites une seule fois dans style.css (voir « Thèmes »).
  const THEMES = [["violet", tr("Violet")], ["vert", tr("Vert")], ["rouge", tr("Rouge")], ["rubis", tr("Rubis")], ["cyan", "Cyan"],
    ["orange", "Orange"], ["indigo", "Indigo"], ["graphite", "Graphite"], ["glacier", "Glacier"], ["ocean", tr("Océan")]];
  // Thème d'avant : le plus proche parmi les nouveaux. Sinon l'app repassait en violet après la mise à jour.
  const OLD_THEMES = { emerald: "vert", rose: "rouge", encre: "rubis", neon: "cyan", amber: "orange", sable: "graphite" };
  let themeId = "violet", crossfade = 0, boostDb = 0; // amplification : aucune par défaut (+4 dB faisait saturer les morceaux mixés fort)
  try {
    const saved = localStorage.getItem("theme"), t = OLD_THEMES[saved] ?? saved;
    if (THEMES.some(([id]) => id === t)) themeId = t;
    const x = Number(localStorage.getItem("crossfade"));
    if (Number.isInteger(x) && x >= 0) crossfade = Math.min(10, x);
    const b = localStorage.getItem("boost");
    if (b !== null && Number.isInteger(Number(b)) && Number(b) >= -10 && Number(b) <= 12) boostDb = Number(b);
  } catch { /* ignoré */ }

  function applyThemePreset(id) {
    themeId = id;
    if (id === "violet") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = id;
    try { localStorage.setItem("theme", id); } catch { /* ignoré */ }
  }
  function applyBoost(db, persist = true) {
    boostDb = db;
    if (persist) { try { localStorage.setItem("boost", String(db)); } catch { /* ignoré */ } }
    invoke("set_boost", { db }).catch(err);
  }
  function applyCrossfade(sec, persist = true) {
    crossfade = sec;
    if (persist) { try { localStorage.setItem("crossfade", String(sec)); } catch { /* ignoré */ } }
    invoke("set_crossfade", { ms: sec * 1000 }).catch(err);
  }
  // Égaliseur 5 bandes (60 Hz, 230 Hz, 910 Hz, 3,6 kHz, 14 kHz ; dB), comme celui de Deezer : interrupteur, préréglages
  // qu'on fait défiler, curseurs verticaux. Toucher un curseur d'un préréglage le recopie dans « Personnalisé ».
  // Mémorisé avec la sortie audio choisie, réappliqué à chaque démarrage.
  const EQ_BANDS = ["60", "230", "910", "3,6k", "14k"];
  const EQ_PRESETS = [
    ["bassBoost", tr("Amplificateur de basses"), [6, 4, 2, 0, 0]], ["bassCut", tr("Réducteur de basses"), [-6, -4, -2, 0, 0]],
    ["trebleBoost", tr("Amplificateur d'aigus"), [0, 0, 2, 4, 6]], ["trebleCut", tr("Réducteur d'aigus"), [0, 0, -2, -4, -6]],
    ["vocal", tr("Voix"), [-2, -1, 3, 4, 2]], ["acoustic", tr("Acoustique"), [4, 2, 1, 2, 3]], ["classical", tr("Classique"), [4, 2, -1, 2, 4]],
    ["dance", "Dance", [5, 3, 0, 2, 3]], ["electronic", tr("Électro"), [5, 2, -1, 2, 5]], ["hipHop", "Hip-hop", [5, 4, 0, 1, 3]],
    ["jazz", "Jazz", [3, 2, -1, 2, 3]], ["pop", "Pop", [-1, 2, 4, 2, -1]], ["rock", "Rock", [5, 2, -2, 2, 5]],
  ];
  const presetGains = (id) => EQ_PRESETS.find((p) => p[0] === id)?.[2] ?? null;
  const presetName = (id) => (id === "custom" ? tr("Personnalisé") : id === "off" ? tr("Désactivé") : EQ_PRESETS.find((p) => p[0] === id)?.[1] ?? "");
  let eqPreset = "off", eqLast = "bassBoost", eqCustom = [0, 0, 0, 0, 0], outDevice = "", deviceList = null, deviceLoading = false;
  try {
    const valid = (a, n) => Array.isArray(a) && a.length === n && a.every((v) => Number.isFinite(v) && v >= -12 && v <= 12);
    const saved = JSON.parse(localStorage.getItem("eq") ?? "null");
    if (valid(saved, 5)) eqCustom = saved.map(Math.round);
    // Ancien égaliseur 3 bandes (graves, médiums, aigus) : réparti sur les 5 bandes, et repris s'il était réglé.
    else if (valid(saved, 3)) { const [b, m, t] = saved; eqCustom = [b, (b + m) / 2, m, (m + t) / 2, t].map(Math.round); }
    const p = localStorage.getItem("eq_preset");
    if (p === "off" || p === "custom" || presetGains(p)) eqPreset = p;
    else if (valid(saved, 3) && saved.some((v) => v !== 0)) eqPreset = "custom";
    const l = localStorage.getItem("eq_last");
    if (l === "custom" || presetGains(l)) eqLast = l;
    outDevice = localStorage.getItem("output_device") ?? "";
  } catch { /* ignoré */ }
  const eqGains = () => (eqPreset === "off" ? [0, 0, 0, 0, 0] : presetGains(eqPreset) ?? eqCustom);
  function applyEq(persist = true) {
    if (persist) {
      try { localStorage.setItem("eq", JSON.stringify(eqCustom)); localStorage.setItem("eq_preset", eqPreset); localStorage.setItem("eq_last", eqLast); } catch { /* ignoré */ }
    }
    invoke("set_eq", { bands: eqGains() }).catch(err);
  }
  function setEqPreset(id) {
    eqPreset = id;
    if (id !== "off") eqLast = id;
    applyEq();
  }
  // Flèches : préréglage précédent (-1) ou suivant (+1), en boucle.
  function stepEqPreset(d) {
    const ids = [...EQ_PRESETS.map((p) => p[0]), "custom"];
    const i = ids.indexOf(eqPreset);
    setEqPreset(ids[i < 0 ? (d > 0 ? 0 : ids.length - 1) : (i + d + ids.length) % ids.length]);
  }
  // Une bande : sur un préréglage, ses réglages sont d'abord recopiés dans « Personnalisé » (on part de ce qu'on entend).
  function setEqBand(i, db) {
    if (eqPreset !== "custom") { eqCustom = [...eqGains()]; eqPreset = "custom"; eqLast = "custom"; }
    eqCustom[i] = db;
    applyEq();
  }
  function applyDevice(name, persist = true) {
    outDevice = name || "";
    if (persist) { try { localStorage.setItem("output_device", outDevice); } catch { /* ignoré */ } }
    invoke("set_output_device", { name: outDevice || null }).catch(err);
  }
  // Volume : « app » (curseur propre à l'application, défaut) ou « system » (curseurs liés au volume principal de Windows / du Mac).
  // Mac : toujours « system », comme sur iPhone (le son de l'application reste au maximum) ; « app » seulement si le volume
  // du Mac est illisible.
  let volumeMode = IS_MAC ? "system" : "app";
  try { if (localStorage.getItem("volume_mode") === "system") volumeMode = "system"; } catch { /* ignoré */ }
  function applyVolumeMode(system, persist = true) {
    return invoke("set_volume_mode", { system })
      .then((v) => {
        volumeMode = system ? "system" : "app";
        if (persist) { try { localStorage.setItem("volume_mode", volumeMode); } catch { /* ignoré */ } }
        paintVolume(Math.round(v * 100));
      })
      .catch((e) => {
        volumeMode = "app";
        // Seulement pour un choix fait dans les Réglages. Avant, un échec passager au lancement (aucune sortie audio à ce
        // moment-là) remplaçait pour de bon le choix « Système » par « Application ».
        if (persist) { try { localStorage.setItem("volume_mode", "app"); } catch { /* ignoré */ } err(e); }
      });
  }
  applyThemePreset(themeId);


  // Compteur − valeur + (bornes et pas configurables).
  function stepper(value, min, max, step, label, onChange) {
    const minus = h("button", { "aria-label": tr("Diminuer"), disabled: value <= min, onclick: () => onChange(Math.max(min, value - step)) });
    const plus = h("button", { "aria-label": tr("Augmenter"), disabled: value >= max, onclick: () => onChange(Math.min(max, value + step)) });
    setIcon(minus, "minus"); setIcon(plus, "plus");
    return h("div", { class: "stepper" }, minus, h("span", { class: "val" }, label(value)), plus);
  }

  // Active les recommandations : (re)charge si on est sur l'accueil.
  function refreshRecoView() {
    const top = stack[stack.length - 1];
    if (top && top.view === "home") loadReco(renderToken);
  }

  // Réglages > Infos : diagnostic. Rien n'est envoyé : le rapport se copie à la main quand on veut le partager.
  let diagData = null, diagLoading = false, diagNote = "";
  function loadDiag(repaint) {
    diagLoading = true;
    invoke("diagnostics").then((d) => { diagData = d; }).catch((e) => { diagNote = tr("Diagnostic indisponible : {0}", friendly(e)); })
      .finally(() => { diagLoading = false; if (document.getElementById("settings")) settingsPaint?.(); });
  }
  const fmtUptime = (sec) => (sec >= 3600 ? `${Math.floor(sec / 3600)} h ${Math.floor((sec % 3600) / 60)} min` : sec >= 60 ? `${Math.floor(sec / 60)} min ${sec % 60} s` : `${sec} s`);
  function diagReport() {
    const d = diagData;
    const plan = !sessionInfo ? tr("non connecté") : sessionInfo.lossless ? tr("connecté (HiFi)") : sessionInfo.hq ? tr("connecté (Premium)") : tr("connecté (Standard)");
    const lines = [
      tr("Deezer Lite — rapport de diagnostic"),
      tr("Version : v{0}", appVersion || d.version),
      tr("Système : {0} ({1})", d.os, d.arch),
      tr("Moteur web : {0}", d.webview),
      tr("Sortie audio : {0}", d.audio_out || tr("aucune ouverte")),
      tr("Lecture : {0}{1}", tr(d.playback), d.track ? ` · ${d.track}` : ""),
      tr("Source : {0}", d.flow ? tr("Flow (file continue)") : d.queue_len ? tr("file d'attente, titre {0} sur {1}", d.position, d.queue_len) : tr("aucune")),
      tr("Application lancée depuis : {0}", fmtUptime(d.uptime_s)),
      tr("Connexion : {0} · réseau : {1}", plan, navigator.onLine ? tr("en ligne") : tr("hors ligne")),
      tr("Réglages : thème {0} · fond du lecteur {1} · égaliseur {2} ({3} dB) · amplification {4}{5} dB · fondu {6} s · qualité {7}{8}", themeId, fullBgMode, presetName(eqPreset), eqGains().join("/"), boostDb > 0 ? "+" : "", boostDb, crossfade, quality, outDevice ? tr(" · sortie « {0} »", outDevice) : ""),
      tr("Dossier des données : {0}", d.config_dir),
      "",
      d.errors.length ? tr("Incidents récents ({0}) :", d.errors.length) : tr("Aucun incident enregistré."),
      ...d.errors,
    ];
    return lines.join("\n");
  }
  // Détails techniques, repliés : utiles seulement pour signaler un problème. Avant, un grand tableau toujours affiché.
  let diagOpen = false;
  function diagGroup(repaint) {
    const d = diagOpen ? diagData : null;
    const row = (k, v) => h("div", { class: "stat-row" }, h("span", { class: "stat-k" }, k), h("span", { class: "stat-v" }, v));
    return setGroup(tr("Diagnostic"),
      setRow("info", tr("Détails techniques"), h("button", { class: "btn glass", "aria-expanded": String(diagOpen), onclick: () => { diagOpen = !diagOpen; repaint(); } }, diagOpen ? tr("Masquer") : tr("Afficher"))),
      diagOpen && !d ? setRow("clock", diagNote || tr("Collecte des informations…")) : null,
      d ? h("div", { class: "set-row wide" },
        h("div", {},
          row(tr("Système"), d.os.replace(/^Microsoft /, "")),
          row(tr("Moteur web"), d.webview),
          row(tr("Sortie audio"), d.audio_out || tr("aucune ouverte")),
          row(tr("Lecture"), tr(d.playback)),
          row("Source", d.flow ? "Flow" : d.queue_len ? tr("File d'attente, {0} sur {1}", d.position, d.queue_len) : tr("aucune")),
          row(tr("Lancée depuis"), fmtUptime(d.uptime_s)),
          row("Incidents", d.errors.length ? String(d.errors.length) : tr("Aucun"))),
        d.errors.length ? h("pre", { class: "diag-log", tabindex: "0" }, d.errors.join("\n")) : null,
        h("div", { class: "set-actions" },
          // Sans incident, il n'y a rien à signaler.
          d.errors.length ? h("button", { class: "btn glass", onclick: async () => toast((await copyText(diagReport())) ? tr("Rapport copié") : tr("Copie impossible")) }, tr("Copier le rapport")) : null,
          h("button", { class: "btn glass", onclick: () => { diagData = null; diagNote = ""; loadDiag(repaint); repaint(); } }, tr("Actualiser")),
          d.errors.length ? h("button", { class: "btn glass danger-btn", onclick: () => { invoke("clear_error_log").finally(() => { diagData = null; loadDiag(repaint); repaint(); }); } }, tr("Effacer les incidents")) : null)) : null);
  }
  function infoTab(repaint) {
    return [
      updateGroup(repaint),
      setGroup(tr("Données sur cet ordinateur"),
        cacheRow(repaint),
        setRow("folder", tr("Dossier des données"), h("button", { class: "btn glass", onclick: () => invoke("open_data_folder").catch(err) }, tr("Ouvrir"))),
        // Désinstaller (ou mettre à la corbeille sur Mac) n'efface ni toutes les données ni l'identifiant enregistré.
        setRow("trash", tr("Effacer toutes les données"), h("button", { class: "btn glass danger-btn", onclick: wipeData }, tr("Effacer…")))),
      diagGroup(repaint),
    ];
  }

  // Liste déroulante maison (le menu natif du système ne suit pas le style de l'application). Elle se déplie sur place.
  let ddOpen = null; // identifiant de la liste ouverte
  function dropdown(id, options, value, onPick, repaint) {
    const cur = options.find((o) => o.value === value) ?? options[0];
    const open = ddOpen === id;
    const btn = h("button", { class: "dd-btn" + (open ? " open" : ""), "aria-haspopup": "listbox", "aria-expanded": String(open), title: cur.label,
      onclick: () => { ddOpen = open ? null : id; repaint(); } },
      h("span", { class: "dd-label" }, cur.label), h("span", { class: "dd-chev", "aria-hidden": "true" }, "▾"));
    const list = open ? h("div", { class: "dd-list", role: "listbox" }, options.map((o) =>
      h("button", { class: "dd-item" + (o.value === value ? " on" : ""), role: "option", "aria-selected": String(o.value === value), title: o.label,
        onclick: () => { ddOpen = null; onPick(o.value); repaint(); } },
        h("span", { class: "dd-label" }, o.label), o.value === value ? h("span", { class: "dd-check", "aria-hidden": "true" }, "✓") : null))) : null;
    return h("div", { class: "dd" }, btn, list);
  }

  let settingsTab = "appearance", sessionInfo = null, sessionCheck = "", appVersion = "";
  invoke("app_version").then((v) => { appVersion = v; }).catch(() => {});
  // Onglet « Session » : état de la connexion, du compte et de l'abonnement.
  // Dernières écoutes de l'historique officiel de Deezer (celles qui comptent dans les statistiques), gardées 30 s.
  let recentCache = null;
  // Relit la carte « Dernières écoutes » si elle est affichée (voir « player://listened »).
  let reloadRecent = null;
  function listenedWhen(ts) {
    const d = new Date(ts * 1000), now = new Date(), mins = Math.round((now - d) / 60000);
    const hm = d.toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });
    if (mins < 1) return tr("à l'instant");
    if (mins < 60) return tr("il y a {0} min", mins);
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const days = Math.round((day(now) - day(d)) / 86400000);
    if (days === 0) return tr("aujourd'hui à {0}", hm);
    if (days === 1) return tr("hier à {0}", hm);
    return tr("{0} à {1}", d.toLocaleDateString(LOCALE, { day: "numeric", month: "short" }), hm);
  }
  function recentListensCard() {
    const list = h("div", { class: "rl-list" });
    const paint = (items, note) => {
      list.replaceChildren(...(items ?? []).map((l) => h("div", { class: "rl-row" },
        h("img", { src: l.cover_url ?? FALLBACK_COVER, alt: "" }),
        h("div", { class: "rl-text" }, h("div", { class: "rl-title" }, l.title), h("div", { class: "rl-sub" }, l.artist)),
        h("span", { class: "rl-sub" }, listenedWhen(l.listened_at)))),
        ...(note ? [h("p", { class: "hint" }, note)] : [])); // `replaceChildren` écrivait « null »
    };
    const load = async (force) => {
      const gen = profileGen;
      const fresh = recentCache && recentCache.gen === gen && Date.now() - recentCache.at < 30000;
      if (!force && fresh) { paint(recentCache.list, recentCache.list.length ? null : tr("Aucune écoute pour l'instant.")); return; }
      const shown = recentCache?.gen === gen ? recentCache.list : null;
      paint(shown, tr("Chargement…"));
      try {
        const items = await invoke("recent_listens");
        if (gen !== profileGen) return; // réponse pour le profil d'avant
        recentCache = { at: Date.now(), list: items, gen };
        paint(items, items.length ? null : tr("Aucune écoute pour l'instant."));
      } catch (e) { if (gen === profileGen) paint(shown, tr("Impossible de lire l'historique : {0}", friendly(e))); }
    };
    load(false);
    reloadRecent = () => { if (list.isConnected) load(true); };
    const again = h("button", { class: "icon-btn", "aria-label": tr("Actualiser"), title: tr("Actualiser"), onclick: () => load(true) });
    setIcon(again, "refresh");
    return h("section", { class: "set-group" },
      h("div", { class: "rl-head" }, h("h3", {}, tr("Dernières écoutes comptées par Deezer")), again),
      h("div", { class: "set-card" }, list));
  }

  // Tout effacer avant de désinstaller (identifiant Deezer, réglages, thèmes, écoutes en attente, cache). L'app se
  // ferme ensuite.
  async function wipeData() {
    const yes = await askConfirm(tr("Effacer toutes les données ?"),
      tr("Ton identifiant Deezer est retiré {0} et tout ce que l'app a gardé sur {1} est supprimé : réglages, thèmes, écoutes pas encore envoyées à Deezer, cache. L'app se ferme ensuite ; tu pourras {2}.", IS_MAC ? tr("du trousseau") : tr("du Gestionnaire d'identifiants"), IS_MAC ? tr("ce Mac") : tr("ce PC"), IS_MAC ? tr("la mettre à la corbeille") : tr("la désinstaller")),
      tr("Tout effacer"), true);
    if (!yes) return;
    try { localStorage.clear(); sessionStorage.clear(); } catch { /* ignoré */ }
    try { await invoke("wipe_data"); } catch (e) { err(e); }
  }

  // Cache des images de la fenêtre (pochettes et photos déjà affichées) : sa taille, lue à l'ouverture de l'onglet
  // (`undefined` pendant la lecture, -1 si illisible), et son vidage, après confirmation.
  let cacheBytes = null;
  const fmtMo = (b) => tr("{0} Mo", (b / 1048576).toFixed(b < 10 * 1048576 ? 1 : 0).replace(".", LANG === "fr" ? "," : "."));
  function cacheRow(repaint) {
    if (cacheBytes === null) {
      cacheBytes = undefined;
      invoke("cache_size").then((b) => { cacheBytes = b; }, () => { cacheBytes = -1; })
        .finally(() => { if (document.getElementById("settings")) settingsPaint?.(); });
    }
    const size = cacheBytes === undefined ? "…" : cacheBytes < 0 ? "" : fmtMo(cacheBytes);
    return setRow("image", tr("Images gardées"), [h("span", { class: "set-value" }, size),
      h("button", { class: "btn glass", disabled: cacheBytes === undefined, onclick: () => clearCache(repaint) }, tr("Vider…"))]);
  }
  async function clearCache(repaint) {
    const size = cacheBytes > 0 ? ` (${fmtMo(cacheBytes)})` : "";
    const yes = await askConfirm(tr("Vider le cache des images ?"),
      tr("Les pochettes et photos déjà affichées, gardées sur {0} pour s'afficher tout de suite{1}, sont effacées. ", IS_MAC ? tr("ce Mac") : tr("ce PC"), size)
      + tr("Elles seront retéléchargées en réapparaissant à l'écran : les pages s'afficheront un peu moins vite le temps que le cache se refasse, et ça utilisera un peu de connexion. ")
      + tr("Rien d'autre n'est touché : réglages, historique, connexion, playlists, ordre des cartes et pochettes perso restent. La musique continue."),
      tr("Vider le cache"));
    if (!yes) return;
    const before = cacheBytes;
    try {
      cacheBytes = await invoke("clear_cache");
      toast(before > cacheBytes ? tr("Cache vidé : {0} libérés", fmtMo(before - cacheBytes)) : tr("Cache vidé"));
    } catch (e) { err(e); cacheBytes = null; }
    if (document.getElementById("settings")) settingsPaint?.();
  }

  function sessionTab(repaint) {
    const online = navigator.onLine, ok = !!sessionInfo && online;
    const plan = !sessionInfo ? null : sessionInfo.lossless ? tr("FLAC inclus") : sessionInfo.hq ? tr("MP3 320 inclus") : "MP3 128";
    const offer = profiles.length > 1 ? tr("Compte Famille, {0} profils", profiles.length)
      : [sessionInfo?.offer, sessionInfo?.family_owner ? tr("Famille de {0}", sessionInfo.family_owner) : null].filter(Boolean).join(" · ") || tr("Compte Deezer");
    const p = currentProfile() ?? { name: sessionInfo?.name || (sessionInfo ? tr("n° {0}", sessionInfo.user_id) : tr("Non connecté")) };
    return [
      h("section", { class: "set-group" }, h("div", { class: "set-card acc-card" },
        profileAvatar(p, "acc-avatar"),
        h("div", { class: "acc-text" }, h("div", { class: "acc-name" }, p.name), h("div", { class: "acc-sub" }, [offer, plan].filter(Boolean).join(" · ")),
          h("div", { class: "acc-state" }, h("span", { class: "dot-status " + (ok ? "ok" : "ko") }), online ? sessionCheck || (ok ? tr("Connecté") : tr("Non connecté")) : tr("Hors ligne"))),
        profiles.length > 1 ? h("button", { class: "btn glass", onclick: () => openProfilePicker() }, tr("Changer de profil…")) : null)),
      setGroup("Session",
        setRow("refresh", tr("Vérifier la connexion"), h("button", { class: "btn glass", onclick: async () => {
          sessionCheck = tr("Vérification…"); repaint();
          try { const info = await invoke("auto_login", { verify: true }); if (info) { refreshSession(info); sessionCheck = tr("Session valide"); loadProfiles(); } else { closeSettings(); showLogin(() => tr("Session expirée : reconnecte-toi.")); return; } }
          catch (e) { sessionCheck = tr("Échec : {0}", friendly(e)); } // avant : message technique brut (« http: error sending request… »)
          if (document.getElementById("settings")) settingsPaint?.();
        } }, tr("Vérifier"))),
        setRow("log-out", tr("Se déconnecter"), h("button", { class: "btn glass danger-btn", onclick: () => { closeSettings(); logout(); } }, tr("Se déconnecter")))),
      ok ? recentListensCard() : null,
    ];
  }

  // ---- Page des réglages : huit rubriques en haut, puis des cartes. Une ligne = une icône, un titre, un contrôle, comme sur
  // iPhone. Avant : cinq rubriques fourre-tout, des explications partout et des tableaux techniques toujours ouverts.
  const SET_TABS = [["appearance", tr("Apparence"), "palette"], ["side", tr("Barre latérale"), "panel"], ["home", tr("Accueil"), "house"], ["play", tr("Lecture"), "music"], ["player", tr("Lecteur"), "expand"],
    ["audio", tr("Son"), "volume-2"], ["session", tr("Compte"), "user"], ["info", tr("Infos"), "info"]];
  const setGroup = (title, ...rows) => h("section", { class: "set-group" }, title ? h("h3", {}, title) : null, h("div", { class: "set-card" }, ...rows));
  // `wide` : le contrôle passe sous le titre, sur toute la largeur (thèmes, égaliseur…).
  const setRow = (icon, title, control = null, wide = false) => h("div", { class: "set-row" + (wide ? " wide" : "") },
    h("div", { class: "set-title" }, icon ? iconEl(icon, "set-ic") : null, h("span", {}, title)),
    control ? h("div", { class: "set-ctl" }, ...[control].flat()) : null);
  const radios = (label, items, isOn, onPick) => h("div", { class: "opts", role: "radiogroup", "aria-label": label }, items.map(([id, text, extra = {}]) =>
    h("button", { role: "radio", "aria-checked": String(isOn(id)), ...extra, onclick: () => onPick(id) }, text)));
  const toggle = (label, on, flip) => h("button", { class: "switch", role: "switch", "aria-checked": String(on), "aria-label": label, onclick: flip });

  // Aperçu des commandes du lecteur plein écran, dans le même ordre : chaque bouton optionnel s'active ou se masque d'un clic.
  function fullPlayerPreview(paint) {
    const label = Object.fromEntries(FULL_ITEMS);
    const opt = (id, icon) => {
      const on = !fullHidden.has(id);
      const b = h("button", { class: "fp-btn" + (on ? " on" : " off"), role: "switch", "aria-checked": String(on),
        "aria-label": `${label[id]} : ${on ? tr("affiché") : tr("masqué")}`, title: `${label[id]} — ${on ? tr("affiché (clic pour masquer)") : tr("masqué (clic pour afficher)")}`,
        onclick: () => { toggleFullItem(id); paint(); } });
      b.append(iconEl(icon, "fp-ic"), h("span", { class: "fp-badge", "aria-hidden": "true" }, on ? "✓" : "+"));
      return b;
    };
    const fixed = (icon, name, big = false) => {
      const b = h("span", { class: "fp-btn fixed" + (big ? " big" : ""), title: tr("{0} — toujours affiché", name), "aria-label": tr("{0} : toujours affiché", name) });
      b.append(iconEl(icon, "fp-ic"));
      return b;
    };
    const vol = (() => {
      const on = !fullHidden.has("fvol");
      const b = h("button", { class: "fp-vol" + (on ? " on" : " off"), role: "switch", "aria-checked": String(on),
        "aria-label": tr("Volume : {0}", on ? tr("affiché") : tr("masqué")), title: `Volume — ${on ? tr("affiché (clic pour masquer)") : tr("masqué (clic pour afficher)")}`,
        onclick: () => { toggleFullItem("fvol"); paint(); } });
      b.append(iconEl("volume-2", "fp-ic"), h("span", { class: "fp-track" }, h("span", { class: "fp-fill" })), h("span", { class: "fp-badge", "aria-hidden": "true" }, on ? "✓" : "+"));
      return b;
    })();
    return h("div", { class: "fp-preview", "data-align": fullAlign, role: "group", "aria-label": tr("Boutons du lecteur plein écran") },
      h("div", { class: "fp-row" },
        h("div", { class: "fp-side left" }, opt("fheart", "heart"), opt("frepeat", "repeat"), fixed("skip-back", tr("Précédent"))),
        fixed("play", tr("Lecture"), true),
        h("div", { class: "fp-side right" }, fixed("skip-forward", tr("Suivant")), opt("fshuffle", "shuffle"), opt("flyrics", "lyrics"), opt("fqueue", "list"))),
      vol);
  }

  // Curseur de taille des cartes, avec un aperçu en direct (mêmes cartes et même mise en page qu'à l'Accueil).
  function cardSizeControl() {
    const val = h("span", { class: "size-val" }, `${cardSize} px`);
    const range = h("input", { type: "range", class: "eq-range size-range", min: String(CARD_MIN), max: String(CARD_MAX), step: "5", value: String(cardSize),
      "aria-label": tr("Taille des cartes"), "aria-valuetext": `${cardSize} pixels` });
    const pct = (v) => `${((v - CARD_MIN) / (CARD_MAX - CARD_MIN)) * 100}%`;
    range.style.setProperty("--p", pct(cardSize));
    range.oninput = () => {
      cardSize = Number(range.value);
      applyCardSize(cardSize); // toute l'application suit en direct, aperçu compris
      val.textContent = `${cardSize} px`;
      range.setAttribute("aria-valuetext", `${cardSize} pixels`);
      range.style.setProperty("--p", pct(cardSize));
    };
    range.onchange = () => { try { localStorage.setItem("card_size", String(cardSize)); } catch { /* ignoré */ } };
    const reset = h("button", { class: "mini-link", onclick: () => { range.value = String(CARD_DEFAULT); range.oninput(); range.onchange(); } }, tr("Taille par défaut"));
    // Aperçu : Flow, Titres aimés et une de tes playlists (si elles sont déjà chargées), non cliquables.
    const sample = [FLOW_CARD, LOVED_CARD, ...((playlistsCache || []).slice(0, 1))];
    const sampleCard = (c) => {
      const own = customCover(c);
      const art = h("div", { class: "art" }, own || c.cover_url ? h("img", { src: own || c.cover_url, alt: "" })
        : c.kind === "loved" ? h("div", { class: "heart-art" }, iconEl("heart-fill")) : c.kind === "flow" ? h("div", { class: "flow-art" }, iconEl("infinity"))
          : h("img", { src: FALLBACK_COVER, alt: "" }));
      return h("div", { class: "card" }, h("div", { class: "card-main" }, art, h("div", { class: "t" }, c.title), h("div", { class: "s" }, trText(c.subtitle))));
    };
    return h("div", { class: "size-ctl" },
      h("div", { class: "size-bar" }, h("span", { class: "size-end" }, tr("Petites")), range, h("span", { class: "size-end" }, tr("Grandes")), val, reset),
      h("div", { class: "grid size-preview" + (layoutOf("library") === "list" ? " as-list" : ""), "aria-hidden": "true" }, sample.map(sampleCard)));
  }

  // Pochettes vues par tout le monde sur Deezer (titres aimés et tes playlists) : une fenêtre à part. Avant, toute la liste,
  // avec deux gros boutons par ligne, au milieu des réglages d'apparence.
  function openDeezerCovers() {
    const after = (f) => () => { close(); f(); }; // le choix d'image ouvre sa propre fenêtre
    const body = h("div", { class: "refused" }, h("p", { class: "hint" }, tr("Chargement…")));
    const close = openDialog(tr("Pochettes sur Deezer"), body);
    const row = (c) => h("div", { class: "dz-row" },
      c.cover_url ? h("img", { class: "dz-thumb", src: c.cover_url, alt: "", loading: "lazy" }) : c.kind === "loved" ? h("span", { class: "dz-thumb heart-art" }, iconEl("heart-fill")) : h("img", { class: "dz-thumb", src: FALLBACK_COVER, alt: "" }),
      h("span", { class: "dz-name" }, titleOf(c)),
      h("div", { class: "dz-actions" },
        c.kind === "playlist" ? h("button", { class: "btn glass", onclick: after(() => resetCover(c)) }, tr("D'origine")) : null,
        h("button", { class: "btn glass", onclick: after(() => (c.kind === "loved" ? sendOtherImageToDeezer() : pickCover(c))) }, tr("Changer…"))));
    myPlaylists().then((pl) => body.replaceChildren(row(LOVED_CARD), ...pl.filter((c) => c.kind === "playlist" && c.owned).map(row)))
      .catch((e) => body.replaceChildren(h("p", { class: "hint" }, friendly(e))));
  }

  // Choix un par un : ses playlists et ce qui a été ajouté (un clic droit sur une pochette ajoute un album ou un artiste).
  function openSideItems() {
    const body = h("div", { class: "refused" }, h("p", { class: "hint" }, tr("Chargement…")));
    const row = (c) => {
      const flip = toggle(titleOf(c), onSide(c), () => { toggleSide(c); flip.setAttribute("aria-checked", String(onSide(c))); });
      return h("div", { class: "dz-row" }, h("img", { class: "dz-thumb" + (c.kind === "artist" ? " round" : ""), src: customCover(c) ?? c.cover_url ?? FALLBACK_COVER, alt: "", loading: "lazy" }),
        h("span", { class: "dz-name" }, titleOf(c)), flip);
    };
    const pins = [...sideMine.pins];
    const draw = (pl) => {
      const all = [...pins.filter((p) => !pl.some((c) => itemKey(c) === itemKey(p))), ...applyLibOrder("playlists", pl)];
      body.replaceChildren(...(all.length ? all.map(row) : [h("p", { class: "hint" }, tr("Rien ici pour l'instant"))]));
    };
    openDialog(tr("Dans la barre latérale"), body);
    myPlaylists().then(draw).catch((e) => { draw([]); err(e); });
  }

  // Toute l'interface est relue dans l'autre langue ; la musique, elle, continue. La copie du dernier accueil part avec : elle est dans
  // la langue d'avant.
  function setLang(id) {
    // Rechargée pendant l'envoi d'un MP3, la page n'en montrait plus ni l'avancée, ni l'arrêt, ni la fin.
    if (upload) { toast(tr("Un MP3 est déjà en cours d'envoi.")); return; }
    store("lang", id);
    clearStartupCopy();
    saveNav();
    location.reload();
  }
  // Icône de l'app (Windows) : gardée par le cœur, qui la pose sur la fenêtre, la barre des tâches et les raccourcis.
  const APP_ICONS = [["black-violet", tr("Noire, logo violet")], ["violet", tr("Violette")], ["white", tr("Blanche")], ["black-white", tr("Noire, logo blanc")]];
  let appIcon = null;
  function appIconRow(paint) {
    if (appIcon === null) {
      appIcon = ""; // demandée une seule fois, même sans réponse
      invoke("app_icon").then((id) => { if (!id) return; appIcon = id; if (document.getElementById("settings")) settingsPaint?.(); }, logErr);
    }
    return setRow("image", tr("Icône"), h("div", { class: "icon-choices", role: "radiogroup", "aria-label": tr("Icône") }, APP_ICONS.map(([id, name]) =>
      h("button", { role: "radio", "aria-checked": String(id === appIcon), "aria-label": name, title: name, onclick: async () => {
        try { await invoke("set_app_icon", { name: id }); appIcon = id; paint(); } catch (e) { err(e); }
      } }, h("img", { src: `icon-${id}.png`, alt: "" })))));
  }
  function appearanceTab(paint) {
    return [
      setGroup(tr("Thème"), h("div", { class: "theme-grid", role: "radiogroup", "aria-label": tr("Thème") }, THEMES.map(([id, name]) =>
        h("button", { class: "theme-tile", role: "radio", "aria-checked": String(id === themeId), onclick: () => { applyThemePreset(id); paint(); } },
          h("span", { class: "theme-prev", "data-theme": id }),
          h("span", { class: "theme-name" }, name))))),
      setGroup(tr("Général"),
        IS_MAC ? null : appIconRow(paint),
        setRow("globe", tr("Langue"), radios(tr("Langue"), [["fr", "Français"], ["en", "English"]], (id) => LANG === id, (id) => { if (id !== LANG) setLang(id); })),
        setRow("house", tr("Page au lancement"), radios(tr("Page au lancement"), [["home", tr("Accueil")], ["search", tr("Rechercher")], ["library", tr("Bibliothèque")], ["last", tr("Dernière ouverte")]],
          (id) => id === startPage, (id) => { startPage = id; store("start_page", id); paint(); }))),
      setGroup(tr("Disposition"),
        setRow("house", tr("Accueil"),
          radios(tr("Disposition de l'accueil"), [["tiles", tr("Tuiles")], ["grid", tr("Grille")], ["list", tr("Liste")]], (id) => layoutOf("home") === id, (id) => { setLayout("home", id); paint(); })),
        setRow("library", tr("Bibliothèque"),
          radios(tr("Disposition de la Bibliothèque"), [["cards", tr("Grille")], ["list", tr("Liste")]], (id) => layoutOf("library") === id, (id) => { setLayout("library", id); paint(); })),
        setRow("tiles", tr("Taille des pochettes"), cardSizeControl(), true)),
      setGroup(tr("Pochettes"),
        setRow("image", tr("Pochettes de mes playlists sur Deezer"), h("button", { class: "btn glass", onclick: openDeezerCovers }, tr("Changer…")))),
    ];
  }

  // Barre latérale : les mêmes choix que dedans (glisser, clic droit), au même endroit pour tout retrouver.
  function sideTab(paint) {
    return [
      setGroup(tr("Place"),
        setRow("panel", tr("Côté de l'écran"), radios(tr("Côté de l'écran"), [["left", tr("À gauche")], ["right", tr("À droite")]], (id) => (id === "right") === sideRight,
          (id) => { sideRight = id === "right"; store("side", id); applySide(); paint(); }))),
      setGroup("Pages", ...sideOrder.map((k, i) => (k === "podcasts" && !podcastsOn ? null
        : orderRow(k, sideName(k), i, sideOrder, !sideHidden.includes(k), () => setSidePage(k, sideHidden.includes(k)), (order) => { sideOrder = order; saveSide(); })))),
      setGroup(tr("Sous les pages"),
        setRow("list-music", tr("Toutes mes playlists"), toggle(tr("Toutes mes playlists"), sideAll, () => { sideAll = !sideAll; saveSide(); })),
        setRow("tiles", tr("Playlists, albums et artistes"), h("button", { class: "btn glass", onclick: openSideItems }, tr("Choisir…"))),
        setRow("refresh", tr("Barre d'origine"), h("button", { class: "btn glass", onclick: () => {
          try { localStorage.removeItem("side_pages"); localStorage.removeItem("side_items"); } catch { /* ignoré */ }
          readSide(); paintSide(); paint();
        } }, tr("Rétablir")))),
    ];
  }

  function homeTab(paint) {
    const flip = (k) => { reco.hidden = reco.hidden.includes(k) ? reco.hidden.filter((x) => x !== k) : [...reco.hidden, k]; applyRecoChange(); paint(); };
    return [
      setGroup(tr("Annonces"),
        setRow("chart", tr("Annoncer le récap du mois"), toggle(tr("Annoncer le récap du mois"), recapAuto, () => { recapAuto = !recapAuto; store("recap_auto", recapAuto ? "1" : "0"); paint(); }))),
      setGroup(tr("Recommandations"),
        setRow("sparkles", tr("Recommandations de Deezer"), toggle(tr("Recommandations de Deezer"), reco.enabled,
          () => { reco.enabled = !reco.enabled; if (reco.enabled && !recoKinds().length) reco.hidden = []; applyRecoChange(); paint(); })),
        reco.enabled ? setRow("list-music", tr("Sélections de la rédaction"),
          stepper(reco.curatedMax, 0, 12, 1, (v) => (v === 0 ? tr("Aucune") : tr("Jusqu'à {0}", v)), (v) => { reco.curatedMax = v; applyRecoChange(); paint(); })) : null,
        recentShown() ? setRow("pin-off", tr("Écouté récemment sans les épinglés"), toggle(tr("Écouté récemment sans les épinglés"), reco.hidePinned,
          () => { reco.hidePinned = !reco.hidePinned; applyRecoChange(); paint(); })) : null),
      // Même présentation que les sources de paroles : glisser pour l'ordre, interrupteur pour afficher.
      reco.enabled ? setGroup(tr("Rangées de l'accueil"), ...reco.order.map((k, i) => (k === "podcasts" && !podcastsOn ? null
        : orderRow(k, RECO_LABEL[k], i, reco.order, !reco.hidden.includes(k), () => flip(k), (order) => { reco.order = order; applyRecoChange(); paint(); })))) : null,
    ];
  }

  // Ligne à ranger : poignée (ou flèches haut / bas du clavier) pour l'ordre, interrupteur pour l'allumer. Sources des paroles
  // et rangées de l'accueil.
  let srcDrag = null;
  function orderRow(id, name, i, list, on, flip, setOrder) {
    const move = (from, to) => {
      if (to === from || to < 0 || to >= list.length) return;
      const order = [...list];
      order.splice(to, 0, ...order.splice(from, 1));
      setOrder(order);
    };
    const row = setRow(null, name, toggle(name, on, flip));
    const grip = iconEl("grip", "grip");
    grip.tabIndex = 0;
    grip.setAttribute("role", "button");
    grip.setAttribute("aria-label", tr("Déplacer {0}", name));
    grip.onkeydown = (e) => {
      const way = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
      if (!way) return;
      const to = i + (list[i + way] === "podcasts" && !podcastsOn ? 2 * way : way); // ligne Podcasts masquée : sautée
      e.preventDefault(); e.stopPropagation(); // avant, le volume changeait aussi
      move(i, to);
      document.querySelector(`.src-row[data-src="${id}"] .grip`)?.focus();
    };
    row.prepend(grip);
    row.classList.add("src-row");
    row.dataset.src = id;
    row.draggable = true;
    const below = (e) => { const r = row.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };
    const clear = () => row.classList.remove("drop-above", "drop-below");
    row.ondragstart = (e) => { srcDrag = i; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", name); row.classList.add("dragging"); };
    row.ondragend = () => { srcDrag = null; row.classList.remove("dragging"); };
    // Dès l'arrivée sur la ligne : lâchée vite, avant le premier « dragover », la source revenait à sa place.
    row.ondragenter = row.ondragover = (e) => {
      if (srcDrag === null) return;
      e.preventDefault();
      const b = below(e);
      row.classList.toggle("drop-below", b); row.classList.toggle("drop-above", !b);
    };
    row.ondragleave = clear;
    row.ondrop = (e) => {
      if (srcDrag === null) return;
      e.preventDefault();
      const from = srcDrag, to = i + (below(e) ? 1 : 0);
      srcDrag = null;
      clear();
      move(from, from < to ? to - 1 : to);
    };
    return row;
  }


  // Titres et artistes refusés, ici ou dans l'app officielle : « Autoriser » annule le refus tout de suite.
  function openRefused() {
    const body = h("div", { class: "refused" });
    const draw = (list) => {
      const section = (title, items, artist) => (items.length ? [h("h4", {}, title), ...items.map((it) => {
        const row = h("div", { class: "dz-row" },
          h("img", { class: "dz-thumb" + (artist ? " round" : ""), src: it.picture ?? FALLBACK_COVER, alt: "", loading: "lazy", decoding: "async" }),
          h("span", { class: "dz-name" }, it.title, it.subtitle ? h("small", {}, it.subtitle) : null),
          h("div", { class: "dz-actions" }, h("button", { class: "btn glass", onclick: () => allow(it) }, tr("Autoriser"))));
        // Retiré tout de suite ; remis à sa place si Deezer refuse.
        const allow = async () => {
          const place = items.indexOf(it);
          items.splice(place, 1);
          if (items.length) row.remove(); else draw(list);
          try {
            await invoke("ban", { id: it.id, artist, banned: false });
            if (!artist) markDisliked(it.id, false);
          } catch (e) { items.splice(place, 0, it); draw(list); err(e); }
        };
        return row;
      })] : []);
      const rows = [...section(tr("Artistes"), list.artists, true), ...section(tr("Titres"), list.tracks, false)];
      body.replaceChildren(...(rows.length ? rows : [h("p", { class: "hint" }, tr("Rien ici pour l'instant"))]));
    };
    const load = () => {
      body.replaceChildren(h("p", { class: "hint" }, tr("Chargement…")));
      invoke("refused").then(draw).catch((e) => {
        logErr(e);
        body.replaceChildren(h("p", { class: "hint" }, friendly(e)), h("button", { class: "btn glass", onclick: load }, tr("Réessayer")));
      });
    };
    openDialog(tr("Titres et artistes refusés"), body);
    load();
  }

  // « Personnaliser Flow » touché dans la fenêtre de l'icône, qui ouvre aussi cette fenêtre-ci. Lu également au démarrage : sur Mac,
  // la fenêtre fermée est recréée. Demande de plus de 30 s : oubliée.
  function askedFlowStyles() {
    let at = 0;
    try { at = Number(localStorage.getItem("open_flow_styles")); if (at) localStorage.removeItem("open_flow_styles"); } catch { /* ignoré */ }
    if (Date.now() - at < 30000 && !document.getElementById("modal")) openFlowStyles();
  }

  // « Personnaliser Flow », comme dans l'app Deezer : styles inclus (à allumer ou couper) et styles proposés. Rien n'est enregistré
  // avant « Enregistrer » ; les choix sont sur le compte, donc valables aussi dans l'app officielle.
  function openFlowStyles() {
    let included = [], others = [], more = false, start = new Map(), busy = false, playing = [];
    const body = h("div", { class: "refused flow-styles" });
    const changed = (s) => (start.get(s.id) ?? false) !== s.enabled;
    // Au moins un style allumé : sans aucun, Flow n'aurait plus rien à jouer.
    const check = () => { save.disabled = busy || !included.some(changed) || !included.some((s) => s.enabled); };
    const run = async (work) => {
      busy = true; body.inert = true; check();
      try { await work(); } catch (e) { err(e); }
      busy = false; body.inert = false; check();
    };
    // `null` : retour aux styles choisis par Deezer. Flow en cours : la suite est redemandée, le titre en cours continue.
    const send = async (styles) => {
      await invoke("set_flow_styles", { styles });
      if (flowOn) invoke("renew_flow").catch(logErr);
    };
    const save = h("button", { type: "button", class: "btn primary", disabled: true, onclick: () => run(async () => {
      // Tous les styles inclus sont renvoyés, pas seulement ceux changés ; ajoutés puis coupés : rien à enregistrer.
      await send(included.filter((s) => start.has(s.id) || s.enabled).map((s) => [s.id, s.enabled, s.edited || changed(s)]));
      close();
      toast(tr("Flow personnalisé"));
    }) }, tr("Enregistrer"));
    const photos = (s) => h("div", { class: "fs-photos" }, s.pictures.slice(0, 3).map((src) => h("img", { src, alt: "", loading: "lazy" })));
    const head = (title, label, onclick) => h("div", { class: "fs-head" }, h("h4", {}, title), label ? h("button", { type: "button", class: "mini-link", onclick }, label) : null);
    const cardOf = (s) => {
      const flip = toggle(s.title, s.enabled, () => { s.enabled = !s.enabled; flip.setAttribute("aria-checked", String(s.enabled)); check(); });
      const on = playing.includes(s.id); // style du titre en cours
      return h("div", { class: "fs-card" + (on ? " on" : "") }, photos(s),
        h("div", { class: "fs-name" }, on ? h("span", { class: "eq" + (anchor?.playing ? "" : " paused") }, h("i"), h("i"), h("i")) : null, h("span", {}, s.title)),
        h("div", { class: "fs-artists" }, s.artists.join(", ")), flip);
    };
    const rowOf = (s) => {
      const add = h("button", { type: "button", class: "icon-btn", "aria-label": tr("Ajouter « {0} »", s.title), onclick: () => {
        others = others.filter((x) => x !== s);
        included.push({ ...s, enabled: true });
        draw(); check();
      } });
      setIcon(add, "plus");
      return h("div", { class: "dz-row" }, photos(s), h("span", { class: "dz-name" }, s.title, h("small", {}, s.artists.join(", "))), add);
    };
    const draw = () => {
      const top = body.scrollTop;
      body.replaceChildren(...[
        !included.length && !others.length ? h("p", { class: "hint" }, tr("Deezer n'a pas encore de styles à proposer. Écoute un peu Flow, puis reviens.")) : null,
        ...(included.length ? [head(tr("Inclus"), tr("Réinitialiser"), async () => {
          if (await askConfirm(tr("Réinitialiser Flow ?"), tr("Revenir aux styles choisis par Deezer ?"), tr("Réinitialiser"), true)) run(async () => { await send(null); await load(); });
        }), h("div", { class: "fs-grid" }, included.map(cardOf))] : []),
        ...(others.length ? [head(tr("Tu pourrais aimer"), more ? tr("Tout voir") : null, () => run(async () => {
          const all = (await invoke("flow_styles", { all: true })).others;
          others = all.filter((s) => !included.some((x) => x.id === s.id)); // ajoutés ici, pas encore enregistrés
          more = false;
          draw();
        })), ...others.map(rowOf)] : [])].filter(Boolean));
      body.scrollTop = top;
    };
    const load = async () => {
      const found = await invoke("flow_styles", { all: false });
      included = found.included; others = found.others; more = found.more;
      start = new Map(included.map((s) => [s.id, s.enabled]));
      playing = flowOn && current ? await invoke("flow_styles_of", { id: current.id }).catch(() => []) : [];
      draw(); check();
    };
    const first = () => {
      body.replaceChildren(h("p", { class: "hint" }, tr("Chargement…")));
      load().catch((e) => {
        logErr(e);
        body.replaceChildren(h("p", { class: "hint" }, friendly(e)), h("button", { type: "button", class: "btn glass", onclick: first }, tr("Réessayer")));
      });
    };
    const close = openDialog(tr("Personnaliser Flow"), body, { actions: [save], cls: "refused-box flow-box", stay: () => included.some(changed) });
    first();
  }

  // Crédits d'un titre (artistes, composition, paroles, production…), selon Deezer.
  function openCredits(t) {
    const body = h("div", { class: "refused credits" });
    const block = (title, lines) => h("div", { class: "cr-block" }, h("h4", {}, title), ...lines.map((x) => h("p", {}, x)));
    const load = () => {
      body.replaceChildren(h("p", { class: "hint" }, tr("Chargement…")));
      invoke("credits", { id: t.id, albumId: t.album_id ?? 0 }).then((c) => {
        const out = [c.label ? tr("Label : {0}", c.label) : null, c.release_date ? fmtDate(c.release_date) : null].filter(Boolean);
        const blocks = [...c.roles.map((r) => block(trText(r.role), r.names)), ...(out.length ? [block(tr("Parution"), out)] : [])];
        body.replaceChildren(...(blocks.length ? blocks : [h("p", { class: "hint" }, tr("Deezer ne donne pas de crédits pour ce titre."))]));
      }).catch((e) => {
        logErr(e);
        body.replaceChildren(h("p", { class: "hint" }, friendly(e)), h("button", { type: "button", class: "btn glass", onclick: load }, tr("Réessayer")));
      });
    };
    openDialog(tr("Crédits"), h("div", {}, h("div", { class: "dz-row cr-head" }, h("img", { class: "dz-thumb", src: trackCover(t) ?? FALLBACK_COVER, alt: "" }),
      h("span", { class: "dz-name" }, t.title, h("small", {}, t.artist))), body));
    load();
  }

  // ---- Nouvelle version sur GitHub : l'app n'est dans aucun magasin, rien d'autre ne prévient. Comme sur iPhone : une
  // vérification à l'ouverture (réglable), une fenêtre quand une version sort, et un rappel 5 jours après « Plus tard ».
  let updateAuto = true, update = null, updateState = "", updateAt = 0;
  try { updateAuto = localStorage.getItem("update_auto") !== "0"; } catch { /* ignoré */ }
  async function checkUpdate() {
    // Au plus une demande par minute (10 s après un échec) : GitHub refuse au-delà de 60 par heure.
    if (updateState === "checking" || Date.now() - updateAt < (updateState === "failed" ? 10000 : 60000)) return;
    // L'onglet Infos seulement : redessiner un autre onglet couperait un curseur en train d'être glissé.
    const repaint = () => { if (settingsTab === "info" && document.getElementById("settings")) settingsPaint?.(); };
    updateState = "checking";
    repaint();
    // Sans réponse : dit dans les Réglages, pas noté comme un incident de l'app.
    try { update = await invoke("check_update"); updateState = "current"; } catch { updateState = "failed"; }
    updateAt = Date.now();
    repaint();
  }
  // Refaite au plus une fois par jour tant que l'app reste ouverte (souvent des semaines) ; sans réponse : 10 minutes après.
  async function autoUpdate() {
    if (!updateAuto || document.hidden || minimized || Date.now() - updateAt < (updateState === "failed" ? 600000 : 86400000)) return;
    await checkUpdate();
    if (update) announceUpdate();
  }
  function announceUpdate() {
    let told = null;
    try { told = JSON.parse(localStorage.getItem("update_told")); } catch { /* ignoré */ }
    if (told?.version === update.version && Date.now() < told.remind) return;
    // Démarrage en cours, ou une autre fenêtre ouverte : on attend, sans l'interrompre.
    if (!$("splash").hidden || document.getElementById("modal")) setTimeout(announceUpdate, 600); else showUpdate();
  }
  // Texte de la release, ligne par ligne : « - » devient une puce, sa suite en retrait la rejoint, et une ligne soulignée de
  // tirets est un titre.
  function noteLines(notes) {
    const out = [];
    for (const raw of notes.split(/\r?\n/)) {
      const line = raw.trim(), last = out[out.length - 1];
      if (!line) continue;
      if (/^-+$/.test(line)) { if (last) last.kind = "title"; }
      else if (line.startsWith("- ")) out.push({ kind: "bullet", text: line.slice(2) });
      else if (raw.startsWith(" ") && last?.kind === "bullet") last.text += ` ${line}`;
      else out.push({ kind: "", text: line });
    }
    return out;
  }
  // Même fenêtre que sur iPhone (voir `UpdateNotice`).
  function showUpdate() {
    let release = () => {};
    const { version, notes } = update;
    const close = () => {
      overlay.remove(); release();
      try { localStorage.setItem("update_told", JSON.stringify({ version, remind: Date.now() + 5 * 86400000 })); } catch { /* ignoré */ }
    };
    const box = h("div", { class: "modal-box update-box", role: "dialog", "aria-label": tr("Mise à jour {0}", version), tabindex: "-1" },
      h("div", {}, h("h3", {}, tr("Mise à jour {0}", version)), h("p", { class: "update-ver" }, tr("Tu as la version {0}", appVersion))),
      notes ? h("div", { class: "update-notes", tabindex: "0" }, noteLines(notes).map((l) => h("p", { class: l.kind }, l.text))) : null,
      // En anglais pour tous, comme les nouveautés. La fenêtre reste ouverte, la mise à jour est encore là au retour.
      h("button", { type: "button", class: "update-discord", onclick: () => invoke("open_discord").catch(err) },
        iconEl("discord"), h("span", {}, "Join our Discord"), iconEl("arrow-out")),
      h("div", { class: "modal-actions" },
        h("button", { type: "button", class: "btn glass", onclick: close }, tr("Plus tard")),
        h("button", { type: "button", class: "btn primary", onclick: () => { close(); invoke("open_update").catch(err); } }, tr("Mettre à jour"))));
    const overlay = h("div", { id: "modal", onclick: (e) => { if (outside(e)) close(); } }, box);
    overlay.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } });
    document.body.append(overlay);
    release = trapFocus(overlay);
    box.focus(); // aucun bouton choisi d'office : la fenêtre arrive seule, une touche déjà en route ne doit rien lancer
  }
  function updateGroup(paint) {
    const said = { checking: tr("Recherche…"), current: tr("À jour"), failed: tr("Pas de réponse") }[updateState];
    return setGroup("Deezer Lite",
      setRow("info", "Version", h("span", { class: "set-value" }, appVersion)),
      update ? setRow("sparkles", tr("Version {0} disponible", update.version), h("button", { class: "btn primary", onclick: showUpdate }, tr("Mettre à jour")))
        : setRow("refresh", tr("Mises à jour"), [said ? h("span", { class: "set-value" }, said) : null,
          h("button", { class: "btn glass", disabled: updateState === "checking", onclick: checkUpdate }, tr("Rechercher"))]),
      setRow("clock", tr("Rechercher les mises à jour à l'ouverture"), toggle(tr("Rechercher les mises à jour à l'ouverture"), updateAuto,
        () => { updateAuto = !updateAuto; store("update_auto", updateAuto ? "1" : "0"); paint(); })));
  }

  // Filtre de Deezer contre la musique faite par IA, enregistré sur le compte : lu à l'ouverture de l'onglet, éteint tant qu'il n'est
  // pas connu. `aiGen` : profil auquel il appartient.
  let aiOn = null, aiGen = -1, aiBusy = false;
  function readAiFilter() {
    const gen = aiGen = profileGen;
    aiOn = null;
    invoke("ai_filter", {}).then((on) => { if (gen === profileGen) { aiOn = on; settingsRepaint(); } }).catch((e) => { logErr(e); aiGen = -2; });
  }
  async function setAiFilter() {
    const before = aiOn, gen = profileGen;
    aiBusy = true; aiOn = !before; settingsRepaint();
    try { const real = await invoke("ai_filter", { on: !before }); if (gen === profileGen) aiOn = real; }
    catch (e) { if (gen === profileGen) aiOn = before; err(e); }
    aiBusy = false; settingsRepaint();
  }
  const settingsRepaint = () => { if (document.getElementById("settings")) settingsPaint?.(); };

  function playTab(paint) {
    if (aiGen !== profileGen && aiGen !== -2) readAiFilter();
    const aiRow = toggle(tr("Filtrer la musique faite par IA"), !!aiOn, setAiFilter);
    aiRow.disabled = aiOn === null || aiBusy;
    // Qualité du flux : ce que l'abonnement n'inclut pas est grisé.
    const quality_ = radios(tr("Qualité audio"), QUALITIES.map((q) => [q.id, q.name, { disabled: !allowed(q), title: allowed(q) ? q.desc : tr("Non inclus dans ton abonnement") }]),
      (id) => id === quality, async (id) => { await setQuality(id); paint(); });
    return [
      setGroup(tr("Écoute"),
        setRow("wave", tr("Qualité"), quality_),
        current?.quality ? setRow("music", tr("Qualité du titre en cours"), h("span", { class: "set-value" }, trText(current.quality))) : null,
        setRow("fade", tr("Fondu enchaîné"), stepper(crossfade, 0, 10, 1, (v) => (v === 0 ? tr("Désactivé") : `${v} s`), (v) => { applyCrossfade(v); paint(); })),
        setRow("clock", tr("Reprendre la dernière écoute à l'ouverture"), toggle(tr("Reprendre la dernière écoute à l'ouverture"), resumeOnLaunch,
          () => { resumeOnLaunch = !resumeOnLaunch; store("resume_on_launch", resumeOnLaunch ? "1" : "0"); paint(); }))),
      setGroup(tr("Affichage"),
        setRow("explicit", tr("Signaler les titres explicites"), toggle(tr("Signaler les titres explicites"), explicitOn, () => {
          explicitOn = !explicitOn;
          store("explicit", explicitOn ? "1" : "0");
          document.documentElement.classList.toggle("explicit", explicitOn);
          fitFullTitle();
          paint();
        })),
        setRow("list", tr("Titres déjà joués dans la file d'attente"), toggle(tr("Titres déjà joués dans la file d'attente"), queueHistory, () => {
          queueHistory = !queueHistory;
          store("queue_history", queueHistory ? "1" : "0");
          renderQueue(); // file ouverte : mise à jour tout de suite
          paint();
        })),
        setRow("mic", "Podcasts", toggle("Podcasts", podcastsOn, () => {
          podcastsOn = !podcastsOn;
          store("podcasts", podcastsOn ? "1" : "0");
          // Accueil relu avec ou sans podcasts (éteints, Deezer met des rangées de musique à leur place).
          invoke("set_podcasts", { on: podcastsOn }).catch(() => {});
          syncEpisodes();
          paintReco();
          paintSide();
          paint();
        }))),
      setGroup("Flow",
        setRow("wand", tr("Personnaliser Flow"), h("button", { class: "btn glass", onclick: openFlowStyles }, tr("Choisir…"))),
        setRow("cpu", tr("Filtrer la musique faite par IA"), aiRow),
        setRow("ban", tr("Titres et artistes refusés"), h("button", { class: "btn glass", onclick: openRefused }, tr("Voir")))),
    ];
  }

  function playerTab(paint) {
    return [
      setGroup(tr("Apparence"),
        setRow("palette", tr("Fond"), radios(tr("Fond du grand lecteur"), [["blur", tr("Pochette floue")], ["colors", tr("Couleurs")]], (id) => fullBgMode === id, (id) => { chooseFullBg(id); paint(); })),
        setRow("align", tr("Commandes"), radios(tr("Alignement des commandes"), [["center", tr("Au centre")], ["left", tr("À gauche")]], (id) => fullAlign === id, (id) => { setFullAlign(id); paint(); })),
        setRow("tiles", tr("Boutons à afficher"), fullPlayerPreview(paint), true)),
      setGroup(tr("Sources des paroles"),
        // Glisser pour changer l'ordre, comme la file. Avant, Deezer toujours en premier et des choix « 2e source », « 3e source ».
        ...lyricsOrder.map((s, i) => { const on = !lyricsOff.includes(s);
          return orderRow(s, LYRICS_NAMES[s], i, lyricsOrder, on,
            () => { setLyricsSources(lyricsOrder, on ? [...lyricsOff, s] : lyricsOff.filter((x) => x !== s)); paint(); },
            (order) => { setLyricsSources(order, lyricsOff); paint(); }); }),
        lyricsOff.includes("lrclib") ? null : setRow("clock", tr("Décalage de LRCLIB"),
          stepper(lrclibShift, -2000, 2000, 100, (v) => `${(v / 1000).toLocaleString(LOCALE, { minimumFractionDigits: 1, signDisplay: "exceptZero" })} s`,
            (v) => { setLrclibShift(v); paint(); }))),
    ];
  }

  function audioTab(paint) {
    if (deviceList === null && !deviceLoading) {
      deviceLoading = true;
      invoke("list_output_devices").then((d) => { deviceList = d; }).catch(() => { deviceList = { devices: [], default: null }; })
        .finally(() => { deviceLoading = false; if (document.getElementById("settings")) settingsPaint?.(); });
    }
    // Périphérique de sortie.
    let device;
    if (!deviceList) device = h("span", { class: "set-value" }, tr("Recherche…"));
    else {
      const { devices, default: def } = deviceList;
      const missing = outDevice && !devices.includes(outDevice);
      const options = [{ value: "", label: tr("Périphérique du système{0}", def ? ` (${def})` : "") },
        ...devices.map((d) => ({ value: d, label: d })),
        ...(missing ? [{ value: outDevice, label: tr("{0} (non branché)", outDevice) }] : [])];
      const again = h("button", { class: "icon-btn", "aria-label": tr("Actualiser la liste"), title: tr("Actualiser la liste"), onclick: () => { deviceList = null; ddOpen = null; paint(); } });
      setIcon(again, "refresh");
      device = h("div", { class: "dev-pick" }, dropdown("device", options, outDevice, (v) => applyDevice(v), paint), again);
    }
    // Égaliseur 5 bandes : curseurs verticaux (glisser, ou cliquer sur la piste ; flèches haut / bas du clavier : ±1 dB).
    // Pendant un glissement, seuls le curseur et le nom du préréglage bougent (la page n'est pas redessinée).
    const fmtDb = (v) => (v > 0 ? `+${v}` : v < 0 ? `−${Math.abs(v)}` : "0");
    const presetLabel = h("span", { class: "eqv-name" }, presetName(eqPreset));
    const paintPresetName = () => { presetLabel.textContent = presetName(eqPreset); };
    const vband = (label, i) => {
      const knob = h("span", { class: "eqv-knob" });
      const val = h("span", { class: "eqv-val" });
      const track = h("div", { class: "eqv-track", role: "slider", tabindex: "0", "aria-label": `${label} Hz`, "aria-valuemin": "-12", "aria-valuemax": "12" },
        h("span", { class: "eqv-zero" }), knob);
      const place = (v) => {
        knob.style.top = `${(1 - (v + 12) / 24) * 100}%`;
        knob.classList.toggle("zero", v === 0);
        val.textContent = fmtDb(v);
        track.setAttribute("aria-valuenow", String(v));
      };
      place(eqGains()[i]);
      const at = (e) => { const r = track.getBoundingClientRect(); return Math.round(12 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) * 24); };
      const set = (v) => { if (v === eqGains()[i]) return; place(v); setEqBand(i, v); paintPresetName(); };
      let dragging = false;
      track.addEventListener("pointerdown", (e) => { if (e.button !== 0) return; dragging = true; track.setPointerCapture(e.pointerId); set(at(e)); });
      track.addEventListener("pointermove", (e) => { if (dragging) set(at(e)); });
      const end = () => { dragging = false; };
      track.addEventListener("pointerup", end);
      track.addEventListener("pointercancel", end);
      track.addEventListener("keydown", (e) => {
        const d = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
        if (!d) return;
        e.preventDefault(); e.stopPropagation();
        set(Math.max(-12, Math.min(12, eqGains()[i] + d)));
      });
      return h("div", { class: "eqv-band" }, val, track, h("span", { class: "eqv-hz" }, label));
    };
    return [
      setGroup(tr("Sortie"),
        setRow("headphones", tr("Appareil"), device),
        IS_MAC ? setRow("volume-1", tr("Curseur de volume"), h("span", { class: "set-value" }, volumeMode === "system" ? tr("Volume du Mac") : tr("Volume de l'app")))
          : setRow("volume-1", tr("Curseur de volume"),
            radios("Volume", [["app", tr("Volume de l'app")], ["system", tr("Volume de Windows")]], (id) => volumeMode === id, async (id) => { await applyVolumeMode(id === "system"); paint(); })),
        setRow("plus", "Gain", stepper(boostDb, -10, 12, 1, (v) => (v === 0 ? tr("Aucun") : v > 0 ? `+${v} dB` : `−${-v} dB`), (v) => { applyBoost(v); paint(); }))),
      setGroup(tr("Égaliseur"),
        setRow("sliders", tr("Égaliseur"), toggle(tr("Égaliseur"), eqPreset !== "off", () => { setEqPreset(eqPreset === "off" ? eqLast : "off"); paint(); })),
        eqPreset === "off" ? null : h("div", { class: "set-row wide" },
          h("div", { class: "eqv" },
            h("div", { class: "eqv-bands" },
              h("div", { class: "eqv-scale", "aria-hidden": "true" }, h("span", {}, "+12"), h("span", {}, "0"), h("span", {}, "−12")),
              ...EQ_BANDS.map((b, i) => vband(b, i))),
            h("div", { class: "eqv-preset" },
              h("button", { class: "icon-btn", "aria-label": tr("Préréglage précédent"), onclick: () => { stepEqPreset(-1); paint(); } }, "‹"),
              presetLabel,
              h("button", { class: "icon-btn", "aria-label": tr("Préréglage suivant"), onclick: () => { stepEqPreset(1); paint(); } }, "›"))))),
    ];
  }

  // Dessin de la page Réglages affichée. Un chargement qui finit redessine celle-là, pas celle (quittée) qui l'avait
  // lancé : avant, en revenant trop tôt, la section restait sur « Chargement… » ou « Recherche des périphériques… ».
  let settingsPaint = null;
  async function settings(root, p) {
    cacheBytes = null;
    aiGen = -1; // relu à chaque visite : il a pu changer dans l'app officielle
    if (p.tab && SET_TABS.some((t) => t[0] === p.tab)) settingsTab = p.tab;
    const page = h("div", { id: "settings", class: "set-page fade-in" });
    const paint = () => {
      const keep = $("view").scrollTop;
      const nav = h("nav", { class: "set-nav", role: "tablist", "aria-label": tr("Catégories de réglages") }, SET_TABS.map(([id, label, icon]) => {
        const b = h("button", { role: "tab", "aria-selected": String(id === settingsTab), onclick: () => {
          settingsTab = id; ddOpen = null;
          const top = stack[stack.length - 1]; if (top && top.view === "settings") top.params = { tab: id }; saveNav();
          paint(); $("view").scrollTo({ top: 0, behavior: "instant" });
        } });
        b.append(iconEl(icon, "set-nav-ic"), h("span", {}, label));
        return b;
      }));
      if (settingsTab === "info" && diagOpen && !diagData && !diagLoading) loadDiag(paint);
      const body = { appearance: appearanceTab, side: sideTab, home: homeTab, play: playTab, player: playerTab, audio: audioTab, session: sessionTab, info: infoTab }[settingsTab](paint);
      page.replaceChildren(h("h1", { class: "page-title" }, tr("Réglages")), nav, h("div", { class: "set-content" }, ...body.filter(Boolean)));
      $("view").scrollTop = keep;
    };
    settingsPaint = paint;
    paint();
    // Liste déroulante ouverte par-dessus le contenu : un clic ailleurs dans la page la referme.
    page.addEventListener("click", (e) => { if (ddOpen && !e.target.closest(".dd")) { ddOpen = null; paint(); } });
    root.replaceChildren(page);
  }

  // Le bouton des réglages ouvre la page (ou revient en arrière si elle est déjà affichée).
  function closeSettings() { const top = stack[stack.length - 1]; if (top && top.view === "settings") back(); }
  function openSettings(tab = null) {
    const top = stack[stack.length - 1];
    if (top && top.view === "settings") { if (tab) go("settings", { tab }, false); else back(); return; }
    go("settings", { tab: tab ?? settingsTab });
  }

  // ------------------------------------------------------------ accueil : glisser-déposer
  function saveHome() { try { localStorage.setItem("home_items_v3", JSON.stringify(homeItems)); } catch { /* ignoré */ } }
  // ------------------------------------------------------------ réseau
  window.addEventListener("offline", () => { $("offline").hidden = false; });
  // Réseau revenu pendant le démarrage : noté, et repris si le démarrage échoue faute de réseau.
  let missedOnline = false;
  window.addEventListener("online", () => {
    $("offline").hidden = true;
    invoke("network_back").catch(() => {}); // musique arrêtée par la coupure : elle repart sans attendre son prochain essai
    toast(tr("Connexion rétablie"));
    // Mise à jour restée sans réponse : redemandée. Avant, lancée sans réseau, l'app attendait que sa fenêtre soit réduite puis rouverte.
    if (updateState === "failed") { updateAt = 0; autoUpdate(); }
    syncEpisodes(); // positions notées sans réseau
    // Lancée sans réseau : l'écran de connexion s'est affiché faute de pouvoir joindre Deezer. La session enregistrée
    // est rouverte maintenant (rien ne se passe après une vraie déconnexion : plus d'identifiant enregistré).
    // Démarrage encore en cours (écran de chargement) : il s'en charge, pas de seconde connexion en même temps.
    if (!$("splash").hidden) { missedOnline = true; return; }
    if ($("app").hidden) { invoke("auto_login").then((info) => { if (info && $("app").hidden) showApp(info); }).catch(() => {}); return; }
    const top = stack[stack.length - 1];
    // Recharge la vue courante, sauf une liste où l'on cherche ou coche des titres : avant, tout était effacé.
    if (top && !picking && !document.querySelector("#view .filter-box input")?.value) redraw(top.view, top.params);
    if (!playlistsAt) myPlaylists().catch(() => {}); // barre latérale : playlists pas encore lues
  });
  if (!navigator.onLine) $("offline").hidden = false;
  document.addEventListener("visibilitychange", autoUpdate);
  autoUpdate();

  // ------------------------------------------------------------ câblage
  $("side-user").onclick = () => (profiles.length > 1 ? openProfilePicker() : openSettings("session"));
  $("back").onclick = back;
  $("toggle").onclick = $("ftoggle").onclick = togglePlay;
  $("shuffle").onclick = $("fshuffle").onclick = toggleShuffle;
  // Clic droit sans menu de l'app : pas celui du moteur web (« Recharger » relançait toute l'interface, page et
  // découpe en cours perdues). Gardé dans les champs de texte, les paroles et le journal (copier-coller).
  document.addEventListener("contextmenu", (e) => {
    if (!e.defaultPrevented && !e.target.closest("input, textarea, #lyrics, .diag-log")) e.preventDefault();
  });
  // Menu du titre en cours : clic droit sur la barre du bas ou le lecteur, ou bouton « … ».
  const currentMenuItems = () => [...trackMenu(current), ...(trackCover(current) ? [{ sep: true }, { icon: "image", label: tr("Enregistrer la pochette"), onclick: () => saveCover(current) }] : [])];
  const currentMenu = (e) => { if (current) showMenu(e, currentMenuItems()); else e.preventDefault(); };
  $("dock-now").addEventListener("contextmenu", currentMenu);
  $("full-cover").addEventListener("contextmenu", currentMenu);
  $("full-title").addEventListener("contextmenu", currentMenu);
  $("full-artist").addEventListener("contextmenu", currentMenu);
  // Bouton « … » : le menu s'ouvre à droite du bouton (et non sous le pointeur, ce qui le collait au bouton).
  $("more-btn").onclick = (e) => {
    e.stopPropagation();
    if (!current) { e.preventDefault(); return; }
    const r = e.currentTarget.getBoundingClientRect();
    showMenu(e, currentMenuItems(), { x: r.right + 16, y: r.top });
  };
  // Croix : ferme le titre en cours (arrêt, file vidée, barre du lecteur masquée).
  $("dock-close").onclick = (e) => { e.stopPropagation(); invoke("close_track").catch(err); };
  $("queue-btn").onclick = $("fqueue").onclick = (e) => { e.stopPropagation(); toggleQueue(); };
  $("queue-close").onclick = closeQueue;
  $("flyrics").onclick = () => setLyricsOn(!lyricsOn);
  $("flyrics").oncontextmenu = lyricsMenu;
  $("settings-btn").onclick = (e) => { e.stopPropagation(); openSettings(); };
  $("repeat").onclick = $("frepeat").onclick = cycleRepeat;
  $("jback").onclick = $("fjback").onclick = () => jump(-15000);
  $("jfwd").onclick = $("fjfwd").onclick = () => jump(30000);
  $("next").onclick = $("fnext").onclick = () => (pendingRestore ? resumeLastSession(1) : invoke("next").catch(err));
  $("prev").onclick = $("fprev").onclick = () => (pendingRestore ? resumeLastSession(-1) : invoke("prev").catch(err));
  // Volume : la barre du bas et celle du lecteur plein écran sont toujours synchronisées.
  let lastVolume = 50;
  const volIcon = (v) => (v === 0 ? "volume-x" : v < 50 ? "volume-1" : "volume-2");
  const VOL_LABEL = (v) => (v === 0 ? tr("Rétablir le son") : tr("Couper le son"));
  let volTouched = 0; // dernier geste de l'utilisateur sur un curseur de volume
  let volKept = 0;
  function paintVolume(v) { // v : 0..100
    // Niveau à remettre, même coupé depuis une autre fenêtre (avant : 50 %). Tenu une seconde : un curseur glissé à zéro n'y compte pas.
    clearTimeout(volKept);
    if (v > 0) volKept = setTimeout(() => { lastVolume = v; }, 1000);
    if (volPopEl) { const i = volPopEl.querySelector("input"); if (i && document.activeElement !== i) i.value = String(v); }
    for (const [slider, mute] of [["volume", "mute"], ["fvolume", "fmute"]]) {
      $(slider).value = v;
      $(slider).style.setProperty("--p", `${v}%`);
      setIcon($(mute), volIcon(v));
      $(mute).setAttribute("aria-label", VOL_LABEL(v));
    }
  }
  function applyVolume(v) {
    volTouched = Date.now();
    paintVolume(v);
    invoke("set_volume", { volume: v / 100 });
  }
  function toggleMute() {
    const v = Number($("volume").value);
    if (v > 0) { lastVolume = v; applyVolume(0); }
    else applyVolume(lastVolume || 50);
  }
  $("mute").onclick = $("fmute").onclick = toggleMute;

  // Clic droit sur l'icône du son (barre du bas ou lecteur plein écran) : petite boîte avec le niveau en pourcentage, modifiable.
  let volPopEl = null;
  function closeVolPop() { volPopEl?.remove(); volPopEl = null; }
  function openVolPop(e) {
    e.preventDefault();
    e.stopPropagation();
    const wasOpen = volPopEl !== null;
    closeVolPop();
    closeCtx();
    if (wasOpen) return;
    const r = e.currentTarget.getBoundingClientRect();
    const input = h("input", { type: "number", min: "0", max: "100", step: "1", inputmode: "numeric", "aria-label": tr("Niveau du volume, en pourcentage"), value: String(Math.round(Number($("volume").value))) });
    const pop = h("div", { class: "vol-pop", role: "dialog", "aria-label": tr("Niveau du volume") }, input, h("span", { class: "vol-unit" }, "%"));
    document.body.append(pop);
    volPopEl = pop;
    const pr = pop.getBoundingClientRect();
    pop.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - pr.width / 2, innerWidth - pr.width - 8))}px`;
    pop.style.top = `${r.top - pr.height - 10 < 8 ? r.bottom + 10 : r.top - pr.height - 10}px`; // au-dessus de l'icône, sinon dessous
    input.addEventListener("input", () => {
      const v = Math.round(Number(input.value));
      if (input.value === "" || Number.isNaN(v)) return;
      applyVolume(Math.max(0, Math.min(100, v)));
    });
    // Valeur hors limites saisie à la main : on la ramène à 0-100 en quittant le champ.
    input.addEventListener("blur", () => { if (document.body.contains(pop)) input.value = String(Math.round(Number($("volume").value))); });
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") { ev.preventDefault(); closeVolPop(); }
      else if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); closeVolPop(); }
    });
    input.focus();
    input.select();
  }
  $("mute").oncontextmenu = $("fmute").oncontextmenu = openVolPop;

  let volPending = null;
  const onVolumeInput = (e) => {
    // Au plus un envoi par image : fluide même en faisant glisser le curseur très vite.
    const v = Number(e.target.value);
    const first = volPending === null;
    volTouched = Date.now();
    volPending = v / 100;
    paintVolume(v);
    if (first) requestAnimationFrame(() => { const x = volPending; volPending = null; invoke("set_volume", { volume: x }); });
  };
  $("volume").oninput = $("fvolume").oninput = onVolumeInput;
  document.addEventListener("click", (e) => { if (!e.target.closest(".vol-pop")) closeVolPop(); });
  $("fheart").onclick = () => current && toggleLike(current.id, current);
  $("fdislike").onclick = $("bdislike").onclick = () => current && toggleDislike(current);
  $("fflow").onclick = $("bflow").onclick = openFlowStyles;
  $("fdislike").oncontextmenu = $("bdislike").oncontextmenu = (e) => showMenu(e, [{ note: tr("Ne plus recommander") }, ...refuseArtists(current)]);
  // Ouverture/fermeture animées. Avec les View Transitions (Chromium/WebView2), la pochette et le titre
  // de la barre du bas se transforment en ceux du lecteur ; sinon, repli sur des transitions CSS.
  const canMorph = typeof document.startViewTransition === "function" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  function nameShared(openState) {
    $("dock-cover").classList.toggle("vt-cover", !openState);
    $("full-cover").classList.toggle("vt-cover", openState);
  }
  let fullTimer;
  // Titre du grand lecteur sur une seule ligne, comme sur iPhone : réduit juste assez pour tenir (jusqu'à 55 % de sa
  // taille) ; vraiment trop long, il passe sur plusieurs lignes (3 au plus), un peu réduit.
  function fitFullTitle() {
    const el = $("full-title");
    el.style.fontSize = "";
    el.classList.remove("wrap");
    if (!el.clientWidth || el.scrollWidth <= el.clientWidth) return; // lecteur caché (refait à l'ouverture) ou ça tient
    const base = parseFloat(getComputedStyle(el).fontSize);
    const size = Math.floor(base * (el.clientWidth / el.scrollWidth) * 0.98);
    if (size >= base * 0.55) {
      el.style.fontSize = `${size}px`;
    } else {
      el.style.fontSize = `${Math.round(base * 0.7)}px`;
      el.classList.add("wrap");
    }
  }
  let titleFit = 0;
  addEventListener("resize", () => { cancelAnimationFrame(titleFit); titleFit = requestAnimationFrame(fitFullTitle); });

  function openFull() {
    if (!current) return;
    clearTimeout(fullTimer);
    const f = $("full");
    if (canMorph) {
      nameShared(false); // état de départ : éléments de la barre nommés
      document.documentElement.dataset.vt = "open";
      const t = document.startViewTransition(() => {
        f.classList.add("instant"); // pas de transition CSS pendant la capture de l'état final
        f.hidden = false;
        f.classList.add("open");
        fitFullTitle();
        nameShared(true);
        $("ftoggle").focus({ preventScroll: true }); // avant, demandé lecteur encore caché : Espace rouvrait le lecteur
      });
      t.finished.finally(() => { f.classList.remove("instant"); delete document.documentElement.dataset.vt; });
    } else {
      f.hidden = false;
      fitFullTitle();
      void f.offsetWidth; // force le premier rendu pour que la transition parte de l'état fermé
      f.classList.add("open");
      $("ftoggle").focus({ preventScroll: true });
    }
    if (lyricsOn && lyricsFor !== current.id) loadLyrics(); // titre changé lecteur fermé : ses paroles maintenant
  }
  // Vrai plein écran de la fenêtre, proposé dans le lecteur plein écran (bouton en haut à droite ou F11).
  let osFullscreen = false;
  const FS_KEY = IS_MAC ? "⌃⌘F" : "F11";
  function applyOsFullscreen(v) {
    osFullscreen = !!v;
    $("full").classList.toggle("os-fs", osFullscreen); // en plein écran, les boutons du haut ne se montrent qu'au survol
    setIcon($("full-fs"), osFullscreen ? "shrink" : "expand");
    const label = osFullscreen ? tr("Quitter le plein écran ({0} ou Échap)", FS_KEY) : tr("Plein écran ({0})", FS_KEY);
    $("full-fs").setAttribute("aria-label", label); $("full-fs").title = label;
  }
  applyOsFullscreen(false); // le bon raccourci dès le départ (celui de la page est F11)
  function setOsFullscreen(on) {
    return invoke("set_fullscreen", { on }).then(applyOsFullscreen).catch(err);
  }
  // Plein écran quitté ou pris autrement (bouton du système, raccourci, autre bureau) : l'état de l'app suit.
  let fsCheck;
  window.addEventListener("resize", () => {
    clearTimeout(fsCheck);
    fsCheck = setTimeout(() => invoke("is_fullscreen").then((v) => { if (!!v !== osFullscreen) applyOsFullscreen(v); }).catch(() => {}), 250);
  });
  $("full-fs").onclick = (e) => { e.stopPropagation(); setOsFullscreen(!osFullscreen); };
  // Pochette seule dans une petite fenêtre au premier plan ; la fenêtre principale se réduit en attendant.
  $("full-mini").onclick = (e) => {
    e.stopPropagation();
    // Dernière écoute pas encore relancée : le lecteur n'a pas de titre à montrer, la petite fenêtre s'ouvrait vide.
    if (pendingRestore) { toast(tr("Lance d'abord la lecture.")); return; }
    const go = () => invoke("open_cover_window").catch(err);
    if (osFullscreen) setOsFullscreen(false).then(go, go); else go();
  };

  // Clic droit sur le fond du lecteur plein écran (hors pochette, titre, boutons…) : personnalisation rapide.
  $("full").addEventListener("contextmenu", (e) => {
    if (e.target.closest("button, input, a, #full-cover, #full-title, #full-artist, #lyrics, .bar")) return; // ces éléments ont leur propre menu
    // Coche dans une colonne fixe : les choix restent alignés.
    const pick = (mode, label) => ({ label: h("span", { class: "ctx-radio" }, h("span", { class: "ctx-check", "aria-hidden": "true" }, fullBgMode === mode ? "✓" : ""), label),
      onclick: () => chooseFullBg(mode) });
    showMenu(e, [
      { note: tr("Fond du lecteur") },
      pick("blur", tr("Pochette floue")),
      pick("colors", tr("Couleurs de la pochette")),
      { sep: true },
      { label: osFullscreen ? tr("Quitter le plein écran") : tr("Plein écran"), onclick: () => setOsFullscreen(!osFullscreen) },
    ]);
  });

  // Sortie du plein écran puis attente que la fenêtre ait vraiment repris sa taille (fin des redimensionnements),
  // pour que l'animation de fermeture se calcule sur la taille finale.
  function leaveOsFullscreen() {
    return new Promise((resolve) => {
      let quiet;
      const settle = () => { clearTimeout(quiet); quiet = setTimeout(done, 120); }; // plus de redimensionnement depuis 120 ms
      const done = () => { clearTimeout(quiet); clearTimeout(cap); removeEventListener("resize", settle); setTimeout(resolve, 16); }; // une image plus tard : mise en page à jour
      const cap = setTimeout(done, 700); // au pire, on n'attend pas plus
      addEventListener("resize", settle);
      setOsFullscreen(false).then(settle);
    });
  }

  let closingFull = false;
  async function closeFull() {
    const f = $("full");
    if (f.hidden || closingFull) return;
    // Mac : la fenêtre reste en plein écran (on revient à l'app en plein écran, comme les autres apps du Mac). Échap, ⌃⌘F
    // ou le bouton vert le quittent.
    if (osFullscreen && !IS_MAC) {
      closingFull = true; // un double clic pendant la sortie du plein écran ne relance pas la fermeture
      try { await leaveOsFullscreen(); } finally { closingFull = false; }
      if (f.hidden) return;
    }
    clearTimeout(fullTimer);
    if (canMorph) {
      nameShared(true);
      document.documentElement.dataset.vt = "close";
      const t = document.startViewTransition(() => {
        f.classList.add("instant");
        f.classList.remove("open");
        f.hidden = true;
        placeToast();
        nameShared(false);
        refreshStale();
      });
      t.finished.finally(() => { f.classList.remove("instant"); delete document.documentElement.dataset.vt; });
      $("dock-now").focus({ preventScroll: true });
    } else {
      f.classList.remove("open");
      fullTimer = setTimeout(() => { f.hidden = true; placeToast(); $("dock-now").focus({ preventScroll: true }); refreshStale(); }, 360);
    }
  }
  $("dock-now").onclick = openFull;
  $("full-close").onclick = closeFull;
  // Clic sur la pochette du lecteur plein écran : même effet que la flèche en haut à gauche (réduire le lecteur).
  $("full-cover").onclick = closeFull;
  seekFrom($("bar")); seekFrom($("fbar"));

  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("login-msg").textContent = english(() => tr("Connexion…"));
    try { showApp(await invoke("login_with_arl", { arl: $("arl").value })); $("arl").value = ""; }
    catch (e2) { showLogin(() => friendly(e2)); }
  });
  $("web-login").onclick = async () => {
    const b = $("web-login");
    b.disabled = true;
    $("login-msg").textContent = english(() => tr("Connecte-toi dans la fenêtre Deezer…"));
    try { showApp(await invoke("login_with_web")); }
    catch (e) { showLogin(() => friendly(e)); }
    finally { b.disabled = false; }
  };
  $("quit-app").onclick = async () => {
    const yes = await askConfirm(tr("Quitter Deezer Lite ?"), tr("La lecture s'arrêtera et l'application sera complètement fermée (elle ne restera pas en arrière-plan)."), tr("Quitter"), true);
    if (yes) invoke("quit_app");
  };
  async function logout() {
    const yes = await askConfirm(tr("Se déconnecter ?"), tr("Ta session sera fermée sur cet appareil et la lecture s'arrêtera. Tu devras te reconnecter pour réécouter."), tr("Se déconnecter"), true);
    if (!yes) return;
    // Trousseau inaccessible : la session en mémoire est quand même fermée côté Rust, on l'indique sans rester bloqué.
    saveProfileId(null); profiles = []; profilesKnown = false; profileGen++;
    forgetPlaylists(true); recoSections = null; recentCache = null;
    clearStartupCopy();
    pendingRestore = null;
    forgetLastSession();
    forgetAccountLocalData();
    let failed = null; // dit une fois la page de connexion ouverte : en anglais, comme elle
    try { await invoke("logout"); } catch (e) { logErr(e); failed = e; }
    $("dock").hidden = true; current = null; $("full").classList.remove("open"); $("full").hidden = true; liked.clear();
    showLogin(() => (failed ? friendly(failed) : ""));
  }

  // Déconnexion : rien du compte ne reste sur cet ordinateur, comme sur iPhone : éléments épinglés à l'accueil, ordre de la
  // Bibliothèque, historique de recherche, noms et pochettes choisis ici. Avant, le compte suivant les retrouvait.
  function forgetAccountLocalData() {
    clearDisliked(); // avant, les titres refusés dans Flow restaient pour le compte suivant
    restoreNav = null; // page à rouvrir, déjà lue au lancement : c'est celle de l'ancien compte
    episodeProgress = {}; episodeSync = {}; episodeKey = null; // avancée des épisodes de podcast (ses clés sont effacées plus bas)
    try {
      for (const k of Object.keys(localStorage)) {
        // `cover_sent:` : marques « envoyée à Deezer » des versions d'avant (plus écrites), effacées aussi.
        if (["nav", "home_items_v3", "side_items", "search_history", "loved_title", "mp3_title", "account_ids"].includes(k) || k.startsWith("episode_progress") || k.startsWith("lib_order:") || k.startsWith("cover_sent:")) {
          localStorage.removeItem(k);
        }
      }
    } catch { /* ignoré */ }
    homeItems = DEFAULT_HOME;
    readSide();
    for (const k of [...coverMem.keys()]) coverSet(k, null);
  }

  // MP3 importé avec une pochette choisie ici : envoyée aux contrôles médias du système (une fois par titre).
  let mediaCoverSent = null;
  async function sendMediaCover(t) {
    if (!t || t.id >= 0 || mediaCoverSent === t.id) return;
    mediaCoverSent = t.id;
    const bytes = await coverBytes(mp3CoverKey(t.id)).catch(() => null);
    if (bytes) invoke("media_cover", bytes, { headers: { "x-id": String(t.id) } }).catch(() => {});
  }

  // ------------------------------------------------------------ démarrage
  (async () => {
    try { applyTheme(await invoke("load_theme")); } catch (e) { themeError = e; }
    // Abonnements aux événements demandés tous ensemble, puis attendus une fois. Avant, une douzaine d'aller-retours
    // vers Rust attendus l'un après l'autre avant la connexion (écran de démarrage plus long).
    const subs = [], on = (name, fn) => subs.push(listen(name, fn));
    on("theme://changed", (e) => applyTheme(e.payload));
    on("theme://error", (e) => badTheme(e.payload));
    // Un titre lancé autrement (Flow, mix, touches média…) : la dernière écoute en attente est abandonnée. Avant, l'appui
    // suivant sur pause la relançait à la place, et elle n'était plus jamais sauvegardée.
    on("player://track", (e) => { pendingRestore = null; setTrack(e.payload); sendMediaCover(e.payload); });
    on("player://queue", (e) => {
      // Reçue en texte JSON (voir `CoreEvent::Queue` côté Rust) : bien plus rapide à lire qu'un objet inséré comme du code.
      const q = typeof e.payload === "string" ? JSON.parse(e.payload) : e.payload;
      if (pendingRestore && !q.tracks.length) return;
      queueTracks = q.tracks; queueIndex = q.index; renderQueue(); saveLastQueue(); saveWholeQueueSoon();
      // Nouvelle file : sa page d'origine, gardée avec la dernière écoute dès qu'elle arrive.
      invoke("play_from").then((f) => { queueFrom = f ?? null; saveLastQueue(); }).catch(() => {});
    });
    // Titre changé seulement : le même index, reçu plusieurs fois par changement de titre, ne redessine ni ne réenregistre
    // rien. Et l'enregistrement (jusqu'à 600 titres mis en texte) attend un moment creux : fait tout de suite, il tombait
    // sur l'animation du changement de titre (une image ne dure que 4 ms sur un écran 240 Hz).
    on("player://queue-index", (e) => {
      if (e.payload === queueIndex) return;
      queueIndex = e.payload; renderQueue(); saveLastQueueSoon();
    });
    // Petite modification de la file : seuls les titres concernés arrivent. Incohérence (message manqué) : on recharge la file entière.
    on("player://queue-edit", (e) => {
      const d = e.payload, n = queueTracks.length;
      // Un titre mis à jour (artistes, pochette réparée) : remplacé là où il est, sans toute la file.
      if (d.op === "update") {
        let hit = false;
        queueTracks = queueTracks.map((t) => (t.id === d.track.id ? ((hit = true), d.track) : t));
        if (hit) {
          // Flow ou mix lancé : jusqu'à 100 titres complétés d'un coup. Avant, la file ouverte était redessinée et réécrite à chacun.
          queueIndex = d.index; saveLastQueueSoon();
          queueFrame ||= requestAnimationFrame(() => { queueFrame = 0; renderQueue(); });
        }
        return;
      }
      const ok = d.op === "insert" ? d.at <= n : d.op === "remove" ? d.at < n : d.from < n && d.to < n;
      if (!ok) {
        invoke("player_snapshot").then((s) => { queueTracks = s.queue; queueIndex = s.index; renderQueue(); saveLastQueue(); saveWholeQueueSoon(); }).catch(() => {});
        return;
      }
      if (d.op === "insert") queueTracks.splice(d.at, 0, ...d.tracks);
      else if (d.op === "remove") queueTracks.splice(d.at, 1);
      else queueTracks.splice(d.to, 0, queueTracks.splice(d.from, 1)[0]);
      queueIndex = d.index;
      renderQueue();
      saveLastQueue();
      saveWholeQueueSoon();
    });
    on("player://error", (e) => toast(friendly(e.payload)));
    // Deezer a reçu une écoute : « Écouté récemment » (accueil ouvert) et les dernières écoutes (Réglages) sont relus. Avant,
    // ils restaient sans elle : accueil gardé 5 min par le cœur, dernières écoutes 30 s, et rien ne les relisait.
    on("player://listened", () => {
      recentCache = null;
      // Fenêtre cachée ou réduite, ou grand lecteur par-dessus : une seule fois, au retour. Avant, tout l'accueil était
      // retéléchargé à chaque titre écouté sous le grand lecteur, et les dernières écoutes même fenêtre cachée.
      recoStale = true;
      refreshStale();
    });
    on("player://stopped", () => {
      saveLastPos(true);
      if (isEpisode(current)) {
        const ms = episodePos(current);
        noteEpisode(current, ms, true);
        episodeAt = { id: current.id, ms, playing: false, at: 0 }; episodeLive = null;
        // Rendue au lecteur, qui l'oublie en s'arrêtant : avant, Stop puis lecture repartait de zéro et effaçait la position.
        resumeEpisodes([current]);
      }
      anchor = null; setPlayIcon(false); syncProgress();
    });
    // Volume du système modifié ailleurs (touches du clavier, mélangeur…) : les curseurs suivent, sauf pendant un geste en cours.
    on("player://volume", (e) => { if (Date.now() - volTouched > 800) paintVolume(Math.round(Number(e.payload) * 100)); });
    on("player://closed", () => {
      pendingRestore = null;
      flowOn = false;
      paintFlow();
      forgetLastSession();
      current = null; queueTracks = []; queueIndex = 0;
      closeVolPop(); closeCtx();
      if (!$("full").hidden) closeFull();
      closeQueue();
      $("dock").hidden = true;
      $("dock-title").textContent = tr("Aucune piste"); $("dock-title").classList.remove("xp-before"); $("dock-artist").textContent = "";
      refreshHearts();
      document.querySelectorAll(".track.active, .mix-item.active, .hist-row.active").forEach((r) => r.classList.remove("active"));
      refreshRowIcons();
    });
    on("upload://progress", (e) => upload?.paint(e.payload));
    on("window://state", (e) => {
      minimized = !!e.payload; setBg(); lyricsCatchUp();
      if (!minimized) { autoUpdate(); if (!IS_MAC) checkHandsFree(); }
    });
    on("window://covered", (e) => { covered = !!e.payload; setBg(); });
    window.addEventListener("focus", () => { covered = false; setBg(); }); // de retour devant : sans attendre Rust (1 s au plus)
    // Barre déplacée dans le mini-lecteur sans relâcher : la nôtre suit en direct (le son, lui, ne saute qu'au relâchement).
    on("player://seek-preview", (e) => {
      const { ms, src } = e.payload;
      if (src === "main" || drag) return;
      if (ms === null || !anchor || !anchor.duration_ms) { remote = null; syncProgress(); return; }
      remote = { ms, until: Date.now() + 4000 };
      // Sans confirmation (mini-lecteur fermé en plein geste…) : retour à la vraie position, même en pause.
      clearTimeout(remoteTimer);
      remoteTimer = setTimeout(() => { remote = null; syncProgress(); }, 4100);
      setStatic(clamp01(ms / anchor.duration_ms));
      paintTime(ms, anchor.duration_ms);
    });

    const ch = new Channel();
    ch.onmessage = (p) => {
      // Un message déjà en route peut contredire un clic tout juste fait : on l'ignore brièvement.
      if (Date.now() < optimisticUntil && anchor && p.playing !== anchor.playing) return;
      // Message parti avant le seek : sa position est périmée, la barre ne doit pas revenir en arrière.
      if (seekGuard) {
        if (Date.now() < seekGuard.until && Math.abs(p.position_ms - seekGuard.ms) > 1500) return;
        seekGuard = null;
      }
      // Dernière écoute affichée en attente de reprise : le lecteur, vide, n'a pas encore de position à donner.
      if (pendingRestore && !p.playing) return;
      const prev = anchor, expected = prev ? currentPos() : 0;
      anchor = p;
      if (p.playing || prev?.playing) saveLastPos(!p.playing); // à la pause, tout de suite
      if (!p.playing || !isEpisode(current)) episodeLive = null;
      else if (episodeLive !== current.id) episodeStarts();
      // Épisode de podcast : sa position, gardée régulièrement et à la pause (pas après un saut : nouveau titre ou déplacement).
      if (isEpisode(current) && prev && Math.abs(p.position_ms - expected) < 5000) {
        episodeAt = { id: current.id, ms: p.position_ms, playing: p.playing, at: performance.now() };
        noteEpisode(current, p.position_ms, !p.playing);
      }
      if (!prev || prev.playing !== p.playing) setPlayIcon(p.playing);
      // Le saut lancé depuis le mini-lecteur est confirmé : on reprend l'affichage normal.
      if (remote && Math.abs(p.position_ms - remote.ms) < 1500) { remote = null; syncProgress(); return; }
      // Même état et même position (à 250 ms près) : l'animation en cours est déjà exacte.
      const same = prev && prev.playing === p.playing && prev.duration_ms === p.duration_ms && Math.abs(expected - p.position_ms) < 250;
      if (!same) syncProgress();
    };
    await Promise.all(subs);
    await invoke("subscribe_progress", { onProgress: ch });

    // Filet de sécurité : si la reconnexion automatique ne répond pas, on ne reste pas sur l'écran de chargement.
    setTimeout(() => { if (!$("splash").hidden) showLogin(() => tr("Le démarrage prend plus de temps que prévu. Vérifie ta connexion internet, puis reconnecte-toi.")); }, 25000);
    let copy = null;
    try {
      uiReopened = await invoke("ui_reopened");
      if (uiReopened || startPage === "last") { try { restoreNav = JSON.parse(localStorage.getItem("nav") ?? "null"); } catch { restoreNav = null; } }
      await Promise.all([invoke("set_language", { lang: LANG }), invoke("set_profile", { id: savedProfileId() })].map((x) => x.catch(() => {}))); // avant la première demande à Deezer
      // Lancement : la dernière copie (accueil, playlists) s'affiche tout de suite derrière l'animation, l'identifiant enregistré
      // est repris sans réseau, et la session s'ouvre pendant ce temps (chaque demande l'attend). Avant, l'écran de lancement
      // attendait Deezer (plus d'une seconde sur une connexion lente, jusqu'à l'échec sans réseau) et l'accueil se remplissait
      // ensuite. Fenêtre rouverte : la session est déjà là, rien à faire de plus.
      copy = uiReopened ? null : readStartupCopy();
      const known = (localStorage.getItem("account_ids") ?? "[]") !== "[]"; // un compte était ouvert (effacé à la déconnexion) : sa session perdue est expliquée
      if (copy && !(await invoke("arm_saved_login").catch(() => false))) copy = null;
      if (copy) {
        recoSections = copy.home;
        if (copy.playlists) { playlistsCache = copy.playlists; playlistsAt = 0; } // rafraîchies dès la première demande
        await coversReady;
        showApp(copy.info);
      }
      const info = await invoke("auto_login");
      await coversReady; // pochettes choisies ici : prêtes avant le premier affichage
      if (!info) { clearStartupCopy(); showLogin(() => known ? tr("Session expirée : reconnecte-toi.") : ""); }
      else if (!copy || info.user_id !== copy.user) showApp(info);
      else refreshSession(info); // déjà affichée sur sa copie
    }
    catch (e) {
      // Lancée sur sa copie mais Deezer injoignable : l'app reste ouverte dessus ; tout se recharge au retour du réseau.
      if (copy) return syncProgress();
      showLogin(() => friendly(e));
      // Le réseau est revenu pendant ce démarrage raté : la session enregistrée est rouverte maintenant.
      if (missedOnline) { missedOnline = false; window.dispatchEvent(new Event("online")); }
    }
    syncProgress();
  })();
}
