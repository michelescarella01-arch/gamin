# Field Log — live Garmin dashboard

This turns your static `field-log.html` into a site that automatically
pulls fresh data from Garmin Connect every 15 minutes, no manual export
needed.

## How it works

- `index.html` — your dashboard. On every page load it fetches
  `/.netlify/functions/get-garmin-data` instead of using embedded data.
- `netlify/functions/sync-garmin.js` — a **scheduled function** that runs
  every 15 minutes (see `netlify.toml`), logs into Garmin Connect, and
  saves your latest stats into Netlify's built-in storage (Blobs).
- `netlify/functions/get-garmin-data.js` — a normal function the page
  calls to read that stored data back out. Fast, and never touches
  Garmin directly.

## Deploy steps

1. **Push this folder to a new GitHub repository.**
   If you're not comfortable with git commands, GitHub Desktop or the
   "Add file → Upload files" button on github.com both work — just make
   sure the folder structure (including `netlify/functions/`) stays intact.

2. **In Netlify: "Add new site" → "Import an existing project" → connect
   the GitHub repo you just created.**
   Build settings: leave build command empty, publish directory `.`
   (Netlify will read `netlify.toml` automatically).

3. **Add your Garmin credentials as environment variables.**
   In the Netlify site dashboard: **Site configuration → Environment
   variables → Add a variable**, add two:
   - `GARMIN_EMAIL` — your Garmin Connect login email
   - `GARMIN_PASSWORD` — your Garmin Connect password

   These stay private to Netlify and are never visible in your code or
   in the deployed site.

4. **Deploy.** Netlify will install dependencies from `package.json`
   automatically.

5. **Trigger the first sync manually** so you don't have to wait 15
   minutes: go to **Functions** tab in Netlify → find `sync-garmin` →
   there's a "Trigger function" / run button, or just visit
   `https://YOURSITE.netlify.app/.netlify/functions/sync-garmin` once in
   a browser tab.

6. Visit your site. Refresh any time — it always shows the latest
   synced data (max ~15 min old, bounded by how often your watch itself
   syncs to Garmin's servers).

## If something breaks

Garmin has no official personal API — this uses an unofficial library
(`@gooin/garmin-connect`) that reverse-engineers Garmin's own app
traffic. If Garmin changes something internally, the sync can start
failing. Check **Netlify → Functions → sync-garmin → logs** first; the
error message usually says what broke.

The field mapping in `sync-garmin.js` (which Garmin API fields map to
which dashboard fields) was written without a live Garmin account to
test against, so double check the numbers look right after the first
real sync — some field names may need small tweaks. Send me the
Netlify function log if anything looks off and I'll fix the mapping.
