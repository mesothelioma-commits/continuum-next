// v0.99.41: a day-long montage ending at dusk stays that evening; countdowns and weather read right.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { morningSync, partOfDaySync } from '../src/extract.js';

const world = () => buildBase({
    format: CAMPAIGN_FORMAT, id: 'montage', title: 'Montage', version: '1.0.0',
    start: { time: '2026-10-13T09:42', ops: [
        { op: 'place.add', name: 'Flat', kind: 'apartment' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Flat' },
        { op: 'char.add', name: 'Robin Hale', location: 'Flat' },
        { op: 'scene.set', location: 'Flat' },
    ] },
});
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };

test('a montage that opens in the late morning and ends at dusk is not moved to the next morning', () => {
    const s = world();
    const reply = '*Late morning dissolves into a second round. Showers. Dusk finds all three back on the couch.* "Anyone want to watch something dumb on her last night?"';
    const r = morningSync(s, [{ op: 'clock.set', time: '2026-10-13T18:40' }], reply);
    assert.equal(r.note, null);
    assert.equal(r.ops[0].time, '2026-10-13T18:40');
    // Waking up still lands in the morning.
    const w = morningSync(s, [{ op: 'clock.advance', minutes: 14 * 60 }], 'She sleeps through. *She wakes to the alarm.*');
    assert.match(w.note ?? '', /woke in the morning/);
});

test('"we spend the rest of the day" reaches the evening at least', () => {
    const s = world();
    const r = partOfDaySync(s, [{ op: 'clock.advance', minutes: 30 }], '*We spend the rest of the day talking, laughing and smoking.*');
    assert.equal(r.ops[0].op, 'clock.set');
    assert.match(r.ops[0].time, /^2026-10-13T18:00/);
});

test('the next thing on the clock counts down, and old weather is left out', () => {
    const s = world();
    ok(s, { op: 'weather.set', text: 'Sunrise breaking' });
    ok(s, { op: 'event.add', title: 'Drive to the airport', at: '2026-10-13T14:30' });
    let t = renderPrompt(s, { budget: 30000 }).text;
    assert.match(t, /Next on the clock: Drive to the airport at 2:30 PM, 4 h 48 min from now/);
    assert.match(t, /Weather: Sunrise breaking/);
    ok(s, { op: 'clock.advance', minutes: 5 * 60 });
    t = renderPrompt(s, { budget: 30000 }).text;
    assert.doesNotMatch(t, /Sunrise breaking/);
});
