import { useState } from 'react';
import { X } from 'lucide-react';
import { authApi } from '../api';
import { useAuth } from '../auth';

export default function AuthModal({ onClose }) {
  const { save } = useAuth();
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    try { save(await authApi(mode, f)); onClose(); } catch (x) { setErr(x.message); setBusy(false); }
  }

  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal narrow" role="dialog" aria-modal="true" aria-label="Sign in">
        <form onSubmit={submit}>
          <h2>{mode === 'login' ? 'Sign in' : 'Create account'}<button type="button" className="icon" onClick={onClose} aria-label="Close"><X size={20} /></button></h2>
          {mode === 'register' && <label className="field">Name<input required value={f.name} onChange={set('name')} /></label>}
          <label className="field">Email<input required type="email" value={f.email} onChange={set('email')} /></label>
          <label className="field">Password<input required type="password" minLength={6} value={f.password} onChange={set('password')} /></label>
          {err && <p className="err" role="alert">{err}</p>}
          <button className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</button>
          <button type="button" className="ghost" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>
            {mode === 'login' ? 'New here? Create an account' : 'Have an account? Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}
