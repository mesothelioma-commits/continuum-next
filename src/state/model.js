// The state shape and lookup helpers. Pure: no SillyTavern imports.

import { rawOf } from './journal.js';

export const STATE_VERSION = 1;

export function emptyState() {
    return {
        v: STATE_VERSION,
        campaign: null,
        clock: { now: '2026-01-01T09:00:00', weather: '', paused: false },
        scene: { location: null, summary: '' },
        places: {},
        characters: {},
        items: {},
        meterDefs: {},
        meters: {},
        accounts: {},
        debts: {},
        ledger: [],
        relationships: {},
        facts: {},
        threads: {},
        schedule: {},
        memories: [],
        notes: '',
        deals: {},
        outlets: {},
        marks: {},
        cycles: {},
        traits: {},
        macroDefs: [],
        bodies: {},
        contacts: {},
        noticed: [],
        physical: {},
        bills: {},
        orders: {},
        texts: [],
        awaits: {},
        media: {},
        habits: {},
        habitLog: {},
        beliefs: {},
        bonds: {},
        bondConfig: { track: [], watch: [] },
        drives: {},
        cameras: {},
        privacy: {},
        lastSeen: {},
        projects: {},
        limits: {},
        capacityWhen: null,
        ruleDefs: [],
        ruleState: {},
        ruleLog: [],
    };
}

export class OpError extends Error {}

export function fail(message) {
    throw new OpError(message);
}

export function slug(text) {
    const s = String(text || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
    return s.slice(0, 48) || 'x';
}

/** A new id under `table`, derived from `name`, never colliding. */
export function newId(table, name) {
    const base = slug(name);
    if (!table[base]) return base;
    for (let i = 2; ; i++) if (!table[`${base}-${i}`]) return `${base}-${i}`;
}

// Case, curly quotes and spacing do not make a different name.
const norm = s => String(s ?? '').normalize('NFKC').replace(/[\u2018\u2019\u201B\u2032`´]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();
export { norm as normName };

/**
 * Find a record by id or by name (case-insensitive). For characters, a unique
 * first-name match also counts. Returns the id, null when absent; throws when ambiguous.
 */
export function lookup(table, ref, { firstName = false, filter = null } = {}) {
    if (ref == null || ref === '') return null;
    if (typeof ref !== 'string') fail(`Expected a name or id, got ${typeof ref}`);
    if (table[ref] && (!filter || filter(table[ref]))) return ref;
    // "Towel [towel-2]": a name with its id, as the tracker sees ambiguous names.
    const tagged = ref.match(/\[([^\]]+)\]\s*$/);
    if (tagged && table[tagged[1]] && (!filter || filter(table[tagged[1]]))) return tagged[1];
    const key = norm(ref);
    // v0.99.92: read the plain table, not a recorder's view of it (journal.js); only an id is returned.
    let rows = Object.values(rawOf(table)).filter(r => (!filter || filter(r)));
    let hits = rows.filter(r => norm(r.id) === key || norm(r.name ?? r.title) === key);
    if (!hits.length && firstName) hits = rows.filter(r => norm(r.name).split(/\s+/)[0] === key);
    // v0.70.8: ids are cut at 48 characters; the tracker often writes the whole slug of a long title.
    if (!hits.length && ref.length > 48 && /^[a-z0-9-]+$/.test(ref)) hits = rows.filter(r => r.id === slug(ref));
    if (hits.length > 1) fail(`"${ref}" is ambiguous (${hits.map(h => h.id).join(', ')})`);
    return hits[0]?.id ?? null;
}

export function charId(state, ref, { required = true } = {}) {
    let id = lookup(state.characters, ref, { firstName: true });
    // v0.89: a fan who became a person answers to their handle too ("marrow58", "@marrow58").
    if (!id && ref) {
        const h = String(ref).trim().replace(/^@/, '').toLowerCase();
        id = Object.values(state.characters ?? {}).find(c => c.fan && String(c.fan.user).toLowerCase() === h)?.id ?? null;
    }
    if (!id && required) fail(`Unknown character "${ref}"`);
    return id;
}

export function placeId(state, ref, { required = true } = {}) {
    const id = lookup(state.places, ref);
    if (!id && required) fail(`Unknown place "${ref}"`);
    return id;
}

/** Item lookup. When several items share a name, prefer the one held by `near` (a character id). */
export function itemId(state, ref, { near = null, place = null, required = true } = {}) {
    let id;
    try {
        id = lookup(state.items, ref);
    } catch (e) {
        // Several share the name: prefer one held by `near`, then one at `place` or the scene.
        // v0.70.8: then the one `near` owns ("Smartphone" carried by its owner), and one on someone in the scene.
        const here = state.scene?.location;
        const onSomeoneHere = i => ['worn', 'carried'].includes(i.holder?.type) && state.characters[i.holder.ref]?.location === here;
        const tries = [near && (i => i.holder?.ref === near), near && (i => i.owner === near), place && (i => i.holder?.type === 'place' && i.holder.ref === place),
            here && (i => i.holder?.type === 'place' && i.holder.ref === here), here && onSomeoneHere].filter(Boolean);
        for (const f of tries) {
            try { id = lookup(state.items, ref, { filter: f }); } catch { id = null; }
            if (id) break;
        }
        if (!id) throw e;
    }
    // "Bong" for "Glass bong": a unique item whose name contains the words.
    if (!id && typeof ref === 'string' && ref.trim().length >= 3) {
        const key = norm(ref).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(^|\\W)${key}($|\\W)`);
        const hits = Object.values(state.items).filter(i => re.test(norm(i.name)));
        if (hits.length === 1) id = hits[0].id;
    }
    if (!id && required) fail(`Unknown item "${ref}"`);
    return id;
}

/** Walk up the place tree: ["Living room", "Harbor View 804", "Bayside"]. */
export function placePath(state, id) {
    const out = [];
    const seen = new Set();
    while (id && state.places[id] && !seen.has(id)) {
        seen.add(id);
        out.push(state.places[id].name);
        id = state.places[id].parent;
    }
    return out;
}

export function relKey(from, to) {
    return `${from}>${to}`;
}

export function isPlayer(state, id) {
    return !!state.characters[id]?.player;
}

/**
 * v0.99.33: where the story is now, for the prompt: where the player is. The tracker often moved the
 * player ("to the bathroom") without moving the scene, and "Present" came out empty while two people
 * were in the same room. A scene set after the player's last move (a cutaway) is where the story is.
 */
export function herePlace(state) {
    // A scene set after the player's last move (a cutaway to someone else) stands.
    const p = Object.values(state.characters ?? {}).find(c => c.player);
    const moved = p?.location && state.places?.[p.location] && ((p.movedN ?? 0) > (state.scene?.setN ?? 0) || !state.scene?.location);
    // v0.99.72: a scene set to a building the player is inside (The Tower, while they stand in its
    // penthouse) means where they are: otherwise nobody in the penthouse counted as here.
    const inside = p?.location && state.scene?.location && p.location !== state.scene.location && state.places?.[p.location] && within(state, p.location, state.scene.location);
    return (moved || inside ? p.location : null) ?? state.scene?.location ?? null;
}

function within(state, id, outer) {
    for (let q = state.places?.[id]?.parent, n = 0; q && n < 30; q = state.places?.[q]?.parent, n++) if (q === outer) return true;
    return false;
}

export function playerId(state) {
    return Object.values(state.characters).find(c => c.player)?.id ?? null;
}
