// v0.81.1: rule closing reminders and fixes that survive a regenerated reply.
import test from 'node:test';
import assert from 'node:assert/strict';
import { activeClosing, checkRules } from '../src/rules.js';
import { regenHandOps } from '../src/state/history.js';

test('v0.81.1: an active rule puts its closing line in the closing note', async () => {
    const s = { ruleDefs: [
        { id: 'robin-warm', when: { all: [] }, note: 'Robin is warm.', closing: 'Robin in this reply: warm and playful.' },
        { id: 'off', when: { all: [] }, closing: 'Never shown.', enabled: false },
    ], characters: {}, meters: {} };
    assert.deepEqual(activeClosing(s), ['Robin in this reply: warm and playful.']);
    const { closingNote } = await import('../src/inject.js');
    assert.match(closingNote({ reminders: activeClosing(s) }), /\[Your turn\]\nRobin in this reply: warm and playful\./);
    assert.deepEqual(checkRules([{ id: 'x1', when: { all: [] }, note: 'a', closing: 'b'.repeat(241) }]), ['rules[0].closing must be text (max 240)']);
});

test('v0.81.1: a regenerated reply takes the hand ops of the newest gone reply at its place', () => {
    const turns = {
        old1: { idx: 5, at: 1, ops: [{ op: 'a', src: 'user' }] },
        old2: { idx: 5, at: 2, ops: [{ op: 'clock.advance', src: 'model' }, { op: 'b', src: 'user' }] },
        other: { idx: 4, at: 3, ops: [{ op: 'c', src: 'user' }] },
        live: { idx: 5, at: 4, ops: [{ op: 'd', src: 'user' }] },
    };
    assert.deepEqual(regenHandOps(turns, 5, new Set(['live'])), [{ op: 'b', src: 'user' }]);
    assert.deepEqual(regenHandOps(turns, 6, new Set(['live'])), []);
});
