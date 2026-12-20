// Stances in the panel (v0.70): how each character feels about doing things (Agreements tab), with
// the stance changeable in place, a form to add one, how they changed in the story, and who
// pushed past whose no lately.

import { catalogOf } from '../packs.js';
import { PUSH_HOURS, STANCES } from '../state/stances.js';
import { diffMinutes } from '../clock.js';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const attr = o => esc(JSON.stringify(o));
const label = st => st[0].toUpperCase() + st.slice(1);
const when = t => String(t).replace('T', ' ').slice(0, 16);

/** The Agreements tab's Stances section. */
export function stancesBlock(s, chatPacks) {
    const chars = Object.values(s.characters);
    const first = id => String(s.characters[id]?.name ?? id).split(' ')[0];
    const cat = catalogOf(chatPacks);
    const named = [...cat.acts, ...cat.positions, ...cat.mods];
    const actName = id => named.find(x => x.id === id)?.label ?? id;
    const pick = (cur, attrs) => `<select class="text_pole cn-in" ${attrs}>${STANCES.map(x => `<option value="${x}" ${x === cur ? 'selected' : ''}>${label(x)}</option>`).join('')}</select>`;
    const people = chars.map(c => {
        const list = Object.values(s.stances?.[c.id] ?? {}).sort((a, b) => STANCES.indexOf(a.stance) - STANCES.indexOf(b.stance) || a.what.localeCompare(b.what));
        if (!list.length) return '';
        return `<div class="cn-card"><div class="cn-card-head"><b>${esc(c.name)}</b></div>
          ${list.map(st => `<div class="cn-row cn-wrap cn-stance">
            <span>${esc(st.what)}${st.act ? ` <span class="cn-tag" title="Matches the catalog entry">${esc(actName(st.act))}</span>` : ''}</span>
            ${pick(st.stance, `data-cn-stance="${esc(st.id)}" data-who="${esc(c.id)}" aria-label="${esc(`${c.name}'s stance on ${st.what}`)}"`)}
            <button class="menu_button cn-btn" data-cn="op" data-op="${attr({ op: 'stance.set', who: c.id, what: st.what, remove: st.id })}" title="Remove this stance" aria-label="Remove ${esc(st.what)}">✕</button>
            ${st.words?.length ? `<div class="cn-small cn-muted">Also: ${esc(st.words.join(', '))}</div>` : ''}
            ${st.note ? `<div class="cn-small cn-muted">${esc(st.note)}</div>` : ''}
            ${st.shifts?.length ? `<details><summary class="cn-small">Changed in the story (${st.shifts.length})</summary>${st.shifts.slice().reverse().map(h => `<div class="cn-small">${esc(when(h.at))} · ${esc(label(h.from))} → ${esc(label(h.to))}: ${esc(h.why)}</div>`).join('')}</details>` : ''}
          </div>`).join('')}</div>`;
    }).join('');
    const pushes = (s.pushes ?? []).filter(p => diffMinutes(p.at, s.clock.now) < PUSH_HOURS * 60).slice().reverse();
    return `
      <h4>Stances</h4>
      <p class="cn-muted">How each character feels about doing something. With <i>Their own choices</i> switched on (Packs tab), what your message has them do is answered from this and the moment. Hard limits are never crossed; anything not listed depends on the moment.</p>
      ${people || '<p class="cn-muted">No stances recorded.</p>'}
      ${chars.length ? `<form class="cn-form cn-stance-form" data-form="stance.set">
        <select class="text_pole" name="who" aria-label="Who">${chars.map(c => `<option value="${esc(c.id)}" ${c.player ? '' : 'selected'}>${esc(c.name)}</option>`).join('')}</select>
        <input class="text_pole" name="what" placeholder="What (e.g. anal sex, being filmed, lending money)" required maxlength="80" aria-label="What">
        ${pick('dislikes', 'name="stance" aria-label="Stance"')}
        ${named.length ? `<select class="text_pole" name="act" aria-label="Catalog entry"><option value="">no catalog entry</option>${cat.acts.map(a => `<option value="${esc(a.id)}">Act: ${esc(a.label)}</option>`).join('')}${cat.positions.map(a => `<option value="${esc(a.id)}">Position: ${esc(a.label)}</option>`).join('')}${cat.mods.map(a => `<option value="${esc(a.id)}">Extra: ${esc(a.label)}</option>`).join('')}</select>` : ''}
        <input class="text_pole" name="words" placeholder="Other words for it, separated by commas" aria-label="Other words">
        <button class="menu_button" type="submit">Add stance</button></form>` : ''}
      ${pushes.length ? `<h4>Pushed past a no (last ${PUSH_HOURS} hours)</h4>${pushes.map(p => `<div class="cn-small">${esc(when(p.at))} · ${esc(first(p.by))} pushed ${esc(first(p.who))} about ${esc(p.what)}${p.n > 1 ? ` (${p.n} times)` : ''}${p.hard ? ' · over a hard limit' : ''}${p.ends ? ' · ended the scene' : ''}</div>`).join('')}` : ''}`;
}

/** A stance changed in its dropdown: the op, or null when the element is not one. */
export function stanceChangeOp(el, s) {
    if (!el.matches?.('[data-cn-stance]')) return null;
    const st = s.stances?.[el.dataset.who]?.[el.dataset.cnStance];
    return st ? { op: 'stance.set', who: el.dataset.who, what: st.what, stance: el.value } : null;
}

/** The add-a-stance form, read into an op. */
export function stanceFormOp(fd) {
    const g = k => String(fd.get(k) ?? '').trim();
    const words = g('words').split(',').map(w => w.trim()).filter(Boolean).slice(0, 12);
    return { op: 'stance.set', who: g('who'), what: g('what'), stance: g('stance'), ...(g('act') ? { act: g('act') } : {}), ...(words.length ? { words } : {}) };
}
