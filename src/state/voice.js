// How each character talks: a short voice sheet the reply prompt carries from the first message,
// so the voice holds instead of being corrected after it drifts. Set by the campaign or by hand,
// never by automatic tracking. The style monitor checks replies against the "never" list.

import { charId, fail } from './model.js';

// v0.86: what a field had to drop is kept on the sheet (v.cut), so a full list never loses entries unseen.
const LABEL = { dialect: 'Dialect', manner: 'Manner', names: 'Names', upset: 'When upset', phrases: 'Sounds like', never: 'Never', examples: 'Example lines', habits: 'Habits', rhythm: 'Rhythm', humor: 'Humor', notices: 'Notices first', affection: 'Affection', flirts: 'Flirting', argues: 'Arguing', unlike: 'Unlike the others', bits: 'Their own bits', avoid: 'Never in the narration' };
// v0.99.60: what makes one voice not another's: how the sentences run, what is funny to them, what
// they see first, how they show love, flirt and argue, how they differ from the others, and the jokes
// and words that are theirs alone (checked: nobody else uses them).
const MORE = ['rhythm', 'humor', 'notices', 'affection', 'flirts', 'argues', 'unlike'];
const str = (v, max, cut, k) => {
    const t = String(v ?? '').trim();
    if (t.length > max) cut[k] = `${LABEL[k]}: cut to ${max} characters (lost "…${t.slice(max, max + 40)}")`;
    return t.slice(0, max);
};
const list = (v, n, len, cut, k, split = /\s*[;\n]\s*/) => {
    const all = (Array.isArray(v) ? v : String(v ?? '').split(split)).map(x => String(x).trim()).filter(Boolean);
    const long = all.slice(0, n).filter(x => x.length > len);
    const notes = [];
    if (all.length > n) notes.push(`full at ${n}: ${all.length - n} more dropped (${all.slice(n).map(x => `"${x.slice(0, 40)}"`).join(', ')})`);
    if (long.length) notes.push(`${long.length} entr${long.length === 1 ? 'y' : 'ies'} cut to ${len} characters (${long.map(x => `"${x.slice(0, 30)}…"`).join(', ')})`);
    if (notes.length) cut[k] = `${LABEL[k]}: ${notes.join('; ')}`;
    return all.slice(0, n).map(x => x.slice(0, len));
};
export const LIMITS = { phrases: 10, never: 16, examples: 4, habits: 8, bits: 8 };
const FIELDS = ['dialect', 'manner', 'names', 'upset', 'phrases', 'never', 'examples', 'habits', 'home', 'tone', ...MORE, 'bits'];

/**
 * v0.86: a habit is what someone does when a topic comes up, written "keys: what they do"
 * ("title, caption, description: pitches three ideas at once"). It reaches the prompt only when
 * one of its keys is in the recent talk.
 */
function habit(h, cut) {
    const raw = typeof h === 'string' ? h : `${[].concat(h?.when ?? []).join(', ')}: ${h?.does ?? ''}`;
    const m = /^([^:]{1,200}):\s*(.+)$/s.exec(raw.trim());
    if (!m) fail(`A habit is written "topic words: what they do" ("${raw.slice(0, 40)}")`);
    const when = m[1].split(',').map(x => x.trim().toLowerCase()).filter(Boolean).slice(0, 8).map(x => x.slice(0, 40));
    if (!when.length) fail('A habit needs topic words before the colon');
    const does = m[2].trim();
    if (does.length > 300) cut.habits = `Habits: "${when[0]}" cut to 300 characters`;
    return { when, does: does.slice(0, 300) };
}
const habitText = h => `${h.when.join(', ')}: ${h.does}`;
export const habitLines = v => (v?.habits ?? []).map(habitText);
const said = (text, key) => new RegExp(`(^|[^\\p{L}])${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(s|es)?($|[^\\p{L}])`, 'iu').test(text);

export const VOICE_OPS = {
    /** { who, dialect?, manner?, names?, upset?, phrases?[], never?[], examples?[], habits?[], home?, tone?: { signs[], drift?[] }, rhythm?, humor?, notices?, affection?, flirts?, argues?, unlike?, bits?[], clear? } */
    'voice.set'(s, op) {
        const id = charId(s, op.who);
        s.voices ??= {};
        if (op.clear) { delete s.voices[id]; return; }
        const v = { ...(s.voices[id] ?? {}) }, cut = {};
        // Every check first: a bad habit leaves the sheet as it was.
        const habits = op.habits == null ? null
            : (Array.isArray(op.habits) ? op.habits : String(op.habits).split(/\s*\n\s*/)).filter(h => typeof h !== 'string' || h.trim()).map(h => habit(h, cut));
        if (op.dialect != null) v.dialect = str(op.dialect, 60, cut, 'dialect');
        if (op.manner != null) v.manner = str(op.manner, 1000, cut, 'manner');
        if (op.names != null) v.names = str(op.names, 300, cut, 'names');
        if (op.upset != null) v.upset = str(op.upset, 300, cut, 'upset');
        if (op.phrases != null) v.phrases = list(op.phrases, LIMITS.phrases, 80, cut, 'phrases');
        if (op.never != null) v.never = list(op.never, LIMITS.never, 80, cut, 'never');
        if (op.examples != null) v.examples = list(op.examples, LIMITS.examples, 200, cut, 'examples');
        for (const k of MORE) if (op[k] != null) v[k] = str(op[k], 300, cut, k);
        if (op.bits != null) v.bits = list(op.bits, LIMITS.bits, 60, cut, 'bits');
        // v0.92: the mood they come back to, and what shows their personality in a reply (or its drift).
        if (op.home != null) v.home = str(op.home, 60, cut, 'home');
        if (op.tone != null) {
            if (typeof op.tone !== 'object' || Array.isArray(op.tone)) fail('tone is { signs: [...], drift: [...] }');
            const signs = list(op.tone.signs ?? [], 20, 40, cut, 'tone signs'), drift = list(op.tone.drift ?? [], 20, 40, cut, 'tone drift');
            v.tone = signs.length ? { signs, ...(drift.length ? { drift } : {}) } : '';
        }
        if (habits) {
            if (habits.length > LIMITS.habits) cut.habits = `Habits: full at ${LIMITS.habits}: ${habits.length - LIMITS.habits} more dropped (${habits.slice(LIMITS.habits).map(h => `"${h.when[0]}"`).join(', ')})`;
            v.habits = habits.slice(0, LIMITS.habits);
        }
        for (const k of FIELDS) if (v[k] === '' || (Array.isArray(v[k]) && !v[k].length)) delete v[k];
        if (!FIELDS.some(k => v[k] != null)) fail('A voice needs at least one field');
        // A field set again clears its old note; what this op had to drop is noted.
        const notes = { ...(v.cut ?? {}) };
        for (const k of FIELDS) if (op[k] != null) delete notes[k];
        Object.assign(notes, cut);
        if (Object.keys(notes).length) v.cut = notes; else delete v.cut;
        s.voices[id] = v;
    },
    /**
     * v0.99.60: { voice?, rhythm?, description?, humor?, avoid?[], clear? } How this story's narration
     * reads, its own and not any other story's: the campaign's or the player's, never the tracker's.
     */
    'narration.set'(s, op, ctx) {
        if (ctx?.src === 'model') fail('How the story is told is set by the campaign or by hand');
        if (op.clear) { delete s.narration; return; }
        const n = { ...(s.narration ?? {}) }, cut = {};
        for (const k of ['voice', 'rhythm', 'description', 'humor']) if (op[k] != null) n[k] = String(op[k]).trim().slice(0, 400);
        if (op.avoid != null) n.avoid = list(op.avoid, 24, 60, cut, 'avoid');
        for (const k of Object.keys(n)) if (n[k] === '' || (Array.isArray(n[k]) && !n[k].length)) delete n[k];
        if (!Object.keys(n).length) fail('Narration needs at least one field');
        s.narration = n;
    },
    /**
     * v0.86: { who, phrase, ban: true|false } From the tic tracker: ban a phrase (it joins the
     * Never list, quoted, so replies are checked for it) or mark it fine (it is not flagged again).
     */
    'voice.tic'(s, op, ctx) {
        if (ctx?.src === 'model') fail('A voice is set by the campaign or by hand');
        const id = charId(s, op.who);
        const phrase = String(op.phrase ?? '').replace(/^["“]|["”]$/g, '').trim().toLowerCase().slice(0, 78);
        if (!phrase) fail('Which phrase?');
        s.voices ??= {};
        const v = { ...(s.voices[id] ?? {}) };
        if (op.ban === false) {
            v.ticsOk = [...new Set([...(v.ticsOk ?? []), phrase])].slice(-40);
        } else {
            const forms = [].concat(op.forms ?? []).map(x => String(x).trim().toLowerCase()).filter(Boolean);
            const add = [...new Set([phrase, ...forms])].map(p => `"${p}"`).filter(p => !(v.never ?? []).includes(p));
            if ((v.never?.length ?? 0) + add.length > LIMITS.never) fail(`${s.characters[id].name}'s Never list is full (${v.never.length} of ${LIMITS.never}): take one out first`);
            v.never = [...(v.never ?? []), ...add];
        }
        s.voices[id] = v;
    },
};

/** v0.99.60: how this story's narration reads, as a prompt line, or ''. */
export function narrationLine(s) {
    const n = s?.narration;
    if (!n) return '';
    const parts = [n.voice && `Voice: ${n.voice}`, n.rhythm && `Rhythm: ${n.rhythm}`, n.description && `Description: ${n.description}`, n.humor && `Humor: ${n.humor}`, n.avoid?.length && `Never in the narration: ${n.avoid.map(a => `"${a}"`).join(', ')}`].filter(Boolean);
    return parts.length ? `This story's narration (its own; not how any other story reads): ${parts.join('. ').replace(/\.\./g, '.')}.` : '';
}

/** The voice sheets of the characters the model writes for (never the player's), present ones first. */
export function voiceLines(s, { max = 3, talk = '' } = {}) {
    const here = s.scene?.location;
    // v0.89: a fan not met yet is not in the story's voices (the fan writer uses theirs).
    const chars = Object.values(s.characters ?? {}).filter(c => !c.player && !(c.fan && !c.location) && FIELDS.some(k => s.voices?.[c.id]?.[k] != null))
        .sort((a, b) => (b.location === here) - (a.location === here)).slice(0, max);
    return chars.map(c => {
        const v = s.voices[c.id], first = c.name.split(' ')[0];
        const parts = [
            v.manner,
            v.names && `Names: ${v.names}`,
            v.phrases?.length && `Sounds like: ${v.phrases.map(p => `"${p}"`).join(', ')} (as flavor, not every reply)`,
            v.upset && `Upset: ${v.upset}`,
            v.never?.length && `Never: ${v.never.join('; ')}`,
            v.examples?.length && `Example lines (the voice, not events): ${v.examples.map(x => `"${x}"`).join(' ')}`,
            ...MORE.map(k => v[k] && `${LABEL[k]}: ${v[k]}`),
            v.bits?.length && `${first}'s own bits (nobody else uses them): ${v.bits.map(b => `"${b}"`).join(', ')}`,
            // Only the habits whose topic is in the talk right now.
            ...(v.habits ?? []).filter(h => talk && h.when.some(k => said(talk, k))).map(h => `Now that ${h.when.find(k => said(talk, k))} has come up: ${h.does}`),
        ].filter(Boolean);
        // v0.77.2: American characters drifted into British words ("telly", "arse", "half seven").
        if (/american|\bu\.?s\.?\b/i.test(v.dialect ?? '')) parts.push('American speech only: TV, ass, mom, apartment, panties, pants, pussy, "seven-thirty"; never telly, arse, mum, bloke, flat, knickers, trousers, "half seven", "go on then", "sorted", "a proper one", reckon, knackered, cheeky or "fancy" for want.');
        return `- ${first}${v.dialect ? ` (${v.dialect})` : ''}: ${parts.join(' ')}`;
    });
}

/** "Never" entries written as a quoted phrase are checked against the replies' dialogue. */
export function neverPhrases(s) {
    const out = [];
    for (const c of Object.values(s.characters ?? {})) {
        if (c.player) continue;
        for (const n of s.voices?.[c.id]?.never ?? []) {
            const q = /^["“](.+)["”]$/.exec(n.trim());
            if (q) out.push({ who: c.name.split(' ')[0], phrase: q[1].toLowerCase() });
        }
    }
    return out;
}

/** Whether any voice asks for American English (turns on the British-drift check). */
/** v0.77.4: every set dialect is American, so British words in a story reply are slips, not a character's voice. */
// v0.84.4: "never British" says American, not British (only what the dialect says it is counts).
const saysNot = d => String(d ?? '').replace(/\b(?:never|not|no|isn't|without)\b[^.;,:]*/gi, '');
// v0.99.60: regional British too ("Northern English (Leeds)", "Yorkshire"): read as American before,
// so a Leeds character's own words were "drift" and rewritten.
const NOT_AMERICAN = /british|scottish|irish|welsh|australian|new zealand|\bu\.?k\.?\b|cockney|london|(?<!american\s)\benglish\b|england|yorkshire|leeds|manchester|mancunian|liverpool|scouse|geordie|newcastle|birmingham|brummie|glasgow|edinburgh|dublin|cornish|essex|northern|received pronunciation/i;
export const isBritishVoice = v => NOT_AMERICAN.test(saysNot(v?.dialect));
/** Ids of the characters whose voice is not American: their spoken lines keep their own words. */
export const notAmericanIds = s => Object.entries(s?.voices ?? {}).filter(([, v]) => isBritishVoice(v)).map(([id]) => id);
export const allAmerican = s => wantsAmerican(s) && !Object.values(s.voices ?? {}).some(isBritishVoice);
export const wantsAmerican = s => Object.values(s.voices ?? {}).some(v => /american|\bu\.?s\.?\b/i.test(v.dialect ?? ''));
