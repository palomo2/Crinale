'use strict';
/* =====================================================
   CRINALE — veicoli: fisica + rendering cartoon
   -----------------------------------------------------
   Modello: chassis (rigid body 2D) + 2 ruote come corpi
   puntuali uniti al chassis da MOLLA + SMORZATORE lungo
   l'asse della sospensione, con bumper stop e constraint
   laterale rigido. La terra applica impulsi normali e
   di attrito (Coulomb) alle ruote; il motore è una copia
   (torque) sulla ruota.

   Unità: massa totale ≈ 1, lunghezze in px, tempo in s.
   gravity = 1500 px/s² (~3.3g arcade:salti appiccicosi)
   ===================================================== */

const GRAVITY = 1000;   // più "leggera": salti alti e ariosi, meno attaccata al suolo

/* ---------------- SPEC: BUGGY ---------------- */
const CAR_SPEC = {
  kind: 'car',
  mass: 0.88,            // chassis (le ruote pesano a parte)
  inertia: 1900,
  wheelBase: 118,        // distanza fra i due anchor
  anchorY: 8,            // anchor sotto il centro del chassis
  wheelRadius: 18,       // proporzionata agli archi della sprite car_body
  // --- sospensione ---
  restLength: 47,        // lunghezza a riposo (asse → centro ruota): molle più alte/allungate
  minLength: 18, maxLength: 63,
  stiffness: 80,         // molla F = k·compressione
  dampComp: 6.0,         // smorzamento in compressione basso: si VEDE la molla premersi
  dampReb: 12.0,         // smorzamento in estensione (ζ≈0.71): non rimbalza
  bumpStiff: 420, bumpDamp: 22,    // bumper stop a fine compressione (ζ≈0.57)
  topStiff: 260, topDamp: 14,      // "strap" a fine estensione (ζ≈0.46): niente buzz in aria
  latStiff: 1400, latDamp: 12,     // constraint laterale dell'asse
  maxSuspForce: 9000,
  // --- ruote / attrito ---
  wheelMass: 0.06,
  wheelInertia: 20.3,
  grip: 1.15,
  // --- motore ---
  engineTorque: 18000,
  brakeTorque: 16000,
  maxSpeed: 1250,         // px/s (~100 km/h)
  maxOmega: 50,
  pitchTorque: 20000,     // transferimento di carico a terra: squat/dive
  // --- aria / drag ---
  airTorque: 18000,       // gas in aria → muso su; freno → muso giù
  angDrag: 1100,
  dragLin: 0.015,
  dragQuad: 0.00016,
  // --- punti del chassis contro il suolo ---
  chassisPoints: [
    { x: 0,   y: 16,  r: 7,  crash: false },  // pancia
    { x: 68,  y: 4,   r: 8,  crash: false },  // muso
    { x: -68, y: 4,   r: 8,  crash: false },  // coda
    // sbalzi anteriori/posteriori: la sprite è più lunga del wheelbase,
    // senza questi punti il sottoscocca sfonava il terreno sulle cime.
    // morbidi e molto smorzati: devono "raschiare", non fare pogo-stick
    { x: 95,  y: 33,  r: 4,  crash: false, stiff: 7000, damp: 1500 },
    { x: -95, y: 33,  r: 4,  crash: false, stiff: 7000, damp: 1500 },
    { x: -6,  y: -42, r: 10, crash: true  },  // testa del pilota!
  ],
  exhaustLocal: { x: -80, y: 6 },
  color: '#e85621',
};

/* ---------------- SPEC: TRIAL BIKE ---------------- */
const BIKE_SPEC = {
  kind: 'bike',
  mass: 0.85,
  inertia: 1100,          // ritarata per la nuova scala (wheelBase 72→105): rotazioni più lente e controllabili
  wheelBase: 105,         // arte nuova: assali veri a 555px sul canvas 1024; s = wheelBase/axleDist
  anchorY: 6,
  wheelRadius: 23,        // ~= raggio pneumaco disegnato (123px d'arte * s)
  // --- sospensione (più corta e rigida) ---
  restLength: 26,
  minLength: 9, maxLength: 39,
  stiffness: 72,
  dampComp: 5.5,
  dampReb: 8.5,
  bumpStiff: 380, bumpDamp: 3.0,
  topStiff: 220, topDamp: 2.0,
  latStiff: 1300, latDamp: 11,
  maxSuspForce: 8000,
  // --- ruote ---
  wheelMass: 0.05,
  wheelInertia: 14.4,
  grip: 1.20,
  // --- motore ---
  engineTorque: 15200,
  brakeTorque: 13000,
  maxSpeed: 1150,
  maxOmega: 50,
  pitchTorque: 11000,     // era 14000 (scala vecchia): wheelie più "digeribile" col gas a fondo
  // --- aria ---
  airTorque: 9500,        // era 12000: flip in aria più lenti e controllabili
  angDrag: 1100,          // scala con inertia (800·1100/750≈1170) per tenere stesso smorzamento angolare
  dragLin: 0.012,
  dragQuad: 0.00014,
  chassisPoints: [
    { x: -6, y: 26,  r: 8,  crash: false },  // telaio/pancia sull'arte nuova
    { x: -7, y: -64, r: 14, crash: true },   // testa del rider (casco sprite)!
  ],
  exhaustLocal: { x: -22, y: 30 },
  color: '#f1c40f',
};

const SPEC_DEFAULTS = { car: JSON.parse(JSON.stringify(CAR_SPEC)), bike: JSON.parse(JSON.stringify(BIKE_SPEC)) };

/* =====================================================
   classe Vehicle
   ===================================================== */
/* Ancore delle sprite PNG: punto medio degli assi e distanza fra gli assi,
   in px dello spazio della sprite post-processing (1024 per i corpi).
   La scala in gioco deriva dal wheelbase fisico: s = wheelBase / axleDist.
   DRIVER: centro testa (hx,hy) e posizione nel cockpit (x,y) dello sprite. */
const CAR_SPR = { ax: 513, ay: 620, axleDist: 527 };   // misurati: archi x[193,307] e x[717,837]
/* Il corpo è disegnato CAR_LIFT px più in alto rispetto alla linea assi:
   le ruote escono molto dal passaruota (look rally) e il sottoscocca non
   urta mai; nello spazio vuoto sopra il pneumaco si vede la molla. */
const CAR_LIFT = 10;
/* DRIVER: busto testa+spalle; il casco (hx,hy nel suo sprite 512) va
   centrato sulla finestra cockpit cx,cy di car_body; ds = scala mondo. */
const DRIVER = { hx: 240, hy: 185, cx: 512, cy: 448, ds: 0.062 };
/* BIKE_SLICE: moto nuova "a slice" (tools/slice_bike.py): 5 pezzi + rider
   tutti sullo STESSO canvas 1024, cosi' le coordinate dell'arte sono 1:1 e
   una sola transform li piazza tutti. ax/ay = punto medio degli assali;
   wheelF/wheelR = centro e raggio pneumatico nell'arte; forkAxis = asse
   sterzo (canna->ghiera->mozzo); ring/crown/pivot = tagli sospensione. */
/* Centri ruota MISURATI sul fit del pneumaco (circle fit sul contorno): il fit
   automatico in slice_bike.py era distorto sul posteriore dalla sovrapposizione
   del forcellone (centro spinto a dx di ~12px -> ruota che orbita in modo
   eccentrico). ax/ay = punto medio degli assali veri cosi' gli anchor fisici
   (+-wheelBase/2) coincidono con gli assali dell'arte. */
const BIKE_SLICE = {
  ax: 509.7, ay: 728.5, axleDist: 552.1,
  wheelF: [785.7, 727.1, 122.5], wheelR: [233.7, 730.0, 121.2],
  forkAxis: [0.4128, 0.9108], ring: [725, 562], crown: [652, 432],
  pivot: [398, 686],
  names: ['bike_s_wf', 'bike_s_wr', 'bike_s_fork', 'bike_s_arm', 'bike_s_body', 'rider_s'],
};
/* Rider sullo stesso canvas: stivali (foot) sulla pedana = pivot del lean;
   head = casco. Nessun offset: le due arte condividono il frame. */
const RIDER_S = { foot: [445, 700], head: [480, 230] };

class Vehicle {
  constructor(spec, terrain) {
    this.spec = spec;
    this.terrain = terrain;
    this.reset(0);
  }

  reset(x) {
    const s = this.spec;
    this.x = x;
    this.y = this.terrain.height(x) - 130;
    this.vx = 0; this.vy = 0;
    this.angle = 0; this.angVel = 0;
    this.lean = 0;                 // animazione rider/pilota
    this.wrecked = false;
    this.headTouch = 0;            // timer contatto testa
    this.invertedTime = 0;         // timer a testa in giù
    this.airTime = 0;
    this.airAngleAccum = 0;
    this.lastAirTime = 0;          // ultimo volo concluso (per "BIG AIR")
    this.grounded = false;
    this.lastLanding = null;       // {x,y,strength} consumato dal game
    this.pendingFlip = null;       // {dir,airTime} consumato dal game
    this.wheels = [0, 1].map(() => ({
      x: 0, y: 0, vx: 0, vy: 0,
      omega: 0, spinAngle: 0,
      onGround: false, prevOnGround: false,
      pen: 0, slip: 0, susp: 0,
      n: { x: 0, y: -1 }, t: { x: 1, y: 0 },
      fx: 0, fy: 0,
    }));
    // posiziona le ruote lungo l'asse
    for (let i = 0; i < 2; i++) {
      const A = this.anchorWorld(i);
      const w = this.wheels[i];
      w.x = A.x; w.y = A.y + s.restLength;
    }
  }

  anchorLocal(i) {
    const s = this.spec;
    return { x: i === 0 ? -s.wheelBase / 2 : s.wheelBase / 2, y: s.anchorY };
  }

  anchorWorld(i) { return this.localToWorld(this.anchorLocal(i).x, this.anchorLocal(i).y); }

  localToWorld(lx, ly) {
    const c = Math.cos(this.angle), sn = Math.sin(this.angle);
    return { x: this.x + lx * c - ly * sn, y: this.y + lx * sn + ly * c };
  }

  worldToLocal(wx, wy) {
    const c = Math.cos(this.angle), sn = Math.sin(this.angle);
    const dx = wx - this.x, dy = wy - this.y;
    return { x: dx * c + dy * sn, y: -dx * sn + dy * c };
  }

  /* ================= FISICA (un substep) ================= */
  step(dt, input) {
    const s = this.spec, T = this.terrain;
    const wrecked = this.wrecked;
    const gas = !wrecked && input.gas;
    const brake = !wrecked && input.brake;

    const c = Math.cos(this.angle), sn = Math.sin(this.angle);
    const down = { x: -sn, y: c };   // asse sospensione (giù nel chassis)
    const lat = { x: c, y: sn };

    /* ---------- forze sul chassis ---------- */
    let Fx = 0, Fy = s.mass * GRAVITY, Torque = 0;

    // drag (aria)
    const sp = Math.hypot(this.vx, this.vy);
    Fx += -s.dragLin * this.vx - s.dragQuad * sp * this.vx;
    Fy += -s.dragLin * this.vy - s.dragQuad * sp * this.vy;
    Torque += -s.angDrag * this.angVel;

    // controllo in aria: gas → muso su (antiorario su schermo), freno → muso giù
    const groundedNow = this.wheels[0].onGround || this.wheels[1].onGround;
    if (!groundedNow && !wrecked) {
      if (gas) Torque -= s.airTorque;
      if (brake) Torque += s.airTorque;
    }
    // a terra: gas → muso su e accento giù (retro si schiaccia), freno → muso giù (anteriore si schiaccia)
    if (groundedNow && !wrecked) {
      if (gas) Torque -= s.pitchTorque;
      if (brake) Torque += s.pitchTorque;
    }


    // --- sospensioni ---
    for (let i = 0; i < 2; i++) {
      const w = this.wheels[i];
      const A = this.anchorWorld(i);
      const rx = A.x - this.x, ry = A.y - this.y;
      // velocità del chassis nel punto di anchor
      const vax = this.vx - this.angVel * ry;
      const vay = this.vy + this.angVel * rx;

      const relx = w.x - A.x, rely = w.y - A.y;
      const susp = relx * down.x + rely * down.y;        // allungamento attuale
      const latOff = relx * lat.x + rely * lat.y;        // scostamento laterale
      const vRelx = w.vx - vax, vRely = w.vy - vay;
      const vSusp = vRelx * down.x + vRely * down.y;     // velocità di compressione
      const vLat = vRelx * lat.x + vRely * lat.y;

      // molla: comp>0 quando compressa → spinge la ruota giù, il chassis su
      const comp = s.restLength - susp;
      let fMag = s.stiffness * comp;

      // smorzatore asimmetrico: compressione più morbida, rimbalzo più fermato
      const damp = vSusp < 0 ? s.dampComp : s.dampReb;
      fMag += -damp * vSusp;

      // bumper stop (fine compressione) e strap (fine estensione)
      if (susp < s.minLength) {
        fMag += s.bumpStiff * (s.minLength - susp);
        if (vSusp < 0) fMag += s.bumpDamp * -vSusp;
      }
      if (susp > s.maxLength) {
        fMag -= s.topStiff * (susp - s.maxLength);
        if (vSusp > 0) fMag -= s.topDamp * vSusp;  // frena solo l'estensione oltre il limite
      }
      fMag = clamp(fMag, -s.maxSuspForce, s.maxSuspForce);

      // constraint laterale (la ruota resta sul perno dell'asse)
      const fLat = -s.latStiff * latOff - s.latDamp * vLat;

      const Fwx = fMag * down.x + fLat * lat.x;
      const Fwy = fMag * down.y + fLat * lat.y;

      // action on wheel (incl. gravità della ruota)
      w.fx += Fwx;
      w.fy += Fwy + s.wheelMass * GRAVITY;
      // reaction on chassis
      Fx -= Fwx; Fy -= Fwy;
      Torque -= (rx * Fwy - ry * Fwx);

      w.susp = susp;
    }

    // --- contatto chassis-terra (pancia/muso/coda/testa) ---
    let headPen = 0, anyPointContact = false;
    for (const p of s.chassisPoints) {
      const wp = this.localToWorld(p.x, p.y);
      const gh = T.height(wp.x);
      const n = T.normalAt(wp.x);
      const pen = p.r - (wp.y - gh) * n.y;
      if (pen <= 0) continue;
      anyPointContact = true;
      if (p.crash) headPen = Math.max(headPen, pen);
      const rx = wp.x - this.x, ry = wp.y - this.y;
      const vpx = this.vx - this.angVel * ry;
      const vpy = this.vy + this.angVel * rx;
      const vn = vpx * n.x + vpy * n.y;
      let Fn = (p.stiff || 16000) * pen - (p.damp || 220) * vn;
      Fn = clamp(Fn, 0, 26000);   // clamp: niente "super-pallini" da penetrazioni profonde
      Fx += Fn * n.x; Fy += Fn * n.y;
      Torque += rx * (Fn * n.y) - ry * (Fn * n.x);
    }

    /* ---------- integra chassis ---------- */
    this.vx += (Fx / s.mass) * dt;
    this.vy += (Fy / s.mass) * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.angVel += (Torque / s.inertia) * dt;
    this.angVel = clamp(this.angVel, -10, 10);
    this.angle += this.angVel * dt;

    // lean animato (pilota/rider)
    const leanTarget = gas ? 3 : brake ? -3 : 0;
    this.lean += (leanTarget - this.lean) * clamp(dt * 8, 0, 1);

    /* ---------- ruote ---------- */
    for (let i = 0; i < 2; i++) {
      const w = this.wheels[i];
      w.prevOnGround = w.onGround;

      // integra velocità con forze accumulate (sospensioni + gravità)
      w.vx += (w.fx / s.wheelMass) * dt;
      w.vy += (w.fy / s.wheelMass) * dt;
      w.fx = 0; w.fy = 0;

      // --- contatto con il terreno ---
      const gh = T.height(w.x);
      const n = T.normalAt(w.x);
      const t = T.tangentAt(w.x);
      w.n = n; w.t = t;
      const pen = s.wheelRadius - (w.y - gh) * n.y;
      w.onGround = pen > 0;
      w.pen = Math.max(0, pen);

      if (w.onGround) {
        // impulso normale: arresta vn + recovery di penetrazione (Baumgarte)
        const vn = w.vx * n.x + w.vy * n.y;
        const bias = Math.min(0.2 * pen / dt, 80);
        let Jn = s.wheelMass * (bias - vn);
        if (Jn < 0) Jn = 0;
        w.vx += (n.x * Jn) / s.wheelMass;
        w.vy += (n.y * Jn) / s.wheelMass;

        // velocità del punto di contatto: v + ω·perp(r), con r = −R·n, perp(x,y)=(−y,x)
        const rx = -s.wheelRadius * n.x, ry = -s.wheelRadius * n.y;
        const pcvx = w.vx + w.omega * (-ry);
        const pcvy = w.vy + w.omega * (rx);
        const vSlip = pcvx * t.x + pcvy * t.y;
        w.slip = vSlip;

        // attrito: elimina lo slip, limitato da Coulomb (μ·Jn + carico statico)
        const mEff = 1 / (1 / s.wheelMass + (s.wheelRadius * s.wheelRadius) / s.wheelInertia);
        const JnStatic = s.wheelMass * GRAVITY * Math.abs(n.y) * dt;
        const maxJt = s.grip * (Jn + JnStatic) + 0.02;
        let Jt = clamp(-mEff * vSlip, -maxJt, maxJt);
        w.vx += (t.x * Jt) / s.wheelMass;
        w.vy += (t.y * Jt) / s.wheelMass;
        // reaction torque sulla ruota: τ = r × J
        w.omega += (Jt * (rx * t.y - ry * t.x)) / s.wheelInertia;

        // motore / freno = torque sulla ruota
        const vT = w.vx * t.x + w.vy * t.y;
        if (gas) {
          const falloff = 1 - clamp(vT / s.maxSpeed, 0, 1) * 0.85;
          w.omega += (s.engineTorque * Math.max(falloff, 0.15) * dt) / s.wheelInertia;
        } else if (brake) {
          if (vT > 40 || Math.abs(w.omega) > 2) {
            const dir = Math.abs(w.omega) > 0.5 ? Math.sign(w.omega) : Math.sign(vT) || 1;
            w.omega += (-dir * s.brakeTorque * dt) / s.wheelInertia;
          } else {
            // retromarcia
            w.omega += (-s.engineTorque * 0.55 * dt) / s.wheelInertia;
          }
        }
        w.omega = clamp(w.omega, -s.maxOmega, s.maxOmega);

        // atterraggio: registra l'impatto per effetti
        if (!w.prevOnGround) {
          const strength = clamp(-vn / 900, 0, 1);
          if (strength > 0.18) {
            const cx = w.x - n.x * s.wheelRadius;
            const cy = w.y - n.y * s.wheelRadius;
            if (!this.lastLanding || strength > this.lastLanding.strength) {
              this.lastLanding = { x: cx, y: cy, strength };
            }
          }
        }
      } else {
        w.slip = 0;
        // in aria il motore sfoga (ruota che gira a vuoto)
        if (gas) w.omega += (s.engineTorque * 1.6 * dt) / s.wheelInertia;
        if (brake && Math.abs(w.omega) > 1) {
          w.omega += (-Math.sign(w.omega) * s.brakeTorque * 0.5 * dt) / s.wheelInertia;
        }
        w.omega *= 1 - 0.25 * dt;
        w.omega = clamp(w.omega, -s.maxOmega, s.maxOmega);
      }

      // integra posizione ruota + spin visibile
      w.x += w.vx * dt;
      w.y += w.vy * dt;
      w.spinAngle += w.omega * dt;
    }

    this.grounded = this.wheels[0].onGround || this.wheels[1].onGround;

    /* ---------- flight / flip tracking ---------- */
    if (this.grounded) {
      this.lastAirTime = this.airTime;
      if (!wrecked && this.airTime > 0.45 && Math.abs(this.airAngleAccum) > TAU * 0.85) {
        this.pendingFlip = { dir: Math.sign(this.airAngleAccum), airTime: this.airTime };
      }
      this.airTime = 0;
      this.airAngleAccum = 0;
    } else {
      this.airTime += dt;
      this.airAngleAccum += this.angVel * dt;
    }

    /* ---------- incidenti ---------- */
    if (!wrecked) {
      // la testa tocca terra = incidente immediato (niente attesa)
      if (headPen > 1) this.wreck('head');

      const inv = Math.abs(normAngle(this.angle)) > 2.0;
      if (inv && (this.grounded || anyPointContact)) this.invertedTime += dt;
      else this.invertedTime = 0;
      if (this.invertedTime > 0.35) this.wreck('inverted');
    }
  }

  wreck(cause) {
    this.wrecked = true;
    this.wreckCause = cause;
  }

  /* dati per HUD/audio */
  speedKmh() { return Math.hypot(this.vx, this.vy) / PX_PER_M * 3.6; }
  rpm01() {
    const s = this.spec;
    const om = (Math.abs(this.wheels[0].omega) + Math.abs(this.wheels[1].omega)) / 2;
    const base = clamp((om * s.wheelRadius) / s.maxSpeed, 0, 1);
    return clamp(base * 0.85 + (this.grounded ? 0 : 0.15), 0, 1);
  }

  /* ================= RENDER ================= */
  draw(ctx) {
    const s = this.spec;
    // ombra a terra: segue il profilo del terreno (sulle cime un'ellisse
    // rigida stonava), stroke spesso con estremità tonde
    const r = s.wheelBase * 0.85;
    ctx.save();
    ctx.globalAlpha = 0.15;
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(this.x - r, this.terrain.height(this.x - r) + 4);
    for (let x = this.x - r + 12; x <= this.x + r; x += 12) {
      ctx.lineTo(x, this.terrain.height(x) + 4);
    }
    ctx.stroke();
    ctx.restore();

    const car = this.spec.kind === 'car';
    if (car && SPRITES.ok('car_body') && SPRITES.ok('car_wheel')) {
      // sprite PNG: ammortizzatori → ruote → driver → corpo
      for (let i = 0; i < 2; i++) this.drawStrut(ctx, i);
      for (let i = 0; i < 2; i++) this.drawWheelSprite(ctx, i, 'car_wheel');
      if (SPRITES.ok('driver')) this.drawDriver(ctx);
      this.drawSpriteBody(ctx);
      return;
    }
    if (!car && BIKE_SLICE.names.every((n) => SPRITES.ok(n))) {
      // moto nuova: slice (ruote -> forcellone -> forcella -> corpo -> rider)
      this.drawBikeSlices(ctx);
      return;
    }
    // fallback procedurale (se una sprite manca). Auto: ammortizzatori →
    // carrozzeria → ruote (le molle si intravedono in estensione, come na'
    // vettura vera). Moto: le ruote DIETRO, così forcella e parafango
    // coprono gli pneumatici.
    if (car) {
      for (let i = 0; i < 2; i++) this.drawStrut(ctx, i);
      this.drawBody(ctx);
      for (let i = 0; i < 2; i++) this.drawWheel(ctx, i);
    } else {
      for (let i = 0; i < 2; i++) this.drawWheel(ctx, i);
      for (let i = 0; i < 2; i++) this.drawStrut(ctx, i);
      this.drawBody(ctx);
    }
  }

  drawBody(ctx) {
    if (this.spec.kind === 'car') this.drawCarBody(ctx);
    else this.drawBikeBody(ctx);
  }

  drawStrut(ctx, i) {
    const A = this.anchorWorld(i);
    const w = this.wheels[i];
    const dx = w.x - A.x, dy = w.y - A.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const px = -uy, py = ux;

    // astina dell'ammortizzatore
    ctx.strokeStyle = '#31353c';
    ctx.lineWidth = 5.5;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(w.x, w.y); ctx.stroke();

    // molla elicoidale gialla (coil-over): si VEDE comprimere e estendersi
    const coils = 6, amp = 6.5;
    ctx.strokeStyle = '#f5c542';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(A.x + ux * len * 0.10, A.y + uy * len * 0.10);
    for (let k = 1; k <= coils * 2; k++) {
      const tt = 0.10 + (0.72 * k) / (coils * 2);
      const side = k % 2 === 0 ? -1 : 1;
      ctx.lineTo(A.x + ux * len * tt + px * amp * side, A.y + uy * len * tt + py * amp * side);
    }
    ctx.lineTo(w.x - ux * len * 0.06, w.y - uy * len * 0.06);
    ctx.stroke();
  }

  drawWheel(ctx, i) {
    const s = this.spec;
    const w = this.wheels[i];
    const r = s.wheelRadius;
    ctx.save();
    ctx.translate(w.x, w.y);
    ctx.rotate(w.spinAngle);
    // pneumatico
    ctx.fillStyle = '#2e2e36';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); ctx.stroke();
    // battistrada
    ctx.strokeStyle = '#1c1c22';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, r - 4.5, 0, TAU); ctx.stroke();
    // cerchio
    ctx.fillStyle = '#dfe4ea';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.56, 0, TAU); ctx.fill(); ctx.stroke();
    // razze
    ctx.strokeStyle = '#5b636e';
    ctx.lineWidth = 3.4;
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * TAU;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.16, Math.sin(a) * r * 0.16);
      ctx.lineTo(Math.cos(a) * r * 0.52, Math.sin(a) * r * 0.52);
      ctx.stroke();
    }
    // mozzo
    ctx.fillStyle = '#444a52';
    ctx.beginPath(); ctx.arc(0, 0, r * 0.17, 0, TAU); ctx.fill();
    ctx.restore();
  }

  /* ---------- corpo e ruote in PNG ---------- */
  drawWheelSprite(ctx, i, name) {
    const img = SPRITES.imgs[name];
    const w = this.wheels[i];
    const dw = (this.spec.wheelRadius * 2) / 0.895;   // il pneumatico occupa ~89,5% della sprite
    ctx.save();
    ctx.translate(w.x, w.y);
    ctx.rotate(w.spinAngle);
    ctx.drawImage(img, -dw / 2, -dw / 2, dw, dw);
    ctx.restore();
  }

  drawSpriteBody(ctx) {
    const cfg = CAR_SPR;
    const img = SPRITES.imgs.car_body;
    const s = this.spec.wheelBase / cfg.axleDist;             // px sprite → px mondo
    const ay = this.spec.anchorY + this.spec.restLength - CAR_LIFT;   // linea assi in locale chassis
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.angle);
    ctx.drawImage(img, -cfg.ax * s, ay - cfg.ay * s, img.naturalWidth * s, img.naturalHeight * s);
    ctx.restore();
  }

  drawDriver(ctx) {
    // il busto vive DENTRO la finestra cockpit: il corpo (disegnato dopo)
    // la incornicia, così la testa non esce mai dalla texture dell'auto
    const img = SPRITES.imgs.driver;
    const s = this.spec.wheelBase / CAR_SPR.axleDist;
    const ay = this.spec.anchorY + this.spec.restLength - CAR_LIFT;   // segue il corpo sollevato
    const lx = (DRIVER.cx - CAR_SPR.ax) * s;
    const ly = ay + (DRIVER.cy - CAR_SPR.ay) * s;
    const ds = DRIVER.ds;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.angle);
    ctx.translate(lx, ly);
    ctx.rotate(-(this.lean || 0) * 0.035);
    ctx.drawImage(img, -DRIVER.hx * ds, -DRIVER.hy * ds, img.naturalWidth * ds, img.naturalHeight * ds);
    ctx.restore();
  }

  /* ---------- moto a slice: 5 pezzi + rider ---------- */
  /* Ordine di disegno (come nella reference): ruote -> forcellone -> forcella
     inferiore -> corpo -> rider. Ruote: spin attorno al proprio centro d'arte.
     Forcellone: rotazione rigida sul perno telaio. Forcella inferiore:
     traslazione telescopica lungo l'asse sterzo (il tubo scivola nella ghiera);
     se in estensione la slice rientra sotto la ghiera, un banda color tubo
     riempie il vuoto. Rider: lean rigido autour degli stivali (pedana). */
  drawBikeSlices(ctx) {
    const B = BIKE_SLICE, s = this.spec.wheelBase / B.axleDist;
    const ayLine = this.spec.anchorY + this.spec.restLength;  // linea assi = riposo ruote
    const PX = (p) => (p[0] - B.ax) * s;
    const PY = (p) => ayLine + (p[1] - B.ay) * s;
    const put = (name) => ctx.drawImage(SPRITES.imgs[name], -B.ax * s, ayLine - B.ay * s, 1024 * s, 1024 * s);

    for (let i = 0; i < 2; i++) {
      const w = this.wheels[i], wg = i ? B.wheelF : B.wheelR;
      ctx.save();
      ctx.translate(w.x, w.y);
      ctx.rotate(w.spinAngle);
      ctx.drawImage(SPRITES.imgs[i ? 'bike_s_wf' : 'bike_s_wr'], -wg[0] * s, -wg[1] * s, 1024 * s, 1024 * s);
      ctx.restore();
    }

    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.angle);

    // forcellone: ruota attorno al perno finche' l'estremo asse segue la ruota
    const pL = { x: PX(B.pivot), y: PY(B.pivot) };
    const rL = { x: PX(B.wheelR), y: PY(B.wheelR) };
    const cL = this.worldToLocal(this.wheels[0].x, this.wheels[0].y);
    const dA = normAngle(Math.atan2(cL.y - pL.y, cL.x - pL.x) - Math.atan2(rL.y - pL.y, rL.x - pL.x));
    ctx.save();
    ctx.translate(pL.x, pL.y); ctx.rotate(dA); ctx.translate(-pL.x, -pL.y);
    put('bike_s_arm');
    ctx.restore();

    // forcella inferiore: traslazione lungo l'asse sterzo = compressione ruota
    const fL = { x: PX(B.wheelF), y: PY(B.wheelF) };
    const wL = this.worldToLocal(this.wheels[1].x, this.wheels[1].y);
    const tele = (wL.x - fL.x) * B.forkAxis[0] + (wL.y - fL.y) * B.forkAxis[1];
    ctx.save();
    ctx.translate(tele * B.forkAxis[0], tele * B.forkAxis[1]);
    put('bike_s_fork');
    // estensione oltre la capsa (31px d'arte sopra la ghiera): riempi il vuoto
    const gap = tele / s - 31;
    if (gap > 0) {
      const r0 = { x: PX(B.ring), y: PY(B.ring) };
      const r1 = { x: r0.x + B.forkAxis[0] * gap * s, y: r0.y + B.forkAxis[1] * gap * s };
      ctx.lineCap = 'round';
      ctx.strokeStyle = OUTLINE; ctx.lineWidth = 58 * s;
      ctx.beginPath(); ctx.moveTo(r0.x, r0.y); ctx.lineTo(r1.x, r1.y); ctx.stroke();
      ctx.strokeStyle = '#efece4'; ctx.lineWidth = 46 * s;
      ctx.beginPath(); ctx.moveTo(r0.x, r0.y); ctx.lineTo(r1.x, r1.y); ctx.stroke();
    }
    ctx.restore();

    put('bike_s_body');

    // rider: lean rigido autour degli stivali (indietro gas, avanti freno)
    ctx.save();
    const bL = { x: PX(RIDER_S.foot), y: PY(RIDER_S.foot) };
    ctx.translate(bL.x, bL.y);
    ctx.rotate(-(this.lean || 0) * 0.035);
    ctx.translate(-bL.x, -bL.y);
    put('rider_s');
    ctx.restore();

    ctx.restore();
  }

  /* ---------- body: berlina (fallback procedurale) ---------- */
  drawCarBody(ctx) {
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.angle);
    ctx.lineJoin = 'round';

    // roll cage (tubo dietro il posto)
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(-38, -10);
    ctx.lineTo(-33, -40);
    ctx.quadraticCurveTo(-8, -56, 18, -40);
    ctx.lineTo(24, -10);
    ctx.stroke();
    ctx.strokeStyle = '#d8dde3';
    ctx.lineWidth = 5;
    ctx.stroke();

    // pilota
    ctx.fillStyle = '#4a90d9';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 3;
    roundRectPath(ctx, -18, -28, 17, 18, 5);
    ctx.fill(); ctx.stroke();
    // casco
    ctx.fillStyle = '#3b82c4';
    ctx.beginPath(); ctx.arc(-8, -34, 9, 0, TAU); ctx.fill(); ctx.stroke();
    // visor
    ctx.fillStyle = '#cfe8ff';
    roundRectPath(ctx, -4, -38, 7, 7, 2.5);
    ctx.fill();

    // corpo vettura
    ctx.fillStyle = this.spec.color;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-72, 2);
    ctx.quadraticCurveTo(-76, -12, -62, -14);
    ctx.lineTo(-30, -16);
    ctx.lineTo(30, -14);
    ctx.quadraticCurveTo(58, -12, 70, -4);
    ctx.quadraticCurveTo(78, 0, 74, 10);
    ctx.lineTo(66, 18);
    ctx.quadraticCurveTo(0, 24, -64, 18);
    ctx.quadraticCurveTo(-74, 14, -72, 2);
    ctx.closePath();
    ctx.fill(); ctx.stroke();

    // striatura decorativa
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    roundRectPath(ctx, -58, -10, 52, 8, 4);
    ctx.fill();

    // faro
    ctx.fillStyle = '#ffe08a';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(66, 0, 5.5, 0, TAU); ctx.fill(); ctx.stroke();

    // numero sulla portiera
    ctx.fillStyle = '#fff6e0';
    ctx.beginPath(); ctx.arc(14, 2, 9.5, 0, TAU); ctx.fill();
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = 2.2; ctx.stroke();
    ctx.fillStyle = OUTLINE;
    ctx.font = 'bold 12px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('7', 14, 3);

    // scarico
    ctx.fillStyle = '#7d848d';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.5;
    roundRectPath(ctx, -82, 2, 12, 8, 3);
    ctx.fill(); ctx.stroke();

    ctx.restore();
  }

  /* ---------- body: trial bike ---------- */
  drawBikeBody(ctx, skipRider) {
    const s = this.spec;
    const lx = this.lean; // spostamento inerziale del rider
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.angle);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    /* --- forcella anteriore: dal cannotto al perno ruota --- */
    ctx.strokeStyle = '#cfd6dd';
    ctx.lineWidth = 5.5;
    ctx.beginPath(); ctx.moveTo(23, -24); ctx.lineTo(35, 22); ctx.stroke();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(23, -24); ctx.lineTo(35, 22); ctx.stroke();

    /* --- parafango anteriore --- */
    ctx.fillStyle = s.color;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(24, -14);
    ctx.quadraticCurveTo(40, -12, 46, 0);
    ctx.lineTo(41, 2);
    ctx.quadraticCurveTo(36, -8, 24, -9);
    ctx.closePath();
    ctx.fill(); ctx.stroke();

    /* --- corpo: coda, sella, serbatoio, sterzo --- */
    ctx.fillStyle = s.color;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-38, -14);           // coda
    ctx.lineTo(-16, -19);           // sella
    ctx.lineTo(0, -23);             // serbatoio
    ctx.lineTo(20, -27);            // sterzo
    ctx.lineTo(30, -18);            // platezza ant.
    ctx.lineTo(22, -12);
    ctx.lineTo(4, -9);              // pancia serbatoio
    ctx.lineTo(-14, -9);
    ctx.lineTo(-34, -8);            // fondo coda
    ctx.closePath();
    ctx.fill(); ctx.stroke();

    // sella (striscia scura)
    ctx.fillStyle = '#3a3f47';
    ctx.beginPath();
    ctx.moveTo(-34, -13);
    ctx.lineTo(-16, -18);
    ctx.lineTo(-2, -21);
    ctx.lineTo(-2, -17);
    ctx.lineTo(-16, -14);
    ctx.lineTo(-33, -9);
    ctx.closePath();
    ctx.fill();

    // parafango posteriore
    ctx.fillStyle = s.color;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-30, -10);
    ctx.quadraticCurveTo(-44, -8, -50, 2);
    ctx.lineTo(-45, 4);
    ctx.quadraticCurveTo(-40, -4, -29, -5);
    ctx.closePath();
    ctx.fill(); ctx.stroke();

    /* --- motore --- */
    ctx.fillStyle = '#565c64';
    roundRectPath(ctx, -13, -8, 22, 17, 4);
    ctx.fill();
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = 2.5; ctx.stroke();
    // alette
    ctx.strokeStyle = '#3a3f47'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-9, -4); ctx.lineTo(5, -4);
    ctx.moveTo(-9, 0); ctx.lineTo(5, 0);
    ctx.moveTo(-9, 4); ctx.lineTo(5, 4);
    ctx.stroke();

    /* --- tubo di scarico + silenziatore --- */
    ctx.strokeStyle = '#9aa0a8';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-6, 2);
    ctx.quadraticCurveTo(-20, 8, -30, 0);
    ctx.stroke();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = '#7d848d';
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = 2.2;
    roundRectPath(ctx, -40, -4, 12, 7, 3);
    ctx.fill(); ctx.stroke();

    /* --- manubrio + impugnature --- */
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(21, -26); ctx.lineTo(17, -33); ctx.stroke();

    /* ---- rider ---- */
    if (skipRider) { ctx.restore(); return; }   // con sprite pilota: niente figure procedurali
    // gamba (ginocchia piegate, piede sulla pedana)
    ctx.strokeStyle = '#2c3e50';
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(-12 + lx * 0.4, -18);
    ctx.lineTo(-2, -6);
    ctx.lineTo(1, 4);
    ctx.stroke();
    // torso
    ctx.strokeStyle = '#e74c3c';
    ctx.lineWidth = 8.5;
    ctx.beginPath();
    ctx.moveTo(-12 + lx * 0.4, -19);
    ctx.lineTo(-1 + lx, -40);
    ctx.stroke();
    // braccio verso il manubrio
    ctx.strokeStyle = '#e74c3c';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(-1 + lx, -38);
    ctx.lineTo(9 + lx * 0.6, -33);
    ctx.lineTo(17, -32);
    ctx.stroke();
    // casco
    ctx.fillStyle = '#e85621';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(3 + lx, -48, 9.5, 0, TAU); ctx.fill(); ctx.stroke();
    // visor
    ctx.fillStyle = '#cfe8ff';
    roundRectPath(ctx, 7 + lx, -52, 7, 7, 2.5);
    ctx.fill();

    ctx.restore();
  }
}

/* Self-load dei pezzi "a slice" della moto nuova: non passano da SPRITES.load
   (che tiene i contatori per il set vecchio e non va toccato); finche' gli
   Image non sono pronti il game ripiega sul disegno procedurale. */
for (const n of BIKE_SLICE.names) {
  const im = new Image();
  im.src = 'assets/' + n + '.png';
  SPRITES.imgs[n] = im;
}
