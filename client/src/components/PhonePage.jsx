import { useState } from 'react';
import exifr from 'exifr';
import { Camera, CheckCircle2, MapPin } from 'lucide-react';
import { parseCoords, validPos } from '../geo';
import { isPhoto, shrink } from '../photo';

// The page the phone opens after scanning the QR code. No login and no map: just a photo and, if known, its location.
export default function PhonePage({ token }) {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [pos, setPos] = useState(null); // { lat, lng, source: 'photo' | 'phone', pasted? }
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [done, setDone] = useState(false);

  async function choose(f) {
    if (!f) return;
    if (!isPhoto(f)) return setMsg("That file doesn't look like a photo.");
    setMsg(''); setPos(null); setBusy(true);
    try {
      let g = null;
      try { g = await exifr.gps(f); } catch { /* no location stored in this photo */ } // read from the ORIGINAL: shrinking removes it
      const small = await shrink(f);
      setFile(small); setPreview(URL.createObjectURL(small));
      const lat = Number(g?.latitude), lng = Number(g?.longitude);
      if (validPos(lat, lng)) setPos({ lat, lng, source: 'photo' }); // some photos have a GPS section with no real coordinates
    } catch (e) {
      setMsg(`Couldn't use that photo (${e.message}). Please try another one.`);
    } finally { setBusy(false); }
  }

  // The Gallery shows the photo's coordinates under Details: paste them here when the picker has removed them from the file
  const useTyped = () => {
    const c = parseCoords(typed);
    if (!c) return setMsg(`Couldn't read those coordinates. Copy them as the Gallery shows them, for example 13°0'33.1"N, 76°7'12.8"E or 13.0092, 76.1202.`);
    setMsg(''); setPos({ ...c, source: 'photo', pasted: true });
  };

  const useHere = () => {
    if (!navigator.geolocation) return setMsg('This browser cannot share its location.');
    navigator.geolocation.getCurrentPosition(
      (p) => { setMsg(''); setPos({ lat: p.coords.latitude, lng: p.coords.longitude, source: 'phone' }); },
      () => setMsg("Couldn't get this phone's location. It needs your permission and an https address."),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  async function send() {
    setBusy(true); setMsg('');
    const fd = new FormData();
    fd.append('photo', file);
    if (pos) { fd.append('lat', pos.lat); fd.append('lng', pos.lng); fd.append('source', pos.source); }
    try {
      const r = await fetch(`/api/phone-sessions/${token}/photo`, { method: 'POST', body: fd });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Upload failed');
      setDone(true);
    } catch (e) { setMsg(e.message); setBusy(false); }
  }

  return (
    <main className="phone">
      <h1>Send a photo to your computer</h1>
      {done ? (
        <div className="phone-done"><CheckCircle2 size={48} /><p>Sent! Go back to your computer to finish the report. You can close this page.</p></div>
      ) : (
        <>
          {/* No "accept" here on purpose: Android then opens the Files list, which keeps the photo's location */}
          <label className="primary filebtn">
            <Camera size={20} /> {file ? 'Choose a different photo' : 'Choose from Files'}
            <input type="file" onChange={(e) => choose(e.target.files[0])} aria-label="Choose a photo from Files" />
          </label>
          <label className="ghost filebtn">
            Or choose from Photos / take a new photo
            <input type="file" accept="image/*" onChange={(e) => choose(e.target.files[0])} aria-label="Choose from Photos or take a new photo" />
          </label>
          {!file && <p className="muted">Tip: use <strong>Choose from Files</strong> and open the folder DCIM, then Camera. The Photos picker on Android removes the photo's location.</p>}
          {preview && <img className="phone-preview" src={preview} alt="Your photo" />}
          {busy && <p>Working…</p>}
          {file && !busy && (
            <>
              {pos ? (
                <p className="ok"><MapPin size={16} /> {pos.pasted ? 'Using the coordinates you pasted.' : pos.source === 'photo' ? 'Location found in the photo.' : "Using this phone's current location. Only use this if you are at the issue."}</p>
              ) : (
                <div className="note">
                  <p>This photo has no location. Android's Photos picker hides it. Try <strong>Choose from Files</strong> (open DCIM, then Camera), or add the location yourself:</p>
                  <label className="field">Paste the coordinates from your Gallery (open the photo, then Details)
                    <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={`13°0'33.1"N, 76°7'12.8"E`} aria-label="Coordinates" autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
                  </label>
                  <button type="button" className="ghost" onClick={useTyped}><MapPin size={16} /> Use these coordinates</button>
                  <button type="button" className="ghost" onClick={useHere}><MapPin size={16} /> Use this phone's current location</button>
                  <p className="muted">Or send it as it is and search for the place on your computer.</p>
                </div>
              )}
              <button className="primary" onClick={send}>Send to computer</button>
            </>
          )}
          {msg && <p className="err" role="alert">{msg}</p>}
        </>
      )}
    </main>
  );
}