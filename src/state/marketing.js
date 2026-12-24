// Marketing: promotion posts on other sites, tracked one post at a time, and optional paid ads.
//
// Each post (by hand, by the posting agent, or a paid ad) is its own wave of strangers with
// the site's reach and conversion, so every view, follower, subscriber, sale and comment is
// credited to the post that brought it. Sites have profiles in the campaign: big general
// boards bring many views that rarely convert; niche forums bring fewer that convert well.
// Paid ads cost money from an account, can be switched on and off at any time, and can run
// automatically on every release. Deterministic: seeded by ids and times, replays exactly.

import { addMinutes, diffMinutes } from '../clock.js';
import { hash } from './hash.js';
import { fail, lookup } from './model.js';

const DEFAULT_SITE = { reach: 1, follow: 1, sub: 1, buy: 1, fatigue: 1 };
// v0.77: an account of their own on a site. reach: share of its followers who see each post;
// grow: share of a post's views that follow the account; decay: share lost per idle day (after a week).
export const DEFAULT_ACCOUNT = { reach: 0.3, grow: 0.03, decay: 0.01 };
const IDLE_DAYS = 7, SPAM_LOSS = 0.15;
const BAN_DAYS = 30;
const DEFAULT_POSTS = ['New from {handle}: "{title}" 💫', '"{title}" is up. Real couple, no script', 'We made something: "{title}". Link in profile', 'Fresh on {handle}: "{title}"'];

const rnd = key => parseInt(hash(String(key)), 36) / 2 ** 53;
const luck = (key, v) => 1 + v * (2 * rnd(key) - 1);
const pick = (arr, key) => arr[Math.floor(rnd(key) * arr.length) % arr.length];
export const usd = c => `${c < 0 ? '-' : ''}$${(Math.abs(c) / 100).toFixed(Math.abs(c) % 100 ? 2 : 0)}`;
const key = name => String(name).trim().toLowerCase();

/** A site's profile: the campaign's, matched by name or alias, else the default. */
export function siteProfile(o, name) {
    const k = key(name);
    const sites = o.marketing?.sites ?? [];
    const hit = sites.find(x => key(x.name) === k || (x.aliases ?? []).some(a => key(a) === k))
        ?? sites.find(x => k.includes(key(x.name)) || key(x.name).includes(k));
    return { ...DEFAULT_SITE, ...(o.marketing?.default ?? {}), ...(hit ?? {}), name: hit?.name ?? String(name).trim(), known: !!hit };
}

/** v0.77: the site as any channel in the chat knows it (for accounts, which are not tied to one channel). */
export function anySite(s, name) {
    for (const o of Object.values(s.outlets ?? {})) {
        const p = siteProfile(o, name);
        if (p.known) return p;
    }
    return null;
}

/** v0.77: their account on a site, if they have one. */
export function accountOn(s, site) {
    return s.socials?.[key(site)] ?? null;
}
const accountSettings = prof => ({ ...DEFAULT_ACCOUNT, ...(prof?.account ?? {}) });

/** A description instead of a site's name ("the sites on our list"). */
export function vagueSite(o, name) {
    if ((o.marketing?.sites ?? []).some(x => key(x.name) === key(name) || (x.aliases ?? []).some(a => key(a) === key(name)))) return false;
    return /\b(list|lists|sites|platforms|forums|boards|several|various|multiple|promotion sites)\b|'s\b/i.test(name) || name.split(/\s+/).length > 5;
}
export function checkSites(s, o, sites, ctx) {
    if (ctx?.src !== 'model') return;
    const bad = sites.filter(x => vagueSite(o, x));
    if (bad.length) fail(`Name each site ("${bad[0]}" is a description). ${o.marketing?.sites?.length ? `Known sites: ${o.marketing.sites.map(x => x.name).join(', ')}. If the story does not name them, use these.` : 'Use the names the story gives.'}`);
}

export function adProduct(o, ref) {
    const k = key(ref ?? '');
    return (o.marketing?.ads ?? []).find(a => key(a.id) === k || key(a.name) === k) ?? null;
}

function postText(o, p, site, k) {
    const list = o.marketing?.phrases?.post?.length ? o.marketing.phrases.post : DEFAULT_POSTS;
    return pick(list, k).replace(/\{(\w+)\}/g, (m, x) => ({ title: p.release.title ?? p.title, handle: o.handle ?? o.name, site })[x] ?? m);
}

function push(o, w) {
    (o.promos ??= []).push(w);
    // Old posts leave the log but stay in the per-site totals.
    while (o.promos.length > 200) {
        const old = o.promos.shift();
        const a = ((o.mktArchive ??= {})[key(old.site ?? '?')] ??= { site: old.site, posts: 0, ads: 0, views: 0, followers: 0, subs: 0, buys: 0, grossCents: 0, spendCents: 0, comments: 0 });
        a.posts += old.ad ? 0 : 1; a.ads += old.ad ? 1 : 0;
        a.views += Math.floor(old.views); a.followers += Math.floor(old.followers); a.subs += Math.floor(old.subs); a.buys += Math.floor(old.buys);
        a.grossCents += old.grossCents ?? 0; a.spendCents += old.costCents ?? 0; a.comments += old.cmn ?? 0;
    }
}

/**
 * Promotion posts: one wave per site. Posting the same release on the same site again within
 * a day reaches fewer new people; each site's audience also tires of repeated posts in a week.
 */
export function startPromo(s, o, p, sites, by = 'manual') {
    const a = o.audience;
    if (!a?.promoViews) return [];
    const now = s.clock.now, dayAgo = addMinutes(now, -24 * 60), weekAgo = addMinutes(now, -7 * 24 * 60);
    const quality = 0.5 + (p.quality ?? 5) / 10;
    const out = [];
    for (const name of sites) {
        const prof = siteProfile(o, name);
        const same = w => !w.ad && key(w.site) === key(prof.name);
        // Posting limits: the agent follows them; breaking one by hand gets the account banned there.
        const banned = o.bans?.[key(prof.name)] && diffMinutes(now, o.bans[key(prof.name)]) > 0;
        const posted = (o.promos ?? []).filter(w => same(w) && !w.banned && diffMinutes(weekAgo, w.at) > 0).length;
        if (banned || (prof.limitPerWeek && posted >= prof.limitPerWeek)) {
            if (by === 'agent' || banned) {
                (o.promoSkipped ??= []).push({ at: now, site: prof.name, project: p.id, why: banned ? `banned until ${o.bans[key(prof.name)].slice(0, 10)}` : `weekly limit of ${prof.limitPerWeek} reached` });
                if (o.promoSkipped.length > 30) o.promoSkipped.shift();
                if (by === 'agent') continue;
            } else {
                (o.bans ??= {})[key(prof.name)] = addMinutes(now, BAN_DAYS * 24 * 60);
                // v0.77: spamming past the rules also costs the account followers.
                const acct = accountOn(s, prof.name);
                if (acct) acct.followers *= 1 - SPAM_LOSS;
            }
            const w = { at: now, project: p.id, site: prof.name, by, text: '', total: 0, subTotal: 0, views: 0, followers: 0, subs: 0, buys: 0, grossCents: 0, done: true, promo: true, banned: true };
            push(o, w);
            out.push(w);
            continue;
        }
        const again = (o.promos ?? []).filter(w => same(w) && w.project === p.id && diffMinutes(dayAgo, w.at) > 0).length;
        const thisWeek = (o.promos ?? []).filter(w => same(w) && diffMinutes(weekAgo, w.at) > 0).length;
        const k = `${p.id}@${now}@${key(prof.name)}`;
        let total = a.promoViews * prof.reach * quality * luck(k, a.variance) / (1 + again) / (1 + (a.promoFatigue ?? 0) * prof.fatigue * thisWeek);
        // v0.77: posted from their own account, its followers see it too, and some viewers follow it.
        const acct = accountOn(s, prof.name);
        const set = accountSettings(prof);
        const fromAcct = acct ? Math.floor(acct.followers) * set.reach * quality / (1 + again) : 0;
        total += fromAcct;
        const w = { at: now, project: p.id, site: prof.name, by, text: postText(o, p, prof.name, k), total: Math.round(total), subTotal: 0,
            conv: { follow: prof.follow, sub: prof.sub, buy: prof.buy }, views: 0, followers: 0, subs: 0, buys: 0, grossCents: 0, done: false, promo: true };
        if (acct) {
            w.acct = key(prof.name); w.grow = set.grow; w.fromAcct = Math.round(fromAcct);
            acct.posts = (acct.posts ?? 0) + 1; acct.lastPostAt = now;
        }
        push(o, w);
        out.push(w);
    }
    return out;
}

function debit(s, accountRef, cents, memo) {
    const id = lookup(s.accounts ?? {}, accountRef);
    if (!id) return 'no account';
    if (s.accounts[id].cents < cents) return `not enough in ${s.accounts[id].name} (${usd(s.accounts[id].cents)})`;
    s.accounts[id].cents -= cents;
    s.ledger.push({ at: s.clock.now, account: id, cents: -cents, memo });
    if (s.ledger.length > 300) s.ledger.splice(0, s.ledger.length - 300);
    return null;
}

/** Buy one ad for a release. Returns the wave, or a reason it could not run. */
export function runAd(s, o, p, ad, by = 'manual') {
    const a = o.audience;
    if (!a) return 'no audience simulation';
    const account = o.ads?.account ?? o.payoutAccount;
    const why = debit(s, account, ad.costCents, `${o.name} ad: ${ad.name} for "${p.release.title ?? p.title}"`);
    if (why) return why;
    const weekAgo = addMinutes(s.clock.now, -7 * 24 * 60);
    const recent = (o.promos ?? []).filter(w => w.ad === ad.id && diffMinutes(weekAgo, w.at) > 0).length;
    const quality = 0.5 + (p.quality ?? 5) / 10;
    const k = `${p.id}@${s.clock.now}@ad:${ad.id}`;
    const total = ad.views * quality * luck(k, a.variance) / (1 + 0.25 * recent);
    const w = { at: s.clock.now, project: p.id, site: ad.site ?? ad.name, ad: ad.id, adName: ad.name, by, costCents: ad.costCents, text: postText(o, p, ad.site ?? ad.name, k),
        total: Math.round(total), subTotal: 0, half: ad.halfLife ?? 12, conv: { follow: ad.follow ?? 1, sub: ad.sub ?? 1, buy: ad.buy ?? 1 },
        views: 0, followers: 0, subs: 0, buys: 0, grossCents: 0, done: false, promo: true };
    o.adSpendCents = (o.adSpendCents ?? 0) + ad.costCents;
    push(o, w);
    return w;
}

/** v0.77: a live ad: paid now, it brings viewers into the running show over its minutes. */
export function runLiveAd(s, o, ad, by = 'manual') {
    const l = s.live;
    if (!l || l.outlet !== o.id) return `${o.name} is not live right now`;
    if (l.boost && diffMinutes(s.clock.now, l.boost.until) > 0) return `${l.boost.name} is still running`;
    const account = o.ads?.account ?? o.payoutAccount;
    const why = debit(s, account, ad.costCents, `${o.name} ad: ${ad.name} during "${l.title || 'live show'}"`);
    if (why) return why;
    l.boost = { ad: ad.id, name: ad.name, from: s.clock.now, until: addMinutes(s.clock.now, ad.minutes), viewers: ad.views, minutes: ad.minutes, brought: 0 };
    o.adSpendCents = (o.adSpendCents ?? 0) + ad.costCents;
    push(o, { at: s.clock.now, project: null, site: ad.site ?? ad.name, ad: ad.id, adName: ad.name, by, costCents: ad.costCents, text: '', total: ad.views, subTotal: 0,
        views: 0, followers: 0, subs: 0, buys: 0, grossCents: 0, done: true, promo: true, live: true });
    return null;
}

/** On release: the posting agent posts, and opted-in automatic ads run. */
export function autoMarketing(s, o, p) {
    if (o.autoPromote?.length) startPromo(s, o, p, o.autoPromote, 'agent');
    if (o.ads?.on) {
        for (const ref of o.ads.auto ?? []) {
            const ad = adProduct(o, ref);
            if (!ad || ad.live) continue;
            const r = runAd(s, o, p, ad, 'auto');
            if (typeof r === 'string') {
                (o.adSkipped ??= []).push({ at: s.clock.now, ad: ad.id, project: p.id, why: r });
                if (o.adSkipped.length > 20) o.adSkipped.shift();
            }
        }
    }
}

const newestRelease = (s, o) => Object.values(s.projects ?? {}).filter(p => p.release?.outlet === o.id).sort((a, b) => a.release.at.localeCompare(b.release.at)).at(-1);
const nonNeg = (v, name) => { const n = Number(v); if (!Number.isFinite(n) || n < 0) fail(`${name} must be a number ≥ 0`); return n; };

export const MARKETING_OPS = {
    /** Campaign or hand: known sites, ad products, post phrases. */
    'marketing.config'(s, op, ctx) {
        if (ctx.src === 'model') fail('Marketing settings are set by the campaign or by hand');
        const id = lookup(s.outlets ?? {}, op.outlet) ?? fail(`Unknown outlet "${op.outlet}"`);
        const o = s.outlets[id];
        if (op.off) { delete o.marketing; return; }
        const m = (o.marketing ??= { sites: [], ads: [] });
        if (op.sites !== undefined) {
            if (!Array.isArray(op.sites)) fail('sites must be a list');
            m.sites = op.sites.map(x => {
                if (!x?.name) fail('Each site needs a name');
                const r = { name: String(x.name).slice(0, 60), note: String(x.note ?? '').slice(0, 160), aliases: [].concat(x.aliases ?? []).map(String) };
                for (const k of Object.keys(DEFAULT_SITE)) r[k] = x[k] == null ? DEFAULT_SITE[k] : nonNeg(x[k], `${x.name}.${k}`);
                if (x.limitPerWeek != null) r.limitPerWeek = Math.max(1, Math.round(nonNeg(x.limitPerWeek, `${x.name}.limitPerWeek`)));
                // v0.77: whether they can make an account there, and how it grows.
                if (x.accounts === false) r.accounts = false;
                if (x.account != null) {
                    r.account = {};
                    for (const k of Object.keys(DEFAULT_ACCOUNT)) if (x.account[k] != null) {
                        const v = nonNeg(x.account[k], `${x.name}.account.${k}`);
                        if (v > 1) fail(`${x.name}.account.${k} is a share from 0 to 1`);
                        r.account[k] = v;
                    }
                }
                return r;
            });
        }
        if (op.default !== undefined) {
            m.default = {};
            for (const k of Object.keys(DEFAULT_SITE)) if (op.default?.[k] != null) m.default[k] = nonNeg(op.default[k], `default.${k}`);
        }
        if (op.ads !== undefined) {
            if (!Array.isArray(op.ads)) fail('ads must be a list');
            m.ads = op.ads.map(x => {
                if (!x?.id || !x?.name) fail('Each ad needs an id and a name');
                const costCents = Math.round(nonNeg(x.costCents, `${x.id}.costCents`));
                const views = nonNeg(x.views, `${x.id}.views`);
                if (!costCents || !views) fail(`${x.id}: costCents and views must be more than 0`);
                // v0.77: a live ad (cam sites) brings viewers into a running show over `minutes`.
                const live = x.live ? { live: true, minutes: Math.max(5, Math.round(nonNeg(x.minutes ?? 30, `${x.id}.minutes`))) } : {};
                return { ...live, id: String(x.id), name: String(x.name).slice(0, 60), site: x.site ? String(x.site).slice(0, 60) : null, note: String(x.note ?? '').slice(0, 160), costCents, views,
                    follow: x.follow == null ? 1 : nonNeg(x.follow, 'follow'), sub: x.sub == null ? 1 : nonNeg(x.sub, 'sub'), buy: x.buy == null ? 1 : nonNeg(x.buy, 'buy'), halfLife: x.halfLife == null ? 12 : Math.max(1, nonNeg(x.halfLife, 'halfLife')) };
            });
        }
        if (op.phrases !== undefined) {
            const post = op.phrases?.post;
            if (post !== undefined && (!Array.isArray(post) || post.some(x => typeof x !== 'string'))) fail('phrases.post must be a list of text');
            m.phrases = op.phrases ? { post } : undefined;
        }
    },
    /** v0.77: they make an account on a promotion site (the story shows the sign-up done). */
    'social.join'(s, op, ctx) {
        const name = String(op.site ?? '').trim();
        if (!name) fail('Name the site');
        const prof = anySite(s, name);
        if (!prof && ctx.src === 'model') {
            const known = [...new Set(Object.values(s.outlets ?? {}).flatMap(o => (o.marketing?.sites ?? []).map(x => x.name)))];
            fail(`Unknown site "${name}".${known.length ? ` Known sites: ${known.join(', ')}` : ''}`);
        }
        if (prof?.accounts === false) fail(`${prof.name} has no accounts to make: posts there are anonymous`);
        const site = prof?.name ?? name.slice(0, 60);
        const k = key(site);
        const was = s.socials?.[k];
        // v0.86.7: the same account recorded again (any capitals, with or without @) is nothing new.
        const bare = h => String(h ?? '').trim().replace(/^@/, '').toLowerCase();
        if (was && !was.closed && ctx.src === 'model' && (op.handle == null || bare(op.handle) === bare(was.handle))) return;
        if (was && !was.closed && ctx.src === 'model') fail(`They already have an account on ${site}${was.handle ? ` (${was.handle})` : ''}`);
        const handle = op.handle == null ? (was?.handle ?? '') : String(op.handle).trim().slice(0, 60);
        if (op.followers != null && ctx.src === 'model') fail('Followers come from the posts, not from the story');
        const followers = op.followers == null ? (was && !was.closed ? was.followers : 0) : nonNeg(op.followers, 'followers');
        (s.socials ??= {})[k] = { site, handle, followers, posts: was?.posts ?? 0, joinedAt: was?.joinedAt ?? s.clock.now, lastPostAt: was?.lastPostAt ?? null };
    },
    /** v0.77: a new handle; followers only by hand or from a campaign. */
    'social.set'(s, op, ctx) {
        const a = accountOn(s, op.site ?? '') ?? fail(`No account on "${op.site}"`);
        if (op.handle != null) a.handle = String(op.handle).trim().slice(0, 60);
        if (op.followers != null) {
            if (ctx.src === 'model') fail('Followers come from the posts, not from the story');
            a.followers = nonNeg(op.followers, 'followers');
        }
    },
    /** v0.77: they delete the account; its followers are gone. */
    'social.leave'(s, op) {
        const a = accountOn(s, op.site ?? '');
        if (!a || a.closed) fail(`No account on "${op.site}"`);
        a.closed = s.clock.now; a.followers = 0;
    },
    /** Opt in or out of paid ads (any time), choose which run on every release, and the account that pays. */
    'ads.set'(s, op) {
        const o = s.outlets[lookup(s.outlets ?? {}, op.outlet ?? Object.values(s.outlets ?? {}).find(x => x.marketing?.ads?.length)?.id) ?? fail(`Unknown outlet "${op.outlet}"`)];
        if (!o.marketing?.ads?.length) fail(`${o.name} has no ad options`);
        const ads = (o.ads ??= { on: false, auto: [] });
        if (op.on !== undefined) ads.on = !!op.on;
        if (op.auto !== undefined) ads.auto = [].concat(op.auto ?? []).map(r => {
            const ad = adProduct(o, r) ?? fail(`Unknown ad "${r}". Options: ${o.marketing.ads.map(a => a.id).join(', ')}`);
            if (ad.live) fail(`${ad.name} runs during a live show, not on releases`);
            return ad.id;
        });
        if (op.account !== undefined) ads.account = op.account ? (lookup(s.accounts, op.account) ?? fail(`Unknown account "${op.account}"`)) : undefined;
    },
    /** Buy one ad now (paid ads must be switched on). Default: the newest release. */
    'ad.run'(s, op) {
        const o = s.outlets[lookup(s.outlets ?? {}, op.outlet ?? Object.values(s.outlets ?? {}).find(x => x.marketing?.ads?.length)?.id) ?? fail(`Unknown outlet "${op.outlet}"`)];
        if (!o.ads?.on) fail(`Paid ads are off for ${o.name}. Switch them on first (ads.set on:true)`);
        const ad = adProduct(o, op.ad) ?? fail(`Unknown ad "${op.ad}". Options: ${(o.marketing?.ads ?? []).map(a => a.id).join(', ')}`);
        if (ad.live) {
            const r = runLiveAd(s, o, ad);
            if (r) fail(`The ad could not run: ${r}`);
            return;
        }
        const p = op.project ? s.projects?.[lookup(s.projects ?? {}, op.project)] : newestRelease(s, o);
        if (!p?.release || p.release.outlet !== o.id) fail(`Nothing released on ${o.name} to advertise`);
        const r = runAd(s, o, p, ad, 'manual');
        if (typeof r === 'string') fail(`The ad could not run: ${r}`);
    },
};
export const MARKETING_MODEL_OPS = ['ads.set', 'ad.run', 'social.join', 'social.set', 'social.leave'];

/** v0.77: views of a post from an account bring it followers (called as a wave moves). */
export function growAccount(s, w, views) {
    const a = w.acct && s.socials?.[w.acct];
    if (!a || a.closed || !(views > 0)) return;
    a.followers += views * (w.grow ?? DEFAULT_ACCOUNT.grow);
}

/** v0.77: an account with no posts for a week loses a little every day after. */
export function socialPass(s, from, to) {
    for (const a of Object.values(s.socials ?? {})) {
        if (a.closed || !a.followers) continue;
        const idleFrom = addMinutes(a.lastPostAt ?? a.joinedAt, IDLE_DAYS * 24 * 60);
        const daysAt = t => Math.max(0, Math.floor(diffMinutes(idleFrom, t) / (24 * 60)));
        const days = daysAt(to) - daysAt(from);
        if (days <= 0) continue;
        const prof = anySite(s, a.site);
        a.followers *= (1 - accountSettings(prof).decay) ** days;
    }
}

/** v0.77: their accounts, for the prompt, the dashboard and narration. */
export function accountList(s) {
    return Object.values(s.socials ?? {}).filter(a => !a.closed).map(a => {
        const recent = Object.values(s.outlets ?? {}).flatMap(o => (o.promos ?? []).filter(w => w.acct === key(a.site)));
        const last = recent.sort((x, y) => x.at.localeCompare(y.at)).at(-1);
        return { site: a.site, handle: a.handle, followers: Math.floor(a.followers), posts: a.posts ?? 0, lastPostAt: a.lastPostAt, joinedAt: a.joinedAt,
            gained: Math.floor(recent.reduce((t, w) => t + (w.views ?? 0) * (w.grow ?? 0), 0)), lastPost: last ? { at: last.at, views: Math.floor(last.views), fromAcct: last.fromAcct ?? 0 } : null };
    });
}
const ago = (s, at) => { if (!at) return 'never posted'; const d = Math.floor(diffMinutes(at, s.clock.now) / (24 * 60)); return d <= 0 ? 'last post today' : `last post ${d} day${d === 1 ? '' : 's'} ago`; };

// ---------- analytics ----------
const net = (o, gross) => Math.round(gross * (100 - (o.feePct ?? 0)) / 100);
const blank = site => ({ site, posts: 0, ads: 0, views: 0, followers: 0, subs: 0, buys: 0, grossCents: 0, spendCents: 0, comments: 0, last: null, running: 0 });

/** Totals by site, by release (with the platform's own reach as "organic"), and the post log. */
export function marketingReport(s, o) {
    const sites = {};
    for (const a of Object.values(o.mktArchive ?? {})) sites[key(a.site)] = { ...blank(a.site), ...a };
    for (const w of o.promos ?? []) {
        const r = (sites[key(w.site)] ??= blank(w.site));
        if (w.ad) r.ads++; else r.posts++;
        r.views += Math.floor(w.views); r.followers += Math.floor(w.followers); r.subs += Math.floor(w.subs); r.buys += Math.floor(w.buys);
        r.grossCents += w.grossCents ?? 0; r.spendCents += w.costCents ?? 0; r.comments += w.cmn ?? 0;
        if (!r.last || w.at > r.last) r.last = w.at;
        if (!w.done) r.running++;
    }
    const bySite = Object.values(sites).map(r => ({ ...r, netCents: net(o, r.grossCents) })).sort((a, b) => b.netCents - a.netCents || b.views - a.views);
    const byVideo = Object.values(s.projects ?? {}).filter(p => p.release?.outlet === o.id).map(p => {
        const src = {};
        const add = (name, w) => {
            const r = (src[name] ??= { source: name, views: 0, subs: 0, buys: 0, grossCents: 0 });
            r.views += Math.floor(w.views); r.subs += Math.floor(w.subs); r.buys += Math.floor(w.buys); r.grossCents += w.grossCents ?? 0;
        };
        if (p.wave) add(`${o.name} (own audience)`, p.wave);
        for (const w of o.promos ?? []) if (w.project === p.id) add(w.ad ? `${w.site} (ad)` : w.site, w);
        return { project: p.id, title: p.release.title ?? p.title, sources: Object.values(src).sort((a, b) => b.views - a.views) };
    });
    const log = (o.promos ?? []).slice(-40).reverse();
    const spend = (o.promos ?? []).reduce((a, w) => a + (w.costCents ?? 0), 0) + Object.values(o.mktArchive ?? {}).reduce((a, x) => a + x.spendCents, 0);
    const adGross = (o.promos ?? []).filter(w => w.ad).reduce((a, w) => a + (w.grossCents ?? 0), 0);
    return { bySite, byVideo, log, spendCents: spend, adNetCents: net(o, adGross), skipped: o.adSkipped ?? [], promoSkipped: o.promoSkipped ?? [], bans: Object.entries(o.bans ?? {}).filter(([, until]) => diffMinutes(s.clock.now, until) > 0).map(([k, until]) => ({ site: siteProfile(o, k).name, until })) };
}

/** Narration for the message box: what the marketing dashboard shows right now. */
export function marketingLine(s) {
    const parts = [];
    for (const o of Object.values(s.outlets ?? {})) {
        if (!o.registered || !(o.promos?.length || o.mktArchive)) continue;
        const r = marketingReport(s, o);
        const sites = r.bySite.slice(0, 6).map(x => `${x.site}: ${x.posts ? `${x.posts} post${x.posts === 1 ? '' : 's'}` : ''}${x.posts && x.ads ? ', ' : ''}${x.ads ? `${x.ads} ad${x.ads === 1 ? '' : 's'} (${usd(x.spendCents)} spent)` : ''}, ${x.views.toLocaleString('en-US')} views, ${x.followers} followers, ${x.subs} subscribers, ${x.buys} sales, ${usd(x.netCents)} earned${x.running ? ', still running' : ''}`);
        const ads = r.spendCents ? `; paid ads: ${usd(r.spendCents)} spent, ${usd(r.adNetCents)} earned back` : '';
        parts.push(`${o.name} traffic from other sites: ${sites.join('; ')}${ads}`);
    }
    const accts = accountList(s);
    if (accts.length) parts.push(`Our accounts: ${accts.map(a => `${a.site}${a.handle ? ` ${a.handle}` : ''}: ${a.followers} follower${a.followers === 1 ? '' : 's'}, ${a.posts} post${a.posts === 1 ? '' : 's'}`).join('; ')}`);
    return parts.length ? `*I check where our traffic comes from. ${parts.join('. ')}. (Earnings count sales and first-month subscriptions after fees.)*` : '';
}

/** Prompt lines: the sites and ads they know of, and what is switched on (no numbers). */
export function marketingLines(s) {
    const lines = [];
    const accts = accountList(s);
    if (accts.length) lines.push(`- Their own accounts on promotion sites (exact; the follower counts only change from posts): ${accts.map(a => `${a.site}${a.handle ? ` as ${a.handle}` : ''}, ${a.followers} follower${a.followers === 1 ? '' : 's'}, ${ago(s, a.lastPostAt)}`).join('; ')}. Posts there reach these followers as well as strangers.`);
    for (const o of Object.values(s.outlets ?? {})) {
        const m = o.marketing;
        if (!m || !o.registered) continue;
        if (m.sites?.length) lines.push(`- Promotion sites they know of: ${m.sites.map(x => `${x.name}${x.note ? ` (${x.note})` : ''}${x.limitPerWeek ? ` [at most ${x.limitPerWeek} posts a week, or the account is banned]` : ''}`).join('; ')}. These are all their rules: the sites accept what the couple makes, and nothing a character reads there adds content rules (no required statements, no limits on editing or on who appears).`);
        const bans = Object.entries(o.bans ?? {}).filter(([, until]) => diffMinutes(s.clock.now, until) > 0);
        if (bans.length) lines.push(`- Banned for breaking posting rules: ${bans.map(([k, until]) => `${siteProfile(o, k).name} (until ${until.slice(0, 10)})`).join(', ')}. Posts there reach nobody.`);
        if (m.ads?.length) {
            const auto = (o.ads?.auto ?? []).map(id => adProduct(o, id)?.name).filter(Boolean);
            lines.push(`- Paid ads for ${o.name}: ${o.ads?.on ? `ON${auto.length ? `, running automatically on each release: ${auto.join(', ')}` : ', none automatic'}` : 'off'}. Options: ${m.ads.map(a => `${a.name} ${usd(a.costCents)}${a.note ? ` (${a.note})` : ''}`).join('; ')}.`);
        }
        const recent = (o.promos ?? []).filter(w => diffMinutes(w.at, s.clock.now) < 24 * 60).slice(-4);
        // v0.99.15: the same post listed once, with how many (it read as four separate posts).
        const posts = new Map();
        for (const w of recent) { const k = `${w.ad ? `ad (${w.adName})` : w.by === 'agent' ? 'agent post' : 'post'} on ${w.site} for "${s.projects[w.project]?.release?.title ?? '?'}"`; posts.set(k, (posts.get(k) ?? 0) + 1); }
        if (recent.length) lines.push(`- Posted in the last day: ${[...posts].map(([k, n]) => n > 1 ? `${k} (×${n})` : k).join('; ')}.`);
    }
    return lines;
}

/**
 * v0.77: the dashboard's Marketing screen: one channel at a time (default: the first registered
 * one that can be promoted), its sites with their accounts, ads, the posting agent and traffic.
 */
export function marketingModel(s, outletId = null) {
    const can = o => o.registered && (o.audience?.promoViews || o.marketing?.ads?.length);
    const channels = Object.values(s.outlets ?? {}).filter(can);
    if (!channels.length && !accountList(s).length) return null;
    const o = channels.find(x => x.id === outletId) ?? channels[0] ?? null;
    const accts = accountList(s);
    if (!o) return { channels: [], outlet: null, accounts: accts };
    const r = marketingReport(s, o);
    const releases = Object.values(s.projects ?? {}).filter(p => p.release?.outlet === o.id).sort((a, b) => b.release.at.localeCompare(a.release.at))
        .map(p => ({ id: p.id, title: p.release.title ?? p.title }));
    const sites = (o.marketing?.sites ?? []).map(x => {
        const a = accts.find(y => key(y.site) === key(x.name));
        const banned = o.bans?.[key(x.name)] && diffMinutes(s.clock.now, o.bans[key(x.name)]) > 0 ? o.bans[key(x.name)].slice(0, 10) : null;
        return { name: x.name, note: x.note, limitPerWeek: x.limitPerWeek ?? null, accounts: x.accounts !== false, account: a ?? null, banned, agent: (o.autoPromote ?? []).some(y => key(y) === key(x.name)) };
    });
    const live = s.live?.outlet === o.id;
    const ads = (o.marketing?.ads ?? []).map(a => ({ id: a.id, name: a.name, note: a.note, costCents: a.costCents, live: !!a.live, auto: (o.ads?.auto ?? []).includes(a.id),
        ready: a.live ? live && !(s.live.boost && diffMinutes(s.clock.now, s.live.boost.until) > 0) : releases.length > 0 }));
    const payFrom = s.accounts?.[o.ads?.account ?? o.payoutAccount];
    return {
        channels: channels.map(x => ({ id: x.id, name: x.name })), outlet: o.id, name: o.name, handle: o.handle,
        canPost: !!o.audience?.promoViews, releases, sites, accounts: accts,
        ads, adsOn: !!o.ads?.on, adAccount: payFrom ? { name: payFrom.name, cents: payFrom.cents } : null,
        traffic: r.bySite.slice(0, 8).map(x => ({ site: x.site, posts: x.posts, ads: x.ads, views: x.views, followers: x.followers, subs: x.subs, buys: x.buys, netCents: x.netCents, running: x.running })),
        spendCents: r.spendCents, adNetCents: r.adNetCents,
    };
}
