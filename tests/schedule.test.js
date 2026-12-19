import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';

const base = () => buildBase({
    format: CAMPAIGN_FORMAT, id: 'sched', title: 'S', version: '1.0.0',
    start: { time: '2026-10-05T09:30', ops: [
        { op: 'place.add', name: 'Living room' },
        { op: 'char.add', name: 'Robin', location: 'Living room' },
        { op: 'scene.set', location: 'Living room' },
        { op: 'event.add', id: 'call', title: 'Robin calls the temp agency', at: '2026-10-05T10:00' },
    ] },
});

test('the tracker cannot complete a scheduled event well before its time; syncing the clock first works', () => {
    const s = base();
    const r = applyOp(s, { op: 'event.set', event: 'call', status: 'done' }, { src: 'model' });
    assert.equal(r.ok, false);
    assert.match(r.reason, /scheduled for 10:00, 30 min after the story clock/);
    assert.equal(applyOp(s, { op: 'clock.advance', minutes: 30 }, { src: 'model' }).ok, true);
    assert.equal(applyOp(s, { op: 'event.set', event: 'call', status: 'done' }, { src: 'model' }).ok, true);
    // a hand edit (or approving it from Review) may still mark it done early
    const h = base();
    assert.equal(applyOp(h, { op: 'event.set', event: 'call', status: 'done' }, { src: 'user' }).ok, true);
    // within ten minutes is fine for the tracker
    const n = base();
    applyOp(n, { op: 'clock.advance', minutes: 22 }, { src: 'model' });
    assert.equal(applyOp(n, { op: 'event.set', event: 'call', status: 'done' }, { src: 'model' }).ok, true);
});

test('an event coming up soon gets a pacing reminder in the prompt', () => {
    const t = renderPrompt(base(), { budget: 4000 }).text;
    assert.match(t, /Robin calls the temp agency: .*10:00 AM \(in 30 min\)/);
    assert.match(t, /It is 9:30 AM now\. Scheduled things happen at their time: do not start them early/);
});
