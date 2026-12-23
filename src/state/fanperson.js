// v0.89: "Meet this fan". A fan is a handle on the fan desk; before a meetup the model drafts the
// person behind it from everything the fan wrote and everything the channel wrote back: name,
// age (21 or older), looks, anatomy, personality, voice, stances and an In bed profile. The player
// reviews the draft, and saving records it as hand ops (src user), so it survives swipes and replays.
// Pure: state in, prompt and ops out.

import { channelCreators } from './fantext.js';
import { STANCES } from './stances.js';

const str = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const strs = (v, n, max) => (Array.isArray(v) ? v : v == null ? [] : [v]).map(x => str(x, max)).filter(Boolean).slice(0, n);

/** Everything between the channel and one fan, oldest first: [{ at, who, text }]. */
export function fanHistory(s, o, user) {
    const u = String(user ?? '').toLowerCase();
    const out = [];
    for (const x of [...(o.comments ?? []), ...(o.inbox ?? [])]) {
        if (String(x.user ?? '').toLowerCase() !== u || x.blocked) continue;
        if (x.outbound) { out.push({ at: x.at, who: String(x.by ?? 'The channel').split(' ')[0], private: true, text: x.text }); continue; }
        const title = x.project ? s.projects?.[x.project]?.release?.title : null;
        out.push({ at: x.at, who: x.user, kind: x.req ? `request (${x.req.kind})` : x.kind, on: title, private: !(o.comments ?? []).includes(x), text: x.text });
        if (x.reply) out.push({ at: x.replyAt ?? x.at, who: String(x.replyBy ?? 'The channel').split(' ')[0], private: !(o.comments ?? []).includes(x), text: x.reply });
    }
    return out.sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

const escRe = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * v0.98.3: lines of the story that mention a fan (newest last), so the draft keeps what the story
 * already says about them, above all whether the characters call them "she" or "he".
 */
export function storyMentions(texts, user, max = 8) {
    const u = String(user ?? '').toLowerCase();
    if (u.length < 3) return [];
    // "atlas" for atlas_m65, but never the start of another handle (atlas_m).
    const short = u.split(/[_.\d]/)[0];
    const alts = [escRe(u), ...(short.length >= 4 && short !== u ? [`${escRe(short)}(?![a-z0-9_.])`] : [])];
    const re = new RegExp(`(?<![a-z0-9_])(?:${alts.join('|')})(?![a-z0-9])`, 'gi');
    const out = [];
    for (let i = texts.length - 1; i >= 0 && out.length < max; i--) {
        const t = String(texts[i] ?? '').replace(/\s+/g, ' ');
        let last = -1000;
        for (const m of t.matchAll(re)) {
            if (m.index - last < 300) continue;
            last = m.index;
            out.push(t.slice(Math.max(0, m.index - 80), m.index + 260).trim());
            if (out.length >= max) break;
        }
    }
    return out.reverse();
}

export const GENDERS = { woman: 'a woman (she/her)', man: 'a man (he/him)', nonbinary: 'nonbinary (they/them)' };

/** The character a fan became, if any. */
export function fanPerson(s, o, user) {
    const id = o?.fans?.people?.[String(user ?? '').toLowerCase()];
    return id && s.characters?.[id] ? s.characters[id] : null;
}

/** The prompt that drafts the person behind a fan. acts: [{ id, label }] from the switched-on packs. */
export function personPrompt(s, o, user, { acts = [], world = '', mentions = [], gender = null } = {}) {
    const creators = channelCreators(s, o).map(id => s.characters[id]?.name.split(' ')[0]).filter(Boolean);
    const lines = fanHistory(s, o, user).map(h => `- ${h.who}${h.private ? ' (private message)' : ''}${h.kind ? ` [${h.kind}${h.on ? ` on "${h.on}"` : ''}]` : ''}: ${h.text}`);
    const creepy = (o.comments ?? []).some(c => String(c.user).toLowerCase() === String(user).toLowerCase() && c.kind === 'creepy');
    const systemPrompt = `You create a believable adult person for an adult roleplay story: a fan of ${creators.join(' and ')}'s channel on ${o.name}, about to meet them in person. Build the person from what the fan wrote: their tone, spelling, interests, what they asked for and anything they said about themselves. Invent the rest so it fits. Rules:
- An adult: age 21 or older.
- A real, specific person: a full name (their handle is not their name), a job, a life, looks in plain detail.
- Their voice matches how they write to the channel, as a person talks out loud.
- Stances and the sex profile are their own: real likes, things they would try and real hard limits. ${creepy ? 'They have written creepy or pushy things: show that in their personality and manner (pushy, wants more than is offered), but their limits are real and they take no for an answer.' : 'They are a fan, not a performer: some nerves about meeting the people they watch are natural.'}
- Use plain, explicit words for bodies and sex.
- Answer with JSON only, in exactly this shape:
{"name": "First Last", "age": 30, "gender": "woman | man | nonbinary", "pronouns": "she/her", "anatomy": ["vulva", "breasts"] or ["penis"], "looks": "height, build, hair, face, skin, notable features; 1-2 sentences", "style": "how they dress", "job": "...", "about": "who they are and their life now; 1-2 sentences, nothing about the channel", "personality": "4-8 words, comma separated", "manner": "how they talk and act, 2-3 sentences", "phrases": ["2-4 short things they say"], "never": ["2-4 things they would never say or do in talk"], "examples": ["2 example lines in their voice"], "stances": [{"what": "label", "act": "catalog id or null", "stance": "${STANCES.join(' | ')}", "note": "optional, short"}], "bed": {"speed": "quick | average | slow", "comesFrom": ["catalog ids"], "fast": ["catalog ids"], "slow": ["catalog ids"], "multiple": false, "recovery": 20, "moves": ["warm: …", "worked: …", "close: …", "edge: …"], "tells": ["worked: …", "close: …"], "likes": ["…"], "noes": ["…"], "talk": "how they talk during sex"}}
- stances: 8 to 14 entries, most of them sex acts from the catalog (act = its id), plus being filmed or photographed, kissing, and meeting people from the internet. At least one hard limit. Mix the levels.`;
    const prompt = [
        `Channel: ${o.handle ?? o.name}, run by ${creators.join(' and ')}.`,
        world ? `Setting: ${world}` : '',
        `The fan's handle: ${user}`,
        lines.length ? `Everything between them so far:\n${lines.join('\n')}` : 'Nothing written yet beyond the handle.',
        mentions.length ? `How the story already talks about ${user} (keep what these lines establish, above all whether the characters call them "she" or "he"):\n${mentions.map(x => `- …${x}…`).join('\n')}` : '',
        GENDERS[gender] ? `This person is ${GENDERS[gender]}. Make them exactly that.` : '',
        acts.length ? `Catalog (use these ids for act, comesFrom, fast and slow): ${acts.map(a => `${a.id} (${a.label})`).join(', ')}` : '',
    ].filter(Boolean).join('\n\n');
    return { systemPrompt, prompt };
}

/** The model's draft as a clean person, or null. taken: names already used. */
export function parsePerson(raw, { acts = [], taken = [] } = {}) {
    const t = String(raw ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    let v;
    try { v = JSON.parse(t.slice(a, b + 1)); } catch {
        try { v = JSON.parse(t.slice(a, b + 1).replace(/,\s*([}\]])/g, '$1').replace(/[“”]/g, '"')); } catch { return null; }
    }
    return cleanPerson(v, { acts, taken });
}

/** Clamp a person (from the model or edited by the player) to what the engine accepts. */
export function cleanPerson(v, { acts = [], taken = [] } = {}) {
    if (!v || typeof v !== 'object') return null;
    const ids = new Set(acts.map(x => x.id));
    const act = x => (x && ids.has(String(x)) ? String(x) : null);
    let name = str(v.name, 60);
    if (!/\S+\s+\S+/.test(name)) return null;
    const used = new Set(taken.map(n => n.toLowerCase()));
    if (used.has(name.toLowerCase())) name = `${name} ${String.fromCharCode(65 + (name.length % 26))}.`;
    const anatomy = strs(v.anatomy, 3, 10).map(x => x.toLowerCase()).filter(x => ['penis', 'vulva', 'breasts'].includes(x));
    const stances = (Array.isArray(v.stances) ? v.stances : []).map(x => ({
        what: str(x?.what, 80), act: act(x?.act), stance: STANCES.includes(String(x?.stance ?? '').toLowerCase()) ? String(x.stance).toLowerCase() : null, note: str(x?.note, 200),
    })).filter(x => x.what && x.stance).slice(0, 16);
    const bed = v.bed && typeof v.bed === 'object' ? {
        speed: ['quick', 'average', 'slow'].includes(String(v.bed.speed).toLowerCase()) ? String(v.bed.speed).toLowerCase() : 'average',
        comesFrom: strs(v.bed.comesFrom, 12, 60).filter(x => ids.has(x)),
        fast: strs(v.bed.fast, 12, 60).filter(x => ids.has(x)),
        slow: strs(v.bed.slow, 12, 60).filter(x => ids.has(x)),
        multiple: !!v.bed.multiple,
        recovery: Math.max(0, Math.min(240, Math.round(Number(v.bed.recovery) || 0))),
        moves: strs(v.bed.moves, 8, 200), tells: strs(v.bed.tells, 6, 200),
        likes: strs(v.bed.likes, 8, 200), noes: strs(v.bed.noes, 8, 200), talk: str(v.bed.talk, 300),
    } : null;
    return {
        name, age: Math.max(21, Math.min(90, Math.round(Number(v.age) || 30))),
        gender: str(v.gender, 20) || 'woman', pronouns: str(v.pronouns, 20),
        anatomy: anatomy.length ? anatomy : null,
        looks: str(v.looks, 400), style: str(v.style, 200), job: str(v.job, 80), about: str(v.about, 400),
        personality: str(v.personality, 200), manner: str(v.manner, 800),
        phrases: strs(v.phrases, 6, 80), never: strs(v.never, 6, 80), examples: strs(v.examples, 3, 200),
        stances, bed,
    };
}

/** The ops that bring the person into the story (applied in order, as the player's). */
export function personOps(o, user, p) {
    const who = p.name;
    const ops = [
        { op: 'char.add', name: who, description: [`${p.age}, ${p.gender}${p.pronouns ? ` (${p.pronouns})` : ''}.`, p.job && `Works as ${p.job}.`, p.about].filter(Boolean).join(' '), appearance: [p.looks, p.style && `Dresses: ${p.style}`].filter(Boolean).join(' ') },
        { op: 'fan.person', outlet: o.id, user, who },
    ];
    if (p.anatomy) ops.push({ op: 'anatomy.set', who, has: p.anatomy });
    if (p.personality) ops.push({ op: 'trait.set', who, group: 'Personality', name: 'in a word', value: p.personality });
    const voice = { op: 'voice.set', who, dialect: 'ordinary American English' };
    if (p.manner) voice.manner = p.manner;
    if (p.phrases.length) voice.phrases = p.phrases;
    if (p.never.length) voice.never = p.never;
    if (p.examples.length) voice.examples = p.examples;
    ops.push(voice);
    for (const x of p.stances) ops.push({ op: 'stance.set', who, what: x.what, stance: x.stance, ...(x.act ? { act: x.act } : {}), ...(x.note ? { note: x.note } : {}) });
    if (p.bed) {
        const bed = { op: 'bed.profile', who, speed: p.bed.speed, multiple: p.bed.multiple, recovery: p.bed.recovery };
        for (const k of ['comesFrom', 'fast', 'slow', 'moves', 'tells', 'likes', 'noes']) if (p.bed[k].length) bed[k] = p.bed[k];
        if (p.bed.talk) bed.talk = p.bed.talk;
        ops.push(bed);
    }
    return ops;
}

/** A short readable summary of a draft, for the review screen. */
export function personSummary(p) {
    const lines = [
        `${p.name}, ${p.age}, ${p.gender}${p.pronouns ? ` (${p.pronouns})` : ''}${p.job ? `, ${p.job}` : ''}`,
        p.about, p.looks && `Looks: ${p.looks}`, p.style && `Style: ${p.style}`,
        p.personality && `Personality: ${p.personality}`, p.manner && `Manner: ${p.manner}`,
        p.examples.length && `Sounds like: ${p.examples.map(x => `"${x}"`).join(' ')}`,
        p.stances.length && `Stances: ${p.stances.map(x => `${x.what}: ${x.stance}`).join('; ')}`,
        p.bed && `In bed: ${p.bed.speed}${p.bed.multiple ? ', can come more than once' : ''}${p.bed.likes.length ? `; likes ${p.bed.likes.join(', ')}` : ''}${p.bed.noes.length ? `; no to ${p.bed.noes.join(', ')}` : ''}`,
    ];
    return lines.filter(Boolean);
}
