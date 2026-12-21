// v0.81.2: a long time skip: fresh clothes and meals as well as sleep.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';

function base() {
    return buildBase({ format: CAMPAIGN_FORMAT, id: 'skip', title: 'S', version: '1.0.0', start: { time: '2026-10-06T11:00', ops: [
        { op: 'place.add', name: 'Harbor View' },
        { op: 'place.add', name: "Robin's bedroom", parent: 'Harbor View', kind: 'room' },
        { op: 'place.add', name: 'Harbor Gym' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor Gym' },
        { op: 'char.add', name: 'Robin Hale', location: 'Harbor Gym' },
        { op: 'meter.define', id: 'hunger', name: 'Hunger', min: 0, max: 100 },
        { op: 'meter.set', owner: 'Robin Hale', meter: 'hunger', value: 90 },
        { op: 'upkeep.config', rules: [{ meter: 'hunger', after: 300, above: 70, set: 25, awake: true }], sleep: { after: 300, set: {} } },
        { op: 'item.add', name: 'Oatmeal cardigan', kind: 'top', wornBy: 'Robin Hale' },
        { op: 'item.add', name: 'Cat-eye glasses', kind: 'glasses', wornBy: 'Robin Hale' },
    ] } });
}
const ok = (s, op) => { const r = applyOp(s, op, { src: 'user' }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); };

test('v0.81.2: a skip over a night puts yesterday\'s clothes away and keeps glasses on', () => {
    const s = base();
    ok(s, { op: 'clock.set', time: '2026-10-09T18:30' });
    const card = Object.values(s.items).find(i => i.name === 'Oatmeal cardigan');
    const glasses = Object.values(s.items).find(i => i.name === 'Cat-eye glasses');
    assert.deepEqual(card.holder, { type: 'place', ref: 'robin-s-bedroom' });
    assert.equal(glasses.holder.type, 'worn');
    assert.match(s.offscreen.text, /changed clothes/);
});

test('v0.81.2: a skip of days counts meals, not only sleep', () => {
    const s = base();
    ok(s, { op: 'clock.set', time: '2026-10-09T18:30' });
    assert.ok(s.meters['robin-hale'].hunger < 70, `hunger ${s.meters['robin-hale'].hunger}`);
});

test('v0.81.2: an afternoon skip changes nobody\'s clothes', () => {
    const s = base();
    ok(s, { op: 'clock.advance', minutes: 180 });
    assert.equal(Object.values(s.items).find(i => i.name === 'Oatmeal cardigan').holder.type, 'worn');
});

test('v0.81.2: a routine whose hours pass inside a skip counts as done; a low-reading upkeep rule applies', () => {
    const s = base();
    ok(s, { op: 'habit.set', who: 'Robin Hale', what: 'work', perWeek: 5, days: [2, 3, 4, 5, 6], hours: { from: 10, to: 18 } });
    ok(s, { op: 'meter.define', id: 'hygiene', name: 'Hygiene', min: 0, max: 100 });
    ok(s, { op: 'meter.set', owner: 'Robin Hale', meter: 'hygiene', value: 5 });
    ok(s, { op: 'upkeep.config', rules: [{ meter: 'hygiene', after: 1080, below: 60, set: 95, text: 'showered' }] });
    // Tuesday 11:00 to Friday 18:30: Wednesday, Thursday and Friday's hours passed whole.
    ok(s, { op: 'clock.set', time: '2026-10-09T18:30' });
    const h = Object.values(s.habits)[0];
    assert.deepEqual(s.habitLog[h.id], ['2026-10-07T10:00', '2026-10-08T10:00', '2026-10-09T10:00']);
    assert.equal(s.meters['robin-hale'].hygiene, 95);
});

test('v0.84.1: a workday skip counts the routine of someone away from the player, not of someone with them', () => {
    const away = base();
    ok(away, { op: 'habit.set', who: 'Robin Hale', what: 'work', perWeek: 5, days: [2, 3, 4, 5, 6], hours: { from: 10, to: 18 } });
    ok(away, { op: 'clock.set', time: '2026-10-07T09:30' });
    ok(away, { op: 'char.move', char: 'Robin Hale', to: 'Harbor View' }); // she leaves for work
    ok(away, { op: 'clock.set', time: '2026-10-07T18:15' });
    assert.ok(away.habitLog[Object.values(away.habits)[0].id].includes('2026-10-07T10:00'));
    const together = base();
    ok(together, { op: 'habit.set', who: 'Robin Hale', what: 'work', perWeek: 5, days: [2, 3, 4, 5, 6], hours: { from: 10, to: 18 } });
    ok(together, { op: 'clock.set', time: '2026-10-07T09:30' });
    ok(together, { op: 'clock.set', time: '2026-10-07T18:15' }); // she stayed with him all day
    assert.ok(!(together.habitLog?.[Object.values(together.habits)[0].id] ?? []).includes('2026-10-07T10:00'));
});
