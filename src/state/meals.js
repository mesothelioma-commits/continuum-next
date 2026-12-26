// v0.99.91: a meal the story shows lowers hunger, even when tracking forgot to say so.
// In one long chat the tracker lowered hunger 7 times in 1,850 messages, so everyone read as
// "starving" three hours after pancakes and the story model was told so on every turn.
// v0.99.92 (audit STATE-005): only the people who eat. "Sam eats lunch. Lee eats nothing." fed Lee too.

const EAT = /\b(?:ate|eats|eating|eat(?!\s+(?:her|him|you|me|them|us|it|each other|that)\s+out\b)|devour(?:s|ed|ing)?|chew(?:s|ed|ing)?|munch(?:es|ed|ing)?|scarf(?:s|ed|ing)?|wolf(?:s|ed|ing)?\s+down|polish(?:es|ed|ing)?\s+off|dig(?:s|ging)?\s+in|dug\s+in|takes?\s+a\s+bite|took\s+a\s+bite|bites?\s+(?:into|of)|forkful|spoonful|mouthful\s+of)\b/i;
// "Dessert" and "snack" are left out: in this kind of story they are said of people as often as of food.
const MEAL = /\b(?:breakfast|brunch|lunch|dinner|supper|meal|plate|pancakes?|waffles?|eggs|omelet(?:te)?|bacon|toast|pasta|spaghetti|pizza|burgers?|steak|curry|takeout|take-out|noodles|ramen|soup|stew|sandwich(?:es)?|salad|tacos?|burritos?|sushi|roast|risotto|lasagn[ae]|fries|chips|dumplings|stir-?fry|casserole|pie|porridge|oatmeal|cereal|bagels?|croissants?|leftovers|food)\b/i;
const LIGHT = /\b(?:fruit|apples?|bananas?|berries|strawberr(?:y|ies)|grapes|crackers|cookies?|biscuits?|muffins?|popcorn|nuts|almonds|chocolate|candy|granola|cheese|olives|torte|cake|brownies?|slice of)\b/i;
// Not yet, or not really: plans, wishes, questions.
const NOT_NOW = /\b(?:will|won't|'ll|gonna|going to|should|could|would|let's|lets|want(?:s)? to|wanna|plan(?:s|ned)? to|about to|later|tomorrow|tonight|if|haven't|hasn't|didn't|never|before|ago|earlier|yesterday|last night|remember)\b|\?/i;
// Someone who does not eat: "Lee eats nothing", "Lee isn't hungry", "Lee skips breakfast".
const NOT_EATING = /\b(?:eats?|ate|eating)\s+nothing\b|\b(?:does(?:n't| not)|did(?:n't| not)|won't|will not|is(?:n't| not)|wasn't|was not)\s+(?:eat|eating|hungry)\b|\bskip(?:s|ped|ping)?\s+(?:the\s+)?(?:breakfast|brunch|lunch|dinner|supper|the meal|eating)\b|\bpush(?:es|ed)?\s+(?:her|his|their)\s+plate\s+away\b|\bnot hungry\b/i;
const EVERYONE = /\b(?:we|us|they|everyone|everybody|all three|the three of them|the two of them|both of them|the group)\b/i;

const sentencesOf = text => String(text ?? '').replace(/\s+/g, ' ').split(/(?<=[.!?…])\s+|\n+/).filter(Boolean);
const eats = sentence => EAT.test(sentence) && !NOT_NOW.test(sentence) && !NOT_EATING.test(sentence) && (MEAL.test(sentence) || LIGHT.test(sentence));
const kindOf = sentence => (MEAL.test(sentence) ? 'meal' : 'snack');

/** 'meal', 'snack' or null: whether `text` shows anyone eating now. Exported for tests. */
export function mealSeen(text) {
    let found = null;
    for (const s of sentencesOf(text)) if (eats(s)) { if (kindOf(s) === 'meal') return 'meal'; found = 'snack'; }
    return found;
}

const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const nameRe = c => new RegExp(`\\b(?:${[c.name, c.name.split(' ')[0]].filter(n => n.length >= 3).map(esc).join('|')})\\b`, 'i');

/**
 * Who eats, and what, in `parts` ([{ text, user }]: the player's messages and the reply). A sentence's eaters
 * are the people it names before the eating word; "we", "they" or "everyone" is everyone here; the player's
 * own "I" is the player; "she" or "he" is the last person named before it. Anyone a sentence says does not eat
 * is left out of the whole turn.
 */
export function mealEaters(people, parts, playerId) {
    const got = new Map(), skip = new Set();
    for (const { text, user } of parts) {
        let last = null;
        for (const sentence of sentencesOf(text)) {
            const named = people.filter(c => nameRe(c).test(sentence));
            if (NOT_EATING.test(sentence)) {
                const at = sentence.search(NOT_EATING);
                for (const c of named) if (sentence.search(nameRe(c)) < at) skip.add(c.id);
            }
            if (eats(sentence)) {
                const at = sentence.search(EAT), before = sentence.slice(0, at);
                // The subject: the name nearest the eating word, with any joined to it ("Bea and Lee eat").
                const spots = named.map(c => ({ id: c.id, m: [...before.matchAll(new RegExp(nameRe(c).source, 'gi'))].at(-1) })).filter(x => x.m).sort((a, b) => a.m.index - b.m.index);
                let who = [];
                for (let k = spots.length - 1; k >= 0; k--) {
                    const gap = k === spots.length - 1 ? '' : before.slice(spots[k].m.index + spots[k].m[0].length, spots[k + 1].m.index);
                    if (k < spots.length - 1 && !/^\s*(?:,|and|&|, and)\s*$/i.test(gap)) break;
                    who.unshift(spots[k].id);
                }
                if (!who.length && EVERYONE.test(before)) who = people.map(c => c.id);
                if (!who.length && user && /\b(?:I|me|my)\b/.test(before) && playerId) who = [playerId];
                if (!who.length && /\b(?:she|he|her|his)\b/i.test(before) && last) who = [last];
                if (!who.length && !before.trim().replace(/[*"“”]/g, '')) who = last ? [last] : [];
                for (const id of who) if (!got.has(id) || kindOf(sentence) === 'meal') got.set(id, kindOf(sentence));
            }
            if (named.length) last = named.at(-1).id;
        }
    }
    for (const id of skip) got.delete(id);
    return got;
}

/** meter.add ops lowering hunger for those the messages show eating, when `accepted` has none. */
export function mealOps(s, parts, accepted = []) {
    if (!s.meterDefs?.hunger) return [];
    if (accepted.some(o => /^meter\.(?:add|set)$/.test(o.op) && o.meter === 'hunger')) return [];
    if (typeof parts === 'string') parts = [{ text: parts, user: false }];
    const here = s.scene?.location;
    const people = Object.values(s.characters ?? {}).filter(c => c.location && c.location === here && typeof s.meters?.[c.id]?.hunger === 'number');
    const player = people.find(c => c.player)?.id ?? null;
    const out = [];
    for (const [id, kind] of mealEaters(people, parts, player)) {
        if (s.meters[id].hunger < 30) continue;
        out.push({ op: 'meter.add', owner: s.characters[id].name, meter: 'hunger', delta: kind === 'meal' ? -45 : -15, _kind: kind });
    }
    return out;
}
