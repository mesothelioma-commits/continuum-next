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
    assert.match(full, /Established facts:\n- The tripod in the closet has a broken leg/);
    const r = renderPrompt(s, { budget: 900, recentText: 'Can you grab the tripod from the closet?' });
    assert.match(r.text, /broken leg/);
    assert.ok(r.trimmed['Established facts'] > 0);
    assert.ok(r.text.length <= 900);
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
