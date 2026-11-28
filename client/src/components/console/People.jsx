import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Search, X } from 'lucide-react';
import { ROLE, TYPES } from '../../constants';
import { createUser, getUsers, updateUser } from '../../api';

const makePassword = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');

function UserForm({ me, target, onClose, onSaved }) {
  const admin = me.role === 'admin', isNew = !target, self = target?.id === me.id;
  const [f, setF] = useState({
    name: target?.name ?? '', email: target?.email ?? '', password: '',
    role: target?.role ?? 'officer', department: target?.department ?? (admin ? 'pothole' : me.department), active: target?.active ?? true,
  });
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const needsDept = f.role === 'head' || f.role === 'officer';

  async function submit(e) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const saved = isNew
        ? await createUser(f)
        : await updateUser(target.id, { name: f.name, active: f.active, password: f.password, ...(admin && !self && { role: f.role, department: needsDept ? f.department : null }) });
      onSaved(saved, isNew && f.password);
    } catch (x) { setErr(x.message); setBusy(false); }
  }

  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal narrow" role="dialog" aria-modal="true" aria-label={isNew ? 'Add a team member' : 'Edit account'}>
        <form onSubmit={submit}>
          <h2>{isNew ? (admin ? 'Add an account' : 'Add an officer') : 'Edit account'}<button type="button" className="icon" onClick={onClose} aria-label="Close"><X size={20} /></button></h2>
          <label className="field">Name<input required maxLength={60} value={f.name} onChange={set('name')} /></label>
          {isNew
            ? <label className="field">Email<input required type="email" value={f.email} onChange={set('email')} /></label>
            : <p className="muted">{target.email}</p>}
          {admin && !self && (
            <>
              <label className="field">Role
                <select value={f.role} onChange={set('role')}>{['officer', 'head', 'admin', 'citizen'].map((r) => <option key={r} value={r}>{ROLE[r]}</option>)}</select>
              </label>
              {needsDept && (
                <label className="field">Department
                  <select value={f.department} onChange={set('department')}>{Object.entries(TYPES).map(([k, t]) => <option key={k} value={k}>{t.icon} {t.label}</option>)}</select>
                </label>
              )}
            </>
          )}
          {!admin && <p className="muted">Field officer in the {TYPES[me.department].label} department.</p>}
          <label className="field">{isNew ? 'Password' : 'Reset password (leave empty to keep it)'}
            <div className="inline">
              <input required={isNew} type="text" minLength={6} autoComplete="off" value={f.password} onChange={set('password')} />
              <button type="button" className="ghost" onClick={() => setF((p) => ({ ...p, password: makePassword() }))}>Generate</button>
            </div>
            <small className="muted">They will be asked to choose their own password the first time they sign in.</small>
          </label>
          {!isNew && !self && <label className="check"><input type="checkbox" checked={f.active} onChange={set('active')} /> Account is active (can sign in)</label>}
          {!isNew && !f.active && target.open > 0 && <p className="muted">Their {target.open} open {target.open === 1 ? 'issue goes' : 'issues go'} back to the department's queue.</p>}
          {err && <p className="err" role="alert">{err}</p>}
          <button className="primary" disabled={busy}>{busy ? 'Saving…' : isNew ? 'Create account' : 'Save changes'}</button>
        </form>
      </div>
    </div>
  );
}

// Admin: every account. Department head: the officers of their own department.
export default function People({ user, onChanged, notify }) {
  const admin = user.role === 'admin';
  const [filter, setFilter] = useState({ role: 'staff', department: 'all', q: '' });
  const [list, setList] = useState(null), [err, setErr] = useState('');
  const [form, setForm] = useState(null); // null | 'new' | user

  const load = useCallback(() => {
    const p = {};
    if (admin) { p.role = filter.role; if (filter.department !== 'all') p.department = filter.department; }
    if (filter.q.trim()) p.q = filter.q.trim();
    return getUsers(p).then((u) => { setList(u); setErr(''); }).catch((e) => setErr(e.message));
  }, [admin, filter]);
  useEffect(() => { const t = setTimeout(load, filter.q ? 250 : 0); return () => clearTimeout(t); }, [load, filter.q]);

  const saved = (u, hadPassword) => {
    setForm(null); load(); onChanged();
    notify(hadPassword ? `Account created for ${u.name}. Share the password with them safely.` : `Saved ${u.name}`);
  };

  return (
    <div className="stack">
      <div className="toolbar">
        <h3>{admin ? 'People' : `${TYPES[user.department].label} team`}</h3>
        <button className="primary" onClick={() => setForm('new')}><Plus size={16} /> {admin ? 'Add account' : 'Add officer'}</button>
      </div>
      <div className="filters">
        <label className="search"><Search size={16} /><input value={filter.q} onChange={(e) => setFilter((p) => ({ ...p, q: e.target.value }))} placeholder="Search name or email" aria-label="Search people" /></label>
        {admin && (
          <>
            <select className="select" aria-label="Role" value={filter.role} onChange={(e) => setFilter((p) => ({ ...p, role: e.target.value }))}>
              <option value="staff">Staff (admins, heads, officers)</option><option value="officer">Field officers</option><option value="head">Department heads</option>
              <option value="admin">Admins</option><option value="citizen">Citizens</option>
            </select>
            <select className="select" aria-label="Department" value={filter.department} onChange={(e) => setFilter((p) => ({ ...p, department: e.target.value }))}>
              <option value="all">All departments</option>{Object.entries(TYPES).map(([k, t]) => <option key={k} value={k}>{t.icon} {t.label}</option>)}
            </select>
          </>
        )}
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Role</th><th>Department</th><th>Open work</th><th>Status</th><th /></tr></thead>
          <tbody>
            {list?.map((u) => (
              <tr key={u.id} className={u.active ? '' : 'off'}>
                <td><div className="cell-text"><span>{u.name}{u.id === user.id && ' (you)'}</span><small>{u.email}</small></div></td>
                <td>{ROLE[u.role]}</td>
                <td>{u.department ? `${TYPES[u.department].icon} ${TYPES[u.department].label}` : '-'}</td>
                <td>{u.role === 'officer' || u.role === 'head' ? u.open : '-'}</td>
                <td>{u.active ? (u.mustChangePassword ? <span className="badge" style={{ background: '#fef3c7', color: '#92400e' }}>Password not changed</span> : <span className="badge" style={{ background: '#dcfce7', color: '#166534' }}>Active</span>) : <span className="badge" style={{ background: '#e2e8f0', color: '#334155' }}>Deactivated</span>}</td>
                <td>{(admin || u.role === 'officer') && <button className="ghost" onClick={() => setForm(u)}><Pencil size={14} /> Edit</button>}</td>
              </tr>
            ))}
            {!list && !err && <tr><td colSpan={6} className="empty">Loading…</td></tr>}
            {list?.length === 0 && <tr><td colSpan={6} className="empty">{admin ? 'Nobody matches.' : 'No officers yet. Add one to start assigning work.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {form && <UserForm me={user} target={form === 'new' ? null : form} onClose={() => setForm(null)} onSaved={saved} />}
    </div>
  );
}