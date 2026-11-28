// Mirrors the server's rules (server/rules.js) so the screens only show buttons that will work.
// The server checks every action again, so this is for convenience, not security.
export const isStaff = (u) => !!u && u.role !== 'citizen';
export const canChange = (u, i) => !!u && (u.role === 'admin' || (u.role === 'head' && u.department === i.type));
export const canWork = (u, i) => canChange(u, i) || (!!u && u.role === 'officer' && u.department === i.type && i.assignedId === u.id);
export const canSeeInternal = (u, i) => !!u && (u.role === 'admin' || (['head', 'officer'].includes(u.role) && u.department === i.type));
export const OFFICER_STATUSES = ['review', 'assigned', 'resolved'];
export const statusChoices = (u, i, all) => (canChange(u, i) ? all : all.filter((s) => OFFICER_STATUSES.includes(s) || s === i.status));