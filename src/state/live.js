// Live cam shows (v0.76): going live on a cam platform. An audience builds over the first
// minutes (followers come back, strangers find the show), tips arrive from it in 5-minute steps
// and are paid like any sale (fee, hold, payout). Deterministic: the same show replays the same.

import { addMinutes, diffMinutes } from '../clock.js';
import { hash } from './hash.js';
import { charId, fail, lookup, playerId } from './model.js';

const STEP = 5;              // minutes per simulation step
const MAX_HOURS = 6;         // a show left running ends by itself
export const CAM_DEFAULTS = {
    discovery: 40,           // strangers who find a new show over its first half hour
    reach: 0.25,             // share of followers who come to watch
    leave: 0.08,             // share of viewers who leave each 5 minutes (the show replaces them as it goes)
    tipRate: 0.03,           // tips per viewer per hour
    tipMinCents: 100, tipMaxCents: 2000,
    followRate: 0.04,        // new followers per stranger who watches
};
const rnd = k => parseInt(hash(String(k)), 36) / 2 ** 53;
const pick = (list, k) => (list?.length ? list[Math.floor(rnd(k) * list.length) % list.length] : '');
const knob = (o, k) => o.cam?.[k] ?? CAM_DEFAULTS[k];
const usd = c => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;

function camOf(s, ref) {
    const id = lookup(s.outlets ?? {}, ref) ?? (ref ? null : Object.values(s.outlets ?? {}).find(o => o.kind === 'cam')?.id);
    const o = id && s.outlets[id];
    if (!o) fail(`Unknown platform "${ref ?? ''}"`);
    if (o.kind !== 'cam') fail(`${o.name} is not a live cam site`);
    return o;
}

export const LIVE_OPS = {
    /** They go live (the tracker when the story starts a show, or by hand). Going live means the account exists. */
    'live.start'(s, op) {
        const o = camOf(s, op.outlet);
        if (s.live) fail(`Already live on ${s.outlets[s.live.outlet]?.name}: end that show first`);
        const who = (op.who != null ? [].concat(op.who) : [playerId(s)]).filter(Boolean).map(w => charId(s, w));
        if (!who.length) fail('Say who is on camera');
        if (!o.registered) { o.registered = true; o.registeredAt = s.clock.now; }
        s.live = { outlet: o.id, who, title: String(op.title ?? '').trim().slice(0, 120), since: s.clock.now, step: s.clock.now,
            viewers: 0, strangers: 0, peak: 0, tipsCents: 0, tips: [], carry: 0, followCarry: 0, followers: 0 };
    },
    /** The show ends. */
    'live.end'(s) {
        if (!s.live) fail('Nobody is live');
        endShow(s);
    },
};
export const LIVE_MODEL_OPS = ['live.start', 'live.end'];

function endShow(s, at = s.clock.now) {
    const l = s.live, o = s.outlets[l.outlet];
    if (o) {
        (o.shows ??= []).push({ at: l.since, minutes: Math.round(diffMinutes(l.since, at)), title: l.title, who: l.who, peak: l.peak, tipsCents: l.tipsCents, tips: l.tips.length, followers: l.followers });
        if (o.shows.length > 50) o.shows.shift();
    }
    s.live = null;
}

/** Story time passes during a show: viewers come and go, tips arrive. */
export function livePass(s, from, to, OPS) {
    const l = s.live;
    if (!l) return;
    const o = s.outlets[l.outlet];
    if (!o) { s.live = null; return; }
    const stop = addMinutes(l.since, MAX_HOURS * 60);
    for (let i = 0; i < 200 && diffMinutes(l.step, to) >= STEP; i++) {
        const t = addMinutes(l.step, STEP);
        const k = `${o.id}|${l.since}|${t}`;
        const age = diffMinutes(l.since, t);
        // Followers and strangers arrive over the first half hour; some leave every step.
        const want = knob(o, 'reach') * (o.metrics.followers ?? 0) + knob(o, 'discovery');
        const arrive = age <= 30 ? want * (STEP / 30) * (0.7 + 0.6 * rnd(`${k}a`)) : knob(o, 'discovery') * 0.05 * (0.5 + rnd(`${k}b`));
        // v0.77: a paid live ad brings its viewers in evenly over its minutes.
        let boosted = 0;
        if (l.boost && diffMinutes(t, l.boost.until) >= 0 && diffMinutes(l.boost.from, t) > 0) {
            boosted = l.boost.viewers * STEP / l.boost.minutes * (0.8 + 0.4 * rnd(`${k}ad`));
            l.boost.brought += boosted;
            const w = (o.promos ?? []).findLast(x => x.live && x.ad === l.boost.ad && x.at === l.boost.from);
            if (w) w.views += boosted;
        }
        const before = l.viewers;
        l.viewers = Math.max(0, l.viewers * (1 - knob(o, 'leave')) + arrive + boosted);
        l.strangers += boosted;
        l.followCarry += boosted * knob(o, 'followRate');
        l.strangers += arrive * (knob(o, 'discovery') / Math.max(1, want));
        l.peak = Math.max(l.peak, Math.round(l.viewers));
        // Tips: some viewers tip, a dollar to twenty (the platform's range), named.
        l.carry += ((before + l.viewers) / 2) * knob(o, 'tipRate') * STEP / 60;
        for (let n = 0; l.carry >= 1 && n < 20; n++) {
            l.carry -= 1;
            const lo = knob(o, 'tipMinCents'), hi = Math.max(lo, knob(o, 'tipMaxCents'));
            const cents = Math.round((lo + (hi - lo) * rnd(`${k}t${n}`) ** 2.5) / 100) * 100 || lo;
            const name = `${pick(o.cam?.names ?? ['viewer'], `${k}n${n}`)}${rnd(`${k}d${n}`) < 0.5 ? Math.floor(rnd(`${k}e${n}`) * 90 + 10) : ''}`;
            const ask = rnd(`${k}q${n}`) < 0.35 ? pick(o.cam?.requests, `${k}r${n}`) : '';
            l.tips.push({ at: t, name, cents, ask });
            if (l.tips.length > 40) l.tips.shift();
            l.tipsCents += cents;
            OPS['sale.record'](s, { outlet: o.id, count: 1, priceCents: cents, memo: `tip from ${name}` }, { src: 'campaign' });
        }
        l.followCarry += arrive * (knob(o, 'discovery') / Math.max(1, want)) * knob(o, 'followRate');
        const f = Math.floor(l.followCarry);
        if (f) { l.followCarry -= f; l.followers += f; o.metrics.followers = (o.metrics.followers ?? 0) + f; }
        l.step = t;
        if (diffMinutes(stop, t) >= 0) { endShow(s, t); return; }
    }
}

/** Prompt lines while someone is live: the counter, the money and the latest tips (the only ones). */
export function liveLines(s) {
    const l = s.live;
    if (!l || !s.outlets?.[l.outlet]) return [];
    const o = s.outlets[l.outlet];
    const nm = l.who.map(id => s.characters[id]?.name.split(' ')[0]).filter(Boolean).join(' and ');
    const mins = Math.round(diffMinutes(l.since, s.clock.now));
    const out = [`- ${nm} ${l.who.length > 1 ? 'are' : 'is'} LIVE on ${o.name}${o.handle ? ` (${o.handle})` : ''}${l.title ? `, "${l.title}"` : ''}, ${mins} min in: ${Math.round(l.viewers)} watching now (peak ${l.peak}), ${usd(l.tipsCents)} in tips from ${l.tips.length ? `${new Set(l.tips.map(x => x.name)).size} people` : 'nobody yet'}, before the site's cut.`];
    const recent = l.tips.slice(-5);
    if (recent.length) out.push(`  Latest tips: ${recent.map(x => `${x.name} ${usd(x.cents)}${x.ask ? ` ("${x.ask}")` : ''}`).join('; ')}.`);
    out.push('  These are the only viewers, tips and messages on the screen: react to them as they come; do not invent others or other amounts.');
    return out;
}

/** For the dashboard and stats: the live show, if any. */
export function liveModel(s) {
    const cams = Object.values(s.outlets ?? {}).filter(o => o.kind === 'cam');
    if (!cams.length) return null;
    const l = s.live;
    return {
        sites: cams.map(o => ({ id: o.id, name: o.name, registered: o.registered, followers: o.metrics.followers ?? 0, last: o.shows?.at(-1) ?? null })),
        live: l ? { outlet: l.outlet, name: s.outlets[l.outlet]?.name, minutes: Math.round(diffMinutes(l.since, s.clock.now)), viewers: Math.round(l.viewers), peak: l.peak, tipsCents: l.tipsCents, tips: l.tips.slice(-8).reverse() } : null,
    };
}
