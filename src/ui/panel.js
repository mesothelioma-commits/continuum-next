// The Continuum Next window: view and hand-edit every part of the story state.
// Every edit becomes an op through store.commitOps, so hand edits obey the same
// validation as automatic tracking and survive replay.

import { gearParts } from '../state/gear.js';
import { offStory } from '../state/history.js';
import { formatLong, relative } from '../clock.js';
import { placePath } from '../state/model.js';
import * as store from '../store.js';
import { track, busy, maintainChapters, summarizingNow } from '../tracker.js';
import { pressure } from '../inject.js';
import { validChapters } from '../chapters.js';
import { library } from '../library.js';
import { loadWorld, publishWorld, worldStatus } from '../worldsync.js';
import { buildBase, checkCampaign, checkWorld, compareVersions, composeCampaign, unpackFile, withPacks } from '../campaign.js';
import { checkPack, resolveActs, seedPacks } from '../packs.js';
import { actsBlock, actsChange, actsFormOp, anatomyLine } from './acts-ui.js';
import { stanceChangeOp, stanceFormOp, stancesBlock } from './stances-ui.js';
import { castCampaign } from '../cast.js';
import { openCustomize } from './customize.js';
import { startCastChat } from './casthost.js';
import { test as ruleTest, usesWildcard } from '../rules.js';
import { buildInjection, buildStyle } from '../inject.js';
import { CHOICES, PRESETS, applyPreset } from '../style.js';
import { dealStatus } from '../state/ops.js';
import { statusesOf } from '../state/bonds.js';
import { STAGES, outletMoney } from '../state/production.js';
import { money } from '../render.js';
import { cyclePhase, marksOn, targetName } from '../state/body.js';
import { bandOf } from '../state/bed.js';
import { LIMITS, habitLines } from '../state/voice.js';
import { chatTics, formsOf } from '../tics.js';
import { arrivedTexts, habitCount, openStatus, partyName } from '../state/life.js';
import { CERTAINTY, SOURCES, staleViews } from '../state/knowledge.js';
import { strength } from '../state/bonds.js';
import { VIEWS, castFor, directScene, imagineCommand } from '../director.js';
import { continueInNewChat } from '../continue.js';
import { authorTab, authorClick, authorChange } from './author-tab.js';
import { healthBadge, healthClick, healthTab } from './health-tab.js';
import { packsChange, packsClick, packsTab } from './packs-tab.js';
import { MAIN, bucketText, fmtCost, fmtMs, fmtTok, lastText, priceFor, profileName } from '../model.js';
import { SHOTS, SHOW, cameraPlace, churnRate, frame, waveText } from '../state/media.js';
import { CALL_KINDS, REQUEST_KINDS, communityLine, focused, openRequests, requestText, showLine, unread } from '../state/fans.js';
import { appendLine, registerDealt } from '../actions.js';
import { adProduct, marketingReport } from '../state/marketing.js';
import { BODY_FIELDS, BODY_LABELS, CONTACT_KINDS, CONTACT_TEXT, DISTANCE, FACING, LEGS, POSES, coverage, exposure, lightAt, physicalLines } from '../state/physical.js';

const TABS = [
    ['scene', 'Scene'], ['people', 'People'], ['body', 'Body'], ['items', 'Items'], ['places', 'Places'],
    ['stats', 'Stats & money'], ['story', 'Story'], ['life', 'Life'], ['deals', 'Agreements'], ['biz', 'Business'], ['city', 'City'], ['picture', 'Picture'], ['style', 'Style'], ['packs', 'Packs'], ['review', 'Review'], ['health', 'Health'], ['prompt', 'Prompt'], ['setup', 'Setup'], ['author', 'Author'],
];

let root = null;
let tab = 'scene';
let itemFilter = '';
// Scene Director choices (kept while the panel is open).
const dir = { view: 'scene', focus: '', direction: '', prompt: '', negative: '', size: null, warnings: [], busy: false };

export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const attr = o => esc(JSON.stringify(o));

export function toast(kind, text, opts) {
    if (store.settings().toasts || kind === 'error') toastr[kind](text, 'Continuum Next', opts);
}

export function isOpen() {
    return !!root && !root.hidden;
}

export function toggle(force) {
    ensure();
    root.hidden = force === undefined ? !root.hidden : !force;
    if (!root.hidden) refresh();
}

function ensure() {
    if (root) return;
    root = document.createElement('div');
    root.id = 'cn-panel';
    root.className = 'cn-panel';
    root.hidden = true;
    document.body.appendChild(root);
    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
    root.addEventListener('input', e => {
        if (e.target.matches('[data-cn-filter]')) {
            itemFilter = e.target.value;
            const pos = e.target.selectionStart;
            refresh();
            const f = root.querySelector('[data-cn-filter]');
            f?.focus();
            f?.setSelectionRange(pos, pos);
        }
        if (e.target.matches('[data-cn-venue]')) {
            venueFilter = e.target.value;
            const pos = e.target.selectionStart;
            refresh();
            const f = root.querySelector('[data-cn-venue]');
            f?.focus();
            f?.setSelectionRange(pos, pos);
        }
    });
}

// ---------- rendering ----------

export function refresh() {
    if (!root || root.hidden) return;
    const m = store.meta();
    const active = store.isActive();
    const d = active ? store.current() : null;
    const s = d?.state;
    const reviewCount = (m?.review?.length || 0) + (d?.rows.reduce((a, r) => a + r.conflicts.length, 0) || 0) + (m ? store.lostFixes().length : 0);
    const head = `
      <div class="cn-head">
        <div class="cn-title">Continuum Next${s?.campaign ? ` · ${esc(s.campaign.title)}` : ''}</div>
        <div class="cn-clock">${s ? esc(formatLong(s.clock.now)) + (s.clock.paused ? ' · paused' : '') : ''}${busy() ? ' · <span class="cn-busy">tracking…</span>' : ''}</div>
        <button class="cn-x menu_button" data-cn="close" title="Close">✕</button>
      </div>
      <div class="cn-tabs">${TABS.map(([k, l]) => `<button class="cn-tab ${k === tab ? 'on' : ''}" data-cn="tab" data-tab="${k}">${l}${k === 'review' && reviewCount ? ` (${reviewCount})` : ''}${k === 'health' ? healthBadge() : ''}</button>`).join('')}</div>`;
    let body;
    if (tab === 'author') body = authorTab();
    else if (!store.chatId()) body = `<p class="cn-muted">Open a chat first.</p>`;
    else if (!active && tab !== 'setup') body = `<p>Continuum Next is off for this chat. Turn it on in <a href="#" data-cn="tab" data-tab="setup">Setup</a>.</p>`;
    else body = ({ scene, people, body: bodyTab, items, places, stats, story, life, deals, biz, city, picture, style, packs: packsTab, review, health: healthTab, prompt, setup })[tab](s, m, d);
    root.innerHTML = head + `<div class="cn-body">${body}</div>`;
}

function placeOptions(s, selected, { blank = '— none —' } = {}) {
    const rows = Object.values(s.places).map(p => [p.id, placePath(s, p.id).reverse().join(' › ')]).sort((a, b) => a[1].localeCompare(b[1]));
    return `<option value="">${esc(blank)}</option>` + rows.map(([id, label]) => `<option value="${esc(id)}" ${id === selected ? 'selected' : ''}>${esc(label)}</option>`).join('');
}

// The list of holders is the same for every item row: build it once per state.
const holderCache = new WeakMap();
function holderOptions(s, h) {
    const cur = h ? `${h.type}:${h.ref ?? ''}` : 'nowhere:';
    let opts = holderCache.get(s);
    if (!opts) {
        opts = [['nowhere:', '— nowhere / gone —']];
        for (const c of Object.values(s.characters)) {
            opts.push([`worn:${c.id}`, `worn by ${c.name}`]);
            opts.push([`carried:${c.id}`, `carried by ${c.name}`]);
        }
        for (const p of Object.values(s.places)) opts.push([`place:${p.id}`, `at ${placePath(s, p.id).reverse().join(' › ')}`]);
        opts = opts.map(([v, l]) => [v, `<option value="${esc(v)}">${esc(l)}</option>`]);
        holderCache.set(s, opts);
    }
    return opts.map(([v, html]) => v === cur ? html.replace('">', '" selected>') : html).join('');
}

function holderText(s, h) {
    if (!h || h.type === 'nowhere') return 'nowhere';
    if (h.type === 'place') return `at ${s.places[h.ref]?.name ?? '?'}`;
    return `${h.type} by ${s.characters[h.ref]?.name ?? '?'}`;
}

const field = (op, key, value, { area = false, placeholder = '' } = {}) => area
    ? `<textarea class="text_pole cn-in" data-op="${attr(op)}" data-field="${key}" placeholder="${esc(placeholder)}">${esc(value)}</textarea>`
    : `<input class="text_pole cn-in" data-op="${attr(op)}" data-field="${key}" value="${esc(value)}" placeholder="${esc(placeholder)}">`;

const btn = (label, op, title = '') => `<button class="menu_button cn-btn" data-cn="op" data-op="${attr(op)}" title="${esc(title)}">${label}</button>`;

function scene(s) {
    const loc = s.scene.location;
    const here = Object.values(s.characters).filter(c => loc && c.location === loc);
    const nowLocal = s.clock.now.slice(0, 16);
    return `
      <div class="cn-row"><b>Time</b> ${esc(formatLong(s.clock.now))}</div>
      <div class="cn-row cn-wrap">
        ${[5, 15, 30, 60].map(m => btn(`+${m < 60 ? m + ' min' : '1 h'}`, { op: 'clock.advance', minutes: m })).join('')}
        <input type="datetime-local" class="text_pole cn-in cn-w" data-cn-clock="1" value="${esc(nowLocal)}">
        <button class="menu_button cn-btn" data-cn="clock-set" title="Set the story clock to this date and time">Set time</button>
        <label class="checkbox_label"><input type="checkbox" data-op="${attr({ op: 'clock.pause' })}" data-field="paused" data-bool="1" ${s.clock.paused ? 'checked' : ''}> Pause clock for automatic tracking</label>
      </div>
      <div class="cn-row"><b>Weather</b> ${field({ op: 'weather.set' }, 'text', s.clock.weather, { placeholder: 'e.g. overcast, 58°F' })}</div>
      <div class="cn-row"><b>Location</b> <select class="text_pole cn-in" data-op="${attr({ op: 'scene.set' })}" data-field="location">${placeOptions(s, loc)}</select></div>
      <div class="cn-row"><b>Scene</b> ${field({ op: 'scene.set' }, 'summary', s.scene.summary, { placeholder: 'One line: what is happening' })}</div>
      <h4>Present</h4>
      ${here.length ? here.map(c => charCard(s, c, true)).join('') : '<p class="cn-muted">Nobody recorded at this location.</p>'}
      <h4>Notes always sent to the AI</h4>
      ${field({ op: 'notes.set' }, 'text', s.notes, { area: true, placeholder: 'Free-form continuity notes' })}`;
}

function imageGenStatus() {
    const c = store.ctx();
    if (c.extensionSettings?.disabledExtensions?.includes('stable-diffusion')) return 'SillyTavern\'s Image Generation extension is turned off. Turn it on under Extensions → Manage extensions.';
    if (!c.extensionSettings?.sd?.source) return 'Image Generation has no source set. Choose one (for example ComfyUI) under Extensions → Image Generation.';
    if (typeof c.executeSlashCommandsWithOptions !== 'function') return 'This SillyTavern version cannot run commands for extensions.';
    return '';
}

function picture(s) {
    if (dir.chat !== store.chatId()) Object.assign(dir, { chat: store.chatId(), focus: '', prompt: '', warnings: [] });
    const { people, player } = castFor(s, { view: 'wide' });
    const problem = imageGenStatus();
    const sd = store.ctx().extensionSettings?.sd ?? {};
    const opt = (v, cur, label) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(label)}</option>`;
    return `
      <p class="cn-small">Builds an image prompt from what is tracked right now (who is here, how they look, what they are wearing and doing, the room, the light), then renders it with SillyTavern's Image Generation${sd.source ? ` (${esc(sd.source)}${sd.comfy_workflow ? `, ${esc(sd.comfy_workflow)}` : ''})` : ''}. Nothing in the story changes.</p>
      ${problem ? `<p class="cn-warn">${esc(problem)}</p>` : ''}
      <div class="cn-row cn-wrap">
        <label>View <select class="text_pole cn-in" data-cn-dir="view">${Object.entries(VIEWS).map(([k, v]) => opt(k, dir.view, v.label)).join('')}</select></label>
        <label>Focus <select class="text_pole cn-in" data-cn-dir="focus">${opt('', dir.focus, 'automatic')}${people.map(id => opt(id, dir.focus, s.characters[id].name + (id === player ? ' (player)' : ''))).join('')}</select></label>
      </div>
      <label class="cn-small">Direction (optional: angle, expression, style) <input class="text_pole cn-in" data-cn-dir="direction" value="${esc(dir.direction)}" placeholder="e.g. from slightly above, soft window light, film photo"></label>
      <div class="cn-row cn-wrap"><button class="menu_button" data-cn="dir-build">${dir.prompt ? 'Rebuild prompt from the story' : 'Build prompt'}</button></div>
      ${dir.prompt ? `
        ${dir.warnings.length ? `<div class="cn-small cn-warn">${dir.warnings.map(esc).join('<br>')}</div>` : ''}
        <label class="cn-small">Prompt (edit freely before rendering)<textarea class="text_pole cn-in cn-tall" data-cn-dir="prompt">${esc(dir.prompt)}</textarea></label>
        <label class="cn-small">Also avoid <input class="text_pole cn-in" data-cn-dir="negative" value="${esc(dir.negative)}"></label>
        <div class="cn-small cn-muted">${dir.size ? `Size ${dir.size[0]}×${dir.size[1]}` : `Your Image Generation size (${esc(sd.width ?? '?')}×${esc(sd.height ?? '?')})`}. Your own prompt prefix and negative prompt are added by Image Generation.</div>
        <div class="cn-row cn-wrap">
          <button class="menu_button" data-cn="dir-render" ${problem || dir.busy ? 'disabled' : ''}>${dir.busy ? 'Rendering…' : 'Render into the chat'}</button>
          <button class="menu_button" data-cn="dir-copy">Copy prompt</button>
        </div>` : ''}`;
}

function voiceBlock(s, c) {
    const v = s.voices?.[c.id] ?? {}, op = { op: 'voice.set', who: c.id };
    const j = a => (a ?? []).join('; ');
    // v0.86: how full each list is, what a list had to drop, and the pet phrases found in this chat.
    const n = k => { const c = v[k]?.length ?? 0; return `<span class="cn-small${c >= LIMITS[k] ? ' cn-bad' : ''}">${c}/${LIMITS[k]}${c >= LIMITS[k] ? ' full' : ''}</span>`; };
    const cut = Object.values(v.cut ?? {});
    const tics = c.player ? [] : (chatTics(s, store.ctx().chat || [], x => !offStory(x)).find(t => t.id === c.id)?.tics ?? []);
    const full = (v.never?.length ?? 0) >= LIMITS.never;
    const warn = cut.length + tics.length;
    return `<details class="cn-card"><summary><b>Voice</b> <span class="cn-small">${warn ? `<span class="cn-bad">${tics.length ? `${tics.length} pet phrase${tics.length === 1 ? '' : 's'}` : ''}${tics.length && cut.length ? ' · ' : ''}${cut.length ? 'something was cut' : ''}</span> · ` : ''}${v.manner ? esc(v.manner.slice(0, 80)) + '…' : 'how they talk (sent with every reply)'}</span></summary>
      ${cut.length ? `<div class="cn-small cn-bad">${cut.map(x => `<div>⚠ ${esc(x)}</div>`).join('')}</div>` : ''}
      ${tics.length ? `<div class="cn-small"><b>Pet phrases in this chat</b> (said in many of their last ${tics[0].of} replies; the reply prompt already asks for other wording):
        ${tics.map(t => `<div class="cn-row cn-wrap">"${esc(t.phrase)}" <span class="cn-muted">${t.count} of ${t.of}</span> ${full ? '<span class="cn-muted">Never list full</span>' : btn('Ban', { op: 'voice.tic', who: c.id, phrase: t.phrase, forms: formsOf(t.phrase) }, 'Add it to the Never list: replies are checked for it')}${btn('Fine', { op: 'voice.tic', who: c.id, phrase: t.phrase, ban: false }, 'It is part of how they talk: stop flagging it')}</div>`).join('')}</div>` : ''}
      <div class="cn-grid">
        <label>Dialect ${field(op, 'dialect', v.dialect ?? '')}</label>
        <label>Manner ${field(op, 'manner', v.manner ?? '', { area: true })}</label>
        <label>Names they use ${field(op, 'names', v.names ?? '')}</label>
        <label>When upset ${field(op, 'upset', v.upset ?? '')}</label>
        <label>Sounds like (separate with ;) ${n('phrases')} ${field(op, 'phrases', j(v.phrases), { area: true })}</label>
        <label>Never (separate with ;  a "quoted phrase" is also checked in replies) ${n('never')} ${field(op, 'never', j(v.never), { area: true })}</label>
        <label>Example lines (separate with ;) ${n('examples')} ${field(op, 'examples', j(v.examples), { area: true })}</label>
        <label>Habits (one a line, "topic words: what they do"; sent only when a topic word comes up) ${n('habits')} ${field(op, 'habits', habitLines(v).join('\n'), { area: true })}</label>
      </div></details>`;
}

// v0.85: a sex profile (state/bed.js), shown when the In bed pack is on or a profile exists.
function bedBlock(s, c) {
    const p = s.bed?.profiles?.[c.id];
    if (!s.bed?.config?.on && !p) return '';
    const v = p ?? {}, op = { op: 'bed.profile', who: c.id };
    const j = a => (a ?? []).join('; ');
    const editor = `<div class="cn-grid">
        <label>Pace (quick, average or slow) ${field(op, 'speed', v.speed ?? '')}</label>
        <label>Comes from (acts; empty: anything can) ${field(op, 'comesFrom', j(v.comesFrom))}</label>
        <label>Works fast on them ${field(op, 'fast', j(v.fast))}</label>
        <label>Works slowly ${field(op, 'slow', j(v.slow))}</label>
        <label>Wants, in order (start with warm:, worked:, close: or edge:) ${field(op, 'moves', j(v.moves), { area: true })}</label>
        <label>Tells (same prefixes) ${field(op, 'tells', j(v.tells), { area: true })}</label>
        <label>Likes ${field(op, 'likes', j(v.likes), { area: true })}</label>
        <label>Never ${field(op, 'noes', j(v.noes), { area: true })}</label>
        <label>How they talk in bed ${field(op, 'talk', v.talk ?? '')}</label>
        <label>Minutes before going again ${field(op, 'recovery', v.recovery ?? '')}</label>
      </div>
      <label class="checkbox_label"><input type="checkbox" data-op="${attr(op)}" data-field="multiple" data-bool="1" ${v.multiple ? 'checked' : ''}> Can come again soon after</label>`;
    const hide = s.bed?.config?.discover && !c.player;
    const found = s.bed?.revealed?.[c.id] ?? [];
    const band = typeof s.meters[c.id]?.arousal === 'number' ? (bandOf(s.meters[c.id].arousal)?.label ?? 'not aroused') : null;
    return `<details class="cn-card"><summary><b>In bed</b> <span class="cn-small">${band ? esc(band) + ' · ' : ''}${hide ? `${found.length} found out` : p ? 'sex profile' : 'no sex profile yet'}</span></summary>
      ${hide ? `<div class="cn-small">${found.length ? `<ul>${found.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '<i>Nothing found out yet: it shows up as you play.</i>'}</div>
        <details><summary class="cn-small">Show and edit the whole profile (spoilers)</summary>${editor} ${btn('Mark all as found out', { op: 'bed.reveal', who: c.id })}</details>` : editor}
    </details>`;
}

function charCard(s, c, compact = false) {
    const op = { op: 'char.set', char: c.id };
    const worn = Object.values(s.items).filter(i => i.holder?.type === 'worn' && i.holder.ref === c.id);
    const carried = Object.values(s.items).filter(i => i.holder?.type === 'carried' && i.holder.ref === c.id);
    const meters = Object.values(s.meterDefs).filter(d => d.scope !== 'world');
    return `<div class="cn-card">
      <div class="cn-card-head"><b>${esc(c.name)}</b>${c.player ? ' <span class="cn-tag">player</span>' : ''}
        <select class="text_pole cn-in cn-w" data-op="${attr({ op: 'char.move', char: c.id })}" data-field="to">${placeOptions(s, c.location, { blank: '— unknown —' })}</select></div>
      <div class="cn-grid">
        <label>Posture ${field(op, 'posture', c.posture)}</label>
        <label>Doing ${field(op, 'activity', c.activity)}</label>
        <label>Mood ${field(op, 'mood', c.mood)}</label>
        <label>Looks ${field(op, 'appearance', c.appearance)}</label>
      </div>
      <div class="cn-small"><b>Wearing:</b> ${worn.map(i => esc(i.name)).join(', ') || '<i>nothing recorded</i>'}</div>
      ${carried.length ? `<div class="cn-small"><b>Carrying:</b> ${carried.map(i => esc(i.name)).join(', ')}</div>` : ''}
      ${meters.length ? `<div class="cn-grid">${meters.map(d => `<label>${esc(d.name)} <input type="number" step="any" class="text_pole cn-in" data-op="${attr({ op: 'meter.set', owner: c.id, meter: d.id })}" data-field="value" data-num="1" value="${esc(s.meters[c.id]?.[d.id] ?? d.rest ?? d.min)}"></label>`).join('')}</div>` : ''}
      ${compact ? '' : `
      <div class="cn-grid">
        <label>Description ${field(op, 'description', c.description, { area: true })}</label>
        <label>Private notes ${field(op, 'notes', c.notes, { area: true })}</label>
      </div>
      ${c.player ? '' : voiceBlock(s, c)}
      ${bedBlock(s, c)}
      <label class="cn-small">Picture look (for Scene Director images: age, sex, anything lasting not in their body facts) ${field(op, 'visual', c.visual ?? '')}</label>
      <div class="cn-row cn-wrap">
        <label class="checkbox_label"><input type="checkbox" data-op="${attr(op)}" data-field="player" data-bool="1" ${c.player ? 'checked' : ''}> Player character</label>
        ${btn('Remove', { op: 'char.remove', char: c.id }, 'Remove this character')}
      </div>`}
    </div>`;
}

function bondsBlock(s) {
    const chars = Object.values(s.characters);
    const charOpts = sel => chars.map(c => `<option value="${esc(c.id)}"${c.id === sel ? ' selected' : ''}>${esc(c.name)}</option>`).join('');
    const track = s.bondConfig?.track ?? [];
    const pairs = Object.values(s.bonds ?? {});
    const drives = Object.entries(s.drives ?? {}).flatMap(([who, all]) => Object.values(all).map(d => ({ who, ...d })));
    return `<h4>Milestones</h4>
      ${pairs.map(p => `<div class="cn-row cn-wrap"><b>${esc(s.characters[p.a]?.name)} & ${esc(s.characters[p.b]?.name)}</b>
        ${track.length ? `<select class="text_pole cn-in" data-op="${attr({ op: 'rel.status', between: [p.a, p.b] })}" data-field="status">${p.status ? '' : '<option value="">— status —</option>'}${track.map(t => `<option${t === p.status ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>` : `<span class="cn-small">${esc(p.status || 'no status')}</span>`}
        ${(() => { const kept = statusesOf(s, p).slice(0, -1); const gone = (p.dropped ?? []); return `${kept.map(k => `<span class="cn-tag">still ${esc(k)}</span> ${btn('✕', { op: 'rel.keep', between: [p.a, p.b], status: k, keep: false })}`).join(' ')}${gone.map(k => ` ${btn(`+ ${k}`, { op: 'rel.keep', between: [p.a, p.b], status: k, keep: true })}`).join('')}`; })()}
        ${p.since ? `<span class="cn-small">since ${esc(formatLong(p.since))}</span>` : ''}</div>
        <div class="cn-small">${p.firsts.map(f => `${esc(f.what)} <span class="cn-muted">(${f.before ? esc(f.when || 'before the story') : esc(formatLong(f.at))})</span> ${btn('✕', { op: 'milestone.remove', between: [p.a, p.b], what: f.what })}`).join(' · ') || 'No firsts recorded.'}</div>`).join('') || '<p class="cn-muted">No milestones yet.</p>'}
      <form class="cn-form" data-form="milestone.add"><select class="text_pole" name="a">${charOpts(chars[0]?.id)}</select><select class="text_pole" name="b">${charOpts(chars[1]?.id)}</select><input class="text_pole" name="what" placeholder="First… (e.g. first date)" required><button class="menu_button" type="submit">Add milestone</button></form>
      <h4>Drives</h4>
      ${drives.map(d => `<div class="cn-row cn-wrap"><b>${esc(s.characters[d.who]?.name ?? '?')}</b> ${esc(d.name)} <span class="cn-small">${Math.round(d.level)} · ${strength(d.level)}${d.grow ? ` · ${d.grow > 0 ? '+' : ''}${d.grow}/h` : ''}</span>
        ${btn('−20', { op: 'drive.shift', who: d.who, drive: d.id, delta: -20 }, 'Fed / eased')}${btn('+20', { op: 'drive.shift', who: d.who, drive: d.id, delta: 20 }, 'Stirred up')}${d.act ? ` <span class="cn-muted cn-small">${esc(d.act)}</span>` : ''}</div>`).join('') || '<p class="cn-muted">No drives.</p>'}
      <form class="cn-form" data-form="drive.set"><select class="text_pole" name="who">${charOpts()}</select><input class="text_pole" name="drive" placeholder="Drive (closeness, creativity…)" required><input class="text_pole" name="level" type="number" min="0" max="100" placeholder="level 0–100"><input class="text_pole" name="grow" type="number" step="0.5" min="-20" max="20" placeholder="per hour"><input class="text_pole" name="act" placeholder="what she might do"><button class="menu_button" type="submit">Add drive</button></form>`;
}

function beliefsBlock(s) {
    const chars = Object.values(s.characters);
    const list = Object.values(s.beliefs ?? {});
    const stale = chars.flatMap(c => staleViews(s, c.id, { limit: 6 }).map(v => v.text));
    return `<h4>Beliefs and blind spots</h4>
      ${list.map(b => `<div class="cn-row cn-wrap"><b>${esc(s.characters[b.who]?.name ?? '?')}</b> <span class="cn-small">${b.outdated ? 'still thinks (out of date)' : esc(b.certainty)}${b.source ? ` · ${esc(b.source)}` : ''}</span> ${esc(b.text)}${b.wrong ? ` <span class="cn-bad">wrong${b.truth ? `: ${esc(b.truth)}` : ''}</span>` : ''}
        ${b.wrong ? '' : btn('true', { op: 'belief.confirm', belief: b.id }, 'It is true; they now know it')}${btn(b.wrong ? 'not wrong' : 'wrong', { op: 'belief.set', belief: b.id, who: b.who, wrong: !b.wrong })}${btn('✕', { op: 'belief.drop', belief: b.id }, 'They no longer believe it')}</div>`).join('') || '<p class="cn-muted">No beliefs recorded.</p>'}
      ${stale.length ? `<div class="cn-small"><b>Missed while out of the room:</b><ul>${stale.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
      <form class="cn-form" data-form="belief.set"><select class="text_pole" name="who">${chars.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select>
        <select class="text_pole" name="certainty">${CERTAINTY.map(c => `<option${c === 'believes' ? ' selected' : ''}>${c}</option>`).join('')}</select>
        <input class="text_pole" name="text" placeholder="What they believe" required>
        <select class="text_pole" name="source"><option value="">source</option>${SOURCES.map(c => `<option>${c}</option>`).join('')}</select>
        <input class="text_pole" name="truth" placeholder="if wrong: the truth">
        <button class="menu_button" type="submit">Add belief</button></form>`;
}

function people(s) {
    return `
      ${Object.values(s.characters).map(c => charCard(s, c)).join('') || '<p class="cn-muted">No characters yet.</p>'}
      ${bondsBlock(s)}
      ${beliefsBlock(s)}
      <h4>Add a character</h4>
      <form class="cn-form" data-form="char.add">
        <input class="text_pole" name="name" placeholder="Name" required>
        <select class="text_pole" name="location">${placeOptions(s, s.scene.location, { blank: '— location —' })}</select>
        <label class="checkbox_label"><input type="checkbox" name="player"> Player</label>
        <button class="menu_button" type="submit">Add</button>
      </form>`;
}

function bodyTab(s) {
    const chars = Object.values(s.characters);
    const macros = s.macroDefs ?? [];
    const card = c => {
        const marks = marksOn(s, 'char', c.id);
        const cycles = Object.values(s.cycles ?? {}).filter(cy => cy.owner === c.id);
        const groups = s.traits?.[c.id] ?? {};
        return `<div class="cn-card">
          <div class="cn-card-head"><b>${esc(c.name)}</b>${c.player ? ' <span class="cn-small">(player: private traits and meters are not shown to the AI unless marked shared)</span>' : ''}</div>
          <div class="cn-small"><b>On body:</b> ${marks.map(m => `${esc(m.what)}${m.where ? ` (${esc(m.where)})` : ''} <a href="#" data-cn="op" data-op="${attr({ op: 'mark.clear', mark: m.id })}" title="Clean off">✕</a>`).join(' · ') || 'nothing'}</div>
          <form class="cn-form" data-form="mark.add" data-on="${esc(c.id)}"><input class="text_pole" name="what" placeholder="Add a mark (e.g. lipstick)" required><input class="text_pole" name="where" placeholder="where (neck…)"><button class="menu_button" type="submit">Add</button></form>
          ${positionForm(s, c)}
          ${anatomyLine(s, c)}
          ${coverageLine(s, c)}
          ${measurements(s, c)}
          ${cycles.map(cy => {
            const p = cyclePhase(s, cy);
            return `<div class="cn-row cn-wrap"><b>${esc(cy.name)}</b> <span class="cn-small">${p ? `day ${p.day} of ${cy.length}${p.phase?.name ? ` · ${esc(p.phase.name)}` : ''}` : 'day 1 not set (inactive)'}</span>
              ${btn('Day 1 is today', { op: 'cycle.start', cycle: cy.id })}
              <label class="cn-small">Day 1: <input type="date" class="text_pole cn-in" data-cn-cycle="${esc(cy.id)}" value="${esc(cy.day1 ? cy.day1.slice(0, 10) : '')}"></label></div>`;
          }).join('')}
          ${Object.entries(groups).map(([g, vals]) => `<details><summary class="cn-small"><b>${esc(g)}</b> (${Object.keys(vals).length})</summary>
            ${Object.entries(vals).map(([k, v]) => `<div class="cn-row cn-wrap"><span class="cn-small" style="min-width:12em">${esc(k)}</span>${field({ op: 'trait.set', who: c.id, group: g, name: k, shared: v.shared }, 'value', v.value)}
              ${c.player ? btn(v.shared ? 'shared' : 'private', { op: 'trait.set', who: c.id, group: g, name: k, value: v.value, shared: !v.shared }, 'Toggle whether the AI may see this') : ''}
              ${btn('✕', { op: 'trait.remove', who: c.id, group: g, name: k })}</div>`).join('')}</details>`).join('')}
          <form class="cn-form" data-form="trait.set" data-who="${esc(c.id)}"><input class="text_pole" name="group" placeholder="Group" value="Traits"><input class="text_pole" name="name" placeholder="Trait" required><input class="text_pole" name="value" placeholder="Value" required><button class="menu_button" type="submit">Add trait</button></form>
        </div>`;
    };
    const thingMarks = Object.values(s.marks ?? {}).filter(m => m.on.type !== 'char');
    return `
      ${presenceBlock(s)}
      ${macros.length ? `<h4>Happenings</h4><p class="cn-muted">Campaign shortcuts; the tracker uses the same ones.</p>
        <form class="cn-form" data-form="macro">
          <select class="text_pole" name="id">${macros.map(m => `<option value="${esc(m.id)}" title="${esc(m.describe)}">${esc(m.label || m.id)}</option>`).join('')}</select>
          <select class="text_pole" name="who">${chars.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select>
          <input class="text_pole" name="on" placeholder="on (if needed)"><input class="text_pole" name="where" placeholder="where (if needed)">
          <button class="menu_button" type="submit">Apply</button></form>` : ''}
      ${chars.map(card).join('') || '<p class="cn-muted">No characters yet.</p>'}
      <h4>Marks on things</h4>
      ${thingMarks.map(m => `<div class="cn-row"><b>${esc(targetName(s, m.on) ?? '?')}</b> ${esc(m.what)}${m.where ? ` (${esc(m.where)})` : ''} ${btn('Clean', { op: 'mark.clear', mark: m.id })}</div>`).join('') || '<p class="cn-muted">None.</p>'}`;
}

const opt = (list, cur, blank = '—') => `<option value="">${blank}</option>${list.map(v => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(v)}</option>`).join('')}`;

/** Light, contact and the physical notes for the scene, as the AI sees them. */
function presenceBlock(s) {
    const loc = s.scene.location;
    if (!loc) return '';
    const here = Object.values(s.characters).filter(c => c.location === loc);
    const light = lightAt(s, loc);
    const contacts = Object.values(s.contacts ?? {});
    const p = physicalLines(s);
    const who = (name, cur) => `<select class="text_pole" name="${name}">${here.map(c => `<option value="${esc(c.id)}"${c.id === cur ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`;
    return `<h4>Here and now</h4>
      <div class="cn-row cn-wrap"><b>Light in ${esc(s.places[loc]?.name ?? '?')}:</b> ${['lit', 'dim', 'dark'].map(l => l === light ? `<b>${l}</b>` : btn(l, { op: 'light.set', place: loc, light: l })).join(' ')}</div>
      <div class="cn-small"><b>Contact:</b> ${contacts.map(c => `${esc(s.characters[c.a]?.name.split(' ')[0])} ${esc(CONTACT_TEXT[c.kind] ?? c.kind)} ${esc(s.characters[c.b]?.name.split(' ')[0])} <span class="cn-muted">(until ${esc(c.until.slice(11, 16))})</span> <a href="#" data-cn="op" data-op="${attr({ op: 'contact.end', a: c.a, b: c.b, kind: c.kind })}" title="End">✕</a>`).join(' · ') || 'none'}</div>
      ${here.length >= 2 ? `<form class="cn-form" data-form="contact.set">${who('a', here[0].id)}<select class="text_pole" name="kind">${Object.keys(CONTACT_KINDS).map(k => `<option value="${k}">${esc(CONTACT_TEXT[k] ?? k)}</option>`).join('')}</select>${who('b', here[1].id)}<input class="text_pole" name="minutes" type="number" min="1" max="600" placeholder="minutes"><button class="menu_button" type="submit">Add contact</button></form>` : ''}
      ${actsBlock(s, store.chatPacks())}
      ${p.notes.length || p.just.length ? `<div class="cn-small"><b>What the AI is told about bodies right now:</b><ul>${[...p.just, ...p.notes].map(l => `<li>${esc(l)}</li>`).join('')}</ul></div>` : '<p class="cn-muted">No physical notes right now (they appear with standing, sitting together, contact…).</p>'}`;
}

function positionForm(s, c) {
    const p = c.position ?? {};
    const others = Object.values(s.characters).filter(o => o.id !== c.id && o.location && o.location === c.location);
    return `<form class="cn-form" data-form="pos.set" data-who="${esc(c.id)}"><span class="cn-small"><b>Position</b></span>
      <select class="text_pole" name="pose">${opt(POSES, p.pose, 'pose')}</select>
      <select class="text_pole" name="legs">${opt(LEGS, p.legs, 'legs')}</select>
      <select class="text_pole" name="facing">${opt(FACING, p.facing, 'facing')}</select>
      <select class="text_pole" name="to"><option value="">whom</option>${others.map(o => `<option value="${esc(o.id)}"${o.id === p.to ? ' selected' : ''}>${esc(o.name)}</option>`).join('')}</select>
      <select class="text_pole" name="distance">${opt(DISTANCE, p.distance, 'distance')}</select>
      <button class="menu_button" type="submit">Set</button></form>`;
}

function coverageLine(s, c) {
    const ex = exposure(s, c.id);
    if (!ex) return '<div class="cn-small"><b>Coverage:</b> <span class="cn-muted">no worn clothing recorded</span></div>';
    const by = st => Object.entries(ex).filter(([, v]) => v === st).map(([z]) => z).join(', ');
    const worn = Object.values(s.items).filter(i => i.holder?.type === 'worn' && i.holder.ref === c.id);
    return `<div class="cn-small"><b>Coverage:</b> ${by('bare') ? `uncovered: ${esc(by('bare'))}` : 'fully covered'}${by('sheer') ? ` · see-through over: ${esc(by('sheer'))}` : ''}${by('thin') ? ` · thin fabric over: ${esc(by('thin'))}` : ''}
      ${worn.map(i => { const cv = coverage(i); return ` · ${esc(i.name)} ${btn(cv.open ? 'close' : 'open', { op: 'wear.set', item: i.id, open: !cv.open }, 'Opened/closed changes what it covers')}${btn(cv.sheer ? 'not see-through' : 'see-through', { op: 'wear.set', item: i.id, sheer: !cv.sheer })}`; }).join('')}</div>`;
}

function measurements(s, c) {
    const b = s.bodies?.[c.id] ?? {};
    const shown = (k, v) => (BODY_FIELDS[k] === 'mass' ? [Math.round(v / 0.45359237), 'lb'] : [Math.round((v / 25.4) * 10) / 10, 'in']);
    const rows = Object.entries(b).filter(([k]) => BODY_FIELDS[k]).map(([k, v]) => {
        const [n, u] = shown(k, v);
        return `<div class="cn-row"><span class="cn-small" style="min-width:12em">${esc(BODY_LABELS[k] ?? k)}</span>${field({ op: 'body.set', who: c.id, field: k, unit: u }, 'value', n)}<span class="cn-small">${u}</span>${btn('✕', { op: 'body.set', who: c.id, field: k, value: null })}</div>`;
    }).join('');
    return `<details><summary class="cn-small"><b>Measurements</b> (${Object.keys(b).length})${c.player ? ' · used for physical notes; private ones reach the AI only through what a character sees or feels' : ''}</summary>
      ${rows}
      <form class="cn-form" data-form="body.set" data-who="${esc(c.id)}"><select class="text_pole" name="field">${Object.keys(BODY_FIELDS).map(k => `<option value="${k}">${esc(BODY_LABELS[k])}</option>`).join('')}</select><input class="text_pole" name="value" type="number" step="0.1" min="0" required><select class="text_pole" name="unit"><option>in</option><option>cm</option><option>mm</option><option>lb</option><option>kg</option></select><button class="menu_button" type="submit">Set</button></form></details>`;
}

function taskBlock(s) {
    const tasks = Object.values(s.taskDefs ?? {});
    if (!tasks.length) return '';
    const people = Object.values(s.characters).slice(0, 4);
    const recent = (s.taskLog ?? []).slice(-5).reverse().map(x => `<div class="cn-small">${esc(x.at.slice(0, 16).replace('T', ' '))} · ${esc(s.taskDefs?.[x.task]?.name ?? x.task)} · ${esc(x.who === 'shop' ? 'a shop' : s.characters[x.who]?.name ?? x.who)} · ${x.result === 'good' ? 'went right' : 'went wrong'}</div>`).join('');
    return `<details><summary><b>Skilled jobs</b> <span class="cn-small">(${tasks.length})</span></summary>
      <table class="cn-table"><thead><tr><th>Job</th><th>Skill</th><th>Difficulty</th><th>Done by</th></tr></thead><tbody>
      ${tasks.map(t => `<tr><td>${esc(t.name)}<div class="cn-small">${esc([`${t.hours} h`, t.tools && t.tools !== 'nothing' ? t.tools : ''].filter(Boolean).join(' · '))}</div></td><td>${esc(t.skill)}</td><td>${esc(t.difficulty)}</td>
        <td class="cn-nowrap">${people.map(c => btn(esc(c.name.split(' ')[0]), { op: 'task.do', task: t.id, who: c.id }, `${c.name} did it (the settled result applies)`)).join('')}</td></tr>`).join('')}
      </tbody></table>${recent}</details>`;
}

function gearBlock(s) {
    const geared = Object.values(s.items).filter(i => i.gear && s.gearDefs?.[i.gear.profile]);
    if (!geared.length) return taskBlock(s);
    const tone = { ok: '', soon: 'cn-small', due: 'cn-bad', failing: 'cn-bad', failed: 'cn-bad' };
    return `<h4>Vehicles and gear</h4>${geared.map(i => {
        const prof = s.gearDefs[i.gear.profile], op = { op: 'gear.set', item: i.id };
        const hand = s.characters[i.owner]?.name;
        return `<div class="cn-card"><div class="cn-card-head"><b>${esc(i.name)}</b> <span class="cn-small">${esc(prof.name)} · at ${esc(holderText(s, i.holder))}</span></div>
          <div class="cn-grid">${prof.stats.map(st => `<label>${esc(st.name)}${st.unit ? ` (${esc(st.unit)})` : ''} <input type="number" step="any" class="text_pole cn-in" data-op="${attr({ ...op, stat: st.id })}" data-field="value" data-num="1" value="${esc(Math.round((i.gear.stats[st.id] ?? 0) * 10) / 10)}"></label>`).join('')}</div>
          <table class="cn-table"><thead><tr><th>Part</th><th>Wear</th><th>State</th><th></th></tr></thead><tbody>
          ${gearParts(s, i).map(x => `<tr><td>${esc(x.def.name)}<div class="cn-small">every ${esc(x.def.life.toLocaleString('en-US'))} ${esc(x.def.by)}${x.p.done ? ` · last ${esc(x.p.done.at.slice(0, 10))} (${esc(x.p.done.by)})` : ''}</div></td>
            <td>${x.pct}%</td><td class="${tone[x.state]}">${esc(x.state === 'ok' ? 'fine' : x.state === 'soon' ? 'due soon' : x.state === 'due' ? (x.def.symptom || 'due') : x.state === 'failing' ? 'getting worse' : (x.def.failure || 'failed'))}</td>
            <td class="cn-nowrap">${btn('Shop', { op: 'gear.service', item: i.id, part: x.def.id, by: 'shop' }, `${x.def.fix?.work ?? 'Fixed'} at a shop (no payment recorded)`)}${hand ? btn('By hand', { op: 'gear.service', item: i.id, part: x.def.id, by: hand }, `${hand} did it`) : ''}${x.state !== 'failed' ? btn('Broke', { op: 'gear.set', item: i.id, part: x.def.id, failed: true }, 'It failed') : ''}</td></tr>`).join('')}
          </tbody></table>
          ${(i.gear.news ?? []).slice(-4).reverse().map(n => `<div class="cn-small">${esc(n.at.slice(0, 10))} · ${esc(n.text)}</div>`).join('')}
        </div>`;
    }).join('')}${taskBlock(s)}`;
}

function items(s) {
    const q = itemFilter.trim().toLowerCase();
    const all = Object.values(s.items);
    const list = all.filter(i => !q || `${i.name} ${i.kind} ${i.detail} ${holderText(s, i.holder)}`.toLowerCase().includes(q));
    const shown = list.slice(0, 150);
    return `
      ${gearBlock(s)}
      <div class="cn-row"><input class="text_pole" data-cn-filter placeholder="Filter ${all.length} items (name, kind, who/where)…" value="${esc(itemFilter)}"></div>
      <table class="cn-table"><thead><tr><th>Item</th><th>Where</th><th>Condition</th><th></th></tr></thead><tbody>
      ${shown.map(i => `<tr>
        <td><b>${esc(i.name)}</b>${i.qty !== 1 ? ` ×${esc(i.qty)}` : ''}<div class="cn-small">${esc([i.kind, i.detail].filter(Boolean).join(' · '))}</div></td>
        <td><select class="text_pole cn-in" data-cn-holder="${esc(i.id)}">${holderOptions(s, i.holder)}</select></td>
        <td>${field({ op: 'item.set', item: i.id }, 'condition', i.condition)}</td>
        <td>${btn('✕', { op: 'item.remove', item: i.id }, 'Remove item')}</td></tr>`).join('')}
      </tbody></table>
      ${list.length > shown.length ? `<p class="cn-muted">Showing ${shown.length} of ${list.length}. Filter to narrow.</p>` : ''}
      <h4>Add an item</h4>
      <form class="cn-form" data-form="item.add">
        <input class="text_pole" name="name" placeholder="Name" required>
        <input class="text_pole" name="kind" placeholder="Kind (garment, object…)">
        <select class="text_pole" name="holder">${holderOptions(s, { type: 'place', ref: s.scene.location })}</select>
        <button class="menu_button" type="submit">Add</button>
      </form>`;
}

function places(s) {
    const kids = id => Object.values(s.places).filter(p => (p.parent ?? null) === id).sort((a, b) => a.name.localeCompare(b.name));
    const who = id => Object.values(s.characters).filter(c => c.location === id).map(c => c.name);
    const tree = (id, depth = 0) => kids(id).map(p => `
      <div class="cn-place" style="margin-left:${depth * 14}px">
        <input class="text_pole cn-in cn-w" data-op="${attr({ op: 'place.set', place: p.id })}" data-field="name" value="${esc(p.name)}">
        ${p.kind ? `<span class="cn-tag">${esc(p.kind)}</span>` : ''}${p.auto ? '<span class="cn-tag" title="Created by automatic tracking">auto</span>' : ''}
        ${who(p.id).length ? `<span class="cn-small">· ${esc(who(p.id).join(', '))}</span>` : ''}
        ${btn('✕', { op: 'place.remove', place: p.id }, 'Remove place')}
      </div>${tree(p.id, depth + 1)}`).join('');
    return `${tree(null) || '<p class="cn-muted">No places yet.</p>'}
      <h4>Add a place</h4>
      <form class="cn-form" data-form="place.add">
        <input class="text_pole" name="name" placeholder="Name" required>
        <select class="text_pole" name="parent">${placeOptions(s, null, { blank: '— top level —' })}</select>
        <input class="text_pole" name="kind" placeholder="Kind (room, furniture…)">
        <button class="menu_button" type="submit">Add</button>
      </form>`;
}

function stats(s) {
    const worldMeters = Object.values(s.meterDefs).filter(d => d.scope === 'world');
    return `
      <h4>Meters</h4>
      ${Object.values(s.meterDefs).map(d => `<div class="cn-small"><b>${esc(d.name)}</b> [${esc(d.id)}] ${esc(d.min)}–${esc(d.max)}${d.decayPerHour ? ` · returns to ${esc(d.rest)} at ${esc(d.decayPerHour)}/h` : ''}${d.scope === 'world' ? ' · world' : ''}${d.bands.length ? ` · ${d.bands.map(b => `${b.atLeast}+: ${esc(b.text)}`).join('; ')}` : ''}</div>`).join('') || '<p class="cn-muted">No meters defined. Campaigns usually define these.</p>'}
      ${worldMeters.length ? `<div class="cn-grid">${worldMeters.map(d => `<label>${esc(d.name)} <input type="number" step="any" class="text_pole cn-in" data-op="${attr({ op: 'meter.set', owner: 'world', meter: d.id })}" data-field="value" data-num="1" value="${esc(s.meters.world?.[d.id] ?? d.rest)}"></label>`).join('')}</div>` : ''}
      <details><summary>Define a meter</summary>
      <form class="cn-form" data-form="meter.define">
        <input class="text_pole" name="name" placeholder="Name (e.g. Alcohol)" required>
        <input class="text_pole" name="min" type="number" placeholder="min (0)">
        <input class="text_pole" name="max" type="number" placeholder="max (100)">
        <input class="text_pole" name="decayPerHour" type="number" step="any" placeholder="decay per hour">
        <select class="text_pole" name="scope"><option value="character">per character</option><option value="world">world</option></select>
        <button class="menu_button" type="submit">Define</button>
      </form></details>
      <h4>Accounts</h4>
      ${Object.values(s.accounts).map(a => `<div class="cn-row"><b>${esc(a.name)}</b> ${esc(money(a.cents))}
        <input type="number" step="0.01" class="text_pole cn-in cn-w" data-op="${attr({ op: 'account.set', account: a.id })}" data-field="cents" data-dollars="1" value="${(a.cents / 100).toFixed(2)}"></div>`).join('') || '<p class="cn-muted">No accounts.</p>'}
      <form class="cn-form" data-form="money.tx">
        <select class="text_pole" name="account">${Object.values(s.accounts).map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select>
        <input class="text_pole" name="dollars" type="number" step="0.01" placeholder="+/- amount" required>
        <input class="text_pole" name="memo" placeholder="memo">
        <button class="menu_button" type="submit">Record</button>
      </form>
      <details><summary>Add an account</summary><form class="cn-form" data-form="account.add">
        <input class="text_pole" name="name" placeholder="Name" required><input class="text_pole" name="dollars" type="number" step="0.01" placeholder="balance">
        <button class="menu_button" type="submit">Add</button></form></details>
      <h4>Debts & bills</h4>
      ${Object.values(s.debts).map(d => `<div class="cn-row"><b>${esc(d.name)}</b> ${esc(money(d.cents))}${d.due ? ` · due ${esc(formatLong(d.due))} (${esc(relative(s.clock.now, d.due))})` : ''} ${btn('✕', { op: 'debt.remove', debt: d.id })}</div>`).join('') || '<p class="cn-muted">None.</p>'}
      <form class="cn-form" data-form="debt.set">
        <input class="text_pole" name="debt" placeholder="Name (e.g. Rent)" required>
        <input class="text_pole" name="dollars" type="number" step="0.01" placeholder="amount">
        <input class="text_pole" name="due" type="datetime-local">
        <button class="menu_button" type="submit">Save</button>
      </form>
      <h4>Recent transactions</h4>
      ${s.ledger.slice(-15).reverse().map(t => `<div class="cn-small">${esc(t.at.replace('T', ' ').slice(0, 16))} · ${esc(s.accounts[t.account]?.name ?? t.account)} · ${esc(money(t.cents))} ${esc(t.memo)}</div>`).join('') || '<p class="cn-muted">None.</p>'}`;
}

let venueFilter = '';
function life(s) {
    const chars = Object.values(s.characters);
    const acctOpts = `<option value="">no account</option>${Object.values(s.accounts).map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}`;
    const placeOpts = Object.values(s.places).filter(p => !p.hours).map(p => `<option value="${esc(p.id)}"${p.id === s.scene.location ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
    const q = venueFilter.trim().toLowerCase();
    const venues = Object.values(s.places).filter(p => p.hours && (!q || `${p.name} ${s.places[p.parent]?.name ?? ''} ${p.kind}`.toLowerCase().includes(q)));
    const texts = arrivedTexts(s).slice(-30).reverse();
    const pending = (s.texts ?? []).filter(x => x.at > s.clock.now);
    const orders = Object.values(s.orders ?? {}).filter(o => o.status !== 'cancelled').sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20);
    return `
      <h4>Texts</h4>
      ${texts.map(x => `<div class="cn-row cn-wrap"><span class="cn-small">${esc(x.at.slice(5, 16).replace('T', ' '))}</span> <b>${esc(partyName(s, x.from))}</b> → ${esc(partyName(s, x.to))}: ${esc(x.text)} ${x.read ? '' : `<span class="cn-bad">unread</span> ${btn('mark read', { op: 'text.read', who: x.to, from: x.from })}`}</div>`).join('') || '<p class="cn-muted">No texts yet.</p>'}
      ${pending.length ? `<p class="cn-small">Arriving later: ${pending.map(x => `${esc(partyName(s, x.from))} at ${esc(x.at.slice(5, 16).replace('T', ' '))}`).join(' · ')}</p>` : ''}
      <form class="cn-form" data-form="text.add"><input class="text_pole" name="from" placeholder="From" required list="cn-people"><input class="text_pole" name="to" placeholder="To" required list="cn-people"><input class="text_pole" name="text" placeholder="Message" required><input class="text_pole" name="at" type="datetime-local" title="Leave empty for now; a later time makes it arrive then"><button class="menu_button" type="submit">Add text</button></form>
      <datalist id="cn-people">${chars.map(c => `<option value="${esc(c.name)}">`).join('')}</datalist>

      <h4>Deliveries</h4>
      ${orders.map(o => `<div class="cn-row cn-wrap"><b>${esc(o.items.join(', '))}</b> <span class="cn-small">${esc(o.from)} · ${o.cents ? esc(money(o.cents)) + ' · ' : ''}${o.status === 'ordered' ? `arrives ${esc(formatLong(o.arrives))}` : esc(o.status)}${o.to ? ` · to ${esc(s.places[o.to]?.name ?? '')}` : ''}</span>
        ${o.status === 'arrived' ? btn('taken in', { op: 'order.set', order: o.id, status: 'received' }) : ''}${o.status === 'ordered' ? btn('cancel', { op: 'order.set', order: o.id, status: 'cancelled' }, 'Cancelling does not refund; add a money entry if it was refunded') : ''}</div>`).join('') || '<p class="cn-muted">Nothing ordered.</p>'}
      <form class="cn-form" data-form="order.add"><input class="text_pole" name="items" placeholder="Items (comma separated)" required><input class="text_pole" name="from" placeholder="From (shop)"><input class="text_pole" name="dollars" type="number" step="0.01" min="0" placeholder="$"><select class="text_pole" name="account">${acctOpts}</select><input class="text_pole" name="arrives" type="datetime-local" required><select class="text_pole" name="to">${placeOpts}</select><button class="menu_button" type="submit">Order</button></form>

      <h4>Habits</h4>
      ${Object.values(s.habits ?? {}).map(h => `<div class="cn-row cn-wrap"><b>${esc(s.characters[h.who]?.name ?? '?')}</b> ${esc(h.what)}${h.perWeek ? ` <span class="cn-small">${habitCount(s, h)} of ${h.perWeek} this week</span>` : ''}${h.when ? ` <span class="cn-small">(${esc(h.when)})</span>` : ''} ${btn('did it', { op: 'habit.done', habit: h.id })} ${btn('✕', { op: 'habit.set', id: h.id, who: h.who, what: h.what, remove: true })}</div>`).join('') || '<p class="cn-muted">No habits.</p>'}
      <form class="cn-form" data-form="habit.set"><select class="text_pole" name="who">${chars.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select><input class="text_pole" name="what" placeholder="Habit (gym, yoga…)" required><input class="text_pole" name="perWeek" type="number" min="0" max="21" placeholder="times/week"><input class="text_pole" name="when" placeholder="usually when (optional)"><button class="menu_button" type="submit">Add habit</button></form>

      <h4>Bills</h4>
      ${Object.values(s.bills ?? {}).map(b => `<div class="cn-row cn-wrap"><b>${esc(b.name)}</b> <span class="cn-small">${esc(money(b.cents))} every ${b.every === 'week' ? `week (${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][b.day]})` : `month on day ${b.day}`}${b.autopay ? ` · paid automatically from ${esc(s.accounts[b.account]?.name ?? '?')}` : ' · added to debts'}${b.next ? ` · next ${esc(formatLong(b.next))}` : ''}</span> ${btn('✕', { op: 'bill.set', bill: b.id, remove: true })}</div>`).join('') || '<p class="cn-muted">No recurring bills. Add only ones the story establishes.</p>'}
      <form class="cn-form" data-form="bill.set"><input class="text_pole" name="name" placeholder="Bill" required><input class="text_pole" name="dollars" type="number" step="0.01" min="0.01" placeholder="$" required><input class="text_pole" name="day" type="number" min="1" max="31" placeholder="day of month" required><select class="text_pole" name="account">${acctOpts}</select><label class="cn-small"><input type="checkbox" name="autopay"> automatic payment</label><button class="menu_button" type="submit">Add bill</button></form>

      <h4>Places with opening hours (${Object.values(s.places).filter(p => p.hours).length})</h4>
      <div class="cn-row"><input class="text_pole" data-cn-venue placeholder="Filter by name or district…" value="${esc(venueFilter)}"></div>
      ${venues.slice(0, 80).map(p => { const st = openStatus(s, p.id); return `<div class="cn-row cn-wrap"><b>${esc(p.name)}</b> <span class="cn-small">${esc(s.places[p.parent]?.name ?? '')}${p.kind ? ` · ${esc(p.kind)}` : ''} · ${esc(p.hours)}</span> <span class="${st?.open ? '' : 'cn-muted'}">${esc(st?.text ?? '')}</span></div>`; }).join('')}`;
}

function story(s) {
    const chars = Object.values(s.characters);
    const open = Object.values(s.threads).filter(t => t.status === 'open');
    const events = Object.values(s.schedule).sort((a, b) => a.at.localeCompare(b.at));
    return `
      <h4>Open threads & goals</h4>
      ${open.map(t => `<div class="cn-row"><b>${esc(t.title)}</b> <span class="cn-small">${esc(t.detail)}</span> ${btn('Done', { op: 'thread.set', thread: t.id, status: 'done' })}${btn('Drop', { op: 'thread.set', thread: t.id, status: 'dropped' })}</div>`).join('') || '<p class="cn-muted">None.</p>'}
      <form class="cn-form" data-form="thread.add"><input class="text_pole" name="title" placeholder="Thread / goal" required><input class="text_pole" name="detail" placeholder="detail"><button class="menu_button" type="submit">Add</button></form>
      <h4>Schedule</h4>
      ${events.map(e => `<div class="cn-row ${e.status === 'due' ? 'cn-due' : ''}"><b>${esc(e.title)}</b> ${esc(formatLong(e.at))} · <i>${esc(e.status)}</i> ${['pending', 'due'].includes(e.status) ? btn('Done', { op: 'event.set', event: e.id, status: 'done' }) + btn('Cancel', { op: 'event.set', event: e.id, status: 'cancelled' }) : ''}</div>`).join('') || '<p class="cn-muted">Nothing scheduled.</p>'}
      <form class="cn-form" data-form="event.add"><input class="text_pole" name="title" placeholder="Event" required><input class="text_pole" name="at" type="datetime-local" required><button class="menu_button" type="submit">Add</button></form>
      <h4>Facts</h4>
      ${Object.values(s.facts).map(f => `<div class="cn-row"><span>${esc(f.text)}</span> <span class="cn-tag">${f.knownBy.includes('all') ? 'everyone' : esc(f.knownBy.map(id => s.characters[id]?.name ?? id).join(', '))}</span> ${btn('✕', { op: 'fact.remove', fact: f.id })}</div>`).join('') || '<p class="cn-muted">None.</p>'}
      <form class="cn-form" data-form="fact.add"><input class="text_pole" name="text" placeholder="Fact" required>
        <select class="text_pole" name="knownBy" multiple size="2"><option value="all" selected>everyone</option>${chars.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select>
        <button class="menu_button" type="submit">Add</button></form>
      <h4>Relationships</h4>
      ${Object.values(s.relationships).map(r => `<div class="cn-row"><b>${esc(s.characters[r.from]?.name)} → ${esc(s.characters[r.to]?.name)}</b> ${Object.entries(r.values).map(([k, v]) => `${esc(k)} ${esc(v)}`).join(', ')}
        ${field({ op: 'rel.set', from: r.from, to: r.to }, 'summary', r.summary)}</div>`).join('') || '<p class="cn-muted">None.</p>'}
      ${chars.length > 1 ? `<form class="cn-form" data-form="rel.set">
        <select class="text_pole" name="from">${chars.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select> →
        <select class="text_pole" name="to">${chars.map((c, i) => `<option value="${esc(c.id)}" ${i === 1 ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
        <input class="text_pole" name="summary" placeholder="How they see each other"><button class="menu_button" type="submit">Save</button></form>` : ''}
      ${rulesBlock(s)}
      <h4>Memories</h4>
      ${[...s.memories].reverse().slice(0, 60).map(m => `<div class="cn-row"><span class="cn-small">${esc(m.at.slice(0, 16).replace('T', ' '))} · ${'★'.repeat(m.weight)}</span> ${esc(m.text)} ${btn('✕', { op: 'memory.remove', memory: m.id })}</div>`).join('') || '<p class="cn-muted">None.</p>'}
      <form class="cn-form" data-form="memory.add"><input class="text_pole" name="text" placeholder="Memory" required><select class="text_pole" name="weight">${[1, 2, 3, 4, 5].map(n => `<option ${n === 3 ? 'selected' : ''}>${n}</option>`).join('')}</select><button class="menu_button" type="submit">Add</button></form>`;
}

function rulesBlock(s) {
    const rules = s.ruleDefs || [];
    if (!rules.length) return '';
    const status = r => {
        if (r.enabled === false) return '<span class="cn-tag">off</span>';
        const who = usesWildcard(r.when) ? Object.values(s.characters).filter(c => ruleTest(s, r.when, c.id)).map(c => c.name) : (ruleTest(s, r.when) ? ['yes'] : []);
        return who.length ? `<span class="cn-tag cn-on">active${usesWildcard(r.when) ? `: ${esc(who.join(', '))}` : ''}</span>` : '<span class="cn-tag">inactive</span>';
    };
    const log = (s.ruleLog || []).slice(-10).reverse();
    return `<h4>Rules</h4>
      ${rules.map(r => `<div class="cn-row cn-wrap">
        <label class="checkbox_label"><input type="checkbox" data-op="${attr({ op: 'rule.set', rule: r.id })}" data-field="enabled" data-bool="1" ${r.enabled === false ? '' : 'checked'}> <b>${esc(r.title || r.id)}</b></label>
        ${status(r)} <span class="cn-small">${esc(r.note || (r.then || []).map(o => o.op).join(', '))}</span></div>`).join('')}
      ${log.length ? `<details><summary>Recently fired</summary>${log.map(l => `<div class="cn-small">${esc(l.at.replace('T', ' ').slice(0, 16))} · ${esc(l.rule)}${l.owner ? ` (${esc(s.characters[l.owner]?.name ?? l.owner)})` : ''}${l.errors.length ? ` · <b>errors:</b> ${esc(l.errors.join('; '))}` : ''}</div>`).join('')}</details>` : ''}`;
}

const STATUS_TEXT = { agreed: 'Agreed', pending: 'Waiting for answers', recheck: 'Needs a sober re-check', declined: 'Declined', withdrawn: 'Withdrawn', done: 'Done', cancelled: 'Cancelled' };

function deals(s) {
    const chars = Object.values(s.characters);
    const name = id => s.characters[id]?.name ?? id;
    const all = Object.values(s.deals ?? {});
    const open = all.filter(d => !d.closed), closed = all.filter(d => d.closed);
    const card = d => {
        const st = dealStatus(d);
        return `<div class="cn-card">
          <div class="cn-card-head"><b>${esc(d.title)}</b> <span class="cn-tag ${st === 'agreed' ? 'cn-on' : ''}">${STATUS_TEXT[st]}</span></div>
          <div class="cn-small">Proposed by ${esc(name(d.by))} · ${esc(d.at.replace('T', ' ').slice(0, 16))}</div>
          ${d.terms.length ? `<div class="cn-small"><b>Terms:</b> ${d.terms.map(t => `${esc(t)} <a href="#" data-cn="op" data-op="${attr({ op: 'deal.terms', deal: d.id, remove: [t] })}" title="Remove this term (resets everyone's answers)">✕</a>`).join(' · ')}</div>` : ''}
          ${d.closed ? '' : `<div class="cn-grid">${d.parties.map(p => {
            const r = d.responses[p];
            return `<label>${esc(name(p))}${r.impaired ? ' <span class="cn-tag">impaired</span>' : ''}
              <select class="text_pole cn-in" data-cn-answer="${esc(d.id)}" data-who="${esc(p)}">
                ${['pending', 'yes', 'maybe', 'no', 'withdrawn'].map(a => `<option value="${a}" ${r.answer === a ? 'selected' : ''} ${a === 'pending' ? 'disabled' : ''}>${a === 'pending' ? 'no answer yet' : a}</option>`).join('')}
              </select></label>`;
          }).join('')}</div>
          <form class="cn-form" data-form="deal.terms" data-deal="${esc(d.id)}"><input class="text_pole" name="term" placeholder="Add a term (resets the others' answers)"><button class="menu_button" type="submit">Add term</button></form>`}
          <div class="cn-row cn-wrap">${d.closed ? btn('Reopen', { op: 'deal.reopen', deal: d.id }) : btn('Mark done', { op: 'deal.close', deal: d.id, status: 'done' }) + btn('Cancel', { op: 'deal.close', deal: d.id, status: 'cancelled' })}</div>
          ${d.history.length ? `<details><summary class="cn-small">History</summary>${d.history.slice().reverse().map(h => `<div class="cn-small">${esc(h.at.replace('T', ' ').slice(0, 16))} · ${esc(h.who ? name(h.who) : '')} ${esc(h.what)}</div>`).join('')}</details>` : ''}
        </div>`;
    };
    const limits = Object.values(s.limits ?? {});
    return `
      <p class="cn-muted">Proposals count as agreed only when everyone involved has said yes. Changing the terms asks the others again. Anyone can withdraw at any time.</p>
      <h4>Open</h4>${open.map(card).join('') || '<p class="cn-muted">Nothing proposed.</p>'}
      ${chars.length > 1 ? `<form class="cn-form" data-form="deal.propose">
        <input class="text_pole" name="title" placeholder="What is being proposed" required>
        <select class="text_pole" name="by">${chars.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select>
        <select class="text_pole" name="with" multiple size="2">${chars.map((c, i) => `<option value="${esc(c.id)}" ${i === 1 ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
        <input class="text_pole" name="terms" placeholder="Terms, separated by ;">
        <button class="menu_button" type="submit">Propose</button></form>` : ''}
      ${closed.length ? `<details><summary><b>Closed (${closed.length})</b></summary>${closed.map(card).join('')}</details>` : ''}
      <h4>Standing go-aheads</h4>
      <p class="cn-muted">Something one person may do without asking. Left unused for its hours, the next reply is told to look for a moment.</p>
      ${Object.values(s.permits ?? {}).map(p => `<div class="cn-row cn-wrap"><b>${esc(name(p.who))}</b> may, without asking ${esc(name(p.from).split(' ')[0])}: ${esc(p.what)} <span class="cn-tag">every ${p.every} h</span> <span class="cn-small cn-muted">${p.lastUsed ? `last used ${esc(p.lastUsed.replace('T', ' ').slice(0, 16))}` : 'not used yet'}</span>
        ${btn('Used it', { op: 'permit.use', permit: p.id })}${btn('Take back', { op: 'permit.end', permit: p.id })}</div>`).join('') || '<p class="cn-muted">None.</p>'}
      ${chars.length > 1 ? `<form class="cn-form" data-form="permit.add">
        <select class="text_pole" name="who">${chars.map((c, i) => `<option value="${esc(c.id)}" ${i === 0 ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
        <input class="text_pole" name="what" placeholder="may… (e.g. photograph or film me any time)" required>
        <select class="text_pole" name="from">${chars.map((c, i) => `<option value="${esc(c.id)}" ${i === 1 ? 'selected' : ''}>from ${esc(c.name)}</option>`).join('')}</select>
        <input class="text_pole" name="every" type="number" min="1" max="720" placeholder="hours (24)">
        <button class="menu_button" type="submit">Add go-ahead</button></form>` : ''}
      ${stancesBlock(s, store.chatPacks())}
      <h4>Limits</h4>
      ${limits.map(l => `<div class="cn-row cn-wrap"><b>${esc(name(l.who))}</b> ${esc(l.text)} <span class="cn-tag">${l.firm ? 'firm' : 'soft'}</span>
        ${btn(l.firm ? 'Make soft' : 'Make firm', { op: 'limit.set', who: l.who, text: l.text, firm: !l.firm })}${btn('✕', { op: 'limit.remove', limit: l.id })}</div>`).join('') || '<p class="cn-muted">No limits recorded.</p>'}
      <form class="cn-form" data-form="limit.set">
        <select class="text_pole" name="who">${chars.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select>
        <input class="text_pole" name="text" placeholder="A boundary, in their words" required>
        <label class="checkbox_label"><input type="checkbox" name="firm" checked> Firm</label>
        <button class="menu_button" type="submit">Add limit</button></form>
      ${s.capacityWhen ? '<p class="cn-small">This campaign flags a yes given while impaired as needing a sober re-check.</p>' : ''}`;
}

const pct = x => `${+(x * 100).toFixed(1)}%`;
/** The platform's audience rules in plain words. */
function audienceSummary(s, o) {
    const a = o.audience;
    const parts = [`Each release: ${a.discovery} strangers find it + ${a.reach} views per follower${a.subReach ? ` + ${a.subReach} per subscriber` : ''}, half of them in ${a.halfLife} h; luck ±${Math.round(a.variance * 100)}%`];
    parts.push(`posting often: each other release in the past week cuts the strangers a new one reaches by ${pct(a.crowding ?? 0.5)} of the original${(a.followerFatigue ?? 0.5) ? ` and follower views by ${pct(a.followerFatigue ?? 0.5)}` : ''}${a.subFatigue ? `, subscriber views by ${pct(a.subFatigue)}` : a.subReach ? '; subscribers watch every release' : ''}${a.ppvFatigue ? `; each other pay-per-view that week cuts subscriber buying by ${pct(a.ppvFatigue)}` : ''}`);
    parts.push(`strangers follow ${pct(a.followRate)}, subscribe ${pct(a.subRate)}${a.subRateSubs != null ? ` (${pct(a.subRateSubs)} on releases for subscribers)` : ''}, buy pay-per-view ${pct(a.buyRate)}${a.subBuyRate != null ? `; subscribers buy pay-per-view ${pct(a.subBuyRate)}` : ''}`);
    parts.push(`subscription ${a.subPriceCents ? `${money(a.subPriceCents)}/month` : 'not priced (subscribers pay nothing)'}; ${pct(a.churn)} cancel monthly${a.churnPerPost ? `, ${pct(a.churnPerPost)} less per post for subscribers in the last 30 days (lowest ${pct(a.churnFloor ?? a.churn)}), ${pct(a.churnIdle ?? a.churn)} after a month with none` : ''}${o.metrics.subscribers ? `; now about ${pct(churnRate(s, o))}` : ''}`);
    if (a.promoViews) parts.push(`promotion: about ${a.promoViews} strangers per site over a day or two${a.promoFatigue ? `, fewer the more often you promote in a week` : ''}`);
    return parts.join('. ') + '.';
}

function city(s) {
    const w = s.campaign?.world;
    if (!w) return '<p class="cn-muted">This chat\'s campaign is not set in a shared world. A campaign names its world in its file ("world"); chats started from it, or updated from the library, share that world\'s history.</p>';
    const hist = store.worldHistoryFor(w.id);
    const st = worldStatus();
    const me = store.chatId();
    const now = s.clock.now;
    const all = [...(hist?.entries ?? [])].filter(e => e.status !== 'withdrawn').sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const line = e => `<div class="cn-row"><span class="cn-small">${esc(formatLong(e.at))}</span> ${esc(e.text)} <span class="cn-small">· ${e.chat === me ? '<b>this chat</b>' : esc(e.campaign || 'another story')}</span></div>`;
    const past = all.filter(e => e.at <= now), ahead = all.filter(e => e.at > now);
    const when = t => (t ? new Date(t).toLocaleTimeString() : 'not yet');
    const lifeLog = (s.citylife?.log ?? []).filter(e => e.at <= now).slice(-20).reverse();
    const lifeBlock = `<h4>City life</h4><div class="cn-small">People's lives and the town's places move on between scenes, the same way in every story set here${s.citylife?.since ? ` (since ${esc(formatLong(s.citylife.since))})` : ''}.</div>${lifeLog.length ? lifeLog.map(e => `<div class="cn-row"><span class="cn-small">${esc(formatLong(e.at))}</span> ${esc(e.text)}</div>`).join('') : '<div class="cn-small cn-muted">Nothing yet: the first week runs when the clock moves.</div>'}`;
    const articles = Object.entries(store.newsFor(w.id)).filter(([, a]) => a.at <= now).sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, 12);
    const newsBlock = `<h4>Local news</h4>${articles.length ? articles.map(([, a]) => `<details class="cn-card"><summary><span class="cn-small">${esc(formatLong(a.at))}</span> <b>${esc(a.headline)}</b></summary><div class="cn-small">${esc(a.body)}</div>${a.by ? `<div class="cn-small cn-muted">Written up in ${esc(a.by)}</div>` : ''}</details>`).join('') : '<div class="cn-small cn-muted">Nothing written up yet: articles appear after a reply when there is news.</div>'}`;
    return `
      ${newsBlock}
      ${lifeBlock}
      <h4>This chat and ${esc(w.title)}</h4>
      <label class="checkbox_label"><input type="checkbox" data-cn-share-world ${store.sharesWorld() ? 'checked' : ''}> Share this chat with the world</label>
      <div class="cn-small">${store.sharesWorld() ? 'On: this chat writes its public changes to the shared history, and other stories see them.' : `Off: this chat writes nothing to the shared history, and changes from other chats of ${esc(s.campaign?.title ?? 'this campaign')} are left out. Changes from other campaigns still arrive.`} Turn it off for old saves, test runs and other timelines, so only your main chats shape the world.</div>
      <p class="cn-muted"><b>${esc(w.title)}</b> ${esc(w.version)} is shared by every chat set in it. Noticeable changes (a business opens or closes, a venue's hours change, a public happening) are written to one history file on the server, with the story time they happened. Other chats take them in when their own clock reaches that time. Swiping, editing or deleting the message takes the change back out.</p>
      <div class="cn-small">History file: user/files/continuum-world-${esc(w.id)}.json · ${st.count ?? 0} entries, ${st.mine ?? 0} from this chat · read ${esc(when(st.lastLoad))} · written ${esc(when(st.lastPublish))}</div>
      ${st.error ? `<div class="cn-warn">${esc(st.error)}</div>` : ''}
      <div class="cn-row cn-wrap"><button class="menu_button" data-cn="world-load">Check for changes</button><button class="menu_button" data-cn="world-publish">Write this chat's changes now</button></div>
      <h4>Has happened (up to ${esc(formatLong(now))})</h4>
      ${past.map(line).join('') || '<p class="cn-muted">Nothing yet.</p>'}
      <h4>Already settled later by other stories</h4>
      <p class="cn-small">These have not happened yet in this chat. They will when its clock gets there; the tracker sends anything that contradicts them to Review.</p>
      ${ahead.map(line).join('') || '<p class="cn-muted">Nothing.</p>'}
      <h4>Work</h4>
      ${Object.entries(s.employment ?? {}).flatMap(([who, l]) => l.map(e => `<div class="cn-row">${esc(s.characters[who]?.name ?? who)}: ${esc(s.jobs?.[e.job]?.title ?? e.job)} · ${e.shifts} shift(s)${e.owed ? ` · ${money(e.owed)} due on payday` : ''}</div>`)).join('') || '<p class="cn-muted">Nobody here has a job yet.</p>'}
      <h4>Jobs going</h4>
      ${Object.values(s.jobs ?? {}).map(j => `<div class="cn-row">${esc(j.title)}${j.place ? ` · ${esc(s.places[j.place]?.name ?? '')}` : ''} · ${money(j.payCents)}/h${j.shiftHours ? ` · ${j.shiftHours} h shifts` : ''}${j.payday === 'weekly' ? ' · paid Fridays' : ''}${j.open ? '' : ' · <span class="cn-tag">not hiring</span>'}</div>`).join('') || '<p class="cn-muted">None known yet. The tracker adds jobs the story mentions.</p>'}
      <h4>Typical prices</h4>
      ${Object.values(s.prices ?? {}).map(p => `<div class="cn-row">${esc(p.item)}: ${money(p.cents)}${p.per !== 'each' ? `/${esc(p.per)}` : ''}${p.note ? ` <span class="cn-small">${esc(p.note)}</span>` : ''}</div>`).join('') || '<p class="cn-muted">None yet.</p>'}
      ${Object.values(s.places).some(p => p.offers && Object.keys(p.offers).length) ? `<h4>Prices at venues</h4>${Object.values(s.places).filter(p => p.offers && Object.keys(p.offers).length).map(p => `<div class="cn-row"><b>${esc(p.name)}</b>${p.priceLevel ? ` ${esc(p.priceLevel)}` : ''}: ${Object.values(p.offers).map(o => `${esc(o.item)} ${money(o.cents)}`).join(', ')}</div>`).join('')}` : ''}
      <h4>Sites and businesses from other stories</h4>
      ${Object.values(s.services ?? {}).map(x => `<div class="cn-row"><b>${esc(x.name)}</b> · ${esc(x.kind)}${x.subCents ? ` · ${money(x.subCents)}/month` : ''} · run by ${esc(x.owners.join(' and '))}${x.ownersKnown ? '' : ' <span class="cn-small">(not public)</span>'}</div>`).join('') || '<p class="cn-muted">None yet. Other stories set in this world list their sites and businesses here once they are played.</p>'}
      ${(s.serviceUses ?? []).length ? `<p class="cn-small">Used from this story: ${(s.serviceUses ?? []).slice(-6).map(u => `${esc(u.by)} ${esc(u.action)} ${esc(s.services?.[u.service]?.name ?? u.service)}`).join('; ')}</p>` : ''}
      ${s.worldSkipped?.length ? `<details><summary class="cn-small">${s.worldSkipped.length} change(s) from other stories did not fit this chat</summary>${s.worldSkipped.map(x => `<div class="cn-small">${esc(x.reason)}</div>`).join('')}</details>` : ''}`;
}

function biz(s) {
    const outlets = Object.values(s.outlets ?? {});
    const projects = Object.values(s.projects ?? {});
    const deals = Object.values(s.deals ?? {});
    const accounts = Object.values(s.accounts);
    const now = s.clock.now;
    const outletCard = o => {
        const m = outletMoney(o, now);
        return `<div class="cn-card">
          <div class="cn-card-head"><b>${esc(o.name)}</b> <span class="cn-tag ${o.registered ? 'cn-on' : ''}">${o.registered ? 'registered' : 'not registered'}</span></div>
          <div class="cn-grid">
            <label>Handle <input class="text_pole cn-in" data-cn-outlet="${esc(o.id)}" data-k="handle" value="${esc(o.handle)}"></label>
            <label>Default price $ <input type="number" step="0.01" class="text_pole cn-in" data-cn-outlet="${esc(o.id)}" data-k="price" value="${(o.priceCents / 100).toFixed(2)}"></label>
            ${o.audience?.promoViews ? `<label title="A posting agent promotes every new release on these sites by itself. Empty: off.">Posting agent sites <input class="text_pole cn-in" data-cn-outlet="${esc(o.id)}" data-k="autoPromote" value="${esc((o.autoPromote ?? []).join(', '))}" placeholder="off"></label>` : ''}
            ${o.audience ? `<label title="0 = subscribers pay nothing">Subscription $/month <input type="number" step="0.01" min="0" class="text_pole cn-in" data-cn-outlet="${esc(o.id)}" data-k="subPrice" value="${((o.audience.subPriceCents ?? 0) / 100).toFixed(2)}"></label>` : ''}
            <label>Fee % <input type="number" class="text_pole cn-in" data-cn-outlet="${esc(o.id)}" data-k="feePct" value="${o.feePct}"></label>
            <label>Hold (hours) <input type="number" class="text_pole cn-in" data-cn-outlet="${esc(o.id)}" data-k="holdHours" value="${o.holdHours}"></label>
            <label>Pays into <select class="text_pole cn-in" data-cn-outlet="${esc(o.id)}" data-k="payoutAccount"><option value="">—</option>${accounts.map(a => `<option value="${esc(a.id)}" ${o.payoutAccount === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
          </div>
          <div class="cn-grid">${Object.entries(o.metrics).map(([k, v]) => `<label>${esc(k)} <input type="number" class="text_pole cn-in" data-cn-metric="${esc(o.id)}" data-k="${esc(k)}" value="${v}" ${o.registered ? '' : 'disabled'}></label>`).join('')}</div>
          ${o.audience ? `<div class="cn-small">${audienceSummary(s, o)} Views, followers and subscribers are computed, not typed by the tracker. ${btn('turn off', { op: 'audience.config', outlet: o.id, off: true })}</div>` : `<div class="cn-small">${btn('Simulate audience growth', { op: 'audience.config', outlet: o.id }, 'Default rates; change them in the campaign file')}</div>`}
          <div class="cn-small">Gross ${money(m.gross)} · on hold ${money(m.holding)} · cleared ${money(m.cleared)} · paid out ${money(m.paid)}${o.settleHour != null ? ` · settles daily at ${o.settleHour}:00` : ''}${o.minPayoutCents ? `, minimum ${money(o.minPayoutCents)}` : ''}</div>
          <div class="cn-row cn-wrap">${btn(o.registered ? 'Mark unregistered' : 'Mark registered', { op: 'outlet.set', outlet: o.id, registered: !o.registered })}${m.cleared ? btn(`Cash out ${money(m.cleared)}`, { op: 'outlet.payout', outlet: o.id }, 'What has cleared goes to the payout account now; held sales stay held') : ''}</div>
        </div>`;
    };
    const projectCard = p => {
        const d = p.deal && s.deals?.[p.deal];
        return `<div class="cn-card">
          <div class="cn-card-head"><b>${esc(p.title)}</b> <span class="cn-tag ${p.recording ? 'cn-on' : ''}">${p.recording ? '● recording' : esc(p.stage)}</span> <span class="cn-small">${esc(p.kind)}</span></div>
          <div class="cn-row cn-wrap">
            ${p.release ? '' : btn(p.recording ? 'Stop recording' : 'Start recording', { op: 'project.record', project: p.id, on: !p.recording })}
            ${p.release || p.recording ? '' : `<select class="text_pole cn-in" data-cn-stage="${esc(p.id)}">${STAGES.filter(x => !['recording', 'released'].includes(x)).map(x => `<option ${p.stage === x ? 'selected' : ''}>${x}</option>`).join('')}</select>`}
          </div>
          ${p.release ? `<div class="cn-small">Released on ${esc(s.outlets[p.release.outlet]?.name ?? '?')} ${esc(p.release.at.replace('T', ' ').slice(0, 16))} at ${money(p.release.priceCents)} · ${p.sales} sold · ${money(p.grossCents)} gross${p.wave ? ` · ${esc(waveText(s, p))}` : ''}</div>
            <div class="cn-small">Sold as <select class="text_pole cn-in" data-op="${attr({ op: 'project.set', project: p.id })}" data-field="access"><option value="ppv"${p.release.access !== 'subscribers' ? ' selected' : ''}>pay-per-view</option><option value="subscribers"${p.release.access === 'subscribers' ? ' selected' : ''}>for subscribers</option></select></div>
            ${s.outlets[p.release.outlet]?.audience?.promoViews ? `<form class="cn-form" data-form="promo.run" data-project="${esc(p.id)}" data-outlet="${esc(p.release.outlet)}"><input class="text_pole" name="sites" placeholder="Promote on (sites, comma-separated)" required><button class="menu_button" type="submit">Promote</button></form>` : ''}
            <form class="cn-form" data-form="sale.record" data-project="${esc(p.id)}"><input type="number" class="text_pole" name="count" min="1" value="1"><button class="menu_button" type="submit">Record sales</button></form>`
            : `<div class="cn-small">Release agreement: <select class="text_pole cn-in" data-cn-pdeal="${esc(p.id)}"><option value="">none</option>${deals.map(x => `<option value="${esc(x.id)}" ${p.deal === x.id ? 'selected' : ''}>${esc(x.title)} (${dealStatus(x)})</option>`).join('')}</select>
              ${d && dealStatus(d) !== 'agreed' ? '<span class="cn-tag">not agreed</span>' : ''}
              Quality <select class="text_pole cn-in" data-op="${attr({ op: 'project.quality', project: p.id })}" data-field="quality">${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(q => `<option${(p.quality ?? 5) === q ? ' selected' : ''}>${q}</option>`).join('')}</select></div>
              ${outlets.length && !p.recording ? `<form class="cn-form" data-form="project.release" data-project="${esc(p.id)}"><select class="text_pole" name="outlet">${outlets.map(o => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('')}</select><select class="text_pole" name="access" title="Pay-per-view: everyone buys it. For subscribers: included in the monthly subscription."><option value="ppv">pay-per-view</option><option value="subscribers"${p.access === 'subscribers' ? ' selected' : ''}>for subscribers</option></select><input type="number" step="0.01" class="text_pole" name="price" placeholder="price $ (pay-per-view)"><button class="menu_button" type="submit">Release</button></form>` : ''}`}
          ${p.release ? '' : `<label class="cn-small" title="What happens on camera, as they agreed it. While recording, the characters act this and keep to it.">Script (the agreed plan)${field({ op: 'project.set', project: p.id }, 'script', p.script ?? '', { area: true, placeholder: 'Roles, beats, and how it ends' })}</label>`}
          ${p.assets.length ? `<details><summary class="cn-small">Files (${p.assets.length})</summary>${p.assets.map(a => `<div class="cn-small">${esc(a.kind)} · ${esc(a.label)}${a.detail ? ` — ${esc(a.detail)}` : ''} · ${esc(a.at.replace('T', ' ').slice(0, 16))}</div>`).join('')}</details>` : ''}
          <form class="cn-form" data-form="project.asset" data-project="${esc(p.id)}"><input class="text_pole" name="label" placeholder="Add a file (edit, photo set…)" required><button class="menu_button" type="submit">Add</button></form>
          ${p.stage === 'archived' ? '' : btn('Archive', { op: 'project.set', project: p.id, stage: 'archived' })}
        </div>`;
    };
    const live = projects.filter(p => p.stage !== 'archived'), archived = projects.filter(p => p.stage === 'archived');
    return `
      <p class="cn-muted">Platforms, projects, releases and payouts. Automatic tracking can only release a project whose release agreement everyone has agreed to.</p>
      <h4>Projects</h4>${live.map(projectCard).join('') || '<p class="cn-muted">No projects yet.</p>'}
      <form class="cn-form" data-form="project.add"><input class="text_pole" name="title" placeholder="New project title" required><input class="text_pole" name="kind" placeholder="video" value="video"><button class="menu_button" type="submit">Add project</button></form>
      ${archived.length ? `<details><summary><b>Archived (${archived.length})</b></summary>${archived.map(projectCard).join('')}</details>` : ''}
      ${camerasBlock(s)}
      <h4>Platforms</h4>${outlets.map(outletCard).join('') || '<p class="cn-muted">No platforms. A campaign can define them, or add one here.</p>'}
      <form class="cn-form" data-form="outlet.add"><input class="text_pole" name="name" placeholder="Platform name" required><input type="number" class="text_pole" name="feePct" placeholder="fee %"><button class="menu_button" type="submit">Add platform</button></form>
      ${marketingBlock(s)}
      ${fansBlock(s)}`;
}

/** Marketing: paid ads, the posting agent's sites, and analytics by site, by video and by post. */
function marketingBlock(s) {
    const outs = Object.values(s.outlets ?? {}).filter(o => o.registered && (o.marketing || o.promos?.length));
    if (!outs.length) return '';
    const when = t => esc(formatLong(t).replace(/, \d{4}/, ''));
    const n = x => Number(x).toLocaleString('en-US');
    return outs.map(o => {
        const r = marketingReport(s, o);
        const m = o.marketing ?? {};
        const auto = o.ads?.auto ?? [];
        const adsBlock = m.ads?.length ? `<div class="cn-card"><div class="cn-card-head"><b>Paid ads</b> <span class="cn-tag ${o.ads?.on ? 'cn-on' : ''}">${o.ads?.on ? 'on' : 'off'}</span>
              ${btn(o.ads?.on ? 'Switch off' : 'Switch on', { op: 'ads.set', outlet: o.id, on: !o.ads?.on }, 'Opt in or out of paid ads at any time. Off: nothing is charged and automatic ads stop.')}</div>
            ${m.ads.map(a => `<div class="cn-small">${esc(a.name)} · ${money(a.costCents)} · about ${n(a.views)} viewers${a.note ? ` · ${esc(a.note)}` : ''}
              ${o.ads?.on ? btn(`Run now on newest`, { op: 'ad.run', outlet: o.id, ad: a.id }, `Charge ${money(a.costCents)} to ${s.accounts[o.ads?.account ?? o.payoutAccount]?.name ?? 'the payout account'}`) : ''}
              ${btn(auto.includes(a.id) ? '✓ on every release' : 'Run on every release', { op: 'ads.set', outlet: o.id, auto: auto.includes(a.id) ? auto.filter(x => x !== a.id) : [...auto, a.id] }, 'Runs automatically when a video is released, only while paid ads are on')}</div>`).join('')}
            <div class="cn-small cn-muted">Paid from ${esc(s.accounts[o.ads?.account ?? o.payoutAccount]?.name ?? 'the payout account')}. Spent so far: ${money(r.spendCents)}; earned back: ${money(r.adNetCents)}.${r.skipped.length ? ` Skipped: ${r.skipped.slice(-3).map(x => `${esc(adProduct(o, x.ad)?.name ?? x.ad)} (${esc(x.why)})`).join(', ')}.` : ''}</div></div>` : '';
        const agentSites = o.autoPromote ?? [];
        const known = (m.sites ?? []).map(x => x.name).filter(x => !agentSites.some(y => y.toLowerCase() === x.toLowerCase()));
        const agent = o.audience?.promoViews ? `<div class="cn-small"><b>Posting agent:</b> ${agentSites.length ? agentSites.map(x => `${esc(x)} ${btn('✕', { op: 'outlet.set', outlet: o.id, autoPromote: agentSites.filter(y => y !== x) }, 'Stop posting there')}`).join(' ') : 'off'}
            ${known.length ? ` · add: ${known.map(x => btn(`+ ${esc(x)}`, { op: 'outlet.set', outlet: o.id, autoPromote: [...agentSites, x] })).join(' ')}` : ''}</div>` : '';
        const sites = r.bySite.length ? `<table class="cn-table"><thead><tr><th>Site</th><th>Posts</th><th>Views</th><th>Follows</th><th>Subs</th><th>Sales</th><th>Earned</th><th>Ad cost</th></tr></thead><tbody>
            ${r.bySite.map(x => `<tr><td>${esc(x.site)}${x.running ? ' <span class="cn-tag cn-on">running</span>' : ''}</td><td>${x.posts}${x.ads ? ` + ${x.ads} ad${x.ads === 1 ? '' : 's'}` : ''}</td><td>${n(x.views)}</td><td>${x.followers}</td><td>${x.subs}</td><td>${x.buys}</td><td>${money(x.netCents)}</td><td>${x.spendCents ? money(x.spendCents) : ''}</td></tr>`).join('')}
            </tbody></table>` : '<p class="cn-muted">No promotion posted yet.</p>';
        const videos = r.byVideo.filter(v => v.sources.length).map(v => `<div class="cn-small"><b>${esc(v.title)}</b>: ${v.sources.map(x => `${esc(x.source)} ${n(x.views)} views, ${x.subs} subs, ${x.buys} sales`).join(' · ')}</div>`).join('');
        const log = r.log.map(w => `<div class="cn-small">${when(w.at)} · ${w.ad ? `ad (${esc(w.adName)}, ${money(w.costCents)})` : w.by === 'agent' ? 'agent' : 'post'} on <b>${esc(w.site)}</b> for “${esc(s.projects[w.project]?.release?.title ?? '?')}”: ${n(Math.floor(w.views))} views, ${Math.floor(w.subs)} subs, ${Math.floor(w.buys)} sales${w.done ? '' : ' (running)'}${w.text ? `<br><i class="cn-muted">${esc(w.text)}</i>` : ''}</div>`).join('');
        return `<h4>Marketing · ${esc(o.name)}</h4>${adsBlock}${agent}
          <div class="cn-small cn-muted">Earned = sales and first-month subscriptions each post brought in, after the platform fee.</div>${r.bans.length ? `<div class="cn-small">⛔ Banned: ${r.bans.map(b => `${esc(b.site)} until ${when(b.until)}`).join(', ')}</div>` : ''}${r.promoSkipped.length ? `<div class="cn-small cn-muted">Agent skipped: ${r.promoSkipped.slice(-4).map(x => `${esc(x.site)} (${esc(x.why)})`).join(', ')}</div>` : ''}${sites}
          <details><summary><b>By video</b></summary>${videos || '<p class="cn-muted">Nothing yet.</p>'}</details>
          <details><summary><b>Post log (${(o.promos ?? []).length})</b></summary>${log || '<p class="cn-muted">Nothing yet.</p>'}</details>`;
    }).join('');
}

/** Fans: requests, inbox and comments for each platform with a fan simulation. */
function fansBlock(s) {
    const outs = Object.values(s.outlets ?? {}).filter(o => o.fans);
    if (!outs.length) return '';
    const when = t => esc(formatLong(t).replace(/, \d{4}/, ''));
    const title = id => esc(s.projects?.[id]?.release?.title ?? s.projects?.[id]?.title ?? '?');
    return outs.map(o => {
        const u = unread(o);
        const open = openRequests(o).slice().reverse();
        const onScreen = new Set(focused(s, o).map(x => x.id));
        // Bring one into the story: a line in the message box; sending it puts the full text in front of the others.
        const show = x => `<button class="menu_button cn-btn" data-cn="fan-show" data-id="${esc(x.id)}" title="Adds a line to your message showing this to the others. When you send it, they see the full text and can weigh in, suggest words or reply.">👁 Show</button>${onScreen.has(x.id) ? ' <span class="cn-tag">on screen</span>' : ''}`;
        const by = x => x.replyBy ? `${esc(x.replyBy.split(' ')[0])}: ` : '';
        const draft = (x, sendOp) => x.draft && !x.reply ? `<div class="cn-small">✎ <i>Draft${x.draft.by ? ` by ${esc(x.draft.by.split(' ')[0])}` : ''}:</i> "${esc(x.draft.text)}" ${sendOp ? btn('Send draft', sendOp, 'Send these words as the reply') : ''} ${btn('Discard', { op: 'fans.draft', item: x.id, clear: true })}</div>` : '';
        const reqCard = m => {
            const r = m.req, call = CALL_KINDS.includes(r.kind);
            const actions = r.status === 'new'
                ? `${btn('Accept', { op: 'request.answer', request: m.id, answer: 'accept' })} ${btn('Decline', { op: 'request.answer', request: m.id, answer: 'decline' })}
                   <form class="cn-form cn-inline" data-form="request.counter" data-request="${esc(m.id)}"><input type="number" step="0.01" min="0" class="text_pole" name="price" placeholder="${r.kind === 'meet' ? 'counter $/hour' : call ? 'counter $/min' : 'counter $'}" required><button class="menu_button" type="submit">Counter</button></form>`
                : r.status === 'accepted'
                    ? (call || r.kind === 'meet' ? `<form class="cn-form cn-inline" data-form="request.deliver" data-request="${esc(m.id)}"><input type="number" min="1" class="text_pole" name="minutes" value="${r.minutes}"><button class="menu_button" type="submit">${r.kind === 'meet' ? 'Met (minutes)' : 'Call done (min)'}</button></form>`
                        : btn('Delivered', { op: 'request.deliver', request: m.id }, 'The finished item was sent: the fan pays'))
                    : '';
            const withDraft = m.draft && r.status === 'new' ? `${btn('Accept + send draft', { op: 'request.answer', request: m.id, answer: 'accept', text: m.draft.text, by: m.draft.by })} ${btn('Decline + send draft', { op: 'request.answer', request: m.id, answer: 'decline', text: m.draft.text, by: m.draft.by })}` : '';
            return `<div class="cn-card${m.read ? '' : ' cn-unread'}"><div class="cn-small">${esc(requestText(m))}</div><div class="cn-small"><i>"${esc(m.text)}"</i>${m.reply ? ` <span class="cn-muted">↳ ${by(m)}${esc(m.reply)}</span>` : ''}</div>${draft(m, null)}<div class="cn-row cn-wrap">${show(m)} ${actions} ${withDraft}</div></div>`;
        };
        const msg = m => `<div class="cn-small${m.read ? '' : ' cn-unread'}">${when(m.at)} · <b>${esc(m.user)}</b>${m.kind === 'tip' ? ` tipped ${money(m.tipCents)}` : m.req ? ` (${esc(REQUEST_KINDS[m.req.kind])}, ${esc(m.req.status)})` : ''}: ${esc(m.text)}${m.reply ? ` <span class="cn-muted">↳ ${by(m)}${esc(m.reply)}</span>` : ''}
            ${draft(m, m.req ? null : { op: 'message.reply', message: m.id, text: m.draft?.text, by: m.draft?.by })}
            ${m.req ? '' : show(m)}
            ${!m.req && !m.reply ? `<form class="cn-form cn-inline" data-form="message.reply" data-message="${esc(m.id)}"><input class="text_pole" name="text" placeholder="Reply" value="${esc(m.draft?.text ?? '')}" required><button class="menu_button" type="submit">↳</button></form>` : ''}</div>`;
        const com = c => `<div class="cn-small${c.read ? '' : ' cn-unread'}${c.removed ? ' cn-muted' : ''}">${when(c.at)} · <b>${esc(c.user)}</b>${c.badge ? ` <span class="cn-tag">${esc(c.badge)}</span>` : ''} on “${title(c.project)}”: ${c.removed ? '<s>' : ''}${esc(c.text)}${c.removed ? '</s>' : ''}${c.pinned ? ' 📌' : ''}${c.reply ? ` <span class="cn-muted">↳ ${by(c)}${esc(c.reply)}</span>` : ''}
            ${draft(c, { op: 'comment.set', comment: c.id, reply: c.draft?.text, by: c.draft?.by })}
            ${c.removed ? '' : `${show(c)} ${btn(c.pinned ? 'Unpin' : 'Pin', { op: 'comment.set', comment: c.id, pinned: !c.pinned })} ${btn('Delete', { op: 'comment.set', comment: c.id, removed: true })}
            ${c.reply ? '' : `<form class="cn-form cn-inline" data-form="comment.reply" data-comment="${esc(c.id)}"><input class="text_pole" name="text" placeholder="Reply" value="${esc(c.draft?.text ?? '')}" required><button class="menu_button" type="submit">↳</button></form>`}`}</div>`;
        const pulse = communityLine(s, o);
        return `<h4>Fans · ${esc(o.name)}</h4>${pulse ? `<div class="cn-small"><i>${esc(pulse)}</i></div>` : ''}
          <div class="cn-small">${u.inbox.length} unread message${u.inbox.length === 1 ? '' : 's'}, ${u.comments.length} new comment${u.comments.length === 1 ? '' : 's'}. ${u.inbox.length || u.comments.length ? btn('Mark all read', { op: 'fans.read', outlet: o.id }, 'Characters have seen everything') : ''}</div>
          <details open><summary><b>Requests (${open.length} open)</b></summary>${open.map(reqCard).join('') || '<p class="cn-muted">No open requests.</p>'}</details>
          <details><summary><b>Inbox (${(o.inbox ?? []).length})</b></summary>${(o.inbox ?? []).slice(-20).reverse().map(msg).join('') || '<p class="cn-muted">Empty.</p>'}</details>
          <details><summary><b>Comments (${(o.comments ?? []).length})</b></summary>${(o.comments ?? []).slice(-20).reverse().map(com).join('') || '<p class="cn-muted">None yet.</p>'}</details>`;
    }).join('');
}

function camerasBlock(s) {
    const chars = Object.values(s.characters);
    const nm = id => esc(s.characters[id]?.name.split(' ')[0] ?? '?');
    const projects = Object.values(s.projects ?? {}).filter(p => !p.release && p.stage !== 'archived');
    const cams = Object.values(s.cameras ?? {}).map(cam => {
        const fr = frame(s, cam);
        return `<div class="cn-card"><div class="cn-card-head"><b>${esc(cam.name)}</b> <span class="cn-tag ${cam.on ? 'cn-on' : ''}">${cam.on ? '● recording' : 'off'}</span>
          <span class="cn-small">${cam.holder ? `held by ${nm(cam.holder)}` : `at ${esc(s.places[cameraPlace(s, cam)]?.name ?? '?')}`}</span></div>
          <div class="cn-row cn-wrap">
            <select class="text_pole cn-in" data-op="${attr({ op: 'camera.set', camera: cam.id })}" data-field="shot">${SHOTS.map(x => `<option${cam.shot === x ? ' selected' : ''}>${x}</option>`).join('')}</select>
            <select class="text_pole cn-in" data-op="${attr({ op: 'camera.set', camera: cam.id })}" data-field="target"><option value="">no target</option>${chars.map(c => `<option value="${esc(c.id)}"${cam.target === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
            <select class="text_pole cn-in" data-op="${attr({ op: 'camera.set', camera: cam.id })}" data-field="project"><option value="">no project</option>${projects.map(p => `<option value="${esc(p.id)}"${cam.project === p.id ? ' selected' : ''}>${esc(p.title)}</option>`).join('')}</select>
            ${btn(cam.on ? 'Stop' : 'Record', { op: 'camera.set', camera: cam.id, on: !cam.on })} ${btn('✕', { op: 'camera.set', camera: cam.id, remove: true })}</div>
          <div class="cn-small">In frame: ${fr.people.map(x => `${nm(x.id)}${x.face ? '' : ' (no face)'}${x.bare.length ? ` (bare: ${esc(x.bare.join(', '))})` : ''}`).join(', ') || 'nobody'}${fr.out.length ? ` · out of frame: ${fr.out.map(nm).join(', ')}` : ''}${fr.light !== 'lit' ? ` · ${fr.light}` : ''}</div></div>`;
    }).join('');
    const priv = chars.map(c => { const r = s.privacy?.[c.id] ?? {}; return `<div class="cn-row cn-wrap"><b>${esc(c.name)}</b> ${['face', 'tattoos', 'voice'].map(k => `${k} <select class="text_pole cn-in" data-op="${attr({ op: 'privacy.set', who: c.id })}" data-field="${k}"><option value="">—</option>${SHOW.map(v => `<option${r[k] === v ? ' selected' : ''}>${v}</option>`).join('')}</select>`).join(' ')}</div>`; }).join('');
    return `<h4>Cameras</h4>${cams || '<p class="cn-muted">No cameras set up.</p>'}
      <form class="cn-form" data-form="camera.set"><input class="text_pole" name="camera" placeholder="Camera (Robin's phone, tripod…)" required><select class="text_pole" name="place">${placeOptions(s, s.scene.location, { blank: '— held instead —' })}</select><select class="text_pole" name="holder"><option value="">not held</option>${chars.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select><button class="menu_button" type="submit">Set up camera</button></form>
      <h4>On-camera privacy</h4><p class="cn-small cn-muted">What each person allows to be shown. Undecided means the AI must not decide it for them.</p>${priv}`;
}

function style() {
    const st = buildStyle();
    const v = st.style;
    const sel = (k, list) => `<select class="text_pole" data-style="${k}">${list.map(x => `<option ${v[k] === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
    const num = (k, lo, hi) => `<input type="number" class="text_pole" data-style="${k}" min="${lo}" max="${hi}" value="${esc(v[k])}">`;
    const chk = (k, label) => `<label class="checkbox_label"><input type="checkbox" data-style="${k}" ${v[k] ? 'checked' : ''}> ${label}</label>`;
    return `
      <p class="cn-muted">How replies should read in this chat. Sent to the AI as a short guidance note before each reply.</p>
      ${chk('enabled', 'Send reply-style guidance')}
      <div class="cn-row cn-wrap"><b>Preset</b> ${sel('preset', [...Object.keys(PRESETS), 'Custom'])}</div>
      <div class="cn-grid">
        <label>Words, min ${num('min', 0, 2000)}</label><label>Words, max ${num('max', 0, 3000)}</label>
        <label>Paragraphs, min ${num('pmin', 0, 30)}</label><label>Paragraphs, max ${num('pmax', 0, 40)}</label>
        <label>Dialogue % ${num('dialogue', 0, 100)}</label><label>Description ${sel('description', CHOICES.description)}</label>
        <label>Emotion ${sel('emotion', CHOICES.emotion)}</label><label>Pacing ${sel('pace', CHOICES.pace)}</label>
        <label>Initiative ${sel('initiative', CHOICES.initiative)}</label><label>Endings ${sel('ending', CHOICES.ending)}</label>
      </div>
      <h4>Watchdog</h4>
      ${chk('guardPlayer', 'Never write the player character’s actions, words or thoughts')}
      ${chk('watchLength', 'Correct replies that keep running short or long')}
      ${chk('watchRepetition', 'Flag repeated sentence openings and phrases')}
      ${chk('watchQuestions', 'Break streaks of replies that end on a question')}
      ${chk('watchDialogue', 'Correct dialogue share when it drifts far from target')}
      <div class="cn-row"><b>Look back</b> ${num('window', 3, 20)} <span class="cn-small">replies</span></div>
      <label>Never use these words or phrases (comma-separated)<textarea class="text_pole" data-style="avoid" rows="3">${esc(v.avoid.join(', '))}</textarea></label>
      <label>Extra instructions (optional)<textarea class="text_pole" data-style="custom" maxlength="600">${esc(v.custom)}</textarea></label>
      <h4>Recent replies</h4>
      ${st.rows.length ? `<table class="cn-table"><thead><tr><th>Words</th><th>Paragraphs</th><th>Dialogue</th><th>Ends with ?</th></tr></thead><tbody>
        ${st.rows.map(r => `<tr><td>${r.words}</td><td>${r.paragraphs}</td><td>${r.dialogue}%</td><td>${r.closingQuestion ? 'yes' : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="cn-muted">No AI replies to measure yet.</p>'}
      ${st.cues.length ? `<h4>Corrections for the next reply</h4>${st.cues.map(c => `<div class="cn-small">• ${esc(c.text)}</div>`).join('')}` : ''}
      <h4>Sent to the AI</h4><pre class="cn-pre">${esc(st.text || '(nothing — guidance is off)')}</pre>`;
}

function review(s, m, d) {
    const chat = store.ctx().chat || [];
    const conflicts = d.rows.flatMap(r => r.conflicts.map(c => ({ ...c, index: r.index })));
    const q = (m.review || []).map((r, i) => ({ ...r, i }));
    const lost = store.lostFixes();
    const lostBlock = lost.length ? `<h4>Your fixes on a removed reply</h4>
      <p class="cn-muted">These were applied by hand (or by a button) on a reply that was later deleted or regenerated, so they no longer count. Restore puts them on the latest message, at the current story time.</p>
      ${lost.map((e, i) => `<div class="cn-card"><div class="cn-small">${e.idx != null ? `Was on message #${e.idx}` : 'Was on a reply that is gone'} · ${e.ops.length} change${e.ops.length === 1 ? '' : 's'}</div>
        <code class="cn-small">${esc(e.ops.map(o => JSON.stringify(o)).join('\n'))}</code>
        <div><button class="menu_button" data-cn="lost-restore" data-i="${i}">Restore</button>
        <button class="menu_button" data-cn="lost-dismiss" data-i="${i}">Dismiss</button></div></div>`).join('')}` : '';
    // v0.96: continuity slips the tracker noticed in replies (the next reply was corrected).
    const slips = (s.slips ?? []).slice(-10).reverse();
    const slipBlock = slips.length ? `<h4>Continuity slips</h4>
      <p class="cn-muted">Things a reply claimed that the story contradicts. The next reply was told what is true; to fix the reply itself, edit or swipe it.</p>
      ${slips.map(x => `<div class="cn-card"><div class="cn-small">${esc(x.at.replace('T', ' ').slice(0, 16))}</div><div>Said: ${esc(x.said)}</div><div>True: ${esc(x.truth)}</div></div>`).join('')}` : '';
    const fixed = chat.map((x, i) => ({ i, key: x ? store.messageKeyOf(x) : null })).filter(x => x.key && m.turns?.[x.key]?.repairs?.length).slice(-5).reverse();
    const fixBlock = fixed.length ? `<h4>Replies repaired</h4>
      <p class="cn-muted">Wrong words the continuity check swapped for true ones. Undo puts the reply back as the model wrote it.</p>
      ${fixed.map(x => `<div class="cn-card"><div class="cn-small">Message #${x.i}</div>${m.turns[x.key].repairs.map(d => `<div>"${esc(d.find)}" → "${esc(d.fix || '(removed)')}"</div>`).join('')}
        <div><button class="menu_button" data-cn="repair-undo" data-key="${esc(x.key)}">Undo</button></div></div>`).join('')}` : '';
    return `${lostBlock}${fixBlock}${slipBlock}
      <p class="cn-muted">Changes the tracker proposed but could not apply safely. Fix the JSON if needed and apply, or dismiss.</p>
      ${q.map(r => {
        const idx = chat.findIndex(x => x && store.messageKeyOf(x) === r.key);
        return `<div class="cn-card"><div class="cn-small">${idx >= 0 ? `Message #${idx}` : 'Message no longer in chat'} · ${esc(r.reason)}</div>
          <textarea class="text_pole cn-json" data-review-json="${r.i}">${esc(JSON.stringify(r.op))}</textarea>
          <button class="menu_button" data-cn="review-apply" data-i="${r.i}">Apply</button>
          <button class="menu_button" data-cn="review-dismiss" data-i="${r.i}">Dismiss</button></div>`;
    }).join('') || '<p>Nothing waiting for review.</p>'}
      ${q.length ? `<button class="menu_button" data-cn="review-clear">Dismiss all</button>` : ''}
      ${conflicts.length ? `<h4>Conflicts during replay</h4><p class="cn-muted">These recorded changes no longer apply, usually because an earlier message was edited or deleted.</p>
        ${conflicts.map(c => `<div class="cn-small">#${c.index}: <code>${esc(JSON.stringify(c.op))}</code> — ${esc(c.reason)}</div>`).join('')}` : ''}
      <h4>Apply an operation by hand</h4>
      <p class="cn-muted">Advanced: paste one op or an array of ops. See docs/CAMPAIGN-AUTHORING.md for every operation.</p>
      <textarea class="text_pole cn-json" data-cn-raw placeholder='{"op":"char.move","char":"Robin","to":"Kitchen"}'></textarea>
      <button class="menu_button" data-cn="raw-apply">Apply</button>`;
}

function contextBlock(m, chat) {
    const p = pressure();
    const chapters = validChapters(m.chapters, chat);
    const lag = p.outOfView > p.covered;
    const bar = p.pct == null ? '' : `<div class="cn-meter"><div style="width:${Math.min(100, p.pct)}%" class="${p.pct > 35 ? 'cn-bad' : ''}"></div></div>`;
    return `
      <h4>Context</h4>
      <div class="cn-small">${p.contextTokens ? `Model context: ${p.contextTokens.toLocaleString()} tokens · Continuum notes ≈ ${p.ours.toLocaleString()} tokens (${p.pct}%)` : 'Context size is known after the next generation.'}</div>
      ${bar}
      <div class="cn-small">${p.outOfView ? `Messages #0–#${p.outOfView - 1} are no longer in the model's view. Summaries cover #0–#${Math.max(0, p.covered - 1)}${p.covered ? '' : ' (none yet)'}; ${p.sentChapters} summary block(s) sent.` : 'All messages still fit in the model\'s view; no summaries needed yet.'}
        ${lag ? ' <b>Some out-of-view messages have no summary yet.</b>' : ''}</div>
      <div class="cn-row cn-wrap">
        <button class="menu_button" data-cn="summarize" ${summarizingNow() ? 'disabled' : ''}>${summarizingNow() ? 'Summarizing…' : 'Summarize older messages now'}</button>
      </div>
      ${chapters.length ? `<details><summary class="cn-small">Story summaries (${chapters.length})</summary>${chapters.map((c, i) => `<div class="cn-card"><div class="cn-small"><b>#${c.start}–#${c.end}</b>${c.level ? ` · merged` : ''} <a href="#" data-cn="chapter-remove" data-i="${i}" title="Delete; it will be rewritten">✕</a></div><div class="cn-small">${esc(c.text)}</div></div>`).join('')}</details>` : ''}`;
}

function prompt(s, m, d) {
    const inj = buildInjection();
    const last = m.lastExtraction;
    const chat = store.ctx().chat || [];
    const lastAi = [...chat.keys()].reverse().find(i => !chat[i].is_user && !offStory(chat[i]));
    return `
      ${contextBlock(m, chat)}
      ${m.handoff && !m.handoff.retired ? `<div class="cn-card"><b>Handoff from the earlier chat</b> (quotes sent until the first exchange here; summaries stay): ${m.handoff.earlier.length} summary block(s), ${m.handoff.quotes.length} quoted message(s)${m.handoff.gap ? `, ${m.handoff.gap} message(s) in between not included` : ''}. <button class="menu_button" data-cn="handoff-stop">Stop sending the quotes</button></div>` : ''}
      <h4>Injected into the next generation</h4>
      <div class="cn-small">${inj.text.length} characters · budget ${inj.budget}${inj.dropped.length ? ` · dropped: ${esc(inj.dropped.join(', '))}` : ''}${Object.keys(inj.trimmed || {}).length ? ` · trimmed: ${esc(Object.entries(inj.trimmed).map(([k, v]) => `${v} from ${k}`).join(', '))}` : ''}</div>
      <pre class="cn-pre">${esc(inj.text)}</pre>
      ${(() => { const b = buildStyle(); return `${b.upper ? `<div class="cn-small">Reply style and voices (with the notes above):</div><pre class="cn-pre">${esc(b.upper)}</pre>` : ''}${b.text ? `<div class="cn-small">After your latest message (depth ${store.settings().styleDepth}):</div><pre class="cn-pre">${esc(b.text)}</pre>` : ''}`; })()}
      <h4>Tracking</h4>
      <div class="cn-row cn-wrap">
        ${lastAi > 0 ? `<button class="menu_button" data-cn="retrack" data-i="${lastAi}">Re-track last AI message (#${lastAi})</button>` : ''}
        ${busy() ? '<span class="cn-busy">tracking…</span>' : ''}
      </div>
      ${costBlock(s, m)}
      ${last ? `<div class="cn-small">Last run ${new Date(last.at).toLocaleTimeString()} · ${last.accepted} applied · ${last.review} to review${last.call ? ` · ${esc(fmtMs(last.call.ms))} via ${esc(last.call.via)}` : ''}${last.parseError ? ` · <b>error:</b> ${esc(last.parseError)}` : ''}</div>
        <details><summary>Raw model answer</summary><pre class="cn-pre">${esc(last.raw)}</pre></details>` : '<p class="cn-muted">No tracking run yet in this chat.</p>'}
      <h4>Per-message record</h4>
      ${d.rows.slice(-30).map(r => `<div class="cn-small">#${r.index} ${chat[r.index]?.is_user ? '🧑' : '🤖'} ${r.tracked ? `${r.applied} change(s)` : '<i>untracked</i>'}${r.conflicts.length ? ` · ${r.conflicts.length} conflict(s)` : ''}
        ${!chat[r.index]?.is_user && r.index > 0 ? `<a href="#" data-cn="retrack" data-i="${r.index}">re-track</a>` : ''}</div>`).join('')}`;
}

function costBlock(s, m) {
    const u = m?.usage ?? {};
    const inj = m?.injected;
    const st = store.settings();
    const priced = priceFor(MAIN).inPerM || priceFor(st.trackerProfile || MAIN).inPerM;
    const total = (u.track?.cost ?? 0) + (u.summary?.cost ?? 0) + (u.fans?.cost ?? 0);
    return `<details class="cn-cost"><summary class="cn-small"><b>Model & cost</b> · tracking with ${esc(profileName(st.trackerProfile))}${u.track?.calls ? ` · ${esc(fmtMs(u.track.ms / u.track.calls))} average · ${esc(fmtCost(total))} in this chat` : ''}</summary>
      <div class="cn-small">Tracking in this chat: ${esc(bucketText(u.track))}</div>
      <div class="cn-small">Summaries in this chat: ${esc(bucketText(u.summary))}</div>
      ${u.fans?.calls ? `<div class="cn-small">Fan words in this chat: ${esc(bucketText(u.fans))}</div>` : ''}
      ${u.last ? `<div class="cn-small">Last call: ${esc(lastText(u.last))}</div>` : ''}
      ${inj ? `<div class="cn-small">The state notes add about ${esc(fmtTok(inj.tokens))} tokens to every story reply${priceFor(MAIN).inPerM ? ` (${esc(fmtCost(inj.cost))} each at your story-model price)` : ''}.</div>` : ''}
      ${priced ? '' : '<div class="cn-small cn-muted">Enter model prices in Extensions → Continuum Next to see costs. The tracking model is chosen there too.</div>'}
    </details>`;
}

let continuing = '';

async function runContinue() {
    if (continuing) return;
    if (!confirm('Start a new chat that continues this story? Older messages will be summarized first. This chat stays as it is.')) return;
    try {
        continuing = 'Starting…';
        refresh();
        const r = await continueInNewChat({ onStep: t => { continuing = t; refresh(); } });
        toast('success', r.handoff.awaiting ? `New chat ready. ${r.handoff.awaiting} still owes a reply: press Send with an empty box to get it.` : 'New chat ready. Write your next message as usual.', { timeOut: 10000 });
    } catch (e) {
        toast('error', `Could not continue in a new chat: ${e?.message ?? e}`);
    } finally {
        continuing = '';
        refresh();
    }
}

function setup(s, m) {
    const active = store.isActive();
    const lib = library.list();
    const warn = store.oldContinuumActive() ? `<div class="cn-warn">The original Continuum is linked to this chat. Running both in one chat sends two sets of state to the AI. Use Continuum Next in a separate test chat or branch.</div>` : '';
    return `${warn}
      <h4>This chat</h4>
      ${active ? `<p>On${s?.campaign ? ` · campaign <b>${esc(s.campaign.title)}</b> ${esc(s.campaign.version)}` : ' · no campaign'}.</p>
        <button class="menu_button" data-cn="disable">Turn off for this chat</button>
        <h4>Continue in a new chat</h4>
        ${m?.continuedAt ? `<div class="cn-warn">This story was continued in a newer chat on ${esc(new Date(m.continuedAt).toLocaleString())}. Messages added here are not part of it.</div>` : ''}
        ${m?.handoff ? `<p class="cn-small">This chat continues an earlier one${m.handoff.retired ? '; its summaries are still sent, the quoted messages are not' : '; the last messages of that chat are quoted to the AI until the first exchange here'}.</p>` : ''}
        <p class="cn-small">When a chat gets long, carry on in a fresh one with the same character. Older messages are summarized first (a few calls to your model). The new chat starts from the story exactly as it is now, its greeting is hidden from the AI, and for the first exchange the AI also sees the summaries and the last messages word for word, so it picks up mid-conversation. This chat is kept as it is.</p>
        <button class="menu_button" data-cn="continue-new" ${continuing ? 'disabled' : ''}>${continuing ? esc(continuing) : 'Continue in a new chat'}</button>
        <h4>Campaign</h4>
        ${s?.campaign?.world ? `<p class="cn-small">Set in ${esc(s.campaign.world.title)} ${esc(s.campaign.world.version)}. Updating from the library also brings in new places and businesses from ${esc(library.world(s.campaign.world.id)?.title ?? 'the world')} ${esc(library.world(s.campaign.world.id)?.version ?? '')}.</p>` : ''}
        ${s?.campaign && library.get(s.campaign.id) && compareVersions(library.get(s.campaign.id).version, s.campaign.version) < 0 ? `<div class="cn-warn">This browser's library has ${esc(s.campaign.title)} ${esc(library.get(s.campaign.id).version)}, older than this chat's ${esc(s.campaign.version)}. Import the newer file here before updating. Each web address (for example the IP address and the domain name) keeps its own library.</div>` : ''}
        ${s?.campaign && library.get(s.campaign.id) ? `<button class="menu_button" data-cn="refresh-campaign" title="Update rules, action buttons and tracker guidance from the library copy. The story state is not changed.">Update rules &amp; buttons from library (${esc(library.get(s.campaign.id).version)})</button>` : ''}`
        : m ? `<p>Off (state is kept).</p><button class="menu_button" data-cn="reenable">Turn back on</button> <button class="menu_button" data-cn="forget">Delete Continuum Next data from this chat</button>`
        : `<p>Off. Start tracking this chat:</p>
          <div class="cn-row cn-wrap"><select class="text_pole" data-cn-campaign><option value="">Empty world (no campaign)</option>${lib.map(c => `<option value="${esc(c.id)}">${esc(c.title)} ${esc(c.version)}</option>`).join('')}</select>
          <button class="menu_button" data-cn="enable">Turn on</button></div>
          <p class="cn-muted">Starting from a campaign copies its opening state into this chat. Messages already in the chat are not tracked until you re-track them.</p>`}
      <h4>Campaign library</h4>
      ${(() => { const st = library.sharedStatus(); return `<p class="cn-small">${st.ok === false ? `<span class="cn-tag">Shared library unavailable: ${esc(st.error)}</span> This browser's copy is used.` : st.ok ? `Shared with every browser through the SillyTavern server (checked ${new Date(st.at).toLocaleTimeString()}${st.pulled.length ? `; got ${esc(st.pulled.join(', '))}` : ''}${st.pushed.length ? `; shared ${esc(st.pushed.join(', '))}` : ''}).` : 'Checking the shared library…'} Removing a campaign removes it for every browser. <a href="#" data-cn="lib-sync">Check now</a></p>`; })()}
      ${lib.map(c => {
          const w = c.world && library.world(c.world);
          const where = c.world ? ` <span class="cn-small">set in ${w ? esc(w.title) : `<span class="cn-tag">missing world ${esc(c.world)}</span>`}</span>` : '';
          return `<div class="cn-row"><b>${esc(c.title)}</b> ${esc(c.version)}${where} <span class="cn-small">${esc(c.id)}</span> <button class="menu_button" data-cn="lib-remove" data-id="${esc(c.id)}">Remove</button></div>`;
      }).join('') || '<p class="cn-muted">No campaigns imported.</p>'}
      ${library.worlds().length ? `<h4>Worlds</h4>${library.worlds().map(w => `<div class="cn-row"><b>${esc(w.title)}</b> ${esc(w.version)} <span class="cn-small">${esc(w.id)} · used by ${lib.filter(c => c.world === w.id).length} campaign(s)</span> <button class="menu_button" data-cn="lib-remove" data-id="world:${esc(w.id)}">Remove</button></div>`).join('')}` : ''}
      <label class="menu_button" title="A campaign, a world, a narration pack, or a bundle of them">Import campaign, world or pack file…<input type="file" accept=".json,application/json" data-cn-import hidden></label>
      <h4>Save files</h4>
      <div class="cn-row cn-wrap">
        ${active ? '<button class="menu_button" data-cn="export">Export this chat\'s state</button>' : ''}
        <label class="menu_button">Import a state export into this chat…<input type="file" accept=".json,application/json" data-cn-import-save hidden></label>
      </div>`;
}

// ---------- events ----------

function buildFromForm(form) {
    const kind = form.dataset.form;
    const fd = new FormData(form);
    const g = k => (fd.get(k) ?? '').toString().trim();
    const dollars = k => g(k) === '' ? undefined : Math.round(parseFloat(g(k)) * 100);
    switch (kind) {
        case 'char.add': return { op: kind, name: g('name'), location: g('location') || undefined, player: fd.has('player') };
        case 'item.add': {
            const [type, ref] = g('holder').split(':');
            return { op: kind, name: g('name'), kind: g('kind'), ...(type === 'worn' ? { wornBy: ref } : type === 'carried' ? { carriedBy: ref } : type === 'place' ? { at: ref } : { nowhere: true }) };
        }
        case 'place.add': return { op: kind, name: g('name'), parent: g('parent') || undefined, kind: g('kind') };
        case 'meter.define': return { op: kind, name: g('name'), min: g('min') === '' ? undefined : +g('min'), max: g('max') === '' ? undefined : +g('max'), decayPerHour: g('decayPerHour') === '' ? undefined : +g('decayPerHour'), scope: g('scope') };
        case 'money.tx': return { op: kind, account: g('account'), cents: dollars('dollars'), memo: g('memo') };
        case 'account.add': return { op: kind, name: g('name'), cents: dollars('dollars') ?? 0 };
        case 'debt.set': return { op: kind, debt: g('debt'), cents: dollars('dollars'), due: g('due') || undefined };
        case 'thread.add': return { op: kind, title: g('title'), detail: g('detail') };
        case 'event.add': return { op: kind, title: g('title'), at: g('at') };
        case 'fact.add': return { op: kind, text: g('text'), knownBy: fd.getAll('knownBy').map(String) };
        case 'rel.set': return { op: kind, from: g('from'), to: g('to'), summary: g('summary') };
        case 'memory.add': return { op: kind, text: g('text'), weight: +g('weight') };
        case 'deal.propose': return { op: kind, title: g('title'), by: g('by'), with: fd.getAll('with').map(String).filter(x => x !== g('by')), terms: g('terms').split(';').map(t => t.trim()).filter(Boolean) };
        case 'project.add': return { op: kind, title: g('title'), kind: g('kind') || 'video' };
        case 'project.asset': return { op: kind, project: form.dataset.project, label: g('label'), kind: 'file' };
        case 'project.release': return { op: kind, project: form.dataset.project, outlet: g('outlet'), access: g('access') || 'ppv', ...(g('price') && g('access') !== 'subscribers' ? { priceCents: Math.round(+g('price') * 100) } : {}) };
        case 'promo.run': return { op: kind, project: form.dataset.project, outlet: form.dataset.outlet, sites: g('sites').split(',').map(x => x.trim()).filter(Boolean) };
        case 'sale.record': return { op: kind, project: form.dataset.project, count: +g('count') };
        case 'request.counter': return { op: 'request.answer', request: form.dataset.request, answer: 'counter', priceCents: Math.round(+g('price') * 100) };
        case 'request.deliver': return { op: kind, request: form.dataset.request, minutes: +g('minutes') };
        case 'message.reply': return { op: kind, message: form.dataset.message, text: g('text') };
        case 'comment.reply': return { op: 'comment.set', comment: form.dataset.comment, reply: g('text') };
        case 'outlet.add': return { op: kind, name: g('name'), ...(g('feePct') ? { feePct: +g('feePct') } : {}) };
        case 'deal.terms': return { op: kind, deal: form.dataset.deal, add: [g('term')] };
        case 'mark.add': return { op: kind, on: form.dataset.on, what: g('what'), ...(g('where') ? { where: g('where') } : {}) };
        case 'trait.set': return { op: kind, who: form.dataset.who, group: g('group') || 'Traits', name: g('name'), value: g('value') };
        case 'pos.set': return { op: kind, who: form.dataset.who, pose: g('pose'), legs: g('legs'), facing: g('to') ? g('facing') : '', to: g('to'), distance: g('to') ? g('distance') : '' };
        case 'contact.set': return { op: kind, a: g('a'), b: g('b'), kind: g('kind'), ...(g('minutes') ? { minutes: Number(g('minutes')) } : {}) };
        case 'body.set': return { op: kind, who: form.dataset.who, field: g('field'), value: Number(g('value')), unit: g('unit') };
        case 'macro': return { op: kind, id: g('id'), who: g('who'), ...(g('on') ? { on: g('on') } : {}), ...(g('where') ? { where: g('where') } : {}) };
        case 'text.add': return { op: kind, from: g('from'), to: g('to'), text: g('text'), ...(g('at') ? { at: g('at') } : {}) };
        case 'order.add': return { op: kind, items: g('items').split(',').map(x => x.trim()).filter(Boolean), from: g('from'), ...(g('dollars') ? { cents: Math.round(parseFloat(g('dollars')) * 100) } : {}), ...(g('account') ? { account: g('account') } : {}), arrives: g('arrives'), to: g('to') };
        case 'habit.set': return { op: kind, who: g('who'), what: g('what'), ...(g('perWeek') ? { perWeek: Number(g('perWeek')) } : {}), ...(g('when') ? { when: g('when') } : {}) };
        case 'bill.set': return { op: kind, name: g('name'), cents: Math.round(parseFloat(g('dollars')) * 100), day: Number(g('day')), ...(g('account') ? { account: g('account'), autopay: fd.has('autopay') } : {}) };
        case 'camera.set': return { op: kind, camera: g('camera'), ...(g('holder') ? { holder: g('holder') } : { place: g('place') || null }) };
        case 'milestone.add': return { op: kind, between: [g('a'), g('b')], what: g('what') };
        case 'drive.set': return { op: kind, who: g('who'), drive: g('drive'), ...(g('level') ? { level: Number(g('level')) } : {}), ...(g('grow') ? { grow: Number(g('grow')) } : {}), ...(g('act') ? { act: g('act') } : {}) };
        case 'belief.set': return { op: kind, who: g('who'), text: g('text'), certainty: g('certainty'), ...(g('source') ? { source: g('source') } : {}), ...(g('truth') ? { wrong: true, truth: g('truth') } : {}) };
        case 'limit.set': return { op: kind, who: g('who'), text: g('text'), firm: fd.has('firm') };
        case 'act.set': case 'anatomy.set': return actsFormOp(kind, form, fd);
        case 'stance.set': return stanceFormOp(fd);
        case 'permit.add': return { op: kind, who: g('who'), from: g('from'), what: g('what'), ...(g('every') ? { every: Number(g('every')) } : {}) };
    }
    return null;
}

async function commit(ops) {
    try {
        // An act set by hand is looked up in the switched-on packs' catalogs, as the tracker's are.
        const acts = resolveActs(Array.isArray(ops) ? ops : [ops], store.chatPacks());
        if (acts.dropped.length) toast('warning', `Left out: ${acts.dropped.join(', ')}`);
        const { applied, rejected } = await store.commitOps(acts.ops, 'user');
        if (rejected.length) toast('warning', rejected.map(r => r.reason).join('\n'));
        else if (!applied) toast('info', 'Nothing changed');
    } catch (e) {
        toast('error', e.message);
    }
    refresh();
}

async function onChange(e) {
    const el = e.target;
    if (el.dataset.cnDir) {
        const k = el.dataset.cnDir;
        dir[k] = el.value;
        if (k === 'view' || k === 'focus') { buildPicture(); refresh(); }
        return;
    }
    if (el.dataset.style) {
        const k = el.dataset.style;
        let v = store.chatStyle();
        if (k === 'preset') v = applyPreset(v, el.value);
        else {
            v[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
            if (['min', 'max', 'pmin', 'pmax', 'dialogue', 'description', 'emotion', 'pace', 'initiative'].includes(k)) v.preset = 'Custom';
        }
        await store.setChatStyle(v);
        window.dispatchEvent(new Event('cn:changed'));
        return refresh();
    }
    if (actsChange(el)) return;
    const so = stanceChangeOp(el, store.current().state);
    if (so) return commit(so);
    if (authorChange(el)) return;
    if (await packsChange(el, { confirmBox, toast, refresh })) return;
    if (el.matches('[data-cn-share-world]')) {
        await store.setShareWorld(el.checked);
        await publishWorld();
        toast('success', el.checked ? 'This chat now shares its changes with the world' : 'This chat no longer shares with the world; its changes were taken out');
        window.dispatchEvent(new Event('cn:changed'));
        return refresh();
    }
    if (el.matches('[data-cn-import]')) return importCampaign(el);
    if (el.matches('[data-cn-import-save]')) return importSave(el);
    if (el.matches('[data-cn-outlet]')) {
        const k = el.dataset.k, v = el.value;
        const op = { op: 'outlet.set', outlet: el.dataset.cnOutlet };
        if (k === 'price') op.priceCents = Math.round(+v * 100);
        else if (k === 'subPrice') op.subPriceCents = Math.round(+v * 100);
        else if (k === 'autoPromote') op.autoPromote = v.split(',').map(x => x.trim()).filter(Boolean);
        else if (k === 'handle' || k === 'payoutAccount') op[k] = v;
        else op[k] = +v;
        return commit(op);
    }
    if (el.matches('[data-cn-cycle]')) return commit({ op: 'cycle.set', cycle: el.dataset.cnCycle, day1: el.value ? `${el.value}T00:00:00` : null });
    if (el.matches('[data-cn-metric]')) return commit({ op: 'outlet.metric', outlet: el.dataset.cnMetric, key: el.dataset.k, value: +el.value });
    if (el.matches('[data-cn-stage]')) return commit({ op: 'project.set', project: el.dataset.cnStage, stage: el.value });
    if (el.matches('[data-cn-pdeal]')) return commit({ op: 'project.set', project: el.dataset.cnPdeal, deal: el.value || null });
    if (el.matches('[data-cn-answer]')) {
        const v = el.value;
        return commit(v === 'withdrawn'
            ? { op: 'deal.withdraw', deal: el.dataset.cnAnswer, who: el.dataset.who }
            : { op: 'deal.respond', deal: el.dataset.cnAnswer, who: el.dataset.who, answer: v });
    }
    if (el.matches('[data-cn-holder]')) {
        const [type, ref] = el.value.split(':');
        return commit({ op: 'item.move', item: el.dataset.cnHolder, ...(type === 'worn' ? { wornBy: ref } : type === 'carried' ? { carriedBy: ref } : type === 'place' ? { at: ref } : { nowhere: true }) });
    }
    if (!el.dataset.op || !el.dataset.field) return;
    const op = JSON.parse(el.dataset.op);
    let v = el.type === 'checkbox' ? el.checked : el.value;
    if (el.dataset.num) v = Number(v);
    if (el.dataset.dollars) v = Math.round(parseFloat(v) * 100);
    op[el.dataset.field] = v;
    if (op.op === 'char.move' && !v) op.to = null;
    await commit(op);
}

function buildPicture() {
    const d = store.current();
    if (!d) return;
    const r = directScene(d.state, { view: dir.view, focus: dir.focus || null, direction: dir.direction });
    Object.assign(dir, { prompt: r.prompt, negative: r.negative, size: r.width ? [r.width, r.height] : null, warnings: r.warnings });
}

async function renderPicture() {
    if (!dir.prompt.trim() || dir.busy) return;
    dir.busy = true;
    refresh();
    try {
        const cmd = imagineCommand({ prompt: dir.prompt, negative: dir.negative, width: dir.size?.[0], height: dir.size?.[1] });
        const r = await store.ctx().executeSlashCommandsWithOptions(cmd, { handleParserErrors: true, handleExecutionErrors: true, source: 'continuum-next' });
        if (r?.isError) toast('error', `Image Generation failed: ${r.errorMessage ?? 'unknown error'}`);
        else if (!r?.pipe) toast('warning', 'Image Generation returned no picture. Check its settings and the ComfyUI server.');
    } catch (err) {
        toast('error', `Image Generation failed: ${err?.message ?? err}`);
    } finally {
        dir.busy = false;
        refresh();
    }
}

async function onClick(e) {
    const t = e.target.closest('[data-cn]');
    if (!t) return;
    e.preventDefault();
    if (await authorClick(t)) return;
    if (healthClick(t)) { toast('success', 'Time-jump limit is back to 24 hours'); return refresh(); }
    if (await packsClick(t, { confirmBox, toast, refresh })) return;
    const m = store.meta();
    switch (t.dataset.cn) {
        case 'close': return toggle(false);
        case 'tab': tab = t.dataset.tab; return refresh();
        case 'dir-build': buildPicture(); return refresh();
        case 'continue-new': return runContinue();
        case 'handoff-stop': if (m?.handoff) { m.handoff.retired = Date.now(); await store.save(); } return refresh();
        case 'dir-render': return renderPicture();
        case 'dir-copy': {
            try { await navigator.clipboard.writeText(dir.prompt); toast('success', 'Prompt copied'); } catch { toast('warning', 'Copy is blocked here; select the text and copy it by hand'); }
            return;
        }
        case 'op': return commit(JSON.parse(t.dataset.op));
        // v0.66: the date-time box changes nothing until Set time; it used to set the clock on
        // every hour or minute change, so fixing a time took several jumps (some backward).
        case 'clock-set': {
            const v = t.parentElement?.querySelector('[data-cn-clock]')?.value;
            if (!v) return toast('warning', 'Pick a date and time first');
            return commit({ op: 'clock.set', time: v });
        }
        case 'fan-show': {
            const ta = document.getElementById('send_textarea');
            const s = store.current()?.state;
            if (!ta || !s) return;
            try {
                const { line, op } = showLine(s, t.dataset.id);
                registerDealt(line, op);
                ta.value = appendLine(ta.value, line);
                ta.dispatchEvent(new Event('input', { bubbles: true }));
                toast('info', 'Added to your message. Send it and they will see it in full.');
            } catch (e) { toast('warning', e.message); }
            return;
        }
        case 'summarize': {
            refresh();
            const n = await maintainChapters({ maxJobs: 12, force: true });
            toast(n ? 'success' : 'info', n ? `${n} summary block(s) written` : 'Nothing to summarize yet (the newest messages are always kept as they are)');
            return refresh();
        }
        case 'chapter-remove': {
            const chat = store.ctx().chat || [];
            const keep = validChapters(m.chapters, chat);
            keep.splice(Number(t.dataset.i), 1);
            m.chapters = keep;
            await store.save();
            return refresh();
        }
        case 'retrack': {
            const r = await track(Number(t.dataset.i), { force: true });
            if (r?.failed) toast('warning', `Nothing changed: the model's answer could not be read (${r.error}).`);
            else if (r) toast('success', `${r.applied} change(s) tracked${r.review ? `, ${r.review} to review` : ''}`);
            return refresh();
        }
        case 'review-apply': {
            const i = Number(t.dataset.i);
            let op;
            try { op = JSON.parse(root.querySelector(`[data-review-json="${i}"]`).value); } catch { return toast('error', 'That is not valid JSON'); }
            const item = m.review[i];
            const chat = store.ctx().chat || [];
            const idx = chat.findIndex(x => store.messageKeyOf(x) === item.key);
            const res = await store.commitOps(Array.isArray(op) ? op : [op], 'user', idx >= 0 ? idx : store.lastIndex());
            if (res.rejected.length) return toast('warning', res.rejected[0].reason);
            m.review.splice(i, 1);
            await store.save();
            return refresh();
        }
        case 'review-dismiss':
            m.review.splice(Number(t.dataset.i), 1);
            await store.save();
            return refresh();
        case 'lost-restore': {
            const res = await store.restoreLost(Number(t.dataset.i));
            if (res.rejected.length) toast('warning', `${res.applied} restored; not restored: ${res.rejected[0].reason}`);
            else toast('success', `${res.applied} restored`);
            window.dispatchEvent(new Event('cn:changed'));
            return refresh();
        }
        case 'repair-undo': {
            // v0.97: put the reply back as the model wrote it; the slip then corrects the next reply.
            const chat = store.ctx().chat || [];
            const i = chat.findIndex(x => x && store.messageKeyOf(x) === t.dataset.key);
            const turn = m.turns[t.dataset.key];
            if (i < 0 || !turn?.orig) return refresh();
            const orig = turn.orig;
            for (const o of turn.ops) if (o.op === 'slip.add') delete o.fixed;
            delete turn.orig; delete turn.repairs;
            await store.replaceMessageText(i, orig);
            await store.save();
            toast('success', 'Reply put back as written');
            return refresh();
        }
        case 'lost-dismiss':
            await store.dismissLost(Number(t.dataset.i));
            return refresh();
        case 'review-clear':
            m.review = [];
            await store.save();
            return refresh();
        case 'raw-apply': {
            let op;
            try { op = JSON.parse(root.querySelector('[data-cn-raw]').value); } catch { return toast('error', 'That is not valid JSON'); }
            return commit(op);
        }
        case 'enable': {
            const id = root.querySelector('[data-cn-campaign]')?.value;
            // A campaign with a cast (v0.65) opens the Customize screen first; Start turns the chat on.
            let found = null;
            try { if (id) found = library.playable(id); } catch { /* enableChat reports it */ }
            if (found?.cast) return openCustomize(found, picks => startCastChat(found, picks, p => enableChat(id, p, { throwErrors: true }),
                { onStep: t => toast('info', t, { timeOut: 2500 }) }));
            return enableChat(id);
        }
        case 'disable': await store.disable(); store.invalidate(); window.dispatchEvent(new Event('cn:changed')); return refresh();
        case 'reenable': await store.reenable(); store.invalidate(); window.dispatchEvent(new Event('cn:changed')); return refresh();
        case 'forget': {
            if (!(await confirmBox('Delete all Continuum Next data from this chat? The chat itself is not changed.'))) return;
            await store.forget(); store.invalidate(); window.dispatchEvent(new Event('cn:changed')); return refresh();
        }
        case 'refresh-campaign': {
            try {
                await library.sync();
                await store.refreshCampaign(library.playable(store.current().state.campaign.id));
                window.dispatchEvent(new Event('cn:changed'));
                toast('success', `Rules and buttons updated (${store.current().state.campaign?.version ?? 'campaign'})`);
            } catch (e) { toast('error', e.message); }
            return refresh();
        }
        case 'lib-remove': await library.remove(t.dataset.id); return refresh();
        case 'lib-sync': await library.sync(); return refresh();
        case 'export': return exportSave();
        case 'world-load': await loadWorld({ force: true }); return refresh();
        case 'world-publish': await publishWorld(); return refresh();
    }
}

export async function confirmBox(text) {
    const c = store.ctx();
    if (typeof c.callGenericPopup === 'function' && c.POPUP_TYPE) return !!(await c.callGenericPopup(esc(text), c.POPUP_TYPE.CONFIRM));
    return window.confirm(text);
}

document.addEventListener('submit', async e => {
    const form = e.target;
    if (!root || !root.contains(form) || !form.dataset.form) return;
    e.preventDefault();
    const op = buildFromForm(form);
    if (op) await commit(op);
});

async function enableChat(campaignId, picks, { throwErrors = false } = {}) {
    try {
        let base, campaign = null, packs = {};
        if (campaignId) {
            // A tab left open keeps the library it loaded with: check the server for newer versions first (v0.45).
            await library.sync();
            const found = library.playable(campaignId);
            if (!found) throw new Error('Campaign not found in library');
            // A campaign with a cast (v0.65) is filled in with the player's picks (its defaults for now).
            const c = found.cast ? castCampaign(found, picks) : found;
            base = buildBase(c);
            // v0.67: the notes come with the packs' notes merged in (they were missing until the next campaign update).
            const w = withPacks(c);
            campaign = { id: c.id, title: c.title, version: c.version, actions: c.actions || [], extractionNotes: w.extractionNotes || '', promptNotes: w.promptNotes || '', style: c.style || null, dashboard: c.dashboard || null };
            packs = seedPacks(c);
        }
        await store.enable({ base, campaign, packs });
        store.invalidate();
        window.dispatchEvent(new Event('cn:changed'));
        toast('success', 'Continuum Next is on for this chat');
        tab = 'scene';
    } catch (e) {
        if (throwErrors) { refresh(); throw e; }
        toast('error', e.message);
    }
    refresh();
}

async function readFile(input) {
    const f = input.files?.[0];
    input.value = '';
    if (!f) return null;
    return JSON.parse(await f.text());
}

async function importCampaign(input) {
    try {
        const file = await readFile(input);
        if (!file) return;
        const { worlds, campaigns, packs } = unpackFile(file);
        for (const p of packs) {
            const errs = checkPack(p);
            if (errs.length) throw new Error(`${p.title ?? 'Pack'}: ${errs.join('\n')}`);
        }
        for (const w of worlds) {
            const errs = checkWorld(w);
            if (errs.length) throw new Error(`${w.title ?? 'World'}: ${errs.join('\n')}`);
        }
        for (const c of campaigns) {
            const errs = checkCampaign(c);
            if (errs.length) throw new Error(errs.join('\n'));
            // Check the whole starting world, using a world from this file or the library.
            const wid = c.world ? (c.world.id ?? c.world) : null;
            buildBase(composeCampaign(c, wid ? (worlds.find(w => w.id === wid) ?? library.world(wid)) : null));
        }
        const replacing = [...worlds.filter(w => library.world(w.id)), ...campaigns.filter(c => library.get(c.id)), ...packs.filter(p => library.pack(p.id))];
        if (replacing.length && !(await confirmBox(`Replace the library copy of ${replacing.map(x => x.title).join(', ')}? Chats already using it keep their own copy until you press "Update from library" in them.`))) return;
        for (const x of [...worlds, ...packs, ...campaigns]) await library.put(x);
        toast('success', `Imported ${[...worlds, ...packs, ...campaigns].map(x => `${x.title} ${x.version}`).join(', ')}`);
    } catch (e) {
        toast('error', `Import failed: ${e.message}`, { timeOut: 15000 });
    }
    refresh();
}

function exportSave() {
    const m = store.meta();
    const blob = new Blob([JSON.stringify({ format: 'continuum-next/save@1', exportedAt: new Date().toISOString(), data: m }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `continuum-next-${(store.current()?.state.campaign?.id || 'chat')}-${Date.now()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function importSave(input) {
    try {
        const j = await readFile(input);
        if (!j) return;
        if (j.format !== 'continuum-next/save@1' || !j.data?.base) throw new Error('Not a Continuum Next state export');
        if (store.meta() && !(await confirmBox('Replace this chat\'s Continuum Next state with the imported one?'))) return;
        store.ctx().chatMetadata[store.META_KEY] = { ...j.data, enabled: true };
        store.invalidate();
        await store.save();
        window.dispatchEvent(new Event('cn:changed'));
        toast('success', 'State imported');
    } catch (e) {
        toast('error', `Import failed: ${e.message}`);
    }
    refresh();
}

