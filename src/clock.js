// In-world clock. Times are naive local timestamps "YYYY-MM-DDTHH:MM:SS".
// All math goes through UTC so the player's real timezone never leaks in.

const RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// v0.99.92 (audit TIME-002): a time that does not exist (February 30, 25:00, year 0099) is refused instead of
// rolling over into another day. 24:00 is kept: it is midnight, as people write it.
export function isTime(t) {
    if (typeof t !== 'string') return false;
    const m = RE.exec(t);
    if (!m) return false;
    const [y, mo, d, h, mi, se] = [+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] || 0)];
    if (y < 1000 || mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return false;
    if (mi > 59 || se > 59 || h > 24 || (h === 24 && (mi || se))) return false;
    return true;
}

export function toMs(t) {
    const m = RE.exec(String(t));
    if (!m) return NaN;
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
}

export function fromMs(ms) {
    const d = new Date(ms);
    const p = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

export function normalize(t) {
    return isTime(t) ? fromMs(toMs(t)) : null;
}

export function addMinutes(t, minutes) {
    return fromMs(toMs(t) + Math.round(minutes * 60) * 1000);
}

/** Minutes from a to b (positive when b is later). */
export function diffMinutes(a, b) {
    return (toMs(b) - toMs(a)) / 60000;
}

export function formatClock(t) {
    const d = new Date(toMs(t));
    const h = d.getUTCHours(), m = d.getUTCMinutes();
    return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export function formatLong(t) {
    if (!isTime(t)) return 'unknown time';
    const d = new Date(toMs(t));
    return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}, ${formatClock(t)}`;
}

/** v0.77.3: the time as people say it in American English ("seven-thirty", "a quarter to eight", "eight o'clock"). */
export function spokenClock(t) {
    const h24 = Number(String(t).slice(11, 13)), m = Number(String(t).slice(14, 16));
    const W = ['twelve', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven'];
    const h = W[h24 % 12], next = W[(h24 + 1) % 12];
    if (m === 0) return h24 === 0 ? 'midnight' : h24 === 12 ? 'noon' : `${h} o'clock`;
    if (m === 30) return `${h}-thirty`;
    if (m === 15) return `a quarter after ${h}`;
    if (m === 45) return `a quarter to ${next}`;
    return `${h24 % 12 || 12}:${String(m).padStart(2, '0')}`;
}

export function partOfDay(t) {
    const h = new Date(toMs(t)).getUTCHours();
    if (h < 5) return 'late night';
    if (h < 12) return 'morning';
    if (h < 17) return 'afternoon';
    if (h < 21) return 'evening';
    return 'night';
}

/** "in 45 min", "2 h 10 min ago", "in 3 days" */
export function relative(from, to) {
    const mins = Math.round(diffMinutes(from, to));
    const abs = Math.abs(mins);
    let s;
    if (abs < 60) s = `${abs} min`;
    else if (abs < 48 * 60) s = `${Math.floor(abs / 60)} h${abs % 60 ? ` ${abs % 60} min` : ''}`;
    else s = `${Math.round(abs / 1440)} days`;
    if (mins === 0) return 'now';
    return mins > 0 ? `in ${s}` : `${s} ago`;
}
