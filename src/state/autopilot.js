// Autopilot (v0.99.73): the fan page runs itself as the story clock moves, part by part.
// Each part is Auto (done on its own after a short wait, the "coming up" list, where the player can
// still take it over), Ask (waits for the player's yes on the phone) or Off. Everything can be
// paused. A daily report counts what it did, and once a day a crew member the player picks may
// mention it in the story. This module holds the settings and the queue (one op) and the plan
// (pure: state in, ops out). The writer that runs it after each reply is src/autopilotwriter.js.
import { addMinutes, diffMinutes, formatClock, formatLong } from '../clock.js';
import { charId, fail, playerId } from './model.js';
import { CALL_KINDS } from './fans.js';

/** The parts, in the order the phone shows them: the modes each allows and its default. */
export const AUTOPILOT_PARTS = {
    replies: { label: 'Answer comments and fan messages', modes: ['auto', 'off'], def: 'auto' },
    requests: { label: 'Custom requests (photos, videos, audio, messages) up to your limit: accept, then send once made', modes: ['auto', 'ask', 'off'], def: 'auto' },
    bigRequests: { label: 'Custom requests over your limit', modes: ['ask', 'off'], def: 'ask' },
    calls: { label: 'Audio and video calls (no clashes with other bookings)', modes: ['auto', 'ask', 'off'], def: 'ask' },
    meetups: { label: 'In-person meetups', modes: ['ask', 'off'], def: 'off' },
    promos: { label: 'Promo posts for each new video', modes: ['auto', 'ask', 'off'], def: 'auto' },
    ads: { label: 'A paid ad on each new video', modes: ['auto', 'ask', 'off'], def: 'ask' },
    deals: { label: 'Sponsorship offers (say yes)', modes: ['auto', 'ask', 'off'], def: 'ask' },
    bills: { label: 'Pay bills when they are due', modes: ['auto', 'off'], def: 'auto' },
};
const MADE = ['video', 'photos', 'audio', 'message'];
const KIND = { video: 'personal video', photos: 'photo set', audio: 'audio clip', message: 'personal message', videoCall: 'video call', audioCall: 'audio call', meet: 'meetup' };
// How long a made custom takes before it is sent, counted from when the request came in.
const MAKE_MINUTES = { message: 180, audio: 360, photos: 720, video: 1440 };
// A new request is answered after an hour, not the moment it arrives.
const ANSWER_AFTER = 60;
/** How long an Auto item waits on the "coming up" list before it goes through. */
export const GRACE = 120;
export const REPLY_EVERY = 180;
export const DEFAULT_MAX_CENTS = 50000;
const TALLY = ['accepted', 'sent', 'earned', 'comments', 'messages', 'promos', 'ads', 'adCents', 'calls', 'meetups', 'deals', 'bills', 'billCents'];

const modeOf = (v, d) => (v === true ? (d.modes.includes('auto') ? 'auto' : d.modes[0]) : v === false ? 'off' : d.modes.includes(v) ? v : d.def);

/** The settings, with defaults filled in. */
export function autopilotOf(s) {
    const a = s.autopilot ?? {};
    return { on: !!a.on, paused: !!a.paused, maxCents: a.maxCents ?? DEFAULT_MAX_CENTS, adId: a.adId ?? null, voice: a.voice ?? null,
        since: a.since ?? null, repliedAt: a.repliedAt ?? null, done: [...(a.done ?? []), ...(a.promoted ?? []).map(p => `promo:${p}`)],
        queue: a.queue ?? [], log: a.log ?? [], days: a.days ?? {}, mentioned: a.mentioned ?? null,
        parts: Object.fromEntries(Object.entries(AUTOPILOT_PARTS).map(([k, d]) => [k, modeOf(a.parts?.[k], d)])) };
}
/** This part's mode while the autopilot runs: auto, ask or off (off when it is off or paused). */
export const modeNow = (s, part) => { const a = autopilotOf(s); return a.on && !a.paused ? a.parts[part] : 'off'; };
export const running = (s, part) => modeNow(s, part) === 'auto';

export const AUTOPILOT_OPS = {
    /**
     * The player's settings: on, paused (true/false); parts: {calls: 'auto'|'ask'|'off', ...};
     * maxCents (the most a custom request may cost for Auto); adId (the paid ad to use, null: the
     * first); voice (who in the story may mention it, null: nobody). The writer and the phone also
     * keep its records: queue (items to add), drop (an item's id, or a list: off the queue, not
     * offered again), log (a line of what was done), tally ({sent: 1, earned: cents, ...} for
     * today's report), replied (fans were just answered), mentioned (the report was offered to the story today).
     */
    'autopilot.set'(s, op) {
        const a = (s.autopilot ??= {});
        if (op.on !== undefined) {
            if (op.on && !a.on) a.since = s.clock.now;
            a.on = !!op.on;
        }
        if (op.paused !== undefined) a.paused = !!op.paused;
        if (op.parts !== undefined) {
            if (!op.parts || typeof op.parts !== 'object') fail('parts must be an object, e.g. {"calls": "ask"}');
            for (const [k, v] of Object.entries(op.parts)) {
                const d = AUTOPILOT_PARTS[k];
                if (!d) fail(`No autopilot part "${k}": ${Object.keys(AUTOPILOT_PARTS).join(', ')}`);
                const m = v === true || v === false ? modeOf(v, d) : v;
                if (!d.modes.includes(m)) fail(`${k} can be ${d.modes.join(', ')}`);
                (a.parts ??= {})[k] = m;
            }
        }
        if (op.maxCents !== undefined) {
            const c = Math.round(Number(op.maxCents));
            if (!(c >= 0)) fail('maxCents must be 0 or more');
            a.maxCents = c;
        }
        if (op.adId !== undefined) a.adId = op.adId ? String(op.adId) : null;
        if (op.voice !== undefined) a.voice = op.voice ? charId(s, op.voice) : null;
        if (op.queue !== undefined) for (const it of [].concat(op.queue)) {
            if (!it?.key || !Array.isArray(it.ops) || !AUTOPILOT_PARTS[it.part]) fail('A queue item needs key, part and ops');
            if (it.choices != null && (!Array.isArray(it.choices) || it.choices.some(c => !c?.label || !Array.isArray(c.ops)))) fail('choices: [{ label, ops, did? }]');
            const q = (a.queue ??= []);
            if (q.some(x => x.id === it.key)) continue;
            q.push({ id: String(it.key), part: it.part, text: String(it.text ?? '').slice(0, 300), ...(it.did ? { did: String(it.did).slice(0, 300) } : {}), ops: it.ops, ask: !!it.ask,
                ...(it.choices ? { choices: it.choices.slice(0, 4).map(c => ({ label: String(c.label).slice(0, 60), did: String(c.did ?? c.label).slice(0, 300), ops: c.ops, ...(c.tally ? { tally: c.tally } : {}) })) } : {}), at: it.ask ? null : addMinutes(s.clock.now, GRACE), added: s.clock.now, ...(it.tally ? { tally: it.tally } : {}) });
            if (q.length > 60) q.splice(0, q.length - 60);
        }
        if (op.drop !== undefined) for (const id of [].concat(op.drop).map(String)) {
            a.queue = (a.queue ?? []).filter(x => x.id !== id);
            (a.done ??= []).push(id);
            if (a.done.length > 300) a.done.splice(0, a.done.length - 300);
        }
        if (op.promoted) ((a.done ??= []).push(`promo:${op.promoted}`));
        if (op.replied) a.repliedAt = s.clock.now;
        if (op.mentioned) a.mentioned = s.clock.now.slice(0, 10);
        if (op.tally) {
            const day = s.clock.now.slice(0, 10), t = ((a.days ??= {})[day] ??= {});
            for (const [k, v] of Object.entries(op.tally)) if (TALLY.includes(k) && Number.isFinite(Number(v))) t[k] = (t[k] ?? 0) + Number(v);
            for (const d of Object.keys(a.days).sort().slice(0, -8)) delete a.days[d];
        }
        if (op.log) { (a.log ??= []).push({ at: s.clock.now, text: String(op.log).slice(0, 400) }); if (a.log.length > 40) a.log.splice(0, a.log.length - 40); }
    },
};

const usd = c => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const fanOutlets = s => Object.values(s.outlets ?? {}).filter(o => o.fans);
const priceOf = r => r.priceCents ?? Math.round((r.minutes ?? 0) * (r.perMinCents ?? 0));
// "Wednesday 10:00 PM" (the booking is days away at most).
const when = t => `${formatLong(t).split(',')[0]} ${formatClock(t)}`;

/** Bookings already made (accepted calls and meetups, and those waiting on the queue): [{ id, from, to }]. */
export function bookings(s, queued = new Set()) {
    const out = [];
    for (const o of fanOutlets(s)) for (const m of o.inbox ?? []) {
        const r = m.req;
        if (r?.callAt && (r.status === 'accepted' || queued.has(`book:${m.id}`))) out.push({ id: m.id, from: r.callAt, to: addMinutes(r.callAt, r.minutes ?? 60) });
    }
    return out;
}
// Half an hour clear on each side of every booking.
export const clash = (list, id, a, b) => list.some(x => x.id !== id && diffMinutes(addMinutes(x.to, 30), a) < 0 && diffMinutes(b, addMinutes(x.from, -30)) < 0);

/**
 * Everything the autopilot could do now, whatever the modes: [{ key, part, text, ops, tally }].
 * The planner picks by mode; the queue's leftovers that are no longer here are dropped.
 */
export function candidates(s) {
    const a = autopilotOf(s), now = s.clock.now, me = s.characters?.[playerId(s)]?.name, out = [];
    const by = me ? { by: me } : {};
    const queued = new Set(a.queue.map(x => x.id));
    const booked = bookings(s, queued);
    for (const o of fanOutlets(s)) {
        const creepy = new Set((o.comments ?? []).filter(c => c.kind === 'creepy').map(c => c.user));
        for (const m of o.inbox ?? []) {
            const r = m.req;
            if (!r || m.blocked || creepy.has(m.user) || !m.at) continue;
            const age = diffMinutes(m.at, now), cents = priceOf(r);
            if (MADE.includes(r.kind)) {
                if (r.status === 'new' && age >= ANSWER_AFTER) out.push({ key: `req:${m.id}`, part: cents <= a.maxCents ? 'requests' : 'bigRequests', text: `Accept ${m.user}'s ${KIND[r.kind]} (${usd(cents)})`, did: `accepted ${m.user}'s ${KIND[r.kind]} (${usd(cents)})`,
                    ops: [{ op: 'request.answer', request: m.id, answer: 'accept', ...by }], tally: { accepted: 1 } });
                else if (r.status === 'accepted' && (age >= MAKE_MINUTES[r.kind] || (r.due && diffMinutes(now, r.due) <= 360)))
                    out.push({ key: `send:${m.id}`, part: 'requests', text: `Send ${m.user}'s ${KIND[r.kind]} (${usd(cents)})`, did: `sent ${m.user}'s ${KIND[r.kind]} (${usd(cents)})`, ops: [{ op: 'request.deliver', request: m.id }], tally: { sent: 1, earned: cents } });
            } else if (r.callAt) {
                const part = CALL_KINDS.includes(r.kind) ? 'calls' : 'meetups';
                const end = addMinutes(r.callAt, r.minutes ?? 60);
                if (r.status === 'new' && age >= ANSWER_AFTER && diffMinutes(now, r.callAt) > 60 && !clash(booked, m.id, r.callAt, end)) {
                    // Counted at once, so two new requests for the same evening are not both booked.
                    if (a.parts[part] !== 'off' && !booked.some(x => x.id === m.id)) booked.push({ id: m.id, from: r.callAt, to: end });
                    out.push({ key: `book:${m.id}`, part, text: `Book ${m.user}'s ${KIND[r.kind]} for ${when(r.callAt)} (${usd(cents)})`, did: `booked ${m.user}'s ${KIND[r.kind]} for ${when(r.callAt)} (${usd(cents)})`, ops: [{ op: 'request.answer', request: m.id, answer: 'accept', ...by }], tally: { [part]: 1 } });
                }
                // v0.99.78: when a booked call's time comes the story is going on, so it is never held
                // off-screen: the player takes it now, moves it to the same time tomorrow, or cancels it.
                else if (part === 'calls' && r.status === 'accepted' && diffMinutes(r.callAt, now) >= 0) {
                    const what = `${KIND[r.kind]} with ${m.user}`, later = addMinutes(r.callAt, 1440);
                    out.push({ key: `due:${m.id}`, part, always: 'ask', text: `The ${r.minutes ?? 60}-minute ${what} (${usd(cents)}) is due now (booked for ${formatClock(r.callAt)})`,
                        choices: [
                            { label: 'Take the call now', did: `took the ${what} (${usd(cents)}), just now`, ops: [{ op: 'request.deliver', request: m.id, minutes: r.minutes }], tally: { earned: cents } },
                            { label: 'Move it to tomorrow, same time', did: `moved the ${what} to ${when(later)}`, ops: [{ op: 'request.move', request: m.id, callAt: later }] },
                            { label: 'Cancel it', did: `cancelled the ${what}`, ops: [{ op: 'request.move', request: m.id, cancel: true }] },
                        ] });
                }
            }
        }
    }
    if (a.since) {
        const sites = Object.values(s.socials ?? {}).filter(x => !x.closed).map(x => x.site);
        for (const p of Object.values(s.projects ?? {})) {
            const o = p.release && s.outlets?.[p.release.outlet];
            if (!o?.registered || diffMinutes(a.since, p.release.at) < 0) continue;
            if (sites.length && o.audience?.promoViews && !(o.promos ?? []).some(w => w.project === p.id && !w.ad))
                out.push({ key: `promo:${p.id}`, part: 'promos', text: `Post about "${p.title}" on ${sites.join(', ')}`, did: `posted about "${p.title}" on ${sites.join(', ')}`, ops: [{ op: 'promo.run', outlet: o.id, project: p.id, sites, by: 'agent' }], tally: { promos: 1 } });
            const ads = (o.marketing?.ads ?? []).filter(x => !x.live);
            const ad = ads.find(x => x.id === a.adId) ?? ads[0];
            if (ad && !(o.promos ?? []).some(w => w.project === p.id && w.ad)) {
                const pays = Object.values(s.accounts ?? {}).find(x => /business/i.test(x.name));
                out.push({ key: `ad:${p.id}`, part: 'ads', text: `Run the ${ad.name} ad on "${p.title}" (${usd(ad.costCents)}${pays ? ` from ${pays.name}` : ''})`, did: `ran the ${ad.name} ad on "${p.title}" (${usd(ad.costCents)})`,
                    ops: [...(o.ads?.on ? [] : [{ op: 'ads.set', outlet: o.id, on: true, ...(pays ? { account: pays.id } : {}) }]), { op: 'ad.run', outlet: o.id, ad: ad.id, project: p.id }], tally: { ads: 1, adCents: ad.costCents } });
            }
        }
    }
    for (const d of Object.values(s.sponsorDeals ?? {})) {
        const sp = s.sponsors?.[d.sponsor];
        if (d.status !== 'offered' || !sp || sp.burned) continue;
        const pay = d.pay?.kind === 'credit' ? `${usd(d.pay.cents)} store credit` : usd(d.pay?.cents ?? 0);
        out.push({ key: `deal:${d.id}`, part: 'deals', text: `Say yes to ${sp.name}'s sponsorship (${pay}${d.deliver?.text ? `: ${d.deliver.text}` : ''})`, did: `said yes to ${sp.name}'s sponsorship (${pay})`, ops: [{ op: 'sponsor.accept', deal: d.id }], tally: { deals: 1 }, credit: d.pay?.kind === 'credit' });
    }
    return out;
}

/**
 * The plan now: { go: [items to do now], add: [new queue items], drop: [stale queue ids] }.
 * An Auto item joins the queue and goes after GRACE minutes; an Ask item waits for the player; a
 * store-credit deal is always asked (it means a shopping trip in the story).
 */
export function autopilotPlan(s) {
    const a = autopilotOf(s), now = s.clock.now, go = [], add = [];
    if (!a.on || a.paused) return { go, add, drop: [] };
    const all = candidates(s), keys = new Set(all.map(c => c.key)), done = new Set(a.done), queued = new Map(a.queue.map(x => [x.id, x]));
    const drop = a.queue.filter(x => !keys.has(x.id)).map(x => x.id);
    for (const c of all) {
        if (done.has(c.key)) continue;
        let mode = a.parts[c.part];
        if (mode === 'auto' && (c.credit || c.always === 'ask')) mode = 'ask';
        const q = queued.get(c.key);
        if (q) { if (!q.ask && mode === 'auto' && diffMinutes(q.at, now) >= 0) go.push(q); continue; }
        if (mode === 'off') continue;
        if (mode === 'auto' && c.now) { go.push({ id: c.key, part: c.part, text: c.text, did: c.did, ops: c.ops, tally: c.tally }); continue; }
        add.push({ key: c.key, part: c.part, text: c.text, did: c.did, ops: c.ops ?? c.choices[0].ops, tally: c.tally, ask: mode === 'ask', ...(c.choices ? { choices: c.choices } : {}) });
    }
    return { go, add, drop };
}

/** The ops that carry out a queue item: its own, then its record (off the queue, logged, counted). */
export const goOps = (item, choice = null) => {
    const c = item.choices?.[choice ?? 0];
    if (c) return [...c.ops, { op: 'autopilot.set', drop: item.id, log: c.did, ...(c.tally ? { tally: c.tally } : {}) }];
    return [...item.ops, { op: 'autopilot.set', drop: item.id, log: item.did ?? item.text.replace(/^./, cc => cc.toLowerCase()), ...(item.tally ? { tally: item.tally } : {}) }];
};

/**
 * v0.99.78: for the story, calls and meetups booked to start within the next hour (or due now and not
 * yet answered on the phone), so someone can notice the time. Whether it happens is the player's call.
 */
export function bookedSoon(s) {
    const now = s.clock.now, out = [];
    for (const o of fanOutlets(s)) for (const m of o.inbox ?? []) {
        const r = m.req;
        if (!r?.callAt || r.status !== 'accepted') continue;
        const mins = diffMinutes(now, r.callAt);
        if (mins > 60 || mins < -120) continue;
        const what = `${r.minutes ?? 60}-minute ${KIND[r.kind]} with ${m.user}`;
        out.push(mins > 0 ? `- In ${mins} minutes (${formatClock(r.callAt)}): the ${what} on the fan page is booked. Someone may notice the time; it happens only if the player takes it.`
            : `- The ${what} was booked for ${formatClock(r.callAt)} and is waiting: it happens only if the player takes it; until then nobody is on it.`);
    }
    return out;
}

/** Is it time to answer fans again? */
// v0.99.88: every hour of story time instead of three while 20 or more are waiting.
export const repliesDue = (s, backlog = 0) => running(s, 'replies') && (!autopilotOf(s).repliedAt || diffMinutes(autopilotOf(s).repliedAt, s.clock.now) >= (backlog >= 20 ? 60 : REPLY_EVERY));

/** One day's report in words, or '' when nothing was done. */
export function reportText(t = {}) {
    const n = (k, one, many = `${one}s`) => (t[k] ? `${t[k]} ${t[k] === 1 ? one : many}` : '');
    return [
        t.accepted ? `accepted ${n('accepted', 'custom request')}` : '',
        t.sent ? `sent ${n('sent', 'custom')}` : '',
        t.earned ? `${usd(t.earned)} earned from customs and calls` : '',
        t.comments || t.messages ? `answered ${[n('comments', 'comment'), n('messages', 'fan message')].filter(Boolean).join(' and ')}` : '',
        t.calls ? `booked ${n('calls', 'call')}` : '', t.meetups ? `booked ${n('meetups', 'meetup')}` : '',
        t.promos ? `promoted ${n('promos', 'video')}` : '', t.ads ? `ran ${n('ads', 'paid ad')} (${usd(t.adCents ?? 0)})` : '',
        t.deals ? `said yes to ${n('deals', 'sponsorship')}` : '', t.bills ? `paid ${n('bills', 'bill')} (${usd(t.billCents ?? 0)})` : '',
    ].filter(Boolean).join(', ');
}

/** For the story: what was done in the background lately, so nobody does it again or wonders about it. */
export function autopilotLines(s) {
    const a = autopilotOf(s);
    if (!a.on) return [];
    const now = s.clock.now;
    return a.log.filter(x => diffMinutes(x.at, now) <= 12 * 60 && diffMinutes(x.at, now) >= 0).map(x => `- ${String(x.at).slice(11, 16)}: ${x.text}`);
}

/**
 * Once a story day (from 10 AM), the crew member the player picked may bring up what the autopilot did
 * (today's report, or yesterday's in the morning). Returns the line for the story, or ''.
 */
export function crewNote(s) {
    const a = autopilotOf(s), c = a.voice && s.characters?.[a.voice];
    const now = s.clock.now, day = now.slice(0, 10);
    if (!a.on || !c || a.mentioned === day || Number(now.slice(11, 13)) < 10) return '';
    const yday = addMinutes(`${day}T12:00`, -1440).slice(0, 10);
    const today = reportText(a.days[day]), before = reportText(a.days[yday]);
    const text = today || (Number(now.slice(11, 13)) < 13 ? before : '');
    if (!text) return '';
    return `${c.name} has been keeping up with the fan page in the background. If it fits this moment, ${c.name.split(' ')[0]} can mention it in a line or two (${today ? 'today' : 'yesterday'}: ${text}); skip it during sex, a serious talk or anything it would interrupt. Once only.`;
}
