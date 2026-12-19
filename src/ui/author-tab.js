// The Author tab: write or edit a campaign module, check it, save it to the library
// or download it. A draft can start blank, from a library campaign, or from this
// chat's current world. The draft is kept in the browser until it is discarded.

import * as store from '../store.js';
import { library } from '../library.js';
import { PARTS, blankCampaign, campaignFromState, tryCampaign } from '../author.js';
import { CAMPAIGN_FORMAT, composeCampaign } from '../campaign.js';
import { formatLong } from '../clock.js';
import { esc, refresh, toast, confirmBox } from './panel.js';

const KEY = 'continuumNext.authorDraft';
const JSON_FIELDS = { ops: 'Starting world (ops)', rules: 'Rules', macros: 'Happenings (macros)', capacity: 'Capacity condition', style: 'Reply style' };

let draft = null;           // the campaign being edited
let raw = {};               // JSON fields whose text does not parse yet
let check = null;           // last check result
let lastReport = null;      // what a "from this chat" load left out
let parts = Object.keys(PARTS);
let source = '';

function load() {
    if (draft) return draft;
    try { draft = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { draft = null; }
    return draft;
}
function save() {
    try { localStorage.setItem(KEY, JSON.stringify(draft)); } catch { toast('warning', 'The draft is too large to keep in this browser; download it to keep it.'); }
}
const json = v => v === undefined ? '' : JSON.stringify(v, null, 1);

function getJson(k) {
    if (k === 'ops') return draft.start?.ops ?? [];
    return draft[k];
}
function setJson(k, v) {
    if (k === 'ops') (draft.start ??= {}).ops = v ?? [];
    else if (v === undefined || v === null || (Array.isArray(v) && !v.length)) delete draft[k];
    else draft[k] = v;
}

function sourcePicker() {
    const active = store.isActive();
    const lib = library.list();
    return `
      <div class="cn-row cn-wrap">
        <select class="text_pole" data-cn-author-src>
          ${active ? `<option value="chat"${source === 'chat' ? ' selected' : ''}>This chat's world as it is now</option>` : ''}
          ${lib.map(c => `<option value="lib:${esc(c.id)}"${source === `lib:${c.id}` ? ' selected' : ''}>${esc(c.title)} ${esc(c.version)} (library)</option>`).join('')}
          <option value="blank"${source === 'blank' || (!source && !active && !lib.length) ? ' selected' : ''}>A blank campaign</option>
        </select>
        <button class="menu_button" data-cn="author-load">${draft ? 'Replace the draft' : 'Start a draft'}</button>
      </div>
      ${active ? `<details class="cn-small"><summary>What to take from this chat</summary>
        ${Object.entries(PARTS).map(([k, l]) => `<label class="cn-check"><input type="checkbox" data-cn-author-part="${k}"${parts.includes(k) ? ' checked' : ''}> ${esc(l)}</label>`).join('')}
        <p class="cn-muted">Agreements, projects, cameras, beliefs, marks, texts and orders belong to a story in progress and are never taken. Chat history is never included.</p>
      </details>` : ''}`;
}

function actionsBlock() {
    const list = draft.actions ?? [];
    return `<h4>Action buttons</h4>
      <p class="cn-small">Buttons shown above the message box. Minutes move the clock; the draft text goes into the message box; ops change the story directly (<code>{{player}}</code> is the player character).</p>
      ${list.map((a, i) => `<div class="cn-card">
        <div class="cn-row cn-wrap">
          <input class="text_pole" data-cn-author-act="${i}" data-k="label" value="${esc(a.label)}" placeholder="Label" maxlength="40" style="max-width:12em">
          <input class="text_pole" data-cn-author-act="${i}" data-k="id" value="${esc(a.id)}" placeholder="id" style="max-width:10em">
          <label class="cn-small">minutes <input class="text_pole" type="number" min="0" max="1440" data-cn-author-act="${i}" data-k="minutes" value="${esc(a.minutes ?? '')}" style="width:5em"></label>
          <button class="menu_button" data-cn="author-act-remove" data-i="${i}" title="Remove this button">✕</button>
        </div>
        <input class="text_pole" data-cn-author-act="${i}" data-k="draft" value="${esc(a.draft ?? '')}" placeholder="Text put into the message box (optional)">
        <textarea class="text_pole cn-json" data-cn-author-act="${i}" data-k="ops" placeholder='Ops, e.g. [{"op":"meter.add","meter":"energy","owner":"{{player}}","delta":10}]'>${esc(raw[`act${i}`] ?? (a.ops?.length ? json(a.ops) : ''))}</textarea>
        ${raw[`act${i}`] !== undefined ? '<div class="cn-warn">Not valid JSON yet.</div>' : ''}
      </div>`).join('')}
      <button class="menu_button" data-cn="author-act-add">Add a button</button>`;
}

function checkBlock() {
    if (!check) return '';
    if (!check.ok) return `<div class="cn-warn"><b>Problems:</b><ul>${check.errors.slice(0, 40).map(e => `<li>${esc(e)}</li>`).join('')}</ul>${check.errors.length > 40 ? `…and ${check.errors.length - 40} more` : ''}</div>`;
    const s = check.state, n = o => Object.keys(o ?? {}).length;
    const player = Object.values(s.characters).find(c => c.player);
    return `<div class="cn-ok">Ready. Starts ${esc(formatLong(s.clock.now))}${s.scene.location ? ` in ${esc(s.places[s.scene.location]?.name)}` : ''}.
      ${n(s.places)} places · ${n(s.characters)} characters${player ? ` (player: ${esc(player.name)})` : ' (no player character)'} · ${n(s.items)} items · ${n(s.meterDefs)} meters · ${n(s.accounts)} accounts · ${n(s.facts)} facts · ${(s.ruleDefs ?? []).length} rules · ${(s.macroDefs ?? []).length} happenings · ${(draft.actions ?? []).length} buttons</div>
      ${check.warnings?.length ? `<div class="cn-warn"><b>Check these buttons</b> (saving is still allowed):<ul>${check.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}`;
}

export function authorTab() {
    load();
    const intro = `<p class="cn-small">Write a campaign that anyone can import: the starting world, action buttons, rules and notes for the AI. Campaign files are data only, never code. See docs/CAMPAIGN-AUTHORING.md for every op.</p>`;
    if (!draft) return `${intro}<h4>Start from</h4>${sourcePicker()}`;
    const ops = draft.start?.ops ?? [];
    const report = lastReport ? `<details class="cn-small"><summary>Taken from the chat: ${lastReport.ops} ops</summary>
        <p>${Object.entries(lastReport.included).map(([k, v]) => `${v} ${esc(k)}`).join(' · ')}</p>
        ${Object.keys(lastReport.left).length ? `<p>Left out: ${Object.entries(lastReport.left).map(([k, v]) => `${v} ${esc(k)}`).join(' · ')}</p>` : ''}
      </details>` : '';
    const text = (k, label, { area = false, ph = '' } = {}) => area
        ? `<label class="cn-small">${label}</label><textarea class="text_pole cn-tall" data-cn-author="${k}" placeholder="${esc(ph)}">${esc(draft[k] ?? '')}</textarea>`
        : `<label class="cn-small">${label} <input class="text_pole" data-cn-author="${k}" value="${esc(draft[k] ?? '')}" placeholder="${esc(ph)}"></label>`;
    return `${intro}${report}
      <h4>Details</h4>
      <div class="cn-grid2">
        ${text('title', 'Title')}${text('id', 'Id', { ph: 'lowercase-with-dashes' })}
        ${text('version', 'Version', { ph: '1.0.0' })}${text('author', 'Author')}
      </div>
      ${text('description', 'Description (shown to players before they start)', { area: true })}
      <h4>Starting world</h4>
      <label class="cn-small">Story starts at <input class="text_pole" type="datetime-local" data-cn-author="time" value="${esc(String(draft.start?.time ?? '').slice(0, 16))}"></label>
      ${jsonArea('ops', `${ops.length} ops. Places, characters, items, meters, money and facts are all written as ops.`)}
      ${actionsBlock()}
      <h4>Notes for the AI</h4>
      ${text('promptNotes', 'Story notes (sent with every reply)', { area: true, ph: 'Tone, setting rules, what the AI should keep in mind.' })}
      ${text('extractionNotes', 'Tracking notes (sent to the tracker)', { area: true, ph: 'What to track carefully in this campaign.' })}
      <details><summary>Rules, happenings and reply style (JSON)</summary>
        ${['rules', 'macros', 'capacity', 'style'].map(k => jsonArea(k)).join('')}
      </details>
      <h4>Check and save</h4>
      <div class="cn-row cn-wrap">
        <button class="menu_button" data-cn="author-check">Check</button>
        <button class="menu_button" data-cn="author-save">Save to library</button>
        <button class="menu_button" data-cn="author-download">Download file</button>
        <button class="menu_button" data-cn="author-discard">Discard draft</button>
      </div>
      <div class="cn-author-check">${checkBlock()}</div>
      <h4>Start over from</h4>${sourcePicker()}`;
}

function jsonArea(k, note = '') {
    const bad = raw[k] !== undefined;
    return `<label class="cn-small">${JSON_FIELDS[k]}${note ? ` <span class="cn-muted">${esc(note)}</span>` : ''}</label>
      <textarea class="text_pole cn-json cn-tall" data-cn-author-json="${k}" spellcheck="false">${esc(bad ? raw[k] : json(getJson(k)))}</textarea>
      ${bad ? '<div class="cn-warn">Not valid JSON yet; this field is not saved until it is.</div>' : ''}`;
}

function runCheck() {
    const pending = Object.keys(raw);
    if (pending.length) {
        check = { ok: false, errors: pending.map(k => `${JSON_FIELDS[k] ?? `Button ${Number(k.slice(3)) + 1} ops`}: not valid JSON`) };
        return false;
    }
    if (draft.world) {
        try {
            const wid = draft.world.id ?? draft.world;
            check = tryCampaign(composeCampaign(draft, library.world(wid)));
        } catch (e) { check = { ok: false, errors: [e.message], warnings: [] }; }
    } else check = tryCampaign(draft);
    return check.ok;
}

function fileName() {
    return `${draft.id || 'campaign'}-${draft.version || '1.0.0'}.continuum.json`;
}

/** Click handler for the Author tab. Returns true when it handled the click. */
export async function authorClick(t) {
    const k = t.dataset.cn;
    if (!k?.startsWith('author-')) return false;
    load();
    switch (k) {
        case 'author-load': {
            const src = t.closest('.cn-body')?.querySelector('[data-cn-author-src]')?.value ?? 'blank';
            source = src;
            if (draft && !(await confirmBox('Replace the current draft? Download it first if you want to keep it.'))) return true;
            lastReport = null;
            if (src === 'chat') {
                const d = store.current(), m = store.meta();
                if (!d) { toast('error', 'Continuum Next is off for this chat'); return true; }
                const prev = m?.campaign;
                const r = campaignFromState(d.state, { ...(prev ?? {}), style: m?.style ?? prev?.style }, {
                    title: prev?.title ? `${prev.title} (from chat)` : 'My campaign',
                    author: '', parts,
                    description: prev?.title ? `Starts where a ${prev.title} story stood on ${formatLong(d.state.clock.now)}.` : '',
                });
                draft = r.campaign;
                lastReport = r.report;
            } else if (src.startsWith('lib:')) {
                const c = library.get(src.slice(4));
                draft = c ? structuredClone(c) : blankCampaign();
            } else draft = blankCampaign();
            raw = {};
            check = null;
            save();
            runCheck();
            break;
        }
        case 'author-check': runCheck(); break;
        case 'author-act-add': {
            const list = (draft.actions ??= []);
            let n = list.length + 1;
            while (list.some(a => a.id === `button-${n}`)) n++;
            list.push({ id: `button-${n}`, label: `Button ${n}`, draft: '' });
            save();
            break;
        }
        case 'author-act-remove': {
            const i = Number(t.dataset.i);
            draft.actions?.splice(i, 1);
            // Shift unparsed button text so it stays with its button.
            const next = {};
            for (const [rk, v] of Object.entries(raw)) {
                if (!rk.startsWith('act')) { next[rk] = v; continue; }
                const j = Number(rk.slice(3));
                if (j < i) next[rk] = v; else if (j > i) next[`act${j - 1}`] = v;
            }
            raw = next;
            save();
            break;
        }
        case 'author-save': {
            if (!runCheck()) { toast('error', 'Fix the problems shown under Check first'); break; }
            const have = library.get(draft.id);
            if (have && !(await confirmBox(`Replace ${have.title} ${have.version} in the library? Chats already using it keep their own copy.`))) break;
            await library.put(structuredClone(draft));
            toast('success', `Saved ${draft.title} ${draft.version} to the library`);
            break;
        }
        case 'author-download': {
            if (!runCheck() && !(await confirmBox('This campaign has problems (see Check). Download it anyway?'))) break;
            const blob = new Blob([JSON.stringify(draft, null, 1)], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = fileName();
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 5000);
            break;
        }
        case 'author-discard': {
            if (!(await confirmBox('Discard this draft?'))) return true;
            draft = null; raw = {}; check = null; lastReport = null;
            localStorage.removeItem(KEY);
            break;
        }
    }
    refresh();
    return true;
}

/** Change handler. Returns true when it handled the event. */
export function authorChange(el) {
    if (el.matches('[data-cn-author-part]')) {
        const k = el.dataset.cnAuthorPart;
        parts = el.checked ? [...new Set([...parts, k])] : parts.filter(p => p !== k);
        return true;
    }
    if (el.matches('[data-cn-author-src]')) { source = el.value; return true; }
    if (!load()) return false;
    const before = JSON.stringify(Object.keys(raw));
    if (el.dataset.cnAuthor) {
        const k = el.dataset.cnAuthor;
        if (k === 'time') (draft.start ??= {}).time = el.value;
        else if (el.value === '' && !['title', 'id', 'version'].includes(k)) delete draft[k];
        else draft[k] = el.value;
        draft.format = CAMPAIGN_FORMAT;
    } else if (el.dataset.cnAuthorJson) {
        const k = el.dataset.cnAuthorJson;
        const txt = el.value.trim();
        try {
            setJson(k, txt ? JSON.parse(txt) : undefined);
            delete raw[k];
        } catch { raw[k] = el.value; }
    } else if (el.dataset.cnAuthorAct !== undefined) {
        const i = Number(el.dataset.cnAuthorAct), k = el.dataset.k;
        const a = draft.actions?.[i];
        if (!a) return true;
        if (k === 'ops') {
            const txt = el.value.trim();
            try { const v = txt ? JSON.parse(txt) : []; if (v.length) a.ops = v; else delete a.ops; delete raw[`act${i}`]; } catch { raw[`act${i}`] = el.value; }
        } else if (k === 'minutes') { if (el.value === '') delete a.minutes; else a.minutes = Number(el.value); }
        else a[k] = el.value;
    } else return false;
    check = null;
    save();
    // Redraw only when a warning appears or goes; otherwise a redraw would swallow the click that ended the edit.
    if (before !== JSON.stringify(Object.keys(raw))) refresh();
    else el.closest('.cn-body')?.querySelector('.cn-author-check')?.replaceChildren();
    return true;
}

export const _test = { reset: () => { draft = null; raw = {}; check = null; lastReport = null; } };
