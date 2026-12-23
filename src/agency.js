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

// ---------- agency repair (v0.98.8) ----------
// A model that ignores the standing line moves the player anyway; the correction only reaches the
// next reply. So the reply itself is fixed: the check model rewrites just the sentences that moved
// the player, and reply repair swaps them in (undo in the Review tab).

/** The reply's sentences that move the player beyond what the player's own message did. */
export function movesToFix(reply, playerName, pronoun, playerMsg = '') {
    const own = String(playerMsg ?? '').toLowerCase();
    return movesWithVerbs(reply, playerName, pronoun).filter(m => {
        const stem = m.verb.replace(/(?:ies|es|ed|s)$/, '').slice(0, 5);
        return !(stem.length >= 3 && new RegExp(`\\b${esc(stem)}`, 'i').test(own));
    }).map(m => m.text);
}

export const AGENCY_SYSTEM = 'You edit one reply of a story so the player\'s character does only what the player wrote. You change as few words as you can, keep the voice and the explicitness, and answer only with a JSON array.';

/** The prompt that asks for the smallest rewrite of the sentences that moved the player. */
export function agencyFixPrompt(reply, playerName, playerMsg, moves) {
    const p = String(playerName ?? '').split(' ')[0] || 'The player';
    return `${p} is the player's character. Only the player decides what ${p} does, says or thinks.

THE PLAYER'S MESSAGE (everything ${p} does this turn):
${String(playerMsg ?? '').slice(0, 2000)}

THE REPLY:
${reply}

SENTENCES THAT MAY MOVE ${p.toUpperCase()}:
${moves.map(m => `- ${m}`).join('\n')}

For each listed sentence: if ${p} does something there that the player's message did not say (a move, an action, words, a decision), rewrite it so the others act and ${p} does not. What the others do to ${p}, and ${p}'s body reacting without choosing (getting hard, breathing, shivering), is fine and stays. Where a character uses ${p}'s body (his mouth, his hands), write it as that character's move ("she settles onto his mouth"), not as ${p} acting ("the drag of his tongue"). Keep everything else, the same voice and the same explicit words.

Give each change as:
"find": words copied EXACTLY from the reply, 3 to 30 words, appearing there once
"fix": the words to put in their place (may be empty to drop a clause that only moves ${p})

Answer with a JSON array of at most 3 changes, or [] if nothing moves ${p}. Example:
[{"find":"He glances at the lock screen:","fix":"The lock screen lights up:"}]`;
}

/** The rewrite's answer as { find, fix } pairs (unreadable answers give none). */
export function parseAgencyFix(raw) {
    const t = String(raw ?? '');
    const a = t.indexOf('['), b = t.lastIndexOf(']');
    if (a < 0 || b <= a) return [];
    let list;
    try { list = JSON.parse(t.slice(a, b + 1)); } catch { return []; }
    if (!Array.isArray(list)) return [];
    return list.slice(0, 3).filter(x => x && typeof x.find === 'string' && x.find.trim() && typeof x.fix === 'string' && x.find !== x.fix)
        .map(x => ({ find: x.find, fix: x.fix }));
}

const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
