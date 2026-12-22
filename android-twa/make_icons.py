"""Generate launcher + splash PNGs (white ghost on purple). Run: python make_icons.py
Output goes to app/src/main/res; safe to rerun."""
from pathlib import Path
from PIL import Image, ImageDraw

RES = Path(__file__).resolve().parent / "app" / "src" / "main" / "res"
PURPLE = (106, 61, 168, 255)
WHITE = (255, 255, 255, 255)
DARK = (46, 26, 82, 255)
BLUSH = (255, 160, 190, 255)
SS = 4  # supersampling for smooth edges


def ghost(size, scale=1.0, bg=None, round_bg=False):
    """Draw a ghost centred on a size x size canvas; scale<1 leaves a safe margin."""
    s = size * SS
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if bg is not None:
        if round_bg:
            d.ellipse([0, 0, s - 1, s - 1], fill=bg)
        else:
            d.rectangle([0, 0, s, s], fill=bg)
    # body box in a 0..1 unit square, then scaled and centred
    w = 0.56 * scale * s
    h = 0.64 * scale * s
    x0 = (s - w) / 2
    y0 = (s - h) / 2
    r = w / 2
    # head (half circle) + body + wavy bottom
    d.ellipse([x0, y0, x0 + w, y0 + w], fill=WHITE)
    body_top = y0 + r
    body_bot = y0 + h - w * 0.10
    d.rectangle([x0, body_top, x0 + w, body_bot], fill=WHITE)
    n = 3
    bw = w / n
    for i in range(n):
        d.ellipse([x0 + i * bw, body_bot - bw * 0.5, x0 + (i + 1) * bw, body_bot + bw * 0.5], fill=WHITE)
    # eyes, mouth, cheeks
    ey = y0 + r * 0.95
    er = w * 0.065
    for ex in (x0 + w * 0.34, x0 + w * 0.66):
        d.ellipse([ex - er, ey - er * 1.3, ex + er, ey + er * 1.3], fill=DARK)
    mr = w * 0.07
    d.ellipse([x0 + w / 2 - mr, ey + er * 2.2, x0 + w / 2 + mr, ey + er * 2.2 + mr * 1.6], fill=DARK)
    cr = w * 0.06
    for cx in (x0 + w * 0.2, x0 + w * 0.8):
        d.ellipse([cx - cr, ey + er * 1.6 - cr * 0.7, cx + cr, ey + er * 1.6 + cr * 0.7], fill=BLUSH)
    return img.resize((size, size), Image.LANCZOS)


def save(img, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, optimize=True)


def main():
    legacy = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
    adaptive = {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}
    for dens, px in legacy.items():
        save(ghost(px, 0.95, bg=PURPLE), RES / f"mipmap-{dens}" / "ic_launcher.png")
        save(ghost(px, 0.95, bg=PURPLE, round_bg=True), RES / f"mipmap-{dens}" / "ic_launcher_round.png")
    for dens, px in adaptive.items():
        # adaptive foreground: ghost kept inside the 66% safe zone
        save(ghost(px, 0.62), RES / f"mipmap-{dens}" / "ic_launcher_foreground.png")
    save(ghost(512, 0.8, bg=PURPLE), RES / "drawable-nodpi" / "splash.png")
    print("icons written to", RES)


if __name__ == "__main__":
    main()
