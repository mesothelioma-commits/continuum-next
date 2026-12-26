// v0.99.26 NPC profiles. People the story makes up as it goes (a fan met in person, someone at a bar,
// a neighbor) get a profile once, written by the background model from what the story has already
// said about them: age, pronouns, where they are from, job, looks, background, personality, voice,
// anatomy, stances and an In bed profile, the same as campaign characters have. Saved as the
// player's ops, so it survives swipes and replays. Age, name, origin and job are locked: only the
// player changes them. The prompt carries a one-line identity while they are in the scene (and a
// shorter one when they are elsewhere); voice, stances and the In bed profile show where they
// already do (voices with the people present, the In bed profile only during sex).
// Campaign characters are never touched. Pure: state in, prompt and ops out.

import { charId, fail } from './model.js';
import { cleanPerson, fanHistory } from './fanperson.js';
import { STANCES } from './stances.js';
import { LOVE_KINDS, loveConfig, loveKind, loveOf } from './love.js';

const str = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const escRe = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The pack's settings, or null when no switched-on pack asks for profiles. */
export const npcConfig = s => (s.npcConf?.on ? s.npcConf : null);

/** A made-up person's locked identity, or null. */
export const npcOf = (s, id) => s.npcs?.[id] ?? null;

/**
 * People who still need a profile: not the player, not in the campaign (the people there when the
 * pack was switched on), not profiled yet, and not a fan who has not been met yet.
 */
export function npcCandidates(s) {
    const c = npcConfig(s);
    if (!c) return [];
    const skip = new Set(c.skip ?? []);
    return Object.values(s.characters ?? {})
        .filter(x => !x.player && !skip.has(x.id) && !s.npcs?.[x.id] && !(x.fan && !x.location) && !((c.tried?.[x.id] ?? 0) >= 2))
        .map(x => x.id);
}

/** "45, woman (she/her), from Leeds; works as …; lives in …" */
export function identityLine(p, now = null) {
    if (!p) return '';
    // v0.99.91: age and hometown hold; a job and "how they came in" are as of when the profile was written.
    // Written the week a guest first visited, "works as hospital administrator" was still shown, present
    // tense, months after she quit and moved in.
    const old = now && p.at && (Date.parse(now) - Date.parse(p.at)) / 86400000 > 30;
    if (old) {
        const asOf = String(p.at).slice(0, 10);
        return identityLine({ ...p, job: p.job ? `${p.job} (that was the job as of ${asOf}; the story may have changed it)` : '', ties: p.ties ? `how they first came in: ${p.ties}` : '', at: null });
    }
    const head = [p.age && String(p.age), p.gender && `${p.gender}${p.pronouns ? ` (${p.pronouns})` : ''}`, p.from && `from ${p.from}`].filter(Boolean).join(', ');
    // Home only when it says more than where they are from; a job reads as a phrase ("works as office manager").
    const home = p.home && !(p.from && p.home.toLowerCase().startsWith(p.from.toLowerCase().split(',')[0])) ? `lives in ${p.home}` : '';
    const job = p.job && `works as ${/^[A-Z][a-z]/.test(p.job) ? p.job[0].toLowerCase() + p.job.slice(1) : p.job}`;
    return [head, job, home, p.ties].filter(Boolean).map(x => String(x).replace(/[.\s]+$/, '')).join('; ');
}

/** A shorter identity for someone who is not in the scene. */
export const shortIdentity = p => (p ? [p.age && String(p.age), p.pronouns, p.from && `from ${p.from}`].filter(Boolean).join(', ') : '');

/** Lines of the story that mention a name: the first few (how they came in) and the newest. */
export function nameMentions(texts, name, { first = 4, last = 10 } = {}) {
    const n = str(name, 80);
    if (n.length < 3) return [];
    const parts = [n, n.split(' ')[0]].filter((x, i, a) => x.length >= 3 && a.indexOf(x) === i);
    const re = new RegExp(`(?<![\\p{L}\\d])(?:${parts.map(escRe).join('|')})(?![\\p{L}\\d])`, 'giu');
    const hits = [];
    texts.forEach((t0, i) => {
        const t = String(t0 ?? '').replace(/\s+/g, ' ');
        let lastAt = -1000;
        for (const m of t.matchAll(re)) {
            if (m.index - lastAt < 300) continue;
            lastAt = m.index;
            hits.push({ i, text: t.slice(Math.max(0, m.index - 100), m.index + 260).trim() });
        }
    });
    const picked = hits.length <= first + last ? hits : [...hits.slice(0, first), ...hits.slice(-last)];
    return picked.map(h => h.text);
}

/** What the state already says about someone: their fields, facts about them, their fan history. */
function known(s, id) {
    const c = s.characters[id];
    const first = c.name.split(' ')[0].toLowerCase();
    const facts = Object.values(s.facts ?? {}).filter(f => !f.ended && f.text.toLowerCase().includes(first)).slice(-16).map(f => `- ${str(f.text, 300)}`);
    const out = [];
    if (c.description) out.push(`Description: ${c.description}`);
    if (c.appearance) out.push(`Looks: ${c.appearance}`);
    const anatomy = s.bodies?.[id]?.anatomy;
    if (anatomy?.length) out.push(`Anatomy (fixed): ${anatomy.join(', ')}`);
    if (facts.length) out.push(`Facts about them (these win over anything the story says otherwise):\n${facts.join('\n')}`);
    for (const o of Object.values(s.outlets ?? {})) {
        const user = Object.entries(o.fans?.people ?? {}).find(([, v]) => v === id)?.[0]
            ?? (o.fans && c.description && Object.keys(o.fans.users ?? {}).find(u => c.description.toLowerCase().includes(u.toLowerCase())));
        if (!user) continue;
        const h = fanHistory(s, o, user).slice(-20).map(x => `- ${x.who}${x.private ? ' (private message)' : ''}: ${str(x.text, 240)}`);
        if (h.length) out.push(`They began as the fan "${user}" on ${o.name}. What was written between them:\n${h.join('\n')}`);
    }
    return out;
}

/** The prompt that writes someone's profile. texts: the story's messages, oldest first. */
export function npcPrompt(s, id, { texts = [], acts = [], world = '' } = {}) {
    const c = s.characters[id] ?? fail(`Unknown character "${id}"`);
    const main = Object.values(s.characters).filter(x => x.id !== id && (x.player || (npcConfig(s)?.skip ?? []).includes(x.id))).map(x => x.name.split(' ')[0]);
    const systemPrompt = `You write the full profile of a person who has come into an adult roleplay story: ${c.name}. The story made them up as it went, so keep everything it has already established about them and invent only what is missing, so it fits. Rules:
- Anything the facts or the story lines establish is fixed: their age, where they are from, their job, looks, how they talk, their history with ${main.join(' and ') || 'the main characters'}. Facts win over story lines. If the story contradicts itself (two ages, two jobs), use the facts, else the most likely, and list each clash under "conflicts".
- An adult: age 21 or older.
- A real, specific person with a life of their own beyond the story: a job, a home, a past.
- Their voice matches how they talk in the story.
- Stances and the sex profile are their own: real likes, things they would try and real hard limits, consistent with anything they have already done or said in the story.
- Use plain, explicit words for bodies and sex.
- Answer in exactly this line format, one field per line, nothing else (no JSON, no markdown). Lines marked (repeat) may appear several times:
AGE: 30
GENDER: woman | man | nonbinary
PRONOUNS: she/her
FROM: where they grew up
HOME: where they live now
JOB: their job
TIES: how they know ${main.join(' and ') || 'the main characters'}, one short sentence
ANATOMY: vulva, breasts (or: penis)
LOOKS: height, build, hair, face, skin, notable features; 1-2 sentences
STYLE: how they dress
ABOUT: who they are and their life now; 1-2 sentences
PERSONALITY: 4-8 words, comma separated
MANNER: how they talk and act, 2-3 sentences
PHRASE: a short thing they say (repeat, 2-4)
NEVER: something they would never say or do in talk (repeat, 2-4)
EXAMPLE: a line in their voice (repeat, 2)
STANCE: what | ${STANCES.join(' or ')} | catalog id or - | short note or - (repeat, 8-14)
BED SPEED: quick | average | slow
BED COMES FROM: catalog ids, comma separated
BED FAST: catalog ids
BED SLOW: catalog ids
BED MULTIPLE: yes | no
BED RECOVERY: minutes
BED MOVE: warm: … (repeat, one each for warm, worked, close, edge)
BED TELL: worked: … (repeat, 2-3)
BED LIKE: … (repeat, 2-5)
BED NO: … (repeat, 2-5)
BED TALK: how they talk during sex${loveConfig(s) && !loveOf(s, id) ? `
LOVE RECEIVES: the love languages they feel most loved through, most first, comma separated (2-3 of: ${Object.values(LOVE_KINDS).join(', ')})
LOVE GIVES: the ones they show love through, most first (2-3; may differ from how they receive)` : ''}
CONFLICT: a place the story contradicts itself about them (repeat; leave out if none)
END
- stances: 8 to 14 entries, most of them sex acts from the catalog (act = its id), plus being filmed or photographed and kissing. At least one hard limit. Mix the levels.`;
    const lines = nameMentions(texts, c.name);
    const prompt = [
        world ? `Setting: ${world}` : '',
        `The person: ${c.name}`,
        ...known(s, id),
        lines.length ? `How the story talks about ${c.name.split(' ')[0]} (first appearances, then the newest):\n${lines.map(x => `- …${x}…`).join('\n')}` : 'The story has said little about them yet.',
        acts.length ? `Catalog (use these ids for act, comesFrom, fast and slow): ${acts.map(a => `${a.id} (${a.label})`).join(', ')}` : '',
    ].filter(Boolean).join('\n\n');
    return { systemPrompt, prompt };
}

/** Stance words a model may use instead of the engine's own. */
const STANCE_ALIAS = { never: 'hard limit', no: 'hard limit', limit: 'hard limit', 'hard no': 'hard limit', hates: 'strongly dislikes', likes: 'enjoys', 'likes it': 'enjoys', curious: 'neutral', maybe: 'neutral', adores: 'loves' };
const LIST_KEYS = { PHRASE: 'phrases', NEVER: 'never', EXAMPLE: 'examples', 'BED MOVE': 'moves', 'BED TELL': 'tells', 'BED LIKE': 'likes', 'BED NO': 'noes', CONFLICT: 'conflicts' };
// A value where the model got stuck repeating itself is dropped.
const stuck = v => /(?<![a-z])([a-z]{2,})(?:[\s_,-]+\1(?![a-z])){3,}/i.test(v);

/** The fields of the line format: { v, fields } (fields: how many known lines had a value). */
function readLines(text) {
    const v = { bed: { comesFrom: [], fast: [], slow: [], moves: [], tells: [], likes: [], noes: [] }, phrases: [], never: [], examples: [], stances: [], conflicts: [] };
    let fields = 0;
    for (const line of text.split(/\r?\n/)) {
        const m = line.replace(/\*\*/g, '').match(/^\s*[-*]?\s*([A-Z][A-Z ]{1,20}?)\s*:\s*(.+?)\s*$/);
        if (!m) continue;
        const key = m[1].trim(), val = m[2].replace(/^["']|["']$/g, '').trim();
        if (!val || stuck(val)) continue;
        fields++;
        const ids = () => val.split(/[,;]/).map(x => x.trim().toLowerCase()).filter(x => x && x !== '-' && x !== 'none');
        if (LIST_KEYS[key]) { const k = LIST_KEYS[key]; (['moves', 'tells', 'likes', 'noes'].includes(k) ? v.bed[k] : v[k]).push(val); continue; }
        switch (key) {
            case 'AGE': v.age = parseInt(val, 10); break;
            case 'GENDER': v.gender = val.toLowerCase(); break;
            case 'PRONOUNS': v.pronouns = val; break;
            case 'FROM': v.from = val; break;
            case 'HOME': v.home = val; break;
            case 'JOB': v.job = val; break;
            case 'TIES': v.ties = val; break;
            case 'ANATOMY': v.anatomy = ids(); break;
            case 'LOOKS': v.looks = val; break;
            case 'STYLE': v.style = val; break;
            case 'ABOUT': v.about = val; break;
            case 'PERSONALITY': v.personality = val; break;
            case 'MANNER': v.manner = val; break;
            case 'STANCE': {
                const [what, stance, act, note] = val.split('|').map(x => x.trim());
                const st = String(stance ?? '').toLowerCase();
                v.stances.push({ what, stance: STANCES.includes(st) ? st : STANCE_ALIAS[st] ?? st, act: act && act !== '-' ? act.toLowerCase() : null, note: note && note !== '-' ? note : '' });
                break;
            }
            case 'BED SPEED': v.bed.speed = val.toLowerCase(); break;
            case 'BED COMES FROM': v.bed.comesFrom = ids(); break;
            case 'BED FAST': v.bed.fast = ids(); break;
            case 'BED SLOW': v.bed.slow = ids(); break;
            case 'BED MULTIPLE': v.bed.multiple = /^y/i.test(val); break;
            case 'BED RECOVERY': v.bed.recovery = parseInt(val, 10) || 0; break;
            case 'BED TALK': v.bed.talk = val; break;
            case 'LOVE RECEIVES': v.loveReceives = val.split(/[,;>]+/).map(loveKind).filter(Boolean); break;
            case 'LOVE GIVES': v.loveGives = val.split(/[,;>]+/).map(loveKind).filter(Boolean); break;
            default: fields--;
        }
    }
    return { v, fields };
}

/** The model's profile (the line format, or JSON), cleaned, or null. */
export function parseNpc(raw, { acts = [], name = '' } = {}) {
    const text = String(raw ?? '');
    const { v, fields } = readLines(text);
    if (fields >= 6 && v.age) return cleanNpc(v, { acts, name });
    // A model that answered in JSON after all.
    const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    let j;
    try { j = JSON.parse(t.slice(a, b + 1)); } catch {
        try { j = JSON.parse(t.slice(a, b + 1).replace(/,\s*([}\]])/g, '$1').replace(/[“”]/g, '"')); } catch { return null; }
    }
    return cleanNpc(j, { acts, name });
}

/** An In bed profile with enough in it to use (a model that ran out of steam leaves it blank). */
export const bedFilled = b => !!b && (b.moves.length + b.tells.length + b.likes.length + b.noes.length) >= 3;

/**
 * A second, short call for the In bed profile alone, when the first answer left it blank: from the
 * profile just written and what the story says about them in bed.
 */
export function npcBedPrompt(s, id, p, { texts = [], acts = [] } = {}) {
    const c = s.characters[id];
    const systemPrompt = `You write the In bed profile of ${c.name}, a person in an adult roleplay story. It must fit who they are and anything they have already done or said in bed in the story. Use plain, explicit words for bodies and sex. Answer in exactly this line format, one field per line, nothing else. Lines marked (repeat) may appear several times:
BED SPEED: quick | average | slow
BED COMES FROM: catalog ids, comma separated
BED FAST: catalog ids that work fast on them
BED SLOW: catalog ids that work slowly
BED MULTIPLE: yes | no
BED RECOVERY: minutes
BED MOVE: warm: … (repeat: one each starting warm:, worked:, close:, edge: — what they want done to them or do at that stage)
BED TELL: worked: … (repeat, 2-3: how you can tell, starting with the stage)
BED LIKE: … (repeat, 2-5)
BED NO: … (repeat, 2-5: their real limits in bed)
BED TALK: how they talk during sex
END`;
    const lines = nameMentions(texts, c.name, { first: 0, last: 8 });
    const prompt = [
        `${c.name}: ${[p.age, p.gender, p.personality].filter(Boolean).join(', ')}.`,
        p.manner ? `How they talk: ${p.manner}` : '',
        p.stances?.length ? `What they will and won't do: ${p.stances.map(x => `${x.what}: ${x.stance}${x.note ? ` (${x.note})` : ''}`).join('; ')}` : '',
        lines.length ? `The newest story lines about them:\n${lines.map(x => `- …${x}…`).join('\n')}` : '',
        acts.length ? `Catalog ids: ${acts.map(a => a.id).join(', ')}` : '',
    ].filter(Boolean).join('\n\n');
    return { systemPrompt, prompt };
}

/** The second call's In bed profile, cleaned, or null when it is still too thin. */
export function parseNpcBed(raw, { acts = [] } = {}) {
    const { v } = readLines(String(raw ?? ''));
    const bed = cleanPerson({ name: 'Someone Here', bed: v.bed }, { acts })?.bed;
    return bedFilled(bed) ? bed : null;
}

/** Clamp a profile (from the model or edited by the player) to what the engine accepts. */
export function cleanNpc(v, { acts = [], name = '' } = {}) {
    if (!v || typeof v !== 'object') return null;
    const p = cleanPerson({ ...v, name: 'Someone Here' }, { acts });
    if (!p) return null;
    return {
        ...p, name, bed: bedFilled(p.bed) ? p.bed : null,
        from: str(v.from, 80), home: str(v.home, 80), ties: str(v.ties, 200),
        conflicts: (Array.isArray(v.conflicts) ? v.conflicts : []).map(x => str(x, 200)).filter(Boolean).slice(0, 6),
        love: { receives: [...new Set([].concat(v.loveReceives ?? []).map(loveKind).filter(Boolean))].slice(0, 5), gives: [...new Set([].concat(v.loveGives ?? []).map(loveKind).filter(Boolean))].slice(0, 5) },
    };
}

/**
 * The ops that save a profile, as the player's. What the story already holds stays: anatomy, a voice
 * sheet, stances or an In bed profile someone already has are not replaced.
 */
export function npcOps(s, id, p) {
    const c = s.characters[id];
    const who = c.name;
    const ops = [
        { op: 'npc.profile', who, age: p.age, gender: p.gender, pronouns: p.pronouns, from: p.from, home: p.home, job: p.job, ties: p.ties, ...(p.conflicts?.length ? { conflicts: p.conflicts } : {}) },
        { op: 'char.set', char: who, description: [p.about, p.personality && `Personality: ${p.personality}.`].filter(Boolean).join(' '), appearance: [p.looks, p.style && `Dresses: ${p.style}`].filter(Boolean).join(' ') },
    ];
    if (p.anatomy && !s.bodies?.[id]?.anatomy?.length) ops.push({ op: 'anatomy.set', who, has: p.anatomy });
    if (p.personality) ops.push({ op: 'trait.set', who, group: 'Personality', name: 'in a word', value: p.personality });
    if (!s.voices?.[id]) {
        const voice = { op: 'voice.set', who, dialect: 'their own everyday speech' };
        if (p.manner) voice.manner = p.manner;
        if (p.phrases.length) voice.phrases = p.phrases;
        if (p.never.length) voice.never = p.never;
        if (p.examples.length) voice.examples = p.examples;
        ops.push(voice);
    }
    if (!Object.keys(s.stances?.[id] ?? {}).length) for (const x of p.stances) ops.push({ op: 'stance.set', who, what: x.what, stance: x.stance, ...(x.act ? { act: x.act } : {}), ...(x.note ? { note: x.note } : {}) });
    // v0.99.32: their love languages, when the Love languages pack is on and they have none yet.
    if (loveConfig(s) && !loveOf(s, id) && (p.love?.receives?.length || p.love?.gives?.length)) {
        ops.push({ op: 'love.set', who, ...(p.love.receives.length ? { receives: p.love.receives } : {}), ...(p.love.gives.length ? { gives: p.love.gives } : {}) });
    }
    if (p.bed && !s.bed?.profiles?.[id]) {
        const bed = { op: 'bed.profile', who, speed: p.bed.speed, multiple: p.bed.multiple, recovery: p.bed.recovery };
        for (const k of ['comesFrom', 'fast', 'slow', 'moves', 'tells', 'likes', 'noes']) if (p.bed[k].length) bed[k] = p.bed[k];
        if (p.bed.talk) bed.talk = p.bed.talk;
        ops.push(bed);
    }
    return ops;
}

const FIELDS = { gender: 20, pronouns: 20, from: 80, home: 80, job: 80, ties: 200 };

export const NPC_OPS = {
    /** { on?, auto? } — from the NPC pack. Whoever is in the story when it is switched on is the campaign's. */
    'npc.config'(s, op) {
        const c = (s.npcConf ??= {});
        if (op.on != null) c.on = !!op.on;
        if (op.auto != null) c.auto = !!op.auto;
        if (op.on) c.skip = [...new Set([...(c.skip ?? []), ...Object.keys(s.characters ?? {})])];
    },
    /** { who, age?, gender?, pronouns?, from?, home?, job?, ties?, conflicts?, clear? } — by the player (or the NPC writer for them). */
    'npc.profile'(s, op, ctx) {
        if (ctx?.src === 'model') fail('An NPC profile is set by hand or by the NPC writer');
        const id = charId(s, op.who);
        s.npcs ??= {};
        if (op.clear) { delete s.npcs[id]; return; }
        const p = { ...(s.npcs[id] ?? {}) };
        if (op.age != null) {
            const a = Math.round(Number(op.age));
            if (!(a >= 18 && a <= 110)) fail('age must be 18–110');
            p.age = a;
        }
        for (const [k, max] of Object.entries(FIELDS)) if (op[k] != null) p[k] = str(op[k], max);
        if (op.conflicts != null) p.conflicts = [].concat(op.conflicts).map(x => str(x, 200)).filter(Boolean).slice(0, 6);
        p.at = s.clock.now;
        s.npcs[id] = p;
    },
    /** { who } — the NPC writer gave up on someone after a bad answer (counts tries). */
    'npc.tried'(s, op, ctx) {
        if (ctx?.src === 'model') fail('Not a tracker op');
        const id = charId(s, op.who);
        const c = (s.npcConf ??= {});
        (c.tried ??= {})[id] = (c.tried[id] ?? 0) + 1;
    },
};

