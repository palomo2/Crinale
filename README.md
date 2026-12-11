# Crinale

**Hill climb 2D in stile cartoon** — un gioco di guida su colline fatto come in
Hill Climb Racing, ma scritto da zero in **HTML5 canvas + JavaScript puro**:
niente build, niente bundler, niente server. Bastano un browser moderno e un
doppio click su `app/index.html` (funziona anche da `file://`).

![Menu di Crinale: scelta tra Berlina e Moto](docs/screenshots/menu.jpg)

![In gioco: la Berlina sale una collina, con polvere e HUD](docs/screenshots/gioco.jpg)

## Caratteristiche

- **Due veicoli giocabili**
  - **Berlina**: stabile e fedele, sospensioni lunghe con molle a vista
    (una vera buggy cartoon arriverà in una fase successiva).
  - **Moto trial**: sprite "a slice" animate — ruote che girano, forcella
    telescopica che si comprime, forcellone che ruota sul perno, pilota che si
    inclina dietro alla gas e avanti alla frenata.
- **Fisica da arcade ma credibile**: chassis rigido + 2 ruote con molle e
  smorzatori, bumper stop, attrito di Coulomb, trasferimento di carico
  (squat/dive), controllo in aria con gas/freno.
- **Pannello di taratura live** (tasto `T`): molla, smorzamenti, bumper e strap
  modificabili a caldo sul mezzo corrente.
- **Controlli touch** su smartphone (pulsanti GAS / FRENO a schermo).
- **Record** per veicolo, salvati nel browser (localStorage).
- **Effetti**: polvere e particelle, shake d'atterraggio, popup volanti,
  audio via WebAudio: motore con loop di sample reali (fallback sintetizzato),
  effetti sintetizzati (botte, atterraggio).
- **Sfondo e natura**: cielo e sole, nuvole e due strati di colline in
  parallasse, alberi sul terreno — sprite PNG con fallback procedurale;
  i panorama delle colline si ripetono "a specchio" (mirror tiling) per non
  mostrare cuciture.
- **Incidenti**: testa a terra o mezzo capovolto = fine corsa, con respawn
  immediato.
- **Installabile come app (PWA)**: servito online, il browser lo installa
  (manifest + icone) e il service worker lo rende giocabile **offline**.

## Comandi

| Tasto | Azione |
|---|---|
| `→` / `D` / `W` | gas |
| `←` / `A` / `S` | freno & retromarcia |
| gas/freno in aria | inclina il mezzo indietro/avanti |
| `R` | riprova |
| `P` / `Esc` | pausa |
| `M` | audio on/off |
| `T` | taratura sospensioni |

Su smartphone: pulsanti a schermo **GAS ▶** / **◀ FRENO**.

## Come si gioca / si avvia

Apri `app/index.html` con un browser (doppio click basta). Scegli il veicolo
nel menu e vai.

Per giocare online: pubblica il **contenuto di `app/`** su un hosting
statico. È autoconsistente (nessun build, nessuna dipendenza, audio incluso
nei JS): non serve caricare `tools/` o `docs/`.

### Installazione (PWA)

Pubblicato su `https://` (o servito da `localhost`), il gioco è una **PWA
installabile**: il browser (Chrome, Edge, Safari su iOS…) mostra il comando
di **installazione** — manifest e icone stanno in `app/manifest.json` — e il
service worker (`app/sw.js`) mantiene il gioco giocabile **anche offline**.
Da `file://` invece il gioco funziona pienamente ma non è installabile: il
service worker, e con esso l'installazione, richiedono un secure context.

## Struttura del progetto

```
Crinale/
├── README.md              ← questo file
├── AGENTS.md              ← istruzioni per le prossime sessioni di lavoro
├── app/                   ← IL GIOCO: aprine index.html (web root per l'hosting)
│   ├── index.html         menu, HUD, overlay, controlli touch, ordine script
│   ├── manifest.json      PWA: nome, icone, fullscreen, orientamento
│   ├── sw.js              service worker: shell precaricata, gioco offline
│   ├── css/style.css
│   ├── js/
│   │   ├── utils.js       matematica e helper (clamp, lerp, roundRect…)
│   │   ├── engine_loops.js loop motore OGG in base64 (generato, non editare)
│   │   ├── audio.js       WebAudio: loop sample motore + effetti sintetizzati
│   │   ├── terrain.js     terreno procedurale (height/normal/tangent)
│   │   ├── particles.js   polvere e particelle
│   │   ├── sprites.js     loader PNG con fallback procedurale
│   │   ├── vehicles.js    fisica + rendering: SPEC, slice moto, disegno
│   │   └── game.js        loop, input, camera, HUD, menu, record
│   └── assets/            SOLO PNG: sprite processate (fondo rimosso), versionate.
│                          L'audio non è qui: i loop motore viaggiano in base64
│                          dentro js/engine_loops.js (zero fetch, compatibile file://)
├── tools/                 ← script Python per generare gli asset (non servono per giocare)
│   ├── assets_raw/        sorgenti con fondo magenta — versionati di proposito:
│   │                      fonte unica di slice, sprite natura e loop motore
│   ├── audio/             intermedi dei loop (gitignored, rigenerabili)
│   ├── preview/           anteprime diagnotiche (gitignored, rigenerate a ogni run)
│   ├── process_assets.py  keying del fondo magenta (tool generico)
│   ├── slice_bike.py      taglia la moto in pezzi animabili + preview
│   ├── make_engine_loop.py    sample motore -> loop OGG in app/js/engine_loops.js
│   ├── check_engine_asset.py verifica i data-URI OGG di app/js/engine_loops.js
│   └── measure_sprite.py  probe di misura coordinate
└── docs/
    ├── nuovo-veicolo.md   guida: aggiungere/sostituire un veicolo
    └── screenshots/       screenshot usati in questo README
```

I tool si eseguono **da qualsiasi cartella**: i percorsi sono ancorati a
`__file__`, non alla working directory.

## Sviluppo

- **Nessun toolchain**: script `<script>` in ordine classico, tutto gira da `file://`.
  Per questo niente `fetch`/moduli/JSON locale (CORS su `file://` blocca): le
  coordinate d'arte viaggiano come costanti in `app/js/vehicles.js`.
- **Tool asset** (non servono per giocare): Python 3 con Pillow + scipy
  (`tools/process_assets.py`, `tools/slice_bike.py`); `make_engine_loop.py`
  usa anche ffmpeg (risolto da `FFMPEG_PATH` o dal PATH).
- **Aggiungere un veicolo**: seguir `docs/nuovo-veicolo.md` — dalla
  generazione dell'arte (fondo magenta, vista laterale, canvas condiviso) al
  taglio in slice, all'integrazione in `vehicles.js`, alla scheda in menu.

## Nota tecnica

Le sprite della moto sono tagli in "slice" su canvas pieni 1024×1024 cosicché le
coordinate dell'arte sono 1:1 con gli anchor del gioco (una sola transform
piazza tutti i pezzi). Le due ruote sono invece uno **sprite slegato**
(`tools/assets_raw/wheel.png`) scalato sulla mediana della sua sagoma e centrato sui
centri d'arte configurati: la rotazione è concentrica per costruzione, senza
pulizie rotazionali. La verifica visiva dei tagli è l'anteprima
`tools/preview/assembled.png` che `slice_bike.py` rigenera a ogni run.

Le sprite di natura (alberi, nuvole, colline) sono keyate da
`tools/process_assets.py` con soft-key a distanza + unmix del colore (niente
frange magenta sui bordi morbidi). I due panorama `hills_*` si ripetono in
**mirror tiling** — i tile dispari sono capovolti, quindi il bordo destro di
uno tocca sempre il suo stesso bordo rifless — per eliminare cuciture
verticali: non va reintrodotto il crossfade del bordo nel tool.

## Licenza

Tutti i diritti sono riservati.