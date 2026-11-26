import test from 'node:test';
import assert from 'node:assert/strict';
import { createPhoneSessions, TTL_MS } from './phoneSessions.js';

const pos = { lat: 13.02, lng: 76.12 };

test('happy path: computer asks, phone sends, computer collects once', () => {
  const s = createPhoneSessions();
  const t = s.create('u1');
  assert.match(t, /^[a-f0-9]{32}$/);
  assert.deepEqual(s.take(t, 'u1'), { status: 'waiting' });
  assert.equal(s.attach(t, { photo: 'AAAA', pos, source: 'photo' }), 'ok');
  assert.deepEqual(s.take(t, 'u1'), { status: 'ready', photo: 'AAAA', pos, source: 'photo' });
  assert.deepEqual(s.take(t, 'u1'), { status: 'expired' }, 'a link works once');
  assert.equal(s.attach(t, { photo: 'BBBB' }), 'expired', 'and the phone cannot reuse it');
});

test('a photo without a location is fine, and carries no source', () => {
  const s = createPhoneSessions(); const t = s.create('u1');
  s.attach(t, { photo: 'AAAA', pos: null, source: 'phone' });
  assert.deepEqual(s.take(t, 'u1'), { status: 'ready', photo: 'AAAA', pos: null, source: null });
});

test('only one photo per link until the computer collects it', () => {
  const s = createPhoneSessions(); const t = s.create('u1');
  assert.equal(s.attach(t, { photo: 'AAAA' }), 'ok');
  assert.equal(s.attach(t, { photo: 'BBBB' }), 'used');
  assert.equal(s.take(t, 'u1').photo, 'AAAA');
});

test('nobody else can collect your photo', () => {
  const s = createPhoneSessions(); const t = s.create('u1');
  s.attach(t, { photo: 'AAAA' });
  assert.deepEqual(s.take(t, 'u2'), { status: 'expired' });
  assert.equal(s.take(t, 'u1').status, 'ready', 'the owner can still collect it');
});

test('links expire after 10 minutes', () => {
  let clock = 1_000_000; const s = createPhoneSessions({ now: () => clock });
  const t = s.create('u1');
  clock += TTL_MS - 1; assert.equal(s.exists(t), true);
  clock += 2; assert.equal(s.exists(t), false);
  assert.equal(s.attach(t, { photo: 'A' }), 'expired'); assert.deepEqual(s.take(t, 'u1'), { status: 'expired' });
});

test('limits: 5 open links per person, 500 in total; expired ones free the space', () => {
  let clock = 0; const s = createPhoneSessions({ now: () => clock, perUser: 2, max: 3 });
  assert.ok(s.create('a')); assert.ok(s.create('a')); assert.equal(s.create('a'), null, 'per person');
  assert.ok(s.create('b')); assert.equal(s.create('c'), null, 'in total');
  clock += TTL_MS + 1; assert.ok(s.create('a'), 'expired links no longer count');
});

test('tokens that are not 32 hex characters never match', () => {
  const s = createPhoneSessions();
  for (const bad of ['', 'abc', undefined, null, '../etc/passwd', 'z'.repeat(32), 'A'.repeat(32), 'a'.repeat(33)]) {
    assert.equal(s.exists(bad), false); assert.equal(s.attach(bad, { photo: 'A' }), 'expired'); assert.deepEqual(s.take(bad, 'u1'), { status: 'expired' });
  }
  assert.notEqual(s.create('u1'), s.create('u1'), 'every link is different');
});
