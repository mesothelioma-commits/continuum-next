// v0.99.69: scheduled-video ideas keep to the cast: no invented guests, collabs, or other characters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIdeas } from '../src/state/postplan.js';

const answer = JSON.stringify([
    { title: 'Scissor Sister', idea: 'Girlfriend joins them for wine and a soft-focus threesome.', minutes: 20 },
    { title: 'Two on One', idea: 'Sam brings home a friend and the three share the rug.', minutes: 20 },
    { title: 'With Jordan', idea: 'Jordan films and then joins in.', minutes: 20 },
    { title: 'Rain Check', idea: 'A stormy afternoon on the couch.', minutes: 20 },
    { title: 'Counter Service', idea: 'A quick romp over the kitchen counter.', minutes: 15 },
]);

test('v0.99.69: ideas bringing in a guest, a collab or another character are dropped; spares fill in', () => {
    const out = parseIdeas(answer, 2, { castSize: 2, outsiders: ['Jordan'] });
    assert.deepEqual(out.map(x => x.title), ['Rain Check', 'Counter Service']);
});

test('v0.99.69: a cast of three may have a threesome', () => {
    assert.equal(parseIdeas(answer, 1, { castSize: 3 })[0].title, 'Scissor Sister');
});
