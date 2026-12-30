// Instellingen uit het tandwiel. Ze staan op de server, zodat pc en telefoon hetzelfde laten zien.
import { bewaar, lees } from './opslag.js';

export const BLOKKEN = ['huis', 'vandaag', 'belangrijk', 'mail', 'kamer', 'favorieten', 'camera', 'scenes', 'hud', 'frigate', 'jellyfin', 'seerr', 'downloads', 'spraak', 'sneltoetsen', 'lucht', 'tijdlijn', 'energie', 'opdracht', 'afval', 'vertrek', 'media', 'tv', 'garmin', 'weer', 'ledpaneel'] as const;
/** Blokken die standaard uit staan; de rest staat aan. */
// De spraakbol doet pas iets in fase 3, dus die staat tot dan uit.
const STANDAARD_UIT: readonly Blok[] = ['jellyfin', 'seerr', 'downloads', 'spraak'];
type Blok = (typeof BLOKKEN)[number];
/** De vier tabbladen. 'thuis' en 'overzicht' zijn de namen van vóór de Glas-vormgeving; die worden Vandaag. */
const SCHERMEN = ['vandaag', 'huis', 'cameras', 'media'] as const;
type Scherm = (typeof SCHERMEN)[number];
const alsScherm = (w: unknown): Scherm | null =>
  (SCHERMEN as readonly unknown[]).includes(w) ? (w as Scherm) : w === 'thuis' || w === 'overzicht' ? 'vandaag' : null;
export type Datum = { id: string; titel: string; datum: string; van: string | null };
export const SOORTEN = ['person', 'car', 'bicycle', 'motorcycle', 'dog', 'cat', 'bird', 'package'] as const;
export type Meldingen = {
  pc: boolean;
  popup: boolean;
  duur: number;
  pauzeTot: number;
  telefoon: boolean;
  /** notify-dienst van de Home Assistant-app, bijvoorbeeld mobile_app_iphone_vince. */
  toestel: string | null;
  /** Welke dingen die Frigate ziet een melding geven. */
  soorten: string[];
  /** Camera's die uit staan; een nieuwe camera doet dus vanzelf mee. */
  camerasUit: string[];
  /** Minuten stilte per camera na een melding. */
  wachttijd: number;
  /** Zones uit Frigate als "camera/zone". Heeft een camera gekozen zones, dan alleen een melding als iemand daarin komt. */
  zones: string[];
  /** Namen uit de gezichtsherkenning van Frigate die geen melding geven, bijvoorbeeld de mensen die hier wonen. */
  bekenden: string[];
  /** Stille uren: dan geen melding op pc of telefoon. Ze komen wel in de tijdlijn. */
  stil: Periode;
};
/** Een stuk van de dag, zoals 23:00 tot 07:00. Mag over middernacht gaan. */
export type Periode = { aan: boolean; van: string; tot: string };
export type Instellingen = {
  blokken: Record<Blok, boolean>;
  /** Startscherm voor een breed scherm (pc) en een smal scherm (telefoon). */
  start: { breed: Scherm; smal: Scherm };
  /** Wie Atlas gebruikt. De naam staat alleen op de server, voor de begroeting; nooit in de code. */
  profiel: { naam: string };
  /** Belangrijke data: een deadline (alleen datum) of een periode (van t/m datum). */
  belangrijk: Datum[];
  meldingen: Meldingen;
  /** Lampen en schakelaars op de kaart Favorieten, in deze volgorde. */
  favorieten: string[];
  /** Knoppen onderin; leeg betekent alle scènes uit Home Assistant. */
  snelkoppelingen: string[];
  /** Eigen namen voor apparaten, op entiteit. Gaan voor de naam uit Home Assistant. */
  namen: Record<string, string>;
  /** Ochtendstand (agenda groot) en avondstand (rust) op Thuis en Overzicht. */
  standen: { ochtend: Periode; avond: Periode };
  /** Thuis en weg, via de personen in Home Assistant. Standaard uit. */
  weg: {
    aan: boolean;
    /** Een melding "Alles uit?" als iedereen weg is en er nog lampen branden. */
    allesUit: boolean;
    /** Camerameldingen op de telefoon alleen als iedereen weg is. */
    alleenWeg: boolean;
  };
  /** Vertrekhulp: reistijd naar plekken in je agenda. */
  vertrek: { reistijd: number; plekken: { naam: string; minuten: number }[] };
  /** Blokken en kolommen die op Overzicht zijn ingevouwen: dan staat alleen hun kop er. */
  ingevouwen: string[];
  /** Spraak en de lokale AI. Werkt alleen als OLLAMA_URL of WHISPER_URL is ingesteld. */
  assistent: {
    /** Vrije vragen ("wat moet ik vandaag nog doen?", "hoe lang kook ik een ei?") beantwoorden met een AI. */
    vragen: boolean;
    /** Antwoorden hardop uitspreken als je iets zei. */
    hardop: boolean;
    /** Claude via internet gebruiken als ANTHROPIC_API_KEY er is. Uit = alleen de lokale AI. */
    cloud: boolean;
    /** Claude mag zelf dingen doen: films op de tv zetten, tv-apps openen, lampen en scènes. Nooit sloten of alarm. */
    handelen: boolean;
    /** Wat de AI mag bedienen (entiteiten). null = nog niet gekozen: dan alleen de eigen kamer, zie aimag.ts. */
    apparaten: string[] | null;
    /** Wat je zelf over jezelf vertelt, zodat de AI je beter kent. Blijft op de server, niet in de code. */
    overMij: string;
  };
  weergave: { rustig: boolean; beweging: boolean; agendaAantal: number; mailAantal: number };
  /** Ledpaneel: eigen berichten die je met één tik op het paneel zet (en als tegel kunt vastzetten). */
  ledpaneel: { berichten: Bericht[] };
};
export type Bericht = { id: string; tekst: string; kleur: string; lopend: boolean; /** 1 tot 100; oudere berichten hebben 60. */ snelheid: number };

const standaard: Instellingen = {
  blokken: Object.fromEntries(BLOKKEN.map((b) => [b, !STANDAARD_UIT.includes(b)])) as Record<Blok, boolean>,
  start: { breed: 'vandaag', smal: 'vandaag' },
  profiel: { naam: '' },
  belangrijk: [],
  meldingen: {
    pc: true,
    popup: true,
    duur: 8,
    pauzeTot: 0,
    telefoon: false,
    toestel: null,
    soorten: ['person'],
    camerasUit: [],
    wachttijd: 2,
    zones: [],
    bekenden: [],
    stil: { aan: false, van: '23:00', tot: '07:00' },
  },
  favorieten: [],
  snelkoppelingen: [],
  namen: {},
  standen: { ochtend: { aan: true, van: '06:00', tot: '10:00' }, avond: { aan: true, van: '21:00', tot: '01:00' } },
  weg: { aan: false, allesUit: true, alleenWeg: false },
  vertrek: { reistijd: 20, plekken: [] },
  assistent: { vragen: true, hardop: true, cloud: true, handelen: true, apparaten: null, overMij: '' },
  weergave: { rustig: true, beweging: true, agendaAantal: 1, mailAantal: 3 },
  ingevouwen: ['kolom-huis', 'kolom-media'],
  ledpaneel: { berichten: [] },
};

let huidig = lees<Instellingen>('instellingen', standaard);
// Een blok dat later is toegevoegd, staat bij een oud bestand nog niet in de lijst.
huidig.blokken = { ...standaard.blokken, ...huidig.blokken };
const bewaardePopup = huidig.meldingen?.popup;
huidig.meldingen = { ...standaard.meldingen, ...huidig.meldingen };
// Voorheen regelde 'pc' ook de pagina. Behoud die keuze bij bestaande installaties.
huidig.meldingen.popup = bewaardePopup ?? huidig.meldingen.pc;
huidig.favorieten ??= [];
huidig.snelkoppelingen ??= [];
huidig.namen ??= {};
huidig.ingevouwen ??= [];
huidig.standen = { ...standaard.standen, ...huidig.standen };
huidig.weg = { ...standaard.weg, ...huidig.weg };
huidig.vertrek = { ...standaard.vertrek, ...huidig.vertrek };
huidig.assistent = { ...standaard.assistent, ...huidig.assistent };
huidig.weergave = { ...standaard.weergave, ...huidig.weergave };
huidig.profiel = { ...standaard.profiel, ...huidig.profiel };
huidig.ledpaneel = { ...standaard.ledpaneel, ...huidig.ledpaneel };
// Oude startschermen (Thuis, Overzicht) bestaan niet meer; die openen voortaan op Vandaag.
huidig.start = { breed: alsScherm(huidig.start?.breed) ?? 'vandaag', smal: alsScherm(huidig.start?.smal) ?? 'vandaag' };

export const instellingen = () => huidig;

const isDatum = (w: unknown): w is string => typeof w === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(w) && !Number.isNaN(Date.parse(w));
const isTijd = (w: unknown): w is string => typeof w === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(w);
const isPeriode = (w: unknown): w is Periode => {
  const p = w as Partial<Periode> | null;
  return !!p && typeof p === 'object' && typeof p.aan === 'boolean' && isTijd(p.van) && isTijd(p.tot);
};
/** Of het nu (in Nederlandse tijd) binnen een periode valt; een periode als 23:00-07:00 loopt over middernacht. */
export function nuIn(p: Periode, nu = new Date()) {
  if (!p.aan) return false;
  const [u, m] = nu.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' }).split(':').map(Number);
  const tijd = u * 60 + m;
  const [vu, vm] = p.van.split(':').map(Number);
  const [tu, tm] = p.tot.split(':').map(Number);
  const van = vu * 60 + vm;
  const tot = tu * 60 + tm;
  return van <= tot ? tijd >= van && tijd < tot : tijd >= van || tijd < tot;
}

/** Controleert wat het scherm stuurt en neemt alleen bekende, geldige velden over. Geeft een foutmelding of null. */
export function zetInstellingen(nieuw: unknown): string | null {
  if (!nieuw || typeof nieuw !== 'object') return 'Ongeldige instellingen';
  const n = nieuw as Partial<Record<keyof Instellingen, unknown>>;
  const volgende: Instellingen = structuredClone(huidig);

  if (n.blokken !== undefined) {
    if (typeof n.blokken !== 'object' || n.blokken === null) return 'Ongeldige blokken';
    for (const [blok, aan] of Object.entries(n.blokken)) {
      if (!BLOKKEN.includes(blok as Blok) || typeof aan !== 'boolean') return `Onbekend blok: ${blok}`;
      volgende.blokken[blok as Blok] = aan;
    }
  }
  if (n.start !== undefined) {
    const s = n.start as Partial<Record<'breed' | 'smal', unknown>> | null;
    const breed = alsScherm(s?.breed);
    const smal = alsScherm(s?.smal);
    if (!breed || !smal) return 'Ongeldig startscherm';
    volgende.start = { breed, smal };
  }
  if (n.profiel !== undefined) {
    const p = n.profiel as Partial<Record<'naam', unknown>> | null;
    if (!p || typeof p !== 'object' || Array.isArray(p)) return 'Ongeldig profiel';
    if (p.naam !== undefined) {
      if (typeof p.naam !== 'string' || p.naam.trim().length > 40) return 'Een naam is hooguit 40 tekens';
      volgende.profiel.naam = p.naam.trim();
    }
  }
  if (n.belangrijk !== undefined) {
    if (!Array.isArray(n.belangrijk) || n.belangrijk.length > 20) return 'Ongeldige lijst met data';
    const lijst: Datum[] = [];
    for (const d of n.belangrijk as Partial<Datum>[]) {
      const titel = typeof d?.titel === 'string' ? d.titel.trim().slice(0, 80) : '';
      if (!titel || !isDatum(d.datum)) return 'Elke regel heeft een naam en een datum nodig';
      const van = d.van ? (isDatum(d.van) ? d.van : null) : null;
      if (d.van && !van) return `Ongeldige begindatum bij ${titel}`;
      if (van && van > d.datum) return `De begindatum van ${titel} ligt na de einddatum`;
      lijst.push({ id: typeof d.id === 'string' && d.id ? d.id.slice(0, 40) : crypto.randomUUID(), titel, datum: d.datum, van });
    }
    volgende.belangrijk = lijst.sort((a, b) => a.datum.localeCompare(b.datum));
  }
  for (const lijst of ['favorieten', 'snelkoppelingen'] as const) {
    const w = n[lijst];
    if (w === undefined) continue;
    if (!Array.isArray(w) || w.length > 30 || w.some((e) => typeof e !== 'string' || !/^[a-z_]+\.[a-z0-9_]+$/.test(e))) return 'Ongeldige lijst met apparaten';
    volgende[lijst] = [...new Set(w as string[])];
  }
  if (n.ingevouwen !== undefined) {
    const w = n.ingevouwen;
    if (!Array.isArray(w) || w.length > 40 || w.some((e) => typeof e !== 'string' || !/^[a-z-]{1,30}$/.test(e))) return 'Ongeldige lijst met ingevouwen blokken';
    volgende.ingevouwen = [...new Set(w as string[])];
  }
  if (n.namen !== undefined) {
    // Alleen de namen die meekomen veranderen; een lege naam haalt de eigen naam weg.
    if (!n.namen || typeof n.namen !== 'object' || Array.isArray(n.namen)) return 'Ongeldige namen';
    for (const [id, naam] of Object.entries(n.namen)) {
      if (!/^[a-z_]+\.[a-z0-9_]+$/.test(id) || typeof naam !== 'string' || naam.length > 60) return 'Ongeldige naam';
      if (naam.trim()) volgende.namen[id] = naam.trim();
      else delete volgende.namen[id];
    }
    if (Object.keys(volgende.namen).length > 500) return 'Te veel eigen namen';
  }
  if (n.standen !== undefined) {
    const st = n.standen as Partial<Instellingen['standen']> | null;
    if (!st || typeof st !== 'object') return 'Ongeldige standen';
    for (const stand of ['ochtend', 'avond'] as const) {
      if (st[stand] === undefined) continue;
      if (!isPeriode(st[stand])) return `Ongeldige ${stand}stand`;
      volgende.standen[stand] = { aan: st[stand]!.aan, van: st[stand]!.van, tot: st[stand]!.tot };
    }
  }
  if (n.weg !== undefined) {
    const w = n.weg as Partial<Instellingen['weg']> | null;
    if (!w || typeof w !== 'object') return 'Ongeldige instelling thuis en weg';
    for (const sleutel of ['aan', 'allesUit', 'alleenWeg'] as const) {
      if (w[sleutel] === undefined) continue;
      if (typeof w[sleutel] !== 'boolean') return 'Ongeldige instelling thuis en weg';
      volgende.weg[sleutel] = w[sleutel]!;
    }
  }
  if (n.assistent !== undefined) {
    const a = n.assistent as Partial<Instellingen['assistent']> | null;
    if (!a || typeof a !== 'object') return 'Ongeldige instelling spraak en AI';
    for (const sleutel of ['vragen', 'hardop', 'cloud', 'handelen'] as const) {
      if (a[sleutel] === undefined) continue;
      if (typeof a[sleutel] !== 'boolean') return 'Ongeldige instelling spraak en AI';
      volgende.assistent[sleutel] = a[sleutel]!;
    }
    if (a.apparaten !== undefined) {
      if (a.apparaten !== null && (!Array.isArray(a.apparaten) || a.apparaten.length > 500 || a.apparaten.some((e) => typeof e !== 'string' || !/^[a-z_]+\.[a-z0-9_]+$/.test(e)))) return 'Ongeldige lijst met apparaten';
      volgende.assistent.apparaten = a.apparaten && [...new Set(a.apparaten)];
    }
    if (a.overMij !== undefined) {
      if (typeof a.overMij !== 'string' || a.overMij.length > 3000) return 'Over mij mag hooguit 3000 tekens zijn';
      volgende.assistent.overMij = a.overMij.trim();
    }
  }
  if (n.vertrek !== undefined) {
    const v = n.vertrek as Partial<Instellingen['vertrek']> | null;
    if (!v || typeof v !== 'object') return 'Ongeldige vertrekhulp';
    const minuten = (m: unknown) => Number.isInteger(m) && (m as number) >= 0 && (m as number) <= 300;
    if (v.reistijd !== undefined) {
      if (!minuten(v.reistijd)) return 'Reistijd is 0 tot 300 minuten';
      volgende.vertrek.reistijd = v.reistijd;
    }
    if (v.plekken !== undefined) {
      if (!Array.isArray(v.plekken) || v.plekken.length > 30) return 'Ongeldige plekken';
      const lijst: { naam: string; minuten: number }[] = [];
      for (const p of v.plekken as Partial<{ naam: string; minuten: number }>[]) {
        const naam = typeof p?.naam === 'string' ? p.naam.trim().slice(0, 60) : '';
        if (!naam || !minuten(p.minuten)) return 'Elke plek heeft een naam en 0 tot 300 minuten nodig';
        lijst.push({ naam, minuten: p.minuten! });
      }
      volgende.vertrek.plekken = lijst;
    }
  }
  if (n.meldingen !== undefined) {
    const m = n.meldingen as Partial<Meldingen>;
    if (!m || typeof m !== 'object') return 'Ongeldige meldingen';
    const v = volgende.meldingen;
    if (m.popup !== undefined) {
      if (typeof m.popup !== 'boolean') return 'Ongeldige pop-upinstelling';
      v.popup = m.popup;
    }
    if (m.duur !== undefined) {
      if (![4, 8, 12].includes(m.duur)) return 'Kies 4, 8 of 12 seconden';
      v.duur = m.duur;
    }
    if (m.pauzeTot !== undefined) {
      if (!Number.isSafeInteger(m.pauzeTot) || m.pauzeTot < 0 || m.pauzeTot > Date.now() + 24 * 60 * 60_000) return 'Een meldingpauze duurt maximaal 24 uur';
      v.pauzeTot = m.pauzeTot;
    }
    if (m.pc !== undefined) {
      if (typeof m.pc !== 'boolean') return 'Ongeldige meldingen';
      v.pc = m.pc;
    }
    if (m.telefoon !== undefined) {
      if (typeof m.telefoon !== 'boolean') return 'Ongeldige meldingen';
      v.telefoon = m.telefoon;
    }
    if (m.toestel !== undefined) {
      if (m.toestel !== null && (typeof m.toestel !== 'string' || !/^mobile_app_[a-z0-9_]+$/.test(m.toestel))) return 'Onbekende telefoon';
      v.toestel = m.toestel;
    }
    if (m.soorten !== undefined) {
      if (!Array.isArray(m.soorten) || m.soorten.some((s) => !(SOORTEN as readonly string[]).includes(s))) return 'Onbekende soort';
      v.soorten = [...new Set(m.soorten)];
    }
    if (m.camerasUit !== undefined) {
      if (!Array.isArray(m.camerasUit) || m.camerasUit.length > 50 || m.camerasUit.some((c) => typeof c !== 'string' || !/^[\w-]{1,64}$/.test(c)))
        return 'Ongeldige camera';
      v.camerasUit = [...new Set(m.camerasUit)];
    }
    if (m.zones !== undefined) {
      if (!Array.isArray(m.zones) || m.zones.length > 50 || m.zones.some((z) => typeof z !== 'string' || !/^[\w-]{1,64}\/[\w-]{1,64}$/.test(z)))
        return 'Ongeldige zone';
      v.zones = [...new Set(m.zones)];
    }
    if (m.bekenden !== undefined) {
      if (!Array.isArray(m.bekenden) || m.bekenden.length > 30 || m.bekenden.some((b) => typeof b !== 'string' || !b.trim() || b.length > 60))
        return 'Ongeldige naam';
      v.bekenden = [...new Set(m.bekenden.map((b) => b.trim()))];
    }
    if (m.stil !== undefined) {
      if (!isPeriode(m.stil)) return 'Ongeldige stille uren';
      v.stil = { aan: m.stil.aan, van: m.stil.van, tot: m.stil.tot };
    }
    if (m.wachttijd !== undefined) {
      if (typeof m.wachttijd !== 'number' || !Number.isInteger(m.wachttijd) || m.wachttijd < 0 || m.wachttijd > 60) return 'Ongeldige wachttijd';
      v.wachttijd = m.wachttijd;
    }
  }

  if (n.weergave !== undefined) {
    const w = n.weergave as Partial<Instellingen['weergave']> | null;
    if (!w || typeof w !== 'object' || Array.isArray(w)) return 'Ongeldige weergave';
    for (const sleutel of ['rustig', 'beweging'] as const) {
      if (w[sleutel] === undefined) continue;
      if (typeof w[sleutel] !== 'boolean') return 'Ongeldige weergave';
      volgende.weergave[sleutel] = w[sleutel]!;
    }
    for (const sleutel of ['agendaAantal', 'mailAantal'] as const) {
      if (w[sleutel] === undefined) continue;
      if (![1, 3, 5].includes(w[sleutel]!)) return 'Kies 1, 3 of 5 regels';
      volgende.weergave[sleutel] = w[sleutel]!;
    }
  }

  if (n.ledpaneel !== undefined) {
    const l = n.ledpaneel as Partial<Record<'berichten', unknown>> | null;
    if (!l || typeof l !== 'object' || Array.isArray(l)) return 'Ongeldige instelling ledpaneel';
    if (l.berichten !== undefined) {
      if (!Array.isArray(l.berichten) || l.berichten.length > 20) return 'Hooguit 20 berichten';
      const lijst: Bericht[] = [];
      for (const b of l.berichten as Partial<Bericht>[]) {
        const tekst = typeof b?.tekst === 'string' ? b.tekst.trim() : '';
        if (!tekst || tekst.length > 80) return 'Een bericht is 1 tot 80 tekens';
        if (typeof b.kleur !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(b.kleur)) return 'Ongeldige kleur';
        if (typeof b.lopend !== 'boolean') return 'Ongeldig bericht';
        // Berichten van vóór dit veld liepen altijd op 60.
        const snelheid = b.snelheid ?? 60;
        if (!Number.isInteger(snelheid) || snelheid < 1 || snelheid > 100) return 'Snelheid is 1 tot 100';
        const id = typeof b.id === 'string' && /^[a-z0-9]{1,12}$/.test(b.id) ? b.id : Math.random().toString(36).slice(2, 10);
        lijst.push({ id, tekst, kleur: b.kleur.toLowerCase(), lopend: b.lopend, snelheid });
      }
      volgende.ledpaneel.berichten = lijst;
    }
  }

  huidig = volgende;
  bewaar('instellingen', huidig);
  return null;
}
