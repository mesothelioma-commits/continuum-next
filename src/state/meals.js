// v0.99.91: a meal the story shows lowers hunger, even when tracking forgot to say so.
// In one long chat the tracker lowered hunger 7 times in 1,850 messages, so everyone read as
// "starving" three hours after pancakes and the story model was told so on every turn.

const EAT = /\b(?:ate|eats|eating|eat(?!\s+(?:her|him|you|me|them|us|it|each other|that)\s+out\b)|devour(?:s|ed|ing)?|chew(?:s|ed|ing)?|munch(?:es|ed|ing)?|scarf(?:s|ed|ing)?|wolf(?:s|ed|ing)?\s+down|polish(?:es|ed|ing)?\s+off|dig(?:s|ging)?\s+in|dug\s+in|takes?\s+a\s+bite|took\s+a\s+bite|bites?\s+(?:into|of)|forkful|spoonful|mouthful\s+of)\b/i;
// "Dessert" and "snack" are left out: in this kind of story they are said of people as often as of food.
const MEAL = /\b(?:breakfast|brunch|lunch|dinner|supper|meal|plate|pancakes?|waffles?|eggs|omelet(?:te)?|bacon|toast|pasta|spaghetti|pizza|burgers?|steak|curry|takeout|take-out|noodles|ramen|soup|stew|sandwich(?:es)?|salad|tacos?|burritos?|sushi|roast|risotto|lasagn[ae]|fries|chips|dumplings|stir-?fry|casserole|pie|porridge|oatmeal|cereal|bagels?|croissants?|leftovers|food)\b/i;
const LIGHT = /\b(?:fruit|apples?|bananas?|berries|strawberr(?:y|ies)|grapes|crackers|cookies?|biscuits?|muffins?|popcorn|nuts|almonds|chocolate|candy|granola|cheese|olives|torte|cake|brownies?|slice of)\b/i;
// Not yet, or not really: plans, wishes, questions.
const NOT_NOW = /\b(?:will|won't|'ll|gonna|going to|should|could|would|let's|lets|want(?:s)? to|wanna|plan(?:s|ned)? to|about to|later|tomorrow|tonight|if|haven't|hasn't|didn't|never|before|ago|earlier|yesterday|last night|remember)\b|\?/i;

/** Sentences of `text` that show someone eating now. Exported for tests. */
export function mealSeen(text) {
    let found = null;
    for (const sentence of String(text ?? '').replace(/\s+/g, ' ').split(/(?<=[.!?…])\s+|\n+/)) {
        if (!EAT.test(sentence) || NOT_NOW.test(sentence)) continue;
        if (MEAL.test(sentence)) return 'meal';
        if (LIGHT.test(sentence)) found = 'snack';
    }
    return found;
}

/** meter.add ops lowering hunger for everyone in the scene, when the text shows a meal and `accepted` has none. */
export function mealOps(s, text, accepted = []) {
    if (!s.meterDefs?.hunger) return [];
    if (accepted.some(o => /^meter\.(?:add|set)$/.test(o.op) && o.meter === 'hunger')) return [];
    const kind = mealSeen(text);
    if (!kind) return [];
    const here = s.scene?.location;
    const delta = kind === 'meal' ? -45 : -15;
    return Object.values(s.characters ?? {})
        .filter(c => c.location && c.location === here && typeof s.meters?.[c.id]?.hunger === 'number' && s.meters[c.id].hunger >= 30)
        .map(c => ({ op: 'meter.add', owner: c.name, meter: 'hunger', delta, _kind: kind }));
}
