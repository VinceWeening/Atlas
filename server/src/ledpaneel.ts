// Het ledpaneel (64×16 pixels, via Bluetooth). Atlas bedient het bij voorkeur via LED Studio, want daar draaien ook
// voetbal en darts volgen. Is LED Studio niet ingesteld of niet bereikbaar, dan gaan aan/uit en tekst rechtstreeks via
// Home Assistant (integratie BLE LED Pixel Display). Zonder Home Assistant is er een voorbeeldpaneel.
import type { HomeAssistant } from './ha.js';

export type Modus = 'tekst' | 'score' | 'darts' | 'voetbal' | null;
export type Stand = {
  /** Waarlangs Atlas het paneel bedient; null = geen paneel gevonden. */
  bron: 'led-studio' | 'home-assistant' | 'voorbeeld' | null;
  bereikbaar: boolean;
  aan: boolean | null;
  /** Wat het paneel nu live volgt of laat zien. */
  modus: Modus;
  spel?: string;
  hint?: string;
  kleur?: string;
  lopend?: boolean;
  snelheid?: number;
  /** De laatste tekst op het paneel, als die bekend is. */
  tekst: string | null;
  /** Of de Bluetooth-brug naar het paneel werkt; null = onbekend. */
  brug: boolean | null;
  fout: string | null;
  /** Wat er via deze weg kan. Voetbal, darts en score bestaan alleen in LED Studio. */
  kan: { voetbal: boolean; darts: boolean; score: boolean };
};
export type Actie =
  | { actie: 'aan' }
  | { actie: 'uit' }
  | { actie: 'tekst'; tekst: string; kleur?: string; lopend?: boolean; snelheid?: number }
  | { actie: 'score'; a: number; b: number }
  | { actie: 'voetbal' }
  | { actie: 'darts' }
  | { actie: 'stop' };

export class LedFout extends Error {
  constructor(
    message: string,
    readonly code = 502,
  ) {
    super(message);
  }
}

const KLEUR = /^#[0-9a-fA-F]{6}$/;
const geheel = (w: unknown, max: number) => Number.isInteger(w) && (w as number) >= 0 && (w as number) <= max;

/** Controleert wat het scherm stuurt. Geeft de opdracht of null. */
export function alsActie(w: unknown): Actie | null {
  const b = w as Record<string, unknown> | null;
  if (!b || typeof b !== 'object') return null;
  switch (b.actie) {
    case 'aan':
    case 'uit':
    case 'voetbal':
    case 'darts':
    case 'stop':
      return { actie: b.actie };
    case 'tekst': {
      const tekst = typeof b.tekst === 'string' ? b.tekst.trim() : '';
      if (!tekst || tekst.length > 80) return null;
      if (b.kleur !== undefined && (typeof b.kleur !== 'string' || !KLEUR.test(b.kleur))) return null;
      if (b.lopend !== undefined && typeof b.lopend !== 'boolean') return null;
      if (b.snelheid !== undefined && (!geheel(b.snelheid, 100) || Number(b.snelheid) < 1)) return null;
      return {
        actie: 'tekst',
        tekst,
        ...(typeof b.snelheid === 'number' ? { snelheid: b.snelheid } : {}),
        kleur: b.kleur as string | undefined,
        lopend: b.lopend as boolean | undefined,
      };
    }
    case 'score':
      return geheel(b.a, 999) && geheel(b.b, 999) ? { actie: 'score', a: b.a as number, b: b.b as number } : null;
    default:
      return null;
  }
}

const MODI: Record<string, Modus> = { text: 'tekst', score: 'score', darts: 'darts', voetbal: 'voetbal' };

type Ploeg = { abbr?: unknown; score?: unknown };
const woord = (w: unknown) => (typeof w === 'string' && w.trim() ? w.trim() : null);

/** Wat er op het paneel staat, uit het laatst verstuurde beeld van LED Studio of wat het live volgt. */
function tekstVan(s: Record<string, unknown>, modus: Modus): string | null {
  if (modus === 'voetbal') {
    const foot = (s.foot ?? {}) as { matches?: { id?: unknown; home?: Ploeg; away?: Ploeg }[]; shown?: unknown };
    const m = foot.shown != null ? foot.matches?.find((x) => String(x.id) === String(foot.shown)) : undefined;
    if (m?.home && m.away)
      return `${woord(m.home.abbr) ?? ''} ${m.home.score ?? 0}-${m.away.score ?? 0} ${woord(m.away.abbr) ?? ''}`.trim();
  }
  if (modus === 'darts') {
    if (typeof s.seen === 'number' && Date.now() / 1000 - s.seen > 30) return 'Wacht op partij';
    const game = (s.game ?? null) as { players?: { name?: unknown; score?: unknown }[]; active?: unknown } | null;
    const speler = game?.players?.[Number(game.active)];
    if (speler && woord(speler.name)) return `${woord(speler.name)} ${speler.score ?? ''}`.trim();
  }
  const last = (s.last ?? null) as Record<string, unknown> | null;
  if (!last) return null;
  if (last.kind === 'text') return woord(last.message);
  if (woord(last.left) != null && woord(last.right) != null) return `${woord(last.left)} - ${woord(last.right)}`;
  const label = woord(last.label);
  if (label) return label === 'leeg' ? null : label;
  const delen = Array.isArray(last.texts)
    ? last.texts.map((t) => woord((t as { text?: unknown }).text)).filter(Boolean)
    : [];
  return delen.length ? delen.join(' ') : null;
}

/** Zet de stand van LED Studio (GET /state, ook het antwoord op /send) om naar wat Atlas laat zien. */
export function vanStudio(s: Record<string, unknown>): Stand {
  const modus = MODI[String(s.mode)] ?? null;
  const game = s.game as { mode?: unknown; route?: unknown; hint?: unknown; leg?: unknown; done?: unknown } | null;
  const vers = typeof s.seen !== 'number' || Date.now() / 1000 - s.seen <= 30;
  const last = s.last as { rgb?: unknown; effect?: unknown; speed?: unknown } | null;
  const rgb = last?.rgb;
  const hint =
    Array.isArray(game?.route) && game.route.length ? game.route.slice(0, 3).map(woord).join(' → ') : woord(game?.hint);
  return {
    bron: 'led-studio',
    bereikbaar: true,
    aan: typeof s.power === 'boolean' ? s.power : null,
    modus,
    tekst: tekstVan(s, modus),
    ...(modus === 'darts' && game && vers
      ? {
          spel: [woord(game.mode), game.leg ? 'Leg ' + game.leg : ''].filter(Boolean).join(' · '),
          hint: game.done ? 'Afgelopen' : hint || '',
        }
      : {}),
    ...(modus === 'tekst' && Array.isArray(rgb) && rgb.length === 3 && rgb.every((x) => geheel(x, 255))
      ? {
          kleur: '#' + rgb.map((x) => x.toString(16).padStart(2, '0')).join(''),
          lopend: last?.effect === '1',
          snelheid: typeof last?.speed === 'number' ? last.speed : 60,
        }
      : {}),
    // null tot LED Studio de brug voor het eerst gemeten heeft.
    brug: typeof s.bridge === 'boolean' ? s.bridge : null,
    fout: woord(s.error),
    kan: { voetbal: true, darts: true, score: true },
  };
}

/** Wat LED Studio op POST /send verwacht. */
export function naarStudio(a: Actie): Record<string, unknown> {
  switch (a.actie) {
    case 'aan':
    case 'uit':
      return { mode: 'power', on: a.actie === 'aan' };
    case 'tekst':
      return {
        mode: 'text',
        text: a.tekst,
        color: a.kleur ?? '#ffffff',
        speed: a.snelheid ?? 60,
        ...(a.lopend !== undefined ? { scroll: a.lopend } : {}),
      };
    case 'score':
      return { mode: 'score', a: a.a, b: a.b };
    case 'voetbal':
      return { mode: 'voetbal', follow: 'auto' };
    case 'darts':
      return { mode: 'darts' };
    case 'stop':
      return { mode: 'stop' };
  }
}

const GEEN: Stand = {
  bron: null,
  bereikbaar: false,
  aan: null,
  modus: null,
  tekst: null,
  brug: null,
  fout: null,
  kan: { voetbal: false, darts: false, score: false },
};

export class Ledpaneel {
  private readonly url = process.env.LED_URL?.trim().replace(/\/+$/, '') || null;
  private readonly sleutel = process.env.LED_KEY?.trim() || null;
  private voorbeeld: Stand = {
    ...GEEN,
    bron: 'voorbeeld',
    bereikbaar: true,
    aan: true,
    brug: true,
    tekst: 'ATLAS',
    modus: 'tekst',
    kan: { voetbal: true, darts: true, score: true },
  };

  /** LED Studio houdt bij elke /state de brug en voetbaldata wakker; vraag dus niet vaker dan nodig. */
  private bewaard: { tijd: number; stand: Stand } | null = null;

  constructor(private readonly ha: HomeAssistant | null) {}

  private onthoud(stand: Stand) {
    this.bewaard = { tijd: Date.now(), stand };
    return stand;
  }

  get studioIngesteld() {
    return !!this.url;
  }

  private async studio(pad: string, body?: unknown) {
    const antwoord = await fetch(`${this.url}${pad}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(this.sleutel ? { authorization: `Bearer ${this.sleutel}` } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json', origin: 'http://127.0.0.1:18746' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (antwoord.status === 401 || antwoord.status === 403)
      throw new LedFout('LED Studio laat Atlas niet toe. Klopt LED_KEY?');
    if (!antwoord.ok) {
      // Bij een fout van Home Assistant stuurt LED Studio 502 met de stand, waarin error de reden geeft.
      const data = (await antwoord.json().catch(() => null)) as Record<string, unknown> | null;
      throw new LedFout(woord(data?.error) ?? `LED Studio gaf ${antwoord.status}`);
    }
    return (await antwoord.json()) as Record<string, unknown>;
  }

  private async viaHa(): Promise<Stand> {
    if (!this.ha) return this.voorbeeld;
    const p = await this.ha.ledpaneel();
    if (!p.schakelaar && !p.tekst) return GEEN;
    return {
      bron: 'home-assistant',
      bereikbaar: p.schakelaar?.bereikbaar ?? true,
      aan: p.schakelaar?.aan ?? null,
      modus: p.tekst?.waarde ? 'tekst' : null,
      tekst: p.tekst?.waarde || null,
      brug: null,
      fout: null,
      kan: { voetbal: false, darts: false, score: !!p.tekst },
    };
  }

  async stand(): Promise<Stand> {
    if (this.bewaard && Date.now() - this.bewaard.tijd < (this.bewaard.stand.modus === 'darts' ? 2500 : 20_000))
      return this.bewaard.stand;
    return this.onthoud(await this.haal());
  }

  private async haal(): Promise<Stand> {
    if (this.url) {
      try {
        return vanStudio(await this.studio('/state'));
      } catch (fout) {
        // LED Studio even weg: aan/uit en tekst kunnen dan nog via Home Assistant.
        const reden = fout instanceof LedFout ? fout.message : 'LED Studio is niet bereikbaar';
        const ha = await this.viaHa().catch(() => GEEN);
        return ha.bron ? { ...ha, fout: reden } : { ...GEEN, fout: reden };
      }
    }
    return this.viaHa();
  }

  async doe(a: Actie): Promise<Stand> {
    this.bewaard = null;
    return this.onthoud(await this.voerUit(a));
  }

  private async voerUit(a: Actie): Promise<Stand> {
    if (this.url) {
      try {
        return vanStudio(await this.studio('/send', naarStudio(a)));
      } catch (fout) {
        // Via Home Assistant past een eenvoudige stand ook in het tekstveld.
        if (!this.ha || (a.actie !== 'aan' && a.actie !== 'uit' && a.actie !== 'tekst' && a.actie!=='score')) throw fout;
      }
    }
    if (!this.ha) return this.doeVoorbeeld(a);
    const p = await this.ha.ledpaneel();
    if (a.actie === 'aan' || a.actie === 'uit') {
      if (!p.schakelaar) throw new LedFout('Geen ledpaneel gevonden in Home Assistant', 404);
      await this.ha.bedien(p.schakelaar.id, a.actie === 'aan');
    } else if (a.actie === 'tekst') {
      if (!p.tekst) throw new LedFout('Geen tekstveld van het ledpaneel gevonden in Home Assistant', 404);
      await this.ha.zetTekst(p.tekst.id, a.tekst);
    } else if (a.actie === 'score' && p.tekst) {
      await this.ha.zetTekst(p.tekst.id, a.a + '-' + a.b);
    } else if (a.actie === 'stop') {
      // Zonder LED Studio volgt het paneel niets live; stoppen hoeft dus niets te doen.
    } else {
      throw new LedFout('Deze functie vraagt een verbinding met LED Studio', 409);
    }
    return this.viaHa();
  }

  private doeVoorbeeld(a: Actie): Stand {
    const v = this.voorbeeld;
    if(a.actie!=='aan'&&a.actie!=='uit'){delete v.spel;delete v.hint;delete v.kleur;delete v.lopend;delete v.snelheid;}
    if (a.actie === 'aan' || a.actie === 'uit') v.aan = a.actie === 'aan';
    else if (a.actie === 'tekst')
      Object.assign(v, {
        modus: 'tekst',
        tekst: a.tekst,
        aan: true,
        kleur: a.kleur,
        lopend: a.lopend,
        snelheid: a.snelheid,
      });
    else if (a.actie === 'score') Object.assign(v, { modus: 'score', tekst: `${a.a} - ${a.b}`, aan: true });
    else if (a.actie === 'voetbal') Object.assign(v, { modus: 'voetbal', tekst: 'AZ 2 - 1 AJA', aan: true });
    else if (a.actie === 'darts')
      Object.assign(v, { modus: 'darts', tekst: 'Speler 1 · 81', spel: '501 · Leg 2', hint: 'T19 → D12', aan: true });
    else v.modus = null;
    return { ...v };
  }
}
