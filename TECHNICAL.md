# Climbing Logbook: Technical Documentation

How My Logbook works and why, for whoever changes it next. [README.md](README.md) has the short version.

- [Overview](#overview)
- [Code layout and rules](#code-layout-and-rules)
- [Database](#database)
- [Sign-in and connection problems](#sign-in-and-connection-problems)
- [Screens and navigation](#screens-and-navigation)
- [Saving and deleting](#saving-and-deleting)
- [Updating the page](#updating-the-page)
- [File stamps and preloading](#file-stamps-and-preloading)
- [Updating supabase-js](#updating-supabase-js)
- [Tests and CI](#tests-and-ci)
- [Claude access and backups](#claude-access-and-backups)
- [History](#history)

## Overview

```
┌─────────┐  page, CSS, JS   ┌──────────────┐
│  Phone  │ ◄─────────────── │ GitHub Pages │
│ browser │                  └──────────────┘
│         │  supabase-js     ┌──────────────┐   SQL (MCP)   ┌────────┐
│         │ ◄──────────────► │   Supabase   │ ◄──────────── │ Claude │
└─────────┘  data, sign-in   └──────────────┘               └────────┘
```

- **App:** plain HTML, CSS and ES modules. There is no framework, build step or `package.json`; the files in the repo are the files the browser runs.
- **Hosting:** GitHub Pages serves the root of `main`, so merging to `main` publishes. The rest of the repo, such as `tests/` and `backups/`, is published with it.
- **Data and sign-in:** a Supabase Postgres database, reached through supabase-js, which loads from jsDelivr.
- **Scope:** one user, on a phone, online. There is no offline mode, and there are no charts or statistics.

At startup, `js/app.js` waits for supabase-js to report the stored sign-in. It then shows the sign-in screen, the "Can't connect" screen, or the screen in the address.

To try a change locally, run `python -m http.server` in the repo and open <http://localhost:8000>. The modules don't load from a `file://` page. **A local copy uses the real database once you sign in.** To avoid that, use the tests.

## Code layout and rules

```
index.html               page shell: import map, preloads, "Couldn't load the app"
css/
  base.css               colors, type and spacing variables
  components.css         reusable pieces: buttons, fields, cards, status messages
  screens.css            per-screen layout
js/
  app.js                 startup, routing and every action; connects the parts below
  db.js                  every Supabase call
  state.js               shared state; its comments describe each part
  router.js              hash routes and browser history
  fields.js              each table's fields: columns, checks, row mapping
  dom.js                 h() builds elements, show() updates a screen
  logic/                 plain functions: dates, grades, months, notes, set steppers
  components/            pieces shared by screens
  screens/               one file per screen
v2/index.html            forwards old /v2/ links to the root, keeping the #/... part
tools/stamp.py           file stamps and preload links
tests/                   the tests, with a fake database and made-up data
docs/v2-migration.sql    the last database migration (both parts have run)
backups/                 JSON snapshots of the database
.github/workflows/       CI
```

These rules keep the code easy to test, and would let a framework replace the screens one at a time without touching the rest:

1. **Only `db.js` talks to Supabase.** Other code calls its functions and gets plain camelCase objects back. Failures are thrown as `DbError`.
2. **Logic stays off the page.** Anything that calculates or formats goes in `logic/` as a function that takes values and returns values.
3. **Every screen has the same shape:** `render(container, data, actions)`. Its data and callbacks are passed in, and it keeps no state between renders.
4. **Shared state goes through `state.js`.** `state.set()` merges a change and redraws the screen. While someone types, `{ quiet: true }` stores the text without redrawing.
5. **Styles are CSS classes, never inline.** `h()` throws an error if given a `style`.
6. **Routes are in the hash (`#/...`),** because GitHub Pages can't rewrite addresses.
7. **supabase-js is an ES module with a pinned version,** imported by its npm name. The import map decides where it comes from.
8. **Each table's fields are defined once, in `fields.js`,** for both the queries and the checks before saving.

`h()` always inserts strings as text, so nothing from the database is read as HTML.

## Database

This is the live structure, checked on December 28, 2026.

```sql
CREATE TABLE locations (
  id      SERIAL PRIMARY KEY,
  name    TEXT NOT NULL UNIQUE,
  active  BOOLEAN DEFAULT true        -- false hides it from the lists
);

CREATE TABLE exercises (
  id      SERIAL PRIMARY KEY,
  name    TEXT NOT NULL UNIQUE,
  active  BOOLEAN DEFAULT true
);

CREATE TABLE sessions (
  session_id    TEXT PRIMARY KEY,
  session_type  TEXT NOT NULL DEFAULT 'climbing'
                CHECK (session_type IN ('climbing', 'training')),
  date          DATE NOT NULL,
  location      TEXT REFERENCES locations(name) ON UPDATE CASCADE,
  rating        SMALLINT CHECK (rating BETWEEN 1 AND 10),
  notes         TEXT,
  media         TEXT,                 -- not used by the app
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ,          -- set by a trigger
  CONSTRAINT location_matches_type CHECK (
    (session_type = 'climbing' AND location IS NOT NULL) OR
    (session_type = 'training' AND location IS NULL))
);

CREATE TABLE climbs (
  climb_id               TEXT PRIMARY KEY,
  session_id             TEXT REFERENCES sessions(session_id) ON DELETE CASCADE,
  boulder_name           TEXT NOT NULL,
  grade                  TEXT CHECK (grade ~ '^V([0-9]|1[0-5])$'),   -- V0 to V15
  send_status            TEXT CHECK (send_status IN ('Flash', 'Send', 'Attempt', 'Gave Up')),
  is_project             BOOLEAN DEFAULT false,
  attempts               SMALLINT,
  performance_highlight  BOOLEAN DEFAULT false,
  notes                  TEXT,
  media                  TEXT,        -- not used by the app
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ  -- set by a trigger
);

-- One row per set
CREATE TABLE training (
  training_id            TEXT PRIMARY KEY,
  session_id             TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
  date                   DATE NOT NULL,   -- always the session's date
  exercise               TEXT REFERENCES exercises(name) ON UPDATE CASCADE,
  sets                   SMALLINT,        -- the app always writes 1
  reps                   SMALLINT,
  weight                 NUMERIC,         -- pounds; 0 = bodyweight
  performance_highlight  BOOLEAN DEFAULT false,
  notes                  TEXT,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ      -- set by a trigger
);

CREATE INDEX idx_sessions_location   ON sessions(location);
CREATE INDEX climbs_session_id_idx   ON climbs(session_id);
CREATE INDEX idx_climbs_session_id   ON climbs(session_id);   -- a duplicate of the one above
CREATE INDEX training_session_id_idx ON training(session_id);
CREATE INDEX idx_training_exercise   ON training(exercise);
```

- **Deleting a session deletes its climbs or sets.** The database does this itself, also for deletes made with SQL.
- **Renaming a location or exercise** updates every row that uses it. One that's in use can't be deleted; set `active` to false instead.
- **Adding a location or exercise** is a new row in its table. The app has no screen for it.
- **The database doesn't stop a climb from being linked to a training session,** or a set to a climbing session. The app's buttons never lead to that, but nothing else prevents it.
- **Older rows may have gaps** that the app no longer allows, such as a set with no reps, so the screens handle empty values.

### Timestamps

`created_at` comes from the database's default. The app reads it but never sends it.

`updated_at` is empty until a row is first changed. After that, the `set_updated_at` trigger on `sessions`, `climbs` and `training` sets it on every update. `db.js` also sends an `updated_at` with its updates, but the trigger replaces that value, so the database's clock always wins.

### Access

Row-level security is on for all five tables. Each has one policy, `owner only`, which allows everything to the owner's account and nothing to anyone else.

This is why the anon key in `db.js` can be public: on its own it can't read or write any row. Never put the `service_role` key in the repo, because it bypasses these policies.

### Columns and `fields.js`

Session, climb and set queries ask only for the columns listed in `js/fields.js`, or fewer. Saves send only those listed as writable, plus `updated_at`. `media` isn't listed, so it's never read or written, and values from older entries are kept.

To add a column:

1. Add it to the database first. If `fields.js` lists a column that doesn't exist, loading and saving that table will fail.
2. Add it to the table's list in `fields.js`, with its checks.
3. Add it to the screen, and to the places in `app.js` that build that session, climb or set.

## Sign-in and connection problems

Sign-in is by email and password. supabase-js keeps it in the browser's local storage and renews it when it expires.

**Every query goes through `run()` in `db.js`, which checks the sign-in first.** Without that check, supabase-js would send the query as a visitor when an expired sign-in can't be renewed. Row-level security would answer with no rows and no error, and the logbook would look empty.

| What happened | What the app does |
|---------------|-------------------|
| The sign-in can't be renewed right now, usually because there's no connection | Says it can't connect. The user stays signed in. At startup, this is the "Can't connect" screen with Try Again |
| The sign-in has ended | Goes to the sign-in screen. An open session or climb form is kept, and comes back after signing in |

**Signing out** affects only the current device. The server has to be told as well, so signing out offline returns an error whether or not the sign-in was removed. `db.signOut()` therefore checks whether the sign-in is still there, and reports an error only if it is.

`db.js` depends on some details of supabase-js here. See [what to recheck](#what-to-recheck).

## Screens and navigation

| Address | Screen |
|---------|--------|
| `#/` | Home |
| `#/sessions` | All Sessions |
| `#/climbing/new`, `#/training/new` | A new session |
| `#/session/<id>` | A saved session of either type |
| `#/session/<id>/climb/new` | Add Climb |
| `#/session/<id>/climb/<climbId>` | Edit Climb |

An unknown or damaged address opens Home.

### Back and unsaved changes

- **Leaving with unsaved changes asks first,** whether by the app's buttons or the browser's Back. The browser's Back can't be prevented, so if the user chooses to stay, `router.js` undoes the move. For this it numbers the app's history entries in `history.state`.
- **A new session's address changes when it's first saved.** If it stays open, `#/training/new` becomes `#/session/<id>` in the same history entry, so Back doesn't return to an empty form.
- **Closing a session** returns to All Sessions if it was opened from there, and to Home otherwise.
- **Closing or reloading the page** with unsaved changes shows the browser's own warning. iPhones may not show it.

### Loading a session

A session's address doesn't say its type. `loadSession` in `app.js` loads the session first, with its climbs and sets. Then a climbing session loads the locations, and a training session loads the exercises. Each list loads only once per sign-in.

While it loads, the session is a placeholder in `state.climbing`. If it turns out to be a training session, it moves to `state.training`.

Answers can arrive late or out of order, so each kind of load has a counter or a key. An answer that no longer matches what's on screen is ignored.

### All Sessions

- **Pages:** `db.getSessions` loads 50 sessions at a time, newest first. It asks for one extra row to know whether to offer Show more. The last sort is by `session_id`, so pages never overlap.
- **Filter:** it's part of the query, so each page has 50 sessions of the chosen type.
- **Coming back from a session** keeps the filter, the loaded pages and the scroll position. The loaded pages are then reloaded in the background, so changes show.
- **While that reload is running, or if it failed,** the list may be out of date and the next page can't be counted from it. Show more then reloads everything shown, plus the next page.

## Saving and deleting

### When things are saved

- **Tapping Start saves nothing.** A new session is first saved by Save Session, or by the first Add Climb or Log Set, because climbs and sets need a saved session to belong to.
- **Climbs and sets are saved one at a time,** as they're logged. Both are optional.
- **An exercise added without any sets** is only on screen and is never saved.
- **A climb without a name** is saved as "Unnamed V5", because the column can't be empty. When it's edited, the name shows as blank, and it follows the grade if that changes.
- **Climbing notes** start with a template. If nothing was added to it, they're saved as empty. Keep its two labels exactly as they are: they're used to find "What to work on next time:" in old notes.
- **Editing a set** changes only its reps and weight.

### IDs and retries

The app makes the IDs (`db.newId`): `S`, `C` or `T` for a session, climb or set, followed by the time in milliseconds. Rows from the migration can have other forms, such as `ST20250924` or an ID ending in `-2`.

**New rows are upserted on their ID, and a retry uses the same ID.** If a save reached the database but its reply was lost, trying again updates that row instead of adding a second one. The ID is kept with the draft or form until a reply arrives.

### Moving sets to a new date

Every set has its session's date, and the "Last:" line relies on it. It shows the exercise's latest set dated before the current session.

When a saved training session's date changes, `saveTraining` saves the session and then moves its sets in a second request. If the second one fails, the session stays marked as unsaved, and the next save moves the sets. This also works after closing and reopening the session, because sets on a different date are noticed.

### Slow saves

A save can finish after its session was closed and another one opened. These parts of `app.js` handle that:

- **Every draft and form has its own `key`.** After waiting for a save, the code updates the draft with that key, not whatever is on screen by then.
- **Changes made during a save are kept.** The session or form stays open and says they aren't saved yet.
- **Reopening a session waits for its saves,** for up to 15 seconds, so it can't load old values. After that it offers Try again.
- **Reopening a climb or set that's still saving** shows the values being saved.
- **When a session's save or delete finishes,** the list on screen reloads.

### Deleting

Every delete asks first. Delete Session names how many climbs or sets will go with it, then sends one delete for the session, and the database removes the rest. **There is no undo.**

A delete that matches no rows isn't an error in Supabase. `deleteRow` in `db.js` therefore checks what was deleted. If nothing was, it looks for the row, and fails only if it's still there.

## Updating the page

### Typing and the phone's keyboard

Every state change redraws the current screen. Replacing the text box someone is typing in would close the phone's keyboard and lose the cursor, so `show()` in `js/dom.js` keeps that box. It updates the box and the elements around it, and replaces everything else.

- **The text box needs an `id`,** because that's how `show()` finds it in the new version. It must also sit at the same place in the page structure.
- **It works for `textarea` and `input type="text"`.** For other types, change `typingIn()` in `dom.js`.
- **Screens with these boxes must use `show()`,** not `replaceChildren()`.
- **Tapping anywhere else closes the keyboard.** A click listener in `app.js` does this, because iPhones don't move the focus to a tapped button.

### Status messages

`showStatus()` shows a message at the bottom of the screen for 5 seconds. On screens with a bottom bar, a `:has(.bottom-bar)` rule in `css/components.css` moves it above the bar, so it doesn't cover the Save button. The rule adds up the bar's size, so update it if the bar changes.

### "Couldn't load the app"

If `app.js` or any file it imports can't be downloaded, none of the app's code runs. `index.html` handles this itself: the `onerror` on the `app.js` script tag calls `loadFailed()`, which shows "Couldn't load the app" and a Reload button. It has to stay an ordinary script in `index.html`, not move into a module.

## File stamps and preloading

**After changing, adding or removing anything in `css/` or `js/`, run `python tools/stamp.py` and commit `index.html` with the change.** CI fails if you forget.

GitHub Pages lets browsers keep files for 10 minutes. Without stamps, a phone could mix old and new files after an update. The script writes three things in `index.html`:

- **Stamps:** `?v=` and a short hash of the file, on the CSS links and the `app.js` script tag. A changed file gets a new address, so it's downloaded again.
- **Import map entries for our modules:** modules import each other by plain path, and the map sends each path to its stamped address.
- **`modulepreload` links:** one for every module except `app.js`, and one for every supabase-js file. The browser downloads them all at once instead of finding them one import at a time.

The preload links must come after the import map, because some browsers ignore a map once a module has started loading. The script puts them there.

The `preconnect` links near the top are written by hand. Update them if the Supabase address or another site changes.

`index.html` has no stamp, so a page that's already open needs a refresh to get a new version.

## Updating supabase-js

The import map in `index.html` pins the version. Its `integrity` section has a hash for every file supabase-js loads, nine at 2.110.2, and the browser refuses a file that doesn't match.

1. Change the version in the import map's `@supabase/supabase-js` entry.
2. Replace the whole `integrity` section, because the other packages' versions change too. This script prints the new one; put the new version in its first address:

   ```python
   import base64, hashlib, json, re, urllib.request

   CDN = 'https://cdn.jsdelivr.net'
   todo, integrity = [f'{CDN}/npm/@supabase/supabase-js@2.110.2/+esm'], {}   # the new version
   while todo:
       url = todo.pop(0)
       if url in integrity:
           continue
       request = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
       code = urllib.request.urlopen(request).read()
       integrity[url] = 'sha384-' + base64.b64encode(hashlib.sha384(code).digest()).decode()
       todo += [CDN + path for path in re.findall(r'(?:from|import)\s*\(?"(/npm/[^"]+)"', code.decode())]
   print(json.dumps(integrity, indent=4))
   ```

3. Run `python tools/stamp.py`, which rewrites the preload links.
4. Go through the list below.
5. Run the tests, then open the real page and sign in. **The tests use a fake supabase-js, so they can't show whether the new version works.**

If jsDelivr ever rebuilds a file, its hash stops matching and the page shows "Couldn't load the app". Repeating steps 2 and 3 fixes it.

### What to recheck

`db.js` relies on how supabase-js 2.110.2 works inside. Check these in the new version's auth-js source (`GoTrueClient`):

- **`lastRefreshFailure`:** after failing to renew a sign-in, supabase-js repeats that failure for a minute without trying again. `forgetFailedRenewal()` clears this private field so that Try Again really tries. If the field is renamed, nothing breaks visibly, but Try Again keeps failing for up to a minute after the connection is back.
- **Signing out offline:** a valid sign-in is removed from the device, but an error is still returned. An expired one that can't be renewed is kept. `db.signOut()` expects both.
- **Error names:** `canRenewLater` recognizes `AuthRetryableFetchError` and `AuthRefreshDiscardedError`.

If any of this changed, update `tests/fake-supabase.js` to match, because it copies this behavior.

## Tests and CI

```
python tests/run.py              all tests
python tests/run.py saves        only tests/saves.test.js
python tests/run.py -v           also list the checks that pass
```

This needs Python 3.10 or later, and Edge or Chrome. If the browser isn't found, set `BROWSER` to its path.

`run.py` copies the app to a temporary folder and opens each test file in its own page, in a hidden browser. There, `fake-supabase.js` takes the place of supabase-js, and nothing is loaded from other sites. **The tests never reach the real database.** `logic.test.js` checks the plain functions and the router without starting the app.

The data in `seed.js` is made up. Keep it that way: the repo is public, so never copy in real entries or anything from `backups/`.

### The fake database

`fake-supabase.js` keeps its data in memory. It imitates the query methods the app uses, sign-in, and the deletes that cascade. It doesn't check the database's constraints. Tests control it through `window`, and the comment at the top of the file lists everything:

| Use | To |
|-----|----|
| `__db`, `__writes`, `__queries` | see the data, the writes and every query |
| `__failNext = 'message'` | make the next query fail |
| `__loseReplyNext = true` | save, but report a dropped connection |
| `__holdNext = true` | hold the next query until the test calls `__release()` |
| `__token = 'offline'` | make the sign-in expired and impossible to renew |

To test something that happens during a save, hold the query instead of delaying it. The test browser's clock can skip ahead, so a delay may already be over. `__release` is set only once the query has been sent, so clear it first and wait for it:

```js
window.__release = null;
window.__holdNext = true;
saveButton.click();
await until(() => window.__release);
// ...what happens during the save...
window.__release();
```

### CI

`.github/workflows/syntax-check.yml` runs on every push and pull request. One job checks the syntax of every file in `js/` and runs `python3 tools/stamp.py --check`. The other runs all the tests in Chrome.

GitHub Pages publishes separately, so a failed check on `main` doesn't stop the site from updating. Make sure the checks pass before merging.

## Claude access and backups

Claude reads the data with SQL, through Supabase's MCP server. For example:

```sql
-- Projects
SELECT s.date, s.location, c.boulder_name, c.grade, c.send_status
FROM climbs c JOIN sessions s USING (session_id)
WHERE c.is_project
ORDER BY s.date DESC;

-- One exercise's history, a row per set
SELECT date, reps, weight
FROM training
WHERE exercise = 'Bench Press'
ORDER BY date DESC, created_at;
```

`sessions` holds both types, so filter on `session_type` when counting or averaging sessions.

[backups/](backups/README.md) has JSON snapshots of all five tables. Take one before any migration or bulk edit. When restoring:

- **Don't delete a session in order to replace it.** That also deletes its climbs or sets.
- **Restore `locations` and `exercises` first, then `sessions`, then `climbs` and `training`,** because each step refers to the one before.

## History

- The data was first kept as JSON files in this repo. It moved to Supabase in July 2026.
- The first version of the app was a single `index.html`. Its last commit has the tag `v1-final`.
- The current app, v2, replaced it in December 2026. [docs/v2-migration.sql](docs/v2-migration.sql) has the database changes made for it. Both parts have run, so don't run them again.
