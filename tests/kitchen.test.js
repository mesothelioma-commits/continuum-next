import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { applyOp } from '../src/state/ops.js';
import { buildBase } from '../src/campaign.js';
import { gearLines, taskLines, timerLines } from '../src/state/gear.js';
import { renderPrompt } from '../src/render.js';

const pack = JSON.parse(fs.readFileSync(new URL('../packs/kitchen-garden.pack.json', import.meta.url), 'utf8'));
const M = { src: 'model', limits: { maxAdvanceMinutes: 1e9 } };
const U = { src: 'user', limits: { maxAdvanceMinutes: 1e9 } };
function flat() {
    return buildBase({
        format: 'continuum-next/campaign@1', id: 'kitchen-test', title: 'Kitchen test', version: '1.0.0', packs: [pack],
        start: { time: '2026-10-05T09:00:00', ops: [
            { op: 'place.add', name: 'Kitchen', kind: 'room' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Kitchen' },
            { op: 'char.add', name: 'Robin Hale', location: 'Kitchen' },
            { op: 'account.add', name: 'Sam checking', owner: 'Sam Carter', cents: 50000 },
            { op: 'scene.set', location: 'Kitchen' },
            { op: 'item.add', name: 'Herb pots', owner: 'Robin Hale', at: 'Kitchen' },
            { op: 'item.add', name: 'Pantry', at: 'Kitchen' },
            { op: 'gear.fit', item: 'Herb pots', profile: 'herb-pots', stats: { water: 70, health: 90, growth: 40 } },
            { op: 'gear.fit', item: 'Pantry', profile: 'pantry', stats: { groceries: 10, flour: 3, sugar: 1, butter: 2, eggs: 6, milk: 4, yeast: 0 } },
            { op: 'skill.set', who: 'Robin Hale', skill: 'baking', level: 62 },
        ] },
    });
}
const pots = s => Object.values(s.items).find(i => i.name === 'Herb pots').gear.stats;
const pantry = s => Object.values(s.items).find(i => i.name === 'Pantry').gear.stats;

test('herbs dry out, wilt, and recover when watered; they grow while healthy', () => {
    const s = flat();
    assert.ok(applyOp(s, { op: 'clock.advance', minutes: 1440 }, M).ok);
    assert.equal(pots(s).water, 40);
    assert.equal(pots(s).growth, 45);
    assert.ok(applyOp(s, { op: 'clock.advance', minutes: 3 * 1440 }, M).ok);
    assert.equal(pots(s).water, 0);
    assert.ok(pots(s).health < 90, 'dry soil hurts');
    assert.match(gearLines(s, '').join('\n'), /Herb pots.*Soil moisture 0% \(dry soil: needs watering\)/);
    assert.ok(applyOp(s, { op: 'gear.fill', item: 'Herb pots', stat: 'water' }, M).ok);
    assert.equal(pots(s).water, 100);
    const h = pots(s).health;
    assert.ok(applyOp(s, { op: 'clock.advance', minutes: 1440 }, M).ok);
    assert.ok(pots(s).health > h, 'watered: it recovers');
});

test('restocking pays per unit; a job uses ingredients and refuses when there are not enough', () => {
    const s = flat();
    assert.equal(applyOp(s, { op: 'task.do', task: 'bake-bread', who: 'Robin Hale' }, M).ok, false, 'no yeast');
    assert.ok(applyOp(s, { op: 'gear.fill', item: 'Pantry', stat: 'yeast', amount: 3, payFrom: 'Sam Carter' }, M).ok);
    assert.equal(s.accounts['sam-checking'].cents, 50000 - 225);
    assert.ok(applyOp(s, { op: 'task.do', task: 'bake-bread', who: 'Robin Hale' }, M).ok);
    assert.equal(pantry(s).flour, 1.5);
    assert.equal(pantry(s).yeast, 2);
});

test('a job starts its timer: time left, then done, then spoiled', () => {
    const s = flat();
    assert.ok(applyOp(s, { op: 'task.do', task: 'bake-cookies', who: 'Robin Hale' }, M).ok);
    assert.match(timerLines(s).join('\n'), /Cookies in the oven: 12 min left/);
    applyOp(s, { op: 'clock.advance', minutes: 13 }, M);
    assert.match(timerLines(s).join('\n'), /Cookies in the oven: done 1 min ago \(golden at the edges; take them out\); spoils if left more than 3 min longer/);
    applyOp(s, { op: 'clock.advance', minutes: 10 }, M);
    assert.match(timerLines(s).join('\n'), /left too long: burnt on the bottom/);
    assert.ok(applyOp(s, { op: 'timer.stop', what: 'cookies' }, M).ok);
    assert.equal(timerLines(s).length, 0);
    assert.match(renderPrompt((applyOp(s, { op: 'timer.start', what: 'Marinade', minutes: 120 }, M), s), { budget: 20000, recentText: '' }).text, /Timers \(real cooking times.*\n- Marinade: 2 h left/);
});

test('harvest takes growth; ready herbs say so without being asked', () => {
    const s = flat();
    assert.equal(applyOp(s, { op: 'task.do', task: 'harvest', who: 'Robin Hale' }, M).ok, true);
    assert.equal(pots(s).growth, 20);
    applyOp(s, { op: 'gear.set', item: 'Herb pots', stats: { growth: 70 } }, U);
    assert.match(gearLines(s, '').join('\n'), /Growth 70% \(full enough to harvest a good handful\)/);
    assert.match(taskLines(s, 'Robin bakes cookies').join('\n'), /Bake cookies.*Robin \(baking skilled, 62\/100\)/);
});

test('dead herbs are not offered for harvest; an empty staple says none left', () => {
    const s = flat();
    applyOp(s, { op: 'gear.set', item: 'Herb pots', stats: { health: 0, growth: 80 } }, U);
    applyOp(s, { op: 'gear.set', item: 'Pantry', stats: { milk: 0 } }, U);
    const t = gearLines(s, '').join('\n');
    assert.match(t, /Health 0% \(the herbs have died\)/);
    assert.doesNotMatch(t, /harvest/);
    assert.match(t, /Milk 0 cups of 16 \(none left\)/);
});
