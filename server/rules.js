// Pure rules (no database, no Express) so they can be unit-tested: node --test
export const TYPES = ['pothole', 'streetlight', 'garbage', 'footpath', 'waterleak'];
export const STATUSES = ['submitted', 'review', 'assigned', 'resolved', 'closed'];
export const DUP_RADIUS_M = 50; // same type within this distance and still open = the same issue

// What the client sees: no user ids, plus like count, "liked by me" and the priority score (reports + likes).
export const shape = (doc, uid) => {
  const { reporters, likes = [], ...i } = doc.toObject ? doc.toObject() : doc;
  return { ...i, likeCount: likes.length, liked: !!uid && likes.some((x) => String(x) === uid), score: (i.count ?? 1) + likes.length };
};

// Only the head of the matching department (or an admin) can change a status.
export const canChangeStatus = (u, issue) => !!u && (u.role === 'admin' || (u.role === 'head' && u.department === issue.type));

const num = (v) => (v === undefined || v === null || String(v).trim() === '' ? NaN : Number(v));

export function validateReport(b) {
  const lat = num(b.lat), lng = num(b.lng), title = String(b.title ?? '').trim();
  if (!title || !TYPES.includes(b.type) || !/^[a-z0-9-]+$/.test(String(b.district ?? '')) ||
      !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
    return { error: 'A title, an issue type, a district and a valid location are required.' };
  return { value: { title, description: b.description, place: b.place, type: b.type, district: b.district, lat, lng } };
}

export const distanceM = (lat1, lng1, lat2, lng2) => {
  const r = Math.PI / 180, a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lng2 - lng1) * r) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
};

// A box (degrees) that contains every point within `radius` metres: a cheap pre-filter for the database query.
export const nearbyBox = (lat, lng, radius = DUP_RADIUS_M) => {
  const dLat = (radius / 111320) * 1.1, dLng = dLat / Math.max(Math.cos((lat * Math.PI) / 180), 0.01);
  return { minLat: lat - dLat, maxLat: lat + dLat, minLng: lng - dLng, maxLng: lng + dLng };
};

// Is this report a duplicate of an open issue? Picks the closest open issue of the same type within the radius.
export function mergeDecision(candidates, lat, lng, uid, radius = DUP_RADIUS_M) {
  const hit = candidates
    .filter((c) => !['resolved', 'closed'].includes(c.status))
    .map((c) => ({ c, d: distanceM(lat, lng, c.location.coordinates[1], c.location.coordinates[0]) }))
    .filter((x) => x.d <= radius)
    .sort((a, b) => a.d - b.d)[0];
  if (!hit) return { action: 'create' };
  return { action: 'merge', target: hit.c, already: (hit.c.reporters ?? []).some((r) => String(r) === uid) };
}

// A latitude/longitude pair from form fields, or null when it is missing or out of range
export const parseLatLng = (b) => {
  const lat = num(b.lat), lng = num(b.lng);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
};
