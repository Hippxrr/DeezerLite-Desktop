# souvlaki 0.8.3, corrigée pour Deezer Lite

Copie de souvlaki 0.8.3 (crates.io), modifiée seulement dans `src/platform/macos/mod.rs` (Now Playing du Mac). Les
modifications sont marquées « Deezer Lite » dans le code :

- `ns_string` : chaque chaîne créée est libérée avec le pool en cours. Avant, elle restait en mémoire pour toujours,
  soit 3 à 4 chaînes par titre et une par adresse de pochette.
- `mp_artwork` : l'image de la pochette est gardée par le bloc qui la fournit, puis rendue quand la pochette disparaît.
- `load_and_set_playback_artwork` : la pochette est rendue après avoir été transmise au Centre de contrôle, dans un
  pool de libération propre à la file GCD.

Sans ces corrections, chaque titre laissait en mémoire sa pochette (image et données) et quelques chaînes : des
dizaines à des centaines de Mo par jour d'écoute.

À retirer (avec la ligne du `[patch.crates-io]` du `Cargo.toml` racine) le jour où l'app passe à une version de
souvlaki qui corrige ces fuites.

Aussi : le déplacement dans le titre depuis le Centre de contrôle lit la propriété publique `positionTime` au lieu de la
variable interne `_positionTime` (un changement de nom chez Apple aurait fait fermer l'app d'un coup).
