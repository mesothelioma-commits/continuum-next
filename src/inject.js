// Put the rendered state and the reply-style guidance into the prompt via
// SillyTavern's extension prompt slots. Also tracks how full the context is.

import { neverPhrases, voiceLines, wantsAmerican } from './state/voice.js';
import { offStory } from './state/history.js';
import { scriptNote } from './state/production.js';
import { shootFocus } from './state/shoot.js';
import { pageNote } from './state/fans.js';
import { handoffText } from './handoff.js';
import { anticipate, gazeAt, physicalLines, sceneFocus } from './state/physical.js';
import { activeNotes } from './rules.js';
import { renderPrompt } from './render.js';
import { measureInjection } from './model.js';
import { ctx, current, isActive, meta, settings, chatStyle, chatId } from './store.js';
import { measure, renderStyle } from './style.js';
import { chaptersOutOfView, validChapters } from './chapters.js';

export const PROMPT_KEY = 'continuum-next';
export const STYLE_KEY = 'continuum-next-style';
export const CHARS_PER_TOKEN = 3.5;

let contextTokens = 0; // from the last generation (interceptor)
export function setContextSize(n) {
    if (Number.isFinite(n) && n > 0) contextTokens = n;
}

/** Index of the oldest message the model still saw last time (SillyTavern bookkeeping). */
export function cutoff() {
    const v = Number(ctx().chatMetadata?.lastInContextMessageId);
    return Number.isFinite(v) && v > 0 ? v : 0;
}

export function budgetChars() {
    const set = settings();
    if (set.autoBudget && contextTokens) {
        return Math.max(2000, Math.min(24000, Math.round(contextTokens * CHARS_PER_TOKEN * (set.budgetPct || 15) / 100)));
    }
    return Number(set.budget) || 4000;
}

export function buildInjection(chatOverride = null) {
    if (!isActive()) return { text: '', dropped: [], trimmed: {}, chapters: 0, budget: 0 };
    const d = current(chatOverride);
    const set = settings();
    const m = meta();
    const chat = chatOverride || ctx().chat || [];
    const recentText = chat.filter(x => !offStory(x)).slice(-4).map(x => x.mes).join('\n') + '\n' + d.state.scene.summary;
    const chapters = set.chapters ? chaptersOutOfView(m.chapters, chat, cutoff()).map(c => c.text) : [];
    const budget = budgetChars();
    // Contact the player's newest message implies gets its physical notes in this very reply.
    const tail = chat.filter(x => !offStory(x)).slice(-2);
    const playerMsg = [...tail].reverse().find(x => x.is_user)?.mes ?? '';
    const anticipated = anticipate(d.state, playerMsg);
    const latestText = chat.filter(x => !offStory(x)).slice(-1)[0]?.mes ?? '';
    const r = renderPrompt(d.state, { budget, recentText, latestText, chapters, anticipate: anticipated });
    const notes = m.campaign?.promptNotes ? `\n\n${m.campaign.promptNotes}` : '';
    // A chat continued from an earlier one: the handoff goes first until the first exchange is done.
    const handoff = handoffText(m.handoff);
    return { text: (handoff ? handoff + '\n\n' : '') + r.text + notes, handoff: !!handoff, dropped: r.dropped, trimmed: r.trimmed, chapters: chapters.length, budget };
}

/** Reply-style guidance plus any corrections from measuring recent AI replies. */
export function buildStyle(chatOverride = null) {
    if (!isActive()) return { text: '', style: null, rows: [], cues: [] };
    const style = chatStyle();
    const chat = chatOverride || ctx().chat || [];
    const replies = chat.filter(x => !x.is_user && !offStory(x)).slice(1).map(x => x.mes); // skip the greeting
    const state = current(chatOverride)?.state;
    const { rows, cues } = style.enabled ? measure(replies, style, state ? { never: neverPhrases(state), american: wantsAmerican(state) } : {}) : { rows: [], cues: [] };
    const voices = state ? voiceLines(state) : [];
    const player = state && Object.values(state.characters).find(c => c.player);
    const playerName = player?.name || ctx().name1 || '';
    // During sex, what to write goes last, where the model weighs it most.
    let scene = '', focus = '';
    if (state) {
        const tail = chat.filter(x => !offStory(x)).slice(-2);
        const playerMsg = [...tail].reverse().find(x => x.is_user)?.mes ?? '';
        focus = sceneFocus(state, physicalLines(state, { extra: anticipate(state, playerMsg) }), { style, notes: activeNotes(state), gaze: gazeAt(state, playerMsg) });
        const plan = [scriptNote(state), shootFocus(state)].filter(Boolean).join('\n');
        scene = plan ? `[This scene]\n${plan}${focus ? `\n${focus.replace(/^\[This scene\]\n/, '')}` : ''}` : focus;
        // On the fan page: the comments that exist ride on the player's message, where the model follows them.
        const page = pageNote(state, tail.map(x => x.mes).join('\n'));
        if (page) scene = scene ? `${scene}\n${page}` : `[This scene]\n${page}`;
    }
    // When the voice drifts (tics, the same gestures, the wrong dialect), recall who they are.
    if (state && !voices.length && cues.some(c => c.kind === 'repetition' || c.kind === 'dialect')) {
        const voices = Object.values(state.characters).filter(c => !c.player).map(c => {
            const p = state.traits?.[c.id]?.Personality;
            const word = p?.['in a word']?.value ?? c.description ?? '';
            return word ? `${c.name.split(' ')[0]}: ${String(word).slice(0, 160)}` : '';
        }).filter(Boolean).slice(0, 3);
        if (voices.length) cues.push({ kind: 'voice', text: `Write each character in their own voice, as they are: ${voices.join('; ')}. Fresh wording each reply, not the habits of the last few.` });
    }
    let base = renderStyle(style, { playerName, cues });
    // Each character's voice sheet, from the first reply (the player's character never has one here).
    if (voices.length) base += `\n\nVoices (how each one talks; fresh wording every reply):\n${voices.join('\n')}`;
    // The scene sets its own length and dialogue share; the usual ones would contradict it.
    if (focus) base = base.split('\n').filter(l => !/^(Length|Dialogue):/.test(l)).join('\n');
    const text = [base, scene].filter(Boolean).join('\n\n');
    return { text, base, scene, style, rows, cues };
}

/** How full the context is and how well the old messages are covered. */
export function pressure() {
    const chat = ctx().chat || [];
    const inj = buildInjection();
    const sty = buildStyle();
    const ours = Math.round((inj.text.length + sty.text.length) / CHARS_PER_TOKEN);
    const cut = cutoff();
    const valid = validChapters(meta()?.chapters, chat);
    let covered = 0;
    for (const c of valid) { if (c.start > covered) break; covered = c.end + 1; }
    return {
        contextTokens, ours, pct: contextTokens ? Math.round(100 * ours / contextTokens) : null,
        outOfView: cut, covered, chapters: valid.length, sentChapters: inj.chapters,
        budget: inj.budget, dropped: inj.dropped, trimmed: inj.trimmed,
    };
}

const warned = new Set();

/**
 * Put the scene note at the end of the player's latest message, in the copy of the chat the
 * prompt is built from (the interceptor's array). Some models follow the player's own turn
 * far more closely than a system note. The saved chat is not touched: the element is replaced.
 */
function attachToPlayer(chat, note) {
    for (let i = chat.length - 1; i >= 0; i--) {
        if (!chat[i]?.is_user || offStory(chat[i])) continue;
        chat[i] = { ...chat[i], mes: `${chat[i].mes}\n\n(Out of character, for this reply only:\n${note})` };
        return;
    }
}

/** Set or clear our prompt slots. Called before every generation and on chat change. */
let lastMeasured = '';
export function applyInjection(chatOverride = null) {
    const c = ctx();
    if (typeof c.setExtensionPrompt !== 'function') return;
    const set = settings();
    const active = isActive();
    const inj = active ? buildInjection(chatOverride).text : '';
    const built = active ? buildStyle(chatOverride) : null;
    // A scene note can ride on the player's latest message instead (see sceneInUserTurn).
    const inUser = !!(built?.scene && set.sceneInUserTurn && chatOverride);
    const sty = built ? (inUser ? built.base : built.text) : '';
    c.setExtensionPrompt(PROMPT_KEY, inj, Number(set.position), Number(set.depth), false, Number(set.role));
    c.setExtensionPrompt(STYLE_KEY, sty, 1, Number(set.styleDepth), false, 0);
    // Measure what the notes add to each story reply (only when they change).
    const both = inj + sty;
    if (active && both !== lastMeasured) { lastMeasured = both; measureInjection(both).catch(() => {}); }
    // Warn once per chat when our notes take a big share of the context.
    const tokens = (inj.length + sty.length) / CHARS_PER_TOKEN;
    const id = chatId();
    if (inUser) attachToPlayer(chatOverride, built.scene);
    if (active && contextTokens && tokens > contextTokens * 0.35 && !warned.has(id) && set.toasts) {
        warned.add(id);
        globalThis.toastr?.warning(`Continuum Next notes use about ${Math.round(100 * tokens / contextTokens)}% of the ${contextTokens.toLocaleString()}-token context, leaving less room for the conversation. Lower the budget in settings or use a longer context.`, 'Continuum Next', { timeOut: 12000 });
    }
}
