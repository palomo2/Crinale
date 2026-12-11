"""Genera i pedali touch (gas/freno) in app/assets/.

Stile cartoon del gioco: contorno scuro spesso, piastra di ancoraggio
colorata con bulloni, pad in gomma con nervature ed etichetta col font di
UI. Master 320x420 con trasparente: basta per il display ~120x158 CSS px
anche su schermi DPR 2. Lo stato "premuto" e' un transform CSS, non un
secondo PNG.

Uso: python tools/make_pedals.py   (percorsi ancorati a __file__)
"""
import os
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "app" / "assets"
SCRATCH = Path(os.environ.get("TEMP", ".")) / "opencode"

W, H = 320, 420
OUTLINE = (43, 33, 23, 255)
STEEL = (158, 150, 138, 255)
RUBBER = (56, 50, 42, 255)
RIB = (100, 90, 76, 255)
LABEL = (255, 237, 204, 255)
BOLT = (255, 249, 236, 255)

VARIANTS = {
    "pedal_gas": {"plate": (126, 217, 87, 255), "text": "GAS"},
    "pedal_brake": {"plate": (232, 86, 33, 255), "text": "FRENO"},
}

FONT_CANDIDATES = [
    Path("C:/Windows/Fonts/trebucbd.ttf"),  # Trebuchet MS Bold: il font di UI
    Path("C:/Windows/Fonts/arialbd.ttf"),
]


def load_font(size):
    for p in FONT_CANDIDATES:
        if p.exists():
            return ImageFont.truetype(str(p), size)
    return ImageFont.load_default(size)


def label_font(d, text, max_width):
    size = 62
    while size > 20:
        f = load_font(size)
        if d.textlength(text, font=f) <= max_width:
            return f
        size -= 2
    return load_font(size)


def draw_pedal(plate, text):
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # collo e tacco in acciaio: spuntano rispettivamente sopra e sotto il pad
    d.rounded_rectangle([134, 60, 186, 150], radius=12, fill=STEEL, outline=OUTLINE, width=8)
    d.rounded_rectangle([112, 380, 208, 412], radius=10, fill=STEEL, outline=OUTLINE, width=7)
    # piastra di ancoraggio colorata con i due bulloni
    d.rounded_rectangle([36, 14, 284, 94], radius=22, fill=plate, outline=OUTLINE, width=8)
    for bx in (74, 246):
        d.ellipse([bx - 11, 43, bx + 11, 65], fill=BOLT, outline=OUTLINE, width=5)
    # pad in gomma con nervature orizzontali
    d.rounded_rectangle([26, 126, 294, 396], radius=30, fill=RUBBER, outline=OUTLINE, width=9)
    for y in (158, 204, 322, 368):
        d.rounded_rectangle([54, y, 266, y + 12], radius=6, fill=RIB)
    # etichetta al centro, contorno scuro come il resto della UI
    f = label_font(d, text, 200)
    d.text((160, 263), text, font=f, fill=LABEL, stroke_width=6, stroke_fill=OUTLINE, anchor="mm")
    return img


def main():
    ASSETS.mkdir(parents=True, exist_ok=True)
    SCRATCH.mkdir(parents=True, exist_ok=True)
    made = {}
    for name, v in VARIANTS.items():
        img = draw_pedal(v["plate"], v["text"])
        path = ASSETS / f"{name}.png"
        img.save(path)
        made[name] = (path, img)
        print(f"  {path.relative_to(ROOT)}  {img.size[0]}x{img.size[1]}  {path.stat().st_size} B")
    # anteprima su cielo+terra, come nel gioco, per il controllo visivo
    prev = Image.new("RGBA", (700, 460), (0, 0, 0, 0))
    d = ImageDraw.Draw(prev)
    d.rectangle([0, 0, 700, 320], fill=(135, 206, 235, 255))
    d.rectangle([0, 320, 700, 460], fill=(122, 92, 62, 255))
    for i, (name, (_, img)) in enumerate(made.items()):
        prev.alpha_composite(img.resize((240, 315), Image.LANCZOS), (50 + i * 330, 60))
    ppath = SCRATCH / "pedals_preview.png"
    prev.convert("RGB").save(ppath)
    print(f"  anteprima: {ppath}")


if __name__ == "__main__":
    main()