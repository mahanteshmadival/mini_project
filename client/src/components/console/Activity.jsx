import { useCallback, useEffect, useState } from 'react';
import { ACTION, ROLE } from '../../constants';
import { ago, getAudit } from '../../api';

// Who did what, newest first. Admin sees everything, a head sees their department.
export default function Activity({ issues, onOpen }) {
  const [action, setAction] = useState('');
  const [rows, setRows] = useState(null), [more, setMore] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(false);

  const load = useCallback(async (before) => {
    setBusy(true);
    try {
      const r = await getAudit({ ...(action && { action }), ...(before && { before }) });
      setRows((cur) => (before ? [...(cur ?? []), ...r.rows] : r.rows)); setMore(r.more); setErr('');
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }, [action]);
  useEffect(() => { setRows(null); load(); }, [load]);

  const loaded = new Set(issues.map((i) => i._id));
  return (
    <div className="stack">
      <div className="toolbar">
        <h3>Activity</h3>
        <select className="select" aria-label="Filter by action" value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="">All actions</option>{Object.entries(ACTION).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      <ul className="feed">
        {rows?.map((r) => (
          <li key={r._id}>
            <div className="row"><span className="tag">{ACTION[r.action] ?? r.action}</span><strong>{r.by}</strong><span className="muted">{ROLE[r.role] ?? r.role}</span><time title={new Date(r.at).toLocaleString()}>{ago(r.at)}</time></div>
            <p>
              {r.issueTitle && (loaded.has(String(r.issueId)) ? <button className="link" onClick={() => onOpen(String(r.issueId))}>{r.issueTitle}</button> : <em>{r.issueTitle}</em>)}
              {r.issueTitle && r.detail && ' — '}{r.detail}
            </p>
          </li>
        ))}
        {!rows && !err && <li className="empty">Loading…</li>}
        {rows?.length === 0 && <li className="empty">Nothing recorded yet.</li>}
      </ul>
      {more && <button className="ghost" disabled={busy} onClick={() => load(rows.at(-1).at)}>{busy ? 'Loading…' : 'Load older activity'}</button>}
    </div>
  );
}