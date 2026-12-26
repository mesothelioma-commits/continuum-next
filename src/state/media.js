// Audience growth and camera framing.
//
// Audience: a platform with an `audience` model turns each release into a wave of views
// that fades with a half-life. Views become followers, subscribers and purchases at the
// platform's rates; subscribers renew every 30 days with some churn. The size of each
// wave varies per release (seeded by its id), so sales are uncertain but replay exactly.
// Money goes through sale.record, so platform fees, holds and payouts apply.
//
// Camera: cameras are placed or held, aimed at someone with a shot size, and on or off.
// Framing reuses light and clothing coverage: who is in frame, whether faces show,
// what is bare in shot, and privacy conflicts. Recording logs what each take captured.

import { addMinutes, diffMinutes, formatClock, formatLong } from '../clock.js';
import { hash } from './hash.js';
import { charId, fail, lookup, newId, placeId, playerId } from './model.js';
import { exposure, lightAt } from './physical.js';
import { engagement, fanComments, retention, simulateFans } from './fans.js';
import { simulateLocals } from './services.js';
import { addMedia } from './gallery.js';
import { kitBonus } from './kit.js';

// ---------- audience ----------
export const SIMULATED = ['views', 'followers', 'subscribers'];
// Rates are per view. A release is "ppv" (bought one by one) or "subscribers" (included in
// the monthly subscription). Optional keys fall back to the simple model:
//   subReach     views per subscriber per release (subscribers come back for new posts)
//   subRateSubs  subscribe rate on releases for subscribers (null: subRate)
//   subBuyRate   how often a subscriber buys a pay-per-view release (null: buyRate)
//   churnPerPost monthly cancel rate taken off per release for subscribers in the last 30 days
//   churnFloor   lowest monthly cancel rate with regular posting (null: churn)
//   churnIdle    monthly cancel rate after 30 days with nothing for subscribers (null: churn)
//   promoViews   strangers a promotion brings per site it is posted on; promoHalfLife in hours;
//                promoFatigue: each promotion in the last 7 days divides the next by (1 + this × count)
//   crowding     each of your other releases in the last 7 days divides the strangers who find a new one by (1 + this × count)
//                (your own videos compete for the platform's "new" feed)
//   followerFatigue  the same for followers (busy feeds, people skip some posts)
//   subFatigue   the same for subscriber views (they have only so much time)
//   ppvFatigue   each other pay-per-view release in the last 7 days divides how often subscribers buy a new one (only so much money)
export const AUDIENCE_DEFAULTS = {
    discovery: 30, reach: 0.5, halfLife: 36, followRate: 0.03, subRate: 0.008, buyRate: 0.004, churn: 0.15, variance: 0.35, subPriceCents: 0,
    subReach: 0, subRateSubs: null, subBuyRate: null, churnPerPost: 0, churnFloor: null, churnIdle: null, promoViews: 0, promoHalfLife: 24, promoFatigue: 0,
    crowding: 0.5, followerFatigue: 0.5, subFatigue: 0, ppvFatigue: 0,
};
// v0.76: 'free' is a free tube site's only kind of post (paid by ads per view).
export const ACCESS = ['ppv', 'subscribers', 'free'];

const luck = (id, v) => 1 + v * (2 * (parseInt(hash(String(id)), 36) / 2 ** 53) - 1);
export const accessOf = p => p.release?.access ?? 'ppv';
const usd = c => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;

/** Called when a project is released: size its wave of views. */
export function startWave(s, p, o) {
    const a = o.audience;
    if (!a) return;
    const weekAgo = addMinutes(s.clock.now, -7 * 24 * 60);
    const recent = Object.values(s.projects ?? {}).filter(x => x !== p && x.release?.outlet === o.id && diffMinutes(weekAgo, x.release.at) > 0).length;
    const quality = 0.5 + (p.quality ?? 5) / 10;
    const strangers = a.discovery / (1 + (a.crowding ?? 0.5) * recent);
    const fans = a.reach * (o.metrics.followers ?? 0) / (1 + (a.followerFatigue ?? 0.5) * recent);
    const total = (strangers + fans) * quality * luck(p.id, a.variance);
    const subTotal = (a.subReach ?? 0) * (o.metrics.subscribers ?? 0) * quality / (1 + (a.subFatigue ?? 0) * recent);
    const recentPpv = Object.values(s.projects ?? {}).filter(x => x !== p && x.release?.outlet === o.id && accessOf(x) === 'ppv' && diffMinutes(weekAgo, x.release.at) > 0).length;
    p.wave = { at: s.clock.now, total: Math.round(total), subTotal: Math.round(subTotal), subBuy: 1 / (1 + (a.ppvFatigue ?? 0) * recentPpv), views: 0, followers: 0, subs: 0, buys: 0, done: false };
    // v0.76: a free video sends some of its viewers on to the creator's paid channels (their newest post there).
    if (o.kind === 'tube' && o.tube?.funnel > 0) {
        for (const q of Object.values(s.outlets ?? {})) {
            if (q === o || !q.registered || !q.audience || q.kind === 'tube') continue;
            const r = Object.values(s.projects ?? {}).filter(x => x.release?.outlet === q.id).sort((x, y) => x.release.at.localeCompare(y.release.at)).at(-1);
            if (!r) continue;
            const n = Math.round(p.wave.total * o.tube.funnel);
            if (!n) continue;
            (q.promos ??= []).push({ at: s.clock.now, project: r.id, site: o.name, by: 'tube', text: '', total: n, subTotal: 0, half: a.halfLife,
                conv: { follow: 1, sub: 1, buy: 1 }, views: 0, followers: 0, subs: 0, buys: 0, grossCents: 0, done: false, promo: true });
            if (q.promos.length > 200) q.promos.splice(0, q.promos.length - 200);
        }
    }
}

// Promotion posts and paid ads live in marketing.js (one wave per post).
export { startPromo } from './marketing.js';
import { growAccount } from './marketing.js';

/** Move one wave forward from `from` to `to`: views, follows, subscriptions, purchases. */
function flow(s, o, a, p, w, from, to, OPS) {
    const half = w.half ?? (w.promo ? (a.promoHalfLife || 24) : a.halfLife);
    const F = t => { const h = Math.max(0, diffMinutes(w.at, t) / 60); return 1 - 0.5 ** (h / half); };
    const f1 = F(from), f2 = F(to);
    if (f2 <= f1) return;
    const df = f2 - f1;
    const dv = w.total * df, dsv = (w.subTotal ?? 0) * df;
    const forSubs = accessOf(p) === 'subscribers';
    const free = accessOf(p) === 'free';
    const cv = w.conv ?? { follow: 1, sub: 1, buy: 1 };
    const subRate = (forSubs ? (a.subRateSubs ?? a.subRate) : a.subRate) * cv.sub;
    const buys = forSubs || free ? 0 : dv * a.buyRate * cv.buy + dsv * (a.subBuyRate ?? a.buyRate) * (w.subBuy ?? 1);
    const before = { v: Math.floor(w.views), f: Math.floor(w.followers), s: Math.floor(w.subs), b: Math.floor(w.buys) };
    const eng = engagement(s, o, to);
    w.views += dv + dsv; w.followers += dv * a.followRate * cv.follow * eng; w.subs += dv * subRate * eng; w.buys += buys;
    if (w.acct) growAccount(s, w, dv);
    fanComments(s, o, p, w, dv + dsv, dv + dsv ? dsv / (dv + dsv) : 0, to);
    const nv = Math.floor(w.views) - before.v, nf = Math.floor(w.followers) - before.f, ns = Math.floor(w.subs) - before.s, nb = Math.floor(w.buys) - before.b;
    if (nv) { o.metrics.views = (o.metrics.views ?? 0) + nv; p.views = (p.views ?? 0) + nv; }
    // v0.76: a free tube site pays by views (ads), a dollar or more at a time.
    if (nv && o.tube?.adCentsPer1000 && (!w.promo || w.ad)) {
        w.adCarry = (w.adCarry ?? 0) + nv * o.tube.adCentsPer1000 / 1000;
        const c = Math.floor(w.adCarry);
        if (c >= 100) { OPS['sale.record'](s, { outlet: o.id, count: 1, priceCents: c, memo: `ad revenue: ${p.title}` }, { src: 'campaign' }); w.adCarry -= c; p.adCents = (p.adCents ?? 0) + c; w.grossCents = (w.grossCents ?? 0) + c; }
    }
    if (nf) o.metrics.followers = (o.metrics.followers ?? 0) + nf;
    if (ns) {
        o.metrics.subscribers = (o.metrics.subscribers ?? 0) + ns;
        p.newSubs = (p.newSubs ?? 0) + ns;
        (o.cohorts ??= []).push({ next: addMinutes(to, 30 * 24 * 60), n: ns });
        if (a.subPriceCents) OPS['sale.record'](s, { outlet: o.id, count: ns, priceCents: a.subPriceCents, memo: 'new subscriptions' }, { src: 'campaign' });
        w.grossCents = (w.grossCents ?? 0) + ns * (a.subPriceCents ?? 0);
    }
    if (nb && p.release.priceCents) { OPS['sale.record'](s, { project: p.id, count: nb, memo: 'purchases' }, { src: 'campaign' }); w.grossCents = (w.grossCents ?? 0) + nb * p.release.priceCents; }
    if (f2 > 0.995) w.done = true;
}

/** Releases for subscribers on a platform in the 30 days before `at`. */
export function postsForSubs(s, o, at) {
    const monthAgo = addMinutes(at, -30 * 24 * 60);
    return Object.values(s.projects ?? {}).filter(p => p.release?.outlet === o.id && accessOf(p) === 'subscribers' && diffMinutes(monthAgo, p.release.at) > 0 && diffMinutes(p.release.at, at) >= 0).length;
}

/** The share of subscribers expected to cancel at their next renewal. */
export function churnRate(s, o, at = s.clock.now) {
    const a = o.audience;
    const posts = postsForSubs(s, o, at);
    const keep = retention(s, o, at);
    if (!posts) return (a.churnIdle ?? a.churn) * keep;
    return Math.max(a.churnFloor ?? a.churn, a.churn - (a.churnPerPost ?? 0) * posts) * keep;
}

/** Story time passes: waves spread views, subscriptions renew. Deterministic. */
export function simulateAudience(s, from, to, OPS) {
    for (const o of Object.values(s.outlets ?? {})) {
        const a = o.audience;
        if (!a || !o.registered) continue;
        for (const p of Object.values(s.projects ?? {})) {
            if (!p.wave || p.wave.done || p.release?.outlet !== o.id) continue;
            flow(s, o, a, p, p.wave, from, to, OPS);
        }
        for (const w of o.promos ?? []) {
            const p = s.projects?.[w.project];
            if (!w.done && p?.release) flow(s, o, a, p, w, from, to, OPS);
        }
        // Renewals every 30 days, minus cancellations (fewer with regular posts for subscribers).
        for (const c of o.cohorts ?? []) {
            for (let i = 0; i < 24 && c.n > 0 && diffMinutes(c.next, to) >= 0; i++) {
                c.carry = (c.carry ?? 0) + c.n * churnRate(s, o, c.next);
                const lost = Math.min(c.n, Math.floor(c.carry));
                c.carry -= lost;
                c.n -= lost;
                o.metrics.subscribers = Math.max(0, (o.metrics.subscribers ?? 0) - lost);
                if (c.n && a.subPriceCents) OPS['sale.record'](s, { outlet: o.id, count: c.n, priceCents: a.subPriceCents, memo: 'renewals' }, { src: 'campaign' });
                c.next = addMinutes(c.next, 30 * 24 * 60);
            }
        }
        if (o.cohorts) o.cohorts = o.cohorts.filter(c => c.n > 0);
        simulateFans(s, o, from, to, OPS);
        simulateLocals(s, o, from, to, OPS);
    }
}

/** One release's dashboard numbers. */
export function waveText(s, p) {
    const w = p.wave;
    if (!w) return '';
    const o = s.outlets[p.release.outlet];
    const h = diffMinutes(w.at, s.clock.now) / 60;
    const promoting = (o.promos ?? []).some(x => x.project === p.id && !x.done);
    const phase = promoting ? 'promotion running' : w.done ? 'settled' : h < (o.audience?.halfLife ?? 36) ? 'still picking up' : 'slowing down';
    const forSubs = accessOf(p) === 'subscribers', free = accessOf(p) === 'free';
    const kind = forSubs ? 'for subscribers' : free ? `free to watch${p.adCents ? `, ${usd(p.adCents)} in ad money` : ''}` : `pay-per-view ${usd(p.release.priceCents ?? 0)}`;
    const subs = p.newSubs ? `, ${p.newSubs} new subscriber${p.newSubs === 1 ? '' : 's'}` : '';
    // v0.69: how far along its wave it is, so a few hours of numbers are not read as a verdict.
    const half = o.audience?.halfLife ?? 36;
    const share = 1 - 0.5 ** (h / half);
    const age = h < 1 ? 'under an hour' : h < 48 ? `${Math.round(h)} hours` : `${Math.round(h / 24)} days`;
    const days = Math.max(2, Math.round(half * 3 / 24));
    const so = `a new release finds most of its viewers and buyers over its first ${days} days, so early numbers say little`;
    // A promotion brings views on its own schedule, so only the age is given then.
    const early = w.done || h >= half * 3 ? '' : promoting ? `; ${age} in: ${so}` : share < 0.8 ? `; ${age} in, about ${Math.max(1, Math.round(share * 100))}% of the views it will get so far: ${so}` : '';
    return `${kind}; ${(p.views ?? 0).toLocaleString('en-US')} view${p.views === 1 ? '' : 's'}${forSubs || free ? '' : `, ${p.sales} sold`}${subs} (${phase}${early})`;
}

// ---------- camera ----------
export const SHOTS = ['wide', 'medium', 'close', 'selfie', 'pov'];
export const SHOT_ZONES = {
    wide: ['head', 'chest', 'waist', 'hips', 'back', 'arms', 'hands', 'legs', 'feet'],
    medium: ['head', 'chest', 'waist', 'hips', 'back', 'arms', 'hands'],
    close: ['head', 'chest'],
    selfie: ['head', 'chest'],
    // v0.61: the holder's own view (out of frame) of the person in front of them.
    pov: ['head', 'chest', 'waist', 'hips', 'legs'],
};
export const SHOW = ['yes', 'no', 'undecided'];

const TATTOO_ZONES = [[/\b(shoulder|back|spine)/, 'back'], [/\b(thigh|legs?|calf|ankle|knee)/, 'legs'], [/\b(sleeve|arms?|forearm|wrist|bicep)/, 'arms'], [/\b(chest|breast|ribs?|sternum)\b/, 'chest'], [/\b(hips?|pelvi|groin)/, 'hips'], [/\b(belly|stomach|navel|waist)/, 'waist'], [/\b(neck|face|ears?)\b/, 'head'], [/\b(foot|feet|toes?)\b/, 'feet'], [/\b(hands?|fingers?|knuckles?)\b/, 'hands']];
/** Where a person's tattoos are, from their body facts. */
export function tattooZones(s, who) {
    const name = s.characters[who]?.name.toLowerCase();
    const zones = new Set();
    for (const f of Object.values(s.facts)) {
        if (!/tattoo/i.test(f.text) || (f.about ? f.about !== who : !f.text.toLowerCase().startsWith(name))) continue;
        if (/\bno tattoos?\b|\bnone\b/i.test(f.text)) continue;
        const t = f.text.toLowerCase().replace(/^.*?tattoos?( and locations)?:/, '');
        for (const [re, z] of TATTOO_ZONES) if (re.test(t)) zones.add(z);
    }
    return [...zones];
}

export function cameraPlace(s, cam) {
    return cam.holder ? s.characters[cam.holder]?.location ?? null : cam.place;
}

/** Who and what a camera captures right now. */
export function frame(s, cam) {
    const place = cameraPlace(s, cam);
    if (!place) return { place: null, light: 'lit', people: [], out: [] };
    const light = lightAt(s, place);
    const here = Object.values(s.characters).filter(c => c.location === place);
    let inFrame;
    if (light === 'dark') inFrame = [];
    else if (cam.shot === 'selfie') inFrame = here.filter(c => c.id === cam.holder || c.id === cam.target || (cam.target && c.position?.to === cam.target && ['touching', 'close'].includes(c.position.distance)));
    else {
        const pool = here.filter(c => c.id !== cam.holder);
        if (!cam.target || cam.shot === 'wide') inFrame = pool;
        else if (cam.shot === 'close') inFrame = pool.filter(c => c.id === cam.target);
        else inFrame = pool.filter(c => c.id === cam.target
            || (c.position?.to === cam.target && ['touching', 'close'].includes(c.position.distance))
            || (s.characters[cam.target]?.position?.to === c.id && ['touching', 'close'].includes(s.characters[cam.target].position.distance))
            || Object.values(s.contacts ?? {}).some(k => (k.a === c.id && k.b === cam.target) || (k.b === c.id && k.a === cam.target)));
    }
    const zones = SHOT_ZONES[cam.shot] ?? SHOT_ZONES.wide;
    const people = inFrame.map(c => {
        const ex = exposure(s, c.id);
        const shown = ex ? zones.filter(z => ex[z] === 'bare' || ex[z] === 'sheer') : [];
        const bare = shown.filter(z => !['head', 'hands', 'arms', 'feet'].includes(z));
        const face = c.position?.facing !== 'away' || cam.shot === 'selfie';
        const tattoos = tattooZones(s, c.id).filter(z => shown.includes(z) || (!ex && zones.includes(z) && ['arms', 'hands', 'head'].includes(z)));
        return { id: c.id, face, bare, tattoos };
    });
    const out = here.filter(c => !inFrame.includes(c)).map(c => c.id);
    return { place, light, people, out };
}

function privacyIssues(s, fr) {
    const issues = [];
    for (const p of fr.people) {
        const rule = s.privacy?.[p.id];
        if (!rule) continue;
        const nm = s.characters[p.id].name.split(' ')[0];
        if (p.face && rule.face === 'no') issues.push(`${nm}'s face is in frame, but ${nm} does not want it shown`);
        if (p.face && rule.face === 'undecided') issues.push(`${nm} has not decided whether their face may be shown; do not decide it for them`);
        if (rule.voice === 'no') issues.push(`${nm} does not want their voice recorded`);
        if (p.tattoos.length && rule.tattoos === 'no') issues.push(`${nm}'s tattoos (${p.tattoos.join(', ')}) are in shot, but ${nm} does not want them shown`);
        if (p.tattoos.length && rule.tattoos === 'undecided') issues.push(`${nm}'s tattoos (${p.tattoos.join(', ')}) are in shot and identify them; ${nm} has not decided whether they may be shown, so do not decide it for them`);
    }
    return issues;
}

export const MEDIA_OPS = {
    /** Campaign or hand: an outlet's audience model. */
    'audience.config'(s, op, ctx) {
        if (ctx.src === 'model') fail('Audience settings are set by the campaign or by hand');
        const id = lookup(s.outlets ?? {}, op.outlet) ?? fail(`Unknown outlet "${op.outlet}"`);
        const o = s.outlets[id];
        if (op.off) { delete o.audience; return; }
        const a = (o.audience ??= { ...AUDIENCE_DEFAULTS });
        for (const k of Object.keys(AUDIENCE_DEFAULTS)) {
            if (op[k] === undefined || op[k] === null) continue;
            const v = Number(op[k]);
            if (!Number.isFinite(v) || v < 0) fail(`${k} must be a number ≥ 0`);
            a[k] = v;
        }
        if (a.halfLife <= 0) fail('halfLife must be more than 0');
    },
    'project.quality'(s, op, ctx) {
        const id = lookup(s.projects ?? {}, op.project) ?? fail(`Unknown project "${op.project}"`);
        const q = Number(op.quality);
        const [lo, hi] = ctx.src === 'model' ? [2, 8] : [0, 10];
        if (!Number.isFinite(q) || q < lo || q > hi) fail(`quality must be ${lo}–${hi}`);
        if (s.projects[id].release) fail('Quality is fixed once released');
        // v0.99.47: the story judges the filming; the gear they own adds what it adds on top.
        // `gear` by hand or from Skip ahead: the points already counted in `quality`.
        const gear = ctx.src === 'model' ? kitBonus(s).points : 0;
        const counted = ctx.src !== 'model' && Number(op.gear) > 0 ? Number(op.gear) : 0;
        s.projects[id].quality = Math.min(10, Math.round((q + gear / 10) * 10) / 10);
        if (gear || counted) s.projects[id].gear = gear || counted; else delete s.projects[id].gear;
    },
    'camera.set'(s, op, ctx, { OPS }) {
        s.cameras ??= {};
        const name = String(op.camera ?? op.name ?? '').trim();
        if (!name) fail('Missing camera');
        let id = lookup(s.cameras, name);
        if (op.remove) { if (!id) fail(`Unknown camera "${name}"`); delete s.cameras[id]; return; }
        if (!id) {
            id = newId(s.cameras, name);
            s.cameras[id] = { id, name: name.slice(0, 60), place: null, holder: null, target: null, shot: 'wide', on: false, project: null, since: null };
        }
        const cam = s.cameras[id];
        cam.aimedAt = s.clock.now; // v0.99.91: any handling counts as in use (see camUsedWithin)
        // v0.60.1: the tracker often hands a phone over and aims it without ever saying it started.
        // Remember that it was readied (and on whom), so a later stop still leaves the clip.
        if (ctx?.src === 'model' && !cam.on && op.on === undefined && !op.photo && (op.holder || op.target)) {
            cam.readied ??= { at: s.clock.now, shows: [] };
        }
        if (op.holder !== undefined) { cam.holder = op.holder ? charId(s, op.holder) : null; if (cam.holder) cam.place = null; }
        if (op.place !== undefined) { cam.place = op.place ? placeId(s, op.place) : null; if (cam.place) cam.holder = null; }
        if (!cam.place && !cam.holder) cam.place = s.scene.location ?? fail('Say where the camera is (place) or who holds it (holder)');
        if (op.target !== undefined) cam.target = op.target ? charId(s, op.target) : null;
        if (op.shot !== undefined) { if (!SHOTS.includes(op.shot)) fail(`shot must be one of: ${SHOTS.join(', ')}`); cam.shot = op.shot; }
        if (op.project !== undefined) cam.project = op.project ? (lookup(s.projects ?? {}, op.project) ?? fail(`Unknown project "${op.project}"`)) : null;
        if (ctx?.src === 'model' && op.on && cam.project && s.projects[cam.project]?.release) fail(`"${s.projects[cam.project].title}" is already released. A new recording is a new project: project.add it first`);
        // A still photo: capture who is in frame once; the camera does not keep recording.
        if (op.photo) {
            const fr = frame(s, cam);
            (cam.photos ??= []).push({ at: s.clock.now, people: fr.people.map(x => x.id), bare: Object.fromEntries(fr.people.filter(x => x.bare.length).map(x => [x.id, x.bare])) });
            if (cam.photos.length > 20) cam.photos.splice(0, cam.photos.length - 20);
            // v0.58: the photo exists now, on the device that took it.
            cameraMedia(s, cam, 'photo', fr.people.map(x => x.id), op.title);
            if (op.on === undefined) return id;
        }
        if (op.on !== undefined && !!op.on !== cam.on) {
            const p = cam.project && s.projects[cam.project];
            if (op.on) {
                cam.on = true;
                cam.since = s.clock.now;
                delete cam.readied;
                cam.startedIn = cameraPlace(s, cam);
                if (p && !p.recording) OPS['project.record'](s, { project: p.id, on: true }, ctx);
            } else {
                // A video with no project (a private clip): it exists now, on this camera.
                if (!p) cameraMedia(s, cam, 'video', frame(s, cam).people.map(x => x.id), op.title, Math.round(diffMinutes(cam.since, s.clock.now)));
                // Close the take first (it logs this camera's last frame), unless another camera still records it.
                if (p?.recording && !Object.values(s.cameras).some(c => c !== cam && c.on && c.project === p.id)) OPS['project.record'](s, { project: p.id, on: false }, ctx);
                else if (p) capture(s, cam, p);
                cam.on = false;
                cam.since = null;
            }
        }
        else if (op.on === false && !cam.on && cam.readied && !op.photo && diffMinutes(cam.readied.at, s.clock.now) <= 180) {
            // Stopped without a recorded start: the clip ran from when the camera was readied.
            const people = [...new Set([...cam.readied.shows, ...frame(s, cam).people.map(x => x.id)])];
            // Not while a project is being filmed: its take is the footage (v0.60.2).
            if (!cam.project && !Object.values(s.projects ?? {}).some(p => p.recording)) cameraMedia(s, cam, 'video', people, op.title, Math.round(diffMinutes(cam.readied.at, s.clock.now)));
            delete cam.readied;
        }
        if (cam.readied && !cam.on) for (const x of frame(s, cam).people.map(p => p.id)) if (!cam.readied.shows.includes(x)) cam.readied.shows.push(x);
        return id;
    },
    /** Who may be shown. Set by the campaign, by hand, or by the tracker when someone states it (needs because). */
    'privacy.set'(s, op, ctx) {
        const who = charId(s, op.who);
        if (ctx.src === 'model' && !String(op.because ?? '').trim()) fail('Say who decided it and how ("because")');
        const r = ((s.privacy ??= {})[who] ??= {});
        for (const k of ['face', 'tattoos', 'voice']) {
            if (op[k] === undefined) continue;
            if (op[k] === '' || op[k] === null) { delete r[k]; continue; }
            if (!SHOW.includes(op[k])) fail(`${k} must be one of: ${SHOW.join(', ')}`);
            r[k] = op[k];
        }
    },
};
export const MEDIA_MODEL_OPS = ['camera.set', 'project.quality', 'privacy.set'];

/** A photo or a private clip from a camera: on the device it names ("Robin's phone"), taken by whoever holds it. */
function cameraMedia(s, cam, kind, people, title, minutes = null) {
    const by = cam.holder ?? null;
    const names = people.map(id => s.characters[id]?.name.split(' ')[0]).filter(Boolean);
    try {
        addMedia(s, {
            kind, on: cam.name, by: by ?? undefined, shows: people, minutes,
            title: String(title ?? '').trim() || `${kind === 'photo' ? 'Photo' : 'Video'}${names.length ? ` of ${names.join(' and ')}` : ''}, ${formatClock(s.clock.now)}`,
        });
    } catch { /* never let the record of a file stop the camera itself */ }
}

/** After each step: recording cameras log what their take captured. */
export function cameraPass(s) {
    for (const cam of Object.values(s.cameras ?? {})) {
        if (cam.holder && !s.characters[cam.holder]) cam.holder = null;
        // A handheld camera filming nothing in particular stops when its holder leaves the room.
        if (cam.on && cam.holder && !cam.project && cam.startedIn && s.characters[cam.holder]?.location !== cam.startedIn) { cam.on = false; cam.since = null; continue; }
        if (!cam.on || !cam.project) continue;
        const p = s.projects?.[cam.project];
        if (!p?.recording) { cam.on = false; continue; }
        capture(s, cam, p);
    }
}

/** Log the final frame of every camera recording this project (called when recording stops). */
export function captureNow(s, p) {
    for (const cam of Object.values(s.cameras ?? {})) if (cam.on && cam.project === p.id) capture(s, cam, p);
}

function capture(s, cam, p) {
    {
        const fr = frame(s, cam);
        const log = (p.captured ??= {});
        for (const x of fr.people) {
            const e = (log[x.id] ??= { face: false, bare: [] });
            e.face ||= x.face;
            for (const z of x.bare) if (!e.bare.includes(z)) e.bare.push(z);
        }
        if (fr.light !== 'lit') p.lowLight = true;
    }
}

export function capturedText(s, p) {
    const log = p.captured ?? {};
    const bits = Object.entries(log).map(([id, e]) => `${s.characters[id]?.name.split(' ')[0] ?? id} (${e.face ? 'face visible' : 'face not shown'}${e.bare.length ? `; bare: ${e.bare.join(', ')}` : ''})`);
    return bits.length ? `on camera: ${bits.join(', ')}${p.lowLight ? '; low light' : ''}` : 'nobody on camera';
}

/** v0.99.91: was this camera started, readied or used for a photo in the last \`mins\` story minutes? */
export function camUsedWithin(s, cam, mins) {
    const times = [cam.since, cam.readied?.at, cam.aimedAt, ...(cam.photos ?? []).map(p => p.at)].filter(Boolean);
    return times.some(t => diffMinutes(t, s.clock.now) <= mins);
}

/** Prompt lines about cameras in the scene and recent releases. */
export function mediaLines(s) {
    const loc = s.scene.location;
    const nm = id => s.characters[id]?.name.split(' ')[0] ?? '?';
    const cams = [];
    for (const cam of Object.values(s.cameras ?? {})) {
        if (cameraPlace(s, cam) !== loc) continue;
        // v0.99.91: a phone someone just has with them is not a camera in the scene. One aimed months ago
        // still read "held by Sam, medium shot on Alex" in the shower, and the story had him filming.
        if (!cam.on && cam.holder && !camUsedWithin(s, cam, 60)) continue;
        const fr = frame(s, cam);
        const how = `${cam.holder ? `held by ${nm(cam.holder)}` : 'set up'}, ${cam.shot} shot${cam.target ? ` on ${nm(cam.target)}` : ''}`;
        const rec = cam.on ? `RECORDING${cam.project ? ` "${s.projects[cam.project]?.title}"` : ''} for ${Math.max(0, Math.round(diffMinutes(cam.since, s.clock.now)))} min` : 'not recording';
        const lightNote = fr.light === 'dark' ? '; too dark to capture anything' : fr.light === 'dim' ? '; dim, grainy footage' : '';
        const inF = fr.people.map(x => `${nm(x.id)} (${x.face ? 'face visible' : 'face not visible'}${x.bare.length ? `; bare in shot: ${x.bare.join(', ')}` : ''})`).join(', ') || 'nobody';
        const outF = fr.out.map(nm).join(', ');
        cams.push(`- ${cam.name} (${how}; ${rec}${lightNote}). In frame: ${inF}${outF ? `. Out of frame: ${outF}` : ''}.`);
        if (cam.on) for (const i of privacyIssues(s, fr)) cams.push(`  ! ${i}.`);
    }
    if (cams.length) cams.unshift('Only what is in frame while recording ends up in the footage; anything else was not captured.');
    const releases = Object.values(s.projects ?? {}).filter(p => p.wave && diffMinutes(p.release.at, s.clock.now) < 14 * 24 * 60)
        .map(p => `- "${p.title}" on ${s.outlets[p.release.outlet]?.name} (released ${formatLong(p.release.at)}): ${waveText(s, p)}`);
    for (const o of Object.values(s.outlets ?? {})) {
        const a = o.audience;
        if (!a || !o.registered || !Object.values(s.projects ?? {}).some(p => p.release?.outlet === o.id)) continue;
        const subs = o.metrics.subscribers ?? 0;
        const lastForSubs = Object.values(s.projects ?? {}).filter(p => p.release?.outlet === o.id && accessOf(p) === 'subscribers').map(p => p.release.at).sort().at(-1);
        const days = lastForSubs ? Math.floor(diffMinutes(lastForSubs, s.clock.now) / (24 * 60)) : null;
        const promos = (o.promos ?? []).filter(w => !w.done).length;
        releases.push(`- ${o.name} channel: ${subs} subscriber${subs === 1 ? '' : 's'}${a.subPriceCents ? ` at ${usd(a.subPriceCents)}/month` : ' (no subscription price set)'}; ${days === null ? 'nothing posted for subscribers yet' : `last post for subscribers ${days === 0 ? 'today' : `${days} day${days === 1 ? '' : 's'} ago`}`}${subs ? ` (about ${Math.round(churnRate(s, o) * 100)}% expected to cancel at renewal; regular posts keep them)` : ''}${o.autoPromote?.length ? `; posting agent promoting new releases on ${o.autoPromote.join(', ')}` : ''}${promos ? `; ${promos} promotion${promos === 1 ? '' : 's'} running` : ''}.`);
    }
    if (releases.length) releases.push('(Dashboard numbers: characters know them only when they check.)');
    // Prices still open (v0.58.1): said while there is a channel or a video to post, so the choice comes up in time.
    const prices = [];
    for (const o of Object.values(s.outlets ?? {})) {
        if (!o.suggested?.length) continue;
        if (!o.registered && !Object.values(s.projects ?? {}).some(p => !p.release && p.stage !== 'idea')) continue;
        const open = [];
        if (o.suggested.includes('price')) open.push(`single videos (${o.name} suggests ${usd(o.priceCents)})`);
        if (o.suggested.includes('sub') && o.audience) open.push(`the monthly subscription (${o.name} suggests ${usd(o.audience.subPriceCents ?? 0)})`);
        if (!open.length) continue;
        prices.push(`- ${o.handle ? `${o.handle} on ${o.name}` : o.name}: no price chosen yet for ${open.join(' or ')}. Before anything is posted there they decide ${open.length > 1 ? 'both' : 'it'} together, out loud; nothing can go up until they have.`);
    }
    return { cams, releases, prices };
}

export { formatClock, playerId };
