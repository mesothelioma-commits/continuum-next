// Campaign modules: data-only JSON that anyone can write and share.
// A campaign never contains code. Its starting world is just a list of ops,
// so the same validation that guards automatic tracking guards campaigns.

import { physicalPass } from './state/physical.js';
import { knowledgePass } from './state/knowledge.js';
import { checkMacros } from './state/body.js';
import { emptyState, playerId } from './state/model.js';
import { applyOp } from './state/ops.js';
import { normalize } from './clock.js';
import { checkRules, runRules } from './rules.js';
import { castCampaign, checkCast } from './cast.js';
import { PACK_FORMAT, checkPack, isNarration } from './packs.js';

export { PACK_FORMAT };

export const CAMPAIGN_FORMAT = 'continuum-next/campaign@1';
export const WORLD_FORMAT = 'continuum-next/world@1';
export const BUNDLE_FORMAT = 'continuum-next/bundle@1';

const ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;

function str(v, max) {
    return typeof v === 'string' && v.length <= max;
}

/** Recognize files that are not campaigns, to give a useful message instead of a field list. */
export function identifyFile(c) {
    if (!c || typeof c !== 'object') return null;
    if (c.format === 'continuum-bundle/1' || c.save?.state || c.format === 'continuum/1' || c.kind === 'provider')
        return 'This is a save or package from the original Continuum. Continuum Next cannot read it directly: import the converted campaign file (*.continuum.json) instead.';
    if (c.spec === 'chara_card_v2' || c.spec === 'chara_card_v3' || (c.data && c.data.first_mes !== undefined))
        return 'This is a SillyTavern character card. Import it in SillyTavern\'s character list, not here.';
    if (c.entries && typeof c.entries === 'object' && !c.format)
        return 'This is a SillyTavern World Info / lorebook file. Import it in SillyTavern\'s World Info panel, not here.';
    if (c.format === 'continuum-next/save@1')
        return 'This is a Continuum Next state export. Use "Import a state export into this chat" instead.';
    return null;
}

const VERSION_RE = /^\d+\.\d+\.\d+$/;

/** 1.2.10 vs 1.10.0: negative, zero or positive. */
export function compareVersions(a, b) {
    const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
    for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
    return 0;
}

/**
 * A world module: a shared setting (places, businesses, residents, city facts) that any
 * number of campaigns can be set in. Same data-only rules as a campaign; no actions or style.
 */
export function checkWorld(w) {
    const errs = [];
    if (!w || typeof w !== 'object') return ['Not a JSON object'];
    if (w.format !== WORLD_FORMAT) errs.push(`format must be "${WORLD_FORMAT}"`);
    if (!ID_RE.test(w.id ?? '')) errs.push('id must be 2–64 lowercase letters, digits or dashes');
    if (!str(w.title, 120) || !w.title.trim()) errs.push('title is required (max 120 chars)');
    if (!VERSION_RE.test(w.version ?? '')) errs.push('version must look like 1.0.0');
    for (const k of ['description', 'author', 'extractionNotes', 'promptNotes']) {
        if (w[k] != null && !str(w[k], 20000)) errs.push(`${k} must be text`);
    }
    if (w.start?.ops != null && !Array.isArray(w.start.ops)) errs.push('start.ops must be an array');
    if (w.start?.time != null) errs.push('a world has no start time; each campaign sets its own');
    errs.push(...checkRules(w.rules));
    errs.push(...checkMacros(w.macros));
    for (const k of ['actions', 'style', 'capacity', 'world']) if (w[k] != null) errs.push(`${k} belongs in a campaign, not a world`);
    return errs;
}

/**
 * The campaign as it is played: its world's content first, then its own.
 * Every later step (starting a chat, updating one from the library) uses this.
 */
export function composeCampaign(c, world) {
    if (!c?.world) return c;
    const need = typeof c.world === 'string' ? { id: c.world } : c.world;
    if (!world) throw new Error(`${c.title} is set in the world "${need.id}"${need.version ? ` (${need.version} or newer)` : ''}. Import that world file first.`);
    if (world.id !== need.id) throw new Error(`${c.title} needs the world "${need.id}", not "${world.id}"`);
    if (need.version && compareVersions(world.version, need.version) < 0)
        throw new Error(`${c.title} needs ${world.title} ${need.version} or newer; the library has ${world.version}. Import the newer world file.`);
    const join = (a, b) => [a, b].filter(Boolean).join('\n\n');
    return {
        ...c,
        world: { id: world.id, title: world.title, version: world.version },
        // The world's own people are marked: they share one city life across its stories.
        start: { ...(c.start ?? {}), ops: [...(world.start?.ops ?? []).map(o => o.op === 'resident.add' ? { ...o, inWorld: true } : o), ...(c.start?.ops ?? [])] },
        rules: [...(world.rules ?? []), ...(c.rules ?? [])],
        macros: [...(world.macros ?? []), ...(c.macros ?? [])],
        promptNotes: join(world.promptNotes, c.promptNotes),
        extractionNotes: join(world.extractionNotes, c.extractionNotes),
    };
}

/** Split an imported file into worlds and campaigns (a bundle carries several). */
export function unpackFile(f) {
    // v0.67: narration packs can stand alone in the library, for any chat to switch on.
    const items = f?.format === BUNDLE_FORMAT ? f.items : [f];
    if (!Array.isArray(items)) throw new Error('A bundle needs an items list');
    return {
        worlds: items.filter(x => x?.format === WORLD_FORMAT),
        packs: items.filter(x => isNarration(x)),
        campaigns: items.filter(x => x?.format !== WORLD_FORMAT && !isNarration(x)),
    };
}

/** Check shape. Returns a list of problems (empty = ok). */
export function checkCampaign(c) {
    const errs = [];
    if (!c || typeof c !== 'object') return ['Not a JSON object'];
    const kind = identifyFile(c);
    if (kind) return [kind];
    if (c.format !== CAMPAIGN_FORMAT) errs.push(`format must be "${CAMPAIGN_FORMAT}"`);
    if (!ID_RE.test(c.id ?? '')) errs.push('id must be 2–64 lowercase letters, digits or dashes');
    if (!str(c.title, 120) || !c.title.trim()) errs.push('title is required (max 120 chars)');
    if (!VERSION_RE.test(c.version ?? '')) errs.push('version must look like 1.0.0');
    if (c.world != null) {
        const w = typeof c.world === 'string' ? { id: c.world } : c.world;
        if (!ID_RE.test(w?.id ?? '')) errs.push('world must name a world id, like {"id": "my-city", "version": "1.0.0"}');
        if (w?.version != null && !VERSION_RE.test(w.version)) errs.push('world.version must look like 1.0.0');
    }
    for (const k of ['description', 'author', 'extractionNotes', 'promptNotes']) {
        if (c[k] != null && !str(c[k], 20000)) errs.push(`${k} must be text`);
    }
    if (c.start?.time != null && !normalize(c.start.time)) errs.push('start.time must look like 2026-10-05T09:15');
    if (c.start?.ops != null && !Array.isArray(c.start.ops)) errs.push('start.ops must be an array');
    errs.push(...checkRules(c.rules));
    if (c.capacity != null && (typeof c.capacity !== 'object' || Array.isArray(c.capacity))) errs.push('capacity must be a rule condition object');
    errs.push(...checkMacros(c.macros));
    if (c.style != null && (typeof c.style !== 'object' || Array.isArray(c.style))) errs.push('style must be an object (see docs)');
    errs.push(...checkDashboard(c.dashboard));
    errs.push(...checkCast(c.cast));
    // v0.99.92 (audit PACK-001): a pack this engine cannot read is refused, not left out without a word.
    if (c.packs != null && !Array.isArray(c.packs)) errs.push('packs must be an array');
    const packIds = new Set();
    for (const [i, p] of (Array.isArray(c.packs) ? c.packs : []).entries()) {
        if (!p || typeof p !== 'object') { errs.push(`packs[${i}] must be a pack object`); continue; }
        if (p.format !== PACK_FORMAT && !isNarration(p)) errs.push(`pack ${p.id ?? i}: format "${p.format}" is not one this version reads (${PACK_FORMAT}); update Continuum Next or the pack`);
        if (p.id && packIds.has(p.id)) errs.push(`pack ${p.id} is in the campaign twice`);
        if (p.id) packIds.add(p.id);
        if (isNarration(p)) errs.push(...checkPack(p).map(e => `pack ${p.id}: ${e}`));
    }
    if (c.packSettings != null) {
        if (typeof c.packSettings !== 'object' || Array.isArray(c.packSettings)) errs.push('packSettings must be an object of { "<pack id>": { on, options } }');
        else for (const [id, v] of Object.entries(c.packSettings)) {
            if (!(c.packs ?? []).some(p => p?.id === id && isNarration(p))) errs.push(`packSettings.${id}: the campaign carries no narration pack "${id}"`);
            if (v?.on != null && typeof v.on !== 'boolean') errs.push(`packSettings.${id}.on must be true or false`);
            if (v?.options != null && (typeof v.options !== 'object' || Array.isArray(v.options))) errs.push(`packSettings.${id}.options must be an object`);
        }
    }
    if (c.actions != null) {
        if (!Array.isArray(c.actions)) errs.push('actions must be an array');
        else c.actions.forEach((a, i) => {
            if (!ID_RE.test(a?.id ?? '')) errs.push(`actions[${i}].id invalid`);
            if (!str(a?.label, 40) || !a.label) errs.push(`actions[${i}].label required (max 40)`);
            if (a?.draft != null && !str(a.draft, 1000)) errs.push(`actions[${i}].draft must be text`);
            if (a?.ops != null && !Array.isArray(a.ops)) errs.push(`actions[${i}].ops must be an array`);
            if (a?.minutes != null && !(Number.isFinite(a.minutes) && a.minutes >= 0 && a.minutes <= 1440)) errs.push(`actions[${i}].minutes must be 0–1440`);
        });
    }
    return errs;
}

/** Replace {{player}} / {{char}} placeholders inside op values. */
export function fillOps(ops, vars) {
    const fill = v => {
        if (typeof v === 'string') return v.replace(/\{\{(\w+)\}\}/g, (m, k) => vars[k] ?? m);
        if (Array.isArray(v)) return v.map(fill);
        if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)]));
        return v;
    };
    return ops.map(fill);
}

/** Build the starting state. Throws with all problems if anything fails. */
/**
 * Packs (continuum-next/pack@1): ready-made content a campaign carries, such as a car with its
 * parts or a kitchen with its recipes. Their ops run before the campaign's own start ops, so the
 * campaign can bind and adjust them; their happenings, rules and notes join the campaign's.
 */
export function withPacks(c) {
    if (!c?.packs?.length || c._packs) return c;
    const join = (a, b) => [a, b].filter(Boolean).join('\n\n');
    // Narration packs (v0.67) are not built in: each chat switches them on or off (packs.js).
    const packs = c.packs.filter(p => p?.format === PACK_FORMAT && !isNarration(p));
    return {
        ...c, _packs: packs.map(p => `${p.id}@${p.version}`),
        start: { ...(c.start ?? {}), ops: [...packs.flatMap(p => p.ops ?? []), ...(c.start?.ops ?? [])] },
        macros: [...packs.flatMap(p => p.macros ?? []), ...(c.macros ?? [])],
        rules: [...packs.flatMap(p => p.rules ?? []), ...(c.rules ?? [])],
        extractionNotes: join(c.extractionNotes, packs.map(p => p.extractionNotes).filter(Boolean).join('\n')),
        promptNotes: join(c.promptNotes, packs.map(p => p.promptNotes).filter(Boolean).join('\n')),
    };
}
// Dashboard settings (v0.51): pictures and what the main tiles follow. Picture names end up in
// page styles, so only plain file names and folder paths are allowed: no quotes, brackets or schemes.
const ART_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,100}\.(webp|png|jpe?g|avif)$/;
const ART_BASE = /^\/[A-Za-z0-9._\/-]{0,200}\/$/;
function checkDashboard(d) {
    if (d == null) return [];
    if (typeof d !== 'object' || Array.isArray(d)) return ['dashboard must be an object (see docs)'];
    const errs = [];
    if (d.focus != null && !str(d.focus, 80)) errs.push('dashboard.focus must be a character name');
    if (d.objective != null) {
        const o = d.objective;
        if (typeof o !== 'object' || Array.isArray(o)) errs.push('dashboard.objective must be an object');
        else for (const k of ['debt', 'title', 'label']) if (o[k] != null && !str(o[k], 80)) errs.push(`dashboard.objective.${k} must be text (max 80)`);
    }
    const a = d.art;
    if (a == null) return errs;
    if (typeof a !== 'object' || Array.isArray(a)) return [...errs, 'dashboard.art must be an object'];
    if (a.base != null && !(typeof a.base === 'string' && ART_BASE.test(a.base) && !a.base.includes('..'))) errs.push('dashboard.art.base must be a folder path like /user/files/art/');
    const file = (v, where) => {
        const list = typeof v === 'string' ? [v] : v && typeof v === 'object' && !Array.isArray(v) ? [v.day, v.night].filter(x => x != null) : null;
        if (!list || !list.length || list.some(f => typeof f !== 'string' || !ART_FILE.test(f))) errs.push(`${where} must be an image file name, or { day, night } file names`);
    };
    for (const k of ['places', 'characters']) {
        if (a[k] == null) continue;
        if (typeof a[k] !== 'object' || Array.isArray(a[k])) { errs.push(`dashboard.art.${k} must be an object`); continue; }
        for (const [id, v] of Object.entries(a[k])) file(v, `dashboard.art.${k}.${id}`);
    }
    if (a.fallback != null) file(a.fallback, 'dashboard.art.fallback');
    if (a.studio != null) file(a.studio, 'dashboard.art.studio');
    return errs;
}


/** What a chat keeps of its cast: the picks, the field values and who plays whom (cards stay in the campaign). */
export function castState(c) {
    return { picks: structuredClone(c._cast.picks), values: structuredClone(c._cast.values ?? {}), roles: c._cast.roles.map(({ card, ...r }) => ({ ...r })) };
}

export function buildBase(c, { picks } = {}) {
    c = withPacks(c);
    // A campaign with a cast (v0.65) is built as the player customized it, or with its defaults.
    if (c.cast) c = castCampaign(c, picks);
    const errs = checkCampaign(c);
    if (errs.length) throw new Error(`Campaign invalid:\n- ${errs.join('\n- ')}`);
    const s = emptyState();
    s.campaign = { id: c.id, title: c.title, version: c.version, ...(c.world?.title ? { world: { ...c.world } } : {}) };
    if (c._cast) s.cast = castState(c);
    if (c.start?.time) s.clock.now = normalize(c.start.time);
    s.macroDefs = structuredClone(c.macros ?? []);
    const problems = [];
    (c.start?.ops ?? []).forEach((op, i) => {
        const r = applyOp(s, op, { src: 'campaign' });
        if (!r.ok) problems.push(`start.ops[${i}] (${op?.op}): ${r.reason}`);
    });
    s.capacityWhen = c.capacity ? structuredClone(c.capacity) : null;
    s.ruleDefs = structuredClone(c.rules ?? []);
    runRules(s);
    // At the start, what people can already see of each other is simply known: no "first time" notices.
    physicalPass(s);
    s.noticed = [];
    knowledgePass(s);
    const ruleErrors = s.ruleLog.flatMap(l => l.errors.map(e => `rule ${l.rule}: ${e}`));
    problems.push(...ruleErrors);
    if (problems.length) throw new Error(`Campaign start failed:\n- ${problems.slice(0, 30).join('\n- ')}${problems.length > 30 ? `\n…and ${problems.length - 30} more` : ''}`);
    return s;
}

export function actionOps(action, state) {
    const vars = { player: playerId(state) ?? '' };
    const ops = fillOps(action.ops ?? [], vars);
    if (action.minutes) ops.unshift({ op: 'clock.advance', minutes: action.minutes });
    return ops;
}

/**
 * v0.99.33: a campaign update that renamed a place ("Bathroom" became "Sam's bathroom") used to
 * be matched by name, so the renamed place was added a second time as "<id>-0" and every move to
 * it became ambiguous. A place the chat's start already has under the same id takes the campaign's
 * current name, and copies made that way (same name and parent, id "<id>-<n>") fold back into it:
 * whatever was there moves to the kept place. Works on a chat's starting state; returns the ids folded.
 */
export function tidyPlaces(base, fresh) {
    const places = base.places ?? {};
    const low = x => String(x ?? '').toLowerCase().replace(/[’]/g, "'");
    for (const p of Object.values(fresh?.places ?? {})) {
        const mine = places[p.id];
        if (mine && p.name && mine.name !== p.name) mine.name = p.name;
    }
    const folded = {};
    for (const p of Object.values(places)) {
        const m = /^(.+)-\d+$/.exec(p.id);
        const keep = m && places[m[1]];
        if (!keep || keep === p || low(keep.name) !== low(p.name) || (keep.parent ?? null) !== (p.parent ?? null)) continue;
        folded[p.id] = keep.id;
    }
    const to = id => folded[id] ?? id;
    for (const [dup, keep] of Object.entries(folded)) {
        const d = places[dup], k = places[keep];
        for (const f of ['detail', 'hours', 'priceLevel', 'kind']) if (d[f] && !k[f]) k[f] = d[f];
        delete places[dup];
    }
    if (!Object.keys(folded).length) return [];
    for (const p of Object.values(places)) if (p.parent) p.parent = to(p.parent);
    for (const c of Object.values(base.characters ?? {})) if (c.location) c.location = to(c.location);
    for (const i of Object.values(base.items ?? {})) if (i.holder?.type === 'place') i.holder.ref = to(i.holder.ref);
    for (const h of Object.values(base.habits ?? {})) if (h.place) h.place = to(h.place);
    for (const o of Object.values(base.orders ?? {})) if (o.to) o.to = to(o.to);
    if (base.scene?.location) base.scene.location = to(base.scene.location);
    return Object.keys(folded);
}
