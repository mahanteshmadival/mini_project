import test from 'node:test';
import assert from 'node:assert/strict';
import { shape, canChangeStatus, validateReport, distanceM, nearbyBox, mergeDecision, parseLatLng, DUP_RADIUS_M } from './rules.js';

const at = (lat, lng, extra = {}) => ({ _id: Math.random(), type: 'pothole', status: 'submitted', count: 1, reporters: ['u1'], location: { coordinates: [lng, lat] }, ...extra });
const M = 1 / 111320; // one metre in degrees of latitude

test('shape hides user ids and adds likeCount, liked and score (reports + likes)', () => {
  const s = shape({ title: 'x', count: 3, reporters: ['a', 'b', 'c'], likes: ['a', 'z'] }, 'z');
  assert.equal(s.score, 5); assert.equal(s.likeCount, 2); assert.equal(s.liked, true);
  assert.equal('reporters' in s, false); assert.equal('likes' in s, false);
  assert.equal(shape({ count: 1, likes: ['a'] }, undefined).liked, false);
  assert.equal(shape({ count: 1 }, 'q').score, 1);
});

test('only the matching department head or an admin can change status', () => {
  const issue = { type: 'pothole' };
  assert.equal(canChangeStatus({ role: 'admin' }, issue), true);
  assert.equal(canChangeStatus({ role: 'head', department: 'pothole' }, issue), true);
  assert.equal(canChangeStatus({ role: 'head', department: 'garbage' }, issue), false);
  assert.equal(canChangeStatus({ role: 'citizen' }, issue), false);
  assert.equal(canChangeStatus({ role: 'citizen', department: 'pothole' }, issue), false);
  assert.equal(canChangeStatus(null, issue), false);
});

test('validateReport accepts good input and rejects bad input', () => {
  const ok = { title: ' Big hole ', type: 'pothole', district: 'hassan', lat: '13.0', lng: '76.1' };
  assert.deepEqual(validateReport(ok).value.title, 'Big hole');
  assert.equal(validateReport(ok).value.lat, 13);
  for (const bad of [{ title: '' }, { type: 'dragon' }, { district: 'Has San' }, { lat: '' }, { lng: undefined }, { lat: 91 }, { lng: 181 }, { lat: 'abc' }])
    assert.ok(validateReport({ ...ok, ...bad }).error, JSON.stringify(bad));
});

test('distance maths is sane', () => {
  assert.ok(Math.abs(distanceM(13, 76, 13 + 100 * M, 76) - 100) < 0.5);
  const b = nearbyBox(13, 76.1);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7]]) {
    const lat = 13 + dy * 50 * M, lng = 76.1 + (dx * 50 * M) / Math.cos((13 * Math.PI) / 180);
    assert.ok(lat >= b.minLat && lat <= b.maxLat && lng >= b.minLng && lng <= b.maxLng, 'point 50 m away must be inside the box');
  }
});

test('duplicates: same type within 50 m merges, closest wins, others do not', () => {
  const near = at(13 + 30 * M, 76.1), nearer = at(13 + 10 * M, 76.1), far = at(13 + 80 * M, 76.1);
  assert.equal(mergeDecision([far], 13, 76.1, 'u2').action, 'create');
  assert.equal(mergeDecision([near], 13, 76.1, 'u2').action, 'merge');
  assert.equal(mergeDecision([near, nearer], 13, 76.1, 'u2').target, nearer);
  assert.equal(mergeDecision([at(13 + (DUP_RADIUS_M + 5) * M, 76.1)], 13, 76.1, 'u2').action, 'create');
});

test('duplicates: the same person is never counted twice; resolved issues do not absorb new reports', () => {
  const mine = at(13, 76.1, { reporters: ['u1'] });
  assert.equal(mergeDecision([mine], 13, 76.1, 'u1').already, true);
  assert.equal(mergeDecision([mine], 13, 76.1, 'u2').already, false);
  for (const status of ['resolved', 'closed']) assert.equal(mergeDecision([at(13, 76.1, { status })], 13, 76.1, 'u2').action, 'create');
  for (const status of ['submitted', 'review', 'assigned']) assert.equal(mergeDecision([at(13, 76.1, { status })], 13, 76.1, 'u2').action, 'merge');
});

test('parseLatLng: good pairs pass, missing or out-of-range pairs give null', () => {
  assert.deepEqual(parseLatLng({ lat: '13.02', lng: '76.12' }), { lat: 13.02, lng: 76.12 });
  for (const bad of [{}, { lat: '', lng: '' }, { lat: '13' }, { lat: 'x', lng: '1' }, { lat: 91, lng: 0 }, { lat: 0, lng: 181 }]) assert.equal(parseLatLng(bad), null, JSON.stringify(bad));
});
