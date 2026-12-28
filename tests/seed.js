// Made-up sample data for the tests, the same on every run. Not real sessions.
// 280 sessions (172 climbing, 108 training), so All Sessions has several pages
// for every filter; sessions.test.js relies on those counts.

const TOTAL = 280, CLIMBING = 172;
const LOCATIONS = ['Sample Gym', 'Test Wall', 'Board - Example', 'Demo Crag'];
const EXERCISES = ['Bench Press', 'Deadlift', 'Pull Up', 'Squat'];
const LAST_DAY = Date.UTC(2026, 11, 20);
const DAY = 24 * 60 * 60 * 1000;

const sessions = [], climbs = [], training = [];
for (let i = 0; i < TOTAL; i++) {
    // Oldest first, about two days apart.
    const day = LAST_DAY - Math.floor((TOTAL - 1 - i) * 1.7) * DAY;
    const date = new Date(day).toISOString().slice(0, 10);
    const at = (minutes) => new Date(day + (18 * 60 + minutes) * 60 * 1000).toISOString();
    // Spreads the climbing sessions evenly among the training ones.
    const isClimbing = Math.floor((i + 1) * CLIMBING / TOTAL) > Math.floor(i * CLIMBING / TOTAL);
    const session_id = `S${1000 + i}`;
    sessions.push({
        session_id, date,
        session_type: isClimbing ? 'climbing' : 'training',
        location: isClimbing ? LOCATIONS[i % LOCATIONS.length] : null,
        rating: 1 + i % 10,
        notes: i % 3 ? null : `Sample notes ${i}`,
        media: null, created_at: at(0), updated_at: null,
    });
    for (let n = 0; n < i % 4; n++) {
        if (isClimbing) {
            climbs.push({
                climb_id: `C${1000 + i}${n}`, session_id,
                grade: `V${(i + n) % 9}`, boulder_name: `Sample Climb ${i}-${n}`,
                send_status: 'Send', attempts: 1 + n, is_project: false,
                performance_highlight: false, notes: null, media: null,
                created_at: at(n + 1), updated_at: null,
            });
        } else {
            training.push({
                training_id: `T${1000 + i}${n}`, session_id, date,
                exercise: EXERCISES[i % EXERCISES.length], sets: 1, reps: 5, weight: 100 + 5 * n,
                performance_highlight: false, notes: null,
                created_at: at(n + 1), updated_at: null,
            });
        }
    }
}

window.__seed = {
    sessions, climbs, training,
    locations: LOCATIONS.map(name => ({ name, active: true })),
    exercises: EXERCISES.map(name => ({ name, active: true })),
};
