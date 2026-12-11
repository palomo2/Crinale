'use strict';
/* =====================================================
   CRINALE — utility matematica e rumore deterministico
   ===================================================== */

const TAU = Math.PI * 2;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

/* smoothstep classico (Hermite) */
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/* interpolazione quintica (C2): used per il rumore →Derivate continue,
   fondamentale per una fisica delle sospensioni stabile */
const quintic = (t) => t * t * t * (t * (t * 6 - 15) + 10);

/* hash deterministico 1D → [0,1) */
function hash1(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/* RNG mulberry32 (semi deterministico) */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

  /* Rumore del valore 1D con fbm: base di tutto il terreno procedurale.
     C2 continuo grazie a quintic(): derivate continue, essenziale per
     una fisica delle sospensioni stabile. */
class ValueNoise1D {
  constructor(seed) { this.seed = seed | 0; }

  /* rumore in [−1, 1] — C2 continuo grazie a quintic() */
  noise(x) {
    const i = Math.floor(x);
    const f = x - i;
    const a = hash1(i + this.seed * 1013);
    const b = hash1(i + 1 + this.seed * 1013);
    return lerp(a, b, quintic(f)) * 2 - 1;
  }

  fbm(x, octaves) {
    let sum = 0, amp = 1, freq = 1, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += this.noise(x * freq) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2.03; // leggermente "staggered" per evitare pattern regolari
    }
    return sum / norm;
  }
}

/* Percorso arrotondato (fallback per browser vecchi senza ctx.roundRect) */
function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/* Normalizza un angolo in (−π, π] */
function normAngle(a) {
  a = a % TAU;
  if (a > Math.PI) a -= TAU;
  if (a <= -Math.PI) a += TAU;
  return a;
}

/* Interpolazione esponenziale independente dal framerate */
const dampLerp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
