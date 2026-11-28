import { useEffect, useMemo, useState } from 'react';
import { Download, Flame, Search, UserX } from 'lucide-react';
import { FLOW, ROLE, STATUS, TYPES } from '../../constants';
import { ago, bulkIssues, downloadCsv } from '../../api';
import { OFFICER_STATUSES } from '../../perm';
import { HeatBadge, StatusBadge } from '../IssueList';

const PAGE = 25;
const SORTS = {
  priority: ['Highest priority', (a, b) => b.score - a.score || new Date(b.createdAt) - new Date(a.createdAt)],
  newest: ['Newest first', (a, b) => new Date(b.createdAt) - new Date(a.createdAt)],
  oldest: ['Oldest first', (a, b) => new Date(a.createdAt) - new Date(b.createdAt)],
  updated: ['Recently updated', (a, b) => new Date(b.updatedAt ?? b.createdAt) - new Date(a.updatedAt ?? a.createdAt)],
};

// The work list: filter, sort, select several issues and change them together
export default function Queue({ issues, state, user, district, team, onOpen, onChange, notify }) {
  const [f, setF] = useState({ q: '', status: 'open', type: 'all', who: user.role === 'officer' ? 'me' : 'all', urgent: false, sort: 'priority' });
  const [page, setPage] = useState(0);
  const [sel, setSel] = useState(() => new Set());
  const [bulk, setBulk] = useState({ status: 'review', note: '', officer: '' });
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState(null);
  const admin = user.role === 'admin', head = user.role === 'head', officer = user.role === 'officer';
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  // everything this person is allowed to work with
  const mine = useMemo(() => issues.filter((i) => (admin || i.type === user.department) && (!officer || i.assignedId === user.id)), [issues, admin, officer, user.department, user.id]);
  const rows = useMemo(() => {
    const q = f.q.trim().toLowerCase();
    return mine
      .filter((i) => (f.status === 'all' ? true : f.status === 'open' ? !['resolved', 'closed'].includes(i.status) : i.status === f.status)
        && (f.type === 'all' || i.type === f.type)
        && (f.who === 'all' || (f.who === 'none' ? !i.assignedId : f.who === 'me' ? i.assignedId === user.id : i.assignedId === f.who))
        && (!f.urgent || i.urgent)
        && (!q || `${i.title} ${i.place ?? ''} ${i.reporterName ?? ''} ${i.assignedName ?? ''}`.toLowerCase().includes(q)))
      .sort(SORTS[f.sort][1]);
  }, [mine, f, user.id]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE)), cur = Math.min(page, pages - 1);
  const shown = rows.slice(cur * PAGE, cur * PAGE + PAGE);

  useEffect(() => { setPage(0); }, [f]);
  // forget selected issues that are no longer in the list (filtered out, deleted, or another district)
  useEffect(() => { setSel((s) => { const ids = new Set(rows.map((i) => i._id)), n = new Set([...s].filter((id) => ids.has(id))); return n.size === s.size ? s : n; }); }, [rows]);

  const toggle = (id) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const pageAll = shown.length > 0 && shown.every((i) => sel.has(i._id));
  const togglePage = () => setSel((s) => { const n = new Set(s); shown.forEach((i) => (pageAll ? n.delete(i._id) : n.add(i._id))); return n; });

  const members = team.filter((m) => admin || m.department === user.department);
  const statuses = head || admin ? FLOW : FLOW.filter((s) => OFFICER_STATUSES.includes(s));

  async function applyBulk(action, extra) {
    setBusy(action); setResult(null);
    try {
      const r = await bulkIssues({ ids: [...sel], action, ...extra });
      r.updated.forEach(onChange);
      setSel(new Set(r.skipped.map((x) => x.id)));
      setResult(r);
      notify(`${r.updated.length} updated${r.skipped.length ? `, ${r.skipped.length} skipped` : ''}`);
    } catch (e) { notify(e.message); }
    setBusy('');
  }
  const exportCsv = async () => {
    setBusy('csv');
    try { await downloadCsv({ district: district.id, ...(admin && f.type !== 'all' && { type: f.type }), ...(FLOW.includes(f.status) && { status: f.status }) }); }
    catch (e) { notify(e.message); }
    setBusy('');
  };

  return (
    <div className="stack">
      <div className="filters">
        <label className="search"><Search size={16} /><input value={f.q} onChange={set('q')} placeholder="Search title, place, person" aria-label="Search the list" /></label>
        <select className="select" aria-label="Status" value={f.status} onChange={set('status')}>
          <option value="open">Open issues</option><option value="all">All statuses</option>
          {FLOW.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
        </select>
        {admin && (
          <select className="select" aria-label="Department" value={f.type} onChange={set('type')}>
            <option value="all">All departments</option>
            {Object.entries(TYPES).map(([k, t]) => <option key={k} value={k}>{t.icon} {t.label}</option>)}
          </select>
        )}
        {!officer && (
          <select className="select" aria-label="Assigned to" value={f.who} onChange={set('who')}>
            <option value="all">Anyone</option><option value="none">Not assigned</option><option value="me">Assigned to me</option>
            {members.filter((m) => m.id !== user.id).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        )}
        <select className="select" aria-label="Sort" value={f.sort} onChange={set('sort')}>{Object.entries(SORTS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
        <label className="check"><input type="checkbox" checked={f.urgent} onChange={set('urgent')} /> <Flame size={14} /> Urgent only</label>
        <button className="ghost" onClick={exportCsv} disabled={busy === 'csv'}><Download size={15} /> {busy === 'csv' ? 'Preparing…' : 'Export CSV'}</button>
      </div>
      <p className="muted">{district.name} district · {rows.length} {rows.length === 1 ? 'issue' : 'issues'}{rows.length !== mine.length && ` of ${mine.length}`}</p>

      {sel.size > 0 && (
        <div className="bulk" role="region" aria-label="Change selected issues">
          <strong>{sel.size} selected</strong>
          <div className="inline">
            <select aria-label="New status" value={bulk.status} onChange={(e) => setBulk((b) => ({ ...b, status: e.target.value }))}>{statuses.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}</select>
            <input aria-label="Message" placeholder="Optional message" maxLength={300} value={bulk.note} onChange={(e) => setBulk((b) => ({ ...b, note: e.target.value }))} />
            <button className="primary" disabled={!!busy} onClick={() => applyBulk('status', { status: bulk.status, note: bulk.note })}>{busy === 'status' ? 'Working…' : 'Set status'}</button>
          </div>
          {(head || admin) && (
            <div className="inline">
              <select aria-label="Assign to" value={bulk.officer} onChange={(e) => setBulk((b) => ({ ...b, officer: e.target.value }))}>
                <option value="">Choose a person…</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.name}{admin ? ` · ${TYPES[m.department]?.label ?? ''}` : ''} ({ROLE[m.role]})</option>)}
              </select>
              <button className="ghost" disabled={!bulk.officer || !!busy} onClick={() => applyBulk('assign', { officerId: bulk.officer })}>Assign</button>
              <button className="ghost" disabled={!!busy} onClick={() => applyBulk('assign', { officerId: null })}>Unassign</button>
              <button className="ghost" disabled={!!busy} onClick={() => applyBulk('urgent', { urgent: true })}><Flame size={14} /> Flag urgent</button>
              <button className="ghost" disabled={!!busy} onClick={() => applyBulk('urgent', { urgent: false })}>Clear flag</button>
            </div>
          )}
          <button className="ghost" onClick={() => setSel(new Set())}>Clear selection</button>
        </div>
      )}
      {result?.skipped.length > 0 && (
        <div className="note-box" role="status">
          <strong>{result.skipped.length} could not be changed:</strong>
          <ul>{result.skipped.slice(0, 5).map((x) => <li key={x.id}>{x.title}: {x.reason}</li>)}</ul>
          <button className="ghost" onClick={() => setResult(null)}>Dismiss</button>
        </div>
      )}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th className="narrow-col"><input type="checkbox" aria-label="Select this page" checked={pageAll} onChange={togglePage} /></th>
              <th>Issue</th><th>Priority</th><th>Reports / likes</th><th>Status</th><th>Assigned to</th><th>Updated</th><th />
            </tr>
          </thead>
          <tbody>
            {shown.map((i) => (
              <tr key={i._id} className={sel.has(i._id) ? 'picked' : ''}>
                <td className="narrow-col"><input type="checkbox" aria-label={`Select ${i.title}`} checked={sel.has(i._id)} onChange={() => toggle(i._id)} /></td>
                <td><div className="cell">{i.image ? <img src={i.image} alt="" loading="lazy" /> : <div className="thumb" style={{ '--c': TYPES[i.type].color }}>{TYPES[i.type].icon}</div>}
                  <div className="cell-text"><span>{i.urgent && <Flame size={13} className="flame" />} {i.title}</span><small>{admin && `${TYPES[i.type].label} · `}{i.place || '-'}</small></div></div></td>
                <td><HeatBadge score={i.score} /></td>
                <td>{i.count} / {i.likeCount}</td>
                <td><StatusBadge status={i.status} /></td>
                <td>{i.assignedName ?? (['resolved', 'closed'].includes(i.status) ? '-' : <span className="warn"><UserX size={13} /> Nobody</span>)}</td>
                <td className="muted">{ago(i.updatedAt ?? i.createdAt)}</td>
                <td><button className="primary" onClick={() => onOpen(i._id)}>Open</button></td>
              </tr>
            ))}
            {state === 'loading' && <tr><td colSpan={8} className="empty">Loading…</td></tr>}
            {state === 'error' && <tr><td colSpan={8} className="empty">Can't reach the server.</td></tr>}
            {state === 'ready' && shown.length === 0 && <tr><td colSpan={8} className="empty">{mine.length ? 'No issues match these filters.' : officer ? 'Nothing is assigned to you yet.' : 'No reports yet.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="pager">
          <button className="ghost" disabled={cur === 0} onClick={() => setPage(cur - 1)}>Previous</button>
          <span>Page {cur + 1} of {pages}</span>
          <button className="ghost" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>Next</button>
          {rows.length <= 100 && sel.size < rows.length && <button className="ghost" onClick={() => setSel(new Set(rows.map((i) => i._id)))}>Select all {rows.length}</button>}
        </div>
      )}
    </div>
  );
}