// "+ Actions" bar above the message box. Buttons add an exact line to the draft;
// the line is what gets recorded when the message is sent (see actions.js).
// "Retry reply" runs SillyTavern's own Regenerate: the draft is kept, the old
// reply (and so its tracked changes) is replaced, and action lines already
// recorded on the player's message stay recorded once.

import { offStory } from '../state/history.js';
import { appendLine, registerDealt, removeLastLine } from '../actions.js';
import { fanCount, openDesk } from './fandesk.js';
import { isDashOpen, openDash, openShoots } from './dashboard.js';
import { GAMES, handLine, playHand } from '../state/games.js';
import { commitOps, ctx, current, isActive, meta, settings } from '../store.js';
import { inboxLine, unread } from '../state/fans.js';
import { marketingLine } from '../state/marketing.js';
import { statsLine } from '../state/production.js';
import { esc } from './panel.js';
import { renderShootBar, togglePlanner } from './shootbar.js';
import { activeShoot } from '../state/shoot.js';

let bar = null;
let open = false;
let cardsOpen = false;
const cardPrefs = { game: 'draw', stake: '', out: new Set() };
let generating = false;
const added = [];

/** Called on generation start/end so Retry cannot fire mid-reply. */
export function setGenerating(v) {
    generating = !!v;
    renderActionBar();
}

/** Retry makes sense only when the newest message is an AI reply that is not the greeting. */
function canRetry() {
    const chat = ctx().chat || [];
    const last = chat[chat.length - 1];
    return !generating && chat.length > 1 && last && !last.is_user && !offStory(last);
}

function textarea() {
    return document.getElementById('send_textarea');
}

function setDraft(v) {
    const ta = textarea();
    if (!ta) return;
    ta.value = v;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
}

export function renderActionBar() {
    const actions = meta()?.campaign?.actions || [];
    const show = isActive() && settings().showActionBar;
    renderShootBar();
    if (!show) {
        bar?.remove();
        bar = null;
        return;
    }
    if (!bar) {
        const form = document.getElementById('send_form');
        if (!form) return;
        bar = document.createElement('div');
        bar.id = 'cn-actionbar';
        bar.className = 'cn-actionbar';
        form.parentNode.insertBefore(bar, form);
        bar.addEventListener('click', onClick);
    }
    const retry = `<button class="menu_button cn-act-retry" data-a="retry" ${canRetry() ? '' : 'disabled'} title="Write the last reply again. Your draft stays; changes tracked from the old reply are replaced.">↻ Retry reply</button>`;
    const stats = Object.values(current()?.state?.outlets ?? {}).some(o => o.registered)
        ? `<button class="menu_button cn-act-stats" data-a="stats" title="Put what the platform dashboards show right now into your message, so you can read it out in the story">📊 Check the stats</button>` : '';
    const fanOutlets = Object.values(current()?.state?.outlets ?? {}).filter(o => o.fans);
    const unreadCount = fanOutlets.reduce((a, o) => a + unread(o).inbox.length, 0);
    const inbox = fanOutlets.length ? `<button class="menu_button cn-act-inbox" data-a="inbox" title="Open the fan inbox: puts new messages, tips and requests into your message and marks them read">📥 Inbox${unreadCount ? ` (${unreadCount})` : ''}</button>` : '';
    const deskCount = fanOutlets.length ? fanCount() : 0;
    const desk = fanOutlets.length ? `<button class="menu_button cn-act-desk" data-a="desk" title="Open the fan desk: requests, inbox and comments in one full-screen view. Reply, accept, decline, or show one in the chat">💬 Fans${deskCount ? ` (${deskCount})` : ''}</button>` : '';
    const mkt = Object.values(current()?.state?.outlets ?? {}).some(o => o.registered && o.promos?.length)
        ? `<button class="menu_button cn-act-mkt" data-a="mkt" title="Put where your traffic comes from (each site, each ad) into your message">📈 Check marketing</button>` : '';
    const st = current()?.state;
    const present = st?.scene?.location ? Object.values(st.characters).filter(c => c.location === st.scene.location) : [];
    const cards = present.length >= 2 ? `<button class="menu_button cn-act-cards" data-a="cards" title="Deal a fair hand of cards or roll dice. The result goes into your message, and the story has to follow it.">🃏 Deal a hand</button>` : '';
    const cardForm = cards && cardsOpen ? `<div class="cn-cards-form">
        <select data-k="game">${Object.entries(GAMES).map(([k, v]) => `<option value="${k}" ${k === cardPrefs.game ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
        ${present.map(c => `<label class="checkbox_label"><input type="checkbox" data-player="${esc(c.id)}" ${cardPrefs.out.has(c.id) ? '' : 'checked'}> ${esc(c.name.split(' ')[0])}</label>`).join('')}
        <input type="text" class="text_pole" data-k="stake" placeholder="Stake (optional): a shot, $20, an item of clothing" value="${esc(cardPrefs.stake)}">
        <button class="menu_button" data-a="deal">Deal</button>
    </div>` : '';
    // v0.61: plan a shoot (the director bar takes over while one is on set).
    const shoot = st && !activeShoot(st) ? `<button class="menu_button cn-act-shoot" data-a="shoot" title="Plan a video, or start one you planned: a director bar then helps you film it">🎬 Shoot</button>` : '';
    const extra = shoot + cards + cardForm;
    if (!actions.length) { bar.innerHTML = retry + stats + mkt + inbox + desk + extra; return; }
    const dash = `<button class="menu_button cn-act-dash" data-a="dash" title="Open the story dashboard: time, what's next, money, the main character and the studio">▦ Dashboard</button>`;
    bar.innerHTML = dash + retry + stats + mkt + inbox + desk + extra + `<button class="menu_button cn-act-toggle" data-a="toggle">${open ? '−' : '＋'} Actions</button>` +
        (open ? actions.map(a => `<button class="menu_button cn-act" data-a="add" data-id="${esc(a.id)}" title="${esc(a.draft || '')}">${esc(a.label)}</button>`).join('') +
            `<button class="menu_button cn-act" data-a="undo" title="Remove the last action line from the draft">Undo action</button>` : '');
}

function onClick(e) {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    e.preventDefault();
    const ta = textarea();
    if (b.dataset.a === 'retry') {
        if (!canRetry()) return;
        const native = document.getElementById('option_regenerate');
        if (native) native.click();
        else ctx().executeSlashCommandsWithOptions?.('/regenerate');
        return;
    }
    if (b.dataset.a === 'toggle') {
        open = !open;
        return renderActionBar();
    }
    if (b.dataset.a === 'cards') {
        cardsOpen = !cardsOpen;
        return renderActionBar();
    }
    if (b.dataset.a === 'deal') return deal();
    if (b.dataset.a === 'shoot') return isDashOpen() ? openShoots() : togglePlanner();
    if (b.dataset.a === 'desk') return isDashOpen() ? openDash('fans') : openDesk();
    if (b.dataset.a === 'dash') return openDash();
    if (!ta) return;
    if (b.dataset.a === 'stats') {
        const s = current()?.state ?? {};
        const line = statsLine(s);
        if (line) setDraft(appendLine(ta.value, line));
        if (Object.values(s.outlets ?? {}).some(o => o.fans && unread(o).comments.length)) markRead('comments');
        ta.focus();
        return;
    }
    if (b.dataset.a === 'mkt') {
        const line = marketingLine(current()?.state ?? {});
        if (line) setDraft(appendLine(ta.value, line));
        ta.focus();
        return;
    }
    if (b.dataset.a === 'inbox') {
        const line = inboxLine(current()?.state ?? {});
        if (line) setDraft(appendLine(ta.value, line));
        markRead('inbox');
        ta.focus();
        return;
    }
    if (b.dataset.a === 'add') {
        if (!addAction(b.dataset.id)) return;
    } else if (b.dataset.a === 'undo') {
        while (added.length) {
            const d = added.pop();
            const next = removeLastLine(ta.value, d);
            if (next !== ta.value) return setDraft(next);
        }
    }
    ta.focus();
}

/** Put a campaign action's line into the message box (the action bar and the dashboard). */
export function addAction(id) {
    const ta = textarea();
    const a = (meta()?.campaign?.actions || []).find(x => x.id === id);
    if (!ta || !a?.draft) return false;
    setDraft(appendLine(ta.value, a.draft));
    added.push(a.draft);
    return true;
}

/** Deal one hand from the form; the line goes into the draft and is recorded when sent. */
function deal() {
    const ta = textarea();
    const form = bar?.querySelector('.cn-cards-form');
    const st = current()?.state;
    if (!ta || !form || !st) return;
    cardPrefs.game = form.querySelector('[data-k="game"]').value;
    cardPrefs.stake = form.querySelector('[data-k="stake"]').value.trim();
    const boxes = [...form.querySelectorAll('[data-player]')];
    cardPrefs.out = new Set(boxes.filter(x => !x.checked).map(x => x.dataset.player));
    const players = boxes.filter(x => x.checked).map(x => ({ id: x.dataset.player, name: st.characters[x.dataset.player]?.name ?? x.dataset.player }));
    if (players.length < 2) { toastr.info('Pick at least two players', 'Continuum Next'); return; }
    const r = playHand(cardPrefs.game, players);
    const line = handLine(r, cardPrefs.stake);
    registerDealt(line, { op: 'game.hand', game: r.game, summary: r.summary, winners: r.winners, stake: cardPrefs.stake });
    setDraft(appendLine(ta.value, line));
    cardsOpen = false;
    renderActionBar();
    ta.focus();
}

/** Reading on screen is reading in the story: record it so the AI knows what they saw. */
function markRead(what) {
    commitOps([{ op: 'fans.read', what }], 'user')
        .then(() => window.dispatchEvent(new Event('cn:changed')))
        .catch(e => console.warn('[Continuum Next] could not mark read', e));
}
