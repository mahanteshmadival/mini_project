import test from 'node:test';
import assert from 'node:assert/strict';
import { searchPlaces } from './place.js';

const district = { boundary: '/districts/h.geojson', bounds: { west: 75.5, north: 13.5, east: 76.6, south: 12.2 } };
const square = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[76, 12.9], [76.2, 12.9], [76.2, 13.1], [76, 13.1], [76, 12.9]]] } }] };
const hit = (id, lat, lon) => ({ place_id: id, display_name: 'Place ' + id, lat: String(lat), lon: String(lon) });

test('place search: asks Nominatim inside the district box, and keeps only usable places inside the outline', async () => {
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).includes('h.geojson')) return { ok: true, json: async () => square };
    return { ok: true, json: async () => [hit(1, 13.0, 76.1), hit(2, 12.3, 76.6), hit(3, 'x', 'y'), hit(4, 0, 0), hit(5, 13.05, 76.05)] };
  };
  const found = await searchPlaces('Race Course Road', district);
  assert.deepEqual(found.map((f) => f.id), [1, 5], 'outside, unreadable and (0,0) places are dropped');
  assert.deepEqual([found[0].lat, found[0].lng, found[0].name], [13, 76.1, 'Place 1']);
  const u = new URL(calls.find((c) => c.includes('nominatim')));
  assert.equal(u.searchParams.get('q'), 'Race Course Road');
  assert.equal(u.searchParams.get('bounded'), '1');
  assert.equal(u.searchParams.get('countrycodes'), 'in');
  assert.equal(u.searchParams.get('viewbox'), '75.5,13.5,76.6,12.2', 'left, top, right, bottom');
});

test('place search: at most 5 results, and a failed search throws so the form can say so', async () => {
  globalThis.fetch = async (url) => (String(url).includes('h2.geojson') ? { ok: true, json: async () => square } : { ok: true, json: async () => Array.from({ length: 8 }, (_, i) => hit(i, 13.0 + i / 1000, 76.1)) });
  assert.equal((await searchPlaces('x', { ...district, boundary: '/h2.geojson' })).length, 5);
  globalThis.fetch = async () => ({ ok: false });
  await assert.rejects(() => searchPlaces('x', { ...district, boundary: '/h3.geojson' }));
});
