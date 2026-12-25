// v0.99.70: the player can show the people with them a text: a line for the message, and it is read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { showTextLine } from '../src/dashboard.js';

const world = () => buildBase({ format: CAMPAIGN_FORMAT, id: 'ts', title: 'T', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
    { op: 'place.add', name: 'Harbor View' }, { op: 'place.add', name: 'Harbor Gym' },
    { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
    { op: 'char.add', name: 'Robin Hale', location: 'Harbor View' },
    { op: 'char.add', name: 'Alex Moore', location: 'Harbor View' },
    { op: 'char.add', name: 'Jo Park', location: 'Harbor Gym' },
    { op: 'text.add', from: 'Jo Park', to: 'Sam Carter', text: 'Want to see the flat tomorrow at 11?' },
] } });

test('v0.99.70: showing a text names who is there, quotes it, and marks it read', () => {
    const s = world();
    const r = showTextLine(s, 'Jo Park');
    assert.equal(r.line, '*I show Robin and Alex the text from Jo Park:* "Want to see the flat tomorrow at 11?"');
    assert.equal(r.ops.length, 1);
    assert.ok(applyOp(s, { ...r.ops[0] }, { src: 'user' }).ok);
    assert.ok(s.texts.at(-1).read);
    assert.equal(showTextLine(s, 'jo park').ops.length, 0, 'already read: just the line');
    assert.throws(() => showTextLine(s, 'Nobody'), /No text from Nobody/);
});
