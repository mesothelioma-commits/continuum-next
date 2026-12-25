// Personalities pack (v0.99.65): a deeper personality for someone, built by the background model and
// kept in full (core, chosen contradictions, how they act by situation, the history that explains
// it, where they are heading). The prompt gets only the few lines the scene calls for. People in the
// campaign when the pack was switched on are its own characters: for them a build only fills what
// the story leaves open, and the player approves it before it is saved. Growth comes as suggestions
// the player accepts or dismisses. Pure: state in, prompt and ops out.

import { charId, fail } from './model.js';

const str = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export const personaConfig = s => (s.personaConf?.on ? s.personaConf : null);
export const personaOf = (s, id) => s.personas?.[id] ?? null;

/** The situations a personality says how someone acts in, in the order the builder fills them. */
export const SITUATIONS = {
    stressed: 'Stressed', hurt: 'Hurt', conflict: 'In a fight', jealous: 'Jealous', secure: 'Feeling secure',
    strangers: 'With strangers', drunk: 'Drunk or high', center: 'The center of attention', sad: 'Sad',
};
const CORE = { traits: 'Traits', values: 'What they value most', attachment: 'Attachment', belief: 'Core belief' };
const GROWTH = { toward: 'Heading toward', milestone: 'A milestone to watch for', risk: 'A risk to watch for' };
export const PERSONA_LABELS = { core: CORE, situations: SITUATIONS, growth: GROWTH };

/** A personality as given (by the builder or the player), cleaned and bounded; null when empty. */
export function cleanPersona(p) {
    if (!p || typeof p !== 'object') return null;
    const obj = (src, keys, max) => Object.fromEntries(Object.keys(keys).map(k => [k, str(src?.[k], max)]).filter(([, v]) => v));
    const list = (v, n, max) => [].concat(v ?? []).map(x => str(x, max)).filter(Boolean).slice(0, n);
    const out = {
        core: obj(p.core, CORE, 360),
        contradictions: list(p.contradictions, 4, 300),
        situations: obj(p.situations, SITUATIONS, 300),
        history: list(p.history, 5, 360),
        growth: obj(p.growth, GROWTH, 300),
    };
    // Which parts are new (filled in, not from the story): "core.belief", "contradictions.1", "situations.jealous".
    const paths = new Set([...Object.keys(out.core).map(k => `core.${k}`), ...out.contradictions.map((_, i) => `contradictions.${i}`),
        ...Object.keys(out.situations).map(k => `situations.${k}`), ...out.history.map((_, i) => `history.${i}`), ...Object.keys(out.growth).map(k => `growth.${k}`)]);
    const fresh = list(p.new, 40, 40).filter(x => paths.has(x));
    if (fresh.length) out.new = fresh;
    const has = Object.keys(out.core).length + out.contradictions.length + Object.keys(out.situations).length + out.history.length + Object.keys(out.growth).length;
    return has ? out : null;
}

/** Whether a personality holds together well enough to keep: a core, two contradictions, four situations. */
export function personaGaps(p) {
    const gaps = [];
    if (!p?.core?.belief && !p?.core?.attachment) gaps.push('a core (attachment or a core belief)');
    if ((p?.contradictions?.length ?? 0) < 2) gaps.push('at least two contradictions');
    if (Object.keys(p?.situations ?? {}).length < 4) gaps.push('how they act in at least four situations');
    return gaps;
}

// ---------- who gets one ----------
/** Recurring made-up people with no personality yet: in the player's scene on 3 or more story days. */
export function personaCandidates(s) {
    const c = personaConfig(s);
    if (!c) return [];
    const canon = new Set(c.canon ?? []);
    return Object.values(s.characters ?? {})
        .filter(x => !x.player && !canon.has(x.id) && !s.personas?.[x.id] && (c.seen?.[x.id]?.length ?? 0) >= 3 && (c.tried?.[x.id] ?? 0) < 2)
        .map(x => x.id);
}

/** After each step: the story days each person shared the player's scene (the last five). Deterministic. */
export function personaPass(s) {
    const c = personaConfig(s);
    if (!c) return;
    const me = Object.values(s.characters ?? {}).find(x => x.player);
    if (!me?.location || !s.clock?.now) return;
    const day = String(s.clock.now).slice(0, 10);
    for (const o of Object.values(s.characters)) {
        if (o.player || o.location !== me.location || s.personas?.[o.id]) continue;
        const days = ((c.seen ??= {})[o.id] ??= []);
        if (days.at(-1) !== day) { days.push(day); if (days.length > 5) days.shift(); }
    }
}

// ---------- the prompt ----------
// What in the recent story calls for which situation. The first matches win; "secure" when none does.
const CUES = [
    ['conflict', /\b(argu\w*|fight\w*|yell\w*|shout\w*|snap(?:s|ped)? at|furious|angry|mad at|how could you|storm(?:s|ed)? off)\b/i],
    ['hurt', /\b(hurt|sorry|apologi[sz]\w*|upset|crying|cries|cried|tears|ignored|left out|forgot(?:ten)?|rejected)\b/i],
    ['jealous', /\b(jealous\w*|envy|envious|flirt\w*|left out|third wheel)\b/i],
    ['stressed', /\b(stress\w*|deadline|panic\w*|overwhelm\w*|worried|anxious|behind on|bills?|rent|running late)\b/i],
    ['drunk', /\b(drunk|tipsy|wasted|buzzed|stoned|high|wine|shots?|mimosas?|beers?|cocktails?|bong|joint|edible)\b/i],
    ['center', /\b(birthday|surprise|toast|proud of (?:you|her|him)|compliment\w*|gift|for you|thank you so much|speech)\b/i],
    ['sad', /\b(sad|lonely|miss(?:es|ed|ing)? (?:her|him|home|them)|grief|grieving|homesick|low today)\b/i],
    ['strangers', /\b(stranger|waiter|waitress|budtender|cashier|bartender|host(?:ess)?|new people|meet(?:ing)? (?:them|her|him) for the first)\b/i],
];

/** The lines of someone's personality this scene calls for (2–4), or ''. `text`: the recent story. */
export function personaLine(s, id, text = '') {
    if (!personaConfig(s)) return '';
    const p = personaOf(s, id);
    if (!p) return '';
    const t = String(text ?? '').slice(-4000);
    const first = s.characters?.[id]?.name?.split(' ')[0] ?? '';
    const picked = [];
    for (const [k, re] of CUES) if (p.situations?.[k] && re.test(t) && !picked.includes(k)) picked.push(k);
    if (!picked.length && p.situations?.secure) picked.push('secure');
    const bits = [];
    const core = [p.core?.belief && `believes "${p.core.belief.replace(/^["“]|["”]$/g, '')}"`, p.core?.attachment && `attachment: ${p.core.attachment.split(/[:;(]/)[0].trim()}`].filter(Boolean).join('; ');
    if (core) bits.push(core);
    // A situation's first sentence: what they do and the tell; the rest stays in the stored profile.
    const brief = x => { const m = String(x).match(/^.{40,}?[.;](?=\s|$)/); return (m ? m[0] : String(x)).replace(/;$/, '.'); };
    for (const k of picked.slice(0, 2)) bits.push(`${SITUATIONS[k].toLowerCase()}: ${brief(p.situations[k])}`);
    // One contradiction, turning with the hour, so it surfaces without being repeated every reply.
    if (p.contradictions?.length) bits.push(`a contradiction: ${p.contradictions[Number(String(s.clock?.now ?? '').slice(11, 13)) % p.contradictions.length]}`);
    const lately = (p.changes ?? []).at(-1);
    if (lately) bits.push(`lately: ${lately.text}`);
    return bits.length ? `personality (${first}, as it applies now): ${bits.join(' | ')}` : '';
}

// ---------- the builder's prompt ----------
const FORMAT = `{"core":{"traits":"...","values":"...","attachment":"...","belief":"..."},"contradictions":["...","..."],"situations":{${Object.keys(SITUATIONS).map(k => `"${k}":"..."`).join(',')}},"history":["..."],"growth":{"toward":"...","milestone":"...","risk":"..."},"new":["core.belief","contradictions.0","situations.jealous"]}`;

/** The prompt that builds `id`'s personality. texts: lines of the story about them; seed: the player's few words. */
export function personaPrompt(s, id, { texts = [], seed = '', known = [] } = {}) {
    const c = s.characters[id];
    const canon = (personaConfig(s)?.canon ?? []).includes(id);
    const systemPrompt = `You build a realistic, specific personality for a character in an ongoing roleplay story, the way a novelist or a psychologist would, not a list of adjectives. Rules:
- Everything the story already says about them is true and stays as it is: build on it, never contradict it, never change their history, family, job or body.
- ${canon ? 'This is one of the story\'s own characters: only fill what the story leaves open. Parts the story already covers, take from it.' : 'They were made up during the story: build the rest so it fits what is known.'}
- core: traits (a few dimensions with degrees, e.g. "very conscientious; anxious but warm"), what they value most, attachment style (secure, anxious, avoidant or mixed, and why), and one core belief about themselves in their own words.
- contradictions: 2 or 3 real tensions that fit together (bold in one area, timid in another), each one sentence with a concrete example.
- situations: for each, how they actually behave, with a tell others could notice; concrete and physical, one or two sentences.
- history: 2 to 4 formative experiences that explain the core; keep what the story said and add only what fits.
- growth: what they are slowly moving toward, a concrete milestone that would show it, and a risk that would pull them back.
- The pieces must hold together: no trait, belief or behavior that contradicts another unless it is one of the chosen contradictions.
- new: list the path of every part you made up rather than took from the story ("core.belief", "contradictions.1", "situations.drunk", "history.2").
- Plain, specific English; no clinical labels without the behavior that shows them.
Answer with JSON only, exactly this shape: ${FORMAT}`;
    const prompt = [
        `Character: ${c.name}${c.player ? ' (the player\u2019s character)' : ''}`,
        ...known,
        seed ? `The player\u2019s seed for this personality (build from it): ${str(seed, 300)}` : '',
        texts.length ? `From the story:\n${texts.map(x => `- ${str(x, 400)}`).join('\n')}` : '',
    ].filter(Boolean).join('\n\n');
    return { systemPrompt, prompt };
}

/** The builder's answer as a personality, or null. */
export function parsePersona(text) {
    const m = String(text ?? '').match(/\{[\s\S]*\}/);
    if (!m) return null;
    let raw;
    try { raw = JSON.parse(m[0]); } catch { return null; }
    const p = cleanPersona(raw);
    return p && !personaGaps(p).length ? p : null;
}

// ---------- ops ----------
export const PERSONA_OPS = {
    /** { on?, auto? } — by the Personalities pack. When it first goes on, the people already there are the campaign's own. */
    'persona.config'(s, op, ctx) {
        if (ctx?.src === 'model') fail('The Personalities pack is switched on by its pack');
        const c = (s.personaConf ??= {});
        if (op.on != null) {
            if (op.on && !c.canon) c.canon = Object.values(s.characters ?? {}).filter(x => !x.player && !s.npcs?.[x.id]).map(x => x.id);
            c.on = !!op.on;
        }
        if (op.auto != null) c.auto = !!op.auto;
    },
    /** { who, core?, contradictions?, situations?, history?, growth?, new?, clear? } — by hand or the builder (saved as the player's). */
    'persona.set'(s, op, ctx) {
        if (ctx?.src === 'model') fail('A personality is built or written by hand');
        const id = charId(s, op.who);
        s.personas ??= {};
        if (op.clear) { delete s.personas[id]; return; }
        const p = cleanPersona(op) ?? fail('A personality needs at least one part');
        s.personas[id] = { ...p, changes: s.personas[id]?.changes ?? [], at: s.clock.now };
    },
    /** { who } — a build that came back unusable (two tries per person, then it stops trying). */
    'persona.tried'(s, op) {
        const id = charId(s, op.who);
        const c = (s.personaConf ??= {});
        (c.tried ??= {})[id] = (c.tried[id] ?? 0) + 1;
    },
    /** { who, change, why? } — the tracker: something in the story shifted how someone feels or acts for good. Waits for the player. */
    'persona.suggest'(s, op) {
        if (!personaConfig(s)) fail('The Personalities pack is off');
        const id = charId(s, op.who);
        if (!s.personas?.[id]) fail(`${s.characters[id].name} has no personality to change yet`);
        const change = str(op.change, 240) || fail('Say what changed');
        const c = s.personaConf;
        const list = (c.suggestions ??= []);
        if (list.some(x => x.who === id && x.change.toLowerCase() === change.toLowerCase())) return;
        c.seq = (c.seq ?? 0) + 1;
        list.push({ id: `ps${c.seq}`, who: id, change, why: str(op.why, 240), at: s.clock.now });
        if (list.length > 12) list.shift();
    },
    /** { suggestion, answer: 'accept'|'dismiss', text? } — the player's answer; an accepted change is kept as one of their latest changes. */
    'persona.answer'(s, op, ctx) {
        if (ctx?.src === 'model') fail('Only the player answers a personality suggestion');
        const list = s.personaConf?.suggestions ?? [];
        const i = list.findIndex(x => x.id === op.suggestion);
        if (i < 0) fail('That suggestion is gone');
        if (!['accept', 'dismiss'].includes(op.answer)) fail('answer is accept or dismiss');
        const sug = list[i];
        if (op.answer === 'accept') {
            const p = s.personas?.[sug.who] ?? fail('That personality is gone');
            (p.changes ??= []).push({ text: str(op.text, 240) || sug.change, at: s.clock.now });
            if (p.changes.length > 8) p.changes.shift();
        }
        list.splice(i, 1);
    },
};
export const PERSONA_MODEL_OPS = ['persona.suggest'];
