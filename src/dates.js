// Dates written in the story ("Monday, October 12", "Sunday night, October 11"), read against
// the story clock. Used where the player moves the story to a named day, so the clock follows.

import { diffMinutes } from './clock.js';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DATE = /\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day(?:\s+(morning|afternoon|evening|night))?,?\s+)?(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?/gi;
const PART = { morning: '08:00', afternoon: '14:00', evening: '19:00', night: '21:00' };
const pad = n => String(n).padStart(2, '0');

/**
 * The day a message opens on, when its first sentence names one: "Time skip: Monday, October 12.",
 * "*Friday, October 16. At 7 PM we post…*", "Thursday, October 8 to Sunday night, October 11."
 * (a range lands on its end). Returns { at: 'YYYY-MM-DDTHH:MM:00', day, text } or null.
 * The time is an "at 7 PM" close by, else a part of the day named with the date, else 09:00.
 */
export function headerDate(text, now) {
    // Spoken lines are plans, not where the story is: a message opening on dialogue names no day.
    if (/^[\s*_]*["“]/.test(String(text ?? ''))) return null;
    const plain = String(text ?? '').replace(/[*_"“”]/g, ' ').replace(/^\s*\(?\s*time[\s-]*skip\s*:?\s*/i, '').replace(/\s+/g, ' ').trim();
    const first = plain.split(/(?<=\.)\s|\n/)[0].slice(0, 200);
    const hits = [...first.matchAll(DATE)];
    if (!hits.length || hits[0].index > 40) return null; // the opening words, not a date mentioned later
    const h = hits.at(-1);
    const month = MONTHS.indexOf(h[2].toLowerCase()) + 1, dayN = Number(h[3]);
    if (dayN < 1 || dayN > 31) return null;
    let year = h[4] ? Number(h[4]) : Number(String(now).slice(0, 4));
    let day = `${year}-${pad(month)}-${pad(dayN)}`;
    // No year written: the date nearest the clock (a skip from late December lands in January).
    if (!h[4] && diffMinutes(now, `${day}T12:00:00`) < -180 * 1440) day = `${++year}-${pad(month)}-${pad(dayN)}`;
    if (!h[4] && diffMinutes(now, `${day}T12:00:00`) > 180 * 1440) day = `${--year}-${pad(month)}-${pad(dayN)}`;
    const near = plain.slice(0, 320).match(/\bat (\d{1,2})(?::(\d\d))?\s*(a\.?m\.?|p\.?m\.?)/i);
    let time = PART[(h[1] || '').toLowerCase()] ?? null;
    if (near) {
        let hr = Number(near[1]) % 12;
        if (/p/i.test(near[3])) hr += 12;
        time = `${pad(hr)}:${near[2] ?? '00'}`;
    }
    return { at: `${day}T${time ?? '09:00'}:00`, day, text: h[0].trim() };
}
