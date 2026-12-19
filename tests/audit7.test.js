import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT, checkCampaign } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';

const campaign = (extra = {}) => ({
    format: CAMPAIGN_FORMAT, id: 'a7', title: 'A7', version: '1.0.0',
    macros: [
        { id: 'shower', label: 'Showers', describe: 'someone showers', cooldown: 45, ops: [{ op: 'meter.set', owner: '{{who}}', meter: 'hygiene', value: 100 }] },
        { id: 'orgasm', label: 'Climax', describe: 'someone climaxes', ops: [{ op: 'meter.set', owner: '{{who}}', meter: 'hygiene', value: 90 }] },
    ],
    start: { time: '2026-10-05T15:00', ops: [
        { op: 'meter.define', id: 'hygiene', name: 'Hygiene', rest: 100 },
        { op: 'place.add', name: 'Harbor View 804', kind: 'apartment' },
        { op: 'place.add', name: 'Kitchen', parent: 'Harbor View 804' },
        { op: 'place.add', name: 'Living room', parent: 'Harbor View 804' },
        { op: 'place.add', name: 'Bathroom', parent: 'Harbor View 804' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Kitchen' },
        { op: 'char.add', name: 'Robin Hale', location: 'Living room' },
        { op: 'scene.set', location: 'Living room' },
        { op: 'item.add', name: 'Towel', at: 'Living room' },
        { op: 'account.add', name: 'Shared', cents: 0 },
        { op: 'outlet.add', name: 'Starlight', registered: true, priceCents: 1000 },
        { op: 'deal.propose', title: 'Make videos and sell them', with: ['Sam'], by: 'Robin' },
        { op: 'deal.respond', deal: 'Make videos and sell them', who: 'Sam', answer: 'yes' },
        { op: 'deal.respond', deal: 'Make videos and sell them', who: 'Robin', answer: 'yes' },
        { op: 'project.add', title: 'First video', deal: 'Make videos and sell them' },
    ] },
    ...extra,
});
const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${JSON.stringify(op)}: ${r.reason}`); return r; };
const no = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, false, `${JSON.stringify(op)} should fail`); return r; };

test('touching someone in the scene brings the player character the tracker left behind into it', () => {
    const s = buildBase(campaign());
    ok(s, { op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'kiss' });
    assert.equal(s.characters['sam-carter'].location, 'living-room');
    assert.equal(s.autoMoves.at(-1).who, 'sam-carter');
    // A hand edit is taken literally: no silent move.
    const t = buildBase(campaign());
    no(t, { op: 'pos.set', who: 'Robin', pose: 'standing', to: 'Sam', distance: 'close' }, 'user');
    // Neither person in the scene: still refused.
    ok(t, { op: 'scene.set', location: 'Bathroom' }, 'user');
    no(t, { op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'kiss' });
    // An AI character who left is not pulled back.
    const v = buildBase(campaign());
    ok(v, { op: 'char.move', char: 'Sam', to: 'Living room' }, 'user');
    ok(v, { op: 'char.move', char: 'Robin', to: 'Kitchen' }, 'user');
    no(v, { op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'kiss' });
    assert.equal(v.characters['robin-hale'].location, 'kitchen');
    // A bad op moves nobody.
    const u = buildBase(campaign());
    no(u, { op: 'pos.set', who: 'Robin', pose: 'floating', to: 'Sam' });
    assert.equal(u.characters['sam-carter'].location, 'kitchen');
    ok(u, { op: 'pos.set', who: 'Robin', pose: 'standing', to: 'Sam', facing: 'toward', distance: 'touching' });
    assert.equal(u.characters['sam-carter'].location, 'living-room');
    ok(u, { op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'intercourse' });
});

test('a released project is not reused for a new recording', () => {
    const s = buildBase(campaign());
    ok(s, { op: 'project.record', project: 'First video', on: true });
    ok(s, { op: 'project.record', project: 'First video', on: false });
    ok(s, { op: 'project.release', project: 'First video', outlet: 'Starlight' });
    no(s, { op: 'project.set', project: 'First video', title: 'Second video', priceCents: 1000 });
    ok(s, { op: 'project.set', project: 'First video', priceCents: 500 }, 'model'); // a new price for future sales is fine
    no(s, { op: 'camera.set', camera: 'Tripod phone', place: 'Living room', project: 'First video', on: true });
    ok(s, { op: 'project.add', title: 'Second video', deal: 'Make videos and sell them' });
    ok(s, { op: 'camera.set', camera: 'Tripod phone', place: 'Living room', project: 'Second video', on: true });
    assert.equal(s.projects['second-video'].recording, true);
});

test('a stained item is not picked up again as new; id-style suffixes are dropped from new names', () => {
    const s = buildBase(campaign());
    ok(s, { op: 'mark.add', on: 'Towel', what: 'wet', clearedBy: ['wash'] });
    ok(s, { op: 'item.add', name: 'Towel', wornBy: 'Robin' });
    ok(s, { op: 'item.add', name: 'Towel [robin]', wornBy: 'Sam' });
    const towels = Object.values(s.items).filter(i => i.name === 'Towel');
    assert.equal(towels.length, 3);
    assert.equal(s.items.towel.holder.type, 'place', 'the stained towel stays on the floor');
    // Without stains, the existing one is still reused.
    const t = buildBase(campaign());
    ok(t, { op: 'item.add', name: 'Towel', wornBy: 'Robin' });
    assert.equal(Object.keys(t.items).length, 1);
});

test('a happening with a cooldown is not recorded twice in a row by the tracker', () => {
    const s = buildBase(campaign());
    ok(s, { op: 'macro', id: 'shower', who: 'Robin' });
    ok(s, { op: 'clock.advance', minutes: 20 });
    const r = no(s, { op: 'macro', id: 'shower', who: 'Robin' });
    assert.match(r.reason, /already happened 20 min ago/);
    ok(s, { op: 'macro', id: 'shower', who: 'Sam' });
    ok(s, { op: 'macro', id: 'shower', who: 'Robin' }, 'user');
    ok(s, { op: 'macro', id: 'orgasm', who: 'Robin' });
    ok(s, { op: 'macro', id: 'orgasm', who: 'Robin' }, 'model');
    ok(s, { op: 'clock.advance', minutes: 50 });
    ok(s, { op: 'macro', id: 'shower', who: 'Robin' });
    assert.match(checkCampaign(campaign({ macros: [{ id: 'nap', describe: 'x', cooldown: -1, ops: [{ op: 'clock.advance', minutes: 1 }] }] })).join(), /cooldown/);
});

test('the stats line reads the dashboards: registered platforms, each release, money after fees', async () => {
    const { statsLine } = await import('../src/state/production.js');
    const s = buildBase(campaign());
    ok(s, { op: 'project.record', project: 'First video', on: true });
    ok(s, { op: 'project.record', project: 'First video', on: false });
    ok(s, { op: 'project.release', project: 'First video', outlet: 'Starlight', priceCents: 1000, title: 'Night One' });
    ok(s, { op: 'sale.record', project: 'First video', count: 2 }, 'user');
    s.outlets.starlight.metrics = { views: 40, followers: 3, subscribers: 1 };
    s.projects['first-video'].views = 40;
    assert.equal(statsLine(s), '*I check the dashboard. Starlight: 40 views in total, 3 followers, 1 subscriber; "Night One" (pay-per-view $10.00) 40 views, 2 sold; earned $20.00 after fees, $20.00 ready to pay out.*');
    s.outlets.starlight.registered = false;
    assert.equal(statsLine(s), '');
});
