import test from 'node:test';
import assert from 'node:assert/strict';
import { HEAT, heat, FLOW, DISTRICTS } from './constants.js';
import { contains, validPos } from './geo.js';

test('priority colour: white, green, yellow, red as reports + likes rise', () => {
  const colour = (n) => heat(n).color;
  assert.deepEqual([0, 1, 2].map(colour), ['#ffffff', '#ffffff', '#ffffff']);
  assert.deepEqual([3, 4, 5].map(colour), ['#22c55e', '#22c55e', '#22c55e']);
  assert.deepEqual([6, 8, 9].map(colour), ['#facc15', '#facc15', '#facc15']);
  assert.deepEqual([10, 11, 500].map(colour), ['#dc2626', '#dc2626', '#dc2626']);
  assert.deepEqual(HEAT.map((h) => h.label), ['Critical', 'High', 'Medium', 'Low']);
});

test('status flow and district registry are consistent', () => {
  assert.deepEqual(FLOW, ['submitted', 'review', 'assigned', 'resolved', 'closed']);
  for (const d of DISTRICTS) { assert.match(d.id, /^[a-z0-9-]+$/); assert.ok(d.bounds.south < d.bounds.north && d.bounds.west < d.bounds.east); }
});

test('contains: polygon, hole, multipolygon, and non-polygon features', () => {
  const sq = (a, b) => [[a, a], [b, a], [b, b], [a, b], [a, a]]; // [lng, lat] ring
  const poly = { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [sq(0, 10), sq(4, 6)] } }] };
  assert.equal(contains(poly, 2, 2), true);   // inside the ring
  assert.equal(contains(poly, 5, 5), false);  // inside the hole
  assert.equal(contains(poly, 11, 5), false); // outside
  const multi = { features: [{ geometry: { type: 'MultiPolygon', coordinates: [[sq(0, 1)], [sq(20, 21)]] } }, { geometry: { type: 'Point', coordinates: [1, 1] } }] };
  assert.equal(contains(multi, 20.5, 20.5), true);
  assert.equal(contains(multi, 10, 10), false);
});

test('validPos: only real, possible, non-(0,0) coordinates are trusted', () => {
  assert.equal(validPos(13.02, 76.12), true);
  assert.equal(validPos(-33.9, 151.2), true);
  for (const [a, b] of [[undefined, undefined], [NaN, 1], [null, null], ['13', '76'], [0, 0], [91, 0], [0, 181], [Infinity, 1]]) assert.equal(validPos(a, b), false, `${a},${b}`);
});

import { flyTo, groupNearby, makeInside } from './geo.js';

test('groupNearby: pins on the same spot share a group, far ones do not, order is kept', () => {
  const pos = (p) => p.at;
  const a = { id: 'a', at: [13.0, 76.1] }, b = { id: 'b', at: [13.00003, 76.10003] }, c = { id: 'c', at: [13.0, 76.1] }, far = { id: 'far', at: [13.01, 76.1] };
  const g = groupNearby([a, far, b, c], pos);
  assert.deepEqual(g.map((x) => x.items.map((i) => i.id)), [['a', 'b', 'c'], ['far']]);
  assert.deepEqual(groupNearby([], pos), []);
});

test('makeInside answers like contains, and remembers', () => {
  const sq = { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]] } };
  const inside = makeInside(sq);
  assert.equal(inside(5, 5), true); assert.equal(inside(5, 5), true); assert.equal(inside(15, 5), false);
});

test('flyTo: one camera move when it must zoom in, a glide when already close enough', () => {
  const calls = [];
  const map = (zoom) => ({ getZoom: () => zoom, panTo: (p) => calls.push(['pan', p]), moveCamera: (c) => calls.push(['move', c]) });
  flyTo(map(10), 13, 76, 17); flyTo(map(18), 13, 76, 17);
  assert.deepEqual(calls, [['move', { center: { lat: 13, lng: 76 }, zoom: 17 }], ['pan', { lat: 13, lng: 76 }]]);
  const old = []; flyTo({ getZoom: () => 5, setZoom: (z) => old.push(['z', z]), setCenter: (c) => old.push(['c', c]) }, 1, 2, 16);
  assert.deepEqual(old, [['z', 16], ['c', { lat: 1, lng: 2 }]]);
});