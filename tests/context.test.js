import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState } from '../src/state/model.js';
import { applyOp } from '../src/state/ops.js';
import { pack, relevance, renderPrompt, sigWords } from '../src/render.js';

function world() {
    const s = emptyState();
    s.clock.now = '2026-10-05T09:00:00';
    for (const op of [
        { op: 'place.add', name: 'Kitchen' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Kitchen' },
        { op: 'char.add', name: 'Robin Hale', location: 'Kitchen' },
        { op: 'scene.set', location: 'Kitchen' },
    ]) assert.equal(applyOp(s, op, { src: 'user' }).ok, true);
    return s;
}

test('relevance favors lines about what is happening now', () => {
    const focus = { words: sigWords('Robin pours coffee and asks about the camera lens'), names: ['robin'] };
    assert.ok(relevance('The camera lens cost $600', focus) > relevance('Rent is due on the 19th', focus));
    assert.ok(relevance('Robin hates decaf', focus) > 0, 'name of someone present counts');
});

test('facts are ordered by relevance; trimming cuts the least relevant, not the whole section', () => {
    const s = world();
    for (let i = 0; i < 30; i++) applyOp(s, { op: 'fact.add', text: `Filler fact number ${i} about an unrelated old neighbor and gardening`, knownBy: 'all' }, { src: 'user' });
    applyOp(s, { op: 'fact.add', text: 'The tripod in the closet has a broken leg', knownBy: 'all' }, { src: 'user' });
    const full = renderPrompt(s, { budget: 100000, recentText: 'Can you grab the tripod from the closet?' }).text;
    assert.match(full, /Established facts:\n\(Settled things[^\n]*\n- The tripod in the closet has a broken leg/);
    const r = renderPrompt(s, { budget: 900, recentText: 'Can you grab the tripod from the closet?' });
    assert.match(r.text, /broken leg/);
    assert.ok(r.trimmed['Established facts'] > 0);
    // v0.99.15: established facts keep their most relevant few even past the budget.
    assert.ok(r.text.length < full.length);
    const kept = (r.text.match(/Filler fact number/g) ?? []).length;
    assert.ok(kept > 0 && kept < 13, `the most relevant facts stay, the rest go (${kept} fillers kept)`);
});

test('memories mix importance with relevance', () => {
    const s = world();
    applyOp(s, { op: 'memory.add', text: 'They first talked about Japan in high school', weight: 2 }, { src: 'user' });
    for (let i = 0; i < 14; i++) applyOp(s, { op: 'memory.add', text: `Ordinary evening ${i} watching television`, weight: 3 }, { src: 'user' });
    const r = renderPrompt(s, { budget: 100000, recentText: 'We should finally go to Japan.' }).text;
    assert.match(r, /Japan in high school/, 'a relevant lower-weight memory makes the cut');
});

test('story summaries trim oldest first; untrimmable sections are dropped whole', () => {
    const secs = [
        { priority: 0, title: 'Now', lines: ['Time: 9 AM'] },
        { priority: 2, title: 'Earlier', lines: ['- oldest chapter text here', '- middle chapter text here', '- newest chapter text here'], trim: 'start' },
        { priority: 3, title: 'Money', lines: ['- Rent $2,500 due', '- Card $300'] },
    ];
    const r = pack(secs, 90);
    assert.deepEqual(r.dropped, ['Money']);
    assert.match(r.text, /newest/);
    assert.doesNotMatch(r.text, /oldest/);
});

test('facts established in play in the last two story days outrank the campaign\u2019s background facts', () => {
    const s = world();
    // Thirty background facts that match the moment better than anything new.
    for (let i = 0; i < 30; i++) applyOp(s, { op: 'fact.add', text: `Background note ${i} about the tripod and the closet`, knownBy: 'all' }, { src: 'campaign' });
    applyOp(s, { op: 'fact.add', text: 'Rule for the channel: nothing goes up until both have watched it', knownBy: 'all' }, { src: 'model' });
    assert.equal(Object.values(s.facts).find(f => /Rule for the channel/.test(f.text)).played, true);
    assert.ok(!Object.values(s.facts).find(f => /Background note 0/.test(f.text)).played);
    const t = renderPrompt(s, { budget: 100000, recentText: 'Grab the tripod from the closet' }).text;
    const est = t.slice(t.indexOf('Established facts:'), t.indexOf('\n\n', t.indexOf('Established facts:')));
    assert.match(est, /Rule for the channel/);
    // Three story days later it is background like the rest.
    applyOp(s, { op: 'clock.advance', minutes: 3 * 1440 }, { src: 'user', limits: { maxAdvanceMinutes: 1e9 } });
    const later = renderPrompt(s, { budget: 100000, recentText: 'Grab the tripod from the closet' }).text;
    const est2 = later.slice(later.indexOf('Established facts:'), later.indexOf('\n\n', later.indexOf('Established facts:')));
    assert.doesNotMatch(est2, /Rule for the channel/);
});

test('v0.90.1: facts are framed as settled (not a rulebook), and the tracker is told a passing order is not a fact', async () => {
    const s = world();
    applyOp(s, { op: 'fact.add', text: 'They agreed to read the comments together', knownBy: 'all' }, { src: 'user' });
    assert.match(renderPrompt(s, { budget: 100000 }).text, /nobody recites, restates or enforces them/);
    const src = (await import('node:fs')).readFileSync(new URL('../src/extract.js', import.meta.url), 'utf8');
    assert.match(src, /never as one person's rule/);
});

test('v0.94.2: a fact that says "tonight" shows the day it was said once that day is over', async () => {
    const { renderPrompt } = await import('../src/render.js');
    const s = emptyState();
    applyOp(s, { op: 'clock.set', time: '2026-10-07T20:00' }, { src: 'user' });
    applyOp(s, { op: 'fact.add', text: 'Tonight: a movie and no phones.' }, { src: 'user' });
    assert.doesNotMatch(renderPrompt(s, { budget: 100000 }).text, /\(said Wednesday/);
    applyOp(s, { op: 'clock.set', time: '2026-10-08T09:00' }, { src: 'user' });
    const text = renderPrompt(s, { budget: 100000 }).text;
    assert.match(text, /Tonight: a movie and no phones\. \(said Wednesday, October 7\)/);
    assert.match(text, /never invent a past event/);
});
