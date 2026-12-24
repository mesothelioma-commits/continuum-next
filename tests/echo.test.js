// v0.99.17: the player's own words, put in someone else's mouth by a reply.
import test from 'node:test';
import assert from 'node:assert/strict';
import { echoSlips } from '../src/echo.js';

const player = 'And yes to everything she asked. I wouldn\'t mind if she was here even more frequently than that, honestly.';
const before = ['"She asked to stay part of things. Sunday visits, flights permitting."'];
const opts = { playerName: 'Sam Carter', pronoun: 'he/him' };

test('a reply that has someone else say what the player just said is caught, to be written again', () => {
    const r = echoSlips(`"Don't leave me out. She said 'more frequently than Sundays' and you lit up."`, player, before, opts);
    assert.equal(r.length, 1);
    assert.equal(r[0].whole, true);
    assert.match(r[0].said, /someone other than Sam \("She said …"\) saying "more frequently than Sundays"/);
    assert.match(r[0].truth, /Sam's own words/);
    assert.equal(echoSlips(`Robin asked, "Could I stay even more frequently than that?"`, player, before, opts).length, 1, 'a named speaker too');
});

test('the player quoted back to himself, words the others said first, and short quotes are fine', () => {
    assert.equal(echoSlips(`"You said 'even more frequently than that' and lit up."`, player, before, opts).length, 0, 'you');
    assert.equal(echoSlips(`"He said 'even more frequently than that', the sweetheart."`, player, before, opts).length, 0, 'his own pronoun');
    assert.equal(echoSlips(`"She said 'Sunday visits, flights permitting' and meant it."`, player, before, opts).length, 0, 'her own earlier words');
    assert.equal(echoSlips(`"She said 'yes' twice."`, player, before, opts).length, 0, 'too short to tell');
    assert.equal(echoSlips(`"She said 'more frequently than Sundays'."`, player, before, { playerName: 'Sam Carter' }).length, 0, 'no pronoun known: pronouns are not judged');
});
