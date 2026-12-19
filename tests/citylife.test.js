import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOp } from '../src/state/ops.js';
import { emptyState } from '../src/state/model.js';
import { cityLifeLines, lifeNow } from '../src/state/citylife.js';
import { openStatus } from '../src/state/life.js';
import { residentLines } from '../src/state/residents.js';

const ctx = { src: 'user', limits: { maxAdvanceMinutes: 1e9 } };
function town(start = '2026-10-05T09:00:00') {
    const s = emptyState();
    s.clock.now = start;
    s.campaign = { id: 'harbor', title: 'Harbor Nights', world: { id: 'harbor-town', title: 'Harbor Town' } };
    applyOp(s, { op: 'char.add', name: 'Robin Hale' }, ctx);
    applyOp(s, { op: 'char.add', name: 'Sam Carter', player: true }, ctx);
    applyOp(s, { op: 'place.add', name: 'Harbor Town', kind: 'city' }, ctx);
    applyOp(s, { op: 'place.add', name: 'Old Quarter', parent: 'Harbor Town', kind: 'district' }, ctx);
    for (const [n, k] of [['Lamp Bar', 'bar'], ['Clay Studio', 'studio'], ['City Office', 'office'], ['Bayside Diner', 'dining']]) {
        applyOp(s, { op: 'place.add', name: n, parent: 'Old Quarter', kind: k }, ctx);
        applyOp(s, { op: 'place.set', place: n, hours: '10–22' }, ctx);
    }
    for (let i = 0; i < 30; i++) applyOp(s, { op: 'resident.add', name: `Person${String.fromCharCode(65 + i % 26)} Last${i}`, age: 25 + (i % 12), inWorld: true, ...(i === 0 ? { ties: [{ to: 'Robin Hale', text: 'best friend' }] } : {}), ...(i === 1 ? { about: 'Happily married with two kids.' } : {}) }, ctx);
    applyOp(s, { op: 'citylife.start', since: '2026-08-24', trips: ['in the capital for a few days'] }, ctx);
    return s;
}

test('the same weeks give the same city, whichever day a story starts', () => {
    const a = town('2026-10-05T09:00:00'), b = town('2026-11-02T09:00:00');
    applyOp(a, { op: 'clock.advance', minutes: 8 * 7 * 1440 }, ctx);
    applyOp(b, { op: 'clock.advance', minutes: 4 * 7 * 1440 }, ctx);
    assert.equal(a.citylife.through, b.citylife.through);
    assert.deepEqual(a.citylife.log, b.citylife.log);
    assert.ok(a.citylife.log.length > 10);
});

test('canon is protected: no story characters, no partner for the married, no news for offices', () => {
    const s = town();
    applyOp(s, { op: 'clock.advance', minutes: 52 * 7 * 1440 }, ctx);
    const log = s.citylife.log;
    assert.ok(!log.some(e => /Robin Hale|Sam Carter/.test(e.text)));
    assert.ok(!log.some(e => e.who?.includes('PersonB Last1') && /seeing|engaged/.test(e.text)));
    assert.ok(!log.some(e => /City Office/.test(e.text)));
    assert.ok(!log.some(e => /\b(their|his|her|he|she|they)\b/.test(e.text)), 'no guessed pronouns');
    const moved = log.filter(e => e.kind === 'move').map(e => e.who[0]);
    assert.ok(!moved.includes('PersonA Last0'), 'someone tied to the cast never moves');
    for (const e of log.filter(e => e.kind === 'dating')) {
        const [x, y] = e.who.map(n => Object.values(s.residents).find(r => r.name === n));
        assert.ok(Math.abs(x.age - y.age) <= 8);
    }
});

test('away and sick people are not around, a renovation closes the doors, and the circle hears the news', () => {
    const s = town();
    applyOp(s, { op: 'clock.advance', minutes: 52 * 7 * 1440 }, ctx);
    const trip = s.citylife.log.find(e => e.kind === 'trip');
    const r = Object.values(s.residents).find(x => x.name === trip.who[0]);
    assert.ok(lifeNow(s, r, trip.at).away);
    assert.match(trip.text, /in the capital for a few days/);
    const shut = Object.values(s.places).find(p => p.closed);
    if (shut) assert.match(openStatus(s, shut.id, shut.closed.from).text, /closed for renovation/);
    const named = residentLines({ ...s, clock: { now: trip.at } }, trip.who[0]).named.join('');
    assert.match(named, /Now: .*away/);
    const friend = s.citylife.log.filter(e => e.who?.includes('PersonA Last0'));
    if (friend.length) {
        const at = friend.at(-1).at;
        assert.ok(cityLifeLines({ ...s, clock: { now: at } }).circle.some(l => l.includes('PersonA Last0')));
    }
});

test('the story\'s own additions stay out of the city\'s life', () => {
    const s = town();
    applyOp(s, { op: 'resident.add', name: 'Visitor Person', age: 30 }, { src: 'model', limits: ctx.limits });
    applyOp(s, { op: 'clock.advance', minutes: 52 * 7 * 1440 }, ctx);
    assert.ok(!s.citylife.log.some(e => e.who?.includes('Visitor Person')));
});
