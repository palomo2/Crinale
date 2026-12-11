# Processa le sprite grezze (fondo magenta) in PNG puliti e ridimensionati.
# Uso: python tools/process_assets.py  (da qualsiasi cartella: percorsi ancorati a __file__)
# - ridimensiona con LANCZOS
# - rimuove il fondo magenta con flood-fill dai bordi + rimozione buchi chiusi
#   (componenti isolate di colore "fondo puro"); le strisce rosa dell'art restano
# - per dirt_tile: misura la cucitura e, se troppo evidente, crossfade di wrap
import os
import numpy as np
from PIL import Image
from scipy import ndimage

TOOLS = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(TOOLS)   # root del repo
RAW = os.path.join(TOOLS, 'assets_raw')   # sorgenti magenta (versionate di proposito)
OUT = os.path.join(ROOT, 'app', 'assets')
TARGET = {
    'car_body': 1024,
    'car_wheel': 512,
    'driver': 512,
    'dirt_tile': 512,
}
# Fase 2 natura: keying "soft" con unmix (bordi morbidi di nuvole/colline).
# Le colline sono panorama: dopo il key si ritaglia il transparent in alto;
# la ripetizione in gioco è a specchio (mirror tiling in terrain.js), quindi
# qui NON si cuce il bordo: il crossfade crea una cucitura verticale visibile.
SOFT_TARGET = {
    'tree_a': 512,
    'tree_b': 512,
    'cloud_a': 512,
    'cloud_b': 512,
    'hills_far': 1024,
    'hills_near': 1024,
    'bush_a': 512,
    'bush_b': 512,
    'flower_a': 512,
    'flower_b': 512,
    'rock_a': 512,
    'rock_b': 512,
}
BG_TOL = 90        # distanza max dal colore fondo per considerarlo "fondo"
HOLE_TOL = 40      # le buchi chiusi hanno colore medio molto vicino al fondo
ALL_ENCLOSED = {'car_wheel'}  # razze ruote: via ogni buco chiuso, anche se rosa
SOFT_LO = 60       # sotto questa distanza dal fondo: alpha 0
SOFT_HI = 170      # sopra: alpha 1 (tra le due: rampa + unmix del colore)


def bg_color(a):
    h, w = a.shape[:2]
    pts = np.concatenate([a[2:6, 2:6].reshape(-1, 4), a[2:6, w - 6:w - 2].reshape(-1, 4),
                          a[h - 6:h - 2, 2:6].reshape(-1, 4), a[h - 6:h - 2, w - 6:w - 2].reshape(-1, 4)])
    return np.median(pts, axis=0)


def key_magenta(a, name):
    all_enclosed = name in ALL_ENCLOSED
    bg = bg_color(a)[:3].astype(float)
    rgb = a[:, :, :3].astype(float)
    dist = np.sqrt(((rgb - bg) ** 2).sum(axis=2))
    mask = dist < BG_TOL
    lab, n = ndimage.label(mask)
    border_ids = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])))
    border_ids.discard(0)
    removed = np.zeros(lab.shape, bool)
    for i in range(1, n + 1):
        comp = lab == i
        if i in border_ids:
            removed |= comp
            continue
        # buco chiuso: colore medio quasi identico al fondo => era fondo intrappolato
        mean = rgb[comp].mean(axis=0)
        if all_enclosed or np.sqrt(((mean - bg) ** 2).sum()) < HOLE_TOL:
            removed |= comp
    a[removed, 3] = 0
    return a


def fix_seam(a, band=64):
    h, w = a.shape[:2]
    f = a[:, :, :3].astype(float)
    seam = np.abs(f[:, 0] - f[:, -1]).mean()
    neigh = np.abs(np.diff(f, axis=1)).mean()
    if seam < neigh * 1.8:
        return a, seam, neigh
    out = a.copy()
    for i in range(band):
        t = (i + 1) / band  # arriva a 1 sull'ultima colonna: out[w-1] == out[0]
        src = (i - band + 1) % w  # colonna del bordo sinistro: out[w-1] coincide con out[0]
        out[:, w - band + i] = (a[:, w - band + i].astype(float) * (1 - t) +
                                a[:, src].astype(float) * t).astype(np.uint8)
    f2 = out[:, :, :3].astype(float)
    return out, seam, np.abs(f2[:, 0] - f2[:, -1]).mean()


def key_soft(a, lo=SOFT_LO, hi=SOFT_HI):
    """Keying a distanza douce con unmix: alpha graduale sul fondo magenta e
    recupero del colore foreground togliendo il contributo del fondo ai pixel
    semi-trasparenti (niente franche rosa su nuvole e gradienti di nebbia).
    Il fondo è campionato dai bordi SUPERIORI: sulle colline il fondo magenta
    sta solo in alto, le montagne toccano il bordo inferiore."""
    h, w = a.shape[:2]
    top = np.concatenate([a[2:6, 2:6], a[2:6, w - 6:w - 2]])[:, :, :3].reshape(-1, 3)
    bg = np.median(top, axis=0).astype(float)
    rgb = a[:, :, :3].astype(float)
    d = np.sqrt(((rgb - bg) ** 2).sum(axis=2))
    alpha = np.clip((d - lo) / (hi - lo), 0, 1)
    af = alpha[:, :, None]
    fg = (rgb - bg * (1 - af)) / np.maximum(af, 1e-3)
    out = a.copy()
    out[:, :, :3] = np.where(af > 0.02, np.clip(fg, 0, 255), rgb).astype(np.uint8)
    out[:, :, 3] = (alpha * 255).astype(np.uint8)
    return out


def crop_bbox(a, thr=10, margin=2):
    """Ritaglia ai margini trasparenti: così il fondo del tronco coincide col
    bordo inferiore del sprite e gli alberi possono essere ancorati alla base
    (senza il crop il fogliame galleggia sopra il suolo)."""
    al = a[:, :, 3]
    ys, xs = np.where(al > thr)
    if len(ys) == 0:
        return a
    h, w = al.shape
    y0 = max(0, ys.min() - margin)
    y1 = min(h, ys.max() + margin + 1)
    x0 = max(0, xs.min() - margin)
    x1 = min(w, xs.max() + margin + 1)
    return a[y0:y1, x0:x1]


def crop_top(a, margin=6):
    """Ritaglia le righe di alpha completamente vuoto in cima (colline)."""
    rows = np.where(a[:, :, 3].max(axis=1) > 0)[0]
    if len(rows) == 0:
        return a
    y0 = max(0, rows[0] - margin)
    return a[y0:]





def main():
    for name, size in SOFT_TARGET.items():
        src = os.path.join(RAW, name + '.png')
        if not os.path.exists(src):
            print(f'{name}: MANCANTE')
            continue
        im = Image.open(src).convert('RGBA')
        im = im.resize((size, size), Image.LANCZOS)
        a = key_soft(np.array(im))
        if name.startswith(('tree_', 'bush_', 'flower_', 'rock_')):
            a = crop_bbox(a)   # base a contatto col suolo: bordo inferiore dello sprite
        if name.startswith('hills'):
            a = crop_top(a)
        Image.fromarray(a).save(os.path.join(OUT, name + '.png'), optimize=True)
        alpha = a[:, :, 3]
        print(f'{name}: {a.shape[1]}x{a.shape[0]}, semi-trasparenti '
              f'{((alpha > 0) & (alpha < 255)).mean() * 100:.1f}%, vuoti {(alpha == 0).mean() * 100:.1f}%')

    for name, size in TARGET.items():
        src = os.path.join(RAW, name + '.png')
        if not os.path.exists(src):
            print(f'{name}: MANCANTE')
            continue
        im = Image.open(src).convert('RGBA')
        im = im.resize((size, size), Image.LANCZOS)
        a = np.array(im)
        if name != 'dirt_tile':
            a = key_magenta(a, name)
            alpha = a[:, :, 3]
            print(f'{name}: {size}px, pixel rimossi {(alpha == 0).mean() * 100:.1f}%')
        else:
            a, seam, after = fix_seam(a)
            print(f'{name}: seam {seam:.1f} -> {after:.1f} (vicini {np.abs(np.diff(a[:, :, :3].astype(float), axis=1)).mean():.1f})')
        Image.fromarray(a).save(os.path.join(OUT, name + '.png'), optimize=True)


if __name__ == '__main__':
    main()