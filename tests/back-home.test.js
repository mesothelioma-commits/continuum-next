// v0.99.54: someone out until a stated time is told as OUT, by name, where the story looks for who is
// around; coming back to the player closes their "back home" event.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';

test('v0.99.54: out until one is said on the Elsewhere line; back home closes the event', () => {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'bh', title: 'BH', version: '1.0.0', start: { time: '2026-11-07T10:00', ops: [
        { op: 'place.add', name: 'Harbor View', kind: 'apartment' },
        { op: 'place.add', name: 'Kitchen', parent: 'Harbor View', kind: 'room' },
        { op: 'place.add', name: 'Balcony', parent: 'Harbor View', kind: 'room' },
        { op: 'place.add', name: 'Downtown', kind: 'town' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Kitchen' },
        { op: 'char.add', name: 'Robin Hale', location: 'Kitchen' },
    ] } });
    const ok = op => { const r = applyOp(s, op, { src: 'model' }); assert.ok(r.ok, `${op.op}: ${r.reason}`); };
    ok({ op: 'char.move', char: 'Robin Hale', to: 'Downtown', activity: 'at the gym' });
    ok({ op: 'event.add', title: 'Robin back home', at: '2026-11-07T13:00' });
    ok({ op: 'clock.advance', minutes: 15 });
    const p = renderPrompt(s, { budget: 20000 }).text;
    assert.match(p, /Robin Hale[^\n]*at the gym[^\n]*OUT until about 1:00 PM/);
    assert.match(p, /Robin is not here and does not walk in/);
    // She comes back early anyway (the story did it): the event closes and the line goes.
    ok({ op: 'char.move', char: 'Robin Hale', to: 'Balcony' });
    assert.equal(Object.values(s.schedule).find(e => e.title === 'Robin back home').status, 'done');
    assert.doesNotMatch(renderPrompt(s, { budget: 20000 }).text, /OUT until/);
});
