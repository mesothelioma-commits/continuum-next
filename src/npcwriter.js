// NPC writer (v0.99.26): after tracking, the background model writes the profile of one person the
// story made up who has none yet (see state/npc.js). Saved as the player's ops on the latest
// message. One call per person, never per reply; never blocks the story.

import { ctx, meta, current, commitOps } from './store.js';
import { offStory } from './state/history.js';
import { npcBedPrompt, npcCandidates, npcConfig, npcOps, npcPrompt, parseNpc, parseNpcBed } from './state/npc.js';
import { catalogOf } from './packs.js';
import { callModel } from './model.js';
import { host } from './host.js';

let busy = false;
const generating = () => { const sp = ctx().streamingProcessor; return !!(sp && !sp.isFinished); };

/**
 * Write the profile of one person (`who`, a character id), or of the next one who needs it.
 * Returns the person's name, or null when there was nobody to do. `force` redoes a profile.
 */
export async function profileNpc(who = null, { force = false } = {}) {
    const m = meta();
    if (!m?.enabled || busy) return null;
    const s = current()?.state;
    if (!s || !npcConfig(s)) return null;
    const id = who ?? npcCandidates(s)[0];
    const c = id && s.characters?.[id];
    if (!c || c.player || (!force && s.npcs?.[id])) return null;
    busy = true;
    try {
        const acts = catalogOf(m.packs).acts.map(a => ({ id: a.id, label: a.label }));
        const world = s.campaign?.world?.title ?? Object.values(s.places ?? {}).find(p => p.kind === 'city' || p.kind === 'town')?.name ?? '';
        const texts = (ctx().chat ?? []).filter(x => !offStory(x)).map(x => x.mes);
        const { systemPrompt, prompt } = npcPrompt(s, id, { texts, acts, world });
        let p = null;
        for (let tries = 0; tries < 2 && !p; tries++) {
            if (meta() !== m) return null;
            p = parseNpc(await callModel({ systemPrompt, prompt, maxTokens: 1800, purpose: 'npcs' }), { acts, name: c.name });
        }
        // The In bed part comes last and a tired model can leave it blank: ask for it on its own.
        if (p && !p.bed && meta() === m) {
            const b = npcBedPrompt(s, id, p, { texts, acts });
            p.bed = parseNpcBed(await callModel({ systemPrompt: b.systemPrompt, prompt: b.prompt, maxTokens: 900, purpose: 'npcs' }), { acts });
        }
        if (meta() !== m) return null;
        const now = current()?.state ?? s;
        await commitOps(p ? npcOps(now, id, p) : [{ op: 'npc.tried', who: c.name }], 'user');
        host().changed();
        return p ? c.name : null;
    } finally {
        busy = false;
    }
}

/** After a reply: profile the next person who needs one, when the pack writes them on its own. */
export async function writeNpcs() {
    const s = current()?.state;
    const c = s && npcConfig(s);
    if (!c || c.auto === false || generating()) return null;
    try { return await profileNpc(); } catch { return null; }
}
