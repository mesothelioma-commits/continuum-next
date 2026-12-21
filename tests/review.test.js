import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState } from '../src/state/model.js';
import { applyOp } from '../src/state/ops.js';

function world() {
    const s = emptyState();
    for (const op of [
        { op: 'place.add', name: 'Kitchen' }, { op: 'place.add', name: 'Bathroom' },
        { op: 'char.add', name: 'Sam Carter', location: 'Kitchen' }, { op: 'char.add', name: 'Robin Hale', location: 'Kitchen' },
        { op: 'scene.set', location: 'Kitchen' },
        { op: 'item.add', name: 'Smartphone', at: 'Bathroom', owner: 'Sam Carter' }, { op: 'item.add', name: 'Smartphone', at: 'Bathroom', owner: 'Robin Hale' },
        { op: 'thread.add', title: 'Explain the blanket permission and agree what it covers' },
    ]) { const r = applyOp(s, op, { src: 'user' }); assert.ok(r.ok, `${op.op}: ${r.reason}`); }
    return s;
}

test('two items with one name: the one the person owns is theirs (0.70.8)', () => {
    const s = world();
    const r = applyOp(s, { op: 'item.move', item: 'Smartphone', carriedBy: 'Robin Hale' }, { src: 'model' });
    assert.ok(r.ok, r.reason);
    const phone = Object.values(s.items).find(i => i.holder.type === 'carried');
    assert.equal(phone.owner, 'robin-hale');
    // With no person named, the one on someone in the scene is meant.
    assert.ok(applyOp(s, { op: 'item.set', item: 'Smartphone', condition: 'cracked' }, { src: 'model' }).ok);
    assert.equal(s.items[phone.id].condition, 'cracked');
    // Both off in another room and nobody to go by: it stays a question.
    applyOp(s, { op: 'item.move', item: phone.id, at: 'Bathroom' }, { src: 'user' });
    assert.match(applyOp(s, { op: 'item.set', item: 'Smartphone', condition: 'fine' }, { src: 'model' }).reason, /ambiguous/);
});

test('a thread named by the whole slug of a long title is found (0.70.8)', () => {
    const s = world();
    const r = applyOp(s, { op: 'thread.set', thread: 'explain-the-blanket-permission-and-agree-what-it-covers', status: 'done' }, { src: 'model' });
    assert.ok(r.ok, r.reason);
    assert.equal(Object.values(s.threads)[0].status, 'done');
});

test('harmless leftovers are not queued for review (0.70.8)', async () => {
    const { harmless } = await import('../src/tracker.js');
    assert.equal(harmless({ op: { op: 'meter.add' }, reason: 'A happening in the same answer already changes this meter' }), true);
    assert.equal(harmless({ op: { op: 'pos.set' }, reason: 'Robin Hale is not in the same place' }), true);
    assert.equal(harmless({ op: { op: 'contact.set' }, reason: 'Contact needs two people' }), true);
    assert.equal(harmless({ op: { op: 'thread.set', status: 'done' }, reason: 'Unknown thread "x"' }), true);
    assert.equal(harmless({ op: { op: 'item.move' }, reason: '"Smartphone" is ambiguous (a, b)' }), false);
    assert.equal(harmless({ op: { op: 'money.tx' }, reason: 'Unknown account "x"' }), false);
});
