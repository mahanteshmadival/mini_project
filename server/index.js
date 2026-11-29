import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import multer from 'multer';
import sharp from 'sharp';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

import {
  TYPES, STATUSES, ROLES, DUP_RADIUS_M, shape, canChangeStatus, canWork, canSeeInternal, validateReport, nearbyBox, mergeDecision, parseLatLng,
  validateNewUser, validateUserEdit, clampRadius, computeStats, toCsv, checkOwnerAction, validateEdit,
} from './rules.js';
import { applyStatus, applyAssign, applyTransfer, applyUrgent } from './work.js';
import { createPhoneSessions } from './phoneSessions.js';

const SECRET = process.env.JWT_SECRET ?? 'dev-secret-change-me';
const Id = mongoose.Schema.Types.ObjectId;

const User = mongoose.model('User', new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  hash: { type: String, required: true },
  role: { type: String, enum: ROLES, default: 'citizen' },
  department: { type: String, enum: TYPES }, // heads and officers: the issue type they work on
  active: { type: Boolean, default: true },  // false = cannot sign in (account kept so history still shows the name)
  mustChangePassword: { type: Boolean, default: false },
}, { timestamps: true }));

const issueSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, trim: true, maxlength: 1000 },
  place: { type: String, trim: true, maxlength: 80 },
  type: { type: String, enum: TYPES, required: true },
  status: { type: String, enum: STATUSES, default: 'submitted' },
  district: { type: String, required: true, index: true },
  image: String,
  photos: [String],                    // extra photos from people who reported the same issue
  count: { type: Number, default: 1 }, // how many people reported it
  reporters: [Id],
  likes: [Id],
  reporterName: String,
  history: [{ status: String, by: String, note: String, at: { type: Date, default: Date.now } }],
  urgent: { type: Boolean, default: false },   // flagged by the department head or an admin
  assignedTo: Id,
  assignedName: String,
  resolvedAt: Date,
  resolutionImage: String,                      // "after" photo added when the work is done
  notes: [{ by: String, role: String, text: { type: String, maxlength: 600 }, internal: { type: Boolean, default: true }, at: { type: Date, default: Date.now } }],
  location: { type: { type: String, enum: ['Point'], default: 'Point' }, coordinates: { type: [Number], required: true } },
}, { timestamps: true });
issueSchema.index({ location: '2dsphere' });
issueSchema.index({ type: 1, status: 1 });
issueSchema.index({ assignedTo: 1 });
const Issue = mongoose.model('Issue', issueSchema);

// Everything departments and admins do is written here (who, what, when)
const Audit = mongoose.model('Audit', new mongoose.Schema({
  at: { type: Date, default: Date.now, index: true },
  by: String, byId: Id, role: String,
  action: String, issueId: Id, issueTitle: String,
  department: String, // which department's head can see this line (admins see all)
  detail: String,
}));
const Setting = mongoose.model('Setting', new mongoose.Schema({ key: { type: String, unique: true }, dupRadius: Number }));
let dupRadius = DUP_RADIUS_M; // admin can change it in Settings

fs.mkdirSync('uploads', { recursive: true });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 }, fileFilter: (_r, f, cb) => cb(null, f.mimetype.startsWith('image/')) });
// Re-encoding drops EXIF (including GPS) so public photos don't leak location data.
const savePhoto = async (buffer) => {
  const name = `${crypto.randomUUID()}.jpg`;
  await sharp(buffer).rotate().resize({ width: 1280, withoutEnlargement: true }).jpeg({ quality: 80 }).toFile(path.join('uploads', name));
  return `/uploads/${name}`;
};
const unlinkPhoto = (p) => (p ? fs.promises.unlink(path.join('uploads', path.basename(p))).catch(() => {}) : undefined);
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

const auth = (required = true) => wrap(async (req, res, next) => {
  try {
    const t = req.get('authorization')?.replace('Bearer ', '');
    if (t) { const u = await User.findById(jwt.verify(t, SECRET).id); if (u && u.active !== false) req.user = u; }
  } catch { /* bad or expired token = signed out */ }
  if (required && !req.user) return res.status(401).json({ error: 'Please sign in first.' });
  next();
});
const session = (u) => ({ token: jwt.sign({ id: u._id }, SECRET, { expiresIn: '7d' }), user: { id: u._id, name: u.name, role: u.role, department: u.department, mustChangePassword: !!u.mustChangePassword } });

const app = express();
app.use(cors(), express.json());
app.use('/uploads', express.static('uploads', { maxAge: '7d' }));
for (const p of ['id', 'noteId']) app.param(p, (_req, res, next, v) => (mongoose.isValidObjectId(v) ? next() : res.sendStatus(404)));

app.post('/api/auth/register', wrap(async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || (password ?? '').length < 6) return res.status(400).json({ error: 'A name, an email and a password of 6+ characters are required.' });
  if (await User.exists({ email: String(email).toLowerCase() })) return res.status(409).json({ error: 'That email is already registered.' });
  res.status(201).json(session(await User.create({ name: String(name), email: String(email), hash: await bcrypt.hash(String(password), 10) })));
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  const u = await User.findOne({ email: String(req.body.email ?? '').toLowerCase() });
  if (!u || !(await bcrypt.compare(String(req.body.password ?? ''), u.hash))) return res.status(401).json({ error: 'Wrong email or password.' });
  if (u.active === false) return res.status(403).json({ error: 'This account has been deactivated. Contact an administrator.' });
  res.json(session(u));
}));

// Fresh role/department (they can change while someone stays signed in)
app.get('/api/auth/me', auth(), (req, res) => res.json({ user: session(req.user).user }));

app.post('/api/auth/password', auth(), wrap(async (req, res) => {
  const next = String(req.body.next ?? '');
  if (!(await bcrypt.compare(String(req.body.current ?? ''), req.user.hash))) return res.status(400).json({ error: 'Your current password is not right.' });
  if (next.length < 6) return res.status(400).json({ error: 'The new password needs at least 6 characters.' });
  req.user.hash = await bcrypt.hash(next, 10); req.user.mustChangePassword = false;
  await req.user.save();
  res.json(session(req.user));
}));

// Only this district's issues, highest priority first
app.get('/api/issues', auth(false), wrap(async (req, res) => {
  const docs = await Issue.find({ district: String(req.query.district ?? '') }).limit(1000);
  const uid = req.user && String(req.user._id);
  res.json(docs.map((d) => shape(d, uid, { manage: canSeeInternal(req.user, d) })).sort((a, b) => b.score - a.score || new Date(b.createdAt) - new Date(a.createdAt)));
}));

app.post('/api/issues', auth(), upload.single('photo'), wrap(async (req, res) => {
  const { error, value } = validateReport(req.body);
  if (error) return res.status(400).json({ error });
  const { lat, lng, district, type } = value;
  const me = req.user._id, uid = String(me);

  const image = req.file ? await savePhoto(req.file.buffer) : undefined;
  const dropImage = () => unlinkPhoto(image);

  // Duplicate check: open issues of the same district and type near this spot, then the closest one within DUP_RADIUS_M
  const box = nearbyBox(lat, lng, dupRadius);
  const candidates = await Issue.find({
    district, type, status: { $nin: ['resolved', 'closed'] },
    'location.coordinates.0': { $gte: box.minLng, $lte: box.maxLng },
    'location.coordinates.1': { $gte: box.minLat, $lte: box.maxLat },
  });
  const d = mergeDecision(candidates, lat, lng, uid, dupRadius);
  if (d.action === 'merge') {
    // Atomic: the filter makes sure one person is only ever counted once, even on a double click
    const updated = await Issue.findOneAndUpdate(
      { _id: d.target._id, reporters: { $ne: me } },
      { $inc: { count: 1 }, $push: { reporters: me, ...(image && { photos: image }) } },
      { new: true }
    );
    if (!updated) await dropImage();
    return res.json({ merged: true, already: !updated, issue: shape(updated ?? d.target, uid) });
  }

  const issue = await Issue.create({
    title: value.title, description: value.description, place: value.place, type, district, image,
    reporterName: req.user.name, reporters: [me],
    history: [{ status: 'submitted', by: req.user.name }], location: { type: 'Point', coordinates: [lng, lat] },
  });
  res.status(201).json({ merged: false, already: false, issue: shape(issue, uid) });
}));

// Like / unlike (one like per person)
app.post('/api/issues/:id/like', auth(), wrap(async (req, res) => {
  const me = req.user._id;
  const liked = await Issue.exists({ _id: req.params.id, likes: me });
  const issue = await Issue.findByIdAndUpdate(req.params.id, liked ? { $pull: { likes: me } } : { $addToSet: { likes: me } }, { new: true });
  issue ? res.json(shape(issue, String(me))) : res.sendStatus(404);
}));

// =====================  Departments and admin  =====================
const staff = (...roles) => [auth(), (req, res, next) => (roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'You do not have access to this.' }))];
const out = (req, issue) => shape(issue, String(req.user._id), { manage: canSeeInternal(req.user, issue) });
const auditRow = (user, action, issue, detail = '', department) => ({
  by: user.name, byId: user._id, role: user.role, action, issueId: issue?._id, issueTitle: issue?.title,
  department: department ?? issue?.type ?? user.department, detail,
});
const audit = (...a) => Audit.create(auditRow(...a)).catch((e) => console.error('audit', e));
const fail = (res, r) => res.status(r.code ?? 400).json({ error: r.error });
const find = async (req, res) => { const i = await Issue.findById(req.params.id); if (!i) res.sendStatus(404); return i; };
const STATUS_NAME = { submitted: 'Submitted', review: 'Under review', assigned: 'Assigned', resolved: 'Resolved', closed: 'Closed' };

// Change the status (an optional note is shown to the public in the timeline)
app.patch('/api/issues/:id/status', auth(), wrap(async (req, res) => {
  const issue = await find(req, res); if (!issue) return;
  const r = applyStatus(issue, req.user, req.body.status, req.body.note);
  if (r.error) return fail(res, r);
  if (r.changed) { await issue.save(); await audit(req.user, 'status', issue, `Set to ${STATUS_NAME[issue.status]}`); }
  res.json(out(req, issue));
}));

// Give the issue to an officer of the department (officerId null = remove the assignee)
app.patch('/api/issues/:id/assign', auth(), wrap(async (req, res) => {
  const issue = await find(req, res); if (!issue) return;
  const { officerId } = req.body;
  if (officerId && !mongoose.isValidObjectId(officerId)) return res.status(400).json({ error: 'Pick a team member.' });
  const officer = officerId ? await User.findById(officerId) : null;
  if (officerId && !officer) return res.status(400).json({ error: 'That person no longer exists.' });
  const r = applyAssign(issue, req.user, officer);
  if (r.error) return fail(res, r);
  if (r.changed) { await issue.save(); await audit(req.user, 'assign', issue, officer ? `Assigned to ${officer.name}` : 'Assignee removed'); }
  res.json(out(req, issue));
}));

app.patch('/api/issues/:id/urgent', auth(), wrap(async (req, res) => {
  const issue = await find(req, res); if (!issue) return;
  const r = applyUrgent(issue, req.user, !!req.body.urgent);
  if (r.error) return fail(res, r);
  if (r.changed) { await issue.save(); await audit(req.user, 'urgent', issue, issue.urgent ? 'Flagged as urgent' : 'Urgent flag removed'); }
  res.json(out(req, issue));
}));

// Reported under the wrong type? Send it to the right department
app.patch('/api/issues/:id/transfer', auth(), wrap(async (req, res) => {
  const issue = await find(req, res); if (!issue) return;
  const from = issue.type, r = applyTransfer(issue, req.user, req.body.type);
  if (r.error) return fail(res, r);
  if (r.changed) { await issue.save(); await audit(req.user, 'transfer', issue, `Moved from ${from} to ${issue.type}`, from); await audit(req.user, 'transfer', issue, `Received from ${from}`, issue.type); }
  res.json(out(req, issue));
}));

// Notes: internal (department only, the default) or public (shown to everyone in the timeline)
app.post('/api/issues/:id/notes', auth(), wrap(async (req, res) => {
  const issue = await find(req, res); if (!issue) return;
  if (!canSeeInternal(req.user, issue)) return res.status(403).json({ error: `Only the ${issue.type} department can add notes.` });
  const text = String(req.body.text ?? '').trim().slice(0, 600);
  if (!text) return res.status(400).json({ error: 'Write a note first.' });
  if (issue.notes.length >= 200) return res.status(400).json({ error: 'This issue has too many notes.' });
  const internal = req.body.internal !== false;
  issue.notes.push({ by: req.user.name, role: req.user.role, text, internal });
  await issue.save();
  await audit(req.user, 'note', issue, internal ? 'Internal note' : 'Public update');
  res.status(201).json(out(req, issue));
}));
app.delete('/api/issues/:id/notes/:noteId', auth(), wrap(async (req, res) => {
  const issue = await find(req, res); if (!issue) return;
  const n = issue.notes.id(req.params.noteId);
  if (!n) return res.sendStatus(404);
  if (!canChangeStatus(req.user, issue) && n.by !== req.user.name) return res.status(403).json({ error: 'You can only delete your own notes.' });
  issue.notes.pull(req.params.noteId);
  await issue.save();
  res.json(out(req, issue));
}));

// "After" photo: proof that the work was done
app.post('/api/issues/:id/after-photo', auth(),
  wrap(async (req, res, next) => {
    const issue = await find(req, res); if (!issue) return;
    if (!canWork(req.user, issue)) return res.status(403).json({ error: 'Only the assigned officer or the department head can add a photo.' });
    req.issue = issue; next();
  }),
  upload.single('photo'),
  wrap(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Please choose a photo.' });
    const issue = req.issue, old = issue.resolutionImage;
    try { issue.resolutionImage = await savePhoto(req.file.buffer); } catch { return res.status(400).json({ error: 'That file could not be read as a photo.' }); }
    await issue.save();
    await unlinkPhoto(old);
    await audit(req.user, 'photo', issue, 'Added an after photo');
    res.json(out(req, issue));
  }));

// Edit your own report (title, landmark, details), only while it is still "Submitted"
app.patch('/api/issues/:id', auth(), wrap(async (req, res) => {
  const issue = await find(req, res); if (!issue) return;
  const ok = checkOwnerAction(req.user, issue, 'edit');
  if (!ok.ok) return res.status(ok.code).json({ error: ok.error });
  const v = validateEdit(req.body);
  if (v.error) return res.status(400).json({ error: v.error });
  Object.assign(issue, v.value);
  await issue.save();
  res.json(out(req, issue));
}));

// Delete a report. The person who made it can, while it is still "Submitted" and nobody else reported it.
// An admin can delete any report (spam, bad reports).
app.delete('/api/issues/:id', auth(), wrap(async (req, res) => {
  const issue = await find(req, res); if (!issue) return;
  const admin = req.user.role === 'admin';
  if (!admin) {
    const ok = checkOwnerAction(req.user, issue, 'delete');
    if (!ok.ok) return res.status(ok.code).json({ error: ok.error });
  }
  await issue.deleteOne();
  await Promise.all([issue.image, issue.resolutionImage, ...(issue.photos ?? [])].map(unlinkPhoto));
  await audit(req.user, 'delete', issue, admin ? 'Deleted the report' : 'Deleted by the person who reported it');
  res.json({ ok: true });
}));

// Bulk: the same change on up to 100 issues. Each issue is checked on its own, so some can be skipped.
app.post('/api/issues/bulk', auth(), wrap(async (req, res) => {
  const { action } = req.body;
  const ids = [...new Set((Array.isArray(req.body.ids) ? req.body.ids : []).map(String))].filter((x) => mongoose.isValidObjectId(x)).slice(0, 100);
  if (!ids.length) return res.status(400).json({ error: 'Select at least one issue.' });
  if (!['status', 'assign', 'urgent'].includes(action)) return res.status(400).json({ error: 'Unknown action.' });
  let officer = null;
  if (action === 'assign' && req.body.officerId) {
    if (!mongoose.isValidObjectId(req.body.officerId) || !(officer = await User.findById(req.body.officerId))) return res.status(400).json({ error: 'Pick a team member.' });
  }
  const updated = [], skipped = [], rows = [];
  for (const issue of await Issue.find({ _id: { $in: ids } })) {
    const r = action === 'status' ? applyStatus(issue, req.user, req.body.status, req.body.note)
      : action === 'assign' ? applyAssign(issue, req.user, officer)
      : applyUrgent(issue, req.user, !!req.body.urgent);
    if (r.error) { skipped.push({ id: issue._id, title: issue.title, reason: r.error }); continue; }
    if (r.changed) {
      try { await issue.save(); } catch { skipped.push({ id: issue._id, title: issue.title, reason: 'Changed by someone else, try again.' }); continue; }
      rows.push(auditRow(req.user, action, issue, `${action === 'status' ? `Set to ${STATUS_NAME[issue.status]}` : action === 'assign' ? (officer ? `Assigned to ${officer.name}` : 'Assignee removed') : issue.urgent ? 'Flagged as urgent' : 'Urgent flag removed'} (bulk)`));
    }
    updated.push(out(req, issue));
  }
  if (rows.length) await Audit.insertMany(rows).catch((e) => console.error('audit', e));
  res.json({ updated, skipped });
}));

// ---- People: admin manages everyone, a head manages the officers of their own department
const userOut = (u, open = 0) => ({ id: u._id, name: u.name, email: u.email, role: u.role, department: u.department ?? null, active: u.active !== false, mustChangePassword: !!u.mustChangePassword, createdAt: u.createdAt, open });
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const RANK = { admin: 0, head: 1, officer: 2, citizen: 3 };

app.get('/api/users', ...staff('admin', 'head'), wrap(async (req, res) => {
  const q = {};
  if (req.user.role === 'head') { q.department = req.user.department; q.role = { $in: ['officer', 'head'] }; }
  else {
    if (req.query.role === 'staff') q.role = { $in: ['officer', 'head', 'admin'] };
    else if (ROLES.includes(req.query.role)) q.role = req.query.role;
    if (TYPES.includes(req.query.department)) q.department = req.query.department;
  }
  const text = String(req.query.q ?? '').trim().slice(0, 60);
  if (text) q.$or = [{ name: new RegExp(esc(text), 'i') }, { email: new RegExp(esc(text), 'i') }];
  const users = await User.find(q).limit(500);
  const busy = new Map((await Issue.aggregate([
    { $match: { assignedTo: { $in: users.map((u) => u._id) }, status: { $nin: ['resolved', 'closed'] } } },
    { $group: { _id: '$assignedTo', n: { $sum: 1 } } },
  ])).map((x) => [String(x._id), x.n]));
  res.json(users.sort((a, b) => RANK[a.role] - RANK[b.role] || a.name.localeCompare(b.name)).map((u) => userOut(u, busy.get(String(u._id)) ?? 0)));
}));

app.post('/api/users', ...staff('admin', 'head'), wrap(async (req, res) => {
  const { error, value } = validateNewUser(req.user, req.body);
  if (error) return res.status(400).json({ error });
  if (await User.exists({ email: value.email })) return res.status(409).json({ error: 'That email is already registered.' });
  const { password, ...rest } = value;
  const u = await User.create({ ...rest, hash: await bcrypt.hash(password, 10), mustChangePassword: true });
  await audit(req.user, 'user.create', null, `Created ${u.role} account for ${u.name}`, u.department);
  res.status(201).json(userOut(u));
}));

// Stop giving work to someone who left the role: their open issues go back to the department's queue
const releaseWork = async (id) => {
  await Issue.updateMany({ assignedTo: id, status: 'assigned' }, {
    $set: { status: 'review' }, $unset: { assignedTo: '', assignedName: '' },
    $push: { history: { status: 'review', by: 'System', note: 'The assignee left this role, so the issue is waiting for a new assignee', at: new Date() } },
  });
  await Issue.updateMany({ assignedTo: id, status: { $nin: ['resolved', 'closed'] } }, { $unset: { assignedTo: '', assignedName: '' } });
};

app.patch('/api/users/:id', ...staff('admin', 'head'), wrap(async (req, res) => {
  const target = await User.findById(req.params.id);
  if (!target) return res.sendStatus(404);
  const v = validateUserEdit(req.user, target, req.body);
  if (v.error) return res.status(v.code ?? 400).json({ error: v.error });
  const { password, department, ...rest } = v.value;
  if (target.role === 'admin' && ((rest.role && rest.role !== 'admin') || rest.active === false) &&
      !(await User.exists({ role: 'admin', active: { $ne: false }, _id: { $ne: target._id } })))
    return res.status(400).json({ error: 'There must always be at least one active admin.' });
  const before = { dept: target.department, role: target.role };
  Object.assign(target, rest);
  if (department !== undefined) target.department = department ?? undefined;
  if (password) { target.hash = await bcrypt.hash(password, 10); target.mustChangePassword = String(target._id) !== String(req.user._id); }
  await target.save();
  const eligible = target.active !== false && ['officer', 'head'].includes(target.role);
  if (!eligible || before.dept !== target.department) await releaseWork(target._id);
  const bits = [rest.name && 'name', rest.role && `role ${target.role}`, department !== undefined && 'department', rest.active !== undefined && (rest.active ? 'activated' : 'deactivated'), password && 'password reset'].filter(Boolean);
  await audit(req.user, 'user.update', null, `${target.name}: ${bits.join(', ') || 'no change'}`, target.department ?? before.dept);
  res.json(userOut(target));
}));

// ---- Settings (admin)
app.get('/api/admin/settings', ...staff('admin'), (_req, res) => res.json({ dupRadius }));
app.put('/api/admin/settings', ...staff('admin'), wrap(async (req, res) => {
  const r = clampRadius(req.body.dupRadius);
  if (r === null) return res.status(400).json({ error: 'The duplicate radius must be between 10 and 500 metres.' });
  dupRadius = r;
  await Setting.updateOne({ key: 'main' }, { $set: { dupRadius: r } }, { upsert: true });
  await audit(req.user, 'settings', null, `Duplicate radius set to ${r} m`);
  res.json({ dupRadius });
}));

// ---- Overview numbers and export. Admin: everything (optionally one district or department).
// A head: their department. An officer: only what is assigned to them.
const scope = (req) => {
  const u = req.user, f = {}, d = String(req.query.district ?? '');
  if (/^[a-z0-9-]+$/.test(d)) f.district = d;
  if (u.role === 'admin') { if (TYPES.includes(req.query.type)) f.type = req.query.type; }
  else { f.type = u.department; if (u.role === 'officer') f.assignedTo = u._id; }
  return f;
};
app.get('/api/stats', ...staff('admin', 'head', 'officer'), wrap(async (req, res) => {
  const docs = await Issue.find(scope(req)).select('type status count likes createdAt updatedAt resolvedAt history place assignedName assignedTo urgent').limit(5000).lean();
  res.json({ ...computeStats(docs), capped: docs.length >= 5000 });
}));
app.get('/api/export', ...staff('admin', 'head', 'officer'), wrap(async (req, res) => {
  const f = scope(req);
  if (STATUSES.includes(req.query.status)) f.status = req.query.status;
  const docs = await Issue.find(f).sort({ createdAt: -1 }).limit(10000).lean();
  await audit(req.user, 'export', null, `Exported ${docs.length} issues`);
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="civictrack-issues.csv"' });
  res.send('\ufeff' + toCsv(docs));
}));

// ---- Activity log (admin: everything, head: own department)
const ACTIONS = ['status', 'assign', 'urgent', 'transfer', 'note', 'photo', 'delete', 'export', 'user.create', 'user.update', 'settings'];
app.get('/api/audit', ...staff('admin', 'head'), wrap(async (req, res) => {
  const q = {};
  if (req.user.role === 'head') q.department = req.user.department;
  if (ACTIONS.includes(req.query.action)) q.action = req.query.action;
  const before = Date.parse(req.query.before);
  if (Number.isFinite(before)) q.at = { $lt: new Date(before) };
  const rows = await Audit.find(q).sort({ at: -1 }).limit(51).lean();
  res.json({ rows: rows.slice(0, 50), more: rows.length > 50 });
}));

// ---- Upload from phone: the computer shows a QR code, the phone sends a photo (and maybe a location) to a one-time link
const phone = createPhoneSessions();
const EXPIRED = 'This link has expired. Scan a new QR code on your computer.';
app.post('/api/phone-sessions', auth(), (req, res) => {
  const token = phone.create(String(req.user._id));
  token ? res.status(201).json({ token }) : res.status(429).json({ error: 'Too many open phone links. Try again in a few minutes.' });
});
// No login on the phone: the one-time code in the link is the permission
app.post('/api/phone-sessions/:token/photo',
  (req, res, next) => (phone.exists(req.params.token) ? next() : res.status(404).json({ error: EXPIRED })), // check before reading the upload
  upload.single('photo'),
  wrap(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Please choose a photo.' });
    let photo;
    try { photo = (await sharp(req.file.buffer).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer()).toString('base64'); }
    catch { return res.status(400).json({ error: 'That file could not be read as a photo.' }); }
    const r = phone.attach(req.params.token, { photo, pos: parseLatLng(req.body), source: req.body.source === 'phone' ? 'phone' : 'photo' });
    if (r === 'expired') return res.status(404).json({ error: EXPIRED });
    if (r === 'used') return res.status(409).json({ error: 'A photo was already sent with this link.' });
    res.json({ ok: true });
  })
);
app.get('/api/phone-sessions/:token', auth(), (req, res) => {
  const r = phone.take(req.params.token, String(req.user._id));
  if (r.status === 'expired') return res.status(404).json({ error: EXPIRED });
  if (r.status === 'waiting') return res.json({ status: 'waiting' });
  res.json({ status: 'ready', photo: `data:image/jpeg;base64,${r.photo}`, lat: r.pos?.lat ?? null, lng: r.pos?.lng ?? null, source: r.source });
});

app.use((err, _req, res, _next) => {
  if (err.code === 11000) return res.status(409).json({ error: 'That email is already registered.' }); // two sign-ups at the same moment
  if (err.name === 'VersionError') return res.status(409).json({ error: 'Someone else just changed this issue. Reload and try again.' });
  const bad = err.name === 'ValidationError' || err instanceof multer.MulterError || err.type === 'entity.parse.failed';
  if (!bad) console.error(err);
  res.status(bad ? 400 : 500).json({ error: bad ? err.message : 'Something went wrong on the server.' });
});

await mongoose.connect(process.env.MONGO_URI ?? 'mongodb://127.0.0.1:27017/civictrack');
dupRadius = (await Setting.findOne({ key: 'main' }).lean())?.dupRadius ?? DUP_RADIUS_M;

// Staff accounts are created once: admin@civic.local and <type>@civic.local (for example pothole@civic.local)
const cap = (s) => s[0].toUpperCase() + s.slice(1);
if (!process.env.STAFF_PASSWORD || !process.env.JWT_SECRET) console.warn('Set STAFF_PASSWORD and JWT_SECRET in server/.env before sharing this app.');
const hash = await bcrypt.hash(process.env.STAFF_PASSWORD ?? 'ChangeMe123', 10);
for (const [email, name, role, department] of [['admin@civic.local', 'Admin', 'admin'], ...TYPES.map((t) => [`${t}@civic.local`, `${cap(t)} department head`, 'head', t])])
  await User.updateOne({ email }, { $setOnInsert: { name, role, hash, active: true, mustChangePassword: true, ...(department && { department }) } }, { upsert: true });

const port = process.env.PORT ?? 5000;
app.listen(port, () => console.log(`API on http://localhost:${port}`));