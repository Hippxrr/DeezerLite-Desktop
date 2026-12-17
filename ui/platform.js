// Classe « mac » posée avant le premier affichage : les différences entre Windows et Mac (style.css, main.js, cover.js)
// s'appuient dessus. Fichier à part : la règle de sécurité de l'app interdit le code écrit dans la page.
if (/Mac/.test(navigator.userAgent)) document.documentElement.classList.add("mac");
