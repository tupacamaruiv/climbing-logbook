# Database Backups

JSON copies of the logbook's Supabase database. Each `backups/YYYY-MM-DD/` folder has one file per table, with every column as stored:

| File | Table | Ordered by |
|------|-------|------------|
| `locations.json` | `locations` | `id` |
| `exercises.json` | `exercises` | `id` |
| `sessions.json` | `sessions` | `session_id` |
| `climbs.json` | `climbs` | `climb_id` |
| `training.json` | `training` | `training_id` |

They exist because the app deletes for good, with no undo, and the free Supabase plan has no point-in-time recovery. It also pauses a project after about a week without activity.

## Taking a snapshot

**Take one before any bulk edit or migration.** Ask Claude Code:

> snapshot the Supabase tables into `backups/<today>/` like the existing ones

It runs this query for each table and saves the result as formatted JSON:

```sql
SELECT COALESCE(json_agg(t ORDER BY <primary key>), '[]'::json)
FROM (SELECT * FROM public.<table>) t;
```

Before committing, compare the row counts with the database and the last snapshot. They should only drop if something was deleted on purpose.

### Scheduled snapshots

A scheduled Claude task, "Climbing logbook — weekly DB keep-alive + monthly backup snapshot", runs every Monday. You can manage it at <https://claude.ai/code/routines>.

- **Every week** it queries the database, so Supabase doesn't pause the project.
- **Each month** it adds a snapshot, unless `backups/` already has one from that month.

**Check that a new folder appears each month.** The task needs write access to this repo through the Claude GitHub App. Without it, the task still runs, but the snapshot is lost. No scheduled snapshot reached the repo in 2026, and the logs of the November 2 and December 21 runs show this as the cause.

## Restoring

**Never delete or empty `sessions` to restore it.** Deleting a session also deletes its climbs or sets. `TRUNCATE ... CASCADE` empties `climbs` and `training` too. The steps below don't delete anything.

First:

1. **Take a new snapshot,** so you can undo a mistake.
2. **Pick a snapshot that fits the current tables.** `2026-07-11` and `2026-12-26` are from before the v2 migration and can't be restored as they are: they have no session types, and their sets aren't linked to sessions. `2026-12-26-pre-part2` and later ones fit.

Run the SQL in the Supabase SQL editor, or ask Claude Code to prepare it. Claude's database connection may be read-only.

### Bring back missing rows

Run this for each table that lost rows, in this order: `locations`, `exercises`, `sessions`, `climbs`, `training`. Each one refers to those before it.

```sql
INSERT INTO public.<table>
SELECT * FROM json_populate_recordset(NULL::public.<table>, $json$
<contents of the file>
$json$)
ON CONFLICT DO NOTHING;
```

It adds only the rows that are missing and leaves the others alone. That includes rows you deleted on purpose since the snapshot. To restore only some, add a `WHERE` before `ON CONFLICT`, such as `WHERE session_id = 'S123'`.

### Undo changes to existing rows

List the columns to put back and the rows to change. For example:

```sql
UPDATE public.sessions s
SET rating = b.rating, notes = b.notes
FROM json_populate_recordset(NULL::public.sessions, $json$
<contents of sessions.json>
$json$) b
WHERE s.session_id = b.session_id
  AND s.session_id IN ('S123', 'S456');
```

`updated_at` becomes the time of the restore.

### Restore everything into a new project

Create the tables, triggers and access policies first; [TECHNICAL.md](../TECHNICAL.md) describes them. Then bring back the rows of all five tables as above.

Finally, reset the ID counters, or adding a location or exercise will fail:

```sql
SELECT setval(pg_get_serial_sequence('public.locations', 'id'), (SELECT max(id) FROM public.locations));
SELECT setval(pg_get_serial_sequence('public.exercises', 'id'), (SELECT max(id) FROM public.exercises));
```

The app also needs the new project's address and anon key in `js/db.js`, and the address in the `preconnect` link in `index.html`.
