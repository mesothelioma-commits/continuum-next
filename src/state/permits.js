// Standing go-aheads (v0.69): someone may do something without asking first ("photograph me
// whenever you want", "you don't have to wait for me to start something"). A fact only says the
// permission exists; this makes it something the character uses. Once `every` story hours pass
// without it being used, the prompt asks the reply to look for a moment. The tracker records it
// being given (permit.add), used (permit.use) and taken back (permit.end).

import { diffMinutes } from '../clock.js';
import { charId, fail, newId, playerId } from './model.js';

const first = (s, id) => (s.characters[id]?.name ?? id).split(' ')[0];
const names = (s, id, text) => new RegExp(`\\b${first(s, id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text);

function permitId(s, ref) {
    const all = s.permits ?? {};
    if (all[ref]) return ref;
    const n = String(ref ?? '').toLowerCase();
    const hit = Object.values(all).find(p => p.id.toLowerCase() === n || p.what.toLowerCase() === n);
    return hit?.id ?? fail(`No standing go-ahead "${ref}"`);
}

export const PERMIT_OPS = {
    /**
     * { who, from, what, every?, permit? } — who may do what without asking; from: who gave it.
     * every: story hours after which an unused go-ahead is brought up (default 24). permit: an
     * existing one to widen or reword (the same two people), instead of adding another.
     */
    'permit.add'(s, op, ctx) {
        let who = charId(s, op.who), from = charId(s, op.from);
        // "who" is the one who may now do it, "from" the one who gave it. The tracker sometimes
        // swaps them; "Robin may film Robin" is the tell: the go-ahead names its own holder and
        // not the giver it is about (v0.86.6).
        if (who !== from && names(s, who, op.what ?? '') && !names(s, from, op.what ?? '')) [who, from] = [from, who];
        if (who === from) fail('A go-ahead is given by one person to another');
        const what = String(op.what ?? '').trim();
        if (!what || what.length > 300) fail('what: what they may do, up to 300 characters');
        const every = op.every == null ? 24 : Number(op.every);
        if (!(every >= 1 && every <= 24 * 30)) fail('every: 1 to 720 hours');
        const all = (s.permits ??= {});
        if (op.permit) {
            const p = all[permitId(s, op.permit)];
            if (p.who !== who || p.from !== from) fail('That go-ahead is between other people');
            Object.assign(p, { what, every });
            return p.id;
        }
        // The same words again (the tracker tends to re-record it): nothing new.
        const same = Object.values(all).find(p => p.who === who && p.from === from && p.what.toLowerCase() === what.toLowerCase());
        if (same) return same.id;
        const id = newId(all, `${first(s, who)} ${what}`.slice(0, 40));
        all[id] = { id, who, from, what, every, at: s.clock.now, lastUsed: null, uses: 0 };
        return id;
    },
    /** { permit } — they just used it. */
    'permit.use'(s, op) {
        const p = s.permits[permitId(s, op.permit)];
        p.lastUsed = s.clock.now;
        p.uses = (p.uses ?? 0) + 1;
    },
    /** { permit } — the one who gave it takes it back. */
    'permit.end'(s, op) {
        delete s.permits[permitId(s, op.permit)];
    },
};

export const PERMIT_MODEL_OPS = ['permit.add', 'permit.use', 'permit.end'];

function since(s, at) {
    const h = diffMinutes(at, s.clock.now) / 60;
    return h < 1 ? 'under an hour ago' : h < 48 ? `${Math.round(h)} hours ago` : `${Math.round(h / 24)} days ago`;
}

/**
 * For the prompt: every go-ahead, and the ones that are due — the one who has it is here with the
 * one who gave it, it is not the player's (the reply never acts for the player), and it has gone
 * unused for `every` hours.
 */
export function permitLines(s) {
    const list = Object.values(s.permits ?? {});
    if (!list.length) return { lines: [], due: [] };
    const here = s.scene?.location;
    const player = playerId(s);
    const lines = list.map(p => `- ${first(s, p.who)} may, without asking ${first(s, p.from)} first: ${p.what} (${p.lastUsed ? `last used ${since(s, p.lastUsed)}` : 'not used yet'})`);
    const due = list.filter(p => p.who !== player && here
        && s.characters[p.who]?.location === here && s.characters[p.from]?.location === here
        && diffMinutes(p.lastUsed ?? p.at, s.clock.now) >= p.every * 60)
        .map(p => `${first(s, p.who)} has a standing go-ahead from ${first(s, p.from)} (${p.what}) and has ${p.lastUsed ? `not used it since ${since(s, p.lastUsed)}` : 'not used it yet'}. ${first(s, p.from)} wants it used: when a moment in this scene fits, ${first(s, p.who)} does it without asking, on ${first(s, p.who)}'s own initiative.`);
    return { lines, due };
}
