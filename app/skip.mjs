// Skip ahead (v0.99.30): a testing gesture that moves the story clock and does the minimum on the
// fan page along the way: new requests accepted, made things sent, booked calls and meetups held
// briefly at their time, what comes due paid. Pure planning here (state in, ops out); the loop that
// commits them is in play.mjs.
import { addMinutes, diffMinutes, formatLong } from '../src/clock.js';
import { BOOKED_KINDS, REQUEST_KINDS } from '../src/state/fans.js';
import { owedNow, spendable } from '../src/dashboard.js';
import { playerId } from '../src/state/model.js';

const fanOutlets = s => Object.values(s.outlets ?? {}).filter(o => o.fans);
const creeps = o => new Set((o.comments ?? []).filter(c => c.kind === 'creepy').map(c => c.user));
const playerName = s => s.characters?.[playerId(s)]?.name;
export const MAX_SKIP_MINUTES = 14 * 24 * 60;

/** New requests to accept: everything except from fans who wrote something creepy (those stay for the player). */
export function acceptPlan(s) {
    const out = [];
    for (const o of fanOutlets(s)) {
        const bad = creeps(o);
        for (const m of o.inbox ?? []) {
            if (m.req?.status !== 'new' || m.blocked) continue;
            if (bad.has(m.user)) { out.push({ skip: true, m }); continue; }
            out.push({ op: { op: 'request.answer', request: m.id, answer: 'accept', by: playerName(s) }, m });
        }
    }
    return out;
}

/** Accepted requests to deliver now: made things at once; a call or meetup once its time has come. */
export function deliverPlan(s) {
    const now = s.clock.now, out = [];
    for (const o of fanOutlets(s)) for (const m of o.inbox ?? []) {
        const r = m.req;
        if (r?.status !== 'accepted') continue;
        if (BOOKED_KINDS.includes(r.kind)) {
            if (r.callAt && diffMinutes(r.callAt, now) < 0) continue;
            out.push({ op: { op: 'request.deliver', request: m.id, minutes: r.minutes }, m });
        } else out.push({ op: { op: 'request.deliver', request: m.id }, m });
    }
    return out;
}

/** What is owed by `until`: the minimum (or all), from the account with the most money that covers it. */
export function payPlan(s, until) {
    const out = [];
    const left = Object.fromEntries(Object.values(s.accounts ?? {}).filter(a => spendable(s, a)).map(a => [a.id, a.cents]));
    for (const d of Object.values(s.debts ?? {})) {
        const owe = owedNow(d);
        if (!(owe > 0) || !d.due || diffMinutes(until, d.due) > 0) continue;
        const from = Object.entries(left).sort((a, b) => b[1] - a[1]).find(([, c]) => c >= owe);
        if (!from) { out.push({ short: true, d, owe }); continue; }
        left[from[0]] -= owe;
        out.push({ ops: [
            { op: 'money.tx', account: from[0], cents: -owe, memo: `Paid ${String(d.name).toLowerCase()}` },
            { op: 'debt.set', debt: d.id, cents: d.cents - owe },
        ], d, owe, from: s.accounts[from[0]].name });
    }
    return out;
}

/** Where the clock stops next: the end, a day on, or the next booked call or meetup. */
export function nextStop(s, end) {
    const now = s.clock.now;
    let stop = addMinutes(now, 24 * 60);
    if (diffMinutes(end, stop) > 0) stop = end;
    for (const o of fanOutlets(s)) for (const m of o.inbox ?? []) {
        const r = m.req;
        if (r?.status === 'accepted' && BOOKED_KINDS.includes(r.kind) && r.callAt && diffMinutes(now, r.callAt) > 0 && diffMinutes(r.callAt, stop) > 0) stop = String(r.callAt).slice(0, 16);
    }
    return stop;
}

/**
 * The line for the player's message, so the story knows what was done and makes nothing more of it.
 * Written without a length of time or activity words, so it is not read as another skip.
 */
export function skipLine(t) {
    const usd = c => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const n = (x, w) => `${x} ${w}${x === 1 ? '' : 's'}`;
    const bits = [];
    const made = t.delivered.filter(x => !BOOKED_KINDS.includes(x.kind));
    const calls = t.delivered.filter(x => x.kind !== 'meet' && BOOKED_KINDS.includes(x.kind));
    const meets = t.delivered.filter(x => x.kind === 'meet');
    if (t.accepted.length) bits.push(`${n(t.accepted.length, 'fan request')} accepted`);
    // Up to four by name; more as counts by kind, so the line stays readable.
    const list = (xs, word) => (xs.length <= 4 ? xs.map(x => `${REQUEST_KINDS[x.kind]} ${word} ${x.user}`).join(', ')
        : Object.entries(xs.reduce((a, x) => ({ ...a, [x.kind]: (a[x.kind] ?? 0) + 1 }), {})).map(([k, c]) => n(c, REQUEST_KINDS[k])).join(', '));
    if (made.length) bits.push(`${list(made, 'for')} sent (${usd(made.reduce((a, x) => a + x.cents, 0))})`);
    if (calls.length) bits.push(`${list(calls, 'with')} done (${usd(calls.reduce((a, x) => a + x.cents, 0))})`);
    if (meets.length) bits.push(`${meets.map(x => `a paid meetup with ${x.user}`).join(', ')} (${usd(meets.reduce((a, x) => a + x.cents, 0))}): each stayed a simple paid meetup, the fan went home after, and nothing else came of it`);
    if (t.replied) bits.push(`${n(t.replied, 'comment')} answered`);
    if (t.paid.length) bits.push(`paid ${t.paid.map(p => `${p.name} (${usd(p.owe)})`).join(', ')}`);
    const fans = bits.length ? ` On the fan page meanwhile: ${bits.join('; ')}.` : ' Nothing on the fan page needed us.';
    return `*Time skipped from ${formatLong(t.from)} to ${formatLong(t.to)}.${fans}*`;
}
