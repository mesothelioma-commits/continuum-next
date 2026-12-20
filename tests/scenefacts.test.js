import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase } from '../src/campaign.js';
import { applyOp, factLive } from '../src/state/ops.js';

test('a scene fact ends for good when the scene moves on, even if the story comes back to that room', () => {
    const s = buildBase({ format: 'continuum-next/campaign@1', id: 'sf', title: 'Scene facts', version: '1.0.0', start: { time: '2026-10-05T21:00', ops: [
        { op: 'place.add', name: 'Harbor View' }, { op: 'place.add', name: 'Harbor Gym' },
        { op: 'char.add', name: 'Sam Carter', player: true }, { op: 'scene.set', location: 'Harbor View' }] } });
    const ok = op => assert.equal(applyOp(s, op).ok, true, JSON.stringify(op));
    ok({ op: 'fact.add', id: 'tonight-rule', text: 'For tonight: anyone can stop at any point.', until: 'scene' });
    const f = s.facts['tonight-rule'];
    assert.equal(factLive(s, f), true);
    ok({ op: 'scene.set', location: 'Harbor Gym' });
    assert.equal(factLive(s, f), false);
    ok({ op: 'clock.advance', minutes: 600 });
    ok({ op: 'scene.set', location: 'Harbor View' });
    assert.equal(factLive(s, f), false);
});

test('a fact whose scene has ended can be recorded again, by hand or by the tracker', () => {
    const s = buildBase({ format: 'continuum-next/campaign@1', id: 'sf2', title: 'Scene facts', version: '1.0.0', start: { time: '2026-10-05T21:00', ops: [
        { op: 'place.add', name: 'Harbor View' }, { op: 'place.add', name: 'Harbor Gym' },
        { op: 'char.add', name: 'Sam Carter', player: true }, { op: 'scene.set', location: 'Harbor View' }] } });
    const text = 'Rule for any night with a guest: everybody gets something, nobody is furniture tonight or later.';
    assert.equal(applyOp(s, { op: 'fact.add', text, until: 'scene' }).ok, true);
    assert.equal(applyOp(s, { op: 'fact.add', text }).ok, false, 'a live copy blocks a duplicate');
    applyOp(s, { op: 'scene.set', location: 'Harbor Gym' });
    const again = applyOp(s, { op: 'fact.add', text }, { src: 'model' });
    assert.equal(again.ok, true, again.reason);
    assert.equal(factLive(s, s.facts[again.id]), true);
});
