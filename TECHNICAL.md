# Climbing Logbook — Technical Documentation

## Technology Stack

### Frontend
- **HTML5 / CSS3 / Vanilla JavaScript (ES6+)** — single-file app in `index.html`, no build step
- **supabase-js v2** — loaded from the jsDelivr CDN, handles all database reads/writes and auth
- **Mobile-first responsive design** — built for logging at the gym

### Backend & Storage
- **Supabase (hosted Postgres)** — all climbing data lives in five tables
- **Supabase Auth** — email/password sign-in; the session persists in localStorage so sign-in is a one-time step per device
- **Row Level Security** — enabled on every table with authenticated-only policies, so the anon key embedded in the page source grants no access by itself

### Hosting & Integrations
- **GitHub Pages** — serves the static frontend; deploys automatically on push to `main`
- **GitHub Actions syntax gate** (`.github/workflows/syntax-check.yml`) — on every push and pull request, extracts the inline `<script>` block from `index.html` with a line-number-preserving awk pass and runs `node --check` on it, so a JavaScript syntax error can't reach the deployed page and error line numbers map 1:1 to `index.html` lines
- **Supabase MCP server** (`mcp.supabase.com`) — lets Claude query the database directly with SQL for reports, analysis, and charts

## System Architecture

```
┌────────────┐   HTTPS    ┌──────────────────┐  supabase-js   ┌──────────────────┐
│   Mobile   │ ─────────► │  Static web app  │ ─────────────► │     Supabase     │
│    user    │            │  (GitHub Pages)  │   REST + Auth  │    (Postgres)    │
└────────────┘            └──────────────────┘                └──────────────────┘
                                                                       ▲
┌────────────┐        Supabase MCP server (SQL)                        │
│   Claude   │ ────────────────────────────────────────────────────────┘
└────────────┘
```

Auth flow: on load the app reuses a persisted Supabase session from localStorage if one exists; otherwise it shows a sign-in panel and calls `supabase.auth.signInWithPassword(...)`. Every subsequent read/write carries the authenticated user's access token, which is what the RLS policies require.

## Database Schema

```sql
-- Lookup tables (dynamic, user-managed — drive the app's dropdowns)
CREATE TABLE locations (
  id        SERIAL PRIMARY KEY,
  name      TEXT UNIQUE NOT NULL,
  active    BOOLEAN DEFAULT true
);

CREATE TABLE exercises (
  id        SERIAL PRIMARY KEY,
  name      TEXT UNIQUE NOT NULL,
  active    BOOLEAN DEFAULT true
);

-- Core tables
CREATE TABLE sessions (
  session_id    TEXT PRIMARY KEY,   -- S-prefixed IDs, e.g. S1758849068880
  date          DATE NOT NULL,
  location      TEXT REFERENCES locations(name),
  rating        SMALLINT CHECK (rating BETWEEN 1 AND 10),
  notes         TEXT,
  media         TEXT,
  created_at    TIMESTAMPTZ NOT NULL,
  updated_at    TIMESTAMPTZ
);

CREATE TABLE climbs (
  climb_id              TEXT PRIMARY KEY,   -- C-prefixed IDs
  session_id            TEXT REFERENCES sessions(session_id),
  boulder_name          TEXT NOT NULL,
  grade                 TEXT,               -- grade encodes the system (V6 = V-scale, B0 = B-scale)
  send_status           TEXT CHECK (send_status IN ('Flash', 'Send', 'Attempt', 'Gave Up')),
  is_project            BOOLEAN DEFAULT false,
  attempts              SMALLINT,
  performance_highlight BOOLEAN DEFAULT false,
  notes                 TEXT,
  media                 TEXT,
  created_at            TIMESTAMPTZ NOT NULL,
  updated_at            TIMESTAMPTZ
);

CREATE TABLE training (
  training_id           TEXT PRIMARY KEY,   -- T-prefixed IDs
  date                  DATE NOT NULL,
  exercise              TEXT REFERENCES exercises(name),
  sets                  SMALLINT,
  reps                  SMALLINT,
  weight                NUMERIC,
  performance_highlight BOOLEAN DEFAULT false,
  notes                 TEXT,
  created_at            TIMESTAMPTZ NOT NULL,
  updated_at            TIMESTAMPTZ
);
```

### Relationships

- `climbs.session_id → sessions.session_id` — every climb belongs to a session
- `sessions.location → locations.name` — locations are constrained to the lookup table
- `training.exercise → exercises.name` — exercises are constrained to the lookup table

### Row Level Security

RLS is enabled on all five tables with a single policy each:

```sql
CREATE POLICY "authenticated only" ON <table>
  FOR ALL USING (auth.role() = 'authenticated');
```

The anon (public) key in the page source can therefore only be used to attempt sign-in — all data access requires a valid Supabase user session.

## Data Flow

All CRUD goes through the supabase-js client. Every write (insert/update/delete) is funneled through a shared `performWrite(query, action, successMessage)` helper, which awaits the query, routes failures to `reportWriteError` (auth-expiry vs. FK-violation vs. generic message), and shows the success toast — returning `true`/`false` so callers can bail early on failure. Timestamps (`created_at`/`updated_at`) are owned by the database (defaults + trigger), not the client.

```javascript
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Insert a session
await performWrite(sb.from('sessions').insert({
  session_id: 'S' + Date.now(),
  date, location, rating, notes, media
}), 'Save', 'Session Logged! 🎉');

// Load dropdown options
await sb.from('locations').select('name').eq('active', true).order('name');

// Edit / delete
await performWrite(sb.from('climbs').update({ notes, media }).eq('climb_id', id), 'Update', ...);
await performWrite(sb.from('training').delete().eq('training_id', id), 'Delete', ...);
```

Dropdowns for location and exercise are loaded from the `locations` and `exercises` tables (`active = true`, ordered by name), so adding a new gym or exercise is a database row, not a code change.

### Field descriptors

Each entity's fields are declared once in `ENTITY_FIELDS` (`{col, id, label, kind, ...}` per field), and a small per-`kind` handler map (`KIND`) drives all four JS paths from those declarations:

- **Create-submit and update reads** — `buildPayload(type, mode, item)` reads the form into a payload keyed by DB column, running validation (required fields collect into one `Please fill in ...` message; `posInt`/`float` kinds carry their own invalid-value messages).
- **Edit-form rendering** — `renderEditFields(type, item)` generates the edit form (`edit`-prefixed ids are derived, never stored). All attribute interpolation goes through `escapeHtml`; textarea content is set post-render via `safeSetValue`.
- **Create-form resets** — `resetCreateForm(type)` clears after a successful submit. Sticky fields (session location, climb session, training date) are marked `preserveOnReset`.

Two deliberately special kinds: `rating` (sessions) writes on update only if the row already had a rating or the user moved the slider — never the visual default onto a NULL row; `sessionSelect` (climbs) synthesizes a selected option when the climb's session is outside the 30-day `loadSessions` window, so a no-op save can't reassign `session_id`.

The **create-form HTML stays hand-written** (no-JS-before-first-paint, one-off structure like the boulder-name chips). Drift is caught by `assertFormDefinitions()` at startup, which verifies every descriptor's element exists with the right tag/type and shows a loud `Form definition mismatch` error otherwise. Adding a field = one descriptor entry + one create-form HTML block; the edit form, both reads, and the reset come from the descriptor.

## Claude Integration

The Supabase MCP server gives Claude direct SQL access to the database:

```sql
-- Project pipeline
SELECT s.date, s.location, c.boulder_name, c.grade, c.send_status
FROM sessions s JOIN climbs c ON s.session_id = c.session_id
WHERE c.is_project = true;

-- Training history for one exercise
SELECT * FROM training WHERE exercise = '20mm Lift' ORDER BY date DESC LIMIT 10;
```

Reports and charts run against live query results — no file fetching or token-limit truncation.

## Migration History

The app originally stored data as JSON files (`sessions.json`, `climbs.json`, `training.json`) committed to this GitHub repo via the GitHub Contents API. In July 2026 the data layer was migrated to Supabase:

- All rows were migrated with IDs preserved (the `S`/`C`/`T`-prefixed keys)
- Column renames: `videos` → `media`, `timestamp` → `created_at`, `lastUpdated` → `updated_at`
- Dropped fields: `rpe` (sessions — `rating` is the kept metric) and `gradeSystem` (climbs — the system is encoded in the grade value itself)

## v2 (in progress at `/v2/`)

v2 is being built alongside v1 and served at `/v2/` against the same database until cutover. The plan and architecture rules are in [docs/v2-planning.md](docs/v2-planning.md) (Theme C, section 9). In short: plain ES modules with no build step, all Supabase calls in `v2/js/db.js`, shared state in `v2/js/state.js`, hash routes in `v2/js/router.js`, one module per screen in `v2/js/screens/`, and plain logic functions in `v2/js/logic/`.

v1 and v2 share an origin, so they share the stored sign-in and the `lastLocation` preference.

Field definitions for sessions, climbs and training sets live in `v2/js/fields.js` (the v2 version of v1's `ENTITY_FIELDS`). `db.js` uses them to map rows, and `app.js` uses them to check a session, climb or set before saving. Columns not listed there (`media`) are never written by v2.

Climbing sessions (M3): tapping Start writes nothing. The session is inserted the first time Add Climb is tapped, or on Save Session, whichever comes first; after that, saves are updates. Climbs are optional, so a session with none can be saved. New IDs follow v1: `'S' + Date.now()` and `'C' + Date.now()`. A climb logged without a name is saved as `Unnamed <grade>`, because `boulder_name` can't be empty. Session notes that are still the bare template are saved as NULL.

Tapping a climb in a session opens Edit Climb (the Add Climb form, prefilled, at `#/session/<id>/climb/<climbId>`), with Save Changes and Delete Climb. Delete asks first in a bottom sheet (`components/confirm-sheet.js`, which M5 reuses for sessions).

Training sessions (M4) save the same way: tapping Start writes nothing, and the session (`session_type` = 'training', `location` NULL) is inserted on the first Log Set or on Save Session. Sets are optional, so a rating and Training Notes alone can be saved. Training Notes start blank and are saved as NULL when empty. Each Log Set inserts one `training` row: `'T' + Date.now()`, `sets` = 1, the session's `session_id` and `date`, `exercise`, `reps`, `weight`, `performance_highlight` false and `notes` NULL. Editing a set changes only `reps` and `weight`, so per-set notes and highlights saved by v1 are kept. v2 shows per-set notes read-only. An exercise added with no sets logged is never written. Changing a saved session's date also moves its sets to that date, because every set keeps its session's date (PART 2 of the migration relies on this).

The "Last:" line and an exercise's first-set values come from `db.getLastSet`: the exercise's latest `training` row dated before the session. It goes by the row's own date rather than its session, so v1 sets saved without a `session_id` before cutover still count. Step and display rules live in `v2/js/logic/steppers.js`.

### v2: file stamps

GitHub Pages lets browsers keep files for 10 minutes, so right after a push a phone could show old styles or mix old and new modules. To prevent that, every CSS and JS link in `v2/index.html` ends in `?v=` plus a short hash of the file. Modules still import each other by plain path; the import map sends each path to its stamped address. After changing, adding or removing anything in `v2/css/` or `v2/js/`, run `python tools/stamp.py` and commit `v2/index.html` with the change. The GitHub Actions check fails if a stamp is out of date. `index.html` itself isn't stamped, so an open page needs one refresh to pick up a new version.

### v2: updating supabase-js

v2 loads supabase-js as ES modules from jsDelivr's `+esm` builds through the import map in `v2/index.html`. The code imports it by its npm name, `@supabase/supabase-js`. Each file in its import graph (nine files at 2.110.2) is listed in the map's `integrity` section, and the browser refuses any file whose hash doesn't match. If jsDelivr ever rebuilds one of those files, v2 stops at "Loading…"; re-hashing fixes it.

To change the version, change it in the `imports` entry, then fetch each file in the graph and compute its hash: start at the `+esm` URL, follow every `from"/npm/…"` import, and hash each file with `openssl dgst -sha384 -binary FILE | openssl base64 -A`. Replace the whole `integrity` section, since the dependency versions change too.

## File Structure

```
climbing-logbook/
├── index.html          # v1: the entire application (markup, styles, logic)
├── v2/                 # v2, in progress (index.html, css/, js/); see "v2" above
├── README.md           # Project overview and data structure
├── TECHNICAL.md        # This document
├── tools/              # stamp.py: file stamps for v2 (see "v2: file stamps")
├── backups/            # Periodic JSON snapshots of the live Supabase data
└── .github/            # CI: syntax check (v1 inline script, v2 modules)
```
