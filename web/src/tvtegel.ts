import type { HuisTegel } from '../../server/src/huisbeheer';
import type { Media } from './media';
import { icoon } from './tegels';
import { bijElkaar, el, knop, tvNaam, type Ding } from './huis-ui';

export const APPS = { jellyfin:'Jellyfin', vuur:'Haardvideo', haard:'Haard-app', youtube: 'YouTube', netflix: 'Netflix', prime: 'Prime Video', disney: 'Disney+' } as const;
export type Remote = { naam: string; id: string; bereikbaar: boolean };
export type App = keyof typeof APPS;
export const basisApps: App[] = ['vuur', 'jellyfin', 'youtube', 'netflix'];

export function tvStatus(a: Ding, alle: Ding[], afstanden: Remote[]) {
  const leden = alle.filter((b): b is Ding & Media => bijElkaar(a, b) && !!b.media && b.bereikbaar);
  const remotes = afstanden.filter((r) => r.bereikbaar);
  const groep = alle.filter((b) => bijElkaar(a, b));
  const namen = remotes.filter((r) => tvNaam(r.naam) === tvNaam(a.naam));
  const remote =
    remotes.find((r) => groep.some((b) => r.id.replace(/^remote\./, 'media_player.') === b.id)) ??
    (namen.length === 1 ? namen[0] : undefined);
  const speler =
    leden.find((b) => b.media.staat === 'speelt') ?? leden.find((b) => b.media.staat !== 'uit') ?? leden[0];
  const m = speler?.media;
  const aan = m && m.staat !== 'uit';
  return { leden, speler, remote, m, aan };
}

// Eén standaardtegel. Alleen het geopende venster bouwt de uitgebreide bediening op.
export function maakTvTegel(
  a: Ding, t: HuisTegel, alle: Ding[], afstanden: Remote[], open: () => void,
) {
  const { aan, m, remote } = tvStatus(a, alle, afstanden);
  const naam = t.titel || a.naam;
  const status = !m ? (remote ? 'Bedienen' : 'Offline') : aan ? m.titel || m.app || m.bron || 'Aan' : 'Uit';
  const vak = el('div', 'g-tegel-vak tv-tegel');
  vak.dataset.soort = 'tv';
  vak.dataset.aan = String(!!aan);
  const b = knop('', open, 'g-tegel');
  b.dataset.focus = a.id;
  b.setAttribute('aria-haspopup', 'dialog');
  b.setAttribute('aria-description', 'Bediening openen');
  const bol = icoon('tv');
  bol.classList.add('g-tegel-icoon');
  const tekst = el('span', 'g-tegel-tekst');
  tekst.append(el('span', 'g-tegel-naam', naam), el('span', 'g-tegel-staat', status));
  b.append(bol, tekst);
  vak.append(b);
  return vak;
}

