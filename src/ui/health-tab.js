// The Health tab, and a quiet warning when a check turns red while you play.

import * as store from '../store.js';
import { busy, summarizingNow } from '../tracker.js';
import { buildInjection, buildStyle, cutoff, pressure } from '../inject.js';
import { library } from '../library.js';
import { worldStatus } from '../worldsync.js';
import { healthChecks, healthCounts } from '../health.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const MARK = { ok: '✓', watch: '!', act: '✕' };

export function gatherHealth() {
    if (!store.isActive()) return [];
    const d = store.current();
    if (!d) return [];
    const ws = worldStatus();
    return healthChecks({
        chat: store.ctx().chat || [],
        meta: store.meta(),
        state: d.state,
        rows: d.rows,
        settings: store.settings(),
        cutoff: cutoff(),
        contextTokens: pressure().contextTokens,
        injection: buildInjection(),
        styleCues: buildStyle().cues,
        world: ws?.error ? { error: ws.error } : null,
        library: library.sharedStatus?.() ?? null,
        deriveMs: store.deriveTime(),
    });
}

// The tab badge uses the last check (the tab itself and the warning both run it), so a redraw stays cheap.
let last = { chat: null, act: 0 };
export function healthBadge() {
    return last.chat === store.chatId() && last.act ? ` (${last.act})` : '';
}
function remember(checks) {
    last = { chat: store.chatId(), act: healthCounts(checks).act };
}

export function healthTab() {
    const checks = gatherHealth();
    remember(checks);
    const { act, watch } = healthCounts(checks);
    return `
      <h4>Long-chat health</h4>
      <div class="cn-small">${act ? `<b>${act} problem(s) need attention.</b> ` : ''}${watch ? `${watch} to keep an eye on. ` : ''}${!act && !watch ? 'Everything looks healthy. ' : ''}Checked against the chat as it is now; a warning pops up when something turns red.</div>
      ${checks.map(c => `
      <div class="cn-card cn-health-${c.level}">
        <div><b>${MARK[c.level]} ${esc(c.title)}</b></div>
        <div class="cn-small">${esc(c.detail)}</div>
        ${c.fix ? `<div class="cn-row">${fixButton(c.fix)}</div>` : ''}
      </div>`).join('')}
      <div class="cn-row"><button class="menu_button" data-cn="tab" data-tab="health">Check again</button></div>`;
}

function fixButton(f) {
    if (f.action === 'summarize') return `<button class="menu_button" data-cn="summarize" ${summarizingNow() ? 'disabled' : ''}>${summarizingNow() ? 'Summarizing…' : esc(f.label)}</button>`;
    if (f.action === 'retrack') return `<button class="menu_button" data-cn="retrack" data-i="${Number(f.index)}">${esc(f.label)}</button>`;
    if (f.action === 'review') return `<button class="menu_button" data-cn="tab" data-tab="review">${esc(f.label)}</button>`;
    if (f.action === 'limit-reset') return `<button class="menu_button" data-cn="health-limit">${esc(f.label)}</button>`;
    return `<span class="cn-small">Extensions → Continuum Next.</span>`;
}

/** Panel click for the one fix that lives here. */
export function healthClick(t) {
    if (t.dataset.cn !== 'health-limit') return false;
    store.settings().maxAdvanceMinutes = 24 * 60;
    store.saveSettings();
    store.invalidate();
    return true;
}

// ---- warn once per problem per chat, a little after the tracker settles ----
// v0.57.1: at most once a day per problem per chat, remembered across page reloads. Before, a count
// hovering at the line (facts cut, then not, then cut) warned again on every flip and every reload.
const WARN_KEY = 'cn-health-warned';
const WARN_EVERY = 24 * 3600e3;
function warnedLog() {
    try { return JSON.parse(localStorage.getItem(WARN_KEY) ?? '{}') ?? {}; } catch { return {}; }
}
function saveWarned(log) {
    // Keep it small: only the last 50 chats.
    const keys = Object.keys(log);
    for (const k of keys.slice(0, Math.max(0, keys.length - 50))) delete log[k];
    try { localStorage.setItem(WARN_KEY, JSON.stringify(log)); } catch { /* private mode: warn per session */ }
}
let timer = null;
export function scheduleHealthWarning(toast, delay = 5000) {
    clearTimeout(timer);
    timer = setTimeout(() => {
        if (busy() || summarizingNow()) return scheduleHealthWarning(toast, 4000);
        try {
            const id = store.chatId();
            if (!id || !store.isActive()) return;
            const checks = gatherHealth();
            remember(checks);
            const log = warnedLog();
            const seen = log[id] ?? {};
            const now = Date.now();
            const fresh = checks.filter(c => c.level === 'act' && !(now - (seen[c.id] ?? 0) < WARN_EVERY));
            if (!fresh.length) return;
            fresh.forEach(c => { seen[c.id] = now; });
            delete log[id]; log[id] = seen; // newest last
            saveWarned(log);
            toast('warning', `${fresh.map(c => c.title).join('; ')}. See the Health tab in Continuum Next.`, { timeOut: 12000 });
        } catch (e) { console.error('[Continuum Next] health', e); }
    }, delay);
}
