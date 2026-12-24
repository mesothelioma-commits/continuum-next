// Words the player just said, put in someone else's mouth by the reply (v0.99.17; pure: text in, slips out).
import { sigWords } from './state/words.js';

const SAY = String.raw`(?:said|says|asked|asks|told (?:me|you|us|him|her|them)|wants|wanted|suggested|offered|promised|mentioned)`;
// A quote in double quotes, or in single quotes that open after a space (so "don't" is no quote).
const QUOTE = String.raw`(?:["“]([^"”\n]{6,160})["”]|(?:^|\s)['‘]([^'’\n]{6,160})['’])`;
const REPORTED = new RegExp(String.raw`\b(She|He|They|[A-Z][a-z]+)\s+(?:just\s+|literally\s+|even\s+)?${SAY}\s*[,:]?\s*${QUOTE}`, 'g');
const NOT_NAMES = new Set(['You', 'I', 'We', 'It', 'This', 'That', 'Someone', 'Everyone', 'Nobody']);

/**
 * Reported speech in a reply ("She said 'more frequently than Sundays'") whose words come from the
 * player's latest message and not from the replies before it: the reply gave the player's words to
 * someone else. `pronoun` is the player's ("he/him"); without it only named speakers count.
 * @returns slip.add ops marked whole (the reply is written again rather than patched)
 */
export function echoSlips(reply, playerText, earlierReplies = [], { playerName = '', pronoun = '' } = {}) {
    const mine = sigWords(playerText);
    if (!mine.size || !playerText) return [];
    const theirs = sigWords(earlierReplies.join('\n'));
    const first = String(playerName).split(' ')[0];
    const subject = String(pronoun).split('/')[0].toLowerCase();
    const out = [];
    for (const m of String(reply ?? '').matchAll(REPORTED)) {
        const who = m[1], quote = (m[2] ?? m[3] ?? '').trim();
        if (NOT_NAMES.has(who) || (first && who === first)) continue;
        if (['she', 'he', 'they'].includes(who.toLowerCase()) && (!subject || who.toLowerCase() === subject)) continue;
        const words = [...sigWords(quote)];
        if (words.length < 2) continue;
        const fromPlayer = words.filter(w => mine.has(w));
        if (fromPlayer.length / words.length < 0.5 || !fromPlayer.some(w => !theirs.has(w))) continue;
        const p = first || 'the player';
        const someone = ['She', 'He', 'They'].includes(who) ? `someone other than ${p} ("${who} ${m[0].slice(who.length).trim().split(/\s/)[0]} …")` : who;
        out.push({
            op: 'slip.add',
            said: `the reply has ${someone} saying "${quote.slice(0, 120)}"`,
            truth: `those were ${p}'s own words, in ${p}'s latest message; nobody else said them`,
            whole: true,
            engine: 'echo',
        });
        if (out.length >= 2) break;
    }
    return out;
}
