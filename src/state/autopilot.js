// Autopilot (v0.99.73): the fan page runs itself as the story clock moves, part by part, with the
// player able to switch any part off, or pause everything, at any time. This module holds the
// settings (one op) and the plan of what to do now (pure: state in, ops out). The writer that runs
// the plan after each reply is src/autopilotwriter.js.
import { diffMinutes } from '../clock.js';
import { fail, playerId } from './model.js';

/** The parts that can run themselves, in the order the phone shows them. */
export const AUTOPILOT_PARTS = {
    replies: { label: 'Answer comments and fan messages', on: true },
    requests: { label: 'Accept and send custom requests (photos, videos, audio, messages)', on: true },
    promos: { label: 'Post promos for each new video', on: true },
    bills: { label: 'Pay bills when they are due', on: true },
};
const MADE = ['video', 'photos', 'audio', 'message'];
// How long a made custom takes before it is sent, counted from when the request came in.
const MAKE_MINUTES = { message: 180, audio: 360, photos: 720, video: 1440 };
// A new request is answered after an hour, not the moment it arrives.
const ANSWER_AFTER = 60;
export const REPLY_EVERY = 180;
export const DEFAULT_MAX_CENTS = 50000;

/** The settings: { on, paused, parts: {replies: bool, ...}, maxCents, since, repliedAt, promoted: [], log: [] }. */
export function autopilotOf(s) {
    const a = s.autopilot ?? {};
    return { on: !!a.on, paused: !!a.paused, maxCents: a.maxCents ?? DEFAULT_MAX_CENTS, since: a.since ?? null, repliedAt: a.repliedAt ?? null,
        promoted: a.promoted ?? [], log: a.log ?? [],
        parts: Object.fromEntries(Object.entries(AUTOPILOT_PARTS).map(([k, d]) => [k, a.parts?.[k] ?? d.on])) };
}
/** Is this part running right now? */
export const running = (s, part) => { const a = autopilotOf(s); return a.on && !a.paused && a.parts[part]; };

export const AUTOPILOT_OPS = {
    /**
     * Switch the autopilot or its parts. on, paused: true/false; parts: {replies: false, ...};
     * maxCents: the most a custom request it accepts may cost. The writer also records what it did
     * (log: text), when it last answered fans (replied: true), and videos it promoted (promoted: id).
     */
    'autopilot.set'(s, op) {
        const a = (s.autopilot ??= {});
        if (op.on !== undefined) {
            if (op.on && !a.on) a.since = s.clock.now;
            a.on = !!op.on;
        }
        if (op.paused !== undefined) a.paused = !!op.paused;
        if (op.parts !== undefined) {
            if (!op.parts || typeof op.parts !== 'object') fail('parts must be an object, e.g. {"replies": false}');
            for (const [k, v] of Object.entries(op.parts)) {
                if (!AUTOPILOT_PARTS[k]) fail(`No autopilot part "${k}": ${Object.keys(AUTOPILOT_PARTS).join(', ')}`);
                (a.parts ??= {})[k] = !!v;
            }
        }
        if (op.maxCents !== undefined) {
            const c = Math.round(Number(op.maxCents));
            if (!(c >= 0)) fail('maxCents must be 0 or more');
            a.maxCents = c;
        }
        if (op.replied) a.repliedAt = s.clock.now;
        if (op.promoted) { (a.promoted ??= []).push(String(op.promoted)); if (a.promoted.length > 60) a.promoted.splice(0, a.promoted.length - 60); }
        if (op.log) { (a.log ??= []).push({ at: s.clock.now, text: String(op.log).slice(0, 400) }); if (a.log.length > 30) a.log.splice(0, a.log.length - 30); }
    },
};

const usd = c => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const KIND = { video: 'personal video', photos: 'photo set', audio: 'audio clip', message: 'personal message' };

/**
 * What the autopilot does now, without the model: answer and send custom requests, promote new videos,
 * pay what is due. Returns { ops, did: [short lines] }. Bills are planned by the caller (they need the
 * dashboard's rules for which account pays): pass them in as bills.
 */
export function autopilotPlan(s, { bills = [] } = {}) {
    const a = autopilotOf(s), ops = [], did = [];
    if (!a.on || a.paused) return { ops, did };
    const now = s.clock.now, me = s.characters?.[playerId(s)]?.name;
    if (a.parts.requests) for (const o of Object.values(s.outlets ?? {}).filter(x => x.fans)) {
        const creepy = new Set((o.comments ?? []).filter(c => c.kind === 'creepy').map(c => c.user));
        for (const m of o.inbox ?? []) {
            const r = m.req;
            if (!r || m.blocked || creepy.has(m.user) || !MADE.includes(r.kind) || !m.at) continue;
            const age = diffMinutes(m.at, now);
            if (r.status === 'new' && age >= ANSWER_AFTER && (r.priceCents ?? 0) <= a.maxCents) {
                ops.push({ op: 'request.answer', request: m.id, answer: 'accept', ...(me ? { by: me } : {}) });
                did.push(`accepted ${m.user}'s ${KIND[r.kind]} (${usd(r.priceCents ?? 0)})`);
            } else if (r.status === 'accepted' && (age >= MAKE_MINUTES[r.kind] || (r.due && diffMinutes(now, r.due) <= 360))) {
                // Made in its own time, or sooner when the fan's deadline is close.
                ops.push({ op: 'request.deliver', request: m.id });
                did.push(`sent ${m.user}'s ${KIND[r.kind]} (${usd(r.priceCents ?? 0)})`);
            }
        }
    }
    if (a.parts.promos && a.since) {
        const sites = Object.values(s.socials ?? {}).filter(x => !x.closed).map(x => x.site);
        if (sites.length) for (const p of Object.values(s.projects ?? {})) {
            const o = p.release && s.outlets?.[p.release.outlet];
            if (!o?.registered || !o.audience?.promoViews || a.promoted.includes(p.id) || diffMinutes(a.since, p.release.at) < 0) continue;
            if ((o.promos ?? []).some(w => w.project === p.id && !w.ad)) { ops.push({ op: 'autopilot.set', promoted: p.id }); continue; }
            ops.push({ op: 'promo.run', outlet: o.id, project: p.id, sites, by: 'agent' }, { op: 'autopilot.set', promoted: p.id });
            did.push(`promoted "${p.title}" on ${sites.join(', ')}`);
        }
    }
    if (a.parts.bills) for (const b of bills) { ops.push(...b.ops); did.push(`paid ${String(b.name).toLowerCase()} (${usd(b.owe)}) from ${b.from}`); }
    return { ops, did };
}

/** Is it time to answer fans again? */
export const repliesDue = s => running(s, 'replies') && (!autopilotOf(s).repliedAt || diffMinutes(autopilotOf(s).repliedAt, s.clock.now) >= REPLY_EVERY);

/** For the story: what was done in the background lately, so nobody does it again or wonders about it. */
export function autopilotLines(s) {
    const a = autopilotOf(s);
    if (!a.on) return [];
    const now = s.clock.now;
    const recent = a.log.filter(x => diffMinutes(x.at, now) <= 12 * 60 && diffMinutes(x.at, now) >= 0);
    return recent.map(x => `- ${String(x.at).slice(11, 16)}: ${x.text}`);
}
