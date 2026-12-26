// v0.99.87: the tracker's sloppy notes are read instead of thrown away.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp, splitPosture, unwrapOne } from '../src/state/ops.js';

const story = () => buildBase({ format: CAMPAIGN_FORMAT, id: 'tn', title: 'TN', version: '1.0.0', start: { time: '2026-11-06T17:00', ops: [
    { op: 'place.add', name: 'Harbor View' },
    { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
    { op: 'char.add', name: 'Robin Hale', location: 'Harbor View' },
] } });

test('v0.99.87: one-item lists where one value is meant are read as that value', () => {
    assert.deepEqual(unwrapOne({ op: 'x', who: ['Sam'], knownBy: ['Sam'] }), { op: 'x', who: 'Sam', knownBy: ['Sam'] });
    const s = story();
    const r = applyOp(s, { op: 'char.set', char: ['Robin Hale'], mood: ['cheerful'] }, { src: 'model' });
    assert.ok(r.ok, r.reason);
    assert.equal(s.characters['robin-hale'].mood, 'cheerful');
});

test('v0.99.87: mood and activity written inside the posture go to their own fields', () => {
    assert.deepEqual(splitPosture({ posture: 'collapsed on his chest, panting; mood: spent, giddy' }), { posture: 'collapsed on his chest, panting', mood: 'spent, giddy' });
    assert.deepEqual(splitPosture({ posture: 'seated on the bed; position: seated; activity: being admired; mood: pleased' }), { posture: 'seated on the bed', activity: 'being admired', mood: 'pleased' });
    assert.deepEqual(splitPosture({ posture: 'standing; mood: calm', mood: 'tired' }), { posture: 'standing', mood: 'tired' }, 'a given mood wins');
    const plain = { posture: 'sitting by the window, mood lighting on' };
    assert.equal(splitPosture(plain), plain);
    const s = story();
    assert.ok(applyOp(s, { op: 'char.set', char: 'Robin Hale', activity: 'reading', mood: 'busy' }, { src: 'model' }).ok);
    assert.ok(applyOp(s, { op: 'char.set', char: 'Robin Hale', posture: 'curled up on the couch; mood: sleepy' }, { src: 'model' }).ok);
    const c = s.characters['robin-hale'];
    assert.equal(c.posture, 'curled up on the couch');
    assert.equal(c.mood, 'sleepy');
});
