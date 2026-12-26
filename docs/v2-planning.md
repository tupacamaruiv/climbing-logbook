# Climbing Logger v2.0 — Planning Document

**Status:** Draft. Scope narrowed to logging sessions, climbs and training. Design direction D chosen, training-logging details settled, stack and architecture chosen (see Theme C), all screens mocked and approved, migration SQL reviewed and approved ([v2-migration.sql](v2-migration.sql)), build sequence drafted (see section 9). M0 is done. M1's migration (PART 1) ran 2026-12-26; the phone check closes M1. **Next step: see "Pick up here" below.**
**Last updated:** 2026-12-26
**Owner:** tupacamaruiv

This is a living document. Ideas go into the Idea Inbox first, unfiltered. They get triaged into the themes below later, and the survivors become a scoped roadmap.

---

## Pick up here (next session)

**Where things stand (2026-12-26):** scope is limited to logging sessions, climbs and training. Design direction D is chosen, and its design questions are settled (see Theme A and the Decisions Log). The data model direction is settled: training sessions live in `sessions` with `session_type`, have no location, and grades are V0–V15 (see Theme C). The training-logging details are settled: one row per set, steppers start from the previous set, 1 lb weight steps, last performance shown, and training sessions get a 1–10 rating. The stack is chosen: several plain files (ES modules, no build step), following the architecture rules in Theme C so a framework can replace the screen code later. All screens are mocked and approved, including history, editing and deleting (deleting a session deletes its climbs or sets). The build sequence is drafted in section 9 as milestones M0–M5. **M0 (Prep) is done.** **M1 (Data migration)** is nearly done: PART 1 of [v2-migration.sql](v2-migration.sql) ran and committed 2026-12-26, and the three v1 changes were pushed right after. Only the phone check is left (step 1 below). **v2.0 is done when the whole redesign and every feature upgrade in section 9 is complete**; there is no separate alpha release. No v2 screens have been built yet.

**How we're working**
- Decisions go into the Decisions Log with a date and a reason, and the matching Open Question gets checked off.
- This section always lists the next steps in order. Update it at the end of every session.
- v1 stays live and usable at the gym until v2 replaces it (see section 9, M1).

**References**
- Design mockups: [Climbing Logger v2 design directions](https://claude.ai/artifact/FGGmRU2mda4qifnrnL8ASV). Row D is the chosen direction. Rows A–C are the explored options, kept for reference.
- v1 design system: the "Climbing Logger" design system artifact (documents the v1 look and copy voice).
- Sample data: `backups/2026-12-26/` (latest; real locations, exercises, sessions, climbs, training). `backups/2026-07-11/` is the older snapshot.

**Done (2026-12-25 and 2026-12-26)**
- Remaining screens mocked on the design canvas (new row "D · History, editing and training details", plus the updated D training screen). Approved 2026-12-26 (Theme A, "History and editing").
- Training-logging details settled (Theme B, Decisions Log).
- Stack and architecture chosen (Theme C, "Stack and architecture").
- Build sequence drafted as M0–M5 (section 9). The owner left the order to Claude; adjust it if it feels wrong.
- Migration SQL reviewed and approved; M0 closed (2026-12-26). Review added a V0–V15 grade check to v1 change (3) and a date re-link step to PART 2.
- M1 backup taken: `backups/2026-12-26/` (169 sessions, 70 climbs, 292 training, 4 locations, 18 exercises), verified against the live database row by row.
- M1 v1 changes written in `index.html` (all three, see section 9 M1 notes).
- **PART 1 ran 2026-12-26** (pasted into the Supabase SQL editor; the Supabase connector is read-only, so Claude can verify but not write). Verified afterwards: 169 climbing and 106 training sessions, 385 training rows (292 + 93 from splits) all linked, no rows with sets > 1, 70 climbs all V0–V15 (4 carry the "Logged as … in v1." note), 7 board locations with the old names gone, and all four new constraints present.
- v1 changes, docs and `backups/2026-12-26/` committed and pushed to main right after.

**Next steps, in order**
1. **Close M1 with a phone check of v1:** the Climb tab's session dropdown and the Edit tab's sessions list show no training sessions, and a grade like "V5+" is refused with a message. Also confirm the GitHub syntax check passed on the push.
2. **Start M2** (section 9): the v2 shell at `/v2/` with the Theme C folder layout, `db.js`, `state.js`, router, login, D's look and the home screen. Extend the syntax check to cover `v2/js/`.
3. **Build** M3 through M5, one milestone at a time. At cutover, run PART 2 (it needs the SQL editor too, or a connector with writes turned on).

**Small items to confirm**
- None.

---

## 1. Goals and Non-Goals

**Goals for v2.0** (to be refined)
- _TBD: what should v2.0 accomplish that v1 can't?_

**Non-goals** (explicitly out of scope)
- Multi-user support, sharing or social features (single-user app)
- Dark mode
- Desktop and tablet layouts (mobile only)
- Accessibility work beyond ease of use (sole user); larger tap targets still help one-handed logging
- The generic "vibe coded" look: eyebrow labels, small subtext lines, and colored tab strips

**Guiding constraints carried over from v1** (confirm or challenge each)
- Mobile-first, used one-handed at the gym
- Fast logging: minimal taps between "just finished a climb" and "saved"
- Data stays queryable with SQL (including by Claude via the Supabase MCP server)
- **Revised:** "no build step, single static file" is no longer a hard constraint. A framework or build step is acceptable if features or UX justify it, as long as the app can still be hosted free on GitHub Pages (a GitHub Actions build-and-deploy works for this). Other hosts are open to consideration.

---

## 2. v1 Baseline (what exists today)

**Stack:** a single static `index.html` (~1,400 lines of vanilla JS/CSS), hosted on GitHub Pages. Supabase handles Postgres, email/password auth and RLS. A GitHub Actions syntax check runs on each push. See [TECHNICAL.md](../TECHNICAL.md).

**Navigation:** four tabs: Session, Climb, Training, Edit.

**Data model:** five tables.

| Table | Purpose |
|-------|---------|
| `sessions` | One gym visit: date, location, rating (1–10), notes, media |
| `climbs` | One boulder: name, grade, send status, project flag, attempts, highlight, notes, media |
| `training` | One exercise entry: sets, reps, weight, highlight, notes |
| `locations` / `exercises` | Lookup tables behind the dropdowns |

**Recent internal work:** descriptor-driven refactor of the read, edit and create paths (commits C5–C8). This is a good foundation for adding fields and entities.

**Known limitations** (from the code and docs; add your own)
- No visualizations or stats in the app. Analysis happens through Claude and SQL. _Stays that way in v2; metrics are tabled (see Tabled)._
- Media is stored as a plain text link, with no upload or preview.
- Grades are free text, with the grade system encoded in the string (`V6`, `B0`). _v2 standardizes on V0–V15 (see Theme C)._
- Single-user, with no sharing or social features. _Intentional; stays that way in v2._
- _Add more as they come up._

---

## 3. Idea Inbox

Drop raw ideas here, one line each. No filtering yet. Tag with `[UI]`, `[Feature]`, `[Data]`, `[Infra]` or `[Other]` if you like.

| # | Idea | Tag | Source / why it matters | Status |
|---|------|-----|-------------------------|--------|
| 1 | UI refresh/redesign: modernized fonts and spacing; keep current style/colors as the foundation but add more color; larger buttons and fonts for easier navigation and data entry. Explore several redesign options. | [UI] | Easier logging at the gym | New |
| 2 | Improved training logging: pick an exercise once, then log multiple sets (sets/reps/weight) beneath it, instead of re-selecting the exercise per set. | [Feature] | Currently the exercise must be re-selected for every set | New |
| 3 | Sessions as the front door, with a larger Session Notes field. | [UI] [Feature] | Sessions and Training get more focus in v2 | New |
| 4 | Log a Climb directly from a Session (entry point inside the session), pre-linked to it, instead of going to the Climb tab and picking the Session. | [Feature] | Removes a navigation step | New |
| 5 | Session Notes template with pre-filled prompts ("What went well: ", "What to work on next time: "). | [Feature] [Data] | Makes LLM-based session prep easier: Claude can pull the "What to work on next time" content | New |
| 6 | Add locations: Board - TB2, Board - Spray Wall, Board - Kilter, Board - So ILL, Board - Decoy. | [Data] | Board training sessions need their own locations | New |
| 7 | Treat Training as a Session: a training session has overall Training Notes (like Session Notes), and exercises are added/logged to it. Supersedes the grouping-key question in #2. | [Feature] [Data] | Mirrors the Sessions model; keeps sets together | New |
| 8 | Home screen on open shows a brief summary of the last session's notes for the location I'm climbing at. | [Feature] [UI] | Quick recall of "what to work on next time" at the gym | Deferred |
| 9 | Training metrics in the app: general metrics for recent exercises, plus specific exercises I regularly want to track. | [Feature] | Replaces ad-hoc Claude/SQL analysis for the common cases | Deferred |

Status values: New, Triaged, Planned, Deferred, Rejected.

---

## 4. Theme A: UI Redesign / Refresh

**Current pain points**
- _TBD_

**Settled** (see Decisions Log)
- **Visual direction:** polish the current look rather than change its identity. Use a font with better spacing and readability. Keep the current colors as the starting point, expand the palette, and allow pops of color. Avoid the "vibe coded" look: eyebrow labels, subtext, colored tabs.
- **Navigation model:** open to changing it. The principle is that the Session is the core thing a user logs, whether climbing or training.
- **Logging flow:** training is Session, then exercise, then sets/reps/load per exercise. Training sessions are more likely to include individually logged exercises. Climbing sessions often won't have individually logged climbs, so logging a climb inside a session must stay optional.
- **Dark mode:** not needed.
- **Accessibility:** not a requirement. Ease of use improvements are welcome.
- **Form factor:** mobile only.
- **Offline use:** not needed. Web access on the phone is always expected.
- **Current location:** selected manually by the user for climbing sessions. No geolocation or auto-detect. Training sessions have no location (see Theme C).

**Design direction: D (working direction, 2026-12-24)**

Mockups: [Climbing Logger v2 design directions](https://claude.ai/artifact/FGGmRU2mda4qifnrnL8ASV) (design canvas). Rows A, B and C were the explored options; row D combines the parts that were liked.

- **Look (from A):** v1 slate palette kept (ink `#1e293b`, page `#f8fafc`), amber `#f59e0b` added as the pop color (training markers, Project tag, Log Set button). IBM Plex Sans for UI text, IBM Plex Mono for grades, weights and dates.
- **Navigation (from A):** a single home screen with a location dropdown, Start Climbing Session and Start Training Session buttons, and a Recent Sessions list. Tapping a past session opens it for editing, which replaces the Edit tab. Recent training sessions are listed as "Training".
- **Training session:** no location, date only. One card per exercise: sets logged so far appear as rows (from A/B), then large Reps and Weight steppers with a big "Log Set N" button for the next set (from C). Finished exercises collapse to one summary row. Training Notes is a field below the logged exercises on the same screen, which scrolls. _Added 2026-12-25 (not mocked yet):_ a "Last: 12 @ 110 lb" line under the exercise name, steppers that start from the previous set's reps and weight, 1 lb weight steps with typed entry, and a 1–10 rating button row like the climbing session's.
- **Climbing session (from A):** location and date, a 1–10 rating button row, prefilled session notes, and an optional Climbs list showing grade, status and attempts, plus Add Climb.
- **Add Climb:** A's styling with C's large attempts stepper. Also has a grade dropdown (V0–V15), boulder name, send status (a row of four buttons), Project and Performance Highlight checkboxes, and notes.

**History and editing (mocked 2026-12-25, approved 2026-12-26)**

On the design canvas, row "D · History, editing and training details":
- **All Sessions:** opened from "View All Sessions". Filter buttons (All, Climbing, Training), then sessions grouped by month, with the same marker, name and date as the home screen's rows. Tapping a row opens that session.
- **Past session:** opens in the same screen used to log it, prefilled. The bottom button reads Save Changes, and Delete Session sits below the content in red. Climb rows get a chevron and open Edit Climb.
- **Edit Climb:** the Add Climb form, prefilled, with Save Changes and Delete Climb.
- **Editing a set:** tapping a logged set row opens it in place, with Reps and Weight steppers, Delete Set and Done. A past exercise shows Add Set instead of the big Log Set controls.
- **Delete confirmation:** a bottom sheet that names what goes with the session ("Peak Boulders on Dec 20 and its 2 climbs"). Deleting a climb or a set asks too.
- **Training screen (D row, updated in place):** "Last: 10 @ 125 lb · Dec 16" under the exercise name; set 3's steppers start at set 2's values (10 reps, 120 lb); the weight can be typed; the rating row sits above Training Notes, where the session ends (the climbing screen has it near the top).

**Ideas, once triaged:**
- Inbox #1: modernized type and spacing, more color on the current palette, larger buttons and fonts. Explore multiple design options before committing.
- Inbox #3: Sessions as the front door, larger notes field.

---

## 5. Theme B: Feature Upgrades and Additions

**Existing features to upgrade**
- **Training logging (#2):** exercise-first flow, then multiple sets/reps/weight rows under the chosen exercise. _Decided: D's layout (logged sets as rows, big steppers and a Log Set button for the next set)._ _Decided 2026-12-25:_
  - **Storage:** one `training` row per set, so `sets` is 1 on new rows. Grouping happens when data is read.
  - **Steppers:** the next set starts with the previous set's reps and weight. The first set of an exercise starts from that exercise's last logged set, or blank if it has none (confirmed 2026-12-26). Weight moves in 1 lb steps, and any value can be typed (for example 32.5).
  - **Last performance:** show "Last: reps @ weight" from the most recent earlier session that included the exercise.
  - **Rating:** training sessions get a 1–10 rating, the same button row as climbing sessions.
- **Sessions (#3, #4, #5):** Sessions is the entry point for everything. Larger notes field, template prefill, and add-climb from within a session. _Decided (#7): training becomes a Training Session with its own notes, and exercises are logged within it._

**New feature candidates**
- _None for now. Scope is limited to logging sessions, climbs and training._

**Tabled** (not essential to the core logging experience; revisit later or drop)
- **Location recall on open (#8):** the user selects the location, and the app shows a brief summary of the last session's notes there, most useful for the "What to work on next time" section from #5. _The notes template (#5) still ships, so the data is there for Claude to read._
- **Metrics (#9):**
  - Climb metrics: recent grades climbed; sessions per week or month.
  - Training metrics: last loads for squat, bench press, deadlift, 20mm hangboard and 20mm edge lift.
  - _Open if revived: fixed list vs. configurable exercises; last value vs. trend chart. A chart library could be a reason to adopt a build step._
- Anything else that presents summaries or metrics falls here too.

**Prompts to get ideas flowing** (not decisions, just questions)
- What do you do in Claude or SQL today that you wish were one tap in the app?
- What do you look back at after a session, a week, a season?
- What slows you down while logging?
- Which data do you wish you had captured but didn't?

---

## 6. Theme C: Data Model and Infrastructure

Anything that features or UI will force underneath: schema changes, migrations, auth, hosting, tooling, testing. Each schema change needs a migration plan for the existing data.

**Items:**
- **Grades (standardize V0–V15):** grade becomes a fixed V0–V15 scale instead of free text. Migration (decided 2026-12-26 after checking live data): `B0`–`B3` map to `V0`–`V3` by number (26 climbs, all on the two boards); `V5+` and `V4-` become `V5` and `V4`, with "Logged as V5+ in v1." appended to the climb's notes (4 climbs). Then a check constraint allows only V0–V15 (NULL still allowed).
- **Metrics and home summary (#8, #9):** tabled. If revived, both read from existing tables: #8 needs the latest climbing session at a location with its notes, and #9 needs per-exercise aggregates over `training` joined to `sessions`. The `session_id` link from #7 supports both.
- #6: new rows in `locations` (data only, no schema change): Board - TB2, Board - Spray Wall, Board - Kilter, Board - So ILL, Board - Decoy. Board sessions are climbing sessions, and each board is a location. The existing "Peak Midlo Board" and "Triangle Board" are renamed to "Board - Peak Midlo" and "Board - Triangle" (decided 2026-12-26); past sessions follow because the location FK is `ON UPDATE CASCADE`.
- #5 (decided): notes stay free text with prefilled labels. LLM prep extracts "What to work on next time" from the text, so the labels should stay intact.
- #7 (decided direction): reuse the `sessions` table with a `session_type` column ('climbing' | 'training', existing rows default to 'climbing'). `training` rows link via a new `session_id` FK, mirroring `climbs`. Migration: create one training session per existing training date and link those rows. Goal: query training sessions and their entries to prepare future sessions and review history/trends. Climbing-only queries filter on `session_type`. Notes UI by type: climbing gets prefilled prompts, training gets a blank field.
- **Training sessions have no location (decided):** `sessions.location` is already a nullable FK to `locations(name)`. Add a check constraint so the type decides it: climbing sessions require a location, training sessions must have none.
  ```sql
  ALTER TABLE sessions ADD CONSTRAINT location_matches_type CHECK (
    (session_type = 'climbing' AND location IS NOT NULL) OR
    (session_type = 'training' AND location IS NULL)
  );
  ```
  Migration: training sessions created from existing `training` rows start with `location` NULL (training rows have no location today). Before adding the constraint, check that no existing climbing session has a NULL location. Rejected alternative: a "Training" row in `locations`, which would appear in the climbing dropdown and duplicate what `session_type` already says.
- **One `training` row per set (decided 2026-12-25):** new rows write `sets = 1`. The column stays so old data keeps its meaning. Migration: split each legacy row with `sets` > 1 into that many rows, each with `sets = 1` (12 rows in the 2026-07-11 backup: 6 with 2 sets, 6 with 3). Rows with `sets` NULL stay as they are. Notes and the highlight flag stay on the first row of a split only.
- **Training session rating (decided 2026-12-25):** reuses `sessions.rating` (already `SMALLINT CHECK (rating BETWEEN 1 AND 10)`, nullable). No schema change. Migrated training sessions start with a NULL rating.
- **Cascade deletes (decided 2026-12-26):** `climbs.session_id` and `training.session_id` currently have no `ON DELETE` rule, so deleting a session that has climbs or sets fails. Both FKs get `ON DELETE CASCADE` **at cutover** (PART 2), not in M1: v1's Edit tab deletes sessions without saying what goes with them, so cascading earlier could silently remove climbs or sets. v2's delete confirmation names what will go with the session.
- **Training session IDs and `session_id` (decided 2026-12-26):** migrated training sessions get IDs like `ST20250924` (one per date, can't collide with v1's `S` + milliseconds IDs). `training.session_id` stays nullable until cutover so v1's Training tab keeps saving; PART 2 attaches any loose v1 rows, then sets it `NOT NULL`. Split rows get IDs `<original>-2`, `<original>-3`, and created_at 1 ms apart so set order survives.
- **Last performance (decided 2026-12-25):** read-only query, no schema change. Take the latest set of the exercise from the most recent earlier training session:
  ```sql
  SELECT t.reps, t.weight FROM training t
  JOIN sessions s ON s.session_id = t.session_id
  WHERE t.exercise = $1 AND s.date < $2
  ORDER BY s.date DESC, t.created_at DESC LIMIT 1;
  ```

**Stack and architecture (decided 2026-12-25: option B, built so it can move to C later)**

The options considered are kept below for reference.

The v1 single file works. The question is whether v2 adds enough to justify more machinery. v2 roughly doubles the number of screens (home, climbing session, add or edit climb, training session with exercise cards, session list, edit and delete), and those screens share more state (the open session, the current exercise, the previous set's values). That's where a single file starts to hurt.

| Option | What it is | Gains | Costs |
|--------|-----------|-------|-------|
| **A. Single file, as today** | One `index.html`, vanilla JS | Nothing new to learn or run. Edit, push, live. No dependencies to update. The descriptor pattern (C5–C8) carries over | Likely 2,500–3,500 lines in one file. Harder to find things and to review diffs. Screen and state handling is all hand-built |
| **B. Several plain files, no build** (recommended) | `index.html` plus `css/` and ES modules in `js/` (for example `screens/home.js`, `screens/training.js`, `db.js`), loaded straight by the browser | Same deploy as today: push and GitHub Pages serves it. Each screen lives in its own small file, so changes and reviews are focused. No toolchain | A little upfront restructuring. The syntax check has to cover several files. Still hand-built rendering and state |
| **C. Framework with a build step** | For example Svelte or Preact with Vite, built and deployed by GitHub Actions | Components and reactive state: the UI updates itself when data changes, which suits steppers and live set lists. Hot reload while developing | Needs Node, `npm install` and a build to run locally. Deploys go through an Actions build, so a broken build blocks a fix. Dependencies need updating over time. A new tool to learn, and more code that isn't yours to read |

**Recommendation: B.** v2's scope is logging forms against Supabase, with no charts, offline mode or multi-user features. Those are the things that usually justify a framework, and they're all out of scope or tabled. B fixes the real pain (one huge file) without changing how you develop or deploy. A framework becomes worth revisiting if metrics (#9) come back with charts, or if hand-built state turns out to cause bugs during M3. Moving from B to C later is easier than moving from A, because the code is already split by screen.

**Architecture for v2 (decided 2026-12-25)**

Goal: if we ever adopt a framework, only the screen code gets rewritten (roughly a third to half of the app), and it can be done one screen at a time. Everything else carries over unchanged.

Folder layout (v2 lives in `v2/` next to v1 until cutover in M5):

```
v2/
  index.html            page shell: loads fonts, css and js/app.js; no logic
  css/
    base.css            palette, type, spacing variables (D's look)
    components.css      buttons, steppers, rating row, cards, rows
    screens.css         per-screen layout only
  js/
    app.js              startup, sign-in check, router
    router.js           hash routes, e.g. #/session/S123, #/training/S456
    db.js               every Supabase call; nothing else talks to the database
    state.js            shared app state plus a subscribe() for changes
    logic/              plain functions, no page access
      grades.js           V0–V15 list
      notes.js            climbing notes template
      steppers.js         next set's starting reps and weight
      format.js           "Last: 12 @ 110 lb", dates
    components/         reusable UI pieces: stepper, rating row, set row
    screens/            one file per screen
      home.js
      climbing-session.js
      add-climb.js
      training-session.js
      session-list.js
```

Rules (each maps to what a framework would replace or keep):
1. **All database access lives in `db.js`.** Screens call functions like `getRecentSessions()` or `logSet(...)`. They never build queries themselves. _Carries over to a framework unchanged._
2. **Logic stays off the page.** Anything that calculates or decides (stepper defaults, grade lists, formatting) is a plain function in `logic/` that takes values in and returns values. _Carries over unchanged._
3. **Each screen is one module with the same shape:** `render(container, data, actions)`. It gets its data and callbacks passed in, draws itself into its container, and holds no hidden global state. _This is exactly what a framework component looks like, so each screen can be swapped for one on its own._
4. **Shared state goes through `state.js`.** Screens read from it and subscribe to changes, and a change triggers a re-render of what depends on it. _This is a hand-built version of what a framework does automatically, so moving over keeps the same flow._
5. **Styling lives in CSS files and classes, never inline styles in JS.** _Carries over unchanged._
6. **Hash-based routing** (`#/...`), because GitHub Pages can't rewrite URLs. Frameworks' routers support the same mode.
7. **Supabase loads as an ES module** from the CDN (pinned version with an integrity hash, as in v1), not as a global script tag, so it can be swapped for an npm import later.
8. **The descriptor pattern (C5–C8) carries forward** for the fields of sessions, climbs and sets, kept in its own module so screens and `db.js` share one field definition.

Tooling: extend `.github/workflows/syntax-check.yml` in M2 to run `node --check` on every file under `v2/js/` (as ES modules), alongside the existing v1 check. No build step and no `package.json` needed.

---

## 7. Decisions Log

| Date | Decision | Rationale |
|------|----------|-----------|
| 2026-12-20 | Training becomes a Training Session with overall notes; exercises are logged within it | Mirrors Sessions; keeps sets grouped |
| 2026-12-20 | Session notes stay free text with prefilled prompts (no separate columns) | Simpler |
| 2026-12-20 | Training sessions live in the `sessions` table, distinguished by `session_type` (no separate table) | Same fields (date, location, rating, notes); simpler cross-session queries for prep and trends |
| 2026-12-20 | Training Notes are a blank field, no prefilled prompts | Keep training simple |
| 2026-12-20 | New board locations are data-only additions | No schema change |
| 2026-12-24 | Stack stays on GitHub Pages free hosting. Single static file is no longer required; a framework or build step is acceptable if features or UX justify it | Keeps free hosting while allowing better tooling |
| 2026-12-24 | App stays single-user, with no social features | Sole user; avoids auth and sharing complexity |
| 2026-12-24 | Grades standardize on V0–V15 | Consistent data for queries |
| 2026-12-24 | Polish the current look: more readable font, expanded palette with pops of color; avoid eyebrows, subtext and colored tabs | Fix readability without changing identity or looking generic |
| 2026-12-24 | Session is the core logged object; training flow is Session, then exercise, then sets/reps/load. Climbs within a climbing session are optional | Matches how climbing and training sessions are actually used |
| 2026-12-24 | Mobile only, no dark mode, accessibility not a requirement | Sole user on a phone |
| 2026-12-24 | `B0` equals V0; the alternative grading is retired and only V0–V15 remains | One scale; migrate existing `B0` values to `V0` |
| 2026-12-24 | Location is chosen manually by the user | Simple; no geolocation needed |
| 2026-12-24 | No offline support | Web access on the phone is always expected |
| 2026-12-24 | Explore several design options (navigation, font, palette) before committing | Direction is subjective and easier to judge side by side |
| 2026-12-24 | Metrics (#9) tabled; they may be dropped | Not essential to the core logging experience |
| 2026-12-24 | Location summary on open (#8) tabled | Not essential to the core logging experience |
| 2026-12-24 | v2.0 scope limited to logging sessions, climbs and training. Anything presenting summaries or metrics is tabled | Focus on the core experience |
| 2026-12-24 | Design direction D is the working direction: A's palette, type, home screen, climbing session and rating; C's large steppers for logging sets and climb attempts; row lists for what's logged in a session | Combines the parts liked most across options A, B and C |
| 2026-12-24 | Training sessions have no location: `location` is NULL, enforced by a check constraint tied to `session_type` | Training is location-agnostic; simpler than a placeholder "Training" location |
| 2026-12-24 | Board sessions are climbing sessions; each board is a location | Boards are climbed like any gym wall |
| 2026-12-24 | Grade is picked from a V0–V15 dropdown | Matches the location dropdown; fixed scale |
| 2026-12-24 | Training Notes sit below the logged exercises on one scrolling screen | Keeps the whole training session on one screen |
| 2026-12-25 | One `training` row per logged set; legacy rows with `sets` > 1 are split during migration | D logs sets one at a time; one uniform shape for queries |
| 2026-12-25 | A new set's steppers start from the previous set's reps and weight; weight steps by 1 lb, with typed entry allowed | Fewest taps when sets repeat; fine-grained loads |
| 2026-12-25 | Show the exercise's last performance ("Last: reps @ weight") | Helps choose the next load without leaving the screen |
| 2026-12-25 | Training sessions get a 1–10 rating (reuses `sessions.rating`) | Consistent with climbing sessions; no schema change |
| 2026-12-25 | v2.0 means the full redesign and every feature upgrade is complete; no separate alpha release. Work is sequenced as milestones M0–M5 | Personal project with no deadline; ship when whole |
| 2026-12-25 | v2 is built alongside v1 and replaces it only at cutover | The app stays usable at the gym throughout |
| 2026-12-25 | Stack: several plain files (ES modules, no build step) on GitHub Pages, following the architecture rules in Theme C so a framework can replace the screen code later | Fixes the one-huge-file problem without a toolchain; a later switch to a framework stays a contained, screen-by-screen job |
| 2026-12-26 | History and editing as mocked: All Sessions list grouped by month with a type filter; past sessions, climbs and sets are edited in the screen used to log them, with Save Changes and a red Delete that always asks first | Reuses the logging screens, so v1's Edit tab goes away without a separate edit UI |
| 2026-12-26 | Deleting a session deletes its climbs or sets (`ON DELETE CASCADE` on both `session_id` FKs) | A climb or set has no meaning without its session; the confirmation names what goes with it |
| 2026-12-26 | The first set of an exercise starts from that exercise's last logged set, or blank if none | Fewest taps; loads change slowly between sessions |
| 2026-12-26 | Training rating row sits above Training Notes, at the end of the screen | Training is rated when the session ends |
| 2026-12-26 | `training.session_id` stays nullable until cutover; PART 2 attaches loose v1 rows, then sets `NOT NULL` | v1's Training tab keeps saving unchanged |
| 2026-12-26 | B1–B3 become V1–V3 by number, like B0 | One scale; matches the earlier B0 rule |
| 2026-12-26 | V5+ and V4- become V5 and V4; the original grade is appended to the climb's notes | Fits V0–V15 without losing what was logged |
| 2026-12-26 | Existing boards renamed "Board - Peak Midlo" and "Board - Triangle" | All boards sort together in the dropdown |
| 2026-12-26 | Cascade deletes are added at cutover, not in M1 | v1's Edit tab doesn't warn what a session delete removes |
| 2026-12-26 | Migration SQL approved (M0 closed). v1's grade field gets a V0–V15 check; PART 2 first re-links training rows whose date was edited in v1 and drops migrated training sessions left empty | Catches bad grades on the phone instead of a generic save error; keeps every set on a session of its own date |

---

## 8. Open Questions

- [x] History and editing mockups: approved (2026-12-26).
- [x] Cascade deletes: deleting a session deletes its climbs or sets (2026-12-26).
- [x] First set of an exercise starts from its last logged set, or blank if none (2026-12-26).
- [x] Timeline: none, personal project (2026-12-24).
- [x] Scope: v2.0 is the full redesign plus the feature upgrades, sequenced as M0–M5 in section 9 (2026-12-25).
- [x] Training-logging details: one row per set, steppers start from the previous set, 1 lb steps, last performance shown, 1–10 rating (2026-12-25).
- [x] Stack: several plain files, no build step, architected for a later move to a framework (2026-12-25). See Theme C, "Stack and architecture".
- [x] Is anyone else going to use the app (multi-user)? No, single-user (2026-12-24).
- [x] Is a framework or build step acceptable, or must it stay a single static file? A build step is acceptable if it keeps free GitHub Pages hosting; other hosts are open (2026-12-24).
- [x] Existing non-V grades: `B0`–`B3` = V0–V3; `V5+`/`V4-` drop the sign, noted in the climb's notes (2026-12-26).
- [x] How v1's Training tab keeps saving after M1: `training.session_id` stays nullable until cutover (2026-12-26).
- [x] Current location on open (#8): chosen manually (2026-12-24).
- [x] Metrics (#9): tabled (2026-12-24).
- [x] Offline use: not needed (2026-12-24).
- [x] Training session location: none; NULL enforced by a check constraint (2026-12-24).
- [x] Board sessions (Board - TB2, Kilter, and so on): climbing sessions; each board is a location (2026-12-24).
- [x] Grade picker: V0–V15 dropdown (2026-12-24).
- [x] Training Notes placement: below the logged exercises, same scrolling screen (2026-12-24).

---

## 9. Roadmap

v2.0 is complete when M0–M5 are all done. There is no partial release. The order puts the database work first, because every v2 screen depends on it and v1 keeps working with it. It then builds screens from the ones used most to the ones used least.

| Milestone | Scope | Done when | Notes |
|-----------|-------|-----------|-------|
| **M0. Prep** | ~~Decide the stack~~ (done 2026-12-25, see Theme C). ~~Mock the remaining screens~~ (approved 2026-12-26). ~~Write the migration plan as SQL~~ (reviewed and approved 2026-12-26) | Mockups approved, migration SQL reviewed | **Done 2026-12-26** |
| **M1. Data migration** | Fresh `backups/` snapshot, three small v1 changes, then PART 1 of [v2-migration.sql](v2-migration.sql): `session_type`; nullable `session_id` FK on `training` plus training sessions created from existing dates; split legacy multi-set rows; location check constraint; grade conversion plus V0–V15 constraint; board renames and new board rows | PART 1's built-in checks pass and it commits | **PART 1 ran 2026-12-26; v1 changes pushed. Phone check pending.** v1 keeps working: `session_type` defaults to climbing, and `training.session_id` stays nullable until cutover. **v1 changes, shipped with M1:** (1) `loadSessions` filters `session_type = 'climbing'`, so training sessions don't appear in the Climb tab's dropdown; (2) the Edit tab's sessions list filters the same way; (3) the grade field's placeholder changes from "e.g., V4, B3" to "V0–V15", and the grade descriptor gets a V0–V15 `pattern` check (v1 has no `<form>`, so it's enforced in the shared descriptor validation, on both create and edit) so other grades get a clear message instead of a constraint error |
| **M2. Foundation and home screen** | v2 shell served at `/v2/` against the same database, with the folder layout, `db.js`, `state.js` and router from Theme C's architecture. Login, D's palette and IBM Plex type, home screen with location dropdown, start buttons and Recent Sessions. Extend the syntax check to cover the v2 files | You can sign in to v2 on your phone and see recent sessions of both types | v1 stays at the root URL. Setting the architecture up correctly here is what keeps a later framework switch cheap |
| **M3. Climbing session** | Start or open a climbing session: location, date, rating row, prefilled notes; climbs list; Add Climb with grade dropdown, attempts stepper, send status, Project and Highlight, notes | A whole climbing session can be logged in v2 | Most-used flow, built first |
| **M4. Training session** | Start or open a training session: exercise cards, set rows, steppers starting from the previous set, 1 lb steps, Log Set, "Last:" line, collapsed finished exercises, rating, Training Notes | A whole training session can be logged in v2 | Uses the one-row-per-set model from M1 |
| **M5. History, edit and cutover** | "View All Sessions" list; edit and delete for sessions, climbs and sets; final polish pass; move v2 to the root URL and retire v1; run PART 2 of the migration (attach loose v1 training rows, `NOT NULL`, cascade deletes); update README and TECHNICAL.md | v1's four tabs are no longer needed for anything | **This is v2.0** |
| **Later** | Tabled items: location recall on open (#8), metrics (#9), media upload | Revisit after v2.0 | A framework may be worth revisiting if charts come back |
