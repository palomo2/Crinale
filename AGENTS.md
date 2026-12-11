# AGENTS.md — istruzioni per le sessioni di lavoro

Note operative per chi (umano o agente) lavora su questo repository.
Progetto, comandi di gioco e avvio: `README.md`.
Pipeline arte/veicoli (procedura completa): `docs/nuovo-veicolo.md`.

## Lingua e stile

- **Rispondere sempre in italiano**; UI, popup e HUD del gioco sono in italiano.
- Regola dell'utente: **al massimo 1–2 file modificati per turno**, una cosa alla
  volta, risposte concise. Più richieste insieme → in sequenza, separate e verificabili.
- **Non committare di iniziativa**: l'utente verifica il risultato e dice quando committare.

## Layout

- `app/` — **il gioco** (web root): `index.html`, `manifest.json` + `sw.js`
  (PWA installabile e giocabile offline), `css/`, `js/`, `assets/` (solo PNG).
  È autoconsistente: pubblicare online = caricarne il contenuto, niente altro.
- `tools/` — script Python per generare gli asset. `tools/assets_raw/` (~106 MB)
  contiene le sorgenti ed è **versionato di proposito**.
- `docs/` — guide operative.

## Architettura (vincoli duri)

- **Niente build, niente server**: `<script>` in ordine classico, deve girare da
  `file://`. Non introdurre `fetch`/XHR/ES modules/JSON locale: su `file://` il
  CORS blocca. Le coordinate d'arte viaggiano come costanti JS.
- **L'audio non ha file**: i loop motore sono base64 in `app/js/engine_loops.js`
  (generato da `tools/make_engine_loop.py`) e `audio.js` li decodifica.
- Le sprite si caricano con `SPRITES.load` (contatori per il set base) oppure, per
  le slice della moto, col **self-loader in coda a `vehicles.js`** (scrive in
  `SPRITES.imgs` senza toccare i contatori). Se un'immagine manca il gioco ripiega
  sul disegno procedurale: non deve mai rompersi.
- Hook di debug: `window.__CR` = stato di gioco live (in `game.js`).
- **PWA**: `manifest.json` (nome, icone, fullscreen) + `sw.js` (shell
  precaricata, fetch network-first con ripiego sulla cache). Il service worker
  si registra **solo** su https/localhost (guardia in `index.html`): da
  `file://` non si installa e non va tentato.

## Verifica in browser

- Gioco: `app/index.html` via `file://` in un tab dell'utente (può giocarci lui:
  non sorprenderti se lo stato cambia da solo).
- Spawnare un mezzo senza menu (console/evaluate):
  `G.vehicleKind='bike'; G.terrain=new Terrain(n); G.vehicle=new Vehicle(SPEC_DEFAULTS.bike, G.terrain); G.state='play';`
  + nascondere `#menu`, mostrare `#hud`.
- **Il tab va in pausa da solo quando perde focus** (`visibilitychange` →
  `togglePause`): se la fisica sembra congelata (speed 0, mezzo immobile) controllare
  `G.state === 'paused'` e riprendere (click `#btnResume`, o `G.state='play'` +
  nascondere `#pause`).
- Se l'input sintetizzato fallisce ("input target changed") con un overlay in focus:
  usare evaluate + `element.click()`.
- Screenshot dopo ogni modifica visiva: i problemi di slice si vedono subito.

## Ambiente

- Windows, **PowerShell**: niente `&&`; per python complesso scrivere un file `.py`
  invece di inline con quote annidate.
- Python 3.12 con **Pillow + scipy** (servono solo ai tool in `tools/`).
  **node non è installato**.
- Scratch per estrazioni: `%TEMP%\opencode` (nessun percorso utente hard-coded).

## Comandi utili

I tool si eseguono **da qualsiasi cartella**: i percorsi sono ancorati a `__file__`.

- `python tools/process_assets.py` — keying del fondo magenta → `app/assets/`
- `python tools/slice_bike.py` — slice moto + anteprima `tools/preview/assembled.png`
- `python tools/make_engine_loop.py <mp3> --key <mezzo>` → `app/js/engine_loops.js`
- `python tools/check_engine_asset.py` — verifica i data-URI OGG
- `python tools/measure_sprite.py` — probe di misura coordinate

## Trappe da non riaprire

Il dettaglio e la procedura completa stanno in `docs/nuovo-veicolo.md`.

- `tools/assets_raw/` è versionato di proposito: **non rimettere in ignore**.
- **Niente chromakey**; il despill sta a soglia 25, non alzarla a 40.
- `find_wheels` è tarato sul composito della moto: **non usarlo sullo sprite
  slegato** `tools/assets_raw/wheel.png` (restituisce centri/raggi sbagliati).
- Resize delle sprite solo in spazio **premultiplicato**: altrimenti l'RGB del fondo
  trasparente crea una frangia magenta sui pioli.
- `clean_overlaps` è stata **rimossa**: non reintrodurla (swirl e schegge in rotazione).
- Le slice restano su canvas pieni 1024×1024: non ritagliarle (offset non leggibili
  via `file://`).
- I panorama `hills_*` si ripetono **a specchio**: non reintrodurre il crossfade del
  bordo in `process_assets.py` (produceva una cucitura verticale visibile).
- Motore: **sample reali in loop**, non tornare alla sintesi pura (due tentativi
  falliti: "scorreggia" e "zanzara").
- La taratura attuale di `BIKE_SPEC` è **confermata in playtest**: non revertirla
  senza richiesta esplicita.
- `tools/preview/` e `__pycache__/` si cancellano; **`tools/audio/` no**: contiene i
  wav CC0 scaricati, che non sono nel repo (sono solo gitignored).
- La berlina si chiama **Berlina** (non Buggy): la buggy cartoon arriverà dopo.
