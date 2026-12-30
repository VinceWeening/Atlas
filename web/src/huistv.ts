import type { HuisTegel } from '../../server/src/huisbeheer';
import { icoon } from './tegels';
import { appIcoon } from './tv';
import { APPS, basisApps, tvStatus, type Remote, type App } from './tvtegel';
import { post, meldFout, wisFout } from './melding';
import { gewoneTaal } from './gewonetaal';
import { api, bijElkaar, dialoog, el, fout, keuze, knop, sluitKnop, symbool, toets, tvNaam, type Ding } from './huis-ui';
import type { Media, MediaDelen } from './media';
import { volgVenster } from './venstergeschiedenis';
import { bewaakMelding, wijsOpMeer } from './vensterhulp';

/** Wat er in de melding staat tijdens en na een opdracht. */
type Tekst = { bezig?: string; klaar?: string; actie?: string; mislukt?: string };
/** Zo lang wachten we tot de tv zelf meldt dat hij aan of uit is. */
const STROOM_WACHT = 20_000;
/** Zo lang gaat een net gekozen volume voor op wat de tv nog meldt. */
const VOLUME_WACHT = 4_000;
type VolumeKeuze = { waarde: number | null; tot: number };
type Sessie = { tv: string; sessie: string; items: { id: string; titel: string; deel: string; percentage: number }[] };
const afstand = (id: string, data: { app: App } | { toets: string }) =>
  post('/api/tv-remotes/' + encodeURIComponent(id), data);

function verder(naam: string, remote?: Remote) {
  const { venster, inhoud, voet, melding } = dialoog('Verder kijken');
  let gekozen = '';
  let ophalen = false;
  async function laad() {
    if (ophalen) return;
    ophalen = true;
    wisFout('verder');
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
              wisFout('verder');
              kies.disabled = true;
              lijst.querySelectorAll('button').forEach((n) => (n.disabled = true));
              melding.textContent = 'Hervatten op ' + s.tv + '…';
              try {
                const r = await api<{ proef?: boolean }>('verder', { id: item.id, sessie: s.sessie }, 'POST');
                if (r.proef) melding.textContent = 'Voorbeeld · er is niets afgespeeld.';
                else venster.close();
              } catch (e) {
                meldFout('Hervatten is niet gelukt. ' + fout(e), 'verder', () => b.click(), { venster });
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
      meldFout('Jellyfin ophalen is niet gelukt. ' + fout(e), 'verder', () => void laad(), { venster });
    } finally {
      ophalen = false;
    }
  }
  if (remote?.bereikbaar)
    voet.append(
      knop('Open Jellyfin', async function openApp() {
        wisFout('verder');
        melding.textContent = 'Jellyfin openen…';
        try {
          await afstand(remote!.id, { app: 'jellyfin' });
          melding.textContent = 'Wacht tot de app open is en tik op Vernieuwen.';
        } catch (e) {
          meldFout('Jellyfin openen is niet gelukt. ' + fout(e), 'verder', () => void openApp(), { venster });
        }
      }),
    );
  voet.append(knop('Vernieuwen', laad, 'hb-primair'));
  void laad();
}

export function openTvScherm(
  a: Ding, t: HuisTegel, apparaten: () => Ding[], afstanden: () => Remote[],
  openTv: (id: string) => void, ververs: () => void, details: () => void,
) {
  const venster = el('dialog', 'hb hb-tv tv-scherm');
  venster.setAttribute('aria-label', 'Bediening ' + (t.titel || a.naam));
  venster.style.setProperty('--accent', t.kleur ?? '#85bcff');
  const body = el('div', 'hb-body');
  const melding = el('p', 'tv-scherm-melding');
  melding.setAttribute('role', 'status');
  melding.dataset.meldplek = '';
  const huis = !!document.querySelector('.g-app[data-scherm="huis"]');
  const rij = el('div', 'huis-stand');
  const stand = el('span', 'tv-label');
  stand.setAttribute('role', 'status');
  rij.append(stand, melding);
  venster.append(body);
  if (!huis) venster.append(melding);
  document.querySelector('.g-app')!.append(venster);
  venster.addEventListener('close', () => venster.remove(), { once: true });
  venster.addEventListener('click', e => {
    if (e.target === venster) venster.close();
  });
  bewaakMelding(venster, melding, () => body.querySelector<HTMLElement>('.tv-terug'));
  let vorige = '';
  /** Het volume dat je net koos. De tv meldt het pas een tel later; tot dan tonen we je keuze. */
  const volume: VolumeKeuze = { waarde: null, tot: 0 };
  /** Aan- of uitzetten duurt op een tv enkele seconden. Tot de tv zijn nieuwe stand meldt blijft de knop bezig. */
  let afspelen: { speelt: boolean; bezig: boolean; timer?: ReturnType<typeof setTimeout> } | undefined;
  async function wisselAfspelen(opdracht: () => Promise<unknown>, speelt: boolean) {
    if (afspelen?.bezig) return;
    clearTimeout(afspelen?.timer);
    const keuze: NonNullable<typeof afspelen> = { speelt, bezig: true };
    afspelen = keuze;
    const knop = body.querySelector<HTMLButtonElement>('[data-focus="tv-afspelen"]');
    if (knop) zetAfspelen(knop, t.titel || a.naam, speelt, true);
    const klaar = speelt ? 'Afspelen verzonden' : 'Pauze verzonden';
    const gelukt = await stuur(opdracht, { klaar, actie: 'speel' }, () => void wisselAfspelen(opdracht, speelt));
    if (afspelen !== keuze) return;
    keuze.bezig = false;
    if (!gelukt) afspelen = undefined;
    else keuze.timer = setTimeout(() => { afspelen = undefined; werkBij(); }, 2_500);
    vorige = '';
    werkBij();
    requestAnimationFrame(werkBij);
  }
  let stroom: { aan: boolean; timers: ReturnType<typeof setTimeout>[] } | null = null;
  function stroomKlaar(tekst: string) {
    stroom?.timers.forEach(clearTimeout);
    stroom = null;
    if (tekst || !melding.querySelector('.g-venster-fout')) zeg(tekst);
    werkBij();
  }
  async function schakelStroom(f: () => Promise<unknown>, naarAan: boolean) {
    if (stroom) return;
    // Zonder mediastatus kan Atlas niet zien of de tv reageert.
    const zichtbaar = !!tvStatus(a, apparaten(), afstanden()).m;
    const bezig = naarAan ? 'Tv aanzetten…' : 'Tv uitzetten…';
    if (!zichtbaar) return void stuur(f, { bezig: 'Aan/uit verzenden…', klaar: 'Aan/uit verzonden' });
    stroom = { aan: naarAan, timers: [] };
    const deze = stroom;
    werkBij();
    if (!(await stuur(f, { bezig, actie: 'stroom', mislukt: 'Aan/uit' }, () => void schakelStroom(f, naarAan)))) return stroom === deze ? stroomKlaar('') : undefined;
    if (stroom !== deze) return;
    for (let t = 2_000; t < STROOM_WACHT; t += 2_000) deze.timers.push(setTimeout(ververs, t));
    deze.timers.push(setTimeout(
      () => stroomKlaar(`Opdracht verzonden, maar de tv meldt nog niet dat hij ${naarAan ? 'aan' : 'uit'} staat.`), STROOM_WACHT));
    werkBij();
  }
  function werkBij() {
    if (!venster.isConnected) return;
    const groep = apparaten().filter(b => bijElkaar(a, b));
    const remotes = afstanden();
    if (stroom && !!tvStatus(a, groep, remotes).aan === stroom.aan)
      return stroomKlaar('');
    if (body.querySelector('input:active, select:active, button:active')) return;
    const bediend = tvStatus(a, groep, remotes).m;
    if (afspelen && !afspelen.bezig && bediend && (bediend.staat === 'speelt') === afspelen.speelt) {
      clearTimeout(afspelen.timer);
      afspelen = undefined;
    }
    const sleutel = JSON.stringify([groep, remotes, stroom?.aan, afspelen?.speelt, afspelen?.bezig]);
    if (vorige === sleutel) return;
    vorige = sleutel;
    const positie = body.querySelector('.tv-inhoud')?.scrollTop ?? 0;
    const focus = document.activeElement;
    const actief = focus instanceof HTMLElement && body.contains(focus) ? focus : null;
    const sleutelFocus = actief?.dataset.focus;
    const label = actief?.getAttribute('aria-label');
    body.replaceChildren();
    tekenTv(body, a, t, groep, remotes, openTv, stuur, details, () => venster.close(), schakelStroom, volume, huis ? { keuze: afspelen, wissel: wisselAfspelen } : undefined);
    const vak = body.querySelector<HTMLElement>('.tv-inhoud')!;
    if (huis) {
      const label = vak.querySelector('.tv-label');
      const staat = label ?? vak.querySelector('.hb-media strong');
      stand.textContent = staat?.textContent || 'Offline';
      if (label) label.remove();
      else if (staat && staat.textContent === 'Uit') staat.closest('.hb-media')?.remove();
      vak.before(rij);
    }
    vak.scrollTop = positie;
    wijsOpMeer(vak);
    if (stroom) {
      const power = body.querySelector<HTMLElement>('.tv-power-knop');
      power?.setAttribute('aria-busy', 'true');
      power?.setAttribute('aria-disabled', 'true');
    }
    if (actief) {
      const doel = sleutelFocus
        ? body.querySelector<HTMLElement>('[data-focus="' + CSS.escape(sleutelFocus) + '"]')
        : [...body.querySelectorAll<HTMLElement>('[aria-label]')].find((knop) => knop.getAttribute('aria-label') === label);
      (doel ?? body.querySelector<HTMLElement>('.tv-terug'))?.focus({ preventScroll: true });
    }
  }
  let volgnummer = 0;
  const laatstePerActie = new Map<string, number>();
  let verdwijn: ReturnType<typeof setTimeout> | undefined;
  function zeg(tekst: string) {
    if (huis && melding.querySelector('.g-venster-fout')) return;
    clearTimeout(verdwijn);
    melding.dataset.fout = 'false';
    melding.textContent = tekst;
    if (tekst && !tekst.endsWith('…')) verdwijn = setTimeout(() => { if (!melding.children.length) melding.textContent = ''; }, tekst.length > 40 ? 8000 : 2200);
  }
  async function stuur(f: () => Promise<unknown>, tekst: Tekst = {}, herhaal = (): void => { void stuur(f, tekst); }) {
    const nr = ++volgnummer;
    const sleutel = huis ? a.id + ':' + (tekst.actie ?? 'opdracht') : a.id;
    laatstePerActie.set(sleutel, nr);
    wisFout(sleutel);
    zeg(tekst.bezig ?? '');
    try {
      await f();
      // Loopt aan/uit nog, dan blijft die tekst staan tot de tv zijn stand meldt.
      if (nr === volgnummer && tekst.klaar) zeg(tekst.klaar);
      ververs();
      return true;
    } catch (e) {
      if (laatstePerActie.get(sleutel) === nr) {
        clearTimeout(verdwijn);
        const naam = t.titel || a.naam;
        const reden = e instanceof Error && e.name === 'Error' ? gewoneTaal(e.message, 'Reageert niet') : 'Reageert niet';
        const kort = /^(Home Assistant reageert niet\.?|Reageert niet|Tv onbereikbaar)$/i.test(reden);
        const tekstFout = kort ? naam + ' reageert niet' : naam + ' · ' + reden;
        meldFout(huis && tekst.mislukt ? tekst.mislukt + ' · ' + tekstFout : tekstFout, sleutel, herhaal, { venster });
      }
      return false;
    }
  }
  venster.addEventListener('close', () => {
    clearTimeout(verdwijn);
    clearTimeout(afspelen?.timer);
    afspelen = undefined;
    stroom?.timers.forEach(clearTimeout);
  }, { once: true });
  werkBij();
  venster.showModal();
  volgVenster(venster);
  return { venster, werkBij };
}

function zetAfspelen(knop: HTMLButtonElement, naam: string, speelt: boolean, bezig: boolean) {
  const actie = (speelt ? 'Pauzeren' : 'Afspelen') + ' op ' + naam;
  knop.setAttribute('aria-label', actie);
  knop.title = actie;
  knop.setAttribute('aria-busy', String(bezig));
  knop.setAttribute('aria-disabled', String(bezig));
  knop.replaceChildren(symbool(speelt ? 'pauze' : 'speel'));
}

function tekenTv(
  vak: HTMLElement, a: Ding, t: HuisTegel, alle: Ding[], afstanden: Remote[],
  openTv: (id: string) => void, stuur: (f: () => Promise<unknown>, tekst?: Tekst) => Promise<boolean>,
  details: () => void, sluit: () => void, schakelStroom: (f: () => Promise<unknown>, naarAan: boolean) => void,
  keuzeVolume: VolumeKeuze,
  afspelen?: {
    keuze?: { speelt: boolean; bezig: boolean };
    wissel: (opdracht: () => Promise<unknown>, speelt: boolean) => void;
  },
) {
  const { leden, speler, remote, m, aan } = tvStatus(a, alle, afstanden);
  const naam = t.titel || a.naam;
  const speelt = afspelen?.keuze?.speelt ?? m?.staat === 'speelt';
  const kan = (k: keyof MediaDelen['kan']) => (m?.kan[k] ? speler : leden.find((b) => b.media.kan[k]));
  const opdracht = (id: string, actie: string, waarde?: string | number | boolean) => () =>
    post('/api/media/' + encodeURIComponent(id), { actie, waarde });
  function media(id: string, actie: string, waarde: string | number | boolean | undefined, klaar: string) {
    const acties: Partial<Record<string, string>> = { volume: 'Volume', stil: 'Geluid', bron: 'Bron', vorige: 'Vorige', volgende: 'Volgende' };
    const mislukt = acties[actie];
    return stuur(opdracht(id, actie, waarde), { klaar, actie, mislukt });
  }
  const toetsje = (toetsnaam: string, klaar: string) =>
    stuur(() => afstand(remote!.id, { toets: toetsnaam }), { klaar, actie: toetsnaam });
  vak.dataset.staat = aan ? 'aan' : remote || speler ? 'uit' : 'offline';
  // Alleen als de tv zelf meldt dat hij uit staat. Zonder mediastatus weten we het niet en blijft alles bedienbaar.
  const uit = m?.staat === 'uit';
  const boven = el('header', 'hb-rij');
  const titel = el('h2', 'hb-naam', naam);
  const terug = sluitKnop('Tv-bediening sluiten', sluit);
  terug.classList.add('tv-terug');
  // Sluiten staat rechts, net als in de andere vensters.
  boven.append(titel, terug);
  const acties = el('div', 'hb-acties');
  if (remote || speler) {
    const afstandKnop = toets('Afstandsbediening ' + naam, 'remote', () => openTv(remote?.id ?? speler!.id));
    afstandKnop.classList.add('tv-afstand-knop');
    afstandKnop.title = 'Afstandsbediening';
    acties.append(afstandKnop);
  }
  acties.append(toets('Details van ' + naam, 'meer', details));
  const power = kan(aan ? 'uit' : 'aan');
  let aanKnop: HTMLButtonElement | null = null;
  if (power || remote) {
    const powerKnop = toets(naam + (aan ? ' uitzetten' : ' aanzetten'), 'stroom', () =>
      schakelStroom(power ? opdracht(power.id, aan ? 'uit' : 'aan') : () => afstand(remote!.id, { toets: 'POWER' }), !aan),
    );
    powerKnop.classList.add('tv-power-knop');
    powerKnop.dataset.focus = 'tv-stroom';
    powerKnop.title = aan ? 'Tv uitzetten' : 'Tv aanzetten';
    if (uit) {
      // Staat de tv uit, dan is aanzetten het eerste en grootste wat je ziet.
      powerKnop.classList.add('tv-aanzetten');
      // De zichtbare tekst is de naam van de knop, ook voor spraakbediening.
      powerKnop.removeAttribute('aria-label');
      powerKnop.removeAttribute('title');
      powerKnop.append(el('span', '', 'Tv aanzetten'));
      aanKnop = powerKnop;
    } else if (vak.closest('.g-app[data-scherm="huis"]')) {
      // Niet naast Sluiten: wie misgrijpt, zet anders de tv uit.
      acties.prepend(powerKnop);
    } else acties.append(powerKnop);
  }
  boven.append(acties);
  const inhoud = el('div', 'tv-inhoud');
  vak.append(boven, inhoud);
  if (aanKnop) inhoud.append(aanKnop);
  // De uitleg hoort bij de knop erboven; de tekst volgt zodra bekend is of een app de tv ook wekt.
  const uitleg = uit ? el('p', 'tv-uit-uitleg') : null;
  if (uitleg) inhoud.append(uitleg);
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
        : !m && !remote ? 'Controleer of de tv stroom en wifi heeft.' : a.plek || '',
    ),
  );
  if (aan)
    tekst.prepend(
      el(
        'span',
        'tv-label',
        // Aan met een titel maar zonder afspelen: dat is gepauzeerd (de demo en sommige tv's melden dan alleen "aan").
        speelt ? 'Speelt nu' : afspelen?.keuze || m?.staat === 'pauze' || (m?.staat === 'aan' && m.titel) ? 'Gepauzeerd · kies Afspelen om verder te kijken' : 'Actieve bron',
      ),
    );
  info.append(tekst);
  inhoud.append(info);
  const knoppen = el('div', 'hb-transport');
  const geluid = el('div', 'tv-volume');
  geluid.append(el('span', 'tv-volume-titel', 'Volume'));
  if (!uit && (aan || remote)) {
    const speel = kan('speel');
    if (speel || remote) {
      const afspeelKnop = toets(
        (speelt ? 'Pauzeren' : 'Afspelen') + ' op ' + naam,
        speelt ? 'pauze' : 'speel',
        () => {
          if (afspelen && m && m.staat !== 'uit') {
            const stuurOpdracht = speel
              ? opdracht((m.kan.speel ? speler : speel).id, 'speel')
              : () => afstand(remote!.id, { toets: 'MEDIA_PLAY_PAUSE' });
            afspelen.wissel(stuurOpdracht, !speelt);
            return;
          }
          const klaar = !m || m.staat === 'uit' ? 'Speel/pauze verzonden' : speelt ? 'Pauze verzonden' : 'Afspelen verzonden';
          return speel
            ? media((m?.kan.speel ? speler : speel).id, 'speel', undefined, klaar)
            : toetsje('MEDIA_PLAY_PAUSE', klaar);
        },
      );
      afspeelKnop.dataset.focus = 'tv-afspelen';
      if (afspelen?.keuze) zetAfspelen(afspeelKnop, naam, speelt, afspelen.keuze.bezig);
      knoppen.append(afspeelKnop);
    }
    const vorige = kan('vorige'),
      volgende = kan('volgende');
    if (vorige) knoppen.prepend(toets('Vorige op ' + naam, 'vorige', () => media(vorige.id, 'vorige', undefined, 'Vorige verzonden')));
    if (volgende) knoppen.append(toets('Volgende op ' + naam, 'volgende', () => media(volgende.id, 'volgende', undefined, 'Volgende verzonden')));
    const demp = kan('stil');
    if (demp || remote) {
      const dempen = toets((demp?.media.stil ? 'Geluid aan' : 'Dempen') + ' op ' + naam, demp?.media.stil ? 'stil' : 'geluid', () =>
        demp
          ? media(demp.id, 'stil', !demp.media.stil, demp.media.stil ? 'Geluid aan' : 'Geluid gedempt')
          : toetsje('VOLUME_MUTE', 'Dempen verzonden'),
      );
      dempen.dataset.focus = 'tv-dempen';
      geluid.append(dempen);
    }
    const stappen = kan('stappen'),
      volume = leden.find((b) => b.media.kan.volume && b.media.volume != null);
    if (stappen || remote || volume) {
      /** Zet de schuif op het gekozen volume; alleen als de tv een volume in cijfers kent. */
      let zet: ((wens: number) => Promise<unknown>) | null = null;
      let huidig = 0;
      const harder = (plus: boolean) => {
        const klaar = plus ? 'Volume omhoog' : 'Volume omlaag';
        // Kent de tv een percentage, dan sturen we dat: dan staat het nieuwe volume er meteen.
        if (zet) return zet(Math.max(0, Math.min(100, huidig + (plus ? 5 : -5))));
        if (stappen) return media(stappen.id, plus ? 'harder' : 'zachter', undefined, klaar);
        return toetsje(plus ? 'VOLUME_UP' : 'VOLUME_DOWN', klaar);
      };
      geluid.append(toets('Zachter op ' + naam, 'min', () => harder(false)));
      if (volume) {
        const schuif = el('input');
        schuif.type = 'range';
        schuif.min = '0';
        schuif.max = '100';
        let bevestigd = String(volume.media.volume);
        let wijziging = 0;
        if (keuzeVolume.waarde === volume.media.volume || Date.now() > keuzeVolume.tot) keuzeVolume.waarde = null;
        schuif.value = String(keuzeVolume.waarde ?? bevestigd);
        huidig = Number(schuif.value);
        schuif.setAttribute('aria-label', 'Volume op ' + naam);
        const waarde = el('output');
        const toon = () => {
          huidig = Number(schuif.value);
          waarde.textContent = schuif.value + '%';
          schuif.setAttribute('aria-valuetext', waarde.textContent);
        };
        schuif.oninput = toon;
        toon();
        const verstuur = async () => {
          const nr = ++wijziging;
          const wens = schuif.value;
          keuzeVolume.waarde = Number(wens);
          keuzeVolume.tot = Date.now() + VOLUME_WACHT;
          const gelukt = await media(volume.id, 'volume', Number(wens), 'Volume ' + wens + '%');
          if (gelukt) bevestigd = wens;
          else if (keuzeVolume.waarde === Number(wens)) {
            keuzeVolume.waarde = null;
            if (nr === wijziging && schuif.value === wens) {
              schuif.value = bevestigd;
              toon();
            }
          }
        };
        schuif.onchange = verstuur;
        zet = (wens) => {
          schuif.value = String(wens);
          toon();
          return verstuur();
        };
        geluid.append(schuif, waarde);
      } else geluid.append(el('span', 'tv-volume-label', ''));
      geluid.append(toets('Harder op ' + naam, 'plus', () => harder(true)));
    }
  }
  if (knoppen.childElementCount) info.append(knoppen);
  if (geluid.childElementCount > 1) inhoud.append(geluid);
  const apps = el('div', 'hb-snel');
  if (remote)
    for (const id of t.apps ?? basisApps) {
      const b = knop('', () => stuur(() => afstand(remote.id, { app: id }), { bezig: APPS[id] + ' openen…', klaar: APPS[id] + ' · opdracht verzonden', actie: 'app:' + id, mislukt: APPS[id] }), 'tv-app');
      b.dataset.app = id;
      b.setAttribute('aria-label', APPS[id]);
      b.append(appIcoon(id), el('span', '', APPS[id]));
      b.title = id === 'vuur' ? 'Haardvideo via YouTube' : id === 'haard' ? 'De losse app Open Haard op de tv' : APPS[id];
      apps.append(b);
    }
  // Wat de tv wekt staat erbij; wat een aangezette tv nodig heeft komt pas daarna terug.
  if (uitleg) {
    const wekt = apps.childElementCount > 0 && remote!.id.startsWith('remote.');
    uitleg.textContent = (wekt ? 'Een app openen zet de tv ook aan. ' : '') + 'Afspelen en volume verschijnen zodra de tv aan is.';
  }
  if (apps.childElementCount) inhoud.append(apps);
  const onder = el('div', 'tv-onder');
  const bronnen = new Map<string, string>();
  for (const lid of leden)
    if (lid.media.kan.bron) for (const b of lid.media.bronnen) if (!bronnen.has(b)) bronnen.set(b, lid.id);
  if (bronnen.size && !uit) {
    const kies = keuze(
      [['', 'Ingang / app'], ...[...bronnen.keys()].map((b): [string, string] => [b, b])],
      leden.find((l) => l.media.bron && bronnen.has(l.media.bron))?.media.bron ?? '',
      async (v) => {
        const id = bronnen.get(v);
        if (!id) {
          kies.value = bevestigdeBron;
          return;
        }
        if (await media(id, 'bron', v, 'Ingang: ' + v)) bevestigdeBron = v;
        else if (kies.value === v) kies.value = bevestigdeBron;
      },
    );
    let bevestigdeBron = kies.value;
    kies.setAttribute('aria-label', 'Ingang ' + naam);
    onder.append(kies);
  }
  const hervat = knop('Verder kijken', () => verder(a.naam, remote), 'hb-hervat');
  hervat.dataset.focus = 'tv-verder';
  hervat.prepend(symbool('speel'));
  hervat.title = 'Verder kijken via Jellyfin';
  if (remote || speler) onder.prepend(hervat);
  if (onder.childElementCount) inhoud.append(onder);
}
