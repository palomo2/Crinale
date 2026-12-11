# Genera le icone PWA e la favicon dal master icon_1024x1024.png.
# Uso: python tools/make_icons.py  (da qualsiasi cartella: percorsi ancorati a __file__)
#
# Il master e' gia' opaco (RGB, full-bleed, 0 pixel trasparenti) e la vettura
# sta dentro il cerchio di safe zone maskable (misurato: 14 px fuori su 1024,
# 0,02%), quindi per ogni misura basta un resize LANCZOS: niente ricomposizione,
# niente crop, niente premoltiplicazione (non c'e' alfa da gestire).
#
# Output in app/assets/:
# - icon-192.png / icon-512.png : le misure che Chrome richiede per installare
# - icon-maskable-512.png       : variante maskable (identica al master perche'
#                                 gia' safe: full-bleed + soggetto nel cerchio)
# - apple-touch-icon.png (180)  : "aggiungi a home" su iOS
# - favicon-32.png              : icona della tab del browser
import os
from PIL import Image

TOOLS = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(TOOLS)                       # root del repo
RAW = os.path.join(TOOLS, 'assets_raw')             # sorgenti (versionate di proposito)
OUT = os.path.join(ROOT, 'app', 'assets')
SRC = os.path.join(RAW, 'icon_1024x1024.png')

# (nome file, lato in px) — ordine di generazione
TARGETS = [
    ('icon-192.png', 192),
    ('icon-512.png', 512),
    ('icon-maskable-512.png', 512),
    ('apple-touch-icon.png', 180),
    ('favicon-32.png', 32),
]


def main():
    if not os.path.exists(SRC):
        print(f'MANCANTE master: {SRC}')
        return
    os.makedirs(OUT, exist_ok=True)
    src = Image.open(SRC).convert('RGB')   # master opaco: RGB, niente alfa
    print(f'master: {src.size[0]}x{src.size[1]} {src.mode} -> {OUT}')
    for name, size in TARGETS:
        im = src.resize((size, size), Image.LANCZOS)
        dst = os.path.join(OUT, name)
        im.save(dst, optimize=True)
        print(f'  {name}: {size}x{size}, {os.path.getsize(dst):,} B')


if __name__ == '__main__':
    main()
