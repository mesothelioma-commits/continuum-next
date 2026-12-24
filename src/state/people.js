// Complete people (v0.99.39): everyone the story uses has a gender, pronouns, an age, anatomy, looks and
// (in the scene) known clothes. Each is read from wherever the chat already keeps it (the campaign's cast,
// an NPC profile, body measurements and facts); what is truly missing is filled from what the story says,
// else by the background model, and locked: tracking never changes it, only the player does.

import { charId, fail, herePlace } from './model.js';
import { exposure } from './physical.js';
import { anatomyOf } from './acts.js';
import { npcConfig, npcOf } from './npc.js';
import { loveConfig, loveOf } from './love.js';
import { diffMinutes } from '../clock.js';

export const peopleConfig = s => (s.peopleConf?.on ? s.peopleConf : null);
export const TRY_HOURS = 6;
const GENDERS = ['woman', 'man', 'nonbinary'];
const PARTS = ['penis', 'vulva', 'breasts'];
const PRONOUN_OF = { woman: 'she/her', man: 'he/him', nonbinary: 'they/them' };
const str = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** "he", "she/her", "they" → a full pronoun set and the gender it most likely goes with. */
function readPronouns(p) {
    const t = String(p ?? '').toLowerCase();
    if (/^she\b/.test(t)) return { pronouns: 'she/her', gender: 'woman' };
    if (/^he\b/.test(t)) return { pronouns: 'he/him', gender: 'man' };
    if (/^they\b/.test(t)) return { pronouns: 'they/them', gender: null };
    return t ? { pronouns: str(p, 30), gender: null } : {};
}

/** The cast slot a campaign character fills ({lead}, {friend}), or null. */
const castSlot = (s, id) => s.cast?.roles?.find(r => r.char === id)?.id ?? null;

/**
 * Someone's identity as the chat knows it: { age, gender, pronouns, looks, from: { field: source } }.
 * Sources, strongest first: set by hand or filled (people), the NPC profile, the campaign's cast.
 */
export function identityOf(s, id) {
    const c = s.characters?.[id];
    if (!c) return null;
    const out = { age: null, gender: null, pronouns: null, looks: null, from: {} };
    const take = (k, v, src) => { if (out[k] == null && v != null && v !== '') { out[k] = v; out.from[k] = src; } };
    const own = s.people?.[id] ?? {};
    for (const k of ['age', 'gender', 'pronouns', 'looks']) take(k, own[k], own.by?.[k] ?? 'you');
    const npc = npcOf(s, id);
    if (npc) { take('age', npc.age, 'profile'); take('gender', npc.gender, 'profile'); take('pronouns', npc.pronouns, 'profile'); take('looks', npc.looks, 'profile'); }
    const slot = castSlot(s, id);
    if (slot) {
        const v = s.cast.values ?? {};
        take('age', v[`${slot}.age`], 'campaign');
        const p = readPronouns(v[`${slot}.pronouns`]);
        take('pronouns', p.pronouns, 'campaign');
        take('gender', v[`${slot}.gender`] ?? p.gender, 'campaign');
        take('looks', v[`${slot}.look`], 'campaign');
    }
    take('looks', c.appearance, 'story');
    return out;
}

/** What is missing for someone, as field names: gender, pronouns, age, anatomy, looks, clothes, in bed profile, love languages. */
export function peopleGaps(s, id) {
    const c = s.characters?.[id];
    if (!c) return [];
    const who = identityOf(s, id);
    const gaps = ['gender', 'pronouns', 'age', 'looks'].filter(k => who[k] == null);
    if (!anatomyOf(s, id)?.size) gaps.splice(2, 0, 'anatomy');
    if (c.location && c.location === herePlace(s) && exposure(s, id) === null) gaps.push('clothes');
    if (s.bed?.config?.on && !c.player && !s.bed?.profiles?.[id]) gaps.push('in bed profile');
    if (loveConfig(s) && !loveOf(s, id)) gaps.push('love languages');
    return gaps;
}
// What this pack fills (clothes, In bed and love languages have their own packs and writers).
export const FILLS = ['gender', 'pronouns', 'age', 'anatomy', 'looks'];

/** People in the scene with something this pack fills missing, not tried in the last TRY_HOURS. NPC-pack people wait for their profile. */
export function peopleCandidates(s) {
    if (!peopleConfig(s)) return [];
    const here = herePlace(s);
    if (!here) return [];
    return Object.values(s.characters ?? {}).filter(c => c.location === here
        && !(npcConfig(s) && !c.player && !npcConfig(s).skip?.includes(c.id) && !npcOf(s, c.id) && (s.npcConf.tried?.[c.id] ?? 0) < 2)
        && peopleGaps(s, c.id).some(g => FILLS.includes(g))
        && !(s.peopleConf.tried?.[c.id] && diffMinutes(s.peopleConf.tried[c.id], s.clock.now) < TRY_HOURS * 60)).map(c => c.id);
}

/** Text the chat keeps about someone: description, looks, notes and facts about them. */
function aboutText(s, id) {
    const c = s.characters[id];
    const first = c.name.split(' ')[0].toLowerCase();
    return [c.description, c.appearance, c.notes, ...Object.values(s.facts ?? {}).filter(f => !f.ended && (f.about === id || f.text.toLowerCase().startsWith(first))).map(f => f.text)].filter(Boolean).join('\n');
}

const NUM = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70 };
const ONES = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
function wordAge(w) {
    const m = String(w).toLowerCase().match(/^(twenty|thirty|forty|fifty|sixty|seventy)(?:[- ](one|two|three|four|five|six|seven|eight|nine))?$/);
    return m ? NUM[m[1]] + (m[2] ? ONES[m[2]] : 0) : null;
}

/**
 * What the chat's own text says about someone's missing fields, without a model: an age written out,
 * pronouns from how their description and facts refer to them, anatomy from their gender (marked assumed).
 * Returns { age?, gender?, pronouns?, anatomy?, assumed: [...] }.
 */
export function inferPerson(s, id, gaps = peopleGaps(s, id)) {
    const out = { assumed: [] };
    const text = aboutText(s, id);
    const first = s.characters[id].name.split(' ')[0];
    if (gaps.includes('age')) {
        const AGE = String.raw`(\d{2}|(?:twenty|thirty|forty|fifty|sixty|seventy)(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?)`;
        const res = [new RegExp(String.raw`\b${AGE}[- ]years?[- ]old\b`, 'i'), new RegExp(String.raw`\b(?:aged?|turned|turning|being)\s+${AGE}\b`, 'i'), new RegExp(String.raw`\b${first}\s*(?:is|,)\s*${AGE}\b(?![- ]?(?:in|cm|lb|kg|%|minutes|hours|days))`, 'i')];
        for (const re of res) {
            const m = text.match(re);
            const n = m && (/^\d+$/.test(m[1]) ? Number(m[1]) : wordAge(m[1]));
            if (n >= 18 && n <= 99) { out.age = n; break; }
        }
    }
    if (gaps.includes('pronouns') || gaps.includes('gender')) {
        const count = re => (text.match(re) ?? []).length;
        const she = count(/\b(she|her|hers|herself)\b/gi), he = count(/\b(he|him|his|himself)\b/gi);
        const pick = she >= 2 && she >= 3 * he ? 'woman' : he >= 2 && he >= 3 * she ? 'man' : null;
        if (pick) {
            if (gaps.includes('pronouns')) out.pronouns = PRONOUN_OF[pick];
            if (gaps.includes('gender')) out.gender = pick;
        }
    }
    if (gaps.includes('anatomy')) {
        const g = out.gender ?? identityOf(s, id).gender;
        if (g === 'woman') { out.anatomy = ['vulva', 'breasts']; out.assumed.push('anatomy'); }
        if (g === 'man') { out.anatomy = ['penis']; out.assumed.push('anatomy'); }
    }
    return out;
}

/** Ops that save what was found: person.set for identity, anatomy.set for the body. */
export function personOps(s, id, found, by) {
    const who = s.characters[id].name;
    const ops = [];
    const fields = Object.fromEntries(['age', 'gender', 'pronouns', 'looks'].filter(k => found[k] != null && found[k] !== '').map(k => [k, found[k]]));
    if (Object.keys(fields).length) ops.push({ op: 'person.set', who, ...fields, by });
    if (found.anatomy?.length) ops.push({ op: 'anatomy.set', who, has: found.anatomy });
    if (found.assumed?.length) ops.push({ op: 'person.set', who, assumed: found.assumed });
    return ops;
}

/** The prompt that fills what is still missing for `ids`, from what the story has said. */
export function peoplePrompt(s, ids, { texts = [] } = {}) {
    const systemPrompt = `You fill in the missing basics of people in an adult roleplay story, from what the story says about them. Keep everything the story established; where it says nothing, pick what fits them best. Every person is an adult (21 or older). Answer one line per person, exactly:
Name | age | woman, man or nonbinary | pronouns (she/her, he/him, they/them) | anatomy (penis, vulva, breasts: comma separated) | looks (height, build, hair, face; one sentence)
Write - in a field that is already known (listed as known). Nothing else.`;
    const people = ids.map(id => {
        const c = s.characters[id];
        const who = identityOf(s, id);
        const known = ['age', 'gender', 'pronouns', 'looks'].filter(k => who[k] != null).map(k => `${k}: ${str(who[k], 300)}`);
        const ana = anatomyOf(s, id);
        if (ana?.size) known.push(`anatomy: ${[...ana].join(', ')}`);
        return [`${c.name}${c.player ? ' (the player\u2019s character)' : ''}`, known.length ? `  Known: ${known.join('; ')}` : '  Nothing known yet.', `  What the story keeps about them:\n  ${str(aboutText(s, id), 1500) || '(nothing)'}`].join('\n');
    });
    const lines = texts.filter(t => ids.some(id => String(t).includes(s.characters[id].name.split(' ')[0]))).slice(-8);
    const prompt = [people.join('\n\n'), lines.length && `Story lines about them:\n${lines.map(x => `- ${str(x, 700)}`).join('\n')}`].filter(Boolean).join('\n\n');
    return { systemPrompt, prompt };
}

/** The model's answer as { [id]: { age?, gender?, pronouns?, anatomy?, looks? } }, only for fields that were missing. */
export function parsePeople(s, ids, text) {
    const byName = new Map(ids.flatMap(id => [[s.characters[id].name.toLowerCase(), id], [s.characters[id].name.split(' ')[0].toLowerCase(), id]]));
    const out = {};
    for (const line of String(text ?? '').split(/\r?\n/)) {
        const p = line.replace(/\*\*/g, '').replace(/^\s*[-*]\s*/, '').split('|').map(x => x.trim());
        if (p.length < 5) continue;
        const id = byName.get(p[0].toLowerCase()) ?? byName.get(p[0].split(' ')[0].toLowerCase());
        if (!id || out[id]) continue;
        const gaps = peopleGaps(s, id);
        const f = {};
        const age = parseInt(p[1], 10);
        if (gaps.includes('age') && age >= 21 && age <= 99) f.age = age;
        const g = p[2].toLowerCase();
        if (gaps.includes('gender') && GENDERS.includes(g)) f.gender = g;
        if (gaps.includes('pronouns') && /^(she\/her|he\/him|they\/them|[a-z]+\/[a-z]+)$/i.test(p[3])) f.pronouns = p[3].toLowerCase();
        const parts = p[4].toLowerCase().split(/[,;]/).map(x => x.trim()).filter(x => PARTS.includes(x));
        if (gaps.includes('anatomy') && parts.length) f.anatomy = [...new Set(parts)];
        if (gaps.includes('looks') && p[5] && p[5] !== '-') f.looks = str(p[5], 400);
        if (Object.keys(f).length) out[id] = f;
    }
    return out;
}

export const PEOPLE_OPS = {
    /** { on?, auto? } — by the Complete people pack. */
    'person.config'(s, op, ctx) {
        if (ctx?.src === 'model') fail('Complete people is switched on by its pack');
        const c = (s.peopleConf ??= {});
        if (op.on != null) c.on = !!op.on;
        if (op.auto != null) c.auto = !!op.auto;
    },
    /**
     * { who, age?, gender?, pronouns?, looks?, by?: 'story' | 'model' | 'you', assumed?: [field], clear?: [field] }
     * — by the player, or filled for them. Never from tracking: these are locked against it.
     */
    'person.set'(s, op, ctx) {
        if (ctx?.src === 'model') fail('Someone\u2019s age, gender and pronouns are set by hand or by the people check, not by tracking');
        const id = charId(s, op.who);
        const by = ['story', 'model', 'you'].includes(op.by) ? op.by : 'you';
        const set = {};
        if (op.age != null && op.age !== '') {
            const n = Math.round(Number(op.age));
            if (!(n >= 18 && n <= 120)) fail('age must be 18 to 120');
            set.age = n;
        }
        if (op.gender != null && op.gender !== '') { if (!GENDERS.includes(op.gender)) fail(`gender must be ${GENDERS.join(', ')}`); set.gender = op.gender; }
        if (op.pronouns != null && op.pronouns !== '') set.pronouns = str(op.pronouns, 30) || fail('pronouns');
        if (op.looks != null && op.looks !== '') set.looks = str(op.looks, 400);
        const clear = [].concat(op.clear ?? []).filter(k => ['age', 'gender', 'pronouns', 'looks'].includes(k));
        const p = ((s.people ??= {})[id] ??= {});
        for (const k of clear) { delete p[k]; delete p.by?.[k]; }
        for (const [k, v] of Object.entries(set)) { p[k] = v; (p.by ??= {})[k] = by; }
        if (op.notAssumed) p.assumed = (p.assumed ?? []).filter(k => ![].concat(op.notAssumed).includes(k));
        if (op.assumed) p.assumed = [...new Set([...(p.assumed ?? []), ...[].concat(op.assumed).map(String)])];
        // Set by the player: no longer only assumed.
        if (by === 'you') p.assumed = (p.assumed ?? []).filter(k => !(k in set));
        (s.peopleConf ??= {}).tried = { ...(s.peopleConf.tried ?? {}), [id]: s.clock.now };
    },
    /** { who } — the people check found nothing usable: wait before asking again. */
    'person.tried'(s, op) {
        const id = charId(s, op.who);
        (s.peopleConf ??= {}).tried = { ...(s.peopleConf.tried ?? {}), [id]: s.clock.now };
    },
};

/** One line for the prompt: "woman (she/her), 31". Only for what was set by hand or filled (the campaign and NPC profiles have their own lines). */
export function personLine(s, id) {
    const p = s.people?.[id];
    if (!p) return '';
    return [p.age && String(p.age), p.gender && `${p.gender}${p.pronouns ? ` (${p.pronouns})` : ''}`, !p.gender && p.pronouns].filter(Boolean).join(', ');
}
