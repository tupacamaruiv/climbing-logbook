// The Session Notes template (idea #5). Keep the two labels exactly as they
// are: session prep reads "What to work on next time:" back out of old notes.

export const NOTES_TEMPLATE = 'What went well: \n\nWhat to work on next time: ';

/** What the notes field shows: the saved notes, or the template when there are none. */
export function notesForEditing(notes) {
    return notes && notes.trim() ? notes : NOTES_TEMPLATE;
}

const squash = (text) => text.replace(/\s+/g, ' ').trim();

/** What gets saved: trimmed text, or null when it's empty or still the bare template (spacing aside). */
export function notesForSaving(text) {
    const trimmed = (text || '').trim();
    if (!trimmed || squash(trimmed) === squash(NOTES_TEMPLATE)) return null;
    return trimmed;
}
