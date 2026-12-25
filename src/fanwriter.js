// Background fan writer: after tracking, the model rewrites new fan comments and messages
// from their gists into real words (see state/fantext.js). One call per batch, plus one per
// video the first time fans talk about it (what viewers saw). Never blocks the story.

import { ctx, meta, settings, current, invalidate, save, commitOps } from './store.js';
import { offStory } from './state/history.js';
import { voiceLines } from './state/voice.js';
import { fanPerson, parsePerson, personOps, personPrompt, storyMentions } from './state/fanperson.js';
import { catalogOf } from './packs.js';
import { callModel } from './model.js';
import { describePrompt, parseReplies, parseWriter, replyPicks, replyPrompt, spokenSamples, pendingFanText, recordingMessages, releasesToDescribe, sigOf, writerPrompt } from './state/fantext.js';
import { host } from './host.js';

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
            host().changed();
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

/**
 * v0.88: answer n randomly picked comments as the channel's creators, in their own voices
 * (one model call). The replies are recorded like ones typed on the fan desk.
 * Returns { done, asked } or { done: 0, reason }.
 */
let replying = false;
export async function autoReply({ n = 5, what = 'comments' } = {}) {
    const m = meta();
    if (!m?.enabled) return { done: 0, reason: 'Continuum Next is not on in this chat' };
    if (replying) return { done: 0, reason: 'Already writing replies' };
    if (generating()) return { done: 0, reason: 'Wait for the reply to finish' };
    const s = current()?.state;
    const picks = s ? replyPicks(s, { n, rand: Math.random, what }) : [];
    if (!picks.length) return { done: 0, reason: `No unanswered ${what} to reply to` };
    replying = true;
    try {
        const chat = (ctx().chat || []).filter(x => !offStory(x));
        const playerLines = spokenSamples(chat.filter(x => x.is_user).slice(-60).map(x => x.mes));
        const { systemPrompt, prompt } = replyPrompt(s, picks[0].o, picks, { store: m.fanText, voices: voiceLines(s, { max: 6 }), playerLines, what });
        const raw = await callModel({ systemPrompt, prompt, maxTokens: 200 + 130 * picks.length, purpose: 'fans' });
        if (meta() !== m) return { done: 0, reason: 'The chat changed' };
        const replies = parseReplies(raw, picks, s);
        if (!replies.length) return { done: 0, reason: 'The model gave no usable replies; try again' };
        const { applied, rejected } = await commitOps(replies.map(r => (what === 'messages' ? { op: 'message.reply', message: r.x.id, text: r.reply, by: r.by } : { op: 'comment.set', comment: r.x.id, reply: r.reply, by: r.by })), 'user');
        host().changed();
        return { done: applied, asked: picks.length, rejected: rejected.length, by: [...new Set(replies.map(r => r.by.split(' ')[0]))] };
    } finally {
        replying = false;
    }
}

/**
 * v0.89: draft the person behind a fan (one model call). Returns { person, ops } for the review
 * screen; nothing is saved until the player confirms (savePerson).
 */
export async function draftPerson(outletId, user, { gender = null } = {}) {
    const m = meta();
    if (!m?.enabled) throw new Error('Continuum Next is not on in this chat');
    if (generating()) throw new Error('Wait for the reply to finish');
    const s = current()?.state;
    const o = s?.outlets?.[outletId];
    if (!o?.fans) throw new Error('No fan platform');
    if (fanPerson(s, o, user)) throw new Error(`${user} is already ${fanPerson(s, o, user).name}`);
    const acts = catalogOf(m.packs).acts.map(a => ({ id: a.id, label: a.label }));
    const world = Object.values(s.places ?? {}).find(p => p.kind === 'city' || p.kind === 'town')?.name ?? '';
    // v0.98.3: what the story already says about them, and the gender the player chose (if any).
    const mentions = storyMentions((ctx().chat ?? []).filter(x => !offStory(x)).map(x => x.mes), user);
    const { systemPrompt, prompt } = personPrompt(s, o, user, { acts, world, mentions, gender });
    const taken = [...Object.values(s.characters ?? {}), ...Object.values(s.residents ?? {})].map(c => c.name);
    let person = null;
    for (let tries = 0; tries < 2; tries++) {
        const raw = await callModel({ systemPrompt, prompt, maxTokens: 1800, purpose: 'fans' });
        person = parsePerson(raw, { acts, taken });
        if (person && (!gender || person.gender.toLowerCase() === gender)) break;
    }
    if (!person) throw new Error('The model gave no usable person; try again');
    const off = gender && person.gender.toLowerCase() !== gender ? `The draft came out as ${person.gender}, not ${gender}: regenerate, or edit it below.` : null;
    return { person, acts, taken, error: off };
}

/** Save a reviewed person: their ops, as the player's, on the latest message. */
export async function savePerson(outletId, user, person) {
    const ops = personOps({ id: outletId }, user, person);
    const r = await commitOps(ops, 'user');
    host().changed();
    return r;
}
