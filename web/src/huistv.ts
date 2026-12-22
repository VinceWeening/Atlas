import type { HuisTegel } from '../../server/src/huisbeheer';
import { icoon } from './tegels';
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

function tvStatus(a: Ding, alle: Ding[], afstanden: Remote[]) {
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
  b.setAttribute('aria-label', naam + ', ' + status + ' · Bediening openen');
  const bol = icoon('tv');
  bol.classList.add('g-tegel-icoon');
  const tekst = el('span', 'g-tegel-tekst');
  tekst.append(el('span', 'g-tegel-naam', naam), el('span', 'g-tegel-staat', status));
  b.append(bol, tekst);
  vak.append(b);
  return vak;
}

export function openTvScherm(
  a: Ding, t: HuisTegel, apparaten: () => Ding[], afstanden: () => Remote[],
  openTv: (id: string) => void, ververs: () => void, details: () => void,
) {
  const venster = el('dialog', 'hb hb-tv tv-scherm');
  venster.setAttribute('aria-label', 'Bediening ' + (t.titel || a.naam));
  venster.style.setProperty('--accent', t.kleur ?? '#85bcff');
  const body = el('div', 'hb-body');
  venster.append(body);
  document.querySelector('.g-app')!.append(venster);
  venster.addEventListener('close', () => venster.remove(), { once: true });
  venster.addEventListener('click', e => {
    if (e.target === venster) venster.close();
  });
  let vorige = '';
  function werkBij() {
    if (!venster.isConnected) return;
    if (body.querySelector('input:active, select:focus, button:active')) return;
    const groep = apparaten().filter(b => bijElkaar(a, b));
    const remotes = afstanden();
    const sleutel = JSON.stringify([groep, remotes]);
    if (vorige === sleutel) return;
    vorige = sleutel;
    const positie = venster.scrollTop;
    const focus = document.activeElement;
    const label = body.contains(focus) ? focus?.getAttribute('aria-label') : null;
    body.replaceChildren();
    tekenTv(body, a, t, groep, remotes, openTv, ververs, details, () => venster.close());
    if (label) Array.from(body.querySelectorAll<HTMLElement>('[aria-label]'))
      .find(b => b.getAttribute('aria-label') === label)?.focus({ preventScroll: true });
    venster.scrollTop = positie;
  }
  werkBij();
  venster.showModal();
  return { venster, werkBij };
}

function tekenTv(
  vak: HTMLElement, a: Ding, t: HuisTegel, alle: Ding[], afstanden: Remote[],
  openTv: (id: string) => void, ververs: () => void, details: () => void, sluit: () => void,
) {
  const { leden, speler, remote, m, aan } = tvStatus(a, alle, afstanden);
  const naam = t.titel || a.naam;
  const melding = el('small', 'hb-melding');
  melding.setAttribute('role', 'status');
  const kan = (k: keyof MediaDelen['kan']) => (m?.kan[k] ? speler : leden.find((b) => b.media.kan[k]));
  let volgnummer = 0;
  async function stuur(f: () => Promise<unknown>, actie = '') {
    const nr = ++volgnummer;
    melding.textContent = actie ? actie + ' openen…' : '';
    try {
      await f();
      if (nr === volgnummer && actie) melding.textContent = actie + ' · opdracht verzonden';
      setTimeout(() => {
        if (nr === volgnummer) melding.textContent = '';
      }, 2800);
      ververs();
    } catch (e) {
      melding.textContent = fout(e);
    }
  }
  function media(id: string, actie: string, waarde?: string | number | boolean) {
    return stuur(() => post('/api/media/' + encodeURIComponent(id), { actie, waarde }));
  }
  vak.dataset.staat = aan ? 'aan' : remote || speler ? 'uit' : 'offline';
  const boven = el('div', 'hb-rij');
  const titel = el('strong', 'hb-naam', naam);
  const terug = knop('×', sluit, 'hb-rond tv-terug');
  terug.setAttribute('aria-label', 'Tv-bediening sluiten');
  boven.append(terug);
  boven.append(titel);
  const acties = el('div', 'hb-acties');
  if (remote || speler)
    acties.append(toets('Afstandsbediening ' + naam, 'remote', () => openTv(remote?.id ?? speler!.id)));
  acties.append(toets('Details van ' + naam, 'meer', details));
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
  const kunst = el('div', 'tv-hoes');
  const vuur = /haard|vuur/i.test(m?.titel ?? '');
  kunst.dataset.vuur = String(vuur);
  kunst.append(symbool(vuur ? 'vuur' : aan ? 'speel' : 'tv'));
  info.append(kunst);
  if (m?.beeld && aan) {
    const beeld = el('img');
    beeld.alt = '';
    beeld.src = '/api/media/' + encodeURIComponent(speler.id) + '/beeld';
    beeld.onerror = () => beeld.remove();
    kunst.append(beeld);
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
        ? [m.onder, m.titel ? m.app : '', m.bron !== m.app ? m.bron : '', ''].filter(Boolean).join(' · ')
        : a.plek || '',
    ),
  );
  if (aan)
    tekst.prepend(
      el(
        'span',
        'tv-label',
        m?.staat === 'speelt' ? 'Nu aan het spelen' : m?.staat === 'pauze' ? 'Gepauzeerd' : 'Actieve bron',
      ),
    );
  info.append(tekst);
  vak.append(info);
  const knoppen = el('div', 'hb-transport');
  const geluid = el('div', 'tv-volume');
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
    if (vorige) knoppen.prepend(toets('Vorige op ' + naam, 'vorige', () => media(vorige.id, 'vorige')));
    if (volgende) knoppen.append(toets('Volgende op ' + naam, 'volgende', () => media(volgende.id, 'volgende')));
    const demp = kan('stil');
    if (demp || remote)
      geluid.append(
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
      geluid.append(toets('Zachter op ' + naam, 'min', () => harder(false)));
      if (volume) {
        const schuif = el('input');
        schuif.type = 'range';
        schuif.min = '0';
        schuif.max = '100';
        schuif.value = String(volume.media.volume);
        schuif.setAttribute('aria-label', 'Volume op ' + naam);
        const waarde = el('output');
        const toon = () => {
          waarde.textContent = schuif.value + '%';
          schuif.setAttribute('aria-valuetext', waarde.textContent);
        };
        schuif.oninput = toon;
        toon();
        schuif.onchange = () => void media(volume.id, 'volume', Number(schuif.value));
        geluid.append(schuif, waarde);
      } else geluid.append(el('span', 'tv-volume-label', 'Volume'));
      geluid.append(toets('Harder op ' + naam, 'plus', () => harder(true)));
    }
  }
  if (knoppen.childElementCount) info.append(knoppen);
  if (geluid.childElementCount) vak.append(geluid);
  const apps = el('div', 'hb-snel');
  if (remote)
    for (const id of t.apps ?? basisApps) {
      const b = knop('', () => stuur(() => afstand(remote.id, { app: id }), APPS[id]), 'tv-app');
      b.dataset.app = id;
      const icoon = el('span', 'tv-app-icoon');
      icoon.setAttribute('aria-hidden', 'true');
      if (id === 'vuur' || id === 'haard') icoon.append(symbool('vuur'));
      else if (id === 'youtube' || id === 'jellyfin') icoon.append(symbool(id === 'youtube' ? 'speel' : 'film'));
      else icoon.textContent = id === 'netflix' ? 'N' : id === 'prime' ? 'prime' : 'D+';
      b.append(icoon, el('span', '', APPS[id]));
      b.title = id === 'vuur' ? 'Haardvideo op YouTube' : id === 'haard' ? 'Losse Open Haard-app op de tv' : APPS[id];
      apps.append(b);
    }
  if (apps.childElementCount) vak.append(apps);
  const onder = el('div', 'tv-onder');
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
    onder.append(kies);
  }
  const hervat = knop('Verder kijken', () => verder(a.naam, remote), 'hb-hervat');
  hervat.prepend(symbool('speel'));
  hervat.title = 'Verder kijken via Jellyfin';
  if (remote || speler) onder.prepend(hervat);
  if (onder.childElementCount) vak.append(onder);
  vak.append(melding);
}
