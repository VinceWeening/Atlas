import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aanvraagVerzoek, kiesTvSessie, seerrTerm, speelVerzoek, uitJellyfin, uitSeerr, voegSamen, zoekterm } from '../server/dist/films.js';

// Nep-id's in de vorm van Jellyfin (32 hex-tekens). Geen echte gegevens.
const DUNE = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6';
const ARCANE = 'b1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d7';
const TV = 'e1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d7';

const bibliotheek = () =>
  uitJellyfin({
    Items: [
      { Id: DUNE, Name: 'Dune', Type: 'Movie', ProductionYear: 2021, ProviderIds: { Tmdb: '438631' }, ImageTags: { Primary: 'x' } },
      { Id: ARCANE, Name: 'Arcane', Type: 'Series' },
    ],
  });

test('zoektermen: 2 tot 120 tekens, spaties netjes, geen stuurtekens', () => {
  assert.equal(zoekterm('  the   batman '), 'the batman');
  assert.equal(zoekterm('a'), null);
  assert.equal(zoekterm('   '), null);
  assert.equal(zoekterm('x'.repeat(120)), 'x'.repeat(120));
  assert.equal(zoekterm('x'.repeat(121)), null);
  assert.equal(zoekterm('dune\u0000'), null);
  assert.equal(zoekterm(['dune']), null);
  assert.equal(zoekterm(undefined), null);
});

test('afspelen en aanvragen accepteren alleen de vaste vorm', () => {
  assert.deepEqual(speelVerzoek({ id: DUNE }), { id: DUNE });
  assert.equal(speelVerzoek({ id: DUNE, extra: true }), null);
  assert.equal(speelVerzoek({ id: 'input keyevent 3' }), null);
  assert.equal(speelVerzoek({ id: 12345 }), null);
  assert.equal(speelVerzoek(DUNE), null);
  assert.equal(speelVerzoek(null), null);

  assert.deepEqual(aanvraagVerzoek({ soort: 'movie', id: 438631 }), { soort: 'movie', id: 438631 });
  assert.deepEqual(aanvraagVerzoek({ soort: 'tv', id: 1 }), { soort: 'tv', id: 1 });
  assert.equal(aanvraagVerzoek({ soort: 'person', id: 1 }), null);
  assert.equal(aanvraagVerzoek({ soort: 'movie', id: '438631' }), null);
  assert.equal(aanvraagVerzoek({ soort: 'movie', id: 0 }), null);
  assert.equal(aanvraagVerzoek({ soort: 'movie', id: 1e9 }), null);
  assert.equal(aanvraagVerzoek({ soort: 'movie', id: 1.5 }), null);
  assert.equal(aanvraagVerzoek({ soort: 'movie', id: 1, seasons: 'all' }), null);
});

test('Seerr krijgt spaties als %20 en geen +', () => {
  assert.equal(seerrTerm('dune part two'), 'dune%20part%20two');
  assert.equal(seerrTerm("it's (here)!"), 'it%27s%20%28here%29%21');
});

test('Jellyfin-resultaten: alleen films en series met een geldig id en een naam', () => {
  const uit = uitJellyfin({
    Items: [
      { Id: DUNE, Name: 'Dune', Type: 'Movie', ProductionYear: 2021, ProviderIds: { Tmdb: '438631' }, ImageTags: { Primary: 'x' } },
      { Id: ARCANE, Name: 'Arcane', Type: 'Series' },
      { Id: 'geen hex-id!', Name: 'Vals', Type: 'Movie' },
      { Id: 'c1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d8', Name: 'Boek', Type: 'Book' },
      { Id: 'd1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d9', Name: '', Type: 'Movie' },
    ],
  });
  assert.deepEqual(uit, [
    { titel: 'Dune', soort: 'film', jaar: '2021', staat: 'beschikbaar', poster: `/api/films/poster/jellyfin/${DUNE}`, jellyfin: DUNE, tmdb: 438631 },
    { titel: 'Arcane', soort: 'serie', jaar: null, staat: 'beschikbaar', poster: null, jellyfin: ARCANE },
  ]);
  assert.deepEqual(uitJellyfin('kapot'), []);
  assert.deepEqual(uitJellyfin({}), []);
});

test('Seerr-resultaten: de status bepaalt de staat, en een slechte poster wordt weggelaten', () => {
  const uit = uitSeerr({
    results: [
      { id: 438631, mediaType: 'movie', title: 'Dune', releaseDate: '2021-09-15', posterPath: '/abcdefghijk.jpg', mediaInfo: { status: 5, jellyfinMediaId: DUNE } },
      { id: 693134, mediaType: 'movie', title: 'Dune: Part Two', releaseDate: '2024-02-27', mediaInfo: { status: 3 } },
      { id: 841, mediaType: 'tv', name: 'Dune: Prophecy', firstAirDate: '2024-11-21' },
      { id: 2, mediaType: 'person', name: 'Iemand' },
      { id: 3, mediaType: 'tv', name: 'In behandeling', mediaInfo: { status: 2 } },
      { id: 4, mediaType: 'movie', title: 'Kapotte poster', posterPath: '/../../x.jpg' },
    ],
  });
  assert.deepEqual(uit[0], {
    titel: 'Dune',
    soort: 'film',
    jaar: '2021',
    staat: 'beschikbaar',
    poster: '/api/films/poster/tmdb/abcdefghijk.jpg',
    jellyfin: DUNE,
    aanvraag: { soort: 'movie', id: 438631 },
  });
  assert.deepEqual(
    uit.map((t) => [t.titel, t.staat]),
    [
      ['Dune', 'beschikbaar'],
      ['Dune: Part Two', 'aangevraagd'],
      ['Dune: Prophecy', 'nieuw'],
      ['In behandeling', 'aangevraagd'],
      ['Kapotte poster', 'nieuw'],
    ],
  );
  assert.equal(uit[2].soort, 'serie');
  assert.equal(uit[2].jaar, '2024');
  assert.equal(uit[4].poster, null);
});

test('samenvoegen: eigen titels eerst, en een titel uit de bibliotheek komt één keer', () => {
  const catalogus = uitSeerr({
    results: [
      { id: 693134, mediaType: 'movie', title: 'Dune: Part Two', releaseDate: '2024-02-27', mediaInfo: { status: 3 } },
      { id: 438631, mediaType: 'movie', title: 'Dune', releaseDate: '2021-09-15', mediaInfo: { status: 5, jellyfinMediaId: DUNE } },
      { id: 999, mediaType: 'movie', title: 'Nieuw', releaseDate: '2026-01-01' },
    ],
  });
  const samen = voegSamen(bibliotheek(), catalogus);
  assert.deepEqual(
    samen.map((t) => t.titel),
    ['Dune', 'Arcane', 'Dune: Part Two', 'Nieuw'],
  );
  assert.equal(samen[0].staat, 'beschikbaar');
  assert.equal(samen[0].jellyfin, DUNE);
  assert.equal(samen[0].poster, `/api/films/poster/jellyfin/${DUNE}`);
  assert.equal('tmdb' in samen[0], false, 'het TMDB-nummer hoort niet in het antwoord');
});

test('samenvoegen: een Seerr-titel die al in de bibliotheek staat wordt herkend via het TMDB-nummer', () => {
  // Seerr kent de titel zonder bibliotheek-id: dan telt het TMDB-nummer. Zo vraag je nooit aan wat je al hebt.
  const catalogus = uitSeerr({ results: [{ id: 438631, mediaType: 'movie', title: 'Dune', mediaInfo: { status: 5 } }] });
  const samen = voegSamen(bibliotheek(), catalogus);
  assert.deepEqual(
    samen.map((t) => [t.titel, t.staat]),
    [
      ['Dune', 'beschikbaar'],
      ['Arcane', 'beschikbaar'],
    ],
  );
});

test('samenvoegen: hoogstens twintig resultaten', () => {
  const veel = uitSeerr({ results: Array.from({ length: 25 }, (_, i) => ({ id: 1000 + i, mediaType: 'movie', title: `Film ${i}` })) });
  assert.equal(voegSamen([], veel).length, 20);
});

test('de tv-sessie: alleen de Jellyfin-app op de tv, en een sessie met afspeelbediening gaat voor', () => {
  assert.equal(kiesTvSessie([{ Id: DUNE, Client: 'Jellyfin Web', SupportsMediaControl: true }]), null);
  assert.equal(kiesTvSessie([]), null);
  assert.equal(kiesTvSessie('kapot'), null);
  assert.deepEqual(
    kiesTvSessie([
      { Id: ARCANE, Client: 'Jellyfin Android TV', DeviceName: 'Philips', SupportsMediaControl: false, LastActivityDate: '2026-12-02T18:00:00Z' },
      { Id: TV, Client: 'Jellyfin Android TV', DeviceName: 'Philips', SupportsMediaControl: true, LastActivityDate: '2026-12-02T17:00:00Z', UserId: DUNE },
    ]),
    { id: TV, naam: 'Philips', gebruiker: DUNE },
  );
  const zonderNaam = kiesTvSessie([{ Id: ARCANE, Client: 'Jellyfin Android TV', SupportsMediaControl: false }]);
  assert.deepEqual(zonderNaam, { id: ARCANE, naam: 'de tv', gebruiker: null });
});
