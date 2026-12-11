'use strict';
/* =====================================================
   CRINALE — loader sprite PNG
   Le immagini stanno in assets/ (generate con un modello
   e pulite da tools/process_assets.py: fondo rimosso,
   ridimensionate, cuciture sistemate).
   Se una sprite manca il gioco ripiega sul disegno
   procedurale: nessuna rottura possibile.
   ===================================================== */

const SPRITES = {
  imgs: {},
  total: 0,
  loaded: 0,
  failed: 0,

  load(names, onDone) {
    this.total = names.length;
    const step = () => {
      if (this.loaded + this.failed >= this.total && onDone) onDone(this);
    };
    for (const n of names) {
      const im = new Image();
      im.onload = () => { this.loaded++; step(); };
      im.onerror = () => { this.failed++; step(); };
      im.src = 'assets/' + n + '.png';
      this.imgs[n] = im;
    }
  },

  ok(n) {
    const im = this.imgs[n];
    return !!(im && im.complete && im.naturalWidth > 0);
  },
};