// Sex acts in the panel (v0.68): what two people are doing now (Body tab, with a form to set or end
// it by hand), what each body has (anatomy), and the switched-on packs' catalog (Packs tab).

import { catalogOf } from '../packs.js';
import { liveActs, anatomyOf, PARTS } from '../state/acts.js';
import { actLine, bodyOf } from '../state/physical.js';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const attr = o => esc(JSON.stringify(o));
const FAMILY_TEXT = { penetration: 'Penetration', oral: 'Oral', hands: 'Hands', breasts: 'Breasts', rub: 'Rubbing', mutual: 'Both at once', watch: 'Watching' };

/** The Body tab's "Doing" lines and the form to set an act by hand. Empty when no pack has a catalog. */
export function actsBlock(s, chatPacks) {
    const cat = catalogOf(chatPacks);
    const loc = s.scene.location;
    const here = Object.values(s.characters).filter(c => loc && c.location === loc);
    const live = liveActs(s, here.map(c => c.id));
    if (!cat.acts.length && !live.length) return '';
    const lines = live.map(x => `<div class="cn-small"><b>Doing:</b> ${esc(actLine(s, x))} <span class="cn-muted">(until ${esc(x.until.slice(11, 16))})</span> <a href="#" data-cn="op" data-op="${attr({ op: 'act.end', a: x.a, b: x.b })}" title="They stop">✕</a></div>`).join('');
    if (!cat.acts.length || here.length < 2) return lines || '<div class="cn-small"><b>Doing:</b> nothing</div>';
    const cur = live[0];
    const who = (name, sel) => `<select class="text_pole" name="${name}">${here.map(c => `<option value="${esc(c.id)}"${c.id === sel ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`;
    const byFamily = list => {
        const groups = new Map();
        for (const e of list) for (const f of [].concat(e.family ?? e.fits?.[0] ?? '')) (groups.get(f) ?? groups.set(f, []).get(f)).push(e);
        return groups;
    };
    const acts = [...byFamily(cat.acts)].map(([f, l]) => `<optgroup label="${esc(FAMILY_TEXT[f] ?? f)}">${l.map(e => `<option value="${esc(e.id)}" data-family="${esc(e.family)}"${e.id === cur?.act ? ' selected' : ''}>${esc(e.label)}</option>`).join('')}</optgroup>`).join('');
    const curFamily = cat.acts.find(e => e.id === (cur?.act ?? cat.acts[0].id))?.family;
    const positions = `<option value="">— position —</option>${cat.positions.map(e => `<option value="${esc(e.id)}" data-fits="${esc((e.fits ?? []).join(' '))}"${e.id === cur?.position?.id ? ' selected' : ''}${(e.fits ?? []).includes(curFamily) ? '' : ' disabled'}>${esc(e.label)}</option>`).join('')}`;
    const mods = cat.mods.map(e => `<label class="checkbox_label cn-small"><input type="checkbox" name="mods" value="${esc(e.id)}"${cur?.mods?.some(m => m.id === e.id) ? ' checked' : ''}> ${esc(e.label)}</label>`).join('');
    return `${lines}
      <form class="cn-form cn-act-form" data-form="act.set">
        ${who('a', cur?.a ?? here[0].id)}
        <select class="text_pole" name="act" data-cn-act-pick>${acts}</select>
        ${who('b', cur?.b ?? here[1].id)}
        <select class="text_pole" name="position">${positions}</select>
        <input class="text_pole" name="minutes" type="number" min="1" max="600" placeholder="minutes">
        <button class="menu_button" type="submit">Set what they are doing</button>
        <details class="cn-small"><summary>Where and with what</summary><div class="cn-pack-toggles">${mods}</div></details>
        <div class="cn-small cn-muted">First person: the one penetrating (or wearing the strap-on), using the mouth or the hands. If the bodies only fit the other way, they swap.</div>
      </form>`;
}

/** Picking an act greys out the positions that do not fit it. Returns true when it handled the change. */
export function actsChange(el) {
    if (!el.matches?.('[data-cn-act-pick]')) return false;
    const family = el.selectedOptions[0]?.dataset.family;
    const pos = el.form?.querySelector('select[name="position"]');
    for (const o of pos?.options ?? []) {
        if (!o.value) continue;
        o.disabled = !o.dataset.fits.split(' ').includes(family);
        if (o.disabled && o.selected) pos.value = '';
    }
    return true;
}

/** The act.set and anatomy.set forms, read into ops. */
export function actsFormOp(kind, form, fd) {
    const g = k => String(fd.get(k) ?? '').trim();
    if (kind === 'act.set') return { op: kind, a: g('a'), b: g('b'), act: g('act'), ...(g('position') ? { position: g('position') } : {}), mods: fd.getAll('mods').map(String), ...(g('minutes') ? { minutes: Number(g('minutes')) } : {}) };
    if (kind === 'anatomy.set') return { op: kind, who: form.dataset.who, has: fd.getAll('has').map(String) };
    return null;
}

/** On a Body card: what the body has, as set by hand or read from the story. */
export function anatomyLine(s, c) {
    const set = Array.isArray(bodyOf(s, c.id).anatomy);
    const has = anatomyOf(s, c.id);
    const label = { penis: 'Penis', vulva: 'Vulva', breasts: 'Breasts' };
    return `<form class="cn-form" data-form="anatomy.set" data-who="${esc(c.id)}"><span class="cn-small"><b>Anatomy</b> <span class="cn-muted">(${set ? 'set by hand' : has ? 'from the story' : 'not known: nothing is refused'})</span></span>
      ${PARTS.map(p => `<label class="checkbox_label cn-small"><input type="checkbox" name="has" value="${p}"${has?.has(p) ? ' checked' : ''}> ${label[p]}</label>`).join('')}
      <button class="menu_button" type="submit">Set</button>
      ${set ? `<a href="#" class="cn-small" data-cn="op" data-op="${attr({ op: 'anatomy.set', who: c.id, has: null })}">read it from the story</a>` : ''}</form>`;
}

/** The Packs tab: a pack's catalog, collapsed. */
export function catalogBlock(p) {
    if (!p.acts?.length && !p.positions?.length) return '';
    const ab = t => esc(String(t ?? '').replace(/\{a\}/g, 'A').replace(/\{b\}/g, 'B'));
    const list = (title, l) => l?.length ? `<details><summary class="cn-small"><b>${title}</b> (${l.length})</summary>${l.map(e => `<div class="cn-cat-entry"><b>${esc(e.label)}</b>${e.narrate ? ` <span class="cn-small">${ab(e.narrate)}</span>` : ''}</div>`).join('')}</details>` : '';
    return `<details class="cn-pack-catalog"><summary class="cn-small"><b>Catalog:</b> ${p.acts?.length ?? 0} acts · ${p.positions?.length ?? 0} positions · ${p.mods?.length ?? 0} places and props</summary>
      <div class="cn-small cn-muted">The tracker records which act and position two people are in; your own message can start or change one for the reply that answers it; each reply is told how to write it. A is the one penetrating, using the mouth or the hands; B receives. Set one by hand in the Body tab.</div>
      ${list('Acts', p.acts)}${list('Positions', p.positions)}${list('Places and props', p.mods)}</details>`;
}
