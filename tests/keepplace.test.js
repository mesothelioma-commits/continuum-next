// Keeping your place in the chat when the phone turns (the calculations; the listeners need a browser).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeOf, shiftFor } from '../src/ui/keepplace.js';

test('at the bottom stays at the bottom', () => {
    assert.deepEqual(placeOf([{ key: '1', top: -50, bottom: 300, height: 350 }], { atBottom: true }), { bottom: true });
});

test('in the middle: the message at the top, and how far into it you were', () => {
    const items = [{ key: '4', top: -900, bottom: -100, height: 800 }, { key: '5', top: -100, bottom: 300, height: 400 }, { key: '6', top: 300, bottom: 700, height: 400 }];
    const p = placeOf(items, { atBottom: false });
    assert.deepEqual(p, { bottom: false, key: '5', frac: -0.25 });
    // Turned: message 5 reflowed to 200 tall and now sits 1000 below the top; scroll so a quarter of it is above again.
    assert.equal(shiftFor(p, { top: 1000, height: 200 }), 1050);
    // Nothing above the top: the message starts right at it, and stays there.
    assert.equal(shiftFor(placeOf([{ key: '1', top: 0, bottom: 10, height: 10 }], { atBottom: false }), { top: 40, height: 5 }), 40);
});
