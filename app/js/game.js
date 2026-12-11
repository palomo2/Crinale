'use strict';
/* =====================================================
   CRINALE — orchestratore: loop, input, camera, HUD
   ===================================================== */

(() => {
  /* ---------- DOM ---------- */
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const $ = (id) => document.getElementById(id);
  const elMenu = $('menu'), elHud = $('hud'), elWreck = $('wreck'), elPause = $('pause');
  const elTune = $('tunePanel'), elTouch = $('touchControls');
  const hudDist = $('hudDist'), hudSpeed = $('hudSpeed'), hudBest = $('hudBest');
  const wreckTitle = $('wreckTitle'), wreckInfo = $('wreckInfo');
  const btnMute = $('btnMute');

  /* ---------- stato di gioco ---------- */
  const G = {
    state: 'menu',            // menu | play | paused
    vehicleKind: 'car',
    specs: {
      car: JSON.parse(JSON.stringify(SPEC_DEFAULTS.car)),
      bike: JSON.parse(JSON.stringify(SPEC_DEFAULTS.bike)),
    },
    terrain: new Terrain(42),       // terrain del menu (sfondo)
    menuTerrain: new Terrain(42),
    vehicle: null,
    particles: new Particles(),
    popups: [],
    camX: 0, camY: 0, S: 1,
    w: 0, h: 0, dpr: 1,
    time: 0, acc: 0, timeScale: 1, shake: 0,
    distance: 0,
    best: { car: 0, bike: 0 },
    input: { gas: false, brake: false },
    wrecked: false, wreckShown: false, wreckTimer: 0,
    smokeTimer: 0, dustTimer: 0,
  };

  /* ---------- record persistiti ---------- */
  try {
    const b = JSON.parse(localStorage.getItem('crinale.best') || localStorage.getItem('trialrush.best') || '{}');
    if (typeof b.car === 'number') G.best.car = b.car;
    if (typeof b.bike === 'number') G.best.bike = b.bike;
  } catch (e) { /* storage non disponibile */ }
  function saveBest() {
    try { localStorage.setItem('crinale.best', JSON.stringify(G.best)); } catch (e) {}
  }

  /* ---------- sprite PNG: caricate in background, fallback procedurale ---------- */
  SPRITES.load(['car_body', 'car_wheel', 'driver', 'dirt_tile',
                'tree_a', 'tree_b', 'cloud_a', 'cloud_b', 'hills_far', 'hills_near',
                'bush_a', 'bush_b', 'flower_a', 'flower_b', 'rock_a', 'rock_b']);

  /* ---------- resize / DPR ---------- */
  function resize() {
    G.dpr = Math.min(window.devicePixelRatio || 1, 2);
    G.w = window.innerWidth;
    G.h = window.innerHeight;
    canvas.width = Math.round(G.w * G.dpr);
    canvas.height = Math.round(G.h * G.dpr);
    G.S = clamp(G.h / 720, 0.55, 1.35);
  }
  window.addEventListener('resize', resize);
  resize();

  /* ---------- popup volanti ---------- */
  function addPopup(x, y, text, color, size) {
    G.popups.push({ x, y, text, color: color || '#fff', size: size || 26, life: 1.5, maxLife: 1.5 });
  }
  function drawPopups() {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const p of G.popups) {
      const a = clamp(p.life / 0.45, 0, 1);
      ctx.globalAlpha = a;
      ctx.font = 'bold ' + p.size + 'px "Trebuchet MS", sans-serif';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 6;
      ctx.strokeText(p.text, p.x, p.y);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- avvio / fine corsa ---------- */
  function startGame(kind) {
    G.vehicleKind = kind;
    G.terrain = new Terrain(1 + Math.floor(Math.random() * 1e6));
    G.vehicle = new Vehicle(G.specs[kind], G.terrain);
    G.distance = 0;
    G.particles.clear();
    G.popups.length = 0;
    G.wrecked = false; G.wreckShown = false; G.wreckTimer = 0; G.timeScale = 1;
    G.input.gas = false; G.input.brake = false;   // niente input "inceppato" tra una partita e l'altra
    G.acc = 0;
    G.camX = G.vehicle.x;
    G.camY = G.vehicle.y - 55;
    G.state = 'play';
    elMenu.classList.add('hidden');
    elHud.classList.remove('hidden');
    elWreck.classList.add('hidden');
    elPause.classList.add('hidden');
    if (matchMedia('(pointer: coarse)').matches) elTouch.classList.remove('hidden');
    addPopup(G.vehicle.x, G.vehicle.y - 110, 'VIA! → per gas', '#fff6e0', 28);
    AudioSys.init(); AudioSys.resume();
  }

  function respawn() {
    const v = G.vehicle;
    if (!v) return;
    v.reset(v.x);
    G.wrecked = false; G.wreckShown = false; G.wreckTimer = 0; G.timeScale = 1;
    G.input.gas = false; G.input.brake = false;   // niente input "inceppato" tra una partita e l'altra
    G.acc = 0;
    elWreck.classList.add('hidden');
    addPopup(v.x, v.y - 110, 'Riprova!', '#7ed957', 26);
  }

  function showWreck() {
    G.wreckShown = true;
    const v = G.vehicle;
    wreckTitle.textContent = v.wreckCause === 'inverted' ? 'Testa in giù!' : 'Testa toccata!';
    const d = Math.floor(G.distance);
    const b = Math.floor(Math.max(G.best[G.vehicleKind], d));
    wreckInfo.textContent = 'Sei arrivato a ' + d + ' m  ·  Record: ' + b + ' m';
    elWreck.classList.remove('hidden');
  }

  function toMenu() {
    saveBest();
    G.state = 'menu';
    G.vehicle = null;
    G.particles.clear();
    G.popups.length = 0;
    elMenu.classList.remove('hidden');
    elHud.classList.add('hidden');
    elWreck.classList.add('hidden');
    elPause.classList.add('hidden');
    elTouch.classList.add('hidden');
    elTune.classList.add('hidden');
    AudioSys.updateEngine(0, 0, G.vehicleKind, false);
  }

  function togglePause() {
    if (G.state === 'play') {
      G.state = 'paused';
      elPause.classList.remove('hidden');
      AudioSys.updateEngine(0, 0, G.vehicleKind, false);
    } else if (G.state === 'paused') {
      G.state = 'play';
      elPause.classList.add('hidden');
    }
  }

  /* ---------- input tastiera ---------- */
  const GAS_KEYS = new Set(['ArrowRight', 'KeyD', 'ArrowUp', 'KeyW']);
  const BRAKE_KEYS = new Set(['ArrowLeft', 'KeyA', 'ArrowDown', 'KeyS']);

  window.addEventListener('keydown', (e) => {
    if (e.repeat) {
      if (GAS_KEYS.has(e.code) || BRAKE_KEYS.has(e.code)) e.preventDefault();
      return;
    }
    AudioSys.init(); AudioSys.resume();
    if (GAS_KEYS.has(e.code)) { G.input.gas = true; e.preventDefault(); }
    if (BRAKE_KEYS.has(e.code)) { G.input.brake = true; e.preventDefault(); }
    switch (e.code) {
      case 'KeyR': if (G.state === 'play') respawn(); break;
      case 'KeyP': if (G.state === 'play' || G.state === 'paused') togglePause(); break;
      case 'Escape':
        if (G.state === 'play') togglePause();
        else if (G.state === 'paused') togglePause();
        break;
      case 'KeyM': toggleMute(); break;
      case 'KeyT': toggleTune(); break;
    }
  });
  window.addEventListener('keyup', (e) => {
    if (GAS_KEYS.has(e.code)) G.input.gas = false;
    if (BRAKE_KEYS.has(e.code)) G.input.brake = false;
  });
  window.addEventListener('blur', () => { G.input.gas = false; G.input.brake = false; });

  /* ---------- input touch ---------- */
  function bindTouch(el, prop) {
    const on = (e) => { e.preventDefault(); G.input[prop] = true; el.classList.add('pressed'); AudioSys.init(); AudioSys.resume(); };
    const off = (e) => { e.preventDefault(); G.input[prop] = false; el.classList.remove('pressed'); };
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
    el.addEventListener('pointerleave', off);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  bindTouch($('touchGas'), 'gas');
  bindTouch($('touchBrake'), 'brake');

  /* ---------- pulsanti UI ---------- */
  $('cardCar').addEventListener('click', () => startGame('car'));
  $('cardBike').addEventListener('click', () => startGame('bike'));
  $('btnRespawn').addEventListener('click', respawn);
  $('btnResume').addEventListener('click', togglePause);
  $('btnMenu').addEventListener('click', toMenu);
  $('btnRestart').addEventListener('click', () => { if (G.state === 'play') respawn(); });
  $('btnTune').addEventListener('click', toggleTune);
  $('btnTuneClose').addEventListener('click', () => elTune.classList.add('hidden'));
  $('btnTuneReset').addEventListener('click', resetTune);
  btnMute.addEventListener('click', toggleMute);

  function toggleMute() {
    AudioSys.init();
    AudioSys.setMuted(!AudioSys.muted);
    btnMute.textContent = AudioSys.muted ? '🔇' : '🔊';
  }

  /* ---------- pannello taratura ---------- */
  const TUNE_DEFS = [
    { key: 'stiffness',    label: 'Molla (rigidità)',        min: 30,   max: 220,   step: 1 },
    { key: 'dampComp',     label: 'Smorzamento compressione', min: 0,  max: 20,    step: 0.1 },
    { key: 'dampReb',      label: 'Smorzamento rimbalzo',    min: 0,   max: 26,    step: 0.1 },
    { key: 'engineTorque', label: 'Potenza motore',          min: 3000, max: 22000, step: 100 },
    { key: 'grip',         label: 'Grip gomma',              min: 0.5,  max: 2.2,   step: 0.05 },
    { key: 'airTorque',    label: 'Controllo in aria',       min: 0,    max: 30000, step: 500 },
  ];

  function buildTune() {
    const box = $('tuneSliders');
    box.innerHTML = '';
    for (const def of TUNE_DEFS) {
      const row = document.createElement('div');
      row.className = 'tune-row';
      const lab = document.createElement('label');
      const name = document.createElement('span');
      name.textContent = def.label;
      const val = document.createElement('span');
      val.textContent = '';
      lab.append(name, val);
      const inp = document.createElement('input');
      inp.type = 'range';
      inp.min = def.min; inp.max = def.max; inp.step = def.step;
      inp.dataset.key = def.key;
      inp.addEventListener('input', () => {
        G.specs[G.vehicleKind][def.key] = parseFloat(inp.value);
        val.textContent = inp.value;
      });
      row.append(lab, inp);
      box.append(row);
    }
    refreshTune();
  }
  function refreshTune() {
    const spec = G.specs[G.vehicleKind];
    for (const inp of $('tuneSliders').querySelectorAll('input')) {
      inp.value = spec[inp.dataset.key];
      const span = inp.parentElement.querySelector('label span:last-child');
      if (span) span.textContent = inp.value;
    }
  }
  function toggleTune() {
    if (elTune.classList.contains('hidden')) {
      buildTune();
      elTune.classList.remove('hidden');
    } else {
      elTune.classList.add('hidden');
    }
  }
  function resetTune() {
    const d = SPEC_DEFAULTS[G.vehicleKind];
    for (const def of TUNE_DEFS) G.specs[G.vehicleKind][def.key] = d[def.key];
    refreshTune();
  }

  /* ---------- anteprime menu ---------- */
  const previews = [];
  function makePreview(canvasId, spec) {
    const cv = $(canvasId);
    const d = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = 220 * d; cv.height = 120 * d;
    const c = cv.getContext('2d');
    c.scale(d, d);
    const t = new Terrain(5);
    const veh = new Vehicle(spec, t);
    // settle iniziale: la sospensione si comprime a riposo
    for (let i = 0; i < 720; i++) veh.step(1 / 240, {});
    return { c, veh, t, d };
  }
  function drawPreview(p) {
    const c = p.c;
    c.setTransform(p.d, 0, 0, p.d, 0, 0);
    c.clearRect(0, 0, 220, 120);
    c.fillStyle = '#e8f6ff';
    c.fillRect(0, 0, 220, 120);
    c.save();
    c.translate(110, 76);
    c.scale(0.55, 0.55);
    p.t.drawGround(c, -210, 210, 160);
    p.veh.draw(c);
    c.restore();
  }

  /* ---------- logica di frame (gioco) ---------- */
  function gameLogic(dt) {
    const v = G.vehicle;
    const spec = v.spec;

    // distanza
    const dM = v.x / PX_PER_M;
    if (dM > G.distance) G.distance = dM;
    if (G.distance > G.best[G.vehicleKind]) G.best[G.vehicleKind] = G.distance;

    // atterraggio
    if (v.lastLanding) {
      const L = v.lastLanding;
      v.lastLanding = null;
      G.particles.dust(L.x, L.y, Math.round(4 + L.strength * 12), 0.6 + L.strength);
      AudioSys.thud(L.strength);
      // shake d'atterraggio: forte ma breve — sopra una certa soglia il
      // jitter random sembrava una "vibrazione" invece di un impatto
      G.shake = Math.min(G.shake + L.strength * 7, 10);
      if (v.lastAirTime > 1.15) {
        addPopup(v.x, v.y - 95, 'BIG AIR!', '#ffd23e', 30);
        AudioSys.chirp(true);
      }
      v.lastAirTime = 0;
    }

    // flip completato
    if (v.pendingFlip) {
      const f = v.pendingFlip;
      v.pendingFlip = null;
      addPopup(v.x, v.y - 105, f.dir > 0 ? 'FRONT FLIP!' : 'BACK FLIP!', '#7ed957', 30);
      AudioSys.chirp(f.dir < 0);
    }

    // polvere da slittamento
    G.dustTimer -= dt;
    if (G.dustTimer <= 0) {
      for (const wh of v.wheels) {
        if (wh.onGround && Math.abs(wh.slip) > 150) {
          const cx = wh.x - wh.n.x * spec.wheelRadius;
          const cy = wh.y - wh.n.y * spec.wheelRadius;
          G.particles.dust(cx, cy, 2, 0.7, -Math.sign(wh.slip));
          G.dustTimer = 0.03;
          break;
        }
      }
    }

    // fumo di scarico
    G.smokeTimer -= dt;
    if (G.input.gas && !v.wrecked && G.smokeTimer <= 0) {
      const e = v.localToWorld(spec.exhaustLocal.x, spec.exhaustLocal.y);
      const co = Math.cos(v.angle), si = Math.sin(v.angle);
      G.particles.smoke(e.x, e.y, v.vx * 0.25 - co * 70, v.vy * 0.25 - si * 70 - 25);
      G.smokeTimer = 0.055;
    }

    G.particles.update(dt);

    // popup
    for (let i = G.popups.length - 1; i >= 0; i--) {
      const p = G.popups[i];
      p.life -= dt;
      p.y -= 46 * dt;
      if (p.life <= 0) G.popups.splice(i, 1);
    }

    // shake
    G.shake *= Math.exp(-6 * dt);
    if (G.shake < 0.2) G.shake = 0;

    // camera
    const la = clamp(v.vx * 0.3, -60, 250);
    G.camX = dampLerp(G.camX, v.x + la, 5, dt);
    G.camY = dampLerp(G.camY, v.y - 55, 3.4, dt);

    // audio motore
    AudioSys.updateEngine(v.rpm01(), G.input.gas && !v.wrecked ? 1 : 0, spec.kind, true);

    // --- flusso incidente ---
    if (v.wrecked && !G.wrecked) {
      G.wrecked = true;
      G.wreckTimer = 0;
      G.timeScale = 0.35;
      G.particles.debris(v.x, v.y - 20, 14);
      AudioSys.thud(1);
      G.shake = 16;
      saveBest();
    }
    if (G.wrecked) {
      G.wreckTimer += dt;
      if (G.wreckTimer > 0.55) G.timeScale = 1;
      if (G.wreckTimer > 1.15 && !G.wreckShown) showWreck();
    }

    updateHUD();
  }

  /* ---------- HUD ---------- */
  let cDist = '', cSpd = '', cBest = '';
  function updateHUD() {
    const v = G.vehicle;
    const d = Math.floor(G.distance) + ' m';
    if (d !== cDist) { hudDist.textContent = d; cDist = d; }
    const s = String(Math.round(v.speedKmh()));
    if (s !== cSpd) { hudSpeed.textContent = s; cSpd = s; }
    const b = Math.floor(G.best[G.vehicleKind]) + ' m';
    if (b !== cBest) { hudBest.textContent = b; cBest = b; }
  }

  /* ---------- render ---------- */
  function render() {
    const terrain = G.state === 'menu' ? G.menuTerrain : G.terrain;
    ctx.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
    terrain.drawSky(ctx, G.w, G.h);
    terrain.drawClouds(ctx, G.w, G.h, G.camX, G.time);
    terrain.drawParallax(ctx, G.w, G.h, G.camX, G.camY);

    // world space
    ctx.save();
    const shx = (Math.random() - 0.5) * G.shake;
    const shy = (Math.random() - 0.5) * G.shake;
    ctx.translate(G.w / 2 - G.camX * G.S + shx, G.h / 2 - G.camY * G.S + shy);
    ctx.scale(G.S, G.S);
    const x0 = G.camX - G.w / (2 * G.S);
    const x1 = G.camX + G.w / (2 * G.S);
    const yBot = G.camY + G.h / (2 * G.S) + 120;
    terrain.drawGround(ctx, x0, x1, yBot);
    if (G.vehicle) {
      G.particles.draw(ctx);
      G.vehicle.draw(ctx);
      drawPopups();
    }
    ctx.restore();
  }

  /* ---------- loop principale ---------- */
  const SUB = 1 / 240;
  let lastT = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - lastT) / 1000;
    lastT = now;
    dt = Math.min(dt, 0.05);
    G.time += dt;

    if (G.state === 'play' && G.vehicle) {
      G.acc += dt * G.timeScale;
      let n = 0;
      while (G.acc >= SUB && n < 60) {
        G.vehicle.step(SUB, G.input);
        G.acc -= SUB;
        n++;
      }
      if (n >= 60) G.acc = 0;   // safeguard: troppi substep, salta
      gameLogic(dt);
    } else if (G.state === 'menu') {
      // sfondo che scorre lentamente + anteprime veicoli
      G.camX += 26 * dt;
      G.camY = dampLerp(G.camY, G.menuTerrain.height(G.camX) - 150, 2, dt);
      for (const p of previews) drawPreview(p);
    }
    // 'paused': scena congelata, solo render

    render();
  }

  /* ---------- avvio ---------- */
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && G.state === 'play') togglePause();
  });
  window.addEventListener('pagehide', saveBest);

  previews.push(makePreview('previewCar', G.specs.car));
  previews.push(makePreview('previewBike', G.specs.bike));
  G.camY = G.menuTerrain.height(0) - 150;
  window.__CR = G;   // hook di debug (console): stato di gioco live
  requestAnimationFrame(frame);
})();
