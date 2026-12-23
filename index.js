// Continuum Next — entry point. Wires SillyTavern events to the state engine.
// Runs entirely in the browser. Coexists with the original Continuum: every key,
// element id and storage name here is distinct, and nothing runs in a chat
// until it is turned on for that chat.

import * as store from './src/store.js';
import { applyInjection, setContextSize } from './src/inject.js';
import { library } from './src/library.js';
import { onTrackerChange, recordActions, scheduleTrack, track } from './src/tracker.js';
import { clearPending } from './src/ui/shootbar.js';
import { messageKey } from './src/state/history.js';
import { refresh, toast, toggle } from './src/ui/panel.js';
import { scheduleHealthWarning } from './src/ui/health-tab.js';
import { renderActionBar, setGenerating } from './src/ui/actionbar.js';
import { refreshDesk } from './src/ui/fandesk.js';
import { refreshDash, toggleDash } from './src/ui/dashboard.js';
import { notifyFans } from './src/ui/notify.js';
import { mountSettings } from './src/ui/settings.js';
import { checkHandoff } from './src/continue.js';
import { loadWorld, schedulePublish } from './src/worldsync.js';
import { loadNews } from './src/newswriter.js';
import { playerSkip } from './src/timeskip.js';

const TAG = '[Continuum Next]';
let keysByIndex = [];

function snapshotKeys() {
    keysByIndex = (store.ctx().chat || []).map(messageKey);
}

function redrawNow() {
    pending = null;
    snapshotKeys();
    refresh();
    renderActionBar();
    refreshDesk();
    refreshDash();
    try { if (store.isActive()) notifyFans(store.chatId(), store.current()?.state); } catch (e) { console.warn(TAG, 'notify', e); }
}

// Several events arrive together around each message; one redraw after them is enough,
// and it must not hold up SillyTavern while it sends the message.
let pending = null;
function redraw() {
    snapshotKeys();
    if (!pending) pending = setTimeout(redrawNow, 60);
}

// Called by SillyTavern before every generation (manifest: generate_interceptor).
// `chat` is the message list the model will see; during a swipe it excludes the
// message being replaced, so the state matches what the new reply follows.
globalThis.continuumNextInterceptor = async function (chat, contextSize, _abort, type) {
    try {
        setContextSize(contextSize);
        // The chat being generated for (a swipe excludes the reply it replaces).
        if (store.isActive()) await checkHandoff(chat);
        // Other stories set in the same world may have changed it (a quick check, at most every 30 s).
        if (store.isActive()) await loadWorld().catch(() => {});
        if (store.isActive()) await loadNews().catch(() => {});
        if (store.isActive()) await autoSkip(chat).catch(e => console.warn(TAG, 'time skip', e));
        applyInjection(store.isActive() ? chat : null);
    } catch (e) {
        console.error(TAG, 'injection failed', e);
        store.ctx().setExtensionPrompt?.('continuum-next', '', 1, 1, false, 0);
        store.ctx().setExtensionPrompt?.('continuum-next-style', '', 1, 0, false, 0);
    }
};

/**
 * v0.93: time the player's newest message skips ("the movie is over", "two hours later") is put on
 * the clock before the reply is written, recorded on that message, so what happened meanwhile
 * (fans, texts, routines) exists when a character looks. Once per message: a regenerate or a swipe
 * finds it there, and a skip removed by hand is not put back.
 */
async function autoSkip(chat) {
    if (store.settings().autoSkip === false) return;
    const last = [...chat].reverse().find(x => !x.is_system);
    if (!last?.is_user) return;
    const live = store.ctx().chat || [];
    let idx = live.lastIndexOf(last);
    if (idx < 0) { const k = messageKey(last); idx = live.map(messageKey).lastIndexOf(k); }
    if (idx < 0) return;
    const m = store.meta();
    const key = messageKey(live[idx]);
    const t = m?.turns?.[key];
    if (!m || t?.skipChecked || (t?.ops ?? []).some(o => o.op === 'clock.advance' || o.op === 'clock.set')) return;
    const sk = playerSkip(live[idx].mes);
    if (sk) {
        // Half an hour or more away from it sets a fan conversation on the table down.
        const focus = Object.values(store.current()?.state?.outlets ?? {}).some(o => o.fans?.focus?.length);
        const r = await store.commitOps([{ op: 'clock.advance', minutes: sk.minutes, auto: 'skip', why: sk.why }, ...(focus && sk.minutes >= 30 ? [{ op: 'fans.focus', clear: true }] : [])], 'user', idx);
        if (r.applied) toast('info', `Clock moved ${sk.minutes >= 60 ? `${Math.round(sk.minutes / 6) / 10} h` : `${sk.minutes} min`} for your message (${sk.why}). If that's wrong, set the time in the panel.`);
    }
    const turn = (m.turns[key] ??= { ops: [], at: Date.now(), idx });
    turn.skipChecked = true;
    await store.save();
}

function bind() {
    const c = store.ctx();
    const ev = c.eventTypes;
    const on = (name, fn) => {
        if (!ev[name]) return console.warn(TAG, `event ${name} not available`);
        c.eventSource.on(ev[name], async (...args) => {
            try { await fn(...args); } catch (e) { console.error(TAG, name, e); }
        });
    };

    on('CHAT_CHANGED', () => {
        store.invalidate();
        applyInjection(); // clears our slot when this chat isn't tracked
        redraw();
        loadWorld({ force: true }).then(() => schedulePublish(3000)).catch(() => {});
        loadNews({ force: true }).catch(() => {});
    });
    on('MESSAGE_SENT', async id => {
        await recordActions(Number(id));
        clearPending();
        redraw();
    });
    on('MESSAGE_RECEIVED', (id, type) => {
        if (['quiet', 'impersonate'].includes(type)) return;
        scheduleTrack();
    });
    on('GENERATION_STARTED', (type, _o, dry) => { if (!dry && type !== 'quiet') setGenerating(true); });
    on('GENERATION_STOPPED', () => setGenerating(false));
    on('GENERATION_ENDED', () => { setGenerating(false); scheduleTrack(); });
    on('MESSAGE_SWIPED', () => { store.invalidate(); redraw(); schedulePublish(); });
    on('MESSAGE_DELETED', () => { store.invalidate(); redraw(); schedulePublish(); });
    on('MESSAGE_EDITED', async id => {
        const i = Number(id);
        const oldKey = keysByIndex[i];
        const m = store.meta();
        if (!m?.enabled) return;
        const wasTracked = !!(oldKey && m.turns[oldKey]?.tracked);
        if (store.migrateTurn(oldKey, i)) await store.save();
        store.invalidate();
        const msg = (store.ctx().chat || [])[i];
        if (wasTracked && msg && !msg.is_user && store.settings().autoTrack) await track(i, { force: true });
        redraw();
        schedulePublish();
    });
    // A tracked message may have changed the shared world.
    onTrackerChange(() => { redraw(); schedulePublish(2500); scheduleHealthWarning(toast); });
    window.addEventListener('cn:changed', () => { applyInjection(); redraw(); });
}

function mountMenu() {
    const menu = document.getElementById('extensionsMenu');
    if (!menu || document.getElementById('cn-wand')) return;
    const item = document.createElement('div');
    item.id = 'cn-wand';
    item.className = 'list-group-item flex-container flexGap5';
    item.innerHTML = '<div class="fa-solid fa-book-atlas extensionsMenuExtensionButton"></div><span>Continuum Next</span>';
    item.addEventListener('click', () => toggle());
    menu.appendChild(item);
    const dash = document.createElement('div');
    dash.id = 'cn-dash-wand';
    dash.className = 'list-group-item flex-container flexGap5';
    dash.innerHTML = '<div class="fa-solid fa-table-cells-large extensionsMenuExtensionButton"></div><span>Story dashboard</span>';
    dash.addEventListener('click', () => toggleDash());
    menu.appendChild(dash);
}

function registerCommand() {
    const c = store.ctx();
    try {
        if (c.SlashCommandParser?.addCommandObject && c.SlashCommand?.fromProps) {
            c.SlashCommandParser.addCommandObject(c.SlashCommand.fromProps({
                name: 'cn',
                callback: () => { toggle(); return ''; },
                helpString: 'Open or close the Continuum Next window.',
            }));
            c.SlashCommandParser.addCommandObject(c.SlashCommand.fromProps({
                name: 'cnd',
                callback: () => { toggleDash(); return ''; },
                helpString: 'Open or close the Continuum Next story dashboard.',
            }));
        }
    } catch (e) {
        console.warn(TAG, 'slash command not registered', e);
    }
}

async function init() {
    await library.load();
    // The shared library on the server: every browser and web address sees the same campaigns.
    library.sync().then(r => { if (r.pulled.length || r.pushed.length) redraw(); });
    store.settings();
    mountSettings();
    mountMenu();
    registerCommand();
    bind();
    applyInjection();
    redraw();
    console.log(TAG, 'loaded');
}

init().catch(e => console.error(TAG, 'failed to start', e));
