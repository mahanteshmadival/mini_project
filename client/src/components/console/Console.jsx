import { useState } from 'react';
import { BarChart3, History, ListChecks, SlidersHorizontal, Users } from 'lucide-react';
import { TYPES } from '../../constants';
import ErrorBoundary from '../ErrorBoundary';
import Overview from './Overview';
import Queue from './Queue';
import People from './People';
import Activity from './Activity';
import Settings from './Settings';

// Everything staff do besides looking at the map. What each person sees depends on their role.
export default function Console({ user, district, issues, state, team, reloadTeam, onOpen, onChange, notify }) {
  const admin = user.role === 'admin', head = user.role === 'head';
  const tabs = [
    ['overview', 'Overview', BarChart3],
    ['queue', user.role === 'officer' ? 'My work' : 'Issues', ListChecks],
    ...(admin || head ? [['people', admin ? 'People' : 'Team', Users], ['activity', 'Activity', History]] : []),
    ...(admin ? [['settings', 'Settings', SlidersHorizontal]] : []),
  ];
  const [tab, setTab] = useState(() => { const t = sessionStorage.getItem('consoleTab'); return tabs.some(([k]) => k === t) ? t : 'overview'; });
  const pick = (k) => { setTab(k); sessionStorage.setItem('consoleTab', k); };

  return (
    <section className="console">
      <h2>{admin ? 'Admin' : head ? `${TYPES[user.department].label} department` : `${TYPES[user.department].label} officer`}</h2>
      <nav className="subtabs" aria-label="Dashboard sections">
        {tabs.map(([k, label, Icon]) => <button key={k} aria-pressed={tab === k} onClick={() => pick(k)}><Icon size={16} /> {label}</button>)}
      </nav>
      <ErrorBoundary label="This section" key={tab}>
        {tab === 'overview' && <Overview user={user} district={district} issues={issues} />}
        {tab === 'queue' && <Queue issues={issues} state={state} user={user} district={district} team={team} onOpen={onOpen} onChange={onChange} notify={notify} />}
        {tab === 'people' && <People user={user} onChanged={reloadTeam} notify={notify} />}
        {tab === 'activity' && <Activity issues={issues} onOpen={onOpen} />}
        {tab === 'settings' && <Settings notify={notify} />}
      </ErrorBoundary>
    </section>
  );
}