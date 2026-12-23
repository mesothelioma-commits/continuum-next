// Drafts and sends (v0.98.4): words a character writes out for a fan are kept as a draft, and when the
// player says they send it, the draft goes out (pure: state and text in, ops out).

import { diffMinutes } from './clock.js';
import { focused } from './state/fans.js';

// Someone typing or writing the words out, just before the quote.
const CUE = /(?:\btyping\b|\btypes?\b|\btyped\b|\bdrafts?\b|\bdrafted\b|\bwrites?\b|\bwrote\b|\bwriting\b)[^"“”\n]{0,40}$/i;
const QUOTE = /["“]([^"“”]{30,700})["”]/g;
// The reply itself shows it going out.
const GONE = /\b(?:hits? send|sent|sends (?:it|the (?:message|reply|text|dm)))\b/i;
// The player sends it: "I send the message", "*I hit send*", "send it".
const SEND_IT = /\b(?:(?:I|we)\s+(?:\w+\s+){0,3}?(?:send|sends|hit send|hits send|reply with)\b|send(?:s)? (?:it|that|the (?:message|reply|text|dm))\b)/i;
const NOT = /\b(?:don'?t|do not|not|never|won'?t|later|yet)\b/i;
const DRAFT_HOURS = 6;

/** Every fan item on every platform: [{ o, x, comment }]. */
function items(s) {
    const out = [];
    for (const o of Object.values(s?.outlets ?? {}).filter(o => o.fans)) {
        for (const x of o.inbox ?? []) if (!x.outbound && !x.blocked) out.push({ o, x, comment: false });
        for (const x of o.comments ?? []) if (!x.blocked && !x.removed) out.push({ o, x, comment: true });
    }
    return out;
}

const mentions = (text, user) => {
    const u = String(user ?? '').toLowerCase();
    const short = u.split(/[_.\d]/)[0];
    const t = String(text ?? '').toLowerCase();
    return t.includes(u) || (short.length >= 4 && new RegExp(`\\b${short}\\b`).test(t));
};

/** Whether an op already answers, drafts or messages this item. */
function touches(op, { x }) {
    if ([op.item, op.to, op.message, op.comment, op.request].includes(x.id)) return true;
    return op.op === 'fan.dm' && String(op.to ?? op.user ?? '').toLowerCase() === String(x.user).toLowerCase();
}

/** The op that sends these words to the fan behind the item. */
function sendOp({ x, comment }, text, by) {
    const b = by ? { by } : {};
    if (x.req || x.reply) return { op: 'fan.dm', to: x.id, text, ...b };
    return comment ? { op: 'comment.set', comment: x.id, reply: text, ...b } : { op: 'message.reply', message: x.id, text, ...b };
}

/** Exactly one candidate, or the one whose handle the text names. */
function pick(list, text) {
    if (list.length <= 1) return list[0] ?? null;
    const named = list.filter(c => mentions(text, c.x.user));
    return named.length === 1 ? named[0] : null;
}

/**
 * A reply where a character types out a message while a fan's item is in focus: the words become a
 * draft for that fan, or are sent when the reply shows them going out. done: ops already recorded.
 */
export function composedDrafts(s, reply, speaker, done = []) {
    const text = String(reply ?? '');
    const open = Object.values(s?.outlets ?? {}).filter(o => o.fans).flatMap(o => focused(s, o).map(x => ({ o, x, comment: (o.comments ?? []).includes(x) })))
        .filter(c => !c.x.outbound && !c.x.blocked);
    const c = pick(open, text);
    if (!c || done.some(op => touches(op, c))) return [];
    for (const m of text.matchAll(QUOTE)) {
        if (!CUE.test(text.slice(Math.max(0, m.index - 60), m.index))) continue;
        const words = m[1].trim().replace(/^['‘’]+|['‘’]+$/g, '').trim();
        if (words.length < 30) continue;
        // Recorded as a text to someone in the story: not for the fan.
        if (done.some(op => op.op === 'text.add' && String(op.text ?? '').slice(0, 30) === words.slice(0, 30))) return [];
        const by = speaker ? String(speaker) : null;
        if (GONE.test(text.slice(m.index + m[0].length))) return [sendOp(c, words, by)];
        if (c.x.reply && !c.x.req) return [];
        return [{ op: 'fans.draft', item: c.x.id, text: words, ...(by ? { by } : {}) }];
    }
    return [];
}

/** The player says they send it: the one recent draft goes to its fan. done: ops already recorded. */
export function sendDrafts(s, playerText, done = []) {
    const t = String(playerText ?? '');
    const m = t.match(SEND_IT);
    if (!m || NOT.test(t.slice(Math.max(0, m.index - 20), m.index + m[0].length))) return [];
    const now = s?.clock?.now;
    let list = items(s).filter(c => c.x.draft && (!now || diffMinutes(c.x.draft.at, now) < DRAFT_HOURS * 60));
    if (list.length > 1) {
        const foc = new Set(Object.values(s.outlets).filter(o => o.fans).flatMap(o => focused(s, o).map(x => x.id)));
        const f = list.filter(c => foc.has(c.x.id));
        if (f.length) list = f;
    }
    const c = pick(list, playerText);
    if (!c || done.some(op => touches(op, c))) return [];
    const send = sendOp(c, c.x.draft.text, c.x.draft.by);
    return send.op === 'fan.dm' ? [send, { op: 'fans.draft', item: c.x.id, clear: true }] : [send];
}
