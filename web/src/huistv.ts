import type { HuisTegel } from '../../server/src/huisbeheer';
import { APPS } from './tv';
import { post } from './melding';
import { api, bijElkaar, dialoog, el, fout, keuze, knop, symbool, toets, tvNaam, type Ding } from './huis-ui';
import type { Media, MediaDelen } from './media';

export type Remote = { naam: string; id: string; bereikbaar: boolean };
type App = keyof typeof APPS;
type Sessie = { tv: string; sessie: string; items: { id: string; titel: string; deel: string; percentage: number }[] };
export const basisApps: App[] = ['vuur', 'jellyfin', 'youtube', 'netflix'];
const afstand = (id: string, data: { app: App } | { toets: string }) =>
  post('/api/tv-remotes/' + encodeURIComponent(id), data);

function verder(naam: string, remote?: Remote) {
  const { venster, inhoud, voet, melding } = dialoog('Verder kijken');
  let gekozen = '';
  let ophalen = false;
  async function laad() {
    if (ophalen) return;
    ophalen = true;
    melding.textContent = 'Jellyfin ophalen…';
    try {
      const sessies = await api<Sessie[]>('verder');
      if (!venster.open) return;
      inhoud.replaceChildren(el('p', 'hb-sub', 'Kies de actieve Jellyfin-speler voor ' + naam + '.'));
      const gelijk = sessies.filter((s) => tvNaam(s.tv) === tvNaam(naam));
      if (!sessies.some((s) => s.sessie === gekozen)) gekozen = gelijk.length === 1 ? gelijk[0].sessie : '';
      const kies = keuze(
        [
          ['', 'Kies afspeelapparaat'],
          ...sessies.map((s, i): [string, string] => [
            s.sessie,
            s.tv + (sessies.filter((t) => t.tv === s.tv).length > 1 ? ' · ' + (i + 1) : ''),
          ]),
        ],
        gekozen,
        (id) => {
          gekozen = id;
          toon();
        },
      );
      kies.setAttribute('aria-label', 'Afspeelapparaat');
      const lijst = el('div', 'hb-lijst');
      if (sessies.length) inhoud.append(kies, lijst);
      function toon() {
        const s = sessies.find((x) => x.sessie === gekozen);
        lijst.replaceChildren();
        melding.textContent = !sessies.length
          ? 'Open Jellyfin op je tv en tik op Vernieuwen.'
          : s && !s.items.length
            ? 'Geen onafgemaakte films of afleveringen voor deze speler.'
            : '';
        if (!s) return;
        for (const item of s.items) {
          const b = knop(
            '',
            async () => {
              if (kies.disabled) return;
              kies.disabled = true;
              lijst.querySelectorAll('button').forEach((n) => (n.disabled = true));
              melding.textContent = 'Hervatten op ' + s.tv + '…';
              try {
                const r = await api<{ proef?: boolean }>('verder', { id: item.id, sessie: s.sessie }, 'POST');
                if (r.proef) melding.textContent = 'Voorbeeld · er is niets afgespeeld.';
                else venster.close();
              } catch (e) {
                melding.textContent = fout(e);
              } finally {
                kies.disabled = false;
                lijst.querySelectorAll('button').forEach((n) => (n.disabled = false));
              }
            },
            'hb-keus',
          );
          const tekst = el('span');
          tekst.append(
            el('strong', '', item.titel),
            el('small', 'hb-sub', [item.deel, item.percentage + '%', s.tv].filter(Boolean).join(' · ')),
          );
          b.append(tekst, symbool('speel'));
          lijst.append(b);
        }
      }
      toon();
    } catch (e) {
      melding.textContent = fout(e);
    } finally {
      ophalen = false;
    }
  }
  if (remote?.bereikbaar)
    voet.append(
      knop('Open Jellyfin', async () => {
        try {
          await afstand(remote!.id, { app: 'jellyfin' });
          melding.textContent = 'Wacht tot de app open is en tik op Vernieuwen.';
        } catch (e) {
          melding.textContent = fout(e);
        }
      }),
    );
  voet.append(knop('Vernieuwen', laad, 'hb-primair'));
  void laad();
}

export function tekenTv(
  vak: HTMLElement,
  a: Ding,
  t: HuisTegel,
  alle: Ding[],
  afstanden: Remote[],
  openTv: (id: string) => void,
  ververs: () => void,
) {
  const leden = alle.filter((b): b is Ding & Media => bijElkaar(a, b) && !!b.media && b.bereikbaar);
  const remote = afstanden.find(
    (r) =>
      r.bereikbaar &&
      (r.id === a.id || tvNaam(r.naam) === tvNaam(a.naam) || r.id.replace(/^remote\./, 'media_player.') === a.id),
  );
  const speler =
    leden.find((b) => b.media.staat === 'speelt') ?? leden.find((b) => b.media.staat !== 'uit') ?? leden[0];
  const m = speler?.media;
  const aan = m && m.staat !== 'uit';
  const naam = t.titel || a.naam;
  const melding = el('small', 'hb-melding');
  melding.setAttribute('role', 'status');
  const kan = (k: keyof MediaDelen['kan']) => (m?.kan[k] ? speler : leden.find((b) => b.media.kan[k]));
  async function stuur(f: () => Promise<unknown>) {
    melding.textContent = '';
    try {
      await f();
      ververs();
    } catch (e) {
      melding.textContent = fout(e);
    }
  }
  function media(id: string, actie: string, waarde?: string | number | boolean) {
    return stuur(() => post('/api/media/' + encodeURIComponent(id), { actie, waarde }));
  }
  const boven = el('div', 'hb-rij');
  const titel = el('strong', 'hb-naam', naam);
  titel.prepend(symbool('tv'));
  boven.append(titel);
  const acties = el('div', 'hb-acties');
  if (remote || speler)
    acties.append(toets('Afstandsbediening ' + naam, 'remote', () => openTv(remote?.id ?? speler!.id)));
  const power = kan(aan ? 'uit' : 'aan');
  if (power || remote)
    acties.append(
      toets(naam + (aan ? ' uitzetten' : ' aanzetten'), 'stroom', () =>
        power ? media(power.id, aan ? 'uit' : 'aan') : stuur(() => afstand(remote!.id, { toets: 'POWER' })),
      ),
    );
  boven.append(acties);
  vak.append(boven);
  const info = el('div', 'hb-media');
  if (m?.beeld && aan) {
    const beeld = el('img');
    beeld.alt = '';
    beeld.src = '/api/media/' + encodeURIComponent(speler.id) + '/beeld';
    beeld.onerror = () => beeld.remove();
    info.append(beeld);
  }
  const tekst = el('div');
  tekst.append(
    el(
      'strong',
      '',
      !m ? (remote ? 'Geen mediastatus' : 'Offline') : aan ? m.titel || m.app || m.bron || 'Aan' : 'Uit',
    ),
    el(
      'small',
      'hb-sub',
      aan
        ? [m.onder, m.titel ? m.app : '', m.bron !== m.app ? m.bron : '', m.staat === 'pauze' ? 'Gepauzeerd' : '']
            .filter(Boolean)
            .join(' · ')
        : a.plek || '',
    ),
  );
  info.append(tekst);
  vak.append(info);
  const knoppen = el('div', 'hb-transport');
  if (aan || remote) {
    const speel = kan('speel');
    if (speel || remote)
      knoppen.append(
        toets(
          (m?.staat === 'speelt' ? 'Pauzeren' : 'Afspelen') + ' op ' + naam,
          m?.staat === 'speelt' ? 'pauze' : 'speel',
          () =>
            speel
              ? media((m?.kan.speel ? speler : speel).id, 'speel')
              : stuur(() => afstand(remote!.id, { toets: 'MEDIA_PLAY_PAUSE' })),
        ),
      );
    const vorige = kan('vorige'),
      volgende = kan('volgende');
    if (vorige) knoppen.append(toets('Vorige op ' + naam, 'vorige', () => media(vorige.id, 'vorige')));
    if (volgende) knoppen.append(toets('Volgende op ' + naam, 'volgende', () => media(volgende.id, 'volgende')));
    const demp = kan('stil');
    if (demp || remote)
      knoppen.append(
        toets((demp?.media.stil ? 'Geluid aan' : 'Dempen') + ' op ' + naam, demp?.media.stil ? 'stil' : 'geluid', () =>
          demp ? media(demp.id, 'stil', !demp.media.stil) : stuur(() => afstand(remote!.id, { toets: 'VOLUME_MUTE' })),
        ),
      );
    const stappen = kan('stappen'),
      volume = leden.find((b) => b.media.kan.volume && b.media.volume != null);
    if (stappen || remote || volume) {
      const harder = (plus: boolean) =>
        stappen
          ? media(stappen.id, plus ? 'harder' : 'zachter')
          : volume
            ? media(volume.id, 'volume', Math.max(0, Math.min(100, volume.media.volume! + (plus ? 3 : -3))))
            : stuur(() => afstand(remote!.id, { toets: plus ? 'VOLUME_UP' : 'VOLUME_DOWN' }));
      knoppen.append(
        toets('Zachter op ' + naam, 'min', () => harder(false)),
        el('span', 'hb-sub', volume ? volume.media.volume + '%' : 'Vol.'),
        toets('Harder op ' + naam, 'plus', () => harder(true)),
      );
    }
  }
  if (knoppen.childElementCount) vak.append(knoppen);
  const apps = el('div', 'hb-snel');
  if (remote)
    for (const id of t.apps ?? basisApps) {
      const b = knop(APPS[id], () => stuur(() => afstand(remote.id, { app: id })));
      if (id === 'vuur' || id === 'haard') b.prepend(symbool('vuur'));
      b.title = id === 'vuur' ? 'Haardvideo op YouTube' : id === 'haard' ? 'Losse Open Haard-app op de tv' : APPS[id];
      apps.append(b);
    }
  const bronnen = new Map<string, string>();
  for (const lid of leden)
    if (lid.media.kan.bron) for (const b of lid.media.bronnen) if (!bronnen.has(b)) bronnen.set(b, lid.id);
  if (bronnen.size) {
    const kies = keuze(
      [['', 'Ingang / app'], ...[...bronnen.keys()].map((b): [string, string] => [b, b])],
      leden.find((l) => l.media.bron && bronnen.has(l.media.bron))?.media.bron ?? '',
      (v) => {
        const id = bronnen.get(v);
        if (id) void media(id, 'bron', v);
      },
    );
    kies.setAttribute('aria-label', 'Ingang ' + naam);
    kies.addEventListener('change', () => kies.blur());
    apps.append(kies);
  }
  const hervat = knop('Verder kijken', () => verder(a.naam, remote), 'hb-hervat');
  hervat.prepend(symbool('speel'));
  hervat.title = 'Verder kijken via Jellyfin';
  if (remote || speler) apps.append(hervat);
  if (!apps.childElementCount) apps.hidden = true;
  vak.append(apps, melding);
}
