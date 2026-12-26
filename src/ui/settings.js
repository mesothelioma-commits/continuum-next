// Global settings drawer in the Extensions panel.

import { settings, saveSettings } from '../store.js';
import { applyInjection } from '../inject.js';
import { renderActionBar } from './actionbar.js';
import { toggle } from './panel.js';
import { PRESETS } from '../style.js';
import { MAIN, bucketText, fmtCost, priceFor, profiles, usageBuckets, usageTotal } from '../model.js';

const escH = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Tracking model, fallback, prices and running totals. Re-rendered when the drawer opens. */
function modelSection() {
    const s = settings();
    const list = profiles();
    const cur = s.trackerProfile || '';
    const missing = cur && !list.some(p => p.id === cur);
    const price = (id, label) => { const p = priceFor(id); return `<div class="cn-row cn-wrap"><span>${label}</span> $ in <input type="number" class="text_pole cn-price" data-price="${escH(id)}" data-side="inPerM" min="0" step="0.01" value="${p.inPerM || ''}" placeholder="0"> / out <input type="number" class="text_pole cn-price" data-price="${escH(id)}" data-side="outPerM" min="0" step="0.01" value="${p.outPerM || ''}" placeholder="0"> per million tokens</div>`; };
    const t = s.usageTotals ?? {};
    return `
        <h4>Tracking model</h4>
        <label>Model for tracking and story summaries <select class="text_pole" data-k="trackerProfile" data-str="1">
          <option value=""${cur ? '' : ' selected'}>Same as the story (current connection)</option>
          ${list.map(p => `<option value="${escH(p.id)}"${p.id === cur ? ' selected' : ''}>${escH(p.name)}${p.model ? ` · ${escH(p.model)}` : ''}</option>`).join('')}
          ${missing ? `<option value="${escH(cur)}" selected>(missing profile)</option>` : ''}</select></label>
        <small>Profiles come from SillyTavern's Connection Manager. A separate model does the bookkeeping without changing the model that writes the story.${list.length ? '' : ' <b>No usable profiles found:</b> save one in the Connection Manager (plug icon) first.'}</small>
        <label class="checkbox_label"><input type="checkbox" data-k="trackerFallback" ${s.trackerFallback ? 'checked' : ''}> If that model fails, use the story model instead</label>
        <h4>Prices (for the cost display)</h4>
        ${price(MAIN, 'Story model')}
        ${cur && !missing ? price(cur, 'Tracking model') : ''}
        <small>Leave at 0 for free or local models. Token counts come from the API when it reports them, otherwise from SillyTavern's tokenizer.</small>
        <h4>Background calls, all chats${t.since ? ` since ${new Date(t.since).toLocaleDateString()}` : ''}</h4>
        ${usageBuckets(t).map(b => `<div class="cn-small">${escH(b.label)}: ${bucketText(b)}</div>`).join('') || '<div class="cn-small">None yet.</div>'}
        <div class="cn-small"><b>Total ${fmtCost(usageTotal(t))}</b> <a href="#" data-s="reset-usage">reset</a></div>`;
}
function renderModel(el) {
    const box = el.querySelector('#cn-model');
    if (box) box.innerHTML = modelSection();
}

export function mountSettings() {
    const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (!host || document.getElementById('cn-settings')) return;
    const s = settings();
    const el = document.createElement('div');
    el.id = 'cn-settings';
    el.innerHTML = `
    <div class="inline-drawer">
      <div class="inline-drawer-toggle inline-drawer-header"><b>Continuum Next</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div>
      <div class="inline-drawer-content cn-settings">
        <button class="menu_button" data-s="open">Open Continuum Next</button>
        <label class="checkbox_label"><input type="checkbox" data-k="autoTrack" ${s.autoTrack ? 'checked' : ''}> Track each AI reply automatically (one extra call per reply)</label>
        <label class="checkbox_label"><input type="checkbox" data-k="toasts" ${s.toasts ? 'checked' : ''}> Show notifications</label>
        <label class="checkbox_label"><input type="checkbox" data-k="showActionBar" ${s.showActionBar ? 'checked' : ''}> Show campaign action buttons above the message box</label>
        <label class="checkbox_label"><input type="checkbox" data-k="autoBudget" ${s.autoBudget ? 'checked' : ''}> Size the state block from the model's context length</label>
        <label>…using this % of the context <input type="number" class="text_pole" data-k="budgetPct" min="3" max="40" value="${s.budgetPct}"></label>
        <label>State block size when not automatic (characters) <input type="number" class="text_pole" data-k="budget" min="500" max="60000" step="100" value="${s.budget}"></label>
        <label class="checkbox_label"><input type="checkbox" data-k="chapters" ${s.chapters ? 'checked' : ''}> Summarize older messages before they leave the context (one extra call per ${s.chapterSize} messages)</label>
        <label>Lore entries a reply, all lore packs together <input class="text_pole" type="number" min="1" max="20" step="1" data-k="loreTotal" value="${s.loreTotal ?? 6}" title="Reference entries sent when their terms come up. Each pack also sends at most its own few, so one pack cannot crowd out another. More uses more of the model's context."></label>
        <label>Lore characters a reply <input class="text_pole" type="number" min="1000" max="20000" step="500" data-k="loreChars" value="${s.loreChars ?? 5000}" title="About 4 characters a token"></label>
        <label>Picture prompts for photos and videos <select class="text_pole" data-k="promptStyle" data-str="1"><option value="tags" ${s.promptStyle !== 'sentences' ? 'selected' : ''}>Tags (SDXL models)</option><option value="sentences" ${s.promptStyle === 'sentences' ? 'selected' : ''}>Plain sentences (Flux and newer)</option></select></label>
        <label>Faces in pictures <select class="text_pole" data-k="faceMode" data-str="1"><option value="off" ${s.faceMode !== 'face' ? 'selected' : ''}>From the prompt only</option><option value="face" ${s.faceMode === 'face' ? 'selected' : ''}>Match faces (one person, from their uploaded portrait)</option></select></label>
        <label>Face strength <input class="text_pole" type="number" min="0.2" max="1" step="0.05" data-k="faceWeight" value="${s.faceWeight ?? 0.6}" title="How strongly the portrait's face is kept: higher looks more like them, lower follows the prompt's pose more"></label>
        <label class="checkbox_label"><input type="checkbox" data-k="americanHistory" ${s.americanHistory !== false ? 'checked' : ''}> When every character speaks American English, send earlier replies to the model with British words put the American way (bloke → guy, arse → ass; your saved chat is not changed)</label>
        <label class="checkbox_label"><input type="checkbox" data-k="dayHistory" ${s.dayHistory !== false ? 'checked' : ''}> Send earlier replies to the model with a wrong "today" weekday put right ("on a Friday morning" on a Thursday; your saved chat is not changed)</label>
        <label class="checkbox_label"><input type="checkbox" data-k="untic" ${s.untic !== false ? 'checked' : ''}> Send earlier replies to the model without a character's worn-out habits ("Right." opening every line, the same raised eyebrows), so it stops copying them (your saved chat is not changed)</label>
        <label class="checkbox_label"><input type="checkbox" data-k="continuityCheck" ${s.continuityCheck !== false ? 'checked' : ''}> Continuity check: the tracker notes when a reply contradicts the story (an event that never happened, a wrong time span, a fan's words), and the next reply is told what is true</label>
        <label class="checkbox_label"><input type="checkbox" data-k="continuityCall" ${s.continuityCall !== false ? 'checked' : ''}> Separate continuity check: one extra short call to the tracking model after each reply, asking only what the reply got wrong (more careful than the main tracking pass)</label>
        <label class="checkbox_label"><input type="checkbox" data-k="replyRepair" ${s.replyRepair !== false ? 'checked' : ''}> Reply repair: when the continuity check finds a slip, swap the wrong words in the reply for the true ones (undo in the Review tab)</label>
        <label class="checkbox_label"><input type="checkbox" data-k="playerAgency" ${s.playerAgency !== false ? 'checked' : ''}> Keep the player's character the player's: replies never add your character's moves, words or thoughts; a reply that does is fixed in place (with reply repair on; undo in the Review tab) and corrected next time</label>
        <label class="checkbox_label"><input type="checkbox" data-k="toneCheck" ${s.toneCheck !== false ? 'checked' : ''}> Tone check: remind the model who a character is when their replies go flat or lean on one habit (a giggle in every reply)</label>
        <label class="checkbox_label"><input type="checkbox" data-k="autoSkip" ${s.autoSkip !== false ? 'checked' : ''}> Time skips in your message ("two hours later", "the movie is over") move the clock before the reply</label>
        <label class="checkbox_label"><input type="checkbox" data-k="sceneInUserTurn" ${s.sceneInUserTurn ? 'checked' : ''}> During sex or a close look, add the scene notes to the end of your latest message (only in what the model gets; some models ignore system notes)</label>
        <label class="checkbox_label"><input type="checkbox" data-k="fanWriter" ${s.fanWriter ? 'checked' : ''}> Let the model write new fan comments and messages (one extra call per batch of new ones, after tracking)</label>
        <label class="checkbox_label"><input type="checkbox" data-k="newsWriter" ${s.newsWriter !== false ? 'checked' : ''}> Let the model write up the town's news (one extra call when there is new news; shared by every story in the world)</label>
        <label>Messages per summary <input type="number" class="text_pole" data-k="chapterSize" min="6" max="60" value="${s.chapterSize}"></label>
        <label>Insert state <select class="text_pole" data-k="position">
          <option value="1" ${s.position == 1 ? 'selected' : ''}>In chat, at depth</option>
          <option value="0" ${s.position == 0 ? 'selected' : ''}>After the story string</option>
          <option value="2" ${s.position == 2 ? 'selected' : ''}>Before the story string</option></select></label>
        <label>Depth (in-chat only) <input type="number" class="text_pole" data-k="depth" min="0" max="100" value="${s.depth}"></label>
        <label>Role <select class="text_pole" data-k="role">
          <option value="0" ${s.role == 0 ? 'selected' : ''}>System</option><option value="1" ${s.role == 1 ? 'selected' : ''}>User</option><option value="2" ${s.role == 2 ? 'selected' : ''}>Assistant</option></select></label>
        <label>Longest time jump automatic tracking may record (minutes) <input type="number" class="text_pole" data-k="maxAdvanceMinutes" min="1" max="527040" value="${s.maxAdvanceMinutes}"></label>
        <label>Tracking reply length (tokens) <input type="number" class="text_pole" data-k="responseLength" min="200" max="4000" step="50" value="${s.responseLength}"></label>
        <label>Reply-style guidance depth (0 = right after the last message) <input type="number" class="text_pole" data-k="styleDepth" min="0" max="20" value="${s.styleDepth}"></label>
        <label>Default reply style for new chats <select class="text_pole" data-k="defaultPreset" data-str="1">${Object.keys(PRESETS).map(p => `<option ${s.defaultPreset === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
        <div id="cn-model"></div>
        <small>Continuum Next is separate from the original Continuum. It does nothing in a chat until you turn it on for that chat.</small>
      </div>
    </div>`;
    host.appendChild(el);
    renderModel(el);
    el.querySelector('.inline-drawer-toggle')?.addEventListener('click', () => renderModel(el));
    el.addEventListener('change', e => {
        if (e.target.dataset.price) {
            const s = settings();
            s.prices ??= {};
            const p = (s.prices[e.target.dataset.price] ??= {});
            p[e.target.dataset.side] = Math.max(0, Number(e.target.value) || 0);
            saveSettings();
            return;
        }
        const k = e.target.dataset.k;
        if (!k) return;
        const v = e.target.type === 'checkbox' ? e.target.checked : e.target.dataset.str ? e.target.value : Number(e.target.value);
        if (typeof v === 'number' && !Number.isFinite(v)) return;
        settings()[k] = v;
        saveSettings();
        applyInjection();
        renderActionBar();
        if (k === 'trackerProfile') renderModel(el);
    });
    el.addEventListener('click', e => {
        if (e.target.closest('[data-s="open"]')) toggle(true);
        if (e.target.closest('[data-s="reset-usage"]')) {
            e.preventDefault();
            settings().usageTotals = { since: Date.now() };
            saveSettings();
            renderModel(el);
        }
    });
}
