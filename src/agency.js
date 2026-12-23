// The player's character belongs to the player: the line that says so, and a check of the last
// reply for moves the story wrote for them. Pure: text in, lines out.
//
// v0.94: a model that follows the newest notes closely wrote the player's next moves for them
// ("he tongues up to her clit and circles it once" after a message that stopped at the underwear).

const ACT = String.raw`(?:[a-z]+(?:s|es|ed))`;
// Their body doing something: "his tongue circles", "his fingers slide".
const PART = String.raw`(?:tongue|mouth|lips|hands?|fingers?|fingertips|thumb|palms?|cock|teeth|arms?|hips|knee|weight)`;
// Perception and states are not moves: "he's", "he is", "he seems", "he looks at" stays out of it.
const NOT_MOVES = /^(?:and|or|but|on|in|at|to|as|of|for|with|against|over|still|too|that|which|are|were|have|look|feel|seem|is|was|has|had|does|did|seems|seemed|looks|looked|sounds|sounded|feels|felt|knows|knew|means|meant|wants|wanted|likes|liked|needs|needed|says|said|asks|asked)$/i;

/** The sentences of a reply's narration in which `name` (or their pronoun, when known) acts. */
export function playerMoves(reply, name, pronoun = null) {
    return movesWithVerbs(reply, name, pronoun).map(m => m.text);
}

function movesWithVerbs(reply, name, pronoun) {
    const first = String(name ?? '').split(' ')[0];
    if (!first) return [];
    const narration = String(reply ?? '').replace(/["“][^"”]*["”]/g, ' ').split(/(?<=[.!?])\s+|\n+|\*/).map(s => s.trim()).filter(Boolean);
    // Pronouns are never guessed: without one, only the name counts.
    const pro = { he: 'he', she: 'she', they: 'they' }[String(pronoun ?? '').toLowerCase().split('/')[0]] ?? null;
    const pos = pro && { he: 'his', she: 'her', they: 'their' }[pro];
    const subject = new RegExp(String.raw`\b(?:${esc(first)}${pro ? `|${pro}` : ''})\s+(?:slowly\s+|gently\s+|finally\s+|then\s+|just\s+)?(${ACT})\b`, 'i');
    const part = new RegExp(String.raw`\b(?:${esc(first)}(?:'|’)s${pos ? `|${pos}` : ''})\s+${PART}\s+(?:slowly\s+|gently\s+|then\s+)?([a-z]{3,})\b`, 'i');
    const out = [];
    for (const s of narration) {
        // Watching them in a video or a photo is not the story moving them.
        if (/\b(?:on (?:the )?screen|in the (?:video|clip|footage|photo|picture)|on the (?:laptop|monitor|tv|phone))\b/i.test(s)) continue;
        const m = s.match(subject) ?? s.match(part);
        if (m && !NOT_MOVES.test(m[1]) && !/(?:ly|again|there|here|now)$/i.test(m[1])) out.push({ text: s, verb: m[1].toLowerCase() });
    }
    return out;
}

/** The player's pronoun from the cast picks ({lead.pronouns}), or null. */
export function playerPronoun(state) {
    const slot = state?.cast?.picks?.player;
    return (slot && state.cast.values?.[`${slot}.pronouns`]) || null;
}

/** The standing line: what the reply may and may not do with the player's character. */
export function agencyLine(playerName) {
    const p = String(playerName ?? '').split(' ')[0] || 'The player';
    return `${p} is the player's. Write what the others do, say and feel, and how ${p}'s message lands on them. Never add ${p}'s next move, words or thoughts: ${p}'s hands, mouth and body do only what ${p}'s message says. End on the others, leaving ${p} room to act.`;
}

/** A correction when the last reply moved the player's character beyond their message. */
export function agencyCorrection(lastReply, playerName, pronoun, playerMsg = '') {
    const p = String(playerName ?? '').split(' ')[0];
    const own = String(playerMsg ?? '').toLowerCase();
    // What the player's message itself did may be retold ("he pulls them down" after "I pull them down").
    const moves = movesWithVerbs(lastReply, playerName, pronoun).filter(m => {
        const stem = m.verb.replace(/(?:ies|es|ed|s)$/, '').slice(0, 5);
        return !(stem.length >= 3 && new RegExp(`\\b${esc(stem)}`, 'i').test(own));
    }).map(m => m.text);
    if (moves.length < 2) return null;
    const cut = t => (t.length > 70 ? `${t.slice(0, 70).replace(/\s+\S*$/, '')}…` : t);
    const ex = moves.slice(-2).map(t => `"${cut(t)}"`).join(', ');
    return `Correction: the last reply moved ${p} (${ex}). This reply: only what ${p}'s message says ${p} does; the rest is the others.`;
}

const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
