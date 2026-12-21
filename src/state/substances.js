// Substances (v0.72): what people drink, smoke or take, and how it plays out over time.
//
// A pack or campaign defines each substance (substance.define): its forms (a beer, a joint, an
// edible) with how much each counts and how long it takes to come on, how fast the body clears it,
// its levels, its after-effects (a hangover, a comedown), how tolerance builds, and what it does
// mixed with another. The tracker reports each use (substance.use). The engine works out each
// person's level from there: a dose rises over its onset time, the body clears it as it goes, and
// the level is kept in a meter of the same id so rules, buttons and the meter display all work.
// Tolerance shifts which level a reading feels like; it builds with use and fades with breaks.

import { addMinutes, diffMinutes, isTime } from '../clock.js';
import { charId, fail, lookup } from './model.js';

const STEP = 5; // minutes per simulation step
const TOL_DELAY = 6 * 60; // minutes before a use adds to tolerance
const str = (v, what, max, optional = false) => {
    if (v == null || v === '') { if (optional) return undefined; fail(`Missing ${what}`); }
    if (typeof v !== 'string') fail(`${what} must be text`);
    return v.trim().slice(0, max);
};
const num = (v, what, min = 0, max = 1e6) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < min || n > max) fail(`${what} must be a number from ${min} to ${max}`);
    return n;
};
const ID = /^[a-z0-9][a-z0-9-]{0,47}$/;
const r2 = v => Math.round(v * 100) / 100;

function bands(list, what) {
    if (list == null) return [];
    if (!Array.isArray(list)) fail(`${what} must be a list`);
    return list.slice(0, 12).map(b => ({ atLeast: num(b.atLeast, `${what} atLeast`, 0, 1e4), text: str(b.text, `${what} text`, 300) })).sort((a, b) => a.atLeast - b.atLeast);
}


/** Find a substance and form from { substance?, form? }: a form's id or name alone is enough. */
export function resolveUse(s, op) {
    const subs = s.substances ?? {};
    if (op.substance != null) {
        const sid = lookup(subs, op.substance) ?? fail(`Unknown substance "${op.substance}" (one of: ${Object.keys(subs).join(', ') || 'none'})`);
        const sub = subs[sid];
        if (op.form == null) return { sub, form: Object.values(sub.forms)[0] };
        const fid = lookup(sub.forms, op.form) ?? fail(`${sub.name} has no form "${op.form}" (one of: ${Object.keys(sub.forms).join(', ')})`);
        return { sub, form: sub.forms[fid] };
    }
    if (op.form == null) fail('Give substance or form');
    for (const sub of Object.values(subs)) {
        const fid = lookup(sub.forms, op.form);
        if (fid) return { sub, form: sub.forms[fid] };
    }
    fail(`Unknown form "${op.form}" (forms: ${Object.values(subs).flatMap(x => Object.keys(x.forms)).join(', ') || 'none'})`);
}

/** A substance by name or id; one not defined yet is accepted by id when `defined` is not required. */
function substanceRef(s, ref, defined) {
    const sid = lookup(s.substances ?? {}, ref);
    if (sid) return sid;
    const id = String(ref ?? '').trim().toLowerCase();
    if (defined || !ID.test(id)) fail(`Unknown substance "${ref}" (one of: ${Object.keys(s.substances ?? {}).join(', ') || 'none yet'})`);
    return id;
}

const rec = (s, who, sid) => (((s.intake ??= {})[who] ??= {})[sid] ??= { pending: [], tol: 0, peak: 0 });


function raise(s, who, sub, r, amount) {
    const m = (s.meters[who] ??= {});
    const v = Math.min(sub.max, (m[sub.id] ?? 0) + amount);
    m[sub.id] = r2(v);
    if (v > r.peak) r.peak = r2(v);
    if (v > 0) delete r.after;
}



/** Where a person can reach a stash: on them, at their place, or on someone there with them. */
function reachable(s, who) {
    const loc = s.characters[who]?.location;
    const near = new Set(Object.values(s.characters).filter(c => loc && c.location === loc).map(c => c.id));
    return Object.values(s.items).filter(i => i.stash && i.stash.left > 0).map(i => {
        const h = i.holder;
        const rank = h?.type === 'carried' && h.ref === who ? 0 : h?.type === 'place' && h.ref === loc ? 1 : h?.type === 'carried' && near.has(h.ref) ? 2 : -1;
        return { i, rank };
    }).filter(x => x.rank >= 0);
}

/** Take a use from the nearest open stash it can come from; nothing near (a bar, a friend's): nothing taken. */
function draw(s, who, sub, form, amount) {
    const fits = reachable(s, who).filter(({ i }) => i.stash.substance === sub.id && sub.stashes?.[i.stash.id]?.forms.includes(form.id))
        .sort((a, b) => a.rank - b.rank || a.i.stash.left - b.i.stash.left);
    let left = amount;
    for (const { i } of fits) {
        if (left <= 0) break;
        const take = Math.min(left, i.stash.left);
        i.stash.left = r2(i.stash.left - take);
        left = r2(left - take);
        if (i.stash.left <= 0.01) { i.stash.left = 0; i.condition = 'empty'; }
    }
}

/** "2 of 5 glasses left" for an item's label (render.js). */
export function stashLabel(s, it) {
    const st = it.stash && s.substances?.[it.stash.substance]?.stashes?.[it.stash.id];
    if (!st || !s.substanceConfig?.supply) return '';
    if (it.stash.left <= 0) return 'empty';
    const sub = s.substances[it.stash.substance];
    const n = it.stash.left;
    return `about ${n >= 10 ? Math.round(n) : Math.round(n * 2) / 2} ${sub.unit || 'uses'} left`;
}

export const SUBSTANCE_OPS = {
    /**
     * { id, name, unit?, max?, describe?, clearPerHour? | halfLifeMin?, bands, forms: [{ id, name,
     *   amount, onsetMin?, effects?: { meter: delta } }], after?: [{ peakAtLeast, hours, text }],
     *   tolerance?: { perUse, max, fadeDays, text? }, mixes?: [{ with, text }] }
     */
    'substance.define'(s, op, ctx, { OPS }) {
        if (ctx.src === 'model') fail('Substances are defined by a pack, the campaign or by hand');
        const id = str(op.id, 'id', 48);
        if (!ID.test(id)) fail('id: lowercase letters, digits and dashes');
        const name = str(op.name, 'name', 60);
        const max = op.max != null ? num(op.max, 'max', 1, 1e4) : 20;
        if ((op.clearPerHour == null) === (op.halfLifeMin == null)) fail('Give either clearPerHour (cleared at a steady rate, like alcohol) or halfLifeMin (half gone every so often)');
        const clearPerHour = op.clearPerHour != null ? num(op.clearPerHour, 'clearPerHour', 0.001, 1e4) : undefined;
        const halfLifeMin = op.halfLifeMin != null ? num(op.halfLifeMin, 'halfLifeMin', 1, 1e5) : undefined;
        if (!Array.isArray(op.forms) || !op.forms.length) fail('forms: at least one way to take it ({ id, name, amount })');
        const forms = {};
        for (const f of op.forms.slice(0, 20)) {
            const fid = str(f.id, 'form id', 48);
            if (!ID.test(fid)) fail(`form id "${fid}": lowercase letters, digits and dashes`);
            const effects = {};
            for (const [m, d] of Object.entries(f.effects ?? {})) effects[String(m).slice(0, 48)] = num(d, `${fid} effect on ${m}`, -1e4, 1e4);
            forms[fid] = {
                id: fid, name: str(f.name, 'form name', 60), amount: num(f.amount, `${fid} amount`, 0.01, 1e4),
                onsetMin: f.onsetMin != null ? num(f.onsetMin, `${fid} onsetMin`, 0, 24 * 60) : 0,
                ...(Object.keys(effects).length ? { effects } : {}),
            };
        }
        const after = (op.after ?? []).slice(0, 6).map(a => ({ peakAtLeast: num(a.peakAtLeast, 'after-effect peakAtLeast', 0, 1e4), hours: num(a.hours, 'after-effect length in hours', 0.1, 24 * 7), text: str(a.text, 'after-effect text', 300) })).sort((a, b) => a.peakAtLeast - b.peakAtLeast);
        const t = op.tolerance;
        const tolerance = t ? { perUse: num(t.perUse, 'tolerance perUse', 0, 10), max: num(t.max ?? 1, 'tolerance max', 0, 10), fadeDays: num(t.fadeDays ?? 14, 'tolerance fadeDays', 0.5, 365), text: str(t.text, 'tolerance text', 200, true) ?? '' } : null;
        const mixes = (op.mixes ?? []).slice(0, 10).map(m => ({ with: str(m.with, 'mix with', 48), text: str(m.text, 'mix text', 300) }));
        // v0.75: what it comes in (a bottle, an eighth), and cravings for a regular who goes without.
        const stashes = {};
        for (const x of (op.stashes ?? []).slice(0, 10)) {
            const sid = str(x.id, 'stash id', 48);
            if (!ID.test(sid)) fail(`stash id "${sid}": lowercase letters, digits and dashes`);
            const fs = (x.forms ?? Object.keys(forms)).map(f => (forms[f] ? f : fail(`stash ${sid}: no form "${f}"`)));
            stashes[sid] = { id: sid, name: str(x.name, 'stash name', 60), holds: num(x.holds, `${sid} holds`, 0.1, 1e4), forms: fs, ...(x.cents != null ? { cents: Math.round(num(x.cents, `${sid} cents`, 0, 1e7)) } : {}) };
        }
        const cravings = (op.cravings ?? []).slice(0, 4).map(c => ({ afterHours: num(c.afterHours, 'craving afterHours', 0.25, 24 * 30), text: str(c.text, 'craving text', 300) })).sort((a, b) => a.afterHours - b.afterHours);
        const dependentAt = op.dependentAt != null ? num(op.dependentAt, 'dependentAt', 0, 10) : null;
        if (cravings.length && (dependentAt == null || !t)) fail('cravings need dependentAt and tolerance: they come to regulars, whose tolerance shows it');
        const def = {
            id, name, unit: str(op.unit, 'unit', 20, true) ?? '', max, describe: str(op.describe, 'describe', 300, true) ?? '',
            ...(clearPerHour ? { clearPerHour } : { halfLifeMin }), bands: bands(op.bands, 'bands'), forms, after, tolerance, mixes,
            stashes, cravings, ...(dependentAt != null ? { dependentAt } : {}),
        };
        // Validate all, then write: the level lives in a meter of the same id (no decay: clearing is ours).
        OPS['meter.define'](s, { id, name, min: 0, max, unit: def.unit, describe: def.describe || `${name}; changed only through substance.use` }, { src: 'campaign' });
        s.meterDefs[id].substance = true;
        (s.substances ??= {})[id] = def;
        return id;
    },
    /** { who, substance?, form?, count? } the story shows someone drink, smoke or take something. */
    'substance.use'(s, op, ctx, { OPS }) {
        const who = charId(s, op.who);
        const { sub, form } = resolveUse(s, op);
        const count = op.count != null ? num(op.count, 'count', 0.1, 50) : 1;
        const effects = Object.entries(form.effects ?? {}).filter(([m]) => s.meterDefs[m]);
        const r = rec(s, who, sub.id);
        const amount = form.amount * count;
        if (form.onsetMin > 0) r.pending.push({ amount, at: s.clock.now, onsetMin: form.onsetMin, done: 0, form: form.id });
        else raise(s, who, sub, r, amount);
        r.lastUse = s.clock.now;
        // Tolerance is what earlier use did: tonight's drinks count from about six hours on, not tonight.
        if (sub.tolerance) (r.tolNext ??= []).push({ gain: sub.tolerance.perUse * amount, at: s.clock.now });
        for (const [m, d] of effects) OPS['meter.add'](s, { meter: m, owner: who, delta: d * count }, { src: 'campaign' });
        if (s.substanceConfig?.supply) draw(s, who, sub, form, amount);
    },
    /** { stash, who?, count?, at? } someone gets a bottle, an eighth, a pack: carried by who, or left at a place. */
    'substance.stock'(s, op, ctx, { OPS }) {
        if (!s.substanceConfig?.supply) fail('Supply is not tracked in this chat (switch it on in the pack\u2019s options)');
        const all = Object.values(s.substances ?? {}).flatMap(x => Object.values(x.stashes ?? {}).map(st => ({ sub: x, st })));
        const hit = all.find(x => x.st.id === String(op.stash ?? '').toLowerCase()) ?? all.find(x => x.st.name.toLowerCase() === String(op.stash ?? '').toLowerCase())
            ?? fail(`Unknown stash "${op.stash}" (one of: ${all.map(x => x.st.id).join(', ') || 'none'})`);
        const who = op.who != null ? charId(s, op.who) : null;
        if (!who && op.at == null) fail('Give who (it is with them) or at (a place)');
        const count = op.count != null ? Math.round(num(op.count, 'count', 1, 20)) : 1;
        const ids = [];
        for (let i = 0; i < count; i++) {
            const id = OPS['item.add'](s, { name: hit.st.name, kind: 'supply', ...(who ? { owner: who } : {}), ...(op.at != null ? { at: op.at } : { carriedBy: who }) }, { src: 'campaign' });
            s.items[id].stash = { substance: hit.sub.id, id: hit.st.id, left: hit.st.holds };
            ids.push(id);
        }
        return ids[0];
    },
    /** { who, substance, level?, tolerance?, clear? } a correction by hand. */
    'substance.set'(s, op, ctx) {
        if (ctx.src === 'model') fail('Substance levels are corrected by hand');
        const who = charId(s, op.who);
        // v0.75.1: tolerance and last use may be set before a pack defines the substance (a campaign's
        // start runs before the chat's switchable packs); they wait, unused, until it is defined.
        const sid = substanceRef(s, op.substance, op.level != null || op.clear);
        const sub = s.substances?.[sid];
        const level = op.level != null ? num(op.level, 'level', 0, sub.max) : null;
        const tol = op.tolerance != null ? num(op.tolerance, 'tolerance', 0, sub?.tolerance?.max ?? 10) : null;
        const last = op.lastUse == null ? null : op.lastUse === 'now' ? s.clock.now : (isTime(op.lastUse) ? String(op.lastUse) : fail('lastUse is "now" or a time like 2026-10-05T20:00'));
        const r = rec(s, who, sid);
        if (op.clear) { r.pending = []; delete r.after; r.peak = 0; (s.meters[who] ??= {})[sid] = 0; }
        if (level != null) { (s.meters[who] ??= {})[sid] = level; r.peak = level; }
        if (tol != null) r.tol = tol;
        if (last) r.lastUse = last;
    },
    /** { afterScale?, supply?, cravings? } how hard after-effects hit (0 none, 1 as defined, 2 double), and the optional parts. */
    'substance.config'(s, op, ctx) {
        if (ctx.src === 'model') fail('Substance settings come from a pack, the campaign or by hand');
        const c = { ...(s.substanceConfig ?? {}) };
        if (op.afterScale != null) c.afterScale = num(op.afterScale, 'afterScale', 0, 3);
        for (const k of ['supply', 'cravings']) if (op[k] != null) {
            if (typeof op[k] !== 'boolean') fail(`${k} must be true or false`);
            c[k] = op[k];
        }
        s.substanceConfig = c;
    },
    /** { who, substance, text } how this person is on it (campaign or by hand). */
    'substance.profile'(s, op, ctx) {
        if (ctx.src === 'model') fail('How someone is on a substance is set by the campaign or by hand');
        const who = charId(s, op.who);
        const sid = substanceRef(s, op.substance, false);
        const t = str(op.text, 'text', 500, true);
        const p = ((s.substanceProfiles ??= {})[who] ??= {});
        if (t) p[sid] = t; else delete p[sid];
    },
};
export const SUBSTANCE_MODEL_OPS = ['substance.use', 'substance.stock'];

/** Time passes: doses come on, the body clears them, after-effects start and end, tolerance fades. */
export function runSubstances(s, from, to) {
    const subs = s.substances;
    if (!subs) return;
    const mins = diffMinutes(from, to);
    if (mins <= 0) return;
    // Everyone with a level (a meter.add by hand or from an older button counts too) or a record.
    for (const sub of Object.values(subs)) for (const [who, m] of Object.entries(s.meters)) if ((m?.[sub.id] ?? 0) > 0 && s.characters[who]) rec(s, who, sub.id);
    for (const [who, all] of Object.entries(s.intake ?? {})) {
        for (const [sid, r] of Object.entries(all)) {
            const sub = subs[sid];
            if (!sub) continue;
            const m = (s.meters[who] ??= {});
            if ((m[sid] ?? 0) > r.peak) r.peak = r2(m[sid]);
            const floor = sub.clearPerHour ? 0.005 : Math.min(0.1, (sub.bands[0]?.atLeast ?? 0.2) / 2);
            let t = from;
            for (let left = mins; left > 0;) {
                const level = m[sid] ?? 0;
                // Nothing in the body and nothing coming on: the rest of the span is quiet.
                if (level <= 0 && !r.pending.length) break;
                const step = Math.min(STEP, left);
                const next = addMinutes(t, step);
                for (const p of r.pending) {
                    const frac = Math.min(1, Math.max(0, diffMinutes(p.at, next) / p.onsetMin));
                    const add = p.amount * frac - p.done;
                    if (add > 0) { raise(s, who, sub, r, add); p.done += add; }
                }
                r.pending = r.pending.filter(p => p.done < p.amount - 1e-9);
                const cur = m[sid] ?? 0;
                const cleared = sub.clearPerHour ? cur - sub.clearPerHour * step / 60 : cur * 0.5 ** (step / sub.halfLifeMin);
                // Unrounded while stepping (rounding every 5 minutes would drift); rounded once below.
                // A half-life never quite reaches zero: below half the first level it is gone.
                m[sid] = Math.max(0, cleared < floor ? 0 : cleared);
                if (m[sid] <= 0 && !r.pending.length && r.peak > 0) {
                    const a = [...sub.after].reverse().find(x => r.peak >= x.peakAtLeast);
                    const scale = s.substanceConfig?.afterScale ?? 1;
                    if (a && scale > 0) r.after = { text: a.text, until: addMinutes(next, Math.round(a.hours * 60 * scale)), from: next };
                    r.peak = 0;
                }
                t = next; left -= step;
            }
            if (typeof m[sid] === 'number') m[sid] = r2(m[sid]);
            if (r.after && diffMinutes(r.after.until, to) >= 0) delete r.after;
            if (r.tol && sub.tolerance) r.tol = r2(r.tol * 0.5 ** (mins / (sub.tolerance.fadeDays * 24 * 60)));
            if (r.tolNext?.length && sub.tolerance) {
                const due = r.tolNext.filter(x => diffMinutes(x.at, to) >= TOL_DELAY);
                // Each gain has been fading since it arrived (a long time skip spans both).
                const fade = x => 0.5 ** ((diffMinutes(x.at, to) - TOL_DELAY) / (sub.tolerance.fadeDays * 24 * 60));
                if (due.length) r.tol = r2(Math.min(sub.tolerance.max, r.tol + due.reduce((a, x) => a + x.gain * fade(x), 0)));
                r.tolNext = r.tolNext.filter(x => !due.includes(x));
            }
        }
    }
}

/** The level as it feels, after tolerance. */
export function feltLevel(s, who, sid) {
    const v = s.meters[who]?.[sid] ?? 0;
    const tol = s.intake?.[who]?.[sid]?.tol ?? 0;
    return v / (1 + tol);
}

export function bandOf(sub, felt) {
    return [...sub.bands].reverse().find(b => felt >= b.atLeast) ?? null;
}

/** Short reading for the character line: "drunk" (or nothing when sober). */
export function substanceReadings(s, who) {
    const out = [];
    for (const sub of Object.values(s.substances ?? {})) {
        const b = bandOf(sub, feltLevel(s, who, sub.id));
        if (b) out.push(b.text);
        const after = s.intake?.[who]?.[sub.id]?.after;
        if (after && !b) out.push(after.text);
    }
    return out;
}

/** The "Under the influence" block: what is coming on, mixes, after-effects, and how each person is on it. */
export function substanceLines(s, people, fmtTime = t => t) {
    const out = [];
    const subs = s.substances ?? {};
    for (const who of people) {
        const c = s.characters[who];
        const all = s.intake?.[who];
        if (!c || !all) continue;
        const name = c.name.split(' ')[0];
        const active = [];
        for (const [sid, r] of Object.entries(all)) {
            const sub = subs[sid];
            if (!sub) continue;
            const v = s.meters[who]?.[sid] ?? 0;
            const b = bandOf(sub, feltLevel(s, who, sid));
            const coming = r.pending.reduce((a, p) => a + p.amount - p.done, 0);
            const parts = [];
            if (b) {
                parts.push(`${b.text} (about ${Math.round(v * 10) / 10}${sub.unit ? ' ' + sub.unit : ''} of ${sub.name.toLowerCase()} in them)`);
                active.push(sid);
            }
            // A few minutes' onset (a bong hit) is not worth a line; an edible's hour is.
            if (coming > 0.05 && r.pending.some(p => p.onsetMin >= 20)) {
                const p = r.pending.find(x => x.onsetMin >= 20);
                const ready = addMinutes(p.at, p.onsetMin);
                parts.push(`more is still coming on (${sub.forms[p.form]?.name ?? sub.name} taken at ${fmtTime(p.at)}; fully on by about ${fmtTime(ready)}): ${b ? 'it will get stronger' : 'nothing yet, or barely'}`);
            }
            if (!b && r.after) parts.push(`${r.after.text} (until about ${fmtTime(r.after.until)})`);
            if (b && sub.tolerance?.text && r.tol >= sub.tolerance.max / 2) parts.push(sub.tolerance.text);
            // v0.75: a regular who has gone without long enough wants it, more the longer it goes.
            if (!b && coming <= 0.05 && s.substanceConfig?.cravings && sub.cravings?.length && sub.dependentAt != null && r.tol >= sub.dependentAt && r.lastUse) {
                const h = diffMinutes(r.lastUse, s.clock.now) / 60;
                const c = [...sub.cravings].reverse().find(x => h >= x.afterHours);
                if (c) parts.push(`${c.text} (last had some ${h < 1.5 ? 'about an hour' : `${Math.round(h)} hours`} ago; a want, not an order: they can wait, cut back or give in)`);
            }
            const how = s.substanceProfiles?.[who]?.[sid];
            if (how && (b || coming > 0.05)) parts.push(`how ${name} is on it: ${how}`);
            if (parts.length) out.push(`- ${name}, ${sub.name.toLowerCase()}: ${parts.join('; ')}`);
        }
        const seen = new Set();
        for (const sid of active) for (const mx of subs[sid].mixes) {
            const other = lookup(subs, mx.with);
            const key = [sid, other].sort().join('+');
            if (other && active.includes(other) && !seen.has(key)) { seen.add(key); out.push(`- ${name}, ${subs[sid].name.toLowerCase()} with ${subs[other].name.toLowerCase()}: ${mx.text}`); }
        }
    }
    return out;
}

/** For the tracker: the forms it can report, by substance. */
export function substanceGuide(s) {
    return Object.values(s.substances ?? {}).map(x => `${x.id} (${Object.values(x.forms).map(f => `${f.id}${f.amount !== 1 ? ` = ${f.amount}` : ''}`).join(', ')})`).join('; ');
}

/** For the tracker (v0.75): what a stash can be, when supply is tracked. */
export function stashGuide(s) {
    if (!s.substanceConfig?.supply) return '';
    return Object.values(s.substances ?? {}).flatMap(x => Object.values(x.stashes ?? {}).map(st => `${st.id} (${st.name})`)).join('; ');
}
