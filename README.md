# Climbing Logbook

My Logbook is a web app for logging bouldering and strength training from a phone at the gym. It's built for one person, so everything is behind a sign-in.

The app is live at <https://tupacamaruiv.github.io/climbing-logbook/>. Without an account you'll only see the sign-in screen.

## What it does

- **Climbing sessions:** date, location, a 1–10 rating and notes. Add each climb with its grade (V0–V15), send status, attempts and notes, and mark projects and highlights.
- **Training sessions:** pick an exercise, then log each set with large reps and weight buttons. The next set starts from the last one, and a "Last:" line shows what you did in an earlier session.
- **Quick logging:** climbs and sets are optional, so a session can be just a rating and notes.
- **All Sessions:** every session by month, filtered by climbing or training.
- **Editing:** open any past session to change or delete it, or its climbs and sets.

## How it's built

The app is plain HTML, CSS and JavaScript modules, with no framework and no build step. GitHub Pages serves the files, and the app talks directly to a [Supabase](https://supabase.com) Postgres database.

There are no charts or statistics in the app. Because the data is in Postgres, Claude can answer those questions by querying it with SQL.

## How the data is organized

| Table | One row per |
|-------|-------------|
| `sessions` | climbing or training session |
| `climbs` | climb, linked to its climbing session |
| `training` | set, linked to its training session |
| `locations` | place in the location list |
| `exercises` | exercise in the exercise list |

A session's type decides what it holds: climbing sessions have a location and climbs, and training sessions have sets and no location. Deleting a session also deletes its climbs or sets.

## Running the tests

You need Python 3.10 or later, and Edge or Chrome. There's nothing to install.

```
python tests/run.py
```

The tests run the app in a hidden browser with made-up data. They never touch the real database.

[TECHNICAL.md](TECHNICAL.md) explains how the code works and how to change it.
