// Narration packs (v0.67): optional packs a chat turns on or off at any time, with options.
// Unlike content packs (a car, a kitchen), they put nothing in the world: only notes for the
// story model and the tracker, chosen by their options. So switching one changes the next reply
// and needs no replay.

import { test, fill } from './rules.js';
import { FACING, POSES, STAGES, actLine, anticipate, physicalLines } from './state/physical.js';
import { FAMILIES, PARTS, liveActs, missing } from './state/acts.js';
import { playerId } from './state/model.js';
import { enabledPlatforms, platformKey } from './state/platforms.js';

export const PACK_FORMAT = 'continuum-next/pack@1';
const ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const NOTE_MAX = 2000;
const TEXT_MAX = 1000;
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v, max) => typeof v === 'string' && v.length <= max;

/**
 * A pack a chat switches on or off with options: a narration pack (notes only) or, from v0.73, a
 * switchable pack that also defines things (substances, meters, prices) and brings buttons.
 */
export const isNarration = p => p?.format === PACK_FORMAT && (p.kind === 'narration' || p.kind === 'switchable');
export const isSwitchable = p => p?.format === PACK_FORMAT && p.kind === 'switchable';
// What a switchable pack's ops may do: define things, never put people or items in the story.
// v0.76: and platforms (a pack with `platforms: true` switches each defined platform on or off per chat).
const SWITCHABLE_OPS = ['substance.define', 'substance.config', 'meter.define', 'price.set', 'platform.define', 'platform.config', 'bed.config', 'npc.config', 'love.config', 'outfit.config', 'person.config',
    // v0.99.66: the Personalities pack, and gear, skilled jobs and shoot ideas, so a campaign's gear packs can be switched on in any chat.
    'persona.config', 'gear.define', 'task.define', 'shoot.concept', 'shoot.scoring'];

/** Does an `if` on a pack's op or button hold for these options? Every key must match. */
export function optionsHold(cond, opts) {
    if (cond == null) return true;
    return Object.entries(cond).every(([k, v]) => (Array.isArray(v) ? v.includes(opts[k]) : opts[k] === v));
}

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
    if (p.kind !== 'narration' && p.kind !== 'switchable') return [...errs, 'only narration packs (kind "narration") and switchable packs (kind "switchable") can be switched per chat'];
    if (p.adult != null && typeof p.adult !== 'boolean') errs.push('adult must be true or false');
    // v0.70: the pack reads the player's message as attempts (src/attempts.js); its options say, maybe, pushing, general steer it.
    if (p.attempts != null && typeof p.attempts !== 'boolean') errs.push('attempts must be true or false');
    for (const k of ['describe', 'promptNotes', 'extractionNotes']) if (p[k] != null && !str(p[k], 20000)) errs.push(`${k} must be text`);
    if (p.kind === 'narration') for (const k of ['ops', 'macros', 'actions']) if (p[k]?.length) errs.push(`a narration pack has no ${k}: it only shapes what the story model is told`);
    if (p.kind === 'switchable' && p.macros?.length) errs.push('a switchable pack has no macros');
    if (p.platforms != null && (typeof p.platforms !== 'boolean' || (p.platforms && p.kind !== 'switchable'))) errs.push('platforms must be true or false, and only on a switchable pack');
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
    errs.push(...checkCatalog(p, ids));
    errs.push(...checkLore(p));
    if (p.kind === 'switchable') errs.push(...checkSwitchable(p, ids, opts));
    return errs;
}

/**
 * v0.78: a pack's lore, real-world reference sent only when its names come up, like lorebook
 * entries: `lore: [{ id, title, keys: [names], text }]`, `loreLimit` entries a reply (default 3).
 * Names match in any case ("revan" finds Revan). An everyday word written with a capital matches
 * only as written ("Force" but not "force it").
 */
export const LORE_MAX = 600, LORE_TEXT = 1200, LORE_CHARS = 5000;
function checkLore(p) {
    const errs = [];
    if (p.lore == null) return errs;
    if (!Array.isArray(p.lore) || p.lore.length > LORE_MAX) return [`lore must be a list of up to ${LORE_MAX} entries`];
    if (p.loreLimit != null && !(Number.isInteger(p.loreLimit) && p.loreLimit >= 1 && p.loreLimit <= 8)) errs.push('loreLimit must be a whole number, 1–8');
    if (p.loreNote != null && !str(p.loreNote, 600)) errs.push('loreNote must be text (max 600)');
    const seen = new Set();
    for (const [i, e] of p.lore.entries()) {
        const at = `lore[${i}]`;
        if (!isObj(e)) { errs.push(`${at} must be an object`); continue; }
        if (!ID_RE.test(e.id ?? '')) errs.push(`${at}.id invalid`);
        if (seen.has(e.id)) errs.push(`${at}.id "${e.id}" is used twice`);
        seen.add(e.id);
        if (!str(e.title, 80) || !e.title) errs.push(`${at}.title required (max 80)`);
        if (!str(e.text, LORE_TEXT) || !e.text) errs.push(`${at}.text required (max ${LORE_TEXT})`);
        if (!Array.isArray(e.keys) || !e.keys.length || e.keys.length > 20 || e.keys.some(k => !str(k, 40) || String(k).trim().length < 2)) errs.push(`${at}.keys must be 1–20 names (2–40 characters)`);
        else for (const k of e.keys) if (!/[A-Z]/.test(k) && LORE_GENERIC.has(String(k).toLowerCase())) errs.push(`${at}.keys: "${k}" is an everyday word; use names (write it with a capital to match only as written)`);
    }
    return errs;
}
// Everyday words that would fire an entry in any conversation unless written with a capital.
const LORE_GENERIC = new Set(['force', 'empire', 'rebel', 'rebels', 'republic', 'clone', 'clones', 'droid', 'droids', 'saber', 'sabers', 'order', 'master', 'dark', 'light', 'side', 'ship', 'war', 'wars', 'star', 'stars', 'sword', 'swords', 'game', 'games', 'movie', 'movies', 'film', 'films', 'book', 'books', 'show', 'series', 'episode', 'episode i',
    'resistance', 'exile', 'operations', 'legends', 'canon', 'emperor', 'the emperor', 'grievous', 'snips', 'outlaws', 'squadrons', 'galaxies', 'armada', 'bloodline', 'aftermath', 'ascendancy', 'mission', 'visas', 'bby', 'aby', 'duel', 'duels']);

const loreRe = new Map();
function loreHit(key, text, raw) {
    let re = loreRe.get(key);
    if (!re) {
        const k = String(key).trim();
        const exact = /[A-Z]/.test(k) && LORE_GENERIC.has(k.toLowerCase());
        re = new RegExp(`(?<![A-Za-z0-9])${esc(exact ? k : k.toLowerCase())}(?:s|es|'s|’s)?(?![A-Za-z0-9])`, exact ? '' : 'i');
        loreRe.set(key, re);
    }
    return re.test(raw);
}

/**
 * v0.78: the lore entries this conversation calls for, from the switched-on packs: those whose
 * names come up in the recent messages, most names first, a hit in the newest message counting
 * double. v0.84: each pack sends at most its own loreLimit (default 3), so one pack cannot crowd out
 * another; all packs together send at most `total` entries (default 6) and `chars` characters
 * (default 5,000), both from the player's settings. Entries named in the newest message go first, so
 * the slots go to what was just brought up rather than what has been talked about for a while.
 */
export const LORE_TOTAL = 6;
export function loreFor(chatPacks, recentText, latestText = '', opts = {}) {
    const scored = [];
    const total = Math.max(1, Math.min(20, Math.round(Number(opts.total) || LORE_TOTAL)));
    const maxChars = Math.max(1000, Math.min(20000, Math.round(Number(opts.chars) || LORE_CHARS)));
    const perPack = {};
    let notes = [];
    for (const e of Object.values(chatPacks ?? {})) {
        if (!e?.on || !e.pack?.lore?.length) continue;
        perPack[e.pack.id] = e.pack.loreLimit ?? 3;
        let hits = 0;
        for (const [i, x] of e.pack.lore.entries()) {
            const keys = (x.keys ?? []).filter(k => loreHit(k, '', recentText));
            if (!keys.length) continue;
            const late = (x.keys ?? []).filter(k => loreHit(k, '', latestText)).length;
            scored.push({ pack: e.pack.id, id: x.id, title: x.title, text: x.text, fresh: late > 0, score: keys.length + late, order: i });
            hits++;
        }
        if (hits && e.pack.loreNote) notes.push({ pack: e.pack.id, note: e.pack.loreNote });
    }
    scored.sort((a, b) => (b.fresh - a.fresh) || b.score - a.score || a.order - b.order);
    const out = [], used = {};
    let chars = 0;
    for (const x of scored) {
        if (out.length >= total) break;
        if ((used[x.pack] ?? 0) >= perPack[x.pack]) continue;
        const line = `- ${x.title}: ${x.text}`;
        if (out.length && chars + line.length > maxChars) continue;
        out.push({ ...x, line });
        used[x.pack] = (used[x.pack] ?? 0) + 1;
        chars += line.length;
    }
    // A pack's note only when one of its entries is sent.
    notes = notes.filter(n => used[n.pack]).map(n => n.note);
    return { entries: out, notes: [...new Set(notes)], matched: scored.length };
}

/** The lore lines for the prompt, or ''. */
export function loreText(chatPacks, recentText, latestText = '', opts = {}) {
    const { entries, notes } = loreFor(chatPacks, recentText, latestText, opts);
    if (!entries.length) return '';
    const head = 'Real-world reference for what is being talked about. It is accurate: never contradict it or add details it does not give. A character knows only what the story says they know.';
    return `[Reference]\n${[head, ...notes].join(' ')}\n${entries.map(x => x.line).join('\n')}`;
}

/** v0.73: a switchable pack's ops (definitions only) and buttons, each optionally gated by `if`. */
function checkSwitchable(p, ids, opts) {
    const errs = [];
    const checkIf = (c, at) => {
        if (c == null) return;
        if (!isObj(c)) { errs.push(`${at}.if must be an object of option values`); return; }
        for (const [k, v] of Object.entries(c)) {
            const o = opts.find(x => x.id === k);
            if (!o) { errs.push(`${at}.if tests an option "${k}" the pack does not have`); continue; }
            for (const x of [].concat(v)) {
                if (o.kind === 'toggle' && typeof x !== 'boolean') errs.push(`${at}.if.${k} must be true or false`);
                if (o.kind === 'choice' && !o.choices.some(ch => ch.id === x)) errs.push(`${at}.if.${k}: "${x}" is not one of its choices`);
            }
        }
    };
    if (p.ops != null && !Array.isArray(p.ops)) errs.push('ops must be an array');
    for (const [i, o] of (Array.isArray(p.ops) ? p.ops : []).entries()) {
        if (!isObj(o) || !SWITCHABLE_OPS.includes(o.op)) { errs.push(`ops[${i}]: a switchable pack only defines things (${SWITCHABLE_OPS.join(', ')})`); continue; }
        checkIf(o.if, `ops[${i}]`);
    }
    if (p.actions != null && !Array.isArray(p.actions)) errs.push('actions must be an array');
    const aids = new Set();
    for (const [i, a] of (Array.isArray(p.actions) ? p.actions : []).entries()) {
        const at = `actions[${i}]`;
        if (!isObj(a)) { errs.push(`${at} must be an object`); continue; }
        if (!ID_RE.test(a.id ?? '')) errs.push(`${at}.id invalid`);
        if (aids.has(a.id)) errs.push(`${at}.id "${a.id}" is used twice`);
        aids.add(a.id);
        if (!str(a.label, 40) || !a.label) errs.push(`${at}.label required (max 40)`);
        if (a.draft != null && !str(a.draft, 1000)) errs.push(`${at}.draft must be text`);
        if (a.ops != null && !Array.isArray(a.ops)) errs.push(`${at}.ops must be an array`);
        if (a.group != null && !str(a.group, 40)) errs.push(`${at}.group must be text (max 40)`);
        checkIf(a.if, at);
    }
    return errs;
}

/**
 * v0.73: the base state with the switched-on switchable packs' definitions applied (gated by their
 * options). Definitions only, so they can sit at the start of the replay: what people actually
 * drank or took comes from the chat's own turns.
 */
export function withChatPacks(base, chatPacks, apply) {
    const on = Object.values(chatPacks ?? {}).filter(e => e?.on && isSwitchable(e.pack));
    if (!on.length) return base;
    const s = structuredClone(base);
    for (const e of on) {
        const opts = packOptions(e.pack, e.options);
        for (const { if: cond, ...op } of e.pack.ops ?? []) if (optionsHold(cond, opts)) apply(s, op);
    }
    // v0.76: after every pack has defined its platforms (and the world and campaign theirs), switch on the chosen ones.
    const plat = on.find(e => e.pack.platforms);
    if (plat) {
        const ids = enabledPlatforms(s, packOptions(plat.pack, plat.options));
        if (ids.length) apply(s, { op: 'platform.enable', platforms: ids });
    }
    return s;
}

/** A short signature of what the switchable packs put in the base (for caches). */
export function chatPacksSig(chatPacks) {
    return Object.entries(chatPacks ?? {}).filter(([, e]) => e?.on && isSwitchable(e.pack)).map(([id, e]) => `${id}@${e.pack.version}:${JSON.stringify(packOptions(e.pack, e.options))}`).join('|');
}

/** The buttons of the switched-on switchable packs whose options allow them. */
export function chatPackActions(chatPacks) {
    return Object.values(chatPacks ?? {}).filter(e => e?.on && isSwitchable(e.pack)).flatMap(e => {
        const opts = packOptions(e.pack, e.options);
        return (e.pack.actions ?? []).filter(a => optionsHold(a.if, opts)).map(({ if: cond, ...a }) => ({ ...a, pack: e.pack.id }));
    });
}

const CATALOG = { acts: 'acts', positions: 'positions', mods: 'mods' };
/**
 * v0.68: a narration pack's catalog of sex acts, positions and modifiers (places, props).
 *   acts:      { id, label, family, contact?, needs?: { a: [part], b: [part] }, words?, narrate?, when? }
 *   positions: { id, label, fits: [family], a?: { pose, facing? }, b?: { pose, facing? }, words?, narrate?, when? }
 *   mods:      { id, label, gives?: 'penis', words?, narrate?, when? }
 * Role a is the one penetrating, using the mouth or the hands; b receives. narrate may use {a} and {b}.
 */
function checkCatalog(p, optionIds) {
    const errs = [];
    for (const list of Object.keys(CATALOG)) {
        const v = p[list];
        if (v == null) continue;
        if (!Array.isArray(v) || v.length > 200) { errs.push(`${list} must be a list (max 200)`); continue; }
        const seen = new Set();
        for (const [i, e] of v.entries()) {
            const at = `${list}[${i}]`;
            if (!isObj(e)) { errs.push(`${at} must be an object`); continue; }
            if (!ID_RE.test(e.id ?? '')) errs.push(`${at}.id invalid`);
            if (seen.has(e.id)) errs.push(`${at}.id "${e.id}" is used twice`);
            seen.add(e.id);
            if (!str(e.label, 80) || !e.label) errs.push(`${at}.label required (max 80)`);
            if (e.narrate != null && !str(e.narrate, 800)) errs.push(`${at}.narrate must be text (max 800)`);
            if (e.words != null && (!Array.isArray(e.words) || e.words.length > 30 || e.words.some(w => !str(w, 60) || !w))) errs.push(`${at}.words must be a list of up to 30 short phrases`);
            if (e.when != null && !isObj(e.when)) errs.push(`${at}.when must be a condition`);
            for (const m of JSON.stringify(e.when ?? {}).matchAll(/"option":\{([^}]*)\}/g)) {
                for (const k of m[1].match(/"([a-z0-9-]+)":/g) ?? []) if (!optionIds.has(k.slice(1, -2))) errs.push(`${at}.when tests an option "${k.slice(1, -2)}" the pack does not have`);
            }
            if (list === 'acts') {
                if (!(e.family in FAMILIES)) errs.push(`${at}.family must be one of: ${Object.keys(FAMILIES).join(', ')}`);
                if (e.contact != null && !/^[a-z-]+$/.test(e.contact)) errs.push(`${at}.contact invalid`);
                for (const r of ['a', 'b']) if (e.needs?.[r] != null && (!Array.isArray(e.needs[r]) || e.needs[r].some(x => !PARTS.includes(x)))) errs.push(`${at}.needs.${r} must list: ${PARTS.join(', ')}`);
            }
            if (list === 'positions') {
                if (!Array.isArray(e.fits) || !e.fits.length || e.fits.some(f => !(f in FAMILIES))) errs.push(`${at}.fits must list families: ${Object.keys(FAMILIES).join(', ')}`);
                for (const r of ['a', 'b']) {
                    if (e[r] == null) continue;
                    if (e[r].pose != null && !POSES.includes(e[r].pose)) errs.push(`${at}.${r}.pose must be one of: ${POSES.join(', ')}`);
                    if (e[r].facing != null && !FACING.includes(e[r].facing)) errs.push(`${at}.${r}.facing must be one of: ${FACING.join(', ')}`);
                }
            }
            if (list === 'mods' && e.gives != null && e.gives !== 'penis') errs.push(`${at}.gives can only be "penis" (a strap-on)`);
        }
    }
    return errs;
}

const norm = t => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** The catalogs of the narration packs switched on, merged (the first pack to name an id wins). */
export function catalogOf(chatPacks) {
    const out = { acts: [], positions: [], mods: [] };
    for (const e of Object.values(chatPacks ?? {})) {
        if (!e?.on || !isNarration(e.pack)) continue;
        for (const list of Object.keys(out)) for (const x of e.pack[list] ?? []) if (!out[list].some(y => y.id === x.id)) out[list].push(x);
    }
    return out;
}
function find(list, name) {
    const n = norm(name);
    if (!n) return null;
    return list.find(x => norm(x.id) === n) ?? list.find(x => norm(x.label) === n) ?? list.find(x => (x.words ?? []).some(w => norm(w) === n)) ?? null;
}

/**
 * The tracker names acts, positions and modifiers in words; this finds them in the switched-on
 * packs' catalogs and puts the entries on each act.set as `spec`, so the op stands alone in replays.
 * An act no pack has keeps no spec and is refused when applied. Unknown positions and modifiers
 * are left out (the act still counts); `dropped` lists them.
 */
export function resolveActs(ops, chatPacks) {
    const cat = catalogOf(chatPacks);
    const dropped = [];
    const out = (ops ?? []).map(o => {
        if (o?.op !== 'act.set' || o.spec) return o;
        const act = find(cat.acts, o.act);
        if (!act) return o;
        let position = o.position ? find(cat.positions, o.position) : null;
        if (o.position && !position) dropped.push(`position "${o.position}"`);
        if (position && !(position.fits ?? []).includes(act.family)) { dropped.push(`position "${o.position}" (not for ${act.label})`); position = null; }
        const mods = [];
        for (const m of [].concat(o.mods ?? [])) { const x = find(cat.mods, m); if (x) mods.push(x); else dropped.push(`modifier "${m}"`); }
        const pick = (x, keys) => Object.fromEntries(keys.filter(k => x[k] != null).map(k => [k, x[k]]));
        return { ...o, spec: {
            act: pick(act, ['id', 'label', 'family', 'contact', 'needs']),
            position: position ? pick(position, ['id', 'label', 'fits', 'a', 'b']) : null,
            mods: mods.map(m => pick(m, ['id', 'label', 'gives'])),
        } };
    });
    return { ops: out, dropped };
}

// ---------- the player's message (v0.68 step 2) ----------
// Questions are proposals, not actions; a negation just before a phrase cancels it.
const INTIMATE = ['kiss', 'lap', 'hand-breast', 'hand-penis', 'hand-pussy', 'oral', 'intercourse'];
export const QUESTION = /[^.!?*"\n]*\?/g;
export const NOT_BEFORE = /\b(?:not|never|no|don'?t|doesn'?t|didn'?t|won'?t|can'?t|stop(?:s|ped|ping)?|instead of) (?:\w+ ){0,2}$/i;
const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The entry whose name, label or words the text says, and where (longest phrase wins, then the later one). */
function hit(list, t) {
    let best = null;
    for (const e of list) {
        for (const ph of [e.id.replace(/-/g, ' '), e.label, ...(e.words ?? [])].map(x => String(x).toLowerCase().replace(/[’]/g, "'").trim()).filter(Boolean)) {
            for (const m of t.matchAll(new RegExp(`\\b${esc(ph).replace(/\s+/g, '\\s+')}\\b`, 'g'))) {
                if (NOT_BEFORE.test(t.slice(Math.max(0, m.index - 40), m.index))) continue;
                if (!best || ph.length > best.len || (ph.length === best.len && m.index > best.at)) best = { e, len: ph.length, at: m.index };
            }
        }
    }
    return best;
}
const said = (list, t) => hit(list, t)?.e ?? null;
function saidAll(list, t) {
    return list.filter(e => said([e], t));
}

/**
 * What the player's newest message starts or changes: an act, a position, a place or prop, from the
 * switched-on packs' catalogs. For this reply only (never stored; the tracker records what happened).
 * Returns an act record like the stored ones (act may be missing when only the position is said), or null.
 */
export function anticipateAct(s, chatPacks, playerMsg) {
    const cat = catalogOf(chatPacks);
    if (!cat.acts.length && !cat.positions.length) return null;
    const t = String(playerMsg ?? '').toLowerCase().replace(/[’]/g, "'").replace(QUESTION, ' ');
    const ha = hit(cat.acts, t), hp = hit(cat.positions, t);
    let act = ha?.e ?? null, pos = hp?.e ?? null;
    const at = (ha ?? hp)?.at ?? 0;
    const mods = saidAll(cat.mods, t);
    // A place or prop alone ("I sit on the couch") is everyday talk.
    if (!act && !pos) return null;
    const here = s.scene?.location;
    const present = Object.values(s.characters ?? {}).filter(c => here && c.location === here).map(c => c.id);
    const live = liveActs(s, present)[0] ?? null;
    let a, b;
    if (live) [a, b] = [live.a, live.b];
    else {
        const p = playerId(s);
        const others = present.filter(id => id !== p);
        // The person named nearest the act; someone named who is not here means the state is behind.
        const first = id => String(s.characters[id].name).split(' ')[0].toLowerCase();
        const dist = id => Math.min(...[...t.matchAll(new RegExp(`\\b${esc(first(id))}\\b`, 'g'))].map(m => Math.abs(m.index - at)), Infinity);
        const named = Object.keys(s.characters ?? {}).filter(id => id !== p && dist(id) < Infinity).sort((x, y) => dist(x) - dist(y));
        const other = named.length ? (others.includes(named[0]) ? named[0] : null) : others.length === 1 ? others[0] : null;
        if (!p || !present.includes(p) || !other) return null;
        [a, b] = [p, other];
        // A position alone ("I bend over") starts nothing unless the two are already intimate.
        if (!act) {
            const warm = Object.values(s.contacts ?? {}).some(c => [c.a, c.b].includes(p) && [c.a, c.b].includes(other) && INTIMATE.includes(c.kind))
                || [p, other].some(id => Number(s.meters?.[id]?.arousal ?? 0) >= 50);
            if (!warm) return null;
        }
    }
    // Only a position: it goes on with the act they are in, if it fits.
    const entry = act ?? (live && cat.acts.find(x => x.id === live.act)) ?? null;
    if (pos && entry && !(pos.fits ?? []).includes(entry.family)) {
        if (act) pos = null; else return null;
    }
    const family = entry?.family ?? (pos?.fits?.length === 1 ? pos.fits[0] : null);
    // Roles: as in the act going on, unless the kind of act changes; then by the bodies.
    if (!(live && live.family === family)) {
        const needs = entry?.needs ?? (family === 'penetration' ? { a: ['penis'] } : {});
        const spec = { needs };
        if (missing(s, a, b, spec, mods).length) {
            if (!missing(s, b, a, spec, mods).length) [a, b] = [b, a];
            else if (act) return null;
        }
    }
    const rec = {
        a, b, act: entry?.id ?? null, label: entry?.label ?? null, family, contact: entry?.contact ?? null,
        position: pos ? { id: pos.id, label: pos.label } : live?.position ?? null,
        mods: mods.length ? mods.map(m => ({ id: m.id, label: m.label })) : live?.mods ?? [],
        fromMessage: true,
    };
    // Nothing new: the act going on, as it is.
    if (live && rec.act === live.act && rec.position?.id === live.position?.id && rec.a === live.a && !mods.length) return null;
    return rec;
}

/**
 * The scene's physical picture for this reply: what is tracked plus what the player's newest message
 * implies (contacts, and the act and position from the packs' catalogs). `act` goes to packText.
 */
export function sceneNow(s, chatPacks, playerMsg, { refuse = null } = {}) {
    let act = chatPacks ? anticipateAct(s, chatPacks, playerMsg) : null;
    // v0.70: what the other turned down (src/attempts.js) is not narrated as happening.
    if (act && refuse?.size) {
        if (refuse.has(act.act)) act = null;
        else act = { ...act, position: act.position && refuse.has(act.position.id) ? null : act.position, mods: act.mods.filter(m => !refuse.has(m.id)) };
    }
    const extra = [...anticipate(s, playerMsg), ...(act?.contact ? [{ a: act.a, b: act.b, kind: act.contact }] : [])];
    const phys = physicalLines(s, { extra });
    if (act?.family) phys.acts = [...(phys.acts ?? []).filter(x => [x.a, x.b].sort().join() !== [act.a, act.b].sort().join()), act];
    return { phys, act, extra };
}

/** For the tracker: how to record acts, with the catalog's ids. Empty when no pack has a catalog. */
function actExtraction(p) {
    if (!p.acts?.length) return '';
    const ids = l => (p[l] ?? []).map(x => x.id).join(', ');
    return [
        'Sex acts: whenever two people are doing something sexual together, ALSO record it with {"op":"act.set","a":…,"b":…,"act":…,"position":…,"mods":[…]} (position and mods optional). a is the one penetrating (with a strap-on too), using the mouth, or using the hands; b is the one receiving. Record a new act.set when they change act or position; {"op":"act.end","a":…,"b":…} when they stop. Someone alone gets no act.set.',
        `Acts: ${ids('acts')}.`,
        p.positions?.length ? `Positions: ${ids('positions')}.` : '',
        p.mods?.length ? `Modifiers (where, props): ${ids('mods')}.` : '',
    ].filter(Boolean).join('\n');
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
    // v0.76: a platforms pack keeps a switch per platform the chat has chosen (the platforms come from the world, campaign or pack).
    if (p.platforms) for (const [k, v] of Object.entries(given ?? {})) if (k.startsWith(platformKey('')) && typeof v === 'boolean') out[k] = v;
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
export function packText(s, chatPacks, { stage = null, act = null } = {}) {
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
        // v0.68: the act and position two people are in now, with the pack's way of narrating them.
        if (stage && p.acts?.length) {
            const here = s.scene?.location;
            const pair = x => [x.a, x.b].sort().join();
            // What the player's message starts or changes replaces what was tracked for that pair.
            const now = [...(act ? [act] : []), ...Object.values(s.acts ?? {}).filter(x => !act || pair(x) !== pair(act))];
            for (const x of now) {
                if (!here || s.characters?.[x.a]?.location !== here || s.characters?.[x.b]?.location !== here) continue;
                const first = id => String(s.characters[id]?.name ?? id).split(' ')[0];
                const say = e => (e?.narrate && (!e.when || test(view, e.when, null)) ? put(e.narrate.replace(/\{a\}/g, first(x.a)).replace(/\{b\}/g, first(x.b))) : '');
                const parts = [
                    say(x.position && p.positions?.find(y => y.id === x.position.id)),
                    say(p.acts.find(y => y.id === x.act)),
                    ...(x.mods ?? []).map(m => say(p.mods?.find(y => y.id === m.id))),
                ].filter(Boolean);
                scene.lines.push(`${x.fromMessage ? 'Now (the player\u2019s message)' : 'Right now'}: ${actLine(s, x)}.${parts.length ? ` ${parts.join(' ')}` : ''}`);
            }
        }
        if (p.promptNotes) promptNotes.push(put(p.promptNotes));
        const ex = [p.extractionNotes ? put(p.extractionNotes) : '', actExtraction(p)].filter(Boolean).join('\n\n');
        if (ex) extractionNotes.push(ex);
    }
    scene.lines = [...new Set(scene.lines)];
    return { notes: [...new Set(notes)], scene, avoid: [...new Set(avoid.map(a => a.slice(0, 80)))], promptNotes: promptNotes.filter(Boolean).join('\n\n'), extractionNotes: extractionNotes.filter(Boolean).join('\n\n'), on, stage };
}

/** {{opt.id}} becomes the option's value (a text option's words, a choice's id, yes/no). */
export function fillOptions(t, opts) {
    return String(t ?? '').replace(/\{\{opt\.([a-z0-9-]+)\}\}/g, (m, k) => (k in opts ? (typeof opts[k] === 'boolean' ? (opts[k] ? 'yes' : 'no') : String(opts[k])) : m));
}
