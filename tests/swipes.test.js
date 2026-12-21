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
