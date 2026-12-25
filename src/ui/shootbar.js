// The director bar: a strip above the message box while a shoot is on set, and the quick
// planner when none is. Buttons that are story actions (record, cut, a new angle, a retake,
// stepping out of the scene, the wrap) add a line to the draft and record their changes when
// the message is sent; director's notes (next beat, a marked moment, keeping an unplanned turn)
// are recorded at once. Built for touch first: big targets, one scrolling row of buttons.

import { appendLine, registerDealt } from '../actions.js';
import { commitOps, current, isActive, settings } from '../store.js';
import { activeShoot, conceptsFor, defaultRoles, shootBarModel } from '../state/shoot.js';
import { cameraPlace } from '../state/media.js';
import { itemLabel } from '../state/gallery.js';
import { esc } from './panel.js';
import { openShoots } from './dashboard.js';
import { faceFor, generatePrompt, liveFrame, mediaArt, promptsFor } from '../shots.js';

let el = null;
let collapsed = false;
let angleOpen = false;
let planOpen = false;
let camPick = '';
const pending = [];
let stillBusy = false;

const first = (st, id) => st.characters[id]?.name.split(' ')[0] ?? id;
const textarea = () => document.getElementById('send_textarea');

function setDraft(v) {
    const ta = textarea();
    if (!ta) return;
    ta.value = v;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Toggle the quick planner (the "Shoot" button in the action bar). */
export function togglePlanner(force) {
    planOpen = force === undefined ? !planOpen : !!force;
    renderShootBar();
}

/** Cameras the director can use here: ones already in the room, and phones or cameras on hand. */
function cameraChoices(st) {
    const loc = st.scene?.location;
    const here = new Set(Object.values(st.characters).filter(c => c.location === loc).map(c => c.id));
    const out = [];
    for (const c of Object.values(st.cameras ?? {})) if (cameraPlace(st, c) === loc) out.push(c.name);
    for (const it of Object.values(st.items ?? {})) {
        if (!/\b(phone|smartphone|camera|camcorder|gopro)\b/i.test(it.name)) continue;
        const held = ['carried', 'worn'].includes(it.holder?.type) && here.has(it.holder.ref);
        const lying = it.holder?.type === 'place' && it.holder.ref === loc;
        if (!held && !lying) continue;
        const label = itemLabel(st, it);
        if (!out.some(n => n.toLowerCase() === label.toLowerCase())) out.push(label);
    }
    return out;
}

function playerId(st) {
    return Object.values(st.characters).find(c => c.player)?.id;
}

export function renderShootBar() {
    const st = isActive() ? current()?.state : null;
    const sh = st ? activeShoot(st) : null;
    if (!st || (!sh && !planOpen)) { el?.remove(); el = null; return; }
    if (!el || !document.body.contains(el)) {
        const form = document.getElementById('send_form');
        if (!form) return;
        el = document.createElement('div');
        el.id = 'cn-shootbar';
        el.className = 'cn-shootbar';
        form.parentNode.insertBefore(el, document.getElementById('cn-actionbar') ?? form);
        el.addEventListener('click', onClick);
    }
    el.innerHTML = sh ? barHtml(st) : plannerHtml(st);
    el.classList.toggle('cn-sb-live', !!sh);
}

function barHtml(st) {
    const b = shootBarModel(st);
    const cams = cameraChoices(st);
    if (!camPick || !cams.includes(camPick)) camPick = b.rolling[0]?.name ?? cams.find(n => /^(my|.*\bphone)/i.test(n) && n.toLowerCase().startsWith(first(st, playerId(st)).toLowerCase())) ?? cams[0] ?? '';
    const rec = b.rolling.length
        ? `<span class="cn-sb-rec" aria-label="Recording">● REC ${b.take ? `${b.take.minutes} min` : ''}</span>`
        : `<span class="cn-sb-idle">■ Not rolling</span>`;
    const cam = b.rolling.length ? b.rolling.map(c => `${esc(c.name)} · ${esc(c.shot)}${c.holder ? ` · ${esc(c.holder)}` : ''}`).join(', ') : esc(camPick || 'no camera here');
    const len = b.length;
    const lenText = `${len.final ? `~${len.final}` : '0'}${len.planned ? ` of ~${len.planned}` : ''} min`;
    const beat = b.beat ? `<b>Beat ${b.beat.n}/${b.beat.of}:</b> ${esc(b.beat.text)}${b.beat.next ? ` <span class="cn-sb-next">→ ${esc(b.beat.next)}</span>` : ' <span class="cn-sb-next">(last beat)</span>'}` : esc(b.idea || 'No beats planned');
    const flag = b.ooc ? '<span class="cn-sb-flag">Out of character</span>' : b.offScript ? `<span class="cn-sb-flag">Off script: ${esc(b.offScript)}</span>` : '';
    const wait = pending.length ? `<div class="cn-sb-pending">On send: ${pending.map(esc).join(' · ')}</div>` : '';
    const btn = (a, label, title, extra = '') => `<button type="button" class="menu_button cn-sb-b ${extra}" data-sb="${a}" title="${esc(title)}">${label}</button>`;
    const buttons = [
        b.rolling.length ? btn('cut', '■ Cut', 'Stop recording', 'cn-sb-cut') : btn('record', '● Record', `Start recording on ${camPick}`, 'cn-sb-recb'),
        b.beat?.next ? btn('next', '▶ Next beat', 'Move the script to the next beat') : '',
        btn('angle', '🎥 Angle', 'Reframe, hand the camera over, or set it down', angleOpen ? 'on' : ''),
        b.rolling.length || b.takes ? btn('retake', '⟲ Retake', 'Go again on this bit; the take so far is left out of the cut') : '',
        btn('mark', `★ Mark${b.marks ? ` (${b.marks})` : ''}`, 'Mark this moment as a highlight or thumbnail'),
        b.rolling.length ? btn('still', stillBusy ? '📷 …' : '📷 Still', 'Make a picture of what the camera sees right now (kept out of the chat; the video\'s Picture prompts in the Media tab show it)', stillBusy ? 'on' : '') : '',
        btn('ooc', b.ooc ? '↩ Back in' : '⏸ Out of character', b.ooc ? 'Step back into the scene' : 'Step out of the scene (the camera keeps rolling)'),
        b.offScript ? btn('keep', '✓ Keep it', 'Keep what happened: the plan adapts') + btn('back', '↶ Back to plan', 'Go back to the planned beat') : '',
        btn('wrap', '🎬 Wrap', 'End the shoot', 'cn-sb-wrap'),
        btn('collapse', collapsed ? '▴' : '▾', collapsed ? 'Show the director bar' : 'Shrink to one line', 'cn-sb-min'),
    ].join('');
    const loc = st.scene?.location;
    const people = Object.values(st.characters).filter(c => c.location === loc);
    const angles = angleOpen ? `<div class="cn-sb-angles" role="group" aria-label="Angle">
        ${cams.length > 1 && !b.rolling.length ? `<label class="cn-sb-cam">Camera <select data-sb-cam>${cams.map(n => `<option ${n === camPick ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>` : ''}
        ${['wide', 'medium', 'close', 'pov', 'selfie'].map(x => btn(`shot:${x}`, x === 'pov' ? 'POV' : x[0].toUpperCase() + x.slice(1), `${x} shot`)).join('')}
        ${people.map(c => btn(`hand:${c.id}`, `→ ${esc(c.name.split(' ')[0])}`, `Hand the camera to ${c.name}`)).join('')}
        ${btn('down', '⬇ Set it down', 'Put the camera on the tripod or a surface')}
    </div>` : '';
    const mini = collapsed ? buttons.split('</button>').filter(x => /data-sb="(record|cut|collapse)"/.test(x)).map(x => x + '</button>').join('') : '';
    return `<div class="cn-sb-top">${rec}<span class="cn-sb-title" title="${esc(b.title)}">${esc(b.title)}${b.private ? ' · private' : ''}</span><span class="cn-sb-len" title="${esc(`Planned ${len.planned ?? '?'} min · footage ${len.footage} min · likely final cut ${len.final} min`)}">${lenText}</span>${mini}</div>
        ${collapsed ? '' : `${stillsHtml(activeShoot(st))}<div class="cn-sb-cam-line">${cam}</div><div class="cn-sb-beat">${beat}</div>${flag}${wait}<div class="cn-sb-btns">${buttons}</div>${angles}`}`;
}

/** v0.80: the last stills made on this shoot, newest first. */
function stillsHtml(sh) {
    const list = (mediaArt(`shoot:${sh?.id}`).live ?? []).slice(-4).reverse();
    return list.length ? `<div class="cn-sb-stills">${list.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="Still from this shoot" loading="lazy"></a>`).join('')}</div>` : '';
}

async function takeStill(st) {
    if (stillBusy) return;
    const f = liveFrame(st);
    if (!f) return toastr.info('Nothing is rolling', 'Continuum Next');
    stillBusy = true;
    renderShootBar();
    try {
        await generatePrompt(`shoot:${f.shootId}`, 'live', promptsFor(st, f, settings().promptStyle), 12, faceFor(st, f));
    } catch (err) {
        toastr.error(String(err?.message ?? err), 'Continuum Next');
    } finally { stillBusy = false; renderShootBar(); }
}

function plannerHtml(st) {
    // In it by default: the player and whoever films with them (an agreement about videos), even
    // from the next room; anyone else here is helping until changed.
    const start = defaultRoles(st);
    const people = start.map(r => st.characters[r.id]);
    const roleOf = id => start.find(r => r.id === id)?.role ?? '';
    const planned = Object.values(st.shoots ?? {}).filter(x => x.status === 'planned');
    const list = planned.map(x => `<div class="cn-sb-plan"><span><b>${esc(x.title)}</b>${x.private ? ' · private' : ''}${x.length ? ` · ~${x.length} min` : x.beats.length ? ` · ${x.beats.length} beats` : ''}</span>
        <button type="button" class="menu_button cn-sb-b cn-sb-recb" data-sb="start:${esc(x.id)}">▶ Start</button><button type="button" class="menu_button cn-sb-b" data-sb="drop:${esc(x.id)}">✕</button></div>`).join('');
    return `<div class="cn-sb-top"><b>🎬 Plan a shoot</b><span class="cn-sb-title"></span><button type="button" class="menu_button cn-sb-b" data-sb="full" title="Beats with minutes and framing, room, wardrobe, props, and your shoots so far">Full planner</button><button type="button" class="menu_button cn-sb-b cn-sb-min" data-sb="closeplan" title="Close">✕</button></div>
      ${list}
      <form class="cn-sb-form" data-sb-form>
        ${Object.keys(st.shootConcepts ?? {}).length ? `<label class="cn-sb-wide">Kind of video<select class="text_pole" name="concept"><option value="">My own plan</option>${conceptOptions(conceptsFor(st, start.filter(r => r.role === 'cast').length))}</select></label>` : ''}
        <label>Title<input class="text_pole" name="title" maxlength="120" placeholder="What is this video?"></label>
        <label>For<select class="text_pole" name="for"><option value="channel">The channel</option><option value="private">Just for us (private)</option></select></label>
        <label class="cn-sb-wide">Idea<input class="text_pole" name="idea" maxlength="400" placeholder="One line: the concept"></label>
        <label>Length (min)<input class="text_pole" name="length" type="number" min="1" max="240" inputmode="numeric" placeholder="optional"></label>
        <label class="cn-sb-wide">Beats <span class="cn-muted">(optional, one per line; add "| 5" for minutes)</span><textarea class="text_pole" name="beats" rows="3" placeholder="He comes home and finds the trail | 2&#10;He wakes her slowly | 8&#10;She pulls him in | 5"></textarea></label>
        <fieldset class="cn-sb-wide"><legend>In it / helping</legend>${people.map(c => `<label class="cn-sb-who">${esc(c.name.split(' ')[0])} <select class="text_pole" name="role:${esc(c.id)}"><option value="cast" ${roleOf(c.id) === 'cast' ? 'selected' : ''}>in it</option><option value="crew" ${roleOf(c.id) === 'crew' ? 'selected' : ''}>helping</option><option value="">not part of it</option></select></label>`).join('')}</fieldset>
        <div class="cn-sb-wide cn-sb-row"><button type="submit" class="menu_button cn-sb-b" data-sb-submit="save">Save plan</button><button type="submit" class="menu_button cn-sb-b cn-sb-recb" data-sb-submit="start">▶ Save &amp; start</button></div>
      </form>`;
}

/** A story action: a line in the draft, recorded with its ops when the message is sent. */
function draftAction(line, ops, label) {
    const ta = textarea();
    if (!ta) return;
    registerDealt(line, ops);
    setDraft(appendLine(ta.value, line));
    if (label) pending.push(label);
    renderShootBar();
    ta.focus({ preventScroll: true });
}

async function now(ops, note) {
    try {
        const r = await commitOps(ops, 'user');
        if (r?.rejected?.length) toastr.warning(r.rejected.map(x => x.reason).join('; '), 'Continuum Next');
        else if (note) toastr.success(note, 'Continuum Next', { timeOut: 1500 });
        window.dispatchEvent(new Event('cn:changed'));
    } catch (e) { toastr.error(String(e?.message || e), 'Continuum Next'); }
}

function onClick(e) {
    const t = e.target.closest('[data-sb]');
    if (!t) return;
    e.preventDefault();
    const st = current()?.state;
    if (!st) return;
    const a = t.dataset.sb;
    const sh = activeShoot(st);
    const b = sh ? shootBarModel(st) : null;
    const me = playerId(st);
    const rollingCam = b?.rolling[0]?.name;
    const target = sh ? (sh.cast.find(id => id !== me) ?? sh.cast[0]) : null;
    if (a === 'collapse') { collapsed = !collapsed; return renderShootBar(); }
    if (a === 'closeplan') return togglePlanner(false);
    if (a === 'full') { planOpen = false; renderShootBar(); return openShoots(true); }
    if (a === 'angle') { angleOpen = !angleOpen; return renderShootBar(); }
    if (a.startsWith('start:')) { planOpen = false; return now([{ op: 'shoot.start', shoot: a.slice(6) }], 'Shoot on set'); }
    if (a.startsWith('drop:')) return now([{ op: 'shoot.drop', shoot: a.slice(5) }], 'Plan removed');
    if (!sh) return;
    if (a === 'record') {
        if (!camPick) return toastr.info('No phone or camera here to record with', 'Continuum Next');
        const cam = st.cameras?.[Object.keys(st.cameras ?? {}).find(k => st.cameras[k].name.toLowerCase() === camPick.toLowerCase())];
        const holder = cam?.holder ?? (cam?.place ? null : me);
        const op = { op: 'camera.set', camera: camPick, target: st.characters[target]?.name, shot: cam?.shot ?? (holder && sh.cast.includes(holder) ? 'pov' : 'medium'), on: true, ...(holder && !cam?.place ? { holder: st.characters[holder]?.name } : {}), ...(sh.project ? { project: sh.project } : {}) };
        return draftAction(`*I hit record on ${camPick}.*`, [op], 'Record');
    }
    if (a === 'cut') return draftAction('*I stop recording.*', b.rolling.map(c => ({ op: 'camera.set', camera: c.name, on: false })), 'Cut');
    if (a === 'next') return now([{ op: 'shoot.beat', to: 'next' }]);
    if (a === 'retake') return draftAction('*"Let\'s go again from the top of this bit."*', [{ op: 'shoot.retake' }], 'Retake');
    if (a === 'still') return takeStill(st);
    if (a === 'mark') return now([{ op: 'shoot.mark', note: b.beat ? `beat ${b.beat.n}` : '' }], 'Moment marked');
    if (a === 'ooc') return sh.ooc
        ? draftAction('*I step back into the scene.*', [{ op: 'shoot.ooc', on: false }], 'Back in character')
        : draftAction('*I step out of the scene for a second.*', [{ op: 'shoot.ooc', on: true }], 'Out of character');
    if (a === 'keep') return now([{ op: 'shoot.offscript', resolve: 'keep' }], 'Kept: the plan adapts');
    if (a === 'back') return now([{ op: 'shoot.offscript', resolve: 'back' }]);
    if (a === 'wrap') return draftAction('*"That\'s a wrap."*', [{ op: 'shoot.wrap' }], 'Wrap');
    const cam = rollingCam ?? camPick;
    if (!cam) return toastr.info('No camera here', 'Continuum Next');
    if (a.startsWith('shot:')) {
        const shot = a.slice(5);
        const words = { wide: 'pull back for a wide shot', medium: 'frame a medium shot', close: 'move in for a close-up', pov: 'switch to my point of view', selfie: 'flip it around for a selfie shot' };
        angleOpen = false;
        return draftAction(`*I ${words[shot]}.*`, [{ op: 'camera.set', camera: cam, shot }], `Angle: ${shot}`);
    }
    if (a.startsWith('hand:')) {
        const who = st.characters[a.slice(5)];
        angleOpen = false;
        return draftAction(who.id === me ? `*I take the camera back.*` : `*I hand the camera to ${who.name.split(' ')[0]}.*`, [{ op: 'camera.set', camera: cam, holder: who.name }], `Camera → ${who.name.split(' ')[0]}`);
    }
    if (a === 'down') { angleOpen = false; return draftAction('*I set the camera down on the tripod.*', [{ op: 'camera.set', camera: cam, place: st.scene.location }], 'Camera set down'); }
}

// The planner form (Save, or Save & start).
document.addEventListener('submit', e => {
    const f = e.target.closest?.('[data-sb-form]');
    if (!f) return;
    e.preventDefault();
    const st = current()?.state;
    if (!st) return;
    const d = new FormData(f);
    const startIt = e.submitter?.dataset.sbSubmit === 'start';
    const roles = [...d.entries()].filter(([k]) => k.startsWith('role:'));
    const name = id => st.characters[id]?.name;
    const beats = String(d.get('beats') ?? '').split('\n').map(x => x.trim()).filter(Boolean).map(x => {
        const [text, m] = x.split('|').map(y => y.trim());
        return Number(m) > 0 ? { text, minutes: Number(m) } : { text };
    });
    const op = {
        op: 'shoot.plan', title: String(d.get('title') ?? '').trim(), private: d.get('for') === 'private',
        idea: String(d.get('idea') ?? '').trim(),
        cast: roles.filter(([, v]) => v === 'cast').map(([k]) => name(k.slice(5))),
        crew: roles.filter(([, v]) => v === 'crew').map(([k]) => name(k.slice(5))),
        ...(beats.length ? { beats } : {}),
        ...(Number(d.get('length')) > 0 ? { length: Number(d.get('length')) } : {}),
        ...(d.get('concept') ? { concept: String(d.get('concept')) } : {}),
    };
    // A kind of video with no title of its own is called by the kind's name.
    if (!op.title && op.concept) op.title = st.shootConcepts?.[op.concept]?.name ?? '';
    if (!op.idea) delete op.idea;
    if (!op.title) return toastr.info('Give it a title, or pick a kind of video', 'Continuum Next');
    planOpen = !startIt && planOpen;
    now(startIt ? [op, { op: 'shoot.start', shoot: op.title }] : [op], startIt ? 'Shoot on set' : 'Plan saved').then(renderShootBar);
});

// The camera picker.
document.addEventListener('change', e => {
    if (!e.target.matches?.('[data-sb-cam]')) return;
    camPick = e.target.value;
    renderShootBar();
});

/** After a message is sent, the pending lines were recorded (or edited away). */
export function clearPending() {
    pending.length = 0;
}

// v0.99.68: kinds of video under their headings (the order the headings first come in).
function conceptOptions(list) {
    const order = [...new Set(list.map(c => c.group ?? ''))];
    const opt = c => `<option value="${esc(c.id)}">${esc(c.name)}${c.length ? ` · ~${c.length} min` : ''}</option>`;
    return order.map(g => { const xs = list.filter(c => (c.group ?? '') === g).map(opt).join(''); return g ? `<optgroup label="${esc(g)}">${xs}</optgroup>` : xs; }).join('');
}
