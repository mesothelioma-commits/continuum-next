// v0.99.61: the clock catches up when the narration says the time, or someone out until a time
// comes back after the player skips ahead ("Eventually Robin walks in").
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { catchUpSync } from '../src/extract.js';

const world = () => buildBase({ format: CAMPAIGN_FORMAT, id: 'cu', title: 'CU', version: '1.0.0', start: { time: '2026-11-07T11:42', ops: [
    { op: 'place.add', name: 'Harbor View', kind: 'apartment' },
    { op: 'place.add', name: 'Living room', parent: 'Harbor View', kind: 'room' },
    { op: 'place.add', name: 'Harbor Gym', kind: 'business' },
    { op: 'char.add', name: 'Sam Carter', player: true, location: 'Living room' },
    { op: 'char.add', name: 'Robin Hale', location: 'Harbor Gym', activity: 'at the gym' },
    { op: 'event.add', title: 'Robin back home', at: '2026-11-07T13:00' },
] } });

test('v0.99.61: "The lock turns at 1:06" moves a clock the tracker left at 12:22', () => {
    const s = world();
    const r = catchUpSync(s, [{ op: 'clock.advance', minutes: 40 }, { op: 'char.move', char: 'Robin Hale', to: 'Living room' }], '*The film rolls on.*\n\nThe lock turns at 1:06.\n\n"Hi," Robin says. "Back by one, like I said, not 3:30."');
    assert.deepEqual(r.ops[0], { op: 'clock.set', time: '2026-11-07T13:06' });
    assert.equal(r.ops.filter(o => o.op === 'clock.advance').length, 0);
    assert.match(r.note, /The narration says 1:06; the clock goes to 1:06 PM instead of 12:22 PM/);
});

test('v0.99.61: "Eventually Robin walks in" goes to her return time; plans and spoken times do not move it', () => {
    const s = world();
    const r = catchUpSync(s, [{ op: 'clock.advance', minutes: 40 }, { op: 'char.move', char: 'Robin Hale', to: 'Living room' }], '*Robin comes through the door.*', 'We watch the film. Eventually Robin walks in');
    assert.deepEqual(r.ops[0], { op: 'clock.set', time: '2026-11-07T13:00' });
    assert.equal(catchUpSync(s, [{ op: 'clock.advance', minutes: 5 }], '*Dinner is booked for 7:30.* "It is 2:15," she says.').note, null);
    assert.equal(catchUpSync(s, [{ op: 'clock.advance', minutes: 40 }, { op: 'char.move', char: 'Robin Hale', to: 'Living room' }], '*Robin comes through the door.*', 'Robin walks in').note, null);
});
