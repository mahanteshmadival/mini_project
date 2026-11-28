import { MapPin, ThumbsUp, Users } from 'lucide-react';
import { STATUS, TYPES, heat } from '../constants';
import { ago } from '../api';

export const HeatBadge = ({ score }) => {
  const h = heat(score);
  return <span className="heat" style={{ background: h.color, color: h.text, borderColor: h.border }}>{h.label}</span>;
};
export const StatusBadge = ({ status }) => (
  <span className="badge" style={{ color: STATUS[status].color, background: STATUS[status].bg }}>{STATUS[status].label}</span>
);

export default function IssueList({ issues, selectedId, onOpen, onLike }) {
  return (
    <ul className="grid">
      {issues.map((i) => {
        const t = TYPES[i.type], h = heat(i.score);
        return (
          <li key={i._id} className={`rcard${i._id === selectedId ? ' active' : ''}`} style={{ '--h': h.color === '#ffffff' ? '#cbd5e1' : h.color }}>
            <button className="rcard-main" onClick={() => onOpen(i._id)}>
              {i.image ? <img src={i.image} alt="" loading="lazy" /> : <div className="thumb" style={{ '--c': t.color }}>{t.icon}</div>}
              <div className="meta">
                <div className="row"><HeatBadge score={i.score} /><StatusBadge status={i.status} /></div>
                <strong>{i.title}</strong>
                <span className="place"><MapPin size={13} />{i.place || t.label}</span>
                <div className="row"><span className="place"><Users size={13} /> {i.count} {i.count === 1 ? 'report' : 'reports'}</span><time dateTime={i.createdAt}>{ago(i.createdAt)}</time></div>
              </div>
            </button>
            <button className="vote" onClick={() => onLike(i._id)} aria-pressed={i.liked} aria-label={`Like. ${i.likeCount} so far`}>
              <ThumbsUp size={17} />{i.likeCount}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
