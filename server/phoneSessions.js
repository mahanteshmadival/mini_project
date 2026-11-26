// One-time "send a photo from your phone" links, kept in memory (no database, no files).
// The computer asks for a link, shows it as a QR code, the phone sends a photo (and maybe a location) to it,
// and the computer collects it once. Pure logic with an injectable clock so it can be unit-tested.
import crypto from 'node:crypto';

export const TTL_MS = 10 * 60 * 1000; // a link works for 10 minutes

export function createPhoneSessions({ ttl = TTL_MS, now = () => Date.now(), perUser = 5, max = 500 } = {}) {
  const map = new Map(); // token -> { uid, expires, photo, pos, source }
  const live = (t) => {
    const s = typeof t === 'string' && /^[a-f0-9]{32}$/.test(t) ? map.get(t) : null;
    if (s && s.expires <= now()) { map.delete(t); return null; }
    return s ?? null;
  };
  return {
    create(uid) {
      for (const t of [...map.keys()]) live(t); // sweep expired links
      if (max <= map.size || perUser <= [...map.values()].filter((s) => s.uid === uid).length) return null;
      const token = crypto.randomBytes(16).toString('hex'); // 128 bits: cannot be guessed
      map.set(token, { uid, expires: now() + ttl, photo: null, pos: null, source: null });
      return token;
    },
    exists: (t) => !!live(t),
    // the phone's side: one photo per link
    attach(t, { photo, pos, source }) {
      const s = live(t);
      if (!s) return 'expired';
      if (s.photo) return 'used';
      Object.assign(s, { photo, pos: pos ?? null, source: pos ? source : null });
      return 'ok';
    },
    // the computer's side: only the person who made the link can collect it, and only once
    take(t, uid) {
      const s = live(t);
      if (!s || s.uid !== uid) return { status: 'expired' };
      if (!s.photo) return { status: 'waiting' };
      map.delete(t);
      return { status: 'ready', photo: s.photo, pos: s.pos, source: s.source };
    },
  };
}
