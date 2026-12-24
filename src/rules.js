// Campaign rules: data-only "when X, do Y" and "while X, tell the AI Z".
// Rules live in state.ruleDefs and are evaluated during replay (history.derive),
// so whatever a rule did is undone automatically when its cause is swiped away.
//
// Rule shape:
// { id, title?, when: <condition>, then?: [ops], note?: "text", repeat?: bool, enabled?: bool }
//   then   runs once each time the condition turns true (again only after it was false, if repeat)
//   note   is sent to the AI for as long as the condition is true
// A condition that names owner "*" is checked for every character separately;
// {{owner}} / {{ownerName}} in `then` and `note` become that character.

import { addMinutes, diffMinutes, normalize, toMs } from './clock.js';
import { applyOp, dealStatus } from './state/ops.js';
import { cycleDay, cyclePhase } from './state/body.js';
import { lookup } from './state/model.js';
import { statusesOf } from './state/bonds.js';

const MAX_LOG = 60;

function charRef(s, ref, owner) {
    if (ref === '*' || ref === '{{owner}}') return owner;
    if (ref === '{{player}}') return Object.values(s.characters).find(c => c.player)?.id ?? null;
    return lookup(s.characters, ref, { firstName: true });
}

const cmp = (v, c) =>
    (c.atLeast === undefined || v >= c.atLeast) &&
    (c.below === undefined || v < c.below) &&
    (c.equals === undefined || v === c.equals);

/** Does the condition name the wildcard owner anywhere? */
export function usesWildcard(cond) {
    return JSON.stringify(cond ?? {}).includes('"*"');
}

/** Evaluate a condition. Unknown names make it false, never throw. */
export function test(s, c, owner = null) {
    if (!c || typeof c !== 'object') return false;
    try {
        if (c.all) return c.all.every(x => test(s, x, owner));
        if (c.any) return c.any.some(x => test(s, x, owner));
        if (c.not) return !test(s, c.not, owner);

        if (c.meter) {
            const def = s.meterDefs[lookup(s.meterDefs, c.meter)];
            if (!def) return false;
            const who = def.scope === 'world' ? 'world' : charRef(s, c.owner ?? '*', owner);
            if (!who) return false;
            const v = s.meters[who]?.[def.id] ?? def.rest ?? def.min ?? 0;
            return cmp(v, c);
        }
        if (c.after || c.before) {
            const now = toMs(s.clock.now);
            if (c.after && now < toMs(normalize(c.after))) return false;
            if (c.before && now >= toMs(normalize(c.before))) return false;
            return true;
        }
        if (c.hour) {
            const h = new Date(toMs(s.clock.now)).getUTCHours();
            const { from, to } = c.hour;
            return from <= to ? h >= from && h < to : h >= from || h < to;
        }
        if (c.weekday) {
            const d = new Date(toMs(s.clock.now)).getUTCDay();
            return [].concat(c.weekday).includes(d);
        }
        if (c.debt) {
            const d = s.debts[lookup(s.debts, c.debt)];
            if (!d) return c.missing === true;
            if (c.overdue && !(d.due && diffMinutes(d.due, s.clock.now) >= 0 && d.cents > 0)) return false;
            if (c.dueWithinHours != null) {
                const left = d.due ? diffMinutes(s.clock.now, d.due) : Infinity;
                if (!(d.cents > 0 && left > 0 && left <= c.dueWithinHours * 60)) return false;
            }
            return cmp(d.cents, c);
        }
        if (c.account) {
            const a = s.accounts[lookup(s.accounts, c.account)];
            return !!a && cmp(a.cents, c);
        }
        if (c.event) {
            const e = s.schedule[lookup(s.schedule, c.event)];
            return !!e && (c.status === undefined || [].concat(c.status).includes(e.status));
        }
        if (c.thread) {
            const t = s.threads[lookup(s.threads, c.thread)];
            return !!t && (c.status === undefined || [].concat(c.status).includes(t.status));
        }
        if (c.cycle) {
            const cy = s.cycles?.[lookup(s.cycles ?? {}, c.cycle)];
            const day = cy && cycleDay(s, cy);
            if (day == null) return false;
            if (c.dayFrom !== undefined && day < c.dayFrom) return false;
            if (c.dayTo !== undefined && day > c.dayTo) return false;
            if (c.phase !== undefined && cyclePhase(s, cy).phase?.name !== c.phase) return false;
            return true;
        }
        if (c.mark) {
            const who = c.on === '*' || c.on === undefined ? owner : (lookup(s.characters, c.on, { firstName: true }) ?? lookup(s.items, c.on) ?? lookup(s.places, c.on));
            return Object.values(s.marks ?? {}).some(m => m.on.ref === who && m.what.toLowerCase().includes(String(c.mark).toLowerCase()));
        }
        if (c.project) {
            const p = s.projects?.[lookup(s.projects ?? {}, c.project)];
            if (!p) return false;
            if (c.stage !== undefined && ![].concat(c.stage).includes(p.stage)) return false;
            if (c.recording !== undefined && p.recording !== !!c.recording) return false;
            if (c.salesAtLeast !== undefined && p.sales < c.salesAtLeast) return false;
            return true;
        }
        if (c.outlet) {
            const o = s.outlets?.[lookup(s.outlets ?? {}, c.outlet)];
            if (!o) return false;
            if (c.registered !== undefined && o.registered !== !!c.registered) return false;
            if (c.metric) {
                const v = o.metrics[c.metric] ?? 0;
                if (c.atLeast !== undefined && v < c.atLeast) return false;
                if (c.below !== undefined && v >= c.below) return false;
            }
            return true;
        }
        if (c.deal) {
            const d = s.deals?.[lookup(s.deals ?? {}, c.deal)];
            return !!d && (c.status === undefined || [].concat(c.status).includes(dealStatus(d)));
        }
        if (c.fact) {
            return !!lookup(s.facts, c.fact);
        }
        if (c.char) {
            const id = charRef(s, c.char, owner);
            const ch = s.characters[id];
            if (!ch) return false;
            if (c.at) {
                const place = lookup(s.places, c.at);
                // inside the place or anywhere beneath it
                let x = ch.location, hit = false;
                for (let i = 0; x && i < 50; i++, x = s.places[x]?.parent) if (x === place) { hit = true; break; }
                if (!hit) return false;
            }
            if (c.with) {
                const other = s.characters[charRef(s, c.with, owner)];
                if (!other || other.location !== ch.location || !ch.location) return false;
            }
            if (c.alone && Object.values(s.characters).some(o => o.id !== ch.id && o.location && o.location === ch.location)) return false;
            if (c.wearing || c.carrying) {
                const type = c.wearing ? 'worn' : 'carried';
                const want = String(c.wearing || c.carrying).toLowerCase();
                const has = Object.values(s.items).some(i => i.holder?.type === type && i.holder.ref === id &&
                    (i.id === want || i.name.toLowerCase().includes(want) || i.kind.toLowerCase() === want || i.detail.toLowerCase().includes(want)));
                if (!has) return false;
            }
            if (c.wearingNothing && Object.values(s.items).some(i => i.holder?.type === 'worn' && i.holder.ref === id)) return false;
            // inContact: ["oral", "intercourse"] — someone is in one of these kinds of contact right now.
            if (c.inContact && !Object.values(s.contacts ?? {}).some(k => (k.a === id || k.b === id) && [].concat(c.inContact).includes(k.kind))) return false;
            return true;
        }
        // v0.47: a pair's relationship status, { bond: { between: [a, b], status: 'x' | ['x', 'y'] } }.
        if (c.bond) {
            const [a, b2] = [].concat(c.bond.between ?? []).map(x => charRef(s, x, owner));
            const p = a && b2 ? s.bonds?.[[a, b2].sort().join('+')] : null;
            const held = statusesOf(s, p).map(x => x.toLowerCase());
            return !!p && [].concat(c.bond.status ?? []).some(x => held.includes(String(x).toLowerCase()));
        }
        // v0.64: { shoot: 'on' } while a shoot is on set; 'planned' while one waits; 'any' for either.
        // v0.65: { cast: { pairing: 'mf' } }, { cast: { friend: 'sasha' } } (a role's version), { cast: { player: 'lead' } }.
        if (c.cast) {
            const k = s.cast?.picks;
            if (!k || typeof c.cast !== 'object') return false;
            return Object.entries(c.cast).every(([key, want]) => {
                const have = key === 'pairing' ? k.pairing : key === 'player' ? k.player : key.includes('.') ? s.cast.values?.[key] : k.versions?.[key];
                return Array.isArray(want) ? want.includes(have) : have === want;
            });
        }
        // v0.67: a narration pack's own options, { option: { tone: 'raw', oral: true } } (see packs.js).
        if (c.option) {
            const o = s.packOptions;
            if (!o || typeof c.option !== 'object') return false;
            return Object.entries(c.option).every(([k, want]) => (Array.isArray(want) ? want.includes(o[k]) : o[k] === want));
        }
        // v0.67: where an intimate scene stands (state/physical.js sceneStage); set while a narration pack is read.
        if (c.stage) return !!s.sceneStage && [].concat(c.stage).includes(s.sceneStage);
        if (c.shoot) {
            const on = Object.values(s.shoots ?? {}).some(x => x.status === 'active');
            const planned = Object.values(s.shoots ?? {}).some(x => x.status === 'planned');
            return c.shoot === 'on' ? on : c.shoot === 'planned' ? planned : on || planned;
        }
        if (c.rel) {
            const from = charRef(s, c.rel.from, owner), to = charRef(s, c.rel.to, owner);
            const v = s.relationships[`${from}>${to}`]?.values?.[c.rel.key];
            return typeof v === 'number' && cmp(v, c.rel);
        }
    } catch {
        return false;
    }
    return false;
}

/** {{owner}}, {{ownerName}}, {{player}}, {{now}}, {{now+90m}}, {{now+2h}}, {{now+30d}} */
export function fill(v, s, owner) {
    if (typeof v === 'string') {
        return v.replace(/\{\{(\w+)(?:([+-])(\d+)([mhd]))?\}\}/g, (m, k, sign, n, unit) => {
            if (k === 'owner') return owner ?? m;
            if (k === 'ownerName') return s.characters[owner]?.name ?? m;
            if (k === 'player') return Object.values(s.characters).find(c => c.player)?.id ?? m;
            if (k === 'now') {
                if (!sign) return s.clock.now;
                const mins = Number(n) * (unit === 'h' ? 60 : unit === 'd' ? 1440 : 1) * (sign === '-' ? -1 : 1);
                return addMinutes(s.clock.now, mins);
            }
            return m;
        });
    }
    if (Array.isArray(v)) return v.map(x => fill(x, s, owner));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x, s, owner)]));
    return v;
}

function owners(s, rule) {
    return usesWildcard(rule.when) ? Object.keys(s.characters) : [null];
}

/**
 * v0.99.15: whose notes reach the prompt. A wildcard rule speaks only for people in the scene: a fan
 * in another city whose bladder meter had filled up was "needing the bathroom right now" in a
 * bedroom scene she was never in. Rules for no one in particular always speak.
 */
function noteOwners(s, rule) {
    if (!usesWildcard(rule.when)) return [null];
    const here = s.scene?.location ?? Object.values(s.characters).find(c => c.player)?.location;
    return Object.keys(s.characters).filter(id => {
        const c = s.characters[id];
        return c.location && (!here || c.location === here || c.player);
    });
}

/**
 * Fire rules whose condition has just become true. Mutates `s`.
 * Loops a few times so one rule's effects can trigger another, with a hard cap.
 */
export function runRules(s, { limits } = {}) {
    const defs = s.ruleDefs;
    if (!defs?.length) return;
    s.ruleState ??= {};
    s.ruleLog ??= [];
    for (let pass = 0; pass < 4; pass++) {
        let fired = false;
        for (const rule of defs) {
            if (rule.enabled === false || !rule.then?.length) continue;
            for (const owner of owners(s, rule)) {
                const key = owner ? `${rule.id}|${owner}` : rule.id;
                const now = test(s, rule.when, owner);
                const was = s.ruleState[key];
                if (now && !was) {
                    s.ruleState[key] = true;
                    if (was === 'done' && !rule.repeat) continue;
                    const errors = [];
                    for (const op of fill(rule.then, s, owner)) {
                        const r = applyOp(s, op, { src: 'rule', limits });
                        if (!r.ok) errors.push(`${op.op}: ${r.reason}`);
                    }
                    s.ruleLog.push({ at: s.clock.now, rule: rule.id, owner, errors });
                    if (s.ruleLog.length > MAX_LOG) s.ruleLog.splice(0, s.ruleLog.length - MAX_LOG);
                    fired = true;
                } else if (!now && was === true) {
                    s.ruleState[key] = rule.repeat ? false : 'done';
                }
            }
        }
        if (!fired) break;
    }
}

/** Notes from rules whose condition is currently true (for the prompt). */
export function activeNotes(s) {
    const out = [];
    for (const rule of s.ruleDefs || []) {
        if (rule.enabled === false || !rule.note) continue;
        for (const owner of noteOwners(s, rule)) {
            if (test(s, rule.when, owner)) out.push(fill(rule.note, s, owner));
        }
    }
    return [...new Set(out)];
}

/**
 * v0.81.1: the closing reminders of active rules. A rule's `closing` is one short line that goes in
 * the closing note after the player's message, where the story model weighs it most; its `note`
 * stays with the other rules above.
 */
export function activeClosing(s) {
    const out = [];
    for (const rule of s.ruleDefs || []) {
        if (rule.enabled === false || !rule.closing) continue;
        for (const owner of noteOwners(s, rule)) {
            if (test(s, rule.when, owner)) out.push(fill(rule.closing, s, owner));
        }
    }
    return [...new Set(out)].slice(0, 3);
}

/** Validate rule definitions. Returns problems. */
export function checkRules(rules) {
    const errs = [];
    if (rules == null) return errs;
    if (!Array.isArray(rules)) return ['rules must be an array'];
    const ids = new Set();
    rules.forEach((r, i) => {
        if (!r || typeof r !== 'object') return errs.push(`rules[${i}] must be an object`);
        if (!/^[a-z0-9][a-z0-9-]{1,63}$/.test(r.id ?? '')) errs.push(`rules[${i}].id invalid`);
        if (ids.has(r.id)) errs.push(`rules[${i}].id "${r.id}" is used twice`);
        ids.add(r.id);
        if (!r.when || typeof r.when !== 'object') errs.push(`rules[${i}].when is required`);
        if (r.then != null && !Array.isArray(r.then)) errs.push(`rules[${i}].then must be an array of ops`);
        if (r.note != null && (typeof r.note !== 'string' || r.note.length > 600)) errs.push(`rules[${i}].note must be text (max 600)`);
        if (r.closing != null && (typeof r.closing !== 'string' || r.closing.length > 240)) errs.push(`rules[${i}].closing must be text (max 240)`);
        if (!r.then?.length && !r.note) errs.push(`rules[${i}] needs "then" or "note"`);
    });
    return errs;
}
