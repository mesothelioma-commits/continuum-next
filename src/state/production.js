// Productions & business: outlets (platforms), projects (videos, photo sets…),
// recording, releases, sales and payouts. Merged into OPS by ops.js.

import { rawOf } from './journal.js';
import { addMinutes, diffMinutes, formatLong, toMs, fromMs } from '../clock.js';
import { addMedia, GALLERY_OPS } from './gallery.js';
import { charId, fail, lookup, newId } from './model.js';
import { ACCESS, SIMULATED, captureNow, capturedText, startPromo, startWave } from './media.js';
import { commentSummary } from './fans.js';
import { autoMarketing, checkSites, siteProfile } from './marketing.js';
import { runSplit } from './split.js';

export const STAGES = ['idea', 'planned', 'recording', 'recorded', 'editing', 'ready', 'released', 'archived'];
const METRIC_KEYS = /^[a-z][a-z0-9 _-]{0,29}$/;

const str = (v, name, max = 200, optional = true) => {
    if (v == null || v === '') { if (optional) return undefined; fail(`Missing ${name}`); }
    if (typeof v !== 'string' && typeof v !== 'number') fail(`${name} must be text`);
    return String(v).trim().slice(0, max);
};
const num = (v, name, lo, hi) => {
    const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < lo || n > hi) fail(`${name} must be a number from ${lo} to ${hi}`);
    return n;
};

export function outletOf(s, ref) {
    const id = lookup(s.outlets ?? {}, ref);
    if (!id) fail(`Unknown outlet "${ref}"`);
    return s.outlets[id];
}
export function projectOf(s, ref) {
    const id = lookup(s.projects ?? {}, ref) ?? sameProject(s, ref);
    if (!id) fail(`Unknown project "${ref}"`);
    return s.projects[id];
}

// v0.60.2: the tracker names one video several ways ("X", "X — take 1", "x-take-1", "x-3").
// They are the same unreleased project; a take is not a new project.
const plain = (v, ref) => {
    let t = String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\b(take|part|version)\s*\d+$/, '').trim();
    // A reference may carry newId's "-2" suffix; a title's own number ("Shower 2") is kept.
    if (ref) t = t.replace(/\s+\d+$/, '').trim();
    return t;
};
function sameProject(s, ref, { title = false } = {}) {
    const want = plain(ref, !title);
    if (!want) return null;
    const open = Object.values(s.projects ?? {}).filter(p => !['released', 'archived'].includes(p.stage));
    const hits = open.filter(p => plain(p.title) === want || (!title && plain(p.id, true) === want));
    return hits.length ? hits.sort((a, b) => String(a.at).localeCompare(String(b.at)))[0].id : null;
}

/** Credit an account and log it (same ledger as money.tx). */
function credit(s, accountRef, cents, memo) {
    const id = lookup(s.accounts, accountRef);
    if (!id) return false;
    s.accounts[id].cents += cents;
    s.ledger.push({ at: s.clock.now, account: id, cents, memo });
    if (s.ledger.length > 300) s.ledger.splice(0, s.ledger.length - 300);
    // v0.99.45: an income split on that account shares it out as it lands.
    if (cents > 0) runSplit(s, id);
    return true;
}

/**
 * v0.99.92 (audit STATE-004): keep at most 500 receipts, dropping only ones already paid, oldest first. The cap
 * used to drop the oldest whatever they were, so with 501 held sales one was never paid.
 */
export function trimReceipts(o, max = 500) {
    let over = o.receipts.length - max;
    if (over <= 0) return;
    o.receipts = rawOf(o.receipts).filter(r => !(r.paid && over-- > 0));
}

/** Pay out matured receipts between two clock times. Deterministic, so replay-safe. */
export function settleOutlets(s, from, to) {
    for (const o of Object.values(s.outlets ?? {})) {
        const unpaid = o.receipts.filter(r => !r.paid);
        if (!unpaid.length) continue;
        // Settlement moments in (from, to]: daily at settleHour, or the moment each receipt matures.
        const moments = [];
        if (o.settleHour == null) {
            for (const r of unpaid) if (diffMinutes(from, r.maturesAt) > 0 && diffMinutes(r.maturesAt, to) >= 0) moments.push(r.maturesAt);
        } else {
            let day = new Date(toMs(from));
            day.setUTCHours(o.settleHour, 0, 0, 0);
            for (let i = 0; i < 400; i++) {
                const t = fromMs(day.getTime());
                if (diffMinutes(t, to) < 0) break;
                if (diffMinutes(from, t) > 0) moments.push(t);
                day = new Date(day.getTime() + 86400000);
            }
        }
        for (const t of [...new Set(moments)].sort()) {
            const due = o.receipts.filter(r => !r.paid && diffMinutes(r.maturesAt, t) >= 0);
            const total = due.reduce((a, r) => a + r.net, 0);
            if (!due.length || total < (o.minPayoutCents || 0)) continue;
            const saved = s.clock.now;
            s.clock.now = t;
            if (credit(s, o.payoutAccount, total, `${o.name} payout`)) {
                for (const r of due) r.paid = t;
                o.paidCents += total;
            }
            s.clock.now = saved;
        }
    }
}

// ---------- prices nobody has chosen (v0.58.1) ----------
const SUGGESTABLE = ['price', 'sub'];
function setSuggested(o, v) {
    if (v === undefined) return;
    const list = v === true ? SUGGESTABLE : v === false || v == null ? [] : [].concat(v);
    for (const k of list) if (!SUGGESTABLE.includes(k)) fail(`suggested takes ${SUGGESTABLE.join(', ')}`);
    if (list.length) o.suggested = [...new Set(list)]; else delete o.suggested;
}
function unsuggest(o, k) {
    if (!o.suggested) return;
    o.suggested = o.suggested.filter(x => x !== k);
    if (!o.suggested.length) delete o.suggested;
}
/** Prices on this outlet that are still only a suggestion: "video price", "subscription price". */
export function unchosenPrices(o, { video = true } = {}) {
    const out = [];
    if (video && o.suggested?.includes('price')) out.push('video price');
    if (o.suggested?.includes('sub') && o.audience) out.push('subscription price');
    return out;
}

export const PRODUCTION_OPS = {
    'outlet.add'(s, op, ctx) {
        if (ctx.src === 'model') fail('Outlets are set up by the campaign or by hand');
        const name = str(op.name, 'name', 80, false);
        s.outlets ??= {};
        if (lookup(s.outlets, name)) fail(`Outlet "${name}" already exists`);
        const id = op.id && !s.outlets[op.id] ? String(op.id) : newId(s.outlets, name);
        s.outlets[id] = {
            id, name,
            registered: !!op.registered,
            handle: str(op.handle, 'handle', 80) ?? '',
            feePct: op.feePct != null ? num(op.feePct, 'feePct', 0, 100) : 0,
            holdHours: op.holdHours != null ? num(op.holdHours, 'holdHours', 0, 24 * 120) : 0,
            settleHour: op.settleHour != null ? num(op.settleHour, 'settleHour', 0, 23) : null,
            minPayoutCents: op.minPayoutCents != null ? Math.round(num(op.minPayoutCents, 'minPayoutCents', 0, 1e9)) : 0,
            payoutAccount: op.payoutAccount ? (lookup(s.accounts, op.payoutAccount) ?? fail(`Unknown account "${op.payoutAccount}"`)) : null,
            priceCents: op.priceCents != null ? Math.round(num(op.priceCents, 'priceCents', 0, 1e8)) : 0,
            metrics: {},
            receipts: [],
            grossCents: 0,
            paidCents: 0,
            detail: str(op.detail, 'detail', 500) ?? '',
        };
        for (const [k, v] of Object.entries(op.metrics ?? {})) s.outlets[id].metrics[k] = num(v, k, 0, 1e12);
        setSuggested(s.outlets[id], op.suggested);
        return id;
    },
    'outlet.set'(s, op, ctx) {
        const o = outletOf(s, op.outlet);
        const locked = ['feePct', 'holdHours', 'settleHour', 'minPayoutCents', 'payoutAccount'].filter(k => op[k] !== undefined);
        if (ctx.src === 'model' && locked.length) fail(`${locked.join(', ')} can only be changed by hand or by the campaign`);
        if (ctx.src === 'model' && op.suggested !== undefined) fail('Whether a price is only a suggestion is set by hand or by the campaign');
        if (op.suggested !== undefined) setSuggested(o, op.suggested);
        if (op.registered !== undefined) {
            if (op.registered && !o.registered) o.registeredAt = s.clock.now;
            o.registered = !!op.registered;
        }
        if (op.handle !== undefined) o.handle = str(op.handle, 'handle', 80) ?? '';
        if (op.priceCents !== undefined) { o.priceCents = Math.round(num(op.priceCents, 'priceCents', 0, 1e8)); unsuggest(o, 'price'); }
        if (op.autoPromote !== undefined) {
            const sites = [].concat(op.autoPromote ?? []).map(x => String(x).trim()).filter(Boolean).slice(0, 10);
            checkSites(s, o, sites, ctx);
            if (sites.length) o.autoPromote = sites; else delete o.autoPromote;
        }
        if (op.subPriceCents !== undefined && ['clips', 'tube', 'cam'].includes(o.kind)) fail(`${o.name} has no subscriptions`);
        if (op.subPriceCents !== undefined) { if (!o.audience) fail(`${o.name} has no audience simulation`); o.audience.subPriceCents = Math.round(num(op.subPriceCents, 'subPriceCents', 0, 1e7)); unsuggest(o, 'sub'); }
        if (ctx.src !== 'model') {
            if (op.feePct !== undefined) o.feePct = num(op.feePct, 'feePct', 0, 100);
            if (op.holdHours !== undefined) o.holdHours = num(op.holdHours, 'holdHours', 0, 24 * 120);
            if (op.settleHour !== undefined) o.settleHour = op.settleHour == null ? null : num(op.settleHour, 'settleHour', 0, 23);
            if (op.minPayoutCents !== undefined) o.minPayoutCents = Math.round(num(op.minPayoutCents, 'minPayoutCents', 0, 1e9));
            if (op.payoutAccount !== undefined) o.payoutAccount = op.payoutAccount ? (lookup(s.accounts, op.payoutAccount) ?? fail('Unknown account')) : null;
        }
    },
    'outlet.metric'(s, op, ctx) {
        const o = outletOf(s, op.outlet);
        const k = str(op.key, 'key', 30, false).toLowerCase();
        if (ctx?.src === 'model' && o.audience && SIMULATED.includes(k)) fail(`${o.name} ${k} come from the audience simulation`);
        if (!METRIC_KEYS.test(k)) fail('Bad metric name');
        if (!o.registered) fail(`${o.name} is not registered yet`);
        if (op.value !== undefined) o.metrics[k] = num(op.value, 'value', 0, 1e12);
        else o.metrics[k] = Math.max(0, (o.metrics[k] ?? 0) + num(op.delta, 'delta', -1e9, 1e9));
    },
    'project.add'(s, op, ctx) {
        const title = str(op.title, 'title', 120, false);
        s.projects ??= {};
        // The tracker adding a project that already exists under another wording: it is that one.
        if (ctx?.src === 'model') { const same = sameProject(s, title, { title: true }); if (same) return same; }
        if (Object.values(s.projects).some(p => p.stage !== 'archived' && p.title.toLowerCase() === title.toLowerCase())) fail('That project already exists');
        const id = op.id && !s.projects[op.id] ? String(op.id) : newId(s.projects, title);
        const stage = op.stage ?? 'idea';
        if (!STAGES.includes(stage) || stage === 'released') fail(`stage must be one of ${STAGES.filter(x => x !== 'released').join(', ')}`);
        s.projects[id] = {
            id, title, stage,
            kind: str(op.kind, 'kind', 40) ?? 'video',
            participants: [].concat(op.participants ?? []).map(p => charId(s, p)),
            deal: op.deal ? (lookup(s.deals ?? {}, op.deal) ?? fail(`Unknown agreement "${op.deal}"`)) : null,
            recording: false, recordingSince: null,
            assets: [], release: null, sales: 0, grossCents: 0,
            notes: str(op.notes, 'notes', 600) ?? '',
            script: str(op.script, 'script', 1500) ?? '',
            at: s.clock.now,
        };
        return id;
    },
    'project.set'(s, op, ctx) {
        const p = projectOf(s, op.project);
        if (ctx?.src === 'model' && p.release && op.title !== undefined && op.title !== p.title)
            fail(`"${p.title}" is already released. A new video is a new project: project.add it first`);
        if (op.title !== undefined) { p.title = str(op.title, 'title', 120, false); if (p.release) p.release.title = p.title; }
        // Price of a released project (future sales); before release it becomes the release price.
        if (op.priceCents !== undefined) { const c = Math.round(num(op.priceCents, 'priceCents', 0, 1e8)); if (p.release) p.release.priceCents = c; else p.priceCents = c; }
        if (op.notes !== undefined) p.notes = str(op.notes, 'notes', 600) ?? '';
        if (op.script !== undefined) p.script = str(op.script, 'script', 1500) ?? '';
        if (op.access !== undefined) {
            if (!ACCESS.includes(op.access)) fail(`access must be one of: ${ACCESS.join(', ')}`);
            if (p.release) {
                if (ctx?.src === 'model') fail('How a released video is sold is fixed; change it by hand');
                p.release.access = op.access;
                if (op.access === 'subscribers') p.release.priceCents = 0;
            } else p.access = op.access;
        }
        if (op.kind !== undefined) p.kind = str(op.kind, 'kind', 40) ?? p.kind;
        if (op.deal !== undefined) p.deal = op.deal ? (lookup(s.deals ?? {}, op.deal) ?? fail(`Unknown agreement "${op.deal}"`)) : null;
        if (op.participants !== undefined) p.participants = [].concat(op.participants).map(x => charId(s, x));
        if (op.stage !== undefined) {
            if (!STAGES.includes(op.stage)) fail(`stage must be one of ${STAGES.join(', ')}`);
            if (op.stage === 'released' && !p.release) fail('Use project.release to release a project');
            if (op.stage === 'recording') fail('Use project.record to start recording');
            p.stage = op.stage;
        }
    },
    'project.record'(s, op) {
        // Starting to record something that was never added as a project: add it now
        // (named after the agreement when the tracker gave an agreement's id).
        if (op.on && op.project && !lookup(s.projects ?? {}, op.project) && !sameProject(s, op.project)) {
            const deal = lookup(s.deals ?? {}, op.project);
            const title = deal ? s.deals[deal].title : String(op.title ?? op.project).replace(/-/g, ' ').slice(0, 120);
            const id = PRODUCTION_OPS['project.add'](s, { title, kind: op.kind ?? 'video', deal: deal ?? undefined, participants: deal ? s.deals[deal].parties : undefined });
            op = { ...op, project: id };
        }
        const p = projectOf(s, op.project);
        if (op.on) {
            if (p.recording) fail('Already recording');
            if (p.stage === 'released') fail('This project is already released');
            p.recording = true;
            p.recordingSince = s.clock.now;
            p.stage = 'recording';
        } else {
            if (!p.recording) fail('Not recording');
            captureNow(s, p);
            const mins = Math.max(0, Math.round(diffMinutes(p.recordingSince, s.clock.now)));
            const shot = Object.keys(p.captured ?? {});
            const devices = Object.values(s.cameras ?? {}).filter(c => c.project === p.id && c.on).map(c => c.name);
            const label = `Take ${p.assets.filter(a => a.kind === 'take').length + 1}`;
            p.assets.push({ kind: 'take', label, at: s.clock.now, detail: `${mins} min${p.captured ? `; ${capturedText(s, p)}` : ''}` });
            // v0.58: the footage exists now, on the camera that shot it; for the channel, by everyone in it.
            try {
                addMedia(s, { kind: p.kind === 'photos' ? 'photo' : 'video', title: `${p.title} — ${label}`, project: p.id, shows: shot, minutes: mins, on: devices[0] ?? 'the camera it was shot on', unheld: !devices.length });
                for (const name of devices.slice(1)) { const m = Object.values(s.media).at(-1); GALLERY_OPS['media.copy'](s, { media: m.id, to: name }); }
            } catch { /* the take is logged either way */ }
            delete p.captured; delete p.lowLight;
            for (const c of Object.values(s.cameras ?? {})) if (c.project === p.id && c.on) { c.on = false; c.since = null; }
            p.recording = false;
            p.recordingSince = null;
            p.stage = 'recorded';
        }
    },
    'project.asset'(s, op) {
        const p = projectOf(s, op.project);
        const kind = str(op.kind, 'kind', 30) ?? 'file';
        p.assets.push({ kind, label: str(op.label, 'label', 120, false), at: s.clock.now, detail: str(op.detail, 'detail', 300) ?? '' });
        if (p.assets.length > 100) p.assets.splice(0, p.assets.length - 100);
    },
    'project.release'(s, op, ctx, deps) {
        const p = projectOf(s, op.project);
        const o = outletOf(s, op.outlet);
        if (p.release) fail('Already released');
        if (p.recording) fail('Stop recording before releasing');
        // v0.99.43: a custom made for one fan and sent to them is theirs; posting it is done by hand, if ever.
        if (p.custom && ctx.src === 'model') fail(`"${p.title}" was ${p.custom.user}'s custom, sent to them ${formatLong(p.custom.at)}: customs are not posted on the channel`);
        // v0.75.3: posting on a channel means the account exists. The tracker once wrote a finished
        // sign-up as a fact, and the post was then refused for the missing registration; now the
        // release registers it (after every other check passes).
        // v0.86.4: the story posting it is enough; only a linked agreement someone said no to (or
        // took back) stops it. Requiring an agreed agreement first left a video the characters
        // posted in the story waiting in Review.
        if (ctx.src === 'model') {
            const d = p.deal && s.deals?.[p.deal];
            const st = d && deps.dealStatus(d);
            if (st === 'declined' || st === 'withdrawn') fail(`Release agreement "${d.title}" is ${st}: someone said no to posting it`);
        }
        // v0.76: what kind of platform it is decides what can be posted there.
        const access = o.kind === 'tube' ? 'free' : (op.access ?? p.access ?? 'ppv');
        if (o.kind === 'clips' && access === 'subscribers') fail(`${o.name} sells single videos only: no subscriptions there`);
        if (access === 'free' && o.kind !== 'tube') fail(`Only a free tube site posts free videos; ${o.name} sells them`);
        if (o.kind === 'cam') fail(`${o.name} is for live shows: go live there instead of posting a video`);
        // v0.58.1: the story posts nothing at a price nobody chose (a campaign's numbers can be only the platform's suggestion).
        if (ctx.src === 'model' && access !== 'free') {
            const open = unchosenPrices(o, { video: access === 'ppv' && !(op.priceCents > 0) && !(p.priceCents > 0) });
            if (open.length) fail(`No ${open.join(' or ')} chosen yet on ${o.name}: they decide it first (outlet.set${p.priceCents ? '' : ' or project.set priceCents'}); nothing goes up until they have`);
        }
        if (!ACCESS.includes(access)) fail(`access must be one of: ${ACCESS.join(', ')}`);
        // A pay-per-view release is never free by accident: a 0 (or no price) falls back to the
        // price already set on the project, then the outlet's (v0.31.1).
        const given = op.priceCents != null ? Math.round(num(op.priceCents, 'priceCents', 0, 1e8)) : null;
        const price = access === 'subscribers' || access === 'free' ? 0 : given || (p.priceCents || o.priceCents || given || 0);
        const handle = str(op.handle, 'handle', 80);
        if (!o.registered) { o.registered = true; o.registeredAt = s.clock.now; if (handle && !o.handle) o.handle = handle; }
        p.release = { outlet: o.id, at: s.clock.now, access, priceCents: price, title: str(op.title, 'title', 120) ?? p.title };
        p.stage = 'released';
        // v0.58: the posted video now also lives on the platform (one copy, however many takes went into it).
        const take = Object.values(s.media ?? {}).filter(m => m.project === p.id && m.copies.length).at(-1);
        if (take) try { GALLERY_OPS['media.upload'](s, { media: take.id, to: o.name, public: true }); } catch { /* already there */ }
        startWave(s, p, o);
        // The posting agent posts, and opted-in automatic ads run.
        autoMarketing(s, o, p);
    },
    /** Posts on other sites point people to a release (default: the newest one). */
    'promo.run'(s, op, ctx) {
        const o = outletOf(s, op.outlet ?? Object.values(s.outlets ?? {}).find(x => x.registered)?.id);
        if (!o.registered) fail(`${o.name} is not registered yet`);
        if (!o.audience?.promoViews) fail(`${o.name} has no promotion settings`);
        const released = Object.values(s.projects ?? {}).filter(p => p.release?.outlet === o.id).sort((a, b) => b.release.at.localeCompare(a.release.at));
        const p = op.project ? projectOf(s, op.project) : released[0];
        if (!p?.release || p.release.outlet !== o.id) fail(`Nothing released on ${o.name} to promote`);
        let sites = [].concat(op.sites ?? []).map(x => String(x).trim()).filter(Boolean).slice(0, 10);
        if (!sites.length) fail('Name the sites it was posted on ("sites": [...])');
        checkSites(s, o, sites, ctx);
        // v0.86.7: the tracker re-recording a post that is already in (made with a dashboard button
        // or by hand on the message before) is not a second post: same video, same site, within 2 hours.
        if (ctx?.src === 'model') {
            const canon = x => (siteProfile(o, x)?.name ?? x).toLowerCase();
            const recent = (o.promos ?? []).filter(w => !w.ad && w.project === p.id && diffMinutes(w.at, s.clock.now) < 120).map(w => canon(w.site));
            sites = sites.filter(x => !recent.includes(canon(x)));
            if (!sites.length) return;
        }
        startPromo(s, o, p, sites, op.by === 'agent' ? 'agent' : 'manual');
    },
    'sale.record'(s, op, ctx) {
        const p = op.project ? projectOf(s, op.project) : null;
        const o = p?.release ? s.outlets[p.release.outlet] : outletOf(s, op.outlet);
        if (!o) fail('sale.record needs a released project or an outlet');
        if (ctx?.src === 'model' && o.audience) fail(`Sales on ${o.name} come from the audience simulation`);
        if (p && !p.release) fail(`"${p.title}" is not released yet`);
        const count = Math.round(num(op.count ?? 1, 'count', 1, 1e6));
        const price = op.priceCents != null ? Math.round(num(op.priceCents, 'priceCents', 0, 1e8)) : (p?.release?.priceCents ?? o.priceCents);
        const gross = count * price;
        if (gross <= 0) fail('Sale amount is zero');
        const net = Math.round(gross * (100 - o.feePct) / 100);
        o.receipts.push({ project: p?.id ?? null, count, gross, net, at: s.clock.now, maturesAt: addMinutes(s.clock.now, o.holdHours * 60), paid: false, memo: str(op.memo, 'memo', 120) ?? '' });
        trimReceipts(o);
        o.grossCents += gross;
        if (p) { p.sales += count; p.grossCents += gross; }
    },
    // v0.95: cashing out takes what has cleared, like a real creator site's "Withdraw"; held sales
    // stay held. The story may do it too ("I hit withdraw"). Before, it paid out held money as well.
    'outlet.payout'(s, op) {
        const o = outletOf(s, op.outlet);
        const due = o.receipts.filter(r => !r.paid && diffMinutes(r.maturesAt, s.clock.now) >= 0);
        const total = due.reduce((a, r) => a + r.net, 0);
        if (!total) {
            const next = nextClear(o, s.clock.now);
            fail(`Nothing has cleared yet${next ? `; the next sales clear ${formatLong(next)}` : ''}`);
        }
        if (o.minPayoutCents && total < o.minPayoutCents) fail(`Only $${(total / 100).toFixed(2)} has cleared; ${o.name} pays out from $${(o.minPayoutCents / 100).toFixed(2)}`);
        if (!s.accounts?.[o.payoutAccount]) fail('Set a payout account first');
        credit(s, o.payoutAccount, total, `${o.name} cash-out`);
        for (const r of due) r.paid = s.clock.now;
        o.paidCents += total;
    },
};

export const PRODUCTION_MODEL_OPS = ['outlet.set', 'outlet.metric', 'outlet.payout', 'project.add', 'project.set', 'project.record', 'project.asset', 'project.release', 'promo.run', 'sale.record'];

/** Summary numbers for display. */
/**
 * The agreed plan of whatever is being filmed right now: the characters are acting it,
 * so they keep to it (including how it ends) until the player steps out of it.
 */
export function scriptNote(s) {
    // A project filmed as a shoot (v0.61) is directed beat by beat instead (shootLines).
    const shot = s.shootOn && s.shoots?.[s.shootOn]?.status === 'active' ? s.shoots[s.shootOn].project : null;
    const on = Object.values(s.projects ?? {}).filter(p => p.recording && p.script && p.id !== shot);
    return on.map(p => `On camera: "${p.title}" is being filmed, and everyone is acting the plan they agreed. Keep each character in their role and keep to it, including how it ends, until the player steps out of it or changes it. The plan:\n${p.script}`).join('\n');
}

/** When the next held sale clears, or null. */
export function nextClear(o, now) {
    return o.receipts.filter(r => !r.paid && diffMinutes(r.maturesAt, now) < 0).map(r => r.maturesAt).sort()[0] ?? null;
}

export function outletMoney(o, now) {
    const unpaid = o.receipts.filter(r => !r.paid);
    const cleared = unpaid.filter(r => diffMinutes(r.maturesAt, now) >= 0).reduce((a, r) => a + r.net, 0);
    const holding = unpaid.reduce((a, r) => a + r.net, 0) - cleared;
    const held = unpaid.filter(r => diffMinutes(r.maturesAt, now) < 0).map(r => r.maturesAt).sort();
    return { cleared, holding, paid: o.paidCents, gross: o.grossCents, nextAt: held[0] ?? null, lastAt: held.at(-1) ?? null, min: o.minPayoutCents || 0 };
}

/**
 * What the platform dashboards show right now, as one line of narration for the
 * message box ("Check the stats" button). Registered platforms only, and only what a
 * dashboard shows: no comments, which are the story's to invent.
 */
export function statsLine(s) {
    const parts = Object.values(s.outlets ?? {}).filter(o => o.registered).map(o => `${o.name}${o.handle ? ` (${o.handle})` : ''}: ${outletFigures(s, o).join('; ')}`);
    return parts.length ? `*I check the dashboard. ${parts.join('. ')}.*` : '';
}

/** What a channel's dashboard shows right now, as short parts (also the prompt's "Platform facts", v0.75.4). */
export function outletFigures(s, o) {
    const usd = c => `$${(c / 100).toFixed(2)}`;
    const count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    {
        const m = o.metrics ?? {};
        const released = Object.values(s.projects ?? {}).filter(p => p.release?.outlet === o.id).sort((a, b) => a.release.at.localeCompare(b.release.at));
        const cash = outletMoney(o, s.clock.now);
        const bits = [`${count(m.views ?? 0, 'view')} in total, ${count(m.followers ?? 0, 'follower')}, ${count(m.subscribers ?? 0, 'subscriber')}`];
        for (const p of released) {
            const forSubs = p.release.access === 'subscribers';
            if (p.release.access === 'free') { bits.push(`"${p.release.title ?? p.title}" (free to watch) ${count(p.views ?? 0, 'view')}${p.adCents ? `, ${usd(p.adCents)} in ad money` : ''}`); continue; }
            const newSubs = p.newSubs ? `, ${count(p.newSubs, 'new subscriber')}` : '';
            bits.push(`"${p.release.title ?? p.title}" (${forSubs ? 'for subscribers' : `pay-per-view ${usd(p.release.priceCents ?? 0)}`}) ${count(p.views ?? 0, 'view')}${forSubs ? '' : `, ${p.sales} sold`}${newSubs}`);
        }
        // v0.76: a cam site's shows (live, or the last one).
        if (o.kind === 'cam') {
            if (s.live?.outlet === o.id) bits.push(`LIVE now: ${Math.round(s.live.viewers)} watching, ${usd(s.live.tipsCents)} in tips so far`);
            const last = o.shows?.at(-1);
            if (last) bits.push(`${count(o.shows.length, 'show')}; last one ${last.minutes} min, peak ${last.peak} watching, ${usd(last.tipsCents)} in tips`);
            else if (s.live?.outlet !== o.id) bits.push('no shows yet');
        }
        const earned = cash.cleared + cash.holding + cash.paid;
        const cm = commentSummary(s, o);
        if (cm) bits.push(cm);
        bits.push(`earned ${usd(earned)} after fees${cash.holding ? ` (${usd(cash.holding)} still on hold)` : ''}${cash.cleared ? `, ${usd(cash.cleared)} ready to pay out` : ''}`);
        return bits;
    }
}
