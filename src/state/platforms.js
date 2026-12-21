// Creator platforms (v0.76): platforms defined once (by a world, a campaign or a switchable pack)
// and switched on per chat. A definition is only a description; switching it on makes the outlet
// with its audience, promotion and fan settings, scaled by the chat's platform options.

import { fail, lookup, playerId } from './model.js';

export const PLATFORM_KINDS = ['subscription', 'clips', 'tube', 'cam'];
export const KIND_TEXT = {
    subscription: 'subscriptions and pay-per-view',
    clips: 'single videos only, no subscriptions',
    tube: 'free videos, paid by ads per view',
    cam: 'live shows paid in tips',
};
// The chat's options, as multipliers: audience speed, fees, fan activity.
export const PLATFORM_CONFIG = { speed: 1, fees: 1, fans: 1 };
const OUTLET_KEYS = ['feePct', 'holdHours', 'settleHour', 'minPayoutCents', 'priceCents', 'suggested', 'detail'];
// A campaign's own channel; its fans and marketing phrases are added to the platform's (lists by name replace the platform's).
const CHANNEL_KEYS = ['registered', 'handle', 'metrics', 'payoutAccount', 'phrases', 'postPhrases'];
const FAN_RATES = ['commentRate', 'dmPerSubDay', 'dmPerFollowerDay'];
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

/** The account a platform pays into when its channel names none: a business account, else the player's, else any. */
function payoutDefault(s) {
    const all = Object.values(s.accounts ?? {});
    const me = playerId(s);
    return (all.find(a => /business/i.test(a.name)) ?? all.find(a => a.owner && a.owner === me) ?? all[0])?.id ?? null;
}

/** Make (or retune) the outlet for one platform definition. */
function enable(s, d, OPS) {
    const cfg = { ...PLATFORM_CONFIG, ...(s.platformConfig ?? {}) };
    const ch = d.channel ?? {};
    const had = !!s.outlets?.[d.id];
    if (!had) {
        const out = {};
        for (const k of OUTLET_KEYS) if (d[k] !== undefined) out[k] = d[k];
        if (out.feePct != null) out.feePct = Math.min(60, Math.round(out.feePct * cfg.fees * 10) / 10);
        OPS['outlet.add'](s, {
            op: 'outlet.add', id: d.id, name: d.name, ...out,
            registered: !!ch.registered, handle: ch.handle ?? '', metrics: ch.metrics ?? {},
            payoutAccount: ch.payoutAccount ?? payoutDefault(s) ?? undefined,
        }, { src: 'campaign' });
        if (d.audience) OPS['audience.config'](s, { outlet: d.id, ...d.audience, discovery: (d.audience.discovery ?? 30) * cfg.speed, ...(d.audience.promoViews != null ? { promoViews: d.audience.promoViews * cfg.speed } : {}) }, { src: 'campaign' });
        const post = ch.postPhrases ?? d.marketing?.phrases?.post;
        // v0.77: the chat's fees setting scales ad prices too.
        const ads = d.marketing?.ads && cfg.fees !== 1 ? d.marketing.ads.map(a => ({ ...a, costCents: Math.max(100, Math.round(a.costCents * cfg.fees / 100) * 100) })) : d.marketing?.ads;
        if (d.marketing) OPS['marketing.config'](s, { outlet: d.id, ...d.marketing, ...(ads ? { ads } : {}), ...(post ? { phrases: { post } } : {}) }, { src: 'campaign' });
        if (d.fans) {
            const f = { ...d.fans, ...(ch.phrases ? { phrases: { ...(d.fans.phrases ?? {}), ...ch.phrases } } : {}) };
            for (const k of FAN_RATES) if (f[k] != null) f[k] *= cfg.fans;
            OPS['fans.config'](s, { outlet: d.id, ...f }, { src: 'campaign' });
        }
        if (ch.registered) s.outlets[d.id].registeredAt = s.clock.now;
    } else {
        // Already in the chat (an older chat made it from its campaign): the chat's options still apply.
        const o = s.outlets[d.id];
        if (cfg.fees !== 1) o.feePct = Math.min(60, Math.round(o.feePct * cfg.fees * 10) / 10);
        if (o.audience && cfg.speed !== 1) { o.audience.discovery *= cfg.speed; o.audience.promoViews *= cfg.speed; }
        if (o.fans && cfg.fans !== 1) for (const k of FAN_RATES) if (o.fans[k] != null) o.fans[k] *= cfg.fans;
        if (o.marketing?.ads && cfg.fees !== 1) for (const ad of o.marketing.ads) ad.costCents = Math.max(100, Math.round(ad.costCents * cfg.fees / 100) * 100);
    }
    const o = s.outlets[d.id];
    o.kind = d.kind;
    o.platform = true;
    for (const k of ['tube', 'cam']) if (d[k]) o[k] = structuredClone(d[k]); else delete o[k];
}

export const PLATFORM_OPS = {
    /**
     * A world, campaign or pack: a platform anyone in the setting could use. Nothing exists in the
     * story until a chat switches it on (platform.enable, from the Creator platforms pack).
     */
    'platform.define'(s, op, ctx, { OPS }) {
        if (ctx.src === 'model') fail('Platforms are defined by a world, a campaign or a pack');
        const id = String(op.id ?? '').trim();
        if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(id)) fail('id must be 2–41 lowercase letters, digits or dashes');
        if (!PLATFORM_KINDS.includes(op.kind)) fail(`kind must be one of: ${PLATFORM_KINDS.join(', ')}`);
        if (typeof op.name !== 'string' || !op.name.trim()) fail('Missing name');
        for (const k of ['audience', 'marketing', 'fans', 'tube', 'cam']) if (op[k] != null && !isObj(op[k])) fail(`${k} must be an object`);
        if (op.feePct != null && !(Number(op.feePct) >= 0 && Number(op.feePct) <= 100)) fail(`${op.name}: feePct must be a number from 0 to 100`);
        const d = { id, name: op.name.trim().slice(0, 80), kind: op.kind, on: op.on !== false };
        for (const k of [...OUTLET_KEYS, 'audience', 'marketing', 'fans', 'tube', 'cam', 'about']) if (op[k] !== undefined) d[k] = structuredClone(op[k]);
        d.channel = s.platformDefs?.[id]?.channel;
        // Check it by making it once on a copy: a bad setting fails here, not when a chat switches it on.
        const t = structuredClone(s);
        t.outlets = {};
        try { enable(t, d, OPS); } catch (e) { fail(`${d.name}: ${e.message}`); }
        (s.platformDefs ??= {})[id] = d;
    },
    /** A campaign or by hand: its own channel on a platform (registered, handle, numbers, payout account). */
    'platform.channel'(s, op, ctx) {
        if (ctx.src === 'model') fail('A channel on a platform is set up by the campaign or by hand');
        const d = s.platformDefs?.[op.platform] ?? fail(`Unknown platform "${op.platform}"`);
        const ch = { ...(d.channel ?? {}) };
        for (const k of CHANNEL_KEYS) if (op[k] !== undefined) ch[k] = structuredClone(op[k]);
        if (ch.payoutAccount && !lookup(s.accounts, ch.payoutAccount)) fail(`Unknown account "${ch.payoutAccount}"`);
        if (ch.metrics != null && !isObj(ch.metrics)) fail('metrics must be an object');
        if (ch.phrases != null && (!isObj(ch.phrases) || Object.values(ch.phrases).some(v => !Array.isArray(v) || v.some(x => typeof x !== 'string')))) fail('phrases must be an object of lists of text');
        if (ch.postPhrases != null && (!Array.isArray(ch.postPhrases) || ch.postPhrases.some(x => typeof x !== 'string'))) fail('postPhrases must be a list of text');
        d.channel = ch;
    },
    /** The chat's platform options (from the pack): audience speed, fees and fan activity, as multipliers. */
    'platform.config'(s, op, ctx) {
        if (ctx.src === 'model') fail('Platform options are set per chat');
        const c = (s.platformConfig ??= { ...PLATFORM_CONFIG });
        for (const k of Object.keys(PLATFORM_CONFIG)) {
            if (op[k] == null) continue;
            const v = Number(op[k]);
            if (!Number.isFinite(v) || v <= 0 || v > 10) fail(`${k} must be a number above 0 (up to 10)`);
            c[k] = v;
        }
    },
    /** Switch platforms on in this chat (from the pack's options). One already in the chat is kept as it is. */
    'platform.enable'(s, op, ctx, { OPS }) {
        if (ctx.src === 'model') fail('Platforms are switched on per chat');
        for (const id of [].concat(op.platforms ?? [])) {
            const d = s.platformDefs?.[id] ?? fail(`Unknown platform "${id}"`);
            enable(s, d, OPS);
        }
    },
};

/** The option key a chat uses to switch one platform on or off. */
export const platformKey = id => `platform-${id}`;

/** Which platforms a chat has on, from its options: a platform's own default when the chat has not chosen. */
export function enabledPlatforms(s, opts = {}) {
    return Object.values(s.platformDefs ?? {}).filter(d => opts[platformKey(d.id)] ?? d.on).map(d => d.id);
}

/** Platforms a chat cannot switch off: a channel is registered there or something is posted on it. */
export function lockedPlatforms(s) {
    return Object.values(s.outlets ?? {}).filter(o => o.registered || Object.values(s.projects ?? {}).some(p => p.release?.outlet === o.id)).map(o => o.id);
}
