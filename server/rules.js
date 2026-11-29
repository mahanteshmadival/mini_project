// Pure rules (no database, no Express) so they can be unit-tested: node --test
export const TYPES = ['pothole', 'streetlight', 'garbage', 'footpath', 'waterleak'];
export const STATUSES = ['submitted', 'review', 'assigned', 'resolved', 'closed'];
export const DUP_RADIUS_M = 50; // same type within this distance and still open = the same issue
export const ROLES = ['citizen', 'officer', 'head', 'admin'];
export const OPEN_STATUSES = ['submitted', 'review', 'assigned'];
export const OFFICER_STATUSES = ['review', 'assigned', 'resolved']; // officers cannot close an issue: that is the head's call

// What the client sees: no user ids, plus like count, "liked by me" and the priority score (reports + likes).
// Internal notes are only included when opts.manage is true (department staff and admins).
export const shape = (doc, uid, opts = {}) => {
  const { reporters = [], likes = [], assignedTo, notes = [], ...i } = doc.toObject ? doc.toObject() : doc;
  return {
    ...i,
    assignedId: assignedTo ? String(assignedTo) : null,
    mine: !!uid && reporters.some((x) => String(x) === uid),   // I reported it, or my report was merged into it
    owned: !!uid && !!reporters[0] && String(reporters[0]) === uid, // I created it
    notes: opts.manage ? notes : notes.filter((n) => !n.internal),
    likeCount: likes.length, liked: !!uid && likes.some((x) => String(x) === uid), score: (i.count ?? 1) + likes.length,
  };
};

export const isStaff = (u) => !!u && u.role !== 'citizen';

// Head of the matching department (or an admin): can change any status, assign, transfer and flag.
export const canChangeStatus = (u, issue) => !!u && (u.role === 'admin' || (u.role === 'head' && u.department === issue.type));
// An officer can work on the issues assigned to them, plus everything a head can.
export const canWork = (u, issue) =>
  canChangeStatus(u, issue) || (!!u && u.role === 'officer' && u.department === issue.type && !!issue.assignedTo && String(issue.assignedTo) === String(u._id));
export const canSetStatus = (u, issue, status) => canChangeStatus(u, issue) || (canWork(u, issue) && OFFICER_STATUSES.includes(status));
// Internal notes and the right to write notes: the whole department (and admins)
export const canSeeInternal = (u, issue) => !!u && (u.role === 'admin' || ((u.role === 'head' || u.role === 'officer') && u.department === issue.type));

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

// ---------- People (admin and department heads) ----------
export const canEditUser = (actor, target) =>
  !!actor && !!target && (actor.role === 'admin' || (actor.role === 'head' && target.role === 'officer' && target.department === actor.department));

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const needsDept = (role) => role === 'head' || role === 'officer';

// Admin can create any account. A head can only create officers in their own department.
export function validateNewUser(actor, b) {
  const name = String(b.name ?? '').trim(), email = String(b.email ?? '').trim().toLowerCase(), password = String(b.password ?? '');
  if (!actor || (actor.role !== 'admin' && actor.role !== 'head')) return { error: 'You cannot create accounts.' };
  if (!name || name.length > 60) return { error: 'Enter a name (up to 60 characters).' };
  if (!EMAIL.test(email)) return { error: 'Enter a valid email address.' };
  if (password.length < 6) return { error: 'The password needs at least 6 characters.' };
  let role = b.role, department = b.department;
  if (actor.role === 'head') { role = 'officer'; department = actor.department; }
  if (!ROLES.includes(role)) return { error: 'Choose a role.' };
  if (needsDept(role) && !TYPES.includes(department)) return { error: 'Choose a department for this role.' };
  return { value: { name, email, password, role, department: needsDept(role) ? department : undefined } };
}

// Edits: name, password, active, and (admin only) role + department. Nobody can demote or deactivate themselves.
export function validateUserEdit(actor, target, b) {
  if (!canEditUser(actor, target)) return { error: 'You cannot edit this account.', code: 403 };
  const self = String(actor._id) === String(target._id), out = {};
  if (b.name !== undefined) {
    const n = String(b.name).trim();
    if (!n || n.length > 60) return { error: 'Enter a name (up to 60 characters).' };
    out.name = n;
  }
  if (b.password !== undefined && b.password !== '') {
    if (String(b.password).length < 6) return { error: 'The password needs at least 6 characters.' };
    out.password = String(b.password);
  }
  if (b.active !== undefined) {
    if (self && !b.active) return { error: 'You cannot deactivate your own account.' };
    out.active = !!b.active;
  }
  const roleChange = b.role !== undefined && b.role !== target.role;
  const deptChange = b.department !== undefined && (b.department || undefined) !== target.department;
  if (roleChange || deptChange) {
    if (actor.role !== 'admin') return { error: 'Only an admin can change roles or departments.', code: 403 };
    if (self && roleChange) return { error: 'You cannot change your own role.' };
    const role = roleChange ? b.role : target.role;
    const department = b.department !== undefined ? b.department : target.department;
    if (!ROLES.includes(role)) return { error: 'Choose a role.' };
    if (needsDept(role) && !TYPES.includes(department)) return { error: 'Choose a department for this role.' };
    out.role = role; out.department = needsDept(role) ? department : null; // null = remove the department
  }
  return { value: out };
}

// Duplicate radius setting: whole metres between 10 and 500, or null when it is not usable
export const clampRadius = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 10 && n <= 500 ? Math.round(n) : null;
};

// ---------- Analytics ----------
const isDone = (s) => s === 'resolved' || s === 'closed';

// When an issue was resolved (null while it is still open)
export const resolvedAtOf = (i) => {
  if (!isDone(i.status)) return null;
  if (i.resolvedAt) return new Date(i.resolvedAt);
  const h = [...(i.history ?? [])].reverse().find((x) => isDone(x.status));
  const t = h?.at ?? i.updatedAt;
  return t ? new Date(t) : null;
};

// Counts and averages for the overview page. `tz` is minutes from UTC used to cut days (330 = India).
export function computeStats(issues, now = Date.now(), days = 14, tz = 330) {
  const dayKey = (t) => new Date(new Date(t).getTime() + tz * 60000).toISOString().slice(0, 10);
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  const byType = Object.fromEntries(TYPES.map((t) => [t, { total: 0, open: 0, resolved: 0 }]));
  const trend = new Map();
  for (let d = days - 1; d >= 0; d--) { const day = dayKey(now - d * 86400000); trend.set(day, { day, created: 0, resolved: 0 }); }
  const places = new Map(), work = new Map(), hours = [];
  let reports = 0, likes = 0, open = 0, done = 0, urgentOpen = 0, unassignedOpen = 0;

  for (const i of issues) {
    reports += i.count ?? 1;
    likes += i.likes?.length ?? i.likeCount ?? 0;
    if (i.status in byStatus) byStatus[i.status]++;
    const closed = isDone(i.status), bt = byType[i.type];
    if (bt) { bt.total++; closed ? bt.resolved++ : bt.open++; }
    const tc = trend.get(dayKey(i.createdAt)); if (tc) tc.created++;
    const r = resolvedAtOf(i);
    if (r) { hours.push(Math.max(0, (r - new Date(i.createdAt)) / 3600000)); const tr = trend.get(dayKey(r)); if (tr) tr.resolved++; }
    if (closed) done++;
    else {
      open++;
      if (i.urgent) urgentOpen++;
      if (!i.assignedTo && !i.assignedName) unassignedOpen++;
      const p = String(i.place ?? '').trim();
      if (p) places.set(p, (places.get(p) ?? 0) + 1);
    }
    const who = i.assignedName;
    if (who) { const w = work.get(who) ?? { name: who, open: 0, resolved: 0 }; closed ? w.resolved++ : w.open++; work.set(who, w); }
  }
  hours.sort((a, b) => a - b);
  const mid = Math.floor(hours.length / 2);
  return {
    total: issues.length, reports, duplicates: reports - issues.length, likes, open, resolved: done, urgentOpen, unassignedOpen,
    resolutionRate: issues.length ? Math.round((done / issues.length) * 100) : 0,
    avgHours: hours.length ? hours.reduce((a, b) => a + b, 0) / hours.length : null,
    medianHours: hours.length ? (hours.length % 2 ? hours[mid] : (hours[mid - 1] + hours[mid]) / 2) : null,
    byStatus, byType, trend: [...trend.values()],
    topPlaces: [...places].map(([place, count]) => ({ place, count })).sort((a, b) => b.count - a.count).slice(0, 5),
    workload: [...work.values()].sort((a, b) => b.open - a.open || b.resolved - a.resolved).slice(0, 10),
  };
}

// ---------- CSV export ----------
// A cell that starts with = + - @ can run as a formula in Excel, so text cells get a leading apostrophe.
const cell = (v) => {
  if (v === null || v === undefined) return '';
  let t = v instanceof Date ? v.toISOString() : String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
export function toCsv(issues) {
  const head = ['Title', 'Department', 'Status', 'Priority score', 'Reports', 'Likes', 'Urgent', 'Place', 'District', 'Latitude', 'Longitude', 'Assigned to', 'Reported by', 'Created', 'Resolved'];
  const rows = issues.map((i) => [
    i.title, i.type, i.status, (i.count ?? 1) + (i.likes?.length ?? 0), i.count ?? 1, i.likes?.length ?? 0, i.urgent ? 'yes' : 'no',
    i.place, i.district, i.location?.coordinates?.[1], i.location?.coordinates?.[0], i.assignedName, i.reporterName, i.createdAt, resolvedAtOf(i),
  ]);
  return [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
}

// ---------- Citizens changing their own reports ----------
// The person who created the issue is the first reporter (people whose report was merged in are added after them).
export const ownerOf = (issue) => (issue.reporters?.[0] ? String(issue.reporters[0]) : null);
export const isOwner = (u, issue) => !!u && ownerOf(issue) === String(u._id);

// A creator can edit or delete their own report only while it is still "Submitted" (nobody has started on it),
// and can delete it only if nobody else reported it too. Everyone else can do neither.
export function checkOwnerAction(u, issue, action) {
  const verb = action === 'delete' ? 'deleted' : 'edited';
  if (!isOwner(u, issue)) return { ok: false, code: 403, error: 'You can only change reports that you made yourself.' };
  if (issue.status !== 'submitted') return { ok: false, code: 403, error: `This report is already being handled, so it can no longer be ${verb}.` };
  if (action === 'delete' && (issue.count ?? 1) > 1) return { ok: false, code: 403, error: 'Other people have reported this issue too, so it cannot be deleted.' };
  return { ok: true };
}

// Fields a citizen may change on their report. Only the ones sent are changed.
export function validateEdit(b) {
  const value = {};
  if (b.title !== undefined) {
    const t = String(b.title).trim();
    if (!t || t.length > 120) return { error: 'Enter a title (up to 120 characters).' };
    value.title = t;
  }
  if (b.description !== undefined) {
    const d = String(b.description).trim();
    if (d.length > 1000) return { error: 'The details can be up to 1000 characters.' };
    value.description = d;
  }
  if (b.place !== undefined) {
    const p = String(b.place).trim();
    if (p.length > 80) return { error: 'The landmark can be up to 80 characters.' };
    value.place = p;
  }
  return Object.keys(value).length ? { value } : { error: 'Nothing to change.' };
}