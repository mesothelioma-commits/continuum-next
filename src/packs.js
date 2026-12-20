// Narration packs (v0.67): optional packs a chat turns on or off at any time, with options.
// Unlike content packs (a car, a kitchen), they put nothing in the world: only notes for the
// story model and the tracker, chosen by their options. So switching one changes the next reply
// and needs no replay.

import { test, fill } from './rules.js';
import { STAGES } from './state/physical.js';

export const PACK_FORMAT = 'continuum-next/pack@1';
const ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const NOTE_MAX = 2000;
const TEXT_MAX = 1000;
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v, max) => typeof v === 'string' && v.length <= max;

/** A pack that only shapes narration (no ops, no happenings). */
export const isNarration = p => p?.format === PACK_FORMAT && p.kind === 'narration';

/**
 * Check a narration pack. Options:
 *   { id, label, kind: 'toggle' | 'choice' | 'text', default?, choices?: [{ id, label }], group?, describe? }
 * Rules are note-only; `when` may test the pack's own options with { option: { tone: 'raw' } }.
 */
export function checkPack(p) {
    const errs = [];
    if (!isObj(p)) return ['Not a JSON object'];
    if (p.format !== PACK_FORMAT) errs.push(`format must be "${PACK_FORMAT}"`);
    if (!ID_RE.test(p.id ?? '')) errs.push('id must be 2–64 lowercase letters, digits or dashes');
    if (!str(p.title, 120) || !p.title.trim()) errs.push('title is required (max 120 chars)');
    if (!VERSION_RE.test(p.version ?? '')) errs.push('version must look like 1.0.0');
    if (p.kind !== 'narration') return [...errs, 'only narration packs (kind "narration") can be switched per chat'];
    if (p.adult != null && typeof p.adult !== 'boolean') errs.push('adult must be true or false');
    for (const k of ['describe', 'promptNotes', 'extractionNotes']) if (p[k] != null && !str(p[k], 20000)) errs.push(`${k} must be text`);
    for (const k of ['ops', 'macros', 'actions']) if (p[k]?.length) errs.push(`a narration pack has no ${k}: it only shapes what the story model is told`);
    const opts = p.options ?? [];
    if (!Array.isArray(opts)) errs.push('options must be an array');
    const ids = new Set();
    for (const [i, o] of (Array.isArray(opts) ? opts : []).entries()) {
        const at = `options[${i}]`;
        if (!isObj(o)) { errs.push(`${at} must be an object`); continue; }
        if (!ID_RE.test(o.id ?? '')) errs.push(`${at}.id invalid`);
        if (ids.has(o.id)) errs.push(`${at}.id "${o.id}" is used twice`);
        ids.add(o.id);
        if (!str(o.label, 80) || !o.label) errs.push(`${at}.label required (max 80)`);
        if (!['toggle', 'choice', 'text'].includes(o.kind)) errs.push(`${at}.kind must be toggle, choice or text`);
        if (o.kind === 'choice') {
            if (!Array.isArray(o.choices) || o.choices.length < 2 || o.choices.some(c => !ID_RE.test(c?.id ?? '') || !str(c?.label, 80))) errs.push(`${at}.choices needs at least two { id, label }`);
            else if (o.default != null && !o.choices.some(c => c.id === o.default)) errs.push(`${at}.default must be one of its choices`);
        }
        if (o.kind === 'toggle' && o.default != null && typeof o.default !== 'boolean') errs.push(`${at}.default must be true or false`);
        if (o.kind === 'text' && o.default != null && !str(o.default, TEXT_MAX)) errs.push(`${at}.default must be text (max ${TEXT_MAX})`);
        for (const k of ['group', 'describe']) if (o[k] != null && !str(o[k], 300)) errs.push(`${at}.${k} must be text (max 300)`);
    }
    const rules = p.rules ?? [];
    if (!Array.isArray(rules)) errs.push('rules must be an array');
    const rids = new Set();
    for (const [i, r] of (Array.isArray(rules) ? rules : []).entries()) {
        const at = `rules[${i}]`;
        if (!isObj(r)) { errs.push(`${at} must be an object`); continue; }
        if (!ID_RE.test(r.id ?? '')) errs.push(`${at}.id invalid`);
        if (rids.has(r.id)) errs.push(`${at}.id "${r.id}" is used twice`);
        rids.add(r.id);
        if (!isObj(r.when)) errs.push(`${at}.when is required`);
        if (r.then?.length) errs.push(`${at}: a narration pack's rules only add notes (no "then")`);
        if (r.note != null && (!str(r.note, NOTE_MAX) || !r.note)) errs.push(`${at}.note must be text (max ${NOTE_MAX})`);
        if (!r.note && !r.avoid?.length && !r.replaceIntimate && !r.words) errs.push(`${at} needs a note, avoid, replaceIntimate or words`);
        if (r.place != null && !['story', 'scene'].includes(r.place)) errs.push(`${at}.place must be "story" or "scene"`);
        if (r.avoid != null && (!Array.isArray(r.avoid) || r.avoid.length > 100 || r.avoid.some(w => !str(w, 1000) || !w))) errs.push(`${at}.avoid must be a list of phrases (max 100)`);
        if (r.replaceIntimate != null && typeof r.replaceIntimate !== 'boolean') errs.push(`${at}.replaceIntimate must be true or false`);
        if (r.words != null && !(Number.isInteger(r.words) && r.words >= 100 && r.words <= 1500)) errs.push(`${at}.words must be a whole number of words, 100–1500`);
        for (const m of JSON.stringify(r.when ?? {}).matchAll(/"stage":(\[[^\]]*\]|"[^"]*")/g)) {
            for (const st of [].concat(JSON.parse(m[1]))) if (!STAGES.includes(st)) errs.push(`${at}.when: stage "${st}" is not one of ${STAGES.join(', ')}`);
        }
        for (const m of JSON.stringify(r.when ?? {}).matchAll(/"option":\{([^}]*)\}/g)) {
            for (const k of m[1].match(/"([a-z0-9-]+)":/g) ?? []) if (!ids.has(k.slice(1, -2))) errs.push(`${at}.when tests an option "${k.slice(1, -2)}" the pack does not have`);
        }
    }
    return errs;
}

/** The pack's options with their defaults, then the given values where the option allows them. */
export function packOptions(p, given = {}) {
    const out = {};
    for (const o of p.options ?? []) {
        const d = o.kind === 'toggle' ? !!o.default : o.kind === 'choice' ? (o.default ?? o.choices[0].id) : String(o.default ?? '');
        const v = given?.[o.id];
        out[o.id] = v === undefined ? d
            : o.kind === 'toggle' ? !!v
            : o.kind === 'choice' ? (o.choices.some(c => c.id === v) ? v : d)
            : String(v).slice(0, TEXT_MAX);
    }
    return out;
}

/**
 * A chat's packs when it starts: the narration packs its campaign carries, on or off as the
 * campaign says (`packSettings`), with the campaign's option choices. Off unless the campaign
 * turns them on.
 */
export function seedPacks(c, saved = {}) {
    const out = { ...(isObj(saved) ? saved : {}) };
    for (const p of c?.packs ?? []) {
        if (!isNarration(p)) continue;
        const set = c.packSettings?.[p.id] ?? {};
        const had = out[p.id];
        // A newer copy replaces the old one; the chat's own on/off and options stay.
        out[p.id] = had
            ? { ...had, pack: newer(had.pack, p), options: packOptions(newer(had.pack, p), had.options) }
            : { on: !!set.on, options: packOptions(p, set.options), pack: p, from: 'campaign' };
    }
    return out;
}

function newer(a, b) {
    const v = x => String(x?.version ?? '0.0.0').split('.').map(Number);
    const [x, y] = [v(a), v(b)];
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? a : b;
    return b;
}

/**
 * What the switched-on packs add now, for this scene stage (state/physical.js sceneStage):
 *   notes            story notes, sent with the state (rules with place "story", the default)
 *   scene            { lines, replaceIntimate, words } for the scene note after the player's message
 *   avoid            phrases to keep out of replies (joins the reply style's banned list)
 *   promptNotes, extractionNotes   the packs' fixed notes
 */
export function packText(s, chatPacks, { stage = null } = {}) {
    const notes = [], promptNotes = [], extractionNotes = [], on = [], avoid = [];
    const scene = { lines: [], replaceIntimate: false, words: 0 };
    for (const e of Object.values(chatPacks ?? {})) {
        if (!e?.on || !isNarration(e.pack)) continue;
        const p = e.pack;
        const opts = packOptions(p, e.options);
        on.push(`${p.id}@${p.version}`);
        // The pack's options are visible to its own rules only, as { option: { … } } conditions.
        const view = Object.create(s);
        view.packOptions = opts;
        view.sceneStage = stage;
        const put = t => fillOptions(t, opts).trim();
        for (const r of p.rules ?? []) {
            if (r.enabled === false) continue;
            const owners = JSON.stringify(r.when ?? {}).includes('"*"') ? Object.keys(s.characters ?? {}) : [null];
            for (const o of owners) {
                if (!test(view, r.when, o)) continue;
                const t = r.note ? put(fill(r.note, s, o)) : '';
                if (t) (r.place === 'scene' ? scene.lines : notes).push(t);
                // A phrase list can hold a text option ("{{opt.banned}}"): its commas or lines split it.
                for (const a of r.avoid ?? []) avoid.push(...put(a).split(/[,\n]/).map(x => x.trim()).filter(Boolean));
                if (r.replaceIntimate) scene.replaceIntimate = true;
                if (r.words) scene.words = Math.max(scene.words, r.words);
            }
        }
        if (p.promptNotes) promptNotes.push(put(p.promptNotes));
        if (p.extractionNotes) extractionNotes.push(put(p.extractionNotes));
    }
    scene.lines = [...new Set(scene.lines)];
    return { notes: [...new Set(notes)], scene, avoid: [...new Set(avoid.map(a => a.slice(0, 80)))], promptNotes: promptNotes.filter(Boolean).join('\n\n'), extractionNotes: extractionNotes.filter(Boolean).join('\n\n'), on, stage };
}

/** {{opt.id}} becomes the option's value (a text option's words, a choice's id, yes/no). */
export function fillOptions(t, opts) {
    return String(t ?? '').replace(/\{\{opt\.([a-z0-9-]+)\}\}/g, (m, k) => (k in opts ? (typeof opts[k] === 'boolean' ? (opts[k] ? 'yes' : 'no') : String(opts[k])) : m));
}
