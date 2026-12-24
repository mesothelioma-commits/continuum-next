// Outfit writer (v0.99.37): after tracking, the background model picks what people in the scene are
// wearing when nothing is recorded (Outfits pack, see state/outfits.js). One call for everyone who
// needs it, only when someone does; saved as the player's ops. Never blocks the story.

import { ctx, meta, current, commitOps } from './store.js';
import { offStory } from './state/history.js';
import { herePlace } from './state/model.js';
import { onlyPicked, outfitCandidates, outfitConfig, outfitOps, outfitPrompt, parseOutfits } from './state/outfits.js';
import { callModel } from './model.js';
import { host } from './host.js';

let busy = false;
const storyTexts = () => (ctx().chat ?? []).filter(x => !offStory(x)).slice(-6).map(x => x.mes);
const generating = () => { const sp = ctx().streamingProcessor; return !!(sp && !sp.isFinished); };

/**
 * Pick outfits now. who: one character id (what they have on is replaced); all: everyone in the scene
 * whose clothes are unknown or only picked (the story's own clothes stay); neither: whoever needs one. Returns the names dressed.
 */
export async function pickOutfits({ who = null, all = false, replace = false } = {}) {
    const m = meta();
    if (!m?.enabled || busy) return [];
    const s = current()?.state;
    if (!s || !outfitConfig(s)) return [];
    const here = herePlace(s);
    const ids = who ? [who].filter(id => s.characters?.[id])
        : all ? Object.values(s.characters ?? {}).filter(c => here && c.location === here && onlyPicked(s, c.id)).map(c => c.id)
        : outfitCandidates(s, { texts: storyTexts() });
    if (!ids.length) return [];
    busy = true;
    try {
        const texts = storyTexts();
        const { systemPrompt, prompt } = outfitPrompt(s, ids, { texts });
        let picks = {};
        for (let tries = 0; tries < 2 && !Object.keys(picks).length; tries++) {
            if (meta() !== m) return [];
            picks = parseOutfits(s, ids, await callModel({ systemPrompt, prompt, maxTokens: 700, purpose: 'outfits' }));
        }
        if (meta() !== m) return [];
        const now = current()?.state ?? s;
        const ops = outfitOps(now, ids, picks, { replace: replace || !!who || all });
        const r = await commitOps(ops, 'user');
        host().changed();
        const refused = new Set((r.rejected ?? []).map(x => x.op?.who));
        return ids.filter(id => picks[id] && !refused.has(s.characters[id].name)).map(id => s.characters[id].name);
    } finally {
        busy = false;
    }
}

/** After a reply: dress whoever in the scene has nothing recorded, when the pack does it on its own. */
export async function writeOutfits() {
    const s = current()?.state;
    const c = s && outfitConfig(s);
    if (!c || c.auto === false || generating() || !outfitCandidates(s, { texts: storyTexts() }).length) return [];
    try { return await pickOutfits(); } catch { return []; }
}
