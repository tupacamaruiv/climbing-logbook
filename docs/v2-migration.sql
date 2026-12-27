-- =====================================================================
-- Climbing Logger v2: database migration
-- =====================================================================
-- Status: Reviewed and approved 2026-12-26 (closes M0). PART 1 ran and
-- committed 2026-12-26 (M1). PART 2 ran and committed 2026-12-27 (M5);
-- verified: training.session_id NOT NULL, both session_id keys cascade.
-- Written 2026-12-26 against the live schema; row counts in comments are
-- from the live database on that day and will drift, so every check
-- below computes its expectation instead of hard-coding it.
--
-- Two parts:
--   PART 1 (M1)       runs before v2 is built. v1 keeps working.
--   PART 2 (M5)       runs at the start of M5 (v1 is no longer used).
--
-- Before PART 1:
--   1. Take a fresh snapshot into backups/<date>/ (all five tables).
--   2. Run PART 1 as one script (Supabase SQL editor). It is wrapped in a
--      single transaction: any failed check rolls everything back.
--   3. Right after it commits, push the v1 changes listed in the M1 notes
--      of docs/v2-planning.md section 9. They filter on session_type, which
--      only exists once PART 1 has run, so they must not ship before it.
-- =====================================================================


-- =====================================================================
-- PART 1 (M1)
-- =====================================================================
BEGIN;

-- ---------------------------------------------------------------------
-- 0. Preflight: stop if the data isn't what this script expects
-- ---------------------------------------------------------------------
DO $$
DECLARE bad int;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'sessions'
               AND column_name = 'session_type') THEN
    RAISE EXCEPTION 'sessions.session_type already exists: PART 1 has already run';
  END IF;

  SELECT count(*) INTO bad FROM sessions WHERE location IS NULL;
  IF bad > 0 THEN
    RAISE EXCEPTION '% session(s) have no location; fix them before the location rule', bad;
  END IF;

  -- Expected grade shapes: V0-V15, optionally with + or -, and B0-B15.
  SELECT count(*) INTO bad FROM climbs
  WHERE grade IS NOT NULL
    AND grade !~ '^(V([0-9]|1[0-5])[+-]?|B([0-9]|1[0-5]))$';
  IF bad > 0 THEN
    RAISE EXCEPTION '% climb(s) have a grade this script does not know how to convert', bad;
  END IF;

  SELECT count(*) INTO bad FROM training WHERE sets > 10 OR sets < 1;
  IF bad > 0 THEN
    RAISE EXCEPTION '% training row(s) have sets outside 1-10; check before splitting', bad;
  END IF;
END $$;

-- Remember the starting counts for the checks at the end.
CREATE TEMP TABLE m1_before ON COMMIT DROP AS
SELECT
  (SELECT count(*) FROM sessions)                          AS sessions,
  (SELECT count(*) FROM climbs)                            AS climbs,
  (SELECT count(*) FROM training)                          AS training,
  (SELECT coalesce(sum(sets - 1), 0) FROM training
    WHERE sets > 1)                                        AS extra_set_rows,   -- 93 on 2026-12-26
  (SELECT count(DISTINCT date) FROM training)              AS training_dates;   -- 106 on 2026-12-26


-- ---------------------------------------------------------------------
-- 1. session_type: every existing session is a climbing session
-- ---------------------------------------------------------------------
-- v1 never sends session_type, so its inserts get 'climbing' by default.
ALTER TABLE sessions
  ADD COLUMN session_type TEXT NOT NULL DEFAULT 'climbing'
  CONSTRAINT sessions_session_type_check CHECK (session_type IN ('climbing', 'training'));


-- ---------------------------------------------------------------------
-- 2. training.session_id, plus one training session per training date
-- ---------------------------------------------------------------------
-- Nullable until cutover, so v1's Training tab keeps saving without it.
-- No ON DELETE rule yet: cascade arrives at cutover (PART 2), so a delete
-- from v1's Edit tab can't silently remove sets.
ALTER TABLE training
  ADD COLUMN session_id TEXT
  CONSTRAINT training_session_id_fkey REFERENCES sessions(session_id);

CREATE INDEX IF NOT EXISTS training_session_id_idx ON training(session_id);
CREATE INDEX IF NOT EXISTS climbs_session_id_idx   ON climbs(session_id);

-- IDs: 'ST' + the date (e.g. ST20250924). Unique per date by construction,
-- and can't collide with v1's 'S' + milliseconds IDs. Location and rating
-- start NULL; created_at is the date's earliest training entry.
INSERT INTO sessions (session_id, date, location, rating, notes, media, created_at, session_type)
SELECT 'ST' || to_char(date, 'YYYYMMDD'), date, NULL, NULL, NULL, NULL, min(created_at), 'training'
FROM training
GROUP BY date;

UPDATE training t
SET session_id = 'ST' || to_char(t.date, 'YYYYMMDD');


-- ---------------------------------------------------------------------
-- 3. One training row per set
-- ---------------------------------------------------------------------
-- A row with sets = N gets N-1 copies with sets = 1. Copies keep exercise,
-- reps, weight, date and session; notes and the highlight flag stay on the
-- original row only. IDs are <original>-2, <original>-3. Each copy's
-- created_at is 1 ms after the previous one, so set order survives and the
-- "Last:" query (ORDER BY created_at DESC) picks the true last set.
-- Rows with sets NULL (156 on 2026-12-26) are left alone.
INSERT INTO training (training_id, date, exercise, sets, reps, weight,
                      performance_highlight, notes, created_at, updated_at, session_id)
SELECT t.training_id || '-' || n,
       t.date, t.exercise, 1, t.reps, t.weight,
       false, NULL,
       t.created_at + (n - 1) * interval '1 millisecond',
       NULL, t.session_id
FROM training t
CROSS JOIN LATERAL generate_series(2, t.sets) AS n
WHERE t.sets > 1;

UPDATE training SET sets = 1 WHERE sets > 1;   -- copies already have sets = 1


-- ---------------------------------------------------------------------
-- 4. Location follows session type
-- ---------------------------------------------------------------------
ALTER TABLE sessions ADD CONSTRAINT location_matches_type CHECK (
  (session_type = 'climbing' AND location IS NOT NULL) OR
  (session_type = 'training' AND location IS NULL)
);


-- ---------------------------------------------------------------------
-- 5. Grades: V0-V15 only
-- ---------------------------------------------------------------------
-- Decided 2026-12-24 and 2026-12-26:
--   B0-B3 -> V0-V3, same number (26 climbs, all on the two boards)
--   V5+ / V4- -> V5 / V4, with the original grade added to the notes (4 climbs)
UPDATE climbs
SET notes = concat_ws(E'\n', nullif(notes, ''), 'Logged as ' || grade || ' in v1.'),
    grade = rtrim(grade, '+-')
WHERE grade ~ '[+-]$';

UPDATE climbs
SET grade = 'V' || substring(grade FROM 2)
WHERE grade ~ '^B[0-9]+$';

ALTER TABLE climbs ADD CONSTRAINT climbs_grade_check
  CHECK (grade ~ '^V([0-9]|1[0-5])$');   -- NULL still allowed, as today


-- ---------------------------------------------------------------------
-- 6. Board locations
-- ---------------------------------------------------------------------
-- Existing boards are renamed to the "Board - X" style (decided 2026-12-26).
-- sessions.location follows automatically (FK is ON UPDATE CASCADE).
UPDATE locations SET name = 'Board - Peak Midlo' WHERE name = 'Peak Midlo Board';
UPDATE locations SET name = 'Board - Triangle'   WHERE name = 'Triangle Board';

INSERT INTO locations (name) VALUES
  ('Board - TB2'),
  ('Board - Spray Wall'),
  ('Board - Kilter'),
  ('Board - So ILL'),
  ('Board - Decoy')
ON CONFLICT (name) DO NOTHING;


-- ---------------------------------------------------------------------
-- 7. Checks: roll back unless the counts add up
-- ---------------------------------------------------------------------
DO $$
DECLARE b m1_before; n int;
BEGIN
  SELECT * INTO b FROM m1_before;

  SELECT count(*) INTO n FROM sessions WHERE session_type = 'climbing';
  IF n <> b.sessions THEN RAISE EXCEPTION 'climbing sessions: % (expected %)', n, b.sessions; END IF;

  SELECT count(*) INTO n FROM sessions WHERE session_type = 'training';
  IF n <> b.training_dates THEN RAISE EXCEPTION 'training sessions: % (expected %)', n, b.training_dates; END IF;

  SELECT count(*) INTO n FROM training;
  IF n <> b.training + b.extra_set_rows THEN
    RAISE EXCEPTION 'training rows: % (expected %)', n, b.training + b.extra_set_rows;
  END IF;

  SELECT count(*) INTO n FROM training WHERE session_id IS NULL;
  IF n > 0 THEN RAISE EXCEPTION '% training row(s) not linked to a session', n; END IF;

  SELECT count(*) INTO n FROM training WHERE sets > 1;
  IF n > 0 THEN RAISE EXCEPTION '% training row(s) still have sets > 1', n; END IF;

  SELECT count(*) INTO n FROM training t JOIN sessions s USING (session_id)
  WHERE s.date <> t.date OR s.session_type <> 'training';
  IF n > 0 THEN RAISE EXCEPTION '% training row(s) linked to the wrong session', n; END IF;

  SELECT count(*) INTO n FROM climbs;
  IF n <> b.climbs THEN RAISE EXCEPTION 'climbs: % (expected %)', n, b.climbs; END IF;

  SELECT count(*) INTO n FROM climbs c JOIN sessions s USING (session_id)
  WHERE s.session_type <> 'climbing';
  IF n > 0 THEN RAISE EXCEPTION '% climb(s) attached to a training session', n; END IF;

  RAISE NOTICE 'M1 checks passed';
END $$;

COMMIT;


-- =====================================================================
-- PART 2 (M5): run once, on its own (paste only this part)
-- =====================================================================
-- Moved up from cutover on 2026-12-26: v1 is no longer used.
-- Re-checked 2026-12-26 against the live data after M3 and M4 (backup
-- backups/2026-12-26-pre-part2/): every training row is linked to a
-- training session on its own date and none has sets > 1, so steps 1-3 are
-- expected to change nothing. They stay in case something changes before
-- the run. v2-created sessions (IDs 'S' + ms) are never touched: step 2
-- only removes empty, unrated, note-less migrated sessions ('ST...').
-- After this, v1's Training tab can't save (it sends no session_id).

BEGIN;

-- 0. Preflight
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'training'
                   AND column_name = 'session_id' AND is_nullable = 'YES') THEN
    RAISE EXCEPTION 'training.session_id is already NOT NULL: PART 2 has already run';
  END IF;
END $$;

CREATE TEMP TABLE m5_before ON COMMIT DROP AS
SELECT (SELECT count(*) FROM sessions WHERE session_type = 'climbing') AS climbing_sessions,
       (SELECT count(*) FROM climbs)                                   AS climbs,
       (SELECT count(*) FROM training)                                 AS training,
       (SELECT coalesce(sum(sets - 1), 0) FROM training WHERE sets > 1) AS extra_set_rows;

-- 1. Re-link rows whose date was changed in v1's Edit tab after M1: their
--    session_id still points at the old date's session. Clearing it lets
--    the next statements attach them to a session on their new date.
UPDATE training t
SET session_id = NULL
FROM sessions s
WHERE s.session_id = t.session_id AND s.date <> t.date;

-- 2. Attach any training rows without a session. Reuse a training session
--    on the same date if there is one (the earliest), else create one.
INSERT INTO sessions (session_id, date, created_at, session_type)
SELECT 'ST' || to_char(t.date, 'YYYYMMDD'), t.date, min(t.created_at), 'training'
FROM training t
WHERE t.session_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM sessions s
                  WHERE s.session_type = 'training' AND s.date = t.date)
GROUP BY t.date
ON CONFLICT (session_id) DO NOTHING;

UPDATE training t
SET session_id = (SELECT s.session_id FROM sessions s
                  WHERE s.session_type = 'training' AND s.date = t.date
                  ORDER BY s.created_at LIMIT 1)
WHERE t.session_id IS NULL;

--    Drop migrated training sessions that step 1 left with no sets and
--    that were never rated or given notes in v2.
DELETE FROM sessions s
WHERE s.session_type = 'training' AND s.session_id LIKE 'ST%'
  AND s.rating IS NULL AND coalesce(s.notes, '') = ''
  AND NOT EXISTS (SELECT 1 FROM training t WHERE t.session_id = s.session_id);

-- 3. Split any multi-set rows (same as PART 1, step 3).
INSERT INTO training (training_id, date, exercise, sets, reps, weight,
                      performance_highlight, notes, created_at, updated_at, session_id)
SELECT t.training_id || '-' || n, t.date, t.exercise, 1, t.reps, t.weight,
       false, NULL, t.created_at + (n - 1) * interval '1 millisecond', NULL, t.session_id
FROM training t CROSS JOIN LATERAL generate_series(2, t.sets) AS n
WHERE t.sets > 1;
UPDATE training SET sets = 1 WHERE sets > 1;

-- 4. Every set belongs to a session from now on.
ALTER TABLE training ALTER COLUMN session_id SET NOT NULL;

-- 5. Deleting a session deletes its climbs or sets (decided 2026-12-26).
ALTER TABLE climbs   DROP CONSTRAINT climbs_session_id_fkey;
ALTER TABLE climbs   ADD  CONSTRAINT climbs_session_id_fkey
  FOREIGN KEY (session_id) REFERENCES sessions(session_id) ON DELETE CASCADE;
ALTER TABLE training DROP CONSTRAINT training_session_id_fkey;
ALTER TABLE training ADD  CONSTRAINT training_session_id_fkey
  FOREIGN KEY (session_id) REFERENCES sessions(session_id) ON DELETE CASCADE;

-- 6. Checks: roll back unless everything adds up
DO $$
DECLARE b m5_before; n int;
BEGIN
  SELECT * INTO b FROM m5_before;

  SELECT count(*) INTO n FROM sessions WHERE session_type = 'climbing';
  IF n <> b.climbing_sessions THEN RAISE EXCEPTION 'climbing sessions: % (expected %)', n, b.climbing_sessions; END IF;

  SELECT count(*) INTO n FROM climbs;
  IF n <> b.climbs THEN RAISE EXCEPTION 'climbs: % (expected %)', n, b.climbs; END IF;

  SELECT count(*) INTO n FROM training;
  IF n <> b.training + b.extra_set_rows THEN
    RAISE EXCEPTION 'training rows: % (expected %)', n, b.training + b.extra_set_rows;
  END IF;

  SELECT count(*) INTO n FROM training t JOIN sessions s USING (session_id)
  WHERE s.date <> t.date OR s.session_type <> 'training';
  IF n > 0 THEN RAISE EXCEPTION '% training row(s) linked to the wrong session', n; END IF;

  SELECT count(*) INTO n FROM pg_constraint
  WHERE conname IN ('climbs_session_id_fkey', 'training_session_id_fkey')
    AND contype = 'f' AND confdeltype = 'c';
  IF n <> 2 THEN RAISE EXCEPTION 'expected 2 ON DELETE CASCADE keys, found %', n; END IF;

  RAISE NOTICE 'M5 PART 2 checks passed';
END $$;

COMMIT;
