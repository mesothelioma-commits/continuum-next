// v0.99.91: fixes from a long-chat audit (state that went stale, things nobody would still be doing).
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOp } from '../src/state/ops.js';
import { emptyState } from '../src/state/model.js';
import { arrivalPass } from '../src/state/arrivals.js';
import { bodyOwner } from '../src/state/physical.js';
import { identityLine } from '../src/state/npc.js';
import { skillMeter, taskLines } from '../src/state/gear.js';
import { mealOps, mealSeen } from '../src/state/meals.js';
import { renderPrompt } from '../src/render.js';

const U = { src: 'user', limits: { maxAdvanceMinutes: 1e9 } };
const ok = (s, op) => { const r = applyOp(s, op, U); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };

function world() {
    const s = emptyState();
    s.clock.now = '2027-03-01T09:00:00';
    ok(s, { op: 'place.add', name: 'Harbor Flat', kind: 'apartment' });
    ok(s, { op: 'place.add', name: 'Main bedroom', kind: 'room', parent: 'Harbor Flat' });
    ok(s, { op: 'place.add', name: 'Kitchen', kind: 'room', parent: 'Harbor Flat' });
    ok(s, { op: 'place.add', name: 'Inkwell Studio', kind: 'studio' });
    ok(s, { op: 'char.add', name: 'Ava Stone', player: true, location: 'Kitchen' });
    ok(s, { op: 'char.add', name: 'Bea Lark', location: 'Kitchen' });
    ok(s, { op: 'scene.set', location: 'Kitchen' });
    return s;
}

test('v0.99.91: something carried for half a day is set down where its holder is', () => {
    const s = world();
    ok(s, { op: 'item.add', name: 'Market basket', carriedBy: 'Bea Lark' });
    ok(s, { op: 'clock.advance', minutes: 11 * 60 });
    assert.equal(Object.values(s.items)[0].holder.type, 'carried');
    ok(s, { op: 'clock.advance', minutes: 2 * 60 });
    assert.deepEqual(Object.values(s.items)[0].holder, { type: 'place', ref: s.characters['bea-lark'].location });
});

test('v0.99.91: a thread nobody touched in thirty days is dropped; one that was touched stays', () => {
    const s = world();
    ok(s, { op: 'thread.add', title: 'Drive out to watch the rain' });
    ok(s, { op: 'thread.add', title: 'Finish the quilt' });
    ok(s, { op: 'clock.advance', minutes: 20 * 1440 });
    ok(s, { op: 'thread.set', thread: 'Finish the quilt', detail: 'half done' });
    ok(s, { op: 'clock.advance', minutes: 11 * 1440 });
    const st = Object.fromEntries(Object.values(s.threads).map(t => [t.title, t.status]));
    assert.equal(st['Drive out to watch the rain'], 'dropped');
    assert.equal(st['Finish the quilt'], 'open');
});

test('v0.99.91: an appointment at a named venue is done once the player is there at its time', () => {
    const s = world();
    ok(s, { op: 'event.add', title: 'Fitting at Inkwell Studio', at: '2027-03-01T11:00' });
    ok(s, { op: 'event.add', title: 'Landlord: post at home', at: '2027-03-01T11:00' });
    ok(s, { op: 'clock.advance', minutes: 100 });
    ok(s, { op: 'char.move', char: 'Ava Stone', to: 'Inkwell Studio' });
    arrivalPass(s);
    const st = Object.fromEntries(Object.values(s.schedule).map(e => [e.title, e.status]));
    assert.equal(st['Fitting at Inkwell Studio'], 'done');
    assert.notEqual(st['Landlord: post at home'], 'done');
});

test('v0.99.91: whoever works at a studio stays there when the scene moves on', () => {
    const s = world();
    ok(s, { op: 'scene.set', location: 'Inkwell Studio' });
    ok(s, { op: 'char.move', char: 'Bea Lark', to: 'Inkwell Studio' });
    ok(s, { op: 'char.add', name: 'Cora Pine', location: 'Inkwell Studio' });
    ok(s, { op: 'scene.set', location: 'Main bedroom' });
    assert.equal(s.characters['cora-pine'].location, 'inkwell-studio');
    assert.equal(s.characters['bea-lark'].location, 'main-bedroom');
    assert.equal(s.characters['ava-stone'].location, 'main-bedroom');
});

test('v0.99.91: old relationship summaries carry their date; stale scores are left out', () => {
    const s = world();
    ok(s, { op: 'rel.set', from: 'Ava Stone', to: 'Bea Lark', summary: 'Old friends; thinking over moving in', values: { trust: 40 } });
    let out = renderPrompt(s, { budget: 20000 }).text;
    assert.match(out, /Old friends; thinking over moving in/);
    assert.doesNotMatch(out, /\(written /);
    ok(s, { op: 'clock.advance', minutes: 40 * 1440 });
    out = renderPrompt(s, { budget: 20000 }).text;
    assert.match(out, /Old friends; thinking over moving in \(written [^)]*March 1[^)]*; where the story has moved on since, the story wins\)/);
    assert.doesNotMatch(out, /trust 40/);
    ok(s, { op: 'rel.add', from: 'Ava Stone', to: 'Bea Lark', key: 'trust', delta: 5 });
    assert.match(renderPrompt(s, { budget: 20000 }).text, /trust 45/);
});

test('v0.99.91: an old NPC profile shows its job as of when it was written', () => {
    const p = { age: 45, from: 'Leeds', job: 'Hospital administrator', ties: 'A viewer who came to visit', at: '2026-11-01T10:00:00' };
    assert.match(identityLine(p, '2026-11-10T10:00:00'), /works as hospital administrator; A viewer/);
    const old = identityLine(p, '2027-03-01T10:00:00');
    assert.match(old, /that was the job as of 2026-11-01/);
    assert.match(old, /how they first came in: A viewer who came to visit/);
});

test('v0.99.91: a body fact with no "about" belongs to the person its text names', () => {
    const s = world();
    assert.equal(bodyOwner(s, { text: 'Bea — healed piercing' }), 'bea-lark');
    assert.equal(bodyOwner(s, { text: 'Bea Lark — tattoo' }), 'bea-lark');
    assert.equal(bodyOwner(s, { text: 'Nobody — scar' }), null);
    assert.equal(bodyOwner(s, { text: 'no dash here' }), null);
    assert.equal(bodyOwner(s, { about: 'ava-stone', text: 'Bea — x' }), 'ava-stone');
});

test('v0.99.91: other words for a skill find the same meter; unknown levels are not shown as none', () => {
    assert.equal(skillMeter('camerawork'), 'skill-film');
    assert.equal(skillMeter('Skill: cinematography'), 'skill-film');
    assert.equal(skillMeter('cooking'), 'skill-cooking');
    const s = world();
    s.taskDefs = { 'quick-meal': { id: 'quick-meal', name: 'Quick meal', skill: 'cooking', difficulty: 20, hours: 0.5 } };
    s.meters['ava-stone'] = { 'skill-cooking': 70 };
    const lines = taskLines(s, 'Let us make a quick meal').join('\n');
    assert.match(lines, /Ava \(cooking/);
    assert.doesNotMatch(lines, /Bea \(cooking/);
});

test('v0.99.91: a meal the story shows lowers hunger for those present, once', () => {
    assert.equal(mealSeen('*They eat at the counter, eggs and toast.*'), 'meal');
    assert.equal(mealSeen('She takes a bite of brownie.'), 'snack');
    for (const no of ['The strap bites into her hip.', 'We should eat dinner.', 'Couple of hours ago we ate pancakes.', 'He wants to eat her out.', 'Hungry?']) assert.equal(mealSeen(no), null, no);
    const s = world();
    s.meterDefs.hunger = { id: 'hunger', min: 0, max: 100 };
    s.meters['ava-stone'] = { hunger: 90 };
    s.meters['bea-lark'] = { hunger: 20 };
    const ops = mealOps(s, '*We eat lunch together.*');
    assert.deepEqual(ops.map(o => [o.owner, o.delta]), [['Ava Stone', -45]]);
    assert.deepEqual(mealOps(s, '*We eat lunch.*', [{ op: 'meter.add', meter: 'hunger', owner: 'Ava Stone', delta: -50 }]), []);
});

test('v0.99.91: a fact naming an intimate piercing shows only when that part is in view', async () => {
    const { factZone } = await import('../src/state/physical.js');
    assert.equal(factZone('Piercings and locations: both earlobes, navel and intimate piercing.'), 'hips');
    assert.equal(factZone('A hood piercing with a small ball.'), 'hips');
    assert.equal(factZone('Navel ring, gold.'), 'waist');
    assert.equal(factZone('Wears a hoodie often.'), null);
});

test('v0.99.92 (STATE-005): only the people the story shows eating are fed', async () => {
    const { mealOps } = await import('../src/state/meals.js');
    const s = world();
    s.meterDefs.hunger = { id: 'hunger', min: 0, max: 100 };
    ok(s, { op: 'char.add', name: 'Lee Moss', location: 'Kitchen' });
    for (const id of ['ava-stone', 'bea-lark', 'lee-moss']) s.meters[id] = { hunger: 90 };
    const fed = parts => mealOps(s, parts).map(o => o.owner.split(' ')[0]).sort().join(',');
    assert.equal(fed('*Bea eats lunch. Lee eats nothing.*'), 'Bea');
    assert.equal(fed('*Bea and Lee eat pancakes at the counter.*'), 'Bea,Lee');
    assert.equal(fed('*We eat dinner together.*'), 'Ava,Bea,Lee');
    assert.equal(fed('*Lee isn\'t hungry. They eat their pasta anyway.*'), 'Ava,Bea');
    assert.equal(fed('*Bea sits down. She takes a bite of toast.*'), 'Bea');
    assert.equal(fed([{ text: '*I eat my sandwich*', user: true }]), 'Ava');
    assert.equal(fed([{ text: '"I eat toast every day," Bea says.', user: false }]), '');
    assert.equal(fed('*Bea watches Lee eat his soup.*'), 'Lee');
    assert.equal(fed('*Ava, Bea and Lee dig in to the takeout.*'), 'Ava,Bea,Lee');
});
