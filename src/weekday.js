// The day of the week a reply says it is "today", checked against the story clock. Pure: text in,
// text out.
//
// v0.94.1: a reply said "9:03 on a Friday morning" on a Thursday, and the next replies copied it.

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const D = String.raw`(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)`;
const PART = String.raw`(?:morning|afternoon|evening|night|lunchtime|lunch)`;
// Only what says it is that day now: "it's Friday", "on a Friday morning", "happy Friday",
// "this Friday morning", "Friday morning and…" after a clock time. Plans ("on Friday we film") stay.
const TODAY = [
    new RegExp(String.raw`\b(it(?:'|’)s|it is|today(?:'|’)s|today is|is it)\s+(?:a\s+|only\s+|still\s+)?${D}\b`, 'gi'),
    new RegExp(String.raw`\b(on a|a|this|happy)\s+${D}(?=\s+${PART}\b|[.!?,]|\s*$)`, 'gi'),
    new RegExp(String.raw`(\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?\s+on a)\s+${D}\b`, 'gi'),
    // v0.99.27: the mood of the day ("lazy Sunday contentment", "its Sunday hush"), which can only be
    // today; never a possessive ("Sunday's video") or a day with this/last/every.
    new RegExp(String.raw`\b(lazy|quiet|slow|sleepy|gray|grey|rainy|sunny)\s+${D}\b(?!['’]s)`, 'gi'),
    new RegExp(String.raw`(\b)${D}(?=\s+(?:hush|calm|stillness|contentment|lie-in|laziness)\b)`, 'gi'),
];

/** The weekday of an ISO story time ("2026-10-08T09:23" → "Thursday"). */
export function weekdayOf(iso) {
    const [y, m, d] = String(iso ?? '').slice(0, 10).split('-').map(Number);
    if (!y || !m || !d) return null;
    return DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** The other weekdays the text calls today ("Friday"), given the real one. */
export function wrongToday(text, today) {
    if (!today) return [];
    const found = new Set();
    for (const re of TODAY) for (const m of String(text ?? '').matchAll(re)) {
        const name = DAYS.find(x => x.toLowerCase() === String(m[2]).toLowerCase());
        if (name && name !== today) found.add(name);
    }
    return [...found];
}

/** The text with a wrong "today" weekday put right; other mentions of days are left as they are. */
export function fixToday(text, today) {
    if (!today) return String(text ?? '');
    let out = String(text ?? '');
    for (const re of TODAY) out = out.replace(re, (all, pre, day) => (DAYS.some(x => x.toLowerCase() === String(day).toLowerCase()) && day.toLowerCase() !== today.toLowerCase() ? `${pre ? `${pre} ` : ''}${today}` : all));
    return out;
}

/** The correction for the next reply, when one of the last replies called today another day. */
export function dayCue(replies, today) {
    const wrong = new Set(replies.flatMap(r => wrongToday(r, today)));
    return wrong.size ? `Today is ${today}, not ${[...wrong].join(' or ')}.` : null;
}
