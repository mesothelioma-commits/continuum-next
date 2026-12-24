// v0.99.47: creator gear bought off a price list lifts a video's score; the story cannot set grades or prices.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { kitBonus } from '../src/state/kit.js';

function world() {
    return buildBase({ format: CAMPAIGN_FORMAT, id: 'kt', title: 'KT', version: '1.0.0', start: { time: '2026-11-06T12:00', ops: [
        { op: 'place.add', name: 'Harbor View' },
        { op: 'place.add', name: 'Harbor Camera', parent: 'Harbor View', kind: 'shop', hours: '09–18' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor Camera' },
        { op: 'account.add', id: 'sam', name: 'Sam checking', owner: 'Sam Carter', cents: 300000 },
        { op: 'venue.offer', place: 'Harbor Camera', item: 'Cinema camera body', cents: 179900, kit: { role: 'camera', grade: 9 } },
        { op: 'venue.offer', place: 'Harbor Camera', item: 'Wireless lav mic kit', cents: 34900, kit: { role: 'audio', grade: 8 } },
        { op: 'venue.offer', place: 'Harbor Camera', item: 'Lens cloth', cents: 900 },
    ] } });
}
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };
const no = (s, op, src = 'user') => assert.equal(applyOp(s, op, { src }).ok, false, `${op.op} should fail`);

test('v0.99.47: kit.buy pays the listed price, adds the item and its grade; the story cannot grade gear', () => {
    const s = world();
    assert.equal(kitBonus(s).points, 0, 'a phone, its mic and a basic light add nothing');
    no(s, { op: 'venue.offer', place: 'Harbor Camera', item: 'Magic camera', cents: 100, kit: { role: 'camera', grade: 10 } }, 'model');
    no(s, { op: 'kit.buy', item: 'Spaceship' }, 'model');
    ok(s, { op: 'kit.buy', item: 'cinema camera' }, 'model');
    assert.equal(s.accounts.sam.cents, 300000 - 179900);
    const cam = Object.values(s.items).find(i => i.name === 'Cinema camera body');
    assert.ok(cam && s.kit[cam.id].grade === 9);
    no(s, { op: 'kit.buy', item: 'Cinema camera body' }, 'model'); // not enough money left
    ok(s, { op: 'kit.buy', item: 'Lens cloth' }, 'model');
    assert.equal(Object.keys(s.kit).length, 1, 'a lens cloth is no gear');
    ok(s, { op: 'kit.buy', item: 'Wireless lav mic kit', place: 'Harbor Camera' });
    const b = kitBonus(s);
    assert.equal(b.parts.find(p => p.role === 'camera').points, 4.3);
    assert.equal(b.parts.find(p => p.role === 'audio').points, 3);
    assert.equal(b.points, 7.3);
    no(s, { op: 'kit.set', item: 'Lens cloth', role: 'camera', grade: 10 }, 'model');
    ok(s, { op: 'kit.set', item: 'Lens cloth', role: 'light', grade: 10 });
    assert.equal(kitBonus(s).points, 10.3);
    assert.match(renderPrompt(s, { budget: 40000 }).text, /Creator gear: Cinema camera body \(camera, grade 9\/10\)/);
});

test('v0.99.47: the story\'s quality for a video gets the gear on top, and it is remembered', () => {
    const s = world();
    ok(s, { op: 'kit.buy', item: 'Cinema camera body' });
    ok(s, { op: 'project.add', id: 'v1', title: 'Test video', kind: 'video' });
    ok(s, { op: 'project.quality', project: 'v1', quality: 6 }, 'model');
    assert.equal(s.projects.v1.quality, 6.4);
    assert.equal(s.projects.v1.gear, 4.3);
    ok(s, { op: 'project.quality', project: 'v1', quality: 6 });
    assert.equal(s.projects.v1.quality, 6, 'by hand it is exactly what is set');
});

test('v0.99.50: a bought item is named for what it is, not its menu heading', async () => {
    const { itemName } = await import('../src/state/kit.js');
    assert.equal(itemName({ item: 'Strain: Wedding Cake (indica hybrid, vanilla)', note: 'an eighth' }), 'Wedding Cake, an eighth');
    assert.equal(itemName({ item: 'Bra: balconette, plunge, demi', note: 'from; silk or French lace' }), 'Bra');
    assert.equal(itemName({ item: 'Chillum (one-hitter)' }), 'Chillum');
    assert.equal(itemName({ item: 'Super 35 cinema camera, 6K' }), 'Super 35 cinema camera, 6K');
    assert.equal(itemName({ item: 'Camera rental', note: 'per day' }), 'Camera rental');
});
