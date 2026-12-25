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

test('v0.99.84: a list followed by rambling (more blocks, "final answer" arrays) still gives its ideas', () => {
    const list = JSON.stringify([
        { title: 'Porch Light', idea: 'An evening on the porch swing.', minutes: 14 },
        { title: 'Kettle On', idea: 'Tea goes cold on the counter.', minutes: 18 },
        { title: 'Rug Burn', idea: 'The living room rug, slowly.', minutes: 22 },
    ], null, 1);
    const ramble = '```json\n' + list + '\n```\n\nFinal clean answer:\n\n```json\n[\n{"title":"Porch Light","idea":"","note":""}\n]\n```\n\n'
        + 'Apologies for noise above:\n\n[{"title:"Porch Light"}]```json\n[\n {"title":["Porch Light"][0],"ideas":[]}\n]\n```\n\nFINAL ANSWER:\n\n[["x"]]\n\n[["placeholder"]]';
    assert.deepEqual(parseIdeas(ramble, 3).map(x => x.title), ['Porch Light', 'Kettle On', 'Rug Burn']);
    assert.deepEqual(parseIdeas('[["x"]] and [1,2]', 2), []);
});
