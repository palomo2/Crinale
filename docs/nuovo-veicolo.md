# Aggiungere un nuovo veicolo (procedura completa)

Esempio percorso a ritroso: **la moto trial** (`bike_s_*` + `rider_s`), ma la stessa
procedura vale per qualunque mezzo (auto, scooter, monoposto…).

La pipeline ha 4 passaggi:

```
1. genera l'arte      ->  tools/assets_raw/*.png        (sorgenti con fondo magenta)
2. taglia in slice    ->  app/assets/<nome>_*.png       (tools/slice_*.py)
3. integra in JS      ->  app/js/vehicles.js            (spec + config + disegno)
4. metti in menu      ->  app/index.html + app/js/game.js (card + anteprima)
```

---

## 1. Generare le immagini iniziali

Regole (imparate a caro prezzo sulla moto):

- **Fondo magenta uniforme** (#FF00FF puro, senza gradiente): è il colore che il
  keying rimuove. Un fondo "quasi magenta" lascia aloni.
- **Vista laterale esatta**, nessuna prospettiva: il gioco è 2D e le slice si
  ruotano solo in translate/rotate piana.
- **Ruote cerchi perfetti e linea degli assi orizzontale**: il tool rileva le ruote
  automaticamente (fit del cerchio sul contorno).
- **Stile cartoon con bordo scuro** e contrasti netti: i tagli seguono i confini
  dei pezzi, un'arte "morbida" rende i tagli ambigui.
- **Canvas 1024×1024, veicolo e pilota sullo STESSO frame**: così le coordinate
  dell'arte sono 1:1 e una sola transform piazza tutti i pezzi (mani sul grip e
  stivali sulla pedana "cascadano" da soli, nessun offset da misurare).
  Se pilota e mezzo vengono generati separati, rigenerali/riallineali sullo stesso
  canvas prima di tagliare — la verifica è `tools/preview/assembled.png`.
- **Niente chromakey in fase di pulizia** (regola ±30/canale): mangia i bordi
  anti-aliased e i colori "cugini" dell'arte (sulle moto le razze maronne hanno
  b−g≈15: con soglia 40 spariscono). Si usa invece flood-fill + rimozione dei buchi
  chiusi + **despill** a soglia 25 (vede il magenta solo dove b−g≳25, cioè i bordi
  sporchi, mai l'arte pulita).

Esempio moto: `tools/assets_raw/bike_body.png` (mezzo) e `tools/assets_raw/rider.png`
(pilota), entrambi 1024×1024 con fondo magenta.

---

## 2. Tagliare in slice — `tools/slice_bike.py`

Il tool produce pezzi animabili separatamente. Per la moto (5 pezzi + rider):

| Pezzo file | Contenuto | Animazione in gioco |
|---|---|---|
| `bike_s_wf` / `bike_s_wr` | ruota ant./post.: sprite slegato `tools/assets_raw/wheel.png`, scalato sulla mediana sagoma e centrato sul centro ruota d'arte | spin attorno al proprio centro d'arte |
| `bike_s_arm` | forcellone (larghezza hardcoded 52 px) | rotazione rigida sul perno telaio |
| `bike_s_fork` | tubo inferiore forcella (larghezza 62 px) | traslazione telescopica lungo l'asse sterzo |
| `bike_s_body` | telaio/carena/motore | rigido col chassis |
| `rider_s` | pilota | rigido + lean intorno agli stivali |

Passi interni (in ordine, non toccarli alla leggera):

1. `key_magenta` (da `process_assets.py`) — rimuove il fondo;
2. `drop_enclosed` — rimuove anche i componenti di fondo **chiusi** dentro il
   telaio (finestre tra tubi);
3. `despill` soglia 25 — pulisce il magenta sporco sui bordi;
4. auto-rilevamento ruote sul composito (centro + raggio) → per la moto:
   post. (233.7,730) R≈121, ant. (785.7,727) R≈123;
5. le ruote **non** si tagliano dal composito: si usa lo sprite slegato
   `tools/assets_raw/wheel.png` (stesso fondo magenta), keying+despill, poi misura **diretta
   sulla sagoma** (baricentro = centro; mediana del raggio esterno per angolo =
   stesso riferimento del R dell'arte) e incollaggio centrato sui centri
   configurati a quella scala: eccentricità di rotazione zero per costruzione.
   La vecchia pulizia rotazionale (anello R+14) è stata rimossa: rigenerava
   razze/mozzo da angoli "puliti" e produceva swirl e schegge in rotazione.
   Due trappole su questo pezzo (costate care):
   - `find_wheels` (passo 4) è tarato sul **composito** della moto: sullo sprite
     slegato `wheel.png` restituisce centri/raggi sbagliati — da lì le "ruote
     enormi". Non usarlo per lo sprite.
   - Il resize dello sprite va fatto solo in spazio **premultiplicato**:
     altrimenti l'RGB del fondo trasparente crea una frangia magenta sui pioli;
6. i **tagli** (forcella, forcellone, corpo) si prendono dall'arte con larghezze
   hardcoded misurate a sonda (le misure automatiche sovrastimavano);
7. ogni pezzo resta su canvas **pieno 1024×1024** (anchor 1:1; ~600 KB a pezzo è
   accettabile — ritagliare obbligherebbe a offset non leggibili via `file://`).

Geometria da registrare (il script la **stampa a fine run** come config JS):
punto medio assi `ax,ay`, `axleDist`, centri/raggi ruote, asse sterzo
(`crown`→`mozzo`), ghiera `ring`, perno forcellone `pivot`, stivali e casco del
rider. Per la moto: ax=(509.7,728.5), axleDist=552.1, ring=(725,562),
crown=(652,432), pivot=(398,686), stivali=(445,700), casco=(480,230).

**Anteprime** in `tools/preview/`: `assembled.png` (pezzi ricuciti nell'ordine di
disegno + rider + griglia 64 px: verifica che i tagli coincidano e che il
pilota stia in sella), `piece_*.png` (singoli pezzi), `*_game_size.png` (come
appaiono in gioco). Guarda sempre `assembled.png` prima di integrare.

**Per un mezzo nuovo**: copia lo script, cambia i tagli (quali cerchi/tubi/segni),
riesegui, ispeziona `assembled.png`, copia la config stampata in `vehicles.js`.

---

## 3. Integrazione in `app/js/vehicles.js`

1. **SPEC fisica** (`BIKE_SPEC`): `wheelBase`, `wheelRadius`, molle/smorzatori,
   motore, `chassisPoints` (pancia + **casco crash** sull'arte nuova), ecc.
   La scala dell'arte deriva dalla fisica: `s = wheelBase / axleDist` — scegli
   `wheelBase` così le ruote nel mondo combaciano coi pneumatici disegnati
   (moto: 105 = 552.1 px d'arte × s, con s = 105/552.1 ≈ 0.190; il `wheelRadius`
   della SPEC deve coincidere col raggio dello pneumatico disegnato: 121×s≈23).
2. **Config slice** (`BIKE_SLICE`, `RIDER_S`): copia la config stampata dal tool.
3. **Self-loader** in coda al file: `new Image()` in `SPRITES.imgs` per ogni nome
   in `BIKE_SLICE.names`. Non passa da `SPRITES.load` (che tiene i contatori del
   set vecchio e non va toccato); finché gli PNG non sono pronti il gioco ripiega
   sul disegno procedurale — nessuna rottura possibile.
4. **Bivio in `draw()`**: `if (!car && BIKE_SLICE.names.every(ok)) drawBikeSlices()`,
   altrimenti il vecchio/fallback. Il fallback procedurale (`drawBikeBody`) resta:
   è la rete di sicurezza se una slice manca.
5. **`drawBikeSlices()`** — ordine di disegno: ruote → forcellone → forcella
   inferiore → corpo → rider. Una sola transform chassis (`put()`), poi:
   - ruote: `translate(wheel) + rotate(spinAngle)`;
   - forcellone: rotazione rigida sul perno = differenza di angolo perno→asse
     (riposo vs posizione reale);
   - forcella: traslazione lungo `forkAxis` per la proiezione dello spostamento
     della ruota; se in estensione la slice rientra sotto la ghiera, una **banda
     color tubo** (tratteggio spesso outline + crema) riempie il vuoto;
   - rider: rotazione intorno agli stivali, `lean × ~0.035 rad/grado`
     (gas → indietro, freno → avanti).
6. **`worldToLocal()`** serve a forcellone/forcella per leggere la posizione delle
   ruote nel reference frame del chassis.

---

## 4. Mettere in menu

- `app/index.html`: una `vehicle-card` con canvas `preview<Nome>` (220×120);
- `app/js/game.js`: `$('card<Nome>').addEventListener('click', () => startGame('<kind>'))`
  e `previews.push(makePreview('preview<Nome>', G.specs.<kind>))`;
- le spec viventi stanno in `SPEC_DEFAULTS` (in `app/js/vehicles.js`) e in `G.specs`
  (deep clone per partita);
  record e HUD sono già per-kind (`G.best.car/bike`).

Le anteprime del menu si ridisegnano a ogni frame finché il menu è aperto: appena gli PNG slice
sono pronti, la card passa dal disegno procedurale all'arte vera senza codice
extra.

---

## 5. Checklist finale

- [ ] `assembled.png` senza buchi, pilota in sella (mani/stivali a posto);
- [ ] nessun errore in console con `file://` (gli PNG si caricano in relativo);
- [ ] moto/auto guidabili: spin ruote, forcella, forcellone, lean visibili;
- [ ] testa-crash coerente con l'arte (punto `crash: true` sul casco);
- [ ] sprite vecchie rimosse da `SPRITES.load` e da `app/assets/` (e relativi
      riferimenti in `app/js/vehicles.js`), sorgenti nuove tenute in `tools/assets_raw/`;
- [ ] card in menu + anteprima viva.

Nota: il vecchio banco di prova `tools/anchor_lab.html` è stato **eliminato**: il
suo ruolo di verifica è coperto da `slice_bike.py` + `tools/preview/assembled.png`.