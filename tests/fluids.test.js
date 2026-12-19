import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOp } from '../src/state/ops.js';
import { emptyState } from '../src/state/model.js';
import { expectedMl, markWet, wetText, fluidNotes } from '../src/state/fluids.js';

const U = { src: 'user', limits: { maxAdvanceMinutes: 1e9 } }, M = { src: 'model', limits: { maxAdvanceMinutes: 1e9 } };
function bed() {
    const s = emptyState();
    s.clock.now = '2026-10-05T23:00:00';
    const go = (op, c = U) => { const r = applyOp(s, op, c); assert.ok(r.ok, `${op.op}: ${r.reason}`); };
    go({ op: 'place.add', name: 'Bedroom', kind: 'room' });
    go({ op: 'char.add', name: 'Robin Hale', location: 'Bedroom' });
    go({ op: 'char.add', name: 'Sam Carter', player: true, location: 'Bedroom' });
    go({ op: 'scene.set', location: 'Bedroom' });
    go({ op: 'fluid.set', who: 'Sam Carter', kind: 'semen', label: 'semen', verb: 'comes', typical: 10, low: 7, high: 15, recoverHours: 24, dryHours: 1.5 });
    go({ op: 'fluid.set', who: 'Robin Hale', kind: 'squirt', label: 'squirt', verb: 'squirts', often: 'every time', typical: 50, low: 20, high: 150, bladder: true, dryHours: 4 });
    return { s, go };
}

test('amounts come from the profile: in range, smaller soon after, more with a full bladder, stated amounts win', () => {
    const { s, go } = bed();
    const first = expectedMl(s, 'sam-carter', 'semen');
    assert.ok(first >= 7 && first <= 15, `first ${first}`);
    go({ op: 'fluid.release', who: 'Sam Carter', kind: 'semen', on: 'Robin Hale', where: 'stomach' }, M);
    assert.equal(s.fluidLog.at(-1).ml, first);
    go({ op: 'clock.advance', minutes: 40 });
    const again = expectedMl(s, 'sam-carter', 'semen');
    assert.ok(again < first && again >= 7 * 0.5, `again ${again}`);
    s.meters['robin-hale'] = { bladder: 0 };
    const empty = expectedMl(s, 'robin-hale', 'squirt');
    s.meters['robin-hale'].bladder = 100;
    assert.ok(expectedMl(s, 'robin-hale', 'squirt') > empty);
    go({ op: 'fluid.release', who: 'Robin Hale', kind: 'squirt', on: 'Bed sheets', ml: 80 }, M);
    assert.equal(s.fluidLog.at(-1).ml, 80);
    assert.throws(() => { const r = applyOp(s, { op: 'fluid.set', who: 'Robin Hale', kind: 'squirt', typical: 5 }, M); if (!r.ok) throw new Error(r.reason); }, /not allowed from automatic tracking/);
});

test('the same spot adds up, dries over time, and says how wet it is', () => {
    const { s, go } = bed();
    go({ op: 'fluid.release', who: 'Robin Hale', kind: 'squirt', on: 'Bed sheets', where: 'middle', ml: 45 }, M);
    go({ op: 'fluid.release', who: 'Robin Hale', kind: 'squirt', on: 'Bed sheets', where: 'middle', ml: 40 }, M);
    const m = Object.values(s.marks).find(x => x.drops);
    assert.equal(m.drops.length, 2);
    assert.match(wetText(s, m), /^soaked, about 85 ml$/);
    go({ op: 'clock.advance', minutes: 120 });
    assert.match(wetText(s, m), /partly dried/);
    go({ op: 'clock.advance', minutes: 180 });
    assert.match(wetText(s, m), /now dried/);
    assert.equal(markWet(s, m).total, 85);
});

test('inside someone it stays inside, then is gone; the scene says what would come out now', () => {
    const { s, go } = bed();
    s.meters['sam-carter'] = { arousal: 95 };
    const notes = fluidNotes(s, new Set(['sam-carter', 'robin-hale']));
    assert.match(notes[0], /^If Sam Carter comes now: about [\d.]+ ml of semen \(/);
    go({ op: 'fluid.release', who: 'Sam Carter', kind: 'semen', on: 'Robin Hale', where: 'inside her' }, M);
    const m = Object.values(s.marks).find(x => x.drops);
    assert.match(wetText(s, m), /ml inside$/);
    go({ op: 'clock.advance', minutes: 60 });
    assert.match(wetText(s, m), /leaking back out/);
    go({ op: 'clock.advance', minutes: 6 * 60 });
    assert.equal(s.marks[m.id], undefined);
});

test('squirt, climax-pee and leak have research-based standard amounts', async () => {
    const { FLUID_REFERENCE } = await import('../src/state/fluids.js');
    const { buildBase } = await import('../src/campaign.js');
    const s = buildBase({ format: 'continuum-next/campaign@1', id: 'fluid-ref', title: 'F', version: '1.0.0', start: { time: '2026-10-05T21:00', ops: [
        { op: 'char.add', name: 'Robin Hale' },
        { op: 'fluid.set', who: 'Robin', kind: 'squirt' },
        { op: 'fluid.set', who: 'Robin', kind: 'climax-pee', typical: 100 },
        { op: 'fluid.set', who: 'Robin', kind: 'leak', typical: 3, low: 1, high: 10 }] } });
    const f = s.fluids['robin-hale'];
    assert.deepEqual([f.squirt.typical, f.squirt.low, f.squirt.high, f.squirt.bladder], [60, 25, 150, true]);
    assert.deepEqual([f['climax-pee'].typical, f['climax-pee'].low, f['climax-pee'].high], [100, 10, 100]);
    assert.deepEqual([f.leak.typical, f.leak.low, f.leak.high], [3, 1, 10]);
    assert.equal(FLUID_REFERENCE.leak.typical, 3);
});
