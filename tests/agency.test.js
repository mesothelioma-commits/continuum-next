// v0.94: the player's character is the player's: the standing line, and a correction when a reply moves them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { agencyCorrection, agencyFixPrompt, agencyLine, movesToFix, parseAgencyFix, playerMoves, playerPronoun } from '../src/agency.js';
import { repairReply } from '../src/repair.js';

const reply = '*She feels his breath first, hot against her thigh where he plants a kiss.* "Oh—" *It takes almost nothing: he tongues up to her clit and circles it once.* *She arches, gasping.*';

test('the moves a reply wrote for the player\'s character are found; perception, states and speech are not moves', () => {
    assert.deepEqual(playerMoves(reply, 'Sam Carter', 'he').length, 2);
    assert.deepEqual(playerMoves('*She looks at Sam. He seems tired, and he is smiling.* "Sam walks too fast," she says.', 'Sam Carter', 'he'), []);
    assert.deepEqual(playerMoves('*Sam pulls her closer. His fingers slide under her shirt.*', 'Sam Carter', 'he').length, 2);
    // No pronoun known: only the name counts (nobody's pronouns are guessed).
    assert.deepEqual(playerMoves('*He pulls her closer.*', 'Sam Carter', null), []);
});

test('a correction quotes the moves, leaving out what the player\'s own message did', () => {
    const fix = agencyCorrection(reply, 'Sam Carter', 'he', '*I duck under the covers and pull her underwear down.*');
    assert.match(fix, /^Correction: the last reply moved Sam \(".*he plants a.*", ".*tongues up to her clit.*"\)\. This reply: only what Sam's message says Sam does/);
    assert.equal(agencyCorrection(reply, 'Sam Carter', 'he', '*I plant a kiss on her thigh and tongue her clit.*'), null);
    assert.equal(agencyCorrection('*Sam walks her to bed.*', 'Sam Carter', 'he', 'ok'), null, 'one move is not enough');
});

test('the standing line, and the pronoun from the cast picks', () => {
    assert.match(agencyLine('Sam Carter'), /^Sam is the player's\. .*Never add Sam's next move, words or thoughts/);
    assert.equal(playerPronoun({ cast: { picks: { player: 'lead' }, values: { 'lead.pronouns': 'she' } } }), 'she');
    assert.equal(playerPronoun({}), null);
});

// v0.98.8: the reply itself is fixed, not only the next one.
test('agency repair: one move beyond the player\'s message is enough; what the message did is not', () => {
    const r = '*His phone buzzes. He glances at the lock screen and grins.* *She leans in to look.*';
    assert.deepEqual(movesToFix(r, 'Sam Carter', 'he', '"Show me."'), ['He glances at the lock screen and grins.']);
    assert.deepEqual(movesToFix(r, 'Sam Carter', 'he', '*I glance at my phone*'), []);
    assert.deepEqual(movesToFix(r, 'Sam Carter', null, ''), []);
});

test('agency repair: the prompt lists the sentences, and the answer becomes exact swaps', () => {
    const r = '*She lowers herself onto him and gasps at the first drag of his tongue through her folds.* "Yes."';
    const moves = movesToFix(r, 'Sam Carter', 'he', '"Have your way with me."');
    assert.equal(moves.length, 1);
    const p = agencyFixPrompt(r, 'Sam Carter', '"Have your way with me."', moves);
    assert.match(p, /THE PLAYER'S MESSAGE[^]*Have your way with me/);
    assert.match(p, /SENTENCES THAT MAY MOVE SAM:\n- She lowers herself/);
    const fixes = parseAgencyFix('ok: [{"find":"gasps at the first drag of his tongue through her folds","fix":"gasps as she settles onto his mouth"},{"find":"x","fix":"x"},{"bad":1}]');
    assert.deepEqual(fixes, [{ find: 'gasps at the first drag of his tongue through her folds', fix: 'gasps as she settles onto his mouth' }]);
    assert.equal(repairReply(r, fixes).text, '*She lowers herself onto him and gasps as she settles onto his mouth.* "Yes."');
    assert.deepEqual(parseAgencyFix('no json'), []);
});
