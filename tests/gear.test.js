import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { applyOp } from '../src/state/ops.js';
import { buildBase } from '../src/campaign.js';
import { gearLines, skillLines, tripLines, routeMiles } from '../src/state/gear.js';

const pack = JSON.parse(fs.readFileSync(new URL('../packs/car-workshop.pack.json', import.meta.url), 'utf8'));
const M = { src: 'model', limits: { maxAdvanceMinutes: 1e9 } };
function town() {
    return buildBase({
        format: 'continuum-next/campaign@1', id: 'harbor-test', title: 'Harbor test', version: '1.0.0', packs: [pack],
        start: { time: '2026-10-05T12:00:00', ops: [
            { op: 'place.add', name: 'Harbor Town', kind: 'city' },
            { op: 'place.add', name: 'Docks', kind: 'district', parent: 'Harbor Town' },
            { op: 'place.add', name: 'Hilltop', kind: 'district', parent: 'Harbor Town' },
            { op: 'place.add', name: 'Flat 2', kind: 'home', parent: 'Docks' },
            { op: 'place.add', name: 'Garage', kind: 'parking', parent: 'Flat 2' },
            { op: 'place.add', name: 'Hilltop Market', kind: 'shop', parent: 'Hilltop' },
            { op: 'travel.map', coords: { Docks: [0, 0], Hilltop: [3, 4] }, road: 1.2 },
            { op: 'price.set', item: 'Gas', cents: 500, per: 'each' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Flat 2' },
            { op: 'char.add', name: 'Robin Hale', location: 'Flat 2' },
            { op: 'account.add', name: 'Sam checking', owner: 'Sam Carter', cents: 10000 },
            { op: 'scene.set', location: 'Flat 2' },
            { op: 'item.add', name: 'Old hatchback', owner: 'Sam Carter', at: 'Garage' },
            { op: 'gear.fit', item: 'Old hatchback', profile: 'compact-sedan', stats: { fuel: 2, odometer: 150000 }, parts: { oil: 4996, brakes: 39990 } },
            { op: 'skill.set', who: 'Sam Carter', skill: 'car repair', level: 45 },
        ] },
    });
}

test('a pack brings its gear; driving uses fuel, adds miles, wears parts and parks the car', () => {
    const s = town();
    assert.equal(routeMiles(s, 'flat-2', 'hilltop-market'), 6);
    const r = applyOp(s, { op: 'travel', who: ['Sam Carter', 'Robin Hale'], to: 'Hilltop Market', by: 'Old hatchback' }, M);
    assert.ok(r.ok, r.reason);
    const car = s.items['old-hatchback'];
    assert.equal(car.gear.stats.odometer, 150006);
    assert.equal(car.gear.stats.fuel, 1.76);
    assert.equal(s.characters['robin-hale'].location, 'hilltop-market');
    assert.equal(car.holder.ref, 'hilltop-market');
    assert.ok(car.gear.news.some(n => /maintenance light/.test(n.text)), 'the oil change came due on the way');
    assert.match(gearLines(s, 'they drive home').join('\n'), /Problems: Engine oil and filter: the maintenance light is on.*Fixing it: oil change: shop about \$79, by hand parts about \$42/);
    // Home again: into its own garage.
    applyOp(s, { op: 'travel', who: 'Sam Carter', to: 'Flat 2', by: 'Old hatchback' }, M);
    assert.equal(car.holder.ref, 'garage');
    // Not enough fuel for the trip: refused, nothing changes.
    const before = JSON.stringify(car.gear);
    const no = applyOp(s, { op: 'travel', who: 'Sam Carter', to: 'Hilltop Market', by: 'Old hatchback', miles: 200 }, M);
    assert.match(no.reason, /not enough for 200 mi/);
    assert.equal(JSON.stringify(car.gear), before);
});

test('filling up and fixing by hand cost money, reset the part and practice the skill', () => {
    const s = town();
    assert.ok(applyOp(s, { op: 'gear.fill', item: 'Old hatchback', payFrom: 'Sam Carter' }, M).ok);
    const car = s.items['old-hatchback'];
    assert.equal(car.gear.stats.fuel, 13.2);
    assert.equal(s.accounts['sam-checking'].cents, 10000 - 5600);
    assert.ok(applyOp(s, { op: 'gear.service', item: 'Old hatchback', part: 'oil change', by: 'Sam Carter', payFrom: 'Sam Carter', outcome: 'good' }, M).ok);
    assert.equal(car.gear.parts.oil.used, 0);
    assert.equal(s.accounts['sam-checking'].cents, 10000 - 5600 - 4200);
    assert.ok(s.meters['sam-carter']['skill-car-repair'] > 45);
    assert.match(skillLines(s, 'he changes the oil in the car').join('\n'), /Sam: car repair competent \(4[5-9]\/100\)/);
    assert.equal(applyOp(s, { op: 'skill.set', who: 'Sam Carter', skill: 'car repair', level: 99 }, M).ok, false, 'tracking cannot set a skill');
});

test('a dead battery stops the car until it is fixed; trip times are offered when a place is named', () => {
    const s = town();
    applyOp(s, { op: 'gear.set', item: 'Old hatchback', part: 'battery', failed: true }, M);
    assert.match(applyOp(s, { op: 'travel', who: 'Sam Carter', to: 'Hilltop Market', by: 'Old hatchback' }, M).reason, /cannot be driven: the battery is dead/);
    assert.match(gearLines(s, '').join('\n'), /Battery: the battery is dead/, 'a failure shows even when nobody talks about the car');
    applyOp(s, { op: 'gear.service', item: 'Old hatchback', part: 'battery', by: 'shop' }, M);
    assert.match(tripLines(s, 'shall we drive to Hilltop Market?').join('\n'), /To Hilltop Market: 6 mi; by Old hatchback about \d+ min; bus about \d+ min; walking about 120 min/);
});

test('gear packs: with no reading shown nothing is wrong, and nothing is made up (0.70.4)', async () => {
    const fs = await import('node:fs');
    for (const id of ['car-workshop', 'computers-electronics', 'kitchen-garden', 'photo-video']) {
        const p = JSON.parse(fs.readFileSync(new URL(`../packs/${id}.pack.json`, import.meta.url), 'utf8'));
        assert.equal(p.version, '1.0.1', id);
        assert.match(p.promptNotes, /[Nn]ever make up/, id);
    }
});
