// Korte berichtjes als iets niet lukt, zodat een schakelaar niet stil terugspringt. Staat er een venster open, dan
// komt de fout ín dat venster: een melding op de pagina zou achter het venster vallen en niemand ziet hem.
//
// Eén regel voor wanneer een fout weggaat:
// - Geen verbinding is een toestand. Die staat in het storingsvak van de pagina en verdwijnt zodra Atlas er weer is.
// - Een mislukte actie is een gebeurtenis. Die blijft staan tot je hem sluit, het opnieuw probeert of dezelfde actie
//   later lukt. Nieuwe gegevens ophalen ruimt hem dus nooit op: je lamp is daarmee nog niet geschakeld.
import { laatstGeopendVenster } from './venstergeschiedenis';

type Fout = { sleutel: string; tekst: string; opnieuw?: () => void };
type FoutOpties = { venster?: HTMLDialogElement };

const recent = new Map<string, HTMLElement>();
const inhoud = new WeakMap<HTMLElement, Fout>();

function beperkMeldingen(meldingen: HTMLElement[]) {
  const vast = meldingen.find((el) => el.contains(document.activeElement));
  const zicht = new Set(vast ? [vast, ...meldingen.filter((el) => el !== vast).slice(-1)] : meldingen.slice(-2));
  meldingen.forEach((el) => { el.hidden = !zicht.has(el); });
}

function toonPaginaFouten() {
  beperkMeldingen([...document.querySelectorAll<HTMLElement>('#toasts .toast.fout[data-huis-melding]:not(.weg)')]);
}

function maakFoutToast(tekst: string) {
  const bericht = document.createElement('div');
  bericht.className = 'gl toast fout';
  bericht.setAttribute('role', 'alert');
  const binnen = document.createElement('div');
  binnen.className = 'gl-in';
  const regel = document.createElement('p');
  regel.className = 'toast-kop';
  const stip = document.createElement('span');
  stip.className = 'stip warm';
  const zin = document.createElement('span');
  zin.textContent = tekst;
  regel.append(stip, zin);
  binnen.append(regel);
  bericht.append(binnen);
  return { bericht, binnen, regel };
}

function sluitKnop(sleutels: string[]) {
  const sluit = document.createElement('button');
  sluit.type = 'button';
  sluit.textContent = '×';
  sluit.setAttribute('aria-label', 'Sluiten');
  sluit.onclick = () => wisFout(...sleutels);
  return sluit;
}

// De pagina blijft het scrollvlak. Alleen een bedekte bron schuift net boven de vaste melding.
export function bewaakHuisMeldingen() {
  const plek = document.getElementById('toasts')!;
  const vrijhouden = () => {
    if (!plek.closest('.g-app[data-scherm="huis"]') || !plek.offsetHeight || document.querySelector('dialog[open]')) return;
    const bron = document.activeElement?.closest('#scherm-huis :is(button, input, select)');
    if (!bron || (!bron.matches(':focus-visible') && !plek.querySelector('.g-toast:not(.weg) button'))) return;
    const doel = bron.getBoundingClientRect();
    const vak = plek.getBoundingClientRect();
    if (doel.right > vak.left && doel.left < vak.right && doel.bottom > vak.top && doel.top < vak.bottom)
      window.scrollBy({ top: doel.bottom - vak.top + 8, behavior: 'instant' });
  };
  new ResizeObserver(() => {
    document.documentElement.style.setProperty('--huis-bericht', `${plek.offsetHeight}px`);
    vrijhouden();
  }).observe(plek);
  document.addEventListener('focusin', vrijhouden);
}

/** Hoe lang een foutmelding in een venster blijft staan. */
const FOUT_IN_VENSTER = 10_000;

/** Het venster dat nu bovenop ligt: dat met de focus erin, anders het laatst geopende. */
function bovensteVenster(): HTMLDialogElement | null {
  const open = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')];
  if (!open.length) return null;
  return open.find((d) => d.contains(document.activeElement))
    ?? laatstGeopendVenster() ?? open[open.length - 1];
}

/** De plek in het venster voor terugkoppeling. Een venster zonder zo'n plek krijgt er een onderaan. */
function meldplek(venster: HTMLDialogElement): HTMLElement {
  const plekken = [...venster.querySelectorAll<HTMLElement>('[data-meldplek]')].filter((p) => p.isConnected);
  if (plekken.length) return plekken[plekken.length - 1];
  const plek = document.createElement('p');
  plek.className = 'g-meldplek';
  plek.dataset.meldplek = '';
  // Direct onder de kop, zodat hij ook in een lang venster meteen in beeld staat.
  const kop = venster.querySelector(':scope > .gl-in > .kop, :scope > header, :scope > .gl-in > header');
  if (kop) kop.after(plek);
  else (venster.querySelector('.gl-in') ?? venster).prepend(plek);
  return plek;
}

function bronVan(sleutel: string) {
  const dialoog = bovensteVenster();
  const bron = dialoog?.querySelector<HTMLElement>('[data-focus="schakel"], .tv-terug, .g-led-tabs [aria-pressed=true], #tv-sluit, .hb-sluit')
    ?? (sleutel === 'alles-uit' ? document.getElementById('alles-uit') : null)
    ?? [...document.querySelectorAll<HTMLElement>('[data-focus], [data-regel]')].find(el =>
      (el.dataset.focus === sleutel || el.dataset.regel === sleutel) && el.getClientRects().length);
  return bron?.getClientRects().length ? bron
    : document.querySelector<HTMLElement>('#scherm-huis [data-huis][aria-selected=true]');
}

function herstelKnoppen(plek: HTMLElement, fout: Fout) {
  const acties = document.createElement('span');
  acties.className = 'fout-acties';
  const huis = !!document.querySelector('.g-app[data-scherm="huis"]');
  const opnieuw = document.createElement('button');
  opnieuw.type = 'button';
  opnieuw.textContent = 'Opnieuw';
  if (huis) {
    const rest = document.createElement('span');
    rest.className = 'fout-lang';
    rest.textContent = '\u00a0proberen';
    opnieuw.append(rest);
  }
  opnieuw.onclick = () => {
    wisFout(fout.sleutel);
    fout.opnieuw?.();
  };
  const sluit = sluitKnop([fout.sleutel]);
  for (const knop of [opnieuw, sluit]) knop.className = 'g-pil g-mat';
  acties.append(opnieuw, sluit);
  plek.append(acties);
}

function verwijderFout(regel: HTMLElement, sleutel: string) {
  if (regel.contains(document.activeElement)) bronVan(sleutel)?.focus({ preventScroll: true });
  const plek = regel.matches('.g-venster-fout') ? regel.parentElement : null;
  regel.remove();
  if (!plek) return;
  const overige = [...plek.querySelectorAll<HTMLElement>('.g-venster-fout')];
  beperkMeldingen(overige);
  if (!overige.length) {
    plek.dataset.fout = 'false';
    plek.removeAttribute('aria-live');
  }
}

function foutInVenster(venster: HTMLDialogElement, fout: Fout) {
  const plek = meldplek(venster);
  const eerder = [...plek.querySelectorAll<HTMLElement>('.g-venster-fout')];
  if (eerder.some((el) => inhoud.get(el)?.sleutel === fout.sleutel)) return;
  const regel = document.createElement('span');
  regel.className = 'g-venster-fout';
  regel.setAttribute('role', 'alert');
  const zin = document.createElement('span');
  const reden = ' reageert niet';
  zin.textContent = fout.tekst;
  if (plek.closest('.huis-stand') && fout.tekst.endsWith(reden)) {
    const naam = document.createElement('span');
    naam.className = 'fout-naam';
    naam.textContent = fout.tekst.slice(0, -reden.length);
    naam.title = naam.textContent;
    zin.replaceChildren(naam, reden);
  }
  regel.append(zin);
  if (fout.opnieuw) herstelKnoppen(regel, fout);
  inhoud.set(regel, fout);
  plek.dataset.fout = 'true';
  // De fout kondigt zichzelf aan. De bestaande statusregel leest hem niet nogmaals voor.
  plek.setAttribute('aria-live', 'off');
  if (!eerder.length) plek.replaceChildren();
  beperkMeldingen([...eerder, regel]);
  plek.append(regel);
  if (zin.scrollHeight > zin.clientHeight) zin.tabIndex = 0;
  if (!fout.opnieuw) setTimeout(() => verwijderFout(regel, fout.sleutel), FOUT_IN_VENSTER);
}

export function wisFout(...sleutels: string[]) {
  for (const sleutel of sleutels) {
    const melding = recent.get(sleutel);
    if (melding) verwijderFout(melding, sleutel);
    recent.delete(sleutel);
  }
  toonPaginaFouten();
  document.querySelectorAll<HTMLElement>('.g-venster-fout').forEach((regel) => {
    const fout = inhoud.get(regel);
    if (fout && sleutels.includes(fout.sleutel)) verwijderFout(regel, fout.sleutel);
  });
}

export function meldFout(tekst: string, sleutel = tekst, opnieuw?: () => void, opties: FoutOpties = {}) {
  const fout: Fout = { sleutel, tekst, opnieuw };
  const venster = opties.venster ?? bovensteVenster();
  if (venster?.open) {
    const oud = recent.get(sleutel);
    if (oud) verwijderFout(oud, sleutel);
    recent.delete(sleutel);
    toonPaginaFouten();
    return foutInVenster(venster, fout);
  }
  const plek = document.getElementById('toasts');
  if (!plek || recent.get(sleutel)?.isConnected) return;
  const { bericht, binnen, regel } = maakFoutToast(tekst);
  if (plek.closest('.g-app[data-scherm="huis"]')) bericht.dataset.huisMelding = '';
  if (opnieuw) herstelKnoppen(binnen, fout);
  else binnen.append(sluitKnop([sleutel]));
  plek.append(bericht);
  recent.set(sleutel, bericht);
  toonPaginaFouten();
  if (regel.scrollHeight > regel.clientHeight) regel.tabIndex = 0;
  if (opnieuw) return;
  setTimeout(() => {
    if (!bericht.isConnected) return;
    if (recent.get(sleutel) === bericht) recent.delete(sleutel);
    bericht.classList.add('weg');
    toonPaginaFouten();
    setTimeout(() => bericht.remove(), 220);
  }, 6_000);
}

export type Toast = { vak: HTMLElement; weg: () => void };

/** Een oude bevestiging, zoals ‘Naam opgeslagen’, klopt niet meer zodra je iets nieuws opslaat. */
export function wisBevestiging() {
  document.querySelectorAll('#toasts .g-toast').forEach((oud) => oud.remove());
}

/**
 * Een bericht in #toasts dat na `duur` ms verdwijnt. Wijs je het aan of staat de focus erin, dan wacht de tijd; daarna
 * loopt hij verder. Verdwijnt een bericht met de focus erin, dan gaat de focus naar `terug` in plaats van naar de body.
 */
export function toast(inhoud: HTMLElement[], duur: number, terug?: () => HTMLElement | null): Toast {
  const vak = document.createElement('div');
  vak.className = 'gl toast g-toast';
  const binnen = document.createElement('div');
  binnen.className = 'gl-in';
  binnen.append(...inhoud);
  vak.append(binnen);
  const plek = document.getElementById('toasts');
  if (plek?.closest('.g-app[data-scherm="huis"]')) {
    vak.dataset.huisMelding = '';
    vak.setAttribute('role', 'status');
    plek.querySelectorAll('.g-toast').forEach((oud) => oud.remove());
    plek.append(vak);
  } else plek?.replaceChildren(vak);
  let over = duur;
  let begon = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wijst = false;
  let focus = false;
  let klaar = false;
  const weg = () => {
    if (klaar) return;
    klaar = true;
    clearTimeout(timer);
    const hadFocus = vak.contains(document.activeElement);
    vak.classList.add('weg');
    setTimeout(() => vak.remove(), 220);
    if (hadFocus) {
      const doel = terug?.();
      if (doel?.isConnected) {
        if (!doel.matches('button, a, input, select, textarea, [tabindex]')) doel.tabIndex = -1;
        doel.focus({ preventScroll: true });
      }
    }
  };
  const loop = () => {
    clearTimeout(timer);
    if (klaar || wijst || focus) return;
    begon = Date.now();
    timer = setTimeout(weg, over);
  };
  const wacht = () => {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    over = Math.max(2_000, over - (Date.now() - begon));
  };
  vak.addEventListener('pointerenter', () => { wijst = true; wacht(); });
  vak.addEventListener('pointerleave', () => { wijst = false; loop(); });
  vak.addEventListener('focusin', () => { focus = true; wacht(); });
  vak.addEventListener('focusout', (e) => {
    if (vak.contains(e.relatedTarget as Node | null)) return;
    focus = false;
    loop();
  });
  vak.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); weg(); }
    // De focus is hier vanzelf gekomen (de knop van net verdween). Tab gaat dan verder vanaf die plek, niet de pagina uit.
    if (e.key !== 'Tab' || vak.dataset.vanzelf === undefined) return;
    const doel = terug?.();
    if (!doel?.isConnected) return;
    delete vak.dataset.vanzelf;
    e.preventDefault();
    doel.focus({ preventScroll: true });
  });
  loop();
  return { vak, weg };
}

/** Zo lang staat een bevestiging met Ongedaan maken in beeld (en langer zolang je hem aanwijst of de focus erin staat). */
export const ACTIE_DUUR = 10_000;

/**
 * Een bevestiging met één knop, zoals Ongedaan maken. `focus` zet de focus meteen op de knop, voor als de knop waar je
 * net op drukte verdwijnt. Een ingedrukt gehouden toets (herhaling) activeert de knop niet per ongeluk.
 */
export function toonActie(
  bericht: string,
  knopTekst: string,
  actie: () => void,
  opties: { focus?: boolean; terug?: () => HTMLElement | null; duur?: number } = {},
) {
  const knop = document.createElement('button');
  knop.className = 'knop zacht';
  knop.type = 'button';
  knop.textContent = knopTekst;
  const tekst = document.createElement('strong');
  tekst.className = 'g-toast-tekst';
  tekst.textContent = bericht;
  const t = toast([tekst, knop], opties.duur ?? ACTIE_DUUR, opties.terug);
  t.vak.setAttribute('role', 'status');
  // Hield je de toets van de vorige knop nog vast, dan komen hier alleen herhalingen binnen: die tellen niet.
  let geblokkeerd = false;
  knop.addEventListener('keydown', (e) => { geblokkeerd = e.repeat && (geblokkeerd || !knop.dataset.gedrukt); if (!e.repeat) knop.dataset.gedrukt = '1'; });
  knop.addEventListener('pointerdown', () => { geblokkeerd = false; });
  knop.addEventListener('click', () => {
    if (geblokkeerd) return;
    t.weg();
    t.vak.remove();
    actie();
  });
  if (opties.focus) {
    t.vak.dataset.vanzelf = '';
    knop.focus({ preventScroll: true });
  }
  return t;
}

/** Een korte bevestiging zonder knop, zoals ‘Opgeslagen’. */
export function toonBevestiging(bericht: string, duur = 5_000) {
  const tekst = document.createElement('strong');
  tekst.className = 'g-toast-tekst';
  const vinkje = document.createElement('span');
  vinkje.className = 'g-toast-vink';
  vinkje.setAttribute('aria-hidden', 'true');
  vinkje.textContent = '✓';
  tekst.append(vinkje, bericht);
  const t = toast([tekst], document.querySelector('.g-app[data-scherm="huis"]') ? Math.min(duur, 2400) : duur);
  t.vak.setAttribute('role', 'status');
  return t;
}

/** POST met JSON; gooit een fout met de tekst van de server als het niet lukt. */
export async function post(adres: string, body?: unknown) {
  const antwoord = await fetch(adres, {
    method: 'POST',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!antwoord.ok) {
    const data = await antwoord.json().catch(() => ({}));
    throw new Error(data.fout ?? `Server gaf ${antwoord.status}`);
  }
}
