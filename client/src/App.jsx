import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { MapPin, Plus, Search, User } from 'lucide-react';
import IssueMap from './components/IssueMap';
import IssueList from './components/IssueList';
import Detail from './components/Detail';
import Console from './components/console/Console';
import AccountModal from './components/AccountModal';
import AuthModal from './components/AuthModal';
import ErrorBoundary from './components/ErrorBoundary';
import { DISTRICTS, HEAT, TYPES } from './constants';
import { toggleLike, useIssues, useTeam } from './api';
import { useAuth } from './auth';
import { loadGeo, makeInside, validPos } from './geo';

const ReportModal = lazy(() => import('./components/ReportModal'));

export default function App() {
  const { user } = useAuth();
  const [districtId, setDistrictId] = useState(() => localStorage.getItem('district') || DISTRICTS[0].id);
  const district = DISTRICTS.find((d) => d.id === districtId) ?? DISTRICTS[0];
  const { issues: loaded, state, put, drop } = useIssues(district.id, user?.id);

  // Only this district: reports tagged with it AND pinned inside its outline. Everything else is hidden everywhere.
  const [boundary, setBoundary] = useState(null);
  useEffect(() => {
    let live = true;
    setBoundary(null);
    loadGeo(district.boundary).then((g) => live && setBoundary(g)).catch(() => {}); // no boundary file: the district tag alone decides
    return () => { live = false; };
  }, [district.boundary]);
  const issues = useMemo(() => {
    const inside = boundary && makeInside(boundary);
    return loaded.filter((i) => {
      if (i.district !== district.id) return false;
      const [lng, lat] = i.location?.coordinates ?? [];
      return !inside || !validPos(lat, lng) || inside(lat, lng);
    });
  }, [loaded, boundary, district.id]);
  const { team, reload: reloadTeam } = useTeam(user);

  const [view, setView] = useState('map');
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState(0);
  const [panel, setPanel] = useState('latest'); // right side: 'latest' reports or 'mine' (the ones I reported)
  // After a reload (a phone restarts the page when you come back from the gallery) reopen the half-filled report
  const [modal, setModal] = useState(() => (user && sessionStorage.getItem('reportDraft') ? 'report' : null)); // 'report' | 'login' | 'account'
  const [toast, setToast] = useState('');
  const q = useDeferredValue(query.trim().toLowerCase());
  const isStaff = !!user && user.role !== 'citizen';
  const shown = isStaff ? view : 'map';

  // Highest priority first: most reports + likes, then newest
  const sorted = useMemo(
    () => issues
      .filter((i) => (filter === 'all' || i.type === filter) && (!q || `${i.title} ${i.place ?? ''}`.toLowerCase().includes(q)))
      .sort((a, b) => b.score - a.score || new Date(b.createdAt) - new Date(a.createdAt)),
    [issues, filter, q]
  );
  // Right panel: newest first (the list under the map stays highest priority first)
  const latest = useMemo(() => [...sorted].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)), [sorted]);
  const mine = useMemo(() => latest.filter((i) => i.mine), [latest]);
  const myTotal = useMemo(() => issues.filter((i) => i.mine).length, [issues]);
  const counts = useMemo(() => issues.reduce((c, i) => ({ ...c, [i.type]: (c[i.type] ?? 0) + 1 }), { all: issues.length }), [issues]);
  const current = issues.find((i) => i._id === selected);

  const notify = (m) => { setToast(m); clearTimeout(window.__toast); window.__toast = setTimeout(() => setToast(''), 4500); };
  const openIssue = (id) => { setSelected(id); setOpen(true); setFocus((n) => n + 1); };
  const like = async (id) => {
    if (!user) return setModal('login');
    try { put(await toggleLike(id)); } catch (e) { notify(e.message); }
  };
  const onCreated = ({ merged, already, issue }) => {
    put(issue); setFilter('all'); setQuery(''); setView('map'); setSelected(issue._id); setFocus((n) => n + 1); setModal(null);
    notify(already ? 'You have already reported this issue, so it is not counted twice. Another person reporting or liking it raises its priority.'
      : merged ? `Already reported nearby, so your report was added to it (${issue.count} reports now).` : 'Report submitted');
  };

  return (
    <div className="app">
      <header className="top">
        <div className="brand"><MapPin size={22} /> CivicTrack</div>
        <select className="select" aria-label="District" value={district.id}
          onChange={(e) => { setDistrictId(e.target.value); localStorage.setItem('district', e.target.value); setSelected(null); setOpen(false); }}>
          {DISTRICTS.map((d) => <option key={d.id} value={d.id}>{d.name} district</option>)}
        </select>
        <label className="search">
          <Search size={18} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by issue or place" aria-label="Search issues" />
        </label>
        {isStaff && (
          <nav className="tabs">
            {[['map', 'Map'], ['dashboard', 'Dashboard']].map(([v, label]) => (
              <button key={v} aria-pressed={shown === v} onClick={() => setView(v)}>{label}</button>
            ))}
          </nav>
        )}
        <button className="primary" onClick={() => setModal(user ? 'report' : 'login')}><Plus size={18} /> Report issue</button>
        {user
          ? <button className="ghost" onClick={() => setModal('account')} title="Your account"><User size={16} /> {user.name.split(' ')[0]}</button>
          : <button className="ghost" onClick={() => setModal('login')}>Sign in</button>}
      </header>

      {user?.mustChangePassword && modal !== 'account' && (
        <div className="banner" role="status">
          <span>Your account still has the password it was given.</span>
          <button className="ghost" onClick={() => setModal('account')}>Change it now</button>
        </div>
      )}

      {shown === 'map' ? (
        <>
          <div className="chips" role="group" aria-label="Filter by issue type">
            {[['all', { label: 'All' }], ...Object.entries(TYPES)].map(([k, t]) => (
              <button key={k} className="chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>{t.icon} {t.label} <small>{counts[k] ?? 0}</small></button>
            ))}
          </div>
          <main className="main">
            <div className="main-left">
              <section className="map-wrap" aria-label={`${district.name} district map`}>
                <ErrorBoundary label="The map"><IssueMap district={district} issues={sorted} selectedId={selected} focus={focus} onSelect={openIssue} /></ErrorBoundary>
              </section>
              <section className="below">
                <h2>Top priority issues <span className="count">{sorted.length}</span></h2>
                <div className="legend" aria-label="Priority colours">
                  {[...HEAT].reverse().map((h) => <span key={h.label}><i style={{ background: h.color }} />{h.label}</span>)}
                  <span>Colour rises with reports and likes</span>
                </div>
                {state === 'loading' && <div className="grid">{[0, 1, 2].map((n) => <div key={n} className="skel" />)}</div>}
                {state === 'error' && <p className="empty">Can't reach the server. Check that the API is running on port 5000.</p>}
                {state === 'ready' && sorted.length === 0 && (
                  <div className="empty"><p>{issues.length ? 'No issues match your filters.' : `No issues reported in ${district.name} yet.`}</p></div>
                )}
                {sorted.length > 0 && <IssueList issues={sorted} selectedId={selected} onOpen={openIssue} onLike={like} />}
              </section>
            </div>
            <aside className="panel">
              <div className="seg panel-switch" role="group" aria-label="Which reports to show">
                <button type="button" aria-pressed={panel === 'latest'} onClick={() => setPanel('latest')}>Latest reports</button>
                <button type="button" aria-pressed={panel === 'mine'} onClick={() => setPanel('mine')}>My reports{user ? ` (${myTotal})` : ''}</button>
              </div>
              <h2>{panel === 'mine' ? 'Reported by me' : 'Latest reports'} <span className="count">{panel === 'mine' ? (user ? mine.length : 0) : latest.length}</span></h2>
              {state === 'loading' && <div className="grid">{[0, 1, 2].map((n) => <div key={n} className="skel" />)}</div>}
              {panel === 'latest' && latest.length > 0 && <IssueList issues={latest} selectedId={selected} onOpen={openIssue} onLike={like} />}
              {panel === 'mine' && !user && (
                <div className="empty"><p>Sign in to see the issues you have reported.</p><button className="primary" onClick={() => setModal('login')}>Sign in</button></div>
              )}
              {panel === 'mine' && user && mine.length > 0 && <IssueList issues={mine} selectedId={selected} onOpen={openIssue} onLike={like} />}
              {panel === 'mine' && user && state === 'ready' && mine.length === 0 && (
                <div className="empty"><p>{myTotal ? 'None of your reports match the filters.' : `You haven't reported anything in ${district.name} yet.`}</p></div>
              )}
            </aside>
          </main>
        </>
      ) : (
        <Console user={user} district={district} issues={issues} state={state} team={team} reloadTeam={reloadTeam} onOpen={openIssue} onChange={put} notify={notify} />
      )}

      {open && current && (
        <Detail issue={current} user={user} team={team} onClose={() => setOpen(false)} onLike={like} onChange={put}
          onDeleted={(id) => { drop(id); setOpen(false); setSelected(null); notify('Report deleted'); }}
          onViewMap={() => { setOpen(false); setView('map'); setFocus((n) => n + 1); }} />
      )}
      {modal === 'report' && (
        <ErrorBoundary label="The report form" onReset={() => { sessionStorage.removeItem('reportDraft'); setModal(null); }}>
          <Suspense fallback={null}><ReportModal district={district} onClose={() => setModal(null)} onCreated={onCreated} /></Suspense>
        </ErrorBoundary>
      )}
      {modal === 'login' && <AuthModal onClose={() => setModal(null)} />}
      {modal === 'account' && user && <AccountModal onClose={() => setModal(null)} notify={notify} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}