// Bestelpagina voor collega's: index.html#t=<persoonlijke token>[&d=<vrijdag>]
//
// Verloop van een vrijdag:
//  1. Iemand opent de bestelling (één per vrijdag).
//  2. Iedereen kiest zijn friet; het wordt vanzelf bewaard. Klaar? "Bestelling bevestigen" zet hem
//     vast (met "Wijzigen" weer open zolang er niet gedraaid is) en laat de anderen zien dat je klaar bent.
//  3. Iemand draait aan het rad: de bestelling sluit en het rad kiest wie de rekening betaalt
//     (alleen wie besteld heeft staat erop). Iedereen ziet het rad draaien.
//  4. De betaler bestelt, zet zijn Tikkie-link erin en kan de bon uitlezen.
//  5. Ieder ziet zijn bedrag, betaalt via de link en vinkt "Ik heb betaald" aan;
//     de betaler vinkt per persoon "Ontvangen" aan.
import { DEMO, bestelLink, el, laadMenu, opslag } from './opslag.js';
import { besteldeRegels, bestellijst, euro, leesBon, totaalVan, vergelijk } from './bon.js';
import { DRAAIEN_VANAF_UUR, datumTekst, draaienVanaf, komendeVrijdag, vorigeVrijdagen } from './datum.js';
import { maakRad } from './rad.js';
import { bonPaneel } from './bonui.js';
import { EN, TAAL, t, wisselTaal } from './taal.js';

const app = document.getElementById('app');
const statusEl = document.getElementById('opslagstatus');
const params = new URLSearchParams(location.hash.slice(1));
const token = params.get('t');
const vrijdag = komendeVrijdag();
const datum = params.get('d') || vrijdag;
const MAX_REGELS = 30, MAX_AANTAL = 20;
const GEZIEN = 'frietvrijdag-rad-gezien-';

let ik, menu, ronde = null, bestellingen = [], regels = [];
const namen = new Map();
let mandGeladen = false, rondeGeladen = false, bestellingenGeladen = false;
let rad = null, radSleutel = '', radBezig = false, draaiVragen = false, draaiTimer = null;
const teVroegOmTeDraaien = () => Date.now() < draaienVanaf(datum).getTime();
let bewaarTimer = null, bewaren = Promise.resolve();
let tikkieVeld = null, bonEl = null, bonOpen = null, overzichtOpen = false, lijstOpen = false;
let favorieten = null; // null = (nog) niet beschikbaar, bv. als de regels voor favorieten nog niet gepubliceerd zijn
let vorigeKeer = null; // {datum, regels}: je laatste bestelling van een eerdere vrijdag
let productMap = null;
const MAX_FAVORIETEN = 6;

const voornaam = (n) => String(n || '').split(' ')[0];
const naamVan = (id) => namen.get(id)?.naam || t('iemand', 'someone');
const dag = (d) => datumTekst(d, false, TAAL);
const link = (d) => bestelLink(token, d, TAAL);
const regelsVan = (b) => b?.regels || [];
const mijn = () => bestellingen.find((b) => b.id === ik.id);
const kandidaten = () => bestellingen.filter((b) => regelsVan(b).length)
  .map((b) => ({ id: b.id, naam: naamVan(b.id), bevestigd: !!b.bevestigd })).sort((a, b) => a.naam.localeCompare(b.naam, 'nl'));
const metNamen = (lijst) => lijst.map((b) => ({ ...b, naam: naamVan(b.id) }));

function bericht(titel, tekst) {
  app.replaceChildren(el('section', { class: 'panel narrow' }, el('h1', {}, titel), el('p', { class: 'muted' }, tekst)));
}

function zetStatus(tekst, soort = '') {
  statusEl.textContent = tekst;
  statusEl.className = 'opslagstatus ' + soort;
}

function fout(e) {
  console.error(e);
  const dicht = /permission|toegestaan/i.test(String(e?.code || e?.message));
  alert(dicht ? t('Dat mag (nu) niet meer. Vernieuw de pagina.', 'That is no longer allowed. Please refresh the page.')
    : t('Dat lukte niet. Controleer je internet en probeer opnieuw.', 'That didn’t work. Check your internet connection and try again.'));
}

async function kopieer(tekst, knop) {
  try { await navigator.clipboard.writeText(tekst); } catch { prompt(t('Kopieer:', 'Copy:'), tekst); return; }
  if (knop) { const oud = knop.textContent; knop.textContent = t('Gekopieerd ✓', 'Copied ✓'); setTimeout(() => (knop.textContent = oud), 1500); }
}

// ---------------------------------------------------------------- opslaan (automatisch, kort na elke wijziging)

function plan() {
  zetStatus(t('Opslaan…', 'Saving…'));
  clearTimeout(bewaarTimer);
  bewaarTimer = setTimeout(bewaarNu, 600);
}

function bewaarNu() {
  clearTimeout(bewaarTimer);
  bewaarTimer = null;
  const kopie = regels.map((r) => ({ ...r }));
  bewaren = bewaren.then(() => opslag.bewaarRegels(datum, ik.id, kopie))
    .then(() => zetStatus(t('✓ Opgeslagen', '✓ Saved'), 'ok'))
    .catch((e) => {
      const dicht = /permission|toegestaan/i.test(String(e?.code || e?.message));
      zetStatus(dicht ? t('Niet opgeslagen: de bestelling is gesloten', 'Not saved: the order is closed')
        : t('Niet opgeslagen — probeer opnieuw', 'Not saved — please try again'), 'fout');
      console.error(e);
    });
  return bewaren;
}

window.addEventListener('pagehide', () => { if (bewaarTimer) bewaarNu(); });
// Andere link in hetzelfde tabblad (alleen het deel na # verschilt): opnieuw laden, anders blijft de vorige persoon actief.
window.addEventListener('hashchange', async () => { if (bewaarTimer) await bewaarNu(); location.reload(); });

/** Eigen bestelling bevestigen (aan) of weer openzetten om te wijzigen (uit). Bewaart meteen, met de regels erbij. */
async function zetBevestigd(aan, knop) {
  clearTimeout(bewaarTimer);
  bewaarTimer = null;
  if (!aan) regels = regelsVan(mijn()).map((r) => ({ ...r }));
  if (aan && !regels.length) return;
  if (knop) knop.disabled = true;
  const kopie = regels.map((r) => ({ ...r }));
  const klaar = bewaren.then(() => opslag.bewaarRegels(datum, ik.id, kopie, { bevestigd: aan }));
  bewaren = klaar.catch(() => {});
  try {
    await klaar;
    zetStatus(aan ? t('✓ Bestelling bevestigd', '✓ Order confirmed') : t('Je kunt je bestelling weer aanpassen', 'You can change your order again'), 'ok');
  } catch (x) { fout(x); if (knop) knop.disabled = false; }
}

// ---------------------------------------------------------------- 1. ronde openen / 3. rad / 4-5. betalen

function rondeSectie() {
  const sec = document.getElementById('ronde');
  // Niet hertekenen terwijl iemand in de Tikkie-link of de bon typt.
  if (sec.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
  // Tijdens de draai niets hertekenen: dat zou het rad-canvas uit beeld halen. Bij de draaier komen er
  // twee updates binnen (lokaal + bevestiging van de server); speelDraai tekent na afloop zelf opnieuw.
  if (radBezig) return;

  if (!ronde) {
    if (datum !== vrijdag) return sec.replaceChildren(el('section', { class: 'panel' }, el('p', { class: 'muted' }, t('Op deze vrijdag was er geen friet-bestelling.', 'There was no fries order on this Friday.'))));
    return sec.replaceChildren(el('section', { class: 'panel openen' },
      el('h2', {}, t(`Nog geen friet voor ${dag(datum)}`, `No fries yet for ${dag(datum)}`)),
      el('p', { class: 'muted' }, t('Zin in friet? Open de bestelling; daarna kan iedereen via zijn eigen link meedoen.',
        'Fancy fries? Open the order; then everyone can join using their own link.')),
      el('button', { class: 'groot', onclick: async (e) => {
        e.target.disabled = true;
        try { await opslag.openRonde(datum, ik.id); } catch (x) { fout(x); e.target.disabled = false; }
      } }, t('🍟 Bestelling openen', '🍟 Open the order'))));
  }

  const k = kandidaten();
  const sleutel = k.map((x) => x.id).join(',');
  if (!rad || (sleutel !== radSleutel && !radBezig)) { rad = maakRad(k.map((x) => voornaam(x.naam))); radSleutel = sleutel; }
  const radBlok = el('div', { class: 'rad' }, el('div', { class: 'wijzer' }), rad.canvas);

  if (ronde.open) {
    const ikBesteld = regelsVan(mijn()).length > 0;
    // Vóór 12:00 kan niemand draaien (ook de regels weigeren het); om 12:00 gaat de knop vanzelf aan.
    const teVroeg = teVroegOmTeDraaien();
    clearTimeout(draaiTimer);
    if (teVroeg) {
      draaiVragen = false;
      draaiTimer = setTimeout(rondeSectie, Math.min(draaienVanaf(datum).getTime() - Date.now() + 1000, 2 ** 31 - 1));
    }
    rad.teken();
    const nietBevestigd = k.filter((x) => !x.bevestigd).map((x) => voornaam(x.naam));
    return sec.replaceChildren(el('section', { class: 'panel radpaneel' },
      el('h2', {}, t('Wie betaalt er deze keer?', 'Who pays this time?')),
      el('p', { class: 'muted' }, t('Iedereen die besteld heeft, staat op het rad. Is iedereen klaar? Eén draai beslist wie de rekening betaalt.',
        'Everyone who ordered is on the wheel. Is everyone ready? One spin decides who pays the bill.')),
      radBlok,
      // Eerst een waarschuwing in de pagina (geen confirm(): die toont niet elke in-app-browser, en hij is snel weggeklikt).
      draaiVragen && ikBesteld && k.length ? el('div', { class: 'waarschuwing', role: 'alert' },
        el('strong', {}, t('⚠️ Hierna is de bestelling gesloten', '⚠️ This closes the order')),
        el('p', {}, t('Na het draaien kan niemand meer iets bestellen of wijzigen. Heeft iedereen besteld?',
          'After spinning, nobody can order or change anything. Has everyone ordered?')),
        el('p', {}, el('small', {}, t(`Op het rad (${k.length}): `, `On the wheel (${k.length}): `) + k.map((x) => voornaam(x.naam) + (x.bevestigd ? ' ✓' : '')).join(', '))),
        nietBevestigd.length ? el('p', {}, t(`Nog niet bevestigd: ${nietBevestigd.join(', ')}. Even vragen of ze klaar zijn?`,
          `Not confirmed yet: ${nietBevestigd.join(', ')}. Check if they’re done?`)) : null,
        el('button', { class: 'groot', onclick: draai }, t('🎡 Ja, draai en sluit de bestelling', '🎡 Yes, spin and close the order')),
        el('button', { class: 'secondary groot', onclick: () => { draaiVragen = false; rondeSectie(); } }, t('Nee, nog even wachten', 'No, wait a bit')))
        : el('button', { class: 'groot', disabled: teVroeg || !ikBesteld || !k.length, onclick: () => { draaiVragen = true; rondeSectie(); } }, t('🎡 Draai aan het rad', '🎡 Spin the wheel')),
      !draaiVragen && k.length ? el('p', { class: 'muted klein' }, nietBevestigd.length
        ? t(`Bevestigd: ${k.length - nietBevestigd.length} van ${k.length}. Nog niet: ${nietBevestigd.join(', ')}.`,
          `Confirmed: ${k.length - nietBevestigd.length} of ${k.length}. Not yet: ${nietBevestigd.join(', ')}.`)
        : t(`Iedereen op het rad heeft bevestigd (${k.length}).`, `Everyone on the wheel has confirmed (${k.length}).`)) : null,
      teVroeg ? el('p', { class: 'muted klein' }, t(`Draaien kan vanaf ${DRAAIEN_VANAF_UUR}:00 uur, zodat iedereen eerst kan bestellen.`,
        `You can spin from ${DRAAIEN_VANAF_UUR}:00 (noon), so everyone gets the chance to order first.`))
      : !ikBesteld ? el('p', { class: 'muted klein' }, t('Bestel eerst zelf iets; dan kun je ook draaien.', 'Order something yourself first; then you can spin too.')) : null,
      el('p', { class: 'muted klein' }, t('Na het draaien sluit de bestelling.', 'Spinning closes the order.')
        + (ronde.geopendDoor ? ' ' + t(`Geopend door ${voornaam(naamVan(ronde.geopendDoor))}.`, `Opened by ${voornaam(naamVan(ronde.geopendDoor))}.`) : ''))));
  }

  if (!ronde.betaler) {
    return sec.replaceChildren(el('section', { class: 'panel' }, el('h2', {}, t('De bestelling is gesloten', 'The order is closed')),
      el('p', { class: 'muted' }, t('Er is (nog) niet aan het rad gedraaid.', 'The wheel has not been spun (yet).'))));
  }

  // --- er is gedraaid
  const winnaar = k.findIndex((x) => x.id === ronde.betaler);
  const ikBetaal = ronde.betaler === ik.id;
  // Per persoon onthouden of je de draai al zag (niet per browser: anders mist een tweede link in dezelfde browser hem).
  const gezienSleutel = `${GEZIEN}${datum}-${ik.id}`;
  let gezien = false;
  try { gezien = localStorage.getItem(gezienSleutel) === '1'; } catch { /* privé-venster */ }
  if (!gezien && winnaar >= 0) return speelDraai(winnaar, gezienSleutel);
  if (winnaar >= 0) rad.zetOp(winnaar);

  const uitslag = el('section', { class: 'panel radpaneel' },
    el('h2', { class: 'uitslag' }, ikBetaal ? t('🎉 Jij betaalt deze keer!', '🎉 You’re paying this time!')
      : t(`${naamVan(ronde.betaler)} betaalt deze keer`, `${naamVan(ronde.betaler)} pays this time`)),
    radBlok,
    el('p', { class: 'muted klein' }, `${t('Gedraaid door', 'Spun by')} ${ronde.gedraaidDoor === ik.id ? t('jou', 'you') : voornaam(naamVan(ronde.gedraaidDoor))}.`),
    winnaar >= 0 ? el('button', { class: 'secondary', onclick: () => speelDraai(winnaar, gezienSleutel) }, t('↻ Nog een keer zien', '↻ Watch again')) : null);

  sec.replaceChildren(uitslag, ...(ikBetaal ? betalerBlokken() : deelnemerBlokken()));
}

/** Speelt de draai af: rad in beeld, ~6 seconden draaien, dan de uitslag. */
function speelDraai(winnaar, gezienSleutel) {
  const sec = document.getElementById('ronde');
  radBezig = true;
  sec.replaceChildren(el('section', { class: 'panel radpaneel draait' },
    el('h2', {}, t('Het rad draait…', 'The wheel is spinning…')),
    el('div', { class: 'rad' }, el('div', { class: 'wijzer' }), rad.canvas)));
  sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
  rad.draaiNaar(winnaar, 6000).then(() => {
    try { localStorage.setItem(gezienSleutel, '1'); } catch { /* geen opslag: dan draait hij de volgende keer weer */ }
    radBezig = false;
    rondeSectie();
    sec.querySelector('.uitslag')?.classList.add('feest');
  });
}

async function draai(e) {
  draaiVragen = false;
  if (teVroegOmTeDraaien()) {
    alert(t(`Draaien kan pas vanaf ${DRAAIEN_VANAF_UUR}:00 uur.`, `You can only spin from ${DRAAIEN_VANAF_UUR}:00.`));
    return rondeSectie();
  }
  if (e?.target) e.target.disabled = true;
  if (bewaarTimer) await bewaarNu();
  const k = kandidaten();
  if (!k.length) return;
  const i = crypto.getRandomValues(new Uint32Array(1))[0] % k.length;
  try { await opslag.draai(datum, k[i].id, ik.id); } catch (x) { fout(x); rondeSectie(); }
}

function betaalOverzicht(alsBetaler) {
  const anderen = metNamen(bestellingen.filter((b) => regelsVan(b).length && b.id !== ronde.betaler))
    .sort((a, b) => a.naam.localeCompare(b.naam, 'nl'));
  if (!anderen.length) return el('p', { class: 'muted' }, t('Niemand anders heeft besteld.', 'Nobody else ordered.'));
  return el('div', {}, anderen.map((b) => el('div', { class: 'person betaalrij' },
    el('div', {}, el('strong', {}, b.naam), el('small', {}, euro(totaalVan(b.regels)))),
    el('div', { class: 'actions' },
      b.ontvangen ? el('span', { class: 'chip ok' }, t('✓ ontvangen', '✓ received'))
        : b.betaald ? el('span', { class: 'chip wacht' }, t('zegt: betaald', 'says: paid')) : el('span', { class: 'chip' }, t('nog niet', 'not yet')),
      alsBetaler ? el('button', { class: b.ontvangen ? 'paid' : 'secondary', onclick: () => opslag.zetOntvangen(datum, b.id, !b.ontvangen).catch(fout) },
        b.ontvangen ? t('Ontvangen ✓', 'Received ✓') : t('Ontvangen?', 'Received?')) : null))));
}

function betalerBlokken() {
  const lijst = bestellijst(metNamen(bestellingen));
  const lijstTekst = lijst.map((g) => `${g.aantal}x ${g.naam}${g.opmerking ? ` (${g.opmerking})` : ''}`).join('\n');
  const totaal = bestellingen.reduce((s, b) => s + totaalVan(b.regels), 0);
  const nogTeOntvangen = bestellingen.filter((b) => b.id !== ik.id && regelsVan(b).length && !b.ontvangen);
  const openBedrag = nogTeOntvangen.reduce((s, b) => s + totaalVan(b.regels), 0);

  if (!tikkieVeld) {
    tikkieVeld = el('input', { type: 'url', inputmode: 'url', placeholder: 'https://tikkie.me/pay/…', 'aria-label': t('Betaallink', 'Payment link') });
    tikkieVeld.value = ronde.tikkie || '';
  }
  const herinnering = () => {
    const wie = metNamen(nogTeOntvangen.filter((b) => !b.betaald)).map((b) => `${voornaam(b.naam)} ${euro(totaalVan(b.regels))}`);
    return t(`🍟 Friet van ${dag(datum)}: nog even betalen graag!`, `🍟 Fries of ${dag(datum)}: please pay when you can!`)
      + `\n${wie.join('\n')}${ronde.tikkie ? `\n\n${t('Betalen', 'Pay')}: ${ronde.tikkie}` : ''}`;
  };

  if (!bonEl) {
    bonEl = bonPaneel({ tekst: ronde.bonTekst || '', opslaan: (tekst, bonTotaal) => opslag.zetBetalerVelden(datum, { bonTekst: tekst, bonTotaal }), en: EN });
  }
  const bon = leesBon(ronde.bonTekst);
  const meldingen = (ronde.bonTotaal != null || ronde.bonTekst)
    ? vergelijk(besteldeRegels(bestellingen), bon.regels, ronde.bonTotaal ?? null, totaal, TAAL) : null;

  return [
    el('section', { class: 'panel' },
      el('div', { class: 'panel-head' }, el('h2', {}, t('Bestellen bij De Posthoorn', 'Ordering at De Posthoorn')),
        el('button', { class: 'secondary', onclick: (e) => kopieer(lijstTekst, e.target) }, t('Kopieer', 'Copy'))),
      lijst.map((g) => el('div', { class: 'line' },
        el('div', {}, el('strong', {}, `${g.aantal} × ${g.naam}`), g.opmerking ? el('small', {}, g.opmerking) : null),
        el('small', { class: 'who' }, g.wie.join(', ')))),
      el('div', { class: 'sum' }, el('span', {}, t('Totaal (menuprijzen)', 'Total (menu prices)')), el('strong', {}, euro(totaal)))),
    el('section', { class: 'panel' },
      el('h2', {}, t('Jouw betaallink', 'Your payment link')),
      el('p', { class: 'muted' }, t('Maak een Tikkie (of ander betaalverzoek) zonder vast bedrag en plak de link hier. Ieder ziet hieronder in de app hoeveel hij jou moet betalen.',
        'Create a Tikkie (or another payment request) without a fixed amount and paste the link here. Everyone sees in the app how much they owe you.')),
      el('form', { class: 'inline', onsubmit: async (e) => {
        e.preventDefault();
        const v = tikkieVeld.value.trim();
        if (v && !/^https:\/\/\S+$/.test(v)) return alert(t('Plak een link die met https:// begint.', 'Paste a link that starts with https://.'));
        try { tikkieVeld.blur(); await opslag.zetBetalerVelden(datum, { tikkie: v }); zetStatus(t('✓ Betaallink opgeslagen', '✓ Payment link saved'), 'ok'); } catch (x) { fout(x); }
      } }, tikkieVeld, el('button', {}, t('Opslaan', 'Save')))),
    el('section', { class: 'panel' },
      el('div', { class: 'panel-head' }, el('h2', {}, t('Wie heeft betaald?', 'Who has paid?')),
        nogTeOntvangen.some((b) => !b.betaald) ? el('button', { class: 'secondary', onclick: (e) => kopieer(herinnering(), e.target) }, t('Kopieer herinnering', 'Copy reminder')) : null),
      el('p', { class: 'muted' }, t('Vink "Ontvangen" aan zodra het geld op je rekening staat.', 'Tick "Received" once the money is in your account.')),
      betaalOverzicht(true),
      el('div', { class: 'sum' }, el('span', {}, t('Nog te ontvangen', 'Still to receive')), el('strong', {}, euro(openBedrag))),
      el('p', { class: 'muted klein' }, t(`Jouw eigen deel: ${euro(totaalVan(regelsVan(mijn())))} (hoef je niet over te maken).`,
        `Your own share: ${euro(totaalVan(regelsVan(mijn())))} (no need to transfer it).`))),
    el('section', { class: 'panel' },
      el('details', { open: (bonOpen ??= !!ronde.bonTekst) || undefined, ontoggle: (e) => { bonOpen = e.target.open; } }, el('summary', {}, el('h2', { class: 'inline-h2' }, t('Bon uitlezen en controleren', 'Read and check the receipt'))),
        meldingen === null ? null : meldingen.length
          ? el('ul', { class: 'meldingen' }, meldingen.map((m) => el('li', { class: 'm-' + m.soort }, m.tekst)))
          : el('p', { class: 'notice ok' }, t('Bon en bestellingen komen overeen.', 'Receipt and orders match.')),
        bonEl)),
  ];
}

/** De hele bestelling voor iedereen: heeft de betaler het druk, dan kan een ander hem bij De Posthoorn plaatsen. */
function heleBestellingBlok(betaler) {
  const lijst = bestellijst(metNamen(bestellingen));
  const lijstTekst = lijst.map((g) => `${g.aantal}x ${g.naam}${g.opmerking ? ` (${g.opmerking})` : ''}`).join('\n');
  const totaal = bestellingen.reduce((s, b) => s + totaalVan(b.regels), 0);
  return el('section', { class: 'panel' }, el('details', { open: lijstOpen || undefined, ontoggle: (e) => { lijstOpen = e.target.open; } },
    el('summary', {}, t('Hele bestelling bekijken', 'View the whole order')),
    el('div', { class: 'panel-head' },
      el('p', { class: 'muted klein' }, t(`Heeft ${betaler} het druk? Dan kan iemand anders de bestelling met Kopieer bij De Posthoorn plaatsen. Betalen doe je nog steeds aan ${betaler}.`,
        `Is ${betaler} busy? Then someone else can place the order at De Posthoorn using Copy. You still pay ${betaler}.`)),
      el('button', { class: 'secondary', onclick: (e) => kopieer(lijstTekst, e.target) }, t('Kopieer', 'Copy'))),
    lijst.map((g) => el('div', { class: 'line' },
      el('div', {}, el('strong', {}, `${g.aantal} × ${g.naam}`), g.opmerking ? el('small', {}, g.opmerking) : null),
      el('small', { class: 'who' }, g.wie.join(', ')))),
    el('div', { class: 'sum' }, el('span', {}, t('Totaal (menuprijzen)', 'Total (menu prices)')), el('strong', {}, euro(totaal)))));
}

function deelnemerBlokken() {
  const m = mijn();
  const betaler = voornaam(naamVan(ronde.betaler));
  const blokken = [];
  if (regelsVan(m).length) {
    const bedrag = totaalVan(m.regels);
    blokken.push(el('section', { class: 'panel betalen' },
      el('h2', {}, t(`Jij betaalt ${betaler} ${euro(bedrag)}`, `You pay ${betaler} ${euro(bedrag)}`)),
      ronde.tikkie
        ? el('a', { class: 'button groot', href: ronde.tikkie, target: '_blank', rel: 'noopener noreferrer' }, t(`Betalen via de link van ${betaler}`, `Pay via ${betaler}’s link`))
        : el('p', { class: 'muted' }, t(`${betaler} zet de betaallink er zo in.`, `${betaler} will add the payment link shortly.`)),
      el('button', { class: (m.betaald ? 'paid' : 'secondary') + ' groot', onclick: () => opslag.zetBetaald(datum, ik.id, !m.betaald).catch(fout) },
        m.betaald ? t('✓ Ik heb betaald', '✓ I have paid') : t('Ik heb betaald', 'I have paid')),
      el('p', { class: 'muted klein' }, m.ontvangen ? t(`✓ ${betaler} heeft het ontvangen. Klaar!`, `✓ ${betaler} has received it. All done!`)
        : m.betaald ? t(`Wacht op bevestiging van ${betaler}.`, `Waiting for ${betaler} to confirm.`)
          : t(`Betaald? Vink het aan; ${betaler} bevestigt het daarna.`, `Paid? Tick it; ${betaler} will confirm afterwards.`))));
  } else {
    blokken.push(el('section', { class: 'panel' }, el('p', { class: 'muted' }, t('Je deed deze keer niet mee.', 'You didn’t join this time.'))));
  }
  blokken.push(heleBestellingBlok(betaler));
  blokken.push(el('section', { class: 'panel' }, el('details', { open: overzichtOpen || undefined, ontoggle: (e) => { overzichtOpen = e.target.open; } }, el('summary', {}, t('Wie heeft er al betaald?', 'Who has paid already?')), betaalOverzicht(false))));
  return blokken;
}

// ---------------------------------------------------------------- 2. bestellen

// Keuzes (formaat, smaak, menu, extra saus…) komen van De Posthoorn: menu.optiegroepen, per product p.opties.
// Een regel bewaart de gekozen keuzes (namen) en heeft ze ook in zijn naam: "Friet mayonaise: Groot".
const groepenVan = (p) => (p.opties || []).map((g) => menu.optiegroepen?.[g]).filter(Boolean);
const product = (id) => (productMap ??= new Map(menu.categorieen.flatMap((c) => c.producten).map((p) => [p.id, p]))).get(id);

/** Regel voor product p met deze keuzes (namen, in de volgorde van de groepen), of null als de keuzes niet (meer) kloppen. */
function maakRegel(p, keuzes = [], aantal = 1, opmerking = '') {
  const rest = [...keuzes];
  let extra = 0;
  for (const g of groepenVan(p)) {
    let n = 0;
    for (const k of g.keuzes) {
      const i = rest.indexOf(k.naam);
      if (i >= 0) { rest.splice(i, 1); extra += k.cents; n++; }
    }
    if (n < g.min || n > g.max) return null;
  }
  if (rest.length) return null;
  return {
    id: p.id, naam: keuzes.length ? `${p.naam}: ${keuzes.join(', ')}` : p.naam, ...(keuzes.length ? { keuzes } : {}),
    cents: p.cents + extra, ...(p.statiegeld ? { statiegeld: p.statiegeld } : {}), ...(p.delen ? { delen: p.delen } : {}), aantal, opmerking,
  };
}

/** Een bewaarde regel (favoriet, vorige keer) opnieuw opbouwen met de prijzen van nu; null als het product of een keuze weg is. */
function herbouw(r) {
  const p = product(r.id);
  if (!p) return null;
  // Regels van vóór de keuzes (geen r.keuzes): het formaat was toen altijd het kleinste (de menuprijs).
  // Andere verplichte keuzes (smaak, menu) raden we niet; dan meldt bestelOpnieuw dat je hem opnieuw kiest.
  const keuzes = r.keuzes ?? groepenVan(p).filter((g) => /formaat/i.test(g.naam)).flatMap((g) => g.keuzes.slice(0, g.min).map((k) => k.naam));
  return maakRegel(p, keuzes, Math.max(1, Math.min(MAX_AANTAL, r.aantal || 1)), String(r.opmerking || '').slice(0, 80));
}

/** Zet een regel in de mand; dezelfde regel zonder opmerking telt op. false als het niet past. */
function voegRegel(r) {
  const bestaand = regels.find((x) => x.id === r.id && x.naam === r.naam && !x.opmerking && !r.opmerking);
  if (bestaand) bestaand.aantal = Math.min(MAX_AANTAL, bestaand.aantal + r.aantal);
  else if (regels.length >= MAX_REGELS) { alert(t('Dat zijn wel heel veel regels.', 'That’s an awful lot of lines.')); return false; }
  else regels.push(r);
  return true;
}

/** + bij een product: zonder keuzes meteen in de mand, anders eerst het keuzepaneel (keuzes = null). */
function voegToe(p, keuzes = null) {
  if (keuzes === null && groepenVan(p).length) return keuzePaneel(p);
  const r = maakRegel(p, keuzes || []);
  if (!r || !voegRegel(r)) return;
  mandSectie();
  plan();
  const knop = document.querySelector(`[data-pid="${p.id}"]`);
  if (knop) { knop.classList.add('tik'); setTimeout(() => knop.classList.remove('tik'), 350); }
}

/** Keuzes kiezen onder het product (formaat, smaak, extra saus…); nog een keer op + klapt het weer dicht. */
function keuzePaneel(p) {
  const open = document.querySelector('.keuzepaneel');
  open?.remove();
  if (open?.dataset.pid === p.id) return;
  const groepen = groepenVan(p);
  const gekozen = groepen.map(() => new Set());
  const prijs = el('strong', {});
  const hint = el('small', { class: 'muted' });
  const knop = el('button', { onclick: () => {
    const keuzes = groepen.flatMap((g, i) => g.keuzes.filter((k) => gekozen[i].has(k.naam)).map((k) => k.naam));
    if (!maakRegel(p, keuzes)) return;
    paneel.remove();
    voegToe(p, keuzes);
  } }, t('Toevoegen', 'Add'));
  const sets = groepen.map((g, i) => {
    const enkel = g.max === 1;
    const naam = `keuze-${p.id}-${i}`;
    const uitleg = enkel ? (g.min ? t('kies er één', 'pick one') : t('mag leeg', 'optional'))
      : g.min ? t(`kies ${g.min} tot ${g.max}`, `pick ${g.min} to ${g.max}`) : t('optioneel, meer mag', 'optional, pick any');
    const opties = g.keuzes.map((k) => el('label', { class: 'optie' },
      el('input', { type: enkel ? 'radio' : 'checkbox', name: naam, value: k.naam, onchange: (e) => {
        if (enkel) gekozen[i].clear();
        if (e.target.checked) gekozen[i].add(k.naam); else gekozen[i].delete(k.naam);
        werkBij();
      } }),
      k.naam, k.cents ? el('small', {}, ` +${euro(k.cents)}`) : null));
    if (enkel && !g.min) {
      opties.unshift(el('label', { class: 'optie' }, el('input', { type: 'radio', name: naam, checked: true, onchange: () => { gekozen[i].clear(); werkBij(); } }), t('Geen', 'None')));
    }
    return el('fieldset', {}, el('legend', {}, g.naam, el('small', {}, ` — ${uitleg}`)), opties);
  });
  function werkBij() {
    const extra = groepen.reduce((s, g, i) => s + g.keuzes.filter((k) => gekozen[i].has(k.naam)).reduce((t2, k) => t2 + k.cents, 0), 0);
    prijs.textContent = euro(p.cents + extra);
    const ontbreekt = groepen.filter((g, i) => gekozen[i].size < g.min).map((g) => g.naam.toLowerCase());
    hint.textContent = ontbreekt.length ? t(`Kies nog: ${ontbreekt.join(', ')}`, `Still to choose: ${ontbreekt.join(', ')}`) : '';
    knop.disabled = ontbreekt.length > 0;
    groepen.forEach((g, i) => {
      if (g.max === 1) return;
      for (const inp of sets[i].querySelectorAll('input')) inp.disabled = !inp.checked && gekozen[i].size >= g.max;
    });
  }
  const paneel = el('div', { class: 'keuzepaneel', 'data-pid': p.id }, sets,
    el('div', { class: 'keuzevoet' }, el('div', {}, prijs, hint),
      el('div', { class: 'inline' }, el('button', { class: 'secondary', onclick: () => paneel.remove() }, t('Annuleren', 'Cancel')), knop)));
  werkBij();
  document.querySelector(`.product[data-id="${p.id}"]`)?.after(paneel);
  paneel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function mandSectie() {
  const mand = document.getElementById('bestelling');
  mand.hidden = !ronde;
  if (!ronde) return;
  const open = ronde.open;
  const bevestigd = open && !!mijn()?.bevestigd;
  const vast = !open || bevestigd;
  const lijst = vast ? regelsVan(mijn()) : regels;
  const kids = [el('div', { class: 'panel-head' }, el('h2', {}, t('Jouw bestelling', 'Your order')),
    bevestigd ? el('span', { class: 'chip ok' }, t('✓ bevestigd', '✓ confirmed')) : null)];
  if (!lijst.length) kids.push(el('p', { class: 'muted' }, open ? t('Nog niets gekozen. Tik hieronder op + bij wat je wilt.', 'Nothing chosen yet. Tap + below next to what you want.')
    : t('Je hebt niets besteld.', 'You didn’t order anything.')));
  lijst.forEach((r, i) => {
    if (vast) {
      kids.push(el('div', { class: 'line' },
        el('div', {}, el('strong', {}, `${r.aantal} × ${r.naam}`), r.opmerking ? el('small', {}, r.opmerking) : null),
        el('strong', {}, euro((r.cents + (r.statiegeld || 0)) * r.aantal))));
      return;
    }
    const wijzig = (d) => { r.aantal += d; if (r.aantal < 1) regels.splice(i, 1); mandSectie(); plan(); };
    kids.push(el('div', { class: 'mandregel' },
      el('div', { class: 'mandnaam' }, el('strong', {}, r.naam),
        el('input', { class: 'opm', value: r.opmerking, placeholder: t('+ opmerking (bv. zonder ui)', '+ note (e.g. no onion)'), maxlength: 80, 'aria-label': t('Opmerking bij ', 'Note for ') + r.naam,
          oninput: (e) => { r.opmerking = e.target.value; plan(); } })),
      el('div', { class: 'stepper' },
        el('button', { class: 'secondary rond', 'aria-label': t('Eén minder', 'One less'), onclick: () => wijzig(-1) }, r.aantal === 1 ? '🗑' : '−'),
        el('span', { class: 'aantal' }, r.aantal),
        el('button', { class: 'secondary rond', 'aria-label': t('Eén meer', 'One more'), disabled: r.aantal >= MAX_AANTAL, onclick: () => wijzig(1) }, '+')),
      el('strong', { class: 'bedrag' }, euro((r.cents + (r.statiegeld || 0)) * r.aantal))));
  });
  kids.push(el('div', { class: 'sum' }, el('span', {}, t('Jouw totaal', 'Your total')), el('strong', {}, euro(totaalVan(lijst)))));
  if (favorieten && lijst.length) {
    kids.push(isFavoriet(lijst) ? el('p', { class: 'muted klein' }, t('★ Deze bestelling staat in je favorieten.', '★ This order is in your favourites.'))
      : el('button', { class: 'secondary favknop', onclick: (e) => bewaarFavoriet(lijst, e.target) }, t('☆ Bewaar als favoriet', '☆ Save as favourite')));
  }
  if (lijst.some((r) => r.statiegeld)) kids.push(el('p', { class: 'muted klein' }, t('Inclusief statiegeld op blikjes/flesjes.', 'Including deposit on cans/bottles.')));
  if (bevestigd) {
    kids.push(el('p', { class: 'notice ok' }, t('✓ Je bestelling is bevestigd. Je staat op het rad; meer hoef je nu niet te doen.',
      '✓ Your order is confirmed. You’re on the wheel; nothing else to do for now.')),
    el('button', { class: 'secondary', onclick: (e) => zetBevestigd(false, e.target) }, t('Wijzigen', 'Change')),
    el('p', { class: 'muted klein' }, t('Wijzigen kan tot er aan het rad gedraaid is.', 'You can change it until the wheel is spun.')));
  } else if (open && lijst.length) {
    kids.push(el('button', { class: 'groot', onclick: (e) => zetBevestigd(true, e.target) }, t('✓ Bestelling bevestigen', '✓ Confirm my order')),
      el('p', { class: 'muted klein' }, t('Klaar met kiezen? Bevestig je bestelling, dan zien de anderen dat je klaar bent. Wat je aanklikt is al bewaard.',
        'Done choosing? Confirm your order so the others can see you’re done. What you pick is already saved.')));
  }
  mand.replaceChildren(...kids);
  tellers();
}

/** Bij elk product in het menu hoeveel je er al in je bestelling hebt (alle keuzes samen). */
function tellers() {
  const aantal = new Map();
  for (const r of regels) aantal.set(r.id, (aantal.get(r.id) || 0) + r.aantal);
  for (const rij of document.querySelectorAll('.product[data-id]')) {
    const n = aantal.get(rij.dataset.id) || 0;
    const teller = rij.querySelector('.teller');
    teller.hidden = !n;
    teller.textContent = `${n}×`;
    rij.classList.toggle('besteld', n > 0);
  }
}

function menuSectie() {
  const sec = document.getElementById('menu');
  sec.hidden = !ronde?.open || !!mijn()?.bevestigd;
  if (sec.hidden || sec.childElementCount) return;
  const zoek = el('input', { type: 'search', id: 'zoek', placeholder: t('Zoek friet, snack, broodje…', 'Search fries, snacks, sandwiches…'), 'aria-label': t('Zoeken', 'Search'), oninput: filter });
  const chips = el('nav', { class: 'chips' }, menu.categorieen.map((c, i) =>
    el('a', { href: '#cat' + i, onclick: (e) => { e.preventDefault(); document.getElementById('cat' + i).scrollIntoView({ behavior: 'smooth' }); } }, c.naam)));
  const lijsten = menu.categorieen.map((c, i) => el('div', { class: 'categorie', id: 'cat' + i },
    el('h3', {}, c.naam),
    c.producten.map((p) => {
      const groepen = groepenVan(p);
      // Zoeken vindt ook de keuzes: "aardbei" geeft de smoothies én de milkshakes (smaak aardbei).
      const zoekOp = [p.naam, c.naam, ...groepen.flatMap((g) => g.keuzes.map((k) => k.naam))].join(' ').toLowerCase();
      return el('div', { class: 'product', 'data-id': p.id, 'data-zoek': zoekOp },
      el('div', {}, el('strong', {}, el('span', { class: 'teller', hidden: true }), p.naam),
        el('span', { class: 'price' }, euro(p.cents), p.statiegeld ? el('small', {}, ` + ${euro(p.statiegeld)} ${t('statiegeld', 'deposit')}`) : null),
        groepen.length ? el('small', {}, t('kies: ', 'choose: ') + groepen.map((g) => g.naam.toLowerCase()).join(', ')) : null),
      el('button', { class: 'rond plus', 'data-pid': p.id, 'aria-label': t(p.naam + ' toevoegen', 'Add ' + p.naam), onclick: () => voegToe(p) }, '+'));
    })));
  const bijgewerkt = menu.bijgewerkt ? new Date(menu.bijgewerkt).toLocaleDateString(EN ? 'en-GB' : 'nl-NL', { day: 'numeric', month: 'long' }) : '?';
  sec.replaceChildren(el('section', { class: 'panel' }, el('h2', {}, t('Wat wil je?', 'What would you like?')),
    EN ? el('p', { class: 'muted klein' }, 'The menu is in Dutch, just like on the De Posthoorn website.') : null,
    el('div', { id: 'favorieten' }),
    zoek, chips, lijsten,
    el('p', { class: 'muted klein' }, menu.live
      ? t('Menu en prijzen live van de website van De Posthoorn.', 'Menu and prices live from the De Posthoorn website.')
      : t(`Menu en prijzen van de website van De Posthoorn, bijgewerkt ${bijgewerkt}.`, `Menu and prices from the De Posthoorn website, updated ${bijgewerkt}.`))));
  favSectie();
  tellers();
}

// ---------------------------------------------------------------- favorieten en vorige keer

/** Wat we van een regel bewaren in een favoriet: genoeg om hem met de prijzen van nu opnieuw op te bouwen. */
const kaal = (r) => ({ id: r.id, naam: r.naam, ...(r.keuzes ? { keuzes: r.keuzes } : {}), aantal: r.aantal, opmerking: r.opmerking || '' });
const sleutelVan = (lijst) => lijst.map((r) => `${r.id}|${r.naam}|${r.aantal}|${r.opmerking || ''}`).sort().join('\n');
const isFavoriet = (lijst) => !!favorieten?.some((f) => sleutelVan(f.regels) === sleutelVan(lijst.map(kaal)));
const samenvatting = (lijst) => lijst.map((r) => `${r.aantal}× ${r.naam}${r.opmerking ? ` (${r.opmerking})` : ''}`).join(' · ');

async function bewaarFavoriet(lijst, knop) {
  if (favorieten.length >= MAX_FAVORIETEN) return alert(t(`Je hebt al ${MAX_FAVORIETEN} favorieten. Haal er eerst een weg (✕ bij je favorieten).`,
    `You already have ${MAX_FAVORIETEN} favourites. Remove one first (✕ next to your favourites).`));
  if (knop) knop.disabled = true;
  await zetFavorieten([...favorieten, { regels: lijst.map(kaal) }]);
}

async function zetFavorieten(nieuw) {
  try {
    await opslag.bewaarFavorieten(ik.id, nieuw);
    favorieten = nieuw;
  } catch (e) {
    console.error(e);
    alert(t('Favorieten bewaren lukte niet. Probeer het later nog eens.', 'Saving favourites didn’t work. Please try again later.'));
  }
  favSectie();
  mandSectie();
}

/** Een favoriet (of vorige keer) in de mand, met de prijzen van nu. Wat niet meer op het menu staat, wordt gemeld. */
function bestelOpnieuw(lijst) {
  const weg = [];
  for (const r of lijst) {
    const nieuw = herbouw(r);
    if (!nieuw) weg.push(r.naam);
    else if (!voegRegel(nieuw)) break;
  }
  mandSectie();
  plan();
  if (weg.length) alert(t(`Niet meer op het menu (of de keuzes zijn veranderd): ${weg.join(', ')}. Kies die even opnieuw.`,
    `No longer on the menu (or its choices changed): ${weg.join(', ')}. Please pick those again.`));
  document.getElementById('bestelling').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function favSectie() {
  const sec = document.getElementById('favorieten');
  if (!sec) return;
  const blok = (titel, lijst, knoppen) => {
    const nu = lijst.map(herbouw).filter(Boolean);
    return el('div', { class: 'fav' },
      el('div', { class: 'favtekst' }, titel ? el('small', {}, titel) : null, el('span', {}, samenvatting(lijst)),
        el('small', {}, nu.length ? euro(totaalVan(nu)) : t('staat niet meer op het menu', 'no longer on the menu'))),
      el('div', { class: 'inline' }, ...knoppen));
  };
  const items = (favorieten || []).map((f, i) => blok(null, f.regels, [
    el('button', { onclick: () => bestelOpnieuw(f.regels) }, t('+ Bestel dit', '+ Add this')),
    el('button', { class: 'secondary rond', title: t('Favoriet weghalen', 'Remove favourite'), 'aria-label': t('Favoriet weghalen', 'Remove favourite'),
      onclick: (e) => { e.target.disabled = true; zetFavorieten(favorieten.filter((_, j) => j !== i)); } }, '✕')]));
  if (vorigeKeer && !isFavoriet(vorigeKeer.regels)) {
    items.push(blok(t(`Vorige keer (${dag(vorigeKeer.datum)})`, `Last time (${dag(vorigeKeer.datum)})`), vorigeKeer.regels, [
      el('button', { onclick: () => bestelOpnieuw(vorigeKeer.regels) }, t('+ Bestel dit', '+ Add this')),
      favorieten ? el('button', { class: 'secondary rond', title: t('Bewaar als favoriet', 'Save as favourite'), 'aria-label': t('Bewaar als favoriet', 'Save as favourite'),
        onclick: (e) => bewaarFavoriet(vorigeKeer.regels, e.target) }, '☆') : null]));
  }
  sec.replaceChildren(...(items.length ? [el('h3', { class: 'favkop' }, t('⭐ Snel bestellen', '⭐ Quick order')), el('div', { class: 'stack' }, items)] : []));
}

/** Je laatste bestelling van de afgelopen weken (voor "Vorige keer"). */
async function laadVorigeKeer() {
  if (datum !== vrijdag) return;
  for (const dt of vorigeVrijdagen(vrijdag, 6)) {
    const bs = await opslag.bestellingen(dt).catch(() => []);
    const m = bs.find((b) => b.id === ik.id);
    if (regelsVan(m).length) { vorigeKeer = { datum: dt, regels: m.regels.map(kaal) }; return; }
  }
}

function filter() {
  const q = document.getElementById('zoek').value.toLowerCase().trim();
  for (const c of document.querySelectorAll('.categorie')) {
    let iets = false;
    for (const p of c.querySelectorAll('.product')) { p.hidden = !p.dataset.zoek.includes(q); iets ||= !p.hidden; }
    c.hidden = !iets;
  }
  document.querySelector('.chips').hidden = !!q;
}

// ---------------------------------------------------------------- eerdere vrijdagen met iets open

async function eerderSectie() {
  if (datum !== vrijdag) return;
  const items = [];
  for (const dt of vorigeVrijdagen(vrijdag, 4)) {
    const r = await opslag.ronde(dt).catch(() => null);
    if (!r?.betaler) continue;
    const bs = await opslag.bestellingen(dt).catch(() => []);
    const m = bs.find((b) => b.id === ik.id);
    const naar = link(dt);
    if (r.betaler !== ik.id && regelsVan(m).length && !m.ontvangen) {
      const wat = m.betaald ? t('betaald, wacht op bevestiging', 'paid, awaiting confirmation') : t('nog betalen', 'still to pay');
      items.push(el('a', { class: 'week', href: naar }, el('strong', {}, dag(dt)),
        el('span', {}, `${wat}: ${euro(totaalVan(m.regels))} ${t('aan', 'to')} ${voornaam(naamVan(r.betaler))}`),
        el('span', {}, t('Bekijken →', 'View →'))));
    }
    const teBevestigen = r.betaler === ik.id ? bs.filter((b) => b.id !== ik.id && regelsVan(b).length && !b.ontvangen) : [];
    if (teBevestigen.length) {
      const n = teBevestigen.length;
      items.push(el('a', { class: 'week', href: naar }, el('strong', {}, dag(dt)),
        el('span', {}, t(`jij betaalde: nog ${n} ${n === 1 ? 'betaling' : 'betalingen'} te bevestigen`, `you paid: ${n} ${n === 1 ? 'payment' : 'payments'} left to confirm`)),
        el('span', {}, t('Bekijken →', 'View →'))));
    }
  }
  const sec = document.getElementById('eerder');
  sec.replaceChildren(...(items.length ? [el('section', { class: 'panel' }, el('h2', {}, t('Nog openstaand', 'Still open')), el('div', { class: 'stack' }, items))] : []));
}

// ---------------------------------------------------------------- start

function tekenAlles() {
  if (!rondeGeladen || !bestellingenGeladen) return;
  if (!mandGeladen && ronde) { regels = regelsVan(mijn()).map((r) => ({ ...r })); mandGeladen = true; }
  rondeSectie();
  mandSectie();
  menuSectie();
}

/** Taalknop rechtsboven en de vaste teksten onderaan in de gekozen taal. */
function taalInstellen() {
  document.querySelector('header').append(el('button', { class: 'secondary taalknop', title: t('Switch to English', 'Naar het Nederlands'), onclick: wisselTaal },
    EN ? 'NL' : 'EN'));
  if (!EN) return;
  const uitleg = document.getElementById('uitleglink');
  uitleg.textContent = '❓ How does it work?';
  uitleg.href = 'uitleg-en.html';
  document.getElementById('voettekst').textContent = 'Our own order list · not linked to De Posthoorn · prices from their website';
  app.replaceChildren(el('p', { class: 'muted' }, 'Loading…'));
}

async function start() {
  taalInstellen();
  if (DEMO) document.body.prepend(el('div', { class: 'demobalk' }, t('DEMO-modus: alles blijft in deze browser. Vul firebase-config.js in om echt te delen.',
    'DEMO mode: everything stays in this browser.')));
  if (!token) return bericht('FrietVrijdag', t('Open je persoonlijke bestellink. Die krijg je van degene die FrietVrijdag beheert.',
    'Open your personal order link. You get it from whoever runs FrietVrijdag.'));
  try {
    ik = await opslag.koppel(token);
    if (!ik) return bericht(t('Link werkt niet', 'Link doesn’t work'), t('Deze link is niet (meer) geldig. Vraag een nieuwe aan.', 'This link is not valid (any more). Ask for a new one.'));
    const [ds, m] = await Promise.all([opslag.deelnemers(), laadMenu()]);
    ds.forEach((d) => namen.set(d.id, d));
    menu = m;
  } catch (e) {
    console.error(e);
    return bericht(t('Er ging iets mis', 'Something went wrong'), t('Laden lukte niet. Controleer je internet en vernieuw de pagina.', 'Loading failed. Check your internet connection and refresh the page.'));
  }
  app.replaceChildren(
    el('div', { class: 'heading' }, el('div', {},
      el('p', { class: 'eyebrow' }, 'FRIETVRIJDAG · ' + dag(datum).toUpperCase()),
      el('h1', {}, `${t('Hoi', 'Hi')} ${voornaam(ik.naam)}`),
      datum !== vrijdag ? el('p', {}, el('a', { href: link() }, t('← Naar deze vrijdag', '← To this Friday'))) : null)),
    el('div', { id: 'eerder' }),
    el('div', { id: 'ronde' }),
    el('section', { class: 'panel', id: 'bestelling', hidden: true }),
    el('div', { id: 'menu', hidden: true }));
  opslag.volgRonde(datum, (r) => {
    const wasOpen = ronde?.open;
    ronde = r; rondeGeladen = true;
    if (wasOpen && r && !r.open && bewaarTimer) { clearTimeout(bewaarTimer); bewaarTimer = null; zetStatus(t('Bestelling is gesloten', 'The order is closed'), 'fout'); }
    tekenAlles();
  });
  opslag.volgBestellingen(datum, (b) => { bestellingen = b; bestellingenGeladen = true; tekenAlles(); });
  eerderSectie();
  Promise.all([
    opslag.favorieten(ik.id).then((f) => { favorieten = Array.isArray(f) ? f : []; }).catch((e) => console.warn('Favorieten niet beschikbaar:', e.message)),
    laadVorigeKeer(),
  ]).then(() => { favSectie(); if (mandGeladen) mandSectie(); });
}

start();
