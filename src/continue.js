// "Continue in a new chat": move the story into a fresh chat with the same character.

import { buildHandoff, handoffDone } from './handoff.js';
import { clone } from './state/history.js';
import { META_KEY, chatId, ctx, current, invalidate, meta, save } from './store.js';
import { busy, maintainChapters } from './tracker.js';
import { budgetChars } from './inject.js';
import { applyJob, buildJobPrompt, cleanSummary, validChapters } from './chapters.js';
import { callModel } from './model.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Chat-specific SillyTavern settings worth carrying over (the Author's Note). */
const CARRY = ['note_prompt', 'note_interval', 'note_position', 'note_depth', 'note_role'];

/**
 * Summarize what is left, open a new chat, start it from the current state with a handoff.
 * `onStep(text)` reports progress. Returns the new chat id.
 */
export async function continueInNewChat({ onStep = () => {} } = {}) {
    const c = ctx();
    const m = meta();
    if (!m?.enabled) throw new Error('Continuum Next is not on in this chat');
    const sp = c.streamingProcessor;
    if (sp && !sp.isFinished) throw new Error('Wait for the reply to finish first');
    for (let n = 0; busy() && n < 60; n++) { onStep('Waiting for tracking to finish…'); await sleep(500); }
    if (busy()) throw new Error('Tracking is still running; try again in a moment');

    onStep('Summarizing the older part of the story…');
    await maintainChapters({ maxJobs: 20, force: true });

    const fromId = chatId();
    const chat = c.chat || [];
    const state = clone(current().state);
    const maxChars = Math.max(3000, Math.round(budgetChars() * 0.6));
    let handoff = buildHandoff({ chat, chapters: meta().chapters, from: fromId, clock: state.clock.now, maxChars });
    // Messages between the last full summary block and the quotes: summarize them too.
    if (handoff.gap) {
        onStep('Summarizing the last stretch before the quoted messages…');
        const valid = validChapters(meta().chapters, chat);
        const start = (valid.at(-1)?.end ?? 0) + 1, end = handoff.quotes[0].i - 1;
        const job = { kind: 'summarize', start, end, previous: valid.at(-1)?.text ?? '' };
        const { systemPrompt, prompt } = buildJobPrompt(job, chat);
        const text = cleanSummary(await callModel({ systemPrompt, prompt, maxTokens: 400, purpose: 'summary' }));
        if (text) {
            meta().chapters = applyJob(meta().chapters, chat, job, text);
            handoff = buildHandoff({ chat, chapters: meta().chapters, from: fromId, clock: state.clock.now, maxChars });
        }
    }
    const carried = Object.fromEntries(CARRY.filter(k => c.chatMetadata?.[k] !== undefined).map(k => [k, c.chatMetadata[k]]));
    const fresh = {
        v: 1, enabled: true, createdAt: Date.now(),
        base: state,
        campaign: clone(m.campaign ?? null),
        style: m.style ? clone(m.style) : undefined,
        packs: m.packs ? clone(m.packs) : undefined, // narration packs and their options carry over (v0.67)
        turns: {}, review: [], lastExtraction: null,
        handoff, continuedFrom: fromId,
    };
    m.continuedAt = Date.now();
    await save();

    onStep('Opening a new chat…');
    const r = await c.executeSlashCommandsWithOptions('/newchat', { handleParserErrors: true, handleExecutionErrors: true, source: 'continuum-next' });
    if (r?.isError) throw new Error(r.errorMessage || 'Could not start a new chat');
    for (let n = 0; chatId() === fromId && n < 40; n++) await sleep(250);
    const newId = chatId();
    if (!newId || newId === fromId) throw new Error('The new chat did not open');

    const c2 = ctx();
    Object.assign(c2.chatMetadata, carried);
    c2.chatMetadata[META_KEY] = fresh;
    await c2.saveMetadata();
    // Hide the greeting from the AI: the story is already past it.
    const first = (c2.chat || [])[0];
    if (first && !first.is_user && !first.is_system) {
        await c2.executeSlashCommandsWithOptions('/hide 0', { handleParserErrors: true, handleExecutionErrors: true, source: 'continuum-next' });
    }
    invalidate();
    return { id: newId, handoff };
}

/** After each message: retire the handoff once the first exchange in the new chat is done. */
export async function checkHandoff(chat = null) {
    const m = meta();
    if (!m?.handoff || m.handoff.retired) return false;
    if (!handoffDone(chat || ctx().chat || [])) return false;
    m.handoff.retired = Date.now();
    await save();
    return true;
}
