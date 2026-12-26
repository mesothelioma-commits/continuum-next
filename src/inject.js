// Put the rendered state and the reply-style guidance into the prompt via
// SillyTavern's extension prompt slots. Also tracks how full the context is.

import { formatClock, spokenClock } from './clock.js';
import { allAmerican, narrationLine, neverPhrases, notAmericanIds, voiceLines, wantsAmerican } from './state/voice.js';
import { speakersOf } from './speakers.js';
import { messageKey, offStory } from './state/history.js';
import { scriptNote } from './state/production.js';
import { shootFocus } from './state/shoot.js';
import { pageNote } from './state/fans.js';
import { dressingNote } from './state/outfits.js';
import { handoffText } from './handoff.js';
import { gazeAt, sceneFocus, sceneStage } from './state/physical.js';
import { activeClosing, activeNotes } from './rules.js';
import { loreText, packText, sceneNow } from './packs.js';
import { answerMessage } from './attempts.js';
import { renderPrompt } from './render.js';
import { measureInjection } from './model.js';
import { ctx, current, isActive, meta, settings, chatStyle, chatId } from './store.js';
import { americanize, americanizeStory, britishOutside, measure, renderStyle, repeatedOpener, sentenceSpaces } from './style.js';
import { chaptersOutOfView, validChapters } from './chapters.js';
import { habitCues, sharedBitCues, ticCues, ticsToStrip, toneCues, untic } from './tics.js';
import { agencyCorrection, agencyLine, playerPronoun } from './agency.js';
import { dayCue, fixToday, weekdayOf } from './weekday.js';
import { host } from './host.js';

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
        // v0.87.2: up to 64,000 characters (was 24,000): a long story's notes (marketing, releases,
        // prices, older facts) passed 24,000 and were cut even when the context had room.
        return Math.max(2000, Math.min(64000, Math.round(contextTokens * CHARS_PER_TOKEN * (set.budgetPct || 15) / 100)));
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
    // v0.68: and the act or position it starts or changes (from the switched-on packs' catalogs).
    const now = sceneNow(d.state, m.packs, playerMsg, { refuse: answerMessage(d.state, m.packs, playerMsg).refuse });
    const anticipated = now.extra;
    const latestText = chat.filter(x => !offStory(x)).slice(-1)[0]?.mes ?? '';
    // v0.78.2: the chat's start (not for a chat continued from another: its story began earlier).
    const storyStart = m.handoff ? null : m.base?.clock?.now ?? null;
    const r = renderPrompt(d.state, { budget, recentText, latestText, chapters, anticipate: anticipated, storyStart });
    // v0.84.3: facts, notes and summaries were written from the model's replies: when every voice
    // is American, they reach it the American way too (a saved "bra and knickers" taught it knickers).
    if (set.americanHistory !== false && allAmerican(d.state)) r.text = americanize(r.text);
    // v0.99.60: with a British character in an American story, lines about her keep her words.
    else if (set.americanHistory !== false && wantsAmerican(d.state)) {
        const brit = notAmericanIds(d.state).map(id => d.state.characters[id]?.name.split(' ')[0]).filter(Boolean);
        r.text = r.text.split('\n').map(l => (brit.some(n => l.includes(n)) ? l : americanize(l))).join('\n');
    }
    let notes = m.campaign?.promptNotes ? `\n\n${m.campaign.promptNotes}` : '';
    // Narration packs switched on in this chat (v0.67), with what their options and the scene call for now.
    const pk = packText(d.state, m.packs, { act: now.act, stage: m.packs ? sceneStage(d.state, now.phys, { playerMsg, recent: tail.map(x => x.mes).join('\n') }) : null });
    const narration = [pk.promptNotes, ...pk.notes.map(n => `- ${n}`)].filter(Boolean).join('\n');
    if (narration) notes += `\n\n[Narration]\n${narration}`;
    // v0.78: lore packs' reference entries whose names come up in the recent messages.
    const lore = loreText(m.packs, recentText, latestText, { total: set.loreTotal, chars: set.loreChars });
    if (lore) notes += `\n\n${lore}`;
    // A chat continued from an earlier one: the handoff goes first until the first exchange is done.
    const handoff = handoffText(m.handoff);
    return { text: (handoff ? handoff + '\n\n' : '') + r.text + notes, handoff: !!handoff, dropped: r.dropped, trimmed: r.trimmed, chapters: chapters.length, budget };
}

/** Reply-style guidance plus any corrections from measuring recent AI replies. */
export function buildStyle(chatOverride = null) {
    if (!isActive()) return { text: '', style: null, rows: [], cues: [] };
    let style = chatStyle();
    const chat = chatOverride || ctx().chat || [];
    // Narration packs (v0.67): the scene's stage picks their notes; their banned phrases join the style's.
    const pState = current(chatOverride)?.state;
    const pTail = chat.filter(x => !offStory(x)).slice(-2);
    const pMsg = [...pTail].reverse().find(x => x.is_user)?.mes ?? '';
    // v0.70: how the others answer what the player's message has them do (a pack with attempts).
    const answers = pState ? answerMessage(pState, meta()?.packs, pMsg) : { lines: [], refuse: new Set() };
    const now = pState ? sceneNow(pState, meta()?.packs, pMsg, { refuse: answers.refuse }) : null;
    const phys = now?.phys ?? null;
    const pk = pState && meta()?.packs ? packText(pState, meta().packs, { act: now.act, stage: sceneStage(pState, phys, { playerMsg: pMsg, recent: pTail.map(x => x.mes).join('\n') }) }) : null;
    if (pk?.avoid.length) style = { ...style, avoid: [...new Set([...(style.avoid ?? []), ...pk.avoid])] };
    const replies = chat.filter(x => !x.is_user && !offStory(x)).slice(1).map(x => x.mes); // skip the greeting
    const state = current(chatOverride)?.state;
    const { rows, cues } = style.enabled ? measure(replies, style, state ? { never: neverPhrases(state), american: wantsAmerican(state), britishText: t => britishOutside(t, speakersOf(state), notAmericanIds(state)) } : {}) : { rows: [], cues: [] };
    const talk = chat.filter(x => !offStory(x)).slice(-4).map(x => x.mes).join('\n');
    const voices = state ? voiceLines(state, { talk }) : [];
    // v0.86: pet phrases a character has said in many of their last 50 replies.
    if (state && style.enabled && style.watchRepetition) cues.push(...ticCues(state, chat, x => !offStory(x)));
    // v0.99.60: one character's bits in another's mouth, and the storyteller's own habits in everyone's.
    if (state && style.enabled && style.watchRepetition) cues.push(...sharedBitCues(state, chat, x => !offStory(x)), ...habitCues(replies, state.narration?.avoid ?? []));
    const player = state && Object.values(state.characters).find(c => c.player);
    const playerName = player?.name || ctx().name1 || '';
    // During sex, what to write goes last, where the model weighs it most.
    let scene = '', focus = '';
    if (state) {
        const tail = chat.filter(x => !offStory(x)).slice(-2);
        const playerMsg = [...tail].reverse().find(x => x.is_user)?.mes ?? '';
        focus = sceneFocus(state, phys, { style, notes: activeNotes(state), gaze: gazeAt(state, playerMsg), pack: pk?.scene });
        const plan = [scriptNote(state), shootFocus(state)].filter(Boolean).join('\n');
        scene = plan ? `[This scene]\n${plan}${focus ? `\n${focus.replace(/^\[This scene\]\n/, '')}` : ''}` : focus;
        // On the fan page: the comments that exist ride on the player's message, where the model follows them.
        const page = pageNote(state, tail.map(x => x.mes).join('\n'));
        if (page) scene = scene ? `${scene}\n${page}` : `[This scene]\n${page}`;
        // v0.99.62: getting dressed at home, for someone who chooses what they wear there.
        const dress = dressingNote(state, tail.map(x => x.mes).join('\n'));
        if (dress) scene = scene ? `${scene}\n${dress}` : `[This scene]\n${dress}`;
        if (answers.lines.length) scene = `${scene ? `${scene}\n\n` : ''}[The player's message: how the others answer it]\n${answers.lines.join('\n')}`;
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
    // v0.66: the rules and voices go above the player's message (with the state notes); what
    // follows the player's message is only the scene and a closing turn. A small model weighs the
    // last lines most: 4,000 characters of rules after the player's turn made it skip what the
    // player just did and copy the short replies above instead of the length asked for.
    let base = renderStyle(style, { playerName, cues: cues.filter(c => c.kind !== 'length'), noLength: true });
    // v0.99.60: this campaign's own narration, so two stories do not read alike.
    const told = state ? narrationLine(state) : '';
    if (told) base += `\n\n${told}`;
    // Each character's voice sheet, from the first reply (the player's character never has one here).
    // v0.99.60: two or more voices: each is told apart from the others, not only described.
    if (voices.length > 1) base += `\n\nVoices (how each one talks; fresh wording every reply). No two of them sound alike: never give one person another's jokes, pet words, rhythm or kind of humor, and keep each one's own bits theirs:\n${voices.join('\n')}`;
    else if (voices.length) base += `\n\nVoices (how each one talks; fresh wording every reply):\n${voices.join('\n')}`;
    // The scene sets its own length and dialogue share; the usual ones would contradict it.
    // Only a scene note that sets its own length (sex, a close look) replaces the usual length; a pack's
    // flirting note does not.
    const ownLength = /This reply: at least/.test(focus);
    if (ownLength) base = base.split('\n').filter(l => !/^(Length|Dialogue):/.test(l)).join('\n');
    const lastPlayer = [...chat].reverse().find(x => x.is_user && !offStory(x))?.mes ?? '';
    const opener = repeatedOpener(chat.filter(x => !x.is_user && !x.is_system && !offStory(x)).map(x => x.mes));
    // v0.94: the player's character is the player's. The line, and a correction when the last reply
    // moved them past their message.
    const agency = [];
    if (state && playerName && settings().playerAgency !== false) {
        agency.push(agencyLine(playerName));
        const story = chat.filter(x => !x.is_system && !offStory(x));
        const li = story.map(x => !x.is_user).lastIndexOf(true);
        const prev = li > 0 ? [...story.slice(0, li)].reverse().find(x => x.is_user)?.mes ?? '' : '';
        const fix = li >= 0 ? agencyCorrection(story[li].mes, playerName, playerPronoun(state), prev) : null;
        if (fix) agency.push(fix);
    }
    // v0.94.1: a reply that called today another day ("on a Friday morning") is corrected.
    const today = state ? weekdayOf(state.clock.now) : null;
    const dc = today ? dayCue(chat.filter(x => !x.is_user && !x.is_system && !offStory(x)).slice(-3).map(x => x.mes), today) : null;
    if (dc) agency.push(dc);
    // v0.96: continuity slips the tracker noticed in the last reply (claims the notes contradict).
    if (state && settings().continuityCheck !== false) {
        const lastReply = [...chat].reverse().find(x => !x.is_user && !x.is_system && !offStory(x));
        const slips = lastReply ? (meta()?.turns?.[messageKey(lastReply)]?.ops ?? []).filter(o => o.op === 'slip.add' && o.said && o.truth && !o.fixed).slice(0, 2) : [];
        for (const x of slips) agency.push(`Correction: the last reply said "${String(x.said).slice(0, 160)}"; in fact ${String(x.truth).slice(0, 200)}. This reply goes by what is true, without drawing attention to the mix-up.`);
        // v0.99.16: a new attempt at a reply that went the wrong way carries what was wrong with it.
        const redo = meta()?.redo;
        const lastStory = [...chat].reverse().find(x => !x.is_system && !offStory(x));
        if (redo?.lines?.length && lastStory && messageKey(lastStory) === redo.after) agency.push(...redo.lines);
    }
    const closing = closingNote({ style, playerName, playerMsg: lastPlayer, focus: ownLength, lengthCue: cues.find(c => c.kind === 'length'), now: state?.clock?.now ?? null, opener, reminders: state ? [...activeClosing(state), ...(settings().toneCheck !== false ? toneCues(state, chat, x => !offStory(x)) : []), ...agency] : [] });
    const text = [scene, closing].filter(Boolean).join('\n\n');
    return { text, base, upper: base, scene, closing, style, rows, cues, stage: pk?.stage ?? null, packs: pk?.on ?? [] };
}

/** The last lines the model reads: answer the player's newest turn, at the length the style asks for. */
export function closingNote({ style, playerName, playerMsg, focus = false, lengthCue = null, now = null, opener = '', reminders = [] }) {
    const lines = [];
    const said = String(playerMsg ?? '').replace(/\s+/g, ' ').trim();
    if (said) {
        const quote = said.length > 400 ? `${said.slice(0, 400).replace(/\s+\S*$/, '')}…` : said;
        lines.push(`Reply to what ${playerName || 'the player'} just did and said, first and directly: "${quote}"`);
    }
    if (style?.enabled && style.min && style.max && !focus) {
        lines.push(`Length: about ${style.min}–${style.max} words${style.pmin && style.pmax ? ` in ${style.pmin}–${style.pmax} paragraphs` : ''}. Develop the moment with action, setting, sensation and dialogue; do not match the length of earlier short replies.`);
    }
    if (lengthCue && !focus) lines.push(`Correction: ${lengthCue.text}`);
    for (const r of reminders) lines.push(r);
    if (opener) lines.push(`The last replies all opened their speech with "${opener}": do not use "${opener}" this reply; start the talking another way.`);
    // v0.77.3: the time at the very end, where the model weighs it most (a reply guessed "half eight" at 7:30 PM).
    // v0.94.1: and the day of the week, which the model guessed ("a Friday morning" on a Thursday).
    if (now) lines.push(`If anyone mentions the day or time, it is ${weekdayOf(now)}, ${formatClock(now)} (say it the American way: "${spokenClock(now)}"). Never guess another.`);
    return lines.length ? `[Your turn]\n${lines.join('\n')}` : '';
}

/** How full the context is and how well the old messages are covered. */
export function pressure() {
    const chat = ctx().chat || [];
    const inj = buildInjection();
    const sty = buildStyle();
    const ours = Math.round((inj.text.length + (sty.upper ?? '').length + sty.text.length) / CHARS_PER_TOKEN);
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
const cutWarned = new Set(); // chats already told that a fixed size cuts their notes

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

/**
 * v0.77.4: in the copy of the chat the model reads (never the saved chat), the story's earlier
 * replies say British words the American way when every voice is American. A model copies its
 * own earlier replies: one "bloke" became the character's voice. The player's messages are untouched.
 */
/**
 * v0.94.1: in the copy of the chat the model reads (never the saved chat), a reply that called its
 * own day another weekday ("on a Friday morning" on a Thursday) says the real one, so it is not copied.
 * rows: the derived rows, each with the story time after that message.
 */
export function dayHistory(chat, rows) {
    if (!Array.isArray(rows)) return 0;
    const at = new Map(rows.map(r => [r.index, r.now]));
    let n = 0;
    for (let i = 0; i < chat.length; i++) {
        const x = chat[i];
        if (!x || x.is_user || x.is_system || typeof x.mes !== 'string' || !at.has(i)) continue;
        const mes = fixToday(x.mes, weekdayOf(at.get(i)));
        if (mes !== x.mes) { chat[i] = { ...x, mes }; n++; }
    }
    return n;
}

export function americanHistory(chat, state) {
    // v0.99.60: an American story with a British character: everything but her spoken lines.
    if (!state || !wantsAmerican(state)) return 0;
    const people = speakersOf(state), keep = allAmerican(state) ? [] : notAmericanIds(state);
    let n = 0;
    for (let i = 0; i < chat.length; i++) {
        const x = chat[i];
        if (!x || x.is_user || x.is_system || typeof x.mes !== 'string') continue;
        const mes = americanizeStory(x.mes, people, keep);
        if (mes !== x.mes) { chat[i] = { ...x, mes }; n++; }
    }
    return n;
}

/**
 * v0.87.1: in the copy of the chat the model reads (never the saved chat), a character's one-word
 * tics ("Right.") and repeated gestures ("her eyebrows go up") come out of their earlier replies.
 * A cue naming them lost to 45 replies that still showed them.
 */
export function spaceHistory(chat) {
    let n = 0;
    for (let i = 0; i < chat.length; i++) {
        const x = chat[i];
        if (!x || x.is_user || typeof x.mes !== 'string') continue;
        const mes = sentenceSpaces(x.mes);
        if (mes !== x.mes) { chat[i] = { ...x, mes }; n++; }
    }
    return n;
}

export function unticHistory(chat, state, isStory = () => true) {
    if (!state) return 0;
    const strip = ticsToStrip(state, chat, isStory);
    if (!strip.size) return 0;
    let n = 0;
    for (let i = 0; i < chat.length; i++) {
        const x = chat[i];
        if (!x || x.is_user || x.is_system || typeof x.mes !== 'string' || !isStory(x)) continue;
        const t = strip.get(String(x.name ?? ''));
        if (!t) continue;
        const mes = untic(x.mes, t);
        if (mes && mes !== x.mes) { chat[i] = { ...x, mes }; n++; }
    }
    return n;
}

/** Set or clear our prompt slots. Called before every generation and on chat change. */
let lastMeasured = '';
export function applyInjection(chatOverride = null) {
    const c = ctx();
    if (typeof c.setExtensionPrompt !== 'function') return;
    const set = settings();
    const active = isActive();
    const injected = active ? buildInjection(chatOverride) : null;
    const inj = injected?.text ?? '';
    const built = active ? buildStyle(chatOverride) : null;
    // A scene note can ride on the player's latest message instead (see sceneInUserTurn).
    const inUser = !!(built?.scene && set.sceneInUserTurn && chatOverride);
    // After the player's message: the scene (unless it rides on the message) and the closing turn.
    const sty = built ? (inUser ? built.closing : built.text) : '';
    const upper = built?.upper ? `${inj ? '\n\n' : ''}${built.upper}` : '';
    c.setExtensionPrompt(PROMPT_KEY, inj + upper, Number(set.position), Number(set.depth), false, Number(set.role));
    c.setExtensionPrompt(STYLE_KEY, sty, 1, Number(set.styleDepth), false, 0);
    // Measure what the notes add to each story reply (only when they change).
    const both = inj + upper + sty;
    if (active && both !== lastMeasured) { lastMeasured = both; measureInjection(both).catch(() => {}); }
    // Warn once per chat when our notes take a big share of the context.
    const tokens = (inj.length + upper.length + sty.length) / CHARS_PER_TOKEN;
    const id = chatId();
    if (inUser) attachToPlayer(chatOverride, built.scene);
    if (active && chatOverride && set.americanHistory !== false) americanHistory(chatOverride, current(chatOverride)?.state);
    if (active && chatOverride && set.dayHistory !== false) dayHistory(chatOverride, current(chatOverride)?.rows);
    // v0.99.89: glued sentences ("Deal.Noted.") get their spaces back, so the model stops copying them.
    if (active && chatOverride) spaceHistory(chatOverride);
    if (active && chatOverride && set.untic !== false) unticHistory(chatOverride, current(chatOverride)?.state, x => !offStory(x));
    // v0.99.15: say so when a fixed size cuts whole sections. Turned off by accident, automatic sizing
    // left a long story's notes at 4,000 characters for days, and nothing showed it.
    if (active && !set.autoBudget && injected?.dropped?.length && !cutWarned.has(id)) {
        cutWarned.add(id);
        host().notify('warning', `The story notes are cut to fit a fixed ${Number(set.budget || 4000).toLocaleString()} characters, so ${injected.dropped.length} section${injected.dropped.length === 1 ? ' is' : 's are'} left out (${injected.dropped.slice(0, 4).join(', ')}${injected.dropped.length > 4 ? ', …' : ''}). Turn on automatic sizing ("Size the state block from the model's context length") in the settings.`, 'Continuum Next', { timeOut: 20000 });
    }
    if (active && contextTokens && tokens > contextTokens * 0.35 && !warned.has(id) && set.toasts) {
        warned.add(id);
        host().notify('warning', `Continuum Next notes use about ${Math.round(100 * tokens / contextTokens)}% of the ${contextTokens.toLocaleString()}-token context, leaving less room for the conversation. Lower the budget in settings or use a longer context.`, 'Continuum Next', { timeOut: 12000 });
    }
}
