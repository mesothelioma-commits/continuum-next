// Stance writer (v0.99.76): one model call that drafts stances for a character (state/stancegen.js).
// Returns the draft; the player keeps what they want on the phone. Saves nothing itself.
import { current, meta } from './store.js';
import { catalogOf } from './packs.js';
import { parseStances, stancePrompt } from './state/stancegen.js';
import { callModel } from './model.js';

export async function suggestStances(id, { seed = '' } = {}) {
    const s = current()?.state;
    if (!s?.characters?.[id]) return [];
    const acts = catalogOf(meta()?.packs).acts.map(a => ({ id: a.id, label: a.label }));
    const { systemPrompt, prompt } = stancePrompt(s, id, acts, { seed });
    for (let tries = 0; tries < 2; tries++) {
        const items = parseStances(s, id, await callModel({ systemPrompt, prompt, maxTokens: 3000, purpose: 'stances' }), acts);
        if (items.length) return items;
    }
    return [];
}
