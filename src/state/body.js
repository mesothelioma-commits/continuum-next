// Body & character detail: marks (things on a person or object until cleaned),
// cycles (repeating calendars like a menstrual cycle), traits (structured
// per-character qualities), and macros (campaign-defined happenings the tracker
// can invoke by name). Merged into OPS by ops.js.

import { addMinutes, diffMinutes } from '../clock.js';
import { charId, fail, lookup, newId } from './model.js';
import { ZONES } from './physical.js';

const str = (v, name, max, optional = false) => {
    if (v == null || v === '') { if (optional) return undefined; fail(`Missing ${name}`); }
    if (typeof v !== 'string' && typeof v !== 'number') fail(`${name} must be text`);
    const t = String(v).trim();
    if (t.length > max) fail(`${name} is longer than ${max} characters`);
    return t;
};
const tags = v => [].concat(v ?? []).map(x => String(x).trim().toLowerCase()).filter(Boolean).slice(0, 8);

/** Resolve a mark target: a character, else an item, else a place. */
export function markTarget(s, ref) {
    if (ref && typeof ref === 'object' && ref.type && ref.ref) return ref;
    const c = lookup(s.characters, ref, { firstName: true });
    if (c) return { type: 'char', ref: c };
    const i = lookup(s.items, ref);
    if (i) return { type: 'item', ref: i };
    const p = lookup(s.places, ref);
    if (p) return { type: 'place', ref: p };
    fail(`Unknown person, item or place "${ref}"`);
}
export function targetName(s, t) {
    return t.type === 'char' ? s.characters[t.ref]?.name : t.type === 'item' ? s.items[t.ref]?.name : s.places[t.ref]?.name;
}
export function marksOn(s, type, ref) {
    return Object.values(s.marks ?? {}).filter(m => m.on.type === type && m.on.ref === ref);
}

export function cycleDay(s, c) {
    if (!c?.day1) return null;
    const days = Math.floor(diffMinutes(c.day1, s.clock.now) / 1440);
    return ((days % c.length) + c.length) % c.length + 1;
}
export function cyclePhase(s, c) {
    const day = cycleDay(s, c);
    if (day == null) return null;
    return { day, phase: c.phases.find(p => day >= p.from && day <= p.to) ?? null };
}

/** Remove expired marks. Called from tick. */
export function expireMarks(s, to) {
    for (const [id, m] of Object.entries(s.marks ?? {})) if (m.expiresAt && diffMinutes(m.expiresAt, to) >= 0) delete s.marks[id];
}

const MACRO_PARAM = /^[a-z][a-zA-Z0-9]{0,23}$/;

function substitute(v, params) {
    // Unknown fields become empty; {{now…}}, {{player}}, {{owner}} are left for the rules filler.
    if (typeof v === 'string') return v.replace(/\{\{(\w+)\}\}/g, (m, k) => (params[k] !== undefined ? params[k] : ['now', 'player', 'owner', 'ownerName'].includes(k) ? m : ''));
    if (Array.isArray(v)) return v.map(x => substitute(x, params));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, substitute(x, params)]));
    return v;
}

export const BODY_OPS = {
    'mark.add'(s, op) {
        let on, where = str(op.where, 'where', 80, true) ?? '';
        try {
            on = markTarget(s, op.on);
        } catch (e) {
            // An object we don't track ("the couch"): put the mark on the current room and say where.
            if (!s.scene.location || typeof op.on !== 'string' || !op.on.trim() || op.on.length > 60) throw e;
            on = { type: 'place', ref: s.scene.location };
            where = [op.on.trim(), where].filter(Boolean).join(', ');
        }
        const what = str(op.what, 'what', 160);
        s.marks ??= {};
        const same = marksOn(s, on.type, on.ref).find(m => m.what.toLowerCase() === what.toLowerCase() && m.where.toLowerCase() === where.toLowerCase());
        const hours = op.hours != null ? Number(op.hours) : null;
        if (hours != null && !(hours > 0 && hours <= 24 * 60)) fail('hours must be between 0 and 1440');
        if (same) {
            same.at = s.clock.now;
            same.expiresAt = hours ? addMinutes(s.clock.now, hours * 60) : same.expiresAt;
            return same.id;
        }
        const id = newId(s.marks, `${targetName(s, on)} ${what}`.slice(0, 40));
        s.marks[id] = { id, on, what, where, at: s.clock.now, clearedBy: op.clearedBy ? tags(op.clearedBy) : ['wash'], expiresAt: hours ? addMinutes(s.clock.now, hours * 60) : null };
        return id;
    },
    'mark.clear'(s, op) {
        // Clears matching marks; clearing nothing is not an error (a shower with nothing to wash off).
        let list;
        if (op.mark) {
            const id = lookup(s.marks ?? {}, op.mark);
            if (!id) fail(`Unknown mark "${op.mark}"`);
            list = [s.marks[id]];
        } else {
            const on = markTarget(s, op.on);
            list = marksOn(s, on.type, on.ref);
            if (op.by) list = list.filter(m => m.clearedBy.includes(String(op.by).toLowerCase()));
            if (op.what) {
                // Tolerate extra detail from the tracker: "squirt (mouth and chin) [id]" clears "squirt".
                const w = String(op.what).toLowerCase().replace(/\s*[([].*$/, '').trim();
                list = list.filter(m => { const t = m.what.toLowerCase(); return t.includes(w) || (w && w.includes(t)); });
            }
            if (op.where) list = list.filter(m => m.where.toLowerCase().includes(String(op.where).toLowerCase()));
        }
        // A mark put on a room because the thing was not tracked ("Sam's bed sheets" on the
        // bedroom) is cleared along with that thing, wherever it is now.
        if (!op.mark && op.on) {
            const name = String(typeof op.on === 'string' ? (lookup(s.items, op.on) ? s.items[lookup(s.items, op.on)].name : op.on) : '').toLowerCase().replace(/^.*'s\s+/, '').trim();
            if (name.length >= 4) for (const m of Object.values(s.marks ?? {})) {
                if (m.on.type === 'place' && m.where.toLowerCase().includes(name) && !list.includes(m)) list.push(m);
            }
        }
        for (const m of list) delete s.marks[m.id];
        return list.length;
    },

    'cycle.set'(s, op, ctx) {
        s.cycles ??= {};
        const existing = op.cycle ? s.cycles[lookup(s.cycles, op.cycle)] : null;
        if (ctx.src === 'model') fail('Cycles are set up by the campaign or by hand');
        if (existing) {
            if (op.day1 !== undefined) existing.day1 = op.day1 ? str(op.day1, 'day1', 25) : null;
            if (op.length !== undefined) existing.length = Math.round(Number(op.length)) || existing.length;
            if (op.private !== undefined) existing.private = !!op.private;
            return existing.id;
        }
        const owner = charId(s, op.owner);
        const name = str(op.name, 'name', 60);
        const length = Math.round(Number(op.length ?? 28));
        if (!(length >= 2 && length <= 400)) fail('length must be 2–400 days');
        const phases = (Array.isArray(op.phases) ? op.phases : []).slice(0, 12).map(p => {
            const from = Math.round(Number(p.from)), to = Math.round(Number(p.to));
            if (!(from >= 1 && to >= from && to <= length)) fail('Each phase needs from/to days within the cycle');
            return { from, to, text: str(p.text, 'phase text', 200, true) ?? '', name: str(p.name, 'phase name', 40, true) ?? '' };
        });
        const id = op.id ? String(op.id) : newId(s.cycles, `${s.characters[owner].name.split(' ')[0]} ${name}`);
        s.cycles[id] = { id, owner, name, length, day1: op.day1 ? str(op.day1, 'day1', 25) : null, phases, private: !!op.private };
        return id;
    },
    'cycle.start'(s, op) {
        // The story says day 1 has begun (for example, a period started today).
        const id = lookup(s.cycles ?? {}, op.cycle) ?? Object.values(s.cycles ?? {}).find(c => op.owner && c.owner === charId(s, op.owner))?.id;
        if (!id) fail(`Unknown cycle "${op.cycle ?? op.owner}"`);
        s.cycles[id].day1 = `${s.clock.now.slice(0, 10)}T00:00:00`;
    },

    'trait.set'(s, op, ctx = {}) {
        const who = charId(s, op.who);
        const group = str(op.group ?? 'Traits', 'group', 40);
        const name = str(op.name, 'name', 60);
        const value = str(op.value, 'value', 200);
        s.traits ??= {};
        const g = ((s.traits[who] ??= {})[group] ??= {});
        const keys = op.keys !== undefined ? [].concat(op.keys).map(k => String(k).trim().toLowerCase()).filter(Boolean).slice(0, 30) : (g[name]?.keys ?? []);
        // zone: the body area where this trait can be seen (grooming, a tattoo); shown while that area is in view.
        let zone = g[name]?.zone;
        if (op.zone !== undefined) {
            if (ctx.src === 'model') fail('Where a trait shows on the body is set by the campaign or by hand');
            zone = op.zone ? String(op.zone) : undefined;
            if (zone && !ZONES.includes(zone)) fail(`zone must be one of: ${ZONES.join(', ')}`);
        }
        g[name] = { value, shared: op.shared !== undefined ? !!op.shared : (g[name]?.shared ?? false), ...(keys.length ? { keys } : {}), ...(zone ? { zone } : {}) };
    },
    'trait.remove'(s, op) {
        const who = charId(s, op.who);
        const g = s.traits?.[who]?.[op.group];
        if (!g || !(op.name in g)) fail(`No trait "${op.name}" in ${op.group}`);
        delete g[op.name];
        if (!Object.keys(g).length) delete s.traits[who][op.group];
    },

    'macro'(s, op, ctx, deps) {
        const def = (s.macroDefs ?? []).find(m => m.id === op.id || m.label?.toLowerCase() === String(op.id).toLowerCase());
        if (!def) fail(`Unknown happening "${op.id}"`);
        const params = {};
        for (const [k, v] of Object.entries(op)) {
            if (['op', 'id', '_src'].includes(k) || !MACRO_PARAM.test(k)) continue;
            if (typeof v !== 'string' && typeof v !== 'number') continue;
            const t = String(v);
            if (t.length > 100 || /[{}]/.test(t)) fail(`Bad value for ${k}`);
            params[k] = t;
        }
        // v0.99.87: the tracker named only who it landed on ("squirt" on Sam): the one person in an act
        // with them is who it was. Without this the happening came out about nobody and was thrown away.
        if (params.who === undefined && params.on !== undefined && JSON.stringify(def.ops ?? []).includes('{{who}}')) {
            const onId = (() => { try { return charId(s, params.on); } catch { return null; } })();
            const partners = [...new Set(Object.values(s.acts ?? {}).filter(x => x.a === onId || x.b === onId).map(x => (x.a === onId ? x.b : x.a)))];
            if (onId && partners.length === 1) params.who = partners[0];
        }
        let owner = null;
        if (params.who !== undefined) {
            owner = charId(s, params.who);
            params.who = owner;
            params.whoName = s.characters[owner].name;
        }
        for (const need of def.params ?? []) if (params[need] === undefined) fail(`"${def.id}" needs ${need}`);
        // A happening with a cooldown (a shower, a nap) is not recorded twice in a row by the tracker.
        const runKey = `${def.id}:${owner ?? '*'}`;
        if (ctx.src === 'model' && def.cooldown) {
            const last = s.macroRuns?.[runKey];
            if (last && Math.abs(diffMinutes(last, s.clock.now)) < def.cooldown) fail(`"${def.label ?? def.id}" already happened ${Math.round(Math.abs(diffMinutes(last, s.clock.now)))} min ago`);
        }
        const ops = deps.fill(substitute(def.ops, params), s, owner);
        const failed = [];
        for (const sub of ops) {
            if (sub.op === 'macro') { failed.push('nested'); continue; }
            const r = deps.applyOp(s, sub, { src: 'campaign', limits: ctx.limits });
            if (!r.ok) failed.push(`${sub.op}: ${r.reason}`);
        }
        if (failed.length === ops.length && ops.length) fail(`Nothing in "${def.id}" could be applied (${failed[0]})`);
        (s.macroRuns ??= {})[runKey] = s.clock.now;
        return def.id;
    },
};


// ---------- off-screen upkeep ----------
// A time skip ("we play for an hour", "the next morning") hides ordinary upkeep: people
// use the bathroom, drink something, eat, sleep. The campaign says which meters reset
// after how long a skip; without this, needs climb to the maximum and stay there.
const hourOf = t => Number(String(t).slice(11, 13));

/** Apply upkeep for a skip from `from` to `to` (`mins` long). Called from tick. */
export function offscreenUpkeep(s, from, to, mins) {
    const cfg = s.upkeep;
    if (!cfg || mins <= 0) return;
    const did = new Set();
    const who = Object.keys(s.characters).filter(id => s.meters[id]);
    const sl0 = cfg.sleep;
    let asleep = false;
    if (sl0 && mins >= (sl0.after ?? 300)) for (let m = 0; m <= mins; m += 30) { const h = hourOf(addMinutes(from, m)); if (h >= 1 && h <= 5) { asleep = true; break; } }
    for (const r of cfg.rules ?? []) {
        // awake: only for a skip spent awake (nobody eats in their sleep).
        if (mins < r.after || !s.meterDefs[r.meter] || (r.awake && asleep && mins < 1440)) continue; // v0.81.2: a skip of days has waking hours (meals) in it too
        for (const id of who) {
            const v = s.meters[id][r.meter];
            if (typeof v !== 'number' || (r.below != null ? v > r.below : v < r.above)) continue;
            s.meters[id][r.meter] = r.set;
            did.add(r.text ?? `${r.meter} taken care of`);
        }
    }
    const sl = cfg.sleep;
    // After the rules: a long skip across the small hours is a night's sleep.
    if (sl && mins >= (sl.after ?? 300)) {
        let night = false;
        for (let m = 0; m <= mins; m += 30) { const h = hourOf(addMinutes(from, m)); if (h >= 1 && h <= 5) { night = true; break; } }
        if (night) {
            for (const id of who) {
                for (const [k, v] of Object.entries(sl.set ?? {})) if (s.meterDefs[k] && typeof s.meters[id][k] === 'number') s.meters[id][k] = v;
                for (const [k, v] of Object.entries(sl.add ?? {})) if (s.meterDefs[k] && typeof s.meters[id][k] === 'number') {
                    const d = s.meterDefs[k];
                    s.meters[id][k] = Math.min(d.max ?? 100, Math.max(d.min ?? 0, s.meters[id][k] + v));
                }
            }
            did.add(sl.text ?? 'slept');
        }
    }
    // v0.81.2: after a night (or most of a day) nobody is still in yesterday's clothes: what they
    // wore goes back to their bedroom, and the story says what they have on now. Glasses, jewelry
    // and the like stay on.
    if (mins >= 1080 || (asleep && mins >= (sl0?.after ?? 300))) {
        let changed = false;
        for (const id of Object.keys(s.characters)) {
            const c = s.characters[id];
            const first = c.name.split(' ')[0].toLowerCase();
            // v0.99.72: a shared room counts too ("Robin and Sam's bedroom"); before, Sam's clothes stayed wherever Sam had been.
            const nm = p => p.name.toLowerCase().replace(/[’']/g, "'");
            const beds = Object.values(s.places).filter(p => /bedroom/i.test(p.name));
            const bed = beds.find(p => nm(p).startsWith(`${first}'s`)) ?? beds.find(p => new RegExp(`\\b${first.replace(/[^a-z0-9]/g, '')}\\b`).test(nm(p)) && /'s bedroom/.test(nm(p)));
            const where = bed?.id ?? c.location ?? null;
            for (const it of Object.values(s.items)) {
                if (it.holder?.type !== 'worn' || it.holder.ref !== id || STAYS_ON.test(`${it.name} ${it.kind ?? ''}`)) continue;
                it.holder = where ? { type: 'place', ref: where } : { type: 'nowhere', ref: null };
                it.movedAt = to;
                changed = true;
            }
        }
        if (changed) did.add('changed clothes (what they wear now is whatever the story says)');
    }
    if (did.size) s.offscreen = { at: to, from, text: [...did].join(', ') };
}
const STAYS_ON = /\b(glasses|spectacles|earrings?|studs?|piercings?|ring|necklace|watch|bracelet|anklet|chain|pendant)\b/i;

export const UPKEEP_OPS = {
    'upkeep.config'(s, op, ctx) {
        if (ctx.src === 'model') fail('Upkeep is set by the campaign or by hand');
        const rules = (Array.isArray(op.rules) ? op.rules : []).slice(0, 12).map((r, i) => {
            // v0.81.2: below, for a meter that runs down (hygiene): the rule applies at or under it.
            const after = Number(r.after), above = Number(r.above), below = Number(r.below), set = Number(r.set);
            const hasBelow = r.below != null && Number.isFinite(below);
            if (!r.meter || !(after > 0) || (!Number.isFinite(above) && !hasBelow) || !Number.isFinite(set)) fail(`rules[${i}] needs meter, after (minutes), above or below, and set`);
            return { meter: String(r.meter), after, ...(hasBelow ? { below } : { above }), set, ...(r.awake ? { awake: true } : {}), ...(r.text ? { text: str(r.text, 'text', 80) } : {}) };
        });
        const sleep = op.sleep ? {
            after: Number(op.sleep.after) || 300,
            set: op.sleep.set && typeof op.sleep.set === 'object' ? op.sleep.set : {},
            add: op.sleep.add && typeof op.sleep.add === 'object' ? op.sleep.add : {},
            ...(op.sleep.text ? { text: str(op.sleep.text, 'text', 80) } : {}),
        } : null;
        s.upkeep = rules.length || sleep ? { rules, ...(sleep ? { sleep } : {}) } : null;
        if (!s.upkeep) delete s.upkeep;
    },
};

export const BODY_MODEL_OPS = ['mark.add', 'mark.clear', 'cycle.start', 'trait.set', 'macro'];

/** Validate campaign macro definitions. */
export function checkMacros(list) {
    const errs = [];
    if (list == null) return errs;
    if (!Array.isArray(list)) return ['macros must be an array'];
    const ids = new Set();
    list.forEach((m, i) => {
        if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(m?.id ?? '')) errs.push(`macros[${i}].id invalid`);
        if (ids.has(m?.id)) errs.push(`macros[${i}].id "${m.id}" is used twice`);
        ids.add(m?.id);
        if (!Array.isArray(m?.ops) || !m.ops.length) errs.push(`macros[${i}].ops must be a non-empty array`);
        if (m?.ops?.some(o => o?.op === 'macro')) errs.push(`macros[${i}] cannot call another macro`);
        if (typeof m?.describe !== 'string' || !m.describe || m.describe.length > 300) errs.push(`macros[${i}].describe is required (max 300)`);
        if (m?.cooldown != null && !(Number.isFinite(m.cooldown) && m.cooldown >= 0 && m.cooldown <= 10080)) errs.push(`macros[${i}].cooldown must be minutes (0–10080)`);
        if (m?.params != null && (!Array.isArray(m.params) || m.params.some(p => !MACRO_PARAM.test(p)))) errs.push(`macros[${i}].params invalid`);
    });
    return errs;
}
