import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isRuimteTemperatuur } from '../server/dist/ha.js';

const sensor = (id, state, attributes = {}) => ({ entity_id: id, state, attributes: { device_class: 'temperature', ...attributes } });

test('a room temperature sensor counts', () => {
  assert.equal(isRuimteTemperatuur(sensor('sensor.woonkamer_temperatuur', '20.5', { friendly_name: 'Woonkamer temperatuur' })), true);
});

test('the warmth of a NAS, disk or watch is not the temperature of the room', () => {
  // Zo kwam Atlas op 41° binnen: een DiskStation in de entree.
  assert.equal(isRuimteTemperatuur(sensor('sensor.diskstation_temperatuur', '41', { friendly_name: 'DiskStation Temperatuur' })), false);
  assert.equal(isRuimteTemperatuur(sensor('sensor.nas_cpu', '55')), false);
  assert.equal(isRuimteTemperatuur(sensor('sensor.garmin_connect_skin_temperature_change', '0.3')), false);
  assert.equal(isRuimteTemperatuur(sensor('sensor.telefoon_batterij_temperatuur', '31')), false);
});

test('unknown readings and other kinds of sensors are ignored', () => {
  assert.equal(isRuimteTemperatuur(sensor('sensor.zolder_temperatuur', 'unavailable')), false);
  assert.equal(isRuimteTemperatuur(sensor('sensor.zolder_temperatuur', '')), false);
  assert.equal(isRuimteTemperatuur({ entity_id: 'sensor.zolder_vocht', state: '55', attributes: { device_class: 'humidity' } }), false);
  assert.equal(isRuimteTemperatuur({ entity_id: 'climate.zolder', state: '20', attributes: { device_class: 'temperature' } }), false);
});
