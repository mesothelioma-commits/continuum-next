// Fan desk: a full-screen pop-up for comments, the inbox and custom requests.
// Easier than the side panel on a phone: one list at a time, large buttons, and
// "Show in chat" puts a line into the message box and closes the desk.

import * as store from '../store.js';
import { addMinutes, formatLong } from '../clock.js';
const formatISODate = (now, days) => addMinutes(now, days * 1440).slice(0, 10);
import { money } from '../render.js';
import { BOOKED_KINDS, CALL_KINDS, REQUEST_KINDS, bookedTerms, counterText, communityLine, fanThread, fanThreadItems, focused, openRequests, requestText, showLine, soloFocus, talkLine, unread } from '../state/fans.js';
import { appendLine, registerDealt } from '../actions.js';
import { openPerks } from '../state/business.js';
import { autoReply, draftPerson, savePerson, writeFans } from '../fanwriter.js';
import { cleanPerson, fanPerson, personSummary } from '../state/fanperson.js';

let root = null;
let tab = 'requests';
let filter = 'todo'; // todo: still needs something; all
const dmOpen = new Set(); // comments with the private-message box open
const tagOpen = new Set(); // items with the tag-a-business box open
const offerOpen = new Set(); // v0.91: conversations with the offer-a-price box open
const typed = {};    // reply text being written, by item id (kept across redraws)
let autoN = 5;       // v0.88: how many comments Auto-reply answers
let autoBusy = false;
let meet = null;      // v0.89: { outlet, user, person?, acts, taken, busy, error } while drafting a fan's person

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const attr = o => esc(JSON.stringify(o));
const when = t => esc(formatLong(t).replace(/, \d{4}/, ''));
const first = n => esc(String(n ?? '').split(' ')[0]);
const opBtn = (label, op, cls = '') => `<button class="menu_button cn-fd-btn ${cls}" data-fd="op" data-op="${attr(op)}">${label}</button>`;

function toast(kind, text) {
    if (store.settings().toasts || kind === 'error') globalThis.toastr?.[kind](text, 'Fans');
}

function outlets() {
    const s = store.isActive() ? store.current()?.state : null;
    return { s, list: s ? Object.values(s.outlets ?? {}).filter(o => o.fans) : [] };
}

/** Unread or unanswered things, for the action-bar badge. */
export function fanCount() {
    const { list } = outlets();
    return list.reduce((a, o) => a + unread(o).inbox.length + unread(o).comments.length + openRequests(o).filter(m => m.req.status === 'new').length, 0);
}

// Kept here rather than in style.css: the module path carries the version, so a phone
// that holds an old stylesheet still gets these.
const CSS = `/* Fan desk: full-screen on phones, a centered window on wide screens. */
.cn-fandesk {
    /* SillyTavern puts a transform on <html>, which is 0 px tall: "inset: 0" would make the
       desk 0 px high. Size it from the screen instead. */
    position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; height: 100dvh; z-index: 30000;
    display: flex; flex-direction: column;
    /* A plain solid color: a layer in the theme's tint did not paint over the page under
       SillyTavern's transformed <html>, which left the desk see-through. */
    background: #2b2b2e;
    isolation: isolate;
    overscroll-behavior: contain;
    color: var(--SmartThemeBodyColor, #ddd);
    font-size: 1em;
}
.cn-fandesk[hidden] { display: none; }
/* Inside the story dashboard: fills its panel, in the dashboard's colors. */
.cn-fandesk.cn-fd-embedded { position: relative !important; top: auto !important; left: auto !important; transform: none !important; width: 100% !important; height: 100% !important;
    z-index: auto !important; border: 1px solid #3A3134 !important; border-radius: 22px !important; box-shadow: none !important; background: #1A1517 !important; color: #FFF4E4; overflow: hidden; flex: 1; min-height: 0; }
.cn-fd-embedded .cn-fd-head { padding-top: 10px; }
@media (min-width: 800px) {
    .cn-fandesk { top: 5vh; left: 50%; transform: translateX(-50%); width: 720px; height: 90vh; border: 1px solid var(--SmartThemeBorderColor, #444); border-radius: 12px; box-shadow: 0 8px 40px rgba(0, 0, 0, 0.5); }
}
.cn-fd-head { display: flex; align-items: center; gap: 10px; padding: 10px 12px; padding-top: max(10px, env(safe-area-inset-top)); border-bottom: 1px solid var(--SmartThemeBorderColor, #444); font-size: 1.1em; }
.cn-fd-clock { flex: 1; opacity: 0.75; font-size: 0.85em; }
.cn-fd-x { width: auto; margin: 0; padding: 6px 14px; font-size: 1.1em; }
.cn-fd-tabs { display: flex; border-bottom: 1px solid var(--SmartThemeBorderColor, #444); }
.cn-fd-tab { flex: 1; background: none; border: none; border-bottom: 3px solid transparent; color: inherit; padding: 12px 4px; font-size: 1em; cursor: pointer; }
.cn-fd-tab.on { border-bottom-color: var(--SmartThemeQuoteColor, #e8a); font-weight: 600; }
.cn-fd-badge { display: inline-block; min-width: 1.4em; padding: 0 5px; border-radius: 10px; background: var(--SmartThemeQuoteColor, #e8a); color: #000; font-size: 0.8em; font-weight: 600; }
.cn-fd-filter { display: flex; flex-wrap: wrap; gap: 6px; padding: 8px 12px; }
.cn-fd-chip { background: none; border: 1px solid var(--SmartThemeBorderColor, #555); color: inherit; border-radius: 16px; padding: 6px 12px; font-size: 0.9em; cursor: pointer; }
.cn-fd-meet-json { width: 100%; box-sizing: border-box; font-family: monospace; font-size: 0.85em; }
.cn-fd-auto { display: inline-flex; gap: 4px; align-items: center; }
.cn-fd-auto-n { width: auto !important; min-width: 3.5em; margin: 0 !important; padding: 4px !important; }
.cn-fd-chip.on { background: rgba(255, 255, 255, 0.1); border-color: var(--SmartThemeQuoteColor, #e8a); }
.cn-fd-body { flex: 1; overflow-y: auto; padding: 4px 12px 40px; padding-bottom: max(40px, env(safe-area-inset-bottom)); -webkit-overflow-scrolling: touch; }
.cn-fd-outlet { margin: 10px 0 4px; font-size: 0.85em; opacity: 0.7; text-transform: uppercase; letter-spacing: 0.05em; }
.cn-fd-card { border: 1px solid var(--SmartThemeBorderColor, #444); border-radius: 10px; padding: 10px 12px; margin: 8px 0; background: rgba(255, 255, 255, 0.03); }
.cn-fd-unread { border-left: 4px solid var(--SmartThemeQuoteColor, #e8a); }
.cn-fd-removed { opacity: 0.5; }
.cn-fd-meta { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; }
.cn-fd-time { margin-left: auto; font-size: 0.8em; opacity: 0.65; }
.cn-fd-tag { font-size: 0.75em; padding: 1px 7px; border-radius: 8px; border: 1px solid var(--SmartThemeBorderColor, #555); opacity: 0.85; }
.cn-fd-terms { font-size: 0.85em; opacity: 0.8; margin-top: 2px; }
.cn-fd-text { margin: 6px 0; line-height: 1.4; }
.cn-fd-reply { margin: 6px 0; padding: 6px 10px; border-radius: 8px; background: rgba(255, 255, 255, 0.06); }
.cn-fd-draft { margin: 6px 0; padding: 6px 10px; border-radius: 8px; border: 1px dashed var(--SmartThemeQuoteColor, #e8a); }
.cn-fd-write { display: flex; gap: 6px; align-items: stretch; margin: 6px 0; }
.cn-fd-write textarea { flex: 1; margin: 0; min-height: 2.8em; font-size: 16px; }
.cn-fd-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 6px; }
.cn-fd-btn { width: auto; margin: 0; padding: 8px 12px; font-size: 0.95em; }
.cn-fd-primary { border-color: var(--SmartThemeQuoteColor, #e8a) !important; font-weight: 600; }
.cn-fd-price { width: 8em !important; margin: 0 !important; font-size: 16px; }
.cn-fd-out { border-style: dashed; opacity: 0.9; }
.cn-fd-thread { display: flex; flex-direction: column; gap: 6px; margin: 6px 0; max-height: 50vh; overflow-y: auto; }
.cn-fd-bubble { max-width: 85%; padding: 6px 10px; border-radius: 12px; line-height: 1.35; white-space: pre-wrap; }
.cn-fd-bubble.fan { align-self: flex-start; background: rgba(127, 127, 127, 0.15); border-bottom-left-radius: 3px; }
.cn-fd-bubble.us { align-self: flex-end; background: color-mix(in srgb, var(--SmartThemeQuoteColor, #e8a) 22%, transparent); border-bottom-right-radius: 3px; }
.cn-fd-bmeta { font-size: 0.75em; opacity: 0.65; margin-bottom: 2px; }
.cn-fd-solo { outline: 2px solid var(--SmartThemeQuoteColor, #e8a); }
.cn-fd-offer select { flex: 1 1 8em; }
.cn-fd-pulse { font-size: 0.85em; opacity: 0.85; margin: 0 0 6px; }
.cn-fd-empty { opacity: 0.7; padding: 16px 0; text-align: center; }`;

function addStyle() {
    let el = document.getElementById('cn-fd-style');
    if (!el) { el = document.createElement('style'); el.id = 'cn-fd-style'; document.head.appendChild(el); }
    if (el.textContent !== CSS) el.textContent = CSS;
}

// v0.54: the story dashboard can hold the desk in one of its own panels (embedded) instead of as a
// pop-up. Then closing it and "Show in chat" go back to the dashboard, which decides what to show.
let embed = null; // { onClose, onShow } while the dashboard holds the desk

function ensureRoot() {
    if (root) return;
    root = document.createElement('div');
    root.id = 'cn-fandesk';
    root.className = 'cn-fandesk';
    // Solid and on top even if no stylesheet applies.
    Object.assign(root.style, { position: 'fixed', zIndex: '30000', background: '#2b2b2e' });
    document.body.appendChild(root);
    root.addEventListener('click', onClick);
    root.addEventListener('input', e => { if (e.target.dataset.fdText) typed[e.target.dataset.fdText] = e.target.value; if (meet && e.target.dataset.fdMeet !== undefined) meet.edited = e.target.value; });
    root.addEventListener('change', e => { if (e.target.dataset.fdAuto !== undefined) autoN = Number(e.target.value) || autoN; });
}

export function openDesk(which) {
    addStyle();
    writeFans().catch(() => {});
    ensureRoot();
    if (embed) unmountDesk();
    if (which) tab = which;
    root.hidden = false;
    renderDesk();
}

/** The desk as an element for the dashboard to place; `onClose` and `onShow` say what to do instead of hiding. */
export function mountDesk({ onClose, onShow } = {}) {
    addStyle();
    writeFans().catch(() => {});
    ensureRoot();
    embed = { onClose, onShow };
    root.classList.add('cn-fd-embedded');
    root.removeAttribute('style');
    root.hidden = false;
    renderDesk();
    return root;
}

/** Back to a hidden pop-up, ready for openDesk. */
export function unmountDesk() {
    if (!root || !embed) return;
    embed = null;
    root.classList.remove('cn-fd-embedded');
    Object.assign(root.style, { position: 'fixed', zIndex: '30000', background: '#2b2b2e' });
    root.hidden = true;
    document.body.appendChild(root);
}

export function closeDesk() {
    if (embed) return embed.onClose?.();
    if (root) root.hidden = true;
}

export function isDeskOpen() {
    return !!root && !root.hidden;
}

/** Redraw if open (called after story changes). */
export function refreshDesk() {
    if (isDeskOpen()) renderDesk();
}

function renderDesk() {
    const { s, list } = outlets();
    if (!s || !list.length) {
        root.innerHTML = `<div class="cn-fd-head"><b>Fans</b><button class="menu_button cn-fd-x" data-fd="close">✕</button></div><p class="cn-fd-empty">No platform with fans in this chat.</p>`;
        return;
    }
    if (meet) { root.innerHTML = meetPanel(); return; }
    const counts = { requests: 0, inbox: 0, comments: 0 };
    for (const o of list) {
        counts.requests += openRequests(o).filter(m => m.req.status === 'new').length;
        counts.inbox += new Set(unread(o).inbox.filter(m => !m.req || m.req.offered).map(m => m.user)).size;
        counts.comments += unread(o).comments.length;
    }
    const shops = Object.values(s.businesses ?? {});
    const tabs = [['requests', 'Requests'], ['inbox', 'Messages'], ['comments', 'Comments'], ...(shops.length ? [['shops', 'Businesses']] : [])]
        .map(([k, l]) => `<button class="cn-fd-tab ${k === tab ? 'on' : ''}" data-fd="tab" data-tab="${k}">${l}${counts[k] ? ` <span class="cn-fd-badge">${counts[k]}</span>` : ''}</button>`).join('');
    const body = tab === 'shops' ? shopsSection(s) : list.map(o => section(s, o)).join('');
    const scroll = root.querySelector('.cn-fd-body')?.scrollTop ?? 0;
    root.innerHTML = `
      <div class="cn-fd-head"><b>Fans</b><span class="cn-fd-clock">${when(s.clock.now)}</span><button class="menu_button cn-fd-x" data-fd="close" title="Close">✕</button></div>
      <div class="cn-fd-tabs">${tabs}</div>
      <div class="cn-fd-filter">
        <button class="cn-fd-chip ${filter === 'todo' ? 'on' : ''}" data-fd="filter" data-v="todo">Needs attention</button>
        <button class="cn-fd-chip ${filter === 'all' ? 'on' : ''}" data-fd="filter" data-v="all">All</button>
        ${tab === 'comments' ? `<span class="cn-fd-auto"><select class="text_pole cn-fd-auto-n" data-fd-auto title="How many comments to answer">${[3, 5, 10].map(n => `<option value="${n}" ${n === autoN ? 'selected' : ''}>${n}</option>`).join('')}</select><button class="cn-fd-chip" data-fd="autoreply" ${autoBusy ? 'disabled' : ''} title="Picks unanswered comments at random and answers them in your and the other creators' voices (one model call). Creepy fans are left for you.">${autoBusy ? 'Writing replies…' : '✨ Auto-reply'}</button></span>` : ''}
        ${counts.inbox || counts.comments ? `<button class="cn-fd-chip" data-fd="op" data-op="${attr({ op: 'fans.read', what: tab === 'comments' ? 'comments' : 'inbox' })}" title="Marks these as read in the story too">Mark ${tab === 'comments' ? 'comments' : 'messages'} read</button>` : ''}
      </div>
      <div class="cn-fd-body">${body}</div>`;
    const b = root.querySelector('.cn-fd-body');
    if (b) b.scrollTop = scroll;
}

function section(s, o) {
    const onScreen = new Set(focused(s, o).map(x => x.id));
    let items;
    if (tab === 'requests') {
        const all = (o.inbox ?? []).filter(m => m.req);
        items = (filter === 'todo' ? openRequests(o) : all).slice().reverse().slice(0, 100).map(m => requestCard(s, o, m, onScreen));
    } else if (tab === 'inbox') {
        // v0.91: one card per fan, the whole conversation in it.
        const users = [...new Set((o.inbox ?? []).filter(m => !m.blocked && !(m.req && !m.req.offered)).map(m => m.user))];
        const convs = users.map(u => ({ u, items: fanThreadItems(o, u) })).map(c => ({ ...c, last: c.items.reduce((a, x) => (x.replyAt && x.replyAt > a ? x.replyAt : x.at > a ? x.at : a), '') }))
            .sort((a, b) => b.last.localeCompare(a.last));
        const needs = c => {
            const l = lastIn(c.items);
            return soloFocus(s, o) === c.u || c.items.some(x => !x.outbound && !x.read) || (l && !l.reply && !c.items.some(x => x.outbound && x.at > l.at));
        };
        items = (filter === 'todo' ? convs.filter(needs) : convs).slice(0, 60).map(c => conversationCard(s, o, c.u, c.items));
    } else {
        const all = (o.comments ?? []).filter(c => !c.blocked && (filter === 'all' || !c.removed));
        items = (filter === 'todo' ? all.filter(c => !c.read || (!c.reply && c.draft)) : all).slice().reverse().slice(0, 100).map(c => commentCard(s, o, c, onScreen));
    }
    const empty = filter === 'todo' ? 'Nothing waiting. Tap "All" to see older ones.' : 'Nothing here yet.';
    const pulse = communityLine(s, o);
    return `<div class="cn-fd-outlet">${esc(o.name)}</div>${pulse ? `<div class="cn-fd-pulse">${esc(pulse)}</div>` : ''}${items.join('') || `<p class="cn-fd-empty">${empty}</p>`}`;
}

/** Businesses: referrals, perks, and tagging one on a release. */
function shopsSection(s) {
    const releases = Object.values(s.projects ?? {}).filter(p => p.release).sort((a, b) => b.release.at.localeCompare(a.release.at));
    return Object.values(s.businesses ?? {}).map(b => {
        const n = Math.floor(b.referrals ?? 0);
        const next = (b.tiers ?? []).find(t => t.at > n);
        const perks = openPerks(b);
        const untagged = releases.filter(p => !(p.release.tags ?? []).includes(b.id));
        return `<div class="cn-fd-card">
          <div class="cn-fd-meta"><b>${esc(b.name)}</b> <span class="cn-fd-tag">${esc(b.kind)}</span><span class="cn-fd-time">${esc(b.handle ?? '')}</span></div>
          ${b.person || b.about ? `<div class="cn-fd-terms">${esc([b.person, b.about].filter(Boolean).join(' · '))}</div>` : ''}
          <div class="cn-fd-text">Named ${b.tags.length} time${b.tags.length === 1 ? '' : 's'} · ${b.told ?? 0} ${b.told === 1 ? 'person' : 'people'} looked them up · ${n} got work done there${next ? ` · next perk at ${next.at}: <i>${esc(next.text)}</i>` : ''}</div>
          <div class="cn-fd-terms">The business never sees the site. Only people who actually go there and mention you count, and that takes weeks.</div>
          ${perks.length ? `<div class="cn-fd-draft">🎁 Earned: ${perks.map(p => esc(p.text)).join('; ')}<div class="cn-fd-terms">Applies by itself when they pay ${esc(b.name)} in the story.</div></div>` : ''}
          ${(b.tiers ?? []).length ? `<div class="cn-fd-terms">Perks: ${b.tiers.map(t => `${t.at} → ${esc(t.text)}${n >= t.at ? ' ✓' : ''}`).join(' · ')}</div>` : ''}
          ${untagged.length ? `<div class="cn-fd-row"><select class="text_pole" data-fd-rel="${esc(b.id)}">${untagged.map(p => `<option value="${esc(p.id)}">${esc(p.release.title ?? p.title)}</option>`).join('')}</select><button class="menu_button cn-fd-btn" data-fd="tag-release" data-id="${esc(b.id)}">🏷 Tag on this release</button></div>` : ''}
        </div>`;
    }).join('') || '<p class="cn-fd-empty">No businesses yet.</p>';
}

/** The tag box under a comment or message: which business, and the words of the reply. */
function tagBox(s, x) {
    if (!tagOpen.has(x.id)) return '';
    const shops = Object.values(s.businesses ?? {}).filter(b => !(x.tags ?? []).includes(b.id));
    if (!shops.length) return '<div class="cn-fd-terms">Every business is already tagged here.</div>';
    const b0 = shops[0];
    const draft = typed[`tag:${x.id}`] ?? (x.reply ? '' : `${b0.person ? `${b0.person} at ` : ''}${b0.name} ${b0.handle ?? ''}`.trim());
    return `<div class="cn-fd-write" style="flex-wrap: wrap"><select class="text_pole" data-fd-shop="${esc(x.id)}" style="flex: 1 1 100%">${shops.map(b => `<option value="${esc(b.id)}">${esc(b.name)}${b.handle ? ` ${esc(b.handle)}` : ''}</option>`).join('')}</select>
        <textarea class="text_pole" rows="2" data-fd-text="tag:${esc(x.id)}" placeholder="${x.reply ? 'Add a line with the tag (optional)' : 'Reply with the tag'}">${esc(draft)}</textarea>
        <button class="menu_button cn-fd-btn cn-fd-primary" data-fd="tag-send" data-id="${esc(x.id)}">Post</button></div>`;
}
function tagBtn(s, x) {
    if (!Object.keys(s.businesses ?? {}).length) return '';
    const tagged = (x.tags ?? []).map(id => s.businesses?.[id]?.handle ?? s.businesses?.[id]?.name).filter(Boolean);
    return `<button class="menu_button cn-fd-btn" data-fd="tag-open" data-id="${esc(x.id)}" title="Tell them who to look up: who did the tattoos, where the lingerie is from">🏷 Tag</button>${tagged.length ? `<span class="cn-fd-tag">tagged ${esc(tagged.join(', '))}</span>` : ''}`;
}

function head(x, extra = '') {
    return `<div class="cn-fd-meta"><b>${esc(x.user)}</b>${extra}<span class="cn-fd-time">${when(x.at)}</span></div>`;
}

/** Draft, reply or reply box, shared by every kind of card. */
function answerBlock(x, sendOp, { canReply = true } = {}) {
    if (x.reply) return `<div class="cn-fd-reply">↳ ${x.replyBy ? `<b>${first(x.replyBy)}:</b> ` : ''}${esc(x.reply)}</div>`;
    const draft = x.draft ? `<div class="cn-fd-draft">✎ <i>Draft${x.draft.by ? ` by ${first(x.draft.by)}` : ''}:</i> "${esc(x.draft.text)}"
        <div class="cn-fd-row">${sendOp ? opBtn('Send draft', sendOp(x.draft.text, x.draft.by), 'cn-fd-primary') : ''}${opBtn('Discard', { op: 'fans.draft', item: x.id, clear: true })}</div></div>` : '';
    if (!canReply) return draft;
    const val = typed[x.id] ?? '';
    return `${draft}<div class="cn-fd-write"><textarea class="text_pole" rows="2" data-fd-text="${esc(x.id)}" placeholder="Write a reply…">${esc(val)}</textarea>
        <button class="menu_button cn-fd-btn" data-fd="send" data-id="${esc(x.id)}">Send</button></div>`;
}

function showBtn(x, onScreen) {
    return `<button class="menu_button cn-fd-btn" data-fd="show" data-id="${esc(x.id)}" title="Adds a line to your message showing this to the others, then closes">👁 Show in chat</button>${onScreen.has(x.id) ? '<span class="cn-fd-tag">on screen</span>' : ''}`;
}

// v0.98.2: a private message to the fan about their request (a question, a "working on it"), without
// answering the request itself; it lands in their Messages conversation too.
function requestMessage(o, m) {
    if (m.blocked || ['declined', 'delivered', 'expired', 'missed', 'refused'].includes(m.req?.status)) return '';
    const key = `conv:${o.id}:${m.user}`;
    return `<div class="cn-fd-write"><textarea class="text_pole" rows="2" data-fd-text="${esc(key)}" placeholder="Message ${esc(m.user)} about this…">${esc(typed[key] ?? '')}</textarea>
        <button class="menu_button cn-fd-btn" data-fd="conv-send" data-id="${esc(m.id)}" data-key="${esc(key)}" data-reply="">Send</button></div>`;
}

function requestCard(s, o, m, onScreen) {
    const r = m.req, call = CALL_KINDS.includes(r.kind), meetup = r.kind === 'meet';
    const status = { offered: 'your offer, waiting for their answer', new: r.askedCents ? `they offered ${money(r.priceCents)} instead of your ${money(r.askedCents)}` : 'not answered', countered: `you asked ${counterText(r)}, waiting`, accepted: 'accepted, still to do' }[r.status] ?? r.status;
    const terms = BOOKED_KINDS.includes(r.kind) ? `${bookedTerms(r)} · ${when(r.callAt)}` : `${money(r.priceCents)} · due ${when(r.due)}`;
    let actions = '';
    if (r.status === 'new') {
        const withText = (answer, label) => m.draft ? opBtn(`${label} + send draft`, { op: 'request.answer', request: m.id, answer, text: m.draft.text, by: m.draft.by }, answer === 'accept' ? 'cn-fd-primary' : '') : '';
        actions = `<div class="cn-fd-row">${withText('accept', 'Accept')}${withText('decline', 'Decline')}${opBtn('Accept', { op: 'request.answer', request: m.id, answer: 'accept' })}${opBtn('Decline', { op: 'request.answer', request: m.id, answer: 'decline' })}</div>
          <div class="cn-fd-row"><input type="number" step="0.01" min="0" inputmode="decimal" class="text_pole cn-fd-price" data-fd-price="${esc(m.id)}" placeholder="${meetup ? '$ per hour' : call ? '$ per minute' : '$'}"><button class="menu_button cn-fd-btn" data-fd="counter" data-id="${esc(m.id)}">Counter</button></div>`;
    } else if (r.status === 'accepted') {
        actions = meetup
            ? `<div class="cn-fd-row"><input type="number" min="0.5" step="0.5" class="text_pole cn-fd-price" data-fd-hrs="${esc(m.id)}" value="${r.minutes / 60}"><button class="menu_button cn-fd-btn cn-fd-primary" data-fd="met" data-id="${esc(m.id)}">Met: get paid (hours)</button></div>`
            : call
            ? `<div class="cn-fd-row"><input type="number" min="1" class="text_pole cn-fd-price" data-fd-min="${esc(m.id)}" value="${r.minutes}"><button class="menu_button cn-fd-btn cn-fd-primary" data-fd="called" data-id="${esc(m.id)}">Call done (minutes)</button></div>`
            : `<div class="cn-fd-row">${opBtn('Delivered: get paid', { op: 'request.deliver', request: m.id }, 'cn-fd-primary')}</div>`;
    }
    return `<div class="cn-fd-card${m.read ? '' : ' cn-fd-unread'}">
      ${head(m, ` <span class="cn-fd-tag">${esc(REQUEST_KINDS[r.kind])}</span>`)}
      <div class="cn-fd-terms">${terms} · <i>${esc(status)}</i></div>
      <div class="cn-fd-text">"${esc(m.text)}"</div>
      ${answerBlock(m, null, { canReply: false })}
      <div class="cn-fd-row">${showBtn(m, onScreen)}</div>
      ${actions}
      ${requestMessage(o, m)}
    </div>`;
}

/** The fan's newest private message to the channel (what a reply answers). */
const lastIn = items => [...items].reverse().find(x => !x.outbound && !x.project && !x.req && x.kind !== 'tip') ?? null;

/** v0.91: one fan, the whole conversation, a reply box, and what can be done next. */
function conversationCard(s, o, user, items) {
    const thread = fanThread(s, o, user).slice(-14);
    const unreadAny = items.some(x => !x.read && !x.outbound);
    const solo = soloFocus(s, o) === user;
    const latest = lastIn(items);
    const answered = latest && (latest.reply || items.some(x => x.outbound && x.at > latest.at));
    const anchor = latest ?? items[items.length - 1];
    const bubbles = thread.map(e => `<div class="cn-fd-bubble ${e.us ? 'us' : 'fan'}"><div class="cn-fd-bmeta">${e.us ? (e.by ? first(e.by) : 'You') : esc(user)} · ${esc(e.kind)} · ${when(e.at)}</div>${esc(e.text)}</div>`).join('');
    const open = items.filter(m => m.req && ['offered', 'new', 'countered', 'accepted'].includes(m.req.status));
    const reqLine = open.map(m => `<div class="cn-fd-terms">💲 ${esc(requestText(m, s.clock.now).replace(/^[^:]*: /, ''))}${m.req.status !== 'offered' ? ' · see Requests' : ''}</div>`).join('');
    const draft = latest?.draft && !latest.reply ? answerBlock(latest, (text, by) => ({ op: 'message.reply', message: latest.id, text, by }), { canReply: false }) : '';
    const key = `conv:${o.id}:${user}`;
    const write = `<div class="cn-fd-write"><textarea class="text_pole" rows="2" data-fd-text="${esc(key)}" placeholder="${answered || !latest ? `Message ${esc(user)}…` : `Reply to ${esc(user)}…`}">${esc(typed[key] ?? '')}</textarea>
        <button class="menu_button cn-fd-btn cn-fd-primary" data-fd="conv-send" data-id="${esc(anchor.id)}" data-key="${esc(key)}" data-reply="${latest && !answered ? esc(latest.id) : ''}">Send</button></div>`;
    const kinds = Object.entries(REQUEST_KINDS).filter(([k]) => !CALL_KINDS.includes(k));
    const offer = offerOpen.has(key) ? `<div class="cn-fd-row cn-fd-offer"><select class="text_pole" data-fd-okind="${esc(key)}">${kinds.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>
        <input type="number" step="1" min="1" inputmode="decimal" class="text_pole cn-fd-price" data-fd-oprice="${esc(key)}" placeholder="$">
        <input type="number" step="1" min="1" max="30" class="text_pole cn-fd-price" data-fd-odays="${esc(key)}" value="5" title="Days to deliver (a meetup: days until it)">
        <input type="number" step="0.5" min="0.5" max="24" class="text_pole cn-fd-price" data-fd-ohrs="${esc(key)}" value="3" title="Hours (a paid meetup only)">
        <button class="menu_button cn-fd-btn cn-fd-primary" data-fd="offer-send" data-id="${esc(anchor.id)}" data-key="${esc(key)}" data-user="${esc(user)}" data-outlet="${esc(o.id)}">Send offer</button></div>
        <div class="cn-fd-terms">Your price for what they asked for: the total, days (to deliver, or until a meetup) and hours (a meetup only). They answer in a while: yes, a haggle, or no. Then it is a request like any other.</div>` : '';
    return `<div class="cn-fd-card${unreadAny ? ' cn-fd-unread' : ''}${solo ? ' cn-fd-solo' : ''}">
      <div class="cn-fd-meta"><b>${esc(user)}</b>${solo ? ' <span class="cn-fd-tag">💬 on the table</span>' : ''}${latest && !answered ? ' <span class="cn-fd-tag">waiting for you</span>' : ''}<span class="cn-fd-time">${items.length} item${items.length === 1 ? '' : 's'}</span></div>
      <div class="cn-fd-thread">${bubbles}</div>
      ${reqLine}${draft}${write}
      <div class="cn-fd-row">${solo ? opBtn('✓ Done with this one', { op: 'fans.focus', clear: true }) : `<button class="menu_button cn-fd-btn" data-fd="talk" data-id="${esc(anchor.id)}" title="Puts only this conversation in front of everyone in the scene; the rest wait">💬 Talk about this</button>`}
        <button class="menu_button cn-fd-btn" data-fd="offer-open" data-key="${esc(key)}" title="Name your price for a custom they asked for">💲 Offer a price</button>${meetBtn(s, o, anchor)}${blockBtn(anchor)}</div>
      ${offer}
    </div>`;
}

function messageCard(s, o, m, onScreen) {
    const about = m.about ? [...(o.inbox ?? []), ...(o.comments ?? [])].find(y => y.id === m.about) : null;
    if (m.outbound) return `<div class="cn-fd-card cn-fd-out"><div class="cn-fd-meta"><b>${m.by ? first(m.by) : 'You'} → ${esc(m.user)}</b> <span class="cn-fd-tag">private message</span><span class="cn-fd-time">${when(m.at)}</span></div><div class="cn-fd-text">"${esc(m.text)}"</div></div>`;
    return `<div class="cn-fd-card${m.read ? '' : ' cn-fd-unread'}">
      ${head(m, `${m.kind === 'tip' ? ` <span class="cn-fd-tag">tip ${money(m.tipCents)}</span>` : ''}${m.regular ? ' <span class="cn-fd-tag">regular</span>' : ''}${m.shared ? ` <span class="cn-fd-tag">🔁 shared, ~${m.shared} viewers</span>` : ''}`)}
      ${about?.outbound ? `<div class="cn-fd-terms">answering your private message: "${esc(about.text)}"</div>` : about?.reply ? `<div class="cn-fd-terms">answering: "${esc(about.reply)}"</div>` : ''}
      <div class="cn-fd-text">"${esc(m.text)}"</div>
      ${answerBlock(m, (text, by) => ({ op: 'message.reply', message: m.id, text, by }))}
      <div class="cn-fd-row">${showBtn(m, onScreen)}${tagBtn(s, m)}${meetBtn(s, o, m)}${blockBtn(m)}</div>
      ${tagBox(s, m)}
    </div>`;
}

function commentCard(s, o, c, onScreen) {
    const p = s.projects?.[c.project];
    const title = p ? (p.release?.title ?? p.title) : '?';
    return `<div class="cn-fd-card${c.read ? '' : ' cn-fd-unread'}${c.removed ? ' cn-fd-removed' : ''}">
      ${head(c, `${c.badge ? ` <span class="cn-fd-tag">${esc(c.badge)}</span>` : ''}${c.pinned ? ' 📌' : ''}${c.shared ? ` <span class="cn-fd-tag">🔁 shared, ~${c.shared} viewers</span>` : ''}`)}
      <div class="cn-fd-terms">on “${esc(title)}”</div>
      <div class="cn-fd-text">${c.removed ? '<s>' : ''}"${esc(c.text)}"${c.removed ? '</s>' : ''}</div>
      ${c.removed ? '' : answerBlock(c, (text, by) => ({ op: 'comment.set', comment: c.id, reply: text, by }))}
      ${c.removed ? '' : `<div class="cn-fd-row">${showBtn(c, onScreen)}${tagBtn(s, c)}<button class="menu_button cn-fd-btn" data-fd="dm-open" data-id="${esc(c.id)}" title="Send ${esc(c.user)} a private message">✉ Message</button>${opBtn(c.pinned ? 'Unpin' : '📌 Pin', { op: 'comment.set', comment: c.id, pinned: !c.pinned })}${opBtn('Delete', { op: 'comment.set', comment: c.id, removed: true })}${meetBtn(s, o, c)}${blockBtn(c)}</div>`}
      ${tagBox(s, c)}
      ${dmOpen.has(c.id) ? `<div class="cn-fd-write"><textarea class="text_pole" rows="2" data-fd-text="dm:${esc(c.id)}" placeholder="Private message to ${esc(c.user)}…">${esc(typed[`dm:${c.id}`] ?? '')}</textarea><button class="menu_button cn-fd-btn cn-fd-primary" data-fd="dm-send" data-id="${esc(c.id)}">Send</button></div>` : ''}
    </div>`;
}

/** v0.89: draft the person behind a fan, or show who they are. */
function meetBtn(s, o, x) {
    if (!x.user || x.user === 'anonymous') return '';
    const p = fanPerson(s, o, x.user);
    if (p) return `<span class="cn-fd-tag" title="This fan is a person in the story">👤 ${esc(p.name)}</span>`;
    return `<button class="menu_button cn-fd-btn" data-fd="meet" data-outlet="${esc(o.id)}" data-user="${esc(x.user)}" title="Draft the person behind ${esc(x.user)} (name, looks, personality, voice, stances, In bed profile) for a meetup; you review it before it is saved">🤝 Meet this fan</button>`;
}

/** v0.89: the review screen for a drafted person. */
function meetPanel() {
    const head = `<div class="cn-fd-head"><b>Meet ${esc(meet.user)}</b><span class="cn-fd-clock"></span><button class="menu_button cn-fd-x" data-fd="meet-cancel" title="Close">✕</button></div>`;
    if (meet.busy) return `${head}<div class="cn-fd-body"><p class="cn-fd-empty">Drafting the person behind ${esc(meet.user)} from everything they wrote…</p></div>`;
    // v0.98.3: who is behind the handle; "as the story has them" reads how the chat talks about the fan.
    const pick = `<div class="cn-fd-row"><label class="cn-fd-terms">Who is behind ${esc(meet.user)}: <select class="text_pole" data-fd-gender>${[['', 'as the story has them'], ['woman', 'a woman'], ['man', 'a man'], ['nonbinary', 'nonbinary']].map(([v, l]) => `<option value="${v}"${(meet.gender ?? '') === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>`;
    if (!meet.person) return `${head}<div class="cn-fd-body">${pick}<p class="cn-fd-empty">${esc(meet.error ?? 'No draft')}</p><div class="cn-fd-row"><button class="menu_button cn-fd-btn cn-fd-primary" data-fd="meet-redo">Try again</button><button class="menu_button cn-fd-btn" data-fd="meet-cancel">Cancel</button></div></div>`;
    const json = JSON.stringify(meet.person, null, 2);
    return `${head}<div class="cn-fd-body">${pick}
      <div class="cn-fd-card">${personSummary(meet.person).map(l => `<div class="cn-fd-text">${esc(l)}</div>`).join('')}</div>
      <div class="cn-fd-terms">Nothing is saved yet. Edit any field below, then save. They join the story as someone not met yet: the story knows them as ${esc(meet.user)} until they give their name.</div>
      <textarea class="text_pole cn-fd-meet-json" rows="18" data-fd-meet>${esc(meet.edited ?? json)}</textarea>
      ${meet.error ? `<div class="cn-fd-terms">⚠ ${esc(meet.error)}</div>` : ''}
      <div class="cn-fd-row"><button class="menu_button cn-fd-btn cn-fd-primary" data-fd="meet-save">Save this person</button><button class="menu_button cn-fd-btn" data-fd="meet-redo" title="Draft again, with the choice above">Regenerate</button><button class="menu_button cn-fd-btn" data-fd="meet-cancel">Cancel</button></div>
    </div>`;
}

async function runDraft() {
    const g = root?.querySelector('[data-fd-gender]');
    if (g) meet.gender = g.value || null;
    meet.busy = true; meet.error = null; meet.person = null; meet.edited = null;
    renderDesk();
    try { Object.assign(meet, await draftPerson(meet.outlet, meet.user, { gender: meet.gender ?? null })); } catch (e) { meet.error = e.message; }
    meet.busy = false;
    renderDesk();
}

function blockBtn(x) {
    return `<button class="menu_button cn-fd-btn" data-fd="block" data-id="${esc(x.id)}" data-user="${esc(x.user)}" title="Hide everything from this fan from now on">🚫 Block</button>`;
}

async function commit(op) {
    try {
        const { applied, rejected } = await store.commitOps([].concat(op), 'user');
        if (rejected.length) toast('warning', rejected.map(r => r.reason).join('\n'));
        else if (!applied) toast('info', 'Nothing changed');
        window.dispatchEvent(new Event('cn:changed'));
    } catch (e) {
        toast('error', e.message);
    }
    renderDesk();
}

/** The player's own words: "by" is the player. */
function playerName() {
    return Object.values(store.current()?.state?.characters ?? {}).find(c => c.player)?.name;
}

// An input in the desk by its data attribute. (No CSS.escape: SillyTavern's page replaces the CSS object.)
function field(attr, value) {
    return [...root.querySelectorAll(`[${attr}]`)].find(el => el.getAttribute(attr) === value) ?? null;
}

async function onClick(e) {
    const t = e.target.closest('[data-fd]');
    if (!t) { if (e.target === root && !embed) closeDesk(); return; }
    e.preventDefault();
    const id = t.dataset.id;
    switch (t.dataset.fd) {
        case 'close': return closeDesk();
        case 'tab': tab = t.dataset.tab; return renderDesk();
        case 'filter': filter = t.dataset.v; return renderDesk();
        case 'op': return commit(JSON.parse(t.dataset.op));
        case 'meet': {
            meet = { outlet: t.dataset.outlet, user: t.dataset.user };
            return runDraft();
        }
        case 'meet-redo': return meet ? runDraft() : undefined;
        case 'meet-cancel': meet = null; return renderDesk();
        case 'meet-save': {
            if (!meet?.person) return;
            let p = meet.person;
            if (meet.edited != null) {
                try { p = cleanPerson(JSON.parse(meet.edited), { acts: meet.acts, taken: meet.taken }); } catch { p = null; }
                if (!p) { meet.error = 'The edited text is not valid: keep the JSON shape (quotes, commas, brackets) and a first and last name.'; return renderDesk(); }
            }
            try {
                const { applied, rejected } = await savePerson(meet.outlet, meet.user, p);
                if (rejected.length) toast('warning', `${p.name} saved, but some parts were refused:\n${rejected.map(r => r.reason).join('\n')}`);
                else toast('success', `${meet.user} is now ${p.name} (${applied} details saved)`);
                meet = null;
            } catch (e) { meet.error = e.message; }
            return renderDesk();
        }
        case 'autoreply': {
            if (autoBusy) return;
            autoN = Number(root.querySelector('[data-fd-auto]')?.value) || autoN;
            autoBusy = true;
            renderDesk();
            try {
                const r = await autoReply({ n: autoN });
                if (!r.done) toast('info', r.reason ?? 'No replies written');
                else toast('success', `${r.by?.join(' and ') ?? 'You'} answered ${r.done} comment${r.done === 1 ? '' : 's'}${r.rejected ? ` (${r.rejected} could not be saved)` : ''}`);
            } catch (err) {
                toast('error', `Auto-reply failed: ${err.message}`);
            } finally {
                autoBusy = false;
                renderDesk();
            }
            return;
        }
        case 'show': {
            const s = store.current()?.state;
            const ta = document.getElementById('send_textarea');
            if (!s || !ta) return;
            try {
                const { line, op } = showLine(s, id);
                registerDealt(line, op);
                ta.value = appendLine(ta.value, line);
                ta.dispatchEvent(new Event('input', { bubbles: true }));
                if (embed?.onShow) embed.onShow();
                else closeDesk();
                ta.focus();
            } catch (err) { toast('warning', err.message); }
            return;
        }
        case 'talk': {
            const s = store.current()?.state;
            const ta = document.getElementById('send_textarea');
            if (!s || !ta) return;
            try {
                const { line, op } = talkLine(s, id);
                registerDealt(line, op);
                ta.value = appendLine(ta.value, line);
                ta.dispatchEvent(new Event('input', { bubbles: true }));
                await commit(op);
                if (embed?.onShow) embed.onShow();
                else closeDesk();
                ta.focus();
            } catch (err) { toast('warning', err.message); }
            return;
        }
        case 'conv-send': {
            const key = t.dataset.key;
            const text = (typed[key] ?? '').trim();
            if (!text) return toast('info', 'Write the message first');
            delete typed[key];
            const by = playerName();
            const reply = t.dataset.reply;
            return commit(reply ? { op: 'message.reply', message: reply, text, by } : { op: 'fan.dm', to: id, text, by });
        }
        case 'offer-open': {
            const key = t.dataset.key;
            if (offerOpen.has(key)) offerOpen.delete(key); else offerOpen.add(key);
            return renderDesk();
        }
        case 'offer-send': {
            const key = t.dataset.key;
            const v = Number(field('data-fd-oprice', key)?.value);
            if (!(v > 0)) return toast('info', 'Enter a price');
            offerOpen.delete(key);
            const kind = field('data-fd-okind', key)?.value ?? 'video';
            const d = Number(field('data-fd-odays', key)?.value) || 5;
            const s = store.current()?.state;
            const at = kind === 'meet' && s ? `${formatISODate(s.clock.now, d)}T19:00:00` : undefined;
            return commit({ op: 'request.offer', outlet: t.dataset.outlet, user: t.dataset.user, kind, priceCents: Math.round(v * 100), days: d, ...(kind === 'meet' ? { hours: Number(field('data-fd-ohrs', key)?.value) || 3, at } : {}), by: playerName() });
        }
        case 'send': {
            const text = (typed[id] ?? '').trim();
            if (!text) return toast('info', 'Write the reply first');
            const s = store.current()?.state;
            const isComment = Object.values(s?.outlets ?? {}).some(o => (o.comments ?? []).some(c => c.id === id));
            delete typed[id];
            const by = playerName();
            return commit(isComment ? { op: 'comment.set', comment: id, reply: text, by } : { op: 'message.reply', message: id, text, by });
        }
        case 'tag-open': {
            if (tagOpen.has(id)) tagOpen.delete(id); else tagOpen.add(id);
            return renderDesk();
        }
        case 'tag-send': {
            const shop = field('data-fd-shop', id)?.value;
            if (!shop) return;
            const s = store.current()?.state;
            const isComment = Object.values(s?.outlets ?? {}).some(o => (o.comments ?? []).some(c => c.id === id));
            const item = Object.values(s?.outlets ?? {}).flatMap(o => [...(o.comments ?? []), ...(o.inbox ?? [])]).find(x => x.id === id);
            const text = (typed[`tag:${id}`] ?? field('data-fd-text', `tag:${id}`)?.value ?? '').trim();
            const ops = [];
            if (!item?.reply) {
                if (!text) return toast('info', 'Write the reply with the tag');
                const by = playerName();
                ops.push(isComment ? { op: 'comment.set', comment: id, reply: text, by } : { op: 'message.reply', message: id, text, by });
            }
            ops.push({ op: 'business.tag', business: shop, item: id });
            delete typed[`tag:${id}`];
            tagOpen.delete(id);
            return commit(ops);
        }
        case 'tag-release': {
            const project = field('data-fd-rel', id)?.value;
            if (project) return commit({ op: 'business.tag', business: id, project });
            return;
        }
        case 'dm-open': {
            if (dmOpen.has(id)) dmOpen.delete(id); else dmOpen.add(id);
            return renderDesk();
        }
        case 'dm-send': {
            const text = (typed[`dm:${id}`] ?? '').trim();
            if (!text) return toast('info', 'Write the message first');
            delete typed[`dm:${id}`];
            dmOpen.delete(id);
            return commit({ op: 'fan.dm', to: id, text, by: playerName() });
        }
        case 'block': {
            if (!confirm(`Block ${t.dataset.user}? Their comments and messages will be hidden from now on.`)) return;
            return commit({ op: 'fan.block', user: id });
        }
        case 'counter': {
            const v = Number(field('data-fd-price', id)?.value);
            if (!(v > 0)) return toast('info', 'Enter a price');
            return commit({ op: 'request.answer', request: id, answer: 'counter', priceCents: Math.round(v * 100) });
        }
        case 'met': {
            const h = Number(field('data-fd-hrs', id)?.value);
            if (!(h > 0)) return toast('info', 'Enter the hours');
            return commit({ op: 'request.deliver', request: id, minutes: Math.round(h * 60) });
        }
        case 'called': {
            const v = Number(field('data-fd-min', id)?.value);
            return commit({ op: 'request.deliver', request: id, minutes: v });
        }
    }
}
