import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { cameraPass } from '../src/state/media.js';

function base() {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'a6', title: 'A6', version: '1.0.0',
        start: { time: '2026-10-05T12:40', ops: [
            { op: 'place.add', name: 'Harbor View 804', kind: 'apartment' },
            { op: 'place.add', name: 'Living room', parent: 'Harbor View 804' },
            { op: 'place.add', name: 'Bathroom', parent: 'Harbor View 804' },
            { op: 'place.add', name: 'Robin’s bedroom', parent: 'Harbor View 804' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Bathroom' },
            { op: 'char.add', name: 'Robin Hale', location: 'Bathroom' },
            { op: 'scene.set', location: 'Bathroom' },
            { op: 'item.add', name: 'Glass bong', at: 'Living room' },
            { op: 'item.add', name: 'Rent notice', at: 'Living room' },
            { op: 'item.add', name: 'Smartphone', carriedBy: 'Sam' },
            { op: 'item.add', name: 'Smartphone', carriedBy: 'Robin' },
        ] },
    });
}
const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${JSON.stringify(op)}: ${r.reason}`); return r; };
const no = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, false, `${JSON.stringify(op)} should fail`); return r; };

test('a photo does not leave the camera recording; a handheld camera stops when its holder leaves', () => {
    const s = base();
    ok(s, { op: 'camera.set', camera: "Sam's phone", holder: 'Sam', target: 'Robin', shot: 'medium', photo: true });
    const cam = s.cameras['sam-s-phone'];
    assert.equal(cam.on, false);
    assert.deepEqual(cam.photos[0].people, ['robin-hale']);
    ok(s, { op: 'camera.set', camera: "Sam's phone", on: true });
    assert.equal(cam.on, true);
    ok(s, { op: 'char.move', char: 'Sam', to: 'Living room' });
    cameraPass(s);
    assert.equal(cam.on, false, 'stopped when Sam walked out with it');
});

test('names: curly apostrophes match, "Bong" finds "Glass bong", "Name [id]" works, duplicates resolve by holder', () => {
    const s = base();
    ok(s, { op: 'char.move', char: 'Robin', to: "Robin's bedroom" });
    assert.equal(s.characters['robin-hale'].location, 'robin-s-bedroom');
    assert.equal(Object.values(s.places).filter(p => /robin/i.test(p.name)).length, 1, 'no second bedroom');
    ok(s, { op: 'item.move', item: 'Bong', carriedBy: 'Sam' });
    assert.equal(s.items['glass-bong'].holder.ref, 'sam-carter');
    ok(s, { op: 'item.move', item: 'Smartphone [smartphone-2]', at: 'Bathroom' });
    assert.equal(s.items['smartphone-2'].holder.type, 'place');
    ok(s, { op: 'item.move', item: 'Smartphone', carriedBy: 'Sam' }, 'model');
    assert.equal(s.items.smartphone.holder.ref, 'sam-carter');
});

test('tracking re-adding an existing item moves it instead of making a copy', () => {
    const s = base();
    ok(s, { op: 'item.add', name: 'Rent notice', kind: 'object', at: 'Bathroom', condition: '40/40/20 split signed on the back' });
    const notices = Object.values(s.items).filter(i => i.name === 'Rent notice');
    assert.equal(notices.length, 1);
    assert.equal(notices[0].holder.ref, 'bathroom');
    assert.match(notices[0].condition, /signed/);
    ok(s, { op: 'item.add', name: 'Rent notice', at: 'Bathroom' }, 'user');
    assert.equal(Object.values(s.items).filter(i => i.name === 'Rent notice').length, 2, 'by hand, a second copy is allowed');
});

test('tracking closes an agreement as done only after everyone said yes', () => {
    const s = base();
    ok(s, { op: 'deal.propose', title: 'Shower first', by: 'Robin', with: ['Sam'], terms: ['shower'] });
    no(s, { op: 'deal.close', deal: 'shower-first', status: 'done' });
    ok(s, { op: 'deal.close', deal: 'shower-first', status: 'cancelled' });
    ok(s, { op: 'deal.close', deal: 'shower-first', status: 'done' }, 'user');
    ok(s, { op: 'deal.propose', title: 'Film tonight', by: 'Robin', with: ['Sam'], terms: ['on her back'] });
    ok(s, { op: 'deal.respond', deal: 'film-tonight', who: 'Sam', answer: 'yes' });
    ok(s, { op: 'deal.close', deal: 'film-tonight', status: 'done' });
});

test('a new posture replaces the old structured pose; moving rooms drops relative positions', () => {
    const s = base();
    ok(s, { op: 'pos.set', who: 'Robin', pose: 'lying down', to: 'Sam', facing: 'toward', distance: 'touching' });
    ok(s, { op: 'char.set', char: 'Robin', posture: 'standing' });
    assert.equal(s.characters['robin-hale'].position.pose, 'standing');
    ok(s, { op: 'char.set', char: 'Robin', posture: 'cooking eggs' });
    assert.equal(s.characters['robin-hale'].position.pose, undefined);
    ok(s, { op: 'pos.set', who: 'Robin', pose: 'seated', to: 'Sam', distance: 'close' });
    ok(s, { op: 'char.move', char: 'Robin', to: 'Living room' });
    assert.deepEqual(s.characters['robin-hale'].position, { pose: 'seated' });
});
