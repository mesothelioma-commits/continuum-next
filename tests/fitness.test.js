import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { applyOp } from '../src/state/ops.js';
import { buildBase } from '../src/campaign.js';
import { gearLines, taskLines } from '../src/state/gear.js';

const pack = JSON.parse(fs.readFileSync(new URL('../packs/fitness-outdoors.pack.json', import.meta.url), 'utf8'));
const M = { src: 'model', limits: { maxAdvanceMinutes: 1e9 } };
function flat() {
    return buildBase({
        format: 'continuum-next/campaign@1', id: 'fit-test', title: 'Fitness test', version: '1.0.0', packs: [pack],
        start: { time: '2026-10-05T07:00:00', ops: [
            { op: 'place.add', name: 'Home', kind: 'room' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Home' },
            { op: 'char.add', name: 'Robin Hale', location: 'Home' },
            { op: 'scene.set', location: 'Home' },
            { op: 'meter.define', id: 'energy', name: 'Energy', min: 0, max: 100, rest: 100 },
            { op: 'meter.set', owner: 'Robin Hale', meter: 'energy', value: 90 },
            { op: 'habit.set', id: 'robin-yoga', who: 'Robin Hale', what: 'yoga', perWeek: 5 },
            { op: 'item.add', name: 'Robin\u2019s running shoes', owner: 'Robin Hale', at: 'Home' },
            { op: 'item.add', name: 'Sam\u2019s running shoes', owner: 'Sam Carter', at: 'Home' },
            { op: 'item.add', name: 'Yoga mat', owner: 'Robin Hale', at: 'Home' },
            { op: 'gear.fit', item: 'Robin\u2019s running shoes', profile: 'running-shoes', parts: { cushion: 360 } },
            { op: 'gear.fit', item: 'Sam\u2019s running shoes', profile: 'running-shoes', parts: { cushion: 10 } },
            { op: 'gear.fit', item: 'Yoga mat', profile: 'yoga-mat' },
            { op: 'skill.set', who: 'Robin Hale', skill: 'yoga', level: 70 },
        ] },
    });
}
const m = (s, k) => s.meters['robin-hale'][k];

test('a workout costs energy, builds soreness that fades, and counts the habit', () => {
    const s = flat();
    assert.ok(applyOp(s, { op: 'task.do', task: 'yoga-class', who: 'Robin Hale', outcome: 'good' }, M).ok);
    assert.equal(m(s, 'energy'), 80);
    assert.equal(m(s, 'soreness'), 4);
    assert.equal(s.habitLog['robin-yoga'].length, 1);
    assert.ok(applyOp(s, { op: 'task.do', task: 'long-run', who: 'Robin Hale', outcome: 'botched' }, M).ok);
    assert.equal(m(s, 'soreness'), 49, 'a botch adds extra');
    applyOp(s, { op: 'clock.advance', minutes: 48 * 60 }, M);
    assert.equal(m(s, 'soreness'), 0);
});

test("a run wears the runner's own shoes, by miles", () => {
    const s = flat();
    assert.ok(applyOp(s, { op: 'task.do', task: 'long-run', who: 'Robin Hale' }, M).ok);
    const shoes = Object.values(s.items).filter(i => i.gear?.profile === 'running-shoes');
    assert.equal(shoes.find(i => i.owner === 'robin-hale').gear.parts.cushion.used, 370);
    assert.equal(shoes.find(i => i.owner === 'sam-carter').gear.parts.cushion.used, 10);
    assert.match(gearLines(s, 'Robin laces up for a jog').join('\n'), /Robin\u2019s running shoes.*cushioning/i);
});

test('workout jobs show on workout talk and not on everyday phrases', () => {
    const s = flat();
    assert.match(taskLines(s, 'Robin wants to do yoga before work').join('\n'), /Yoga session.*Robin \(yoga skilled, 70\/100\)/);
    assert.equal(taskLines(s, 'We split the rent and run out of milk; can you lift her bag?').length, 0);
});

test('skills a pack creates stay out of the character line', () => {
    const s = flat();
    assert.equal(s.meterDefs['skill-yoga'].hidden, true);
});
