// v0.99.51: the tracker cannot move someone to nowhere; what someone was doing stays in the room they left.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';

test('v0.99.51: a model move needs a place; a change of room clears the old activity', () => {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'mv', title: 'MV', version: '1.0.0', start: { time: '2026-11-06T22:00', ops: [
        { op: 'place.add', name: 'Harbor View', kind: 'apartment' },
        { op: 'place.add', name: 'Living room', parent: 'Harbor View', kind: 'room' },
        { op: 'place.add', name: 'Kitchen', parent: 'Harbor View', kind: 'room' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Living room' },
        { op: 'char.add', name: 'Robin Hale', location: 'Living room' },
    ] } });
    assert.equal(applyOp(s, { op: 'char.move', char: 'Robin Hale', to: null }, { src: 'model' }).ok, false);
    assert.equal(s.characters['robin-hale'].location, 'living-room');
    assert.ok(applyOp(s, { op: 'char.set', char: 'Robin Hale', activity: 'sleeping' }, { src: 'model' }).ok);
    assert.ok(applyOp(s, { op: 'char.move', char: 'Robin Hale', to: 'Living room', posture: 'curled up' }, { src: 'model' }).ok);
    assert.equal(s.characters['robin-hale'].activity, 'sleeping', 'same room: still asleep');
    assert.ok(applyOp(s, { op: 'char.move', char: 'Robin Hale', to: 'Kitchen', posture: 'standing with a mug' }, { src: 'model' }).ok);
    assert.equal(s.characters['robin-hale'].activity, '');
    assert.ok(applyOp(s, { op: 'char.move', char: 'Robin Hale', to: null }, { src: 'user' }).ok, 'by hand, off the map is allowed');
});

test('v0.99.51: the scene moving everyone with the player clears their old activities too', () => {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'mv2', title: 'MV', version: '1.0.0', start: { time: '2026-11-06T22:00', ops: [
        { op: 'place.add', name: 'Harbor View', kind: 'apartment' },
        { op: 'place.add', name: 'Living room', parent: 'Harbor View', kind: 'room' },
        { op: 'place.add', name: 'Kitchen', parent: 'Harbor View', kind: 'room' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Living room' },
        { op: 'char.add', name: 'Robin Hale', location: 'Living room' },
        { op: 'scene.set', location: 'Living room' },
    ] } });
    assert.ok(applyOp(s, { op: 'char.set', char: 'Robin Hale', activity: 'sleeping' }, { src: 'model' }).ok);
    assert.ok(applyOp(s, { op: 'scene.set', location: 'Kitchen' }, { src: 'model' }).ok);
    assert.equal(s.characters['robin-hale'].location, 'kitchen');
    assert.equal(s.characters['robin-hale'].activity, '');
});
