// The city's calendar, its climate and its local news.
//
// - calendar.add: recurring and one-off public events (a weekly market, trivia on Tuesdays,
//   the first-Friday art walk, a yearly festival, a one-off concert). The prompt shows what is
//   on here now, today's special days, and what is coming up when the talk turns to plans.
// - climate.set: monthly normals for the world; each day gets a forecast seeded by its date,
//   so every story set in the world has the same weather on the same day.
// - news.add: a local news story. The news feed also carries the city's public happenings
//   (city.event, from every story) and previews of coming festivals.

import { toMs } from '../clock.js';
import { hash } from './history.js';
import { fail, lookup, newId } from './model.js';

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const NTH = { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, last: -1 };
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const MD = /^(\d\d)-(\d\d)$/;
const DATE = /^\d{4}-\d\d-\d\d$/;
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const rnd = key => parseInt(hash(String(key)), 36) / 2 ** 53;

function dayList(t) {
    t = String(t).toLowerCase().replace(/\s+/g, '');
    if (t === 'daily' || t === 'every') return [0, 1, 2, 3, 4, 5, 6];
    const out = new Set();
    for (const part of t.split(',')) {
        const [a, b] = part.split('-').map(x => DAYS.indexOf(x.slice(0, 3)));
        if (a < 0 || (b !== undefined && b < 0)) return null;
        if (b === undefined) out.add(a);
        else for (let d = a; ; d = (d + 1) % 7) { out.add(d); if (d === b) break; }
    }
    return [...out].sort();
}

/**
 * When an event happens, from text:
 *   "sat", "tue,thu", "daily"                weekly
 *   "first fri", "last sun", "2nd sat"       monthly
 *   "fourth thu of nov"                      yearly, by weekday
 *   "10-31", "07-18..07-20"                  yearly, by date
 *   "2026-10-24", "2026-11-05..2026-11-08"   once
 */
export function parseWhen(v) {
    const t = String(v ?? '').trim().toLowerCase();
    if (!t) return null;
    let m;
    if ((m = /^(\S+)\s+([a-z]{3})[a-z]*(?:\s+of\s+([a-z]{3})[a-z]*)?$/.exec(t)) && NTH[m[1]] && DAYS.includes(m[2])) {
        const month = m[3] ? MONTHS.indexOf(m[3]) : null;
        if (m[3] && month < 0) return null;
        return { every: month == null ? 'month' : 'year', nth: NTH[m[1]], day: DAYS.indexOf(m[2]), ...(month != null ? { month } : {}) };
    }
    const [a, b] = t.split('..').map(x => x.trim());
    if (MD.test(a) && (!b || MD.test(b))) return { every: 'year', from: a, to: b ?? a };
    if (DATE.test(a) && (!b || DATE.test(b))) return { every: 'once', from: a, to: b ?? a };
    const days = dayList(t);
    return days ? { every: 'week', days } : null;
}

function dateOf(ms) { return new Date(ms).toISOString().slice(0, 10); }
function nthWeekday(y, mo, nth, day) {
    if (nth > 0) {
        const first = new Date(Date.UTC(y, mo, 1)).getUTCDay();
        const d = 1 + ((day - first + 7) % 7) + (nth - 1) * 7;
        return new Date(Date.UTC(y, mo, d)).getUTCMonth() === mo ? d : null;
    }
    const last = new Date(Date.UTC(y, mo + 1, 0));
    return last.getUTCDate() - ((last.getUTCDay() - day + 7) % 7);
}
/** Does the event fall on this date (YYYY-MM-DD)? */
export function onDate(w, date) {
    const d = new Date(`${date}T00:00:00Z`);
    const y = d.getUTCFullYear(), mo = d.getUTCMonth(), day = d.getUTCDate(), wd = d.getUTCDay();
    const md = date.slice(5);
    switch (w.every) {
        case 'week': return w.days.includes(wd);
        case 'month': return wd === w.day && nthWeekday(y, mo, w.nth, w.day) === day;
        case 'year':
            if (w.nth) return mo === w.month && wd === w.day && nthWeekday(y, mo, w.nth, w.day) === day;
            return w.from <= w.to ? md >= w.from && md <= w.to : md >= w.from || md <= w.to;
        case 'once': return date >= w.from && date <= w.to;
    }
    return false;
}
const special = e => e.when.every === 'year' || e.when.every === 'once';

/** Occurrences of public events from `from` for `days` days: [{ e, start, end, date }]. */
export function occurrences(s, from, days = 1) {
    const out = [];
    const start = Date.parse(`${String(from).slice(0, 10)}T00:00:00Z`);
    for (let i = -1; i < days; i++) {
        const date = dateOf(start + i * 864e5);
        for (const e of Object.values(s.calendar ?? {})) {
            if (!onDate(e.when, date) || e.cancelled?.includes(date)) continue;
            const a = `${date}T${e.from ?? '00:00'}:00`;
            const endDay = e.to && e.from && e.to <= e.from ? dateOf(Date.parse(`${date}T00:00:00Z`) + 864e5) : date;
            out.push({ e, date, start: a, end: `${endDay}T${e.to ?? '23:59'}:00` });
        }
    }
    return out.sort((x, y) => x.start.localeCompare(y.start));
}

export const CALENDAR_OPS = {
    /** A public event: recurring or once. */
    'calendar.add'(s, op, ctx) {
        const title = str(op.title, 120);
        if (!title) fail('Missing title');
        const when = parseWhen(op.when) ?? fail('when must look like "sat", "first fri", "10-31", "07-18..07-20" or "2026-10-24"');
        if (ctx.src === 'model' && when.every !== 'once' && when.every !== 'week') fail('The story can add one-off or weekly events; festivals are set by the world');
        for (const k of ['from', 'to']) if (op[k] != null && !HM.test(op[k])) fail(`${k} looks like "19:00"`);
        s.calendar ??= {};
        const id = op.id && !s.calendar[op.id] ? String(op.id) : (lookup(s.calendar, title) ?? newId(s.calendar, title));
        const place = op.place ? lookup(s.places ?? {}, op.place) : null;
        s.calendar[id] = { id, title, when, ...(op.from ? { from: op.from } : {}), ...(op.to ? { to: op.to } : {}), place, about: str(op.about, 300), ...(op.price ? { price: str(op.price, 60) } : {}) };
        return id;
    },
    /** Change an event, call off one date, or end it. */
    'calendar.set'(s, op, ctx) {
        const id = lookup(s.calendar ?? {}, op.event) ?? fail(`Unknown event "${op.event}"`);
        const e = s.calendar[id];
        if (op.off) { delete s.calendar[id]; return id; }
        if (op.cancel) {
            if (!DATE.test(op.cancel)) fail('cancel takes a date like 2026-10-24');
            e.cancelled = [...new Set([...(e.cancelled ?? []), op.cancel])].slice(-20);
        }
        if (ctx.src !== 'model') {
            if (op.when) e.when = parseWhen(op.when) ?? fail('Bad when');
            for (const k of ['from', 'to']) if (op[k] !== undefined) { if (op[k] && !HM.test(op[k])) fail(`${k} looks like "19:00"`); e[k] = op[k] || undefined; }
        }
        if (op.about !== undefined) e.about = str(op.about, 300);
        if (op.place !== undefined) e.place = op.place ? lookup(s.places ?? {}, op.place) : null;
        return id;
    },
    /** Monthly normals: { "10": { high: 59, low: 47, rain: 0.55, note: "..." } } (°F, chance of rain). */
    'climate.set'(s, op, ctx) {
        if (ctx.src === 'model') fail('The climate is set by the world');
        s.climate = {};
        for (const [k, v] of Object.entries(op.months ?? {})) {
            const mo = Number(k);
            if (!(mo >= 1 && mo <= 12)) fail('months are 1–12');
            s.climate[mo] = { high: Number(v.high), low: Number(v.low), rain: Math.min(1, Math.max(0, Number(v.rain) || 0)), ...(v.note ? { note: str(v.note, 160) } : {}) };
        }
        if (op.seed) s.climate.seed = str(op.seed, 40);
    },
    /** A local news story. */
    'news.add'(s, op, ctx) {
        const headline = str(op.headline ?? op.text, 160);
        if (!headline) fail('Missing headline');
        const at = ctx.src !== 'model' && op.at ? String(op.at).slice(0, 19) : s.clock.now;
        s.news ??= [];
        if (s.news.some(n => n.headline === headline)) return;
        const place = op.place ? lookup(s.places ?? {}, op.place) : null;
        s.news.push({ at, headline, ...(op.text && op.headline ? { text: str(op.text, 500) } : {}), ...(place ? { place } : {}), ...(ctx.src === 'world' ? { from: op.from || 'another story' } : {}) });
        s.news.sort((a, b) => a.at.localeCompare(b.at));
        if (s.news.length > 200) s.news.splice(0, s.news.length - 200);
    },
};
export const CALENDAR_MODEL_OPS = ['calendar.add', 'calendar.set', 'news.add'];

// ---------- weather ----------
const SKY = [[0.12, 'heavy rain'], [0.45, 'rain'], [0.75, 'showers'], [1, 'drizzle']];
/** A day's forecast from the month's normals, the same in every story for the same date. */
export function forecast(s, date) {
    const mo = Number(String(date).slice(5, 7));
    const n = s.climate?.[mo];
    if (!n) return null;
    const key = `${s.climate.seed ?? ''}|${String(date).slice(0, 10)}`;
    const swing = (rnd(key + 't') - 0.5) * 10;
    const high = Math.round(n.high + swing), low = Math.round(n.low + swing * 0.6);
    const wet = rnd(key + 'r') < n.rain;
    const sky = wet ? SKY.find(([p]) => rnd(key + 'k') < p)[1] : ['clear', 'sunny', 'partly cloudy', 'overcast', 'fog in the morning, then cloudy'][Math.floor(rnd(key + 'k') * 5)];
    const wind = rnd(key + 'w') < 0.2 ? ', windy' : '';
    return { high, low, sky, text: `${sky}${wind}, ${low}–${high}°F` };
}

// ---------- the prompt ----------
const PLANS = /\b(tonight|tomorrow|weekend|saturday|sunday|friday|plans?|go out|going out|date night|festival|market|event|show|concert|what'?s on|something to do|bored|trivia|art walk|parade|fireworks|halloween|holiday)\b/i;
const NEWS = /\b(news|headline|article|paper|newspaper|local news|reddit|scroll\w*|heard about|on the radio|tv)\b/i;
const dayLabel = (date, today) => {
    const d = (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 864e5;
    return d === 0 ? 'today' : d === 1 ? 'tomorrow' : DAY_NAME[new Date(`${date}T00:00:00Z`).getUTCDay()] + (d > 6 ? ` ${date.slice(5)}` : '');
};
const hm = t => { const [h, m] = t.slice(11, 16).split(':').map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`; };
function evLine(s, o, today) {
    const p = o.e.place && s.places[o.e.place];
    return `${o.e.title}${p ? ` at ${p.name}` : ''}, ${dayLabel(o.date, today)}${o.e.from ? ` ${hm(o.start)}–${hm(o.end)}` : ''}${o.e.price ? ` (${o.e.price})` : ''}${o.e.about ? `. ${o.e.about}` : ''}`;
}
/** Is the place (or a place inside it) the scene's place or district? */
function near(s, placeId) {
    if (!placeId) return false;
    const chain = id => { const out = []; for (let p = id; p && out.length < 8; p = s.places[p]?.parent) out.push(p); return out; };
    const here = chain(s.scene?.location);
    return here.includes(placeId) || chain(placeId).slice(1, 2).some(d => here.includes(d) && s.places[d]?.kind === 'district');
}

export function calendarLines(s, recentText = '') {
    const now = s.clock.now, today = now.slice(0, 10);
    const out = { today: [], coming: [], news: [], weather: '' };
    const f = forecast(s, today);
    if (f) out.weather = `Forecast today: ${f.text}`;
    const ahead = occurrences(s, today, 8);
    const plans = PLANS.test(recentText);
    for (const o of ahead.filter(o => o.date <= today || o.start <= now)) {
        if (o.end <= now) continue;
        const going = o.start <= now;
        if (going && near(s, o.e.place)) out.today.push(`- Happening here now: ${evLine(s, o, today)}`);
        else if (o.date === today && (special(o.e) || plans)) out.today.push(`- ${going ? 'On now' : 'Later'}: ${evLine(s, o, today)}`);
    }
    if (plans) {
        const tmr = forecast(s, dateOf(Date.parse(`${today}T00:00:00Z`) + 864e5));
        if (tmr) out.weather += `; tomorrow: ${tmr.text}`;
        const shown = new Set();
        for (const o of ahead.filter(o => o.date > today)) {
            if (shown.has(o.e.id) || out.coming.length >= 8) continue;
            shown.add(o.e.id);
            out.coming.push(`- ${evLine(s, o, today)}`);
        }
    }
    // Festivals coming within 10 days are news.
    const preview = occurrences(s, today, 11).filter(o => special(o.e) && o.date > today);
    const seen = new Set();
    const news = [
        ...(s.news ?? []).filter(n => n.at <= now && toMs(now) - toMs(n.at) < 10 * 864e5).map(n => ({ at: n.at, text: n.headline + (n.text ? `: ${n.text}` : n.lede ? ` — ${n.lede}` : '') })),
        ...(s.city?.log ?? []).filter(x => x.at <= now && toMs(now) - toMs(x.at) < 7 * 864e5).map(x => ({ at: x.at, text: x.text })),
        ...preview.filter(o => !seen.has(o.e.id) && seen.add(o.e.id) && !(s.news ?? []).some(n => n.headline.toLowerCase().includes(o.e.title.toLowerCase()))).map(o => ({ at: now, text: `Coming up: ${evLine(s, o, today)}` })),
    ].sort((a, b) => b.at.localeCompare(a.at));
    if (NEWS.test(recentText)) out.news = news.slice(0, 7).map(n => `- ${n.at.slice(5, 10)}: ${n.text}`);
    return out;
}

/** For the tracker: the names of the city's events. */
export function calendarIndex(s) {
    return Object.values(s.calendar ?? {}).map(e => `${e.title} [${e.id}]`).slice(0, 30).join(' | ');
}
