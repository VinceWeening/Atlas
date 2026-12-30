import { vervangMetFocus } from './dom';
import { volgLaag, volgVenster } from './venstergeschiedenis';
import { meldFout, wisFout } from './melding';
import { gewoneTaal } from './gewonetaal';
import { bewaakMelding, wijsOpMeer } from './vensterhulp';
import {
  LED, STANDAARD_SNELHEID, controleerStand, knop, ledRegel, loopt, maak, tekstOpdracht,
  type Bericht, type LedModel, type LedOpties, type LedStand,
} from './ledpaneel';

type Actie =
  | { actie: 'aan' | 'uit' | 'voetbal' | 'darts' | 'stop' }
  | { actie: 'tekst'; tekst: string; kleur?: string; lopend?: boolean; snelheid?: number }
  | { actie: 'score'; a: number; b: number };

/** Kleuren die goed leesbaar zijn op het paneel. */
const KLEUREN: [string, string][] = [
  ['#ffffff', 'Wit'],
  ['#a8d8ff', 'IJsblauw'],
  ['#ffc98a', 'Warm'],
  ['#ff5a4f', 'Rood'],
  ['#5ee38a', 'Groen'],
  ['#c39bff', 'Paars'],
];

/** Wat er na een gelukte opdracht gebeurd is, in gewone taal. */
function gedaan(a: Actie) {
  // De statusregel toont de tekst al; hier alleen dat het versturen gelukt is.
  if (a.actie === 'tekst') return 'Bericht staat op het paneel';
  return {
    aan: 'Paneel staat aan',
    uit: 'Paneel staat uit',
    score: 'Score bijgewerkt',
    darts: 'Paneel volgt darts',
    voetbal: 'Paneel volgt voetbal',
    stop: 'Live volgen gestopt',
  }[a.actie];
}

export function maakLedvenster(o: LedOpties, model: LedModel, laad: () => Promise<void>) {
  let score = { a: 0, b: 0 };
  let kleur = KLEUREN[0][0];
  let lopend = false,
    snelheid = STANDAARD_SNELHEID;
  let bewerkId: string | null = null;
  let historie: (typeof score)[] = [];
  let pagina: 'tekst' | 'score' | 'live' = 'tekst';
  let scoreBewerkt = false;
  /** Wat je aan het typen bent; blijft staan als het venster opnieuw getekend wordt. */
  let concept = '';
  let sluitOpties: ((focus: boolean) => void) | undefined;

  const venster = maak('dialog', 'gl g-venster instellingen g-details g-led');
  venster.setAttribute('aria-labelledby', 'led-titel');
  const binnen = maak('div', 'gl-in paneel');
  const kop = maak('div', 'kop');
  const titel = maak('h2', 'kamer-naam', 'Ledpaneel');
  titel.id = 'led-titel';
  const sluit = knop('', 'tv-sluit', () => venster.close(), 'Ledpaneel sluiten');
  sluit.innerHTML =
    '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>';
  kop.append(titel, sluit);
  const inhoud = maak('div', 'g-led-inhoud');
  const feedback = maak('p', 'g-led-feedback');
  feedback.setAttribute('role', 'status');
  feedback.dataset.meldplek = '';
  const statusRij = maak('div', 'huis-stand');
  const status = maak('p', 'g-klein g-led-staat');
  status.setAttribute('role', 'status');
  const stroom = knop('', 'g-pil g-mat', () => void doe({ actie: model.stand?.aan ? 'uit' : 'aan' }));
  stroom.dataset.focus = 'led-stroom';
  binnen.append(kop, inhoud, feedback);
  venster.append(binnen);
  bewaakMelding(venster, feedback, () => inhoud.querySelector<HTMLElement>('.g-led-tabs [aria-pressed=true]'));
  wijsOpMeer(inhoud);
  venster.addEventListener('click', (e) => e.target === venster && venster.close());
  venster.addEventListener('close', () => sluitOpties?.(false));
  venster.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !sluitOpties) return;
    e.preventDefault();
    e.stopPropagation();
    sluitOpties(true);
  });
  (document.querySelector('.g-app') ?? document.body).append(venster);

  function meld(tekst: string, fout = false) {
    if (!fout && feedback.querySelector('.g-venster-fout') && venster.open) return;
    feedback.dataset.fout = String(fout);
    feedback.textContent = tekst;
  }

  /** Een melding met één knop, zoals Ongedaan maken. De knop waar je op tikte is weg, dus de focus gaat hierheen. */
  function meldActie(tekst: string, knopTekst: string, actie: () => void) {
    meld('');
    const b = knop(knopTekst, 'g-pil g-mat', actie);
    feedback.replaceChildren(maak('span', undefined, tekst), b);
    b.focus({ preventScroll: true });
  }

  async function verwijder(b: Bericht) {
    const plek = o.berichten().findIndex((x) => x.id === b.id);
    wisFout('led-verwijder:' + b.id);
    meld('Verwijderen…');
    if (!(await o.bewaarBerichten(o.berichten().filter((x) => x.id !== b.id)))) {
      meldFout('Bericht niet verwijderd', 'led-verwijder:' + b.id, () => void verwijder(b), { venster });
      return;
    }
    if (bewerkId === b.id) bewerkId = null;
    teken();
    meldActie('Bericht verwijderd', 'Ongedaan maken', () => void zetTerug(b, plek));
  }
  async function zetTerug(b: Bericht, plek: number) {
    const lijst = o.berichten();
    if (lijst.length >= 20) return meld('Er zijn al 20 berichten. Verwijder er eerst een.', true);
    wisFout('led-herstel:' + b.id);
    meld('Terugzetten…');
    const gelukt = await o.bewaarBerichten([...lijst.slice(0, plek), b, ...lijst.slice(plek)]);
    if (!gelukt) {
      meldFout('Bericht niet teruggezet', 'led-herstel:' + b.id, () => void zetTerug(b, plek), { venster });
      return;
    }
    teken();
    meld('Bericht teruggezet');
    inhoud.querySelector<HTMLElement>(`[data-focus="led-op-${b.id}"]`)?.focus();
  }

  async function doe(actie: Actie) {
    if (model.bezig) return false;
    const huis = !!venster.closest('.g-app[data-scherm="huis"]');
    const onderdeel = { aan: 'Aan/uit', uit: 'Aan/uit', tekst: 'Bericht', score: 'Score', voetbal: 'Voetbal', darts: 'Darts', stop: 'Stoppen' }[actie.actie];
    const sleutel = huis ? 'ledpaneel:' + onderdeel : 'ledpaneel';
    wisFout(sleutel);
    model.bezig = true;
    model.ronde++;
    const actief = document.activeElement;
    const geblokkeerd = [...venster.querySelectorAll<HTMLButtonElement>('.g-led-inhoud button:enabled, [data-focus=led-stroom]:enabled')];
    for (const knop of geblokkeerd) knop.disabled = true;
    meld('Verzenden…');
    try {
      const antwoord = await fetch('/api/ledpaneel', {
        method: 'POST',
        signal:AbortSignal.timeout(30000),
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(actie),
      });
      const data = await antwoord.json().catch(() => ({}));
      if (!antwoord.ok) throw new Error(data.fout ?? `Server gaf ${antwoord.status}`);
      model.stand = controleerStand(data);
      if (model.stand.fout) throw new Error(model.stand.fout);
      meld(gedaan(actie));
      if (actie.actie === 'score') scoreBewerkt = false;
      return true;
    } catch (fout) {
      const stil = 'Het ledpaneel reageert niet. Probeer opnieuw.';
      const tekst = fout instanceof Error && fout.name === 'Error' ? gewoneTaal(fout.message, stil) : stil;
      const opnieuw = () => void doe(actie);
      const reden = /^(Home Assistant reageert niet|Het ledpaneel reageert niet)/i.test(tekst) ? 'Ledpaneel reageert niet' : tekst;
      const melding = /ledpaneel/i.test(reden) ? reden : 'Ledpaneel · ' + reden;
      meldFout(huis && feedback.querySelector('.g-venster-fout') ? onderdeel + ' · ' + melding : melding,
        sleutel, opnieuw, { venster });
      return false;
    } finally {
      model.bezig = false;
      o.opVerandering();
      if (venster.open) {
        for (const knop of geblokkeerd) knop.disabled = false;
        if (document.activeElement === document.body && actief instanceof HTMLElement && venster.contains(actief))
          actief.focus({ preventScroll: true });
        teken();
      }
    }
  }

  /** Een tik op een ledtegel. Geeft een belofte, zodat de tegel zolang 'bezig' kan tonen. */
  async function schakel(id: string) {
    const deel = id.slice(LED.length);
    if (deel === 'tekst') return open();
    if (deel === 'score') return open('score');
    if (deel === 'aan') return void (await doe({ actie: model.stand?.aan ? 'uit' : 'aan' }));
    if (deel === 'voetbal' || deel === 'darts')
      return void (await doe({ actie: model.stand?.modus === deel ? 'stop' : deel }));
    if (deel === 'stop') return void (await doe({ actie: 'stop' }));
    const b = o.berichten().find((x) => `bericht_${x.id}` === deel);
    if (b) await doe(tekstOpdracht(b));
  }

  function open(deel?: 'score' | 'live') {
    meld('');
    if (venster.closest('.g-app[data-scherm="huis"]')) {
      statusRij.replaceChildren(status, feedback);
      inhoud.before(statusRij);
      sluit.before(stroom);
    } else {
      statusRij.remove();
      binnen.append(feedback);
    }
    pagina = deel ?? 'tekst';
    teken();
    if (!venster.open) venster.showModal();
    volgVenster(venster);
    inhoud.scrollTop = 0;
    if (statusRij.isConnected) (stroom.hidden ? sluit : stroom).focus({ preventScroll: true });
    else venster.querySelector<HTMLElement>('.g-led-tabs [aria-pressed=true]')?.focus();
  }

  function teken() {
    sluitOpties?.(false);
    const s = model.stand;
    const studio = !!s?.kan.darts;
    if (pagina === 'score' && !s?.kan.score) pagina = 'tekst';
    const huidigeScore = s?.tekst?.match(/^(\d{1,3})\s*-\s*(\d{1,3})$/);
    if (!scoreBewerkt && huidigeScore) score = { a: Number(huidigeScore[1]), b: Number(huidigeScore[2]) };
    const delen: HTMLElement[] = [];
    // Wat er nu op staat, als een smalle donkere strook zoals het paneel zelf.
    const voorbeeld = maak('div', 'g-led-voorbeeld');
    voorbeeld.dataset.aan = String(s?.aan !== false);
    const regel = maak('span', undefined, s?.aan === false ? '' : (s?.tekst ?? ''));
    voorbeeld.append(regel);
    voorbeeld.setAttribute('role', 'img');

    function preview() {
      const invoer = pagina === 'tekst' && concept.trim() !== '';
      // Staat precies deze tekst al op het paneel, dan is het geen voorbeeld meer.
      const staatEr = invoer && s?.aan !== false && s?.modus === 'tekst' && s.tekst === concept.trim();
      const proef = (invoer && !staatEr) || pagina === 'score';
      const tekst = invoer
        ? concept.trim()
        : pagina === 'score'
          ? score.a + ' - ' + score.b
          : s?.aan === false
            ? ''
            : (s?.tekst ?? '');
      regel.textContent = tekst;
      voorbeeld.setAttribute('aria-label', proef ? `Voorbeeld: ${tekst}` : `Ledpaneel. ${ledRegel(s) || 'Stand onbekend'}`);
      regel.style.color = invoer && studio ? kleur : !proef && s?.modus === 'tekst' ? s?.kleur || 'white' : 'white';
      voorbeeld.dataset.aan = String(proef || s?.aan !== false);
      voorbeeld.dataset.loop = String(
        !!tekst && (invoer ? loopt(tekst, studio && lopend) : !proef && s?.lopend),
      );
      voorbeeld.style.setProperty(
        '--duur',
        (Math.max(4, tekst.length * 0.7) * (130 - (invoer ? snelheid : (s?.snelheid ?? STANDAARD_SNELHEID)))) / 65 + 's',
      );
      const wat = ledRegel(s);
      status.textContent = [
        proef ? 'Voorbeeld' : '',
        (proef && wat.startsWith('Toont ') ? wat.replace(/^Toont /, 'Op het paneel staat nu ')
          : wat === 'Uit' || wat === 'Aan' ? 'Paneel ' + wat.toLowerCase() : wat) || 'Geen paneel',
        s?.bron === 'led-studio' ? 'LED Studio' : '',
      ]
        .filter(Boolean)
        .join(' · ');
    }
    preview();
    const tabs = maak('div', 'g-led-tabs');
    for (const [id, titel] of [
      ['tekst', 'Bericht'],
      ['score', 'Score'],
      ['live', 'Live'],
    ] as const) {
      if (id === 'score' && !s?.kan.score) continue;
      const b = knop(titel, '', () => {
        pagina = id;
        meld('');
        teken();
        inhoud.querySelector<HTMLButtonElement>('.g-led-tabs [aria-pressed=true]')?.focus();
      });
      b.setAttribute('aria-pressed', String(pagina === id));
      tabs.append(b);
    }
    stroom.textContent = s?.aan ? 'Paneel uitzetten' : 'Paneel aanzetten';
    stroom.hidden = !s?.bron;
    delen.push(voorbeeld);
    if (!statusRij.isConnected) {
      const paneelStatus = maak('div', 'g-led-statusrij');
      paneelStatus.append(status, stroom);
      delen.push(paneelStatus);
    }
    delen.push(tabs);
    const letOp = s?.fout ? gewoneTaal(s.fout, 'Het ledpaneel meldt een probleem.') : '';
    if (letOp && !feedback.textContent?.includes(letOp)) delen.push(maak('p', 'g-klein g-led-let-op', letOp));

    // Tekst
    const vorm = maak('form', 'g-led-vorm');
    const labelRij = maak('div', 'g-led-label');
    const label = maak('label', 'lbl', 'Tekst');
    label.htmlFor = 'led-tekst';
    const veld = maak('input', 'inst-veld');
    veld.id = 'led-tekst';
    veld.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      sluit.focus({ preventScroll: true });
    });
    veld.maxLength = 80;
    veld.placeholder = 'Bijvoorbeeld: Eten is klaar';
    veld.autocomplete = 'off';
    veld.value = concept;
    const teller = maak('span', 'g-klein g-led-teller', `${concept.length}/80`);
    veld.addEventListener('input', () => {
      concept = veld.value;
      meld('');
      preview();
      teller.textContent = `${veld.value.length}/80`;
    });
    const kleuren = maak('div', 'g-led-kleuren');
    kleuren.setAttribute('role', 'radiogroup');
    kleuren.setAttribute('aria-label', 'Kleur');
    const kleurKnoppen: HTMLButtonElement[] = [];
    for (const [waarde, naam] of KLEUREN) {
      const k = knop(
        '',
        'g-led-kleur',
        () => {
          kleur = waarde;
          preview();
          for (const ander of kleurKnoppen) {
            ander.setAttribute('aria-checked', String(ander === k));
            ander.tabIndex = ander === k ? 0 : -1;
          }
        },
        naam,
      );
      k.setAttribute('role', 'radio');
      k.setAttribute('aria-checked', String(waarde === kleur));
      k.tabIndex = waarde === kleur ? 0 : -1;
      k.style.setProperty('--kleur', waarde);
      kleurKnoppen.push(k);
      kleuren.append(k);
    }
    kleuren.addEventListener('keydown', (event) => {
      const vooruit = event.key === 'ArrowRight' || event.key === 'ArrowDown';
      if (!vooruit && event.key !== 'ArrowLeft' && event.key !== 'ArrowUp') return;
      const index = kleurKnoppen.indexOf(document.activeElement as HTMLButtonElement);
      if (index < 0) return;
      event.preventDefault();
      const volgende = kleurKnoppen[(index + kleurKnoppen.length + (vooruit ? 1 : -1)) % kleurKnoppen.length];
      volgende.click();
      volgende.focus();
    });
    const loopRij = maak('div', 'g-led-loop');
    const loop = knop('', 'huis-led-schakelaar', () => {
      lopend = !lopend;
      loop.setAttribute('aria-checked', String(lopend));
      toonLoop();
      preview();
    }, 'Tekst laten lopen');
    const loopSpoor = maak('span', 'huis-spoor');
    loopSpoor.setAttribute('aria-hidden', 'true');
    loop.append(loopSpoor);
    loop.setAttribute('role', 'switch');
    loop.setAttribute('aria-checked', String(lopend));
    const automatischUitleg = maak('small', 'g-klein', 'Lange tekst loopt vanzelf');
    automatischUitleg.id = 'led-loop-uitleg';
    const loopTekst = maak('span', '');
    loopTekst.append('Tekst laten lopen', automatischUitleg);
    loopRij.append(loopTekst, loop);
    let tempoInvoer: HTMLInputElement | undefined;
    const toonLoop = () => {
      const automatisch = loopt(veld.value, false);
      // Snelheid doet alleen iets zolang de tekst loopt.
      if (tempoInvoer) tempoInvoer.disabled = !(automatisch || lopend);
      loop.disabled = automatisch;
      loop.setAttribute('aria-checked', String(automatisch || lopend));
      automatischUitleg.hidden = !automatisch;
      if (automatisch) loop.setAttribute('aria-describedby', automatischUitleg.id);
      else loop.removeAttribute('aria-describedby');
    };
    veld.addEventListener('input', toonLoop);
    toonLoop();
    const knoppen = maak('div', 'g-knoppen');
    const zet = maak('button', 'g-pil g-sterk-knop', 'Op paneel zetten');
    zet.type = 'submit';
    zet.dataset.focus = 'led-verzend';
    const foutTekst = maak('small', 'hb-veldfout');
    foutTekst.id = 'led-tekst-fout';
    foutTekst.setAttribute('role', 'alert');
    const leeg = () => {
      foutTekst.textContent = 'Typ eerst een bericht';
      veld.setAttribute('aria-invalid', 'true');
      veld.setAttribute('aria-describedby', foutTekst.id);
      veld.focus();
    };
    veld.addEventListener('input', () => {
      if (!veld.value.trim()) return;
      foutTekst.textContent = '';
      veld.removeAttribute('aria-invalid');
      veld.removeAttribute('aria-describedby');
    });
    const bewaar = knop(bewerkId ? 'Wijziging opslaan' : 'Opslaan als bericht', 'g-pil g-mat', async () => {
      const tekst = veld.value.trim();
      if (!tekst) return leeg();
      const lijst = o.berichten();
      const zelfde = (b: Bericht) => {
        const oud = tekstOpdracht(b), nu = tekstOpdracht({ tekst, kleur, lopend, snelheid });
        return oud.tekst === nu.tekst && oud.kleur === nu.kleur && oud.lopend === nu.lopend &&
          (!nu.lopend || oud.snelheid === nu.snelheid);
      };
      if (!bewerkId && lijst.some(zelfde))
        return meld('Dit bericht staat al in je lijst');
      if (!bewerkId && lijst.length >= 20) return meld('Hooguit 20 berichten', true);
      const nieuw = { id: bewerkId ?? Math.random().toString(36).slice(2, 10), tekst, kleur, lopend, snelheid };
      if (bewerkId && !lijst.some((b) => b.id === bewerkId)) {
        meld('Bericht is verwijderd', true);
        return;
      }
      wisFout('led-opslaan');
      meld('Opslaan…');
      if (
        !(await o.bewaarBerichten(bewerkId ? lijst.map((b) => (b.id === bewerkId ? nieuw : b)) : [...lijst, nieuw]))
      ) {
        meldFout('Bericht niet opgeslagen', 'led-opslaan', () => bewaar.click(), { venster });
        return;
      }
      // Een nieuw bericht blijft in het veld staan, zodat je het meteen ook op het paneel kunt zetten.
      if (bewerkId) concept = '';
      bewerkId = null;
      meld('Bericht opgeslagen');
      teken();
    });
    bewaar.dataset.focus = 'led-bewaar';
    knoppen.append(zet, bewaar);
    labelRij.append(label, teller);
    vorm.append(labelRij, veld, foutTekst);
    if (studio) {
      const tempo = maak('input');
      tempo.type = 'range';
      tempo.min = '1';
      tempo.max = '100';
      tempo.value = String(snelheid);
      // Zelfde schuif als bij de lampen, in de kleur van het ledpaneel.
      const rij = maak('label', 'g-led-tempo schuif');
      const getal = maak('span', 'g-klein', String(snelheid));
      const vul = () => tempo.style.setProperty('--vul', `${((Number(tempo.value) - 1) / 99) * 100}%`);
      vul();
      tempo.oninput = () => {
        vul();
        snelheid = Number(tempo.value);
        getal.textContent = tempo.value;
        preview();
      };
      rij.append('Snelheid', tempo, getal);
      vorm.append(kleuren, loopRij, rij);
      tempoInvoer = tempo;
      toonLoop();
    } else vorm.append(maak('p', 'g-klein', 'Je stuurt platte tekst. Voor kleur en snelheid is LED Studio nodig.'));
    if (bewerkId)
      knoppen.append(
        knop('Annuleren', 'g-pil g-mat', () => {
          bewerkId = null;
          concept = '';
          teken();
        }),
      );
    vorm.append(knoppen);
    vorm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const tekst = veld.value.trim();
      if (!tekst) return leeg();
      // De tekst blijft staan: daarna kun je hem nog opslaan als bericht of iets bijschaven.
      await doe(tekstOpdracht({ tekst, kleur, lopend, snelheid }));
    });
    if (pagina === 'tekst') delen.push(vorm);

    // Score
    if (s?.kan.score && pagina === 'score') {
      const blok = maak('section', 'g-led-score');
      blok.setAttribute('aria-label', 'Scorebord');
      blok.append(maak('h3', 'lbl', 'Score'));
      const rij = maak('div', 'g-led-score-rij');
      const kant = (zijde: 'a' | 'b', naam: string) => {
        const vak = maak('div', 'g-led-teller-vak');
        const getal = maak('span', 'g-led-getal', String(score[zijde]));
        getal.setAttribute('aria-live', 'polite');
        const stap = (n: number) => () => {
          if (model.bezig) return;
          const nieuw = Math.max(0, Math.min(999, score[zijde] + n));
          if (nieuw === score[zijde]) return;
          historie = [...historie.slice(-49), { ...score }];
          scoreBewerkt = true;
          meld('');
          score[zijde] = nieuw;
          getal.textContent = String(nieuw);
          preview();
          undo.disabled = false;
        };
        vak.append(
          maak('span', 'g-led-score-kant', naam),
          knop('−', 'g-pil g-mat', stap(-1), `${naam} min één`),
          getal,
          knop('+', 'g-pil g-mat', stap(1), `${naam} plus één`),
        );
        return vak;
      };
      const undo = knop('Ongedaan maken', 'g-pil g-mat', () => {
        score = historie.pop() ?? score;
        scoreBewerkt = true;
        meld('');
        teken();
      });
      undo.disabled = !historie.length;
      rij.append(kant('a', 'Links'), maak('span', 'g-led-streep', '–'), kant('b', 'Rechts'));
      const acties = maak('div', 'g-knoppen g-led-score-acties');
      acties.append(
        knop('Op paneel zetten', 'g-pil g-sterk-knop', () => void doe({ actie: 'score', a: score.a, b: score.b })),
        undo,
        knop('Wissel kanten', 'g-pil g-mat', () => {
          historie = [...historie.slice(-49), { ...score }];
          scoreBewerkt = true;
          score = { a: score.b, b: score.a };
          meld('');
          teken();
        }),
        knop('Op nul', 'g-pil g-mat', () => {
          historie = [...historie.slice(-49), { ...score }];
          scoreBewerkt = true;
          score = { a: 0, b: 0 };
          meld('');
          teken();
        }),
      );
      blok.append(rij, acties);
      delen.push(blok);
    }

    // Eigen berichten
    const berichten = o.berichten();
    if (berichten.length && pagina === 'tekst') {
      const blok = maak('section', 'g-led-berichten');
      blok.append(maak('h3', 'lbl', 'Berichten'));
      for (const b of berichten) {
        const opPaneel = knop(
          '',
          'g-pil g-mat led-stuur',
          () => void doe(tekstOpdracht(b)),
          `${b.tekst} op paneel zetten`,
        );
        opPaneel.dataset.focus = 'led-op-' + b.id;
        const rij = maak('div', 'g-led-bericht');
        const naam = maak('span', 'g-led-bericht-tekst', b.tekst);
        naam.style.setProperty('--kleur', b.kleur);
        opPaneel.append(naam);
        const opties = maak('div', 'led-opties');
        opties.hidden = true;
        const meer = knop('•••', 'g-pil g-mat', () => {
          if (!opties.hidden) return sluitOpties?.(true);
          sluitOpties?.(false);
          opties.hidden = false;
          meer.setAttribute('aria-expanded', 'true');
          const stopVolgen = volgLaag(venster, () => sluitOpties?.(true));
          sluitOpties = (focus) => {
            sluitOpties = undefined;
            opties.hidden = true;
            meer.setAttribute('aria-expanded', 'false');
            if (focus) meer.focus({ preventScroll: true });
            stopVolgen();
          };
          opties.scrollIntoView({ block: 'nearest' });
        }, 'Opties voor ' + b.tekst);
        opties.id = 'led-opties-' + b.id;
        meer.setAttribute('aria-controls', opties.id);
        meer.setAttribute('aria-expanded', 'false');
        rij.append(opPaneel, meer, opties);
        opties.append(
          knop(
            'Bewerken',
            'g-pil g-mat',
            () => {
              bewerkId = b.id;
              concept = b.tekst;
              kleur = b.kleur;
              lopend = b.lopend;
              snelheid = b.snelheid ?? STANDAARD_SNELHEID;
              teken();
              inhoud.querySelector('input')?.focus();
            },
            b.tekst + ' bewerken',
          ),
          knop('Verwijderen', 'g-pil g-mat g-led-weg', () => void verwijder(b), `${b.tekst} verwijderen`),
        );
        blok.append(rij);
      }
      // De uitleg staat onder de berichten: eerst wat je kunt kiezen.
      if (statusRij.isConnected) {
        const voegToe = knop('Snelknop maken op Vandaag', 'g-pil g-mat', o.kiesBericht);
        voegToe.setAttribute('aria-describedby', 'led-vandaag-uitleg');
        const uitleg = maak('p', 'g-klein', 'Zet een bewaard bericht als snelknop op Vandaag. Met die knop stuur je het naar het paneel.');
        uitleg.id = 'led-vandaag-uitleg';
        blok.append(voegToe, uitleg);
      } else blok.append(maak('p', 'g-klein', 'Voeg een bericht toe aan Vandaag via + Tegels.'));
      delen.push(blok);
    }

    if (pagina === 'live') {
      const live = maak('section', 'g-led-live');
      live.append(maak('h3', 'lbl', studio ? 'Live volgen' : 'Live koppelen'));
      if (studio) {
        for (const [id, naam] of [
          ['darts', 'Darts'],
          ['voetbal', 'Voetbal'],
        ] as const) {
          if (!s?.kan[id]) continue;
          const aan = s.modus === id;
          const b = knop(
            naam + (aan ? ' stoppen' : ' volgen'),
            'g-pil g-mat',
            () => void doe({ actie: aan ? 'stop' : id }),
          );
          b.setAttribute('aria-pressed', String(aan));
          live.append(b);
        }
        live.append(
          maak(
            'p',
            'g-klein',
            s?.modus === 'darts'
              ? [s.spel, s.tekst, s.hint].filter(Boolean).join(' · ')
              : 'Darts volgt de gekoppelde partij. Voetbal volgt automatisch de wedstrijd.',
          ),
        );
      } else
        live.append(
          maak(
            'p',
            'g-klein',
            'Darts en voetbal volgen kan zodra LED Studio aan Atlas is gekoppeld.',
          ),
        );
      const link = maak('a', 'g-pil g-mat', 'Open Darts ↗');
      link.href = 'https://darts.poulekings.nl/';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const studioLink = maak('a', 'g-pil g-mat', 'LED Studio ↗');
      studioLink.href = 'https://led.poulekings.nl/';
      studioLink.target = '_blank';
      studioLink.rel = 'noopener noreferrer';
      live.append(
        link,
        studioLink,
        knop('Vernieuwen', 'g-pil g-mat', () => { meld(''); void laad(); }),
      );
      delen.push(live);
    }
    // Stop en aan/uit onderaan, zoals in LED Studio.
    const onder = maak('div', 'g-knoppen g-led-onder');
    if (pagina !== 'live' && (s?.modus === 'voetbal' || s?.modus === 'darts'))
      onder.append(knop('Live koppeling stoppen', 'g-pil g-mat', () => void doe({ actie: 'stop' })));
    if (onder.childElementCount) delen.push(onder);

    const focus = document.activeElement?.id;
    const selectie =
      document.activeElement instanceof HTMLInputElement && focus === 'led-tekst'
        ? ([document.activeElement.selectionStart, document.activeElement.selectionEnd] as const)
        : null;
    const hadFocus = inhoud.contains(document.activeElement);
    vervangMetFocus(inhoud, ...delen);
    if (selectie) veld.setSelectionRange(...selectie);
    if (hadFocus && !inhoud.contains(document.activeElement)) {
      const doel = inhoud.querySelector<HTMLElement>('.g-led-score .g-sterk-knop')
        ?? inhoud.querySelector<HTMLElement>('.g-led-tabs [aria-pressed=true]');
      doel?.focus();
    }
  }

  return { open, schakel, ververs() {
    if (venster.open) { if (!sluitOpties) teken(); }
    else meld('');
  } };
}
