// Residents: the people who live in a world, whether or not they are in the current scene.
// A world (or a campaign) defines them; the story adds new ones it introduces. What
// noticeably happens to a resident is a note with its story time, shared through the
// world history, so the same person carries it into every campaign set in that world.
//
// A resident who walks into a scene becomes a character (char.add with the same name);
// the resident record stays the lasting profile.

import { fail, lookup, newId } from './model.js';
import { toMs } from '../clock.js';
import { lifeNow, lifeOf } from './citylife.js';
import { openStatus } from './life.js';

const NOTE_MAX = 40;
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function str(v, name, max, optional = true) {
    if (v == null || v === '') { if (optional) return null; fail(`${name} is required`); }
    if (typeof v !== 'string') fail(`${name} must be text`);
    return v.trim().slice(0, max);
}

function placeRef(s, ref) {
    if (!ref) return null;
    return lookup(s.places ?? {}, ref) ?? fail(`Unknown place "${ref}"`);
}

/** By id, full name, or a first name only one resident has ("Nina"). */
export function residentId(s, ref) {
    const id = lookup(s.residents ?? {}, ref);
    if (id) return id;
    const first = String(ref ?? '').trim().toLowerCase();
    const hits = Object.values(s.residents ?? {}).filter(r => r.name.split(' ')[0].toLowerCase() === first);
    return hits.length === 1 ? hits[0].id : null;
}

export function residentOf(s, ref) {
    const id = residentId(s, ref);
    if (!id) fail(`Unknown resident "${ref}"`);
    return s.residents[id];
}

/** "mon-fri" / "sat,sun" / "daily" → day numbers (0 = Sunday). */
function dayList(v) {
    const t = String(v ?? 'daily').toLowerCase().replace(/\s+/g, '');
    if (!t || t === 'daily' || t === 'every') return [0, 1, 2, 3, 4, 5, 6];
    const out = new Set();
    for (const part of t.split(',')) {
        const [a, b] = part.split('-').map(x => DAYS.indexOf(x.slice(0, 3)));
        if (a < 0 || (b !== undefined && b < 0)) fail(`days must look like "mon-fri" or "sat,sun"`);
        if (b === undefined) out.add(a);
        else for (let d = a; ; d = (d + 1) % 7) { out.add(d); if (d === b) break; }
    }
    return [...out].sort();
}

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
function routineOf(s, list) {
    if (!Array.isArray(list)) fail('routine must be a list');
    return list.slice(0, 12).map(r => {
        if (!HM.test(r?.from ?? '') || !HM.test(r?.to ?? '')) fail('routine times look like "09:00"');
        return { days: dayList(r.days), from: r.from, to: r.to, place: placeRef(s, r.place), doing: str(r.doing, 'doing', 80) ?? '' };
    });
}

function setFields(s, r, op) {
    for (const [k, max] of [['about', 500], ['look', 200], ['manner', 200], ['job', 120]]) if (op[k] !== undefined) r[k] = str(op[k], k, max) ?? '';
    if (op.age !== undefined) r.age = op.age == null ? null : Math.max(0, Math.min(120, Math.round(Number(op.age)) || 0));
    if (op.home !== undefined) r.home = placeRef(s, op.home);
    if (op.work !== undefined) r.work = placeRef(s, op.work);
    if (op.routine !== undefined) r.routine = routineOf(s, op.routine ?? []);
    if (op.ties !== undefined) r.ties = [].concat(op.ties ?? []).slice(0, 12).map(t => ({ to: str(t?.to, 'ties.to', 80, false), text: str(t?.text, 'ties.text', 160, false) }));
}

export const RESIDENT_OPS = {
    /** A person who lives in the world. The tracker adds people the story introduces who could be met again. */
    'resident.add'(s, op, ctx) {
        const name = str(op.name, 'name', 80, false);
        s.residents ??= {};
        if (lookup(s.residents, name)) fail(`Resident "${name}" already exists`);
        const id = op.id && !s.residents[op.id] ? String(op.id) : newId(s.residents, name);
        const r = { id, name, age: null, about: '', look: '', manner: '', job: '', home: null, work: null, routine: [], ties: [], notes: [], at: s.clock.now };
        setFields(s, r, op);
        if (op.inWorld) r.inWorld = true;
        if (ctx?.src === 'model' || ctx?.src === 'world') r.story = true;
        s.residents[id] = r;
        return id;
    },
    'resident.set'(s, op, ctx) {
        const r = residentOf(s, op.resident);
        if (ctx?.src === 'model' && (op.routine !== undefined || op.ties !== undefined || op.about !== undefined)) fail('A resident\'s routine, ties and profile are set by the world or by hand');
        if (op.name !== undefined) r.name = str(op.name, 'name', 80, false);
        setFields(s, r, op);
    },
    /** Something noticeable that happened to or about a resident: they remember it, and so does the world. */
    'resident.note'(s, op, ctx) {
        const r = residentOf(s, op.resident);
        const text = str(op.text, 'text', 300, false);
        const at = ctx?.src === 'world' && op.at ? op.at : s.clock.now;
        if (r.notes.some(n => n.text === text)) return;
        r.notes.push({ at, text, ...(ctx?.src === 'world' ? { from: op.from || 'another story' } : {}) });
        r.notes.sort((a, b) => toMs(a.at) - toMs(b.at));
        if (r.notes.length > NOTE_MAX) r.notes.splice(0, r.notes.length - NOTE_MAX);
    },
};
export const RESIDENT_MODEL_OPS = ['resident.add', 'resident.set', 'resident.note'];

function within(s, placeId, scopeId) {
    for (let x = placeId; x; x = s.places[x]?.parent) if (x === scopeId) return true;
    return false;
}

/** Where a resident's routine puts them at the state's time, or null. */
export function routineNow(s, r) {
    const t = new Date(toMs(s.clock.now));
    const day = t.getUTCDay();
    const hm = s.clock.now.slice(11, 16);
    return (r.routine ?? []).find(x => x.days.includes(day) && (x.from <= x.to ? hm >= x.from && hm < x.to : hm >= x.from || hm < x.to)) ?? null;
}

function hoursOpen(s, place) {
    return openStatus(s, place)?.open ?? null;
}

function profile(s, r) {
    const bits = [r.age ? `${r.age}` : '', r.job].filter(Boolean);
    const where = [r.work ? `works at ${s.places[r.work]?.name}` : '', r.home ? `lives in ${s.places[r.home]?.name}` : ''].filter(Boolean).join(', ');
    const ties = (r.ties ?? []).map(t => `${t.to}'s ${t.text}`).join('; ');
    return `${r.name}${bits.length ? `, ${bits.join(', ')}` : ''}.${ties ? ` ${ties.charAt(0).toUpperCase()}${ties.slice(1)}.` : ''}${r.about ? ` ${r.about}${/[.!?]$/.test(r.about) ? '' : '.'}` : ''}${r.look ? ` Looks: ${r.look}.` : ''}${r.manner ? ` Manner: ${r.manner}.` : ''}${where ? ` (${where})` : ''}`;
}

/**
 * Residents worth showing in the story prompt: those named in the recent messages (with
 * what has lately happened to them) and those whose routine or workplace puts them here now.
 * People already in the scene as characters are left to the cast list.
 */
export function residentLines(s, recentText = '') {
    const res = Object.values(s.residents ?? {});
    if (!res.length) return { named: [], around: [] };
    const cast = new Set(Object.values(s.characters).map(c => c.name.toLowerCase()));
    const recent = String(recentText).toLowerCase();
    const here = s.scene?.location ?? Object.values(s.characters).find(c => c.player)?.location ?? null;
    const named = [], around = [];
    for (const r of res) {
        if (cast.has(r.name.toLowerCase())) continue;
        const first = r.name.split(' ')[0].toLowerCase();
        const mentioned = recent.includes(r.name.toLowerCase()) || (first.length > 2 && new RegExp(`\\b${first.replace(/[^a-z]/g, '')}\\b`).test(recent));
        const life = lifeNow(s, r);
        if (mentioned) {
            const lately = [...r.notes.filter(n => toMs(n.at) <= toMs(s.clock.now)).map(n => ({ at: n.at, text: n.text })), ...lifeOf(s, r.name)]
                .sort((a, b) => toMs(a.at) - toMs(b.at)).slice(-3).map(n => `${n.at.slice(0, 10)}: ${n.text}`);
            const status = [life.partner ? `seeing ${life.partner.name}${life.partner.engaged ? ' (engaged)' : ''}` : '', life.away ? `away (${life.away.where}) until ${life.away.until.slice(0, 10)}` : '', life.sick ? 'home sick' : ''].filter(Boolean);
            named.push(`- ${profile(s, r)}${status.length ? ` Now: ${status.join('; ')}.` : ''}${lately.length ? ` Lately: ${lately.join('; ')}.` : ''}`);
            continue;
        }
        if (!here || life.away || life.sick) continue;
        const now = routineNow(s, r);
        // v0.99.80: with their looks and manner, so the story uses them (an invented piercer ran a whole visit).
        if (now?.place && (within(s, here, now.place) || within(s, now.place, here))) around.push(`- ${r.name}${r.job ? ` (${r.job})` : ''} is usually here at this time${now.doing ? `: ${now.doing}` : ''}.${staffLooks(r)}`);
        else if (!r.routine?.length && r.work && within(s, here, r.work) && hoursOpen(s, r.work) !== false) around.push(`- ${r.name}${r.job ? ` (${r.job})` : ''} works here and may be on shift.`);
    }
    return { named: named.slice(0, 6), around: around.slice(0, 4) };
}

const staffLooks = r => `${r.age ? ` ${r.age}.` : ''}${r.look ? ` Looks: ${r.look}.` : ''}${r.manner ? ` Manner: ${r.manner}.` : ''}`;

/**
 * v0.99.80: the world's people working or usually at a place right now (not away or sick), as prompt
 * lines with their looks and manner. For a place the player is just arriving at.
 */
export function staffAt(s, placeId) {
    const cast = new Set(Object.values(s.characters).map(c => c.name.toLowerCase()));
    const out = [];
    for (const r of Object.values(s.residents ?? {})) {
        if (cast.has(r.name.toLowerCase())) continue;
        const life = lifeNow(s, r);
        if (life.away || life.sick) continue;
        const now = routineNow(s, r);
        if (now?.place && (within(s, placeId, now.place) || within(s, now.place, placeId))) out.push(`- ${r.name}${r.job ? ` (${r.job})` : ''}${now.doing ? `, now ${now.doing}` : ''}.${staffLooks(r)}`);
        else if (!r.routine?.length && r.work && within(s, r.work, placeId) && hoursOpen(s, r.work) !== false) out.push(`- ${r.name}${r.job ? ` (${r.job})` : ''}, may be on shift.${staffLooks(r)}`);
    }
    return out.slice(0, 4);
}

/** Short list for the tracker: who exists, so it uses the same names. */
export function residentIndex(s) {
    return Object.values(s.residents ?? {}).map(r => `${r.name}${r.job ? ` (${r.job})` : ''}`).join('; ');
}
