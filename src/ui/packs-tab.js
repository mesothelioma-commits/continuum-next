// The Packs tab (v0.67): switch this chat's narration packs on or off, set their options, and
// add packs from the library. Changes apply to the next reply.

import * as store from '../store.js';
import { library } from '../library.js';
import { buildStyle } from '../inject.js';
import { chatPackActions, isSwitchable, packOptions } from '../packs.js';
import { catalogBlock } from './acts-ui.js';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STAGE_TEXT = { flirting: 'Flirting', foreplay: 'Foreplay', sex: 'Sex', close: 'Close to coming', climax: 'Climax', afterglow: 'Afterglow' };

function optionField(id, o, v) {
    const data = `data-pack="${esc(id)}" data-pack-opt="${esc(o.id)}"`;
    const help = o.describe ? `<span class="cn-small">${esc(o.describe)}</span>` : '';
    if (o.kind === 'toggle') return `<div><label class="checkbox_label cn-pack-toggle"><input type="checkbox" ${data} ${v ? 'checked' : ''}> ${esc(o.label)}</label>${help ? `<div class="cn-pack-help">${help}</div>` : ''}</div>`;
    if (o.kind === 'choice') return `<label class="cn-pack-field">${esc(o.label)}<select class="text_pole" ${data}>${o.choices.map(c => `<option value="${esc(c.id)}" ${c.id === v ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select>${help}</label>`;
    return `<label class="cn-pack-field cn-pack-wide">${esc(o.label)}<textarea class="text_pole" rows="2" maxlength="1000" ${data}>${esc(v)}</textarea>${help}</label>`;
}

// v0.76: one switch per platform the chat could use (from its world, campaign and packs).
function platformBlock(id) {
    const list = store.chatPlatforms();
    if (!list.length) return '<div class="cn-small cn-muted">No platforms are defined for this chat yet.</div>';
    const kinds = { subscription: 'subscriptions + pay-per-view', clips: 'clip store', tube: 'free tube site', cam: 'live cam' };
    return `<div class="cn-pack-group">Platforms</div><div class="cn-pack-toggles">${list.map(x => `<div><label class="checkbox_label cn-pack-toggle"><input type="checkbox" data-pack="${esc(id)}" data-pack-opt="platform-${esc(x.id)}" ${x.on ? 'checked' : ''} ${x.locked && x.on ? 'disabled' : ''}> ${esc(x.name)} <span class="cn-tag">${esc(kinds[x.kind] ?? x.kind)}</span></label>${x.locked && x.on ? '<div class="cn-pack-help"><span class="cn-small">Stays on: this chat has a channel or a posted video there.</span></div>' : x.about ? `<div class="cn-pack-help"><span class="cn-small">${esc(x.about)}</span></div>` : ''}</div>`).join('')}</div>`;
}

function card(id, e) {
    const p = e.pack;
    const opts = packOptions(p, e.options);
    const groups = new Map();
    for (const o of p.options ?? []) {
        const g = o.group ?? (o.kind === 'toggle' ? 'Switches' : '');
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(o);
    }
    const body = [...groups.entries()].map(([g, list]) => {
        const toggles = list.filter(o => o.kind === 'toggle'), rest = list.filter(o => o.kind !== 'toggle');
        return `${g ? `<div class="cn-pack-group">${esc(g)}</div>` : ''}${rest.length ? `<div class="cn-grid">${rest.map(o => optionField(id, o, opts[o.id])).join('')}</div>` : ''}${toggles.length ? `<div class="cn-pack-toggles">${toggles.map(o => optionField(id, o, opts[o.id])).join('')}</div>` : ''}`;
    }).join('');
    return `
      <div class="cn-card cn-pack ${e.on ? 'cn-pack-on' : ''}">
        <div class="cn-card-head">
          <label class="checkbox_label cn-pack-switch"><input type="checkbox" data-pack-on="${esc(id)}" ${e.on ? 'checked' : ''}> <b>${esc(p.title)}</b></label>
          <span class="cn-tag">${esc(p.version)}</span>${p.adult ? '<span class="cn-tag cn-adult">18+</span>' : ''}
          <span class="cn-tag">${e.from === 'campaign' ? 'from the campaign' : 'added'}</span>
        </div>
        ${p.describe ? `<div class="cn-small">${esc(p.describe)}</div>` : ''}
        ${e.on && p.platforms ? platformBlock(id) : ''}
        ${e.on ? body : (p.options?.length ? '<div class="cn-small cn-muted">Switch it on to set its options.</div>' : '')}
        ${e.on && isSwitchable(p) ? (() => { const a = chatPackActions({ [id]: e }); return a.length ? `<div class="cn-small">Buttons: ${a.map(x => esc(x.label)).join(', ')}</div>` : ''; })() : ''}
        ${catalogBlock(p)}
        ${e.from !== 'campaign' ? `<div class="cn-row"><button class="menu_button cn-btn" data-cn="pack-remove" data-id="${esc(id)}">Remove from this chat</button></div>` : ''}
      </div>`;
}

export function packsTab() {
    const packs = store.chatPacks();
    const ids = Object.keys(packs).sort((a, b) => packs[a].pack.title.localeCompare(packs[b].pack.title));
    const anyOn = ids.some(id => packs[id].on);
    let stage = null;
    try { stage = anyOn ? buildStyle().stage : null; } catch { /* the tab still shows */ }
    const more = library.packs().filter(p => !packs[p.id] || packs[p.id].pack.version !== p.version);
    return `
      <p class="cn-muted">Packs you switch per chat. Narration packs change how the story is told; others (like drinks and smokes) add what people can use, with their own buttons. Switch them on or off and change their options at any time; the next reply follows.</p>
      ${anyOn ? `<div class="cn-row cn-small">Scene now: <b>${esc(stage ? STAGE_TEXT[stage] : 'nothing intimate')}</b></div>` : ''}
      ${ids.length ? ids.map(id => card(id, packs[id])).join('') : '<p class="cn-small">This chat has no narration packs yet.</p>'}
      <h4>Add from the library</h4>
      ${more.length ? more.map(p => `
        <div class="cn-row cn-wrap cn-pack-lib">
          <b>${esc(p.title)}</b> <span class="cn-tag">${esc(p.version)}</span>${p.adult ? '<span class="cn-tag cn-adult">18+</span>' : ''}
          <span class="cn-small">${esc(p.describe)}</span>
          <button class="menu_button cn-btn" data-cn="pack-add" data-id="${esc(p.id)}">${packs[p.id] ? 'Update to this version' : 'Add to this chat'}</button>
        </div>`).join('') : '<p class="cn-small">No other packs in the library. Import a pack file in Setup to add one.</p>'}`;
}

/** Clicks on the tab. Returns true when it handled one. */
export async function packsClick(t, { confirmBox, toast, refresh }) {
    const act = t.dataset.cn;
    if (act !== 'pack-add' && act !== 'pack-remove') return false;
    try {
        if (act === 'pack-add') {
            const p = library.pack(t.dataset.id);
            if (!p) throw new Error('That pack is no longer in the library');
            await store.addChatPack(p);
            toast('success', `${p.title} ${p.version} is in this chat. Switch it on to use it.`);
        } else {
            const e = store.chatPacks()[t.dataset.id];
            if (e && await confirmBox(`Remove ${e.pack.title} from this chat? You can add it again from the library.`)) await store.removeChatPack(t.dataset.id);
        }
    } catch (err) { toast('error', err.message); }
    refresh();
    return true;
}

/** Changes on the tab (the on switch and the options). Returns true when it handled one. */
export async function packsChange(el, { confirmBox, toast, refresh }) {
    const id = el.dataset.packOn ?? el.dataset.pack;
    if (!id) return false;
    const e = store.chatPacks()[id];
    if (!e) return true;
    try {
        if (el.dataset.packOn !== undefined) {
            const on = el.checked;
            let adultOk = false;
            if (on && e.pack.adult && !e.adultOk) {
                adultOk = await confirmBox(`${e.pack.title} writes explicit sexual content (18+). Switch it on for this chat?`);
                if (!adultOk) { el.checked = false; return true; }
            }
            await store.setChatPack(id, { on, adultOk });
            toast('success', `${e.pack.title} is ${on ? 'on' : 'off'} from the next reply`);
            window.dispatchEvent(new Event('cn:changed'));
        } else {
            if (e.pack.platforms && el.dataset.packOpt?.startsWith('platform-')) {
                await store.setChatPack(id, { options: { [el.dataset.packOpt]: el.checked } });
                window.dispatchEvent(new Event('cn:changed'));
                refresh();
                return true;
            }
            const o = (e.pack.options ?? []).find(x => x.id === el.dataset.packOpt);
            if (!o) return true;
            await store.setChatPack(id, { options: { [o.id]: o.kind === 'toggle' ? el.checked : el.value } });
            window.dispatchEvent(new Event('cn:changed'));
        }
    } catch (err) { toast('error', err.message); }
    refresh();
    return true;
}
