// v0.99.34: what everyone has on, for the People app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { wearModel } from '../src/dashboard.js';
import { phoneModel } from '../app/engine.mjs';

function world() {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'wear', title: 'W', version: '1.0.0',
        start: { time: '2026-10-05T09:00', ops: [
            { op: 'place.add', name: 'Harbor View', kind: 'apartment' },
            { op: 'place.add', name: 'Living room', kind: 'room', parent: 'Harbor View' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Living room' },
            { op: 'char.add', name: 'Robin Hale', location: 'Living room' },
            { op: 'item.add', name: 'Sheer black robe', kind: 'garment', wornBy: 'Robin Hale', detail: 'open at the front' },
            { op: 'item.add', name: 'Lace briefs', kind: 'garment', wornBy: 'Robin Hale' },
            { op: 'item.add', name: 'Phone', carriedBy: 'Robin Hale' },
        ] },
    });
}

test('wearModel lists what someone has on, carries, and what shows', () => {
    const s = world();
    const w = wearModel(s, 'robin-hale');
    assert.equal(w.state, 'dressed');
    assert.deepEqual(w.worn.map(i => i.name), ['Sheer black robe', 'Lace briefs']);
    assert.equal(w.worn[0].note, 'open at the front');
    assert.deepEqual(w.carried.map(i => i.name), ['Phone']);
    assert.equal(w.line, 'Sheer black robe, Lace briefs');
    assert.equal(wearModel(s, 'sam-carter').state, 'unknown');
    assert.equal(wearModel(s, 'sam-carter').line, 'nothing recorded');
    for (const i of ['sheer-black-robe', 'lace-briefs']) applyOp(s, { op: 'item.move', item: i, at: 'Living room' }, { src: 'user' });
    const bare = wearModel(s, 'robin-hale');
    assert.equal(bare.state, 'naked');
    assert.ok(bare.bare.includes('chest'));
});

test('the People app lists you first and everyone with what they wear', () => {
    const people = phoneModel(world()).apps.find(a => a.id === 'people').people;
    assert.equal(people[0].you, true);
    assert.equal(people[0].wear.state, 'unknown');
    assert.equal(people[1].wear.line, 'Sheer black robe, Lace briefs');
    assert.equal(people[1].here, true);
});
