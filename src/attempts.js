// Attempts (v0.70): what the player's newest message has other characters do, read as the player's
// attempt rather than as what happened. Each attempt gets the other character's answer from their
// stance and the moment (state/stances.js). Nothing is removed from the message: the reply gets
// the message whole, plus lines saying how the others answer it.
//
// For this reply only; never stored. What really happens is recorded by the tracker afterwards.

import { test as conditionHolds } from './rules.js';
import { NOT_BEFORE, QUESTION, anticipateAct, catalogOf, isNarration, packOptions } from './packs.js';
import { herePlace, playerId } from './state/model.js';
import { willingness } from './state/stances.js';

// Raising it rather than presuming it: a suggestion, an offer, asking.
const ASK = /\b(?:let'?s|how about|what about|would you|could you|can we|could we|should we|do you want|you want to|want to try|wanna|i suggest|suggests?|suggested|i ask|asks?|asked|offers? to|if (?:she|he|they)(?:'d| would)|try something)\b/i;
const QUOTED = /"[^"\n]*"|“[^”\n]*”/g;
const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const clean = t => String(t ?? '').replace(/[’]/g, "'");
const first = (s, id) => String(s.characters[id]?.name ?? id).split(' ')[0];
const NOT_VERB = new Set(['and', 'or', 'but', 'with', 'to', 'from', 'at', 'in', 'on', 'for', 'of', 'the', 'a', 'an', 'too', 'as', 'than', 'who', 'that', 'while', 'when', 'if', 'about', 'like', 'again', 'here', 'there']);

const MONEY_VERB = '(?:pays?|paid|hands? (?:me|him|her|them|over)|gives? (?:me|him|her|them|us)|sends?|sent|transfers?|transferred|lends?|lent|buys?|bought|covers?|covered|venmos?|picks? up the (?:tab|check|bill))';
const MONEY_WORD = /\$\s?\d|\b\d+ (?:dollars|bucks)\b|\b(?:money|cash|paycheck|rent|tab|check|bill|card|savings)\b/i;
const KNOW = '(?:already |suddenly |now |just )?(?:knows|knew|realizes|realized|remembers|remembered|figures out|figured out|finds out|found out|guesses|guessed|can tell|sees through)';
const AGREE = '(?:immediately |happily |finally |instantly |eagerly )?(?:agrees|agreed|says yes|said yes|accepts|accepted|consents|consented|is (?:fine|okay|ok|cool|down) with|doesn\'?t mind|lets me|let me|allows|allowed|goes along)';

/** The sentences that ask (questions and suggestions), and the rest. */
function split(t) {
    const asked = [...t.matchAll(QUESTION)].map(m => m[0]);
    const told = t.replace(QUESTION, ' ');
    const suggest = told.split(/(?<=[.!\n])/).filter(x => ASK.test(x));
    return { asked: [...asked, ...suggest].join('. ').replace(/\?/g, '.'), told: told.split(/(?<=[.!\n])/).filter(x => !ASK.test(x)).join(' ') };
}

/** Where a phrase is said, not negated, in t. */
function says(t, phrase) {
    const p = clean(phrase).toLowerCase().trim();
    if (p.length < 3) return false;
    for (const m of t.toLowerCase().matchAll(new RegExp(`\\b${esc(p).replace(/\s+/g, '\\s+')}\\b`, 'g')))
        if (!NOT_BEFORE.test(t.toLowerCase().slice(Math.max(0, m.index - 40), m.index))) return true;
    return false;
}

/**
 * The attempts in the player's message: [{ kind, who, by, key, label, how, answer, stance,
 * reasons, ... }] plus `general`: the present characters the message narrates doing something.
 * kind: 'act' (a catalog act, position or modifier they have a stance on), 'topic' (any other
 * stance), 'money', 'knowledge', 'agree'.
 */
export function readAttempts(s, chatPacks, playerMsg) {
    const out = { attempts: [], general: [] };
    const msg = clean(playerMsg);
    const p = playerId(s);
    // v0.99.76: where the player is (the scene may name the building they are inside).
    const here = herePlace(s);
    if (!msg.trim() || !p || !here || s.characters[p]?.location !== here) return out;
    const others = Object.values(s.characters).filter(c => c.location === here && c.id !== p).map(c => c.id);
    if (!others.length) return out;
    out.present = others;
    const impaired = id => !!s.capacityWhen && (() => { try { return conditionHolds(s, s.capacityWhen, id); } catch { return false; } })();
    const answer = (who, key, how, words = []) => willingness(s, who, p, key, { how, words, impaired: impaired(who) });
    const seen = new Set();
    const add = a => { const k = `${a.who}|${a.key}`; if (!seen.has(k)) { seen.add(k); out.attempts.push(a); } };

    // Acts from the packs' catalogs: what the message starts with someone, asked or presumed.
    const { asked, told } = split(msg);
    const cat = chatPacks ? catalogOf(chatPacks) : { acts: [], positions: [], mods: [] };
    for (const [how, text] of [['narrate', told], ['ask', asked]]) {
        if (!text.trim() || (!cat.acts.length && !cat.positions.length)) continue;
        const rec = anticipateAct(s, chatPacks, text);
        if (!rec || ![rec.a, rec.b].includes(p)) continue;
        const who = rec.a === p ? rec.b : rec.a;
        const keys = [rec.act && [rec.act, rec.label, 'act'], rec.position && [rec.position.id, rec.position.label, 'position'], ...(rec.mods ?? []).map(m => [m.id, m.label, 'mod'])].filter(Boolean);
        for (const [key, label, part] of keys) {
            const r = answer(who, key, how, [label]);
            // A position or modifier counts only when they have a stance on it; the act always does.
            if (key !== rec.act && r.reasons[0] === 'no recorded stance') continue;
            add({ kind: 'act', part, who, by: p, key, label: label.toLowerCase(), how, ...r });
        }
    }
    // Any other stance whose words the message says, about someone here.
    for (const who of others) {
        const named = new RegExp(`\\b${esc(first(s, who))}\\b`, 'i').test(msg);
        if (!named && others.length > 1) continue;
        for (const st of Object.values(s.stances?.[who] ?? {})) {
            const ways = [st.what, ...(st.words ?? [])];
            const how = ways.some(w => says(asked, w)) ? 'ask' : ways.some(w => says(told, w)) ? 'narrate' : null;
            if (!how) continue;
            add({ kind: st.act ? 'act' : 'topic', who, by: p, key: st.id, label: st.what, how, ...answer(who, st.id, how) });
        }
    }
    // Narration about the others (not their quoted words): money, knowing, agreeing, and anything they do.
    const prose = msg.replace(QUOTED, ' ');
    for (const who of others) {
        const n = esc(first(s, who));
        const m = prose.match(new RegExp(`\\b${n}\\b[^.!?\\n]{0,40}?\\b${MONEY_VERB}\\b([^.!?\\n]{0,60})`, 'i'));
        if (m && MONEY_WORD.test(m[0])) {
            const amount = Number((m[0].match(/\$\s?([\d,]+(?:\.\d\d)?)/)?.[1] ?? m[0].match(/\b(\d+) (?:dollars|bucks)\b/)?.[1] ?? '').replace(/,/g, '')) || null;
            const has = Object.values(s.accounts ?? {}).filter(a => a.owner === who).reduce((t, a) => t + a.cents, 0);
            add({ kind: 'money', who, by: p, key: 'money', label: 'money', how: 'narrate', amount, hasCents: has });
        }
        if (new RegExp(`\\b${n}\\b ${KNOW}\\b`, 'i').test(prose)) add({ kind: 'knowledge', who, by: p, key: 'knowledge', label: 'knowing', how: 'narrate' });
        if (new RegExp(`\\b${n}\\b ${AGREE}\\b`, 'i').test(prose)) add({ kind: 'agree', who, by: p, key: 'agree', label: 'agreeing', how: 'narrate' });
        // Their name as the subject of a clause: "Robin laughs", "and Robin slowly takes off…".
        for (const g of prose.matchAll(new RegExp(`(?:^|[.!?\\n;:*("“]\\s*|,\\s*|\\b(?:and|then|while|as|when|but|so)\\s+)${n}\\s+(?:\\w+ly\\s+)?([a-z]+)\\b`, 'gi'))) {
            if (!NOT_VERB.has(g[1].toLowerCase())) { out.general.push(who); break; }
        }
    }
    return out;
}

const money = c => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/**
 * The lines for the reply. opts.say: how they say no — 'character' (their own way, matched to how
 * strongly they feel), 'gentle' or 'direct'. opts.maybe: 'moment' (a maybe can become yes in the
 * moment), 'talk' (only by talking it over outside the moment: conditions become not now), or
 * 'never' (anything short of yes is no).
 */
export function attemptLines(s, read, { say = 'character', maybe = 'moment', strict = 'hope' } = {}) {
    const lines = [];
    const P = first(s, playerId(s));
    for (const a of read.attempts) {
        const W = first(s, a.who);
        const how = { gentle: 'gently, with warmth', direct: 'plainly and directly' }[say] ?? `in ${W}'s own way`;
        const ans = finalAnswer(a, maybe);
        const raised = a.how === 'ask'
            ? { act: `${P} asks ${W} for ${a.label}`, position: `${P} asks ${W} to try ${a.label}`, mod: `${P} asks ${W} about ${a.label}` }[a.part] ?? `${P} asks ${W} about ${a.label}`
            : { act: `The player's message has ${P} start ${a.label} with ${W}`, position: `The player's message puts ${P} and ${W} into ${a.label}`, mod: `The player's message brings ${a.label} into it with ${W}` }[a.part] ?? `The player's message has ${P} and ${W} go ahead with ${a.label}`;
        const why = a.reasons?.filter(r => !['asked', 'no recorded stance', 'a hard limit', a.stance].includes(r) && !r.startsWith('a firm limit')).map(r => r.replace(/\bthem\b/, P)).join(', ');
        const limit = a.reasons?.find(r => r.startsWith('a firm limit'));
        const feel = a.fixed ? (limit ?? `a hard limit of ${W}'s`) : a.stance && a.stance !== 'neutral' ? `${W} ${a.stance} ${a.label}` : '';
        const ctx = [feel, why].filter(Boolean).join('; ');
        if (a.kind === 'act' || a.kind === 'topic') {
            if (ans === 'yes') continue;
            // Nothing recorded either way: only a clear no (pushing, resentment) needs a line; the
            // general rule below covers the rest, so a first move is never blocked by a cold meter.
            if (a.reasons?.[0] === 'no recorded stance' && ans !== 'no') continue;
            if (ans === 'conditions') lines.push(`${raised}. ${W} is open to it, on ${W}'s terms${ctx ? ` (${ctx})` : ''}: before it goes on, ${W} sets a condition, such as going slow, stopping the moment ${W} says, or something ${W} wants in return. It happens only once ${P} agrees.`);
            else if (ans === 'not now') lines.push(`${raised}. Treat that as ${P} trying, not as something that happened: ${W} is not up for it right now${ctx ? ` (${ctx})` : ''} and says so ${how}, maybe another time or not like this. The scene goes on with something ${W} does want.`);
            else if (a.fixed) lines.push(`${raised}. It does not happen: it is a line ${W} does not cross (${ctx}). ${W} stops it at once, firmly and ${how}, and the scene goes on only if ${P} lets it go.`);
            else lines.push(`${raised}. Treat that as ${P} trying, not as something that happened: ${W} does not want it${ctx ? ` (${ctx})` : ''}. ${W} stops or redirects ${P} ${how}, and the scene goes on with something ${W} does want.`);
        } else if (a.kind === 'money') {
            const short = a.amount && a.hasCents < a.amount * 100;
            lines.push(short
                ? `The player's message has ${W} pay or hand over ${money(a.amount * 100)}, but ${W} has only ${money(a.hasCents)} in ${W}'s accounts: it cannot happen as written. ${W} answers ${how}.`
                : `The player's message has ${W} pay or hand over ${a.amount ? money(a.amount * 100) : 'money'}. That is ${W}'s choice, made only if it fits who ${W} is and what ${W} wants; otherwise ${W} answers ${how}.`);
        } else if (a.kind === 'knowledge') {
            lines.push(`The player's message says ${W} knows or realizes something. ${W} knows only what ${W} has learned in the story or can see now; if it is new to ${W}, ${W} does not know it unless it comes out in this scene.`);
        } else if (a.kind === 'agree') {
            lines.push(`The player's message has ${W} agree to something. Agreeing is ${W}'s call: ${W} says yes only if it fits ${W} and the moment, and otherwise answers ${how}.`);
        }
    }
    // v0.99.76: Firm: every message, whoever it names, with what each of them is like right now.
    if (strict === 'firm' && read.present?.length) { lines.push(firmLine(s, read.present, P)); return lines; }
    const general = [...new Set(read.general)].map(id => first(s, id));
    if (general.length === 1) { const G = general[0]; lines.push(`The player writes only for ${P}. Where the message says what ${G} does, says or feels, take it as ${P}'s hope: ${G} goes along when it fits who ${G} is and how ${G} feels right now, and otherwise reacts in ${G}'s own way.`); }
    else if (general.length) lines.push(`The player writes only for ${P}. Where the message says what ${general.join(' or ')} do, say or feel, take it as ${P}'s hope: they go along when it fits who they are and how they feel right now, and otherwise react in their own way.`);
    return lines;
}


const NEG = ['hard limit', 'strongly dislikes', 'dislikes'];
/** Who they are right now, for the firm rule: mood, what they are doing, and what they do not want. */
export function nowOf(s, id) {
    const c = s.characters[id];
    const st = Object.values(s.stances?.[id] ?? {});
    const by = k => st.filter(x => x.stance === k).map(x => x.what).slice(0, 6);
    const no = [by('hard limit').length ? `never ${by('hard limit').join(', ')}` : '', by('strongly dislikes').length ? `strongly dislikes ${by('strongly dislikes').join(', ')}` : '', by('dislikes').length ? `dislikes ${by('dislikes').join(', ')}` : ''].filter(Boolean);
    const bits = [c.mood ? `feeling ${c.mood}` : '', c.activity || c.posture ? `${c.activity || c.posture}` : '', ...no].filter(Boolean);
    return `${first(s, id)}${bits.length ? ` (${bits.join('; ')})` : ''}`;
}
function firmLine(s, ids, P) {
    const names = ids.map(id => first(s, id));
    const they = names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
    return `The player writes only for ${P}. Whatever the message says ${they} ${names.length === 1 ? 'does, says or feels' : 'do, say or feel'} is what ${P} does and hopes for, not what happened: ${names.length === 1 ? `${names[0]} is` : 'they are'} not bound by it. Decide every action, word and feeling of ${names.length === 1 ? names[0] : 'theirs'} yourself, from who ${names.length === 1 ? names[0] : 'each of them'} is and how they are right now: ${ids.map(id => nowOf(s, id)).join('; ')}. Often they will go along, when it fits them and the moment; when it does not, they answer it in their own way (hesitating, steering elsewhere, saying no, or wanting something first). Lines the message gives them to say are only the gist: they say it in their own words, something else, or nothing. Write ${P}'s own part as the message has it.`;
}

/** The switched-on pack that reads attempts, with its options; null when none is on. */
export function attemptPack(chatPacks) {
    for (const e of Object.values(chatPacks ?? {})) if (e?.on && isNarration(e.pack) && e.pack.attempts) return { pack: e.pack, opts: packOptions(e.pack, e.options) };
    return null;
}

/**
 * For this reply: the lines saying how the others answer the player's message, and the catalog
 * ids they turned down (`refuse`, for sceneNow, so a no is not also narrated as happening).
 * Empty unless a pack with `attempts` is switched on.
 */
export function answerMessage(s, chatPacks, playerMsg) {
    const ap = attemptPack(chatPacks);
    if (!ap) return { lines: [], refuse: new Set() };
    const read = readAttempts(s, chatPacks, playerMsg);
    if (ap.opts.general === false) read.general = [];
    const say = ap.opts.say ?? 'character', maybe = ap.opts.maybe ?? 'moment', strict = ap.opts.strict ?? 'firm';
    if (ap.opts.general === false && strict !== 'firm') read.present = [];
    const lines = attemptLines(s, read, { say, maybe, strict });
    const refuse = new Set(read.attempts.filter(a => a.kind === 'act' && finalAnswer(a, maybe) !== 'yes' && finalAnswer(a, maybe) !== 'conditions').map(a => a.key)
        .flatMap(k => [k, ...Object.values(s.stances ?? {}).flatMap(all => Object.values(all)).filter(st => st.id === k && st.act).map(st => st.act)]));
    return { lines, refuse };
}

/** The answer after the pack's maybe option (as attemptLines applies it). */
export function finalAnswer(a, maybe = 'moment') {
    let ans = a.answer;
    if (ans !== 'yes' && !a.fixed && maybe === 'never') ans = 'no';
    if (ans === 'conditions' && maybe === 'talk') ans = 'not now';
    return ans;
}
