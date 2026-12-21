import test from 'node:test';
import assert from 'node:assert/strict';
import { messageKey, swipeHandOps } from '../src/state/history.js';

test('a new swipe takes the hand ops of the versions it replaced, not the tracker ops (0.70.3)', () => {
    const v1 = 'Sam checks the frame.', v2 = 'Sam leans in over the screen.';
    const msg = { name: 'Sam Carter', is_user: false, mes: v2, swipes: [v1, v2], swipe_id: 1 };
    const plan = { op: 'shoot.plan', title: 'First video', src: 'user' };
    const turns = {
        [messageKey({ ...msg, mes: v1 })]: { ops: [{ op: 'clock.advance', minutes: 4, src: 'model' }, plan, { op: 'shoot.start', shoot: 'First video', src: 'user' }] },
    };
    assert.deepEqual(swipeHandOps(turns, msg).map(o => o.op), ['shoot.plan', 'shoot.start']);
    // The same op on two old versions is carried once; a message with one version carries nothing.
    const v3 = 'Sam laughs.';
    turns[messageKey({ ...msg, mes: v3 })] = { ops: [plan] };
    assert.equal(swipeHandOps(turns, { ...msg, swipes: [v1, v3, v2] }).filter(o => o.op === 'shoot.plan').length, 1);
    assert.deepEqual(swipeHandOps(turns, { ...msg, swipes: [v2] }), []);
});

test('v0.76.1: fixes on a deleted or regenerated reply are offered back, once', async () => {
    const { lostHandOps } = await import('../src/state/history.js');
    const fix = [{ op: 'outlet.set', outlet: 'starlight', registered: true, src: 'user' }, { op: 'scene.set', summary: 'x', src: 'user' }];
    const turns = {
        live1: { ops: [{ op: 'scene.set', summary: 'x', src: 'user' }], at: 5 },
        gone1: { ops: [...fix, { op: 'char.set', char: 'Sam', mood: 'calm', src: 'model' }], at: 1, idx: 7 },
        gone2: { ops: fix.slice(0, 1), at: 2 },
        gone3: { ops: [{ op: 'char.set', char: 'Sam', mood: 'calm', src: 'model' }], at: 3 },
        gone4: { ops: [{ op: 'fact.add', text: 'y', src: 'user' }], at: 4, dismissed: true },
    };
    const lost = lostHandOps(turns, new Set(['live1']));
    assert.equal(lost.length, 1);
    assert.deepEqual(lost[0].ops.map(o => o.op), ['outlet.set']);
    assert.deepEqual(lost[0].keys.sort(), ['gone1', 'gone2']);
    // Once restored onto a live message, nothing is offered.
    turns.live1.ops.push({ op: 'outlet.set', outlet: 'starlight', registered: true, src: 'user' });
    assert.equal(lostHandOps(turns, new Set(['live1'])).length, 0);
});
