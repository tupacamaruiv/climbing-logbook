// Grades. v2 logs V0-V15 only (decided 2026-12-24; the database enforces it).

export const GRADES = Array.from({ length: 16 }, (_, i) => `V${i}`);

export function isGrade(value) {
    return GRADES.includes(value);
}
