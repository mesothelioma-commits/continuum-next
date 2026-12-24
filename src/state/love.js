// v0.99.32 Love languages. Each person has the love languages they feel most loved by (receives)
// and the ones they show love in (gives), each in order, from the five: words of affirmation,
// quality time, acts of service, gifts and physical touch. With the Love languages pack on, the
// people present carry one short line of them, and the pack's rule says how that shapes what they
// do. Set by the campaign, the player or the NPC writer, never by the tracker. Pure.

import { charId, fail } from './model.js';

export const LOVE_KINDS = {
    words: 'words of affirmation',
    time: 'quality time',
    service: 'acts of service',
    gifts: 'gifts',
    touch: 'physical touch',
};

// Ways a model or a person may write a kind.
const ALIAS = [
    [/^(words?|affirm|affirmation|words of affirmation|compliments?|praise|verbal)/i, 'words'],
    [/^(quality ?time|time|together)/i, 'time'],
    [/^(acts?( of service)?|service|helping|doing)/i, 'service'],
    [/^(gifts?|receiving gifts|presents?|giving gifts)/i, 'gifts'],
    [/^(physical( touch)?|touch|affection)/i, 'touch'],
];

/** A kind id from a word or phrase, or null. */
export function loveKind(v) {
    const t = String(v ?? '').trim().toLowerCase().replace(/[_-]+/g, ' ');
    if (LOVE_KINDS[t]) return t;
    return ALIAS.find(([re]) => re.test(t))?.[1] ?? null;
}

/** A list of kinds (array or comma text), in order, no repeats, at most five. Unknown ones fail. */
export function loveList(v, field = 'receives') {
    const raw = Array.isArray(v) ? v : String(v ?? '').split(/[,;>]+|\bthen\b/);
    const out = [];
    for (const x of raw) {
        if (!String(x).trim()) continue;
        const k = loveKind(x) ?? fail(`${field}: "${String(x).trim()}" is not a love language (${Object.values(LOVE_KINDS).join(', ')})`);
        if (!out.includes(k)) out.push(k);
    }
    return out.slice(0, 5);
}

/** The pack's settings, or null when it is off. */
export const loveConfig = s => (s.loveConf?.on ? s.loveConf : null);

/** Someone's love languages, or null. */
export const loveOf = (s, id) => s.love?.[id] ?? null;

const names = list => list.map(k => LOVE_KINDS[k]).join(', ');

/** The prompt line for someone present, or null: "love: feels loved through …; shows it through …". */
export function loveLine(s, id) {
    if (!loveConfig(s)) return null;
    const l = loveOf(s, id);
    if (!l || !(l.receives?.length || l.gives?.length)) return null;
    return `love languages: ${[l.receives?.length && `feels most loved through ${names(l.receives)}`, l.gives?.length && `shows love through ${names(l.gives)}`].filter(Boolean).join('; ')}`;
}

export const LOVE_OPS = {
    /** { on? } — from the Love languages pack. */
    'love.config'(s, op) {
        const c = (s.loveConf ??= {});
        if (op.on != null) c.on = !!op.on;
    },
    /** { who, receives?, gives?, clear? } — by the campaign, the player or the NPC writer. */
    'love.set'(s, op, ctx) {
        if (ctx?.src === 'model') fail('Love languages are set by the campaign or by hand');
        const id = charId(s, op.who);
        if (op.clear) { if (s.love) delete s.love[id]; return; }
        const receives = op.receives != null ? loveList(op.receives, 'receives') : null;
        const gives = op.gives != null ? loveList(op.gives, 'gives') : null;
        if (!receives && !gives) fail('Give receives, gives or both');
        s.love ??= {};
        const l = { ...(s.love[id] ?? {}) };
        if (receives) l.receives = receives;
        if (gives) l.gives = gives;
        s.love[id] = l;
    },
};
