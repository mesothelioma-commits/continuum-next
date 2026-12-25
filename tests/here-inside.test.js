// v0.99.72: a scene set to a building the player stands inside means the room they are in;
// a shared bedroom takes back the clothes of both who share it after a night.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { herePlace } from '../src/state/model.js';

const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); };
function base() {
    return buildBase({ format: CAMPAIGN_FORMAT, id: 'hi', title: 'H', version: '1.0.0', start: { time: '2026-10-06T11:00', ops: [
        { op: 'place.add', name: 'Harbor View' },
        { op: 'place.add', name: "Robin and Sam's bedroom", parent: 'Harbor View', kind: 'room' },
        { op: 'place.add', name: 'Harbor Tower' },
        { op: 'place.add', name: 'Tower penthouse', parent: 'Harbor Tower' },
        { op: 'place.add', name: 'Harbor Gym' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor Gym' },
        { op: 'char.add', name: 'Robin Hale', location: 'Harbor Gym' },
        { op: 'upkeep.config', rules: [], sleep: { after: 300, set: {} } },
        { op: 'item.add', name: 'Gray hoodie', kind: 'top', wornBy: 'Sam Carter' },
    ] } });
}

test('v0.99.72: the scene set to the building after a move into its penthouse still means the penthouse', () => {
    const s = base();
    ok(s, { op: 'char.move', char: 'Sam Carter', to: 'Tower penthouse' }, 'model');
    ok(s, { op: 'scene.set', location: 'Harbor Tower', summary: 'A tour' }, 'model');
    assert.equal(herePlace(s), 'tower-penthouse');
    ok(s, { op: 'char.move', char: 'Sam Carter', to: 'Harbor Gym' }, 'model');
    ok(s, { op: 'scene.set', location: 'Harbor Gym' }, 'model');
    assert.equal(herePlace(s), 'harbor-gym');
});

test('v0.99.72: after a night, clothes go back to a bedroom shared by name', () => {
    const s = base();
    ok(s, { op: 'clock.set', time: '2026-10-07T11:00' });
    assert.deepEqual(Object.values(s.items).find(i => i.name === 'Gray hoodie').holder, { type: 'place', ref: 'robin-and-sam-s-bedroom' });
});
