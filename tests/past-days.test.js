// v0.99.40: an agreed plan or a fact tied to a weekday that has passed reads as past, with its date.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt, namedDaysPassed } from '../src/render.js';

const world = () => buildBase({
    format: CAMPAIGN_FORMAT, id: 'pastdays', title: 'Past days', version: '1.0.0',
    start: { time: '2026-10-05T09:00', ops: [
        { op: 'place.add', name: 'Flat', kind: 'apartment' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Flat' },
        { op: 'char.add', name: 'Robin Hale', location: 'Flat' },
        { op: 'scene.set', location: 'Flat' },
    ] },
});
const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };

test('a named weekday passes once its first date after the plan is behind today', () => {
    // 2026-10-08 is a Thursday: the Saturday it names is the 10th.
    assert.equal(namedDaysPassed("before Saturday's meet", '2026-10-08T12:00', '2026-10-10T20:00'), false);
    assert.equal(namedDaysPassed("before Saturday's meet", '2026-10-08T12:00', '2026-10-11T08:00'), true);
    assert.equal(namedDaysPassed('fly home Wednesday', '2026-10-11T12:00', '2026-10-13T08:00'), false);
    assert.equal(namedDaysPassed('no day named', '2026-10-01T12:00', '2026-10-13T08:00'), false);
});

test("an agreed plan for Saturday says so once Saturday has passed, with the day it was made", () => {
    const s = world();
    const { id } = ok(s, { op: 'deal.propose', title: "Talk boundaries before Saturday's meet", by: 'Robin', with: ['Sam'] });
    ok(s, { op: 'deal.respond', deal: id ?? "talk-boundaries-before-saturday-s-meet", who: 'Sam', answer: 'yes' }, 'user');
    let t = renderPrompt(s, { budget: 30000 }).text;
    assert.match(t, /- AGREED: Talk boundaries/);
    ok(s, { op: 'clock.advance', minutes: 7 * 1440 }, 'user');
    t = renderPrompt(s, { budget: 30000 }).text;
    assert.match(t, /- AGREED, and its day has passed[^:]*\(Monday, October 5\): Talk boundaries/);
});

test('a fact naming a weekday says when it was said', () => {
    const s = world();
    ok(s, { op: 'fact.add', text: 'The fan said yes to the Saturday dinner.' });
    ok(s, { op: 'clock.advance', minutes: 2 * 1440 }, 'user');
    assert.match(renderPrompt(s, { budget: 30000 }).text, /Saturday dinner\. \(said Monday, October 5\)/);
});
