// How each character talks: a short voice sheet the reply prompt carries from the first message,
// so the voice holds instead of being corrected after it drifts. Set by the campaign or by hand,
// never by automatic tracking. The style monitor checks replies against the "never" list.

import { charId, fail } from './model.js';

const str = (v, max) => String(v ?? '').trim().slice(0, max);

const list = (v, n = 12, len = 120) => (Array.isArray(v) ? v : String(v ?? '').split(/\s*[;\n]\s*/))
    .map(x => String(x).trim()).filter(Boolean).slice(0, n).map(x => x.slice(0, len));
const FIELDS = ['dialect', 'manner', 'names', 'upset', 'phrases', 'never', 'examples'];

export const VOICE_OPS = {
    /** { who, dialect?, manner?, names?, upset?, phrases?[], never?[], examples?[], clear? } */
    'voice.set'(s, op) {
        const id = charId(s, op.who);
        s.voices ??= {};
        if (op.clear) { delete s.voices[id]; return; }
        const v = { ...(s.voices[id] ?? {}) };
        if (op.dialect != null) v.dialect = str(op.dialect, 60);
        if (op.manner != null) v.manner = str(op.manner, 1000);
        if (op.names != null) v.names = str(op.names, 300);
        if (op.upset != null) v.upset = str(op.upset, 300);
        if (op.phrases != null) v.phrases = list(op.phrases, 10, 80);
        if (op.never != null) v.never = list(op.never, 16, 80);
        if (op.examples != null) v.examples = list(op.examples, 4, 200);
        for (const k of FIELDS) if (v[k] === '' || (Array.isArray(v[k]) && !v[k].length)) delete v[k];
        if (!Object.keys(v).length) fail('A voice needs at least one field');
        s.voices[id] = v;
    },
};

/** The voice sheets of the characters the model writes for (never the player's), present ones first. */
export function voiceLines(s, { max = 3 } = {}) {
    const here = s.scene?.location;
    const chars = Object.values(s.characters ?? {}).filter(c => !c.player && s.voices?.[c.id])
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
export const allAmerican = s => wantsAmerican(s) && !Object.values(s.voices ?? {}).some(v => /british|scottish|irish|welsh|australian|new zealand|\bu\.?k\.?\b|cockney|london/i.test(saysNot(v.dialect)));
export const wantsAmerican = s => Object.values(s.voices ?? {}).some(v => /american|\bu\.?s\.?\b/i.test(v.dialect ?? ''));
