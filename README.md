# CivicTrack (Hassan edition)

React + Vite + Google Maps / Express + MongoDB.

## Setup
1. `server`: copy `.env.example` to `.env`, set MONGO_URI, JWT_SECRET and STAFF_PASSWORD, then `npm install` and `npm run dev`.
2. `client`: copy `.env.example` to `.env` (Google Maps key and Map ID), then `npm install` and `npm run dev`.
3. Boundary files in `client/public/districts/`:
   - `hassan.geojson`: https://nominatim.openstreetmap.org/search?q=Hassan+district+Karnataka&format=geojson&polygon_geojson=1&limit=3
     (keep only the large district polygon)
   - `hassan-taluks.geojson`: on https://overpass-turbo.eu run the query below, then Export > GeoJSON.
     Remove any taluk that is not in Hassan district.

       [out:json][timeout:60];
       rel["boundary"="administrative"]["admin_level"="5"]["name:en"="Hassan"];
       map_to_area->.d;
       rel(area.d)["boundary"="administrative"]["admin_level"="6"];
       out geom;

   Map data (c) OpenStreetMap contributors.

## Accounts
- Anyone can register as a citizen (report and like).
- Created automatically on first start (password = STAFF_PASSWORD):
  `admin@civic.local` and one head per department: `pothole@`, `streetlight@`, `garbage@`, `footpath@`, `waterleak@civic.local`.
  Only the matching head (or the admin) can change a report's status.

## Duplicates and priority
Same type, same district, still open, within 50 m (DUP_RADIUS_M in server/index.js) = same issue: its report count goes up.
Priority score = reports + likes. Colour: 1-2 white, 3-5 green, 6-9 yellow, 10+ red (HEAT in client/src/constants.js).

## Add a district
Only the selected district's reports and boundary are loaded and drawn, so nothing else is needed on the server.
1. Download the district polygon and its taluks (OSM data): district admin_level=5, taluk admin_level=6.
   - Find the district's relation id: search it on https://www.openstreetmap.org and open the result ("Relation: ... (id)").
   - District: `https://nominatim.openstreetmap.org/lookup?osm_ids=R<ID>&format=geojson&polygon_geojson=1` (save as raw/<id>.json)
   - Taluks: on https://overpass-turbo.eu run the query below, then Export > download as GeoJSON (save as raw/<id>-taluks.json)

       [out:json][timeout:90];
       rel(<ID>);
       map_to_area->.d;
       rel(area.d)["boundary"="administrative"]["admin_level"="6"];
       out geom;
2. From `client`, run: `node tools/add-district.mjs <id> "<Name>" raw/<id>.json raw/<id>-taluks.json`
   It keeps the district polygon, drops taluks of neighbouring districts, writes the two files into `public/districts/`
   and adds the district to DISTRICTS in `src/constants.js`. The id is lowercase letters, numbers and hyphens (e.g. `dakshina-kannada`).
3. Refresh the browser. Map data (c) OpenStreetMap contributors.

## Upload from phone (QR code)
On the report form, **Upload from phone** shows a QR code. The phone scans it, opens a small page (`/m/<code>`), sends a photo, and the photo
appears in the form on the computer. The code works once and lasts 10 minutes. No login is needed on the phone.
- The location is taken from the photo when the phone keeps it. If not, the phone page offers "Use this phone's current location" (a button the person taps),
  or the person places the pin on the computer. Many Android phones remove the location from photos picked in a browser.
- The phone must be able to open your site. Set `VITE_PUBLIC_URL` in `client/.env` to an address the phone can reach, for example
  `VITE_PUBLIC_URL=http://192.168.1.20:5173` (your computer's Wi-Fi address; run `ipconfig` on Windows), then restart the client.
  A deployed site on a public https address needs nothing. The phone's own GPS button needs https.
- When you deploy, make unknown paths such as `/m/<code>` open `index.html` (a single-page-app rewrite on Netlify, Vercel, etc.).

## If something goes wrong
- **A page shows "... ran into a problem":** that screen is on purpose (it replaces a blank white page). Press "Try again", or send the grey message in it to the developer.
  To see more detail press F12 and open the Console tab.
- **The phone cannot open the QR link ("This site can't be reached"):**
  1. Open the same address on the computer itself. If that fails, restart the client (`npm run dev`): it now listens on the Wi-Fi address too.
  2. Check the address: in `ipconfig` use the one under "Wireless LAN adapter Wi-Fi", and put it in `client/.env` as `VITE_PUBLIC_URL=http://<address>:5173`.
  3. Windows Firewall: allow Node.js on Private networks, or in an Administrator Command Prompt run
     `netsh advfirewall firewall add rule name="Vite 5173" dir=in action=allow protocol=TCP localport=5173`
  4. College and office Wi-Fi often stops devices from talking to each other. Use the phone's hotspot (connect the PC to it) or a tunnel
     (`cloudflared tunnel --url http://localhost:5173`, then use the https address it prints as `VITE_PUBLIC_URL`).
- Keep the project outside OneDrive (for example `C:\projects`): OneDrive touching files makes the dev server reload pages by itself.

## Tests
- `cd server && npm test`: duplicate detection (50 m, same type, open only, one count per person), permissions, validation, priority score.
- `cd client && npm test`: priority colour thresholds, point-in-polygon check used for "outside the district".
- `cd server && npm test` also covers the phone links: one use, owner only, 10 minute expiry, limits.
