"""Génère l'icône de Deezer Lite partout (Windows, Mac, README) à partir de tools/icon.png : l'icône noire à
cœur violet de l'iPhone, telle quelle. Avant, un carré violet dessiné ici.
Usage : python tools/make_icon.py   (nécessite Pillow : pip install pillow)"""
from pathlib import Path
from PIL import Image, ImageDraw

TOOLS = Path(__file__).resolve().parent
ROOT = TOOLS.parent
OUT = ROOT / "src-tauri" / "icons"


def main():
    big = Image.open(TOOLS / "icon.png").convert("RGBA")
    # Coins arrondis : iOS les fait lui-même, pas Windows ni un Mac. Dessinés quatre fois plus grands, puis réduits (anti-crénelage).
    n = big.width * 4
    mask = Image.new("L", (n, n), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, n - 1, n - 1], radius=int(n * 0.225), fill=255)
    big.putalpha(mask.resize(big.size, Image.LANCZOS))

    for path, size in ((OUT / "icon.png", 512), (OUT / "32x32.png", 32), (OUT / "128x128.png", 128), (OUT / "128x128@2x.png", 256),
                       (ROOT / "docs" / "logo.png", 512)):
        big.resize((size, size), Image.LANCZOS).save(path)
    big.save(OUT / "icon.ico", sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)])
    big.save(OUT / "icon.icns")
    print("icônes écrites dans", OUT)


if __name__ == "__main__":
    main()
