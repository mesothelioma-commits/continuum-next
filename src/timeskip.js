// Time the player's own message skips ("two hours later", "the movie is over"), read before the
// reply is written. Pure: no SillyTavern, no DOM.
//
// v0.93: the clock used to move only after the reply, when the tracker read both messages. A
// character who picked up the phone at the end of a skipped movie looked at the page as it was
// before it, found nothing, and the model made news up. The skip now counts first.

const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, 'a couple': 2, 'a couple of': 2, 'a few': 3, several: 3, 'half an': 0.5, 'half a': 0.5 };
const N = String.raw`(\d+(?:\.\d+)?|a couple(?: of)?|a few|several|half an?|an?|one|two|three|four|five|six|seven|eight)`;
const UNIT = String.raw`(hours?|hrs?|minutes?|mins?)`;
const num = w => (/^\d/.test(w) ? Number(w) : WORDS[w.toLowerCase()] ?? 1);
const mins = (n, unit) => Math.round(num(n) * (/^h/i.test(unit) ? 60 : 1));

// Something that takes a known while, told as done: "the movie is over", "after working out".
const ACTIVITIES = [
    // v0.99.79: "film" counts only as a thing watched ("the film"); "ready to film" is not a movie.
    { re: /\b(?:movies?|(?:a|the|that|this) films?)\b/i, minutes: 120, what: 'a movie' },
    { re: /\b(\d+|two|three|four|a few|a couple of)?\s*episodes?\b/i, minutes: 45, what: 'an episode', each: true },
    { re: /\bnap(s|ped|ping)?\b/i, minutes: 60, what: 'a nap' },
    { re: /\b(gym|work(?:ing|ed)? out|workout)\b/i, minutes: 90, what: 'the gym' },
    { re: /\byoga\b/i, minutes: 45, what: 'yoga' },
    { re: /\b(run|jog)(s|ning|ged)?\b/i, minutes: 45, what: 'a run' },
    { re: /\b(dinner|lunch|breakfast|meal)\b/i, minutes: 45, what: 'a meal' },
    { re: /\b(shower|bath)\b/i, minutes: 20, what: 'a shower' },
    { re: /\b(shopping|grocer(y|ies))\b/i, minutes: 60, what: 'shopping' },
];
const DONE = /\b(over|ends?|ended|finish(?:es|ed)?|done|afterwards?|after|later|credits|back home|head(?:s|ed)? back|get(?:s)? back|got back|come back|came back|wrap(?:s|ped)? up)\b/i;
const MAX = 12 * 60;
// v0.99.92 (audit TIME-101): a plan, a wish, a condition or a "not" is no time passing ("I'll hit the gym after
// dinner", "if the movie is over by nine", "we didn't finish the episode"). Before, one "after" anywhere made
// every activity in the message count as done.
const NOT_NOW = /\b(will|won't|shall|gonna|going to|'ll|plan(?:s|ning)? to|want(?:s)? to|wanna|would|could|should|might|may|maybe|if|unless|let's|tomorrow|tonight|later today|not|n't|never|before)\b|\?/i;
const sentences = t => t.split(/(?<=[.!?…])\s+|\n+|\*+/).map(x => x.trim()).filter(Boolean);

/**
 * The minutes the player's message skips, or null. Only what the narration tells (speech in quotes
 * is left out: "how about a movie?" is a suggestion). An explicit amount wins; otherwise the
 * activities told as done add up.
 */
export function playerSkip(text) {
    const told = String(text ?? '').replace(/"[^"]*"|“[^”]*”/g, ' ');
    if (!told.trim()) return null;
    // v0.99.79: the phone's skip summary ("Time skipped from … to …") has already moved the clock;
    // its words ("filmed", "the shower set") are not more time on top.
    if (/\btime skipped from\b/i.test(told)) return null;
    const now = sentences(told).filter(x => !NOT_NOW.test(x));
    for (const x of now) {
        const explicit = x.match(new RegExp(String.raw`\b${N}\s+${UNIT}\s+(?:later|pass(?:es|ed)?|go(?:es)? by|went by|go past|of\b)`, 'i'))
            ?? x.match(new RegExp(String.raw`\b(?:after|for)\s+(?:about\s+|around\s+|nearly\s+)?${N}\s+${UNIT}\b`, 'i'));
        if (explicit) {
            const m = mins(explicit[1], explicit[2]);
            return m >= 5 ? { minutes: Math.min(MAX, m), why: explicit[0].trim() } : null;
        }
    }
    const done = now.filter(x => DONE.test(x));
    if (!done.length) return null;
    let total = 0;
    const why = [];
    for (const a of ACTIVITIES) {
        // Counted only where a sentence tells it as done.
        let hit = null;
        for (const x of done) if ((hit = x.match(a.re))) break;
        if (!hit) continue;
        const n = a.each && hit[1] ? num(hit[1]) : 1;
        total += a.minutes * n;
        why.push(a.each && n > 1 ? `${n} episodes` : a.what);
    }
    return total ? { minutes: Math.min(MAX, total), why: why.join(', ') } : null;
}
