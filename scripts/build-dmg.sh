#!/usr/bin/env bash
# Construit le .dmg sur un Mac, en une commande, pour la puce de ce Mac. « --universal » : Intel et puce Apple, comme sur
# GitHub (environ deux fois plus long). La version vient de Cargo.toml.
# Usage, depuis n'importe où : bash scripts/build-dmg.sh [--universal]
set -euo pipefail
cd "$(dirname "$0")/.."

fail() { echo "❌ $1" >&2; exit 1; }

# --- Outils nécessaires
xcode-select -p >/dev/null 2>&1 || fail "Outils d'Apple introuvables : « xcode-select --install »."
command -v cargo >/dev/null || fail "Rust introuvable : installe-le (rustup), puis rouvre le Terminal."
cargo tauri --version >/dev/null 2>&1 || fail "tauri-cli introuvable : « cargo install tauri-cli --version \"^2\" --locked »."

VERSION=$(sed -nE 's/^version = "([0-9.]+)".*/\1/p' Cargo.toml | head -1)
[ -n "$VERSION" ] || fail "Version introuvable dans Cargo.toml."

case "${1:-}" in
  "") TARGET=$(rustc -vV | sed -n 's/^host: //p') ;;
  --universal)
    TARGET=universal-apple-darwin
    rustup target add aarch64-apple-darwin x86_64-apple-darwin ;;
  *) fail "Option inconnue : $1" ;;
esac

echo "▶ Deezer Lite $VERSION · $TARGET"
BUNDLE="target/$TARGET/release/bundle/dmg"
rm -rf "$BUNDLE" # sinon, un .dmg d'une version d'avant pourrait être pris pour le nouveau
(cd src-tauri && cargo tauri build --target "$TARGET")

mkdir -p dist
cp "$BUNDLE"/*.dmg "dist/DeezerLite-$VERSION.dmg"
echo "✅ dist/DeezerLite-$VERSION.dmg"
