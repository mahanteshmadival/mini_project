import { CheckCircle2, Clock, Copy, FileText, UserCheck } from 'lucide-react';
import { TYPES } from '../constants';
import { HeatBadge, StatusBadge } from './IssueList';

// Department heads see their own department's issues; admins see everything.
export default function Dashboard({ issues, user, onOpen }) {
  const mine = (user.role === 'admin' ? [...issues] : issues.filter((i) => i.type === user.department))
    .sort((a, b) => b.score - a.score || new Date(b.createdAt) - new Date(a.createdAt)); // most urgent first
  const n = (...s) => mine.filter((i) => s.includes(i.status)).length;
  const cards = [
    ['Reports received', mine.reduce((a, i) => a + i.count, 0), FileText],
    ['Pending review', n('submitted'), Clock],
    ['In progress', n('review', 'assigned'), UserCheck],
    ['Resolved', n('resolved', 'closed'), CheckCircle2],
    ['Duplicates merged', mine.reduce((a, i) => a + i.count - 1, 0), Copy],
  ];
  return (
    <section className="dash">
      <h2>{user.role === 'admin' ? 'Admin' : `${TYPES[user.department].label} department`} dashboard</h2>
      <div className="stat-cards">
        {cards.map(([label, v, Icon]) => (
          <div key={label} className="stat"><span>{label}</span><strong>{v}</strong><Icon size={20} /></div>
        ))}
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Issue</th><th>Location</th><th>Priority</th><th>Reports / likes</th><th>Status</th><th /></tr></thead>
          <tbody>
            {mine.map((i) => (
              <tr key={i._id}>
                <td><div className="cell">{i.image ? <img src={i.image} alt="" /> : <div className="thumb" style={{ '--c': TYPES[i.type].color }}>{TYPES[i.type].icon}</div>}{i.title}</div></td>
                <td>{i.place || '-'}</td>
                <td><HeatBadge score={i.score} /></td>
                <td>{i.count} / {i.likeCount}</td>
                <td><StatusBadge status={i.status} /></td>
                <td><button className="primary" onClick={() => onOpen(i._id)}>{user.role === 'admin' || user.department === i.type ? 'Review' : 'View'}</button></td>
              </tr>
            ))}
            {mine.length === 0 && <tr><td colSpan={6} className="empty">No reports yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
