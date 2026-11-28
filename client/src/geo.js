const cache = {};
export const loadGeo = (url) => (cache[url] ??= fetch(url).then((r) => r.json()));

const inRing = (ring, x, y) => {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

// Is the point inside the GeoJSON polygon(s)?
export const contains = (gj, lat, lng) =>
  (gj.features ?? [gj])
    .flatMap((f) => (f.geometry?.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry?.type === 'MultiPolygon' ? f.geometry.coordinates : []))
    .some(([outer, ...holes]) => inRing(outer, lng, lat) && !holes.some((h) => inRing(h, lng, lat)));

// Usable coordinates: real numbers on Earth, and not (0, 0), which cameras write when they had no GPS fix
export const validPos = (lat, lng) =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);

// Reads coordinates the way a Gallery or Google Photos shows them, 13°0'33.1"N, 76°7'12.8"E, or as plain decimals, 13.0092, 76.1202.
// Returns { lat, lng } or null when the text is not a pair of coordinates.
export function parseCoords(text) {
  const s = String(text ?? '')
    .replace(/(^|[^A-Za-z])[Oo](?![A-Za-z])/g, '$10') // a letter O typed instead of a zero
    .replace(/[′’‘´`]/g, "'").replace(/[″”“]/g, '"').replace(/''/g, '"');
  if (!/[°º.]|\d\s*[NSEW](?![A-Za-z])/i.test(s)) return null; // "12 13" is a place query, not coordinates
  const parts = [...s.matchAll(/(-?\d+(?:\.\d+)?)\s*[°º]?\s*(?:(\d+(?:\.\d+)?)\s*')?\s*(?:(\d+(?:\.\d+)?)\s*")?\s*([NSEWnsew])?(?![A-Za-z])/g)];
  if (parts.length !== 2) return null;
  const read = ([, d, m, sec, h]) => {
    if (Number(m ?? 0) >= 60 || Number(sec ?? 0) >= 60) return null;
    const v = Math.abs(Number(d)) + Number(m ?? 0) / 60 + Number(sec ?? 0) / 3600;
    return { v: d.startsWith('-') || /^[SWsw]$/.test(h ?? '') ? -v : v, h: h?.toUpperCase() };
  };
  let [a, b] = parts.map(read);
  if (!a || !b) return null;
  if (a.h === 'E' || a.h === 'W' || b.h === 'N' || b.h === 'S') [a, b] = [b, a]; // longitude was written first
  if ((a.h && !'NS'.includes(a.h)) || (b.h && !'EW'.includes(b.h))) return null; // two Norths, two Easts...: not a real pair
  return validPos(a.v, b.v) ? { lat: a.v, lng: b.v } : null;
}

// Is the point inside the district? Remembers answers, so re-checking a long list after every small update stays cheap.
export const makeInside = (geo) => {
  const seen = new Map();
  return (lat, lng) => {
    const k = `${lat},${lng}`;
    let v = seen.get(k);
    if (v === undefined) seen.set(k, (v = contains(geo, lat, lng)));
    return v;
  };
};

// Put items that sit on (almost) the same spot into one group, so the map can lay their pins out side by side.
// Items within `meters` of a group's first item join that group.
export function groupNearby(items, getPos, meters = 12) {
  const groups = [];
  for (const item of items) {
    const [lat, lng] = getPos(item);
    const g = groups.find((x) => {
      const dy = (lat - x.lat) * 111320, dx = (lng - x.lng) * 111320 * Math.cos((x.lat * Math.PI) / 180);
      return dx * dx + dy * dy <= meters * meters;
    });
    if (g) g.items.push(item); else groups.push({ lat, lng, items: [item] });
  }
  return groups;
}

// Centre the map on a spot at (at least) `minZoom`. Panning and zooming in two separate calls fight each other
// and end up off target, so a zoom change is one camera move; when no zoom is needed it glides with panTo.
export function flyTo(map, lat, lng, minZoom) {
  const zoom = Math.max(map.getZoom?.() ?? 0, minZoom);
  if ((map.getZoom?.() ?? 0) >= minZoom) return map.panTo({ lat, lng });
  if (map.moveCamera) return map.moveCamera({ center: { lat, lng }, zoom });
  map.setZoom(zoom); map.setCenter({ lat, lng });
}