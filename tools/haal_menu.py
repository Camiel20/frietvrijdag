"""Haalt het menu van De Posthoorn op en schrijft docs/menu.json.

Alleen standaardbibliotheek, zodat de GitHub Action niets hoeft te installeren.
De site heeft geen API, maar zet alle producten als kaartjes in de HTML:
<h2>Categorie</h2> ... <div data-id="566335" class="product-card-content js-product-card-content">
met daarin js-product-card-name en js-product-card-price. De keuzes per product (formaat, smaak,
extra saus...) staan als JSON in een console.log-regel; zie lees_opties().

Gebruik:  python tools/haal_menu.py [uitvoerbestand]
Faalt (exit 1) bij te weinig producten; het oude menu blijft dan staan.

De site leest het menu live met docs/js/menu.js, dezelfde regels in JavaScript; menu.json is
de reserve. Wijzig je hier iets, wijzig het daar ook (tests/menu.test.js vergelijkt ze).
"""
import html
import json
import re
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

URL = 'https://deposthoorn.ultimatumapp.com/'
UIT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / 'docs' / 'menu.json'
OVERSLAAN = {'populaire gerechten', 'contact', 'afrekenen', 'bedankt voor je bestelling!'}
MINIMAAL = 50

# Combinaties die De Posthoorn niet als eigen product heeft, maar wel los verkoopt.
# Prijs = som van de onderdelen (actuele menuprijzen); ontbreekt een onderdeel, dan valt de combi weg.
# (naam, categorie waarin hij komt, [namen van de onderdelen])
COMBIS = [
    ('Broodje Bourgondische kroket', 'Broodjes', ['Los Broodje', 'Bourgondische kroket']),
    ('Broodje Bourgondische kroket met mosterd', 'Broodjes', ['Los Broodje', 'Bourgondische kroket', 'Mosterd']),
]

KOP_RE = re.compile(r'<h2\b[^>]*>(.*?)</h2>', re.S | re.I)
KAART_RE = re.compile(r'<div\b[^>]*\bclass="[^"]*\bjs-product-card-content\b[^"]*"[^>]*>', re.I)
NAAM_RE = re.compile(r'class="[^"]*\bjs-product-card-name\b[^"]*"[^>]*>(.*?)</div>', re.S | re.I)
PRIJS_RE = re.compile(r'class="[^"]*\bjs-product-card-price\b[^"]*"[^>]*>(.*?)</(?:span|div)>', re.S | re.I)
BEDRAG_RE = re.compile(r'(\d+)[,.](\d{2})')


def tekst(s):
    s = re.sub(r'<[^>]+>', ' ', s)
    return re.sub(r'\s+', ' ', html.unescape(s)).strip()


def attr(tag, naam):
    # De site schrijft soms `data-deposit_amount = 0.15` (spaties, geen aanhalingstekens).
    m = re.search(r'\b' + re.escape(naam) + r'''\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))''', tag)
    return next((g for g in m.groups() if g is not None), None) if m else None


def centen(s):
    bedragen = BEDRAG_RE.findall(s or '')
    if not bedragen:
        return None
    euro, ct = bedragen[-1]  # bij een actie staat de oude prijs eerst, de geldende laatst
    return int(euro) * 100 + int(ct)


def parse(pagina):
    # Koppen en kaartjes in documentvolgorde, zodat elk kaartje de laatste kop erboven krijgt.
    gebeurtenissen = [(m.start(), 'kop', m) for m in KOP_RE.finditer(pagina)]
    gebeurtenissen += [(m.start(), 'kaart', m) for m in KAART_RE.finditer(pagina)]
    gebeurtenissen.sort(key=lambda g: g[0])
    starts = [g[0] for g in gebeurtenissen if g[1] == 'kaart'] + [len(pagina)]

    categorieen, gezien, huidig = [], set(), None
    kaart_nr = 0
    for pos, soort, m in gebeurtenissen:
        if soort == 'kop':
            naam = tekst(m.group(1))
            huidig = None if naam.lower() in OVERSLAAN else {'naam': naam, 'producten': []}
            if huidig:
                categorieen.append(huidig)
            continue
        stuk = pagina[pos:starts[kaart_nr + 1]]
        kaart_nr += 1
        if huidig is None:
            continue
        pid = attr(m.group(0), 'data-id')
        naam_m, prijs_m = NAAM_RE.search(stuk), PRIJS_RE.search(stuk)
        if not pid or pid in gezien or not naam_m or not prijs_m:
            continue
        cents = centen(tekst(prijs_m.group(1)))
        if cents is None:
            continue
        gezien.add(pid)
        product = {'id': pid, 'naam': tekst(naam_m.group(1)), 'cents': cents}
        statiegeld = attr(m.group(0), 'data-deposit_amount')
        if statiegeld:
            product['statiegeld'] = round(float(statiegeld) * 100)
        huidig['producten'].append(product)
    return [c for c in categorieen if c['producten']]


def schoon(s):
    return re.sub(r'\s+', ' ', s).strip()


def lees_opties(pagina, categorieen):
    """Keuzes per product (formaat, smaak, menu, extra saus...), zoals leesOpties() in docs/js/menu.js.

    De site zet alle producten met hun optiegroepen als één JSON-object in een `console.log({...});`-regel.
    Zet 'opties' (groep-id's) bij de producten en geeft de groepen terug.
    """
    per_product = {}
    for m in re.finditer(r'console\.log\((\{"[^\n]*\})\);?[ \t\r]*$', pagina, re.M):
        try:
            data = json.loads(m.group(1))
        except ValueError:
            continue
        for p in data.values():
            if isinstance(p, dict) and p.get('id') is not None and isinstance(p.get('option_groups'), list):
                per_product[str(p['id'])] = p['option_groups']
    groepen = {}
    for c in categorieen:
        for p in c['producten']:
            ids = []
            for g in per_product.get(p['id'], []):
                keuzes = [{'naam': schoon(o['name']['nl']),
                           'cents': round(float((o.get('pivot') or {}).get('price_supplement') or 0) * 100)}
                          for o in g.get('options') or []
                          if o.get('is_visible') != 0 and not o.get('deleted_at') and (o.get('name') or {}).get('nl')]
                naam = (g.get('name') or {}).get('nl')
                if not keuzes or not naam:
                    continue
                maximum = max(1, min(int(g.get('max_options') or 1), len(keuzes)))
                minimum = 0 if g.get('has_empty_option') else min(maximum, int(g.get('min_options') or 0))
                groepen.setdefault(str(g['id']), {'naam': schoon(naam), 'min': minimum, 'max': maximum, 'keuzes': keuzes})
                ids.append(str(g['id']))
            if ids:
                p['opties'] = ids
    return groepen


def voeg_combis_toe(categorieen):
    """Zet de COMBIS als product in hun categorie, met de onderdelen erbij (voor de bon-controle)."""
    op_naam = {}
    for c in categorieen:
        for p in c['producten']:
            op_naam.setdefault(p['naam'].lower(), p)
    for naam, categorie, onderdelen in COMBIS:
        delen = [op_naam.get(o.lower()) for o in onderdelen]
        doel = next((c for c in categorieen if c['naam'].lower() == categorie.lower()), None)
        if doel is None or not all(delen) or any(p.get('statiegeld') for p in delen):
            print(f'Combi "{naam}" overgeslagen: onderdeel of categorie niet gevonden.', file=sys.stderr)
            continue
        if any(p['naam'].lower() == naam.lower() for p in doel['producten']):
            continue  # De Posthoorn heeft hem inmiddels zelf
        doel['producten'].append({
            'id': 'combi-' + '-'.join(p['id'] for p in delen),
            'naam': naam,
            'cents': sum(p['cents'] for p in delen),
            'delen': [{'naam': p['naam'], 'cents': p['cents']} for p in delen],
        })
    return categorieen


def main():
    req = urllib.request.Request(URL, headers={'User-Agent': 'Mozilla/5.0 (compatible; frietvrijdag-menu/1.0)'})
    with urllib.request.urlopen(req, timeout=60) as r:
        pagina = r.read().decode('utf-8', 'replace')
    categorieen = parse(pagina)
    optiegroepen = lees_opties(pagina, categorieen)
    voeg_combis_toe(categorieen)
    aantal = sum(len(c['producten']) for c in categorieen)
    if aantal < MINIMAAL:
        print(f'Maar {aantal} producten gevonden; menu.json blijft ongewijzigd.', file=sys.stderr)
        return 1

    nieuw = {'bron': URL, 'categorieen': categorieen, 'optiegroepen': optiegroepen}
    if UIT.exists():
        oud = json.loads(UIT.read_text(encoding='utf-8'))
        if oud.get('categorieen') == categorieen and oud.get('optiegroepen') == optiegroepen:
            print(f'{aantal} producten, niets veranderd.')
            return 0
    nieuw['bijgewerkt'] = datetime.now(timezone.utc).isoformat(timespec='seconds')
    UIT.parent.mkdir(parents=True, exist_ok=True)
    UIT.write_text(json.dumps(nieuw, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f'{aantal} producten in {len(categorieen)} categorieën ({len(optiegroepen)} soorten keuzes) geschreven naar {UIT}.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
