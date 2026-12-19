import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOp } from '../src/state/ops.js';
import { buildBase } from '../src/campaign.js';
import { screen, sceneTarget } from '../src/extract.js';

function flat() {
    return buildBase({
        format: 'continuum-next/campaign@1', id: 'flat-test', title: 'Flat test', version: '1.0.0',
        start: { time: '2026-10-05T10:00:00', ops: [
            { op: 'place.add', name: 'Flat 2', kind: 'home' },
            { op: 'place.add', name: 'Living room', parent: 'Flat 2' },
            { op: 'place.add', name: 'Robin’s bedroom', parent: 'Flat 2' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Living room' },
            { op: 'char.add', name: 'Robin Hale', location: 'Living room' },
            { op: 'scene.set', location: 'Living room' },
            { op: 'milestone.config', watch: ['first kiss as adults', 'first time together'] },
            { op: 'milestone.add', between: ['Robin', 'Sam'], what: 'held hands and kissed', before: true, when: 'high school' },
        ] },
    });
}

test('a scene made of two existing places stays where the player is; no new place appears', () => {
    const s = flat();
    assert.equal(sceneTarget(s, "Living room / Robin's bedroom doorway"), 'Living room');
    assert.equal(sceneTarget(s, 'Robin’s bedroom and the living room', [{ op: 'char.move', char: 'Sam Carter', to: 'Robin’s bedroom' }]), 'Robin’s bedroom');
    assert.equal(sceneTarget(s, 'Back porch'), 'Back porch', 'a single new place is left alone');
    const n = Object.keys(s.places).length;
    const { keep } = screen([{ op: 'scene.set', location: 'Living room / Robin’s bedroom doorway', summary: 'x' }], { state: s });
    for (const o of keep) applyOp(s, o, { src: 'model', limits: {} });
    assert.equal(Object.keys(s.places).length, n);
});

test('a kiss the tracker did not mark as a first is recorded once; history from before does not count', () => {
    const s = flat();
    const kiss = { op: 'contact.set', a: 'Robin Hale', b: 'Sam Carter', kind: 'kiss', minutes: 1 };
    const first = screen([kiss], { state: s }).keep.filter(o => o.op === 'milestone.add');
    assert.deepEqual(first.map(o => o.what), ['first kiss as adults']);
    assert.ok(applyOp(s, first[0], { src: 'model', limits: {} }).ok);
    assert.equal(screen([kiss], { state: s }).keep.filter(o => o.op === 'milestone.add').length, 0, 'not again');
    assert.equal(screen([kiss, { op: 'milestone.add', between: ['Robin', 'Sam'], what: 'first kiss' }], { state: flat() }).keep.filter(o => o.op === 'milestone.add').length, 1, 'not twice in one answer');
});
