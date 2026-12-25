// v0.99.75: the storyteller's "then and now" line is named so it stops; ordinary talk of the past is not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { THEN_NOW, habitCues } from '../src/tics.js';

const HITS = [
    '"Eight days ago we were strangers to all this. Now look at us," Robin says.',
    '"Two months ago you were eating cereal for dinner over a rent crisis, and now you want a hot tub."',
    '"Six days ago we had a channel and a couch. Now we have a schedule."',
    '"An hour ago I was nervous at the rail, and now I can\'t stop smiling."',
    '"Last month we were splitting a sandwich. Tonight we\'re ordering the whole menu."',
];
const MISSES = [
    '"Two days ago I bought this coat," Robin says, holding it up.',
    '"Now? Right now?" Sam asks.',
    '"We met three years ago at the gym. Want coffee?"',
];

test('v0.99.75: the then-and-now line is recognised; plain mentions of the past are not', () => {
    for (const t of HITS) assert.ok(THEN_NOW.test(t), t);
    for (const t of MISSES) assert.ok(!THEN_NOW.test(t), t);
});

test('v0.99.75: one in the last thirty replies is enough for the cue; none, no cue', () => {
    const plain = Array.from({ length: 29 }, (_, i) => `"Reply ${i}," Robin says.`);
    assert.ok(!habitCues(plain).some(c => /measuring how far/.test(c.text)));
    const cues = habitCues([...plain, HITS[0]]);
    const c = cues.find(x => /measuring how far/.test(x.text));
    assert.ok(c, 'named');
    assert.equal(c.kind, 'repetition');
    assert.match(c.text, /1 of the last 30/);
    assert.ok(!habitCues([HITS[0], ...plain, '"More," Robin says.']).some(x => /measuring how far/.test(x.text)), 'older than 30 replies: dropped');
});
