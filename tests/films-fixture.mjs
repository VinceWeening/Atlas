// Testhulp voor films-route.test.mjs. Start de echte Atlas-server met nep-antwoorden van Jellyfin en Seerr. Klopt een
// verzoek niet (adres, sleutel, vorm of methode), dan mislukt de test, zodat dat meteen opvalt. Geen echte gegevens.
import assert from 'node:assert/strict';

const scenario = JSON.parse(process.env.FILMS_SCENARIO);
const DUNE = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6';
const TV = 'e1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d7';

globalThis.fetch = async (url, init = {}) => {
  const adres = new URL(String(url));
  const methode = init.method ?? 'GET';
  const kop = init.headers ?? {};
  const pad = adres.pathname;
  const q = adres.searchParams;

  if (adres.origin === 'http://jellyfin.test') {
    // Jellyfin 12 accepteert alleen de Authorization-kop; X-Emby-Token geeft daar een 401.
    assert.equal(kop.authorization, 'MediaBrowser Token="test-only-jellyfin"', 'de Jellyfin-sleutel komt niet in de Authorization-kop');
    assert.equal(kop['x-emby-token'], undefined, 'de oude X-Emby-Token-kop hoort er niet meer bij');
    if (pad === '/Sessions') return Response.json(scenario.sessies);
    if (pad === '/UserItems/Resume') {
      assert.equal(q.get('mediaTypes'),'Video');
      assert.ok(scenario.sessies.some(s=>s.UserId===q.get('userId')));
      return Response.json({Items:[{Id:DUNE,Name:'Dune',Type:'Movie',UserData:{PlayedPercentage:38}}]});
    }
    if (pad === '/Items' && q.get('searchTerm')) {
      assert.equal(q.get('includeItemTypes'), 'Movie,Series');
      return Response.json({
        Items: [{ Id: DUNE, Name: 'Dune', Type: 'Movie', ProductionYear: 2021, ProviderIds: { Tmdb: '438631' }, ImageTags: { Primary: 'x' } }],
      });
    }
    if (pad === '/Items' && q.get('ids') === DUNE) return Response.json({ Items: [{ Id: DUNE, Name: 'Dune', Type: 'Movie', UserData: scenario.hervat ? { PlaybackPositionTicks: 47000000 } : {} }] });
    if (pad === `/Sessions/${TV}/Playing` && methode === 'POST') {
      assert.equal(q.get('playCommand'), 'PlayNow');
      assert.equal(q.get('itemIds'), DUNE);
      if(scenario.hervat)assert.equal(q.get('startPositionTicks'),'47000000');
      return new Response(null, { status: 204 });
    }
    throw new Error(`Onverwacht Jellyfin-verzoek: ${methode} ${pad}`);
  }

  if (adres.origin === 'http://seerr.test') {
    assert.equal(kop['x-api-key'], 'test-only-seerr', 'de Seerr-sleutel komt niet aan');
    if (pad === '/api/v1/search') {
      assert.equal(q.get('query'), 'dune');
      return Response.json({
        results: [
          { id: 438631, mediaType: 'movie', title: 'Dune', releaseDate: '2021-09-15', mediaInfo: { status: 5, jellyfinMediaId: DUNE } },
          { id: 693134, mediaType: 'movie', title: 'Dune: Part Two', releaseDate: '2024-02-27', mediaInfo: { status: 3 } },
          { id: 841, mediaType: 'tv', name: 'Dune: Prophecy', firstAirDate: '2024-11-21' },
        ],
      });
    }
    if (pad === '/api/v1/request' && methode === 'POST') {
      const lichaam = JSON.parse(init.body);
      if (lichaam.mediaType === 'movie') {
        assert.deepEqual(lichaam, { mediaType: 'movie', mediaId: 693134 });
        return Response.json({ id: 7 }, { status: 201 });
      }
      assert.deepEqual(lichaam, { mediaType: 'tv', mediaId: 841, seasons: 'all' });
      return Response.json({ message: 'Request already exists' }, { status: 409 });
    }
    throw new Error(`Onverwacht Seerr-verzoek: ${methode} ${pad}`);
  }

  throw new Error(`Onverwacht adres in de test: ${adres.origin}`);
};

await import(process.env.ATLAS_SERVER_URL);
