// Adds a district to CivicTrack in one command.
//   node tools/add-district.mjs <id> "<Name>" <district.geojson>
// Example: node tools/add-district.mjs mysuru "Mysuru" raw/mysuru.json
//
// It keeps only the district polygon, writes public/districts/<id>.geojson,
// and adds the district to DISTRICTS in src/constants.js.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [id, name, districtFile] = process.argv.slice(2);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('Error: ' + m); process.exit(1); };
if (!id || !name || !districtFile) fail('usage: node tools/add-district.mjs <id> "<Name>" <district.geojson>');
if (!/^[a-z0-9-]+$/.test(id)) fail('the id must be lowercase letters, numbers or hyphens, e.g. dakshina-kannada');

const read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return fail(`cannot read ${f} as JSON (${e.message})`); } };
const polys = (gj) => (gj.features ?? [gj]).filter((f) => ['Polygon', 'MultiPolygon'].includes(f.geometry?.type));
const parts = (f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).map((p) => p[0]); // outer rings
const box = (f) => {
  const b = { w: 180, s: 90, e: -180, n: -90 };
  for (const [x, y] of parts(f).flat()) { b.w = Math.min(b.w, x); b.e = Math.max(b.e, x); b.s = Math.min(b.s, y); b.n = Math.max(b.n, y); }
  return b;
};
const area = (f) => { const b = box(f); return (b.e - b.w) * (b.n - b.s); };
const label = (f) => f.properties?.display_name ?? f.properties?.name ?? f.properties?.['name:en'] ?? '(unnamed)';

// 1. the district: if the file has several polygons (district, city, sub-areas...), the biggest one is the district
const dist = polys(read(districtFile)).sort((a, b) => area(b) - area(a))[0];
if (!dist) fail('no polygon found in ' + districtFile + '. Was the Nominatim link opened with polygon_geojson=1?');
const b = box(dist);
console.log(`District polygon: ${label(dist)}\n  covers lat ${b.s.toFixed(3)}..${b.n.toFixed(3)}, lng ${b.w.toFixed(3)}..${b.e.toFixed(3)}. If that is not ${name}, use another file.`);
const districtGeo = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { name }, geometry: dist.geometry }] };

// 2. write the file
const out = path.join(root, 'public', 'districts');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, `${id}.geojson`), JSON.stringify(districtGeo));

// 3. register it
const cfg = path.join(root, 'src', 'constants.js');
let src = fs.readFileSync(cfg, 'utf8');
if (src.includes(`id: '${id}'`)) console.log(`\n"${id}" is already listed in src/constants.js, so only the boundary files were refreshed.`);
else {
  const r = (v, d) => Math.round((v + d) * 1000) / 1000; // a little padding: used for the first frame and as a fallback
  const entry = `  { id: '${id}', name: '${name.replace(/'/g, "\\'")}', boundary: '/districts/${id}.geojson',\n` +
    `    bounds: { south: ${r(b.s, -0.02)}, west: ${r(b.w, -0.02)}, north: ${r(b.n, 0.02)}, east: ${r(b.e, 0.02)} } },\n`;
  const start = src.indexOf('export const DISTRICTS = ['), end = start < 0 ? -1 : src.indexOf('\n];', start);
  if (end < 0) fail('could not find DISTRICTS in src/constants.js. Add this entry yourself:\n' + entry);
  fs.writeFileSync(cfg, src.slice(0, end + 1) + entry + src.slice(end + 1));
  console.log(`\nAdded "${name}" to DISTRICTS in src/constants.js.`);
}
console.log('Done. Refresh the browser (the dropdown now lists the district).');