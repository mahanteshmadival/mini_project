// Changes a department makes to an issue. They only touch the object they are given (no database),
// so the permission rules can be unit-tested. Each returns { error, code } or { changed }.
import { STATUSES, TYPES, OPEN_STATUSES, canChangeStatus, canSetStatus } from './rules.js';

export const NOTE_MAX = 300;
const clean = (s, n) => String(s ?? '').trim().slice(0, n);
const label = (t) => (t === 'waterleak' ? 'water leak' : t);
const headOnly = (issue) => ({ error: `Only the ${label(issue.type)} department head can do this.`, code: 403 });

export function applyStatus(issue, user, status, note, now = new Date()) {
  if (!STATUSES.includes(status)) return { error: 'Unknown status', code: 400 };
  if (!canSetStatus(user, issue, status)) {
    return user?.role === 'officer' && user.department === issue.type && String(issue.assignedTo) === String(user._id)
      ? { error: 'Officers can set Under review, Assigned or Resolved. Ask the department head to close an issue.', code: 403 }
      : { error: `Only the ${label(issue.type)} department head can change this status.`, code: 403 };
  }
  if (issue.status === status) return { changed: false };
  issue.status = status;
  issue.history.push({ status, by: user.name, note: clean(note, NOTE_MAX) || undefined, at: now });
  if (status === 'resolved' || (status === 'closed' && !issue.resolvedAt)) issue.resolvedAt = now;
  if (OPEN_STATUSES.includes(status)) issue.resolvedAt = undefined; // re-opened
  return { changed: true };
}

// officer = a user document (or null to remove the assignee)
export function applyAssign(issue, user, officer, now = new Date()) {
  if (!canChangeStatus(user, issue)) return headOnly(issue);
  if (!officer) {
    if (!issue.assignedTo) return { changed: false };
    issue.assignedTo = undefined; issue.assignedName = undefined;
    if (issue.status === 'assigned') { issue.status = 'review'; }
    issue.history.push({ status: issue.status, by: user.name, note: 'Assignee removed', at: now });
    return { changed: true };
  }
  if (!['officer', 'head'].includes(officer.role) || officer.department !== issue.type || officer.active === false)
    return { error: `Pick an active member of the ${label(issue.type)} department.`, code: 400 };
  if (String(issue.assignedTo) === String(officer._id)) return { changed: false };
  issue.assignedTo = officer._id; issue.assignedName = officer.name;
  if (issue.status === 'submitted' || issue.status === 'review') issue.status = 'assigned';
  issue.history.push({ status: issue.status, by: user.name, note: `Assigned to ${officer.name}`, at: now });
  return { changed: true };
}

// Send an issue to another department (it was reported under the wrong type)
export function applyTransfer(issue, user, type, now = new Date()) {
  if (!canChangeStatus(user, issue)) return headOnly(issue);
  if (!TYPES.includes(type)) return { error: 'Unknown department', code: 400 };
  if (type === issue.type) return { changed: false };
  const from = issue.type;
  issue.type = type; issue.assignedTo = undefined; issue.assignedName = undefined;
  if (issue.status === 'assigned') issue.status = 'review';
  issue.history.push({ status: issue.status, by: user.name, note: `Moved from the ${label(from)} to the ${label(type)} department`, at: now });
  return { changed: true };
}

export function applyUrgent(issue, user, urgent) {
  if (!canChangeStatus(user, issue)) return headOnly(issue);
  if (!!issue.urgent === !!urgent) return { changed: false };
  issue.urgent = !!urgent;
  return { changed: true };
}
