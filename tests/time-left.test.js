// v0.99.59: how long is left until someone who is out comes back, said wrong in a reply, is caught.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { durationOff, durationWords } from '../src/extract.js';

test('v0.99.59: "fifty minutes until she is home" with nearly two hours left is caught', () => {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'tl', title: 'TL', version: '1.0.0', start: { time: '2026-11-07T11:09', ops: [
        { op: 'place.add', name: 'Harbor View', kind: 'apartment' },
        { op: 'place.add', name: 'Downtown', kind: 'town' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
        { op: 'char.add', name: 'Alex Moore', location: 'Harbor View' },
        { op: 'char.add', name: 'Robin Hale', location: 'Downtown', activity: 'at the gym' },
        { op: 'event.add', title: 'Robin back home', at: '2026-11-07T13:00' },
    ] } });
    const a = durationOff(s, `"We've got fifty minutes until Robin's key hits the lock and I have plans."`);
    assert.deepEqual(a, { said: 'fifty minutes', fix: 'nearly two hours', left: 111, who: 'Robin' });
    assert.equal(durationOff(s, `I want to come before Robin's home so it's OUR secret for a whole HOUR.`).said, 'a whole HOUR');
    // Close enough, or not about her: left alone.
    assert.equal(durationOff(s, 'We have two hours until Robin is back.'), null);
    assert.equal(durationOff(s, 'The bread needs fifty minutes in the oven.'), null);
    assert.equal(durationOff(s, 'Ten minutes later she was still laughing.'), null);
    assert.equal(durationWords(111), 'nearly two hours');
    assert.equal(durationWords(90), 'an hour and a half');
    assert.equal(durationWords(42), 'about forty minutes');
    assert.equal(durationWords(150), 'two and a half hours');
    applyOp(s, { op: 'char.move', char: 'Robin Hale', to: 'Harbor View' }, { src: 'user' });
    assert.equal(durationOff(s, 'Fifty minutes until Robin is home.'), null);
});
