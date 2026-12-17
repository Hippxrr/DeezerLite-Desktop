"""Génère l'icône de l'application Deezer Lite (carré violet + logo blanc tools/logo.png, sinon « 10h ») dans src-tauri/icons/.
Usage : python tools/make_icon.py   (nécessite Pillow : pip install pillow)"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

S = 1024  # dessin en haute résolution, puis réduction (anti-crénelage)
OUT = Path(__file__).resolve().parent.parent / "src-tauri" / "icons"


def gradient(size):
    """Dégradé diagonal violet clair -> violet profond, avec un reflet en haut à gauche."""
    base = Image.new("RGB", (size, size))
    px = base.load()
    c0, c1 = (199, 125, 255), (109, 40, 217)
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * (size - 1))
            px[x, y] = tuple(round(a + (b - a) * t) for a, b in zip(c0, c1))
    glow = Image.new("L", (size, size), 0)
    g = ImageDraw.Draw(glow)
    g.ellipse([-size * 0.35, -size * 0.45, size * 0.75, size * 0.55], fill=70)
    glow = glow.filter(ImageFilter.GaussianBlur(size * 0.08))
    base.paste(Image.new("RGB", (size, size), (255, 255, 255)), (0, 0), glow)
    return base


FONTS = [
    "C:/Windows/Fonts/seguibl.ttf",   # Segoe UI Black
    "C:/Windows/Fonts/segoeuib.ttf",  # Segoe UI Bold
    "C:/Windows/Fonts/arialbd.ttf",
]


def load_font(px):
    from PIL import ImageFont
    for f in FONTS:
        try:
            return ImageFont.truetype(f, px)
        except OSError:
            continue
    return ImageFont.load_default()


LOGO = Path(__file__).resolve().parent / "logo.png"


def logo_mask(size):
    """Canal alpha de tools/logo.png (logo blanc sur fond transparent), centré et occupant ~60 % de la largeur."""
    logo = Image.open(LOGO).convert("RGBA")
    box = logo.split()[3].getbbox()
    logo = logo.crop(box)
    w = int(size * 0.60)
    h = round(logo.height * w / logo.width)
    a = logo.split()[3].resize((w, h), Image.LANCZOS)
    m = Image.new("L", (size, size), 0)
    m.paste(a, ((size - w) // 2, (size - h) // 2))
    return m


def text_mask(size):
    """« 10h » en très gros, centré (la taille de police est ajustée pour occuper ~80 % de la largeur)."""
    label = "10h"
    target = size * 0.80
    px = int(size * 0.5)
    font = load_font(px)
    for _ in range(12):  # ajustement itératif de la taille
        box = ImageDraw.Draw(Image.new("L", (8, 8))).textbbox((0, 0), label, font=font)
        width = box[2] - box[0]
        if abs(width - target) < size * 0.01:
            break
        px = max(8, int(px * target / max(1, width)))
        font = load_font(px)
    m = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(m)
    box = d.textbbox((0, 0), label, font=font)
    x = (size - (box[2] - box[0])) / 2 - box[0]
    y = (size - (box[3] - box[1])) / 2 - box[1]
    d.text((x, y), label, font=font, fill=255)
    return m


def build(size=S):
    img = gradient(size)
    # ombre douce du texte
    nm = logo_mask(size) if LOGO.exists() else text_mask(size)
    shadow = Image.new("RGBA", (size, size), (40, 8, 90, 0))
    sh_mask = nm.filter(ImageFilter.GaussianBlur(size * 0.018)).point(lambda v: int(v * 0.45))
    shadow.putalpha(sh_mask)
    shifted = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    shifted.paste(shadow, (0, int(size * 0.016)))
    img = Image.alpha_composite(img.convert("RGBA"), shifted)
    white = Image.new("RGBA", (size, size), (255, 255, 255, 255))
    white.putalpha(nm)
    img = Image.alpha_composite(img, white)
    # coins arrondis (squircle)
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * 0.225), fill=255)
    img.putalpha(mask)
    return img


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    big = build()
    def sized(n): return big.resize((n, n), Image.LANCZOS)
    sized(512).save(OUT / "icon.png")
    sized(32).save(OUT / "32x32.png")
    sized(128).save(OUT / "128x128.png")
    sized(256).save(OUT / "128x128@2x.png")
    big.save(OUT / "icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    print("icônes écrites dans", OUT)


if __name__ == "__main__":
    main()
