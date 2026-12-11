# Prepara i sprite della nuova moto "a slice": keying magenta + despill,
# auto-dettaglio di ruote/centri, e anteprima debug delle geometrie di taglio
# (cerchi ruote, capsule forcella/forcellone) per rifinire le costanti.
# Uso: python tools/slice_bike.py   (da qualsiasi cartella: percorsi ancorati a __file__)
import math
import os
import sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

TOOLS = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(TOOLS)   # root del repo
sys.path.insert(0, TOOLS)
from process_assets import key_magenta  # noqa: E402  (flood-fill + buchi)

RAW = os.path.join(TOOLS, 'assets_raw')   # sorgenti magenta (versionate di proposito)
OUT = os.path.join(ROOT, 'app', 'assets')
PREV = os.path.join(TOOLS, 'preview')

# Geometria di taglio (verificata su tools/preview/bike_debug.png).
# Larghezze delle capsule: misurate con probe perpendicolare + margine per
# outline e ombra d'arte; troppo strette lasciano filamenti sul corpo.
FORK_RING = (725, 562)   # transizione bianco->argento: inizio tubo inferiore
FORK_TOP = (652, 432)    # radice tubo superiore (sterzo) nel corpo
FORK_W = 62
PIVOT = (398, 686)       # perno forcellone sul telaio/motore
ARM_W = 52


def drop_enclosed(a):
    """Rimuove TUTTE le componenti 'fondo' chiuse (non collegati al bordo):
    razze, fessure telaio/parafango, fette sottili tra pneumaco e forcella.
    Senza questo i residui magenta intrappolati vengono copiati in giro dalla
    pulizia a rotazione e lascia franche rosa sui cerchi."""
    from process_assets import bg_color
    rgb = a[:, :, :3].astype(float)
    bg = bg_color(a)[:3]
    dist = np.sqrt(((rgb - bg) ** 2).sum(axis=2))
    mask = (dist < 90) & (a[:, :, 3] > 0)
    lab, n = ndimage.label(mask)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])))
    border.discard(0)
    rm = np.isin(lab, [i for i in range(1, n + 1) if i not in border])
    a[rm, 3] = 0
    return a, int(rm.sum())


def despill(a, radius=2):
    """Sostituisce i pixel di bordo tinti di magenta col colore del vicino
    opaco non-magenta piu' vicino (niente frange rosa sul ritaglio)."""
    alpha = a[:, :, 3]
    tr = alpha == 0
    rgb = a[:, :, :3].astype(float)
    # soglia 25: prende anche i blend scuri outline+magenta (b-g ~34); le razze
    # maroone dell'art hanno b-g ~15 e non scattano mai
    mag = (rgb[:, :, 0] > rgb[:, :, 1] + 25) & (rgb[:, :, 2] > rgb[:, :, 1] + 25)
    src = (~tr) & ~mag
    if not src.any():
        return a, 0
    iy, ix = ndimage.distance_transform_edt(~src, return_distances=False,
                                            return_indices=True)
    near = ndimage.binary_dilation(tr, iterations=radius) & ~tr
    edge = near & mag
    a[edge, 0] = a[iy[edge], ix[edge], 0]
    a[edge, 1] = a[iy[edge], ix[edge], 1]
    a[edge, 2] = a[iy[edge], ix[edge], 2]
    return a, int(edge.sum())


def find_wheels(a):
    """Centro ruota = baricentro dei 'buchi' delle razze (componenti fondo
    chiuse); raggio = marcia dal centro verso l'esterno fino al primo pixel
    non-fondo con run continuo (il pneumaco), mediano sugli angoli validi."""
    rgb = a[:, :, :3].astype(float)
    from process_assets import bg_color
    bg = bg_color(a)[:3]
    dist = np.sqrt(((rgb - bg) ** 2).sum(axis=2))
    lab, n = ndimage.label(dist < 90)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])))
    border.discard(0)
    enclosed = np.isin(lab, [i for i in range(1, n + 1) if i not in border])
    lab2, n2 = ndimage.label(enclosed)
    sizes = ndimage.sum(enclosed, lab2, range(1, n2 + 1))
    cents = ndimage.center_of_mass(enclosed, lab2, range(1, n2 + 1))
    big = [(s, c) for s, c in zip(sizes, cents) if s > 150]
    groups = ([], [])
    for s, c in big:                        # cluster per meta' del foglio
        groups[0 if c[1] < a.shape[1] / 2 else 1].append((s, c))
    wheels = []
    for half in groups:
        if not half:
            continue
        # baricentro pesato sulla dimensione dei component del gruppo
        tot = sum(s for s, _ in half)
        cy = sum(s * c[0] for s, c in half) / tot
        cx = sum(s * c[1] for s, c in half) / tot
        wheels.append((cx, cy))
    return [refine_wheel(a, dist, cx, cy, 130) for cx, cy in wheels]


def refine_wheel(a, dist, cx, cy, R):
    """Circle fit robusto sulla sagoma esterna dello pneumatico.

    Per 360 angoli si marca dal esterno (1.6R) verso l'interno fino al primo
    pixel opaco: sugli angoli "puliti" e' il picchetto dello pneumatico, sugli
    altri forcellone/motore/parafango forcella (outlier). I raggi discostati
    dal mediano (>12px) vengono scartati e il cerchio (fit Kasa) rifittato;
    tre iterazioni. Il baricentro di un'annula di pixel scuri (versione
    precedente) era distorto dalla massa scura del motore sul posteriore."""
    H, W = a.shape[:2]
    for _ in range(3):
        rs, pts = [], []
        for k in range(360):
            th = k / 360 * 2 * np.pi
            dx, dy = np.cos(th), np.sin(th)
            ro = None
            for r in np.arange(1.6 * R, 0.4 * R, -1.0):
                x = int(round(cx + dx * r))
                y = int(round(cy + dy * r))
                if 0 <= x < W and 0 <= y < H and dist[y, x] >= 90:
                    ro = float(r)
                    break
            if ro is not None:
                rs.append(ro)
                pts.append((cx + dx * ro, cy + dy * ro))
        if len(rs) < 60:
            break
        rs = np.array(rs)
        keep = np.abs(rs - np.median(rs)) < 8
        P = np.array([p for p, kp in zip(pts, keep) if kp])
        if len(P) < 60:
            break
        A = np.c_[2 * P[:, 0], 2 * P[:, 1], np.ones(len(P))]
        b = (P ** 2).sum(1)
        sol, *_ = np.linalg.lstsq(A, b, rcond=None)
        cx, cy = float(sol[0]), float(sol[1])
        R = float(np.sqrt(max(sol[2] + cx * cx + cy * cy, 1.0)))
    return (cx, cy, R)





def capsule_mask(shape, p0, p1, w):
    """Maschera a capsule (segmento + larghezza) per i cut."""
    ys, xs = np.mgrid[0:shape[0], 0:shape[1]].astype(float)
    ax, ay = p0
    bx, by = p1
    vx, vy = bx - ax, by - ay
    L2 = vx * vx + vy * vy or 1.0
    t = np.clip(((xs - ax) * vx + (ys - ay) * vy) / L2, 0, 1)
    dx = xs - (ax + t * vx)
    dy = ys - (ay + t * vy)
    return (dx * dx + dy * dy) <= (w / 2.0) ** 2





def composite(im, bgc=(32, 36, 42)):
    out = Image.new('RGBA', im.size, bgc + (255,))
    out.alpha_composite(im)
    return out.convert('RGB')


def main():
    os.makedirs(PREV, exist_ok=True)
    im = Image.open(os.path.join(RAW, 'bike_body.png')).convert('RGBA')
    print('bike_body raw:', im.size)
    rawa = np.array(im)
    a = np.array(im)
    a = key_magenta(a, 'bike_body')
    a, ne = drop_enclosed(a)
    a, nd = despill(a)
    print('bike_body: enclosed rimossi', ne, '| despill', nd, 'px')
    # k = arte keyed e dis-frangiata ma PRIMA della pulizia a rotazione: da
    # qui si tagliano i pezzi rigidi (forcella inferiore, forcellone, corpo),
    # che devono portare la banda originale sopra le ruote
    k = a.copy()
    wheels = find_wheels(a)
    for w in wheels:
        print('wheel: center=(%.0f,%.0f) R=%.0f' % w)

    fw, rw = (wheels[1], wheels[0]) if wheels[0][0] < wheels[1][0] else (wheels[0], wheels[1])
    fore = capsule_mask(a.shape, FORK_RING, (fw[0], fw[1]), FORK_W)
    arm = capsule_mask(a.shape, PIVOT, (rw[0], rw[1]), ARM_W)

    # --- ruote da sprite SLEGATO (tools/assets_raw/wheel.png): stesso fondo magenta,
    # ruota perfetta senza forcellone/parafango addosso. Via la pulizia
    # rotazionale (faceva swirl/schegge sul mozzo): lo sprite va in scala
    # sull'avvallamento del battistrada e centrato sui centri configurati
    # => eccentricita' di rotazione zero per costruzione.
    wraw = np.array(Image.open(os.path.join(RAW, 'wheel.png')).convert('RGBA'))
    wraw = key_magenta(wraw, 'wheel')
    wraw, _ = drop_enclosed(wraw)
    wraw, _ = despill(wraw)
    # Centro e raggi misurati DIRETTAMENTE sulla sagoma: find_wheels e' tarato
    # sul composito della moto (cerchi sovrapposti a parafango/forcellone) e
    # sullo sprite slegato restituisce centri/raggi sbagliati.
    wop = wraw[:, :, 3] > 0
    wys, wxs = np.nonzero(wop)
    wx, wy = float(wxs.mean()), float(wys.mean())
    # raggio sagoma per angolo (max raggio opaco per bin angolare): la mediana
    # e' lo stesso riferimento del R dell'arte (find_wheels), p5 avvallamento
    # tra i pioli, p95 punta dei pioli.
    wd = np.hypot(wxs - wx, wys - wy)
    bins = (((np.arctan2(wys - wy, wxs - wx) + math.pi) / (2 * math.pi)) * 720).astype(int) % 720
    outer = np.zeros(720)
    np.maximum.at(outer, bins, wd)
    wmed = float(np.percentile(outer, 50))
    wval = float(np.percentile(outer, 5))
    wtip = float(np.percentile(outer, 95))
    s_world = 105.0 / math.hypot(fw[0] - rw[0], fw[1] - rw[1])
    print('wheel sprite: tip=%.1f med=%.1f valley=%.1f center=(%.1f,%.1f)' % (wtip, wmed, wval, wx, wy))

    def resize_premult(img, size):
        """LANCZOS in spazio premoltiplicato: senza, l'RGB del fondo trasparente
        sborda nei bordi dei pioli (frangia magenta)."""
        arr = np.array(img).astype(np.float64)
        al = arr[:, :, 3:4] / 255.0
        pre = np.dstack([arr[:, :, :3] * al, arr[:, :, 3:4]]).astype(np.uint8)
        out = np.array(Image.fromarray(pre).resize(size, Image.LANCZOS)).astype(np.float64)
        al2 = np.maximum(out[:, :, 3:4] / 255.0, 1e-4)
        rgb = np.clip(out[:, :, :3] / al2, 0, 255)
        return Image.fromarray(np.dstack([rgb, out[:, :, 3:4]]).astype(np.uint8))

    wheel_canvas = {}
    for tag, w in (('wr', rw), ('wf', fw)):
        # scala sulla MEDIANA sagoma (stesso riferimento del R dell'arte):
        # proporzioni pioli/pneumatico identiche all'arte. I pioli oltrepassano
        # comunque il bordo del taglio corpo (R+14) e passano SOTTO il corpo,
        # come gli gnocchi dell'arte sotto parafango/forcella.
        scale = w[2] / wmed
        sw = max(1, int(round(1024 * scale)))
        wsp = resize_premult(Image.fromarray(wraw), (sw, sw))
        cv = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
        cv.paste(wsp, (int(round(w[0] - wx * scale)), int(round(w[1] - wy * scale))), wsp)
        wheel_canvas[tag] = np.array(cv)
        print('wheel %s: scale=%.4f med_world=%.1f valley_world=%.1f' % (
            tag, scale, wmed * scale * s_world, wval * scale * s_world))

    # --- pezzi finali: ogni pezzo e' un ritaglio dell'unico canvas, cosi'
    # le coordinate restano quelle dell'arte (anchor misurabili 1:1) ---
    yy, xx = np.mgrid[0:a.shape[0], 0:a.shape[1]].astype(float)
    # R+14: i pioli del battistrada sporgono oltre il raggio mediano: a R+1 il
    # cerchio li taglia a meta' (punte volanti sul corpo, pioli piatti sulla ruota)
    cirF = np.hypot(xx - fw[0], yy - fw[1]) <= fw[2] + 14
    cirR = np.hypot(xx - rw[0], yy - rw[1]) <= rw[2] + 14
    op = k[:, :, 3] > 0

    def cut(arr, mask):
        out = arr.copy()
        out[~mask, 3] = 0
        return out

    pieces = {
        'bike_s_wf': wheel_canvas['wf'],                           # sprite slegato
        'bike_s_wr': wheel_canvas['wr'],
        'bike_s_fork': cut(k, fore),                               # tubo inf. forcella
        'bike_s_arm': cut(k, arm),                                 # forcellone
        'bike_s_body': cut(k, op & ~cirF & ~cirR & ~fore & ~arm),  # resto del corpo
    }
    piece_arrays = {}
    for name, out in pieces.items():
        piece_arrays[name] = out
        Image.fromarray(out).save(os.path.join(OUT, name + '.png'), optimize=True)
        composite(Image.fromarray(out)).save(os.path.join(PREV, 'piece_' + name + '.png'))
        print('pezzo %s: %.1f%% del canvas opaco' % (name, (out[:, :, 3] > 0).mean() * 100))

    # overlay debug
    dbg = composite(Image.fromarray(a))
    dr = ImageDraw.Draw(dbg)
    for x in range(0, a.shape[1], 64):
        dr.line([(x, 0), (x, a.shape[0])], fill=(255, 255, 255, 50), width=1)
    for y in range(0, a.shape[0], 64):
        dr.line([(0, y), (a.shape[1], y)], fill=(255, 255, 255, 50), width=1)
    for (cx, cy, R) in wheels:
        dr.ellipse([cx - R, cy - R, cx + R, cy + R], outline=(0, 255, 0), width=3)
        dr.ellipse([cx - 4, cy - 4, cx + 4, cy + 4], fill=(0, 255, 0))
    dr.line([FORK_RING, FORK_TOP], fill=(255, 0, 0), width=3)
    dr.line([FORK_RING, (wheels[1][0], wheels[1][1])], fill=(255, 80, 0), width=3)
    dr.line([PIVOT, (wheels[0][0], wheels[0][1])], fill=(255, 80, 0), width=3)
    dr.ellipse([PIVOT[0] - 5, PIVOT[1] - 5, PIVOT[0] + 5, PIVOT[1] + 5],
               outline=(255, 255, 0), width=3)
    dbg.save(os.path.join(PREV, 'bike_debug.png'))
    composite(Image.fromarray(a)).save(os.path.join(PREV, 'bike_clean.png'))

    # crop 2x ruota anteriore: raw vs processato (frange ereditate o introdotte?)
    box = (640, 580, 940, 880)
    composite(Image.fromarray(rawa)).crop(box).resize((600, 600), Image.NEAREST).save(
        os.path.join(PREV, 'crop_raw.png'))
    composite(Image.fromarray(a)).crop(box).resize((600, 600), Image.NEAREST).save(
        os.path.join(PREV, 'crop_clean.png'))

    # rider: keying + despill, anteprima
    rim = Image.open(os.path.join(RAW, 'rider.png')).convert('RGBA')
    print('rider raw:', rim.size)
    ra = np.array(rim)
    ra = key_magenta(ra, 'rider')
    ra, ne = drop_enclosed(ra)
    ra, nd = despill(ra)
    print('rider: enclosed rimossi', ne, '| despill', nd, 'px')
    ys, xs = np.nonzero(ra[:, :, 3])
    print('rider bbox: x[%d,%d] y[%d,%d]' % (xs.min(), xs.max(), ys.min(), ys.max()))
    composite(Image.fromarray(ra)).save(os.path.join(PREV, 'rider_clean.png'))
    Image.fromarray(ra).save(os.path.join(OUT, 'rider_s.png'), optimize=True)

    # --- anteprima MONTATA: i pezzi ricuciti nell'ordine di disegno del gioco
    # (ruote -> forcellone -> forcella -> corpo) + rider sopra. Serve a
    # (1) verificare che i tagli taccino senza buchi, (2) leggere in comune
    # coordinate gli anchor che il JS deve usare (stivali/pedana/casco).
    canvas = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
    for nm in ('bike_s_wf', 'bike_s_wr', 'bike_s_fork', 'bike_s_arm', 'bike_s_body'):
        canvas.alpha_composite(Image.fromarray(piece_arrays[nm]))
    canvas.alpha_composite(Image.fromarray(ra))
    asm = composite(canvas)
    dr2 = ImageDraw.Draw(asm)
    for x in range(0, 1024, 64):
        dr2.line([(x, 0), (x, 1024)], fill=(255, 255, 255, 50), width=1)
    for y in range(0, 1024, 64):
        dr2.line([(0, y), (1024, y)], fill=(255, 255, 255, 50), width=1)
    asm.save(os.path.join(PREV, 'assembled.png'))

    # config per il JS: mismo canvas => una solatransform per tutti i pezzi
    mx, my = (fw[0] + rw[0]) / 2.0, (fw[1] + rw[1]) / 2.0
    ad = math.hypot(fw[0] - rw[0], fw[1] - rw[1])
    L = math.hypot(fw[0] - FORK_TOP[0], fw[1] - FORK_TOP[1])
    ax_ux = (fw[0] - FORK_TOP[0]) / L
    ax_uy = (fw[1] - FORK_TOP[1]) / L
    print('BIKE_SLICE js: ax=%.1f ay=%.1f axleDist=%.1f' % (mx, my, ad))
    print('  wheelF=(%.1f,%.1f,R=%.1f) wheelR=(%.1f,%.1f,R=%.1f)' %
          (fw[0], fw[1], fw[2], rw[0], rw[1], rw[2]))
    print('  forkAxis=(%.4f,%.4f) ring=(%d,%d) crown=(%d,%d) pivot=(%d,%d)' %
          (ax_ux, ax_uy, FORK_RING[0], FORK_RING[1], FORK_TOP[0], FORK_TOP[1], PIVOT[0], PIVOT[1]))

    # anteprime alla dimensione di gioco (ruota ~54px in mondo): a questa
    # scala le frange da 1px di arte devono sparire completamente
    composite(Image.fromarray(a)).resize((256, 256), Image.LANCZOS).save(
        os.path.join(PREV, 'bike_game_size.png'))
    composite(Image.fromarray(ra)).resize((128, 128), Image.LANCZOS).save(
        os.path.join(PREV, 'rider_game_size.png'))


if __name__ == '__main__':
    main()