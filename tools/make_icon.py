"""Dessine le logo de Deezer Lite (un D fait de sillons qui filent) et génère toutes les icônes : Windows, Mac, zone de
notification, README et choix des Réglages. Avant, un cœur, recopié de l'icône de l'iPhone.
Usage : python tools/make_icon.py [dépôt de l'iPhone]   (nécessite Pillow : pip install pillow)
Avec le dépôt de l'iPhone, ses images sont refaites aussi."""
import sys
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src-tauri" / "icons"
VIOLET, WHITE, BLACK = (148, 74, 240), (255, 255, 255), (0, 0, 0)
# Choix des Réglages : fond, logo. « black-violet » est l'icône par défaut (celle de l'exe).
CHOICES = {"black-violet": (BLACK, VIOLET), "violet": (VIOLET, WHITE), "white": (WHITE, VIOLET), "black-white": (BLACK, WHITE)}
# Le logo, dans un carré de 100 : arcs (début en haut, début en bas, rayon au milieu du trait), barre du milieu, épaisseur.
FULL = (((34, 22, 34), (12, 34, 17)), 24, 8.5)
# 24 px et moins : un arc et la barre, en trait épais. Avec les deux arcs, les traits se touchaient et faisaient une tache.
SMALL = (((34, 22, 30),), 12, 16)
AXIS = 48  # centre des arcs


def logo(size, color, width, small=False):
    """Le logo seul, sur fond transparent, large de `width` pixels et centré. Dessiné 8 fois plus grand, puis réduit."""
    arcs, bar, stroke = SMALL if small else FULL
    left, right = min([bar] + [x for a in arcs for x in a[:2]]), AXIS + arcs[0][2] + stroke / 2
    k = 8 * width / (right - left)
    n = size * 8
    px, py = (lambda x: n / 2 + (x - (left + right) / 2) * k), (lambda y: n / 2 + (y - 50) * k)
    mask = Image.new("L", (n, n), 0)
    d = ImageDraw.Draw(mask)
    for top, bottom, r in arcs:
        for radius, fill in ((r + stroke / 2, 255), (r - stroke / 2, 0)):
            d.ellipse([px(AXIS - radius), py(50 - radius), px(AXIS + radius), py(50 + radius)], fill=fill)
        d.rectangle([0, py(50 - r - stroke / 2), px(AXIS), py(50 + r + stroke / 2)], fill=0)  # moitié droite seulement
        for start, y in ((top, 50 - r), (bottom, 50 + r)):
            d.rectangle([px(start), py(y - stroke / 2), px(AXIS) + 1, py(y + stroke / 2)], fill=255)
    d.rectangle([px(bar), py(50 - stroke / 2), px(AXIS), py(50 + stroke / 2)], fill=255)
    d.ellipse([px(AXIS - stroke / 2), py(50 - stroke / 2), px(AXIS + stroke / 2), py(50 + stroke / 2)], fill=255)
    out = Image.new("RGBA", (size, size), color + (0,))
    out.putalpha(mask.resize((size, size), Image.BOX))
    return out


def icon(size, choice, rounded=True):
    """L'icône complète. Coins arrondis : iOS les fait lui-même, pas Windows ni un Mac."""
    back, front = CHOICES[choice]
    small = size <= 24
    out = Image.new("RGBA", (size, size), back + (255,))
    out.alpha_composite(logo(size, front, size * (0.68 if small else 0.62 if size <= 48 else 0.52), small))
    if rounded:
        mask = Image.new("L", (size * 8, size * 8), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, size * 8 - 1, size * 8 - 1], radius=int(size * 8 * 0.225), fill=255)
        out.putalpha(mask.resize((size, size), Image.BOX))
    return out


def ico(path, choice):
    sizes = [256, 128, 64, 48, 40, 32, 24, 20, 16]
    first, *others = [icon(s, choice) for s in sizes]
    first.save(path, sizes=[(s, s) for s in sizes], append_images=others)


def iphone(repo):
    assets = repo / "ios" / "DeezerLite" / "Assets.xcassets"
    # « BlackViolet » : la même que celle par défaut, gardée pour ceux qui l'avaient choisie avant (sans aperçu dans les Réglages).
    for name, choice in (("", "black-violet"), ("Violet", "violet"), ("White", "white"), ("BlackViolet", "black-violet"), ("BlackWhite", "black-white")):
        app = "AppIcon" + (f"-{name}" if name else "")
        for path, size in ((assets / f"{app}.appiconset" / f"{app}.png", 1024),
                           (assets / f"IconPreview{name}.imageset" / f"IconPreview{name}.png", 180)):
            if path.parent.exists():
                icon(size, choice, rounded=False).convert("RGB").save(path, optimize=True)  # sans transparence, demandé par iOS
    # Écran d'ouverture : 120 points, mêmes mesures que `LaunchLines` (RootView.swift), qui le redessine par-dessous.
    for k in (2, 3):
        logo(120 * k, VIOLET, 120 * k * 0.7425).save(assets / "LaunchLogo.imageset" / f"LaunchLogo@{k}x.png", optimize=True)
    icon(512, "black-violet").save(repo / "docs" / "app-icon.png", optimize=True)


def main():
    default = "black-violet"
    for path, size in ((OUT / "icon.png", 512), (OUT / "32x32.png", 32), (OUT / "128x128.png", 128), (OUT / "128x128@2x.png", 256),
                       (ROOT / "docs" / "app-icon.png", 512)):
        icon(size, default).save(path, optimize=True)
    icon(1024, default).save(OUT / "icon.icns")
    ico(OUT / "icon.ico", default)
    for choice in CHOICES:
        ico(OUT / f"app-{choice}.ico", choice)
        icon(96, choice).save(ROOT / "ui" / f"icon-{choice}.png", optimize=True)
    # Zone de notification : le logo seul, sans fond, lisible sur une barre claire comme sombre.
    for size in (16, 20, 24, 32, 40, 48, 64):
        logo(size, VIOLET, size * 0.94, size <= 24).save(OUT / f"tray-{size}.png", optimize=True)
    logo(128, VIOLET, 120).save(OUT / "tray.png", optimize=True)
    if len(sys.argv) > 1:
        iphone(Path(sys.argv[1]))
    print("icônes écrites")


if __name__ == "__main__":
    main()
