// Table games settled by a fair deal instead of by the story model, which tends to let
// the main character win. The player presses a button; the result is fixed in their
// message and in the state, and the story narrates it. The random draw happens once,
// when the button is pressed; the stored result replays identically.

import { diffMinutes } from '../clock.js';
import { charId, fail } from './model.js';

export const GAMES = {
    'draw': 'Five-card draw poker',
    'holdem': "Texas hold'em",
    'high-card': 'High card',
    'dice': 'Dice (two each, high total wins)',
};

const RANKS = '23456789TJQKA';
const SUITS = '♠♥♦♣';
const RANK_NAME = { 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten', 11: 'jack', 12: 'queen', 13: 'king', 14: 'ace' };
const plural = r => (r === 6 ? 'sixes' : `${RANK_NAME[r]}s`);
const label = c => `${c[0] === 'T' ? '10' : c[0]}${c[1]}`;
const val = c => RANKS.indexOf(c[0]) + 2;

/** A random integer in [0, n) from the source (crypto when available). */
function defaultRandom(n) {
    if (globalThis.crypto?.getRandomValues) {
        const a = new Uint32Array(1);
        const lim = Math.floor(0x100000000 / n) * n;
        do globalThis.crypto.getRandomValues(a); while (a[0] >= lim);
        return a[0] % n;
    }
    return Math.floor(Math.random() * n);
}

function shuffled(rand) {
    const d = [];
    for (const r of RANKS) for (const s of SUITS) d.push(r + s);
    for (let i = d.length - 1; i > 0; i--) {
        const j = rand(i + 1);
        [d[i], d[j]] = [d[j], d[i]];
    }
    return d;
}

/** Score five cards: [category, ...tiebreak ranks]; higher compares better. */
export function score5(cards) {
    const v = cards.map(val).sort((a, b) => b - a);
    const flush = cards.every(c => c[1] === cards[0][1]);
    const uniq = [...new Set(v)];
    let straightHigh = 0;
    if (uniq.length === 5) {
        if (v[0] - v[4] === 4) straightHigh = v[0];
        else if (v.join() === '14,5,4,3,2') straightHigh = 5;
    }
    const counts = Object.entries(v.reduce((m, x) => ({ ...m, [x]: (m[x] ?? 0) + 1 }), {}))
        .map(([r, n]) => [Number(r), n]).sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    const byCount = counts.map(c => c[0]);
    if (straightHigh && flush) return [8, straightHigh];
    if (counts[0][1] === 4) return [7, ...byCount];
    if (counts[0][1] === 3 && counts[1][1] === 2) return [6, ...byCount];
    if (flush) return [5, ...v];
    if (straightHigh) return [4, straightHigh];
    if (counts[0][1] === 3) return [3, ...byCount];
    if (counts[0][1] === 2 && counts[1][1] === 2) return [2, ...byCount];
    if (counts[0][1] === 2) return [1, ...byCount];
    return [0, ...v];
}

export function compare(a, b) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
    return 0;
}

export function describe(sc) {
    const [cat, a, b] = sc;
    switch (cat) {
        case 8: return a === 14 ? 'a royal flush' : `a straight flush, ${RANK_NAME[a]} high`;
        case 7: return `four ${plural(a)}`;
        case 6: return `a full house, ${plural(a)} over ${plural(b)}`;
        case 5: return `a flush, ${RANK_NAME[a]} high`;
        case 4: return `a straight, ${RANK_NAME[a]} high`;
        case 3: return `three ${plural(a)}`;
        case 2: return `two pair, ${plural(a)} and ${plural(b)}`;
        case 1: return `a pair of ${plural(a)}`;
        default: return `${RANK_NAME[a]} high`;
    }
}

/** Best five of any number of cards. */
function best(cards) {
    if (cards.length <= 5) return { cards, score: score5(cards) };
    let top = null;
    const n = cards.length;
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
        const five = cards.filter((_, i) => i !== a && i !== b);
        if (five.length !== 5) continue;
        const sc = score5(five);
        if (!top || compare(sc, top.score) > 0) top = { cards: five, score: sc };
    }
    return top;
}

/** Simple draw strategy: keep made hands and four to a flush; otherwise keep pairs or the two highest cards. */
function drawKeep(hand) {
    const sc = score5(hand);
    if ([8, 7, 6, 5, 4].includes(sc[0])) return hand;
    const bySuit = SUITS.split('').map(s => hand.filter(c => c[1] === s)).find(g => g.length === 4);
    if (sc[0] === 0 && bySuit) return bySuit;
    const counts = hand.reduce((m, c) => ({ ...m, [c[0]]: (m[c[0]] ?? 0) + 1 }), {});
    const made = hand.filter(c => counts[c[0]] >= 2);
    if (made.length) return made;
    return [...hand].sort((x, y) => val(y) - val(x)).slice(0, 2);
}

/**
 * Play one hand. players: [{id, name}]. rand(n) → integer in [0, n).
 * Returns {game, players:[{id, name, cards, text, drew?}], board?, winners:[id], summary}.
 */
export function playHand(game, players, rand = defaultRandom) {
    if (!GAMES[game]) fail(`game must be one of: ${Object.keys(GAMES).join(', ')}`);
    if (players.length < 2 || players.length > 8) fail('A hand needs 2 to 8 players');
    const deck = shuffled(rand);
    const deal = n => deck.splice(0, n);
    let rows, board;
    if (game === 'dice') {
        rows = players.map(p => {
            const d = [rand(6) + 1, rand(6) + 1];
            return { ...p, dice: d, score: [d[0] + d[1]], text: `rolls ${d[0]} and ${d[1]} (${d[0] + d[1]})` };
        });
    } else if (game === 'high-card') {
        rows = players.map(p => {
            const [c] = deal(1);
            return { ...p, cards: [c], score: [val(c), SUITS.length - SUITS.indexOf(c[1])], text: `draws the ${label(c)}` };
        });
    } else if (game === 'holdem') {
        const hole = players.map(() => deal(2));
        board = deal(5);
        rows = players.map((p, i) => {
            const b = best([...hole[i], ...board]);
            return { ...p, cards: hole[i], score: b.score, text: `${hole[i].map(label).join(' ')}: ${describe(b.score)}` };
        });
    } else {
        rows = players.map(p => {
            const first = deal(5);
            const keep = drawKeep(first);
            const fresh = deal(5 - keep.length);
            const cards = [...keep, ...fresh];
            const sc = score5(cards);
            return { ...p, cards, drew: fresh.length, score: sc, text: `${describe(sc)} (${cards.map(label).join(' ')}; drew ${fresh.length})` };
        });
    }
    const top = rows.reduce((m, r) => (compare(r.score, m) > 0 ? r.score : m), rows[0].score);
    const winners = rows.filter(r => compare(r.score, top) === 0).map(r => r.id);
    const first = n => n.split(' ')[0];
    const names = rows.filter(r => winners.includes(r.id)).map(r => first(r.name));
    const result = winners.length > 1 ? `${names.join(' and ')} tie and split it` : `${names[0]} wins the hand`;
    const summary = `${GAMES[game]}${board ? ` (board ${board.map(label).join(' ')})` : ''}: ${rows.map(r => `${first(r.name)} ${r.text}`).join('; ')}. ${result}.`;
    return { game, players: rows.map(({ score, ...r }) => r), ...(board ? { board } : {}), winners, summary };
}

/** The line the button puts into the player's message. */
export function handLine(result, stake) {
    return `[Cards dealt by the table, fixed: ${result.summary}${stake ? ` Stake: ${stake}.` : ''}]`;
}

export const GAME_OPS = {
    /** Record a hand the player dealt with the button. Never from automatic tracking. */
    'game.hand'(s, op, ctx) {
        if (ctx.src === 'model') fail('Hands are dealt with the button, not by tracking');
        if (!GAMES[op.game]) fail('Unknown game');
        const summary = String(op.summary ?? '').slice(0, 600);
        if (!summary) fail('Missing summary');
        const winners = [].concat(op.winners ?? []).map(w => charId(s, w));
        // A new evening of games starts a new tally.
        const prev = s.games?.[s.games.length - 1];
        if (!prev || Math.abs(diffMinutes(prev.at, s.clock.now)) > 360) s.gameTally = {};
        (s.games ??= []).push({ at: s.clock.now, game: op.game, summary, winners, stake: op.stake ? String(op.stake).slice(0, 120) : '' });
        if (s.games.length > 20) s.games.splice(0, s.games.length - 20);
        const t = (s.gameTally ??= {});
        for (const w of winners) t[w] = (t[w] ?? 0) + 1;
    },
};

/** For the prompt: the latest hand (for 20 story minutes) and the running tally of hands won. */
export function gameLines(s, minutesSince) {
    const last = s.games?.[s.games.length - 1];
    if (!last || minutesSince(last.at) > 20) return [];
    const tally = Object.entries(s.gameTally ?? {}).map(([id, n]) => `${(s.characters[id]?.name ?? id).split(' ')[0]} ${n}`).join(', ');
    return [
        `- Last hand (dealt fairly, fixed — narrate this outcome, do not change who won): ${last.summary}${last.stake ? ` Stake: ${last.stake}.` : ''}`,
        tally ? `- Hands won tonight so far: ${tally}` : '',
    ].filter(Boolean);
}
