# Spoor B: het gesprek met Atlas (Claude)

Dit is de overdracht van Claude (spoor B) aan Codex (spoor A). Spoor A bouwt de gespreksengine op de server
(geheugen, streaming, agenda, Hevy, Seasons, Home Assistant). Spoor B bouwt alles wat je ziet en hoort: spraak,
doorpraten, onderbreken en de gespreksweergave. Doel van deze eerste stap: vijf minuten met Atlas praten, hem
onderbreken, van onderwerp wisselen en terugkomen op eerdere vragen zonder steeds "Hey Atlas" te zeggen.

Gebouwd op `main` na PR #37, #38 en #39. De pakketten van Codex (Samenbouwpakket, Spoor-A-v1/v2, Gesprek-v3) stonden
alleen in ChatGPT en waren voor Claude niet te openen. Daarom is spoor B gebouwd tegen de huidige `/api/opdracht` en
tegen het streamformaat hieronder. Een server die niet streamt werkt ook: dan komt het antwoord in één keer.

## Bestandsgrenzen

Spoor B (Claude) wijzigt alleen:

| Bestand | Wat |
| --- | --- |
| `web/src/gesprek-logica.ts` (nieuw) | Onderbreken, afsluiten, zinnen splitsen, streamregels lezen, ruisfilter. Zonder browser te testen. |
| `web/src/heyatlas.ts` | Doorpraten (verder luisteren zonder wekwoord), onderbreken terwijl Atlas praat, opname tot 20 s. |
| `web/src/opdracht.ts` | Gesprek met alle beurten, streaming lezen, zin voor zin voorlezen, stopknop, afbreken. |
| `web/src/main.ts` | Alleen het koppelen van opdrachtbalk en Hey Atlas (zoek `naAntwoord` en `const hey`). |
| `web/src/instellingen.ts` | Eén schakelaar "Doorpraten" onder Hey Atlas. |
| `web/index.html`, `web/src/styles.css` | Stopknop en opmaak van het gesprek. |
| `tests/gesprek.test.mjs` (nieuw) | 11 tests voor `gesprek-logica.ts`. |

Spoor B raakt `server/` niet aan. Alles op de server is van spoor A.

## Afspraak: het gestreamde antwoord van `/api/opdracht`

De browser stuurt nu:

```json
POST /api/opdracht
accept: application/x-ndjson, application/json
{ "tekst": "en overmorgen?", "gesproken": true, "stroom": true,
  "gesprek": [ { "vraag": "...", "antwoord": "..." } ] }
```

- `gesprek` bevat nu ook vaste opdrachten ("lampen uit" → "De lampen zijn uit."), niet alleen AI-antwoorden. Tot 10
  beurten; de server kapt nu af op 6 en mag dat zelf bepalen.
- `stroom: true` en de `accept`-header betekenen: streamen mag. Wil de server streamen, dan antwoordt hij met
  `content-type: application/x-ndjson`, één JSON-object per regel:

```text
{"soort":"status","tekst":"Agenda bekijken…"}      optioneel, mag vaker; staat in het gesprek tot de eerste tekst komt
{"soort":"stuk","tekst":"Je hebt morgen van negen "}  stukjes van het antwoord, in volgorde
{"soort":"stuk","tekst":"tot vijf stage."}
{"soort":"klaar","antwoord":{ ...het gewone antwoordobject... }}   als laatste
{"soort":"fout","fout":"Home Assistant is niet bereikbaar"}        in plaats van klaar, bij een fout
```

- Het `antwoord` in `klaar` is precies wat `/api/opdracht` nu als JSON teruggeeft (`tekst`, `gedaan`, `ai`, `bron`,
  `bronnen`, `scherm`, `begrepen`). `tekst` is het hele antwoord; de browser vervangt het samengestelde stuk daarmee.
- Vaste opdrachten hoeven niet te streamen: gewoon `application/json` zoals nu.
- Onderbreken = de browser breekt de fetch af (`AbortController`). De server moet dan stoppen met genereren:
  luister naar `request.raw.on('close')` en geef een `AbortSignal` door aan Ollama/Claude. Een actie die nog
  bevestigd moest worden mag dan niet alsnog gebeuren.
- Een `?` aan het eind van het antwoord betekent voor de browser: Atlas stelde een vraag terug, dus langer luisteren
  (11 s in plaats van 7 s). Bevestigingsvragen ("Zal ik die in je sportagenda zetten?") dus echt met een vraagteken.

## Hoe het gesprek nu loopt

1. "Hey Atlas, wat heb ik morgen?" → opname gaat naar Whisper (nu tot 20 s in plaats van 8 s).
2. Het antwoord verschijnt in het gesprek en groeit mee als de server streamt. Atlas leest het zin voor zin voor,
   dus hij begint al te praten na de eerste zin.
3. Terwijl hij praat luistert het kleine spraakmodel op het apparaat alleen naar "stop", "wacht", "wacht even",
   "stil", "laat maar" en "hey Atlas". Hoort hij dat zeker, dan is Atlas meteen stil, wordt de vraag aan de server
   afgebroken, en luistert hij naar wat je wilt zeggen. Een los "Atlas" telt niet, want dat zegt hij zelf ook.
4. Klaar met praten → hij luistert nog 7 s (11 s na een vraag terug) zonder wekwoord. "Maak er half zes van" werkt dus
   direct. De bol en het venster laten "Ik luister nog even…" zien.
5. Zeg je niets, dan stopt hij stil. Zeg je "dankjewel", "dat was het" of "laat maar", dan sluit hij af met "Graag
   gedaan." zonder de server te vragen.
6. Typen werkt hetzelfde: een nieuwe vraag terwijl Atlas nog bezig is, breekt de vorige af. Er is een Stop-knop zolang
   hij nadenkt of praat; het venster sluiten maakt hem ook stil.
7. Na tien minuten stilte begint een nieuw gesprek (zoals al was).

Doorpraten staat per apparaat aan (standaard aan) in tandwiel › Spraak en AI › "Doorpraten", onder "Hey Atlas op dit
apparaat". Uit = het oude gedrag.

Tegen tv-geluid tijdens verder luisteren: een hogere drempel voordat iets als spraak telt, en wat Whisper van ruis
maakt ("Ondertiteld door…", "eh", alleen leestekens) wordt genegeerd (`isEchteZin`).

## Wat Codex moet doen om dit te integreren

1. Merge deze branch vóór of na Gesprek-v3. Botsingen verwacht in `web/src/opdracht.ts` en `web/src/heyatlas.ts` als
   v3 die ook heeft aangepast. Kies dan voor deze versie van de browserkant en zet de v3-onderdelen die echt nieuw zijn
   (bijvoorbeeld een eigen gespreksscherm) erbovenop. De serverkant van v3 blijft leidend.
2. Laat `/api/opdracht` streamen in het formaat hierboven, of zeg welk formaat v3 gebruikt. Dan pas ik
   `regelLezer`/`leesStroom` aan. Eén plek: `leesStroom` in `web/src/opdracht.ts`.
3. Stop met genereren als de verbinding wegvalt (onderbreken).
4. Sta 10 beurten in `gesprek` toe, of hou 6 aan, maar knip niet af op alleen AI-antwoorden.
5. Test: `npm test` (133 tests, 11 nieuw) en de browsercontrole hieronder.

## Getest

- `npm test`: 133 geslaagd, waarvan 11 nieuw in `tests/gesprek.test.mjs`.
- `npm run build` (web en server) zonder fouten.
- In Chromium tegen het voorbeeldhuis: een vaste opdracht komt in het gesprek en gaat mee als context bij de
  volgende vraag; een gestreamd antwoord (nagebootst) wordt goed samengesteld met bron eronder; Stop tijdens een
  trage vraag breekt hem af, markeert hem als onderbroken, en het late antwoord verschijnt niet meer.
- Nog niet getest: echte stem, echte Vosk-onderbreking en verder luisteren met tv-geluid in de kamer. Dat moet op
  Lappie of de telefoon met een microfoon.

## Volgende stappen voor spoor B

- Door Atlas heen praten zonder stopwoord (gewoon beginnen te praten). Kan pas betrouwbaar met echo-onderdrukking
  van Atlas' eigen stem; Windows-spraak loopt niet door de echo-onderdrukking van de browser. Voorstel: voorlezen via
  een `<audio>`-element met TTS van de server (Piper), dan werkt `echoCancellation` wel.
- Luisterbol in de Windows-app ook live laten meegroeien met het gestreamde antwoord.
- Gespreksweergave op de telefoon: groot venster onderin, duim-bereikbare stop- en microfoonknop.
- Gebruikstest met Vince: de vijf-minuten-gesprekken uit het Samenbouwplan, met een stopwatch op reactietijd.
