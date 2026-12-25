// v0.99.64: the phone's GPS (a city map from the district layout, pins, prices, going somewhere) and account detail.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { goPlan, gpsModel, openNow, priceRange, tripChoices } from '../src/gps.js';
import { phoneModel } from '../app/engine.mjs';
import { PHONE } from '../app/play.mjs';

const world = () => buildBase({ format: CAMPAIGN_FORMAT, id: 'gps', title: 'GPS', version: '1.0.0', start: { time: '2026-11-07T13:10', ops: [
    { op: 'place.add', name: 'Bayport', kind: 'city' },
    { op: 'place.add', name: 'Old Quay', parent: 'Bayport', kind: 'district' },
    { op: 'place.add', name: 'Hilltop', parent: 'Bayport', kind: 'district' },
    { op: 'place.add', name: 'Harbor View', parent: 'Old Quay', kind: 'apartment' },
    { op: 'place.add', name: 'Living room', parent: 'Harbor View', kind: 'room' },
    { op: 'place.add', name: 'Harbor Gym', parent: 'Hilltop', kind: 'gym', hours: '06–22', detail: 'A busy gym with free weights.' },
    { op: 'place.add', name: 'Corner Bar', parent: 'Old Quay', kind: 'bar', hours: '16–02' },
    { op: 'place.add', name: 'Somewhere Else' },
    { op: 'travel.map', coords: { 'old-quay': [0, 0], hilltop: [3, 4] } },
    { op: 'venue.offer', place: 'Harbor Gym', item: 'Day pass', cents: 1800 },
    { op: 'venue.offer', place: 'Harbor Gym', item: 'Monthly membership', cents: 6900 },
    { op: 'char.add', name: 'Sam Carter', player: true, location: 'Living room', home: 'Harbor View' },
    { op: 'char.add', name: 'Robin Hale', location: 'Living room' },
    { op: 'scene.set', location: 'Living room' },
    { op: 'account.add', id: 'sam', name: 'Sam checking', owner: 'Sam Carter', cents: 50000 },
    { op: 'account.add', id: 'savings', name: 'Joint savings', cents: 100000 },
] } });

test('v0.99.64: hours, open now and price ranges', () => {
    assert.equal(openNow('06–22', '2026-11-07T13:10:00'), true);
    assert.equal(openNow('16–02', '2026-11-07T13:10:00'), false);
    assert.equal(openNow('16–02', '2026-11-08T01:30:00'), true);
    assert.equal(openNow('11 AM–2 PM', '2026-11-07T13:10:00'), true);
    assert.equal(openNow('by appointment', '2026-11-07T13:10:00'), null);
    assert.equal(priceRange({ offers: { a: { item: 'a', cents: 1800 }, b: { item: 'b', cents: 6900 } }, priceLevel: '$$' }).text, '$18 – $69');
    assert.equal(priceRange({ priceLevel: '$$$' }).text, '$$$');
    assert.equal(priceRange({}), null);
});

test('v0.99.64: the map pins places to their districts; rooms and districts are no pins', () => {
    const s = world();
    const g = gpsModel(s);
    const names = g.pins.map(p => p.name);
    assert.deepEqual([...names].sort(), ['Corner Bar', 'Harbor Gym', 'Harbor View']);
    const gym = g.pins.find(p => p.name === 'Harbor Gym');
    assert.equal(gym.district, 'Hilltop');
    assert.equal(gym.price.text, '$18 – $69');
    assert.equal(gym.open, true);
    assert.ok(Math.hypot(gym.x - 3, gym.y - 4) < 0.5);
    assert.ok(g.pins.find(p => p.name === 'Harbor View').here && g.pins.find(p => p.name === 'Harbor View').home);
    assert.deepEqual(g.elsewhere.map(p => p.name), ['Somewhere Else']);
    assert.equal(gpsModel(world()).here.place, 'Living room');
    assert.ok(phoneModel(s).apps.some(a => a.id === 'gps'));
});

test('v0.99.64: going somewhere is a line for the message and the trip it carries', () => {
    const s = world();
    const choices = tripChoices(s, 'harbor-gym');
    assert.deepEqual(choices.map(c => c.by), ['bus', 'rideshare'], 'a walk over an hour is no choice');
    assert.deepEqual(tripChoices(s, 'corner-bar').map(c => c.by), ['walk', 'bus', 'rideshare']);
    assert.ok(choices.find(c => c.by === 'rideshare').cost > 0);
    const r = goPlan(s, { to: 'harbor-gym', by: 'rideshare', with: ['robin-hale'] });
    assert.match(r.line, /^\*Robin and I take a rideshare to Harbor Gym in Hilltop \(about \d+ minutes\)\.\*$/);
    for (const op of r.ops) assert.ok(applyOp(s, op, { src: 'action' }).ok, op.op);
    assert.equal(s.characters['robin-hale'].location, 'harbor-gym');
    assert.equal(s.scene.location, 'harbor-gym');
    assert.ok(s.accounts.sam.cents < 50000, 'the ride is paid');
    assert.match(goPlan(s, { to: 'harbor-gym', by: 'walk' }).error, /already/);
    // From the phone: options, then go (the trip waits for the line).
    const o = PHONE.goOptions(world(), { to: 'corner-bar' });
    assert.deepEqual(o.data.people.map(p => p.name), ['Robin Hale']);
    const g = PHONE.go(world(), { to: 'corner-bar', by: 'walk', with: [] });
    assert.equal(g.dealt, true);
    assert.match(g.line, /^\*I walk to Corner Bar/);
});

test('v0.99.64: the Bank shows each account in full and sets how it grows', () => {
    const s = world();
    const r = PHONE.grow(s, { account: 'savings', growKind: 'savings', apy: '5' });
    for (const op of r.ops) assert.ok(applyOp(s, op, { src: 'user' }).ok);
    assert.equal(s.accounts.savings.growth.apy, 5);
    applyOp(s, { op: 'money.tx', account: 'savings', cents: 2500, memo: 'Deposit' }, { src: 'user' });
    const bank = phoneModel(s).apps.find(a => a.id === 'bank');
    const x = bank.accountInfo.savings;
    assert.equal(x.growth.kind, 'savings');
    assert.equal(x.ledger[0].memo, 'Deposit');
    assert.equal(bank.accountInfo.sam.owner, 'Sam Carter');
    assert.match(PHONE.grow(s, { account: 'savings', growKind: 'gold' }).error, /Pick/);
    const off = PHONE.grow(s, { account: 'savings', growKind: 'off' });
    applyOp(s, off.ops[0], { src: 'user' });
    assert.equal(s.accounts.savings.growth, undefined);
});

test('v0.99.64: a business named by its own words and another word for what it is, is the same place', () => {
    const s = world();
    applyOp(s, { op: 'place.add', name: 'Low Tide Cannabis Co.', parent: 'Old Quay', kind: 'shop' }, { src: 'campaign' });
    assert.ok(applyOp(s, { op: 'char.move', char: 'Robin Hale', to: 'Low Tide Dispensary' }, { src: 'model' }).ok);
    assert.equal(s.characters['robin-hale'].location, 'low-tide-cannabis-co');
    assert.equal(s.places['low-tide-dispensary'], undefined);
    // A plain word place is new, not the gym: "Harbor Bar" keeps "harbor", which no place has as its core alone.
    applyOp(s, { op: 'char.move', char: 'Robin Hale', to: 'The Bar' }, { src: 'model' });
    assert.ok(s.places['the-bar']);
    applyOp(s, { op: 'char.move', char: 'Robin Hale', to: 'Harbor Gym' }, { src: 'model' });
    applyOp(s, { op: 'char.move', char: 'Robin Hale', to: 'Harbor Bar' }, { src: 'model' });
    assert.equal(s.characters['robin-hale'].location, 'harbor-bar', 'a bar is not the gym');
});
