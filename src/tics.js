// v0.86: pet phrases a character keeps coming back to, over a long window of their own replies.
// The model rereads its earlier replies and copies them, so a phrase said now and then
// ("Here's what I'll say about…") spreads to a third of the replies over a few hundred messages,
// too slowly for the recent-replies repetition check to see. Pure: text in, phrases out.

import { speechBy } from './speakers.js';

const QUOTE = /["“”]([^"“”]{1,2000})["“”]/g;
const WORD = /[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu;

// Everyday words: a phrase made only of these is ordinary speech ("I don't know"), never a tic.
const STOP = new Set(`a about after again all also am an and any are as at back be because been before being but by can can't come could did didn't do does doesn't doing don't down even for from get go going gonna got had has have haven't he he'd he's her here him his how i i'd i'll i'm i've if in into is isn't it it'll it's its just know let let's like look make me more much my no not now of off oh okay on one only or other our out over really right said say see she she'd she's so some something still take tell than that that's the their them then there there's these they they're thing think this those though through time to too two up us want was wasn't way we we'll we're were what what's when where which while who why will with won't would wouldn't yeah yes yet you you'd you'll you're your`.split(/\s+/));

// Words that turn into a voice's filler when said again and again.
const FILLER = new Set('proper honestly literally basically genuinely actually obviously absolutely totally seriously anyway darling sweetheart babe lovely brilliant indeed precisely exactly frankly clearly simply quite rather perfect'.split(' '));
// Forms of one filler counted together ("proper" and "properly"); a ban covers each form.
const FORMS = { properly: 'proper', perfectly: 'perfect', precise: 'precisely', exact: 'exactly' };
export const formsOf = w => [w, ...Object.keys(FORMS).filter(k => FORMS[k] === w)];
// A preposition, then a thing: where something is ("in the car", "on the bed"), not how someone talks.
const PREP = new Set('in on at into onto from with by for of over under across behind near around through out off up down'.split(' '));

const norm = t => String(t ?? '').replace(/[‘’]/g, "'").toLowerCase();

/** The spoken lines of a reply, as sentences of lowercase words. */
function sentences(text) {
    const t = String(text ?? '').replace(/[‘’]/g, "'");
    const spoken = [...t.matchAll(QUOTE)].map(m => m[1]);
    return spoken.flatMap(q => q.split(/[.!?;:—–()]+|\s-\s|,\s*(?=(?:and|but|so|or)\b)/))
        .map(x => norm(x).match(WORD) ?? []).filter(w => w.length);
}

const inside = (small, big) => ` ${big} `.includes(` ${small} `);

/**
 * replies: one character's replies, oldest first. Returns [{ phrase, count, of }], most used first.
 * opts: window (replies looked at), min (replies a phrase must be in), share (of the window),
 *       skip (phrases already banned or marked fine: a phrase inside or around one is left out),
 *       names (words never part of a tic: people's names), max.
 */
export function findTics(replies, { window = 50, min = 5, share = 0.1, skip = [], names = [], max = 5 } = {}) {
    const last = replies.slice(-window).filter(r => /["“”]/.test(r ?? ''));
    if (last.length < 10) return [];
    const need = Math.max(min, Math.ceil(share * last.length));
    const nameSet = new Set(names.map(norm).flatMap(n => n.match(WORD) ?? []));
    const count = new Map();
    for (const r of last) {
        const seen = new Set();
        for (const w of sentences(r)) {
            for (const x of w) { const f = FORMS[x] ?? x; if (FILLER.has(f)) seen.add(f); }
            // v0.87: a word said as a whole sentence, again and again ("Right."), is a tic of its own;
            // it needs twice the usual share, so an everyday "Yeah." or "Okay." now and then is not one.
            if (w.length === 1 && !nameSet.has(w[0]) && !FILLER.has(FORMS[w[0]] ?? w[0])) seen.add(`${w[0]}.`);
            for (let n = 3; n <= 6; n++) for (let i = 0; i + n <= w.length; i++) {
                const g = w.slice(i, i + n);
                // Names are not tics; a filler word is counted on its own ("proper", not "do it properly").
                if (g.some(x => nameSet.has(x) || FILLER.has(FORMS[x] ?? x))) continue;
                // Where something is, at the end ("…bags in the car").
                if (n >= 3 && PREP.has(g.at(-3)) && /^(a|an|the|my|your|his|her|their|our)$/.test(g.at(-2))) continue;
                const content = g.filter(x => !STOP.has(x));
                // Mostly everyday words, with one or two of its own: "here's what I'll say".
                if (!content.length || content.length > Math.ceil(n / 2)) continue;
                if (PREP.has(g[0]) && content.length === 1 && !STOP.has(g.at(-1))) continue;
                // A phrase cut off before its noun ("say about the") is the same phrase without it.
                if (/^(a|an|the|my|your|his|her|their|our|this|that|some|i|you|we|he|she|they|it)$/.test(g.at(-1))) continue;
                if (STOP.has(g[0]) && STOP.has(g.at(-1)) && content.length === 1 && n === 3 && !FILLER.has(content[0])) continue;
                seen.add(g.join(' '));
            }
        }
        for (const k of seen) count.set(k, (count.get(k) ?? 0) + 1);
    }
    const skipN = skip.map(x => norm(x).replace(/^["“]|["”]$/g, '').trim()).filter(Boolean);
    let hits = [...count].filter(([k, n]) => n >= (k.endsWith('.') ? need * 2 : need) && !skipN.some(s => inside(s, k) || inside(k, s)))
        .sort((a, b) => b[0].split(' ').length - a[0].split(' ').length || b[1] - a[1]);
    // A shorter phrase inside a longer one that is said nearly as often is the same tic.
    const kept = [];
    for (const [k, n] of hits) if (!kept.some(([K, N]) => inside(k, K) && N >= n * 0.7)) kept.push([k, n]);
    // A longer phrase that only sometimes carries a shorter, much commoner one: keep the shorter.
    const out = kept.filter(([k, n]) => !kept.some(([K, N]) => K !== k && inside(K, k) && N >= n * 1.5));
    return out.sort((a, b) => b[1] - a[1]).slice(0, max).map(([phrase, n]) => ({ phrase, count: n, of: last.length }));
}

// v0.87: gestures the narration keeps giving someone ("her eyebrows go up", "tips her head"):
// the same copying, in the action lines. Only phrases about a part of the body or face.
const BODY = new Set('eyebrow eyebrows brow brows head jaw chin face lip lips mouth eyes eye nose shoulder shoulders nod nods shrug shrugs'.split(' '));
const SMALL = new Set('a an the her his their my your its at to of and with on in up out down over into from'.split(' '));

/** Action lines of a reply (outside quotes), as runs of lowercase words. */
function actions(text) {
    const t = String(text ?? '').replace(/[‘’]/g, "'").replace(QUOTE, ' | ');
    return t.split(/[.!?;:|—–()*"]+|,/).map(x => norm(x).match(WORD) ?? []).filter(w => w.length > 1);
}

/** replies: one character's replies, oldest first. Returns [{ phrase, count, of }] of repeated gestures. */
export function findGestures(replies, { window = 30, min = 5, share = 0.2, names = [], max = 3 } = {}) {
    const last = replies.slice(-window);
    if (last.length < 10) return [];
    const need = Math.max(min, Math.ceil(share * last.length));
    const nameSet = new Set(names.map(norm).flatMap(n => n.match(WORD) ?? []));
    const count = new Map();
    for (const r of last) {
        const seen = new Set();
        for (const w0 of actions(r)) {
            // "Robin's eyebrows" and "her eyebrows" are the same gesture; a bare name drops out.
            const w = w0.map(x => (nameSet.has(x.replace(/'s$/, '')) ? (x.endsWith("'s") ? 'her' : '') : x)).filter(Boolean);
            for (let n = 2; n <= 4; n++) for (let i = 0; i + n <= w.length; i++) {
                const g = w.slice(i, i + n);
                if (!g.some(x => BODY.has(x)) || (SMALL.has(g.at(-1)) && !/^(up|down|out|over)$/.test(g.at(-1)))) continue;
                if ((SMALL.has(g[0]) && g[0] !== 'her' && g[0] !== 'his') || g.filter(x => !SMALL.has(x)).length < 2) continue;
                seen.add(g.join(' '));
            }
        }
        for (const k of seen) count.set(k, (count.get(k) ?? 0) + 1);
    }
    const hits = [...count].filter(([, n]) => n >= need).sort((a, b) => b[0].split(' ').length - a[0].split(' ').length || b[1] - a[1]);
    const kept = [];
    for (const [k, n] of hits) if (!kept.some(([K, N]) => inside(k, K) && N >= n * 0.7)) kept.push([k, n]);
    const out = kept.filter(([k, n]) => !kept.some(([K, N]) => K !== k && inside(K, k) && N >= n * 1.5));
    return out.sort((a, b) => b[1] - a[1]).slice(0, max).map(([phrase, n]) => ({ phrase, count: n, of: last.length }));
}

/** The replies of each character, by the name on the message (oldest first). */
export function repliesBy(chat, isStory = () => true) {
    const by = new Map();
    for (const m of chat ?? []) {
        if (!m || m.is_user || m.is_system || !isStory(m)) continue;
        const k = String(m.name ?? '');
        if (!by.has(k)) by.set(k, []);
        by.get(k).push(m.mes);
    }
    return by;
}

/**
 * The tics of each character the model writes for, from the chat: [{ who, id, name, tics }].
 * A phrase already in their Never list, or marked fine (voice.tic), is not a tic.
 */
export function chatTics(s, chat, isStory = () => true) {
    const chars = Object.values(s.characters ?? {});
    const names = chars.map(c => c.name);
    const out = [];
    // v0.99.60: by who says the line, not the name on the message (the card's): a second lead's pet
    // phrases were counted as the card character's.
    for (const [id, replies] of speechBy(s, chat, isStory)) {
        const c = s.characters?.[id];
        if (!c || c.player) continue;
        const v = s.voices?.[c.id] ?? {};
        const tics = findTics(replies, { names, skip: [...(v.never ?? []), ...(v.ticsOk ?? [])] });
        if (tics.length) out.push({ who: c.name.split(' ')[0], id: c.id, name: c.name, tics });
    }
    return out;
}

/**
 * v0.99.60: one character's jokes and words turning up in another's mouth. A bit listed on someone's
 * voice sheet is theirs: anyone else saying it in their last ten lines is named. And a phrase two
 * characters both keep saying is given to the one who says it most. Returns style cues.
 */
export function sharedBitCues(s, chat, isStory = () => true) {
    const by = speechBy(s, (chat ?? []).slice(-80), isStory);
    const first = id => s.characters?.[id]?.name.split(' ')[0] ?? id;
    const has = (t, b) => new RegExp(`(^|[^\\p{L}])${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'iu').test(norm(t));
    const out = [];
    for (const [owner, v] of Object.entries(s.voices ?? {})) {
        for (const bit of v.bits ?? []) for (const [id, lines] of by) {
            if (id === owner || s.characters?.[id]?.player) continue;
            const n = lines.slice(-10).filter(t => has(t, norm(bit))).length;
            if (n) out.push({ kind: 'repetition', text: `"${bit}" is ${first(owner)}'s bit, but ${first(id)} has said it (in ${n} of ${first(id)}'s last ${Math.min(10, lines.length)} replies). ${first(id)} never says it: ${first(id)} has their own way of putting things.` });
        }
    }
    const names = Object.values(s.characters ?? {}).map(c => c.name);
    const tics = [...by].filter(([id]) => !s.characters?.[id]?.player).map(([id, lines]) => ({ id, tics: findTics(lines, { window: 40, min: 3, share: 0.06, names, max: 12 }) }));
    const owned = new Set(Object.values(s.voices ?? {}).flatMap(v => (v.bits ?? []).map(norm)));
    for (let i = 0; i < tics.length; i++) for (let j = i + 1; j < tics.length; j++) {
        for (const a of tics[i].tics) {
            const b = tics[j].tics.find(x => x.phrase === a.phrase || inside(x.phrase, a.phrase) || inside(a.phrase, x.phrase));
            if (!b || owned.has(a.phrase)) continue;
            const [own, other] = a.count >= b.count ? [tics[i].id, tics[j].id] : [tics[j].id, tics[i].id];
            out.push({ kind: 'repetition', text: `${first(tics[i].id)} and ${first(tics[j].id)} both keep saying "${a.phrase}". It is ${first(own)}'s; ${first(other)} says things another way.` });
        }
    }
    return out.slice(0, 3);
}

// v0.99.60: habits of the storyteller that turn up in every character and every story.
export const STORYTELLER_HABITS = [
    ['leaning in conspiratorially', /\bconspiratorial(?:ly)?\b/i],
    ['a wicked grin or gleam', /\bwicked (?:grin|gleam|glint|smile|look)\b/i],
    ['waggling eyebrows', /\beyebrows? (?:waggl|wiggl)\w*/i],
    ['"and I quote"', /\band I quote\b/i],
    ['a smile at full wattage', /\bfull[- ]wattage\b/i],
    ['barking a laugh', /\bbarks? (?:out )?a laugh\b/i],
    ['"something shifts"', /\bsomething (?:shifts|shifted)\b/i],
];
// v0.99.75: the "then and now" line: "Eight days ago we were strangers to all this. Now look at us",
// "Two months ago you were eating cereal for dinner, and now…". The story kept measuring how far
// everyone had come, in a reply every few, and the spans it counted were often wrong. Seen once in
// the last 30 replies is enough to name it.
const AGO = '(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|a few|a couple of|\\d+|several|thirty|sixty|ninety|a hundred)';
export const THEN_NOW = new RegExp(`\\b(?:${AGO} (?:minutes?|hours?|days?|weeks?|months?|years?) ago|(?:this time )?last (?:week|month|year|spring|summer|fall|autumn|winter)|not (?:so )?long ago|back (?:in|when))\\b[^.!?"”]{0,140}[.!?,;:—–-]+\\s*[^.!?"”]{0,90}?\\b(?:now|today|tonight|and (?:here we are|look at us|look where)|look at us)\\b`, 'i');
export const THEN_NOW_WINDOW = 30;

const ACRONYM = /^(OK|TV|USA|ATM|DIY|ID|PDF|AM|PM|BBC|NHS|UK|US|LA|NYC|OMG|LOL|FBI|CIA|DM|DMS|POV|FAQ|CEO|VIP|SUV|HR|IT)$/;
/** Replies (oldest first) → the storyteller's habits in at least 3 of the last 8, and banned narration words used in the last 3. */
export function habitCues(replies, avoid = []) {
    const last = (replies ?? []).slice(-8);
    const found = STORYTELLER_HABITS.filter(([, re]) => last.filter(r => re.test(r)).length >= 3).map(([label]) => label);
    const shouty = last.filter(r => ([...String(r).matchAll(QUOTE)].map(m => m[1]).join(' ').match(/\b[A-Z]{3,}\b/g) ?? []).filter(w => !ACRONYM.test(w)).length >= 3).length;
    if (shouty >= 4) found.push('ALL-CAPS shouting in dialogue');
    const out = [];
    const thenNow = (replies ?? []).slice(-THEN_NOW_WINDOW).filter(r => THEN_NOW.test(r)).length;
    if (thenNow) out.push({ kind: 'repetition', text: `Recent replies keep measuring how far everyone has come ("Eight days ago we were strangers to all this. Now look at us", "Two months ago you were…, and now…"): ${thenNow} of the last ${Math.min(THEN_NOW_WINDOW, (replies ?? []).length)}. Nobody does that in this reply or the next ones: no comparing then with now, no counting how long ago something was to make a point. Let the moment stand on its own.` });
    if (found.length) out.push({ kind: 'repetition', text: `Habits of the storyteller, not of any character, keep turning up: ${found.join(', ')}. Leave them out for everyone in this reply; each character shows feeling in their own way.` });
    const low = (replies ?? []).slice(-3).join('\n').toLowerCase();
    const used = avoid.filter(p => low.includes(String(p).toLowerCase()));
    if (used.length) out.push({ kind: 'avoid', text: `This story's narration never uses: ${used.map(p => `"${p}"`).join(', ')}. Recent replies did; not again.` });
    return out;
}

/** Style cues for the reply prompt: a phrase a character keeps saying, named so it stops. */
export function ticCues(s, chat, isStory) {
    const chars = Object.values(s.characters ?? {});
    const names = chars.map(c => c.name);
    const gest = [];
    for (const [name, replies] of repliesBy(chat, isStory)) {
        const c = chars.find(x => !x.player && x.name.toLowerCase() === name.toLowerCase());
        const g = c ? findGestures(replies, { names }) : [];
        const who = c?.name.split(' ')[0];
        if (g.length) gest.push({ kind: 'repetition', text: `The narration keeps giving ${who} the same ${g.length > 1 ? 'gestures' : 'gesture'}: ${g.map(x => `"${x.phrase}" (in ${x.count} of ${x.of} recent replies)`).join(', ')}. Leave ${g.length > 1 ? 'them' : 'it'} out of this reply: show ${who}'s reactions some other way, or not at all.` });
    }
    return [...gest, ...chatTics(s, chat, isStory).map(t => {
        const many = t.tics.length > 1;
        return { kind: 'repetition', text: `${t.who} has ${many ? 'pet phrases' : 'a pet phrase'}: ${t.tics.slice(0, 3).map(x => `"${x.phrase}" (in ${x.count} of ${x.of} recent replies)`).join(', ')}. Leave ${many ? 'them' : 'it'} out of this reply and say it another way.` };
    })];
}

/**
 * v0.92: a character whose voice lists tone signs (what their personality looks like in a reply:
 * laughs, teasing, exclamations) is checked over their last four replies. When at most one of them
 * shows it, the closing lines remind the model who they are, with one of their example lines.
 */
export function toneCues(s, chat, isStory = () => true) {
    const out = [];
    const chars = Object.values(s.characters ?? {});
    for (const [name, replies] of repliesBy(chat, isStory)) {
        const c = chars.find(x => !x.player && x.name.toLowerCase() === name.toLowerCase());
        const v = c && s.voices?.[c.id];
        if (!v?.tone?.signs?.length || replies.length < 4) continue;
        const last = replies.slice(-4);
        const who = c.name.split(' ')[0];
        // v0.93.1: the other way too. A model that follows the notes closely overdoes them: the same
        // sign (a giggle) in three of the last four replies turns into filler.
        const over = v.tone.signs.filter(w => w !== '!' && last.filter(r => new RegExp(`(^|[^\\p{L}])${esc(w)}`, 'iu').test(r)).length >= 3);
        if (over.length) {
            const said = over.map(w => SIGN_WORD[w] ?? w).slice(0, 2).join(' and ');
            out.push(`${who}'s last replies have leaned on ${said}. This reply, none of it in the narration: ${who}'s fun comes from what ${who} says and notices, and a quiet or tender beat is ${who} too.`);
            continue;
        }
        const inTone = last.filter(r => { const t = toneScore(r, v.tone); return t.signs >= 2 && t.signs > t.drift; }).length;
        if (inTone > 1) continue;
        const ex = v.examples?.length ? v.examples[replies.length % v.examples.length] : '';
        const manner = String(v.manner ?? '').split(/(?<=[.!?])\s/)[0];
        out.push(`${who}'s last replies have been flatter than ${who} really is${v.home ? ` (usually ${v.home})` : ''}. This reply, write ${who} as ${who}: ${manner}${ex ? ` Like: "${ex}"` : ''}`);
    }
    return out;
}
const SIGN_WORD = { giggl: 'giggling', laugh: 'laughing', grin: 'grinning', squeal: 'squealing', snort: 'snorting', bounc: 'bouncing', wiggle: 'wiggling', tease: 'teasing', teasing: 'teasing' };
/** How many tone signs and drift signs a reply shows ("!" counts exclamations in the speech). */
export function toneScore(text, tone) {
    const t = String(text ?? '');
    const speech = (t.match(/["“][^"”]*["”]/g) ?? []).join(' ');
    const hits = list => (list ?? []).reduce((n, w) => n + (w === '!' ? Math.min(2, (speech.match(/!/g) ?? []).length) : new RegExp(`(^|[^\\p{L}])${esc(w)}`, 'iu').test(t) ? 1 : 0), 0);
    return { signs: hits(tone.signs), drift: hits(tone.drift) };
}

// v0.87.1: the cues name a tic, but a small model copies 45 earlier replies over one line of
// advice. So in the copy of the chat the model reads (never the saved chat), the tics come out of
// the character's earlier replies: no examples left to copy.
const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A reply with the given one-word tics ("right.") and gestures ("her eyebrows go up") taken out. */
export function untic(text, { words = [], gestures = [], name = '', address = [], beats = false, laughs = false } = {}) {
    let out = String(text ?? '');
    const first = String(name).split(' ')[0];
    const parts = out.split(/(["“][^"“”]*["”])/);
    const ws = words.map(w => w.replace(/\.$/, '')).filter(Boolean);
    const gs = gestures.map(g => new RegExp(`\\b${g.split(' ').map(w =>
        w === 'her' || w === 'his' ? `(?:${w}${first ? `|${esc(first)}(?:'|’)s` : ''})`
            : w === 'she' || w === 'he' ? `(?:${w}${first ? `|${esc(first)}` : ''})` : esc(w)).join('[\\s,]+')}\\b`, 'i'));
    for (let i = 0; i < parts.length; i++) {
        let p = parts[i];
        if (i % 2) {
            // Speech: the word as a sentence of its own, or opening a sentence ("Right, but…").
            for (const w of ws) {
                const re = new RegExp(`(^["“]|[.!?…]\\s+)${esc(w)}(?:[.!]+\\s*|\\s*[,—–]\\s*)(\\S?)`, 'gi');
                p = p.replace(re, (m, pre, next) => `${pre}${next ? next.toUpperCase() : ''}`);
            }
            // v0.91.1: "And Sam — before you…": a habit of turning to the other to give a direction.
            for (const a of address) {
                const re = new RegExp(`(^["“]|[.!?…]\\s+)(?:And|So|But|Oh,? and)\\s+${esc(a)}\\s*[—–-]+\\s*(\\S?)`, 'g');
                p = p.replace(re, (m, pre, next) => `${pre}${next ? next.toUpperCase() : ''}`);
            }
            if (/^["“]\s*["”]$/.test(p)) p = '';
        } else if (gs.length || beats || laughs) {
            // Narration: the sentence that carries the gesture (and, v0.91.1, the filler beat "A pause while she…").
            p = p.replace(/[^.!?*\n]*[.!?]+/g, s => (gs.some(re => re.test(s)) || (beats && BEAT.test(s)) || (laughs && LAUGH(first).test(s)) ? '' : s));
        }
        parts[i] = p;
    }
    // Speech that a removed gesture split in two runs on as one line.
    out = parts.join('').replace(/\*\s*\*/g, '').replace(/([.!?…])["”][ \t]+["“](?=\S)/g, '$1 ').replace(/(^|\s)\*[ \t]+(?=\S)/g, '$1*').replace(/[ \t]{2,}/g, ' ')
        .replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return out;
}

const BEAT = /^\s*a (?:short |long |little )?(?:pause|beat)\b/i;
// v0.93.1: a laugh as a sentence of its own, filler ("She giggles." "Sam laughs into his shoulder.").
const LAUGH = (first) => new RegExp(`^\\s*(?:she|he|they${first ? `|${esc(first)}` : ''})\\s+(?:giggles|laughs|snorts|cackles|cracks up)(?:\\s+[\\p{L}'’]+){0,4}\\s*[.!]+\\s*$`, 'iu');
const ADDRESS = (n) => new RegExp(`(?:^|["“]|[.!?…]\\s+)(?:And|So|But|Oh,? and)\\s+${esc(n)}\\s*[—–-]`);

/** The one-word tics and gestures of each character, from the chat: Map name → { words, gestures }. */
export function ticsToStrip(s, chat, isStory = () => true) {
    const chars = Object.values(s?.characters ?? {});
    const names = chars.map(c => c.name);
    const out = new Map();
    for (const [name, replies] of repliesBy(chat, isStory)) {
        const c = chars.find(x => !x.player && x.name.toLowerCase() === name.toLowerCase());
        if (!c) continue;
        const v = s.voices?.[c.id] ?? {};
        const words = findTics(replies, { names, skip: v.ticsOk ?? [], max: 8 }).map(t => t.phrase).filter(p => /^[\p{L}']+\.$/u.test(p));
        // Banned in the voice sheet: "Right." to open a line… (a one-word entry in quotes).
        for (const n of v.never ?? []) { const m = String(n).match(/^["“]([\p{L}']+)[.!]?["”]/u); if (m && !words.includes(`${m[1].toLowerCase()}.`)) words.push(`${m[1].toLowerCase()}.`); }
        // v0.91.1: for the model's copy a lower bar than the cues (one reply in seven, not five).
        const gestures = findGestures(replies, { names, share: 0.15, max: 5 }).map(g => g.phrase);
        const last = replies.slice(-30);
        const often = re => last.length >= 10 && last.filter(r => re.test(r)).length >= Math.max(3, Math.ceil(last.length * 0.1));
        // Turning to someone by name to give a direction ("And Sam — before you…").
        const address = chars.filter(x => x.id !== c.id).map(x => x.name.split(' ')[0]).filter(n => often(ADDRESS(n)));
        // A stage beat as its own line ("A pause while she works through it.") in a third of the replies.
        const beats = last.length >= 10 && last.filter(r => /(^|\n)\s*\*\s*a (?:short |long |little )?(?:pause|beat)\b/i.test(r)).length >= last.length / 3;
        const first = c.name.split(' ')[0];
        const laughs = last.length >= 4 && last.slice(-10).filter(r => r.split(/[*\n]/).some(x => x.split(/(?<=[.!?])\s+/).some(y => LAUGH(first).test(y)))).length >= 3;
        if (words.length || gestures.length || address.length || beats || laughs) out.set(name, { words, gestures, name: c.name, address, beats, laughs });
    }
    return out;
}
