import { useEffect, useState } from 'react';
import { AdvancedMarker, Pin, useMap } from '@vis.gl/react-google-maps';
import exifr from 'exifr';
import { ImagePlus, LocateFixed, Smartphone, X } from 'lucide-react';
import { createIssue } from '../api';
import { TYPES } from '../constants';
import { contains, flyTo, loadGeo, validPos } from '../geo';
import { fromDataUrl, isPhoto, shrink, toDataUrl } from '../photo';
import DistrictMap from './DistrictMap';
import ErrorBoundary from './ErrorBoundary';
import PhoneLink from './PhoneLink';

const deviceLocation = () =>
  new Promise((res) =>
    navigator.geolocation
      ? navigator.geolocation.getCurrentPosition(
          (p) => res(validPos(p.coords.latitude, p.coords.longitude) ? { pos: [p.coords.latitude, p.coords.longitude], source: 'device' } : null),
          () => res(null),
          { enableHighAccuracy: true, timeout: 8000 }
        )
      : res(null)
  );

const DRAFT = 'reportDraft';
const readDraft = (districtId) => {
  try {
    const d = JSON.parse(sessionStorage.getItem(DRAFT));
    if (!d || d.district !== districtId) return null;
    return { ...d, loc: d.loc && validPos(d.loc.pos?.[0], d.loc.pos?.[1]) ? d.loc : null }; // an old or damaged draft must never break the form
  } catch { return null; }
};
const NOTE = { photo: 'Location read from your photo', device: 'Using your current location', phone: "Using your phone's current location", manual: 'Pin placed by you' };

function Picker({ loc, type, onPick }) {
  const map = useMap();
  const [lat, lng] = loc?.pos ?? [];
  const fly = !!loc && loc.source !== 'manual';
  const usable = validPos(lat, lng);
  useEffect(() => { if (map && fly && usable) flyTo(map, lat, lng, 17); }, [map, fly, usable, lat, lng]);
  if (!loc || !usable) return null;
  const t = TYPES[type];
  return (
    <AdvancedMarker position={{ lat, lng }} draggable onDragEnd={(e) => onPick([e.latLng.lat(), e.latLng.lng()])}>
      <Pin background={t.color} borderColor="#fff" glyph={t.icon} scale={1.3} />
    </AdvancedMarker>
  );
}

export default function ReportModal({ district, onClose, onCreated }) {
  const [draft] = useState(() => readDraft(district.id)); // what was typed before a reload, if any
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [photoData, setPhotoData] = useState(draft?.photo ?? null);
  const [loc, setLoc] = useState(draft?.loc ?? null); // { pos: [lat, lng], source: 'photo' | 'device' | 'manual' }
  const [finding, setFinding] = useState(false);
  const [type, setType] = useState(draft?.type ?? 'pothole');
  const [form, setForm] = useState(draft?.form ?? { title: '', place: '', description: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  // Closing on purpose throws the draft away; a reload (a phone restarting the page) keeps it
  const close = () => { sessionStorage.removeItem(DRAFT); onClose(); };
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { sessionStorage.removeItem(DRAFT); onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  // Keep the half-filled form (with the shrunken photo) so a reload does not lose it...
  useEffect(() => {
    const save = (photo) => sessionStorage.setItem(DRAFT, JSON.stringify({ district: district.id, type, form, loc, photo }));
    try { save(photoData); } catch { try { save(null); } catch { /* storage unavailable: no draft */ } }
  }, [district.id, type, form, loc, photoData]);
  // ...and put the photo back after a reload
  useEffect(() => {
    if (!draft?.photo) return;
    let live = true;
    fromDataUrl(draft.photo).then((f) => { if (live) { setFile(f); setPreview(URL.createObjectURL(f)); } }).catch(() => {});
    return () => { live = false; };
  }, [draft]);

  // Location fallback chain: photo EXIF -> device GPS -> manual pin.
  async function takeFile(f) {
    if (!f) return;
    if (!isPhoto(f)) return setError("That file doesn't look like a photo. Please choose a JPG or PNG.");
    setError('');
    setFinding(true);
    try {
      let found = null;
      try {
        const g = await exifr.gps(f); // read the GPS from the original: shrinking removes it
        const lat = Number(g?.latitude), lng = Number(g?.longitude);
        if (validPos(lat, lng)) found = { pos: [lat, lng], source: 'photo' }; // some photos have a GPS section with no real coordinates
      } catch { /* photo has no readable EXIF */ }
      const small = await shrink(f);
      setFile(small);
      setPreview(URL.createObjectURL(small));
      setPhotoData(await toDataUrl(small));
      found ??= await deviceLocation();
      if (found) setLoc(found);
    } catch (e) {
      setError(`Couldn't use that photo (${e.message}). Please try another one.`);
    } finally {
      setFinding(false);
    }
  }

  // A photo (and maybe a location) arrived from the phone through the QR code
  async function takeRemote(r) {
    setPhoneOpen(false); setError('');
    const f = await fromDataUrl(r.photo);
    setFile(f); setPreview(URL.createObjectURL(f)); setPhotoData(r.photo);
    if (r.lat != null && validPos(Number(r.lat), Number(r.lng))) setLoc({ pos: [Number(r.lat), Number(r.lng)], source: r.source === 'phone' ? 'phone' : 'photo' });
  }

  async function submit(e) {
    e.preventDefault();
    if (!loc) return setError('Tap the map to place the pin where the issue is.');
    try {
      if (!contains(await loadGeo(district.boundary), loc.pos[0], loc.pos[1]))
        return setError(`This spot is outside ${district.name} district. Move the pin inside the outlined area.`);
    } catch { /* boundary file missing: skip the check */ }
    setBusy(true);
    setError('');
    const fd = new FormData();
    Object.entries({ ...form, type, district: district.id, lat: loc.pos[0], lng: loc.pos[1] }).forEach(([k, v]) => fd.append(k, v));
    if (file) fd.append('photo', file);
    try {
      const result = await createIssue(fd);
      sessionStorage.removeItem(DRAFT);
      onCreated(result);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal wide" role="dialog" aria-modal="true" aria-labelledby="report-title">
        <form onSubmit={submit}>
          <h2 id="report-title">
            Report an issue
            <button type="button" className="icon" onClick={close} aria-label="Close"><X size={20} /></button>
          </h2>

          <label
            className={`drop${over ? ' on' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); takeFile(e.dataTransfer.files[0]); }}
          >
            <input type="file" accept="image/*" onChange={(e) => takeFile(e.target.files[0])} aria-label="Add a photo" />
            {preview ? (
              <img src={preview} alt="Selected issue" />
            ) : (
              <span>
                <ImagePlus size={28} /><br />Drop a photo or tap to choose<br />
                <small>Photos taken with location on can fill in the spot for you</small>
              </span>
            )}
          </label>

          <button type="button" className="ghost" onClick={() => setPhoneOpen((v) => !v)}><Smartphone size={16} /> Upload from phone</button>
          {phoneOpen && <PhoneLink onPhoto={takeRemote} />}

          <div className="types" role="group" aria-label="Issue type">
            {Object.entries(TYPES).map(([k, t]) => (
              <button type="button" key={k} className="chip" aria-pressed={type === k} onClick={() => setType(k)}>{t.icon} {t.label}</button>
            ))}
          </div>

          <label className="field">Title
            <input required maxLength={120} value={form.title} onChange={set('title')} placeholder="Large pothole on the main road" />
          </label>
          <label className="field">Nearby landmark (optional)
            <input maxLength={80} value={form.place} onChange={set('place')} placeholder="Near College Gate" />
          </label>
          <label className="field">Details (optional)
            <textarea rows={3} maxLength={1000} value={form.description} onChange={set('description')} />
          </label>

          {error && <p className="err" role="alert">{error}</p>}
          <button className="primary" disabled={busy}>{busy ? 'Submitting…' : 'Submit report'}</button>
        </form>

        <div className="pick">
          <p className="hint" aria-live="polite">
            {finding ? 'Finding location…' : loc ? `${NOTE[loc.source]}. Drag the pin or tap the map to adjust.` : 'Tap the map to place the pin.'}
          </p>
          <button type="button" className="locate" onClick={async () => {
            setFinding(true);
            const l = await deviceLocation();
            if (l) setLoc(l);
            setFinding(false);
          }}><LocateFixed size={16} /> Use my location</button>
          <ErrorBoundary label="The small map" onReset={() => setLoc(null)}>
            <DistrictMap district={district} fit={false} onClick={(e) => e.detail.latLng && setLoc({ pos: [e.detail.latLng.lat, e.detail.latLng.lng], source: 'manual' })}>
            <Picker loc={loc} type={type} onPick={(pos) => setLoc({ pos, source: 'manual' })} />
          </DistrictMap>
          </ErrorBoundary>
        </div>
      </div>
    </div>
  );
}