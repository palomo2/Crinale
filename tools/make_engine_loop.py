#!/usr/bin/env python3
"""
make_engine_loop.py — trasforma una registrazione motore grezza (mp3/wav)
in un loop PERFETTO, lo codifica in OGG e lo esporta come asset base64 in JS.

Uso (da qualsiasi cartella: percorsi ancorati a __file__):
  python tools/make_engine_loop.py <input.mp3> --key car

Pipeline:
  1. decode in WAV 48 kHz mono (ffmpeg);
  2. regione più STABILE (RMS a finestre da 50 ms, varianza minima del log-RMS)
     = rpm costante, la parte.loopabile;
  3. autocorrelazione FFT → periodo di accensione T (2–50 ms);
  4. taglio di Nperiodi interi (~1.6 s) + micro-crossfolding wrap-around
     (5 ms) che assorbe l'errore di periodo sul punto di loop;
  5. encode OGG 64k mono (libvorbis) + anteprima MP3 per l'ascolto;
  6. base64 → js/engine_loops.js come window.ENGINE_LOOPS[key] (i key già
     presenti nel file vengono preservati).

Niente fetch: l'asset base64 dentro un JS è l'unico modo compatibile con
file:// (vedi Agents.md, sezione audio).
"""
import argparse
import base64
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.io import wavfile

# ffmpeg: env FFMPEG_PATH, altrimenti da PATH (nessun percorso macchina hard-coded)
FFMPEG = os.environ.get("FFMPEG_PATH") or shutil.which("ffmpeg") or "ffmpeg"
TOOLS = Path(__file__).resolve().parent
AUDIO_DIR = TOOLS / "audio"


def decode_to_wav(src: Path, dst: Path) -> None:
    subprocess.run(
        [FFMPEG, "-y", "-i", str(src), "-ac", "1", "-ar", "48000",
         "-c:a", "pcm_f32le", str(dst)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def load_wav(path: Path):
    sr, data = wavfile.read(path)
    if data.dtype == np.float32:
        x = data.astype(np.float64)
    else:
        x = data.astype(np.float64) / float(max(np.iinfo(data.dtype).max, 1))
    return sr, x


def stable_region(x: np.ndarray, sr: int, win_ms: int = 50, span_s: float = 0.8):
    """Finestra (start, end) con rpm più costante: varianza minima del log-RMS."""
    win = int(sr * win_ms / 1000)
    n = len(x) // win
    if n < 4:
        return 0, len(x)
    rms = np.sqrt((x[: n * win].reshape(n, win) ** 2).mean(axis=1)) + 1e-9
    logrms = np.log(rms)
    span = max(int(span_s * 1000 / win_ms), 3)
    best_i, best_v = 0, np.inf
    for i in range(0, n - span + 1):
        v = float(logrms[i : i + span].var())
        if v < best_v:
            best_v, best_i = v, i
    start = best_i * win
    end = min(len(x), start + int(1.8 * sr))
    return start, end, best_v


def firing_period(x: np.ndarray, sr: int):
    """Periodo di accensione dominante via autocorrelazione (2–50 ms)."""
    x = x - x.mean()
    n = len(x)
    N = 1 << (2 * n - 1).bit_length()
    X = np.fft.rfft(x, N)
    ac = np.fft.irfft(X * np.conj(X))[:n]
    ac = ac / ac[0]
    lo, hi = int(0.002 * sr), min(int(0.05 * sr), n - 1)
    i = lo + int(np.argmax(ac[lo:hi]))
    # raffinatezza parabolica sul picco (un massimo ha seconda differenza < 0)
    if 0 < i < n - 1:
        a, b, c = ac[i - 1], ac[i], ac[i + 1]
        denom = a - 2 * b + c
        if denom < 0:
            shift = max(-1.0, min(1.0, 0.5 * (a - c) / denom))
            i += shift
    return i, float(ac[int(round(i))])


def make_loop(x: np.ndarray, sr: int, start: int, T: float, target_s: float):
    """Taglio di Nperiodi interi + micro-crossfolding wrap-around sul seam."""
    Nper = max(1, int(round(target_s * sr / T)))
    W = min(int(0.005 * sr), max(int(T / 2), 1), 480)
    # serve spazio per il crossfolding oltre la coda del taglio
    while (start + Nper * int(T) + W + 2) > len(x) and Nper > 1:
        Nper -= 1
    Ti = int(round(T))
    L = Nper * Ti
    cut = x[start : start + L].copy()
    nxt = x[start + L : start + L + W]
    if len(nxt) < W:  # non c'è continuation: accorcia di un periodo
        L -= Ti
        cut = x[start : start + L].copy()
        nxt = x[start + L : start + L + W]
    seam_before = float(np.abs(cut[-1] - cut[0]))
    alpha = np.linspace(0.0, 1.0, len(nxt), endpoint=False)
    w_cut = np.sin(alpha * np.pi / 2) ** 2      # equal-power
    w_nxt = np.cos(alpha * np.pi / 2) ** 2
    cut[: len(nxt)] = w_nxt * nxt + w_cut * cut[: len(nxt)]
    seam_after = float(np.abs(cut[-1] - cut[0]))
    return cut, Nper, seam_before, seam_after


def encode(wav_path: Path, ogg_path: Path, mp3_path: Path) -> None:
    subprocess.run(
        [FFMPEG, "-y", "-i", str(wav_path), "-c:a", "libvorbis",
         "-b:a", "64k", "-ac", "1", str(ogg_path)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    subprocess.run(
        [FFMPEG, "-y", "-i", str(wav_path), "-c:a", "libmp3lame",
         "-b:a", "96k", "-ac", "1", str(mp3_path)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def write_js_asset(js_path: Path, key: str, data_uri: str) -> None:
    entries = {}
    if js_path.exists():
        txt = js_path.read_text(encoding="utf-8")
        for m in re.finditer(r"(\w+)\s*:\s*'(data:[^']+)'", txt):
            entries[m.group(1)] = m.group(2)
    entries[key] = data_uri
    body = ",\n".join(f"  {k}: '{v}'" for k, v in sorted(entries.items()))
    js_path.write_text(
        "'use strict';\n"
        "/* Loop motore in base64 (zero fetch: compatibile file://).\n"
        "   Generato da tools/make_engine_loop.py — non editare a mano. */\n"
        "window.ENGINE_LOOPS = {\n" + body + "\n};\n",
        encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("input", type=Path)
    ap.add_argument("--key", default="car", help="chiave in ENGINE_LOOPS")
    ap.add_argument("--js", type=Path, default=TOOLS.parent / "app" / "js" / "engine_loops.js")
    ap.add_argument("--target", type=float, default=1.6, help="durata loop in secondi")
    args = ap.parse_args()

    AUDIO_DIR.mkdir(exist_ok=True)
    wav_path = AUDIO_DIR / (args.input.stem + ".wav")
    decode_to_wav(args.input, wav_path)
    sr, x = load_wav(wav_path)
    print(f"input: {args.input.name}  {len(x)/sr:.2f}s @ {sr} Hz mono")

    start, end, stab = stable_region(x, sr)
    print(f"regione stabile: {start/sr:.2f}-{end/sr:.2f}s  (var log-RMS {stab:.4f})")

    T, peak = firing_period(x[start:end], sr)
    print(f"periodo accensione: {T/sr*1000:.2f} ms ({sr/T:.0f} Hz), picco autocorr {peak:.2f}")
    if peak < 0.25:
        print("ATTENZIONE: periodicità debole — il loop potrebbe non essere pulito.",
              file=sys.stderr)

    target = min(args.target, (end - start) / sr * 0.9)
    cut, Nper, seam_b, seam_a = make_loop(x, sr, start, T, target)
    rms = float(np.sqrt((cut ** 2).mean()))
    print(f"loop: {len(cut)/sr:.2f}s ({Nper} periodi), RMS {rms:.3f}, "
          f"seam |diff| prima {seam_b:.4f} -> dopo {seam_a:.4f}")

    loop_wav = AUDIO_DIR / f"engine_loop_{args.key}.wav"
    peak_amp = float(np.max(np.abs(cut))) or 1.0
    wavfile.write(loop_wav, sr, (cut / peak_amp * 0.85).astype(np.float32))
    ogg_path = AUDIO_DIR / f"engine_loop_{args.key}.ogg"
    mp3_path = AUDIO_DIR / f"engine_loop_{args.key}_preview.mp3"
    encode(loop_wav, ogg_path, mp3_path)

    b64 = base64.b64encode(ogg_path.read_bytes()).decode("ascii")
    write_js_asset(args.js, args.key, f"data:audio/ogg;base64,{b64}")
    print(f"ogg: {ogg_path} ({ogg_path.stat().st_size/1024:.0f} KB)")
    print(f"anteprima ascolto: {mp3_path}")
    print(f"asset js: {args.js} ({args.js.stat().st_size/1024:.0f} KB)")


if __name__ == "__main__":
    main()