# Misura la geometria delle sprite pulite: bbox, aperture passaruota, buchi chiusi (cockpit).
# Uso: python tools/measure_sprite.py   (da qualsiasi cartella)
import os
import numpy as np
from PIL import Image
from scipy import ndimage

ASSETS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                      'app', 'assets')


def analyze(name):
    a = np.array(Image.open(os.path.join(ASSETS, name + '.png')).convert('RGBA'))
    h, w = a.shape[:2]
    al = a[:, :, 3] > 40
    ys, xs = np.where(al)
    print(f'== {name} {w}x{h} bbox x[{xs.min()},{xs.max()}] y[{ys.min()},{ys.max()}]')
    # buchi chiusi (trasparenti non collegati al bordo): cockpit ecc.
    tr = ~al
    lab, n = ndimage.label(tr)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])))
    border.discard(0)
    for i in range(1, n + 1):
        if i in border:
            continue
        yy, xx = np.where(lab == i)
        if len(xx) < 200:
            continue
        print(f'   buco chiuso: x[{xx.min()},{xx.max()}] y[{yy.min()},{yy.max()}] area {len(xx)}')
    # run trasparenti (aperture aperte in basso) su alcune righe
    for y in range(int(h * 0.45), h - 1, max(1, h // 16)):
        row = tr[y]
        runs = []
        x = 0
        while x < w:
            if row[x]:
                x0 = x
                while x < w and row[x]:
                    x += 1
                if x - x0 > 8 and x0 > 0 and x < w:
                    runs.append((x0, x - 1))
            else:
                x += 1
        if runs:
            print(f'   y={y}: aperture {runs}')


for nm in ['car_body', 'car_wheel', 'driver']:
    analyze(nm)