// Wat de AI en gesproken of getypte opdrachten mogen bedienen. Zelf op een tegel tikken kan altijd; dit gaat alleen over
// Atlas die iets voor je doet. Alles staat uit, behalve wat in de lijst staat, dus een nieuw apparaat doet niet vanzelf mee.
import type { Apparaten, Huis, TvRemote } from './ha.js';

/** ids: een tv staat in Home Assistant als speler én als afstandsbediening; hier is dat één schakelaar. */
export type MagItem = { id: string; ids: string[]; naam: string; soort: string; aan: boolean };
export type MagGroep = { naam: string; items: MagItem[] };

/** Woord waaraan de eigen kamer en de eigen tv te herkennen zijn. */
export const eigenWoord = () => (process.env.ATLAS_KAMER?.trim() || 'vince').toLowerCase();

/**
 * Waarmee de AI begint, gekozen door Vince: bureau, zolderspots, overloopspots, zijn tv en het ledpaneel. Zo stoort Atlas
 * de rest van het huis niet. In een huis waar deze niet bestaan, is het de kamer met het eigen woord in de naam.
 */
const BEGIN = (
  process.env.ATLAS_AI_BEGIN?.trim() ||
  'light.bureau_vince,light.centrd_zolder_spots,light.centrd_overl1_spots,media_player.tv_vince,remote.tv_vince,switch.led_ble_a010b756'
).split(',').map((x) => x.trim());

/** Het ledpaneel heet in Home Assistant naar zijn bluetooth-adres; daar vraagt niemand om. */
export function metLedpaneelNaam(a: Apparaten): Apparaten {
  const zet = (lijst: Apparaten['overig']) => lijst.map((x) => (/^switch\.led_ble_[a-f0-9]+$/.test(x.id) && /^led[ _]ble/i.test(x.naam) ? { ...x, naam: 'Ledpaneel' } : x));
  return { ruimtes: a.ruimtes.map((r) => ({ ...r, apparaten: zet(r.apparaten) })), overig: zet(a.overig) };
}

const isEigen = (naam: string) => naam.toLowerCase().includes(eigenWoord());

/** Wat de AI kan bedienen, per ruimte. Scènes raken vaak meer kamers en staan daarom apart. */
export function magGroepen(a: Apparaten, scenes: Huis['scenes'], tvs: TvRemote[], gekozen: string[] | null): MagGroep[] {
  const zelfde = (x: string, y: string) => x.trim().toLowerCase() === y.trim().toLowerCase();
  const los = new Set(tvs.map((t) => t.id));
  const schakel = (lijst: Apparaten['overig']) =>
    lijst
      .filter((x) => x.bediening === 'schakel')
      .map(({ id, naam, soort, bereikbaar }) => {
        const tv = soort === 'media_player' && bereikbaar ? tvs.filter((t) => los.has(t.id) && zelfde(t.naam, naam)).map((t) => t.id) : [];
        tv.forEach((t) => los.delete(t));
        return { id, ids: [...new Set([id, ...tv])], naam, soort: tv.length ? 'tv' : soort, bereikbaar };
      });
  const groepen = [
    ...a.ruimtes.map((r) => ({ naam: r.naam, eigen: isEigen(r.naam), items: schakel(r.apparaten) })),
    { naam: 'Zonder kamer', eigen: false, items: schakel(a.overig) },
    { naam: "Tv's", eigen: false, items: tvs.filter((t) => los.has(t.id)).map((t) => ({ id: t.id, ids: [t.id], naam: t.naam, soort: 'tv', bereikbaar: t.bereikbaar })) },
    { naam: 'Scènes', eigen: false, items: scenes.map((s) => ({ id: s.id, ids: [s.id], naam: s.naam, soort: 'scene', bereikbaar: true })) },
  ];
  const al = new Set<string>();
  const mijn = groepen.flatMap((g) => g.items).filter((i) => i.ids.some((id) => BEGIN.includes(id)));
  if (mijn.length) groepen.unshift({ naam: 'Mijn kamer', eigen: true, items: mijn });
  const standaard = (g: { eigen: boolean }, i: { naam: string; soort: string }) =>
    mijn.length ? g === groepen[0] : i.soort !== 'scene' && (g.eigen || isEigen(i.naam));
  return groepen
    .map((g) => ({
      naam: g.naam,
      items: g.items
        .filter((i) => !al.has(i.id) && al.add(i.id))
        .map(({ bereikbaar, ...i }) => ({ ...i, bereikbaar, aan: gekozen ? i.ids.some((id) => gekozen.includes(id)) : standaard(g, i) }))
        // Wat onbereikbaar is en toch uit staat, maakt de lijst alleen maar lang.
        .filter((i) => i.bereikbaar || i.aan)
        .map(({ bereikbaar: _, ...i }) => i),
    }))
    .filter((g) => g.items.length)
    .sort((x, y) => Number(y.naam === 'Mijn kamer') - Number(x.naam === 'Mijn kamer') || Number(isEigen(y.naam)) - Number(isEigen(x.naam)));
}

export const magLijst = (groepen: MagGroep[]) => groepen.flatMap((g) => g.items.filter((i) => i.aan).flatMap((i) => i.ids));
