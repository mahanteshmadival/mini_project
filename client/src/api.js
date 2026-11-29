import { useCallback, useEffect, useState } from 'react';

const call = async (url, { json, ...opts } = {}) => {
  const token = localStorage.getItem('token');
  const r = await fetch(url, {
    ...opts,
    body: json ? JSON.stringify(json) : opts.body,
    headers: { ...(json && { 'Content-Type': 'application/json' }), ...(token && { Authorization: `Bearer ${token}` }) },
  });
  if (r.status === 401 && token) { // expired or invalid session: sign the user out everywhere
    localStorage.removeItem('token'); localStorage.removeItem('user');
    window.dispatchEvent(new Event('auth-expired'));
  }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Request failed');
  return r.json();
};

export const authApi = (kind, json) => call(`/api/auth/${kind}`, { method: 'POST', json });
export const createIssue = (formData) => call('/api/issues', { method: 'POST', body: formData });
export const toggleLike = (id) => call(`/api/issues/${id}/like`, { method: 'POST' });
export const setStatus = (id, status, note) => call(`/api/issues/${id}/status`, { method: 'PATCH', json: { status, note } });

// Departments and admin
const patch = (url, json) => call(url, { method: 'PATCH', json });
export const assignIssue = (id, officerId) => patch(`/api/issues/${id}/assign`, { officerId });
export const setUrgent = (id, urgent) => patch(`/api/issues/${id}/urgent`, { urgent });
export const transferIssue = (id, type) => patch(`/api/issues/${id}/transfer`, { type });
export const addNote = (id, text, internal) => call(`/api/issues/${id}/notes`, { method: 'POST', json: { text, internal } });
export const removeNote = (id, noteId) => call(`/api/issues/${id}/notes/${noteId}`, { method: 'DELETE' });
export const addAfterPhoto = (id, file) => { const f = new FormData(); f.append('photo', file); return call(`/api/issues/${id}/after-photo`, { method: 'POST', body: f }); };
export const editIssue = (id, fields) => patch(`/api/issues/${id}`, fields);
export const deleteIssue = (id) => call(`/api/issues/${id}`, { method: 'DELETE' });
export const bulkIssues = (json) => call('/api/issues/bulk', { method: 'POST', json });

export const getStats = (params) => call(`/api/stats?${new URLSearchParams(params)}`);
export const getAudit = (params) => call(`/api/audit?${new URLSearchParams(params)}`);
export const getUsers = (params = {}) => call(`/api/users?${new URLSearchParams(params)}`);
export const createUser = (json) => call('/api/users', { method: 'POST', json });
export const updateUser = (id, json) => patch(`/api/users/${id}`, json);
export const getSettings = () => call('/api/admin/settings');
export const saveSettings = (json) => call('/api/admin/settings', { method: 'PUT', json });
export const me = () => call('/api/auth/me');
export const changePassword = (current, next) => call('/api/auth/password', { method: 'POST', json: { current, next } });

// CSV download: fetched with the sign-in token, then saved through a temporary link
export async function downloadCsv(params) {
  const r = await fetch(`/api/export?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Export failed');
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await r.blob()), download: 'civictrack-issues.csv' });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// Members of the departments (for the "assign to" lists). Only heads and admins can assign, so only they load it.
export function useTeam(user) {
  const [team, setTeam] = useState([]);
  const reload = useCallback(() => {
    if (!user || !['head', 'admin'].includes(user.role)) return setTeam([]);
    getUsers({ role: 'staff' }).then((u) => setTeam(u.filter((x) => x.active && ['officer', 'head'].includes(x.role)))).catch(() => {});
  }, [user?.id, user?.role]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { reload(); }, [reload]);
  return { team, reload };
}

export const hours = (h) => (h === null || h === undefined ? '-' : h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h)} h` : `${(h / 24).toFixed(1)} days`);

export const startPhoneLink = () => call('/api/phone-sessions', { method: 'POST' });
export const checkPhoneLink = (token) => call(`/api/phone-sessions/${token}`);

export const ago = (d) => {
  const s = (Date.now() - new Date(d)) / 1000;
  for (const [n, u] of [[86400, 'd'], [3600, 'h'], [60, 'm']]) if (s >= n) return `${Math.floor(s / n)}${u} ago`;
  return 'just now';
};

// Loads one district's issues. Issues of another district are never shown while a new one loads,
// and a slow answer for the old district cannot overwrite the new one.
export function useIssues(district, userId) {
  const [data, setData] = useState({ district: null, items: [], error: false });
  useEffect(() => {
    let live = true;
    call(`/api/issues?district=${district}`)
      .then((items) => live && setData({ district, items, error: false }))
      .catch(() => live && setData({ district, items: [], error: true }));
    return () => { live = false; };
  }, [district, userId]);
  const ready = data.district === district;
  const issues = ready ? data.items : [];
  const state = !ready ? 'loading' : data.error ? 'error' : 'ready';
  const put = useCallback((i) => setData((d) => ({ ...d, items: d.items.some((x) => x._id === i._id) ? d.items.map((x) => (x._id === i._id ? i : x)) : [i, ...d.items] })), []);
  const drop = useCallback((id) => setData((d) => ({ ...d, items: d.items.filter((x) => x._id !== id) })), []);
  return { issues, state, put, drop };
}