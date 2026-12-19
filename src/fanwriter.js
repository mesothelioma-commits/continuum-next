// Background fan writer: after tracking, the model rewrites new fan comments and messages
// from their gists into real words (see state/fantext.js). One call per batch, plus one per
// video the first time fans talk about it (what viewers saw). Never blocks the story.

import { ctx, meta, settings, current, invalidate, save } from './store.js';
import { callModel } from './model.js';
import { describePrompt, parseWriter, pendingFanText, recordingMessages, releasesToDescribe, sigOf, writerPrompt } from './state/fantext.js';

let busy = false;
const generating = () => { const sp = ctx().streamingProcessor; return !!(sp && !sp.isFinished); };

/** Write pending fan words. Returns how many items got words. */
export async function writeFans({ maxBatches = 2 } = {}) {
    const m = meta();
    if (!m?.enabled || busy || !settings().fanWriter) return 0;
    busy = true;
    let done = 0;
    try {
        for (let n = 0; n < maxBatches; n++) {
            if (generating() || meta() !== m) break;
            const store = (m.fanText ??= { items: {}, releases: {} });
            const s = current()?.state;
            if (!s) break;
            const batch = pendingFanText(s, store, { max: settings().fanWriterBatch || 8 });
            if (!batch.length) break;
            for (const pid of releasesToDescribe(s, store, batch).slice(0, 2)) await describe(m, current(), pid);
            if (meta() !== m) break;
            const { systemPrompt, prompt } = writerPrompt(s, store, batch);
            const raw = await callModel({ systemPrompt, prompt, maxTokens: 1400, purpose: 'fans' });
            if (meta() !== m) break;
            const words = parseWriter(raw, batch);
            for (const { x } of batch) {
                if (words[x.id]) { store.items[x.id] = { sig: sigOf(x), text: words[x.id] }; done++; }
                else store.items[x.id] = { failed: sigOf(x) }; // keep the gist; do not retry forever
            }
            const ids = Object.keys(store.items);
            if (ids.length > 600) for (const id of ids.slice(0, ids.length - 600)) delete store.items[id];
            invalidate();
            await save();
            window.dispatchEvent(new Event('cn:changed'));
        }
    } catch (e) {
        console.warn('[Continuum Next] fan writer failed', e);
    } finally {
        busy = false;
    }
    return done;
}

async function describe(m, d, pid) {
    const p = d.state.projects[pid];
    const chat = ctx().chat || [];
    const idx = recordingMessages(d.rows, pid);
    // Long recordings: every message keeps its share of about 12,000 characters, so the
    // whole video is covered, start to end.
    const msgs = idx.map(i => chat[i]).filter(x => x && !x.is_system);
    const each = Math.max(200, Math.floor(12000 / Math.max(1, msgs.length)));
    const text = msgs.map(x => `${x.name}: ${String(x.mes).length > each ? String(x.mes).slice(0, each) + '…' : x.mes}`).join('\n\n');
    if (!text) { m.fanText.releases[pid] = { text: p.notes || '' }; return; }
    const { systemPrompt, prompt } = describePrompt(p, text);
    const raw = await callModel({ systemPrompt, prompt, maxTokens: 400, purpose: 'fans' });
    m.fanText.releases[pid] = { text: String(raw ?? '').trim().slice(0, 1200) };
}
