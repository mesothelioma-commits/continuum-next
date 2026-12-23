// v0.94: the player's character is the player's: the standing line, and a correction when a reply moves them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { agencyCorrection, agencyLine, playerMoves, playerPronoun } from '../src/agency.js';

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
