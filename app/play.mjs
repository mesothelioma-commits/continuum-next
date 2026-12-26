// The play loop on the server: the engine runs here with the app as its host (src/host.js). A
// turn is: the player's message, the engine's notes, the story model's reply streamed back, then
// tracking, summaries, fans and news, all saved to the database. The engine keeps one open chat
// at a time, so turns (and opening a chat) take their place in one queue.
import { setHost } from '../src/host.js';
import { isPlaceholderPicture } from './avatars.mjs';
import * as store from '../src/store.js';
import { applyInjection, setContextSize } from '../src/inject.js';
import { maintainChapters, recordActions, track } from '../src/tracker.js';
import { isImageMessage, messageKey, offStory } from '../src/state/history.js';
import { directScene, imagineCommand, VIEWS } from '../src/director.js';
import { autoReply, draftPerson, savePerson, writeFans } from '../src/fanwriter.js';
import { sentenceSpaces } from '../src/style.js';
import { cleanPerson, personSummary } from '../src/state/fanperson.js';
import { catalogOf } from '../src/packs.js';
import { MAX_SKIP_MINUTES, acceptPlan, dealPlan, deliverPlan, marketingPlan, nextStop, payPlan, skipLine, socialFollowers, videoCount, videoPlan } from './skip.mjs';
import { bankOf, bankOps, ideaPrompt, parseIdeas, plainIdea, videoOps } from '../src/state/postplan.js';
import { callModel } from '../src/model.js';
import { addMinutes, diffMinutes } from '../src/clock.js';
import { profileNpc, writeNpcs } from '../src/npcwriter.js';
import { pickOutfits, writeOutfits } from '../src/outfitwriter.js';
import { writeAutopilot } from '../src/autopilotwriter.js';
import { buildPersona, writePersonas } from '../src/personawriter.js';
import { cleanPersona, personaConfig } from '../src/state/persona.js';
import { checkPeople, fillPeople } from '../src/peoplewriter.js';
import { peopleConfig } from '../src/state/people.js';
import { outfitConfig } from '../src/state/outfits.js';
import { forgetNews, loadNews, writeNews } from '../src/newswriter.js';
import { forgetWorld, loadWorld, publishWorld } from '../src/worldsync.js';
import { checkHandoff, continueInNewChat } from '../src/continue.js';
import { autoSkip } from '../src/turnprep.js';
import { inTransaction } from './db.mjs';
import { deleteChat, getChat, messagesOf } from './chats.mjs';
import { newChat as makeChat, playable } from './campaigns.mjs';
import { libraryItems } from './library.mjs';
import { compareVersions } from '../src/campaign.js';
import { overview, trimCache } from './engine.mjs';
import { validChapters } from '../src/chapters.js';
import { goPlan, tripChoices } from '../src/gps.js';
import { registerDealt } from '../src/actions.js';
import { moveOps, payOps, sendTextOps, showTextLine } from '../src/dashboard.js';
import { STUDIO } from './studio.mjs';
import { FANS, fanOutlet, videoPageModel } from './fans.mjs';
import { buildPrompt, estimateTokens } from './prompt.mjs';
import { complete, stream } from './llm.mjs';
import { IMAGE_SETTINGS, WORKFLOW_PREFIX, characterByName, connection, personaFor, readUserFile, saveUserSettings, userSettings, writeUserFile } from './setup.mjs';
import { comfyRun, fillWorkflow, pictureRequest, saveImage } from './images.mjs';
import { stanceSaveOps } from '../src/state/stancegen.js';
import { suggestStances } from '../src/stancewriter.js';
import { attemptPack } from '../src/attempts.js';

let session = null; // the chat open in the engine
let queue = Promise.resolve();
let llm = { complete, stream }; // tests swap in a fake model

/** Run `fn` after everything already queued; one at a time. */
export function exclusive(fn) {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
}

export function useModel(fake) { llm = fake ?? { complete, stream }; }

const nowIso = () => new Date().toISOString();

// ---------- the host the engine sees ----------
function ctxOf(s) {
    const main = () => connection(s.db, 'main');
    const profiles = () => s.db.prepare('SELECT id, name, data FROM connections WHERE id != \'main\'').all().map(r => ({ id: r.id, name: r.name, api: 'custom', model: JSON.parse(r.data).model }));
    return {
        chat: s.messages,
        chatMetadata: s.header.chat_metadata ??= {},
        name1: s.persona?.name ?? 'User',
        name2: s.card?.name ?? s.characterName ?? '',
        extensionSettings: s.ext,
        saveSettingsDebounced: () => { s.settingsDirty = true; },
        getCurrentChatId: () => s.engineId,
        saveMetadata: async () => persist(s),
        saveChat: async () => persist(s),
        setExtensionPrompt: (key, value, position, depth, _scan, role) => { s.prompts[key] = { value: String(value ?? ''), position, depth, role }; },
        streamingProcessor: s.streaming ? { isFinished: false } : null,
        async generateRaw({ systemPrompt, prompt, responseLength }) {
            const j = await llm.complete(main(), [{ role: 'system', content: systemPrompt }, { role: 'user', content: prompt }], { maxTokens: responseLength, stream: false });
            return String(j?.choices?.[0]?.message?.content ?? '');
        },
        ConnectionManagerRequestService: {
            getSupportedProfiles: profiles,
            async sendRequest(id, messages, maxTokens) {
                const conn = connection(s.db, id);
                if (!conn) throw new Error('No such connection');
                return llm.complete(conn, messages, { maxTokens, stream: false });
            },
        },
        getTokenCountAsync: async text => estimateTokens(text),
    };
}

function appHost() {
    return {
        name: 'continuum-app',
        ctx: () => {
            if (!session) throw new Error('No chat is open');
            return session.ctx ??= ctxOf(session);
        },
        // v0.99.16: a reply built on a mistake is written again here, at once (see playTurn).
        autoRedo: true,
        notify(level, text, title) { session?.emit?.('note', { level, text, ...(title ? { title: String(title).replace(' (undo in the Review tab)', '') } : {}) }); },
        changed() {},
        // A fresh chat with the same character and persona; the engine then gives it the world.
        async newChat() {
            const s = session;
            const old = getChat(s.db, s.user.id, s.chatId);
            const card = s.card ?? { name: s.characterName };
            const id = makeChat(s.db, s.user.id, { card, persona: s.persona?.id ? { id: s.persona.id, name: s.persona.name } : { name: s.persona?.name ?? old.persona }, title: `${String(old.title).replace(/ \(continued( \d+)?\)$/, '')} (continued${continuedCount(s.db, s.user.id, old.title)})` });
            persist(s);
            open(s.db, s.user, getChat(s.db, s.user.id, id), s.emit);
        },
        async hideMessage(i) { if (session?.messages[i]) { session.messages[i].is_system = true; await persist(session); } },
        // The engine's /imagine: a quiet one only returns the picture's address; any other also
        // puts the picture in the chat, as SillyTavern does.
        async imagine(cmd) {
            const s = session;
            const job = pictureJob(s.db, s.user.id, cmd);
            const url = saveImage(s.db, s.user.id, s.chatId, await comfyRun(job.url, job.workflow), job.req.raw);
            if (!job.req.quiet) { s.messages.push(pictureMessage(s, url, job.req.raw)); persist(s); }
            return url;
        },
        async readFile(name) { return readUserFile(session.db, session.user.id, name); },
        async writeFile(name, text) { writeUserFile(session.db, session.user.id, name, text); },
    };
}
setHost(appHost());

// ---------- opening and saving a chat ----------
function open(db, user, chat, emit = () => {}) {
    if (session && session.chatId === chat.id && session.user.id === user.id && session.updated === chat.updated) { session.emit = emit; syncSettings(session); return session; }
    if (session) persist(session);
    // v0.99.92 (audit SEC-201): the world and news loaded for one account are never shown to another.
    if (session?.user.id !== user.id) { forgetWorld(); forgetNews(); }
    const messages = messagesOf(db, chat.id);
    const s = {
        db, user, chatId: chat.id, created: chat.created, engineId: chat.engine_id || `app-${chat.id}`, updated: chat.updated, header: chat.header, messages, emit,
        saved: new Map(messages.map((m, i) => [i, JSON.stringify(m)])), headerJson: JSON.stringify(chat.header),
        ext: { continuumNext: userSettings(db, user.id) }, prompts: {}, streaming: false,
        characterName: chat.character, card: characterByName(db, user.id, chat.character), persona: personaFor(db, user.id, chat),
    };
    // SillyTavern's "?" silhouette counts as no picture: the page shows an initial instead.
    s.hasCardArt = !!(s.card && !isPlaceholderPicture(db.prepare('SELECT avatar FROM characters WHERE id = ?').get(s.card.id)?.avatar));
    s.hasPersonaArt = !!(s.persona?.id && !isPlaceholderPicture(db.prepare('SELECT avatar FROM personas WHERE id = ?').get(s.persona.id)?.avatar));
    s.settingsBase = structuredClone(s.ext.continuumNext);
    session = s;
    store.invalidate();
    let points = {};
    const row = db.prepare('SELECT cache FROM replay WHERE chat_id = ?').get(chat.id);
    if (row) { try { points = JSON.parse(row.cache); } catch { points = {}; } }
    store.adoptSnapshots(points);
    return s;
}

/** Save what changed: messages, the header (the engine's record), settings, replay points. */
function persist(s) {
    const { db } = s;
    // v0.99.92 (audit DATA-101): only into the chat this session opened. A deleted chat's id can be given to
    // a new one (an import); saving the old session there cut the new chat down to the old one's length.
    const row = db.prepare('SELECT user_id, created FROM chats WHERE id = ?').get(s.chatId);
    if (!row || row.user_id !== s.user.id || (s.created != null && row.created !== s.created)) {
        console.warn(`[continuum] not saving chat ${s.chatId}: it was deleted or replaced since it was opened`);
        return;
    }
    const headerJson = JSON.stringify(s.header);
    inTransaction(db, () => {
        const put = db.prepare('INSERT INTO messages (chat_id, idx, data) VALUES (?, ?, ?) ON CONFLICT(chat_id, idx) DO UPDATE SET data = excluded.data');
        s.messages.forEach((m, i) => {
            const j = JSON.stringify(m);
            if (s.saved.get(i) !== j) { put.run(s.chatId, i, j); s.saved.set(i, j); }
        });
        db.prepare('DELETE FROM messages WHERE chat_id = ? AND idx >= ?').run(s.chatId, s.messages.length);
        for (const i of [...s.saved.keys()]) if (i >= s.messages.length) s.saved.delete(i);
        s.updated = Date.now();
        if (headerJson !== s.headerJson) {
            db.prepare('UPDATE chats SET header = ?, updated = ? WHERE id = ?').run(headerJson, s.updated, s.chatId);
            s.headerJson = headerJson;
        } else db.prepare('UPDATE chats SET updated = ? WHERE id = ?').run(s.updated, s.chatId);
        if (s.settingsDirty) syncSettings(s);
    });
}
/**
 * v0.99.15: the open chat's settings and the saved ones, kept in step. What the engine changed in
 * its copy is saved on top of what is stored, and what was saved elsewhere (the settings screen,
 * bringing a setup over) reaches the open chat. Before, the open chat kept the settings it opened
 * with, and could save that whole copy back over a change made since.
 */
function syncSettings(s) {
    const mine = s.ext.continuumNext, was = s.settingsBase ?? {};
    const stored = userSettings(s.db, s.user.id);
    if (s.settingsDirty) {
        for (const k of Object.keys(mine)) if (JSON.stringify(mine[k]) !== JSON.stringify(was[k])) stored[k] = mine[k];
        saveUserSettings(s.db, s.user.id, stored);
        s.settingsDirty = false;
    }
    for (const k of Object.keys(mine)) if (!(k in stored)) delete mine[k];
    Object.assign(mine, stored); // the same object: the engine holds on to it
    s.settingsBase = structuredClone(stored);
}

function saveReplay(s) {
    const points = store.snapshotPoints();
    if (points?.points?.length) s.db.prepare('INSERT INTO replay (chat_id, cache) VALUES (?, ?) ON CONFLICT(chat_id) DO UPDATE SET cache = excluded.cache').run(s.chatId, JSON.stringify(trimCache(points)));
}

/** The screens' overview, with the story so far: an earlier chat's summary, then this chat's chapters. */
function storyOverview(state, messages) {
    const m = store.meta();
    const story = [
        ...(m?.handoff?.earlier ?? []).map(text => ({ text, before: true })),
        ...validChapters(m?.chapters ?? [], messages).map(c => ({ text: c.text, before: false })),
    ].filter(x => String(x.text ?? '').trim());
    return overview(state, messages, { story });
}

/** A message as the screens get it. */
export const viewOf = (m, i) => ({ i, name: m.name, user: !!m.is_user, system: !!m.is_system, text: m.mes, versions: m.swipes?.length ?? 1, version: (m.swipe_id ?? 0) + 1, ...(isImageMessage(m) ? { picture: m.extra.media[0].url, caption: m.extra.media[0].title ?? '' } : {}) });

/** The chat's newest messages and the state's overview (the engine's own state, world history included). */
export function view(db, user, chatId, { last = 60 } = {}) {
    return exclusive(async () => {
        const chat = getChat(db, user.id, chatId);
        if (!chat) throw Object.assign(new Error('No such chat'), { code: 404 });
        const s = open(db, user, chat);
        const t0 = Date.now();
        let state = null;
        if (store.isActive()) {
            await loadWorld().catch(() => {});
            await loadNews().catch(() => {});
            // A continued chat whose first exchange is done no longer needs its handoff.
            if (await checkHandoff(s.messages).catch(() => false)) persist(s);
            state = store.current()?.state ?? null;
            saveReplay(s);
        }
        const from = Math.max(0, s.messages.length - last);
        return {
            id: chat.id, title: chat.title, character: chat.character, persona: s.persona?.name ?? chat.persona, personaId: s.persona?.id ?? null, count: s.messages.length, from,
            campaign: store.meta()?.campaign?.title ?? null,
            // v0.99.22: a newer copy of this story's campaign (or its world) waits in the library.
            campaignUpdate: state ? campaignUpdateFor(db, user, state) : null,
            // A chat continued from another: which one (if it is still here), and whether the handoff is still in use.
            continued: (() => {
                const m = store.meta();
                if (!m?.continuedFrom) return null;
                const src = db.prepare('SELECT id, title FROM chats WHERE user_id = ? AND engine_id = ?').get(user.id, m.continuedFrom);
                return { id: src?.id ?? null, title: src?.title ?? null, handoff: !!(m.handoff && !m.handoff.retired) };
            })(),
            art: Object.fromEntries([
                ...(s.card?.id && s.hasCardArt ? [[s.card.name, `/api/avatar/character/${s.card.id}`]] : []),
                ...(s.persona?.id && s.hasPersonaArt ? [[s.persona.name, `/api/avatar/persona/${s.persona.id}`]] : []),
            ]),
            canPlay: !!s.card, needs: s.card ? null : `The character ${chat.character} is not in the app yet. Import your SillyTavern setup first.`,
            messages: s.messages.slice(from).map((m, k) => viewOf(m, from + k)),
            engine: !!state, overview: state ? storyOverview(state, s.messages) : null, ms: Date.now() - t0,
        };
    });
}

// ---------- the campaign: newer copies from the library (v0.99.22) ----------
/** What the library has that is newer than the chat's campaign or world: { title, from, to, world? }, or null. */
function campaignUpdateFor(db, user, state) {
    const had = state.campaign;
    if (!had?.id) return null;
    const items = libraryItems(db, user.id);
    const c = items.find(x => x.kind === 'campaign' && x.id === had.id);
    const w = had.world?.id ? items.find(x => x.kind === 'world' && x.id === had.world.id) : null;
    const newer = (a, b) => a && b && compareVersions(a, b) > 0;
    const campaign = newer(c?.version, had.version), world = newer(w?.version, had.world?.version);
    if (!campaign && !world) return null;
    return { title: had.title ?? c?.title, from: had.version, to: campaign ? c.version : had.version, ...(world ? { world: { title: w.title, from: had.world.version, to: w.version } } : {}) };
}

/**
 * Bring the chat up to the library's copy of its campaign, as SillyTavern's "Update rules and buttons":
 * rules, buttons, tracker guidance, packs and what the campaign adds, keeping everything played.
 */
export function updateCampaign(db, user, chatId) {
    return exclusive(async () => {
        const chat = getChat(db, user.id, chatId);
        if (!chat) throw Object.assign(new Error('No such chat'), { code: 404 });
        const s = open(db, user, chat);
        const state = store.isActive() ? store.current()?.state : null;
        if (!state?.campaign?.id) return { error: 'This story has no campaign to update.' };
        const before = { version: state.campaign.version, world: state.campaign.world?.version ?? null };
        let c;
        try { c = playable(db, user.id, state.campaign.id); } catch (e) { return { error: String(e.message ?? e) }; }
        if (!c) return { error: `${state.campaign.title} is not in your library.` };
        try { await store.refreshCampaign(c); } catch (e) { return { error: String(e.message ?? e) }; }
        store.invalidate();
        persist(s);
        const now = store.current()?.state;
        saveReplay(s);
        return { ok: true, title: now?.campaign?.title, from: before.version, to: now?.campaign?.version, world: now?.campaign?.world?.version ?? null, overview: storyOverview(now, s.messages) };
    });
}

// ---------- a turn ----------
const roleIndex = r => ({ system: 0, user: 1, assistant: 2 }[r] ?? 0);

/** The notes and prompt for a reply to `upto` messages (a regenerate leaves out the reply it replaces). */
async function preparePrompt(s, upto) {
    const settings = s.ext.continuumNext;
    const conn = connection(s.db, 'main');
    if (!conn) throw new Error('No story model is set up. Import your SillyTavern setup first.');
    if (!s.card) throw new Error(`The character ${s.characterName} is not in the app yet. Import your SillyTavern setup first.`);
    const maxContext = conn.preset?.openai_max_context ?? 32768;
    // What the model reads: the story's messages (hidden ones left out), as copies the engine may reword.
    // Pictures are left out too: their prompts are not story.
    const chat = s.messages.slice(0, upto).map((m, i) => ({ ...structuredClone(m), _i: i })).filter(m => !m.is_system && !isImageMessage(m));
    s.prompts = {};
    if (store.isActive()) {
        setContextSize(maxContext);
        await checkHandoff(chat).catch(() => {});
        await loadWorld().catch(() => {});
        await loadNews().catch(() => {});
        await autoSkip(chat).catch(e => s.emit('note', { level: 'warning', text: `Time skip: ${e.message}` }));
        applyInjection(chat);
    }
    if (s.card.depth_prompt?.prompt) s.prompts.DEPTH_PROMPT = { value: s.card.depth_prompt.prompt, position: 1, depth: s.card.depth_prompt.depth, role: roleIndex(s.card.depth_prompt.role) };
    const built = buildPrompt({ preset: conn.preset, card: s.card, persona: s.persona, chat, ext: s.prompts, prefer: settings.prefer, maxContext, maxTokens: conn.preset?.openai_max_tokens });
    if (built.over) s.emit?.('note', { level: 'warning', text: `The newest message and the story notes are longer than the model's context (${maxContext} tokens): the model may cut some of it. Shorten the message, or raise the context size in the connection's preset.` });
    return { conn, ...built };
}

/**
 * Play one turn. kind: 'send' (the player's `text`, then a reply) or 'regenerate' (a new version of
 * the last reply, the old one kept). emit(event, data) streams progress: user, text, reply, tracking,
 * note, done. A turn waits for the one before it.
 */
export function playTurn(db, user, chatId, { kind = 'send', text = '' } = {}, emit = () => {}, signal = null) {
    return exclusive(async () => {
        const chat = getChat(db, user.id, chatId);
        if (!chat) throw Object.assign(new Error('No such chat'), { code: 404 });
        const s = open(db, user, chat, emit);
        const live = s.messages;
        let replaceAt = null;
        if (kind === 'send') {
            const mes = String(text ?? '').trim();
            if (!mes) throw new Error('Write something first');
            // v0.99.92 (audit APP-102): the reply before is tracked first if it never was (the app stopped
            // between saving it and tracking it), so the story does not go on without what happened in it.
            const prev = live.length - 1;
            if (prev > 0 && store.isActive() && s.ext.continuumNext.autoTrack !== false && !live[prev].is_user && !offStory(live[prev]) && !store.turnFor(prev)?.tracked) {
                emit('tracking', { i: prev });
                try { await track(prev); persist(s); } catch (e) { emit('note', { level: 'warning', text: `Tracking: ${e.message}` }); }
            }
            const msg = { name: s.persona?.name ?? chat.persona ?? 'User', is_user: true, is_system: false, send_date: nowIso(), mes, extra: { isSmallSys: false, reasoning: '' } };
            live.push(msg);
            persist(s);
            await recordActions(live.length - 1);
            persist(s);
            emit('user', viewOf(msg, live.length - 1));
        } else if (kind === 'regenerate') {
            const last = live.length - 1;
            if (last >= 0 && isImageMessage(live[last])) throw new Error('The last message is a picture: Regenerate makes a new version of a reply.');
            if (last >= 0 && !live[last].is_user && !live[last].is_system) replaceAt = last;
        } else throw new Error('Unknown turn');

        let idx, redone = false;
        // v0.99.16: two passes at most: when the check finds the reply built on a mistake, it is
        // written once more (a new version; the wrong one stays as an earlier version).
        for (let pass = 0; pass < 2; pass++) {
        const genStarted = nowIso();
        const { conn, messages, first } = await preparePrompt(s, replaceAt ?? live.length);
        s.header.chat_metadata.lastInContextMessageId = first;
        s.streaming = true;
        s.ctx = null;
        let firstAt = null;
        const t0 = Date.now();
        let out;
        try {
            out = await llm.stream(conn, messages, {}, { signal, onText: piece => { firstAt ??= Date.now(); emit('text', piece); } });
        } finally {
            s.streaming = false;
            s.ctx = null;
        }
        const reply = sentenceSpaces(String(out.text ?? '').trim());
        if (!reply) throw new Error(signal?.aborted ? 'Stopped before any text came' : (replaceAt == null ? 'The model sent back nothing. Press Write the reply to try again.' : 'The model sent back nothing. Try Regenerate.'));
        if (out.finish === 'incomplete') emit('note', { level: 'warning', text: 'The model\'s answer broke off before it finished; what came is kept. Regenerate for a whole reply.' });
        const extra = { api: 'custom', model: conn.model, ...(out.finish === 'incomplete' ? { incomplete: true } : {}), reasoning: '', reasoning_duration: null, reasoning_signature: null, time_to_first_token: firstAt ? firstAt - t0 : null };
        const info = { send_date: nowIso(), gen_started: genStarted, gen_finished: nowIso(), extra };
        if (replaceAt != null) {
            const m = live[replaceAt];
            m.swipes = Array.isArray(m.swipes) && m.swipes.length ? m.swipes : [m.mes];
            m.swipe_info = Array.isArray(m.swipe_info) ? m.swipe_info : [];
            while (m.swipe_info.length < m.swipes.length) m.swipe_info.push({});
            m.swipes.push(reply);
            m.swipe_info.push(info);
            m.swipe_id = m.swipes.length - 1;
            Object.assign(m, { mes: reply, send_date: info.send_date, gen_started: info.gen_started, gen_finished: info.gen_finished, extra });
            idx = replaceAt;
        } else {
            live.push({ extra, name: s.card.name, is_user: false, send_date: info.send_date, mes: reply, title: '', gen_started: info.gen_started, gen_finished: info.gen_finished, swipes: [reply], swipe_id: 0, swipe_info: [info] });
            idx = live.length - 1;
        }
        store.invalidate();
        persist(s);
        emit('reply', viewOf(live[idx], idx));

        // After the reply, as SillyTavern does when a message arrives: track it, then the background writers.
        if (store.isActive() && s.ext.continuumNext.autoTrack !== false && idx > 0) {
            emit('tracking', { i: idx });
            try {
                await track(idx);
                await maintainChapters();
                await writeFans();
                await writeNpcs();
                await writeOutfits();
                await writeAutopilot();
                await writePersonas();
                await checkPeople();
                await writeNews();
                await publishWorld().catch(() => {});
            } catch (e) {
                emit('note', { level: 'warning', text: `Tracking: ${e.message}` });
            }
            persist(s);
        }
        const redo = store.isActive() ? store.meta()?.redo : null;
        if (redone || !redo || redo.reply !== messageKey(live[idx]) || (redo.tries ?? 0) > 0 || signal?.aborted) break;
        redone = true;
        replaceAt = idx;
        emit('redo', { text: `Writing the reply again: ${redo.lines.map(l => l.replace(/^Correction: an earlier attempt at this reply had /, '').replace(/ Write this reply by what is true\.$/, '')).join(' ')}` });
        }
        const state = store.isActive() ? store.current()?.state : null;
        saveReplay(s);
        return { message: viewOf(live[idx], idx), overview: state ? storyOverview(state, live) : null };
    });
}

/** Show an earlier version of the last reply (or a later one): the engine follows the shown text. */
export function pickVersion(db, user, chatId, index, version) {
    return exclusive(async () => {
        const chat = getChat(db, user.id, chatId);
        if (!chat) throw Object.assign(new Error('No such chat'), { code: 404 });
        const s = open(db, user, chat);
        const m = s.messages[Number(index)];
        const k = Number(version) - 1;
        if (!m?.swipes?.[k] && m?.swipes?.[k] !== '') throw new Error('No such version');
        m.swipe_id = k;
        m.mes = m.swipes[k];
        // v0.99.92 (audit APP-106): the version's own dates and model come with it (as SillyTavern does).
        const info = m.swipe_info?.[k];
        if (info) for (const f of ['send_date', 'gen_started', 'gen_finished', 'extra']) if (info[f] !== undefined) m[f] = f === 'extra' ? { ...(m.extra ?? {}), ...info.extra } : info[f];
        store.invalidate();
        persist(s);
        // v0.99.92 (audit UI-102): with the story as this version leaves it, so the page redraws the world too.
        const state = store.isActive() ? store.current()?.state : null;
        if (state) saveReplay(s);
        return { ...viewOf(m, Number(index)), overview: state ? storyOverview(state, s.messages) : null };
    });
}

/**
 * Change a message's text, as SillyTavern's edit does: the player's own ops (buttons, set by hand)
 * follow the new text, and a tracked reply is tracked again.
 */
export function editMessage(db, user, chatId, index, text, emit = () => {}) {
    return exclusive(async () => {
        const chat = getChat(db, user.id, chatId);
        if (!chat) throw Object.assign(new Error('No such chat'), { code: 404 });
        const s = open(db, user, chat, emit);
        const i = Number(index), m = s.messages[i];
        const mes = String(text ?? '').trim();
        if (!m) throw new Error('No such message');
        if (!mes) throw new Error('A message cannot be empty; delete it instead');
        const oldKey = messageKey(m);
        const meta = store.meta();
        // v0.99.92: a reply whose tracking failed (the model's answer could not be read) is tracked on an edit too,
        // saved unchanged or not: that is how the app retries it.
        const failed = meta?.lastExtraction?.parseError && meta.lastExtraction.key === oldKey;
        const wasTracked = !!meta?.turns?.[oldKey]?.tracked || !!failed;
        m.mes = mes;
        if (Array.isArray(m.swipes) && m.swipes.length) m.swipes[m.swipe_id ?? 0] = mes;
        if (meta?.enabled) store.migrateTurn(oldKey, i);
        store.invalidate();
        persist(s);
        if (wasTracked && !m.is_user && s.ext.continuumNext.autoTrack !== false) {
            try { await track(i, { force: true }); } catch (e) { emit('note', { level: 'warning', text: `Tracking: ${e.message}` }); }
            persist(s);
        }
        const state = store.isActive() ? store.current()?.state : null;
        saveReplay(s);
        return { message: viewOf(m, i), overview: state ? storyOverview(state, s.messages) : null };
    });
}

/** Delete one message, or (`andAfter`) it and everything after it. The world replays without them. */
export function deleteMessages(db, user, chatId, index, { andAfter = false } = {}) {
    return exclusive(async () => {
        const chat = getChat(db, user.id, chatId);
        if (!chat) throw Object.assign(new Error('No such chat'), { code: 404 });
        const s = open(db, user, chat);
        const i = Number(index);
        if (!s.messages[i]) throw new Error('No such message');
        s.messages.splice(i, andAfter ? s.messages.length - i : 1);
        // Messages after it moved up: their saved rows are rewritten.
        s.saved = new Map([...s.saved].filter(([k]) => k < i));
        store.invalidate();
        persist(s);
        const state = store.isActive() ? store.current()?.state : null;
        return { count: s.messages.length, overview: state ? storyOverview(state, s.messages) : null };
    });
}

/** Keep a message out of what the model reads and the world replays (or bring it back). */
export function hideMessage(db, user, chatId, index, hidden = true) {
    return exclusive(async () => {
        const chat = getChat(db, user.id, chatId);
        if (!chat) throw Object.assign(new Error('No such chat'), { code: 404 });
        const s = open(db, user, chat);
        const m = s.messages[Number(index)];
        if (!m) throw new Error('No such message');
        m.is_system = !!hidden;
        store.invalidate();
        persist(s);
        return viewOf(m, Number(index));
    });
}

/**
 * What the phone's buttons do, as the player's own ops (the same ones SillyTavern's dashboard and
 * fan desk commit). Each action names its ops here; the browser never sends ops itself.
 */
export const PHONE = {
    pay: (s, a) => payOps(s, { debt: a.debt, account: a.account, cents: Math.round(Number(a.cents)) }),
    move: (s, a) => moveOps(s, { from: a.from, to: a.to, cents: Math.round(Number(a.cents)) }),
    // v0.99.45: the income split on a shared account (no shares = off).
    split: (s, a) => {
        const shares = [].concat(a.shares ?? []).filter(x => Number(x.pct) > 0).map(x => ({ to: x.to, pct: Number(x.pct) }));
        return { ops: [shares.length ? { op: 'money.split', account: a.account, shares, reserveDays: Number(a.reserveDays ?? 31) } : { op: 'money.split', account: a.account, off: true }] };
    },
    text: (s, a) => sendTextOps(s, { to: a.to, text: a.text }),
    textRead: (s, a) => ({ ops: [{ op: 'text.read', who: playerOf(s)?.name, from: String(a.from ?? '') }] }),
    // v0.99.70: show the people here the latest text from someone (the line goes in the message box).
    textShow: (s, a) => { try { return showTextLine(s, a.from); } catch (e) { return { error: e.message }; } },
    fansRead: (s, a) => ({ ops: [{ op: 'fans.read', what: a.what === 'comments' ? 'comments' : 'inbox' }] }),
    // v0.99.26: the player's own corrections to someone's NPC profile (locked against the tracker).
    npcSet: (s, a) => {
        const c = s.characters?.[a.who];
        if (!c) return { error: 'Nobody by that name.' };
        const op = { op: 'npc.profile', who: c.name };
        if (a.age !== undefined && String(a.age).trim() !== '') op.age = Math.round(Number(a.age));
        for (const k of ['pronouns', 'from', 'job', 'home']) if (a[k] !== undefined) op[k] = String(a[k]);
        return { ops: [op] };
    },
    // v0.99.39: someone's age, gender, pronouns and anatomy, set by the player (locked against tracking).
    personSet: (s, a) => {
        const c = s.characters?.[a.who];
        if (!c) return { error: 'Nobody by that name.' };
        const op = { op: 'person.set', who: c.name, by: 'you' };
        for (const k of ['age', 'gender', 'pronouns']) if (a[k] !== undefined && String(a[k]).trim() !== '') op[k] = k === 'age' ? Math.round(Number(a[k])) : String(a[k]).trim();
        const ops = [op];
        const has = String(a.anatomy ?? '').split(',').map(x => x.trim()).filter(Boolean);
        if (has.length) { ops.push({ op: 'anatomy.set', who: c.name, has }); op.notAssumed = ['anatomy']; }
        return { ops };
    },
    // v0.99.32: someone's love languages, set by the player (Love languages pack).
    loveSet: (s, a) => {
        const c = s.characters?.[a.who];
        if (!c) return { error: 'Nobody by that name.' };
        const list = v => [...new Set([].concat(v ?? []).map(String).filter(Boolean))];
        const receives = list(a.receives), gives = list(a.gives);
        if (!receives.length && !gives.length) return { ops: [{ op: 'love.set', who: c.name, clear: true }] };
        return { ops: [{ op: 'love.set', who: c.name, ...(receives.length ? { receives } : {}), ...(gives.length ? { gives } : {}) }] };
    },
    reply: (s, a) => words(a.text) ?? { ops: [{ op: 'message.reply', message: String(a.message ?? ''), text: a.text.trim(), by: playerOf(s)?.name }] },
    commentReply: (s, a) => words(a.text) ?? { ops: [{ op: 'comment.set', comment: String(a.comment ?? ''), reply: a.text.trim(), by: playerOf(s)?.name }] },
    answer: (s, a) => {
        if (!['accept', 'decline'].includes(a.answer)) return { error: 'Accept or decline.' };
        // v0.99.18: with the reply a character drafted for it.
        const d = a.withDraft ? Object.values(s.outlets ?? {}).flatMap(o => o.inbox ?? []).find(m => m.id === a.request)?.draft : null;
        return { ops: [{ op: 'request.answer', request: String(a.request ?? ''), answer: a.answer, ...(d?.text ? { text: d.text, by: d.by } : {}) }] };
    },
    deliver: (s, a) => ({ ops: [{ op: 'request.deliver', request: String(a.request ?? '') }] }),
    // v0.99.64: how an account grows (savings interest, investments' market), from its Bank screen.
    grow: (s, a) => {
        if (!s.accounts?.[a.account]) return { error: 'Pick an account.' };
        const kind = ['savings', 'invest', 'off'].includes(a.growKind) ? a.growKind : null;
        if (!kind) return { error: 'Pick savings, investments or none.' };
        const n = v => (v === undefined || v === null || String(v).trim() === '' ? undefined : Number(v));
        return { ops: [{ op: 'account.grow', account: a.account, kind, ...(kind === 'savings' && n(a.apy) !== undefined ? { apy: n(a.apy) } : {}),
            ...(kind === 'invest' && n(a.mean) !== undefined ? { mean: n(a.mean) } : {}), ...(kind === 'invest' && n(a.vol) !== undefined ? { vol: n(a.vol) } : {}) }] };
    },
    // v0.99.64: the GPS. The ways to get somewhere and who could come; then "go there", whose trip
    // waits for the line in the player's message to be sent.
    goOptions: (s, a) => {
        if (!s.places?.[a.to]) return { error: 'Pick a place.' };
        const me = playerOf(s);
        return { data: { choices: tripChoices(s, a.to), people: Object.values(s.characters ?? {}).filter(c => !c.player && me && c.location === me.location).map(c => ({ id: c.id, name: c.name })) } };
    },
    // v0.99.65: save a personality (a builder's draft, edited or not), clear it, or answer a suggested change.
    personaSave: (s, a) => {
        const c = s.characters?.[a.who];
        if (!c) return { error: 'Nobody by that name.' };
        if (a.clear) return { ops: [{ op: 'persona.set', who: c.name, clear: true }] };
        const p = cleanPersona(a.persona);
        if (!p) return { error: 'Nothing to save.' };
        return { ops: [{ op: 'persona.set', who: c.name, ...p }] };
    },
    // v0.99.76: keep some of a stance draft, or remove a stance.
    stanceSave: (s, a) => {
        const c = s.characters?.[a.who];
        if (!c) return { error: 'Nobody by that name.' };
        if (a.remove) return { ops: [{ op: 'stance.set', who: c.name, remove: String(a.remove) }] };
        const items = (Array.isArray(a.items) ? a.items : []).filter(x => x && typeof x.what === 'string' && typeof x.stance === 'string').slice(0, 40);
        return items.length ? { ops: stanceSaveOps(c.name, items) } : { error: 'Tick at least one.' };
    },
    personaAnswer: (s, a) => (['accept', 'dismiss'].includes(a.answer) ? { ops: [{ op: 'persona.answer', suggestion: String(a.suggestion ?? ''), answer: a.answer }] } : { error: 'Accept or dismiss.' }),
    go: (s, a) => {
        const r = goPlan(s, { to: a.to, by: a.by, with: a.with });
        if (r.error) return r;
        registerDealt(r.line, r.ops);
        return { line: r.line, dealt: true };
    },
};
const playerOf = s => Object.values(s.characters ?? {}).find(c => c.player);
const words = t => (String(t ?? '').trim() ? null : { error: 'Write something first.' });

/** Do one thing from the phone. Returns { ok, line?, overview } or { error }. */
export function phoneAction(db, user, chatId, action = {}) {
    return exclusive(async () => {
        const chat = getChat(db, user.id, chatId);
        if (!chat) throw Object.assign(new Error('No such chat'), { code: 404 });
        const s = open(db, user, chat);
        const state = store.isActive() ? store.current()?.state : null;
        if (!state) return { error: 'This story has no world to change.' };
        // v0.99.26: write (or redo) someone's NPC profile now: one background model call.
        if (action.kind === 'npcWrite') {
            const c = state.characters?.[action.who];
            if (!c) return { error: 'Nobody by that name.' };
            const name = await profileNpc(c.id, { force: true }).catch(e => { throw Object.assign(new Error(`The profile could not be written: ${e.message}`), { code: 502 }); });
            persist(s);
            saveReplay(s);
            const now = store.current()?.state;
            if (!name) return { error: 'The model gave no usable profile; try again.', overview: storyOverview(now, s.messages) };
            return { ok: true, overview: storyOverview(now, s.messages) };
        }
        // v0.99.65: build someone's personality (Personalities pack): one background model call; a draft, not saved.
        // v0.99.76: draft stances for someone (Their own choices pack): one model call, nothing saved.
        if (action.kind === 'stanceSuggest') {
            if (!attemptPack(store.meta()?.packs)) return { error: 'Switch on the Their own choices pack first.' };
            const c = state.characters?.[action.who];
            if (!c) return { error: 'Nobody by that name.' };
            const items = await suggestStances(c.id, { seed: String(action.seed ?? '').slice(0, 300) }).catch(e => { throw Object.assign(new Error(`No stances came back: ${e.message}`), { code: 502 }); });
            if (!items.length) return { error: 'The model gave no usable stances; try again.' };
            return { ok: true, data: { who: c.id, items } };
        }
        if (action.kind === 'personaBuild') {
            if (!personaConfig(state)) return { error: 'Switch on the Personalities pack first.' };
            const c = state.characters?.[action.who];
            if (!c) return { error: 'Nobody by that name.' };
            const r = await buildPersona(c.id, { seed: String(action.seed ?? '').slice(0, 300) }).catch(e => { throw Object.assign(new Error(`The personality could not be built: ${e.message}`), { code: 502 }); });
            if (!r) return { error: 'The model gave no usable personality; try again.' };
            return { ok: true, data: { who: c.id, persona: r.persona } };
        }
        // v0.99.37: pick outfits now (Outfits pack): one background model call; replaces what they have on.
        if (action.kind === 'outfitPick') {
            if (!outfitConfig(state)) return { error: 'Switch on the Outfits pack first.' };
            if (!action.all && !state.characters?.[action.who]) return { error: 'Nobody by that name.' };
            const names = await pickOutfits(action.all ? { all: true } : { who: action.who }).catch(e => { throw Object.assign(new Error(`The outfit could not be picked: ${e.message}`), { code: 502 }); });
            persist(s);
            saveReplay(s);
            const now = store.current()?.state;
            if (!names.length) return { error: 'The model gave no usable outfit; try again.', overview: storyOverview(now, s.messages) };
            return { ok: true, note: `Dressed: ${names.join(', ')}.`, overview: storyOverview(now, s.messages) };
        }
        // v0.99.39: fill someone's missing basics now (Complete people pack).
        if (action.kind === 'peopleFill') {
            if (!peopleConfig(state)) return { error: 'Switch on the Complete people pack first.' };
            if (!state.characters?.[action.who]) return { error: 'Nobody by that name.' };
            const names = await fillPeople({ who: action.who }).catch(e => { throw Object.assign(new Error(`It could not be filled in: ${e.message}`), { code: 502 }); });
            persist(s);
            saveReplay(s);
            const now = store.current()?.state;
            return names.length ? { ok: true, overview: storyOverview(now, s.messages) } : { error: 'Some of it is still missing; the model gave nothing usable. Set it below.', overview: storyOverview(now, s.messages) };
        }
        // v0.99.53: one video's page (read only: its numbers and every comment kept on it).
        if (action.kind === 'videoPage') {
            const page = videoPageModel(state, fanOutlet(state), String(action.project ?? ''));
            return page ? { ok: true, data: page } : { error: 'That video is not on the channel.' };
        }
        // v0.99.29: the fan desk's model work: draft the person behind a fan, save them, auto-reply.
        if (action.kind === 'fanMeet') {
            const r = await draftPerson(String(action.outlet ?? ''), String(action.user ?? ''), { gender: ['woman', 'man', 'nonbinary'].includes(action.gender) ? action.gender : null })
                .catch(e => ({ fail: e.message }));
            if (r.fail) return { error: r.fail };
            return { ok: true, data: { person: r.person, summary: personSummary(r.person), note: r.error ?? null } };
        }
        if (action.kind === 'fanMeetSave') {
            let raw = action.person;
            if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch { raw = null; } }
            const acts = catalogOf(store.meta()?.packs).acts.map(a => ({ id: a.id, label: a.label }));
            const taken = [...Object.values(state.characters ?? {}), ...Object.values(state.residents ?? {})].map(c => c.name);
            const p = cleanPerson(raw, { acts, taken });
            if (!p) return { error: 'The edited text is not valid: keep the JSON shape (quotes, commas, brackets) and a first and last name.' };
            const { applied, rejected } = await savePerson(String(action.outlet ?? ''), String(action.user ?? ''), p);
            persist(s);
            saveReplay(s);
            const now = store.current()?.state;
            return { ok: applied > 0, note: rejected.length ? `${p.name} saved, but some parts were refused: ${rejected.map(x => x.reason).join(' ')}` : `${action.user} is now ${p.name}.`, overview: storyOverview(now, s.messages) };
        }
        // v0.99.30: Skip ahead (for testing): the clock moves in steps (a day at most, stopping at each
        // booked call or meetup); at each stop new requests are accepted, made things sent, calls and
        // meetups held, and what comes due paid; then up to 10 comments are answered (one model call).
        if (action.kind === 'skipAhead') {
            const minutes = Math.round(Number(action.minutes));
            if (!(minutes >= 30 && minutes <= MAX_SKIP_MINUTES)) return { error: 'Skip from 30 minutes to 31 days.' };
            const want = k => action[k] !== false;
            const st = () => store.current().state;
            const from = st().clock.now, end = addMinutes(from, minutes);
            const t = { from, to: end, accepted: [], delivered: [], paid: [], replied: 0, messaged: 0, left: 0, short: [], videos: [], videoFail: 0, dealsTaken: [], dealsDone: [], dealsLeft: [] };
            // v0.99.44: what each scheduled video is about: one model call per channel, plain titles if it fails.
            const ideas = {};
            // v0.99.82: extra videos filmed ahead along the skip and banked for the schedule (a break in filming).
            const bankPlan = Object.values(st().postPlans ?? {}).find(p => !action.bankOutlet || p.outlet === action.bankOutlet) ?? null;
            const bankN = bankPlan ? Math.max(0, Math.min(40, Math.round(Number(action.bank) || 0))) : 0;
            const bank0 = bankPlan ? bankOf(st(), bankPlan.outlet) : [];
            const counts = want('videos') ? videoCount(st(), from, end) : {};
            if (bankN) counts[bankPlan.outlet] = (counts[bankPlan.outlet] ?? 0) + bankN;
            for (const [outlet, n] of Object.entries(counts)) {
                const plan = st().postPlans[outlet];
                if (!n || !plan) continue;
                const taken = Object.values(st().projects ?? {}).map(p => p.title);
                try { ideas[outlet] = parseIdeas(await callModel({ ...ideaPrompt(st(), plan, n), maxTokens: 1800, purpose: 'videos' }), n, { taken, castSize: plan.cast.length, outsiders: Object.values(st().characters ?? {}).filter(c => !plan.cast.includes(c.id)).map(c => c.name.split(' ')[0]) }); } catch { ideas[outlet] = []; }
            }
            let made = 0;
            const commit = async ops => (ops.length ? store.commitOps(ops, 'user') : { applied: 0, rejected: [] });
            // v0.99.67: promote each new video on their accounts (keeping each site's weekly limit), and run
            // the chosen paid ad on each until the budget is spent, paid from the Business account.
            const mk = marketingPlan(st());
            const promote = action.promote === true && mk.outlet && mk.sites.length;
            const ad = action.adId ? mk.ads.find(a => a.id === action.adId) : null;
            let budget = ad ? Math.max(0, Math.round(Number(action.adBudgetCents) || 0)) : 0;
            const adsBefore = ad ? { on: !!st().outlets[mk.outlet].ads?.on, account: st().outlets[mk.outlet].ads?.account ?? null } : null;
            if (ad && budget >= ad.cents) {
                const r = await commit([{ op: 'ads.set', outlet: mk.outlet, on: true, ...(mk.pays ? { account: mk.pays.id } : {}) }]);
                if (r.rejected.length) budget = 0;
            }
            Object.assign(t, { promoPosts: 0, promoSites: [], followersFrom: socialFollowers(st()), followersTo: null, ads: [], adSpent: 0, adFrom: ad && mk.pays ? mk.pays.name : null });
            const market = async pid => {
                if (!pid || st().projects?.[pid]?.release?.outlet !== mk.outlet) return;
                if (promote) {
                    const o = () => st().outlets[mk.outlet];
                    const was = (o().promos ?? []).length;
                    await commit([{ op: 'promo.run', outlet: mk.outlet, project: pid, sites: mk.sites, by: 'agent' }]);
                    for (const w of (o().promos ?? []).slice(was)) if (!w.ad && w.project === pid) { t.promoPosts++; if (!t.promoSites.includes(w.site)) t.promoSites.push(w.site); }
                }
                if (ad && budget >= ad.cents) {
                    const r = await commit([{ op: 'ad.run', outlet: mk.outlet, ad: ad.id, project: pid }]);
                    if (!r.rejected.length) { budget -= ad.cents; t.adSpent += ad.cents; t.ads.push(ad.name); } else budget = 0;
                }
            };
            const reqOf = id => Object.values(st().outlets ?? {}).flatMap(o => o.inbox ?? []).find(m => m.id === id);
            for (let i = 0; i < 100; i++) {
                if (want('accept')) {
                    const plan = acceptPlan(st());
                    t.left = plan.filter(x => x.skip).length;
                    const ops = plan.filter(x => x.op).map(x => x.op);
                    await commit(ops);
                    for (const o of ops) if (reqOf(o.request)?.req?.status === 'accepted') t.accepted.push(o.request);
                }
                if (want('deliver')) {
                    const ops = deliverPlan(st()).map(x => x.op);
                    await commit(ops);
                    for (const o of ops) {
                        const m = reqOf(o.request);
                        if (m?.req?.status === 'delivered') t.delivered.push({ user: m.user, kind: m.req.kind, cents: m.req.minutesDone ? Math.round(m.req.minutesDone * m.req.perMinCents) : m.req.priceCents ?? 0 });
                    }
                }
                if (want('videos')) for (const { plan, slot } of videoPlan(st(), from)) {
                    const idea = ideas[plan.outlet]?.shift() ?? plainIdea(slot, ++made);
                    const vops = videoOps(st(), plan, idea, slot);
                    const r = await commit(vops);
                    if (r.rejected.length) { t.videoFail++; continue; }
                    await market(vops[0]?.id);
                    const day = new Date(slot.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
                    t.videos.push({ title: idea.title, outlet: st().outlets[plan.outlet].name, day, cast: plan.cast.map(c => st().characters[c]?.name.split(' ')[0]).join(' and ') });
                }
                // v0.99.82: the banked ones, spread over the skip as it goes (all made by its end).
                if (bankN) {
                    const share = diffMinutes(from, st().clock.now) / Math.max(1, diffMinutes(from, end));
                    while ((t.banked ??= []).length < Math.min(bankN, Math.ceil(bankN * share))) {
                        const idea = ideas[bankPlan.outlet]?.pop() ?? plainIdea(st().clock.now, ++made);
                        const r = await commit(bankOps(st(), bankPlan, idea));
                        if (r.rejected.length) { t.videoFail++; break; }
                        t.banked.push(idea.title);
                    }
                }
                // v0.99.57: sponsorships: say yes to offers, then post the sponsored video before it is due.
                if (want('deals')) {
                    const dp = dealPlan(st());
                    t.dealsLeft = dp.left;
                    for (const id of dp.accept) {
                        const r = await commit([{ op: 'sponsor.accept', deal: id }]);
                        if (!r.rejected.length) t.dealsTaken.push(st().sponsors[st().sponsorDeals[id].sponsor].name);
                    }
                    for (const x of dp.make) {
                        const ops = videoOps(st(), x.plan, x.idea, x.slot);
                        const pid = ops[0].id;
                        const r = await commit([...ops, { op: 'sponsor.deliver', deal: x.deal, project: pid }]);
                        const d = st().sponsorDeals[x.deal];
                        if (d.status === 'done') await market(pid);
                        if (d.status === 'done') t.dealsDone.push({ name: st().sponsors[d.sponsor].name, kind: d.deliver?.kind === 'photos' ? 'photo set' : 'video', cents: d.pay.kind === 'cash' ? d.pay.cents : 0 });
                        else if (r.rejected.length) t.videoFail++;
                    }
                }
                const now = st().clock.now;
                const stop = diffMinutes(now, end) > 0 ? nextStop(st(), end, { videos: want('videos'), deals: want('deals') }) : now;
                if (want('pay')) for (const p of payPlan(st(), stop)) {
                    if (p.short) { t.short.push(p.d.name); continue; }
                    const r = await commit(p.ops);
                    if (!r.rejected.length) t.paid.push({ name: p.d.name, owe: p.owe });
                }
                if (diffMinutes(now, end) <= 0) break;
                await commit([{ op: 'clock.advance', minutes: Math.max(1, diffMinutes(now, stop)), auto: 'skip', why: 'Skip ahead', ...(want('videos') ? { holdBank: true } : {}) }]);
            }
            // v0.99.82: any banked ones still to make (a short skip), then what the bank did meanwhile.
            while (bankN && (t.banked ??= []).length < bankN) {
                const idea = ideas[bankPlan.outlet]?.pop() ?? plainIdea(st().clock.now, ++made);
                const r = await commit(bankOps(st(), bankPlan, idea));
                if (r.rejected.length) { t.videoFail++; break; }
                t.banked.push(idea.title);
            }
            if (bankPlan) Object.assign(t, { bankPosted: bank0.filter(id => st().projects[id]?.release).length, bankLeft: bankOf(st(), bankPlan.outlet).length, bankOutlet: st().outlets[bankPlan.outlet].name, bankCast: bankPlan.cast.map(c => st().characters[c]?.name.split(' ')[0]).join(' and ') });
            if (adsBefore) await commit([{ op: 'ads.set', outlet: mk.outlet, on: adsBefore.on, account: adsBefore.account }]);
            if (promote || t.ads.length) t.followersTo = socialFollowers(st());
            // v0.99.57: about ten comments a week of skip (at least ten, at most forty), and the private
            // messages waiting, ten at a time: one model call per ten.
            if (want('reply')) {
                const rounds = Math.min(4, Math.max(1, Math.round(minutes / (7 * 1440))));
                for (let k = 0; k < rounds; k++) {
                    const r = await autoReply({ n: 10 }).catch(() => ({ done: 0 }));
                    t.replied += r.done ?? 0;
                    if (!r.done) break;
                }
                for (let k = 0; k < 4; k++) {
                    const r = await autoReply({ n: 10, what: 'messages' }).catch(() => ({ done: 0 }));
                    t.messaged += r.done ?? 0;
                    if (!r.done) break;
                }
            }
            persist(s);
            saveReplay(s);
            const now = store.current()?.state;
            const extra = [t.left ? `${t.left} request${t.left === 1 ? '' : 's'} from fans who wrote something creepy left for you` : '', t.short.length ? `not enough money to pay ${t.short.join(', ')}` : '', t.videoFail ? `${t.videoFail} scheduled video${t.videoFail === 1 ? '' : 's'} could not be posted (the channel refused it)` : ''].filter(Boolean);
            return { ok: true, line: skipLine(t), note: `Skipped to the new time.${extra.length ? ` ${extra.join('; ')}.` : ''} The summary is in your message box: send it with whatever happens next.`, overview: storyOverview(now, s.messages) };
        }
        if (action.kind === 'fanAuto') {
            const n = [3, 5, 10].includes(Number(action.n)) ? Number(action.n) : 5;
            // v0.99.88: fan messages too (what: 'messages').
            const what = action.what === 'messages' ? 'messages' : 'comments';
            const r = await autoReply({ n, what }).catch(e => ({ done: 0, reason: `Auto-reply failed: ${e.message}` }));
            if (!r.done) return { error: r.reason ?? 'No replies written.' };
            persist(s);
            saveReplay(s);
            const now = store.current()?.state;
            return { ok: true, note: `${r.by?.join(' and ') ?? 'You'} answered ${r.done} ${what === 'messages' ? 'message' : 'comment'}${r.done === 1 ? '' : 's'}${r.rejected ? ` (${r.rejected} could not be saved)` : ''}.`, overview: storyOverview(now, s.messages) };
        }
        const make = [PHONE, FANS, STUDIO].find(map => Object.hasOwn(map, action.kind))?.[action.kind] ?? null;
        if (!make) return { error: 'The phone cannot do that.' };
        const r = make(state, action);
        if (r.error) return { error: r.error };
        // Something to show (a draft, a score with other picks), or a line for the message only:
        // nothing changes yet. A director action's ops wait for that line to be sent (src/actions.js).
        if (r.data) return { ok: true, data: r.data };
        if (!r.ops?.length) return { ok: true, line: r.line ?? null, dealt: !!r.dealt };
        const { applied, rejected } = await store.commitOps(r.ops, 'user');
        persist(s);
        saveReplay(s);
        const now = store.current()?.state;
        if (rejected.length) return { error: rejected.map(x => x.reason).join(' '), overview: storyOverview(now, s.messages) };
        return { ok: applied > 0, line: r.line ?? null, overview: storyOverview(now, s.messages) };
    });
}

// ---------- review: what the tracker could not apply, repairs, slips, lost hand fixes ----------
/** What waits for the player's judgement in this story (the SillyTavern panel's Review tab). */
export function reviewView(db, user, chatId) {
    return exclusive(async () => {
        const chat = getChat(db, user.id, chatId);
        if (!chat) throw Object.assign(new Error('No such chat'), { code: 404 });
        const s = open(db, user, chat);
        const m = store.meta();
        if (!store.isActive() || !m) return { engine: false, items: [], repairs: [], slips: [], lost: [] };
        const state = store.current()?.state;
        const idxOf = key => s.messages.findIndex(x => x && messageKey(x) === key);
        const repairs = s.messages.map((x, i) => ({ i, key: x ? messageKey(x) : null }))
            .filter(x => x.key && m.turns?.[x.key]?.repairs?.length).slice(-5).reverse()
            .map(x => ({ idx: x.i, key: x.key, canUndo: !!m.turns[x.key].orig, changes: m.turns[x.key].repairs.map(d => ({ find: d.find, fix: d.fix ?? '' })) }));
        return {
            engine: true, title: chat.title,
            items: (m.review ?? []).map((r, i) => ({ i, idx: idxOf(r.key), reason: r.reason, op: r.op })),
            repairs,
            slips: (state?.slips ?? []).slice(-10).reverse().map(x => ({ at: x.at, said: x.said, truth: x.truth })),
            lost: store.lostFixes().map((e, i) => ({ i, idx: e.idx ?? null, ops: e.ops })),
            last: s.messages.length - 1,
        };
    });
}

/** Apply or dismiss a review entry, undo a repair, restore or drop lost fixes, or apply the player's own fix. */
export function reviewAction(db, user, chatId, { action, i, op, key } = {}) {
    return exclusive(async () => {
        const chat = getChat(db, user.id, chatId);
        if (!chat) throw Object.assign(new Error('No such chat'), { code: 404 });
        const s = open(db, user, chat);
        const m = store.meta();
        if (!store.isActive() || !m) return { error: 'This story has no world to change.' };
        const ops = v => (Array.isArray(v) ? v : [v]).filter(o => o && typeof o === 'object' && typeof o.op === 'string');
        let out = { ok: true };
        if (action === 'apply') {
            const item = m.review?.[i];
            if (!item) return { error: 'That entry is gone. Reload the page.' };
            const list = ops(op ?? item.op);
            if (!list.length) return { error: 'That is not a change the engine knows ("op" missing).' };
            const idx = s.messages.findIndex(x => x && messageKey(x) === item.key);
            const r = await store.commitOps(list, 'user', idx >= 0 ? idx : store.lastIndex());
            if (r.rejected.length) return { error: r.rejected.map(x => x.reason).join(' ') };
            m.review.splice(i, 1);
        } else if (action === 'dismiss') {
            if (!m.review?.[i]) return { error: 'That entry is gone. Reload the page.' };
            m.review.splice(i, 1);
        } else if (action === 'clear') m.review = [];
        else if (action === 'ops') {
            // The player's own fix, on the latest message (it stays if that reply is regenerated).
            const list = ops(op);
            if (!list.length) return { error: 'Give one change, or a list of them, each with "op".' };
            const r = await store.commitOps(list, 'user');
            if (r.rejected.length) out = { ok: r.applied > 0, error: `${r.applied} applied; not applied: ${r.rejected.map(x => x.reason).join(' ')}` };
            else out = { ok: true, applied: r.applied };
        } else if (action === 'undo-repair') {
            const idx = s.messages.findIndex(x => x && messageKey(x) === key);
            const turn = m.turns?.[key];
            if (idx < 0 || !turn?.orig) return { error: 'That reply has changed since. Reload the page.' };
            const orig = turn.orig;
            for (const o of turn.ops ?? []) if (o.op === 'slip.add') delete o.fixed;
            delete turn.orig; delete turn.repairs;
            await store.replaceMessageText(idx, orig);
        } else if (action === 'restore-lost') {
            const r = await store.restoreLost(Number(i));
            if (r.rejected.length) out = { ok: r.applied > 0, error: `${r.applied} restored; not restored: ${r.rejected[0].reason}` };
        } else if (action === 'dismiss-lost') await store.dismissLost(Number(i));
        else return { error: 'Unknown action' };
        persist(s);
        saveReplay(s);
        return { ...out, overview: storyOverview(store.current()?.state, s.messages) };
    });
}

// ---------- pictures ----------
/** The user's Image Generation settings and workflow, and the request for `cmd`. */
function pictureJob(db, userId, cmd) {
    let sd = {};
    try { sd = JSON.parse(readUserFile(db, userId, IMAGE_SETTINGS) ?? '{}'); } catch { sd = {}; }
    if (sd.source && sd.source !== 'comfy') throw new Error('Pictures in the app need Image Generation set to ComfyUI in SillyTavern (then bring the setup over again).');
    const text = sd.comfy_workflow ? readUserFile(db, userId, `${WORKFLOW_PREFIX}${sd.comfy_workflow}`) : null;
    if (!text) throw new Error(sd.comfy_workflow ? `The ComfyUI workflow "${sd.comfy_workflow}" is not in the app. Bring your SillyTavern setup over again.` : 'No Image Generation settings yet. Bring your SillyTavern setup over first.');
    const req = pictureRequest(cmd, sd);
    // The app may reach ComfyUI by another address than SillyTavern does (COMFY_URL).
    return { req, url: process.env.COMFY_URL || sd.comfy_url, workflow: fillWorkflow(text, req, sd) };
}

/** A generated picture as a chat message, in SillyTavern's shape (so the engine and an export know it). */
function pictureMessage(s, url, title) {
    return { name: s.card?.name ?? s.characterName ?? 'Picture', is_user: false, is_system: false, send_date: nowIso(), mes: '', extra: { media: [{ url, type: 'image', title, source: 'generated' }], media_display: 'gallery', media_index: 0 } };
}

/**
 * "Picture this scene": the director's prompt for the scene as it stands (a view from VIEWS), made
 * by ComfyUI and put in the chat. The picture is made outside the story's queue, so turns go on
 * while ComfyUI works. Returns the new message.
 */
export async function pictureScene(db, user, chatId, { view = 'scene' } = {}, signal = null) {
    const job = await exclusive(async () => {
        const chat = getChat(db, user.id, chatId);
        if (!chat) throw Object.assign(new Error('No such chat'), { code: 404 });
        open(db, user, chat);
        const state = store.isActive() ? store.current()?.state : null;
        if (!state) throw new Error('Continuum Next is not on in this chat: there is no scene to picture.');
        const d = directScene(state, { view: Object.hasOwn(VIEWS, view) ? view : 'scene' });
        return { ...pictureJob(db, user.id, imagineCommand({ prompt: d.prompt, negative: d.negative, width: d.width, height: d.height })), warnings: d.warnings ?? [] };
    });
    const picture = await comfyRun(job.url, job.workflow, { signal });
    return exclusive(async () => {
        const chat = getChat(db, user.id, chatId);
        if (!chat) throw Object.assign(new Error('No such chat'), { code: 404 });
        const s = open(db, user, chat);
        const url = saveImage(db, user.id, chatId, picture, job.req.raw);
        const m = pictureMessage(s, url, job.req.raw);
        s.messages.push(m);
        persist(s);
        return { message: viewOf(m, s.messages.length - 1), warnings: job.warnings };
    });
}

const continuedCount = (db, userId, title) => {
    const base = String(title).replace(/ \(continued( \d+)?\)$/, '');
    const n = db.prepare('SELECT COUNT(*) AS n FROM chats WHERE user_id = ? AND title LIKE ?').get(userId, `${base} (continued%`).n;
    return n ? ` ${n + 1}` : '';
};

/**
 * "Continue in a new chat": the older story is summarized, a new chat with the same character starts
 * from the world as it stands, and the handoff carries the last stretch. Returns the new chat's id.
 */
export function continueChat(db, user, chatId, emit = () => {}) {
    return exclusive(async () => {
        const chat = getChat(db, user.id, chatId);
        if (!chat) throw Object.assign(new Error('No such chat'), { code: 404 });
        const s = open(db, user, chat, emit);
        if (!store.isActive()) throw new Error('Continuum Next is not on in this chat: there is no world to carry over.');
        await continueInNewChat({ onStep: text => emit('step', { text }) });
        saveReplay(s);
        const next = session;
        persist(next);
        return { id: next.chatId, title: getChat(db, user.id, next.chatId).title };
    });
}

/** For the prompt check: the messages a reply to the chat's first `upto` messages would send. */
export function dryRun(db, user, chatId, upto = null) {
    return exclusive(async () => {
        const chat = getChat(db, user.id, chatId);
        const s = open(db, user, chat);
        return preparePrompt(s, upto ?? s.messages.length);
    });
}

/** The open chat's engine settings (tests). */
export function sessionSettings() { return session?.ext.continuumNext ?? null; }

/** Close the open chat (tests, shutdown). */
/** Delete a chat, in turn with anything running, and forget it if it is the open one (no save after). */
export function removeChat(db, user, chatId) {
    return exclusive(async () => {
        if (session && session.chatId === Number(chatId) && session.user.id === user.id) { session = null; store.invalidate(); }
        return deleteChat(db, user.id, chatId);
    });
}

export function closeSession() {
    if (session) persist(session);
    session = null;
}
