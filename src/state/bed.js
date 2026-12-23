// In bed (v0.85): sex profiles, arousal that builds from what is being done, and when someone
// may come. A profile says what works on someone and how fast, what they want next as they get
// closer, their tells, their no's and how they talk. While a switchable pack has turned this on
// (bed.config), arousal rises each story minute from the acts and contacts they are in, at their
// own pace; the prompt reads it as a band (warming up, worked up, close, on the edge) with the
// tells and wants for that band. Climax control: someone below "close" does not come (mixed and
// player modes); the player's own character's orgasm is always the player's call.
// Pure: no store or ST imports, no clocks or randomness (state time only).

import { diffMinutes } from '../clock.js';
import { charId, fail } from './model.js';
import { liveActs } from './acts.js';

export const BANDS = [
    { id: 'edge', at: 95, label: 'on the edge' },
    { id: 'close', at: 80, label: 'close' },
    { id: 'worked', at: 60, label: 'worked up' },
    { id: 'warm', at: 30, label: 'warming up' },
];
export const bandOf = v => BANDS.find(b => v >= b.at) ?? null;

// Arousal a minute, by kind of act and role (a: penetrating / using the mouth or hands; b: receiving).
const FAMILY_RATE = {
    penetration: [2.2, 1.8], oral: [0.6, 2.6], hands: [0.4, 2.2], rub: [1.5, 1.5],
    breasts: [1, 1.8], mutual: [2, 2], watch: [2, 0.8],
};
// Contacts with no act recorded (the tracker set only a contact).
const CONTACT_RATE = {
    intercourse: [2, 1.8], oral: [0.6, 2.6], 'hand-penis': [0.4, 2.2], 'hand-pussy': [0.4, 2.2], 'hand-breast': [0.5, 1.2],
    kiss: [0.6, 0.6], lap: [0.6, 0.6], touch: [0.4, 0.4],
};
const SPEED = { quick: 1.35, average: 1, slow: 0.7 };
const MAX_GAP = 20; // minutes counted at most between two passes (a skip is not twenty minutes of sex)
const CAP_WITHOUT = 89; // without one of the acts that make them come: close, never over

const str = (v, max) => {
    if (v == null) return undefined;
    if (typeof v !== 'string') fail('expected text');
    return v.trim().slice(0, max);
};
const list = (v, n, max) => {
    if (v == null) return undefined;
    const a = Array.isArray(v) ? v : String(v).split(/;|\n/);
    return a.map(x => String(x).trim().slice(0, max)).filter(Boolean).slice(0, n);
};

/** "close: flat of the tongue" → { band: 'close', text }; no prefix: any band. */
export function staged(line) {
    const m = /^(warm|worked|close|edge|any)\s*:\s*(.+)$/i.exec(String(line).trim());
    return m ? { band: m[1].toLowerCase(), text: m[2].trim() } : { band: 'any', text: String(line).trim() };
}

/** Does this act (or contact) match an entry of a profile list (an act id, family, or words of its label)? */
function matches(entry, x) {
    const e = String(entry).toLowerCase().trim();
    if (!e) return false;
    return [x.act, x.family, x.contact, (x.label ?? '').toLowerCase()].some(v => v && (v === e || String(v).toLowerCase().includes(e)));
}

/** What each present person is in right now, as { role: 'a' | 'b', act-like }. */
function doingNow(s, id) {
    const out = [];
    const seen = new Set();
    for (const x of liveActs(s)) {
        if (x.a !== id && x.b !== id) continue;
        out.push({ role: x.a === id ? 'a' : 'b', act: x.act, family: x.family, contact: x.contact, label: x.label, other: x.a === id ? x.b : x.a });
        seen.add([x.a, x.b].sort().join('+'));
    }
    for (const c of Object.values(s.contacts ?? {})) {
        if ((c.a !== id && c.b !== id) || seen.has([c.a, c.b].sort().join('+')) || !CONTACT_RATE[c.kind]) continue;
        out.push({ role: c.a === id ? 'a' : 'b', act: null, family: null, contact: c.kind, label: c.kind, other: c.a === id ? c.b : c.a });
    }
    return out;
}

export function profileOf(s, id) {
    return s.bed?.profiles?.[id] ?? null;
}

function rateFor(s, id, x) {
    const p = profileOf(s, id) ?? {};
    const base = x.family ? FAMILY_RATE[x.family] : CONTACT_RATE[x.contact];
    if (!base) return 0;
    let r = base[x.role === 'a' ? 0 : 1] * (SPEED[p.speed] ?? 1);
    if ((p.fast ?? []).some(e => matches(e, x))) r *= 1.6;
    if ((p.slow ?? []).some(e => matches(e, x))) r *= 0.5;
    return r;
}

/** Can what they are in now make them come (their profile's comesFrom)? True when the profile says nothing. */
function canFinish(s, id, now) {
    const from = profileOf(s, id)?.comesFrom ?? [];
    if (!from.length) return true;
    return now.some(x => from.some(e => matches(e, x)));
}

/** In recovery after coming (a refractory time in the profile, or a few minutes by default for anyone without multiple). */
export function recovering(s, id) {
    const at = s.bed?.came?.[id];
    if (!at) return 0;
    const p = profileOf(s, id) ?? {};
    const need = p.multiple ? 0 : (p.recovery ?? 0);
    const left = need - diffMinutes(at, s.clock.now);
    return left > 0 ? Math.ceil(left) : 0;
}

/**
 * After each message's ops: arousal rises for the minutes that passed in what they are doing;
 * an orgasm (arousal falling hard from close) is noted; someone with multiple orgasms stays
 * worked up; what the prompt is about to show is marked as discovered.
 */
export function bedPass(s) {
    const cfg = s.bed?.config;
    if (!cfg?.on || !s.meterDefs?.arousal) return;
    const now = s.clock.now;
    const bed = s.bed;
    const mins = bed.lastAt ? Math.max(0, Math.min(MAX_GAP, diffMinutes(bed.lastAt, now))) : 0;
    bed.lastAt = now;
    bed.seen ??= {};
    const max = s.meterDefs.arousal.max ?? 100;
    for (const id of Object.keys(s.characters)) {
        const m = s.meters[id];
        if (!m || typeof m.arousal !== 'number') continue;
        // An orgasm shows as arousal dropping hard from close (the orgasm happening, by hand or tracked).
        const before = bed.seen[id];
        if (before != null && before >= 75 && m.arousal <= before - 35) {
            (bed.came ??= {})[id] = now;
            if (profileOf(s, id)?.multiple && !s.characters[id].player) m.arousal = Math.max(m.arousal, 60);
        }
        const doing = doingNow(s, id);
        if (mins && doing.length && !recovering(s, id)) {
            const gain = Math.max(...doing.map(x => rateFor(s, id, x))) * mins;
            const cap = canFinish(s, id, doing) ? max : Math.min(max, CAP_WITHOUT);
            if (m.arousal < cap) m.arousal = Math.min(cap, Math.round((m.arousal + gain) * 10) / 10);
        }
        bed.seen[id] = m.arousal;
        // What they want next, one at a time: the one offered for the reply just written counts as
        // used; a new scene starts the list again.
        const cur = (bed.current ??= {});
        const used = (bed.shown ??= {});
        if (!inScene(s, id)) { delete cur[id]; delete used[id]; }
        else {
            if (cur[id] && !(used[id] ??= []).includes(cur[id])) used[id].push(cur[id]);
            const next = pickMove(s, id);
            if (next) cur[id] = next; else delete cur[id];
        }
        // Discover as you play: what the prompt shows from now on counts as found out.
        if (cfg.discover) for (const t of shownFor(s, id)) {
            const r = ((bed.revealed ??= {})[id] ??= []);
            if (!r.includes(t)) r.push(t);
        }
    }
}

/** The profile lines the prompt shows for someone now (their band's tells and wants, and in a scene the rest). */
function shownFor(s, id) {
    const p = profileOf(s, id);
    if (!p || !inScene(s, id)) return [];
    const v = s.meters[id]?.arousal ?? 0;
    const band = bandOf(v)?.id ?? null;
    const pick = arr => (arr ?? []).map(staged).filter(x => x.band === band || x.band === 'any').map(x => x.text);
    return [...pick(p.tells), ...nextMove(s, id), ...(p.likes ?? []), ...(p.noes ?? []), ...(p.talk ? [p.talk] : [])].filter(Boolean);
}

/** The band's wants not yet offered in this scene, else the band's last (they keep wanting it). */
function pickMove(s, id) {
    const p = profileOf(s, id);
    const band = bandOf(s.meters[id]?.arousal ?? 0)?.id ?? null;
    const wants = (p?.moves ?? []).map(staged).filter(x => x.band === band || (x.band === 'any' && band));
    if (!wants.length) return null;
    const done = s.bed?.shown?.[id] ?? [];
    return (wants.find(w => !done.includes(w.text)) ?? wants[wants.length - 1]).text;
}
/** What they want next, as the last pass chose it (so the prompt and discovery agree). */
function nextMove(s, id) {
    const m = s.bed?.current?.[id];
    return m ? [m] : [];
}

/** Is this person in a sex scene right now (an act or sexual contact, or well worked up)? */
function inScene(s, id) {
    if (doingNow(s, id).some(x => x.family || ['intercourse', 'oral', 'hand-penis', 'hand-pussy', 'hand-breast'].includes(x.contact))) return true;
    return (s.meters[id]?.arousal ?? 0) >= 60;
}

const first = (s, id) => s.characters[id].name.split(' ')[0];

/** Prompt lines for the people present (empty when nobody is in a sex scene). */
export function bedLines(s, present) {
    const cfg = s.bed?.config;
    if (!cfg?.on || !s.meterDefs?.arousal) return [];
    const live = present.filter(id => inScene(s, id));
    if (!live.length) return [];
    const out = [];
    const mode = cfg.climax ?? 'mixed';
    out.push(mode === 'player'
        ? 'Nobody comes unless the player\u2019s message makes them. Build toward it from each person\u2019s band below; show how close they are in their bodies.'
        : mode === 'body'
            ? 'Arousal below sets the pace: someone "on the edge" comes in this reply; nobody below "close" comes. The player\u2019s message can still make someone come.'
            : 'Arousal below sets the pace: nobody below "close" comes in this reply, whatever happens. From "close" they may come if the scene carries them there; "on the edge" means they come in this reply unless someone stops or holds back. The player\u2019s message can still make someone come.');
    for (const id of present) {
        const c = s.characters[id];
        const v = s.meters[id]?.arousal;
        if (typeof v !== 'number') continue;
        if (c.player && cfg.playerArousal === false) continue;
        if (!live.includes(id) && v < 30) continue;
        const band = bandOf(v);
        const p = profileOf(s, id) ?? {};
        const bits = [band ? `${band.label} (${Math.round(v)}/100)` : `not aroused (${Math.round(v)}/100)`];
        const rec = recovering(s, id);
        if (rec) bits.push(`just came: needs about ${rec} more minutes before ${c.player ? 'he' : 'they'} can go again`);
        else if (s.bed?.came?.[id] && diffMinutes(s.bed.came[id], s.clock.now) <= 30 && p.multiple) bits.push('came recently and can come again');
        if (c.player) {
            bits.push(`show it in ${first(s, id)}\u2019s body (breath, how hard or wet, the sounds); whether and when ${first(s, id)} comes is the player\u2019s call`);
            out.push(`- ${c.name} (player): ${bits.join('; ')}`);
            continue;
        }
        const doing = doingNow(s, id);
        const tells = (p.tells ?? []).map(staged).filter(x => x.band === band?.id || (x.band === 'any' && band)).map(x => x.text);
        if (tells.length) bits.push(`tells now: ${tells.join('; ')}`);
        const next = nextMove(s, id);
        if (next.length) bits.push(`what ${first(s, id)} wants next (shows it, asks for it or guides it, in ${first(s, id)}\u2019s own way): ${next[0]}`);
        if (doing.length && !canFinish(s, id, doing) && (p.comesFrom ?? []).length) bits.push(`this alone won\u2019t make ${first(s, id)} come: needs ${p.comesFrom.join(' or ')}`);
        out.push(`- ${c.name}: ${bits.join('; ')}`);
        const about = [p.likes?.length && `likes ${p.likes.join('; ')}`, p.noes?.length && `never: ${p.noes.join('; ')}`, p.talk && `in bed talks: ${p.talk}`].filter(Boolean);
        if (about.length) out.push(`  ${first(s, id)} in bed: ${about.join('. ')}`);
    }
    return out.length > 1 ? out : [];
}

const PROFILE_FIELDS = ['speed', 'comesFrom', 'fast', 'slow', 'multiple', 'recovery', 'moves', 'tells', 'likes', 'noes', 'talk'];

export const BED_OPS = {
    /** { on?, climax?: mixed | player | body, discover?, playerArousal? } — from a switchable pack's options. */
    'bed.config'(s, op) {
        const c = ((s.bed ??= {}).config ??= {});
        if (op.on != null) c.on = !!op.on;
        if (op.climax != null) {
            if (!['mixed', 'player', 'body'].includes(op.climax)) fail('climax must be mixed, player or body');
            c.climax = op.climax;
        }
        if (op.discover != null) c.discover = !!op.discover;
        if (op.playerArousal != null) c.playerArousal = !!op.playerArousal;
    },
    /**
     * { who, speed?, comesFrom?[], fast?[], slow?[], multiple?, recovery?, moves?[], tells?[], likes?[], noes?[], talk?, clear? }
     * moves and tells may start with a band: "warm:", "worked:", "close:", "edge:". Set by the campaign or by hand.
     */
    'bed.profile'(s, op, ctx) {
        if (ctx?.src === 'model') fail('A sex profile is set by the campaign or by hand');
        const id = charId(s, op.who);
        const all = ((s.bed ??= {}).profiles ??= {});
        if (op.clear) { delete all[id]; return; }
        const p = { ...(all[id] ?? {}) };
        if (op.speed === '') delete p.speed;
        else if (op.speed != null) {
            if (!(String(op.speed).trim().toLowerCase() in SPEED)) fail('speed must be quick, average or slow');
            p.speed = String(op.speed).trim().toLowerCase();
        }
        for (const k of ['comesFrom', 'fast', 'slow']) if (op[k] != null) p[k] = list(op[k], 12, 60);
        for (const k of ['moves', 'tells', 'likes', 'noes']) if (op[k] != null) p[k] = list(op[k], 16, 200);
        if (op.multiple != null) p.multiple = !!op.multiple;
        if (op.recovery === '') delete p.recovery;
        else if (op.recovery != null) p.recovery = Math.max(0, Math.min(240, Number(op.recovery) || 0));
        if (op.talk != null) p.talk = str(op.talk, 300);
        for (const k of PROFILE_FIELDS) if (p[k] === '' || (Array.isArray(p[k]) && !p[k].length)) delete p[k];
        all[id] = p;
    },
    /** { who, text? } — mark a profile line as found out (or, with no text, all of them); for discover mode. */
    'bed.reveal'(s, op, ctx) {
        if (ctx?.src === 'model') fail('Only the player reveals a profile');
        const id = charId(s, op.who);
        const p = profileOf(s, id) ?? {};
        const r = (((s.bed ??= {}).revealed ??= {})[id] ??= []);
        const add = t => { if (t && !r.includes(t)) r.push(t); };
        if (op.text) add(String(op.text));
        else for (const k of ['moves', 'tells', 'likes', 'noes']) for (const x of p[k] ?? []) add(staged(x).text);
        if (!op.text && p.talk) add(p.talk);
    },
};
