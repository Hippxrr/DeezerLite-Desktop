# cpal 0.15.3, corrigée pour Deezer Lite

Copie de cpal 0.15.3 (crates.io) avec un seul changement, dans `src/host/coreaudio/macos/mod.rs`
(`add_disconnect_listener`) : l'écouteur de déconnexion garde une référence faible vers le flux au lieu d'une copie.
Avec la copie, le flux et son écouteur se gardaient l'un l'autre : à chaque changement de sortie audio sur Mac
(casque, AirPods, réveil), une sortie audio (environ 200 Ko) n'était jamais libérée.

À retirer (avec le `[patch.crates-io]` du `Cargo.toml` racine) le jour où l'app passe à une version de cpal qui
corrige ce point.

Deuxième changement, au même endroit : si le flux est lâché pendant que l'écouteur de déconnexion s'exécute, la
dernière référence au flux n'est plus libérée dans l'écouteur lui-même (il se serait libéré pendant son propre appel),
mais sur un autre fil, une fois l'appel terminé.
