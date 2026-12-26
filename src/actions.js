// Campaign action buttons. A button inserts an exact line into the draft;
// when the message is sent, each exact line counts once. No guessing:
// an edited line is just ordinary text for the tracker to read.

import { chatId } from './store.js';
import { actionOps } from './campaign.js';

export const MAX_ACTIONS_PER_MESSAGE = 8;

const norm = s => String(s ?? '').replace(/\r/g, '').trim();

/** Count exact action lines in a message. Returns [{action, count}]. */
export function matchActions(text, actions) {
    const lines = norm(text).split('\n').map(norm).filter(Boolean);
    const out = [];
    let total = 0;
    for (const a of actions) {
        const draft = norm(a.draft);
        if (!draft) continue;
        const count = lines.filter(l => l === draft).length;
        const n = Math.min(count, MAX_ACTIONS_PER_MESSAGE - total);
        if (n > 0) { out.push({ action: a, count: n }); total += n; }
    }
    return out;
}

export function actionOpsFor(text, actions, state) {
    const ops = [];
    for (const { action, count } of matchActions(text, actions)) {
        for (let i = 0; i < count; i++) ops.push(...actionOps(action, state));
    }
    return ops;
}

/** Remove the last occurrence of an action's line from a draft. */
export function removeLastLine(text, draft) {
    const lines = String(text ?? '').split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
        if (norm(lines[i]) === norm(draft)) {
            lines.splice(i, 1);
            return lines.join('\n').replace(/\n{3,}/g, '\n\n');
        }
    }
    return text;
}

// Hands dealt with the table button (and director-bar actions, v0.61), waiting for the message
// that carries their line. One line can carry several ops.
// v0.99.92 (audit APP-103): kept per chat. One list for every chat let the same line in another story take
// the ops (a hand dealt in one chat, paid in the other).
const dealt = new Map();
const scope = () => { try { return String(chatId() ?? ''); } catch { return ''; } };
export function registerDealt(line, op) {
    dealt.set(`${scope()}\u0000${norm(line)}`, [].concat(op));
    if (dealt.size > 20) dealt.delete(dealt.keys().next().value);
}
/** Ops for dealt-hand lines present in a sent message of the open chat (each line once). */
export function dealtOpsFor(text) {
    const lines = new Set(norm(text).split('\n').map(norm));
    const here = `${scope()}\u0000`;
    const out = [];
    for (const [key, ops] of dealt) if (key.startsWith(here) && lines.has(key.slice(here.length))) { out.push(...ops); dealt.delete(key); }
    return out;
}

export function appendLine(text, draft) {
    const t = String(text ?? '').replace(/\s+$/, '');
    return t ? `${t}\n${draft}` : draft;
}
