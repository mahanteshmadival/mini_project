import { useState } from 'react';
import { LogOut, X } from 'lucide-react';
import { ROLE, TYPES } from '../constants';
import { changePassword } from '../api';
import { useAuth } from '../auth';

export default function AccountModal({ onClose, notify }) {
  const { user, update, logout } = useAuth();
  const [f, setF] = useState({ current: '', next: '' });
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault(); setBusy(true); setErr('');
    try { update((await changePassword(f.current, f.next)).user); notify('Password changed'); onClose(); } catch (x) { setErr(x.message); setBusy(false); }
  }
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal narrow" role="dialog" aria-modal="true" aria-label="Your account">
        <form onSubmit={submit}>
          <h2>{user.name}<button type="button" className="icon" onClick={onClose} aria-label="Close"><X size={20} /></button></h2>
          <p className="muted">{ROLE[user.role]}{user.department && ` · ${TYPES[user.department].label} department`}</p>
          {user.mustChangePassword && <p className="note-box">This account still has the password it was given. Please choose your own.</p>}
          <label className="field">Current password<input required type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></label>
          <label className="field">New password<input required type="password" minLength={6} autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></label>
          {err && <p className="err" role="alert">{err}</p>}
          <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
          <button type="button" className="ghost" onClick={() => { logout(); onClose(); }}><LogOut size={16} /> Sign out</button>
        </form>
      </div>
    </div>
  );
}