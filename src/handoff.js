// Continue a story in a fresh chat: a one-time handoff from the old chat.
//
// The new chat starts from the old chat's current state. Its greeting is hidden
// from the AI, and until the first exchange is done the AI also gets: summaries
// of the earlier story, the last messages quoted exactly, and who speaks next.
// The quotes are background only: they are never tracked, so no time, money,
// consent or item change happens twice.

import { validChapters } from './chapters.js';
import { offStory } from './state/history.js';

const clip = (t, n) => (t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + ' …' : t);
// v0.99.92 (audit LLM-109): the newest message keeps its end (what the next reply answers), not its start.
const clipEnd = (t, n) => (t.length > n ? '… ' + t.slice(t.length - n).replace(/^\S*\s+/, '') : t);

/**
 * Build the handoff from the old chat.
 * `maxChars` bounds the quoted messages (each quote is also clipped).
 */
export function buildHandoff({ chat, chapters = [], from = null, clock = null, maxChars = 6000, perMessage = 2500 }) {
    const story = chat.map((m, i) => ({ m, i })).filter(({ m }) => !offStory(m) && String(m.mes ?? '').trim());
    const valid = validChapters(chapters, chat);
    const coveredTo = valid.at(-1)?.end ?? -1;

    // Quote back from the end within the budget; always the last exchange (and an unanswered player turn).
    const quotes = [];
    let used = 0;
    for (let k = story.length - 1; k >= 0; k--) {
        const { m, i } = story[k];
        const flat = String(m.mes).replace(/\s+/g, ' ').trim();
        const text = k === story.length - 1 ? clipEnd(flat, Math.max(perMessage, maxChars)) : clip(flat, perMessage);
        const must = quotes.length < 2;
        if (!must && (used + text.length > maxChars || i <= coveredTo - 2)) break;
        quotes.unshift({ i, name: m.name || (m.is_user ? 'Player' : 'Character'), user: !!m.is_user, text });
        used += text.length;
    }
    const firstQuoted = quotes[0]?.i ?? chat.length;
    const earlier = valid.filter(c => c.start < firstQuoted).map(c => c.text);
    // Messages between the summaries and the quotes that neither covers.
    const gapFrom = coveredTo + 1, gapTo = firstQuoted - 1;
    const gap = story.filter(({ i }) => i >= gapFrom && i <= gapTo && i > 0).length;
    const last = story.at(-1)?.m;
    const replier = [...story].reverse().find(({ m }) => !m.is_user)?.m?.name ?? null;
    return {
        from, at: Date.now(), clock,
        earlier, quotes, gap,
        awaiting: last?.is_user ? (replier ?? 'the character') : null,
        nextPlayer: last && !last.is_user ? (story.filter(({ m }) => m.is_user).at(-1)?.m?.name ?? 'the player') : null,
        retired: false,
    };
}

/** The block the AI sees while the handoff is active. */
export function handoffText(h) {
    if (!h) return '';
    // After the first exchange only the summaries of the earlier chat stay: they are the story so far.
    if (h.retired) return h.earlier?.length ? ['Earlier in the story (before this chat):', ...h.earlier.map(t => `- ${t}`)].join('\n') : '';
    const lines = ['[This chat continues an earlier one. Below is how the story got here, then its last messages quoted exactly (a long one shortened where it shows "…"). They already happened: do not repeat, re-answer or re-describe them. Carry on from the end as if nothing had paused.]'];
    if (h.earlier?.length) lines.push('', 'Earlier in the story:', ...h.earlier.map(t => `- ${t}`));
    if (h.gap) lines.push('', `(${h.gap} message${h.gap > 1 ? 's' : ''} between the summary and the quotes are not included; rely on the story state for them.)`);
    if (h.quotes?.length) {
        lines.push('', 'Last messages:');
        for (const q of h.quotes) lines.push(`${q.name}${q.user ? ' (player)' : ''}: ${q.text}`);
    }
    if (h.awaiting) lines.push('', `The player's last message has not been answered yet: ${h.awaiting} replies to it next.`);
    else if (h.nextPlayer) lines.push('', `${h.nextPlayer} (the player) speaks next; respond to what they say now, not to the quoted messages.`);
    return lines.join('\n');
}

/**
 * Has the new chat had its first exchange? True once the player writes after an AI reply
 * (or, when the AI owed a reply, after that reply). Swipes of the first reply keep the handoff.
 */
export function handoffDone(chat) {
    const story = chat.map((m, i) => ({ m, i })).filter(({ m }) => !offStory(m));
    const firstAi = story.find(({ m }) => !m.is_user);
    if (!firstAi) return false;
    return story.some(({ m, i }) => m.is_user && i > firstAi.i);
}
