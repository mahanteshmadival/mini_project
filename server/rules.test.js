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

import { canWork, canSetStatus, canSeeInternal, canEditUser, validateNewUser, validateUserEdit, clampRadius, computeStats, resolvedAtOf, toCsv } from './rules.js';

test('shape: internal notes only for the department, assignedTo becomes assignedId', () => {
  const doc = { count: 1, assignedTo: 'o1', notes: [{ text: 'secret', internal: true }, { text: 'hello', internal: false }] };
  assert.deepEqual(shape(doc, 'u').notes.map((n) => n.text), ['hello']);
  assert.deepEqual(shape(doc, 'u', { manage: true }).notes.map((n) => n.text), ['secret', 'hello']);
  assert.equal(shape(doc, 'u').assignedId, 'o1'); assert.equal('assignedTo' in shape(doc, 'u'), false);
  assert.equal(shape({ count: 1 }, 'u').assignedId, null);
});

test('permissions: work, status set and internal notes', () => {
  const i = { type: 'pothole', assignedTo: 'o1' };
  const officer = (id) => ({ _id: id, role: 'officer', department: 'pothole' });
  assert.equal(canWork(officer('o1'), i), true);
  assert.equal(canWork(officer('o2'), i), false);
  assert.equal(canWork({ role: 'officer', _id: 'o1', department: 'garbage' }, i), false);
  assert.equal(canSetStatus(officer('o1'), i, 'closed'), false);
  assert.equal(canSetStatus(officer('o1'), i, 'resolved'), true);
  assert.equal(canSeeInternal(officer('o2'), i), true);  // same department
  assert.equal(canSeeInternal({ role: 'head', department: 'garbage' }, i), false);
  assert.equal(canSeeInternal({ role: 'admin' }, i), true);
  assert.equal(canSeeInternal({ role: 'citizen' }, i), false);
  assert.equal(canSeeInternal(null, i), false);
});

test('new users: admin any role, head only officers of own department, validation', () => {
  const admin = { role: 'admin' }, head = { role: 'head', department: 'garbage' };
  const ok = { name: ' Asha ', email: ' ASHA@X.in ', password: 'secret1', role: 'head', department: 'pothole' };
  const v = validateNewUser(admin, ok).value;
  assert.deepEqual([v.name, v.email, v.role, v.department], ['Asha', 'asha@x.in', 'head', 'pothole']);
  assert.equal(validateNewUser(admin, { ...ok, role: 'head', department: undefined }).error !== undefined, true);
  assert.equal(validateNewUser(admin, { ...ok, role: 'admin', department: 'pothole' }).value.department, undefined);
  const h = validateNewUser(head, { ...ok, role: 'admin', department: 'pothole' }).value; // a head cannot escalate
  assert.deepEqual([h.role, h.department], ['officer', 'garbage']);
  for (const bad of [{ name: '' }, { email: 'nope' }, { password: '12345' }, { role: 'king' }]) assert.ok(validateNewUser(admin, { ...ok, ...bad }).error, JSON.stringify(bad));
  assert.ok(validateNewUser({ role: 'officer' }, ok).error);
  assert.ok(validateNewUser(null, ok).error);
});

test('edit users: head only edits own officers, only admin changes roles, nobody demotes themselves', () => {
  const admin = { _id: 'a', role: 'admin' }, head = { _id: 'h', role: 'head', department: 'pothole' };
  const mine = { _id: 'o', role: 'officer', department: 'pothole' }, theirs = { _id: 'p', role: 'officer', department: 'garbage' };
  assert.equal(canEditUser(head, mine), true); assert.equal(canEditUser(head, theirs), false);
  assert.equal(canEditUser(head, { _id: 'z', role: 'head', department: 'pothole' }), false);
  assert.equal(canEditUser({ role: 'officer' }, mine), false);
  assert.equal(validateUserEdit(head, theirs, { name: 'x' }).code, 403);
  assert.equal(validateUserEdit(head, mine, { role: 'head' }).code, 403);
  assert.deepEqual(validateUserEdit(head, mine, { name: 'New', active: false, password: 'abcdef' }).value, { name: 'New', password: 'abcdef', active: false });
  assert.ok(validateUserEdit(head, mine, { password: '123' }).error);
  assert.ok(validateUserEdit(admin, admin, { active: false }).error);
  assert.ok(validateUserEdit(admin, admin, { role: 'citizen' }).error);
  assert.deepEqual(validateUserEdit(admin, mine, { role: 'citizen' }).value, { role: 'citizen', department: null });
  assert.deepEqual(validateUserEdit(admin, mine, { department: 'garbage' }).value, { role: 'officer', department: 'garbage' });
  assert.ok(validateUserEdit(admin, { _id: 'c', role: 'citizen' }, { role: 'officer' }).error); // needs a department
  assert.deepEqual(validateUserEdit(admin, mine, { role: 'officer', department: 'pothole' }).value, {}); // nothing changed
});

test('clampRadius accepts 10-500 m only', () => {
  assert.equal(clampRadius('75.4'), 75); assert.equal(clampRadius(10), 10); assert.equal(clampRadius(500), 500);
  for (const b of [9, 501, 'abc', '', null, undefined, NaN]) assert.equal(clampRadius(b), null, String(b));
});

test('computeStats: counts, resolution time, trend, places and workload', () => {
  const now = Date.parse('2026-03-10T12:00:00Z'), h = (n) => new Date(now - n * 3600000).toISOString();
  const issues = [
    { type: 'pothole', status: 'submitted', count: 3, likes: ['a'], createdAt: h(2), place: 'MG Road' },
    { type: 'pothole', status: 'assigned', count: 1, createdAt: h(30), place: 'MG Road', assignedName: 'Ravi', urgent: true, assignedTo: 'o1' },
    { type: 'garbage', status: 'resolved', count: 2, createdAt: h(30), resolvedAt: h(6), assignedName: 'Ravi' },
    { type: 'garbage', status: 'closed', count: 1, createdAt: h(10), history: [{ status: 'closed', at: h(8) }] },
  ];
  const s = computeStats(issues, now);
  assert.deepEqual([s.total, s.reports, s.duplicates, s.likes, s.open, s.resolved], [4, 7, 3, 1, 2, 2]);
  assert.deepEqual([s.urgentOpen, s.unassignedOpen, s.resolutionRate], [1, 1, 50]);
  assert.equal(s.avgHours, 13); assert.equal(s.medianHours, 13); // 24 h and 2 h
  assert.deepEqual(s.byType.pothole, { total: 2, open: 2, resolved: 0 }); assert.deepEqual(s.byType.garbage, { total: 2, open: 0, resolved: 2 });
  assert.equal(s.byStatus.assigned, 1);
  assert.deepEqual(s.topPlaces, [{ place: 'MG Road', count: 2 }]);
  assert.deepEqual(s.workload, [{ name: 'Ravi', open: 1, resolved: 1 }]);
  assert.equal(s.trend.length, 14);
  assert.equal(s.trend.reduce((a, d) => a + d.created, 0), 4); assert.equal(s.trend.reduce((a, d) => a + d.resolved, 0), 2);
  assert.equal(s.trend.at(-1).day, '2026-03-10');
  assert.equal(computeStats([]).avgHours, null); assert.equal(computeStats([]).resolutionRate, 0);
  assert.equal(resolvedAtOf({ status: 'submitted' }), null);
});

test('toCsv: quotes, commas, newlines, and spreadsheet formulas are made harmless', () => {
  const csv = toCsv([{ title: '=HYPERLINK("x")', type: 'pothole', status: 'review', count: 2, likes: ['a'], place: 'Main, 1st\ncross', district: 'hassan', location: { coordinates: [76.1, 13.0] }, createdAt: new Date('2026-01-01T00:00:00Z') }]);
  const [head, row] = csv.split('\r\n').length > 2 ? [csv.split('\r\n')[0], csv.split('\r\n').slice(1).join('\r\n')] : csv.split('\r\n');
  assert.match(head, /^Title,Department,Status/);
  assert.ok(row.startsWith(`"'=HYPERLINK(""x"")"`), row);
  assert.ok(row.includes('"Main, 1st\ncross"')); assert.ok(row.includes(',13,76.1,')); assert.ok(row.includes('2026-01-01T00:00:00.000Z'));
});

test('shape: mine is true only for people who reported the issue (including merged reports)', () => {
  const doc = { count: 2, reporters: ['u1', 'u2'] };
  assert.equal(shape(doc, 'u2').mine, true);
  assert.equal(shape(doc, 'u9').mine, false);
  assert.equal(shape(doc, undefined).mine, false);
  assert.equal(shape({ count: 1 }, 'u1').mine, false); // no reporters stored
  assert.equal('reporters' in shape(doc, 'u1'), false);
});

import { checkOwnerAction, validateEdit, isOwner } from './rules.js';

test('own reports: only the creator, only while Submitted, delete only if nobody else reported it', () => {
  const me = { _id: 'u1' }, other = { _id: 'u2' };
  const issue = (x = {}) => ({ reporters: ['u1'], status: 'submitted', count: 1, ...x });
  assert.equal(isOwner(me, issue()), true);
  assert.equal(isOwner(other, issue()), false);
  assert.equal(isOwner(null, issue()), false);
  assert.equal(isOwner(me, { status: 'submitted' }), false); // no reporters stored
  assert.deepEqual(checkOwnerAction(me, issue(), 'edit'), { ok: true });
  assert.deepEqual(checkOwnerAction(me, issue(), 'delete'), { ok: true });
  // someone else's report: neither
  for (const a of ['edit', 'delete']) assert.equal(checkOwnerAction(other, issue(), a).code, 403);
  // my report was merged into someone else's issue: it is not mine to change
  const merged = issue({ reporters: ['u9', 'u1'], count: 2 });
  for (const a of ['edit', 'delete']) assert.match(checkOwnerAction(me, merged, a).error, /made yourself/);
  // once anyone has started on it
  for (const status of ['review', 'assigned', 'resolved', 'closed'])
    for (const a of ['edit', 'delete']) { const r = checkOwnerAction(me, issue({ status }), a); assert.equal(r.ok, false); assert.match(r.error, /already being handled/); }
  // other people joined my report: edit is fine, delete is not
  assert.equal(checkOwnerAction(me, issue({ count: 3, reporters: ['u1', 'u2', 'u3'] }), 'edit').ok, true);
  assert.match(checkOwnerAction(me, issue({ count: 3, reporters: ['u1', 'u2', 'u3'] }), 'delete').error, /Other people/);
});

test('validateEdit: trims, limits, and only changes what was sent', () => {
  assert.deepEqual(validateEdit({ title: '  New title ' }).value, { title: 'New title' });
  assert.deepEqual(validateEdit({ description: '', place: ' Gate ' }).value, { description: '', place: 'Gate' });
  assert.ok(validateEdit({ title: '   ' }).error);
  assert.ok(validateEdit({ title: 'x'.repeat(121) }).error);
  assert.ok(validateEdit({ description: 'x'.repeat(1001) }).error);
  assert.ok(validateEdit({ place: 'x'.repeat(81) }).error);
  assert.ok(validateEdit({}).error);
  assert.deepEqual(validateEdit({ type: 'garbage', status: 'resolved', title: 'ok' }).value, { title: 'ok' }); // nothing else can be changed
});