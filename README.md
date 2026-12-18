# 🍟 FrietVrijdag

Collega's kiezen hun friet via een eigen link, met het menu en de prijzen van
[De Posthoorn](https://deposthoorn.ultimatumapp.com/). Een rad van fortuin beslist wie de
rekening betaalt; die zet zijn Tikkie-link erin, de rest betaalt en vinkt het af, en de betaler
bevestigt per persoon. De betaler kan de kassabon uitlezen met de camera en ziet waar bon en
bestellingen verschillen. Er wordt niets automatisch verdeeld: verschillen worden alleen gemeld.

Draait gratis: GitHub Pages (de site), Firebase Firestore (de bestellingen) en een
GitHub Action (de reservekopie van het menu). Het menu zelf haalt de pagina live van de site van
De Posthoorn, dus de snack van de week klopt altijd. Geen server, geen AI-sleutel. De bon wordt in de browser gelezen
(Tesseract.js); de foto verlaat het apparaat niet.

| Pagina | Voor wie |
|---|---|
| `index.html#t=…` | iedereen, via zijn eigen link: openen, bestellen, rad, betalen |
| `beheer.html` | jij: de vaste lijst met links, en ingrijpen als er iets mis gaat |

## Een vrijdag

Alles gaat via de eigen link; de beheerpagina heb je daarvoor niet nodig.

1. **Openen.** Wie zin heeft in friet, opent de bestelling. Er kan er maar één per vrijdag zijn
   (het is altijd de bestelling van vandaag, of van de eerstvolgende vrijdag).
2. **Bestellen.** Iedereen tikt aan wat hij wil; het wordt vanzelf bewaard. Klaar? *Bestelling
   bevestigen* zet hem vast (✓ bevestigd; *Wijzigen* zet hem weer open zolang er niet gedraaid is),
   en bij het rad ziet iedereen wie nog niet bevestigd heeft. Ook onbevestigd telt een bestelling mee.
3. **Het rad.** Iemand die besteld heeft, draait aan het rad. De bestelling sluit en het rad
   kiest uit iedereen die besteld heeft wie de rekening betaalt. Iedereen ziet het rad draaien
   (ook wie de pagina later opent; met *Nog een keer zien* speel je hem opnieuw af).
4. **De betaler** kopieert de bestellijst, bestelt, en plakt zijn **Tikkie-link** op de pagina.
   Iedereen ziet de hele bestellijst ook (*Hele bestelling bekijken*, met Kopieer), zodat een ander
   het bestellen kan overnemen als de betaler het druk heeft.
   Optioneel: bon uitlezen voor de controle.
5. **Betalen.** Ieder ziet "Jij betaalt Cees € 7,80", betaalt via de link en vinkt
   **Ik heb betaald** aan. De betaler ziet "zegt: betaald" en vinkt **Ontvangen** aan zodra het
   op zijn rekening staat. Met **Kopieer herinnering** stuurt hij wie nog niet betaald heeft
   een berichtje.
6. Staat er van een eerdere vrijdag nog iets open, dan zie je dat bovenaan je pagina.

Beheer kan het rad terugzetten, een ronde sluiten of heropenen, regels toevoegen of weghalen en
beide vinkjes corrigeren.

## Eenmalig instellen

### 1. Firebase (gratis Spark-abonnement, geen creditcard)

1. [console.firebase.google.com](https://console.firebase.google.com) → **Project toevoegen**
   (naam bv. `frietvrijdag`; Google Analytics mag uit).
2. **Build → Firestore Database → Database maken** → locatie in Europa (bv. `eur3`) →
   *productiemodus*.
3. Tabblad **Regels**: vervang alles door de inhoud van [`firestore.rules`](firestore.rules) → **Publiceren**.
4. **Build → Authentication → Aan de slag** en schakel twee aanmeldmethoden in:
   **Google** (voor jou als beheerder) en **Anoniem** (collega's; zij merken daar niets van,
   het koppelt alleen hun browser aan hun link).
   Onder *Instellingen → Geautoriseerde domeinen*: voeg `camiel20.github.io` toe.
5. **Projectinstellingen → Je apps → `</>` (web)** → app registreren (Hosting niet nodig) →
   kopieer `apiKey`, `authDomain`, `projectId`, `appId` naar
   [`docs/js/firebase-config.js`](docs/js/firebase-config.js). Die waarden zijn niet geheim;
   de beveiliging zit in de regels.

### 2. GitHub Pages

1. Zet deze map in een repo en push (zie onder).
2. Repo → **Settings → Pages** → *Deploy from a branch* → `main` / `/docs`.
3. Na ±1 minuut: `https://camiel20.github.io/frietvrijdag/beheer.html`.
4. **Actions → Menu ophalen → Run workflow** voor het eerste verse menu. Daarna draait hij
   elke nacht en vrijdagochtend vanzelf, en commit alleen als er iets veranderd is.

### 3. Jezelf beheerder maken

1. Open `beheer.html` → **Inloggen met Google**. Je ziet "Nog geen beheerder" met je ID.
2. Firebase → Firestore → **Collectie starten**: `beheer` → document-ID = dat ID →
   veld `naam` (string) met je naam → opslaan. Pagina herladen.
3. **Deelnemers** → plak de namen (één per regel) → **Kopieer alle links** of per persoon
   **Kopieer**, en stuur ieder zijn eigen link.

## Beveiliging, kort

- De repo is openbaar maar bevat **geen namen**: deelnemers staan alleen in Firestore.
- De link-token is de sleutel van een collega en staat nergens leesbaar: collega's zien elkaars
  naam en bestelling (nodig voor het rad en de betalingen), nooit elkaars link.
- Een collega kan alleen zijn eigen bestelling wijzigen (zolang de ronde open is), alleen zijn
  eigen "Ik heb betaald" zetten, en alleen als betaler "Ontvangen" en de Tikkie-link zetten.
  Draaien kan één keer per ronde en pas vanaf 12:00 (Nederlandse tijd) op de vrijdag zelf, en het rad
  kan alleen iemand kiezen die besteld heeft.
- Link gelekt of iemand weg: **Nieuwe link** of **Uitzetten**; de oude link werkt dan meteen niet meer.
- Beheerder ben je alleen met een document `beheer/{jouw-ID}`, en dat kan alleen via de
  Firebase-console worden aangemaakt.
- Wie de uitslag kiest, is de browser van degene die draait. Iemand die heel handig is met de
  ontwikkelaarstools kan dus vals spelen; "gedraaid door" staat erbij, en beheer kan het rad terugzetten.

## Lokaal ontwikkelen

```bash
npm run dev      # http://localhost:5056 — zonder firebase-config draait alles in DEMO-modus (localStorage)
npm test         # bon-lezer en vergelijking (node --test)
npm run menu     # menu.json lokaal verversen
```

Bestanden: `docs/` is de site (`js/bestellen.js`, `js/beheer.js`, `js/bon.js` = bon lezen en
vergelijken, `js/opslag.js` = Firestore of demo, `js/menu.js` = het menu uit de Posthoorn-pagina
lezen), `tools/haal_menu.py` doet hetzelfde voor `menu.json`, `.github/workflows/menu.yml` draait
dat elke nacht.

## Het menu

- De bestel- en beheerpagina halen het menu **live** van de site van De Posthoorn (die staat dat
  toe: `Access-Control-Allow-Origin: *`) en lezen het uit met `docs/js/menu.js`. Onder het menu
  staat dan *live van de website*. Het is ±190 kB en ±1 seconde.
- Lukt dat niet binnen 6 seconden, of geeft het minder dan 50 producten, dan gebruikt de pagina
  `docs/menu.json` (met *bijgewerkt &lt;datum&gt;* eronder). Die houdt de Action elke nacht bij;
  GitHub draait die vaak uren te laat of slaat hem over, daarom is hij alleen nog de reserve.
- `docs/js/menu.js` en `tools/haal_menu.py` lezen op dezelfde manier (ook de combi's).
  Wijzig je de ene, wijzig dan de andere; `npm test` vergelijkt ze.
- Keuzes per product (formaat klein/groot, smaak, menu, extra saus) haalt de pagina ook van De
  Posthoorn: die zet alle producten met hun optiegroepen als JSON in een `console.log({...})`-regel.
  In het menu: `optiegroepen` ({id: {naam, min, max, keuzes: [{naam, cents}]}}) en per product
  `opties` (groep-id's). Na de **+** kies je ze in een paneeltje; de regel krijgt `keuzes` en heet dan
  bv. "Friet mayonaise: Groot, Mayonaise", met de meerprijs erbij. Vindt de lezer die JSON niet
  meer, dan zijn er gewoon geen keuzes (het menu zelf werkt dan nog).

## Goed om te weten

- GitHub zet geplande Actions in een openbare repo uit na 60 dagen zonder activiteit. Je krijgt
  dan een mail; met één klik (*Enable workflow*) loopt hij weer.
- Verandert de site van De Posthoorn van opbouw, dan valt de pagina terug op `menu.json` en faalt
  de Action (bewust: bij minder dan 50 producten blijft het oude menu staan); je krijgt een mail.
  Haalt De Posthoorn de CORS-header weg, dan valt de pagina ook terug (te zien in de console).

## Favorieten

Collega's kunnen hun bestelling bewaren als favoriet (hooguit 6) en die elke week met één tik
opnieuw in de mand zetten; ook hun bestelling van *vorige keer* staat erbij. Opgeslagen in
`favorieten/{deelnemer}` (alleen door de collega zelf te lezen en schrijven, zie `firestore.rules`).
Bij opnieuw bestellen gelden de prijzen van nu; wat niet meer op het menu staat, wordt gemeld.
Zolang de regels voor favorieten niet gepubliceerd zijn, verbergt de pagina de favorietenknop.
