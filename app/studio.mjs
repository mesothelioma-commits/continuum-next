// The shoot tools in the app: the Shoots app's data and the director bar, and every button as a named action.
// The browser names an action and its fields; the ops are built here, from the same pure functions the
// SillyTavern dashboard uses (src/dashboard.js), so both places plan, film, edit and post alike.
import { registerDealt } from '../src/actions.js';
import { applyConcept, conceptChoices, draftLength, editModel, editOps, pitchLine, postModel, postOps, readyToPost, shootDraft, shootPlanOps, shootsModel } from '../src/dashboard.js';
import { itemLabel } from '../src/state/gallery.js';
import { cameraPlace } from '../src/state/media.js';
import { playerId } from '../src/state/model.js';
import { activeShoot, shootBarModel } from '../src/state/shoot.js';

const first = (s, id) => s.characters[id]?.name.split(' ')[0] ?? id;
const SHOTS = ['wide', 'medium', 'close', 'pov', 'selfie'];
const SHOT_LINES = { wide: 'pull back for a wide shot', medium: 'frame a medium shot', close: 'move in for a close-up', pov: 'switch to my point of view', selfie: 'flip it around for a selfie shot' };

/** Cameras and phones in the room: tracked cameras here, and phones or cameras held or lying here. */
export function cameraChoices(s) {
    const loc = s.scene?.location;
    const here = new Set(Object.values(s.characters).filter(c => c.location === loc).map(c => c.id));
    const out = [];
    for (const c of Object.values(s.cameras ?? {})) if (cameraPlace(s, c) === loc) out.push(c.name);
    for (const it of Object.values(s.items ?? {})) {
        if (!/\b(phone|smartphone|camera|camcorder|gopro)\b/i.test(it.name)) continue;
        const held = ['carried', 'worn'].includes(it.holder?.type) && here.has(it.holder.ref);
        const lying = it.holder?.type === 'place' && it.holder.ref === loc;
        if (!held && !lying) continue;
        const label = itemLabel(s, it);
        if (!out.some(n => n.toLowerCase() === label.toLowerCase())) out.push(label);
    }
    return out;
}

/** The director bar while a shoot is on set (null otherwise): the shoot, the cameras, who is here. */
export function directorBar(s) {
    const b = shootBarModel(s);
    if (!b) return null;
    const me = playerId(s);
    const cams = cameraChoices(s);
    const mine = first(s, me).toLowerCase();
    const camera = b.rolling[0]?.name ?? cams.find(n => n.toLowerCase().startsWith(mine) && /phone/i.test(n)) ?? cams[0] ?? null;
    const loc = s.scene?.location;
    const people = Object.values(s.characters).filter(c => c.location === loc).map(c => ({ id: c.id, first: first(s, c.id), me: c.id === me }));
    return { ...b, cameras: cams, camera, people, shots: SHOTS };
}

/** Everything the Shoots app shows; a filmed shoot carries its edit panel and where it can be posted. */
export function studioView(s) {
    const x = shootsModel(s);
    if (!x) return null;
    const safe = fn => { try { return fn(); } catch { return null; } };
    return {
        ...x,
        wrapped: x.wrapped.map(sh => ({ ...sh, edit: safe(() => editModel(s, sh.id)), post: safe(() => postModel(s, sh.id)) })),
        ready: readyToPost(s).map(p => ({ ...p, post: safe(() => postModel(s, p.id)) })),
        concepts: Object.keys(s.shootConcepts ?? {}).length > 0,
    };
}

// What the browser may send as a draft: short strings, a roles map and beats; nothing else is read.
const str = (v, max) => String(v ?? '').slice(0, max);
function cleanDraft(s, d = {}) {
    const roles = {};
    for (const [k, v] of Object.entries(d.roles ?? {})) if (s.characters[k] && ['cast', 'crew', ''].includes(v)) roles[k] = v;
    return {
        id: d.id && s.shoots?.[d.id] ? d.id : null, title: str(d.title, 120), private: !!d.private, idea: str(d.idea, 400),
        room: d.room && s.places?.[d.room] ? d.room : '', wardrobe: str(d.wardrobe, 300), props: str(d.props, 300),
        length: Number(d.length) > 0 ? Math.min(240, Math.round(Number(d.length))) : '',
        beats: (Array.isArray(d.beats) ? d.beats : []).slice(0, 40).map(b => ({ text: str(b?.text, 300), minutes: Number(b?.minutes) > 0 ? Math.min(120, Number(b.minutes)) : '', angle: SHOTS.includes(b?.angle) || b?.angle === 'overhead' ? b.angle : String(b?.angle ?? '').slice(0, 20) })),
        roles, concept: d.concept && s.shootConcepts?.[d.concept] ? d.concept : '',
    };
}
const withChoices = (s, draft) => ({ data: { draft, concepts: conceptChoices(s, draft), length: draftLength(draft) } });

/**
 * A director action that happens in the story: a line for the player's message, and the ops it
 * stands for, applied when that message is sent (as the SillyTavern director bar does).
 */
function inStory(line, ops) {
    registerDealt(line, ops);
    return { line, dealt: true };
}

// The camera rolling, else the one the player picked (if it is here), else the bar's default.
const camOf = (bar, a) => bar.rolling[0]?.name ?? bar.cameras.find(n => n === a.camera) ?? bar.camera;

function onSet(s) {
    const sh = activeShoot(s);
    return sh ? { sh, b: shootBarModel(s), me: playerId(s) } : null;
}

/** The Shoots app's and the director bar's actions, by kind. Each gives { ops, line } or { data } or { error }. */
export const STUDIO = {
    shootDraft: (s, a) => withChoices(s, shootDraft(s, a.shoot && s.shoots?.[a.shoot] ? a.shoot : null)),
    shootConcept: (s, a) => { const d = cleanDraft(s, a.draft); return withChoices(s, a.concept ? applyConcept(s, d, String(a.concept)) : { ...d, concept: '' }); },
    shootLength: (s, a) => ({ data: { length: draftLength(cleanDraft(s, a.draft)) } }),
    shootPlan: (s, a) => shootPlanOps(s, cleanDraft(s, a.draft), { start: !!a.start }),
    shootStart: (s, a) => (activeShoot(s) ? { error: `"${activeShoot(s).title}" is still on set: wrap it first.` } : { ops: [{ op: 'shoot.start', shoot: String(a.shoot ?? '') }] }),
    shootDrop: (s, a) => ({ ops: [{ op: 'shoot.drop', shoot: String(a.shoot ?? '') }] }),
    shootPitch: (s, a) => ({ line: pitchLine(s, a.draft ? cleanDraft(s, a.draft) : a.shoot && s.shoots?.[a.shoot] ? shootDraft(s, a.shoot) : null) }),
    shootEditPreview: (s, a) => { const m = editModel(s, String(a.shoot ?? ''), { by: a.by || null, thumb: a.thumb ?? null }); return m ? { data: m } : { error: 'Only a filmed shoot can be edited.' }; },
    shootEdit: (s, a) => editOps(s, { shoot: String(a.shoot ?? ''), by: a.by || null, thumb: a.thumb ?? null }),
    shootPost: (s, a) => postOps(s, { shoot: String(a.shoot ?? ''), outlet: String(a.outlet ?? ''), access: a.access, price: str(a.price, 12), title: str(a.title, 120) }),

    // The director bar: what changes the plan's bookkeeping happens now; what happens in the room goes in the message.
    dirNext: s => (onSet(s) ? { ops: [{ op: 'shoot.beat', to: 'next' }] } : { error: 'Nothing is on set.' }),
    dirMark: s => { const o = onSet(s); return o ? { ops: [{ op: 'shoot.mark', note: o.b.beat ? `beat ${o.b.beat.n}` : '' }] } : { error: 'Nothing is on set.' }; },
    dirKeep: s => (onSet(s) ? { ops: [{ op: 'shoot.offscript', resolve: 'keep' }] } : { error: 'Nothing is on set.' }),
    dirBack: s => (onSet(s) ? { ops: [{ op: 'shoot.offscript', resolve: 'back' }] } : { error: 'Nothing is on set.' }),
    dirRecord: (s, a) => {
        const o = onSet(s);
        if (!o) return { error: 'Nothing is on set.' };
        const cams = cameraChoices(s);
        const name = cams.find(n => n === a.camera) ?? directorBar(s).camera;
        if (!name) return { error: 'No phone or camera here to record with.' };
        const cam = Object.values(s.cameras ?? {}).find(c => c.name.toLowerCase() === name.toLowerCase());
        const holder = cam?.holder ?? (cam?.place ? null : o.me);
        const target = o.sh.cast.find(id => id !== o.me) ?? o.sh.cast[0];
        return inStory(`*I hit record on ${name}.*`, [{
            op: 'camera.set', camera: name, target: s.characters[target]?.name, shot: cam?.shot ?? (holder && o.sh.cast.includes(holder) ? 'pov' : 'medium'), on: true,
            ...(holder && !cam?.place ? { holder: s.characters[holder]?.name } : {}), ...(o.sh.project ? { project: o.sh.project } : {}),
        }]);
    },
    dirCut: s => { const o = onSet(s); return o?.b.rolling.length ? inStory('*I stop recording.*', o.b.rolling.map(c => ({ op: 'camera.set', camera: c.name, on: false }))) : { error: 'Nothing is recording.' }; },
    dirRetake: s => (onSet(s) ? inStory('*"Let\'s go again from the top of this bit."*', [{ op: 'shoot.retake' }]) : { error: 'Nothing is on set.' }),
    dirOoc: s => { const o = onSet(s); if (!o) return { error: 'Nothing is on set.' }; return o.sh.ooc ? inStory('*I step back into the scene.*', [{ op: 'shoot.ooc', on: false }]) : inStory('*I step out of the scene for a second.*', [{ op: 'shoot.ooc', on: true }]); },
    dirWrap: s => (onSet(s) ? inStory('*"That\'s a wrap."*', [{ op: 'shoot.wrap' }]) : { error: 'Nothing is on set.' }),
    dirShot: (s, a) => {
        const bar = onSet(s) && directorBar(s);
        if (!bar?.camera) return { error: 'No camera here.' };
        const cam = camOf(bar, a);
        if (!SHOTS.includes(a.shot)) return { error: 'Wide, medium, close, POV or selfie.' };
        return inStory(`*I ${SHOT_LINES[a.shot]}.*`, [{ op: 'camera.set', camera: cam, shot: a.shot }]);
    },
    dirHand: (s, a) => {
        const bar = onSet(s) && directorBar(s);
        if (!bar?.camera) return { error: 'No camera here.' };
        const cam = camOf(bar, a);
        const who = bar.people.find(p => p.id === a.who);
        if (!who) return { error: 'They are not here.' };
        return inStory(who.me ? '*I take the camera back.*' : `*I hand the camera to ${who.first}.*`, [{ op: 'camera.set', camera: cam, holder: s.characters[who.id].name }]);
    },
    dirDown: (s, a) => { const bar = onSet(s) && directorBar(s); return bar?.camera ? inStory('*I set the camera down on the tripod.*', [{ op: 'camera.set', camera: camOf(bar, a), place: s.scene.location }]) : { error: 'No camera here.' }; },
};
