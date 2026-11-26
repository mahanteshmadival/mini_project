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

import { TYPES, STATUSES, shape, canChangeStatus, validateReport, nearbyBox, mergeDecision, parseLatLng } from './rules.js';
import { createPhoneSessions } from './phoneSessions.js';

const SECRET = process.env.JWT_SECRET ?? 'dev-secret-change-me';
const Id = mongoose.Schema.Types.ObjectId;

const User = mongoose.model('User', new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  hash: { type: String, required: true },
  role: { type: String, enum: ['citizen', 'head', 'admin'], default: 'citizen' },
  department: { type: String, enum: TYPES }, // heads only: the issue type they are responsible for
}));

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
  history: [{ status: String, by: String, at: { type: Date, default: Date.now } }],
  location: { type: { type: String, enum: ['Point'], default: 'Point' }, coordinates: { type: [Number], required: true } },
}, { timestamps: true });
issueSchema.index({ location: '2dsphere' });
const Issue = mongoose.model('Issue', issueSchema);

fs.mkdirSync('uploads', { recursive: true });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 }, fileFilter: (_r, f, cb) => cb(null, f.mimetype.startsWith('image/')) });
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

const auth = (required = true) => wrap(async (req, res, next) => {
  try {
    const t = req.get('authorization')?.replace('Bearer ', '');
    if (t) req.user = await User.findById(jwt.verify(t, SECRET).id);
  } catch { /* bad or expired token = signed out */ }
  if (required && !req.user) return res.status(401).json({ error: 'Please sign in first.' });
  next();
});
const session = (u) => ({ token: jwt.sign({ id: u._id }, SECRET, { expiresIn: '7d' }), user: { id: u._id, name: u.name, role: u.role, department: u.department } });

const app = express();
app.use(cors(), express.json());
app.use('/uploads', express.static('uploads', { maxAge: '7d' }));
app.param('id', (_req, res, next, id) => (mongoose.isValidObjectId(id) ? next() : res.sendStatus(404)));

app.post('/api/auth/register', wrap(async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || (password ?? '').length < 6) return res.status(400).json({ error: 'A name, an email and a password of 6+ characters are required.' });
  if (await User.exists({ email: String(email).toLowerCase() })) return res.status(409).json({ error: 'That email is already registered.' });
  res.status(201).json(session(await User.create({ name: String(name), email: String(email), hash: await bcrypt.hash(String(password), 10) })));
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  const u = await User.findOne({ email: String(req.body.email ?? '').toLowerCase() });
  if (!u || !(await bcrypt.compare(String(req.body.password ?? ''), u.hash))) return res.status(401).json({ error: 'Wrong email or password.' });
  res.json(session(u));
}));

// Only this district's issues, highest priority first
app.get('/api/issues', auth(false), wrap(async (req, res) => {
  const docs = await Issue.find({ district: String(req.query.district ?? '') }).limit(1000);
  const uid = req.user && String(req.user._id);
  res.json(docs.map((d) => shape(d, uid)).sort((a, b) => b.score - a.score || new Date(b.createdAt) - new Date(a.createdAt)));
}));

app.post('/api/issues', auth(), upload.single('photo'), wrap(async (req, res) => {
  const { error, value } = validateReport(req.body);
  if (error) return res.status(400).json({ error });
  const { lat, lng, district, type } = value;
  const me = req.user._id, uid = String(me);

  let image;
  if (req.file) {
    const name = `${crypto.randomUUID()}.jpg`;
    // Re-encoding drops EXIF (including GPS) so public photos don't leak location data.
    await sharp(req.file.buffer).rotate().resize({ width: 1280, withoutEnlargement: true }).jpeg({ quality: 80 }).toFile(path.join('uploads', name));
    image = `/uploads/${name}`;
  }
  const dropImage = () => image && fs.promises.unlink(path.join('uploads', path.basename(image))).catch(() => {});

  // Duplicate check: open issues of the same district and type near this spot, then the closest one within DUP_RADIUS_M
  const box = nearbyBox(lat, lng);
  const candidates = await Issue.find({
    district, type, status: { $nin: ['resolved', 'closed'] },
    'location.coordinates.0': { $gte: box.minLng, $lte: box.maxLng },
    'location.coordinates.1': { $gte: box.minLat, $lte: box.maxLat },
  });
  const d = mergeDecision(candidates, lat, lng, uid);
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

// Only the head of the matching department (or an admin) can change the status
app.patch('/api/issues/:id/status', auth(), wrap(async (req, res) => {
  const issue = await Issue.findById(req.params.id);
  if (!issue) return res.sendStatus(404);
  if (!canChangeStatus(req.user, issue)) return res.status(403).json({ error: `Only the ${issue.type} department head can change this status.` });
  if (!STATUSES.includes(req.body.status)) return res.status(400).json({ error: 'Unknown status' });
  if (issue.status === req.body.status) return res.json(shape(issue, String(req.user._id)));
  issue.status = req.body.status;
  issue.history.push({ status: issue.status, by: req.user.name });
  await issue.save();
  res.json(shape(issue, String(req.user._id)));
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
  const bad = err.name === 'ValidationError' || err instanceof multer.MulterError || err.type === 'entity.parse.failed';
  if (!bad) console.error(err);
  res.status(bad ? 400 : 500).json({ error: bad ? err.message : 'Something went wrong on the server.' });
});

await mongoose.connect(process.env.MONGO_URI ?? 'mongodb://127.0.0.1:27017/civictrack');

// Staff accounts are created once: admin@civic.local and <type>@civic.local (for example pothole@civic.local)
const cap = (s) => s[0].toUpperCase() + s.slice(1);
if (!process.env.STAFF_PASSWORD || !process.env.JWT_SECRET) console.warn('Set STAFF_PASSWORD and JWT_SECRET in server/.env before sharing this app.');
const hash = await bcrypt.hash(process.env.STAFF_PASSWORD ?? 'ChangeMe123', 10);
for (const [email, name, role, department] of [['admin@civic.local', 'Admin', 'admin'], ...TYPES.map((t) => [`${t}@civic.local`, `${cap(t)} department head`, 'head', t])])
  await User.updateOne({ email }, { $setOnInsert: { name, role, hash, ...(department && { department }) } }, { upsert: true });

const port = process.env.PORT ?? 5000;
app.listen(port, () => console.log(`API on http://localhost:${port}`));
