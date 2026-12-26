// Reply repair (v0.97): swap the exact wrong words of a continuity slip for the true ones (pure: text in, text out).

import { factLive } from './state/ops.js';

const MAX_FIXES = 3;

/**
 * Applies the tracker's slips that carry `find` (the exact wrong words in the reply) and `fix` (the
 * words that make it true). Only short, exact, unambiguous matches change, so a sloppy suggestion
 * leaves the reply as it was instead of mangling it.
 * @returns {{ text: string, done: {find: string, fix: string}[], skipped: {find: string, why: string}[] }}
 */
export function repairReply(text, slips) {
    let out = String(text ?? '');
    const done = [], skipped = [];
    for (const s of slips ?? []) {
        const find = typeof s?.find === 'string' ? s.find : '';
        const fix = typeof s?.fix === 'string' ? s.fix : null;
        if (!find || fix == null) continue;
        // v0.99.16: a reply built on the mistake is written again, not patched (a patched line left
        // the rest of the reply going the wrong way).
        if (s.whole) continue;
        if (done.length >= MAX_FIXES) { skipped.push({ find, why: 'more than three fixes in one reply' }); continue; }
        if (find.trim().length < 3 || find.length > 200 || fix.length > 240) { skipped.push({ find, why: 'too short or too long to swap safely' }); continue; }
        if (find === fix) continue;
        let first = out.indexOf(find), len = find.length, put = fix;
        if (first < 0) {
            // v0.99.27: models quote a reply without its *italics* marks; match across them, and keep
            // the italics balanced around the swapped words.
            const hit = markupMatch(out, find);
            if (hit === 'many') { skipped.push({ find, why: 'appears more than once' }); continue; }
            if (!hit) { skipped.push({ find, why: 'not in the reply word for word' }); continue; }
            ({ first, len } = hit);
            put = keepMarks(out.slice(first, first + len), fix, (out.slice(0, first).match(/\*/g) ?? []).length % 2 === 1);
        } else if (out.indexOf(find, first + 1) >= 0) { skipped.push({ find, why: 'appears more than once' }); continue; }
        out = out.slice(0, first) + put + out.slice(first + len);
        done.push({ find, fix });
    }
    // A removal can leave a doubled space or a space before punctuation.
    if (done.some(d => !d.fix.trim())) out = out.replace(/ {2,}/g, ' ').replace(/ ([,.!?])/g, '$1');
    return { text: out, done, skipped };
}

/**
 * The fix with the matched span's `*` marks put back: a mark in the words the fix keeps (same start or
 * end) stays at its place; marks inside the changed words are dropped, plus one at the edge of the fix
 * if that leaves the italics unbalanced (`inside`: the span starts in italics).
 */
function keepMarks(span, fix, inside) {
    const bare = span.replace(/\*/g, '');
    let pre = 0; while (pre < bare.length && pre < fix.length && bare[pre] === fix[pre]) pre++;
    let suf = 0; while (suf < bare.length - pre && suf < fix.length - pre && bare[bare.length - 1 - suf] === fix[fix.length - 1 - suf]) suf++;
    const at = [];
    let k = 0, lost = 0;
    for (const ch of span) {
        if (ch !== '*') { k++; continue; }
        if (k <= pre) at.push(k);
        else if (k >= bare.length - suf) at.push(fix.length - (bare.length - k));
        else lost++;
    }
    let out = fix;
    for (const i of at.sort((a, b) => b - a)) out = out.slice(0, i) + '*' + out.slice(i);
    if (lost % 2) out = inside ? `${out}*` : `*${out}`;
    return out;
}

/** `find` in `text` with any `*` marks between its characters: {first, len}, 'many', or null. */
function markupMatch(text, find) {
    const bare = find.replace(/\*/g, '');
    if (bare.trim().length < 3) return null;
    const re = new RegExp([...bare].map(c => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\**'), 'g');
    const hits = [...text.matchAll(re)];
    if (hits.length > 1) return 'many';
    return hits.length ? { first: hits[0].index, len: hits[0][0].length } : null;
}

// ---------- the focused continuity check (v0.98) ----------

/** Every fact as a line for the check (it needs the backstory the story notes trim): core first, then newest. */
export function allFactLines(state, max = 30000) {
    // v0.99.92 (audit LLM-108): only facts still in force; one that has ended is not true now.
    const facts = Object.values(state?.facts ?? {}).filter(f => !f.ended && factLive(state, f)).sort((a, b) => (b.tags?.includes('core') - a.tags?.includes('core')) || String(b.at ?? '').localeCompare(String(a.at ?? '')));
    const out = [];
    let n = 0;
    for (const f of facts) {
        const line = `- ${f.text}`;
        if (n + line.length > max) break;
        out.push(line);
        n += line.length + 1;
    }
    return out.join('\n');
}

/** A message's last `max` characters (the end is where the next message picks up). */
const clip = (t, max) => { const s = String(t ?? ''); return s.length > max ? `…${s.slice(-max)}` : s; };

export const CHECK_SYSTEM = 'You proofread one reply of an ongoing story for continuity mistakes against the story notes and the earlier messages. You never rewrite style. You answer only with a JSON array.';

/**
 * The prompt for the separate continuity check: the notes, the messages before the reply, the reply,
 * and one job. `earlier` is [{ name, text }], oldest first.
 */
export function buildCheckPrompt(notes, earlier, reply, replyName = 'the reply', playerName = '') {
    // v0.98.9: the message right before the reply is whole (its end is where the reply picks up:
    // "she sinks onto his cock" was past a 1500-character cut); older ones keep their last part.
    const list = earlier ?? [];
    const msgs = list.map((x, i) => `${x.name}: ${clip(x.text, i === list.length - 1 ? 8000 : 1500)}`).join('\n\n');
    return `STORY NOTES (these are true):
${notes}

EARLIER MESSAGES (oldest first):
${msgs || '(none)'}

THE REPLY TO CHECK (${replyName}):
${reply}

Earlier messages can contain mistakes too: where one disagrees with the notes, the notes are right. Two exceptions: ${playerName ? `what ${playerName} (the player) wrote happened` : 'what the player wrote happened'}; and a wait, plan or appointment the notes still show as coming or pending may have happened since: when a message shows it done, it is done.

Find statements in THE REPLY that are wrong about what is already true:
- a past event, agreement, promise or conversation it presents as having happened, which the notes or messages contradict or give no sign of (who agreed to what, who said or wrote what, what they did before)
- how long ago something happened, a date, a day of the week, a time
- money, prices, payouts, accounts, bills, due dates
- a fan, comment, message or text quoted or described differently from the notes, or one that does not exist
- words or wishes given to the wrong person: something one person said or asked for, put in someone else's mouth (check who actually said it in the earlier messages, above all the player's latest message)
- someone's job, history, family, home or body contradicting the notes
- going against what was just settled for right now in the notes or the last messages: whose turn it is, an order they agreed (who showers first, who goes next), what someone said they would do next. A character may change their mind out loud; a reply that simply forgets the plan is a mistake
Do NOT list: style, new things happening in this reply, plans, feelings, jokes, or details the notes simply don't cover. Never list where people are, their positions, what they are wearing or what their bodies are doing right now (who is on top, mouth or cock, sitting or lying): that changes from message to message, and the reply goes on from the last message. The one exception is a reply that breaks what was just settled (dressed for the day when it was still their turn to shower).

For each mistake give:
"said": the wrong claim, briefly
"truth": what the notes or messages show
"find": the wrong words copied EXACTLY from the reply, a short phrase (3 to 20 words) that appears there once
"fix": words to put in their place so the sentence is true and still reads naturally (same voice; may be empty to drop a clause)
"whole": true when the reply is built on the mistake, so changing a few words cannot make it right (the rest of the reply goes on as if the wrong thing were true); then "find" and "fix" may be left out

Answer with a JSON array of at most 3 items, most important first, or [] if nothing is wrong. Example:
[{"said":"they met last week","truth":"they met three years ago","find":"since we met last week","fix":"since we met three years ago"}]`;
}

/** The check's answer as slip.add ops (unreadable or empty answers give none). */
export function parseCheck(raw) {
    const t = String(raw ?? '');
    const a = t.indexOf('['), b = t.lastIndexOf(']');
    if (a < 0 || b <= a) return [];
    let list;
    try { list = JSON.parse(t.slice(a, b + 1)); } catch { return []; }
    if (!Array.isArray(list)) return [];
    const str = v => typeof v === 'string' ? v.trim() : '';
    return list.slice(0, 3).filter(x => x && str(x.said) && str(x.truth)).map(x => ({
        op: 'slip.add', said: str(x.said).slice(0, 200), truth: str(x.truth).slice(0, 240),
        ...(typeof x.find === 'string' && x.find.trim() ? { find: x.find, fix: typeof x.fix === 'string' ? x.fix : '' } : {}),
        ...(x.whole === true ? { whole: true } : {}),
        engine: 'check',
    }));
}

// ---------- a reply built on a mistake is written again (v0.99.16) ----------

/** The correction a new attempt at the same reply carries. */
export function redoLines(slips) {
    return (slips ?? []).filter(x => x?.whole && x.said && x.truth).slice(0, 2)
        .map(x => `Correction: an earlier attempt at this reply had "${String(x.said).slice(0, 160)}"; in fact ${String(x.truth).slice(0, 200)}. Write this reply by what is true.`);
}
