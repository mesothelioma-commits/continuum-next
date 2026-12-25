// Shoots: a planned video (for a channel or just for the people in it), filmed beat by beat.
// v0.61. A plan holds the idea or the beats, who is cast and who helps, and a target length;
// starting it makes it the shoot on set. Takes follow the cameras: whenever a camera linked to
// the shoot rolls, a take is open, whether a button or the story turned it on. Beats, marked
// moments, retakes and stepping out of character are the director's own record.
//
// Lengths: planned (the target, or the beats' minutes), footage (every take), and the likely
// final cut (kept takes, less the head and tail that get trimmed).
//
// Pure state module: no DOM, no SillyTavern.

import { diffMinutes, formatClock } from '../clock.js';
import { charId, fail, lookup, newId, playerId } from './model.js';
import { cameraPlace, frame } from './media.js';
import { skillLevel } from './gear.js';
import { KIT_ROLES, kitBonus, operatorBonus, OPERATOR_MAX } from './kit.js';
import { projectOf } from './production.js';

export const BEAT_MINUTES = 3;          // a beat with no length of its own
export const TRIM = 0.12;               // share of each kept take cut as head, tail and dead air
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const first = (s, id) => s.characters[id]?.name.split(' ')[0] ?? id;

/** The shoot on set, if any. */
export function activeShoot(s) {
    const sh = s.shootOn && s.shoots?.[s.shootOn];
    return sh && sh.status === 'active' ? sh : null;
}

export function shootOf(s, ref) {
    if (!ref) {
        const on = activeShoot(s);
        if (on) return on;
        const planned = Object.values(s.shoots ?? {}).filter(x => x.status === 'planned').sort((a, b) => String(b.at).localeCompare(String(a.at)));
        return planned[0] ?? fail('No shoot is planned');
    }
    const id = lookup(s.shoots ?? {}, ref, { filter: x => x.status !== 'wrapped' }) ?? lookup(s.shoots ?? {}, ref) ?? Object.values(s.shoots ?? {}).find(x => x.project && x.project === lookup(s.projects ?? {}, ref))?.id;
    return (id && s.shoots[id]) || fail(`Unknown shoot "${ref}"`);
}

function beatsOf(list) {
    return [].concat(list ?? []).map(b => (typeof b === 'string' ? { text: b } : b ?? {})).map(b => ({
        text: str(b.text, 300) || fail('A beat needs text'),
        ...(b.minutes != null ? { minutes: Math.max(0.5, Math.min(120, Number(b.minutes) || BEAT_MINUTES)) } : {}),
        ...(b.angle ? { angle: str(b.angle, 60) } : {}),
    })).slice(0, 30);
}

const people = (s, list) => [...new Set([].concat(list ?? []).filter(Boolean).map(x => charId(s, x)))];

/** Planned, footage and likely final length, in minutes. */
export function shootLength(s, sh) {
    const planned = sh.length ?? (sh.beats.length ? Math.round(sh.beats.reduce((a, b) => a + (b.minutes ?? BEAT_MINUTES), 0)) : null);
    let footage = 0, kept = 0;
    for (const t of sh.takes) {
        const m = t.end ? t.minutes : Math.max(0, diffMinutes(t.at, s.clock.now));
        footage += m;
        if (!t.retake) kept += m;
    }
    return { planned, footage: Math.round(footage), final: Math.round(kept * (1 - TRIM)) };
}

/** Cameras rolling for this shoot right now. */
export function rollingFor(s, sh) {
    return Object.values(s.cameras ?? {}).filter(c => c.on && (sh.project ? c.project === sh.project : c.shoot === sh.id || (!c.project && cameraPlace(s, c) === s.scene.location)));
}

export const SHOOT_OPS = {
    /**
     * { title, private?, idea?, room?, wardrobe?, props?, cast?, crew?, beats?: [text | {text, minutes?, angle?}],
     *   length? (target minutes), project?, shoot? } Plans a shoot, or updates the plan with that title
     *   (or, with shoot, that plan: it may then be renamed).
     *   Beats: a given list replaces the plan's; while on set, the beat in progress keeps its place.
     */
    'shoot.plan'(s, op, ctx, { OPS }) {
        s.shoots ??= {};
        const title = str(op.title, 120) || fail('A shoot needs a title');
        const beats = op.beats !== undefined ? beatsOf(op.beats) : undefined;
        const cast = op.cast !== undefined ? people(s, op.cast) : undefined;
        const crew = op.crew !== undefined ? people(s, op.crew) : undefined;
        const length = op.length != null ? Math.max(1, Math.min(240, Math.round(Number(op.length)) || 0)) || fail('length is minutes') : undefined;
        const room = op.room ? (lookup(s.places, op.room) ?? fail(`Unknown place "${op.room}"`)) : undefined;
        const concept = op.concept ? conceptOf(s, op.concept) : null;
        let sh = op.shoot ? shootOf(s, op.shoot) : Object.values(s.shoots).find(x => x.status !== 'wrapped' && x.title.toLowerCase() === title.toLowerCase());
        if (sh?.status === 'wrapped') fail(`"${sh.title}" is wrapped: plan a new shoot`);
        if (sh && op.shoot && sh.title !== title) {
            if (Object.values(s.shoots).some(x => x !== sh && x.status !== 'wrapped' && x.title.toLowerCase() === title.toLowerCase())) fail(`Another shoot is already called "${title}"`);
            sh.title = title;
        }
        if (!sh) {
            const id = newId(s.shoots, title);
            sh = s.shoots[id] = { id, title, private: !!op.private, status: 'planned', idea: '', room: null, wardrobe: '', props: '', cast: [], crew: [], beats: [], length: null, beat: 0, takes: [], marks: [], ooc: false, offScript: null, project: null, at: s.clock.now };
        }
        if (op.private !== undefined) sh.private = !!op.private;
        if (op.idea !== undefined) sh.idea = str(op.idea, 400);
        if (room !== undefined) sh.room = room;
        if (op.wardrobe !== undefined) sh.wardrobe = str(op.wardrobe, 300);
        if (op.props !== undefined) sh.props = str(op.props, 300);
        if (cast !== undefined) sh.cast = cast;
        if (crew !== undefined) sh.crew = crew.filter(c => !sh.cast.includes(c));
        if (beats !== undefined) { sh.beats = beats; sh.beat = Math.min(sh.beat, Math.max(0, beats.length - 1)); }
        if (length !== undefined) sh.length = length;
        if (!sh.cast.length) sh.cast = [playerId(s)].filter(Boolean);
        // A concept fills what the plan leaves open: its beats (with the cast's names), length, idea, wardrobe and props.
        if (concept) {
            sh.concept = concept.id;
            if (beats === undefined && !sh.beats.length && concept.beats.length) sh.beats = beatsOf(fillNames(s, concept.beats, sh.cast));
            if (length === undefined && sh.length == null && concept.length) sh.length = concept.length;
            if (op.idea === undefined && !sh.idea) sh.idea = fillText(s, concept.describe, sh.cast);
            if (op.wardrobe === undefined && !sh.wardrobe && concept.wardrobe) sh.wardrobe = concept.wardrobe;
            if (op.props === undefined && !sh.props && concept.props) sh.props = concept.props;
        }
        // For a channel: the video is a project, so it can be edited, priced and released.
        if (!sh.private) {
            if (op.project) sh.project = projectOf(s, op.project).id;
            if (!sh.project) {
                const existing = Object.values(s.projects ?? {}).find(p => !['released', 'archived'].includes(p.stage) && p.title.toLowerCase() === title.toLowerCase());
                sh.project = existing?.id ?? OPS['project.add'](s, { title, kind: 'video', participants: sh.cast }, ctx);
            }
            const p = s.projects[sh.project];
            p.participants = [...new Set([...p.participants, ...sh.cast])];
            if (sh.beats.length) p.script = sh.beats.map((b, i) => `${i + 1}. ${b.text}`).join('\n').slice(0, 1500);
            else if (sh.idea && !p.script) p.script = sh.idea;
        } else sh.project = null;
        return sh.id;
    },
    /** Start filming a planned shoot: it is the one on set until it wraps. */
    'shoot.start'(s, op) {
        if (activeShoot(s)) fail(`"${activeShoot(s).title}" is still on set: wrap it first`);
        const sh = shootOf(s, op.shoot);
        if (sh.status === 'wrapped') fail(`"${sh.title}" is already wrapped`);
        sh.status = 'active';
        sh.started = s.clock.now;
        s.shootOn = sh.id;
        return sh.id;
    },
    /** The next (or a given) beat of the plan. */
    'shoot.beat'(s, op) {
        const sh = activeShoot(s) ?? fail('No shoot is on set');
        if (!sh.beats.length) fail('This shoot has no beats');
        const to = op.to === 'back' ? sh.beat - 1 : op.to === undefined || op.to === 'next' ? sh.beat + 1 : Math.round(Number(op.to)) - 1;
        if (!(to >= 0 && to < sh.beats.length)) fail(to >= sh.beats.length ? 'That was the last beat' : 'No such beat');
        sh.beat = to;
        sh.offScript = null;
    },
    /** A moment worth keeping: a highlight or a thumbnail. */
    'shoot.mark'(s, op, ctx) {
        if (ctx?.src === 'model') fail('Moments are marked by the director');
        const sh = activeShoot(s) ?? fail('No shoot is on set');
        const open = sh.takes.find(t => !t.end);
        sh.marks.push({ at: s.clock.now, beat: sh.beat, take: open?.n ?? null, note: str(op.note, 200), thumb: !!op.thumb });
        if (sh.marks.length > 40) sh.marks.shift();
    },
    /** Go again: the take so far is a retake (left out of the cut), and a new one starts here. */
    'shoot.retake'(s, op) {
        const sh = activeShoot(s) ?? fail('No shoot is on set');
        const open = sh.takes.find(t => !t.end) ?? [...sh.takes].reverse().find(t => !t.retake) ?? fail('Nothing filmed yet to go again on');
        open.retake = true;
        if (!open.end) {
            closeTake(s, sh, open);
            if (rollingFor(s, sh).length) openTake(s, sh);
        }
    },
    /** Stepping out of the scene (the camera may keep rolling), and back in. */
    'shoot.ooc'(s, op) {
        const sh = activeShoot(s) ?? fail('No shoot is on set');
        sh.ooc = op.on === undefined ? !sh.ooc : !!op.on;
    },
    /** The story went off the plan ({ note }); the director keeps it (the plan adapts) or goes back. */
    'shoot.offscript'(s, op, ctx) {
        const sh = activeShoot(s) ?? fail('No shoot is on set');
        if (op.resolve === 'keep') {
            if (sh.offScript && sh.beats.length) sh.beats.splice(sh.beat + 1, 0, { text: `(kept) ${sh.offScript}` }), sh.beat += 1;
            sh.offScript = null;
            return;
        }
        if (op.resolve === 'back') { sh.offScript = null; return; }
        sh.offScript = str(op.note, 240) || fail('Say what went off the plan (note)');
    },
    /** That's a wrap: cameras stop, the takes go to editing. */
    'shoot.wrap'(s, op, ctx, { OPS }) {
        const sh = activeShoot(s) ?? fail('No shoot is on set');
        for (const c of rollingFor(s, sh)) OPS['camera.set'](s, { camera: c.id, on: false }, ctx, { OPS });
        const open = sh.takes.find(t => !t.end);
        if (open) closeTake(s, sh, open);
        sh.status = 'wrapped';
        sh.wrapped = s.clock.now;
        sh.ooc = false;
        s.shootOn = null;
    },
    /**
     * { shoot?, by, thumb?: mark number (1-based) } The edit: who cuts it and which marked moment is
     * the thumbnail. Scores the video and sets the project's quality; it is ready to post.
     * Can be done again (a new cut) until the video is posted.
     */
    'shoot.edit'(s, op) {
        const sh = op.shoot ? shootOf(s, op.shoot) : Object.values(s.shoots ?? {}).filter(x => x.status === 'wrapped' && !s.projects?.[x.project]?.release).sort((a, b) => String(b.wrapped).localeCompare(String(a.wrapped)))[0] ?? fail('No wrapped shoot to edit');
        if (sh.status !== 'wrapped') fail('Wrap the shoot before editing it');
        if (!sh.takes.some(t => !t.retake && t.minutes > 0)) fail('Nothing usable was filmed');
        const p = sh.project ? s.projects?.[sh.project] : null;
        if (p?.release) fail('Already posted: the cut is final');
        const by = charId(s, op.by ?? playerId(s));
        const thumb = op.thumb != null ? Math.round(Number(op.thumb)) : null;
        if (thumb != null && !(thumb >= 1 && thumb <= sh.marks.length)) fail(`No marked moment ${thumb}`);
        const sc = shootScore(s, sh, { by, thumb });
        sh.edit = { by, at: s.clock.now, thumb, score: sc.score, parts: sc.parts.map(x => ({ key: x.key, points: x.points })), final: sc.final, minutes: sc.editMinutes };
        if (p) {
            p.quality = sc.quality;
            const g = sc.parts.find(x => x.key === 'gear')?.points ?? 0;
            if (g) p.gear = g; else delete p.gear;
            if (!['ready', 'released', 'archived'].includes(p.stage)) p.stage = 'ready';
            p.assets.push({ kind: 'edit', label: `Final cut (${sc.final} min)`, at: s.clock.now, detail: `edited by ${first(s, by)}; score ${sc.score}/100` });
        }
        return sh.id;
    },
    /**
     * A kind of video a pack or campaign offers to start a plan from:
     * { id, name, describe, direction? (how the story plays it), beats?: [text | {text, minutes, angle}] with {a} and {b}
     *   for the first two cast members, length?, wardrobe?, props?, cast? (people it needs, default 2), weights? (score) }
     * { id, off: true } removes one.
     */
    'shoot.concept'(s, op, ctx) {
        if (ctx?.src === 'model') fail('Concepts come from the campaign or a pack');
        const id = str(op.id, 60).toLowerCase().replace(/[^a-z0-9-]+/g, '-') || fail('A concept needs an id');
        s.shootConcepts ??= {};
        if (op.off) { delete s.shootConcepts[id]; return id; }
        s.shootConcepts[id] = {
            id, name: str(op.name, 80) || fail('A concept needs a name'), describe: str(op.describe, 300), direction: str(op.direction, 400),
            beats: beatsOf(op.beats ?? []), length: op.length ? Math.max(1, Math.min(240, Math.round(Number(op.length)) || 0)) || null : null,
            wardrobe: str(op.wardrobe, 300), props: str(op.props, 300),
            cast: Math.max(1, Math.min(6, Math.round(Number(op.cast ?? 2)) || 2)),
            weights: op.weights ? weightsOf(op.weights) : null,
            tags: [].concat(op.tags ?? []).map(t => str(t, 30).toLowerCase()).filter(Boolean).slice(0, 8),
            // v0.99.68: a heading to list it under, so a long list of kinds stays easy to pick from.
            group: str(op.group, 40) || null,
        };
        return id;
    },
    /** How the score weighs its parts: { weights: { light, angles, beats, moments, retakes, editing, thumb, length } } (scaled to 100). */
    'shoot.scoring'(s, op, ctx) {
        if (ctx?.src === 'model') fail('Scoring comes from the campaign or a pack');
        s.shootScoring = op.weights ? { weights: weightsOf(op.weights) } : null;
    },
    /** By hand: take a plan away (nothing filmed is lost: footage lives in Media). */
    'shoot.drop'(s, op, ctx) {
        if (ctx?.src === 'model') fail('A plan is dropped by hand');
        const sh = shootOf(s, op.shoot);
        if (sh.status === 'active') fail('Wrap it first');
        delete s.shoots[sh.id];
    },
};
export const SHOOT_MODEL_OPS = ['shoot.plan', 'shoot.start', 'shoot.beat', 'shoot.retake', 'shoot.offscript', 'shoot.wrap', 'shoot.edit'];

function openTake(s, sh) {
    const cams = rollingFor(s, sh);
    sh.takes.push({ n: sh.takes.length + 1, at: s.clock.now, beat: sh.beat, beats: [sh.beat], cams: cams.map(c => c.name), shots: [...new Set(cams.map(c => c.shot))], retake: false, light: worstLight(s, cams) });
}
function closeTake(s, sh, t) {
    t.end = s.clock.now;
    t.minutes = Math.max(0, Math.round(diffMinutes(t.at, s.clock.now)));
}

/**
 * After each step: a camera the story turned on for the shoot joins it; takes open and close with
 * the cameras; an open take notes each beat and framing it covers.
 */
/**
 * A planned shoot whose video got filmed some other way (a camera rolling on its project, a take
 * logged, the video posted) is done: it wraps at the first take or the release, so the story
 * stops offering it as still to film.
 */
export function filmedPlans(s) {
    for (const sh of Object.values(s.shoots ?? {})) {
        if (sh.status !== 'planned') continue;
        const p = s.projects?.[sh.project] ?? s.projects?.[sh.id];
        const takes = (p?.assets ?? []).filter(a => a.kind === 'take' && a.at).map(a => a.at).sort();
        const when = takes[0] ?? p?.release?.at;
        if (!when) continue;
        sh.status = 'wrapped';
        sh.wrapped = when;
        sh.project = p.id;
        sh.filmedOutside = true;
    }
}

export function shootPass(s, OPS) {
    filmedPlans(s);
    const sh = activeShoot(s);
    if (!sh) return;
    // A camera rolling in the room with no project, while a channel shoot is on set: it is the shoot's.
    if (sh.project && s.projects?.[sh.project]) {
        for (const c of Object.values(s.cameras ?? {})) {
            if (!c.on || c.project || cameraPlace(s, c) !== s.scene.location) continue;
            c.project = sh.project;
            const p = s.projects[sh.project];
            if (!p.recording && OPS) try { OPS['project.record'](s, { project: p.id, on: true }); } catch { /* already */ }
        }
    }
    const rolling = rollingFor(s, sh);
    const open = sh.takes.find(t => !t.end);
    if (rolling.length && !open) openTake(s, sh);
    else if (!rolling.length && open) closeTake(s, sh, open);
    const now = sh.takes.find(t => !t.end);
    if (now) {
        if (!now.beats.includes(sh.beat)) now.beats.push(sh.beat);
        for (const c of rolling) { if (!now.shots.includes(c.shot)) now.shots.push(c.shot); if (!now.cams.includes(c.name)) now.cams.push(c.name); }
        const l = worstLight(s, rolling);
        if (LIGHT_RANK[l] > LIGHT_RANK[now.light ?? 'lit']) now.light = l;
    }
}

/**
 * Who a new plan starts with: the player and anyone in an agreement with them about filming
 * (a video, the channel, recording) are in it, wherever they are; anyone else in the room helps.
 * Other agreements (a date, a night out) make no one cast. With no filming agreement yet,
 * everyone in the room starts as cast. Returns [{ id, role, here }].
 */
export function defaultRoles(s) {
    const me = playerId(s);
    const loc = s.scene?.location;
    const outlets = Object.values(s.outlets ?? {}).map(o => o.name).filter(Boolean).map(n => n.toLowerCase());
    const filming = d => /\b(video|videos|film|filming|record|recording|shoot|camera|channel|collab|collaboration|content)\b/i.test(`${d.title} ${[].concat(d.terms ?? []).map(t => t?.text ?? t).join(' ')}`)
        || outlets.some(n => `${d.title}`.toLowerCase().includes(n));
    const partners = new Set(Object.values(s.deals ?? {}).filter(d => (d.parties ?? []).includes(me) && filming(d) && dealLive(d)).flatMap(d => d.parties));
    return Object.values(s.characters)
        .filter(c => c.id === me || partners.has(c.id) || c.location === loc)
        .map(c => ({ id: c.id, here: c.location === loc, role: c.id === me || partners.has(c.id) || !partners.size ? 'cast' : 'crew' }));
}
// Agreed (or done): not withdrawn, declined or cancelled. Same reading as dealStatus in ops.js,
// kept here because ops.js imports this module.
const dealLive = d => {
    if (d.closed) return d.closed === 'done';
    const r = Object.values(d.responses ?? {});
    return r.length > 0 && r.every(x => x.answer === 'yes');
};

const LIGHT_RANK = { lit: 0, dim: 1, dark: 2 };
function worstLight(s, cams) {
    let w = 'lit';
    for (const c of cams) { let l = 'lit'; try { l = frame(s, c).light; } catch { /* no frame */ } if (LIGHT_RANK[l] > LIGHT_RANK[w]) w = l; }
    return w;
}

// The score: 100 points over what makes a video good to watch, each with a tip when it falls short.
export const SCORE_PARTS = [
    { key: 'light', label: 'Light', max: 20 },
    { key: 'angles', label: 'Angle variety', max: 15 },
    { key: 'beats', label: 'Beats covered', max: 20 },
    { key: 'moments', label: 'Natural moments', max: 10 },
    { key: 'retakes', label: 'Retakes', max: 10 },
    { key: 'editing', label: 'Editing', max: 15 },
    { key: 'thumb', label: 'Thumbnail', max: 5 },
    { key: 'length', label: 'Length to plan', max: 5 },
];

/**
 * Score a wrapped shoot as it would be cut by `by` with thumbnail `thumb` (a mark, 1-based).
 * Returns { score, quality (0–10), final, editMinutes, parts: [{ key, label, max, points, tip }] }.
 */
export function shootScore(s, sh, { by = null, thumb = null } = {}) {
    const kept = sh.takes.filter(t => !t.retake && (t.minutes ?? 0) > 0);
    const footage = kept.reduce((a, t) => a + t.minutes, 0);
    const final = Math.round(footage * (1 - TRIM));
    const pts = {}, tip = {};
    // Light: each kept minute counts fully when lit, half when dim, not at all when dark.
    const lightShare = footage ? kept.reduce((a, t) => a + t.minutes * ({ lit: 1, dim: 0.5, dark: 0 }[t.light ?? 'lit'] ?? 1), 0) / footage : 0;
    pts.light = 20 * lightShare;
    if (lightShare < 1) tip.light = kept.some(t => t.light === 'dark') ? 'Some of it was too dark to see: turn on a light or open the curtains.' : 'Dim light makes grainy footage: a lamp or the ring light helps.';
    const shots = new Set(kept.flatMap(t => t.shots));
    pts.angles = [0, 6, 11, 15][Math.min(3, shots.size)];
    if (shots.size < 3) tip.angles = shots.size <= 1 ? 'One framing all the way through: mix in a wide shot and a close-up.' : 'Two framings: a third (POV, close-up or wide) keeps it lively.';
    const covered = new Set(kept.flatMap(t => t.beats));
    if (sh.beats.length) {
        pts.beats = 20 * covered.size / sh.beats.length;
        const missed = sh.beats.map((b, i) => (covered.has(i) ? null : i + 1)).filter(Boolean);
        if (missed.length) tip.beats = `Beat${missed.length > 1 ? 's' : ''} ${missed.join(', ')} never made it on camera.`;
    } else { pts.beats = 13; tip.beats = 'No beats planned: a few beats give the video a shape.'; }
    const kept2 = sh.beats.filter(b => /^\(kept\)/.test(b.text)).length;
    const moments = sh.marks.length + kept2;
    const want = Math.max(1, Math.round(final / 5));
    pts.moments = 10 * Math.min(1, moments / want);
    if (moments < want) tip.moments = moments ? `Mark more of the best moments (about one every 5 minutes).` : 'Nothing was marked: press Mark when something real happens on camera.';
    const retakes = sh.takes.filter(t => t.retake).length;
    const per = retakes / Math.max(1, sh.beats.length);
    pts.retakes = retakes === 0 ? 7 : per <= 1 ? 10 : Math.max(3, 10 - (per - 1) * 4);
    if (retakes === 0) tip.retakes = 'No retakes: going again on a weak bit tightens the cut.';
    else if (per > 1) tip.retakes = 'Lots of retakes: the energy drops when a bit is done over and over.';
    const skill = by ? skillLevel(s, by, 'editing') : 0;
    pts.editing = by ? 15 * Math.min(1, 0.25 + 0.75 * skill / 75) : 0;
    if (!by) tip.editing = 'Nobody has edited it yet.';
    else if (skill < 60) tip.editing = `${first(s, by)}'s editing is ${skill < 30 ? 'new' : 'still developing'}; practice, or someone more skilled, gives a cleaner cut.`;
    const markThumb = thumb ?? (sh.marks.findIndex(m => m.thumb) + 1 || null);
    pts.thumb = markThumb ? 5 : 2;
    if (!markThumb) tip.thumb = 'No thumbnail moment: pick a marked moment for it.';
    const planned = shootLength(s, sh).planned;
    if (planned) {
        const off = Math.abs(final - planned) / planned;
        pts.length = off <= 0.25 ? 5 : Math.max(0, 5 - (off - 0.25) * 10);
        if (off > 0.25) tip.length = final < planned ? `The cut runs ~${final} min, short of the ~${planned} planned.` : `The cut runs ~${final} min, long for the ~${planned} planned.`;
    } else pts.length = 4;
    // Weights: the concept's, else the campaign's or a pack's, else the defaults; the raw points scale to them.
    const w = (sh.concept && s.shootConcepts?.[sh.concept]?.weights) || s.shootScoring?.weights || null;
    const parts = SCORE_PARTS.map(p => {
        const max = w ? w[p.key] ?? 0 : p.max;
        return { ...p, max, points: Math.round(pts[p.key] / p.max * max * 10) / 10, tip: max ? tip[p.key] ?? null : null };
    }).filter(p => p.max > 0);
    // v0.99.47: gear better than a phone, its mic and a basic light adds up to 12 points (capped at 100).
    const kb = kitBonus(s);
    if (kb.points > 0) parts.push({ key: 'gear', label: 'Gear', max: 12, points: kb.points, tip: kb.parts.filter(p => p.points < KIT_ROLES[p.role].max).map(p => `better ${KIT_ROLES[p.role].label}`).join(', ').replace(/^./, c => c.toUpperCase()) + (kb.points < 12 ? ' would lift it further.' : '') || null });
    // v0.99.52: a skilled camera operator in the crew.
    const op = operatorBonus(s, sh.crew);
    if (op.points > 0) parts.push({ key: 'operator', label: 'Camera work', max: OPERATOR_MAX, points: op.points, tip: op.points < OPERATOR_MAX ? `${first(s, op.who)}'s camerawork is still growing; practice lifts it.` : null });
    const score = Math.min(100, Math.round(parts.reduce((a, p) => a + p.points, 0)));
    return { score, quality: Math.round(score) / 10, final, editMinutes: Math.round(final * (20 - 12 * Math.min(100, skill) / 100)), parts };
}

/** Weights for the score parts, scaled so they add up to 100. */
function weightsOf(v) {
    const raw = Object.fromEntries(SCORE_PARTS.map(p => [p.key, Math.max(0, Number(v?.[p.key] ?? 0)) || 0]));
    const sum = Object.values(raw).reduce((a, b) => a + b, 0) || fail(`weights need at least one of: ${SCORE_PARTS.map(p => p.key).join(', ')}`);
    return Object.fromEntries(Object.entries(raw).map(([k, x]) => [k, Math.round(x / sum * 1000) / 10]));
}

export function conceptOf(s, ref) {
    const id = lookup(s.shootConcepts ?? {}, String(ref)) ?? Object.values(s.shootConcepts ?? {}).find(c => c.name.toLowerCase() === String(ref).toLowerCase())?.id;
    return (id && s.shootConcepts[id]) || fail(`Unknown concept "${ref}"`);
}

/** Text with {a} and {b} filled in from the cast (first names). */
export function fillText(s, text, cast) {
    const nm = i => (cast[i] ? first(s, cast[i]) : i ? 'the other' : 'one of them');
    return String(text ?? '').replace(/\{a\}/g, nm(0)).replace(/\{b\}/g, nm(1));
}
export function fillNames(s, beats, cast) {
    return beats.map(b => ({ ...b, text: fillText(s, b.text, cast) }));
}

/**
 * v0.99.68: a few kinds of video to pitch from a long list: the campaign's own first, then kinds they have not
 * filmed lately, a different handful each day (so a list of dozens does not cost dozens of lines).
 */
export function pitchConcepts(s, concepts, n) {
    const recent = new Set(Object.values(s.shoots ?? {}).map(x => x.concept).filter(Boolean).slice(-12));
    const list = [...concepts].reverse();
    if (list.length <= n) return list;
    const fresh = list.filter(c => !recent.has(c.id));
    const pool = fresh.length >= n ? fresh : list;
    const start = parseInt(String(s.clock?.now ?? '').slice(0, 10).replace(/\D/g, '') || '0', 10) * 7 % pool.length;
    return Array.from({ length: n }, (_, i) => pool[(start + i * Math.max(1, Math.floor(pool.length / n))) % pool.length]).filter((c, i, a) => a.indexOf(c) === i);
}

/** Concepts for a cast of this size (all of them when it is not known), the closest fit first. */
export function conceptsFor(s, castSize = null) {
    const all = Object.values(s.shootConcepts ?? {});
    return castSize == null ? all : all.filter(c => c.cast <= Math.max(castSize, 1)).sort((a, b) => Math.abs(a.cast - castSize) - Math.abs(b.cast - castSize));
}

const mins = m => (m == null ? '?' : `${m} min`);

/** One line for the bar and the dashboard. */
export function lengthText(s, sh) {
    const l = shootLength(s, sh);
    return `${l.planned ? `planned ~${mins(l.planned)}` : 'no length planned'}; footage ${mins(l.footage)}; likely final cut ~${mins(l.final)}`;
}

/** Story notes while a shoot is on set (and the plans waiting). */
export function shootLines(s, recentText = null) {
    const sh = activeShoot(s);
    const out = [];
    if (!sh) {
        const planned = Object.values(s.shoots ?? {}).filter(x => x.status === 'planned');
        for (const p of planned.slice(0, 3)) out.push(`- Planned shoot (not filmed yet; nobody has seen it, and no comment is about it): "${p.title}"${p.private ? ' (private, just for them)' : ''}${p.idea ? `: ${p.idea}` : ''}${p.beats.length ? `; ${p.beats.length} beats` : ''}${p.length ? `; about ${p.length} min` : ''}.`);
        // Filmed and not posted yet: waiting for an edit, or edited (with how it came out).
        // Talk of making a video with nothing planned: the kinds of video they know, so a pitch draws on them
        // (the campaign's own, defined last, first).
        const talk = String(recentText ?? '').toLowerCase();
        const concepts = Object.values(s.shootConcepts ?? {});
        if (!planned.length && concepts.length && /\b(video|videos|film|filming|shoot|record|recording|content|clip|scene|idea for)\b/.test(talk))
            out.push(`- Kinds of video they could pitch (each picks what suits who they are; mix or invent freely): ${pitchConcepts(s, concepts, 14).map(c => `${c.name}${c.describe ? ` (${c.describe.replace(/\{a\}|\{b\}/g, 'one of them').replace(/\.$/, '')})` : ''}`).join('; ')}.`);
        const waiting = Object.values(s.shoots ?? {}).filter(x => x.status === 'wrapped' && !x.private && !s.projects?.[x.project]?.release).slice(-2);
        for (const w of waiting) {
            if (!w.edit) { out.push(`- Filmed, not edited yet: "${w.title}" (${shootLength(s, w).footage} min of footage). NOT posted anywhere.`); continue; }
            const weak = w.edit.parts.filter(x => SCORE_PARTS.some(p => p.key === x.key)).map(x => ({ ...x, max: SCORE_PARTS.find(p => p.key === x.key)?.max ?? 1 })).filter(x => x.points / x.max < 0.6).map(x => SCORE_PARTS.find(p => p.key === x.key).label.toLowerCase());
            out.push(`- Edited, NOT posted yet: "${w.title}", a ${w.edit.final} min cut by ${first(s, w.edit.by)}; it came out ${w.edit.score >= 80 ? 'really well' : w.edit.score >= 60 ? 'well' : w.edit.score >= 40 ? 'okay' : 'rough'} (${w.edit.score}/100)${weak.length ? `; weak spots: ${weak.join(', ')}` : ''}. Naming and describing it is the fun part: ideas get thrown around and built on, and a good-enough title is picked fast; nobody grades anyone's suggestions.`);
        }
        return out;
    }
    const nm = ids => ids.map(id => first(s, id)).join(', ');
    const rolling = rollingFor(s, sh);
    out.push(`- Filming "${sh.title}" ${sh.private ? '(private: just for them, not for any channel)' : '(for the channel)'}${sh.room ? ` in ${s.places[sh.room]?.name}` : ''}. Cast: ${nm(sh.cast) || 'the two of them'}.${sh.crew.length ? ` Helping (crew, not cast): ${nm(sh.crew)}; they stay out of frame unless the director asks.` : ''}`);
    out.push(rolling.length
        ? `- RECORDING now: ${rolling.map(c => `${c.name} (${c.shot}${c.holder ? `, held by ${first(s, c.holder)}` : ''})`).join('; ')}. Everything said and done in frame is on the footage.`
        : '- The camera is NOT rolling right now (setting up, between takes, or talking it over).');
    if (sh.beats.length) {
        const b = sh.beats[sh.beat];
        out.push(`- Beat ${sh.beat + 1} of ${sh.beats.length}: ${b.text}${sh.beats[sh.beat + 1] ? `. Next: ${sh.beats[sh.beat + 1].text}` : '. This is the last beat'}${sh.beats.length > 1 ? `. It ends: ${sh.beats.at(-1).text}` : ''}.`);
        out.push('- The cast plays the current beat in their roles and moves toward the next one, as real people acting it (they can improvise inside it); they do not skip ahead or end it early unless the player does.');
    } else if (sh.idea) out.push(`- The idea: ${sh.idea}. The cast plays it in their roles until the player steps out of it.`);
    if (sh.wardrobe) out.push(`- Wardrobe: ${sh.wardrobe}.`);
    const style = sh.concept && s.shootConcepts?.[sh.concept]?.direction;
    if (style) out.push(`- How it plays: ${style}`);
    if (sh.ooc) out.push('- OUT OF CHARACTER right now: everyone talks as themselves, not their roles' + (rolling.length ? ' (the camera is still rolling, so it is on the footage)' : '') + '.');
    if (sh.offScript) out.push(`- Went off the plan: ${sh.offScript}. Play it from where it is now.`);
    return out;
}

/** The tracker's view: what the buttons record, and what it may record itself. */
export function shootTrackerLine(s) {
    const sh = activeShoot(s);
    if (!sh) {
        const planned = Object.values(s.shoots ?? {}).filter(x => x.status === 'planned').map(x => `"${x.title}" [${x.id}]`);
        const ids = Object.keys(s.shootConcepts ?? {});
        return [planned.length ? `Planned shoots: ${planned.join(', ')}` : '', ids.length ? (ids.length <= 20 ? `Video concepts (shoot.plan concept): ${ids.join(', ')}` : `Video concepts: ${ids.length} kinds defined; for shoot.plan give concept as the kind's name (e.g. "${s.shootConcepts[ids[0]].name}") when they settle on one`) : ''].filter(Boolean).join('; ');
    }
    const b = sh.beats[sh.beat];
    return `Shoot on set: "${sh.title}" [${sh.id}]${sh.project ? `, project ${sh.project}` : ', private'}; ${rollingFor(s, sh).length ? 'recording' : 'not recording'}${b ? `; beat ${sh.beat + 1}/${sh.beats.length}: ${b.text.slice(0, 80)}` : ''}${sh.ooc ? '; out of character' : ''}`;
}

/** What the director bar shows. */
export function shootBarModel(s) {
    const sh = activeShoot(s);
    if (!sh) return null;
    const rolling = rollingFor(s, sh);
    const open = sh.takes.find(t => !t.end);
    const l = shootLength(s, sh);
    return {
        id: sh.id, title: sh.title, private: sh.private, ooc: sh.ooc, offScript: sh.offScript,
        rolling: rolling.map(c => ({ name: c.name, shot: c.shot, holder: c.holder ? first(s, c.holder) : null })),
        take: open ? { n: open.n, minutes: Math.max(0, Math.round(diffMinutes(open.at, s.clock.now))), since: formatClock(open.at) } : null,
        takes: sh.takes.length, retakes: sh.takes.filter(t => t.retake).length, marks: sh.marks.length,
        beat: sh.beats.length ? { n: sh.beat + 1, of: sh.beats.length, text: sh.beats[sh.beat].text, next: sh.beats[sh.beat + 1]?.text ?? null } : null,
        idea: sh.idea, length: l, project: sh.project, cast: sh.cast, crew: sh.crew,
    };
}

/** Last in the prompt, where it weighs most: rolling or not, the beat, and character. */
export function shootFocus(s) {
    const sh = activeShoot(s);
    if (!sh) return '';
    const rolling = rollingFor(s, sh).length;
    const b = sh.beats[sh.beat];
    return [
        `On set: "${sh.title}" — ${rolling ? 'the camera is RECORDING' : 'the camera is not rolling'}.`,
        sh.ooc ? 'Everyone is out of character, talking as themselves.' : b ? `Play beat ${sh.beat + 1} of ${sh.beats.length}: ${b.text}` : sh.idea ? `Play the idea: ${sh.idea}` : '',
        sh.offScript && !sh.ooc ? `(It went off the plan: ${sh.offScript}.)` : '',
    ].filter(Boolean).join(' ');
}
