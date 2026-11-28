import { createContext, useContext, useEffect, useState } from 'react';
import { me } from './api';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => { try { const u = JSON.parse(localStorage.getItem('user') || 'null'); return u && typeof u.name === 'string' && ['citizen', 'officer', 'head', 'admin'].includes(u.role) ? u : null; } catch { return null; } });
  const save = ({ token, user }) => {
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(user));
    setUser(user);
  };
  const logout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setUser(null);
  };
  // Roles can change while someone stays signed in, so refresh the saved profile once on start
  useEffect(() => {
    if (!localStorage.getItem('token')) return;
    me().then(({ user }) => { localStorage.setItem('user', JSON.stringify(user)); setUser(user); }).catch(() => {});
  }, []);
  useEffect(() => {
    const out = () => setUser(null); // api.js fires this when the server says the session expired
    window.addEventListener('auth-expired', out);
    return () => window.removeEventListener('auth-expired', out);
  }, []);
  return <Ctx.Provider value={{ user, save, logout, update: (u) => { localStorage.setItem('user', JSON.stringify(u)); setUser(u); } }}>{children}</Ctx.Provider>;
}