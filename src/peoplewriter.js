// People check (v0.99.39): after tracking, fill what is missing for people in the scene (gender,
// pronouns, age, anatomy, looks): first from what the chat already says, then, for what is left, with
// one background model call. Saved as the player's ops, so tracking cannot change them. Never blocks the story.

import { ctx, meta, current, commitOps } from './store.js';
import { offStory } from './state/history.js';
import { FILLS, inferPerson, parsePeople, peopleCandidates, peopleConfig, peopleGaps, peoplePrompt, personOps } from './state/people.js';
import { callModel } from './model.js';
import { host } from './host.js';

let busy = false;
const generating = () => { const sp = ctx().streamingProcessor; return !!(sp && !sp.isFinished); };
const storyTexts = () => (ctx().chat ?? []).filter(x => !offStory(x)).slice(-40).map(x => x.mes);

/** Fill the gaps of `who` (a character id), or of everyone in the scene who has some. Returns the names completed. */
export async function fillPeople({ who = null } = {}) {
    const m = meta();
    if (!m?.enabled || busy) return [];
    let s = current()?.state;
    if (!s || !peopleConfig(s)) return [];
    const ids = who ? [who].filter(id => s.characters?.[id]) : peopleCandidates(s);
    if (!ids.length) return [];
    busy = true;
    try {
        // 1. What the chat already says.
        const first = ids.flatMap(id => personOps(s, id, inferPerson(s, id), 'story'));
        if (first.length) await commitOps(first, 'user');
        s = current()?.state ?? s;
        // 2. The model, for what is still missing.
        const left = ids.filter(id => peopleGaps(s, id).some(g => FILLS.includes(g)));
        let found = {};
        if (left.length) {
            const { systemPrompt, prompt } = peoplePrompt(s, left, { texts: storyTexts() });
            if (meta() !== m) return [];
            found = parsePeople(s, left, await callModel({ systemPrompt, prompt, maxTokens: 600, purpose: 'people' }));
            if (meta() !== m) return [];
        }
        const now = current()?.state ?? s;
        const ops = left.flatMap(id => (found[id] ? personOps(now, id, found[id], 'model') : [{ op: 'person.tried', who: now.characters[id].name }]));
        if (ops.length) await commitOps(ops, 'user');
        host().changed();
        const end = current()?.state ?? now;
        return ids.filter(id => !peopleGaps(end, id).some(g => FILLS.includes(g))).map(id => end.characters[id].name);
    } finally {
        busy = false;
    }
}

/** After a reply: complete whoever in the scene has gaps, when the pack does it on its own. */
export async function checkPeople() {
    const s = current()?.state;
    const c = s && peopleConfig(s);
    if (!c || c.auto === false || generating() || !peopleCandidates(s).length) return [];
    try { return await fillPeople(); } catch { return []; }
}
