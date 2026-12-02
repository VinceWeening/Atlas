// De briefing bovenaan Vandaag: een paar korte zinnen in gewone taal, gemaakt uit wat Atlas al weet. Zonder AI, met
// vaste zinnen, zodat het altijd klopt. Elk onderwerp kan uit in de instellingen. Wat ontbreekt (Google niet
// gekoppeld, geen Garmin) wordt stil overgeslagen, zodat er nooit een "koppel eerst"-melding tussen staat.

/** Een stukje van een zin. Een nadruk wordt vet getoond: tijden, namen en getallen die ertoe doen. */
export type Deel = string | { nadruk: string };
export type Zin = Deel[];

export type BriefingInvoer = {
  nu: Date;
  /** Welke onderwerpen aan staan. */
  aan: { weer: boolean; agenda: boolean; mail: boolean; garmin: boolean; belangrijk: boolean; afval: boolean; vertrek: boolean };
  weer: { omschrijving: string; temperatuur: number | null } | null;
  /** Buienradar voor de komende twee uur, zoals de server die geeft. */
  regen: { tekst: string; nu: boolean; komt: boolean } | null;
  /** Null als Google niet gekoppeld of niet bereikbaar is. Tijden als 14:00, of 'Hele dag'. */
  agenda: { vandaag: { tijd: string; titel: string }[]; morgen: string } | null;
  /** Aantal belangrijke mails; null als Google niet gekoppeld of niet bereikbaar is. */
  mail: number | null;
  /** Wanneer je weg moet voor de volgende afspraak met een plek. */
  vertrek: { om: string; plek: string | null; titel: string } | null;
  bodyBattery: number | null;
  /** Deadlines, met het aantal dagen tot de datum (0 is vandaag). */
  belangrijk: { titel: string; dagen: number }[];
  /** Ophaaldagen van de afvalkalender, met het aantal dagen tot de datum. */
  afval: { naam: string; dagen: number }[];
};

/** Hooguit zoveel zinnen, zodat de briefing in één oogopslag te lezen blijft. */
export const MAX_ZINNEN = 4;

const ZONE = 'Europe/Amsterdam';
const uurMinuut = (d: Date) =>
  d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: ZONE, hourCycle: 'h23' });
const minuten = (tijd: string) => {
  const [u, m] = tijd.split(':').map(Number);
  return u * 60 + m;
};
const isTijd = (t: string) => /^\d{1,2}:\d{2}$/.test(t);
const lijst = (namen: string[]) => (namen.length < 2 ? namen.join('') : `${namen.slice(0, -1).join(', ')} en ${namen.at(-1)}`);

function weerZin(weer: BriefingInvoer['weer'], regen: BriefingInvoer['regen']): Zin | null {
  const graden = weer?.temperatuur != null ? `${Math.round(weer.temperatuur)}°` : null;
  const lucht = weer?.omschrijving ? weer.omschrijving.toLowerCase() : null;
  const hoe = [graden, lucht].filter(Boolean).join(' en ');
  const tekst = regen?.tekst ?? '';
  let m: RegExpMatchArray | null;
  if ((m = tekst.match(/^Regen, droog vanaf (\d{1,2}:\d{2})/)))
    return ['Het regent nog tot ', { nadruk: m[1] }, `, daarna wordt het droog${graden ? ` bij ${graden}` : ''}.`];
  if ((m = tekst.match(/^Regen tot na (\d{1,2}:\d{2})/)))
    return ['Het regent nog tot na ', { nadruk: m[1] }, graden ? `, bij ${graden}.` : '.'];
  if ((m = tekst.match(/^Regen vanaf (\d{1,2}:\d{2})/)))
    return [hoe ? `Het is ${hoe}; vanaf ` : 'Vanaf ', { nadruk: m[1] }, ' gaat het regenen.'];
  if (/^Droog/.test(tekst)) return [hoe ? `Het blijft voorlopig droog, ${hoe}.` : 'Het blijft voorlopig droog.'];
  return hoe ? [`Het is ${hoe}.`] : null;
}

function agendaZin(agenda: NonNullable<BriefingInvoer['agenda']>, nu: Date): Zin {
  const nuMin = minuten(uurMinuut(nu));
  const komend = agenda.vandaag.filter((a) => isTijd(a.tijd) && minuten(a.tijd) >= nuMin);
  if (komend.length) {
    const [eerste, ...rest] = komend;
    const verder = rest.length ? `, daarna nog ${rest.length === 1 ? 'één afspraak' : `${rest.length} afspraken`}` : '';
    return ['Om ', { nadruk: eerste.tijd }, ' staat ', { nadruk: eerste.titel }, ` in je agenda${verder}.`];
  }
  const heleDag = agenda.vandaag.find((a) => !isTijd(a.tijd));
  if (heleDag && nuMin < 18 * 60) return ['Vandaag staat ', { nadruk: heleDag.titel }, ' in je agenda.'];
  if (agenda.morgen) {
    const [tijd, ...titel] = agenda.morgen.split(' · ');
    const naam = titel.join(' · ') || tijd;
    if (isTijd(tijd)) return ['Morgen om ', { nadruk: tijd }, ' begint ', { nadruk: naam }, '.'];
    return ['Morgen staat ', { nadruk: naam }, ' in je agenda.'];
  }
  return [agenda.vandaag.length ? 'Je agenda is verder leeg tot en met morgen.' : 'Je agenda is leeg tot en met morgen.'];
}

function vertrekZin(v: NonNullable<BriefingInvoer['vertrek']>, nu: Date): Zin | null {
  const over = new Date(v.om).getTime() - nu.getTime();
  // Alleen als het vertrek binnen vier uur is; eerder is het nog niet nuttig.
  if (!(over > -10 * 60_000 && over < 4 * 3_600_000)) return null;
  return ['Vertrek om ', { nadruk: uurMinuut(new Date(v.om)) }, ' naar ', { nadruk: v.plek ?? v.titel }, '.'];
}

function energieZin(niveau: number): Zin {
  const n = Math.round(niveau);
  if (n >= 75) return ['Je Body Battery staat op ', { nadruk: String(n) }, ': je zit vol energie.'];
  if (n >= 50) return ['Je Body Battery staat op ', { nadruk: String(n) }, ', dus je hebt nog genoeg energie over.'];
  if (n >= 25) return ['Je Body Battery staat op ', { nadruk: String(n) }, '; doe het vandaag wat rustiger aan.'];
  return ['Je Body Battery staat op ', { nadruk: String(n) }, '; tijd om op te laden.'];
}

function belangrijkZin(lijstje: BriefingInvoer['belangrijk']): Zin | null {
  const eerst = lijstje.filter((d) => d.dagen >= 0 && d.dagen <= 14).sort((a, b) => a.dagen - b.dagen)[0];
  if (!eerst) return null;
  if (eerst.dagen === 0) return [{ nadruk: eerst.titel }, ' is vandaag.'];
  if (eerst.dagen === 1) return [{ nadruk: eerst.titel }, ' is morgen.'];
  return [{ nadruk: eerst.titel }, ' is over ', { nadruk: String(eerst.dagen) }, ' dagen.'];
}

function afvalZin(ophalen: BriefingInvoer['afval'], nu: Date): Zin | null {
  const vandaag = ophalen.filter((a) => a.dagen === 0).map((a) => a.naam);
  const morgen = ophalen.filter((a) => a.dagen === 1).map((a) => a.naam);
  const avond = minuten(uurMinuut(nu)) >= 17 * 60;
  if (morgen.length && avond) return ['Zet vanavond ', { nadruk: lijst(morgen) }, ' aan de straat; dat wordt morgen opgehaald.'];
  if (vandaag.length && !avond) return ['Vandaag wordt ', { nadruk: lijst(vandaag) }, ' opgehaald.'];
  if (morgen.length) return ['Morgen wordt ', { nadruk: lijst(morgen) }, ' opgehaald.'];
  return null;
}

/** De zinnen van de briefing, in een vaste volgorde: eerst wat je nu nodig hebt, dan de rest. */
export function maakBriefing(i: BriefingInvoer): Zin[] {
  const zinnen: (Zin | null)[] = [
    i.aan.weer ? weerZin(i.weer, i.regen) : null,
    i.aan.agenda && i.agenda ? agendaZin(i.agenda, i.nu) : null,
    i.aan.vertrek && i.vertrek ? vertrekZin(i.vertrek, i.nu) : null,
    i.aan.afval ? afvalZin(i.afval, i.nu) : null,
    i.aan.belangrijk ? belangrijkZin(i.belangrijk) : null,
    i.aan.mail && i.mail ? ['Er ', i.mail === 1 ? 'wacht ' : 'wachten ', { nadruk: String(i.mail) }, i.mail === 1 ? ' belangrijke mail.' : ' belangrijke mails.'] : null,
    i.aan.garmin && i.bodyBattery != null ? energieZin(i.bodyBattery) : null,
  ];
  const gevuld = zinnen.filter((z): z is Zin => !!z).slice(0, MAX_ZINNEN);
  return gevuld.length ? gevuld : [['Alles is rustig. Er is niets dat nu je aandacht vraagt.']];
}

/** De briefing als gewone tekst, bijvoorbeeld voor een schermlezer of een test. */
export const briefingTekst = (zinnen: Zin[]) =>
  zinnen.map((z) => z.map((d) => (typeof d === 'string' ? d : d.nadruk)).join('')).join(' ');
