# Atlas ontwerpstudie — 2 december 2026

Vraag: welke rustigere, Apple-achtige indeling past bij de hele Atlas-app?
Status: drie klikbare ontwerpen; geen productie-implementatie of gekozen winnaar.

- A Focus: compacte hoofdnavigatie, planning en huis links, energie en inbox rechts.
- B Bibliotheek: permanente navigatierail op desktop, vaste inhoudshiërarchie.
- C Ruimte: één leesrichting, minder kaders, grotere afstand tussen onderwerpen.

Schermen: Vandaag, Huis, Gezondheid, Media en Instellingen. Bediening is gesimuleerd en wijzigt niets. Garmin wordt één keer alleen-lezen opgehaald om realistische inhoud te tonen; geen gezondheidswaarden opgeslagen. Google-ongekoppeld expliciet, woning schematisch. Datum is een vaste ontwerpdatum.

Draai `npm run prototype` en open http://127.0.0.1:8798/?variant=A. Optioneel ATLAS_SOURCE_URL naar de bestaande Atlas-server; standaard localhost:8790. Wissel met de pijlen onderaan of toetsen links/rechts. A/B/C blijft in de URL. Licht/donker via Instellingen; keuze alleen in geheugen. Preview bindt uitsluitend aan localhost en weigert mutaties.

Apple-design toegepast als ontwerpprincipes voor een web/Tauri-app, geen native Apple-componenten:
- layout.md › Visual hierarchy: “Order content by relative importance.” Gescheiden hoofdbestemmingen en details pas na openen.
- typography.md › Ensuring legibility: systeemlettertype, reguliere/medium gewichten, duidelijke schaal.
- liquid-glass.md: glas op de navigatielaag, vaste inhoudsvlakken.
- accessibility.md › Vision: tekst en labels naast kleur; toetsenbordfocus, aanpasbare indeling.
- tab-bars.md: vier navigatiebestemmingen op telefoon; instellingen apart.

UI/UX Pro Max: smart home control dashboard-zoekopdracht als inspiratie; systeemfont en gedempte blauwe accentkleur gekozen op grond van gebruikersvoorkeur, niet de standaard groene palette automatisch overgenomen.

Verificatie: productiebuild; browser A/B/C; navigatie Huis/Gezondheid/Instellingen; licht/donker; 390px geen horizontale overflow (scrollWidth 375). Ontwerpknoppen niet gekoppeld aan echte huisbediening. Geen volledige toegankelijkheidsaudit. Productie-Atlas is ongewijzigd.

Verhouding tussen tekstkleuren en panelen: donkere muted #a5a9b2 op #1b1d21 en lichte muted #626976 op wit; apart gecontroleerd met WCAG-formule.

Vervolg: gebruiker beoordeelt A/B/C of combinatie; daarna gekozen indeling zorgvuldig in de productiefrontend implementeren.
