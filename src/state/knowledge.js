// Knowledge with certainty: what characters believe (suspect, believe, are sure of),
// whether a belief is wrong, outdated knowledge when a fact changes behind someone's
// back, and "last seen": where each character last saw things and people, so a
// character who was out of the room does not know what moved while they were away.

import { diffMinutes } from '../clock.js';
import { personaPass } from './persona.js';
import { charId, fail, lookup, newId, playerId } from './model.js';
import { lightAt } from './physical.js';

export const CERTAINTY = ['suspects', 'believes', 'sure'];
export const SOURCES = ['saw', 'told', 'heard', 'guess', 'assumes', 'remembers'];

// ---------- last seen ----------
/** Update everyone's last-seen record from what is in front of them now. Deterministic. */
export function knowledgePass(s) {
    personaPass(s); // v0.99.65: who shares the player's scene, by day (Personalities pack)
    const seen = (s.lastSeen ??= {});
    const chars = Object.values(s.characters);
    const itemsAt = new Map();
    for (const it of Object.values(s.items)) {
        if (it.holder?.type !== 'place') continue;
        if (!itemsAt.has(it.holder.ref)) itemsAt.set(it.holder.ref, []);
        itemsAt.get(it.holder.ref).push(it.id);
    }
    for (const v of chars) {
        if (!v.location || lightAt(s, v.location) === 'dark') continue;
        const mine = (seen[v.id] ??= { items: {}, people: {} });
        const here = v.location;
        // Things that were here when last seen but are gone now: noticed missing.
        for (const [id, place] of Object.entries(mine.items)) {
            if (place === here && s.items[id]?.holder?.ref !== here) delete mine.items[id];
        }
        for (const id of itemsAt.get(here) ?? []) mine.items[id] = here;
        for (const o of chars) {
            if (o.id === v.id) continue;
            if (o.location === here) mine.people[o.id] = here;
            else if (mine.people[o.id] === here) delete mine.people[o.id]; // they are not where I last saw them
        }
    }
}

/** For a viewer: things and people whose real place differs from where they last saw them. */
export function staleViews(s, who, { words = null, limit = 4 } = {}) {
    const mine = s.lastSeen?.[who];
    if (!mine) return [];
    const out = [];
    const place = id => s.places[id]?.name ?? 'somewhere';
    for (const [id, last] of Object.entries(mine.people)) {
        const o = s.characters[id];
        if (!o || o.location === last) continue;
        out.push({ kind: 'person', text: `${nm(s, who)} last saw ${nm(s, id)} in the ${place(last)} and does not know ${nm(s, id)} has since gone ${o.location ? `to the ${place(o.location)}` : 'elsewhere'}` });
    }
    for (const [id, last] of Object.entries(mine.items)) {
        const it = s.items[id];
        if (!it || it.holder?.ref === last) continue;
        if (words && !words.some(w => it.name.toLowerCase().includes(w))) continue;
        const now = it.holder?.type === 'place' ? `in the ${place(it.holder.ref)}` : it.holder?.type === 'worn' || it.holder?.type === 'carried' ? `with ${nm(s, it.holder.ref)}` : 'gone';
        out.push({ kind: 'item', text: `${nm(s, who)} thinks the ${it.name} is still in the ${place(last)} (it is now ${now})` });
        if (out.length >= limit + 4) break;
    }
    return out.slice(0, limit + 2);
}

const nm = (s, id) => (s.characters[id]?.name ?? String(id)).split(' ')[0];

// ---------- beliefs ----------
function findBelief(s, who, ref) {
    if (s.beliefs?.[ref]) return ref;
    const t = String(ref ?? '').toLowerCase();
    return Object.values(s.beliefs ?? {}).find(b => (!who || b.who === who) && b.text.toLowerCase() === t)?.id ?? null;
}

export const KNOWLEDGE_OPS = {
    'belief.set'(s, op) {
        const who = charId(s, op.who);
        const textIn = op.text != null ? String(op.text).trim().slice(0, 400) : null;
        let id = op.belief ? findBelief(s, null, op.belief) : textIn ? findBelief(s, who, textIn) : null;
        if (op.belief && !id) fail(`Unknown belief "${op.belief}"`);
        if (!id) {
            if (!textIn) fail('A belief needs text');
            id = newId(s.beliefs ??= {}, `${nm(s, who)}-${textIn.slice(0, 30)}`);
            s.beliefs[id] = { id, who, text: textIn, certainty: 'believes', source: '', wrong: null, truth: '', fact: null, at: s.clock.now };
        }
        const b = s.beliefs[id];
        if (textIn) b.text = textIn;
        if (op.certainty !== undefined) {
            if (!CERTAINTY.includes(op.certainty)) fail(`certainty must be one of: ${CERTAINTY.join(', ')}`);
            b.certainty = op.certainty;
        }
        if (op.source !== undefined) {
            if (op.source && !SOURCES.includes(op.source)) fail(`source must be one of: ${SOURCES.join(', ')}`);
            b.source = op.source || '';
        }
        if (op.wrong !== undefined) b.wrong = op.wrong === null ? null : !!op.wrong;
        if (op.truth !== undefined) b.truth = String(op.truth ?? '').slice(0, 300);
        if (op.fact !== undefined) b.fact = op.fact ? (lookup(s.facts, op.fact) ?? fail(`Unknown fact "${op.fact}"`)) : null;
        b.at = s.clock.now;
        return id;
    },
    'belief.drop'(s, op) {
        const id = findBelief(s, op.who ? charId(s, op.who) : null, op.belief) ?? fail(`Unknown belief "${op.belief}"`);
        delete s.beliefs[id];
    },
    /** A fact changed. Only `toldTo` (default: everyone present; everyone for a change by hand) learn the new version. */
    'fact.change'(s, op, ctx = {}) {
        const id = lookup(s.facts, op.fact) ?? fail(`Unknown fact "${op.fact}"`);
        const f = s.facts[id];
        const next = String(op.text ?? '').trim().slice(0, 1500);
        if (!next) fail('Missing text');
        if (next === f.text) fail('Nothing changed');
        const old = f.text;
        f.text = next;
        const loc = s.scene.location;
        // v0.70.2: a correction by hand is not a story event: everyone learns it, so nobody is left
        // holding the old version as an out-of-date belief.
        const told = op.toldTo != null
            ? [].concat(op.toldTo).map(x => charId(s, x))
            : ctx.src === 'user' ? Object.keys(s.characters)
            : Object.values(s.characters).filter(c => loc && c.location === loc).map(c => c.id);
        outdateFact(s, f, old, told);
    },
    /** The belief turns out true and is now known: it becomes (or joins) a fact. */
    'belief.confirm'(s, op) {
        const id = findBelief(s, op.who ? charId(s, op.who) : null, op.belief) ?? fail(`Unknown belief "${op.belief}"`);
        const b = s.beliefs[id];
        if (b.wrong) fail('That belief is marked wrong; drop it instead');
        if (b.fact && s.facts[b.fact]) {
            const f = s.facts[b.fact];
            if (!f.knownBy.includes('all') && !f.knownBy.includes(b.who)) f.knownBy.push(b.who);
        } else {
            const fid = newId(s.facts, b.text.slice(0, 40));
            s.facts[fid] = { id: fid, text: b.text, knownBy: [b.who], at: s.clock.now, tags: [], keys: [] };
        }
        delete s.beliefs[id];
    },
};

export const KNOWLEDGE_MODEL_OPS = ['belief.set', 'belief.drop', 'belief.confirm', 'fact.change'];

/**
 * A fact changed. Those who were told (or are present, by default) learn the new
 * version; everyone else who knew the old one keeps it as an outdated belief.
 */
export function outdateFact(s, f, oldText, toldTo) {
    if (f.knownBy.includes('all')) {
        if (!toldTo) return;
        f.knownBy = Object.keys(s.characters);
    }
    const learners = new Set(toldTo ?? []);
    for (const who of [...f.knownBy]) {
        if (learners.has(who)) continue;
        const id = newId(s.beliefs ??= {}, `${nm(s, who)}-${oldText.slice(0, 30)}`);
        s.beliefs[id] = { id, who, text: oldText, certainty: 'sure', source: 'remembers', wrong: true, truth: f.text, fact: f.id, at: s.clock.now, outdated: true };
        f.knownBy = f.knownBy.filter(x => x !== who);
    }
    for (const who of learners) if (!f.knownBy.includes(who)) f.knownBy.push(who);
}

/** Prompt lines: what the AI characters here believe, and what they have missed. */
export function beliefLines(s, { words = [] } = {}) {
    const loc = s.scene.location;
    const player = playerId(s);
    const ai = Object.values(s.characters).filter(c => c.id !== player && loc && c.location === loc).map(c => c.id);
    const lines = [];
    const CERT = { suspects: 'suspects', believes: 'believes', sure: 'is sure' };
    for (const b of Object.values(s.beliefs ?? {})) {
        if (!ai.includes(b.who)) continue;
        const how = b.outdated ? `still thinks (out of date)` : CERT[b.certainty] ?? 'believes';
        const src = b.source && !b.outdated ? ` [${b.source}]` : '';
        const tail = b.wrong ? ` (wrong${b.truth ? `: actually ${b.truth}` : ''}; ${nm(s, b.who)} does not know)` : '';
        lines.push(`${nm(s, b.who)} ${how}: ${b.text}${src}${tail}`);
    }
    for (const who of ai) for (const v of staleViews(s, who, { words })) lines.push(v.text);
    return lines;
}

export { diffMinutes };
