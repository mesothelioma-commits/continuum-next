// v0.99.74: waiting on someone's reply ends when you meet them; it stays open while apart.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { openAwaits } from '../src/state/life.js';

const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${op.op}: ${r.reason}`); };
const world = () => buildBase({ format: CAMPAIGN_FORMAT, id: 'aw', title: 'A', version: '1.0.0', start: { time: '2026-10-05T15:00', ops: [
    { op: 'place.add', name: 'Harbor View' },
    { op: 'place.add', name: 'Harbor Tower' },
    { op: 'place.add', name: 'Tower lobby', parent: 'Harbor Tower', kind: 'room' },
    { op: 'place.add', name: 'Tower roof', parent: 'Harbor Tower', kind: 'outdoor' },
    { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
    { op: 'char.add', name: 'Alex Moore', location: 'Harbor Gym' },
] } });

test('v0.99.74: a wait for a text ends when the two meet, not before', () => {
    const s = world();
    ok(s, { op: 'text.add', from: 'Sam Carter', to: 'Alex Moore', text: 'Yes, tomorrow at 11 works' });
    ok(s, { op: 'await.add', who: 'Sam Carter', from: 'Alex Moore', about: 'the tour tomorrow', at: '2026-10-06T09:00' });
    ok(s, { op: 'char.move', char: 'Alex Moore', to: 'Tower roof' });
    assert.equal(openAwaits(s).length, 1, 'apart: still waiting');
    ok(s, { op: 'char.move', char: 'Sam Carter', to: 'Tower lobby' });
    assert.equal(openAwaits(s).length, 0, 'in the same building: they talk');
    assert.equal(Object.values(s.awaits)[0].how, 'in person');
});
