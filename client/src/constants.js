// To add a district: add an entry here and put its boundary GeoJSON file in client/public/districts/
export const DISTRICTS = [
  { id: 'hassan', name: 'Hassan', boundary: '/districts/hassan.geojson',
    bounds: { south: 12.2, west: 75.52, north: 13.57, east: 76.66 } },
  { id: 'mandya', name: 'mandya', boundary: '/districts/mandya.geojson',
    bounds: { south: 12.198, west: 76.31, north: 13.075, east: 77.354 } },
];

// score = people who reported the issue + likes. Pin and badge colour follow it: white, green, yellow, red.
export const HEAT = [
  { min: 10, label: 'Critical', color: '#dc2626', border: '#fff', text: '#fff', scale: 1.35 },
  { min: 6, label: 'High', color: '#facc15', border: '#fff', text: '#713f12', scale: 1.2 },
  { min: 3, label: 'Medium', color: '#22c55e', border: '#fff', text: '#fff', scale: 1.1 },
  { min: 0, label: 'Low', color: '#ffffff', border: '#64748b', text: '#334155', scale: 1 },
];
export const heat = (score) => HEAT.find((h) => score >= h.min);
export const FLOW = ['submitted', 'review', 'assigned', 'resolved', 'closed'];

// Cloud-styled Map ID (lets you hide places of interest). DEMO_MAP_ID works for testing but shows everything.
export const MAP_ID = import.meta.env?.VITE_GOOGLE_MAP_ID || 'DEMO_MAP_ID';

// Each type has a colour AND an icon, so the map never relies on colour alone.
export const TYPES = {
  pothole: { label: 'Pothole', color: '#dc2626', icon: '🚧' },
  streetlight: { label: 'Streetlight', color: '#16a34a', icon: '💡' },
  garbage: { label: 'Garbage', color: '#d97706', icon: '🗑️' },
  footpath: { label: 'Footpath', color: '#9333ea', icon: '🚶' },
  waterleak: { label: 'Water leak', color: '#2563eb', icon: '💧' },
};

// Status colours are separate from type colours and none of them reads as "error".
export const STATUS = {
  submitted: { label: 'Submitted', color: '#92400e', bg: '#fef3c7' },
  review: { label: 'Under review', color: '#1e40af', bg: '#dbeafe' },
  assigned: { label: 'Assigned', color: '#5b21b6', bg: '#ede9fe' },
  resolved: { label: 'Resolved', color: '#166534', bg: '#dcfce7' },
  closed: { label: 'Closed', color: '#334155', bg: '#e2e8f0' },
};

export const ROLE = { citizen: 'Citizen', officer: 'Field officer', head: 'Department head', admin: 'Admin' };
export const ACTION = {
  status: 'Status change', assign: 'Assignment', urgent: 'Urgent flag', transfer: 'Transfer', note: 'Note', photo: 'After photo',
  delete: 'Deleted report', export: 'CSV export', 'user.create': 'Account created', 'user.update': 'Account updated', settings: 'Settings',
};