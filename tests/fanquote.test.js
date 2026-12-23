// Tests for the fan quote check and comment refiling (v0.98).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fanQuoteSlips, refileComment, sameWords } from '../src/fanquote.js';
import { buildCheckPrompt, parseCheck, repairReply } from '../src/repair.js';

const state = () => ({
    outlets: {
        starlight: {
            id: 'starlight', fans: {},
            comments: [
                { id: 'c1', user: 'blue_hour', text: 'Short for the price tbh', at: '2026-10-07T10:00:00' },
                { id: 'c2', user: 'quietfan', text: 'Short for the price tbh', at: '2026-10-07T11:00:00' },
                { id: 'c3', user: 'kestrel22', text: 'Watched it three times. No regrets', at: '2026-10-07T12:00:00' },
                { id: 'c4', user: 'driftwood', text: 'The tattoos!! Who did them?', at: '2026-10-07T12:00:00', reply: 'Thank you!' },
            ],
            inbox: [{ id: 'm1', user: 'coffee_cat', text: 'Do you do customs?', at: '2026-10-07T09:00:00' }],
        },
    },
});

test('v0.98: a quote a fan never wrote is caught, with their real words to put in', () => {
    const reply = '*She scrolls.* *kestrel22 — "Robin\'s laugh is why I subscribed":* "Flattery accepted." — Honey';
    const [s] = fanQuoteSlips(state(), reply);
    assert.equal(s.truth, 'kestrel22 wrote "Watched it three times. No regrets"');
    assert.equal(repairReply(reply, [s]).text, '*She scrolls.* *kestrel22 — "Watched it three times. No regrets":* "Flattery accepted." — Honey');
});

test('v0.98: real quotes, our own words to a fan and speech marks after a name are left alone', () => {
    const s = state();
    assert.deepEqual(fanQuoteSlips(s, "Starting with blue_hour's 'short for the price' complaint, and coffee_cat asked \"do you do customs?\""), []);
    assert.deepEqual(fanQuoteSlips(s, 'She types to coffee_cat: "Yes we do! What did you have in mind?"'), []);
    assert.deepEqual(fanQuoteSlips(s, '"Check them before we answer, like after quietfan\'s thing." *She nudges him.* "Okay?"'), []);
    assert.equal(sameWords('more of Sam please, he is adorable', 'More of Sam please, he is adorable!!'), true);
});

test('v0.98: a quote that belongs to another fan, or a fan who wrote nothing, is a slip with no swap', () => {
    const a = fanQuoteSlips(state(), 'kestrel22 — "The tattoos!! Who did them?"');
    assert.equal(a[0].truth, 'driftwood wrote that, not kestrel22');
    assert.equal(a[0].find, undefined);
});

test('v0.98: an answer is filed under the fan the reply names', () => {
    const reply = '*blue_hour — "Short for the price tbh":* "\'Fair, but it was our first one. Stick with us.\' — Honey"';
    const r = refileComment(state(), { op: 'comment.set', comment: 'c2', reply: 'Fair, but it was our first one. Stick with us.' }, reply);
    assert.equal(r.op.comment, 'c1');
    assert.match(r.note, /answers blue_hour, not quietfan/);
    assert.equal(refileComment(state(), { op: 'comment.set', comment: 'c1', reply: 'Fair, but it was our first one. Stick with us.' }, reply), null);
});

test('v0.98: the continuity check asks one job and its answer becomes slips', () => {
    const p = buildCheckPrompt('Sam lost his job three months ago.', [{ name: 'Sam Carter', text: 'Morning.' }], '"You were laid off eleven days ago."', 'Robin Hale');
    assert.match(p, /STORY NOTES \(these are true\):\nSam lost his job three months ago\./);
    assert.match(p, /THE REPLY TO CHECK \(Robin Hale\):/);
    const slips = parseCheck('Here: [{"said":"laid off eleven days ago","truth":"three months ago","find":"laid off eleven days ago","fix":"laid off three months ago"}]');
    assert.deepEqual(slips[0], { op: 'slip.add', said: 'laid off eleven days ago', truth: 'three months ago', find: 'laid off eleven days ago', fix: 'laid off three months ago', engine: 'check' });
    assert.deepEqual(parseCheck('[]'), []);
    assert.deepEqual(parseCheck('nothing wrong'), []);
});

test('v0.98: the check sees every fact, core ones first; core facts are shown in the notes and only set by hand', async () => {
    const { allFactLines } = await import('../src/repair.js');
    const st = { facts: { a: { text: 'Old thing', at: '2026-10-01T00:00:00', tags: [] }, b: { text: 'Sam lost his job three months ago', at: '2026-09-01T00:00:00', tags: ['core'] } } };
    assert.equal(allFactLines(st), '- Sam lost his job three months ago\n- Old thing');
    assert.match(buildCheckPrompt('n', [], 'r'), /where one disagrees with the notes, the notes are right/);
    // v0.98.10: the player's own messages, and pending things a message shows done, outrank the notes.
    assert.match(buildCheckPrompt('n', [], 'r', 'Robin', 'Sam Carter'), /what Sam Carter \(the player\) wrote happened; and a wait, plan or appointment the notes still show as coming or pending may have happened since/);
    // v0.98.9: the last message is whole, older ones keep their end; positions are never checked.
    const long = 'x'.repeat(3000) + ' She sinks onto his cock.';
    const q = buildCheckPrompt('n', [{ name: 'A', text: long }, { name: 'B', text: long }], 'r');
    assert.equal(q.split('She sinks onto his cock.').length, 3);
    assert.match(q, /A: …x+ She sinks/);
    assert.match(q, /Never list where people are, their positions/);
});

test('v0.98: a core fact is always in the notes, however many facts crowd it; the tracker cannot pin one', async () => {
    const { buildBase, CAMPAIGN_FORMAT } = await import('../src/campaign.js');
    const { applyOp } = await import('../src/state/ops.js');
    const { renderPrompt } = await import('../src/render.js');
    const ops = [{ op: 'place.add', name: 'Home' }, { op: 'char.add', name: 'Sam Carter', player: true, location: 'Home' }, { op: 'char.add', name: 'Robin Hale', location: 'Home' }];
    for (let i = 0; i < 80; i++) ops.push({ op: 'fact.add', text: `Background detail number ${i} about the harbor and the weather and the old pier.` });
    ops.push({ op: 'fact.add', text: 'Sam lost his warehouse job three months ago.', tags: ['core'], keys: ['warehouse', 'layoff'] });
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'core-test', title: 'C', version: '1.0.0', start: { time: '2026-10-05T09:00', ops } });
    assert.match(renderPrompt(s, { budget: 3000 }).text, /Sam lost his warehouse job three months ago/);
    const r = applyOp(s, { op: 'fact.add', text: 'Robin pinned this.', tags: ['core'] }, { src: 'model' });
    assert.deepEqual(s.facts[r.id ?? Object.keys(s.facts).pop()].tags, []);
    assert.equal(applyOp(s, { op: 'fact.set', fact: 'robin-pinned-this', tags: ['core'] }, { src: 'model' }).ok, false);
    assert.equal(applyOp(s, { op: 'fact.set', fact: 'robin-pinned-this', tags: ['core'] }, { src: 'user' }).ok, true);
});
