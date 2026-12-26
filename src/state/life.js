// Daily life: venue opening hours, recurring bills, orders and deliveries,
// texts, and weekly habits. Deterministic: everything runs off the story clock,
// so it replays identically on swipes and edits.

import { addMinutes, diffMinutes, formatClock, isTime, normalize, toMs, fromMs } from '../clock.js';
import { charId, fail, lookup, newId, placeId } from './model.js';
import { closedNow } from './citylife.js';
import { hash } from './hash.js';

const DAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ALL = [0, 1, 2, 3, 4, 5, 6];
const weekday = t => new Date(toMs(t)).getUTCDay();
const minuteOfDay = t => { const d = new Date(toMs(t)); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const fmtMin = m => formatClock(`2000-01-01T${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);

// ---------- opening hours ----------
// Accepts: "07:00–17:00", "07–17", "09–17 weekdays", "10–14 weekends", "16–01" (past midnight),
// "24h", "Open 24 hours", "Private", "closed", "mon-fri 9-17; sat 10-14".
function dayList(txt) {
    const t = txt.toLowerCase();
    if (/weekdays?/.test(t)) return [1, 2, 3, 4, 5];
    if (/weekends?/.test(t)) return [0, 6];
    if (/daily|every day/.test(t)) return ALL;
    const range = t.match(/\b(sun|mon|tue|wed|thu|fri|sat)\w*\s*[-–]\s*(sun|mon|tue|wed|thu|fri|sat)\w*/);
    if (range) {
        const a = DAY.indexOf(range[1]), b = DAY.indexOf(range[2]);
        const out = [];
        for (let i = a; ; i = (i + 1) % 7) { out.push(i); if (i === b) break; }
        return out;
    }
    const single = [...t.matchAll(/\b(sun|mon|tue|wed|thu|fri|sat)\w*/g)].map(m => DAY.indexOf(m[1]));
    return single.length ? single : ALL;
}

export function parseHours(spec) {
    const raw = String(spec ?? '').trim();
    if (!raw) return null;
    if (/private/i.test(raw)) return { kind: 'private' };
    if (/^closed$/i.test(raw)) return { kind: 'closed' };
    if (/24\s*h|24 hours|always/i.test(raw)) return { kind: 'always' };
    const ranges = [];
    for (const part of raw.split(/[;,]/)) {
        const m = part.match(/(\d{1,2})(?::(\d{2}))?\s*[-–—]\s*(\d{1,2})(?::(\d{2}))?/);
        if (!m) continue;
        const from = +m[1] * 60 + +(m[2] ?? 0), to = +m[3] * 60 + +(m[4] ?? 0);
        if (from > 24 * 60 || to > 24 * 60) continue;
        ranges.push({ days: dayList(part), from, to: to === 0 ? 24 * 60 : to });
    }
    if (!ranges.length) fail(`Cannot read opening hours "${raw}" (try "07:00–17:00", "09–17 weekdays", "16–01", "24h" or "Private")`);
    return { kind: 'ranges', ranges };
}

function openAt(h, t) {
    if (h.kind === 'always') return true;
    if (h.kind !== 'ranges') return false;
    const d = weekday(t), m = minuteOfDay(t), prev = (d + 6) % 7;
    return h.ranges.some(r => r.to > r.from
        ? r.days.includes(d) && m >= r.from && m < r.to
        : (r.days.includes(d) && m >= r.from) || (r.days.includes(prev) && m < r.to));
}

/** {open, text} for a place with hours at time t, or null when it has none. */
export function openStatus(s, id, t = s.clock.now) {
    const p = s.places[id];
    if (!p?.hours) return null;
    const shut = closedNow(p, t);
    if (shut) return { open: false, text: `closed for ${shut.why} until ${shut.until.slice(0, 10)}` };
    const h = parseHours(p.hours);
    if (h.kind === 'private') return { open: null, text: 'private (not open to the public)' };
    if (h.kind === 'always') return { open: true, text: 'open 24 hours' };
    if (h.kind === 'closed') return { open: false, text: 'closed' };
    const open = openAt(h, t);
    // Scan forward in 15-minute steps (up to a week) for the next change.
    for (let i = 15; i <= 7 * 24 * 60; i += 15) {
        const u = addMinutes(t, i);
        if (openAt(h, u) !== open) {
            const when = fmtMin(minuteOfDay(u));
            const day = i + minuteOfDay(t) >= 24 * 60 ? (weekday(u) === (weekday(t) + 1) % 7 ? ' tomorrow' : ` ${DAY_NAME[weekday(u)]}`) : '';
            return { open, text: open ? `open now, closes ${when}${day}` : `closed now, opens ${when}${day}` };
        }
    }
    return { open, text: open ? 'open' : 'closed this week' };
}

// ---------- bills ----------
function nextDue(b, after) {
    // First due time strictly after `after`.
    const d = new Date(toMs(after));
    const hour = b.hour ?? 9;
    if (b.every === 'week') {
        let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hour);
        t += ((b.day - d.getUTCDay() + 7) % 7) * 86400000;
        if (t <= toMs(after)) t += 7 * 86400000;
        return fromMs(t);
    }
    for (let k = 0; k < 3; k++) {
        const y = d.getUTCFullYear(), mo = d.getUTCMonth() + k;
        const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
        const t = Date.UTC(y, mo, Math.min(b.day, last), hour);
        if (t > toMs(after)) return fromMs(t);
    }
    return null;
}

export function runBills(s, from, to, OPS) {
    for (const b of Object.values(s.bills ?? {})) {
        // v0.99.92 (audit TIME-004): every bill in a long skip is charged, each dated when it came in. A cap of
        // 60 left the rest unbilled (a weekly bill over 14 months), and all of them carried the skip's end time.
        // The guard only stops a broken schedule (about 80 years of weekly bills).
        let guard = 0;
        // noticeDays (v0.99.25): the bill arrives that many days before it is due.
        while (b.next && diffMinutes(addMinutes(b.next, -(b.noticeDays ?? 0) * 1440), to) >= 0 && guard++ < 5000) {
            const due = b.next;
            if (b.autopay && b.account && s.accounts[b.account]) {
                const came = addMinutes(due, -(b.noticeDays ?? 0) * 1440);
                const saved = s.clock.now;
                s.clock.now = diffMinutes(came, from) > 0 ? from : came;
                try { OPS['money.tx'](s, { account: b.account, cents: -b.cents, memo: `${b.name} (automatic payment)` }); }
                finally { s.clock.now = saved; }
            } else {
                const id = b.debt && s.debts[b.debt] ? b.debt : (lookup(s.debts, b.name) ?? null);
                if (id) {
                    const d = s.debts[id];
                    // A minimum-payment bill (min: true) puts this month's minimum on the debt, not more balance.
                    if (b.min) d.min = Math.min(d.cents, (d.min ?? 0) + b.cents);
                    else d.cents += b.cents;
                    const fresh = b.min ? d.min === Math.min(d.cents, b.cents) : d.cents === b.cents;
                    if (!d.due || diffMinutes(d.due, due) < 0 || fresh) d.due = addMinutes(due, (b.graceDays ?? 0) * 1440);
                } else {
                    const nid = newId(s.debts, b.name);
                    s.debts[nid] = { id: nid, name: b.name, owner: b.owner ?? null, cents: b.cents, due: addMinutes(due, (b.graceDays ?? 0) * 1440) };
                    b.debt = nid;
                }
            }
            b.last = due;
            b.next = nextDue(b, due);
        }
    }
}

// ---------- deliveries ----------
export function runDeliveries(s, to, OPS) {
    for (const o of Object.values(s.orders ?? {})) {
        if (o.status !== 'ordered' || diffMinutes(o.arrives, to) < 0) continue;
        o.status = 'arrived';
        for (const name of o.items) {
            OPS['item.add'](s, { name, kind: 'delivery', detail: `Delivered from ${o.from || 'an order'}`, ...(o.to && s.places[o.to] ? { at: o.to } : {}) });
        }
    }
}

// ---------- weekly habits ----------
/** Week key: the Monday that starts the week, "2026-10-05". */
export function weekOf(t) {
    const d = new Date(toMs(t));
    const back = (d.getUTCDay() + 6) % 7;
    return fromMs(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back)).slice(0, 10);
}
export function habitCount(s, r, t = s.clock.now) {
    return (s.habitLog?.[r.id] ?? []).filter(at => weekOf(at) === weekOf(t)).length;
}
const isoDay = t => ((new Date(toMs(t)).getUTCDay() + 6) % 7) + 1;
const hourOf = t => { const d = new Date(toMs(t)); return d.getUTCHours() + d.getUTCMinutes() / 60; };
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const hh = h => { const x = Math.floor(h), m = Math.round((h - x) * 60); return `${x % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${x < 12 || x === 24 ? 'AM' : 'PM'}`; };
/** "weekdays 6 PM–8 PM" */
export function habitWhen(h) {
    const d = h.days?.length ? (h.days.join() === '1,2,3,4,5' ? 'weekdays' : h.days.join() === '1,2,3,4,5,6,7' ? 'daily' : h.days.join() === '1,2,3,4,5,6' ? 'Mon–Sat' : h.days.map(x => DAYS[x - 1]).join('/')) : '';
    const t = h.hours ? `${hh(h.hours.from)}–${hh(h.hours.to)}` : '';
    return [d, t].filter(Boolean).join(' ') || h.when || '';
}
/**
 * v0.81.2: a time skip is ordinary life: a routine whose hours passed whole inside the skip, on one
 * of its days, happened (up to its times a week). Without this, a skip from Tuesday to Friday left
 * a librarian "behind" at work and the story said she had skipped it.
 */
export function skipHabits(s, from, to, { away = false } = {}) {
    const players = Object.values(s.characters).filter(c => c.player);
    for (const h of Object.values(s.habits ?? {})) {
        if (!h.days?.length || !h.hours || h.hours.from >= h.hours.to || h.who && !s.characters[h.who]) continue;
        // Only someone not playing and not where any player's character is.
        if (away && (!h.who || s.characters[h.who].player || players.some(p => p.location && p.location === s.characters[h.who].location))) continue;
        const log = ((s.habitLog ??= {})[h.id] ??= []);
        for (let d = new Date(toMs(String(from).slice(0, 10) + 'T00:00')); toMs(fromMs(d.getTime())) <= toMs(to); d = new Date(d.getTime() + 86400000)) {
            const day = fromMs(d.getTime()).slice(0, 10);
            const start = `${day}T${String(Math.floor(h.hours.from)).padStart(2, '0')}:${String(Math.round((h.hours.from % 1) * 60)).padStart(2, '0')}`;
            const endMs = toMs(`${day}T00:00`) + h.hours.to * 3600000;
            if (toMs(start) < toMs(from) || endMs > toMs(to) || !h.days.includes(isoDay(start))) continue;
            if (log.some(at => String(at).slice(0, 10) === day)) continue;
            if (h.perWeek != null && habitCount(s, h, start) >= h.perWeek) continue;
            log.push(start);
        }
        log.sort();
        if (log.length > 60) log.splice(0, log.length - 60);
    }
}

/**
 * Where a habit stands right now: done today, its usual time is now, or it has fallen behind
 * (more sessions left this week than usual days to fit them in). For a daytime window (not one that
 * runs past midnight): `startBy`, the latest start that fits an hour's session before the window
 * closes; `late`, under 90 minutes of the window left; `missed`, the window closed today without it.
 */
export function habitNow(s, h, t = s.clock.now) {
    const done = habitCount(s, h, t);
    const doneToday = (s.habitLog?.[h.id] ?? []).some(at => String(at).slice(0, 10) === String(t).slice(0, 10));
    const today = isoDay(t), hour = hourOf(t);
    const onDay = d => !h.days?.length || h.days.includes(d);
    const inHours = !h.hours || (h.hours.from <= h.hours.to ? hour >= h.hours.from && hour < h.hours.to : hour >= h.hours.from || hour < h.hours.to);
    const now = !doneToday && onDay(today) && inHours && (h.perWeek == null || done < h.perWeek) && !!(h.days?.length || h.hours);
    let left = 0;
    for (let d = today; d <= 7; d++) if (onDay(d) && !(d === today && (doneToday || (h.hours && hour >= Math.max(h.hours.from, h.hours.to))))) left++;
    const behind = h.perWeek != null && h.perWeek - done > left;
    const daytime = !!h.hours && h.hours.from < h.hours.to;
    const startBy = daytime ? Math.max(h.hours.from, h.hours.to - 1) : null;
    const late = now && daytime && h.hours.to - hour <= 1.5;
    const openFor = now && h.hours && h.hours.from <= h.hours.to ? Math.round((hour - h.hours.from) * 60) : null; // minutes since the window opened
    const missed = daytime && !doneToday && onDay(today) && hour >= h.hours.to && (h.perWeek == null || done < h.perWeek);
    return { done, doneToday, now, behind, left, startBy: startBy == null ? null : hh(startBy), late, missed, openFor };
}

// ---------- texts ----------
function party(s, v) {
    const id = lookup(s.characters, v, { firstName: true });
    return id ?? String(v ?? '').trim().slice(0, 80);
}
export const partyName = (s, v) => s.characters[v]?.name ?? v;

// ---------- replies people are waiting on (v0.57) ----------
// When someone is waiting to hear back from someone ("I messaged the building manager, still waiting"),
// the engine picks when the answer comes, from stable inputs: a person within an hour or a few, kept to
// waking hours; a business or office in office hours. What the reply says is the story's to write, from
// what the story knows; it arrives as a text and the tracker records it (text.add), which closes the wait.
const AWAIT_KINDS = ['person', 'business'];
const sameParty = (s, a, b) => !!a && !!b && (a === b || String(partyName(s, a)).toLowerCase() === String(partyName(s, b)).toLowerCase());

/**
 * v0.99.74: waiting on someone's reply ends when you are with them (the same room, or rooms of the same
 * home): you talk in person. Before, a wait for a text stayed open through a whole meeting, and the
 * story kept writing that person texting from across the room.
 */
export function closeAwaitsTogether(s, id) {
    const near = (a, b) => {
        const x = s.characters[a]?.location, y = s.characters[b]?.location;
        return !!x && !!y && (x === y || (!!s.places?.[x]?.parent && s.places[x].parent === s.places?.[y]?.parent));
    };
    for (const w of Object.values(s.awaits ?? {})) {
        if (w.status !== 'waiting' || !s.characters[w.who] || !s.characters[w.from] || (w.who !== id && w.from !== id)) continue;
        if (near(w.who, w.from)) { w.status = 'answered'; w.answeredAt = s.clock.now; w.how = 'in person'; }
    }
}

export function replyTime(since, key, kind = 'person') {
    const r = parseInt(hash(key).slice(-6), 36);
    let t = addMinutes(since, kind === 'business' ? 60 + (r % 300) : 40 + (r % 200));
    const d = new Date(toMs(t));
    const h = d.getUTCHours() + d.getUTCMinutes() / 60, day = d.getUTCDay();
    const at = (addDays, hour) => {
        const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + addDays, hour, (r >> 3) % 50));
        return fromMs(x.getTime());
    };
    if (kind === 'business') {
        // Weekdays 9–5: in the evening or at the weekend it waits for the next working morning.
        const open = day >= 1 && day <= 5 && h >= 9 && h < 17;
        if (!open) {
            let add = h >= 17 ? 1 : 0;
            while (((day + add) % 7) === 0 || ((day + add) % 7) === 6) add++;
            t = at(add, 9);
        }
    } else if (h >= 23 || h < 8) t = at(h >= 23 ? 1 : 0, 8);
    return t;
}

/** Waits that are open, with `due` once their reply time has come. */
export function openAwaits(s) {
    return Object.values(s.awaits ?? {}).filter(a => a.status === 'waiting')
        .map(a => ({ ...a, due: diffMinutes(a.at, s.clock.now) >= 0 }))
        .sort((a, b) => toMs(a.at) - toMs(b.at));
}

/** Texts that have arrived by now. */
export function arrivedTexts(s) {
    return (s.texts ?? []).filter(x => diffMinutes(x.at, s.clock.now) >= 0);
}

// ---------- ops ----------
export const LIFE_OPS = {
    'bill.set'(s, op, ctx) {
        if (ctx.src === 'model') fail('Bills are set by the campaign or by hand');
        const name = String(op.name ?? '').trim();
        let id = lookup(s.bills ?? {}, op.bill ?? name);
        if (!id) {
            if (!name) fail('Missing name');
            id = op.id && !(s.bills ?? {})[op.id] ? String(op.id) : newId(s.bills ?? {}, name);
            (s.bills ??= {})[id] = { id, name };
        }
        const b = s.bills[id];
        if (op.remove) { delete s.bills[id]; return; }
        if (name) b.name = name;
        if (op.cents !== undefined) { b.cents = Math.round(Number(op.cents)); if (!(b.cents > 0)) fail('cents must be positive'); }
        if (op.every !== undefined) { if (!['month', 'week'].includes(op.every)) fail('every must be month or week'); b.every = op.every; }
        b.every ??= 'month';
        if (op.day !== undefined) {
            const d = b.every === 'week' ? DAY.indexOf(String(op.day).slice(0, 3).toLowerCase()) : Number(op.day);
            if (b.every === 'week' ? d < 0 : !(d >= 1 && d <= 31)) fail(b.every === 'week' ? 'day must be a weekday name' : 'day must be 1–31');
            b.day = d;
        }
        if (b.day == null) fail('Missing day');
        if (op.hour !== undefined) b.hour = Math.max(0, Math.min(23, Number(op.hour) || 0));
        if (op.account !== undefined) b.account = op.account ? (lookup(s.accounts, op.account) ?? fail(`Unknown account "${op.account}"`)) : null;
        if (op.autopay !== undefined) b.autopay = !!op.autopay;
        if (op.debt !== undefined) b.debt = op.debt ? (lookup(s.debts, op.debt) ?? fail(`Unknown debt "${op.debt}"`)) : null;
        if (op.graceDays !== undefined) b.graceDays = Math.max(0, Number(op.graceDays) || 0);
        if (op.noticeDays !== undefined) b.noticeDays = Math.max(0, Math.min(28, Number(op.noticeDays) || 0));
        if (op.min !== undefined) b.min = !!op.min;
        if (b.min && !b.debt) fail('A minimum-payment bill needs its debt');
        if (op.owner !== undefined) b.owner = op.owner ? charId(s, op.owner) : null;
        if (!b.cents) fail('Missing cents');
        b.next = op.next ? normalize(op.next) ?? fail('Bad next time') : nextDue(b, addMinutes(s.clock.now, -1));
    },
    'order.add'(s, op, ctx, { OPS }) {
        const items = [].concat(op.items ?? op.item ?? []).map(x => String(x).trim()).filter(Boolean).slice(0, 30);
        if (!items.length) fail('An order needs items');
        let arrives = op.arrives;
        if (typeof arrives === 'number' || /^\d+$/.test(String(arrives ?? ''))) arrives = addMinutes(s.clock.now, Number(arrives) * 60);
        else if (arrives != null) arrives = normalize(arrives) ?? fail('arrives must be a time (YYYY-MM-DDTHH:MM) or hours from now');
        else arrives = addMinutes(s.clock.now, 48 * 60);
        if (diffMinutes(s.clock.now, arrives) < 0) fail('Delivery cannot arrive in the past');
        const to = op.to ? placeId(s, op.to) : s.scene.location;
        const id = newId(s.orders ??= {}, items[0]);
        const cents = op.cents != null ? Math.round(Number(op.cents)) : 0;
        if (cents && op.account) OPS['money.tx'](s, { account: op.account, cents: -Math.abs(cents), memo: `Order from ${op.from || 'a shop'}: ${items.join(', ')}`.slice(0, 200) });
        s.orders[id] = { id, items, from: String(op.from ?? '').slice(0, 80), cents: Math.abs(cents), arrives, to, status: 'ordered', at: s.clock.now };
        return id;
    },
    'order.set'(s, op) {
        const id = lookup(s.orders ?? {}, op.order) ?? fail(`Unknown order "${op.order}"`);
        const o = s.orders[id];
        if (op.status !== undefined) {
            if (!['ordered', 'arrived', 'received', 'cancelled'].includes(op.status)) fail('status must be ordered, arrived, received or cancelled');
            if (op.status === 'arrived' && o.status === 'ordered') fail('Deliveries arrive on their own at the delivery time; change "arrives" instead');
            o.status = op.status;
        }
        if (op.arrives !== undefined) {
            if (o.status !== 'ordered') fail('Already arrived');
            o.arrives = normalize(op.arrives) ?? fail('Bad arrives time');
        }
    },
    'text.add'(s, op) {
        const from = party(s, op.from), to = party(s, op.to);
        if (!from || !to) fail('A text needs from and to');
        const body = String(op.text ?? '').trim();
        if (!body) fail('A text needs text');
        const at = op.at ? (normalize(op.at) ?? fail('Bad time')) : s.clock.now;
        const list = (s.texts ??= []);
        if (list.some(x => x.from === from && x.to === to && x.text === body)) fail('That text is already recorded');
        // Unread until the recipient reads it (text.read); the sender has obviously seen it.
        list.push({ id: newId(Object.fromEntries(list.map(x => [x.id, 1])), `${from}-${body.slice(0, 20)}`), from, to, text: body.slice(0, 600), at, read: !!op.read });
        if (list.length > 200) list.splice(0, list.length - 200);
        // A reply someone was waiting on has come.
        for (const w of Object.values(s.awaits ?? {})) if (w.status === 'waiting' && sameParty(s, w.from, from) && sameParty(s, w.who, to)) { w.status = 'answered'; w.answeredAt = at; }
    },
    /** { who, from, about, kind?: person|business, at? } who is waiting to hear back from whom, about what. */
    'await.add'(s, op) {
        const who = party(s, op.who), from = party(s, op.from);
        if (!who || !from) fail('A wait needs who and from');
        if (sameParty(s, who, from)) fail('Nobody waits on themselves');
        const about = String(op.about ?? '').trim().slice(0, 200);
        if (!about) fail('A wait needs what it is about');
        const kind = op.kind ?? (s.places && lookup(s.places, op.from) ? 'business' : 'person');
        if (!AWAIT_KINDS.includes(kind)) fail('kind must be person or business');
        if (Object.values(s.awaits ?? {}).some(w => w.status === 'waiting' && sameParty(s, w.who, who) && sameParty(s, w.from, from))) fail('Already waiting on that reply');
        const since = s.clock.now;
        const id = newId(s.awaits ??= {}, `${partyName(s, from)}-reply`);
        const at = op.at ? (normalize(op.at) ?? fail('Bad time')) : replyTime(since, `${id}|${who}|${from}|${about}|${since}`, kind);
        if (diffMinutes(since, at) < 0) fail('A reply cannot come before now');
        s.awaits[id] = { id, who, from, about, kind, since, at, status: 'waiting' };
    },
    /** { who, from, how: answered|dropped } the wait is over another way (a call, in person, given up). */
    'await.done'(s, op) {
        const who = op.who ? party(s, op.who) : null, from = party(s, op.from);
        const w = Object.values(s.awaits ?? {}).find(x => x.status === 'waiting' && sameParty(s, x.from, from) && (!who || sameParty(s, x.who, who)));
        if (!w) fail(`Nobody is waiting on a reply from ${op.from}`);
        const how = op.how ?? 'answered';
        if (!['answered', 'dropped'].includes(how)) fail('how must be answered or dropped');
        w.status = how;
        w.answeredAt = s.clock.now;
    },
    'text.read'(s, op) {
        const who = party(s, op.who);
        const from = op.from ? party(s, op.from) : null;
        for (const x of arrivedTexts(s)) if (x.to === who && (!from || x.from === from)) x.read = true;
    },
    'habit.set'(s, op, ctx) {
        if (ctx.src === 'model') fail('Habits are set by the campaign or by hand');
        const who = charId(s, op.who);
        const what = String(op.what ?? '').trim();
        if (!what) fail('Missing what');
        const id = op.id ?? newId(s.habits ??= {}, `${s.characters[who].name.split(' ')[0]}-${what}`);
        if (op.remove) { delete (s.habits ?? {})[id]; return; }
        (s.habits ??= {})[id] = {
            id, who, what,
            perWeek: op.perWeek != null ? Math.max(0, Math.min(21, Number(op.perWeek) || 0)) : null,
            when: String(op.when ?? '').slice(0, 80),
            place: op.place ? placeId(s, op.place) : null,
            private: !!op.private,
            // v0.45: the usual days (1 = Monday … 7 = Sunday) and hours, so the AI knows when it is time.
            ...(Array.isArray(op.days) && op.days.length ? { days: [...new Set(op.days.map(Number).filter(d => d >= 1 && d <= 7))].sort() } : {}),
            ...(op.hours && Number.isFinite(Number(op.hours.from)) && Number.isFinite(Number(op.hours.to)) ? { hours: { from: Math.max(0, Math.min(24, Number(op.hours.from))), to: Math.max(0, Math.min(24, Number(op.hours.to))) } } : {}),
        };
    },
    'habit.done'(s, op) {
        const id = lookup(s.habits ?? {}, op.habit) ?? fail(`Unknown habit "${op.habit}"`);
        const log = ((s.habitLog ??= {})[id] ??= []);
        if (log.some(at => Math.abs(diffMinutes(at, s.clock.now)) < 60)) fail('Already counted within the hour');
        log.push(s.clock.now);
        if (log.length > 60) log.splice(0, log.length - 60);
    },
};

export const LIFE_MODEL_OPS = ['order.add', 'order.set', 'text.add', 'text.read', 'await.add', 'await.done', 'habit.done'];

/** Hours set on place.add / place.set are validated here. */
export function checkHours(v) {
    if (v === null || v === '') return null;
    parseHours(v);
    return String(v).slice(0, 80);
}

export { isTime };
