// Response style: presets, measurement of recent replies, and the guidance text
import { speakerParts } from './speakers.js';
// sent to the AI. Pure module. Only enumerated choices and bounded numbers
// reach the prompt, never free text from the reply itself (except short repeated
// phrases quoted back so the model can avoid them).

export const CHOICES = {
    description: ['Minimal', 'Light', 'Moderate', 'Detailed', 'Immersive'],
    emotion: ['Understated', 'Natural', 'Expressive', 'Introspective'],
    pace: ['Rapid', 'Natural', 'Deliberate', 'Slow'],
    initiative: ['Reactive', 'Balanced', 'Proactive', 'Highly proactive'],
    ending: ['Natural', 'Prefer actions or statements', 'Question when it fits', 'Leave an opening for the player'],
};

const P = (min, max, pmin, pmax, dialogue, description, emotion, pace = 'Natural', initiative = 'Balanced') =>
    ({ min, max, pmin, pmax, dialogue, description, emotion, pace, initiative });

export const PRESETS = {
    Brief: P(60, 150, 1, 3, 60, 'Light', 'Natural', 'Rapid'),
    Conversational: P(150, 250, 3, 5, 70, 'Moderate', 'Natural'),
    Balanced: P(200, 320, 4, 6, 50, 'Moderate', 'Natural'),
    Detailed: P(260, 380, 4, 7, 45, 'Detailed', 'Expressive', 'Deliberate'),
    Extended: P(350, 550, 5, 9, 40, 'Immersive', 'Expressive', 'Deliberate'),
    'Dialogue-heavy': P(150, 280, 3, 6, 80, 'Light', 'Natural'),
};

export function defaultStyle(preset = 'Balanced') {
    const p = PRESETS[preset] ?? PRESETS.Balanced;
    return {
        enabled: true,
        preset: PRESETS[preset] ? preset : 'Balanced',
        ...p,
        ending: 'Natural',
        guardPlayer: true,
        watchLength: true,
        watchRepetition: true,
        watchQuestions: true,
        watchDialogue: true,
        window: 5,
        custom: '',
        avoid: [],
    };
}

const int = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, Math.round(+v))) : d);
const pick = (v, list, d) => (list.includes(v) ? v : d);

/** Coerce anything (old saves, campaign files, form input) into a valid style. */
export function normalizeStyle(v = {}) {
    const d = defaultStyle(v.preset);
    const s = { ...d };
    s.enabled = v.enabled !== false;
    s.preset = PRESETS[v.preset] || v.preset === 'Custom' ? v.preset : d.preset;
    s.min = int(v.min, 0, 2000, d.min);
    s.max = int(v.max, 0, 3000, d.max);
    if (s.max && s.min > s.max) [s.min, s.max] = [s.max, s.min];
    s.pmin = int(v.pmin, 0, 30, d.pmin);
    s.pmax = int(v.pmax, 0, 40, d.pmax);
    if (s.pmax && s.pmin > s.pmax) [s.pmin, s.pmax] = [s.pmax, s.pmin];
    s.dialogue = int(v.dialogue, 0, 100, d.dialogue);
    for (const k of Object.keys(CHOICES)) s[k] = pick(v[k], CHOICES[k], d[k]);
    for (const k of ['guardPlayer', 'watchLength', 'watchRepetition', 'watchQuestions', 'watchDialogue']) s[k] = v[k] === undefined ? d[k] : !!v[k];
    s.window = int(v.window, 3, 20, 5);
    s.custom = typeof v.custom === 'string' ? v.custom.slice(0, 600) : '';
    s.avoid = phraseList(v.avoid);
    return s;
}

/** Banned words/phrases: from a list or a comma/newline separated string. */
export function phraseList(v) {
    const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,\n]/) : [];
    return [...new Set(list.map(x => String(x).trim()).filter(x => x && x.length <= 60))].slice(0, 80);
}

export function applyPreset(style, preset) {
    if (!PRESETS[preset]) return { ...style, preset: 'Custom' };
    return { ...style, ...PRESETS[preset], preset };
}

// ---------- measurement ----------

const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
export const words = t => String(t ?? '').match(WORD) || [];
const QUOTE = /["“”«»]([^"“”«»]{1,2000})["“”«»]/g;

export function measureOne(text) {
    const t = String(text ?? '').trim();
    const n = words(t).length;
    const paragraphs = t.split(/\n\s*\n|\n(?=\s*[*"“])/).map(x => x.trim()).filter(Boolean).length;
    const spoken = [...t.matchAll(QUOTE)].map(m => m[1]).join(' ');
    const dialogue = n ? Math.round(100 * words(spoken).length / n) : 0;
    const closingQuestion = /\?["”*_)\s]*$/.test(t);
    // sentence openings outside dialogue
    const narration = t.replace(QUOTE, ' ').toLowerCase();
    const openings = narration.split(/[.!?\n]+/).map(x => words(x)).filter(w => w.length >= 4).map(w => w.slice(0, 3).join(' '));
    const grams = new Set();
    const w = words(t.toLowerCase());
    for (let i = 0; i + 5 <= w.length; i++) grams.add(w.slice(i, i + 5).join(' '));
    // How spoken lines start: a one- or two-word opener ("Right.", "God.", "Okay so") said again and again.
    const speech = [...t.matchAll(QUOTE)].map(m => m[1].trim());
    const speechOpeners = speech.flatMap(q => q.split(/(?<=[.!?])\s+/).slice(0, 2)).map(x => /^([A-Za-z']+)[.,!—–-]/.exec(x)?.[1]?.toLowerCase()).filter(Boolean);
    // Short action beats that come back ("she tips her head").
    const beats = (t.match(/\*[^*]{4,60}\*/g) ?? []).map(b => words(b.toLowerCase()).slice(0, 4).join(' ')).filter(b => b.split(' ').length >= 3);
    const british = (t.match(BRITISH) ?? []).map(x => x.toLowerCase());
    return { words: n, paragraphs, dialogue, closingQuestion, openings, grams: [...grams], speechOpeners, beats, british };
}

// Common British words and phrasing, for stories set in the US (style text says American).
// v0.77.2: fewer false alarms ("palms flat", "Miss Fancy"), and the ones that slipped into a US story.
/**
 * v0.77.4: British words in a story reply, put the American way. Used on the copy of the earlier
 * replies the model reads (never the saved chat), so a model that slipped once has no British
 * lines of its own to copy.
 */
const HOURW = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve';
/**
 * v0.79.1: the word a character opens every recent line of speech with ("Right." in 20 of 30
 * replies). The model copies its own last replies, so a tic grows; naming it breaks the loop.
 * `replies`: the newest character replies, oldest first. Returns the word, or ''.
 */
export function repeatedOpener(replies, n = 3, of = 5) {
    const last = replies.slice(-of);
    if (last.length < n) return '';
    const firsts = last.map(t => {
        const q = String(t ?? '').match(/["“]\s*([A-Za-z']+)/);
        return q ? q[1].toLowerCase() : '';
    });
    // v0.81.1: three of the last five, not three in a row ("So" once in between hid "Right").
    const count = {};
    for (const x of firsts) if (x) count[x] = (count[x] ?? 0) + 1;
    // Names and pronouns start sentences naturally; only a filler word is a tic.
    const w = Object.keys(count).filter(x => count[x] >= n && !/^(i|you|we|he|she|they|it|the|a|an|this|that|what|is|are|do|did|can)$/.test(x))
        .sort((a, b) => count[b] - count[a])[0];
    return w ? w[0].toUpperCase() + w.slice(1) : '';
}

const AMERICAN = [
    [/\bblokes\b/gi, 'guys'], [/\bbloke\b/gi, 'guy'],
    [/\bcan(?:'|’)?t be arsed\b/gi, "can't be bothered"], [/\barsed\b/gi, 'bothered'], [/\barses\b/gi, 'asses'], [/\barse\b/gi, 'ass'],
    [/\btelly\b/gi, 'TV'], [/\bmums\b/gi, 'moms'], [/\bmum\b/gi, 'mom'],
    [/\bgo on,? then\b/gi, 'go on'],
    [new RegExp(`\\bhalf (${HOURW})\\b`, 'gi'), (m, h) => `${h}-thirty`],
    [/\bknackered\b/gi, 'wiped out'], [/\bskint\b/gi, 'broke'], [/\ba quid\b/gi, 'a buck'], [/\bquid\b/gi, 'bucks'],
    [/\binnit\b/gi, 'right'], [/\bwhilst\b/gi, 'while'], [/\bcuppa\b/gi, 'cup of coffee'], [/\bgutted\b/gi, 'crushed'],
    [/\bchuffed\b/gi, 'thrilled'], [/\bbollocks\b/gi, 'bullshit'], [/\bfortnight\b/gi, 'two weeks'], [/\bknickers\b/gi, 'panties'],
    // v0.84.3: the body word, not the insult ("you cunt" stays as written).
    [/\b(her|my|your|their|the) cunt\b/gi, (m, d) => `${d} pussy`], [/\bcunt (?=(?:clench|grip|tighten|squeez|clamp|open|flutter|pulse|spasm|throb|drip|ache)\w*)/gi, 'pussy '],
    [/\btrousers\b/gi, 'pants'], [/\bround (him|her|his|my|your|their|them|it)\b/gi, (m, w) => `around ${w}`],
    [/\brubbish\b/gi, 'trash'], [/\bthe loo\b/gi, 'the bathroom'],
    [/\btrainers\b/gi, 'sneakers'], [/\bcar parks\b/gi, 'parking lots'], [/\bcar park\b/gi, 'parking lot'],
    [/\b(the|our|my|your|her|his|a|their) flat\b(?! (?:on|against|out|of|to|tummy|stomach|belly|chest|back))/gi, (m, d) => `${d} apartment`],
    [/\bproper (one|scene|video|job|bed|shower|meal)\b/gi, (m, w) => `real ${w}`],
    [/\ball sorted\b/gi, 'all set'], [/\bget (it|this|that|them) sorted\b(?! out)/gi, (m, w) => `get ${w} sorted out`],
    [/\b(do you|you) fancy (a|some|it|that)\b/gi, (m, y, w) => `${y} want ${w}`], [/\bfancy (a|some) /gi, (m, w) => `want ${w} `],
    [/\b(i|you|we|they) reckon\b/gi, (m, w) => `${w} think`], [/\breckon so\b/gi, 'think so'],
    [/\b(be|was|were|been|being|am|is|are) sat\b/gi, (m, v) => `${v} sitting`], [/\b(be|was|were|been|being|am|is|are) stood\b/gi, (m, v) => `${v} standing`],
    [/\b(i'd|i would|we'd|we would|you'd) quite like\b/gi, (m, w) => `${w} really like`],
    // v0.86.1: "we're stood here", "I'm sat"; and the punctuation mark ("put a full stop in the middle"),
    // not a car coming to a full stop.
    [/\b(i'm|we're|you're|they're|he's|she's|i’m|we’re|you’re|they’re|he’s|she’s) sat\b/gi, (m, v) => `${v} sitting`], [/\b(i'm|we're|you're|they're|he's|she's|i’m|we’re|you’re|they’re|he’s|she’s) stood\b/gi, (m, v) => `${v} standing`],
    [/\b((?:put|puts|add|adds|need|needs|want|wants|with|without|missing|stick|use) (?:a |the |some |two |three )?)full stop(s?)\b/gi, (m, pre, pl) => `${pre}period${pl}`],
    [/\bfull stop(s?)(?= (?:in the middle|at the end|after|between|before)\b)/gi, (m, pl) => `period${pl}`],
];
/**
 * v0.99.60: the American way for an American story, except what a British character says: their
 * spoken lines keep their own words (who says a line comes from speakerParts).
 */
export function americanizeStory(text, people = [], keep = []) {
    if (!keep.length) return americanize(text);
    const ids = new Set(keep);
    return speakerParts(text, people).map(p => (p.kind === 'quote' && ids.has(p.who) ? p.text : americanize(p.text))).join('');
}

/** British words outside what a British character says (for the dialect-drift cue). */
export function britishOutside(text, people = [], keep = []) {
    if (!keep.length) return String(text ?? '');
    const ids = new Set(keep);
    return speakerParts(text, people).filter(p => !(p.kind === 'quote' && ids.has(p.who))).map(p => p.text).join('');
}

/**
 * v0.99.89: some models glue clipped sentences together ("Deal.Noted.File it under…"), and every glued reply
 * in the history taught the next to do more of it (2 in 50 replies, then 178). A sentence that ends on a
 * lowercase letter or digit and runs straight into a capitalized word gets its space back.
 */
export function sentenceSpaces(text) {
    return String(text ?? '').replace(/([a-z\d][.!?]+)(?=[A-Z](?:[a-z]|['’]|\s))/g, '$1 ')
        // An all-caps word ending a sentence ("Logistics TBD.That's…"), but not initials ("U.S.Army").
        .replace(/(\b[A-Z]{2,}[.!?]+)(?=[A-Z][a-z'’])/g, '$1 ');
}

export function americanize(text) {
    let out = String(text ?? '');
    for (const [re, to] of AMERICAN) {
        out = out.replace(re, (...a) => {
            const m = a[0];
            const r = typeof to === 'function' ? to(...a) : to;
            return /^[A-Z]/.test(m) && r !== 'TV' ? r[0].toUpperCase() + r.slice(1) : r;
        });
    }
    return out;
}

const BRITISH = /\b(trainers|car parks?|(?:the|our|my|your|her|his|a|their) flat(?! (?:on|against|out|of|to|tummy|stomach|belly|chest|back))|mum|mate|bloody|reckon|cheers|proper (?:one|scene|video|job|bed|shower|meal)|fortnight|whilst|sorted|telly|quid|innit|knackered|loo|different to|losing the plot|mind you|queue|trousers|cuppa|rubbish|holiday|post office|uni|maths|pavement|fancy (?:a|it|that|some)|do you fancy|cheeky|arse|arsed|go on then|half (?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)|gutted|chuffed|skint|bollocks|you lot|ta|blokes?|knickers|cunt|(?:be|was|were|been|am|is|are|i'm|we're|you're|they're|he's|she's) (?:sat|stood)|(?:put|add|need|want|with|without|missing) (?:a |the |some )?full stops?|(?:i'd|we'd|i would) quite like)\b/gi;

const COMMON = new Set(['she looks at him', 'he looks at her', 'she looks at you', 'for a moment', 'one of them']);

/** Measure the last `window` replies and decide which corrections apply. */
export function measure(replies, style, { never = [], american = false, britishText = null } = {}) {
    const recentReplies = replies.slice(-style.window);
    // v0.99.60: British words a British character says are hers, not drift.
    const rows = recentReplies.map(t => { const r = measureOne(t); if (britishText) r.british = (String(britishText(t)).match(BRITISH) ?? []).map(x => x.toLowerCase()); return r; }).filter(r => r.words > 0);
    const cues = [];
    // Banned phrases are checked from the first reply on.
    if (style.avoid?.length) {
        const low = recentReplies.slice(-3).join('\n').toLowerCase();
        const used = style.avoid.filter(p => low.includes(p.toLowerCase()));
        if (used.length) cues.push({ kind: 'avoid', text: `Recent replies used banned phrasing: ${used.map(p => `"${p}"`).join(', ')}. Do not use it again.` });
    }
    // Things a character would never say (quoted in their voice sheet), in recent dialogue.
    if (never.length) {
        const spoken = recentReplies.slice(-3).map(t => [...String(t).matchAll(QUOTE)].map(m => m[1]).join(' ').toLowerCase()).join('\n');
        const hit = never.filter(n => new RegExp(`(^|[^\\p{L}])${n.phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'u').test(spoken));
        if (hit.length) cues.push({ kind: 'never', text: `Out of voice: recent dialogue had ${hit.slice(0, 4).map(n => `${n.who} saying "${n.phrase}"`).join(', ')}, which their voice sheet says they never say. Keep to the voice sheet.` });
    }
    if (rows.length < 3) return { rows, cues };
    const recent = rows.slice(-3);
    const avg = k => Math.round(recent.reduce((a, r) => a + r[k], 0) / recent.length);

    if (style.watchLength && style.min && style.max) {
        if (recent.every(r => r.words < style.min * 0.8)) cues.push({ kind: 'length', text: `Recent replies have run short (about ${avg('words')} words). Develop the moment more fully, toward ${style.min}–${style.max} words.` });
        else if (recent.every(r => r.words > style.max * 1.25)) cues.push({ kind: 'length', text: `Recent replies have run long (about ${avg('words')} words). Tighten toward ${style.min}–${style.max} words.` });
    }
    if (style.watchQuestions && recent.every(r => r.closingQuestion)) {
        cues.push({ kind: 'questions', text: 'The last several replies all ended on a question. End this one on an action, a statement or a moment instead.' });
    }
    if (style.watchDialogue) {
        const d = avg('dialogue');
        if (d < style.dialogue - 25) cues.push({ kind: 'dialogue', text: `Recent replies were mostly narration (about ${d}% dialogue). Let the characters talk more.` });
        else if (d > style.dialogue + 25) cues.push({ kind: 'dialogue', text: `Recent replies were almost all dialogue (about ${d}%). Ground them with a little more action and setting.` });
    }
    if (style.watchRepetition) {
        const count = (key) => {
            const m = new Map();
            for (const r of rows) for (const k of new Set(r[key])) m.set(k, (m.get(k) || 0) + 1);
            return [...m].filter(([k, n]) => n >= 3 && !COMMON.has(k)).sort((a, b) => b[1] - a[1]).map(([k]) => k);
        };
        const openings = count('openings').slice(0, 4);
        const phrases = count('grams').filter(g => !openings.some(o => g.startsWith(o))).slice(0, 4);
        if (openings.length) cues.push({ kind: 'repetition', text: `Vary sentence openings; recent replies keep starting with: ${openings.map(o => `"${o}…"`).join(', ')}.` });
        if (phrases.length) cues.push({ kind: 'repetition', text: `Avoid reusing these recent phrases: ${phrases.map(p => `"${p}"`).join(', ')}.` });
        // Spoken tics: the same opener in most recent replies ("Right." every time).
        const tics = count('speechOpeners').filter(w => !['i', 'you', 'we', 'it', 'the', 'a', 'and', 'but', 'so', 'yes', 'no', 'yeah'].includes(w)).slice(0, 4);
        if (tics.length) cues.push({ kind: 'repetition', text: `In dialogue, stop opening lines with ${tics.map(w => `"${w[0].toUpperCase() + w.slice(1)}."`).join(', ')}: recent replies keep doing it, and it is turning into a verbal tic. Let each line start the way that character naturally would.` });
        const beats = count('beats').slice(0, 3);
        if (beats.length) cues.push({ kind: 'repetition', text: `The same gestures keep coming back (${beats.map(b => `"${b}…"`).join(', ')}). Use different body language, or none.` });
    }
    // Dialect drift: a US story whose characters start sounding British.
    if (american || /american|\bus\b|u\.s\./i.test(`${style.custom ?? ''} ${style.description ?? ''}`)) {
        const used = [...new Set(rows.slice(-style.window).flatMap(r => r.british ?? []))];
        if (used.length >= 2) cues.push({ kind: 'dialect', text: `Keep American English: recent replies slipped into British words and phrasing (${used.slice(0, 6).map(w => `"${w}"`).join(', ')}). Use the American way of saying it ("apartment", "different from", "mom").` });
    }
    return { rows, cues };
}

// ---------- guidance ----------

const DESC = {
    Minimal: 'Minimal description; only what matters to the action.',
    Light: 'Light description; a detail or two to ground the scene.',
    Moderate: 'Moderate description of actions, setting and body language.',
    Detailed: 'Detailed description of actions, setting, sensations and body language.',
    Immersive: 'Rich, immersive sensory description.',
};
const EMO = {
    Understated: 'Emotion shown through small actions and subtext rather than stated.',
    Natural: 'Natural emotional expression.',
    Expressive: 'Expressive emotion, clearly visible in voice and body.',
    Introspective: 'Include the character’s inner thoughts and feelings.',
};
const PACE = {
    Rapid: 'Keep the pace quick; cover one beat and hand back.',
    Natural: 'Natural pacing.',
    Deliberate: 'Deliberate pacing; let moments breathe.',
    Slow: 'Slow pacing; stay inside the current moment, do not skip ahead.',
};
const INIT = {
    Reactive: 'Characters mostly respond to the player rather than steering the scene.',
    Balanced: 'Characters respond and occasionally bring up their own ideas.',
    Proactive: 'Characters pursue their own goals and introduce ideas or complications.',
    'Highly proactive': 'Characters actively drive the scene with their own goals, plans and surprises.',
};
const END = {
    Natural: '',
    'Prefer actions or statements': 'End on an action or statement rather than a question.',
    'Question when it fits': 'A closing question is fine when it fits naturally.',
    'Leave an opening for the player': 'End at a natural point where the player can respond.',
};

export function renderStyle(style, { playerName = '', cues = [], noLength = false } = {}) {
    if (!style?.enabled) return '';
    const lines = [];
    if (style.min && style.max && !noLength) lines.push(`Length: about ${style.min}–${style.max} words${style.pmin && style.pmax ? ` in ${style.pmin}–${style.pmax} paragraphs` : ''}.`);
    lines.push(`Dialogue: roughly ${style.dialogue}% of the reply is spoken dialogue.`);
    lines.push(DESC[style.description], EMO[style.emotion], PACE[style.pace], INIT[style.initiative], END[style.ending]);
    if (style.guardPlayer && playerName) lines.push(`Never write ${playerName}'s actions, dialogue, thoughts or decisions; only react to what ${playerName} has done.`);
    // v0.46.1: models take a player's joke as a real proposal and then defer to it ("your call").
    if (playerName) lines.push(`Read ${playerName}'s tone. A joke, a tease or a deliberately absurd suggestion (for example one that breaks a rule a character just set) gets a reaction as a joke: a laugh, a groan, a roast, a comeback. Nobody adopts it as a real plan or option unless ${playerName} shows they mean it. On decisions they share, characters keep their own opinions instead of handing the choice to ${playerName}.`);
    // v0.65.1: a guest "remembered" something nobody said ("she said last night…"), and read titles off a screen, then asked to hear them.
    lines.push('Continuity: a character refers back to something said or done only if it happened in this chat or is in the story notes. Never invent an earlier conversation or quote someone saying what they never said. Keep each moment in order: what a character has just seen, read or heard, they do not ask for again as if it were new.');
    // v0.70.6: a model tic that kept coming back in play ("That's not nothing. That's a whole day").
    lines.push('Say what something is, plainly: no "it\'s not X, it\'s Y" or "that\'s not nothing, that\'s Y" contrasts that deny what nobody said, and never "not nothing".');
    if (style.avoid?.length) lines.push(`Never use these words or phrases: ${style.avoid.join(', ')}.`);
    if (style.custom) lines.push(style.custom);
    for (const c of cues) lines.push(`Correction: ${c.text}`);
    return `[Reply style]\n${lines.filter(Boolean).join('\n')}`;
}
