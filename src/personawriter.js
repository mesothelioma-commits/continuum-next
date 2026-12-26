// Personality builder (v0.99.65, Personalities pack): one background model call builds a deeper
// personality for someone (see state/persona.js). From the People app it comes back as a draft the
// player reads, edits and saves; on its own, after a reply, it builds one recurring made-up person
// at a time and saves it as the player's. Never per reply; never blocks the story.

import { factLive } from './state/ops.js';
import { ctx, meta, current, commitOps } from './store.js';
import { offStory } from './state/history.js';
import { nameMentions, identityLine, npcOf } from './state/npc.js';
import { parsePersona, personaCandidates, personaConfig, personaPrompt } from './state/persona.js';
import { callModel } from './model.js';
import { host } from './host.js';

let busy = false;
const generating = () => { const sp = ctx().streamingProcessor; return !!(sp && !sp.isFinished); };
const str = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** What the state already says about someone, for the builder. Pure. */
export function personaKnown(s, id) {
    const c = s.characters[id];
    const first = c.name.split(' ')[0].toLowerCase();
    const v = s.voices?.[id];
    const facts = Object.values(s.facts ?? {}).filter(f => !f.ended && factLive(s, f) && f.text.toLowerCase().includes(first)).slice(-30).map(f => `- ${str(f.text, 300)}`);
    return [
        npcOf(s, id) && `Who: ${identityLine(npcOf(s, id))}`,
        c.description && `Description: ${str(c.description, 1500)}`,
        c.profile && `Profile: ${str(c.profile, 2500)}`,
        v && `How they talk: ${[v.dialect, v.manner, v.humor, v.argues, v.affection].filter(Boolean).map(x => str(x, 300)).join(' ')}`,
        facts.length && `Facts (true; build on them):\n${facts.join('\n')}`,
    ].filter(Boolean);
}

/**
 * Build `who`'s personality. Returns { name, persona } (not saved), or null. `seed`: the player's few words.
 * With save, it is saved as the player's ops (or marked tried when it came back unusable).
 */
export async function buildPersona(who = null, { seed = '', save = false } = {}) {
    const m = meta();
    if (!m?.enabled || busy) return null;
    const s = current()?.state;
    if (!s || !personaConfig(s)) return null;
    const id = who ?? personaCandidates(s)[0];
    const c = id && s.characters?.[id];
    if (!c) return null;
    busy = true;
    try {
        const texts = nameMentions((ctx().chat ?? []).filter(x => !offStory(x)).map(x => x.mes), c.name, { first: 6, last: 14 });
        const { systemPrompt, prompt } = personaPrompt(s, id, { texts, seed, known: personaKnown(s, id) });
        let p = null;
        for (let tries = 0; tries < 2 && !p; tries++) {
            if (meta() !== m) return null;
            p = parsePersona(await callModel({ systemPrompt, prompt, maxTokens: 2200, purpose: 'personas' }));
        }
        if (meta() !== m) return null;
        if (save) {
            await commitOps([p ? { op: 'persona.set', who: c.name, ...p } : { op: 'persona.tried', who: c.name }], 'user');
            host().changed();
        }
        return p ? { name: c.name, persona: p } : null;
    } finally {
        busy = false;
    }
}

/** After a reply: build the next recurring made-up person's personality, when the pack builds them on its own. */
export async function writePersonas() {
    const s = current()?.state;
    const c = s && personaConfig(s);
    if (!c || c.auto === false || generating() || !personaCandidates(s).length) return null;
    try { return (await buildPersona(null, { save: true }))?.name ?? null; } catch { return null; }
}
