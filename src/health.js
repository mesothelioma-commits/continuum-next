// Long-chat health: slow problems a long story develops, caught as you play instead of in an
// audit later. Each check looks at what the engine already knows (the chat, the replayed state,
// what the last prompt carried, the reply-style measurements) and says ok, watch or act, with
// a fix where one exists.
//
// Pure: the caller gathers the inputs (see ui/health-tab.js).

import { formatLong, toMs } from './clock.js';
import { headerDate } from './dates.js';
import { offStory } from './state/history.js';
import { validChapters } from './chapters.js';

const QUOTE = /["“”]([^"“”]{1,2000})["“”]/g;
const words = t => String(t ?? '').split(/\s+/).filter(Boolean).length;
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);

/**
 * input: { chat, meta, state, rows, settings, cutoff, contextTokens, injection: { text, trimmed },
 *          styleCues, world, library, deriveMs }
 * Returns [{ id, level: 'ok'|'watch'|'act', title, detail, fix?: { action, label } }].
 */
export function healthChecks(input) {
    const out = [];
    const add = (id, level, title, detail, fix) => out.push({ id, level, title, detail, ...(fix ? { fix } : {}) });
    const { chat = [], meta: m = {}, state: s, rows = [], settings: set = {} } = input;
    const story = chat.map((x, i) => ({ x, i })).filter(({ x }) => !offStory(x));
    const replies = story.filter(({ x }) => !x.is_user);

    // ---- memory: summaries cover what the model no longer sees ----
    const cut = input.cutoff || 0;
    if (cut > 0) {
        let covered = 0;
        for (const c of validChapters(m.chapters, chat)) { if (c.start > covered) break; covered = c.end + 1; }
        const gap = cut - covered;
        if (gap > 16) add('summaries', 'act', 'Story summaries are behind', `The model no longer sees messages #0–#${cut - 1}, and summaries cover only #0–#${Math.max(0, covered - 1)}: ${gap} messages are in neither. Characters will forget what happened there.`, { action: 'summarize', label: 'Summarize now' });
        else if (gap > 0) add('summaries', 'watch', 'Story summaries are slightly behind', `${gap} message(s) out of view have no summary yet; they are written as you play.`, { action: 'summarize', label: 'Summarize now' });
        else add('summaries', 'ok', 'Story summaries', `Everything out of view (#0–#${cut - 1}) is summarized.`);
    } else add('summaries', 'ok', 'Story summaries', 'The whole chat still fits in the model\'s view.');

    // ---- memory: recent facts reach the model ----
    if (s && input.injection?.text != null) {
        const now = toMs(s.clock.now);
        // Only facts the story added: the campaign's starting facts come in when they are relevant.
        const start = m.base?.facts ?? {};
        const recent = Object.values(s.facts ?? {}).filter(f => f.at && !start[f.id] && now - toMs(f.at) <= 2 * 864e5 && !(f.keys?.length));
        const missing = recent.filter(f => !input.injection.text.includes(f.text.slice(0, 50)));
        const share = pct(missing.length, recent.length);
        if (recent.length >= 5 && share >= 40) add('facts', 'act', 'Recent facts are being cut', `${missing.length} of the ${recent.length} facts from the last two story days did not fit in the prompt, e.g. "${missing.at(-1).text.slice(0, 90)}". Raise the prompt budget or the share for Continuum notes in Settings.`, { action: 'settings', label: 'Open settings' });
        else if (recent.length >= 5 && share >= 20) add('facts', 'watch', 'Some recent facts are cut', `${missing.length} of ${recent.length} facts from the last two story days did not fit.`);
        else add('facts', 'ok', 'Facts', recent.length >= 5 ? `${recent.length - missing.length} of ${recent.length} recent facts reach the model.` : `${recent.length || 'No'} new fact(s) in the last two story days; too few to crowd the prompt.`);
    }

    // ---- prompt size ----
    if (input.contextTokens && input.injection?.text) {
        const notes = Math.round(input.injection.text.length / 3.5);
        const p = pct(notes, input.contextTokens);
        if (p > 30) add('notes', 'watch', 'Continuum notes are large', `About ${notes.toLocaleString()} tokens, ${p}% of the model's ${input.contextTokens.toLocaleString()}-token context, leaving less room for the chat itself.`);
        else add('notes', 'ok', 'Prompt size', `Continuum notes about ${notes.toLocaleString()} tokens (${p}% of the context).`);
    }

    // ---- voice: tics, gestures, dialect, shrinking replies ----
    const cues = (input.styleCues ?? []).filter(c => ['repetition', 'dialect', 'never'].includes(c.kind));
    if (cues.length) add('voice', 'watch', 'The voice is drifting', `${cues.map(c => c.text.split(/(?<=\.)\s/)[0].replace(/\.$/, '').slice(0, 140)).join('; ')}. The reply-style note is already telling the model; if it persists, a repetition penalty in the preset helps.`);
    else add('voice', 'ok', 'Voice', 'No repeated tics, gestures or dialect slips in recent replies.');
    // v0.86: a voice sheet field that was full or too long when it was set.
    const cutNotes = s ? Object.entries(s.voices ?? {}).flatMap(([id, v]) => Object.values(v.cut ?? {}).map(t => `${s.characters?.[id]?.name?.split(' ')[0] ?? id}: ${t}`)) : [];
    if (cutNotes.length) add('voice-cut', 'watch', 'A voice sheet lost entries', `${cutNotes.slice(0, 3).join('; ')}. Open People, then Voice, to shorten it or choose what stays.`);
    if (replies.length >= 40) {
        const avg = l => Math.round(l.reduce((a, { x }) => a + words(x.mes), 0) / l.length);
        const early = avg(replies.slice(1, 31)), late = avg(replies.slice(-10));
        if (late < early * 0.55) add('length', 'watch', 'Replies have shrunk', `Recent replies average about ${late} words, against ${early} early in the chat. Long chats drift this way; the length cue and a repetition penalty help.`);
    }

    // ---- the clock keeps up with days the player names ----
    if (s) {
        const today = String(s.clock.now).slice(0, 10);
        const byIndex = new Map(rows.map(r => [r.index, r]));
        const named = story.filter(({ x }) => x.is_user).slice(-12).map(({ x, i }) => ({ i, d: headerDate(x.mes, byIndex.get(i)?.now ?? s.clock.now) })).filter(n => n.d);
        // The first named day the clock did not reach by the reply after it: re-tracking starts there.
        const missed = named.filter(n => String(byIndex.get(n.i + 1)?.now ?? s.clock.now).slice(0, 10) < n.d.day);
        const ahead = missed.length ? missed.at(-1) : null;
        if (ahead && named.at(-1).d.day > today) {
            const first = missed[0];
            add('clock', 'act', 'The clock is behind the story', `Message #${ahead.i} moves the story to ${ahead.d.text}, but the clock reads ${formatLong(s.clock.now)}. Releases, sales and appointments are running on the wrong day${missed.length > 1 ? `; it first fell behind at #${first.i} (${first.d.text})` : ''}. Raise "Longest time jump" if it is a long skip, then re-track the replies from #${first.i + 1} in order.`, { action: 'retrack', label: `Re-track #${first.i + 1}`, index: first.i + 1 });
        }
        else add('clock', 'ok', 'Clock', `The clock (${formatLong(s.clock.now)}) keeps up with the story.`);
    }

    // ---- tracking ----
    const tracked = new Map(rows.map(r => [r.index, r]));
    const recentAi = replies.slice(-30).filter(({ i }) => i > 0);
    const missed = recentAi.filter(({ i }) => !tracked.get(i)?.tracked).map(({ i }) => i);
    if (missed.length >= 3) add('tracking', 'act', 'Replies were not tracked', `${missed.length} of the last ${recentAi.length} AI replies were never tracked (#${missed.slice(-5).join(', #')}): what happened in them is missing from the state.`, { action: 'retrack', label: `Re-track #${missed.at(-1)}`, index: missed.at(-1) });
    else if (missed.length) add('tracking', 'watch', 'A reply was not tracked', `#${missed.join(', #')} has no tracked changes.`, { action: 'retrack', label: `Re-track #${missed.at(-1)}`, index: missed.at(-1) });
    else add('tracking', 'ok', 'Tracking', 'Every recent reply was tracked.');

    // ---- refused changes (on replay, and by the tracker into Review): time jumps above all ----
    const at = new Map(rows.map(r => [r.key, r.index]));
    const refused = [
        ...rows.filter(r => r.index >= chat.length - 30).flatMap(r => r.conflicts.map(c => ({ i: r.index, ...c }))),
        ...(m.review ?? []).map(r => ({ i: at.get(r.key) ?? '?', op: r.op, reason: r.reason })).filter(r => r.i === '?' || r.i >= chat.length - 30),
    ];
    const jumps = refused.filter(c => /clock\.(advance|set)/.test(c.op?.op) && /limit|exceeds/i.test(c.reason));
    if (jumps.length) add('jumps', 'act', 'A time jump was refused', `The tracker tried to move the clock further than the limit at #${jumps.map(j => j.i).join(', #')}, so the clock did not move. Raise "Longest time jump" for the skip, then re-track that message.`, { action: 'settings', label: 'Open settings' });
    const review = (m.review ?? []).length;
    if (review > 25) add('review', 'watch', 'Review is piling up', `${review} refused changes wait in Review. Most are harmless, but a real one is easy to miss.`, { action: 'review', label: 'Open Review' });

    // ---- the fan page: made-up items, overwrites ----
    if (s) {
        const now = toMs(s.clock.now);
        const items = Object.values(s.outlets ?? {}).flatMap(o => [...(o.comments ?? []), ...(o.inbox ?? [])]);
        const invented = items.filter(x => x.added && now - toMs(x.at) <= 3 * 864e5);
        const overwrite = refused.filter(c => /already answered/.test(c.reason));
        if (invented.length >= 3) add('fans', 'watch', 'The story is inventing fan comments', `${invented.length} comments or messages in the last three story days were read out in the story but not on the page (recorded so the story stays consistent). The page note lists what exists; if this keeps happening, edit the reply.`);
        if (overwrite.length) add('fans-overwrite', 'watch', 'A reply was aimed at an answered comment', `At #${overwrite.map(c => c.i).join(', #')} the tracker tried to put an answer over one already sent; it was refused. Check that the answer landed where the story meant.`, { action: 'review', label: 'Open Review' });
        if (!invented.length && !overwrite.length && items.length) add('fans', 'ok', 'Fan page', 'Replies land on real comments and messages.');
    }

    // ---- settings that matter for long chats ----
    if ((set.maxAdvanceMinutes ?? 1440) > 1440) add('limit', 'watch', 'Time-jump limit is raised', `Automatic tracking may jump ${Math.round(set.maxAdvanceMinutes / 60)} hours at once. Set it back to 24 hours (1440) after a time skip, so a misread line cannot skip days.`, { action: 'limit-reset', label: 'Set back to 1440' });
    const off = [!set.autoTrack && 'automatic tracking', !set.chapters && 'story summaries'].filter(Boolean);
    if (off.length) add('settings', 'act', 'Long-chat protection is off', `${off.join(' and ')} ${off.length > 1 ? 'are' : 'is'} turned off.`, { action: 'settings', label: 'Open settings' });

    // ---- shared files and speed ----
    if (input.world?.error) add('world', 'watch', 'Shared city history', input.world.error);
    if (input.library?.ok === false) add('library', 'watch', 'Shared library', `Unavailable: ${input.library.error}. This browser's copy is used.`);
    if (input.deriveMs > 1500) add('speed', 'watch', 'Rebuilding the state is slow', `Replaying this chat took ${(input.deriveMs / 1000).toFixed(1)} s. Swipes and edits wait for it.`);

    const order = { act: 0, watch: 1, ok: 2 };
    return out.sort((a, b) => order[a.level] - order[b.level]);
}

/** Counts for a badge: problems that need action, and ones to watch. */
export function healthCounts(checks) {
    return { act: checks.filter(c => c.level === 'act').length, watch: checks.filter(c => c.level === 'watch').length };
}

export { QUOTE };
