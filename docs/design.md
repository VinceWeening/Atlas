# Atlas · Glas

Atlas als home-app en persoonlijke assistent, in de geest van Apple Woning en Google Home, maar met een eigen
handtekening: de achtergrond is de lucht van nu boven Heiloo. Gekozen door Vince op 2 december 2026 (stijl A · Glas),
na een grill-me-interview over indeling, assistent en blinde vlekken.

## Indeling

- Vier tabbladen: **Vandaag · Huis · Camera’s · Media**. Op een breed scherm een glazen tabbalk bovenin, op de telefoon
  zwevend onderin. Instellingen (en later andere accounts) achter de profielknop rechtsboven.
- **Vandaag**: begroeting met je naam, een briefing in gewone taal (weer en regen, agenda, vertrek, mail, energie,
  belangrijke data, afval; elk onderwerp aan of uit), een Energie-kaart uit Garmin en je eigen tegels per profiel (+ Tegels en Bewerk).
  Die tegels staan altijd op dezelfde plek; Atlas voegt er niets aan toe. De oude vastgezette tegels werden
  eenmalig de indeling van het profiel.
- **Huis**: alles per ruimte. Hoeveel lampen er aan zijn met **Alle lampen uit** (en Ongedaan maken), een rij scènes en per ruimte de
  lampen, tv’s en speakers. Instelknoppen van camera’s en speakers staan alleen bij **Alle apparaten**.
- **Camera’s**: live en terugkijken, één groot beeld of alle camera’s tegelijk, met Vandaag gezien.
- **Media**: de afstandsbediening, wat er speelt en de blokken voor Jellyfin, Seerr en downloads.
- Geen woningmodel, geen statusregel, geen "koppel eerst"-blokken op Vandaag: wat niet gekoppeld is, wordt stil
  overgeslagen.

## Tegels

Tik = aan of uit (of een scène starten). Vegen over een dimbare lamp = helderheid, zichtbaar als warme vulling.
Lang drukken of rechtsklikken = details: aan/uit, helderheid en kleur, vastzetten op Vandaag en een eigen naam.
Met het toetsenbord dimt pijl links/rechts in stappen van 10%. Aan is een lichte tegel; het icoon kleurt naar soort:
amber voor licht, blauw voor tv’s, paars voor scènes, groen voor schakelaars.

## Materialen en kleur

- Glas (backdrop blur met verzadiging) alleen op de navigatielaag: tabbalk, profielknop en Vraag Atlas. Kaarten,
  tegels en vensters gebruiken een dunner matglas. Zo volgt Atlas de tweelagenregel van Liquid Glass.
- Licht en donker volgen de instelling van pc of telefoon; donker kreeg de meeste aandacht. De lucht wordt in donker
  gedimd en in licht opgehelderd, zodat tekst op elk uur van de dag leesbaar blijft.
- Systeemletter (SF Pro op iPhone, Segoe UI Variable op Windows). Warm amber betekent altijd: hier brandt licht.
- Minder beweging, minder transparantie en meer contrast hebben elk een eigen antwoord.

## Assistent

De briefing is de assistent zonder AI: vaste zinnen uit echte gegevens (`web/src/briefing.ts`, met tests). De balk
**Vraag Atlas** verschijnt pas als er een AI is ingesteld (lokale Ollama of Claude via internet); Ctrl+K werkt altijd.

## Toegepaste skills

Apple-design (HIG: tab bars, Liquid Glass, dark mode, toegankelijkheid) voor de tweelagenregel, de tabbalk en de
contrast- en aanraakmaten. UI/UX Pro Max voor de stijlkeuze voor een smart-home-app (glas en donker), de systeemletter
en de controlelijst; de groene accentkleur en de landingspagina-opbouw uit de zoekopdracht passen niet bij Atlas en
zijn niet overgenomen.

## Verificatie

Productiebuild en alle tests (briefing, kamertemperatuur, profiel en de bestaande). Browsercontrole met het
voorbeeldhuis op 1024 en 375 pixels, licht en donker: tabbladen, tegels kiezen, schakelen, Alle lampen uit met
Ongedaan maken, bewerken, details, instellingen en profielnaam. Een alleen-lezen proef met de echte gegevens liet
Vandaag en Huis zien zonder iets te bedienen.
