import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { scriptNote } from '../src/state/production.js';

const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };

test('a recording project carries its agreed script into the scene note', () => {
    const s = buildBase({
        format: CAMPAIGN_FORMAT, id: 'film', title: 'Film', version: '1.0.0',
        start: { time: '2026-10-05T20:00', ops: [
            { op: 'place.add', name: 'Flat' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Flat' },
            { op: 'char.add', name: 'Robin Hale', location: 'Flat' },
        ] },
    });
    ok(s, { op: 'project.add', title: 'Night scene', id: 'night' });
    ok(s, { op: 'project.set', project: 'night', script: 'Robin pretends to sleep throughout and never wakes; afterwards Sam slips out.' });
    assert.equal(scriptNote(s), '', 'nothing while the camera is off');
    ok(s, { op: 'project.record', project: 'night', on: true });
    const note = scriptNote(s);
    assert.match(note, /Night scene/);
    assert.match(note, /never wakes/);
    assert.match(note, /including how it ends/);
    ok(s, { op: 'project.record', project: 'night', on: false });
    assert.equal(scriptNote(s), '');
});
