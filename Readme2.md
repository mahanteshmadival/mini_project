# CivicTrack (Hassan edition)

React + Vite + Google Maps / Express + MongoDB.

## Setup
1. `server`: copy `.env.example` to `.env`, set MONGO_URI, JWT_SECRET and STAFF_PASSWORD, then `npm install` and `npm run dev`.
2. `client`: copy `.env.example` to `.env` (Google Maps key and Map ID), then `npm install` and `npm run dev`.
3. Boundary file in `client/public/districts/`:
   - `hassan.geojson`: https://nominatim.openstreetmap.org/search?q=Hassan+district+Karnataka&format=geojson&polygon_geojson=1&limit=3
     (keep only the large district polygon)

   Map data (c) OpenStreetMap contributors.

## Accounts and roles
- Anyone can register as a citizen (report and like).
- Created automatically on first start (password = STAFF_PASSWORD, and each is asked to change it at first sign-in):
  `admin@civic.local` and one head per department: `pothole@`, `streetlight@`, `garbage@`, `footpath@`, `waterleak@civic.local`.
- **Admin**: everything below, in every department, plus People, Settings and deleting reports.
- **Department head**: manages their department's issues and the field officers of that department.
- **Field officer**: works on the issues assigned to them (Under review, Assigned, Resolved). Only a head or admin can close an issue.
- There are no deadlines or time limits for departments. An issue stays open until it is resolved and nothing is marked late.

## Dashboard (staff only, the Dashboard tab)
| Section | Who | What |
|---|---|---|
| Overview | all staff | Open / unassigned / urgent counts, resolution rate, average and median time to resolve, 14-day new vs resolved chart, status breakdown, department table (admin), problem places, team workload. Scope: this district or all districts. |
| Issues / My work | all staff | Search, filter (status, department, assignee, urgent), sort, paging, **bulk** status / assign / urgent flag on up to 100 issues, **CSV export**. |
| People / Team | admin, head | Add accounts, edit name, role and department (admin), reset password, deactivate. Deactivating someone puts their open issues back in the department queue. A head only manages their own officers. |
| Activity | admin, head | Who did what and when (status, assignment, urgent, transfer, notes, photos, deletes, exports, account changes). A head sees their department. |
| Settings | admin | Duplicate detection radius (10-500 m, default 50 m). |

On an issue (the side panel), the department can: update the status with a message shown in the public timeline, assign it to a team member,
flag it urgent, move it to another department (wrong type), write **internal** notes (department only) or **public** updates, add an **after photo**,
and the admin can delete the report. Citizens see public updates, the after photo and the history.

Everything is checked again on the server, so a hidden button can't be bypassed. Every change is written to the activity log.

## Duplicates and priority
Same type, same district, still open, within 50 m (DUP_RADIUS_M in server/index.js) = same issue: its report count goes up.
Priority score = reports + likes. Colour: 1-2 white, 3-5 green, 6-9 yellow, 10+ red (HEAT in client/src/constants.js).

## Add a district
Only the selected district's reports and boundary are loaded and drawn, so nothing else is needed on the server.
1. Download the district polygon (OSM data, admin_level=5).
   - Find the district's relation id: search it on https://www.openstreetmap.org and open the result ("Relation: ... (id)").
   - District: `https://nominatim.openstreetmap.org/lookup?osm_ids=R<ID>&format=geojson&polygon_geojson=1` (save as raw/<id>.json)
2. From `client`, run: `node tools/add-district.mjs <id> "<Name>" raw/<id>.json`
   It keeps the district polygon, writes it into `public/districts/` and adds the district to DISTRICTS in `src/constants.js`.
   The id is lowercase letters, numbers and hyphens (e.g. `dakshina-kannada`).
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
- `cd server && npm test`: duplicate detection (50 m, same type, open only, one count per person), permissions (head, officer, admin), department actions (status, assign, transfer, urgent), user management rules, statistics, CSV export safety, validation, priority score.
- `cd client && npm test`: priority colour thresholds, point-in-polygon check used for "outside the district".
- `cd server && npm test` also covers the phone links: one use, owner only, 10 minute expiry, limits.