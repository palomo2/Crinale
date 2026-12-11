'use strict';
/* =====================================================
   CRINALE — audio (WebAudio, asset base64 zero fetch)
   Motore: sample reale in loop (js/engine_loops.js,
   generato da tools/make_engine_loop.py) con playbackRate
   modulato dai giri + lowpass sul gas. Se un mezzo non ha
   sample (o il decode fallisce), fallback alla sintesi a
   oscillator: 2 oscillator sfalsati → lowpass → gain.
   rpm01 ∈ [0,1], throttle ∈ [0,1].
   ===================================================== */

const AudioSys = {
  ctx: null,
  started: false,
  muted: false,
  master: null,
  eng: null,          // { osc1, osc2, filter, gain } — catena di fallback
  noiseBuf: null,
  sampleBufs: null,   // { kind: AudioBuffer } decodificati da ENGINE_LOOPS
  sampNodes: {},      // { kind: { src, filter, gain } } creati al bisogno

  /* va chiamato al primo gesto utente (policy autoplay) */
  init() {
    if (this.started) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();

    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 1;
    this.master.connect(this.ctx.destination);

    // --- catena motore ---
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'square';
    osc2.detune.value = 11;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 500;
    filter.Q.value = 2.5;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    osc1.start();
    osc2.start();
    this.eng = { osc1, osc2, filter, gain };

    // --- buffer rumore (per atterraggi) ---
    const len = this.ctx.sampleRate * 0.4;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    this._loadSamples();
    this.started = true;
  },

  /* Decodifica i loop da ENGINE_LOOPS (base64 dentro il JS: nessun fetch,
     compatibile file://). Asincrono: finché il decode non è pronto il motore
     suona sintetizzato — mai rottura se l'asset manca o è corrotto. */
  _loadSamples() {
    const loops = window.ENGINE_LOOPS;
    if (!loops) return;
    this.sampleBufs = {};
    for (const kind of Object.keys(loops)) {
      const uri = loops[kind];
      try {
        const bin = atob(uri.slice(uri.indexOf(',') + 1));
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        this.ctx.decodeAudioData(bytes.buffer).then(
          (buf) => { this.sampleBufs[kind] = buf; },
          () => {}   // decode fallito: resta la sintesi
        );
      } catch (e) { /* asset malformato: resta la sintesi */ }
    }
  },

  /* Nodo sorgente in loop per un mezzo (creato al primo uso). */
  _sampleNode(kind) {
    let s = this.sampNodes[kind];
    if (s) return s;
    const src = this.ctx.createBufferSource();
    src.buffer = this.sampleBufs[kind];
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 800;
    filter.Q.value = 0.8;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter); filter.connect(gain); gain.connect(this.master);
    src.start();
    s = this.sampNodes[kind] = { src, filter, gain };
    return s;
  },

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  },

  setMuted(m) {
    this.muted = m;
    if (this.master) {
      this.master.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.02);
    }
  },

  /* aggiornamento continuo del motore */
  updateEngine(rpm01, throttle, kind, active) {
    if (!this.started || !this.eng) return;
    const t = this.ctx.currentTime;
    rpm01 = clamp(rpm01, 0, 1.2);
    const r = clamp(rpm01, 0, 1);

    // --- percorso sample (preferito quando il loop del mezzo è decodificato)
    if (this.sampleBufs && this.sampleBufs[kind]) {
      const s = this._sampleNode(kind);
      // il sample "gira" più veloce dei giri: 0.72x al minimo → ~1.6x in
      // redline (per uno stile arcade il chipmunk ai regimi alti è accettabile)
      s.src.playbackRate.setTargetAtTime(0.72 + r * 0.85 + throttle * 0.06, t, 0.06);
      s.filter.frequency.setTargetAtTime(500 + rpm01 * 2200 + throttle * 900, t, 0.06);
      const vol = active ? 0.20 + throttle * 0.18 + r * 0.05 : 0;
      s.gain.gain.setTargetAtTime(vol, t, 0.07);
      // la sintesi resta zitta: il sample è l'unica voce del motore
      this.eng.gain.gain.setTargetAtTime(0, t, 0.05);
      return;
    }

    // --- fallback sintetizzato ---
    const e = this.eng;
    const base = kind === 'bike' ? 72 : 50;
    const range = kind === 'bike' ? 200 : 145;
    const f = base + rpm01 * range + throttle * 12;

    e.osc1.frequency.setTargetAtTime(f, t, 0.04);
    e.osc2.frequency.setTargetAtTime(f * 0.5, t, 0.04); // sub-ottava: corpo
    e.filter.frequency.setTargetAtTime(320 + rpm01 * 1500 + throttle * 500, t, 0.05);

    const vol = active ? 0.030 + throttle * 0.065 + rpm01 * 0.020 : 0;
    e.gain.gain.setTargetAtTime(vol, t, 0.06);
  },

  /* "tombo" da atterraggio: raffica di rumore filtrata */
  thud(intensity) {
    if (!this.started || !this.noiseBuf) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 160 + intensity * 220;
    const g = this.ctx.createGain();
    const v = clamp(0.10 + intensity * 0.30, 0, 0.5);
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16 + intensity * 0.1);
    src.connect(lp); lp.connect(g); g.connect(this.master);
    src.start(t);
    src.stop(t + 0.35);
  },

  /* jingle breve per flip/trick */
  chirp(up = true) {
    if (!this.started) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'triangle';
    const g = this.ctx.createGain();
    o.frequency.setValueAtTime(up ? 420 : 500, t);
    o.frequency.exponentialRampToValueAtTime(up ? 780 : 300, t + 0.14);
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + 0.22);
  },
};
