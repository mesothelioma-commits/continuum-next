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
import { cameraPlace } from './media.js';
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
    /** By hand: take a plan away (nothing filmed is lost: footage lives in Media). */
    'shoot.drop'(s, op, ctx) {
        if (ctx?.src === 'model') fail('A plan is dropped by hand');
        const sh = shootOf(s, op.shoot);
        if (sh.status === 'active') fail('Wrap it first');
        delete s.shoots[sh.id];
    },
};
export const SHOOT_MODEL_OPS = ['shoot.plan', 'shoot.start', 'shoot.beat', 'shoot.retake', 'shoot.offscript', 'shoot.wrap'];

function openTake(s, sh) {
    const cams = rollingFor(s, sh);
    sh.takes.push({ n: sh.takes.length + 1, at: s.clock.now, beat: sh.beat, beats: [sh.beat], cams: cams.map(c => c.name), shots: [...new Set(cams.map(c => c.shot))], retake: false });
}
function closeTake(s, sh, t) {
    t.end = s.clock.now;
    t.minutes = Math.max(0, Math.round(diffMinutes(t.at, s.clock.now)));
}

/**
 * After each step: a camera the story turned on for the shoot joins it; takes open and close with
 * the cameras; an open take notes each beat and framing it covers.
 */
export function shootPass(s, OPS) {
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

const mins = m => (m == null ? '?' : `${m} min`);

/** One line for the bar and the dashboard. */
export function lengthText(s, sh) {
    const l = shootLength(s, sh);
    return `${l.planned ? `planned ~${mins(l.planned)}` : 'no length planned'}; footage ${mins(l.footage)}; likely final cut ~${mins(l.final)}`;
}

/** Story notes while a shoot is on set (and the plans waiting). */
export function shootLines(s) {
    const sh = activeShoot(s);
    const out = [];
    if (!sh) {
        const planned = Object.values(s.shoots ?? {}).filter(x => x.status === 'planned');
        for (const p of planned.slice(0, 3)) out.push(`- Planned shoot (not started): "${p.title}"${p.private ? ' (private, just for them)' : ''}${p.idea ? `: ${p.idea}` : ''}${p.beats.length ? `; ${p.beats.length} beats` : ''}${p.length ? `; about ${p.length} min` : ''}.`);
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
    if (sh.ooc) out.push('- OUT OF CHARACTER right now: everyone talks as themselves, not their roles' + (rolling.length ? ' (the camera is still rolling, so it is on the footage)' : '') + '.');
    if (sh.offScript) out.push(`- Went off the plan: ${sh.offScript}. Play it from where it is now.`);
    return out;
}

/** The tracker's view: what the buttons record, and what it may record itself. */
export function shootTrackerLine(s) {
    const sh = activeShoot(s);
    if (!sh) {
        const planned = Object.values(s.shoots ?? {}).filter(x => x.status === 'planned').map(x => `"${x.title}" [${x.id}]`);
        return planned.length ? `Planned shoots: ${planned.join(', ')}` : '';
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
