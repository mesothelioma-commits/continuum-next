// Chance encounters at venues: someone at a bar or club who is drawn to the people the player is
// out with. The campaign says where (place kinds or places), how likely per visit, who has to be
// there, whom the stranger is drawn to and from when, and the pools a stranger is built from.
// v0.60.
//
// Deterministic, like the weather: one roll per visit, from the encounter's id, the place and the
// minute the visit began, so a replay meets the same person and nobody can reroll by retrying.
// The roll only decides that someone interested is there; what happens is the story's. She becomes
// a resident of the world (so she can be met again, or text), and a character if she joins the scene.
//
// Pure state module: no DOM, no SillyTavern.

import { diffMinutes } from '../clock.js';
import { hash as hash36 } from './hash.js';

// hash() gives a base-36 string; these need a whole number.
const hash = key => parseInt(hash36(key).slice(-8), 36);
import { charId, fail, lookup, newId, playerId } from './model.js';
import { openStatus } from './life.js';
import { RESIDENT_OPS } from './residents.js';

const POOLS = ['first', 'last', 'looks', 'styles', 'manners', 'reasons', 'jobs', 'interests', 'limits'];
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
const text = (v, max) => String(v ?? '').trim().slice(0, max);

export const ENCOUNTER_OPS = {
    /**
     * Campaign or by hand. { id, kinds?: ['bar','club'], places?: [...], chance (0–1 per visit),
     * needs?: [names who must be there with the player], gender?: 'woman', ages?: [min,max],
     * drawnTo?: [{ who, from: minutes }], interestsPick?, limitsPick?, note?, pool: { first, last,
     * looks, styles, manners, reasons, jobs, interests, limits }, off? }
     */
    'encounter.config'(s, op, ctx) {
        if (ctx?.src === 'model') fail('Encounters are set up by the campaign or by hand');
        const id = text(op.id, 40) || 'encounter';
        s.encounterDefs ??= {};
        if (op.off) { delete s.encounterDefs[id]; return id; }
        const pool = {};
        for (const k of POOLS) pool[k] = [].concat(op.pool?.[k] ?? []).map(x => text(x, 200)).filter(Boolean).slice(0, 200);
        if (!pool.first.length) fail('pool.first needs at least one name');
        const places = [].concat(op.places ?? []).map(p => lookup(s.places, p) ?? fail(`Unknown place "${p}"`));
        const kinds = [].concat(op.kinds ?? []).map(k => text(k, 30).toLowerCase()).filter(Boolean);
        if (!places.length && !kinds.length) fail('Say where: kinds (bar, club…) or places');
        const ages = [].concat(op.ages ?? [21, 35]).map(Number);
        if (!(ages[0] >= 21) || !(ages[1] >= ages[0]) || ages[1] > 90) fail('ages must be [min, max] with min at least 21');
        s.encounterDefs[id] = {
            id, kinds, places, chance: num(op.chance, 0, 1, 0.25),
            needs: [].concat(op.needs ?? []).map(n => charId(s, n)),
            gender: text(op.gender, 20) || 'woman',
            ages: [Math.round(ages[0]), Math.round(ages[1])],
            drawnTo: [].concat(op.drawnTo ?? []).map(d => ({ who: charId(s, d.who), from: Math.round(num(d.from, 0, 24 * 60, 0)) })).sort((a, b) => a.from - b.from),
            interestsPick: Math.round(num(op.interestsPick, 1, 8, 4)),
            limitsPick: Math.round(num(op.limitsPick, 0, 4, 1)),
            note: text(op.note, 800),
            pool,
        };
        return id;
    },
    /** By hand: end an encounter (she leaves, or the night is over). */
    'encounter.end'(s, op, ctx) {
        if (ctx?.src === 'model') fail('An encounter ends by itself when they leave');
        const e = Object.values(s.encounters ?? {}).find(x => x.status === 'open' && (!op.who || x.who.toLowerCase() === String(op.who).toLowerCase()));
        if (!e) fail('No encounter is going on');
        e.status = 'ended';
        e.ended = s.clock.now;
    },
};

/** Is this place (or a place it sits in) one where the encounter can happen, and open now? */
function venueFor(s, def, placeId) {
    for (let id = placeId, depth = 0; id && depth < 6; id = s.places[id]?.parent, depth++) {
        const p = s.places[id];
        if (!p) break;
        if (def.places.includes(id) || def.kinds.includes(String(p.kind ?? '').toLowerCase())) {
            const st = openStatus(s, id);
            return st && st.open === false ? null : id;
        }
    }
    return null;
}

const pick = (list, key) => (list.length ? list[hash(key) % list.length] : '');
function pickSome(list, n, key) {
    const out = [];
    for (let i = 0; out.length < Math.min(n, list.length) && i < 50; i++) {
        const x = pick(list, `${key}|${i}`);
        if (!out.includes(x)) out.push(x);
    }
    return out;
}

/** A stranger, built from the pools: the same inputs always give the same person. */
function makeStranger(s, def, key) {
    const taken = new Set([...Object.values(s.residents ?? {}), ...Object.values(s.characters ?? {})].map(x => x.name.toLowerCase()));
    let name = '';
    for (let i = 0; i < 40 && (!name || taken.has(name.toLowerCase())); i++)
        name = [pick(def.pool.first, `${key}|first|${i}`), pick(def.pool.last, `${key}|last|${i}`)].filter(Boolean).join(' ');
    if (taken.has(name.toLowerCase())) name = `${name} ${String.fromCharCode(65 + (hash(key) % 26))}.`;
    const span = def.ages[1] - def.ages[0] + 1;
    return {
        name, age: def.ages[0] + (hash(`${key}|age`) % span),
        look: pick(def.pool.looks, `${key}|look`), style: pick(def.pool.styles, `${key}|style`),
        manner: pick(def.pool.manners, `${key}|manner`), reason: pick(def.pool.reasons, `${key}|reason`),
        job: pick(def.pool.jobs, `${key}|job`),
        interests: pickSome(def.pool.interests, def.interestsPick, `${key}|int`),
        limits: pickSome(def.pool.limits, def.limitsPick, `${key}|lim`),
    };
}

/**
 * After each step: track the player's visit; at a matching venue, roll once for this visit; end an
 * encounter when the player leaves (she came along, or she stayed behind).
 */
export function encounterPass(s) {
    const defs = Object.values(s.encounterDefs ?? {});
    if (!defs.length) return;
    const pid = playerId(s);
    const here = pid ? s.characters[pid]?.location : null;
    if (!here) return;
    if (s.visit?.place !== here) s.visit = { place: here, since: s.clock.now };
    s.encounters ??= {};
    for (const e of Object.values(s.encounters)) {
        if (e.status !== 'open') continue;
        const inScene = Object.values(s.characters).find(c => c.name.toLowerCase() === e.who.toLowerCase());
        const stillThere = Object.values(s.encounterDefs).some(d => d.id === e.def && venueFor(s, d, here) === e.place);
        if (inScene && inScene.location === here && !stillThere) { e.status = 'with-them'; e.ended = s.clock.now; }
        else if (!stillThere && !(inScene && inScene.location === here)) { e.status = 'parted'; e.ended = s.clock.now; }
    }
    for (const def of defs) {
        const venue = venueFor(s, def, here);
        if (!venue) continue;
        const visitKey = `${def.id}|${venue}|${s.visit.since}`;
        if (Object.values(s.encounters).some(e => e.key === visitKey)) continue; // one roll per visit
        if (def.needs.some(id => s.characters[id]?.location !== here)) continue; // not until everyone is there
        const roll = (hash(`${visitKey}|roll`) % 10000) / 10000;
        const id = newId(s.encounters, `${def.id}-${String(s.clock.now).slice(0, 10)}`);
        if (roll >= def.chance) { s.encounters[id] = { id, key: visitKey, def: def.id, place: venue, at: s.clock.now, status: 'none' }; continue; }
        // Never let building a stranger break a chat's replay: a failed roll is simply no encounter.
        try {
            const x = makeStranger(s, def, visitKey);
            if (!x.name) throw new Error('no name');
            RESIDENT_OPS['resident.add'](s, {
                name: x.name, age: x.age, look: [x.look, x.style].filter(Boolean).join('; '), manner: x.manner, job: x.job,
                about: `Met by chance at ${s.places[venue]?.name}. ${x.reason}`.trim(),
            }, { src: 'campaign' });
            s.encounters[id] = { id, key: visitKey, def: def.id, place: venue, at: s.clock.now, status: 'open', who: x.name, ...x };
        } catch {
            s.encounters[id] = { id, key: visitKey, def: def.id, place: venue, at: s.clock.now, status: 'none' };
        }
    }
}

/** Prompt lines for an encounter going on where the player is. */
export function encounterLines(s) {
    const out = [];
    const nm = id => s.characters[id]?.name.split(' ')[0] ?? id;
    for (const e of Object.values(s.encounters ?? {})) {
        if (e.status !== 'open') continue;
        const def = s.encounterDefs?.[e.def];
        if (!def) continue;
        const first = e.who.split(' ')[0];
        const mins = Math.max(0, diffMinutes(e.at, s.clock.now));
        out.push(`- ${e.who}, ${e.age}, is at ${s.places[e.place]?.name} tonight: ${[e.look, e.style].filter(Boolean).join('; ')}. ${e.manner ? `${e.manner}. ` : ''}${e.job ? `Works as ${e.job}. ` : ''}${e.reason}`.replace(/\.\./g, '.'));
        out.push(`  She is a stranger to them; they know only what she says or shows. Use this exact name if she gives it or joins them.`);
        // Whom she is drawn to now: the latest stage reached; earlier ones still hold.
        const stages = def.drawnTo.filter(d => mins >= d.from);
        const later = def.drawnTo.filter(d => mins < d.from);
        if (stages.length) {
            const now = stages.map(d => nm(d.who)).join(' and ');
            out.push(`  Right now she is drawn to ${now}${stages.length === 1 ? `: she notices ${now}, finds reasons to talk, flirts` : `: she has warmed to both of them and lets it show`}${later.length ? `. She is curious about ${later.map(d => nm(d.who)).join(' and ')} but holds back for now; that can change as the night goes on` : ''}.`);
        }
        if (e.interests?.length) out.push(`  What she is into (her own; it shows only in how she acts, and in what she says if it comes up): ${e.interests.join('; ')}.`);
        if (e.limits?.length) out.push(`  Her own limits: ${e.limits.map(x => x.replace(/[.\s]+$/, '')).join('; ')}.`);
        out.push(`  She would go home with them if the night goes well and they want it too. She does not push, she can be turned down, and she leaves if ignored. Nobody films or photographs her unless she clearly agrees.`);
        if (def.note) out.push(`  ${def.note}`);
    }
    return out;
}

export const ENCOUNTER_MODEL_OPS = [];
