// Businesses in the world: a tattoo studio, a café, a lingerie shop. Naming one in a reply
// to a fan, or on a release, tells people who to look up; the business itself never sees
// the site and never answers there. Some of the people told actually go: weeks later they
// get work done and mention where they saw it. Those are referrals. Enough of them unlock
// the perks the campaign sets (a free touch-up, a discount); the business lets its client
// know by text, and the perk applies when the characters pay there.
//
// Everything is seeded by ids, so a chat replays exactly.

import { addMinutes, diffMinutes } from '../clock.js';
import { hash } from './history.js';
import { charId, fail, lookup, newId } from './model.js';

const rnd = key => parseInt(hash(String(key)), 36) / 2 ** 53;
const between = (lo, hi, key) => lo + (hi - lo) * rnd(key);
const usd = c => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
const str = (v, name, max = 200) => {
    const t = String(v ?? '').trim();
    if (!t) fail(`Missing ${name}`);
    return t.slice(0, max);
};

// Who acts on a name. askConvert: share of fans who asked and were told who really go;
// viewerRate: share of a tagged release's later viewers who go; delayDays: how long until
// they do (booking, saving up, the appointment itself).
export const BUSINESS_DEFAULTS = { askConvert: 0.25, viewerRate: 0.0015, delayDays: [7, 42] };
const knob = (b, k) => b[k] ?? BUSINESS_DEFAULTS[k];

function biz(s, ref) {
    const id = lookup(s.businesses ?? {}, ref);
    if (id) return s.businesses[id];
    const low = String(ref ?? '').toLowerCase().replace(/^@/, '');
    const hit = Object.values(s.businesses ?? {}).find(b => (b.handle ?? '').toLowerCase().replace(/^@/, '') === low || (b.person ?? '').toLowerCase() === low);
    return hit ?? fail(`Unknown business "${ref}"`);
}

function tiersOf(op) {
    if (op.tiers == null) return undefined;
    if (!Array.isArray(op.tiers)) fail('tiers must be a list of {at, text, pct}');
    return op.tiers.map(t => {
        const at = Math.round(Number(t.at));
        if (!(at > 0)) fail('Each tier needs "at": referrals needed');
        const pct = t.pct == null ? 0 : Number(t.pct);
        if (!(pct >= 0 && pct <= 100)) fail('pct must be 0–100');
        return { at, text: str(t.text, 'tier text', 200), pct, ...(t.uses ? { uses: Math.max(1, Math.round(t.uses)) } : {}) };
    }).sort((a, b) => a.at - b.at);
}

/** The outlet (platform) a tag happened on, and the release it is about. */
function tagTarget(s, op) {
    if (op.project) {
        const pid = lookup(s.projects ?? {}, op.project) ?? fail(`Unknown project "${op.project}"`);
        const p = s.projects[pid];
        if (!p.release) fail(`"${p.title}" is not released`);
        return { outlet: s.outlets[p.release.outlet], project: p, item: null };
    }
    const ref = String(op.item ?? '').trim();
    if (!ref) fail('Say what is tagged: item (a comment or message id) or project (a release)');
    for (const o of Object.values(s.outlets ?? {})) {
        const x = [...(o.comments ?? []), ...(o.inbox ?? [])].find(y => y.id === ref);
        if (x) return { outlet: o, project: x.project ? s.projects?.[x.project] : null, item: x };
    }
    fail(`Nothing matching "${ref}"`);
}

export const BUSINESS_OPS = {
    /** A business in the world. Perks (tiers) and rates are set by the campaign or by hand. */
    'business.add'(s, op, ctx) {
        const name = str(op.name, 'name', 80);
        s.businesses ??= {};
        if (lookup(s.businesses, name)) fail(`"${name}" already exists`);
        if (ctx.src === 'model' && (op.tiers || op.askConvert != null || op.viewerRate != null)) fail('Perks and rates are set by the campaign or by hand');
        const id = op.id ? String(op.id) : newId(s.businesses, name);
        const client = op.client ? charId(s, op.client) : (Object.values(s.characters).find(c => c.player)?.id ?? null);
        s.businesses[id] = {
            id, name, kind: op.kind ? str(op.kind, 'kind', 60) : 'business',
            handle: op.handle ? '@' + String(op.handle).replace(/^@/, '').slice(0, 40) : null,
            person: op.person ? str(op.person, 'person', 60) : null,
            about: op.about ? str(op.about, 'about', 300) : '',
            place: op.place ? (lookup(s.places, op.place) ?? null) : null,
            knownBy: op.knownBy ? [].concat(op.knownBy).map(x => charId(s, x)) : ['all'],
            client,
            ...(op.owner ? { owner: charId(s, op.owner) } : {}),
            ...(op.askConvert != null ? { askConvert: Math.min(1, Math.max(0, Number(op.askConvert))) } : {}),
            ...(op.viewerRate != null ? { viewerRate: Math.min(1, Math.max(0, Number(op.viewerRate))) } : {}),
            tiers: tiersOf(op) ?? [],
            referrals: 0, told: 0, tags: [], leads: [], perks: [],
        };
        return id;
    },
    'business.set'(s, op, ctx) {
        const b = biz(s, op.business);
        if (ctx.src === 'model') {
            // The story may name the person (the artist) once it is established; nothing else.
            if (Object.keys(op).some(k => !['op', '_src', 'src', 'business', 'person'].includes(k))) fail('Business details are set by the campaign or by hand');
        }
        for (const k of ['name', 'kind', 'person', 'about']) if (op[k] !== undefined) b[k] = str(op[k], k, k === 'about' ? 300 : 80);
        if (op.owner !== undefined) { if (op.owner) b.owner = charId(s, op.owner); else delete b.owner; }
        if (op.handle !== undefined) b.handle = op.handle ? '@' + String(op.handle).replace(/^@/, '').slice(0, 40) : null;
        if (op.client !== undefined) b.client = op.client ? charId(s, op.client) : null;
        if (op.knownBy !== undefined) b.knownBy = op.knownBy ? [].concat(op.knownBy).map(x => (x === 'all' ? 'all' : charId(s, x))) : ['all'];
        if (op.tiers !== undefined) b.tiers = tiersOf(op) ?? [];
        if (op.referrals !== undefined) b.referrals = Math.max(0, Math.round(Number(op.referrals)) || 0);
        if (op.remove) delete s.businesses[b.id];
    },
    /**
     * They name a business in a reply to a fan (item) or on a release (project). The business
     * is not notified; the fan now knows who to look up. A fan told twice counts once.
     */
    'business.tag'(s, op) {
        const b = biz(s, op.business);
        const { outlet, project, item } = tagTarget(s, op);
        if (!outlet) fail('That is not on a platform');
        if (item) {
            if (b.tags.some(t => t.item === item.id)) fail(`${b.name} is already named there`);
            (item.tags ??= []).push(b.id);
        } else {
            if (b.tags.some(t => t.project === project.id && !t.item)) fail(`${b.name} is already named on "${project.title}"`);
            (project.release.tags ??= []).push(b.id);
        }
        const k = `${b.id}|${item?.id ?? project.id}`;
        b.tags.push({ at: s.clock.now, outlet: outlet.id, item: item?.id ?? null, project: item ? null : project.id, views0: item ? 0 : (project.views ?? 0), seen: 0 });
        if (b.tags.length > 300) b.tags.shift();
        // A fan who asked: told once, and decides now (seeded) whether they will really go.
        if (item?.user && !b.leads.some(l => l.user === item.user)) {
            b.told += 1;
            if (rnd(k + 'go') < knob(b, 'askConvert')) addLead(b, item.user, s.clock.now, k);
        }
        return b.id;
    },
    /**
     * They pay a business for something (a tattoo). The best unused perk applies: a discount
     * lowers the price, a free one makes it cost nothing. Money leaves the account.
     */
    'business.buy'(s, op, ctx, { OPS }) {
        const b = biz(s, op.business);
        const what = str(op.what, 'what', 120);
        const price = Math.round(Number(op.priceCents));
        if (!(price >= 0)) fail('priceCents must be 0 or more');
        const perk = op.perk === false ? null : openPerks(b)[0] ?? null;
        const pay = perk ? Math.round(price * (1 - perk.pct / 100)) : price;
        if (pay > 0) {
            if (!op.account) fail('Say which account pays (account)');
            OPS['money.tx'](s, { account: op.account, cents: -pay, memo: `${b.name}: ${what}${perk ? ` (${perk.text})` : ''}` }, ctx);
        }
        if (perk) { perk.uses -= 1; if (perk.uses <= 0) perk.usedAt = s.clock.now; }
        (b.bought ??= []).push({ at: s.clock.now, what, priceCents: price, paidCents: pay, perk: perk?.text ?? null });
        return `${what}: ${usd(pay)}${perk ? ` with ${perk.text}` : ''}`;
    },
};
export const BUSINESS_MODEL_OPS = ['business.add', 'business.set', 'business.tag', 'business.buy'];

function addLead(b, user, at, k) {
    const goAt = addMinutes(at, Math.round(between(...BUSINESS_DEFAULTS.delayDays, k + 'when') * 24 * 60));
    b.leads.push({ user, goAt, done: false });
    if (b.leads.length > 500) b.leads.splice(0, b.leads.findIndex(l => !l.done) > 0 ? 1 : 0);
}

/** Unused perks, best discount first. */
export function openPerks(b) {
    return (b.perks ?? []).filter(p => p.uses > 0).sort((a, c) => c.pct - a.pct);
}

/**
 * Story time passes, in the background: viewers of tagged releases look the business up,
 * people who decided to go get their work done (each one a referral), and when a perk tier
 * is reached the business texts its client, the way a shop would.
 */
export function simulateBusinesses(s, from, to) {
    for (const b of Object.values(s.businesses ?? {})) {
        // Viewers of a tagged release: views gained since the tag, a few of whom go.
        for (const t of b.tags) {
            if (!t.project) continue;
            const views = Math.max(0, (s.projects?.[t.project]?.views ?? 0) - t.views0);
            const goers = Math.floor(views * knob(b, 'viewerRate'));
            for (let n = t.seen; n < goers; n++) { b.told += 1; addLead(b, null, to, `${b.id}|${t.project}|v${n}`); }
            t.seen = Math.max(t.seen, goers);
        }
        let came = 0;
        for (const l of b.leads) if (!l.done && diffMinutes(l.goAt, to) >= 0) { l.done = true; came += 1; }
        if (!came) continue;
        const before = b.referrals;
        b.referrals += came;
        for (const tier of b.tiers ?? []) {
            if (tier.at > before && tier.at <= b.referrals && !b.perks.some(p => p.at === tier.at)) {
                b.perks.push({ at: tier.at, text: tier.text, pct: tier.pct, uses: tier.uses ?? 1, unlocked: to });
                textClient(s, b, to, `Hey, ${tier.at} people have booked with me now saying they saw my work on you in your videos. Thank you 🖤 So ${tier.text} is yours, just mention it next time you come in.`);
            }
        }
    }
}

/** The business texts its client (a phone text, not the site). */
function textClient(s, b, at, body) {
    if (!b.client || !s.characters[b.client]) return;
    const from = b.person ? `${b.person} (${b.name})` : b.name;
    (s.texts ??= []).push({ id: `${b.id}-perk-${b.perks.length}`, from, to: b.client, text: body, at, read: false });
    if (s.texts.length > 200) s.texts.splice(0, s.texts.length - 200);
}

/** Prompt lines: businesses the characters know, and what naming them has earned so far. */
export function businessLines(s) {
    const lines = [];
    for (const b of Object.values(s.businesses ?? {})) {
        const who = b.knownBy?.includes('all') ? '' : ` (known to ${b.knownBy.map(id => s.characters[id]?.name.split(' ')[0]).filter(Boolean).join(' and ')})`;
        const bits = [`${b.name}${b.kind ? `, ${b.kind}` : ''}${b.person ? `, ${b.person}` : ''}${b.handle ? `, ${b.handle}` : ''}${who}${b.about ? `: ${b.about.replace(/\.$/, '')}` : ''}`];
        if (b.tags.length) bits.push(`named to fans ${b.tags.length} time${b.tags.length === 1 ? '' : 's'}; the business never sees the site`);
        const perks = openPerks(b);
        if (perks.length) bits.push(`earned from clients they sent, not used yet: ${perks.map(p => p.text).join('; ')}`);
        lines.push(`- ${bits.join('. ')}.`);
    }
    return lines;
}
