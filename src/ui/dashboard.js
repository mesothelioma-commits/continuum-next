// The dashboard overlay: a full-screen window over SillyTavern with the story's tiles
// (time and place, countdown, objective, the main character, latest message, studio, actions).
// It reads state through src/dashboard.js and changes the story only through existing paths
// (campaign actions go into the message box; the fan desk and the side panel open as usual).

import * as store from '../store.js';
import { library } from '../library.js';
import { TILES, columns, latestModel, recentModel, layoutFor, moveTile, nextModel, objectiveModel, portraitModel, sceneModel, studioModel, tileOrder, toggleTile } from '../dashboard.js';
import { addAction } from './actionbar.js';
import { fanCount, openDesk } from './fandesk.js';
import { toggle as togglePanel } from './panel.js';

let root = null;
let editing = false;
let layout = 'front';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = c => `$${(Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: Math.abs(c) % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
// Picture paths are checked by the campaign check (file names and folder paths only); escaped again here.
const bg = (src, shade) => (src ? ` style="background-image:${shade},url('${esc(src)}')"` : '');

const ICON = {
    home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>',
    fans: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
    panel: '<path d="M4 4h16v16H4zM14 4v16"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    up: '<path d="M6 15l6-6 6 6"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    rain: '<path d="M7 16a4 4 0 0 1 .5-8A5.5 5.5 0 0 1 18 9a3.5 3.5 0 0 1 0 7zM9 19l-1 2M13 19l-1 2M17 19l-1 2"/>',
};
const icon = (n, size = 22) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`;

// Kept here rather than in style.css: the module path carries the version, so a phone with an
// old stylesheet still gets these. Sized from the screen and painted in solid colors: SillyTavern's
// <html> has a transform and is 0 px tall, so "inset: 0" would collapse the window.
const CSS = `
.cn-dash { position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; height: 100dvh; z-index: 29990; /* the fan desk (30000) opens on top */ display: flex; flex-direction: column;
  background: #120E10; color: #FFF4E4; font-family: Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; font-size: 15px; line-height: 1.4;
  isolation: isolate; overscroll-behavior: contain; -webkit-tap-highlight-color: transparent; }
.cn-dash[hidden] { display: none; }
.cn-dash * { box-sizing: border-box; }
.cn-dash button { font: inherit; color: inherit; cursor: pointer; }
.cn-dash, .cn-dash * { font-style: normal; }
.cn-dash button:focus-visible { outline: 2px solid #FFE0A5; outline-offset: 3px; }
.cn-dash-head { display: flex; align-items: center; gap: 10px; padding: 10px 14px; padding-top: max(10px, env(safe-area-inset-top)); }
.cn-dash-brand { flex: 1; min-width: 0; }
.cn-dash-brand b { display: block; font-size: 11px; letter-spacing: .22em; color: #F8CF88; font-weight: 800; }
.cn-dash-brand span { display: block; font-size: 13px; color: #CDBFAE; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cn-dash-iconbtn { width: 44px; height: 44px; border-radius: 22px; border: 1px solid #3A3134; background: #1A1517; display: grid; place-items: center; }
.cn-dash-iconbtn.on { border-color: #F8CF88; color: #F8CF88; }
.cn-dash-tabs { display: flex; gap: 6px; }
.cn-dash-tab { height: 40px; padding: 0 14px; border-radius: 20px; border: 1px solid #3A3134; background: #1A1517; display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 14px; }
.cn-dash-body { flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; padding: 4px 14px 16px; }
.cn-dash-col { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.cn-dash-grid { display: grid; gap: 14px; height: 100%; }
.cn-dash-open .cn-dash-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr) minmax(0, 1fr); }
.cn-dash-desk .cn-dash-grid { grid-template-columns: 300px minmax(0, 1fr) 340px; }
.cn-dash-grid > .cn-dash-col { overflow-y: auto; }
.cn-tile { flex-shrink: 0; position: relative; border-radius: 22px; border: 1px solid #3A3134; background: #1A1517; padding: 14px 16px; overflow: hidden;
  background-size: cover; background-position: center; box-shadow: 0 10px 24px -16px #000; }
button.cn-tile { text-align: left; width: 100%; display: block; }
.cn-tile:active { filter: brightness(.94); }
.cn-kicker { font-size: 11px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; color: #F8CF88; }
.cn-muted { color: #CDBFAE; font-size: 13px; }
.cn-scene { min-height: 168px; display: flex; flex-direction: column; justify-content: flex-end; background-color: #101720; background-position: 70% center; }
.cn-scene-time { font-size: 46px; font-weight: 800; letter-spacing: -.02em; line-height: 1; text-shadow: 0 2px 12px #0008; }
.cn-scene-date { font-size: 14px; font-weight: 600; margin-top: 6px; }
.cn-scene-where { display: flex; align-items: center; gap: 6px; font-size: 13px; color: #E8DCCB; margin-top: 2px; }
.cn-next { display: flex; align-items: center; gap: 14px; }
.cn-next-big { min-width: 78px; text-align: center; border-radius: 16px; background: #262022; border: 1px solid #3A3134; padding: 8px 6px; }
.cn-next-big b { display: block; font-size: 28px; line-height: 1; color: #FFE3AE; }
.cn-next-big small { font-size: 11px; color: #CDBFAE; text-transform: uppercase; letter-spacing: .12em; }
.cn-next-title { font-weight: 700; font-size: 15px; }
.cn-obj { background: #2A1119; border-color: #6E2B40; }
.cn-obj-title { font-size: 19px; font-weight: 800; margin: 4px 0 2px; }
.cn-bar { height: 10px; border-radius: 5px; background: #1A0B10; border: 1px solid #5A2434; margin: 10px 0 8px; overflow: hidden; }
.cn-bar i { display: block; height: 100%; border-radius: 5px; background: #F8CF88; }
.cn-obj.late .cn-bar i { background: #E2675A; }
.cn-portrait { min-height: 300px; display: flex; flex-direction: column; justify-content: flex-end; background-position: center 16%; background-color: #231A1C; }
.cn-dash-front .cn-portrait { min-height: 250px; }
.cn-portrait-name { font-size: 24px; font-weight: 800; }
.cn-pill { display: inline-block; padding: 3px 10px; border-radius: 12px; font-size: 12px; font-weight: 700; background: #F8CF8826; color: #FFE3AE; border: 1px solid #F8CF8855; margin: 4px 6px 0 0; }
.cn-chat-who { font-weight: 700; color: #FFE3AE; }
.cn-chat-text { margin: 6px 0 12px; color: #EFE3D2; }
.cn-dash .cn-gold { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; padding: 0 18px; border-radius: 22px; font-weight: 700; color: #241605; background: #F8CF88;
  background-image: linear-gradient(180deg, #FFE3AE 0%, #F8CF88 45%, #D6A25A 100%); border: 1px solid #FFE0A5; box-shadow: inset 0 1px 0 #FFF4DA, 0 6px 16px -6px #F8CF8888; }
.cn-dash .cn-gold:active { filter: brightness(.92); }
.cn-ghost { min-height: 44px; padding: 0 16px; border-radius: 22px; font-weight: 600; background: #262022; border: 1px solid #3A3134; }
.cn-acts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.cn-acts .cn-ghost { padding: 0 14px; }
.cn-studio { min-height: 150px; background-color: #2A1119; border-color: #6E2B40; background-position: right center; display: flex; flex-direction: column; justify-content: space-between; gap: 10px; }
.cn-studio-name { font-size: 22px; font-weight: 800; }
.cn-badge { display: inline-block; min-width: 22px; padding: 1px 7px; border-radius: 11px; background: #E8A0B4; color: #1A0B10; font-weight: 800; font-size: 12px; text-align: center; }
.cn-chatcol { display: flex; flex-direction: column; border-radius: 22px; border: 1px solid #3A3134; background: #1A1517; padding: 18px; min-height: 0; }
.cn-chatlog { flex: 1; min-height: 0; overflow-y: auto; margin: 8px 0 12px; display: flex; flex-direction: column; gap: 10px; }
.cn-msg { padding: 10px 14px; border-radius: 16px; background: #262022; font-size: 15px; line-height: 1.55; color: #EFE3D2; max-width: 88%; }
.cn-msg.me { align-self: flex-end; background: #3A2A1E; }
.cn-msg b { display: block; font-size: 12px; color: #FFE3AE; margin-bottom: 2px; }
.cn-dash-nav { display: flex; justify-content: space-around; gap: 4px; margin: 0 12px; margin-bottom: max(10px, env(safe-area-inset-bottom)); padding: 6px; border-radius: 30px; background: #1A1517; border: 1px solid #3A3134; }
.cn-navb { flex: 1; min-height: 52px; border: none; background: none; border-radius: 24px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; font-size: 11px; font-weight: 600; color: #CDBFAE; }
.cn-navb.on { background: #F8CF88; color: #241605; }
.cn-edit-row { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-radius: 16px; background: #1A1517; border: 1px solid #3A3134; }
.cn-edit-row.off { opacity: .55; }
.cn-edit-row label { flex: 1; display: flex; align-items: center; gap: 12px; min-height: 44px; cursor: pointer; }
.cn-edit-row input { width: 22px; height: 22px; accent-color: #F8CF88; }
.cn-edit-row .cn-dash-iconbtn:disabled { opacity: .3; cursor: default; }
.cn-empty { padding: 30px 10px; text-align: center; color: #CDBFAE; }
@media (prefers-reduced-motion: no-preference) { .cn-tile, .cn-gold, .cn-navb { transition: filter .12s, background-color .15s; } }
`;

function addStyle() {
    let el = document.getElementById('cn-dash-style');
    if (!el) { el = document.createElement('style'); el.id = 'cn-dash-style'; document.head.appendChild(el); }
    if (el.textContent !== CSS) el.textContent = CSS;
}

// The chat's copy of the campaign settings; chats started on an older campaign version have none
// until they are refreshed, so the library's copy of the same campaign fills in.
function cfg() {
    const m = store.meta();
    if (m?.campaign?.dashboard) return m.campaign.dashboard;
    try { return library.playable(m?.campaign?.id ?? store.current()?.state?.campaign?.id)?.dashboard ?? {}; } catch { return {}; }
}
const saved = () => store.settings().dashTiles ?? {};
function save(next) {
    store.settings().dashTiles = next;
    store.saveSettings();
    render();
}

export function isDashOpen() {
    return !!root && !root.hidden;
}

export function openDash() {
    addStyle();
    if (!root) {
        root = document.createElement('div');
        root.id = 'cn-dash';
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-label', 'Story dashboard');
        // Solid and on top even if the stylesheet is missing.
        Object.assign(root.style, { position: 'fixed', zIndex: '29990', background: '#120E10' });
        document.body.appendChild(root);
        root.addEventListener('click', onClick);
        root.addEventListener('change', onChange);
        window.addEventListener('resize', () => { if (isDashOpen() && layoutFor(window.innerWidth) !== layout) render(); });
        document.addEventListener('keydown', e => { if (e.key === 'Escape' && isDashOpen()) closeDash(); });
    }
    editing = false;
    root.hidden = false;
    render();
}

export function closeDash() {
    if (root) root.hidden = true;
}

export function toggleDash() {
    return isDashOpen() ? closeDash() : openDash();
}

/** Redraw if open (called after story changes). */
export function refreshDash() {
    if (isDashOpen()) render();
}

function render() {
    layout = layoutFor(window.innerWidth);
    root.className = `cn-dash cn-dash-${layout}`;
    const s = store.isActive() ? store.current()?.state : null;
    const title = s?.campaign?.title ?? 'Continuum Next';
    const wide = layout !== 'front';
    const tabs = wide ? `<nav class="cn-dash-tabs" aria-label="Dashboard">
        <button class="cn-dash-tab" data-d="chat">${icon('chat', 18)}Chat</button>
        ${s && studioModel(s) ? `<button class="cn-dash-tab" data-d="fans">${icon('fans', 18)}Fans${badge()}</button>` : ''}
        <button class="cn-dash-tab" data-d="panel">${icon('panel', 18)}Tracker</button></nav>` : '';
    const head = `<header class="cn-dash-head">
        <div class="cn-dash-brand"><b>CONTINUUM</b><span>${esc(title)}</span></div>${tabs}
        ${s ? `<button class="cn-dash-iconbtn ${editing ? 'on' : ''}" data-d="edit" aria-pressed="${editing}" aria-label="Choose and arrange tiles" title="Choose and arrange tiles">${icon('edit', 20)}</button>` : ''}
        <button class="cn-dash-iconbtn" data-d="close" aria-label="Close the dashboard" title="Close">${icon('close', 20)}</button></header>`;
    let body;
    if (!s) body = `<div class="cn-empty"><p>Continuum Next is not on for this chat.</p><button class="cn-gold" data-d="panel">Open Continuum Next</button></div>`;
    else if (editing) body = editView();
    else {
        const list = tileOrder(saved(), layout);
        const m = models(s);
        if (!wide) body = `<div class="cn-dash-col">${list.map(id => tile(id, m)).join('')}</div>`;
        else {
            const c = columns(list, layout);
            body = `<div class="cn-dash-grid"><div class="cn-dash-col">${c.left.map(id => tile(id, m)).join('')}</div>
                ${chatColumn(m)}<div class="cn-dash-col">${c.right.map(id => tile(id, m)).join('')}</div></div>`;
        }
    }
    const nav = wide ? '' : `<nav class="cn-dash-nav" aria-label="Dashboard">
        <button class="cn-navb ${editing ? '' : 'on'}" data-d="home" aria-current="${editing ? 'false' : 'page'}">${icon('home')}Home</button>
        <button class="cn-navb" data-d="chat">${icon('chat')}Chat</button>
        ${s && studioModel(s) ? `<button class="cn-navb" data-d="fans">${icon('fans')}Fans${badge()}</button>` : ''}
        <button class="cn-navb" data-d="panel">${icon('panel')}Tracker</button></nav>`;
    const view = `${layout}:${editing}`;
    const top = root.dataset.view === view ? root.querySelector('.cn-dash-body')?.scrollTop ?? 0 : 0;
    root.dataset.view = view;
    root.innerHTML = head + `<main class="cn-dash-body">${body}</main>` + nav;
    root.querySelector('.cn-dash-body').scrollTop = top;
    const log = root.querySelector('.cn-chatlog');
    if (log) log.scrollTop = log.scrollHeight;
}

function badge() {
    const n = fanCount();
    return n ? ` <span class="cn-badge">${n > 99 ? '99+' : n}</span>` : '';
}

function models(s) {
    const c = cfg();
    return {
        scene: sceneModel(s, c), next: nextModel(s), objective: objectiveModel(s, c), portrait: portraitModel(s, c),
        latest: latestModel(store.ctx().chat), recent: layout === 'front' ? [] : recentModel(store.ctx().chat), studio: studioModel(s, c), actions: store.meta()?.campaign?.actions ?? [],
    };
}

function tile(id, m) {
    switch (id) {
        case 'scene': {
            const x = m.scene;
            return `<section class="cn-tile cn-scene"${bg(x.art, 'linear-gradient(90deg,#101720f0 0%,#10172099 45%,#1017200a 85%)')}>
                <div class="cn-scene-time">${esc(x.time)}</div><div class="cn-scene-date">${esc(x.date)}</div>
                <div class="cn-scene-where">${x.rain ? icon('rain', 16) : ''}${esc([x.place, x.weather].filter(Boolean).join(' · '))}</div></section>`;
        }
        case 'next': {
            const x = m.next;
            if (!x) return `<section class="cn-tile"><div class="cn-kicker">Next on the clock</div><div class="cn-muted">Nothing scheduled ahead.</div></section>`;
            return `<section class="cn-tile cn-next"><div class="cn-next-big"><b>${esc(x.big)}</b><small>${esc(x.unit || 'left')}</small></div>
                <div><div class="cn-kicker">Next on the clock</div><div class="cn-next-title">${esc(x.title)}</div>
                <div class="cn-muted">${esc(x.sameDay ? `at ${x.at}` : `${x.date} at ${x.at}`)}</div></div></section>`;
        }
        case 'objective': {
            const x = m.objective;
            if (!x) return '';
            return `<button class="cn-tile cn-obj ${x.overdue ? 'late' : ''}" data-d="panel" aria-label="${esc(`${x.title}: ${money(x.onHand)} of ${money(x.owed)} on hand. Open the tracker`)}">
                <div class="cn-kicker">${esc(x.label)}</div><div class="cn-obj-title">${esc(x.title)}</div>
                <div class="cn-bar" role="progressbar" aria-valuenow="${x.pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${x.pct}%"></i></div>
                <div class="cn-muted">${x.paid ? 'Paid' : `${money(x.onHand)} of ${money(x.owed)} on hand`}${x.dueText ? ` · Due ${esc(x.dueText)}` : ''}${x.leftText && !x.paid ? ` · <b style="color:#FFE3AE">${esc(x.leftText)}</b>` : ''}</div></button>`;
        }
        case 'portrait': {
            const x = m.portrait;
            if (!x) return '';
            return `<section class="cn-tile cn-portrait"${bg(x.art, 'linear-gradient(0deg,#120c0ef2 0%,#120c0e66 38%,#120c0e00 65%)')}>
                <div class="cn-portrait-name">${esc(x.name)}</div>
                <div>${x.status ? `<span class="cn-pill">${esc(x.status)}</span>` : ''}<span class="cn-pill">${x.here ? 'In the scene' : 'Elsewhere'}</span></div>
                ${x.meters ? `<div class="cn-muted" style="margin-top:6px">${esc(x.meters)}</div>` : ''}</section>`;
        }
        case 'chat': {
            if (layout !== 'front') return '';
            const x = m.latest;
            return `<section class="cn-tile"><div class="cn-kicker">Latest</div>
                ${x ? `<div class="cn-chat-text"><span class="cn-chat-who">${esc(x.name)}:</span> ${esc(x.text)}</div>` : '<div class="cn-chat-text cn-muted">No messages yet.</div>'}
                <button class="cn-gold" data-d="chat">${icon('chat', 18)} Open chat</button></section>`;
        }
        case 'studio': {
            const x = m.studio;
            if (!x) return '';
            const n = fanCount();
            return `<button class="cn-tile cn-studio" data-d="fans"${bg(x.art, 'linear-gradient(90deg,#1c0a12f2 0%,#1c0a12b8 55%,#1c0a1250 100%)')}>
                <div><div class="cn-kicker">Studio</div><div class="cn-studio-name">${esc(x.name)}</div>
                <div class="cn-muted">${x.live ? 'Live' : 'Not launched yet'}${n ? ` · ${n} waiting` : ''}</div></div>
                <span class="cn-gold" style="display:inline-flex;align-items:center;gap:8px;align-self:flex-start">${icon('fans', 18)}Fan desk${n ? ` <span class="cn-badge">${n}</span>` : ''}</span></button>`;
        }
        case 'actions': {
            if (!m.actions.length) return '';
            return `<section class="cn-tile"><div class="cn-kicker">Quick actions</div>
                <div class="cn-muted">Adds a line to your message.</div>
                <div class="cn-acts">${m.actions.map(a => `<button class="cn-ghost" data-d="act" data-id="${esc(a.id)}" title="${esc(a.draft ?? '')}">${esc(a.label)}</button>`).join('')}</div></section>`;
        }
        default: return '';
    }
}

/** Wide screens: the middle column. The full chat arrives in a later step; for now the last few messages and a way back. */
function chatColumn(m) {
    const list = m.recent.length ? m.recent.map(x => `<div class="cn-msg ${x.user ? 'me' : ''}"><b>${esc(x.name)}</b>${esc(x.text)}</div>`).join('') : '<div class="cn-muted">No messages yet.</div>';
    return `<section class="cn-chatcol" aria-label="Recent messages"><div class="cn-kicker">Recent</div>
        <div class="cn-chatlog">${list}</div>
        <div><button class="cn-gold" data-d="chat">${icon('chat', 18)} Back to the chat</button></div></section>`;
}

function editView() {
    const list = tileOrder(saved(), layout);
    const off = Object.keys(TILES).filter(id => !list.includes(id));
    const name = { front: 'this phone screen', open: 'wide screens like an open foldable', desk: 'computer screens' }[layout];
    const row = (id, on, i) => `<div class="cn-edit-row ${on ? '' : 'off'}">
        <label><input type="checkbox" data-tile="${id}" ${on ? 'checked' : ''} ${TILES[id].fixed ? 'disabled' : ''}>
        <span><b>${esc(TILES[id].label)}</b><br><span class="cn-muted">${esc(TILES[id].note)}${TILES[id].fixed ? ' · always shown' : ''}</span></span></label>
        ${on ? `<button class="cn-dash-iconbtn" data-d="up" data-id="${id}" ${i === 0 ? 'disabled' : ''} aria-label="Move ${esc(TILES[id].label)} up">${icon('up', 20)}</button>
        <button class="cn-dash-iconbtn" data-d="down" data-id="${id}" ${i === list.length - 1 ? 'disabled' : ''} aria-label="Move ${esc(TILES[id].label)} down">${icon('down', 20)}</button>` : ''}</div>`;
    return `<div class="cn-dash-col" style="max-width:640px;margin:0 auto">
        <div><div class="cn-kicker">Tiles</div><div class="cn-muted">For ${name}. Each screen size keeps its own choice.${layout !== 'front' ? ' The chat stays in the middle.' : ''}</div></div>
        ${list.map((id, i) => row(id, true, i)).join('')}${off.map(id => row(id, false)).join('')}
        <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="cn-gold" data-d="edit">Done</button><button class="cn-ghost" data-d="reset">Reset to default</button></div></div>`;
}

function onClick(e) {
    const b = e.target.closest('[data-d]');
    if (!b || b.disabled) return;
    const d = b.dataset.d;
    if (d === 'close' || d === 'chat') return closeDash();
    if (d === 'home') { editing = false; return render(); }
    if (d === 'edit') { editing = !editing; return render(); }
    if (d === 'fans') return openDesk();
    if (d === 'panel') { closeDash(); return togglePanel(true); }
    if (d === 'up' || d === 'down') return save(moveTile(saved(), layout, b.dataset.id, d === 'up' ? -1 : 1));
    if (d === 'reset') { const next = { ...saved() }; delete next[layout]; return save(next); }
    if (d === 'act') {
        if (addAction(b.dataset.id)) globalThis.toastr?.success(`${b.textContent.trim()}: added to your message`, '', { timeOut: 1500 });
    }
}

function onChange(e) {
    const id = e.target.dataset?.tile;
    if (id) save(toggleTile(saved(), layout, id, e.target.checked));
}
