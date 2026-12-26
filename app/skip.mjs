// Skip ahead (v0.99.30): a testing gesture that moves the story clock and does the minimum on the
// fan page along the way: new requests accepted, made things sent, booked calls and meetups held
// briefly at their time, what comes due paid. Pure planning here (state in, ops out); the loop that
// commits them is in play.mjs.
import { addMinutes, diffMinutes, formatLong } from '../src/clock.js';
import { BOOKED_KINDS, REQUEST_KINDS } from '../src/state/fans.js';
import { owedNow, spendable } from '../src/dashboard.js';
import { playerId } from '../src/state/model.js';
import { autopilotOf, bookings, clash } from '../src/state/autopilot.js';
import { bankOf, slots, uncovered } from '../src/state/postplan.js';

const fanOutlets = s => Object.values(s.outlets ?? {}).filter(o => o.fans);
const creeps = o => new Set((o.comments ?? []).filter(c => c.kind === 'creepy').map(c => c.user));
const playerName = s => s.characters?.[playerId(s)]?.name;
const OPEN_DEAL = ['offered', 'accepted'];
// v0.99.57: a month (was 14 days), so a long skip is one go.
export const MAX_SKIP_MINUTES = 31 * 24 * 60;

/** New requests to accept: everything except from fans who wrote something creepy (those stay for the player). */
export function acceptPlan(s) {
    const out = [];
    // v0.99.88: calls and meetups that would clash with another booking are left (it once booked two calls
    // at 8 PM and a meetup and a call at 9), and meetups follow the autopilot's setting when it is on.
    const ap = autopilotOf(s), noMeets = ap.on && ap.parts.meetups === 'off';
    const booked = bookings(s);
    for (const o of fanOutlets(s)) {
        const bad = creeps(o);
        for (const m of o.inbox ?? []) {
            if (m.req?.status !== 'new' || m.blocked) continue;
            if (bad.has(m.user)) { out.push({ skip: true, m }); continue; }
            const r = m.req;
            if (r.callAt) {
                if (r.kind === 'meet' && noMeets) { out.push({ held: 'meetups are off', m }); continue; }
                const end = addMinutes(r.callAt, r.minutes ?? 60);
                if (clash(booked, m.id, r.callAt, end)) { out.push({ held: 'clash', m }); continue; }
                booked.push({ id: m.id, from: r.callAt, to: end });
            }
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
        // v0.99.45: an account with an income split holds the bill money: it pays first when it can.
        const from = Object.entries(left).sort((a, b) => (s.splits?.[b[0]] ? 1 : 0) - (s.splits?.[a[0]] ? 1 : 0) || b[1] - a[1]).find(([, c]) => c >= owe);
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
export function nextStop(s, end, { videos = false, deals = false } = {}) {
    const now = s.clock.now;
    let stop = addMinutes(now, 24 * 60);
    if (diffMinutes(end, stop) > 0) stop = end;
    for (const o of fanOutlets(s)) for (const m of o.inbox ?? []) {
        const r = m.req;
        if (r?.status === 'accepted' && BOOKED_KINDS.includes(r.kind) && r.callAt && diffMinutes(now, r.callAt) > 0 && diffMinutes(r.callAt, stop) > 0) stop = String(r.callAt).slice(0, 16);
    }
    // v0.99.44: and at each scheduled posting time, so a video goes up when it is due.
    if (videos) for (const p of Object.values(s.postPlans ?? {})) for (const t of slots(p, now, stop)) if (diffMinutes(t, stop) > 0) stop = t.slice(0, 16);
    // v0.99.57: when a sponsor's offer arrives, and when a sponsored post is ready to make.
    if (deals) for (const d of Object.values(s.sponsorDeals ?? {})) {
        if (d.pay?.kind === 'credit') continue;
        const at = d.status === 'scheduled' ? d.at : d.status === 'accepted' ? [addMinutes(d.accepted, 2 * 1440), addMinutes(d.due, -1440)].sort()[0] : null;
        if (at && diffMinutes(now, at) > 0 && diffMinutes(at, stop) > 0) stop = String(at).slice(0, 16);
    }
    return stop;
}

/** v0.99.44: scheduled videos to make now: postings in (from, now] still to do, per plan. */
export function videoPlan(s, from) {
    const now = s.clock.now, out = [];
    for (const p of Object.values(s.postPlans ?? {})) {
        if (!s.outlets?.[p.outlet]) continue;
        // One per posting day at most: a day missed before the skip is not made up twice over.
        const postedOn = d => Object.values(s.projects ?? {}).some(x => x.release?.outlet === p.outlet && x.release.at.slice(0, 10) === d);
        for (const t of slots(p, from, now)) if (uncovered(s, p, t) && !postedOn(t.slice(0, 10))) out.push({ plan: p, slot: t });
    }
    return out;
}

/**
 * v0.99.57: sponsorships along a skip: offers waiting for an answer are accepted (not from a sponsor
 * they let down), and an accepted deal is filmed and posted two days after the yes, or the day before
 * it is due if that comes first. Store-credit deals (a shopping spree, then a shoot with what was
 * bought) are the story's to play: they are left for the player. Returns { accept: [deal ids],
 * make: [{ deal, plan, idea, slot }], left: [sponsor names] }.
 */
/**
 * v0.99.85: a title no project has yet. A second deal from the same sponsor used to get the first one's
 * title ("Halo Studio Lights video"), the channel refused it as a duplicate, and the deal lapsed.
 */
export function freeTitle(s, base, at) {
    const taken = new Set(Object.values(s.projects ?? {}).map(p => String(p.title).toLowerCase()));
    if (!taken.has(base.toLowerCase())) return base;
    const day = new Date(`${String(at).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    for (let k = 1; k < 100; k++) { const t = k === 1 ? `${base} (${day})` : `${base} (${day}, ${k})`; if (!taken.has(t.toLowerCase())) return t; }
    return `${base} ${Date.now()}`;
}

export function dealPlan(s) {
    const now = s.clock.now, accept = [], make = [], left = [];
    for (const d of Object.values(s.sponsorDeals ?? {})) {
        const sp = s.sponsors?.[d.sponsor];
        if (!sp || !s.outlets?.[d.outlet]) continue;
        if (d.pay?.kind === 'credit') { if (OPEN_DEAL.includes(d.status)) left.push(sp.name); continue; }
        if (d.status === 'offered' && !sp.burned) accept.push(d.id);
        if (d.status !== 'accepted') continue;
        const ready = diffMinutes(d.accepted, now) >= 2 * 1440 || diffMinutes(now, d.due) <= 1440;
        if (!ready) continue;
        const sched = s.postPlans?.[d.outlet];
        const cast = sched?.cast?.length ? sched.cast : [d.to].filter(Boolean);
        const kind = d.deliver?.kind === 'photos' ? 'photo set' : 'video';
        make.push({ deal: d.id, plan: { outlet: d.outlet, cast, access: sched?.access ?? null },
            idea: { title: freeTitle(s, `${sp.name} ${kind}`, now), idea: `Sponsored by ${sp.name}: ${d.deliver?.text ?? 'their products'}.`, minutes: kind === 'video' ? 12 : 1 }, slot: now });
    }
    return { accept, make, left };
}

/** How many scheduled videos fall in (from, to], per plan id, ignoring what is already up. */
export function videoCount(s, from, to) {
    // v0.99.82: banked videos cover posting times first.
    return Object.fromEntries(Object.values(s.postPlans ?? {}).map(p => [p.outlet, Math.max(0, slots(p, from, to).length - bankOf(s, p.outlet).length)]));
}

/**
 * The line for the player's message, so the story knows what was done and makes nothing more of it.
 * Written without a length of time or activity words, so it is not read as another skip.
 */
/** v0.99.67: what Skip ahead can do to market new videos: their promotion accounts and the paid ads (with the account that pays). */
export function marketingPlan(s) {
    const o = Object.values(s.outlets ?? {}).find(x => x.registered && x.marketing?.ads?.length) ?? Object.values(s.outlets ?? {}).find(x => x.registered);
    const sites = Object.values(s.socials ?? {}).filter(a => !a.closed).map(a => a.site);
    const ads = (o?.marketing?.ads ?? []).filter(a => !a.live).map(a => ({ id: a.id, name: a.name, cents: a.costCents, note: a.note ?? '' }));
    const pays = Object.values(s.accounts ?? {}).find(a => /business/i.test(a.name)) ?? null;
    return { outlet: o?.id ?? null, sites, ads, pays: pays ? { id: pays.id, name: pays.name } : null };
}

/** Followers across their promotion accounts (for the before-and-after in the summary). */
export const socialFollowers = s => Math.floor(Object.values(s.socials ?? {}).filter(a => !a.closed).reduce((t, a) => t + (a.followers ?? 0), 0));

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
    if (t.messaged) bits.push(`${n(t.messaged, 'private message')} answered`);
    // v0.99.57: sponsorships taken on and delivered.
    if (t.dealsTaken?.length) bits.push(`said yes to ${t.dealsTaken.join(', ')}`);
    if (t.dealsLeft?.length) bits.push(`the store-credit deal${t.dealsLeft.length === 1 ? '' : 's'} from ${[...new Set(t.dealsLeft)].join(', ')} still waiting for us`);
    if (t.dealsDone?.length) bits.push(`posted the sponsored ${t.dealsDone.map(x => `${x.kind} for ${x.name}${x.cents ? ` (${usd(x.cents)})` : ''}`).join(', ')}`);
    // v0.99.67: promotion posts and paid ads for the new videos.
    if (t.promoPosts) bits.push(`promoted the new videos with ${n(t.promoPosts, 'post')} on our accounts${t.promoSites?.length ? ` (${t.promoSites.join(', ')})` : ''}${t.followersTo != null ? `, which went from ${t.followersFrom.toLocaleString('en-US')} to ${t.followersTo.toLocaleString('en-US')} followers in all` : ''}`);
    if (t.ads?.length) bits.push(`ran ${n(t.ads.length, 'paid ad')} (${[...new Set(t.ads)].join(', ')}) for ${usd(t.adSpent)}${t.adFrom ? ` from ${t.adFrom}` : ''}`);
    if (t.paid.length) bits.push(`paid ${t.paid.map(p => `${p.name} (${usd(p.owe)})`).join(', ')}`);
    // v0.99.44: the scheduled videos, filmed and posted on their days.
    for (const [where, vs] of Object.entries((t.videos ?? []).reduce((a, v) => ({ ...a, [v.outlet]: [...(a[v.outlet] ?? []), v] }), {})))
        bits.push(`${n(vs.length, 'new video')} filmed and posted on ${where} with ${vs[0].cast} on the posting schedule: ${vs.map(v => `"${v.title}" (${v.day})`).join(', ')}`);
    // v0.99.82: filmed ahead and banked; and banked ones that went up on their days.
    if (t.banked?.length) bits.push(`also filmed ${n(t.banked.length, 'extra video')} with ${t.bankCast} for the bank on ${t.bankOutlet}, finished and not posted yet: they go up on the posting schedule from now on (${t.bankLeft} banked)`);
    if (t.bankPosted) bits.push(`${n(t.bankPosted, 'banked video')} went up on schedule`);
    const fans = bits.length ? ` On the fan page meanwhile: ${bits.join('; ')}.` : ' Nothing on the fan page needed us.';
    // v0.99.71: after a long skip the story carried the old scene on (the same shopping trip a month later,
    // "yesterday" still meaning the day before the skip). Say plainly that it is over.
    const long = diffMinutes(t.from, t.to) >= 12 * 60;
    const over = long ? ` Whatever we were doing on ${formatLong(t.from).replace(/,? \d{1,2}(:\d\d)? ?[AP]M$/, '')} is long over: that moment is ${Math.round(diffMinutes(t.from, t.to) / 1440) >= 2 ? `${Math.round(diffMinutes(t.from, t.to) / 1440)} days` : 'a day'} in the past, and "yesterday", "this morning" and "today" mean the days around now.` : '';
    return `*Time skipped from ${formatLong(t.from)} to ${formatLong(t.to)}.${fans}${over}*`;
}
