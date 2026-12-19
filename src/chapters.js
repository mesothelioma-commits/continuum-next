// Story-so-far summaries. Older messages are summarized in blocks ("chapters")
// before they fall out of the model's context window; consecutive chapters are
// later merged so the list stays short. Each chapter stores a hash of the
// messages it covers, so editing or deleting one of them invalidates it and the
// block is summarized again. Pure module: the caller does the model call.

import { hash, messageKey, offStory } from './state/history.js';

export const CHAPTER_DEFAULTS = {
    size: 16,       // messages per chapter
    lead: 12,       // start summarizing this many messages before they leave the context
    keepLast: 6,    // never summarize the newest messages
    mergeAfter: 10, // when more chapters than this exist, merge the oldest few
    mergeCount: 4,
};

export function rangeHash(chat, start, end) {
    return hash(chat.slice(start, end + 1).map(messageKey).join(','));
}

/** Chapters whose messages are unchanged, sorted, non-overlapping. */
export function validChapters(chapters, chat) {
    const out = [];
    let next = 0;
    for (const c of [...(chapters || [])].sort((a, b) => a.start - b.start)) {
        if (c.start < next || c.end >= chat.length || c.end < c.start) continue;
        if (rangeHash(chat, c.start, c.end) !== c.hash) continue;
        out.push(c);
        next = c.end + 1;
    }
    return out;
}

/**
 * What to do next, or null.
 * cutoff: index of the oldest message still in the model's context (SillyTavern's
 * lastInContextMessageId); 0 or unknown means everything fits and nothing is needed.
 */
export function nextJob(chapters, chat, cutoff, opts = {}) {
    const o = { ...CHAPTER_DEFAULTS, ...opts };
    if (!cutoff || cutoff <= 0) return null;
    const valid = validChapters(chapters, chat);
    const limit = Math.min(cutoff + o.lead, chat.length - 1 - o.keepLast); // last index we may summarize
    // First uncovered gap.
    let start = 0;
    for (const c of valid) {
        if (c.start > start) break;
        start = c.end + 1;
    }
    const nextStart = valid.find(c => c.start > start)?.start ?? Infinity;
    const end = Math.min(start + o.size - 1, nextStart - 1);
    const fullBlock = end - start + 1 >= o.size || nextStart !== Infinity;
    if (end <= limit && fullBlock && end >= start) {
        const prev = valid.filter(c => c.end < start).at(-1);
        return { kind: 'summarize', start, end, previous: prev?.text ?? '' };
    }
    if (valid.length > o.mergeAfter) {
        const group = valid.slice(0, o.mergeCount);
        return { kind: 'merge', start: group[0].start, end: group.at(-1).end, parts: group.map(c => c.text), level: Math.max(...group.map(c => c.level || 0)) + 1 };
    }
    return null;
}

const clip = (t, n) => (t.length > n ? t.slice(0, n) + '…' : t);

export function buildJobPrompt(job, chat) {
    const systemPrompt = 'You write concise continuity summaries of a roleplay story. Plain prose, past tense, third person, real names. No commentary, no headings.';
    if (job.kind === 'merge') {
        return {
            systemPrompt,
            prompt: `Combine these consecutive summaries into one summary of at most 150 words. Keep decisions, agreements, promises, revealed secrets, changes in relationships, money and anything later scenes may refer to. Drop small talk.\n\n${job.parts.map((p, i) => `Part ${i + 1}: ${p}`).join('\n\n')}\n\nSummary:`,
        };
    }
    const lines = chat.slice(job.start, job.end + 1).filter(m => !offStory(m)).map(m => `${m.name || (m.is_user ? 'Player' : 'Character')}: ${clip(String(m.mes || '').replace(/\s+/g, ' ').trim(), 1800)}`);
    return {
        systemPrompt,
        prompt: `${job.previous ? `Story so far: ${job.previous}\n\n` : ''}Summarize what happens in these messages in at most 120 words. Keep decisions, agreements, promises, revealed secrets, changes in relationships, money, and details later scenes may refer to. Do not repeat the story so far.\n\n${lines.join('\n\n')}\n\nSummary:`,
    };
}

export function cleanSummary(raw) {
    let t = String(raw ?? '').trim().replace(/^```[a-z]*\s*|```$/g, '').replace(/^(summary|story so far)\s*:\s*/i, '').trim();
    t = t.replace(/\s*\n\s*/g, ' ');
    if (!t) throw new Error('empty summary');
    return clip(t, 1500);
}

/** Apply a finished job's text to the chapter list. */
export function applyJob(chapters, chat, job, text) {
    const keep = validChapters(chapters, chat).filter(c => c.end < job.start || c.start > job.end);
    keep.push({ start: job.start, end: job.end, hash: rangeHash(chat, job.start, job.end), text, level: job.level ?? 0, at: Date.now() });
    return keep.sort((a, b) => a.start - b.start);
}

/** Summaries of messages the model can no longer see. */
export function chaptersOutOfView(chapters, chat, cutoff) {
    if (!cutoff) return [];
    return validChapters(chapters, chat).filter(c => c.start < cutoff); // includes a chapter that is partly out of view
}
