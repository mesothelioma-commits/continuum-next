// The Projects section totals what has been made, so the next shoot is never called the first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';

const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); };

test('videos made so far are counted, posted ones too; nothing is said before the first is made', () => {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'made', title: 'M', version: '1.0.0', start: { time: '2026-10-05T09:15', ops: [
        { op: 'place.add', name: 'Living room' }, { op: 'char.add', name: 'Sam Carter', player: true, location: 'Living room' },
        { op: 'char.add', name: 'Robin Hale', location: 'Living room' }, { op: 'scene.set', location: 'Living room' }] } });
    ok(s, { op: 'outlet.add', id: 'starlight', name: 'STARLIGHT', registered: true, priceCents: 1299 }, 'campaign');
    ok(s, { op: 'project.add', id: 'v1', title: 'Morning one' });
    assert.doesNotMatch(renderPrompt(s, { budget: 8000 }).text, /Made so far/);
    for (const id of ['v1', 'v2', 'v3']) {
        if (id !== 'v1') ok(s, { op: 'project.add', id, title: `Video ${id}` });
        ok(s, { op: 'project.record', project: id, on: true });
        ok(s, { op: 'project.record', project: id, on: false });
    }
    ok(s, { op: 'project.release', project: 'v1', outlet: 'starlight' });
    ok(s, { op: 'project.release', project: 'v2', outlet: 'starlight' });
    ok(s, { op: 'project.add', id: 'v4', title: 'Dawn one' });
    assert.match(renderPrompt(s, { budget: 8000 }).text, /- Made so far: 3 videos \(2 posted\)\. Any shoot still to come is the next one after these, never their first/);
});
