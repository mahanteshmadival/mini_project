import test from 'node:test';
import assert from 'node:assert/strict';
import { applyStatus, applyAssign, applyTransfer, applyUrgent } from './work.js';

const admin = { _id: 'a', role: 'admin', name: 'Admin' };
const head = { _id: 'h', role: 'head', department: 'pothole', name: 'Head' };
const otherHead = { _id: 'h2', role: 'head', department: 'garbage', name: 'Other' };
const officer = { _id: 'o1', role: 'officer', department: 'pothole', name: 'Ravi', active: true };
const issue = (x = {}) => ({ type: 'pothole', status: 'submitted', history: [], ...x });

test('status: head/admin any status, other departments and citizens refused, no-op when unchanged', () => {
  const i = issue();
  assert.equal(applyStatus(i, head, 'review', '  checking  ').changed, true);
  assert.equal(i.history[0].note, 'checking');
  assert.equal(applyStatus(i, head, 'review').changed, false);
  assert.equal(applyStatus(i, otherHead, 'resolved').code, 403);
  assert.equal(applyStatus(i, { role: 'citizen' }, 'resolved').code, 403);
  assert.equal(applyStatus(i, null, 'resolved').code, 403);
  assert.equal(applyStatus(i, admin, 'dragon').code, 400);
  assert.equal(i.status, 'review');
});

test('status: resolved sets resolvedAt, re-opening clears it, closing a never-resolved issue also stamps it', () => {
  const i = issue(); const t = new Date('2026-01-01');
  applyStatus(i, head, 'resolved', '', t); assert.equal(i.resolvedAt, t);
  applyStatus(i, head, 'review'); assert.equal(i.resolvedAt, undefined);
  applyStatus(i, head, 'closed', '', t); assert.equal(i.resolvedAt, t);
});

test('officer: only on assigned issues, and cannot close', () => {
  const mine = issue({ assignedTo: 'o1' }), notMine = issue({ assignedTo: 'o2' });
  assert.equal(applyStatus(mine, officer, 'resolved').changed, true);
  assert.equal(applyStatus(mine, officer, 'closed').code, 403);
  assert.match(applyStatus(mine, officer, 'closed').error, /head to close/);
  assert.equal(applyStatus(notMine, officer, 'resolved').code, 403);
  assert.equal(applyStatus(issue(), officer, 'review').code, 403); // unassigned
  assert.equal(applyAssign(mine, officer, officer).code, 403);     // cannot assign
  assert.equal(applyUrgent(mine, officer, true).code, 403);
  assert.equal(applyTransfer(mine, officer, 'garbage').code, 403);
});

test('assign: same department only, moves submitted/review to assigned, remove goes back to review', () => {
  const i = issue();
  assert.equal(applyAssign(i, head, { _id: 'x', role: 'officer', department: 'garbage' }).code, 400);
  assert.equal(applyAssign(i, head, { ...officer, active: false }).code, 400);
  assert.equal(applyAssign(i, head, { _id: 'c', role: 'citizen', department: 'pothole' }).code, 400);
  assert.equal(applyAssign(i, otherHead, officer).code, 403);
  assert.equal(applyAssign(i, head, officer).changed, true);
  assert.deepEqual([i.status, i.assignedTo, i.assignedName], ['assigned', 'o1', 'Ravi']);
  assert.equal(applyAssign(i, head, officer).changed, false);
  assert.equal(applyAssign(i, head, null).changed, true);
  assert.deepEqual([i.status, i.assignedTo], ['review', undefined]);
  assert.equal(applyAssign(i, head, null).changed, false);
  const r = issue({ status: 'resolved' }); applyAssign(r, admin, officer); assert.equal(r.status, 'resolved'); // does not re-open
});

test('transfer: moves department, drops the assignee, keeps a note, refused for the wrong department', () => {
  const i = issue({ status: 'assigned', assignedTo: 'o1', assignedName: 'Ravi' });
  assert.equal(applyTransfer(i, otherHead, 'garbage').code, 403);
  assert.equal(applyTransfer(i, head, 'dragon').code, 400);
  assert.equal(applyTransfer(i, head, 'pothole').changed, false);
  assert.equal(applyTransfer(i, head, 'waterleak').changed, true);
  assert.deepEqual([i.type, i.status, i.assignedTo], ['waterleak', 'review', undefined]);
  assert.match(i.history.at(-1).note, /pothole to the water leak/);
  assert.equal(applyStatus(i, head, 'resolved').code, 403); // the pothole head lost control of it
});

test('urgent flag: head/admin only, no-op when unchanged', () => {
  const i = issue();
  assert.equal(applyUrgent(i, head, true).changed, true); assert.equal(i.urgent, true);
  assert.equal(applyUrgent(i, head, true).changed, false);
  assert.equal(applyUrgent(i, head, false).changed, true);
  assert.equal(applyUrgent(i, otherHead, true).code, 403);
});