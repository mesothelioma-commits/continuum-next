// The Customize screen (v0.65): before a campaign with a cast starts, the player picks a pairing,
// which lead they play, and customizes both leads within what the campaign allows. Phone first.
// It only builds the picks; starting the chat is the caller's job.

import * as store from '../store.js';
import { castFields, cleanPicks, pairingNames, playableRoles, profileFrom, PRONOUN_CHOICES, TABS, versionFor, withProfile } from '../cast.js';

let root = null;
let cur = null; // { campaign, cast, picks, role, tab, onStart, busy }

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TAB_LABEL = { identity: 'Identity', look: 'Look', body: 'Body', personality: 'Personality', skills: 'Skills', preferences: 'Preferences' };
const BUILTIN_TAB = { name: 'identity', age: 'identity', pronouns: 'identity' };
const tabOf = f => f.tab ?? BUILTIN_TAB[f.id] ?? 'identity';

// Solid colors and sizes from the screen: SillyTavern's <html> has a transform and 0 px height,
// so "inset: 0" would collapse the window.
const CSS = `
.cn-cz { position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; height: 100dvh; z-index: 29995; display: flex; flex-direction: column;
  background: #120E10; color: #FFF4E4; font-family: Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; font-size: 15px; line-height: 1.4;
  isolation: isolate; overscroll-behavior: contain; -webkit-tap-highlight-color: transparent; }
.cn-cz[hidden] { display: none; }
.cn-cz * { box-sizing: border-box; font-style: normal; }
.cn-cz button, .cn-cz input, .cn-cz select, .cn-cz textarea { font: inherit; color: inherit; }
.cn-cz button { cursor: pointer; }
.cn-cz :focus-visible { outline: 2px solid #FFE0A5; outline-offset: 2px; }
.cn-cz-head { display: flex; align-items: center; gap: 10px; padding: 10px 14px; padding-top: max(10px, env(safe-area-inset-top)); border-bottom: 1px solid #2A2225; }
.cn-cz-head div { flex: 1; min-width: 0; }
.cn-cz-head b { display: block; font-size: 11px; letter-spacing: .22em; color: #F8CF88; font-weight: 800; }
.cn-cz-head span { display: block; font-size: 13px; color: #CDBFAE; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cn-cz-x { width: 44px; height: 44px; border-radius: 22px; border: 1px solid #3A3134; background: #1A1517; display: grid; place-items: center; font-size: 20px; }
.cn-cz-body { flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; padding: 12px 14px 24px; }
.cn-cz-wrap { max-width: 760px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
.cn-cz-card { background: #1A1517; border: 1px solid #2E2629; border-radius: 18px; padding: 14px; }
.cn-cz h3 { margin: 0 0 10px; font-size: 11px; letter-spacing: .18em; color: #F8CF88; font-weight: 800; text-transform: uppercase; }
.cn-cz-opts { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
.cn-cz-opt { min-height: 56px; padding: 10px 12px; border-radius: 14px; border: 1px solid #3A3134; background: #221B1E; text-align: left; display: flex; flex-direction: column; justify-content: center; }
.cn-cz-opt b { font-size: 15px; }
.cn-cz-opt small { color: #CDBFAE; font-size: 13px; }
.cn-cz-opt.on { border-color: #F8CF88; background: #2C2219; box-shadow: inset 0 0 0 1px #F8CF88; }
.cn-cz-chips { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 2px; scrollbar-width: none; }
.cn-cz-chip { flex: none; height: 40px; padding: 0 14px; border-radius: 20px; border: 1px solid #3A3134; background: #1A1517; font-weight: 600; font-size: 14px; white-space: nowrap; }
.cn-cz-chip.on { border-color: #F8CF88; color: #F8CF88; background: #2C2219; }
.cn-cz-chip i { font-size: 11px; margin-left: 6px; padding: 2px 7px; border-radius: 10px; background: #F8CF88; color: #1A1517; font-weight: 800; }
.cn-cz-fields { display: flex; flex-direction: column; gap: 12px; }
.cn-cz-f label { display: block; font-size: 13px; font-weight: 700; color: #E9DCCB; margin-bottom: 4px; }
.cn-cz-f small { display: block; font-size: 12px; color: #A99C8C; margin-top: 3px; }
.cn-cz-f input[type=text], .cn-cz-f input[type=number], .cn-cz-f select, .cn-cz-f textarea { width: 100%; min-height: 46px; padding: 10px 12px; border-radius: 12px; border: 1px solid #3A3134; background: #120E10; font-size: 16px; }
.cn-cz-f textarea { min-height: 92px; resize: vertical; }
.cn-cz-lock { min-height: 46px; padding: 10px 12px; border-radius: 12px; border: 1px dashed #3A3134; color: #CDBFAE; display: flex; gap: 8px; align-items: center; }
.cn-cz-tog { display: flex; align-items: center; gap: 10px; min-height: 46px; }
.cn-cz-tog input { width: 24px; height: 24px; accent-color: #F8CF88; }
.cn-cz-prof { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.cn-cz-prof select { flex: 1; min-width: 160px; min-height: 44px; border-radius: 12px; border: 1px solid #3A3134; background: #120E10; padding: 0 10px; }
.cn-cz-btn { min-height: 44px; padding: 0 16px; border-radius: 22px; border: 1px solid #3A3134; background: #221B1E; font-weight: 600; }
.cn-cz-foot { display: flex; gap: 10px; padding: 10px 14px; padding-bottom: max(10px, env(safe-area-inset-bottom)); border-top: 1px solid #2A2225; background: #161113; }
.cn-cz-foot .cn-cz-btn { flex: 1; max-width: 220px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cn-cz .cn-cz-go { flex: 2 !important; max-width: none !important; border: none !important; background: linear-gradient(180deg, #FFE0A5, #E9B866) !important; color: #2A1D0E; font-weight: 800 !important; font-size: 16px; }
.cn-cz .cn-cz-go[disabled] { opacity: .6; }
.cn-cz-note { color: #CDBFAE; font-size: 13px; margin: 0; }
`;

function addStyle() {
    let el = document.getElementById('cn-cz-style');
    if (!el) { el = document.createElement('style'); el.id = 'cn-cz-style'; document.head.appendChild(el); }
    if (el.textContent !== CSS) el.textContent = CSS;
}

const profiles = () => store.settings().castProfiles ?? [];

/**
 * Open the screen for a campaign with a cast. onStart(picks) is called when the player presses
 * Start; the screen closes once it resolves.
 */
export function openCustomize(campaign, onStart) {
    addStyle();
    if (!root) {
        root = document.createElement('div');
        root.className = 'cn-cz';
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-label', 'Customize the story');
        Object.assign(root.style, { position: 'fixed', zIndex: '29995', background: '#120E10' });
        document.body.appendChild(root);
        root.addEventListener('click', onClick);
        root.addEventListener('input', onInput);
        root.addEventListener('change', onChange);
    }
    const picks = cleanPicks(campaign.cast, {});
    cur = { campaign, cast: campaign.cast, picks, role: picks.player, tab: null, onStart, busy: false };
    root.hidden = false;
    render();
}

export function closeCustomize() {
    if (root) root.hidden = true;
    cur = null;
}

function render() {
    const { cast, campaign, picks } = cur;
    const fields = castFields(cast, picks);
    const roles = cast.roles;
    const mine = fields.filter(f => f.role === cur.role);
    const tabs = TABS.filter(t => mine.some(f => tabOf(f) === t));
    if (!tabs.includes(cur.tab)) cur.tab = tabs[0] ?? null;
    const nameOf = r => fields.find(f => f.role === r.id && f.id === 'name')?.value ?? versionFor(cast, picks, r.id)?.name;
    const pairings = cast.pairings ?? [];
    const play = playableRoles(cast);
    const v = versionFor(cast, picks, cur.role);
    const saved = profiles().filter(p => p.campaign === campaign.id && p.role === cur.role && p.version === v?.id);
    const scroll = root.querySelector('.cn-cz-body')?.scrollTop ?? 0;
    root.innerHTML = `
      <div class="cn-cz-head"><div><b>CUSTOMIZE</b><span>${esc(campaign.title)}</span></div>
        <button class="cn-cz-x" data-cz="close" aria-label="Close without starting">✕</button></div>
      <div class="cn-cz-body"><div class="cn-cz-wrap">
        <p class="cn-cz-note">Choose who is in the story and make them yours. This is set once, before the story starts.</p>
        ${pairings.length > 1 ? `<div class="cn-cz-card"><h3>Who's in the story</h3><div class="cn-cz-opts">
          ${pairings.map(p => `<button class="cn-cz-opt${p.id === picks.pairing ? ' on' : ''}" data-cz="pairing" data-id="${esc(p.id)}" aria-pressed="${p.id === picks.pairing}"><b>${esc(p.label)}</b><small>${esc(pairingNames(cast, p.id))}</small></button>`).join('')}
        </div></div>` : ''}
        ${play.length > 1 ? `<div class="cn-cz-card"><h3>You play</h3><div class="cn-cz-opts">
          ${play.map(r => `<button class="cn-cz-opt${r.id === picks.player ? ' on' : ''}" data-cz="player" data-id="${esc(r.id)}" aria-pressed="${r.id === picks.player}"><b data-cz-name="${esc(r.id)}">${esc(nameOf(r))}</b><small>${esc(r.label ?? '')}</small></button>`).join('')}
        </div><p class="cn-cz-note" style="margin-top:8px">The story plays the other.</p></div>` : ''}
        <div class="cn-cz-card">
          <div class="cn-cz-chips" role="tablist" aria-label="Characters">${roles.map(r => `<button class="cn-cz-chip${r.id === cur.role ? ' on' : ''}" role="tab" aria-selected="${r.id === cur.role}" data-cz="role" data-id="${esc(r.id)}"><span data-cz-name="${esc(r.id)}">${esc(nameOf(r))}</span>${r.id === picks.player ? '<i>YOU</i>' : ''}</button>`).join('')}</div>
          ${tabs.length > 1 ? `<div class="cn-cz-chips" role="tablist" aria-label="Sections" style="margin-top:10px">${tabs.map(t => `<button class="cn-cz-chip${t === cur.tab ? ' on' : ''}" role="tab" aria-selected="${t === cur.tab}" data-cz="tab" data-id="${t}">${TAB_LABEL[t]}</button>`).join('')}</div>` : ''}
          <div class="cn-cz-fields" style="margin-top:14px">${mine.filter(f => tabOf(f) === cur.tab).map(fieldHtml).join('') || '<p class="cn-cz-note">The campaign sets this character as written.</p>'}</div>
        </div>
        ${mine.some(f => f.mark !== 'locked') ? `<div class="cn-cz-card"><h3>Saved profiles</h3><div class="cn-cz-prof">
          ${saved.length ? `<select data-cz-load aria-label="Load a saved profile"><option value="">Load a saved ${esc(v?.name ?? '')}…</option>${saved.map((p, i) => `<option value="${i}">${esc(p.name)}</option>`).join('')}</select>` : ''}
          <button class="cn-cz-btn" data-cz="save-profile">Save as profile</button>
          ${saved.length ? '<button class="cn-cz-btn" data-cz="del-profile">Delete…</button>' : ''}
        </div><p class="cn-cz-note" style="margin-top:8px">A profile keeps this character's changes for your next story with this campaign.</p></div>` : ''}
      </div></div>
      <div class="cn-cz-foot"><button class="cn-cz-btn" data-cz="reset" title="Put this character back as the campaign wrote them">Reset</button>
        <button class="cn-cz-btn cn-cz-go" data-cz="start" ${cur.busy ? 'disabled' : ''}>${cur.busy ? 'Starting…' : 'Start the story'}</button></div>`;
    const body = root.querySelector('.cn-cz-body');
    if (body) body.scrollTop = scroll;
}

function fieldHtml(f) {
    const id = `cn-cz-${f.key.replace(/\W/g, '-')}`;
    const label = esc(f.label ?? ({ name: 'Name', age: 'Age', pronouns: 'Pronouns' }[f.id] ?? f.id));
    const hint = f.hint ? `<small>${esc(f.hint)}</small>` : '';
    const shown = v => (f.kind === 'toggle' ? (v ? 'Yes' : 'No') : String(v ?? '') || '—');
    if (f.mark === 'locked') return `<div class="cn-cz-f"><label>${label}</label><div class="cn-cz-lock"><span aria-hidden="true">🔒</span><span>${esc(shown(f.value))}</span></div><small>Set by the campaign.</small></div>`;
    const data = `id="${id}" data-cz-field="${esc(f.key)}"`;
    const opts = f.id === 'pronouns' && f.mark !== 'choice' ? PRONOUN_CHOICES : f.options;
    if (f.mark === 'choice' || f.id === 'pronouns') {
        return `<div class="cn-cz-f"><label for="${id}">${label}</label><select ${data}>${(opts ?? []).map(o => { const val = o?.value ?? o; return `<option value="${esc(val)}"${val === f.value ? ' selected' : ''}>${esc(o?.label ?? val)}</option>`; }).join('')}</select>${hint}</div>`;
    }
    if (f.kind === 'toggle') return `<div class="cn-cz-f"><div class="cn-cz-tog"><input type="checkbox" ${data}${f.value ? ' checked' : ''}><label for="${id}" style="margin:0">${label}</label></div>${hint}</div>`;
    if (f.mark === 'range' || f.kind === 'number' || f.id === 'age') {
        const range = f.mark === 'range' ? `<small>${f.min}–${f.max}${f.unit ? ` ${esc(f.unit)}` : ''}</small>` : '';
        return `<div class="cn-cz-f"><label for="${id}">${label}</label><input type="number" inputmode="decimal" ${data} value="${esc(f.value)}"${f.mark === 'range' ? ` min="${f.min}" max="${f.max}"` : ''}>${range}${hint}</div>`;
    }
    if (f.kind === 'long') return `<div class="cn-cz-f"><label for="${id}">${label}</label><textarea ${data} rows="3">${esc(f.value)}</textarea>${hint}</div>`;
    return `<div class="cn-cz-f"><label for="${id}">${label}</label><input type="text" ${data} value="${esc(f.value)}" maxlength="${f.id === 'name' ? 80 : 400}" autocomplete="off">${hint}</div>`;
}

function setValue(key, raw, f) {
    cur.picks.values = { ...cur.picks.values, [key]: f?.kind === 'toggle' ? !!raw : raw };
}

function onInput(e) {
    const el = e.target.closest('[data-cz-field]');
    if (!el || el.type === 'checkbox' || el.tagName === 'SELECT') return;
    // Typing never redraws (the field keeps focus, and a redraw on blur would eat the next tap);
    // a new name is written into the chips and buttons that show it.
    setValue(el.dataset.czField, el.value);
    const [role, id] = el.dataset.czField.split('.');
    if (id === 'name') {
        const name = el.value.trim() || versionFor(cur.cast, cur.picks, role)?.name;
        root.querySelectorAll(`[data-cz-name="${role}"]`).forEach(n => { n.textContent = name; });
    }
}

function onChange(e) {
    const el = e.target;
    if (el.matches('[data-cz-load]')) {
        const v = versionFor(cur.cast, cur.picks, cur.role);
        const p = profiles().filter(x => x.campaign === cur.campaign.id && x.role === cur.role && x.version === v?.id)[Number(el.value)];
        if (p) { cur.picks = withProfile(cur.cast, cur.picks, p); globalThis.toastr?.success(`Loaded ${p.name}`, '', { timeOut: 1500 }); }
        return render();
    }
    if (!el.matches('[data-cz-field]') || !(el.tagName === 'SELECT' || el.type === 'checkbox')) return;
    const f = castFields(cur.cast, cur.picks).find(x => x.key === el.dataset.czField);
    setValue(el.dataset.czField, el.type === 'checkbox' ? el.checked : el.value, f);
    render();
}

async function onClick(e) {
    const b = e.target.closest('[data-cz]');
    if (!b || !cur) return;
    const act = b.dataset.cz;
    if (act === 'close') return closeCustomize();
    if (act === 'pairing') {
        // A role whose version changes starts fresh: one version's looks do not carry to another.
        const before = Object.fromEntries(cur.cast.roles.map(r => [r.id, versionFor(cur.cast, cur.picks, r.id)?.id]));
        const next = cleanPicks(cur.cast, { ...cur.picks, pairing: b.dataset.id });
        const changed = cur.cast.roles.filter(r => before[r.id] !== next.versions[r.id]).map(r => `${r.id}.`);
        next.values = Object.fromEntries(Object.entries(cur.picks.values).filter(([k]) => !changed.some(c => k.startsWith(c))));
        cur.picks = next;
    }
    if (act === 'player') { cur.picks = { ...cur.picks, player: b.dataset.id }; cur.role = b.dataset.id; }
    if (act === 'role') { cur.role = b.dataset.id; cur.tab = null; }
    if (act === 'tab') cur.tab = b.dataset.id;
    if (act === 'reset') cur.picks.values = Object.fromEntries(Object.entries(cur.picks.values).filter(([k]) => !k.startsWith(`${cur.role}.`)));
    if (act === 'save-profile') {
        const p = profileFrom(cur.cast, cur.picks, cur.role, { campaign: cur.campaign.id });
        const st = store.settings();
        st.castProfiles = [...(st.castProfiles ?? []).filter(x => !(x.campaign === p.campaign && x.role === p.role && x.version === p.version && x.name === p.name)), { ...p, at: new Date().toISOString() }];
        store.saveSettings();
        globalThis.toastr?.success(`Saved ${p.name}`, '', { timeOut: 1500 });
    }
    if (act === 'del-profile') {
        const sel = root.querySelector('[data-cz-load]');
        const v = versionFor(cur.cast, cur.picks, cur.role);
        const mine = profiles().filter(x => x.campaign === cur.campaign.id && x.role === cur.role && x.version === v?.id);
        const p = mine[Number(sel?.value)];
        if (!p) { globalThis.toastr?.info('Pick the profile to delete in the list first.'); return; }
        if (!window.confirm(`Delete the saved profile "${p.name}"?`)) return;
        const st = store.settings();
        st.castProfiles = (st.castProfiles ?? []).filter(x => x !== p);
        store.saveSettings();
    }
    if (act === 'start') {
        cur.busy = true;
        render();
        try {
            await cur.onStart(cleanPicks(cur.cast, cur.picks));
            closeCustomize();
        } catch (err) {
            if (cur) { cur.busy = false; render(); }
            globalThis.toastr?.error(String(err?.message ?? err));
        }
        return;
    }
    render();
}
