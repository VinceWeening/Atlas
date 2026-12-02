import { icoon } from './tegels';

// Films en series op Media: één zoekveld voor je eigen Jellyfin-bibliotheek en wat Seerr kan aanvragen, met posters in
// matglas. Een tik speelt een titel uit de bibliotheek af op de tv, meldt dat iets al is aangevraagd, of vraagt een
// nieuwe titel aan. De server beslist wat er gebeurt; hier wordt alleen getoond en gemeld.

type Staat = 'beschikbaar' | 'aangevraagd' | 'nieuw';
type Titel = {
  titel: string;
  soort: 'film' | 'serie';
  jaar: string | null;
  staat: Staat;
  poster: string | null;
  jellyfin?: string;
  aanvraag?: { soort: 'movie' | 'tv'; id: number };
};
type Antwoord = { items: Titel[]; onvolledig: string[] };

const BADGE: Record<Staat, { tekst: string; icoon: string }> = {
  beschikbaar: { tekst: 'Speel op tv', icoon: 'speel' },
  aangevraagd: { tekst: 'Aangevraagd', icoon: 'klok' },
  nieuw: { tekst: 'Aanvragen', icoon: 'plus' },
};

function maak<K extends keyof HTMLElementTagNameMap>(tag: K, klasse?: string, inhoud?: string) {
  const el = document.createElement(tag);
  if (klasse) el.className = klasse;
  if (inhoud !== undefined) el.textContent = inhoud;
  return el;
}

const verstuur = (lichaam: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(lichaam),
});

/** Een aanroep naar de server. Een fout komt terug als zin die de app kan tonen. */
async function vraag<T>(adres: string, init?: RequestInit): Promise<T> {
  const antwoord = await fetch(adres, init);
  const data = (await antwoord.json().catch(() => ({}))) as Partial<T> & { fout?: string };
  if (!antwoord.ok) {
    // Een adres dat de server niet kent: deze Atlas is nog niet bijgewerkt.
    if (data.fout === 'Onbekend adres') throw new Error('Films en series staat nog niet op deze Atlas.');
    throw new Error(data.fout ?? `De server gaf ${antwoord.status}`);
  }
  return data as T;
}

export function maakFilmZoeken(vorm: HTMLFormElement, melding: HTMLElement, raster: HTMLElement) {
  const invoer = vorm.querySelector('input');
  if (!invoer) return;
  vorm.prepend(icoon('zoek', 20));
  let titels: Titel[] = [];
  let beurt = 0;
  let wacht: ReturnType<typeof setTimeout> | undefined;

  const zeg = (tekst: string) => {
    melding.textContent = tekst;
  };

  function kaart(t: Titel, i: number) {
    const badge = BADGE[t.staat];
    const knop = maak('button', 'film-kaart');
    knop.type = 'button';
    knop.dataset.index = String(i);
    knop.dataset.staat = t.staat;
    knop.setAttribute('aria-label', `${t.titel}${t.jaar ? `, ${t.jaar}` : ''}. ${badge.tekst}`);

    const poster = maak('span', 'film-poster');
    poster.append(icoon('film', 30));
    if (t.poster) {
      const plaatje = maak('img');
      plaatje.alt = '';
      plaatje.loading = 'lazy';
      plaatje.decoding = 'async';
      plaatje.src = t.poster;
      plaatje.addEventListener('error', () => plaatje.remove());
      poster.append(plaatje);
    }
    const status = maak('span', 'film-status');
    status.append(icoon(badge.icoon, 15), badge.tekst);
    poster.append(status);

    const tekst = maak('span', 'film-tekst');
    tekst.append(
      maak('strong', undefined, t.titel),
      maak('small', undefined, [t.soort === 'film' ? 'Film' : 'Serie', t.jaar].filter(Boolean).join(' · ')),
    );
    knop.append(poster, tekst);
    return knop;
  }

  function teken() {
    raster.replaceChildren(...titels.map((t, i) => kaart(t, i)));
  }

  async function zoek(q: string) {
    const deze = ++beurt;
    if (q.length < 2) {
      titels = [];
      teken();
      zeg(q ? 'Typ minstens 2 tekens' : '');
      return;
    }
    zeg('Zoeken…');
    try {
      const antwoord = await vraag<Antwoord>(`/api/films/zoek?${new URLSearchParams({ q })}`);
      if (deze !== beurt) return;
      titels = antwoord.items;
      teken();
      const eigen = titels.filter((t) => t.staat === 'beschikbaar').length;
      const delen = [titels.length ? `${titels.length} gevonden${eigen ? ` · ${eigen} heb je al` : ''}` : 'Niets gevonden'];
      if (antwoord.onvolledig.length) delen.push(`${antwoord.onvolledig.join(' en ')} antwoordde niet, dus de lijst is niet compleet`);
      zeg(delen.join('. '));
    } catch (fout) {
      if (deze !== beurt) return;
      titels = [];
      teken();
      zeg(fout instanceof Error ? fout.message : 'Zoeken lukt nu niet');
    }
  }

  async function kies(knop: HTMLButtonElement) {
    const i = Number(knop.dataset.index);
    const t = titels[i];
    if (!t) return;
    if (t.staat === 'aangevraagd') return zeg(`${t.titel} is al aangevraagd`);
    knop.disabled = true;
    knop.setAttribute('aria-busy', 'true');
    try {
      if (t.staat === 'beschikbaar' && t.jellyfin) {
        const r = await vraag<{ tv: string; titel: string; proef?: true }>('/api/films/speel', verstuur({ id: t.jellyfin }));
        zeg(`${r.titel} speelt op ${r.tv}${r.proef ? ' (proef: er is niets echt gestart)' : ''}`);
      } else if (t.staat === 'nieuw' && t.aanvraag) {
        const r = await vraag<{ staat: string; proef?: true }>('/api/films/aanvraag', verstuur(t.aanvraag));
        titels[i] = { ...t, staat: 'aangevraagd' };
        knop.replaceWith(kaart(titels[i], i));
        zeg(`${t.titel} is aangevraagd${r.proef ? ' (proef: er is niets echt aangevraagd)' : ''}`);
      }
    } catch (fout) {
      zeg(fout instanceof Error ? fout.message : 'Dat lukt nu niet');
    } finally {
      if (knop.isConnected) {
        knop.disabled = false;
        knop.removeAttribute('aria-busy');
      }
    }
  }

  vorm.addEventListener('submit', (e) => {
    e.preventDefault();
    clearTimeout(wacht);
    invoer.blur();
    void zoek(invoer.value.trim());
  });
  invoer.addEventListener('input', () => {
    clearTimeout(wacht);
    const q = invoer.value.trim();
    wacht = setTimeout(() => void zoek(q), q ? 450 : 0);
  });
  raster.addEventListener('click', (e) => {
    const knop = (e.target as HTMLElement).closest<HTMLButtonElement>('.film-kaart');
    if (knop && !knop.disabled) void kies(knop);
  });
}
