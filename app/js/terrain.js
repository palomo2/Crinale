'use strict';
/* =====================================================
   CRINALE — terreno procedurale infinito + rendering
   Sistema di coordinate mondo: x→ destra, y→ GIÙ (canvas).
   height(x) restituisce la y della superficie a quella x.
   ===================================================== */

const PX_PER_M = 45;               // 45 px = 1 metro
const OUTLINE = '#2b2117';         // colore "inchiostro" cartoon

class Terrain {
  constructor(seed = 7) {
    this.seed = seed;
    this.nBig = new ValueNoise1D(seed);        // collane grandi
    this.nMid = new ValueNoise1D(seed + 77);   // colline medie
    this.nSm  = new ValueNoise1D(seed + 913);  // micro-irregolarità
    this.nHillA = new ValueNoise1D(seed + 351); // sfondo parallasse lontano
    this.nHillB = new ValueNoise1D(seed + 512); // sfondo parallasse vicino
  }

  /* ---- altezza del suolo: la difficoltà cresce con la distanza ---- */
  height(x) {
    const d = Math.max(0, x);
    const ramp = clamp(0.10 + d / 3200, 0.10, 0.85);   // difficoltà cresce ma resta scalabile
    const intro = smoothstep(0, 1200, d);             // i primi ~25 m sono morbidi
    let h = 0;
    h += this.nBig.fbm(x * 0.00075, 3) * 200;   // onde lunghe (~1300 px)
    h += this.nMid.fbm(x * 0.0023, 3) * 52;     // onde medie più morbide: niente muri
    h += this.nSm.noise(x * 0.012) * 10;        // micro-irregolarità
    h *= ramp * intro;

    /* --- rampe da salto (kicker): il suolo SALE fino al labbro con pendenza
       crescente, poi rientra dolcemente al livello. Si vola sopra, non ci si incastra. --- */
    const CELL = 880;
    const i0 = Math.floor((x - 800) / CELL);
    for (let c = Math.max(1, i0); c <= i0 + 2; c++) {
      const h0 = hash1(c * 17.31 + this.seed);
      const h1 = hash1(c * 29.7 + this.seed * 1.7 + 5);
      const h2 = hash1(c * 43.7 + this.seed * 2.3 + 9);
      const x0 = c * CELL + 90 + h0 * 120;        // inizio rampa nella cella
      let L = 330 + h1 * 100;                     // lunghezza rampa
      let A = 90 + h2 * 55;                       // altezza del labbro
      if (hash1(c * 7.77 + this.seed * 3.1) > 0.72) { A *= 1.8; L *= 1.35; }  // saltone ogni tanto (più alto e più lungo)
      const u = (x - x0) / L;
      if (u <= 0 || u >= 1.5) continue;
      let k;
      if (u < 0.70) {
        // rampa: il suolo sale (k negativo) con pendenza crescente verso il labbro
        const t = u / 0.70;
        k = -A * Math.pow(t, 1.5);
      } else {
        // dopo il labbro: rientro dolce al livello del suolo
        const t = (u - 0.70) / 0.80;
        k = -A * (1 - smoothstep(0, 1, t));
      }
      h += k * intro;
    }
    return h;
  }

  slope(x) {
    const e = 3;
    return (this.height(x + e) - this.height(x - e)) / (2 * e);
  }

  /* normale uscente dal suolo (punta verso l'alto, n.y < 0) */
  normalAt(x) {
    const s = this.slope(x);
    const inv = 1 / Math.hypot(1, s);
    return { x: s * inv, y: -inv };
  }

  /* tangente "in avanti" (verso +x) */
  tangentAt(x) {
    const s = this.slope(x);
    const inv = 1 / Math.hypot(1, s);
    return { x: inv, y: s * inv };
  }

  /* ================= RENDER ================= */

  /* cielo + sole (screen space) */
  drawSky(ctx, w, h) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#5db9ef');
    g.addColorStop(0.55, '#9fd7f2');
    g.addColorStop(1, '#e8f4d9');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // sole con alone
    const sx = w * 0.84, sy = h * 0.15;
    const glow = ctx.createRadialGradient(sx, sy, 10, sx, sy, 110);
    glow.addColorStop(0, 'rgba(255, 236, 150, 0.95)');
    glow.addColorStop(0.35, 'rgba(255, 236, 150, 0.35)');
    glow.addColorStop(1, 'rgba(255, 236, 150, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sx - 120, sy - 120, 240, 240);
    ctx.fillStyle = '#ffe08a';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(sx, sy, 42, 0, TAU);
    ctx.fill(); ctx.stroke();
  }

  /* nuvole alla deriva (screen space, parallasse 0.1)
     sprite PNG se disponibili, altrimenti cerchi procedurali */
  drawClouds(ctx, w, h, camX, time) {
    const span = w + 500;
    for (let i = 0; i < 6; i++) {
      const base = hash1(i * 31.7 + this.seed) * span;
      const cx = ((base + time * (6 + i * 2) - camX * 0.10) % span + span) % span - 250;
      const cy = 40 + hash1(i * 57.3) * h * 0.30;
      const s = 0.7 + hash1(i * 91.1) * 0.8;
      const name = i % 2 === 0 ? 'cloud_a' : 'cloud_b';
      if (SPRITES.ok(name)) {
        const im = SPRITES.imgs[name];
        const dw = 240 * s, dh = dw * im.naturalHeight / im.naturalWidth;
        ctx.drawImage(im, cx - dw / 2, cy - dh / 2, dw, dh);
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.beginPath();
        ctx.arc(cx, cy, 26 * s, 0, TAU);
        ctx.arc(cx + 30 * s, cy - 12 * s, 32 * s, 0, TAU);
        ctx.arc(cx + 64 * s, cy - 2 * s, 24 * s, 0, TAU);
        ctx.arc(cx + 32 * s, cy + 10 * s, 26 * s, 0, TAU);
        ctx.fill();
      }
    }
  }

  /* due strati di colline sullo sfondo (screen space)
     panorama PNG ripetuto in tile se disponibili, altrimenti sagome procedurali */
  drawParallax(ctx, w, h, camX, camY) {
    const tile = (im, p, vy, hFrac, yFrac) => {
      const dh = h * hFrac;
      const dw = dh * im.naturalWidth / im.naturalHeight;
      const top = h * yFrac - camY * vy - dh;
      // ripetizione "a specchio": i tile dispari sono capovolti, così il bordo
      // destro di uno tocca sempre il suo stesso bordo rifless — nessuna cucitura
      const base = camX * p;
      for (let n = Math.floor((base - dw) / dw); n <= Math.floor((base + w) / dw); n++) {
        const sx = n * dw - base;
        if (n & 1) {
          ctx.save();
          ctx.translate(sx + dw, top);
          ctx.scale(-1, 1);
          ctx.drawImage(im, 0, 0, dw, dh);
          ctx.restore();
        } else {
          ctx.drawImage(im, sx, top, dw, dh);
        }
      }
    };
    if (SPRITES.ok('hills_far')) tile(SPRITES.imgs.hills_far, 0.22, 0.10, 0.85, 1.06);
    if (SPRITES.ok('hills_near')) tile(SPRITES.imgs.hills_near, 0.42, 0.18, 0.62, 1.10);
    if (SPRITES.ok('hills_far') || SPRITES.ok('hills_near')) return;

    const layers = [
      { p: 0.22, amp: 95, base: h * 0.52, color: '#a9cfe0', noise: this.nHillA, f: 0.0016, vy: 0.10 },
      { p: 0.42, amp: 120, base: h * 0.60, color: '#8bb98a', noise: this.nHillB, f: 0.0021, vy: 0.18 },
    ];
    for (const L of layers) {
      ctx.fillStyle = L.color;
      ctx.beginPath();
      ctx.moveTo(-10, h + 10);
      for (let sx = -10; sx <= w + 10; sx += 12) {
        const wx = camX * L.p + sx;
        const y = L.base + L.noise.fbm(wx * L.f, 2) * L.amp - camY * L.vy;
        ctx.lineTo(sx, y);
      }
      ctx.lineTo(w + 10, h + 10);
      ctx.closePath();
      ctx.fill();
    }
  }

  /* terreno principale (world space: ctx già trasformato) */
  drawGround(ctx, x0, x1, yBottom) {
    const step = 7;
    const startX = Math.floor((x0 - 60) / step) * step;
    const endX = x1 + 60;

    this.drawGroundCover(ctx, x0, x1);   // dietro il terreno: la base resta "innestata"

    // ---- corpo di terra ----
    ctx.beginPath();
    ctx.moveTo(startX, this.height(startX));
    for (let x = startX; x <= endX; x += step) ctx.lineTo(x, this.height(x));
    ctx.lineTo(endX, yBottom);
    ctx.lineTo(startX, yBottom);
    ctx.closePath();
    const dg = ctx.createLinearGradient(0, -300, 0, 500);
    dg.addColorStop(0, '#a06a3c');
    dg.addColorStop(1, '#7c4f2a');
    // texture di terra PNG (pattern ripetuto nello spazio mondo) se disponibile
    if (typeof SPRITES !== 'undefined' && SPRITES.ok('dirt_tile')) {
      if (!this.dirtPat) this.dirtPat = ctx.createPattern(SPRITES.imgs.dirt_tile, 'repeat');
    }
    ctx.fillStyle = this.dirtPat || dg;
    ctx.fill();

    // ---- chiazze di terra più scura (texture) ----
    ctx.fillStyle = 'rgba(90, 55, 25, 0.25)';
    const cell = 90;
    for (let i = Math.floor(x0 / cell); i * cell < x1 + cell; i++) {
      const r = hash1(i * 13.37 + this.seed * 3);
      if (r > 0.45) continue;
      const px = i * cell + r * cell * 2;
      const py = this.height(px) + 30 + hash1(i * 7.77) * 140;
      const pr = 8 + hash1(i * 3.3) * 16;
      ctx.beginPath();
      ctx.ellipse(px, py, pr, pr * 0.55, 0, 0, TAU);
      ctx.fill();
    }

    // ---- strato d'erba ----
    const grass = 17;
    ctx.beginPath();
    ctx.moveTo(startX, this.height(startX));
    for (let x = startX; x <= endX; x += step) ctx.lineTo(x, this.height(x));
    for (let x = endX; x >= startX; x -= step) ctx.lineTo(x, this.height(x) + grass);
    ctx.closePath();
    ctx.fillStyle = '#54b447';
    ctx.fill();

    // ---- filo d'erba chiaro ----
    ctx.beginPath();
    ctx.moveTo(startX, this.height(startX) + 3);
    for (let x = startX; x <= endX; x += step) ctx.lineTo(x, this.height(x) + 3);
    ctx.strokeStyle = '#7ed957';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.stroke();

    // ---- contorno cartoon del suolo ----
    ctx.beginPath();
    ctx.moveTo(startX, this.height(startX));
    for (let x = startX; x <= endX; x += step) ctx.lineTo(x, this.height(x));
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 4.5;
    ctx.lineJoin = 'round';
    ctx.stroke();

    this.drawMarkers(ctx, x0, x1);
  }

  /* Copertura del suolo (alberi, cespugli, fiori, sassi): deterministica per
     cella e disegnata PRIMA del corpo di terra (chiamata in drawGround), così
     il suolo "innesta" la base di ogni elemento: tutto resta verticale e su un
     pendio nessuna parte spunta dal terreno. Sprite PNG se disponibili,
     altrimenti disegno procedurale. */
  drawGroundCover(ctx, x0, x1) {
    const cell = 130;
    // punto più basso del suolo sotto la larghezza dell'elemento (base)
    const groundY = (x, halfW) => {
      let y = this.height(x);
      for (const dx of [-halfW, -halfW * 0.5, halfW * 0.5, halfW]) {
        y = Math.max(y, this.height(x + dx));
      }
      return y;
    };
    for (let i = Math.floor(x0 / cell); i * cell < x1 + cell; i++) {
      const r = hash1(i * 5.713 + this.seed * 17);
      const r2 = hash1(i * 11.19 + 3);
      const x = i * cell + r * cell;
      if (r > 0.87) {
        // ---- alberino ----
        const name = r2 > 0.5 ? 'tree_b' : 'tree_a';
        if (SPRITES.ok(name)) {
          const im = SPRITES.imgs[name];
          const dh = 170 + r2 * 90;
          const dw = dh * im.naturalWidth / im.naturalHeight;
          // semi-larghezza della base del tronco COMPRESE le radici (più
          // larga per la latifoglia, sottile per il pino): lo spigolo in
          // discesa non spunta più dal pendio
          const yB = groundY(x, dw * (name === 'tree_a' ? 0.22 : 0.10)) + 6;
          ctx.drawImage(im, x - dw / 2, yB - dh, dw, dh);
          continue;
        }
        const s = 0.9 + r2 * 0.5;
        const y = this.height(x);
        ctx.fillStyle = '#8a5a33';
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 3;
        ctx.fillRect(x - 5 * s, y - 46 * s, 10 * s, 46 * s);
        ctx.strokeRect(x - 5 * s, y - 46 * s, 10 * s, 46 * s);
        ctx.fillStyle = '#43a047';
        ctx.beginPath();
        ctx.arc(x, y - 62 * s, 24 * s, 0, TAU);
        ctx.arc(x - 18 * s, y - 50 * s, 17 * s, 0, TAU);
        ctx.arc(x + 18 * s, y - 50 * s, 17 * s, 0, TAU);
        ctx.fill(); ctx.stroke();
        continue;
      }
      if (r < 0.30) {
        // ---- cespuglio ----
        const name = r2 > 0.5 ? 'bush_b' : 'bush_a';
        if (SPRITES.ok(name)) {
          const im = SPRITES.imgs[name];
          const dh = 34 + r2 * 16;
          const dw = dh * im.naturalWidth / im.naturalHeight;
          const yB = groundY(x, dw * 0.30) + 3;
          ctx.drawImage(im, x - dw / 2, yB - dh, dw, dh);
          continue;
        }
        const s = 0.8 + r2 * 0.7;
        const y = this.height(x);
        ctx.fillStyle = r2 > 0.5 ? '#3f9639' : '#4caf50';
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x - 10 * s, y - 6 * s, 11 * s, 0, TAU);
        ctx.arc(x + 2 * s, y - 14 * s, 13 * s, 0, TAU);
        ctx.arc(x + 13 * s, y - 5 * s, 10 * s, 0, TAU);
        ctx.fill(); ctx.stroke();
        continue;
      }
      if (r < 0.40) {
        // ---- fiorellino ----
        const name = r2 > 0.5 ? 'flower_b' : 'flower_a';
        if (SPRITES.ok(name)) {
          const im = SPRITES.imgs[name];
          const dh = 26 + r2 * 8;
          const dw = dh * im.naturalWidth / im.naturalHeight;
          const yB = groundY(x, dw * 0.20) + 3;
          ctx.drawImage(im, x - dw / 2, yB - dh, dw, dh);
          continue;
        }
        const y = this.height(x);
        ctx.strokeStyle = '#3f9639';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 13); ctx.stroke();
        ctx.fillStyle = r2 > 0.5 ? '#ff7bac' : '#ffd23e';
        ctx.beginPath(); ctx.arc(x, y - 16, 5, 0, TAU); ctx.fill();
        ctx.strokeStyle = OUTLINE; ctx.lineWidth = 1.8; ctx.stroke();
        continue;
      }
      if (r < 0.48) {
        // ---- sasso ----
        const name = r2 > 0.5 ? 'rock_b' : 'rock_a';
        if (SPRITES.ok(name)) {
          const im = SPRITES.imgs[name];
          const dh = 20 + r2 * 14;
          const dw = dh * im.naturalWidth / im.naturalHeight;
          const yB = groundY(x, dw * 0.40) + 3;
          ctx.drawImage(im, x - dw / 2, yB - dh, dw, dh);
          continue;
        }
        const s = 0.7 + r2;
        const y = this.height(x);
        ctx.fillStyle = '#9aa0a8';
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(x, y - 4 * s, 13 * s, 9 * s, r2 * 0.6 - 0.3, 0, TAU);
        ctx.fill(); ctx.stroke();
      }
    }
  }

  /* cartelli segna-chilometri ogni 100 m */
  drawMarkers(ctx, x0, x1) {
    const every = 100 * PX_PER_M;
    const k0 = Math.max(1, Math.floor(x0 / every));
    const k1 = Math.ceil(x1 / every);
    for (let k = k0; k <= k1; k++) {
      const x = k * every;
      const y = this.height(x);
      // palo
      ctx.fillStyle = '#8a5a33';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 3;
      ctx.fillRect(x - 3.5, y - 52, 7, 52);
      ctx.strokeRect(x - 3.5, y - 52, 7, 52);
      // cartello
      roundRectPath(ctx, x - 27, y - 78, 54, 30, 8);
      ctx.fillStyle = '#fff6e0';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = OUTLINE;
      ctx.font = 'bold 16px "Trebuchet MS", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((k * 100) + ' m', x, y - 62);
    }
  }
}
