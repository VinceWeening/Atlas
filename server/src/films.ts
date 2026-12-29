// Films en series op Media: één zoekveld voor de eigen Jellyfin-bibliotheek en wat Seerr kan aanvragen, met de eigen
// titels eerst. Een tik speelt een titel uit de bibliotheek af op de tv, meldt dat iets al is aangevraagd, of vraagt
// het aan in Seerr. Overgezet van de Atlas Touch-server (server.py). De sleutels blijven op de server: de browser krijgt
// alleen titels, hun staat en posteradressen van Atlas zelf.
import type { Dienst } from './zoek.js';

export type Staat = 'beschikbaar' | 'aangevraagd' | 'nieuw';
export type Aanvraag = { soort: 'movie' | 'tv'; id: number };
export type Titel = {
  titel: string;
  soort: 'film' | 'serie';
  jaar: string | null;
  staat: Staat;
  /** Een posteradres van Atlas zelf; Jellyfin en TMDB krijgt de browser nooit rechtstreeks. */
  poster: string | null;
  /** Staat in de bibliotheek: dit id speelt af op de tv. */
  jellyfin?: string;
  /** Wat Seerr nodig heeft om de titel aan te vragen. */
  aanvraag?: Aanvraag;
};
/** Een titel uit de bibliotheek. Het TMDB-nummer is alleen nodig om hem te koppelen aan Seerr-resultaten. */
type Eigen = Titel & { tmdb?: number };

type Naam = 'jellyfin' | 'seerr';
type Verbinding = { naam: Naam; adres: string; sleutel: string };
export type Beeld = { type: string; data: Buffer };
type Log = { warn: (bericht: unknown) => void };

const LABEL: Record<Naam, string> = { jellyfin: 'Jellyfin', seerr: 'Seerr' };
const SLEUTEL: Record<Naam, string> = { jellyfin: 'JELLYFIN_KEY', seerr: 'SEERR_KEY' };
const ADRES: Record<Naam, string> = { jellyfin: 'JELLYFIN_URL', seerr: 'JELLYSEERR_URL' };
const TV_CLIENT = 'Jellyfin Android TV';
const MAX = 20;
const POSTER_MAX = 1_500_000;
const JELLYFIN_ID = /^[a-f0-9-]{8,40}$/i;
const TMDB_BESTAND = /^[A-Za-z0-9]{10,40}\.(?:jpg|png)$/;

/** Een fout met de HTTP-status en een zin die de app zo kan tonen. */
export class FilmFout extends Error {
  constructor(
    readonly status: number,
    bericht: string,
  ) {
    super(bericht);
  }
}

/** Jellyfin of Seerr gaf een foutstatus. De sleutel of het adres komt nooit in de tekst. */
class BronFout extends Error {
  constructor(
    readonly naam: Naam,
    readonly status: number,
  ) {
    super(`${LABEL[naam]} gaf ${status}`);
  }
}

const isObject = (w: unknown): w is Record<string, unknown> => !!w && typeof w === 'object' && !Array.isArray(w);
const heeftPrecies = (o: Record<string, unknown>, sleutels: string[]) =>
  Object.keys(o).length === sleutels.length && sleutels.every((s) => Object.hasOwn(o, s));
const tekst = (w: unknown) => (typeof w === 'string' ? w.trim() : '');
const jellyfinId = (w: unknown): w is string => typeof w === 'string' && JELLYFIN_ID.test(w);
const tmdbNummer = (w: unknown): w is number => typeof w === 'number' && Number.isSafeInteger(w) && w > 0 && w < 1e9;
const sleutelVan = (naam: Naam): string | null => process.env[SLEUTEL[naam]]?.trim() || null;
/** Jellyfin 12 accepteert alleen nog deze kop; de oude X-Emby-Token geeft een 401 (live gezien op 2026-12-02). */
const jellyfinKop = (sleutel: string) => ({ authorization: `MediaBrowser Token="${sleutel}"` });

// ---------------------------------------------------------------------------------------------------------------
// Invoer controleren

/** De zoekterm: 2 tot 120 tekens, spaties netjes, geen stuurtekens. */
export function zoekterm(w: unknown): string | null {
  if (typeof w !== 'string') return null;
  const t = w.replace(/\s+/g, ' ').trim();
  if (t.length < 2 || t.length > 120 || /[\u0000-\u001f\u007f]/.test(t)) return null;
  return t;
}

/** Afspelen: precies { id } met het id van een Jellyfin-titel. */
export function speelVerzoek(w: unknown): { id: string } | null {
  if (!isObject(w) || !heeftPrecies(w, ['id']) || !jellyfinId(w.id)) return null;
  return { id: w.id };
}

/** Aanvragen: precies { soort, id }, met movie of tv en een TMDB-nummer. */
export function aanvraagVerzoek(w: unknown): Aanvraag | null {
  if (!isObject(w) || !heeftPrecies(w, ['soort', 'id'])) return null;
  const soort = w.soort === 'movie' || w.soort === 'tv' ? w.soort : null;
  return soort && tmdbNummer(w.id) ? { soort, id: w.id } : null;
}

/** Seerr vindt met spaties als %20; met een + gaf meer woorden geen resultaat. */
export const seerrTerm = (q: string) =>
  encodeURIComponent(q).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

// ---------------------------------------------------------------------------------------------------------------
// Antwoorden van Jellyfin en Seerr lezen

/** Films en series uit het zoekantwoord van Jellyfin. Alleen geldige id's en namen komen door. */
export function uitJellyfin(data: unknown): Eigen[] {
  const items: unknown[] = isObject(data) && Array.isArray(data.Items) ? data.Items : [];
  const uit: Eigen[] = [];
  for (const i of items) {
    if (!isObject(i) || !jellyfinId(i.Id) || (i.Type !== 'Movie' && i.Type !== 'Series')) continue;
    const titel = tekst(i.Name);
    if (!titel) continue;
    const ids: Record<string, unknown> = isObject(i.ProviderIds) ? i.ProviderIds : {};
    const tmdb = Number(Object.entries(ids).find(([sleutel]) => sleutel.toLowerCase() === 'tmdb')?.[1]);
    const heeftBeeld = isObject(i.ImageTags) && !!i.ImageTags.Primary;
    uit.push({
      titel,
      soort: i.Type === 'Movie' ? 'film' : 'serie',
      jaar: Number.isInteger(i.ProductionYear) ? String(i.ProductionYear) : null,
      staat: 'beschikbaar',
      poster: heeftBeeld ? `/api/films/poster/jellyfin/${i.Id}` : null,
      jellyfin: i.Id,
      ...(tmdbNummer(tmdb) ? { tmdb } : {}),
    });
  }
  return uit;
}

/** Films en series uit het zoekantwoord van Seerr, met wat Seerr weet: al in de bibliotheek, aangevraagd of nieuw. */
export function uitSeerr(data: unknown): Titel[] {
  const items: unknown[] = isObject(data) && Array.isArray(data.results) ? data.results : [];
  const uit: Titel[] = [];
  for (const r of items) {
    if (!isObject(r)) continue;
    const soort = r.mediaType === 'movie' || r.mediaType === 'tv' ? r.mediaType : null;
    const titel = tekst(r.title) || tekst(r.name);
    if (!soort || !tmdbNummer(r.id) || !titel) continue;
    const datum = tekst(r.releaseDate) || tekst(r.firstAirDate);
    const info: Record<string, unknown> = isObject(r.mediaInfo) ? r.mediaInfo : {};
    const status = info.status;
    const bibliotheek = info.jellyfinMediaId;
    const item: Titel = {
      titel,
      soort: soort === 'movie' ? 'film' : 'serie',
      jaar: /^\d{4}/.test(datum) ? datum.slice(0, 4) : null,
      staat: 'nieuw',
      poster: null,
      aanvraag: { soort, id: r.id },
    };
    // Seerr is aan Jellyfin gekoppeld en weet wat er al in de bibliotheek staat (status 4 deels, 5 helemaal).
    if (jellyfinId(bibliotheek) && (status === 4 || status === 5)) {
      item.staat = 'beschikbaar';
      item.jellyfin = bibliotheek;
    } else if (status === 2 || status === 3 || status === 4 || (Array.isArray(info.requests) && info.requests.length > 0)) {
      item.staat = 'aangevraagd';
    }
    const bestand = tekst(r.posterPath).replace(/^\//, '');
    if (TMDB_BESTAND.test(bestand)) item.poster = `/api/films/poster/tmdb/${bestand}`;
    uit.push(item);
  }
  return uit;
}

/**
 * Eigen titels eerst, daarna wat Seerr kan aanvragen. Zit een Seerr-titel al in de bibliotheek (zelfde Jellyfin-id of
 * zelfde TMDB-nummer), dan telt die één keer: als eigen titel met de poster van de bibliotheek. Zo vraag je nooit aan
 * wat je al hebt.
 */
export function voegSamen(bibliotheek: Eigen[], catalogus: Titel[]): Titel[] {
  // Per bibliotheek-titel het Seerr-resultaat dat erbij hoort; wat er niet bij hoort, komt achteraan.
  const bijBibliotheek = new Map<Eigen, Titel>();
  const los: Titel[] = [];
  for (const c of catalogus) {
    const eigen = bibliotheek.find(
      (b) =>
        !bijBibliotheek.has(b) &&
        ((c.jellyfin !== undefined && b.jellyfin === c.jellyfin) ||
          (b.tmdb !== undefined && c.aanvraag !== undefined && b.tmdb === c.aanvraag.id && b.soort === c.soort)),
    );
    if (eigen) bijBibliotheek.set(eigen, c);
    else los.push(c);
  }
  // Eerst de eigen titels in de volgorde van de bibliotheek, daarna wat Seerr alleen kent.
  const eigenVoorop = bibliotheek.map((b): Titel => {
    const c = bijBibliotheek.get(b);
    if (!c) return zonderTmdb(b);
    return { ...c, titel: b.titel, jaar: b.jaar ?? c.jaar, staat: 'beschikbaar', jellyfin: b.jellyfin, poster: b.poster ?? c.poster };
  });
  return sorteer([...eigenVoorop, ...los]);
}

/** Het TMDB-nummer hoort bij het samenvoegen, niet in het antwoord. */
const zonderTmdb = ({ tmdb: _tmdb, ...t }: Eigen): Titel => t;

/** Beschikbaar eerst, elke bibliotheek-titel één keer, en hoogstens MAX resultaten. */
function sorteer(titels: Titel[]): Titel[] {
  const gezien = new Set<string>();
  const uniek = titels.filter((t) => {
    if (!t.jellyfin) return true;
    if (gezien.has(t.jellyfin)) return false;
    gezien.add(t.jellyfin);
    return true;
  });
  return [...uniek.filter((t) => t.staat === 'beschikbaar'), ...uniek.filter((t) => t.staat !== 'beschikbaar')].slice(0, MAX);
}

/**
 * De Jellyfin-app op de tv, als die open staat. Een sessie die afspeelbediening meldt gaat voor, daarna de laatst actieve.
 * Buiten het afspelen meldt de tv soms geen bediening terwijl de app wel open is; dan blijft hij de enige kandidaat.
 */
export function kiesTvSessie(data: unknown): { id: string; naam: string; gebruiker: string | null } | null {
  const sessies = (Array.isArray(data) ? data : []).filter(
    (s: unknown): s is Record<string, unknown> => isObject(s) && s.Client === TV_CLIENT && jellyfinId(s.Id),
  );
  sessies.sort(
    (a, b) =>
      Number(b.SupportsMediaControl === true) - Number(a.SupportsMediaControl === true) ||
      tekst(b.LastActivityDate).localeCompare(tekst(a.LastActivityDate)),
  );
  const s = sessies[0];
  if (!s) return null;
  return {
    id: String(s.Id),
    naam: tekst(s.DeviceName).slice(0, 60) || 'de tv',
    gebruiker: jellyfinId(s.UserId) ? s.UserId : null,
  };
}

export type TvSessie = { id: string; naam: string; gebruiker: string | null; bediening: boolean; speelt: boolean; actief: number };
const kaal = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Alle open Jellyfin-apps op tv's. */
export function tvSessies(data: unknown): TvSessie[] {
  return (Array.isArray(data) ? data : []).flatMap((s: unknown) =>
    isObject(s) && s.Client === TV_CLIENT && jellyfinId(s.Id)
      ? [{
          id: String(s.Id),
          naam: tekst(s.DeviceName).slice(0, 60) || 'de tv',
          gebruiker: jellyfinId(s.UserId) ? s.UserId : null,
          bediening: s.SupportsMediaControl === true,
          speelt: isObject(s.NowPlayingItem),
          actief: Date.parse(tekst(s.LastActivityDate)) || 0,
        }]
      : [],
  );
}

/**
 * Welke Jellyfin-app hoort bij de tv waarop Atlas hem net opende. Een gelijke naam wint. Heet de tv in Jellyfin anders,
 * dan de enige app die er sinds het openen bij kwam of wakker werd. Is dat niet duidelijk, dan null: nooit gokken, want
 * op de andere tv kan iemand zitten te kijken.
 */
export function sessieVanTv(voor: TvSessie[], nu: TvSessie[], namen: string[], geopend: number, andere: string[] = []): TvSessie | null {
  const heet = (s: TvSessie, lijst: string[]) => lijst.some((n) => kaal(n) !== '' && kaal(n) === kaal(s.naam));
  const klaar = nu.filter((s) => s.bediening);
  const opNaam = klaar.filter((s) => heet(s, namen));
  if (opNaam.length) return opNaam.sort((a, b) => b.actief - a.actief)[0];
  const rest = klaar.filter((s) => !s.speelt && !heet(s, andere));
  const erbij = rest.filter((s) => !voor.some((v) => v.id === s.id && v.bediening));
  if (erbij.length) return erbij.length === 1 ? erbij[0] : null;
  const wakker = rest.filter((s) => s.actief >= geopend);
  return wakker.length === 1 ? wakker[0] : null;
}

const eersteItem = (data: unknown): Record<string, unknown> | null => {
  const items: unknown[] = isObject(data) && Array.isArray(data.Items) ? data.Items : [];
  return isObject(items[0]) ? items[0] : null;
};

const afleveringNaam = (i: Record<string, unknown>) => {
  const code =
    Number.isInteger(i.ParentIndexNumber) && Number.isInteger(i.IndexNumber) ? `S${i.ParentIndexNumber}:A${i.IndexNumber}` : '';
  return [tekst(i.SeriesName), code, tekst(i.Name)].filter(Boolean).join(' · ');
};

// ---------------------------------------------------------------------------------------------------------------
// Voorbeeldtitels voor de proefversie (zonder Home Assistant en sleutels). Afspelen en aanvragen gebeuren dan niet echt.

type Voorbeeld = Titel & { nr: number };
const plat = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

function voorbeeldTitels(): Voorbeeld[] {
  const lijst: [string, Titel['soort'], string, Staat][] = [
    ['Dune', 'film', '2021', 'beschikbaar'],
    ['Dune: Part Two', 'film', '2024', 'aangevraagd'],
    ['Dune: Prophecy', 'serie', '2024', 'nieuw'],
    ['The Batman', 'film', '2022', 'beschikbaar'],
    ['Interstellar', 'film', '2014', 'beschikbaar'],
    ['Planet Earth III', 'serie', '2023', 'beschikbaar'],
    ['Arcane', 'serie', '2021', 'aangevraagd'],
    ['Oppenheimer', 'film', '2023', 'nieuw'],
    ['The Bear', 'serie', '2022', 'nieuw'],
    ['Avatar: The Way of Water', 'film', '2022', 'nieuw'],
    ['Blade Runner 2049', 'film', '2017', 'beschikbaar'],
    ['Severance', 'serie', '2022', 'nieuw'],
  ];
  return lijst.map(([titel, soort, jaar, staat], i) => {
    const nr = i + 1;
    return {
      nr,
      titel,
      soort,
      jaar,
      staat,
      poster: `/api/films/poster/voorbeeld/${nr}`,
      ...(staat === 'beschikbaar' ? { jellyfin: String(nr).padStart(32, '0') } : {}),
      aanvraag: { soort: soort === 'film' ? 'movie' : 'tv', id: 900 + nr },
    };
  });
}

function voorbeeldZoek(lijst: Voorbeeld[], q: string): Titel[] {
  const woorden = plat(q).split(' ').filter(Boolean);
  return sorteer(lijst.filter((v) => woorden.every((w) => plat(v.titel).includes(w))).map(({ nr: _nr, ...t }) => t));
}

const KLEUREN: [string, string][] = [
  ['#1d3557', '#c98a3d'],
  ['#2b1f4a', '#7a5cc2'],
  ['#0f3b3a', '#3fa58f'],
  ['#3a1c24', '#c4564f'],
  ['#1d2b45', '#5f8fd0'],
  ['#2f2a1b', '#b59a4a'],
];
const xml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Een eenvoudige poster in de kleuren van de proef, met de titel erop. */
function voorbeeldPoster(v: Voorbeeld): string {
  const [boven, onder] = KLEUREN[v.nr % KLEUREN.length];
  const regels: string[] = [];
  for (const woord of v.titel.split(' ')) {
    const laatste = regels.length - 1;
    if (laatste >= 0 && `${regels[laatste]} ${woord}`.length <= 12) regels[laatste] += ` ${woord}`;
    else regels.push(woord);
  }
  const y0 = 214 - (regels.length - 1) * 26;
  const koppen = regels
    .map((r, i) => `<text x="16" y="${y0 + i * 26}" font-family="system-ui,sans-serif" font-size="22" font-weight="700" fill="#fff">${xml(r)}</text>`)
    .join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300" viewBox="0 0 200 300">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="${boven}"/>` +
    `<stop offset="1" stop-color="${onder}"/></linearGradient></defs>` +
    `<rect width="200" height="300" fill="url(#g)"/><circle cx="150" cy="70" r="46" fill="#fff" fill-opacity="0.12"/>${koppen}` +
    `<text x="16" y="282" font-family="system-ui,sans-serif" font-size="13" fill="#fff" fill-opacity="0.72">${xml(v.jaar ?? '')}</text></svg>`
  );
}

/** Een plaatje ophalen; alleen echte afbeeldingen tot 1,5 MB. Omleidingen worden niet gevolgd. */
async function haalBeeld(adres: string, kop: Record<string, string>): Promise<Beeld | null> {
  const antwoord = await fetch(adres, { headers: kop, redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (!antwoord.ok || Number(antwoord.headers.get('content-length') ?? 0) > POSTER_MAX) return null;
  const type = (antwoord.headers.get('content-type') ?? '')
    .split(';')[0]
    .trim()
    .toLowerCase()
    .replace('image/jpg', 'image/jpeg');
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(type)) return null;
  const data = Buffer.from(await antwoord.arrayBuffer());
  return data.length > 0 && data.length <= POSTER_MAX ? { type, data } : null;
}

// ---------------------------------------------------------------------------------------------------------------

export class Films {
  private readonly posters = new Map<string, Beeld>();
  private readonly proef: Voorbeeld[] | null;

  constructor(
    private readonly jellyfin: Dienst,
    private readonly seerr: Dienst,
    private readonly log: Log,
    /** Proefversie zonder Home Assistant en sleutels: voorbeeldtitels, en er wordt niets echt afgespeeld of aangevraagd. */
    proef: boolean,
  ) {
    this.proef = proef ? voorbeeldTitels() : null;
  }

  /** Sleutel en adres moeten er beide zijn; ontbreekt er iets, dan een zin die zegt wat er mist. */
  private async verbind(namen: Naam[]): Promise<Verbinding[]> {
    const zonder = namen.filter((n) => !sleutelVan(n));
    if (zonder.length) {
      const wie = zonder.map((n) => LABEL[n]).join(' en ');
      const sleutels = zonder.map((n) => SLEUTEL[n]).join(' en ');
      throw new FilmFout(503, `${wie} ${zonder.length > 1 ? 'zijn' : 'is'} nog niet gekoppeld. Vul ${sleutels} in bij Atlas in ZimaOS.`);
    }
    const adressen = await Promise.all(namen.map((n) => (n === 'jellyfin' ? this.jellyfin : this.seerr).vind()));
    const kwijt = namen.filter((_, i) => !adressen[i]);
    if (kwijt.length) {
      const adres = kwijt.map((n) => ADRES[n]).join(' en ');
      throw new FilmFout(503, `${kwijt.map((n) => LABEL[n]).join(' en ')} niet gevonden. Vul ${adres} in bij Atlas in ZimaOS.`);
    }
    return namen.map((naam, i) => ({ naam, adres: adressen[i] as string, sleutel: sleutelVan(naam) as string }));
  }

  /** Eén aanroep naar Jellyfin of Seerr. De sleutel gaat alleen naar het eigen adres: omleidingen worden niet gevolgd. */
  private async vraag(v: Verbinding, pad: string, methode: 'GET' | 'POST' = 'GET', lichaam?: unknown): Promise<unknown> {
    const kop: Record<string, string> = v.naam === 'jellyfin' ? jellyfinKop(v.sleutel) : { 'x-api-key': v.sleutel };
    if (lichaam !== undefined) kop['content-type'] = 'application/json';
    const antwoord = await fetch(v.adres + pad, {
      method: methode,
      headers: kop,
      body: lichaam === undefined ? undefined : JSON.stringify(lichaam),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!antwoord.ok) throw new BronFout(v.naam, antwoord.status);
    const inhoud = await antwoord.text();
    return inhoud ? (JSON.parse(inhoud) as unknown) : null;
  }

  /** Zoekt in beide tegelijk. Valt er één weg, dan komt de rest wel, met de naam van wat ontbreekt. */
  async zoek(q: string): Promise<{ items: Titel[]; onvolledig: string[] }> {
    if (this.proef) return { items: voorbeeldZoek(this.proef, q), onvolledig: [] };
    const [jf, sr] = await this.verbind(['jellyfin', 'seerr']);
    const bibliotheekZoek = new URLSearchParams({
      searchTerm: q,
      recursive: 'true',
      includeItemTypes: 'Movie,Series',
      fields: 'ProviderIds',
      limit: '12',
    });
    const [bibliotheek, catalogus] = await Promise.allSettled([
      this.vraag(jf, `/Items?${bibliotheekZoek}`).then(uitJellyfin),
      this.vraag(sr, `/api/v1/search?query=${seerrTerm(q)}&page=1&language=nl`).then(uitSeerr),
    ]);
    const onvolledig: string[] = [];
    if (bibliotheek.status === 'rejected') {
      this.log.warn(bibliotheek.reason);
      onvolledig.push(LABEL.jellyfin);
    }
    if (catalogus.status === 'rejected') {
      this.log.warn(catalogus.reason);
      onvolledig.push(LABEL.seerr);
    }
    if (onvolledig.length === 2) throw new FilmFout(502, 'Jellyfin en Seerr reageren niet. Controleer de koppeling.');
    return {
      items: voegSamen(
        bibliotheek.status === 'fulfilled' ? bibliotheek.value : [],
        catalogus.status === 'fulfilled' ? catalogus.value : [],
      ),
      onvolledig,
    };
  }

  /**
   * Speelt een titel uit de bibliotheek af op de tv: PlayNow naar de open Jellyfin-app, vanaf waar je was. Een serie
   * speelt de volgende aflevering. Staat Jellyfin niet open op de tv, dan een 409 met die uitleg.
   */
  /** De speler kiest altijd zelf de tv. De sessie en gebruiker blijven aan elkaar gekoppeld. */
  async hervatten() {
    if(this.proef) return [{tv:'Tv woonkamer',sessie:'voorbeeld',items:this.proef.filter(t=>t.jellyfin).slice(0,3)
      .map(t=>({id:t.jellyfin!,titel:t.titel,deel:'Voorbeeld',percentage:42}))}];
    const [jf]=await this.verbind(['jellyfin']);
    const lijst=await this.vraag(jf,'/Sessions?activeWithinSeconds=1800');
    if(!Array.isArray(lijst))return [];
    const tvs=lijst.map(s=>kiesTvSessie([s])).filter(t=>t?.gebruiker).slice(0,12);
    return Promise.all(tvs.map(async tv=>{
      const data=await this.vraag(jf,'/UserItems/Resume?userId='+tv!.gebruiker+'&limit=8&mediaTypes=Video');
      const items=(isObject(data)&&Array.isArray(data.Items)?data.Items:[]).flatMap(i=>{
        if(!isObject(i)||!jellyfinId(i.Id))return [];
        const voortgang=isObject(i.UserData)?Number(i.UserData.PlayedPercentage):0;
        return [{id:i.Id,titel:tekst(i.SeriesName)||tekst(i.Name),deel:i.SeriesName?tekst(i.Name):'Film',
          percentage:Number.isFinite(voortgang)?Math.round(voortgang):0}];
      });
      return {tv:tv!.naam,sessie:tv!.id,items};
    }));
  }

  async speel(id: string, sessie?:string): Promise<{ tv: string; titel: string; proef?: true }> {
    if (this.proef) {
      const v = this.proef.find((t) => t.jellyfin === id);
      if (!v) throw new FilmFout(404, 'Deze titel staat niet meer in de bibliotheek');
      return { tv: 'Tv woonkamer', titel: v.soort === 'serie' ? `${v.titel} · S1:A1` : v.titel, proef: true };
    }
    const [jf] = await this.verbind(['jellyfin']);
    const lijst=await this.vraag(jf,'/Sessions?activeWithinSeconds=1800');
    const tv = kiesTvSessie(sessie && Array.isArray(lijst) ? lijst.filter(s=>isObject(s)&&s.Id===sessie) : lijst);
    if(sessie && (!tv?.gebruiker || tv.id!==sessie))throw new FilmFout(409,'Deze tv is niet meer actief. Open Jellyfin opnieuw.');
    if(sessie && tv){
      const hervat=await this.vraag(jf,'/UserItems/Resume?userId='+tv.gebruiker+'&limit=8&mediaTypes=Video');
      if(!isObject(hervat)||!Array.isArray(hervat.Items)||!hervat.Items.some(i=>isObject(i)&&i.Id===id))
        throw new FilmFout(409,'Deze titel staat niet meer bij Verder kijken.');
    }
    if (!tv) throw new FilmFout(409, 'Open eerst Jellyfin op de tv');
    return this.start(jf, tv, id);
  }

  /** Opent Jellyfin op een bepaalde tv, wacht tot de app zich meldt en start de titel daar, en alleen daar. */
  async speelOpTv(id: string, tv: { namen: string[]; andere: string[]; open: () => Promise<void> }, tempo = 2000): Promise<{ tv: string; titel: string; bevestigd: boolean }> {
    if (this.proef) return { ...(await this.speel(id)), tv: tv.namen[0] ?? 'de tv', bevestigd: true };
    const [jf] = await this.verbind(['jellyfin']);
    const sessies = async () => tvSessies(await this.vraag(jf, '/Sessions?activeWithinSeconds=1800'));
    const pauze = () => new Promise((r) => setTimeout(r, tempo));
    const voor = await sessies();
    const geopend = Date.now();
    await tv.open();
    let sessie: TvSessie | null = null;
    for (let i = 0; i < 20 && !sessie; i++) {
      await pauze();
      sessie = sessieVanTv(voor, await sessies(), tv.namen, geopend, tv.andere);
    }
    const naam = tv.namen[0] ?? 'de tv';
    if (!sessie) throw new FilmFout(409, `Jellyfin op ${naam} meldde zich niet. Er is niets gestart. Open Jellyfin op die tv en vraag het nog eens.`);
    const { titel } = await this.start(jf, sessie, id);
    // De opdracht aannemen is nog geen beeld: even kijken of er echt iets speelt.
    for (let i = 0; i < 4; i++) {
      await pauze();
      if ((await sessies()).some((s) => s.id === sessie.id && s.speelt)) return { tv: naam, titel, bevestigd: true };
    }
    return { tv: naam, titel, bevestigd: false };
  }

  private async start(jf: Verbinding, tv: { id: string; naam: string; gebruiker: string | null }, id: string): Promise<{ tv: string; titel: string }> {
    const item = await this.afspeelbaar(jf, id, tv.gebruiker ?? (await this.beheerder(jf)));
    const opdracht = new URLSearchParams({ playCommand: 'PlayNow', itemIds: item.id });
    if (item.positie > 0) opdracht.set('startPositionTicks', String(item.positie));
    await this.vraag(jf, `/Sessions/${encodeURIComponent(tv.id)}/Playing?${opdracht}`, 'POST');
    return { tv: tv.naam, titel: item.titel };
  }

  /** De titel zoals Jellyfin hem afspeelt: een film of aflevering. Een serie wordt de volgende aflevering. */
  private async afspeelbaar(jf: Verbinding, id: string, gebruiker: string | null) {
    const pad = (naam: string, extra: Record<string, string>) => {
      const p = new URLSearchParams(extra);
      if (gebruiker) p.set('userId', gebruiker);
      return `${naam}?${p}`;
    };
    let item = eersteItem(await this.vraag(jf, pad('/Items', { ids: id, recursive: 'true' })));
    if (!item) throw new FilmFout(404, 'Deze titel staat niet meer in de bibliotheek');
    if (item.Type === 'Series') {
      item =
        eersteItem(await this.vraag(jf, pad('/Shows/NextUp', { seriesId: id, limit: '1' }))) ??
        eersteItem(await this.vraag(jf, pad(`/Shows/${id}/Episodes`, { limit: '1' })));
      if (!item) throw new FilmFout(404, 'Deze serie heeft nog geen afleveringen');
    }
    const soort = item.Type;
    const itemId = item.Id;
    if ((soort !== 'Movie' && soort !== 'Episode') || !jellyfinId(itemId)) throw new FilmFout(422, 'Dit kan Atlas niet afspelen');
    const gegevens: Record<string, unknown> = isObject(item.UserData) ? item.UserData : {};
    const ticks = gegevens.PlaybackPositionTicks;
    return {
      id: itemId,
      titel: soort === 'Episode' ? afleveringNaam(item) : tekst(item.Name),
      positie: Number.isSafeInteger(ticks) && (ticks as number) > 0 ? (ticks as number) : 0,
    };
  }

  /** De beheerder van Jellyfin, voor als er geen gebruiker van de tv bekend is. */
  private async beheerder(jf: Verbinding): Promise<string | null> {
    const lijst = await this.vraag(jf, '/Users');
    for (const g of Array.isArray(lijst) ? lijst : []) {
      if (isObject(g) && isObject(g.Policy) && g.Policy.IsAdministrator === true && jellyfinId(g.Id)) return g.Id;
    }
    return null;
  }

  /** Vraagt een film of hele serie (alle seizoenen) aan. Stond hij er al, dan is dat net zo goed. */
  async vraagAan(a: Aanvraag): Promise<{ staat: 'aangevraagd'; proef?: true }> {
    if (this.proef) {
      const v = this.proef.find((t) => t.aanvraag?.id === a.id && t.aanvraag.soort === a.soort);
      if (!v) throw new FilmFout(404, 'Seerr kent deze titel niet');
      if (v.staat === 'nieuw') v.staat = 'aangevraagd';
      return { staat: 'aangevraagd', proef: true };
    }
    const [sr] = await this.verbind(['seerr']);
    const lichaam =
      a.soort === 'tv' ? { mediaType: 'tv', mediaId: a.id, seasons: 'all' } : { mediaType: 'movie', mediaId: a.id };
    try {
      await this.vraag(sr, '/api/v1/request', 'POST', lichaam);
    } catch (fout) {
      if (!(fout instanceof BronFout && fout.status === 409)) throw fout;
    }
    return { staat: 'aangevraagd' };
  }

  /** Een poster via Atlas: uit de bibliotheek of van TMDB, alleen voor geldige id's, en een tijd bewaard. */
  async poster(bron: string, id: string): Promise<Beeld | null> {
    if (bron === 'voorbeeld') {
      const v = this.proef?.find((t) => String(t.nr) === id);
      return v ? { type: 'image/svg+xml', data: Buffer.from(voorbeeldPoster(v)) } : null;
    }
    const sleutel = `${bron}/${id}`;
    const bewaard = this.posters.get(sleutel);
    if (bewaard) return bewaard;
    let beeld: Beeld | null = null;
    if (bron === 'jellyfin' && jellyfinId(id)) {
      const [jf] = await this.verbind(['jellyfin']);
      beeld = await haalBeeld(`${jf.adres}/Items/${id}/Images/Primary?maxHeight=330&quality=82`, jellyfinKop(jf.sleutel));
    } else if (bron === 'tmdb' && TMDB_BESTAND.test(id)) {
      beeld = await haalBeeld(`https://image.tmdb.org/t/p/w185/${id}`, {});
    }
    if (beeld) {
      this.posters.set(sleutel, beeld);
      if (this.posters.size > 120) this.posters.delete(this.posters.keys().next().value as string);
    }
    return beeld;
  }
}
