# Atlas

Persoonlijk levenssysteem van Vince: één rustig overzicht van huis, agenda, mail en weer, later met spraakassistent "Hey Atlas".

Het plan in fases staat in het projectdocument "Atlas – plan in fases", de stijl in `DESIGN.md` bij de projectbestanden.

## Hoe het in elkaar zit

| Deel | Map | Draait op |
| --- | --- | --- |
| Server: haalt gegevens op en serveert het scherm | `server/` | ZimaOS (Docker) |
| Webscherm: Vandaag, Huis, Camera's en Media in de Glas-vormgeving | `web/` | Wordt door de server geserveerd |
| Windows-app: venster, systeemvak, autostart | `desktop/` | Je pc |

De pc-app bewaart geen inloggegevens. Hij opent alleen de pagina van de server. Telefoon en TV kunnen later dezelfde pagina openen via Tailscale.

## Fase 1 installeren

### 1. Server op ZimaOS

1. Na het samenvoegen van de pull request bouwt GitHub automatisch het image `ghcr.io/vinceweening/atlas:latest` (tabblad Actions, "Server-image").
2. Omdat de repository privé is, is het image ook privé. Kies één van de twee:
   - Zet het pakket op openbaar: GitHub › je profiel › Packages › atlas › Package settings › Change visibility. Er zit geen geheime informatie in.
   - Of log op ZimaOS in bij `ghcr.io` met een GitHub-token dat `read:packages` mag.
3. In ZimaOS: App Store › Eigen app installeren (Custom install) › importeer `docker-compose.yml` uit deze repository.
4. Open `http://<naam-van-je-zimaos-in-tailscale>:8790` in je browser. Je ziet Atlas met voorbeeldgegevens.

### 2. Windows-app

1. Download op GitHub bij [Releases](https://github.com/VinceWeening/Atlas/releases/latest) het bestand dat eindigt op `-setup.exe`. Dat hoeft maar één keer.
2. Open het bestand en installeer Atlas.
3. Bij de eerste start vraagt Atlas om het server-adres, bijvoorbeeld `http://zimaos:8790` (de Tailscale-naam van je ZimaOS).

Daarna start Atlas met Windows mee, stil in het systeemvak. Klik op het icoon om het venster te openen. Sluiten verstopt het venster; echt afsluiten gaat via het menu van het icoon. Daar kun je ook het server-adres wijzigen.

Bijwerken gaat vanaf versie 0.3 in de app: tandwiel › Updates › **Zoeken naar update**, of dezelfde regel in het systeemvak-menu. Na elke samengevoegde wijziging in `desktop/` zet GitHub Actions een uitgave klaar. De app haalt daar de nieuwste installer op, vergelijkt het controlegetal (SHA-256) van GitHub, installeert en opent opnieuw. De tests hiervan draai je met `cargo test` in `desktop/src-tauri`.

Het venster heeft geen Windows-rand. De knoppen voor minimaliseren, vergroten en sluiten staan in de kop van Atlas zelf; aan elk leeg stuk van die kop versleep je het venster en met dubbelklikken vergroot je het (`desktop/src-tauri/src/balk.js`). Rechtsklik op het icoon in het systeemvak opent een eigen menu (`desktop/start/menu.html`). Alle iconen maak je opnieuw met `python web/icoon/maak-iconen.py`.

## Home Assistant koppelen

Atlas vraagt zelf aan Home Assistant welke ruimtes, lampen, temperatuursensoren, camera's, scènes en weerbericht er zijn. Je hoeft niets per lamp in te stellen.

1. Open Home Assistant, klik linksonder op je profiel en ga naar **Beveiliging**.
2. Maak onderaan een **langdurige toegangscode** aan, bijvoorbeeld met de naam "Atlas", en kopieer hem.
3. Open in ZimaOS de instellingen van de app Atlas en vul bij de omgevingsvariabelen in:
   - `HA_URL`: het adres van Home Assistant, bijvoorbeeld `http://192.168.1.10:8123` (niet `localhost`, want Atlas draait in zijn eigen container).
   - `HA_TOKEN`: de code uit stap 2.
   - `HA_VOORDEUR` (optioneel): de camera die vooraan moet staan, bijvoorbeeld `camera.voordeur`.
4. Sla op; de app start opnieuw en toont je eigen huis.

Lampen verschijnen in de kamer waaraan ze in Home Assistant zijn toegewezen. De plattegrond koppelt een kamer op naam (bijvoorbeeld "Woonkamer" of "Keuken"); kamers die niet op de plattegrond staan kies je in de keuzelijst van het kamerpaneel. Lampen zonder ruimte staan onder "Overige lampen".

Dimbare lampen krijgen een schuifje voor de helderheid, en lampen die warm en koel wit kunnen een tweede schuifje daarvoor. Bij het grote camerabeeld (scherm Camera's) staan de instellingen van de camera zelf: alles wat Home Assistant bij die camera heeft, zoals IR-licht, dag/nacht-stand, spotlight, sirene en de schakelaars van Frigate (detectie, opnemen). Knoppen die een camera herstarten, resetten of bijwerken laat Atlas bewust weg.

## Vloeiend camerabeeld

Bij **Camera's** staat de knop **Vloeiend beeld** (per apparaat, standaard aan). Atlas kiest zelf de beste bron en zet die onder het beeld:

- **Live · video**: de videostream van go2rtc (onderdeel van Frigate), met de volle beeldsnelheid van de camera en bijna zonder extra belasting. Hiervoor moet de camera in Frigate onder `go2rtc: streams:` staan, met dezelfde naam als de camera. Lukt video niet met H.265, zet de camera dan op H.264.
- **Live**: bewegende JPEG's van Frigate (tot de `detect`-fps, hooguit 8) of van Home Assistant.
- **Momentopname**: losse foto's, als geen van beide lukt of de knop uit staat.

Een stream loopt alleen zolang je ernaar kijkt. Bij **Alle camera's** krijgen de tegels alleen de videostream.

## Ledpaneel

Het ledpaneel is één gewone tegel met alleen de weergave van het paneel. Tik erop in **Huis → Ruimtes** of **Vandaag** voor **Bericht**, **Score** en **Live**. Je ziet een voorbeeld voordat je iets verstuurt. Bewaarde berichten zijn te bewerken en als losse tegel toe te voegen via **Vandaag → + Tegels → Ledpaneel**. Bij Score kun je de kanten omwisselen en wijzigingen herstellen. Pas bij **Op paneel** wordt de stand verzonden.

Via Home Assistant werkt aan/uit met de schakelaar. Met het tekstveld kun je berichten en een score als tekst tonen. Voor de grafische score, kleur, loopsnelheid, darts en voetbal gebruikt Atlas LED Studio.

1. Zet in LED Studio de Atlas-sleutel aan (het installatiescript maakt `/DATA/atlas-apps/secrets/atlas-key`).
2. Hang Atlas aan het netwerk van de Atlas-apps en vul in de compose van Atlas in:

```yaml
    environment:
      LED_URL: "http://led:18746"
      LED_KEY: "<inhoud van /DATA/atlas-apps/secrets/atlas-key>"
    networks: [default, atlas-apps]
networks:
  atlas-apps:
    name: atlas-apps_default
    external: true
```

Is LED Studio even weg, dan gaan aan/uit en tekst vanzelf via Home Assistant. Tandwiel › Koppelingen laat zien welke weg Atlas gebruikt en of de Bluetooth-brug werkt.

## Televisies

In **Huis → Ruimtes** en op **Vandaag** toont één tegel per tv de naam en huidige status. Tik erop voor een apart venster met beschikbare ingangen, volume en afspeelknoppen. Sluit het venster met het kruisje of Escape. Met een Android TV-koppeling komen daar een afstandsbediening en snelkoppelingen bij. Veeg over de richtingstoetsen of gebruik de pijlen. Via **Vandaag → Bewerk** pas je de snelkoppelingen van een vastgezette tv per profiel aan.

**Vuur** opent een haardvideo via de Android TV Remote-koppeling. **Open Haard** vraagt de losse app. **Verder kijken** gebruikt een actieve Jellyfin-speler op de tv. Kies die speler voordat je een titel hervat. Profielen kiezen de tegelindeling en delen de toegang tot de woning.

## Meldingen van Frigate

Atlas kijkt elke vijf seconden of Frigate iets nieuws heeft gezien en stuurt een melding naar je pc, je telefoon of allebei.

1. Atlas zoekt Frigate zelf op poort 5000: als container `frigate`, op de server waar Atlas draait en op de machine van Home Assistant. Vindt Atlas hem niet (het tandwiel zegt het dan), vul dan bij de app Atlas in ZimaOS `FRIGATE_URL` in, bijvoorbeeld `http://192.168.1.10:5000`. Poort 5000 is de interne poort zonder inlog.
2. Open het tandwiel in Atlas. Onder **Meldingen** kies je:
   - **Zwevende melding op de pc**: een glazen Atlas-kaart rechtsonder over je scherm, met het beeld van de gebeurtenis en daarna elke seconde het live beeld van die camera. Hij ligt boven alles (ook boven een film of spel in venstermodus), pakt je muis of toetsenbord niet af, en sluit vanzelf na de pop-upduur. Muis erop houdt hem vast, **Bekijk** opent Camera's in Atlas.
   - **Telefoon**: een melding via de Home Assistant-app. Kies je telefoon in de lijst; daar staat elke telefoon met de Home Assistant-app die aan Home Assistant gekoppeld is.
   - Welke dingen een melding geven (standaard alleen personen), welke camera's meedoen en hoe lang een camera daarna stil blijft.
3. Druk op **Testmelding** om te zien of alles aankomt. De zwevende kaart test je met rechtsklik op het Atlas-icoon in het systeemvak › **Testmelding** (in het tandwiel staat Atlas zelf vooraan, dan toont de pagina de melding).

De zwevende melding werkt vanaf deze versie van de Windows-app; installeer de nieuwe installer uit GitHub Actions eenmalig opnieuw. Hij werkt via het Tailscale-adres en via atlas.poulekings.nl (de app gebruikt dan je Cloudflare-inlog uit het Atlas-venster). Staat het Atlas-venster open en vooraan, dan verschijnt de melding in Atlas zelf. Een spel in exclusief volledig scherm laat geen vensters over zich heen; kies daar randloos venster.

## Blokken voor je server-apps

Atlas zoekt Frigate, Jellyfin, Seerr, Sonarr en Radarr zelf op hun standaardpoort (5000, 8096, 5055, 8989 en 7878). Frigate staat standaard aan, de rest zet je aan in het tandwiel onder **Blokken**. Zonder sleutel ziet Atlas alleen of de app draait en kun je hem openen; met een sleutel komt de inhoud in het blok:

| Blok | Variabele | Waar vind je de sleutel | Wat je dan ziet |
| --- | --- | --- | --- |
| Jellyfin | `JELLYFIN_KEY` | Dashboard › API-sleutels › + | Verder kijken en nieuw toegevoegd |
| Seerr | `SEERR_KEY` | Instellingen › Algemeen › API-sleutel | Wachtende en lopende aanvragen |
| Downloads | `SONARR_KEY`, `RADARR_KEY` | Settings › General › API Key | Wat er nu downloadt, met voortgang |

Vul de sleutels in bij de app Atlas in ZimaOS. Draait een app op een andere poort of machine, vul dan het adres in, bijvoorbeeld `JELLYFIN_URL`, `JELLYSEERR_URL`, `SONARR_URL` of `RADARR_URL`.

## Google Agenda en Gmail koppelen

Atlas leest je agenda's en je belangrijke ongelezen mail, alleen lezen. Daarvoor maak je eenmalig een eigen, gratis koppeling in Google Cloud. Er gaat niets via een externe dienst.

1. Ga naar [console.cloud.google.com](https://console.cloud.google.com), log in met je Google-account en maak een nieuw project, bijvoorbeeld "Atlas".
2. Zoek bovenin naar **Google Calendar API** en klik op **Inschakelen**. Doe hetzelfde voor **Gmail API**.
3. Ga naar **Google Auth Platform** (of "OAuth-toestemmingsscherm") en klik op **Aan de slag**:
   - App-naam: Atlas, ondersteuningsmail: je eigen adres.
   - Doelgroep: **Extern**.
   - Contactgegevens: je eigen adres. Accepteer de voorwaarden en klik op **Maken**.
4. Ga onder Google Auth Platform naar **Doelgroep** en klik op **App publiceren** (status "In productie"). In de teststatus verloopt de koppeling na 7 dagen. Een melding dat de app niet geverifieerd is, mag je negeren: alleen jij gebruikt hem.
5. Ga naar **Clients**, klik op **Client maken**, kies als type **Desktop-app** en noem hem "Atlas". Je krijgt een client-ID en een clientgeheim.
6. Vul die in ZimaOS bij de app Atlas in als `GOOGLE_CLIENT_ID` en `GOOGLE_CLIENT_SECRET` en sla op.
7. Open Atlas, klik op het tandwiel en daarna op **Open Google**:
   - Kies je account. Bij "Google heeft deze app niet geverifieerd" klik je op **Geavanceerd** en **Ga naar Atlas**, en geef je toestemming.
   - Je komt op een pagina die niet laadt (`127.0.0.1`). Dat hoort zo: kopieer het hele adres uit de adresbalk, plak het in Atlas en klik op **Koppelen**.

Daarna kies je in het tandwiel welke agenda's Atlas laat zien. De koppeling staat in het volume `atlas-data`, dus een update van Atlas laat hem staan.

## Atlas op je telefoon

Atlas werkt op de telefoon als een gewone app, met een eigen icoon en zonder adresbalk.

1. Zet Tailscale aan op je telefoon.
2. Open Atlas in Safari (iPhone) of Chrome (Android) via de Tailscale-naam van je server, bijvoorbeeld `http://zimaos:8790`.
3. iPhone: tik op Deel › **Zet op beginscherm**. Android: menu › **App installeren**.

Voor de snelste versie, die ook opent als de verbinding even hapert, heeft de telefoon een `https://`-adres nodig. Dat kan met Tailscale zelf. Zet in de Tailscale-beheerpagina **HTTPS Certificates** aan (DNS › HTTPS) en draai dan eenmalig in de terminal van ZimaOS:

```sh
sudo tailscale serve --bg 8790
```

Atlas staat dan op `https://<naam-van-je-server>.<jouw-tailnet>.ts.net`. Zet dat adres op je beginscherm.

## Ochtend, avond, lucht en stille uren

- **Ochtendstand** (standaard 6:00 tot 10:00): een begroeting met je afspraken en de eerstvolgende deadline bovenaan.
- **Avondstand** (standaard 21:00 tot 1:00): alleen nog de kamer, de camera en de knoppen, met wat er morgen is.
- **Lucht zoals buiten**: de achtergrond is licht, schemerig of donker zoals het nu in Heiloo is, met de zon of de maan (in de juiste fase) op hun plek.
- **Stille uren** (bij Meldingen, standaard uit): geen meldingen op pc of telefoon. Wat de camera's zagen, staat wel in **Vandaag gezien** bij Camera's › Terugkijken.

Alles is aan en uit te zetten in het tandwiel, en de tijden zijn aan te passen.

## Energie en klimaat

De server levert **energie en klimaat** via `/api/energie` (in de Glas-vormgeving staat dit nog niet op een scherm). Atlas zoekt de meters zelf in Home Assistant: een P1-meter (DSMR of HomeWizard) voor stroom en teruglevering, de gasmeter, zonnepanelen (SolarEdge, omvormer) voor opwek, de eerste thermostaat (`climate.*`) en per ruimte de temperatuur en luchtvochtigheid. Het verbruik van vandaag is de meterstand nu min die om middernacht, uit de geschiedenis van Home Assistant. Slimme stekkers telt Atlas bewust niet mee als "het huis". Zonder meters of sensoren verdwijnt het blok vanzelf.

## Opdrachtbalk en spraak

Druk **Ctrl+K** of **/** (of tik op het sterretje rechtsboven) en typ wat Atlas moet doen:

- `woonkamer uit`, `keuken aan`, `alle lampen uit`
- `dim bureau naar 30%`, `bureau feller`
- `filmavond` (een scène), `welterusten` (scène Slapen, of alle lampen uit)
- `hoe warm is het in de keuken`, `welke lampen zijn aan`, `hoeveel stroom gebruiken we`
- `ga naar camera's`

Atlas begrijpt een vaste set zinnen en bedient alleen lampen, schakelaars en scènes; sloten nooit. Met het blok **Spraakbol** aan tik je op de bol onderin en spreek je de opdracht in; het antwoord komt dan ook hardop. Dat gebruikt de spraakherkenning van de browser (Chrome, Edge, Safari op de iPhone). Werkt die niet, dan typ je.

### Spraak en lokale AI op je eigen server

Met een eigen Whisper (spraak naar tekst) en Ollama (lokale AI) werkt spraak ook in de Windows-app, blijft je stem thuis, en kun je Atlas gewone vragen stellen. Beide staan klaar in `docker-compose.ai.yml`, als aparte app naast Atlas:

1. ZimaOS: App Store › Eigen app installeren › `docker-compose.ai.yml` importeren. Dat zijn twee containers, `atlas-ollama` en `atlas-whisper`, met een geheugengrens van 3 GB en 1,5 GB.
2. Zet bij Atlas `WHISPER_URL` op `http://host.docker.internal:8002` en `OLLAMA_URL` op `http://host.docker.internal:11434`, en start Atlas opnieuw.
3. Atlas haalt de modellen de eerste keer zelf op (samen ruim 2 GB). Tandwiel › Koppelingen laat zien of dat nog bezig is.

Kijk bij Tandwiel › Koppelingen › **Ruimte voor spraak en AI** of het past: Atlas meet het vrije geheugen en de schijf van de server en zegt welk model erin past. Past `qwen2.5:3b` niet, zet dan `OLLAMA_MODEL` op `qwen2.5:1.5b`. Na tien minuten zonder vragen geeft Ollama het geheugen weer vrij. Uitzetten kan altijd: stop de app `atlas-ai`, of zet in het tandwiel bij **Spraak en AI** de vragen of het hardop antwoorden uit.

Wat het dan doet:

- **Spreken**: Ctrl+Spatie. Atlas neemt op tot je even stil bent, Whisper maakt er tekst van, en de opdracht wordt uitgevoerd. Elke server die `/v1/audio/transcriptions` kent werkt.
- **Onbekende zinnen**: "maak het donker in de woonkamer" herschrijft het model naar een zin die Atlas kent ("woonkamer uit"), en dat zie je erbij staan.
- **Vragen**: "wat staat er vandaag nog?", "moet ik een jas aan?", "wanneer moet ik weg?", maar ook gewone vragen als "hoe lang kook ik een ei?" of "leg uit hoe een warmtepomp werkt". Het model krijgt een kort overzicht van je agenda, belangrijke mail, het weer, de lampen, energie, afval en wie er thuis is. Gesproken antwoordt het kort; getypt mag het wat langer. Je kunt doorvragen ("en morgen?"): Atlas onthoudt het gesprek tien minuten, of tot je op **Nieuw gesprek** klikt. Onder elk antwoord staat waar het vandaan komt.

Het model bedient zelf nooit iets: alleen de vaste zinnen doen iets in huis, en sloten en camera's nooit.

### Slimmere antwoorden met Claude (optioneel)

Een klein lokaal model weet weinig van de wereld. Voor echte algemene vragen, en actuele dingen als nieuws, sport of openingstijden, kan Atlas Claude gebruiken via internet. Claude zoekt dan zelf op internet en Atlas toont de gevonden sites onder het antwoord.

1. Maak een API-sleutel op [platform.claude.com](https://platform.claude.com) (Settings › API keys) en zet er wat tegoed op.
2. Vul bij de app Atlas in ZimaOS `ANTHROPIC_API_KEY` in en start Atlas opnieuw. Tandwiel › Koppelingen laat zien of Claude bereikbaar is.

Kosten: standaard `claude-opus-5-5`, ongeveer een cent per vraag, en een paar cent als Claude iets op internet opzoekt. Wil je het zuiniger, zet `ANTHROPIC_MODEL` op `claude-haiku-5-5` (een fractie daarvan, iets minder slim). Let op: bij een vraag gaat het overzicht van agenda, mailonderwerpen en huis mee naar Anthropic. Wil je dat niet, zet dan in het tandwiel bij **Spraak en AI** de schakelaar **Claude via internet** uit; met Ollama erbij antwoordt dan de lokale AI. Bij **Over mij** in hetzelfde stuk schrijf je een paar regels over jezelf (werk, sport, wat je eet), zodat de antwoorden beter bij je passen. Dat blijft op de server en komt niet in de code.

## Glas-vormgeving

Atlas heeft vier tabbladen: **Vandaag** (begroeting, briefing, energie en je eigen tegels per profiel, te kiezen met + Tegels en te schikken met Bewerk), **Huis** (alles per ruimte met scènes en Alle lampen uit, plus Apparaten en Regels), **Camera's** en **Media**. Tegels: tik is aan/uit, vegen over een lamp dimt, lang drukken of rechtsklikken opent de details. Je naam voor de begroeting vul je in bij de profielknop › Weergave › Profiel; die staat alleen op je eigen server. Ontwerpkeuzes staan in `docs/design.md`. Het woningmodel uit de cockpitversie is vervallen.

## Controleren wat werkt

Tandwiel › Koppelingen › **Wat Atlas vindt** laat per onderdeel zien of het werkt: Home Assistant (met het aantal ruimtes en lampen), personen, energiemeters, afval, Frigate, meldingen, Google, Whisper, Buienradar, Ollama en of er genoeg geheugen en schijf is voor spraak en AI. Een warme stip is iets om naar te kijken, grijs staat uit.

## Thuis en weg, vertrekhulp en afval

- **Thuis en weg** (tandwiel › Meldingen, staat uit): Atlas volgt de personen in Home Assistant. Gaat de laatste weg terwijl er lampen branden, dan krijg je op je telefoon één melding met de knop *Alles uit*. Atlas hoort die knop via de websocket van Home Assistant. Met *Camera's alleen als je weg bent* blijft je telefoon stil als er iemand thuis is (de pc meldt altijd).
- **Vertrekhulp**: voor je volgende afspraak met een locatie rekent Atlas terug met de reistijd uit tandwiel › Agenda en mail (een vaste tijd, of per plek zoals `Xafax = 25`). De regen komt van Buienradar voor Heiloo (andere plek: `ATLAS_LAT` en `ATLAS_LON`).
- **Afvalkalender**: installeer in Home Assistant de integratie *Afvalwijzer* (kies HVC voor Heiloo) of *Waste Collection Schedule*. Atlas vindt de sensoren zelf en zet de ophaaldagen van vandaag tot overmorgen bij Belangrijk; 's avonds staat erbij wat er morgen aan de straat moet.

## Het tandwiel

Het tandwiel heeft de onderdelen Algemeen, Onderdelen, Agenda en mail, Meldingen, Spraak en AI, Koppelingen en Updates. Bij Algemeen staat **Donker in de avond**: standaard is Atlas van 22:00 tot 07:00 donker, per apparaat in te stellen.

- **Blokken**: zet elk blok aan of uit, ook het huis. Staat het huis uit, dan gaat het naar de achtergrond; met de knop "Huis" bovenin haal je het weer naar voren.
- **Startscherm**: kies per apparaat Vandaag, Huis, Camera's of Media. Standaard is dat Vandaag; een oude keuze voor Thuis of Overzicht opent ook op Vandaag.
- **Belangrijke data**: deadlines (alleen een datum) en periodes (van en t/m, met voortgangsbalk). Ze staan in het blok Belangrijk.

Alles wordt op de server bewaard in het volume `atlas-data`, dus pc en telefoon laten hetzelfde zien.

## Zelf ontwikkelen

### Rust en meldingen

Onder **profielknop → Weergave** kies je per onderwerp waar de briefing over gaat (weer, agenda, vertrek, mail, energie, belangrijke data, afval) en of animaties aan staan. Wat niet gekoppeld is, slaat de briefing stil over. Bestaande blokkeuzes blijven behouden.

De knop **Meldingen** in de bovenbalk opent direct de meldingsinstellingen. Pop-ups in de pagina, Windows-meldingen en telefoonmeldingen hebben eigen schakelaars. Pauzeer meldingen voor één of acht uur, hervat ze, stel stille uren in en kies een pop-upduur van 4, 8 of 12 seconden. Per ophaalronde verschijnt maximaal één pop-up; bij meerdere gebeurtenissen zie je het aantal. Camera's, personen, zones en gezichtsfilters staan onder een uitklapbaar onderdeel. Stille en gepauzeerde cameragebeurtenissen blijven in Vandaag gezien beschikbaar. Een expliciete testmelding omzeilt de stilte, maar respecteert uitgeschakelde kanalen.

De melding **Lampen nog aan / Alles uit?** volgt eveneens de telefoonschakelaar, stille uren en tijdelijke pauze. De instelling **Camera's alleen als je weg bent** geldt zoals voorheen alleen voor de telefoon.

`npm test` controleert migratie van bestaande instellingen, invoervalidatie, kanalen, stille uren over middernacht, het aflopen van pauzes en de echte vertrekherinneringsroute. Deze tests gebruiken tijdelijke gegevens en sturen geen echte meldingen.

```bash
npm install
npm run build && npm start      # server + scherm op http://localhost:8790
npm run dev                     # alleen het scherm, met live herladen (server apart starten)
```

De Windows-app bouw je op Windows met `cd desktop && npm install && npm run build` (Rust en Node nodig).

## Glas: home-app en assistent

Op de pc staat een glazen tabbalk bovenaan; op de telefoon zweeft die onderin. Licht en donker volgen je pc of telefoon. Minder beweging, minder transparantie en meer contrast worden gerespecteerd.

De ontwerpkeuzes staan in [het ontwerpdocument](docs/design.md).

Camera’s hebben een groot geselecteerd beeld en een camerakeuze. Het hele bronbeeld blijft zichtbaar. **Momentopname** en de tijd van de laatste succesvolle opname maken duidelijk hoe actueel het beeld is. Een mislukte verversing behoudt het vorige beeld van dezelfde camera; wisselen naar een andere camera wist het oude beeld direct.

De verbindingsknop opent Koppelingen. Een storing toont dat gegevens tijdelijk verouderd kunnen zijn. Bij een echt aangesloten huis toont een ongekoppelde Google-agenda een koppelactie; voorbeeldafspraken en voorbeeldmail worden dan ook niet aan de vertrekhulp of de AI gegeven. Een installatie zonder koppelingen blijft een herkenbare demo.

`npm test` bevat ook integratietests voor echte/demo/onbekende gegevens en tests voor toetsenbordfocus bij verversen, zonder echte diensten of apparaten te bedienen.


### Garmin: Sport & herstel

Koppel Garmin Connect in Home Assistant (community-integratie van cyberjunky). Atlas leest alleen stappen, stappendoel, Body Battery, rusthartslag, gemiddelde stress, slaapscore, slaapduur en laatste synchronisatie via de bestaande HA-koppeling. Er is geen afzonderlijk Garmin-wachtwoord in Atlas nodig. De standaard entiteitsnamen `sensor.garmin_connect_*` worden gebruikt; aangepaste namen of meerdere Garmin-accounts worden nog niet ondersteund.

De kaart staat onder Mijn dag → Huis en kan via het tandwiel afzonderlijk uit. Synchroniseer het horloge met Garmin Connect; Home Assistant haalt standaard elke vijf minuten op, Atlas controleert elke minuut. Dit zijn geen live hartslagmetingen. Na zes uur zonder horlogesynchronisatie verschijnt een verouderingsmelding. Ontbrekende metingen en een slaapduur van nul tonen 'Nog geen gegevens'. Er worden geen gezondheidsgegevens aan de AI-context toegevoegd.
