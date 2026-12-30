import { symbool } from './huis-ui';
import { volgVenster } from './venstergeschiedenis';
import { mediaBediening, mediaTekst, type Media } from './media';
import { APPS } from './tvtegel';
import { meldFout, post, wisFout } from './melding';
import { bewaakMelding, wijsOpMeer } from './vensterhulp';

type Remote = { id: string; naam: string; bereikbaar: boolean };
const TOETSEN = {
  HOME: ['Home', 'Home'],
  BACK: ['Terug', 'Terug'],
  DPAD_UP: ['Omhoog', '↑'],
  DPAD_DOWN: ['Omlaag', '↓'],
  DPAD_LEFT: ['Links', '←'],
  DPAD_RIGHT: ['Rechts', '→'],
  DPAD_CENTER: ['OK', 'OK'],
  VOLUME_UP: ['Volume +', 'Volume +'],
  VOLUME_DOWN: ['Volume −', 'Volume −'],
  VOLUME_MUTE: ['Dempen of geluid herstellen', 'Dempen'],
  MEDIA_PLAY_PAUSE: ['Speel / pauze', 'Speel / pauze'],
  POWER: ['Aan / uit', 'Aan / uit'],
} as const;
type Toets = keyof typeof TOETSEN;
const PICTOGRAMMEN: Partial<Record<Toets, string>> = {
  HOME: '<path d="m3 10 9-7 9 7M5 9v11h14V9m-9 11v-6h4v6"/>',
  BACK: '<path d="m9 6-5 5 5 5M4 11h10a5 5 0 0 1 5 5v2"/>',
  POWER: '<path d="M12 3v8M7 6a8 8 0 1 0 10 0"/>',
  DPAD_UP: '<path d="m7 14 5-5 5 5"/>',
  DPAD_DOWN: '<path d="m7 10 5 5 5-5"/>',
  DPAD_LEFT: '<path d="m14 7-5 5 5 5"/>',
  DPAD_RIGHT: '<path d="m10 7 5 5-5 5"/>',
  VOLUME_UP: '<path d="M6 12h12m-6-6v12"/>',
  VOLUME_DOWN: '<path d="M6 12h12"/>',
  VOLUME_MUTE: '<path d="M4 9h4l4-4v14l-4-4H4zm12 1 4 4m0-4-4 4"/>',
  MEDIA_PLAY_PAUSE: '<path d="m4 6 9 6-9 6zM16 6v12m4-12v12"/>',
};
type App = keyof typeof APPS;

/** Het pictogram van een app: in het tv-venster en in de afstandsbediening hetzelfde. */
export function appIcoon(app: App) {
  const icoon = document.createElement('span');
  icoon.className = 'tv-app-icoon';
  icoon.setAttribute('aria-hidden', 'true');
  if (app === 'vuur' || app === 'haard') icoon.append(symbool('vuur'));
  else if (app === 'youtube' || app === 'jellyfin') icoon.append(symbool(app === 'youtube' ? 'speel' : 'film'));
  else icoon.dataset.letter = app === 'netflix' ? 'N' : app === 'prime' ? 'prime' : 'D+';
  return icoon;
}
type Opdracht = { toets: Toets } | { app: App };
const PIJLEN: Record<string, Toets> = { ArrowUp: 'DPAD_UP', ArrowDown: 'DPAD_DOWN', ArrowLeft: 'DPAD_LEFT', ArrowRight: 'DPAD_RIGHT' };

async function lijst<T>(url: string): Promise<T[]> {
  const antwoord = await fetch(url, { signal: AbortSignal.timeout(9000) });
  if (!antwoord.ok) throw new Error('Tv-gegevens niet bereikbaar');
  return antwoord.json();
}

export function maakTvBediening() {
  const venster = document.querySelector<HTMLDialogElement>('#tv-dialog')!;
  const keuze = document.querySelector<HTMLSelectElement>('#tv-keuze')!;
  const bediening = document.getElementById('tv-bediening')!;
  const status = document.getElementById('tv-status')!;
  const stand = document.createElement('div');
  stand.className = 'huis-stand';
  status.dataset.meldplek = '';
  bewaakMelding(venster, status, () => document.getElementById('tv-sluit'));
  wijsOpMeer(bediening);
  /** Uitleg die hoort bij deze tv blijft onderaan staan; een melding na een opdracht verdwijnt vanzelf. */
  function legUit(tekst: string) {
    status.dataset.blijft = '';
    status.textContent = tekst;
  }
  function meld(tekst: string, fout = false) {
    delete status.dataset.blijft;
    status.dataset.fout = String(fout);
    status.textContent = tekst;
  }
  let remotes: Remote[] = [];
  let spelers: Media[] = [];
  let laatst = '';
  let sessie = 0;
  let rij: { id: string; actie: Opdracht; sessie: number }[] = [];
  let bezig = false;
  try { laatst = localStorage.getItem('atlas-tv-keuze') ?? ''; } catch { /* Optioneel. */ }

  async function verstuur(id: string, actie: Opdracht) {
    if (!venster.open || keuze.value !== id || rij.length >= 6) return;
    rij.push({ id, actie, sessie });
    if (bezig) return;
    bezig = true;
    while (rij.length) {
      const opdracht = rij.shift()!;
      if (opdracht.sessie !== sessie) continue;
      const label = 'toets' in opdracht.actie ? TOETSEN[opdracht.actie.toets][0] : APPS[opdracht.actie.app];
      wisFout('afstand:' + opdracht.id);
      meld(`${label} verzenden…`);
      try {
        await post(`/api/tv-remotes/${encodeURIComponent(opdracht.id)}`, opdracht.actie);
        if (opdracht.sessie === sessie) meld(`${label} verzonden`);
      } catch {
        if (opdracht.sessie === sessie) {
          rij = [];
          meldFout(`${keuze.selectedOptions[0]?.text || 'Tv'} reageert niet`, 'afstand:' + opdracht.id,
            () => void verstuur(opdracht.id, opdracht.actie));
        }
      }
    }
    bezig = false;
  }

  function groep(id: string, klasse: string, label: string, toetsen: Toets[]) {
    const vak = document.createElement('div');
    vak.className = klasse;
    vak.setAttribute('role', 'group');
    vak.setAttribute('aria-label', label);
    for (const toets of toetsen) {
      const knop = document.createElement('button');
      knop.type = 'button';
      knop.className = 'tv-toets';
      knop.dataset.toets = toets;
      knop.setAttribute('aria-label', TOETSEN[toets][0]);
      const icoon = PICTOGRAMMEN[toets];
      if (icoon) {
        knop.innerHTML = `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${icoon}</svg>`;
      }
      if (!icoon || !toets.startsWith('DPAD_')) {
        const tekst = document.createElement('span');
        tekst.textContent = TOETSEN[toets][1];
        knop.append(tekst);
      }
      knop.addEventListener('click', () => void verstuur(id, { toets }));
      vak.append(knop);
    }
    return vak;
  }

  function snelkoppelingen(id: string) {
    const sleutel = `atlas-tv-snelkoppelingen:${id}`;
    let gekozen: App[] = ['vuur','jellyfin','youtube', 'netflix'];
    try {
      const opgeslagen = JSON.parse(localStorage.getItem(sleutel) ?? 'null');
      if (Array.isArray(opgeslagen)) gekozen = opgeslagen.filter((app): app is App => typeof app === 'string' && Object.hasOwn(APPS, app));
    } catch { /* Gebruik de standaardkeuze. */ }

    const vak = document.createElement('section');
    vak.className = 'tv-snelkoppelingen';
    const kop = document.createElement('h3');
    kop.textContent = 'Snelkoppelingen';
    const knoppen = document.createElement('div');
    knoppen.className = 'tv-rij';
    const bewerken = document.createElement('details');
    const open = document.createElement('summary');
    open.textContent = 'Aanpassen';
    const opties = document.createElement('div');
    opties.className = 'tv-opties';
    bewerken.append(open, opties);
    bewerken.addEventListener('toggle', () => {
      if (bewerken.open) bewerken.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    });
    function tekenKnoppen() {
      knoppen.replaceChildren(...gekozen.map((app) => {
        const knop = document.createElement('button');
        knop.type = 'button';
        knop.className = 'tv-toets tv-app';
        knop.dataset.app = app;
        const naam = document.createElement('span');
        naam.textContent = APPS[app];
        knop.setAttribute('aria-label', APPS[app]);
        knop.append(appIcoon(app), naam);
        knop.addEventListener('click', () => void verstuur(id, { app }));
        return knop;
      }));
    }
    for (const app of Object.keys(APPS) as App[]) {
      const regel = document.createElement('label');
      const keuze = document.createElement('input');
      keuze.type = 'checkbox';
      keuze.checked = gekozen.includes(app);
      keuze.addEventListener('change', () => {
        gekozen = keuze.checked ? [...gekozen, app] : gekozen.filter((id) => id !== app);
        try { localStorage.setItem(sleutel, JSON.stringify(gekozen)); }
        catch { meld('Je browser kon de voorkeur niet opslaan.', true); }
        tekenKnoppen();
      });
      regel.append(keuze, APPS[app]);
      opties.append(regel);
    }
    tekenKnoppen();
    vak.append(kop, bewerken, knoppen);
    return vak;
  }

  function teken() {
    bediening.replaceChildren();
    if (stand.isConnected) {
      bediening.after(status);
      stand.remove();
    }
    const remote = remotes.find(({ id }) => id === keuze.value);
    if (remote?.bereikbaar) {
      const vak = document.createElement('div');
      vak.className = 'tv-afstand';
      const pad=groep(remote.id,'tv-pad','Richtingstoetsen',['DPAD_UP','DPAD_LEFT','DPAD_CENTER','DPAD_RIGHT','DPAD_DOWN']);
      let begin:{id:number;x:number;y:number}|null=null;
      let veeg=false;
      pad.addEventListener('pointerdown',e=>{
        if(!e.isPrimary||e.button!==0)return;
        begin={id:e.pointerId,x:e.clientX,y:e.clientY};
        veeg=false;
        if(e.target instanceof Element)e.target.setPointerCapture(e.pointerId);
      });
      pad.addEventListener('pointercancel',()=>{begin=null;});
      pad.addEventListener('pointerup',e=>{
        if(begin?.id!==e.pointerId)return;
        const dx=e.clientX-begin.x,dy=e.clientY-begin.y;
        begin=null;
        if(Math.max(Math.abs(dx),Math.abs(dy))<26)return;
        veeg=true;
        const toets=Math.abs(dx)>Math.abs(dy)?dx>0?'DPAD_RIGHT':'DPAD_LEFT':dy>0?'DPAD_DOWN':'DPAD_UP';
        void verstuur(remote.id,{toets});
      });
      pad.addEventListener('click',e=>{
        if(veeg&&e.detail>0){e.stopImmediatePropagation();e.preventDefault();}
        veeg=false;
      },true);
      const uitleg=document.createElement('p');
      uitleg.className='tv-veegtekst';
      uitleg.textContent='Veeg of tik om te navigeren';
      vak.append(
        groep(remote.id, 'tv-rij', 'Home en terug', ['BACK', 'HOME', 'POWER']),
        pad,
        groep(remote.id, 'tv-rij tv-media', 'Geluid en afspelen', ['VOLUME_DOWN', 'VOLUME_UP', 'VOLUME_MUTE', 'MEDIA_PLAY_PAUSE']),
        snelkoppelingen(remote.id),
      );
      if (venster.closest('.g-app[data-scherm="huis"]')) {
        stand.replaceChildren(uitleg, status);
        bediening.before(stand);
      } else pad.after(uitleg);
      bediening.append(vak);
      return;
    }
    const speler = spelers.find(({ id }) => id === keuze.value);
    if (speler?.bereikbaar) {
      const nu = sessie;
      const tekst = document.createElement('p');
      tekst.className = 'muted klein';
      tekst.textContent = mediaTekst(speler.media).titel;
      const knoppen = mediaBediening(speler, async () => {
        if (nu !== sessie || !venster.open) return;
        try {
          const nieuw = await lijst<Media>('/api/media');
          if (nu !== sessie || !venster.open) return;
          spelers = nieuw;
          teken();
        } catch {
          if (nu === sessie) legUit('Tv-status kon niet worden vernieuwd.');
        }
      });
      bediening.append(tekst);
      if (knoppen) bediening.append(knoppen);
      legUit('Mediabediening. Voor pijlen en Home is een Android TV-koppeling nodig.');
    } else if (keuze.value) {
      legUit('Deze tv is niet bereikbaar.');
    }
  }

  async function openTv(voorkeur?:string) {
    const nu = ++sessie;
    if (stand.isConnected) {
      bediening.after(status);
      stand.remove();
    }
    bediening.replaceChildren();
    keuze.replaceChildren();
    keuze.disabled = true;
    status.dataset.fout = 'false';
    legUit('Tv’s ophalen…');
    venster.showModal();
    volgVenster(venster);
    const [afstand, media] = await Promise.allSettled([lijst<Remote>('/api/tv-remotes'), lijst<Media>('/api/media')]);
    if (nu !== sessie || !venster.open) return;
    remotes = afstand.status === 'fulfilled' ? afstand.value : [];
    spelers = media.status === 'fulfilled' ? media.value.filter(({ id, naam }) => /(?:^|[\s_.-])(?:tv|beamer|televisie|googletv)(?:[\s_.\d-]|$)/i.test(`${id} ${naam}`)) : [];
    const nativeNamen = new Set(remotes.filter((remote) => remote.bereikbaar).map((remote) => remote.naam.toLowerCase()));
    const zichtbaar = [
      ...remotes.map((remote) => ({ ...remote, label: remote.naam })),
      ...spelers.filter((speler) => !remotes.some((remote) => remote.id === speler.id) && !nativeNamen.has(speler.naam.toLowerCase()))
        .map((speler) => ({ ...speler, label: `${speler.naam} · media` })),
    ];
    if (!zichtbaar.length) {
      legUit(afstand.status === 'rejected' ? 'Tv’s konden niet worden opgehaald.' : 'Geen tv’s gevonden.');
      return;
    }
    for (const tv of zichtbaar) keuze.add(new Option(tv.bereikbaar ? tv.label : `${tv.label} · offline`, tv.id));
    if(voorkeur && !zichtbaar.some(tv=>tv.id===voorkeur)){
      legUit('Deze tv is niet meer beschikbaar.');
      return;
    }
    keuze.value = voorkeur ?? (zichtbaar.some(({ id }) => id === laatst) ? laatst : (zichtbaar.find((tv) => tv.bereikbaar) ?? zichtbaar[0]).id);
    keuze.disabled = false;
    meld('');
    teken();
    if (matchMedia('(pointer: fine)').matches && document.activeElement?.id === 'tv-sluit') {
      bediening.querySelector<HTMLButtonElement>('[data-toets="DPAD_CENTER"]')?.focus();
    }
  }
  keuze.addEventListener('change', () => {
    sessie++;
    rij = [];
    laatst = keuze.value;
    try { localStorage.setItem('atlas-tv-keuze', laatst); } catch { /* Optioneel. */ }
    meld('');
    teken();
  });
  venster.addEventListener('keydown', (event) => {
    const doel = event.target as HTMLElement;
    if (event.altKey || event.ctrlKey || event.metaKey || doel.closest('select, input, details')) return;
    const toets = PIJLEN[event.key];
    if (!toets || !remotes.some((remote) => remote.id === keuze.value && remote.bereikbaar)) return;
    event.preventDefault();
    if (!event.repeat) void verstuur(keuze.value, { toets });
  });
  document.getElementById('tv-sluit')!.addEventListener('click', () => venster.close());
  venster.addEventListener('close', () => { sessie++; rij = []; });
  return openTv;
}
