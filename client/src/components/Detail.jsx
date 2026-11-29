import { useEffect, useRef, useState } from 'react';
import { ArrowRightLeft, Camera, Check, Flame, Lock, MapPin, Megaphone, Pencil, ThumbsUp, Trash2, UserCheck, X } from 'lucide-react';
import { FLOW, ROLE, STATUS, TYPES } from '../constants';
import { addAfterPhoto, addNote, ago, assignIssue, deleteIssue, editIssue, removeNote, setStatus, setUrgent, transferIssue } from '../api';
import { canChange, canSeeInternal, canWork, statusChoices } from '../perm';
import { HeatBadge } from './IssueList';

export default function Detail({ issue, user, team = [], onClose, onLike, onChange, onDeleted, onViewMap }) {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [status, setStatusValue] = useState(issue.status);
  const [statusNote, setStatusNote] = useState('');
  const [text, setText] = useState('');
  const [internal, setInternal] = useState(true);
  const [moveTo, setMoveTo] = useState('');
  const [edit, setEdit] = useState(null); // null, or the draft { title, place, description } while the reporter edits their own report
  const fileRef = useRef(null);
  const t = TYPES[issue.type], step = FLOW.indexOf(issue.status);
  const work = canWork(user, issue), manage = canChange(user, issue), notesOk = canSeeInternal(user, issue);
  const members = team.filter((m) => m.department === issue.type);

  useEffect(() => { setStatusValue(issue.status); setStatusNote(''); setMoveTo(''); setErr(''); }, [issue._id, issue.status]);
  useEffect(() => { setEdit(null); }, [issue._id]);

  // The person who made the report can change it only while it is still "Submitted", and delete it only if nobody else reported it too
  const ownReport = issue.owned && user?.role !== 'admin';
  const canEditOwn = ownReport && issue.status === 'submitted';
  const canDeleteOwn = canEditOwn && issue.count === 1;
  useEffect(() => {
    const esc = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  // one place for "show busy, call the server, show the new version of the issue, show an error if any"
  async function run(key, fn, after) {
    setBusy(key); setErr('');
    try { const r = await fn(); if (r) onChange(r); after?.(); } catch (e) { setErr(e.message); }
    setBusy('');
  }
  const send = (e) => { e.preventDefault(); if (text.trim()) run('note', () => addNote(issue._id, text, internal), () => setText('')); };
  const move = () => {
    if (!moveTo || !confirm(`Move this report to the ${TYPES[moveTo].label} department?${user.role === 'admin' ? '' : ' You will no longer be able to manage it.'}`)) return;
    run('move', () => transferIssue(issue._id, moveTo));
  };
  const remove = async () => {
    if (!confirm(ownReport ? 'Delete your report for good? This cannot be undone.' : 'Delete this report for good? This cannot be undone.')) return;
    setBusy('delete'); setErr('');
    try { await deleteIssue(issue._id); onDeleted(issue._id); } catch (e) { setErr(e.message); setBusy(''); }
  };
  const saveEdit = (e) => {
    e.preventDefault();
    if (!edit.title.trim()) return setErr('Enter a title (up to 120 characters).');
    run('edit', () => editIssue(issue._id, edit), () => setEdit(null));
  };
  const upload = (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) run('photo', () => addAfterPhoto(issue._id, f)); };

  return (
    <div className="backdrop side" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Report details">
        <header><h2>Report details</h2><button className="icon" onClick={onClose} aria-label="Close"><X size={20} /></button></header>
        {issue.image && <img className="hero" src={issue.image} alt="" />}
        <div className="title"><h3>{issue.title}</h3><div className="row">{issue.urgent && <span className="urgent"><Flame size={12} /> Urgent</span>}<HeatBadge score={issue.score} /></div></div>
        <p className="place"><MapPin size={14} /> {issue.place || t.label} · {t.icon} {t.label} department</p>
        <p className="muted">
          Reported by {issue.reporterName} · {ago(issue.createdAt)}
          {issue.count > 1 && ` · ${issue.count - 1} more ${issue.count === 2 ? 'person' : 'people'} reported the same issue`}
        </p>
        {issue.assignedName && <p className="assignee"><UserCheck size={14} /> Assigned to <strong>{issue.assignedName}</strong></p>}
        {issue.description && <p>{issue.description}</p>}
        {issue.resolutionImage && (<><h4>After the work</h4><img className="hero" src={issue.resolutionImage} alt="After the work was done" /></>)}

        <div className="stepper">
          {FLOW.map((s, n) => (
            <div key={s} className={n < step ? 'reached done' : n === step ? 'reached now' : ''}>
              <i>{n < step ? <Check size={14} /> : n + 1}</i><span>{STATUS[s].label}</span>
            </div>
          ))}
        </div>

        {work ? (
          <section className="work" aria-label="Department tools">
            <h4>Department tools</h4>
            <div className="field">Update status
              <div className="inline">
                <select aria-label="Status" value={status} disabled={!!busy} onChange={(e) => setStatusValue(e.target.value)}>
                  {statusChoices(user, issue, FLOW).map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
                </select>
                <button className="primary" disabled={!!busy || status === issue.status} onClick={() => run('status', () => setStatus(issue._id, status, statusNote), () => setStatusNote(''))}>
                  {busy === 'status' ? 'Saving…' : 'Update'}
                </button>
              </div>
              <input aria-label="Message for the public timeline" placeholder="Optional message, shown to everyone in the timeline" maxLength={300} value={statusNote} onChange={(e) => setStatusNote(e.target.value)} />
            </div>
            {!manage && <p className="muted">You can set Under review, Assigned or Resolved. The department head closes issues.</p>}

            {manage && (
              <>
                <label className="field">Assigned to
                  <select value={issue.assignedId ?? ''} disabled={!!busy} onChange={(e) => run('assign', () => assignIssue(issue._id, e.target.value || null))}>
                    <option value="">Nobody</option>
                    {members.map((m) => <option key={m.id} value={m.id}>{m.name} ({ROLE[m.role]})</option>)}
                  </select>
                  {members.length === 0 && <small className="muted">No team members in this department yet. Add one under {user.role === 'admin' ? 'People' : 'Team'}.</small>}
                </label>
                <div className="field">Other
                  <div className="inline">
                    <button className={issue.urgent ? 'ghost on' : 'ghost'} disabled={!!busy} aria-pressed={!!issue.urgent} onClick={() => run('urgent', () => setUrgent(issue._id, !issue.urgent))}>
                      <Flame size={15} /> {issue.urgent ? 'Urgent: remove flag' : 'Flag as urgent'}
                    </button>
                  </div>
                  <div className="inline">
                    <select aria-label="Move to another department" value={moveTo} disabled={!!busy} onChange={(e) => setMoveTo(e.target.value)}>
                      <option value="">Wrong department? Move to…</option>
                      {Object.entries(TYPES).filter(([k]) => k !== issue.type).map(([k, v]) => <option key={k} value={k}>{v.icon} {v.label}</option>)}
                    </select>
                    <button className="ghost" disabled={!moveTo || !!busy} onClick={move}><ArrowRightLeft size={15} /> Move</button>
                  </div>
                </div>
              </>
            )}

            <div className="field">After photo
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={upload} />
              <button className="ghost" disabled={!!busy} onClick={() => fileRef.current?.click()}><Camera size={15} /> {busy === 'photo' ? 'Uploading…' : issue.resolutionImage ? 'Replace the after photo' : 'Add an after photo'}</button>
            </div>
          </section>
        ) : user && user.role !== 'citizen' ? (
          <p className="muted">{user.role === 'officer' && user.department === issue.type ? 'Only the officer it is assigned to can work on it.' : `Only the ${t.label.toLowerCase()} department can change this.`}</p>
        ) : (
          <p className="muted">Only the {t.label.toLowerCase()} department head can change the status.</p>
        )}
        {err && <p className="err" role="alert">{err}</p>}

        {issue.photos?.length > 0 && (<><h4>More photos</h4><div className="photos">{issue.photos.map((p) => <img key={p} src={p} alt="" />)}</div></>)}

        <h4>Updates</h4>
        {issue.notes?.length === 0 && !notesOk && <p className="muted">No updates from the department yet.</p>}
        <ul className="notes">
          {issue.notes?.map((n) => (
            <li key={n._id} className={n.internal ? 'internal' : 'public'}>
              <div className="row"><span className="tag">{n.internal ? <><Lock size={11} /> Internal</> : <><Megaphone size={11} /> Public update</>}</span><strong>{n.by}</strong><time>{ago(n.at)}</time>
                {(manage || n.by === user?.name) && <button className="icon" aria-label="Delete note" disabled={!!busy} onClick={() => run('note-del', () => removeNote(issue._id, n._id))}><Trash2 size={14} /></button>}
              </div>
              <p>{n.text}</p>
            </li>
          ))}
        </ul>
        {notesOk && (
          <form className="note-form" onSubmit={send}>
            <textarea aria-label="Write a note" rows={2} maxLength={600} placeholder="Write a note…" value={text} onChange={(e) => setText(e.target.value)} />
            <div className="inline">
              <div className="seg" role="group" aria-label="Who can read it">
                <button type="button" aria-pressed={internal} onClick={() => setInternal(true)}><Lock size={13} /> Internal</button>
                <button type="button" aria-pressed={!internal} onClick={() => setInternal(false)}><Megaphone size={13} /> Public</button>
              </div>
              <button className="primary" disabled={!text.trim() || !!busy}>{busy === 'note' ? 'Adding…' : 'Add note'}</button>
            </div>
          </form>
        )}

        <h4>History</h4>
        <ul className="history">{issue.history?.map((x, n) => (
          <li key={n}>{STATUS[x.status]?.label} · {x.by} · {ago(x.at)}{x.note && <em> — {x.note}</em>}</li>
        ))}</ul>

        {ownReport && (
          <section className="own" aria-label="Your report">
            <h4>Your report</h4>
            {edit ? (
              <form className="stack" onSubmit={saveEdit}>
                <label className="field">Title<input required maxLength={120} value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></label>
                <label className="field">Nearby landmark<input maxLength={80} value={edit.place} onChange={(e) => setEdit({ ...edit, place: e.target.value })} /></label>
                <label className="field">Details<textarea rows={3} maxLength={1000} value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></label>
                <div className="inline">
                  <button className="primary" disabled={!!busy}>{busy === 'edit' ? 'Saving…' : 'Save changes'}</button>
                  <button type="button" className="ghost" disabled={!!busy} onClick={() => { setEdit(null); setErr(''); }}>Cancel</button>
                </div>
              </form>
            ) : canEditOwn ? (
              <div className="inline">
                <button className="ghost" disabled={!!busy} onClick={() => { setErr(''); setEdit({ title: issue.title, place: issue.place ?? '', description: issue.description ?? '' }); }}><Pencil size={15} /> Edit my report</button>
                {canDeleteOwn && <button className="ghost danger" disabled={!!busy} onClick={remove}><Trash2 size={15} /> Delete my report</button>}
              </div>
            ) : (
              <p className="muted">You can edit or delete your report only while it is Submitted. This one is already being handled.</p>
            )}
            {canEditOwn && !canDeleteOwn && <p className="muted">Other people reported this issue too, so it can be edited but not deleted.</p>}
          </section>
        )}

        <div className="actions">
          <button className="primary" onClick={() => onLike(issue._id)}><ThumbsUp size={16} /> {issue.liked ? 'Liked' : 'Like'} · {issue.likeCount}</button>
          <button className="ghost" onClick={onViewMap}>View on map</button>
          {user?.role === 'admin' && <button className="ghost danger" disabled={!!busy} onClick={remove}><Trash2 size={15} /> Delete</button>}
        </div>
      </aside>
    </div>
  );
}