'use strict';
/* =====================================================
   CRINALE — particelle: polvere, fumo di scarico,
   detriti da incidente. Tutto procedurale, zero asset.
   ===================================================== */

class Particles {
  constructor() { this.list = []; }

  _push(p) {
    if (this.list.length > 280) this.list.shift();
    this.list.push(p);
  }

  /* polvere alla contatto ruota-terra (slittamento o atterraggio) */
  dust(x, y, n, power, dirX = 0) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const sp = (30 + Math.random() * 120) * power;
      this._push({
        type: 'dust',
        x, y,
        vx: Math.cos(a) * sp * 0.6 + dirX * (60 + Math.random() * 120),
        vy: -Math.abs(Math.sin(a)) * sp * 0.7 - 20,
        r: 4 + Math.random() * 7 * power,
        grow: 14 + Math.random() * 20,
        life: 0.5 + Math.random() * 0.5,
        maxLife: 1,
        grav: 160,
        color: Math.random() < 0.5 ? '185,141,94' : '160,118,74',
      });
      this.list[this.list.length - 1].maxLife = this.list[this.list.length - 1].life;
    }
  }

  /* fumarella di scarico */
  smoke(x, y, vx, vy) {
    this._push({
      type: 'smoke',
      x, y,
      vx: vx + (Math.random() - 0.5) * 30,
      vy: vy - 30 - Math.random() * 40,
      r: 3 + Math.random() * 4,
      grow: 22 + Math.random() * 16,
      life: 0.6 + Math.random() * 0.5,
      maxLife: 1,
      grav: -40,
      color: '200,200,205',
    });
    this.list[this.list.length - 1].maxLife = this.list[this.list.length - 1].life;
  }

  /* detriti da incidente */
  debris(x, y, n) {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI * (0.15 + Math.random() * 0.7);
      const sp = 150 + Math.random() * 380;
      this._push({
        type: 'debris',
        x, y,
        vx: Math.cos(a) * sp * (Math.random() < 0.5 ? -1 : 1),
        vy: Math.sin(a) * sp,
        r: 3 + Math.random() * 5,
        grow: 0,
        life: 0.9 + Math.random() * 0.7,
        maxLife: 1,
        grav: 900,
        rot: Math.random() * TAU,
        rotV: (Math.random() - 0.5) * 14,
        color: Math.random() < 0.5 ? '60,50,40' : '120,90,60',
      });
      this.list[this.list.length - 1].maxLife = this.list[this.list.length - 1].life;
    }
  }

  update(dt) {
    const l = this.list;
    for (let i = l.length - 1; i >= 0; i--) {
      const p = l[i];
      p.life -= dt;
      if (p.life <= 0) { l.splice(i, 1); continue; }
      p.vy += p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.r += p.grow * dt;
      if (p.type === 'debris') p.rot += p.rotV * dt;
      if (p.type === 'dust' || p.type === 'smoke') {
        p.vx *= 1 - 1.6 * dt; // attrito aria
      }
    }
  }

  draw(ctx) {
    for (const p of this.list) {
      const a = clamp(p.life / p.maxLife, 0, 1);
      ctx.globalAlpha = p.type === 'smoke' ? a * 0.5 : a * 0.85;
      ctx.fillStyle = 'rgb(' + p.color + ')';
      if (p.type === 'debris') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillRect(-p.r, -p.r * 0.6, p.r * 2, p.r * 1.2);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  clear() { this.list.length = 0; }
}
