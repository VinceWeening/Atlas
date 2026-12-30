import { wijsOpMeer } from './vensterhulp';
import { gewoneTaal } from './gewonetaal';
import type { TegelApparaat } from './tegels';
import type { MediaDelen } from './media';

export type Ding = TegelApparaat & { plek?: string; media?: MediaDelen };
export const cameraInstelling = (a: { id: string; naam: string }) =>
  /autofocus|ir[_ -]?lamp/i.test(a.id + ' ' + a.naam) ||
  /^(switch|light)\.(?:cam|camera)[_0-9a-z]*_(?:detect|recordings|snapshots|motion|audio|improve_contrast|review_alerts|review_detections)$/.test(
    a.id,
  );
export const isTv = (a: Ding) =>
  a.soort === 'media_player' &&
  /(?:^|[\s_.-])(?:tv|beamer|televisie|googletv)(?:[\s_.\d-]|$)/i.test(a.id + ' ' + a.naam);
export const tvNaam = (naam: string) =>
  naam
    .trim()
    .toLowerCase()
    .replace(/[_ -]+/g, ' ');
export function bijElkaar(a: Ding, b: Ding) {
  return (
    a.id === b.id ||
    (isTv(a) && isTv(b) && tvNaam(a.naam) === tvNaam(b.naam) && a.id.replace(/_\d+$/, '') === b.id.replace(/_\d+$/, ''))
  );
}
export function hoofdApparaten<T extends Ding>(alle: T[]) {
  return alle.filter((a) => {
    if (cameraInstelling(a)) return false;
    if (!isTv(a)) return true;
    const groep = alle.filter((b) => bijElkaar(a, b));
    return groep.sort((x, y) => x.id.length - y.id.length || x.id.localeCompare(y.id))[0] === a;
  });
}
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, klasse = '', inhoud?: string) {
  const element = document.createElement(tag);
  if (klasse) element.className = klasse;
  if (inhoud != null) element.textContent = inhoud;
  return element;
}
export function knop(naam: string, doe: () => void, klasse = '') {
  const b = el('button', klasse, naam);
  b.type = 'button';
  b.addEventListener('click', doe);
  return b;
}
export function veld(naam: string, element: HTMLElement) {
  const label = el('label', 'hb-veld');
  label.append(el('span', '', naam), element);
  return label;
}
export function invoer(soort: string, waarde: string | number, wijzig: (s: string) => void) {
  const input = el('input');
  input.type = soort;
  input.value = String(waarde);
  input.addEventListener('input', () => wijzig(input.value));
  return input;
}
/** Een tijdveld dat zegt dat er nog niets staat: op een iPhone is een leeg tijdveld anders een blanco vakje. */
export function tijd(waarde: string, wijzig: (s: string) => void) {
  const vak = el('span', 'hb-tijd');
  const input = invoer('time', waarde, wijzig);
  const hint = el('span', 'hb-tijdhint', 'Kies een tijd');
  hint.setAttribute('aria-hidden', 'true');
  // Een half ingetypte tijd heeft nog geen waarde, maar is wel zichtbaar; dan geen hint eroverheen.
  const werkBij = () => { vak.toggleAttribute('data-leeg', !input.value && !input.validity.badInput); };
  for (const soort of ['input', 'change', 'blur']) input.addEventListener(soort, werkBij);
  werkBij();
  vak.append(input, hint);
  return vak;
}
export function keuze(waarden: [string, string, string?][], huidig: string, wijzig: (s: string) => void) {
  const select = el('select');
  const groepen = new Map<string, HTMLOptGroupElement>();
  for (const [id, naam, groep] of waarden) {
    const optie = new Option(naam, id);
    if (!groep) {
      select.add(optie);
      continue;
    }
    let vak = groepen.get(groep);
    if (!vak) {
      vak = el('optgroup');
      vak.label = groep;
      groepen.set(groep, vak);
      select.append(vak);
    }
    vak.append(optie);
  }
  if (!waarden.some(([id]) => id === huidig)) select.add(new Option(huidig || 'Kies…', huidig));
  select.value = huidig;
  select.addEventListener('change', () => wijzig(select.value));
  return select;
}
export function sluitKnop(label: string, actie: () => void) {
  const b = knop('', actie, 'hb-rond');
  b.setAttribute('aria-label', label);
  if (document.querySelector('.g-app[data-scherm="huis"]')) {
    b.classList.add('hb-sluit');
    b.append(symbool('sluit'));
  } else b.textContent = '×';
  return b;
}

export function dialoog(titel: string, breed = false) {
  const venster = el('dialog', 'hb hb-venster' + (breed ? ' hb-breed' : ''));
  venster.setAttribute('aria-label', titel);
  const kop = el('header', 'hb-rij');
  const sluit = sluitKnop('Sluiten', () => venster.close());
  kop.append(el('h2', '', titel), sluit);
  const inhoud = el('div', 'hb-inhoud');
  const melding = el('p', 'hb-melding');
  melding.setAttribute('role', 'status');
  melding.dataset.meldplek = '';
  const voet = el('footer', 'hb-acties');
  venster.append(kop, inhoud, melding, voet);
  wijsOpMeer(inhoud);
  document.querySelector('.g-app')!.append(venster);
  venster.addEventListener('close', () => venster.remove(), { once: true });
  venster.showModal();
  // venstergeschiedenis.ts luistert hiernaar, zodat dit bestand los te gebruiken blijft.
  venster.dispatchEvent(new Event('atlas-venster', { bubbles: true }));
  return { venster, inhoud, voet, melding, sluit };
}
export function fout(e: unknown) {
  if (!(e instanceof Error) || e.name !== 'Error') return 'Geen verbinding met Atlas.';
  return gewoneTaal(e.message, 'Dat lukt nu niet.');
}
export async function api<T>(pad: string, data?: unknown, method = 'PUT'): Promise<T> {
  let r: Response;
  try {
    r = await fetch('/api/huis/' + pad, {
      cache: 'no-store',
      // Een doorverwijzing is het aanmeldscherm voor Atlas. Volg hem niet, maar herken hem wel.
      redirect: 'manual',
      signal: AbortSignal.timeout(22000),
      ...(data === undefined
        ? method === 'DELETE' ? { method } : {}
        : { method, body: JSON.stringify(data), headers: { 'content-type': 'application/json' } }),
    });
  } catch {
    throw new Error('Geen verbinding. Controleer je netwerk en probeer opnieuw.');
  }
  if (r.type === 'opaqueredirect' || r.status === 401)
    throw new Error('Je bent niet meer aangemeld. Herlaad Atlas en meld je opnieuw aan.');
  const v = await r.json().catch(() => null);
  if (!r.ok || !v) throw new Error(v?.fout ?? 'Atlas reageert niet. Probeer opnieuw.');
  return v as T;
}

const paden: Record<string, string> = {
  sluit: 'M6 6l12 12M18 6L6 18',
  meer:'M5 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2 M12 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2 M19 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2',
  film:'M12 2Q9 2 3 19Q3 22 12 21Q21 22 21 19Q15 2 12 2Z M12 10l-3 7h6z',
  temperatuur: 'M14 13.5V5a3 3 0 0 0-6 0v8.5a5 5 0 1 0 6 0z M11 17v-6 M17 6h3 M17 10h2',
  hart: 'M20 5c-3-3-6-2-8 1-2-3-5-4-8-1-5 5 2 11 8 16 6-5 13-11 8-16z M3 12h5l2-3 3 6 2-3h6',
  camera:
    'M4 6h3l2-3h6l2 3h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  tv: 'M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M8 21h8',
  stroom: 'M12 2v9 M6 5a9 9 0 1 0 12 0',
  plus: 'M5 12h14 M12 5v14',
  vuur: 'M13 2c1 6-7 6-5 12-2-1-3-3-3-4-4 9 5 15 12 10 5-4 3-10 0-13 0 3-1 4-2 4 1-4-1-8-2-9z',
  speel: 'M6 4v16l13-8z',
  pauze: 'M8 5v14M16 5v14',
  min: 'M5 12h14',
  geluid: 'M3 9h4l5-4v14l-5-4H3z M16 8a6 6 0 0 1 0 8 M19 5a10 10 0 0 1 0 14',
  stil: 'M3 9h4l5-4v14l-5-4H3z M16 9l6 6m0-6-6 6',
  bewerk: 'M3 21l5-1L21 7l-4-4L4 16z M14 6l4 4',
  remote:
    'M10 2h4a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3h-4a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3 M14 9a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M10 15h.5m3 0h.5M10 18h4',
  regel:
    'M4 6h2m4 0h10M4 18h10m4 0h2M4 12h6m4 0h6M10 6a2 2 0 1 0-4 0 2 2 0 1 0 4 0M14 12a2 2 0 1 0-4 0 2 2 0 1 0 4 0M18 18a2 2 0 1 0-4 0 2 2 0 1 0 4 0',
  vorige: 'M5 5v14 M19 5v14L9 12z',
  volgende: 'M19 5v14 M5 5v14l10-7z',
  info: 'M3 18V9 M9 18V5 M15 18v-6 M21 18V7',
};
export function symbool(naam: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('hb-svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', paden[naam] ?? paden.info);
  svg.append(path);
  return svg;
}
export function toets(naam: string, icoon: string, doe: () => void) {
  const b = knop('', doe, 'hb-rond');
  b.append(symbool(icoon));
  b.title = naam;
  b.setAttribute('aria-label', naam);
  return b;
}
