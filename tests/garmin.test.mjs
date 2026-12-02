import test from 'node:test';
import assert from 'node:assert/strict';
import { garminUit } from '../server/dist/garmin.js';
const state = (name, value) => ({ entity_id: `sensor.garmin_connect_${name}`, state: value, attributes: {} });
test('unknown, unavailable, empty and missing readings are never zero', () => {
  const g = garminUit([state('steps', 'unknown'), state('body_battery', 'unavailable'), state('sleep_score', ''), state('sleep_duration', '0')]);
  assert.ok(g.metingen.every(m => m.waarde === null));
  assert.equal(g.verouderd, true);
});
test('fresh readings, valid zero and strict allowlist', () => {
  const now = Date.parse('2026-12-02T14:00:00Z');
  const g = garminUit([state('steps', '0'), state('body_battery', '66'), state('last_synced', '2026-12-02T13:59:00Z'), state('weight', '100')], now);
  assert.equal(g.verouderd, false);
  assert.equal(g.metingen[0].waarde, 0);
  assert.equal(g.metingen[2].waarde, 66);
  assert.ok(!JSON.stringify(g).includes('weight'));
  assert.equal(garminUit([state('last_synced', '2026-12-01T13:59:00Z')], now).verouderd, true);
});
test('a sync older than half an hour counts as stale', () => {
  const now = Date.parse('2026-12-02T19:05:00Z');
  assert.equal(garminUit([state('last_synced', '2026-12-02T18:36:00Z')], now).verouderd, false);
  assert.equal(garminUit([state('last_synced', '2026-12-02T18:34:00Z')], now).verouderd, true);
  assert.equal(garminUit([state('last_synced', '2026-12-02T16:36:10+00:00')], now).verouderd, true);
});


test('Home Assistant adapter reads real API shape without returning private fields', async () => {
  const { createServer } = await import('node:http');
  const { once } = await import('node:events');
  const { HomeAssistant } = await import('../server/dist/ha.js');
  let requested = false;
  const server = createServer((req, res) => {
    assert.equal(req.url, '/api/states');
    assert.equal(req.headers.authorization, 'Bearer test-token');
    requested = true;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify([state('steps', '123'), state('weight', '90'), state('last_synced', new Date().toISOString())]));
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const ha = new HomeAssistant({ url: `http://127.0.0.1:${server.address().port}`, token: 'test-token' });
    const g = await ha.garmin();
    assert.equal(requested, true);
    assert.equal(g.metingen[0].waarde, 123);
    assert.equal(g.verouderd, false);
    assert.ok(!JSON.stringify(g).includes('weight'));
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});
