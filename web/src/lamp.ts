import { meldFout, post, wisFout } from './melding';

// Schuifjes voor lampen: helderheid en, als de lamp het kan, warm of koel wit. Wordt gebruikt in het lampvenster.
export type LampDelen = {
  helderheid: number | null;
  dimbaar: boolean;
  kleurtemp: { min: number; max: number; nu: number | null } | null;
};

// Een lamp die uit staat, meldt geen helderheid. Onthoud daarom per lamp de laatste stand waarop hij brandde.
const BEWAARD = 'atlas-lamp-standen';
let standen: Record<string, number> = {};
try {
  standen = JSON.parse(localStorage.getItem(BEWAARD) ?? '{}') ?? {};
} catch { /* Geen opslag: dan alleen de standen van nu. */ }
export function onthoudStanden(lampen: { id: string; aan: boolean | null; lamp?: LampDelen | null }[]) {
  let anders = false;
  for (const { id, aan, lamp } of lampen) {
    if (!aan || !lamp?.helderheid || standen[id] === lamp.helderheid) continue;
    standen[id] = lamp.helderheid;
    anders = true;
  }
  if (!anders) return;
  try {
    localStorage.setItem(BEWAARD, JSON.stringify(standen));
  } catch { /* Geen opslag, geen probleem. */ }
}
export const laatsteStand = (id: string): number | undefined => standen[id];

let schuiven = 0;
/** Of iemand nu een schuifje vasthoudt. Schermen tekenen dan niet opnieuw, anders schiet het schuifje weg onder je vinger. */
export const schuiftNu = () => schuiven > 0;

function maak<K extends keyof HTMLElementTagNameMap>(tag: K, klasse?: string, inhoud?: string) {
  const el = document.createElement(tag);
  if (klasse) el.className = klasse;
  if (inhoud !== undefined) el.textContent = inhoud;
  return el;
}

async function stuur(id: string, naam: string, opdracht: { helderheid?: number; kelvin?: number }, na: () => void) {
  try {
    wisFout(id);
    await post(`/api/lamp/${encodeURIComponent(id)}`, opdracht);
    return true;
  } catch (fout) {
    console.error('Lamp instellen mislukt', fout);
    meldFout(`${naam} reageert niet`, id, () => void stuur(id, naam, opdracht, na));
    return false;
  } finally {
    na();
  }
}

export function schuif(opties: {
  klasse: string;
  label: string;
  min: number;
  max: number;
  stap: number;
  waarde: number;
  tekst: (w: number) => string;
  /** Staat het apparaat uit, dan staat deze tekst er tot je schuift. */
  uit?: string;
  klaar: (w: number) => Promise<boolean | null | void>;
}) {
  const vak = maak('label', `schuif ${opties.klasse}`);
  const invoer = maak('input');
  invoer.type = 'range';
  invoer.min = String(opties.min);
  invoer.max = String(opties.max);
  invoer.step = String(opties.stap);
  invoer.value = String(opties.waarde);
  invoer.setAttribute('aria-label', opties.label);
  invoer.dataset.focus = `schuif:${opties.label}`;
  const waarde = maak('span', 'schuif-waarde', opties.uit ?? opties.tekst(opties.waarde));
  if (opties.uit) vak.dataset.uit = '';
  const vul = () => invoer.style.setProperty('--vul', `${((Number(invoer.value) - opties.min) / (opties.max - opties.min)) * 100}%`);
  invoer.setAttribute('aria-valuetext', waarde.textContent!);
  vul();
  let vast = false;
  const los = () => {
    if (!vast) return;
    vast = false;
    // Even wachten met loslaten, zodat de ronde van Home Assistant die net binnenkomt de oude stand niet terugzet.
    setTimeout(() => (schuiven = Math.max(0, schuiven - 1)), 1500);
  };
  invoer.addEventListener('pointerdown', () => {
    if (!vast) schuiven++;
    vast = true;
  });
  invoer.addEventListener('pointerup', los);
  invoer.addEventListener('pointercancel', los);
  invoer.addEventListener('input', () => {
    delete vak.dataset.uit;
    waarde.textContent = opties.tekst(Number(invoer.value));
    invoer.setAttribute('aria-valuetext', waarde.textContent);
    vul();
  });
  let bevestigd = invoer.value;
  let uit = opties.uit;
  let versie = 0;
  invoer.addEventListener('change', async () => {
    schuiven++;
    const nr = ++versie;
    const wens = invoer.value;
    const gelukt = await opties.klaar(Number(wens));
    if (gelukt === true) {
      bevestigd = wens;
      uit = undefined;
    } else if (gelukt === false && nr === versie && invoer.value === wens) {
      invoer.value = bevestigd;
      if (uit) vak.dataset.uit = '';
      waarde.textContent = uit ?? opties.tekst(Number(bevestigd));
      invoer.setAttribute('aria-valuetext', waarde.textContent);
      vul();
    }
    setTimeout(() => (schuiven = Math.max(0, schuiven - 1)), 1500);
    los();
  });
  if (opties.klasse === 'helderheid' || opties.klasse === 'kleurtemp') {
    vak.append(maak('span', 'lamp-label', opties.klasse === 'helderheid' ? 'Helderheid' : 'Lichtkleur'));
  }
  vak.append(invoer, waarde);
  return vak;
}

/**
 * Helderheid en kleurtemperatuur van een lamp. Geeft null als de lamp alleen aan en uit kan. Een uitgezette lamp toont
 * gedimd zijn laatste helderheid; schuiven zet hem aan op de gekozen stand.
 */
export function lampSchuiven(
  lamp: { id: string; naam: string; aan: boolean | null; bereikbaar: boolean; lamp?: LampDelen | null },
  dim: (helderheid: number) => Promise<boolean | null>,
  na: () => void,
) {
  const delen = lamp.lamp;
  if (!delen?.dimbaar || !lamp.bereikbaar) return null;
  const vorige = laatsteStand(lamp.id);
  const vak = maak('div', 'lamp-schuiven');
  vak.append(
    schuif({
      klasse: 'helderheid',
      label: `Helderheid ${lamp.naam}`,
      min: 1,
      max: 100,
      stap: 1,
      waarde: lamp.aan ? (delen.helderheid ?? 100) : (vorige ?? 1),
      tekst: (w) => `${w}%`,
      uit: lamp.aan ? undefined : vorige ? `Uit · was ${vorige}%` : 'Uit',
      klaar: dim,
    }),
  );
  const kt = delen.kleurtemp;
  if (kt && (lamp.aan || document.querySelector('.g-app[data-scherm="huis"]'))) {
    vak.append(
      schuif({
        klasse: 'kleurtemp',
        label: `Lichtkleur ${lamp.naam}, van warm naar koel`,
        min: kt.min,
        max: kt.max,
        stap: 50,
        waarde: kt.nu ?? Math.round((kt.min + kt.max) / 2),
        tekst: (w) => (w < 3300 ? 'Warm' : w < 4800 ? 'Neutraal' : 'Koel'),
        klaar: (w) => stuur(lamp.id, lamp.naam, { kelvin: w }, na),
      }),
    );
    if (!lamp.aan) {
      const kleur = vak.lastElementChild!;
      kleur.querySelector('input')!.disabled = true;
      kleur.querySelector('.schuif-waarde')!.textContent = 'Lamp uit';
    }
  }
  return vak;
}
