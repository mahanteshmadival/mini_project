import { contains, loadGeo, parseCoords, validPos } from './geo.js';

// Free place search (OpenStreetMap Nominatim): only inside the district box, then only inside the district outline
export async function searchPlaces(q, district) {
  const typed = parseCoords(q); // coordinates copied from a Gallery: no search needed, just check they are inside the district
  if (typed) {
    let inside = true;
    try { inside = contains(await loadGeo(district.boundary), typed.lat, typed.lng); } catch { /* no outline file yet: accept */ }
    return inside ? [{ id: 'coords', name: `Coordinates ${typed.lat.toFixed(5)}, ${typed.lng.toFixed(5)}`, lat: typed.lat, lng: typed.lng }] : [];
  }
  const b = district.bounds;
  const params = new URLSearchParams({ q, format: 'jsonv2', limit: '8', countrycodes: 'in', bounded: '1', viewbox: `${b.west},${b.north},${b.east},${b.south}` });
  const r = await fetch(`https://nominatim.openstreetmap.org/search?${params}`);
  if (!r.ok) throw new Error('search failed');
  let boundary = null;
  try { boundary = await loadGeo(district.boundary); } catch { /* no outline file yet: the box is enough */ }
  return (await r.json())
    .map((x) => ({ id: x.place_id, name: x.display_name, lat: Number(x.lat), lng: Number(x.lon) }))
    .filter((x) => validPos(x.lat, x.lng) && (!boundary || contains(boundary, x.lat, x.lng)))
    .slice(0, 5);
}