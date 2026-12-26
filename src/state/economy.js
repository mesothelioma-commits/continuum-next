// Economy: what things cost at venues and around town, and work that pays.
//
// - Venues carry the prices the story has established there (venue.offer) and a price level.
// - Typical prices around town (price.set): rent, a coffee, a ferry fare.
// - Jobs (job.add) can be taken (job.take); a worked shift (job.shift) earns pay into the
//   worker's account, at once or on the weekly payday (Friday 17:00).
// Everything here except who works where is about the world, so it is shared through the
// world history like other public changes.

import { fail, lookup, newId, charId } from './model.js';
import { kitSpec } from './kit.js';
import { toMs, fromMs, addMinutes } from '../clock.js';

const LEVELS = ['$', '$$', '$$$', '$$$$'];
const PER = ['each', 'hour', 'day', 'week', 'month', 'night', 'person'];

function str(v, name, max, optional = true) {
    if (v == null || v === '') { if (optional) return null; fail(`${name} is required`); }
    if (typeof v !== 'string') fail(`${name} must be text`);
    return v.trim().slice(0, max);
}
function money(v, name) {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 0 || n > 1e9) fail(`${name} must be a whole number of cents`);
    return n;
}
const placeRef = (s, ref) => lookup(s.places ?? {}, ref) ?? fail(`Unknown place "${ref}"`);
export const dollars = c => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;

export function jobOf(s, ref) {
    const id = lookup(s.jobs ?? {}, ref);
    if (!id) fail(`Unknown job "${ref}"`);
    return s.jobs[id];
}

/** Where a worker's pay goes: the named account, else their checking, else any account of theirs. */
function payAccount(s, who, ref) {
    if (ref) return lookup(s.accounts, ref) ?? fail(`Unknown account "${ref}"`);
    const own = Object.values(s.accounts).filter(a => a.owner === who);
    return (own.find(a => /checking/i.test(a.name)) ?? own[0])?.id ?? null;
}

function pay(s, who, cents, memo, account) {
    const id = account ?? payAccount(s, who);
    if (!id) return false;
    s.accounts[id].cents += cents;
    s.ledger.push({ at: s.clock.now, account: id, cents, memo });
    if (s.ledger.length > 300) s.ledger.splice(0, s.ledger.length - 300);
    return true;
}

export const ECONOMY_OPS = {
    /** A price the story establishes at a venue ("a pint is $8 here"). cents null removes it. */
    'venue.offer'(s, op, ctx) {
        const p = s.places[placeRef(s, op.place)];
        const item = str(op.item, 'item', 80, false);
        // v0.99.47: a piece of creator gear on the list ({ role, grade }) is set by the world, not the story.
        if (op.kit && ctx?.src === 'model') fail('A gear grade is set by the world, not the story');
        const kit = op.kit ? kitSpec(op.kit) : null;
        p.offers ??= {};
        const key = item.toLowerCase();
        if (op.cents == null || op.remove) { delete p.offers[key]; return; }
        p.offers[key] = { item, cents: money(op.cents, 'cents'), ...(op.note ? { note: str(op.note, 'note', 120) } : {}), ...(kit ? { kit } : {}) };
    },
    'venue.set'(s, op) {
        const p = s.places[placeRef(s, op.place)];
        if (op.priceLevel !== undefined) {
            if (op.priceLevel && !LEVELS.includes(op.priceLevel)) fail('priceLevel is one of $, $$, $$$, $$$$');
            if (op.priceLevel) p.priceLevel = op.priceLevel; else delete p.priceLevel;
        }
    },
    /** A typical price around town: rent, a coffee, a ferry fare. */
    'price.set'(s, op) {
        const item = str(op.item, 'item', 100, false);
        s.prices ??= {};
        const key = item.toLowerCase();
        if (op.cents == null || op.remove) { delete s.prices[key]; return; }
        const per = op.per ?? 'each';
        if (!PER.includes(per)) fail(`per is one of ${PER.join(', ')}`);
        s.prices[key] = { item, cents: money(op.cents, 'cents'), per, ...(op.note ? { note: str(op.note, 'note', 160) } : {}), ...(op.where ? { where: placeRef(s, op.where) } : {}) };
    },
    /** A job going in the world (a posting, an offer, an agency's standing work). */
    'job.add'(s, op) {
        const title = str(op.title, 'title', 100, false);
        s.jobs ??= {};
        const place = op.place ? placeRef(s, op.place) : null;
        if (Object.values(s.jobs).some(j => j.title.toLowerCase() === title.toLowerCase() && j.place === place)) fail('That job already exists');
        const id = op.id && !s.jobs[op.id] ? String(op.id) : newId(s.jobs, title);
        s.jobs[id] = {
            id, title, place,
            payCents: money(op.payCents ?? 0, 'payCents'),
            shiftHours: op.shiftHours != null ? Math.max(0.5, Math.min(24, Number(op.shiftHours) || 8)) : null,
            schedule: str(op.schedule, 'schedule', 120) ?? '',
            about: str(op.about, 'about', 300) ?? '',
            payday: op.payday === 'weekly' ? 'weekly' : 'shift',
            open: op.open !== false,
            at: s.clock.now,
        };
        return id;
    },
    'job.set'(s, op) {
        const j = jobOf(s, op.job);
        if (op.title !== undefined) j.title = str(op.title, 'title', 100, false);
        if (op.payCents !== undefined) j.payCents = money(op.payCents, 'payCents');
        if (op.shiftHours !== undefined) j.shiftHours = op.shiftHours == null ? null : Math.max(0.5, Math.min(24, Number(op.shiftHours) || 8));
        for (const k of ['schedule', 'about']) if (op[k] !== undefined) j[k] = str(op[k], k, k === 'about' ? 300 : 120) ?? '';
        if (op.payday !== undefined) j.payday = op.payday === 'weekly' ? 'weekly' : 'shift';
        if (op.open !== undefined) j.open = !!op.open;
    },
    /** Someone is hired. */
    'job.take'(s, op) {
        const j = jobOf(s, op.job);
        const who = charId(s, op.who);
        s.employment ??= {};
        const list = (s.employment[who] ??= []);
        if (list.some(e => e.job === j.id)) fail(`${s.characters[who].name} already works as ${j.title}`);
        list.push({ job: j.id, since: s.clock.now, account: op.account ? payAccount(s, who, op.account) : null, owed: 0, shifts: 0 });
    },
    'job.leave'(s, op) {
        const j = jobOf(s, op.job);
        const who = charId(s, op.who);
        const list = s.employment?.[who] ?? [];
        const e = list.find(x => x.job === j.id) ?? fail(`${s.characters[who].name} does not work as ${j.title}`);
        // v0.99.92 (audit STATE-002): final pay with nowhere to go is kept, and paid once they have an account.
        if (e.owed && !pay(s, who, e.owed, `Final pay: ${j.title}`, e.account)) (s.wagesOwed ??= []).push({ who, job: j.id, title: j.title, cents: e.owed, since: s.clock.now });
        s.employment[who] = list.filter(x => x !== e);
    },
    /** A shift actually worked. Pay goes in now, or on Friday's payday for weekly jobs. */
    'job.shift'(s, op) {
        const j = jobOf(s, op.job);
        const who = charId(s, op.who);
        const e = (s.employment?.[who] ?? []).find(x => x.job === j.id) ?? fail(`${s.characters[who].name} does not work as ${j.title}; job.take first`);
        const hours = op.hours != null ? Math.max(0.25, Math.min(24, Number(op.hours) || 0)) : (j.shiftHours ?? 8);
        const cents = Math.round(hours * j.payCents);
        e.shifts += 1;
        e.last = s.clock.now;
        if (!cents) return;
        if (j.payday === 'weekly') e.owed += cents;
        else if (!pay(s, who, cents, `${j.title}: ${hours} h`, e.account)) e.owed += cents;
    },
};
export const ECONOMY_MODEL_OPS = ['venue.offer', 'venue.set', 'price.set', 'job.add', 'job.set', 'job.take', 'job.leave', 'job.shift'];

/** Weekly payday: Friday 17:00 pays what each weekly job owes. Runs as the clock advances. */
export function settlePayroll(s, from, to) {
    if (s.wagesOwed?.length) s.wagesOwed = s.wagesOwed.filter(w => !(s.characters?.[w.who] && pay(s, w.who, w.cents, `Final pay: ${w.title}`)));
    const owing = Object.entries(s.employment ?? {}).flatMap(([who, list]) => list.filter(e => e.owed > 0 && s.jobs?.[e.job]?.payday === 'weekly').map(e => [who, e]));
    if (!owing.length) return;
    const a = toMs(from), b = toMs(to);
    const d = new Date(a);
    // The first Friday 17:00 after `from`.
    const fri = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + ((5 - d.getUTCDay() + 7) % 7), 17);
    for (let t = fri <= a ? fri + 7 * 864e5 : fri; t <= b; t += 7 * 864e5) {
        for (const [who, e] of owing) {
            if (!e.owed) continue;
            const was = s.clock.now;
            s.clock.now = fromMs(t);
            if (pay(s, who, e.owed, `Payday: ${s.jobs[e.job].title}`, e.account)) e.owed = 0;
            s.clock.now = was;
        }
    }
}

const JOB_TALK = /\b(job|jobs|work|working|hiring|hire|apply|application|shift|shifts|wage|wages|pay|paid|money|rent|broke|income|gig|gigs|interview)\b/;

/** Prompt lines: who works where, jobs going (when work comes up), prices mentioned. */
export function economyLines(s, recentText = '') {
    const recent = String(recentText).toLowerCase();
    const work = [];
    for (const [who, list] of Object.entries(s.employment ?? {})) {
        const c = s.characters[who];
        if (!c) continue;
        for (const e of list) {
            const j = s.jobs?.[e.job];
            if (!j) continue;
            work.push(`- ${c.name}: ${j.title}${j.place ? ` at ${s.places[j.place]?.name}` : ''}, ${dollars(j.payCents)}/h${j.schedule ? `, ${j.schedule}` : ''}; ${e.shifts} shift${e.shifts === 1 ? '' : 's'} so far${e.owed ? `, ${dollars(e.owed)} due on Friday's payday` : ''}`);
        }
    }
    const taken = new Set(Object.values(s.employment ?? {}).flat().map(e => e.job));
    const going = JOB_TALK.test(recent)
        ? Object.values(s.jobs ?? {}).filter(j => j.open && !taken.has(j.id)).slice(0, 6).map(j => `- ${j.title}${j.place ? ` at ${s.places[j.place]?.name}` : ''}: ${dollars(j.payCents)}/h${j.shiftHours ? `, ${j.shiftHours} h shifts` : ''}${j.schedule ? `, ${j.schedule}` : ''}${j.about ? `. ${j.about}` : ''}`)
        : [];
    const prices = Object.values(s.prices ?? {}).filter(p => p.item.toLowerCase().split(/[^a-z]+/).some(w => w.length > 3 && recent.includes(w)))
        .slice(0, 6).map(p => `- ${p.item}: ${dollars(p.cents)}${p.per !== 'each' ? `/${p.per}` : ''}${p.where ? ` (${s.places[p.where]?.name})` : ''}${p.note ? `. ${p.note}` : ''}`);
    return { work, going, prices };
}

/** Prices known at a venue, for its line in the prompt: the first `max` (v0.99.46: all of them, with notes, where the player is). */
export const HERE_OFFERS = 80;
export function offerText(p, max = 8) {
    const o = Object.values(p.offers ?? {});
    const full = max > 8;
    const parts = [p.priceLevel ? `price level ${p.priceLevel}` : '', o.length ? o.slice(0, max).map(x => `${x.item} ${dollars(x.cents)}${full && x.note ? ` (${x.note})` : ''}`).join(', ') : ''].filter(Boolean);
    return parts.join('; ');
}
