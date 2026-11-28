import { useEffect, useState } from 'react';
import { getSettings, saveSettings } from '../../api';

export default function Settings({ notify }) {
  const [radius, setRadius] = useState(null), [saved, setSaved] = useState(null), [err, setErr] = useState('');
  useEffect(() => { getSettings().then((s) => { setRadius(s.dupRadius); setSaved(s.dupRadius); }).catch((e) => setErr(e.message)); }, []);
  async function save(e) {
    e.preventDefault(); setErr('');
    try { const s = await saveSettings({ dupRadius: Number(radius) }); setSaved(s.dupRadius); setRadius(s.dupRadius); notify('Settings saved'); } catch (x) { setErr(x.message); }
  }
  return (
    <div className="stack">
      <div className="toolbar"><h3>Settings</h3></div>
      <form className="card-box form-narrow" onSubmit={save}>
        <h4>Duplicate detection</h4>
        <p className="muted">A new report of the same type, within this distance of an open issue, is added to that issue instead of creating another. It raises the issue's priority.</p>
        {radius === null && !err ? <p className="muted">Loading…</p> : (
          <>
            <label className="field">Distance: {radius} metres
              <input type="range" min={10} max={500} step={5} value={radius ?? 50} onChange={(e) => setRadius(Number(e.target.value))} />
            </label>
            <div className="inline">
              <input type="number" min={10} max={500} aria-label="Distance in metres" value={radius ?? ''} onChange={(e) => setRadius(e.target.value)} />
              <button className="primary" disabled={Number(radius) === saved}>Save</button>
            </div>
          </>
        )}
        {err && <p className="err" role="alert">{err}</p>}
      </form>
      <section className="card-box form-narrow">
        <h4>Deadlines</h4>
        <p className="muted">Departments have no time limit. An issue stays open until its department resolves it, and nothing is marked late.</p>
      </section>
    </div>
  );
}