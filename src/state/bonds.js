// Relationship milestones and character drives.
//
// Milestones: each pair has a status on the campaign's track (e.g. best friends →
// attraction recognized → considering dating → …) and a log of firsts. The tracker
// cannot skip steps forward, so the story cannot be rushed into a relationship.
//
// Drives: what pulls at an AI character (closeness, creativity, security…). They grow
// with story time, drop when fed, and the strong ones are offered to the AI as reasons
// to take initiative. Never obligations.

import { addMinutes, diffMinutes, formatClock, formatLong } from '../clock.js';
import { charId, fail, playerId } from './model.js';

export const pairKey = (a, b) => [a, b].sort().join('+');
const first = (s, id) => (s.characters[id]?.name ?? String(id)).split(' ')[0];

function pairOf(s, op) {
    const [x, y] = Array.isArray(op.between) ? op.between : [op.a ?? op.from, op.b ?? op.to];
    if (x == null || y == null) fail('Name both people ("between": [A, B])');
    const a = charId(s, x), b = charId(s, y);
    if (a === b) fail('A milestone needs two different people');
    const k = pairKey(a, b);
    return (s.bonds ??= {})[k] ??= { key: k, a, b, status: '', since: null, firsts: [] };
}

const track = s => s.bondConfig?.track ?? [];
// Whole words only: "friends" contains "end" (before v0.50 that made every friends status an ending).
const isEnding = name => /\b(end|ended|ending|over|broke|broken|split)\b/i.test(name);

/**
 * v0.50: every status a pair holds, foundation first. A campaign can name statuses that stay once
 * reached (bondConfig.keep, e.g. "best friends"): a pair further along the track still holds them,
 * unless they were dropped with rel.keep. Derived from the track, so chats need no migration.
 */
export function statusesOf(s, p) {
    if (!p?.status) return [];
    const t = track(s), lower = t.map(x => x.toLowerCase()), at = lower.indexOf(p.status.toLowerCase());
    const kept = (s.bondConfig?.keep ?? []).filter(k => {
        const i = lower.indexOf(k.toLowerCase());
        return i >= 0 && at > i && !(p.dropped ?? []).some(d => d.toLowerCase() === k.toLowerCase());
    });
    return [...kept, p.status];
}

/** How a pair's statuses read: "best friends + friends with benefits"; an ending says what still holds. */
export function statusText(s, p) {
    const all = statusesOf(s, p);
    if (all.length < 2) return p?.status ?? '';
    return isEnding(p.status) ? `${p.status} (still ${all.slice(0, -1).join(' and ')})` : all.join(' + ');
}
/** A status as the track spells it: the name itself, another name for it (aliases), or either one
 *  inside "name (other name)" as a model may write it. Unknown names come back unchanged. */
function statusName(s, raw, lower) {
    const al = s.bondConfig?.aliases ?? {};
    const known = x => { const k = x.trim().toLowerCase(); return lower.includes(k) ? x.trim() : al[k] ?? null; };
    if (!raw || known(raw)) return raw && known(raw);
    const parts = raw.split(/[()/,;]+/).map(x => x.trim()).filter(Boolean);
    for (const x of parts) if (known(x)) return known(x);
    return raw;
}

export const BOND_OPS = {
    /** Campaign or hand: the status track and the firsts the tracker should watch for. */
    'milestone.config'(s, op, ctx) {
        if (ctx.src === 'model') fail('The milestone track is set by the campaign or by hand');
        const c = (s.bondConfig ??= { track: [], watch: [] });
        if (op.track !== undefined) c.track = [].concat(op.track).map(x => String(x).trim()).filter(Boolean).slice(0, 20);
        // v0.50: statuses that stay once reached, under whatever comes next ("best friends").
        if (op.keep !== undefined) c.keep = [].concat(op.keep ?? []).map(x => String(x).trim()).filter(Boolean).slice(0, 10);
        if (op.watch !== undefined) c.watch = [].concat(op.watch).map(x => String(x).trim()).filter(Boolean).slice(0, 30);
        // v0.47: other names for a status ({ "fuck buddies": "friends with benefits" }).
        if (op.aliases !== undefined) c.aliases = Object.fromEntries(Object.entries(op.aliases ?? {}).slice(0, 40).map(([k, v]) => [String(k).trim().toLowerCase(), String(v).trim()]).filter(([k, v]) => k && v));
    },
    'rel.status'(s, op, ctx) {
        const p = pairOf(s, op);
        const t = track(s);
        const lower = t.map(x => x.toLowerCase());
        const next = statusName(s, String(op.status ?? '').trim(), lower);
        if (!next) fail('Missing status');
        if (t.length && !lower.includes(next.toLowerCase())) fail(`Status must be one of: ${t.join(', ')}`);
        const name = t.length ? t[lower.indexOf(next.toLowerCase())] : next.slice(0, 80);
        if (name === p.status) fail('That is already their status');
        if (ctx.src === 'model') {
            if (!String(op.because ?? '').trim()) fail('Say what in the story changed it ("because")');
            const from = lower.indexOf(p.status.toLowerCase()), to = lower.indexOf(name.toLowerCase());
            const isEnd = isEnding(name);
            // Both saying it outright ("we're a couple", "I love you" answered in kind) may skip the steps between.
            if (t.length && from >= 0 && to > from + 1 && !isEnd && !op.declared) fail(`Too big a step: from "${p.status}" the next status is "${t[from + 1]}" (use declared:true only if both said it outright)`);
        }
        p.status = name;
        p.since = op.since === undefined ? s.clock.now : op.since; // null: long-standing, date unknown
        if (op.because) p.because = String(op.because).slice(0, 300);
    },
    /** v0.50: a kept status ends (or comes back) on its own, e.g. the friendship itself ends. */
    'rel.keep'(s, op, ctx) {
        const p = pairOf(s, op);
        const t = track(s), lower = t.map(x => x.toLowerCase());
        const name = statusName(s, String(op.status ?? '').trim(), lower);
        const k = (s.bondConfig?.keep ?? []).find(x => x.toLowerCase() === String(name).toLowerCase());
        if (!k) fail(`"${op.status}" is not a status that stays (kept: ${(s.bondConfig?.keep ?? []).join(', ') || 'none'})`);
        const on = op.keep !== false;
        if (ctx.src === 'model' && !String(op.because ?? '').trim()) fail('Say what in the story changed it ("because")');
        const dropped = (p.dropped ?? []).filter(d => d.toLowerCase() !== k.toLowerCase());
        if (on === !(p.dropped ?? []).some(d => d.toLowerCase() === k.toLowerCase())) fail(on ? 'That status already holds' : 'That status is already dropped');
        p.dropped = on ? dropped : [...dropped, k];
    },
    'milestone.add'(s, op, ctx) {
        const p = pairOf(s, op);
        const what = String(op.what ?? '').trim().slice(0, 200);
        if (!what) fail('Missing "what"');
        if (p.firsts.some(f => f.what.toLowerCase() === what.toLowerCase())) fail('That milestone is already recorded');
        const before = !!op.before;
        if (before && ctx.src === 'model') fail('Past history is set by the campaign or by hand');
        const at = before ? null : (op.at ?? s.clock.now);
        if (at && diffMinutes(s.clock.now, at) > 0) fail('A milestone cannot be in the future');
        p.firsts.push({ what, at, when: op.when ? String(op.when).slice(0, 80) : '', before });
    },
    'milestone.remove'(s, op, ctx) {
        if (ctx.src === 'model') fail('Milestones are removed by hand');
        const p = pairOf(s, op);
        const i = p.firsts.findIndex(f => f.what.toLowerCase() === String(op.what ?? '').toLowerCase());
        if (i < 0) fail(`No milestone "${op.what}"`);
        p.firsts.splice(i, 1);
    },

    /** Campaign or hand: define a drive. */
    'drive.set'(s, op, ctx) {
        if (ctx.src === 'model') fail('Drives are set by the campaign or by hand');
        const who = charId(s, op.who);
        const id = String(op.drive ?? op.name ?? '').trim().toLowerCase().replace(/\s+/g, '-');
        if (!id) fail('Missing drive');
        const all = ((s.drives ??= {})[who] ??= {});
        if (op.remove) { delete all[id]; return; }
        const d = (all[id] ??= { id, name: id.replace(/-/g, ' '), level: 30, grow: 0, act: '', floor: 0 });
        if (op.name) d.name = String(op.name).slice(0, 60);
        if (op.level !== undefined) d.level = clamp(Number(op.level));
        if (op.grow !== undefined) d.grow = Math.max(-20, Math.min(20, Number(op.grow) || 0));
        if (op.floor !== undefined) d.floor = clamp(Number(op.floor));
        if (op.act !== undefined) d.act = String(op.act).slice(0, 200);
    },
    /** A drive is fed (negative) or stirred up (positive) by what happened. */
    'drive.shift'(s, op, ctx) {
        const who = charId(s, op.who);
        const id = String(op.drive ?? '').trim().toLowerCase().replace(/\s+/g, '-');
        const d = s.drives?.[who]?.[id] ?? fail(`${first(s, who)} has no drive "${op.drive}"`);
        const delta = Number(op.delta);
        if (!Number.isFinite(delta) || delta === 0) fail('Missing delta');
        if (ctx.src === 'model' && Math.abs(delta) > 50) fail('A drive moves at most 50 at a time');
        d.level = Math.max(d.floor ?? 0, clamp(d.level + delta));
        if (op.why) d.why = String(op.why).slice(0, 200);
    },
};
const clamp = v => Math.max(0, Math.min(100, Math.round((Number(v) || 0) * 10) / 10));

export const BOND_MODEL_OPS = ['rel.status', 'rel.keep', 'milestone.add', 'drive.shift'];

/** Story time passes: drives grow (or fade) toward their limits. */
export function growDrives(s, mins) {
    if (!(mins > 0)) return;
    for (const all of Object.values(s.drives ?? {})) {
        for (const d of Object.values(all)) {
            if (!d.grow) continue;
            d.level = Math.max(d.floor ?? 0, clamp(d.level + d.grow * mins / 60));
        }
    }
}

export const strength = v => v >= 85 ? 'pressing' : v >= 70 ? 'strong' : v >= 50 ? 'noticeable' : v >= 25 ? 'mild' : 'quiet';

/** Prompt lines for the people in the scene. */
export function bondLines(s) {
    const loc = s.scene.location;
    const player = playerId(s);
    const here = Object.values(s.characters).filter(c => loc && c.location === loc).map(c => c.id);
    const milestones = [];
    for (const p of Object.values(s.bonds ?? {})) {
        if (!here.includes(p.a) || !here.includes(p.b)) continue;
        const now = s.clock.now;
        const firsts = p.firsts.map(f => f.before ? `${f.what}${f.when ? ` (${f.when})` : ''}` : `${f.what} (${String(f.at).slice(0, 10) === String(now).slice(0, 10) ? `today ${formatClock(f.at)}` : String(f.at).slice(0, 10) === String(addMinutes(now, -1440)).slice(0, 10) ? `yesterday ${formatClock(f.at)}` : formatLong(f.at)})`);
        const bits = [];
        if (p.status) bits.push(`status: ${statusText(s, p)}`);
        if (firsts.length) bits.push(`already happened: ${firsts.join('; ')}`);
        if (bits.length) milestones.push(`- ${first(s, p.a)} & ${first(s, p.b)}: ${bits.join(' · ')}`);
    }
    const drives = [];
    for (const id of here) {
        if (id === player) continue;
        const top = Object.values(s.drives?.[id] ?? {}).filter(d => d.level >= 50).sort((x, y) => y.level - x.level).slice(0, 3);
        if (top.length) drives.push(`- ${first(s, id)}: ${top.map(d => `${d.name} (${strength(d.level)})${d.act ? ` — e.g. ${d.act}` : ''}`).join('; ')}`);
    }
    return { milestones, drives };
}
