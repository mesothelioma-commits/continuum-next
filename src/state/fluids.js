// Body fluids with amounts: what each character releases (from their profile), where it lands,
// how much is there and how wet it still is.
//
// fluid.set   (campaign or by hand) a character's profile for one kind: typical/low/high ml,
//             how fast it refills (recoverHours), whether a fuller bladder means more, how fast it dries.
// fluid.release  someone comes, squirts, leaks…: the amount comes from the profile (less soon
//             after the last time, more after a while; more with a full bladder), unless the
//             story states one. It lands as a mark that keeps its millilitres and dries over time;
//             more on the same spot adds up.

import { addMinutes, diffMinutes } from '../clock.js';
import { charId, fail, newId } from './model.js';
import { markTarget, marksOn, targetName } from './body.js';

// Own small hash (FNV-1a): this module loads early, before the history module.
const rnd = key => { let h = 2166136261; for (const ch of String(key)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return h / 2 ** 32; };
const KIND = /^[a-z][a-z0-9-]{1,23}$/;
const num = (v, name, min, max) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < min || n > max) fail(`${name} must be a number from ${min} to ${max}`);
    return n;
};
// Research-based amounts (ml) for a woman's releases, used when a campaign leaves them out (v0.46).
// - squirt: mostly diluted urine from the bladder; about 60 ml collected on average
//   (Salama et al. 2015, ultrasound, 7 women) and ~2 oz the most common survey answer (2013, 320 women);
//   30–150 ml is the usual reported range (Pastor 2013, systematic review).
// - climax-pee: urine at orgasm comes from the same bladder as the squirt, so it adds to it and stays smaller.
// - leak: no study measures leaks during sex; pad tests call 1–20 g over a whole day mild, so one slight
//   leak is a few drops to a teaspoon.
export const FLUID_REFERENCE = {
    squirt: { typical: 60, low: 25, high: 150, bladder: true },
    'climax-pee': { typical: 30, low: 10, high: 100, bladder: true },
    leak: { typical: 3, low: 1, high: 10, bladder: true },
};
const INSIDE = /\b(inside|in (?:her|his|their) (?:mouth|pussy|ass|throat))\b/i;
const round = ml => (ml >= 10 ? Math.round(ml) : Math.round(ml * 10) / 10);

export const FLUID_OPS = {
    'fluid.set'(s, op, ctx) {
        if (ctx?.src === 'model') fail('Body fluid profiles come from the campaign or by hand');
        const who = charId(s, op.who);
        const kind = String(op.kind ?? '').toLowerCase();
        if (!KIND.test(kind)) fail('kind is a short id like semen, squirt, leak');
        // Amounts left out come from the research-based reference for known kinds, else around typical.
        const ref = FLUID_REFERENCE[kind];
        if (op.typical == null && !ref) fail(`typical is needed for "${kind}" (known kinds with standard amounts: ${Object.keys(FLUID_REFERENCE).join(', ')})`);
        const typical = num(op.typical ?? ref.typical, 'typical', 0.1, 2000);
        const low = op.low != null ? num(op.low, 'low', 0, typical) : ref && ref.low <= typical ? ref.low : typical * 0.6;
        const high = op.high != null ? num(op.high, 'high', typical, 5000) : ref && ref.high >= typical ? ref.high : typical * 1.5;
        s.fluids ??= {};
        (s.fluids[who] ??= {})[kind] = {
            kind, typical, low, high,
            label: String(op.label ?? kind).slice(0, 40),
            ...(op.recoverHours != null ? { recoverHours: num(op.recoverHours, 'recoverHours', 0.5, 240) } : {}),
            ...(op.bladder ?? ref?.bladder ? { bladder: true } : {}),
            dryHours: op.dryHours != null ? num(op.dryHours, 'dryHours', 0.1, 72) : 3,
            ...(op.dries ? { dries: String(op.dries).slice(0, 40) } : {}),
            // How the prompt says it ("comes", "squirts", "leaks a little pee") and how often it happens.
            ...(op.verb ? { verb: String(op.verb).slice(0, 40) } : {}),
            ...(op.often ? { often: String(op.often).slice(0, 60) } : {}),
            last: s.fluids[who]?.[kind]?.last ?? null,
        };
    },
    /** Someone releases a fluid onto a person, thing or place. ml only when the story states it. */
    'fluid.release'(s, op, ctx) {
        const who = charId(s, op.who);
        const kind = String(op.kind ?? '').toLowerCase();
        const prof = s.fluids?.[who]?.[kind];
        if (!prof) fail(`${s.characters[who].name} has no "${kind}" profile`);
        const stated = op.ml != null && op.ml !== '' ? num(op.ml, 'ml', 0.1, 5000) : null;
        const ml = stated ?? expectedMl(s, who, kind);
        // Where it lands: a mark that keeps the amount (an untracked thing goes on the room, named).
        let on, where = String(op.where ?? '').slice(0, 80);
        try { on = markTarget(s, op.on); } catch (e) {
            if (!s.scene?.location || typeof op.on !== 'string' || !op.on.trim() || op.on.length > 60) throw e;
            on = { type: 'place', ref: s.scene.location };
            where = [op.on.trim(), where].filter(Boolean).join(', ');
        }
        s.marks ??= {};
        const what = prof.label;
        let m = marksOn(s, on.type, on.ref).find(x => x.what.toLowerCase() === what.toLowerCase() && x.where.toLowerCase() === where.toLowerCase());
        if (!m) {
            const id = newId(s.marks, `${targetName(s, on)} ${what}`.slice(0, 40));
            m = s.marks[id] = { id, on, what, where, at: s.clock.now, clearedBy: op.clearedBy ? [].concat(op.clearedBy).map(String) : ['wash'], expiresAt: null };
        }
        m.at = s.clock.now;
        m.fluid = { who, kind };
        (m.drops ??= []).push({ at: s.clock.now, ml: round(ml) });
        if (m.drops.length > 20) m.drops.splice(0, m.drops.length - 20);
        // Fluids dry by amount and stay until cleaned; inside someone, gone after about six hours.
        m.expiresAt = INSIDE.test(where) ? addMinutes(s.clock.now, 6 * 60) : null;
        prof.last = s.clock.now;
        (s.fluidLog ??= []).push({ at: s.clock.now, who, kind, ml: round(ml), mark: m.id, stated: stated != null });
        if (s.fluidLog.length > 30) s.fluidLog.splice(0, s.fluidLog.length - 30);
        return m.id;
    },
};
export const FLUID_MODEL_OPS = ['fluid.release'];

/** What someone would release now: the profile, with time since the last one and the bladder. */
export function expectedMl(s, who, kind, at = s.clock.now) {
    const p = s.fluids?.[who]?.[kind];
    if (!p) return null;
    // Spread around the typical amount, the same for the same moment (replays agree).
    const u = rnd(`${who}|${kind}|${at}`);
    let ml = u < 0.5 ? p.low + (p.typical - p.low) * Math.sqrt(u * 2) : p.high - (p.high - p.typical) * Math.sqrt((1 - u) * 2);
    if (p.recoverHours && p.last) {
        const h = Math.max(0, diffMinutes(p.last, at) / 60);
        const r = p.recoverHours;
        // A second time soon after is about half; it is back to usual after a day (for r = 24 h).
        ml *= h < r * 0.05 ? 0.55 : h < r * 0.15 ? 0.65 : h < r * 0.4 ? 0.8 : h < r ? 0.9 : h < r * 3 ? 1 : 1.15;
    }
    if (p.bladder) {
        const b = Number(s.meters?.[who]?.bladder ?? 30);
        ml *= 0.6 + 0.8 * Math.max(0, Math.min(100, b)) / 100;
    }
    return round(Math.max(0.1, Math.min(p.high * 1.3, ml)));
}

/** How a release compares with the person's usual, in words. */
export function amountWords(s, who, kind, ml) {
    const p = s.fluids?.[who]?.[kind];
    if (!p) return '';
    const r = ml / p.typical;
    return r < 0.45 ? 'much less than usual' : r < 0.8 ? 'less than usual' : r <= 1.2 ? 'about usual' : r <= 1.6 ? 'more than usual' : 'far more than usual';
}

/** Millilitres still wet on a mark, and in total. */
export function markWet(s, m, at = s.clock.now) {
    if (!m.drops?.length) return null;
    const p = m.fluid && s.fluids?.[m.fluid.who]?.[m.fluid.kind];
    const dry = (p?.dryHours ?? 3) * (m.on.type === 'char' ? 0.5 : 1);
    let total = 0, wet = 0;
    for (const d of m.drops) {
        total += d.ml;
        const h = Math.max(0, diffMinutes(d.at, at) / 60);
        wet += d.ml * Math.max(0, 1 - h / dry);
    }
    return { total: round(total), wet: round(wet) };
}

/** "a soaked patch, about 85 ml, still wet" — the amount and how wet it is now. */
export function wetText(s, m, at = s.clock.now) {
    const w = markWet(s, m, at);
    if (!w) return '';
    // Inside someone it does not dry: it stays, and slowly some leaks back out.
    if (INSIDE.test(m.where)) {
        const h = Math.max(0, diffMinutes(m.drops.at(-1).at, at) / 60);
        return `about ${w.total} ml inside${h >= 0.5 ? ', some of it leaking back out' : ''}`;
    }
    const skin = m.on.type === 'char';
    const p = m.fluid && s.fluids?.[m.fluid.who]?.[m.fluid.kind];
    if (w.wet < 0.5) return `about ${w.total} ml, now ${p?.dries ?? 'dried'}`;
    const lvl = skin
        ? (w.wet < 2 ? 'a trace' : w.wet < 8 ? 'a little, wet' : w.wet < 25 ? 'wet' : 'dripping')
        : (w.wet < 10 ? 'a damp spot' : w.wet < 40 ? 'a wet patch' : w.wet < 120 ? 'soaked' : 'drenched');
    return `${lvl}, about ${w.total} ml${w.wet < w.total * 0.7 ? `, partly dried (about ${w.wet} ml still wet)` : ''}`;
}

/** Physical-reality lines: what each person close to it would release right now. */
export function fluidNotes(s, ids) {
    const out = [];
    for (const who of ids) {
        const list = s.fluids?.[who];
        if (!list) continue;
        const arousal = Number(s.meters?.[who]?.arousal ?? 0);
        if (arousal < 70) continue;
        for (const p of Object.values(list)) {
            if (p.kind === 'pee') continue;
            const ml = expectedMl(s, who, p.kind);
            const since = p.last ? Math.round(diffMinutes(p.last, s.clock.now) / 60) : null;
            out.push(`If ${s.characters[who].name} ${p.verb ?? `releases ${p.label}`} now${p.often ? ` (${p.often})` : ''}: about ${ml} ml of ${p.label} (${amountWords(s, who, p.kind, ml)}; typical ${p.typical} ml, range ${p.low}–${p.high}${since != null ? `; last time ${since < 1 ? 'under an hour' : `${since} h`} ago` : ''}). Show that much, where it lands.`);
        }
    }
    return out;
}

/** The latest releases (last ten story minutes), for the reply to show as they were. */
export function justReleased(s, ids) {
    return (s.fluidLog ?? []).filter(e => ids.has(e.who) && diffMinutes(e.at, s.clock.now) <= 10).map(e => {
        const m = s.marks?.[e.mark];
        const p = s.fluids?.[e.who]?.[e.kind];
        return `${s.characters[e.who]?.name} released about ${e.ml} ml of ${p?.label ?? e.kind} (${amountWords(s, e.who, e.kind, e.ml)})${m ? ` onto ${targetName(s, m.on)}${m.where ? ` (${m.where})` : ''}` : ''}`;
    });
}
