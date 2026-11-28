import { useEffect, useState } from 'react';
import { AlertTriangle, BarChart3, CheckCircle2, Clock, Copy, FileText, Flame, RefreshCw, UserX } from 'lucide-react';
import { STATUS, TYPES } from '../../constants';
import { getStats, hours } from '../../api';

const dm = (day) => `${day.slice(8)}/${day.slice(5, 7)}`;

// New vs resolved per day, drawn as plain SVG bars (no chart library needed)
function Trend({ data }) {
  const W = 560, H = 190, pad = { l: 28, r: 6, t: 8, b: 24 };
  const max = Math.max(3, ...data.flatMap((d) => [d.created, d.resolved]));
  const bw = (W - pad.l - pad.r) / data.length, y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="New and resolved issues per day">
      {[0, 0.5, 1].map((f) => (
        <g key={f}><line x1={pad.l} x2={W - pad.r} y1={y(max * f)} y2={y(max * f)} stroke="#e2e8f0" /><text x={pad.l - 6} y={y(max * f) + 4} textAnchor="end" fontSize="10" fill="#64748b">{Math.round(max * f)}</text></g>
      ))}
      {data.map((d, n) => {
        const x = pad.l + n * bw, w = Math.max(3, bw / 2 - 3);
        return (
          <g key={d.day}>
            <title>{`${dm(d.day)}: ${d.created} new, ${d.resolved} resolved`}</title>
            <rect x={x + 2} y={y(d.created)} width={w} height={H - pad.b - y(d.created)} rx="2" fill="#2563eb" />
            <rect x={x + 2 + w + 1} y={y(d.resolved)} width={w} height={H - pad.b - y(d.resolved)} rx="2" fill="#16a34a" />
            {n % 2 === 0 && <text x={x + bw / 2} y={H - 8} textAnchor="middle" fontSize="9.5" fill="#64748b">{dm(d.day)}</text>}
          </g>
        );
      })}
    </svg>
  );
}

export default function Overview({ user, district, issues }) {
  const [scope, setScope] = useState('district'); // 'district' | 'all'
  const [type, setType] = useState('all');
  const [data, setData] = useState({ key: '', stats: null, error: '' });
  const [tick, setTick] = useState(0);
  const key = `${scope}|${type}|${district.id}`;

  // `issues` changes whenever something is updated in the app, so the numbers follow along
  useEffect(() => {
    let live = true;
    const p = {};
    if (scope === 'district') p.district = district.id;
    if (user.role === 'admin' && type !== 'all') p.type = type;
    getStats(p).then((stats) => live && setData({ key, stats, error: '' })).catch((e) => live && setData({ key, stats: null, error: e.message }));
    return () => { live = false; };
  }, [key, issues, tick, user.role]); // eslint-disable-line react-hooks/exhaustive-deps

  const s = data.key === key ? data.stats : null;
  const title = user.role === 'admin' ? (type === 'all' ? 'All departments' : `${TYPES[type].label} department`) : user.role === 'head' ? `${TYPES[user.department].label} department` : 'My assigned work';
  const cards = s && [
    ['Open issues', s.open, Clock, 'Not resolved yet'],
    ['Waiting for an assignee', s.unassignedOpen, UserX, 'Open and not assigned'],
    ['Urgent', s.urgentOpen, Flame, 'Flagged and still open'],
    ['Resolved', `${s.resolutionRate}%`, CheckCircle2, `${s.resolved} of ${s.total} issues`],
    ['Average time to resolve', hours(s.avgHours), BarChart3, `Median ${hours(s.medianHours)}`],
    ['Reports received', s.reports, FileText, `${s.total} separate issues`],
    ['Duplicates merged', s.duplicates, Copy, 'Extra reports of the same issue'],
    ['Likes', s.likes, AlertTriangle, 'Public support for issues'],
  ];

  return (
    <div className="stack">
      <div className="toolbar">
        <h3>{title}</h3>
        <div className="inline">
          <select aria-label="Scope" className="select" value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="district">{district.name} district</option><option value="all">All districts</option>
          </select>
          {user.role === 'admin' && (
            <select aria-label="Department" className="select" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="all">All departments</option>
              {Object.entries(TYPES).map(([k, t]) => <option key={k} value={k}>{t.icon} {t.label}</option>)}
            </select>
          )}
          <button className="ghost" onClick={() => setTick((n) => n + 1)} aria-label="Refresh"><RefreshCw size={15} /></button>
        </div>
      </div>

      {data.error && data.key === key && <p className="err" role="alert">{data.error}</p>}
      {!s && !data.error && <div className="stat-cards">{[0, 1, 2, 3].map((n) => <div key={n} className="skel" />)}</div>}
      {s && (
        <>
          <div className="stat-cards">
            {cards.map(([label, v, Icon, hint]) => (
              <div key={label} className="stat"><span>{label}</span><strong>{v}</strong><Icon size={20} /><small>{hint}</small></div>
            ))}
          </div>
          {s.capped && <p className="muted">Showing the first 5,000 issues only.</p>}

          <div className="two">
            <section className="card-box">
              <h4>Last 14 days</h4>
              <Trend data={s.trend} />
              <div className="legend"><span><i style={{ background: '#2563eb' }} />New</span><span><i style={{ background: '#16a34a' }} />Resolved</span></div>
            </section>
            <section className="card-box">
              <h4>Where issues are now</h4>
              {s.total === 0 ? <p className="muted">No issues yet.</p> : (
                <>
                  <div className="stackbar" role="img" aria-label="Issues by status">
                    {Object.entries(s.byStatus).filter(([, n]) => n).map(([k, n]) => <span key={k} title={`${STATUS[k].label}: ${n}`} style={{ flex: n, background: STATUS[k].color }} />)}
                  </div>
                  <ul className="kv">
                    {Object.entries(s.byStatus).map(([k, n]) => <li key={k}><span><i style={{ background: STATUS[k].color }} />{STATUS[k].label}</span><strong>{n}</strong></li>)}
                  </ul>
                </>
              )}
            </section>
          </div>

          {user.role === 'admin' && type === 'all' && (
            <section className="card-box">
              <h4>Departments</h4>
              <div className="table-wrap flat">
                <table>
                  <thead><tr><th>Department</th><th>Total</th><th>Open</th><th>Resolved</th><th>Progress</th></tr></thead>
                  <tbody>
                    {Object.entries(s.byType).map(([k, v]) => (
                      <tr key={k}>
                        <td><span className="cell">{TYPES[k].icon} {TYPES[k].label}</span></td><td>{v.total}</td><td>{v.open}</td><td>{v.resolved}</td>
                        <td><div className="meter" title={`${v.total ? Math.round((v.resolved / v.total) * 100) : 0}% resolved`}><span style={{ width: `${v.total ? (v.resolved / v.total) * 100 : 0}%` }} /></div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <div className="two">
            <section className="card-box">
              <h4>Places with the most open issues</h4>
              {s.topPlaces.length ? <ul className="kv">{s.topPlaces.map((p) => <li key={p.place}><span>{p.place}</span><strong>{p.count}</strong></li>)}</ul> : <p className="muted">Nothing open with a place name.</p>}
            </section>
            <section className="card-box">
              <h4>Team workload</h4>
              {s.workload.length ? (
                <ul className="kv">{s.workload.map((w) => <li key={w.name}><span>{w.name}</span><strong>{w.open} open · {w.resolved} done</strong></li>)}</ul>
              ) : <p className="muted">No issue is assigned to anyone yet.</p>}
            </section>
          </div>
        </>
      )}
    </div>
  );
}