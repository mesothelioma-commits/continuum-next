// v0.70: stances, willingness in the moment, stance shifts and pushing past a no.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOp } from '../src/state/ops.js';
import { emptyState } from '../src/state/model.js';
import { renderPrompt } from '../src/render.js';
import { pushLines, stanceFor, willingness } from '../src/state/stances.js';

const M = { src: 'model', limits: { maxAdvanceMinutes: 1e9 } }, U = { src: 'user' };
function home() {
    const s = emptyState();
    s.clock.now = '2026-10-05T21:00:00';
    const go = (op, ctx = U) => { const r = applyOp(s, op, ctx); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };
    go({ op: 'place.add', name: 'Bedroom', kind: 'room' });
    go({ op: 'char.add', name: 'Robin Hale', location: 'Bedroom' });
    go({ op: 'char.add', name: 'Sam Carter', player: true, location: 'Bedroom' });
    go({ op: 'scene.set', location: 'Bedroom' });
    go({ op: 'meter.define', id: 'arousal', name: 'Arousal' });
    go({ op: 'meter.define', id: 'stress', name: 'Stress' });
    go({ op: 'rel.set', from: 'Robin', to: 'Sam', values: { trust: 50, 'emotional safety': 50 } });
    return { s, go, set: (k, v) => { s.meters['robin-hale'] = { ...(s.meters['robin-hale'] ?? {}), [k]: v }; } };
}
const w = (s, key, o) => willingness(s, 'robin-hale', 'sam-carter', key, o).answer;

test('stances are set by the campaign or by hand, found by act id or words, and refused from the tracker', () => {
    const { s, go } = home();
    const id = go({ op: 'stance.set', who: 'Robin', what: 'anal sex', stance: 'Dislikes', act: 'anal' }).id;
    assert.equal(stanceFor(s, 'robin-hale', 'anal').id, id);
    assert.equal(stanceFor(s, 'robin-hale', 'anal sex').id, id);
    assert.equal(applyOp(s, { op: 'stance.set', who: 'Robin', what: 'x', stance: 'loves' }, M).ok, false);
    assert.equal(applyOp(s, { op: 'stance.set', who: 'Robin', what: 'x', stance: 'adores' }, U).ok, false);
    go({ op: 'stance.set', who: 'Robin', what: 'anal sex', stance: 'strong dislike' });
    assert.equal(Object.keys(s.stances['robin-hale']).length, 1, 'the same thing again is updated, not added');
    assert.equal(s.stances['robin-hale'][id].stance, 'strongly dislikes');
});

test('the moment moves a maybe: arousal, stress, trust, asking versus presuming, pushing', () => {
    const { s, go, set } = home();
    go({ op: 'stance.set', who: 'Robin', what: 'anal sex', stance: 'dislikes', act: 'anal' });
    go({ op: 'stance.set', who: 'Robin', what: 'oral', stance: 'loves' });
    assert.equal(w(s, 'oral'), 'yes');
    assert.equal(w(s, 'anal'), 'not now', 'a dislike, asked, cool-headed');
    assert.equal(w(s, 'anal', { how: 'narrate' }), 'no', 'a dislike, presumed');
    set('arousal', 90);
    go({ op: 'rel.set', from: 'Robin', to: 'Sam', values: { trust: 100, 'emotional safety': 100 } });
    assert.equal(w(s, 'anal'), 'conditions', 'worked up and trusting, asked: maybe, on conditions');
    assert.equal(w(s, 'anal', { how: 'narrate' }), 'not now', 'presumed rather than asked');
    set('stress', 90);
    assert.equal(w(s, 'anal'), 'not now');
    assert.equal(w(s, 'massage'), 'yes', 'no stance: depends on the moment, and the moment is good');
    go({ op: 'push.record', who: 'Robin', by: 'Sam', what: 'anal sex' }, M);
    assert.equal(w(s, 'massage'), 'not now', 'pushing sours everything for now');
    assert.equal(w(s, 'anal'), 'no');
});

test('a hard limit or firm limit is always no; an agreement is a yes; impaired waits', () => {
    const { s, go, set } = home();
    go({ op: 'stance.set', who: 'Robin', what: 'choking', stance: 'hard limit' });
    go({ op: 'limit.set', who: 'Robin', text: 'No spanking', firm: true });
    set('arousal', 100);
    assert.equal(w(s, 'choking'), 'no');
    assert.equal(w(s, 'spanking'), 'no');
    go({ op: 'stance.set', who: 'Robin', what: 'filming', stance: 'strongly dislikes' });
    assert.equal(w(s, 'filming'), 'no', 'a strong dislike never gives way in the moment');
    const d = go({ op: 'deal.propose', title: 'Try filming one time', by: 'Sam', with: ['Robin'] }, M).id;
    go({ op: 'deal.respond', deal: d, who: 'Robin', answer: 'yes' }, M);
    assert.equal(w(s, 'filming'), 'yes', 'an agreement both said yes to');
    assert.equal(w(s, 'swimming at night'), 'yes');
    assert.equal(w(s, 'swimming at night', { impaired: true }), 'not now', 'impaired: something new waits');
    go({ op: 'stance.set', who: 'Robin', what: 'kissing', stance: 'loves' });
    assert.equal(w(s, 'kissing', { impaired: true }), 'yes', 'something they enjoy does not wait');
});

test('stances move one step a day through the story; a hard limit only with an agreement', () => {
    const { s, go } = home();
    go({ op: 'stance.set', who: 'Robin', what: 'anal sex', stance: 'dislikes' });
    go({ op: 'stance.shift', who: 'Robin', stance: 'anal sex', toward: 'yes', why: 'They talked it through over coffee' }, M);
    assert.equal(stanceFor(s, 'robin-hale', 'anal sex').stance, 'neutral');
    assert.equal(applyOp(s, { op: 'stance.shift', who: 'Robin', stance: 'anal sex', toward: 'yes', why: 'again' }, M).ok, false, 'once a day');
    go({ op: 'clock.advance', minutes: 25 * 60 });
    go({ op: 'stance.set', who: 'Robin', what: 'choking', stance: 'hard limit' });
    assert.equal(applyOp(s, { op: 'stance.shift', who: 'Robin', stance: 'choking', toward: 'yes', why: 'asked nicely' }, M).ok, false);
    go({ op: 'stance.set', who: 'Robin', what: 'biting', stance: 'strongly dislikes' });
    assert.equal(applyOp(s, { op: 'stance.shift', who: 'Robin', stance: 'biting', toward: 'no', why: 'bad night' }, M).ok, false, 'never into a hard limit from the story');
});

test('pushing past a no costs trust, is remembered, and the third push ends it', () => {
    const { s, go } = home();
    go({ op: 'stance.set', who: 'Robin', what: 'anal sex', stance: 'hard limit' });
    const rel = () => s.relationships['robin-hale>sam-carter'].values;
    go({ op: 'push.record', who: 'Robin', by: 'Sam', what: 'anal sex' }, M);
    assert.deepEqual([rel().trust, rel().resentment], [42, 10], 'a hard limit counts double');
    assert.match(pushLines(s)[0], /^Robin told Sam no about anal sex and Sam pushed anyway \(just now\)\. Robin remembers it: hurt and wary/);
    go({ op: 'push.record', who: 'Robin', by: 'Sam', what: 'anal sex' }, M);
    go({ op: 'push.record', who: 'Robin', by: 'Sam', what: 'anal sex' }, M);
    assert.match(pushLines(s)[0], /Robin ends this, leaves or shuts it down/);
    assert.match(renderPrompt(s, { budget: 20000 }).text, /After a no[^]*Robin ends this/);
    go({ op: 'clock.advance', minutes: 13 * 60 });
    assert.deepEqual(pushLines(s), [], 'forgotten for the prompt after a while');
    assert.ok(rel().trust < 42, 'the trust lost stays lost');
});

test('panel: stances listed by person with a dropdown, a form that becomes stance.set, and recent pushes', async () => {
    const { stanceChangeOp, stanceFormOp, stancesBlock } = await import('../src/ui/stances-ui.js');
    const { s, go } = home();
    assert.match(stancesBlock(s, {}), /No stances recorded/);
    const id = go({ op: 'stance.set', who: 'Robin', what: 'anal sex', stance: 'dislikes', words: ['in her ass'] }).id;
    go({ op: 'push.record', who: 'Robin', by: 'Sam', what: 'anal sex' }, M);
    const html = stancesBlock(s, {});
    assert.match(html, /<b>Robin Hale<\/b>[^]*anal sex[^]*<option value="dislikes" selected>Dislikes<\/option>[^]*Also: in her ass/);
    assert.match(html, /Sam pushed Robin about anal sex/);
    const op = stanceChangeOp({ matches: q => q === '[data-cn-stance]', dataset: { who: 'robin-hale', cnStance: id }, value: 'neutral' }, s);
    assert.deepEqual(op, { op: 'stance.set', who: 'robin-hale', what: 'anal sex', stance: 'neutral' });
    go(op);
    assert.equal(s.stances['robin-hale'][id].stance, 'neutral');
    const fd = new FormData();
    for (const [k, v] of [['who', 'robin-hale'], ['what', 'being filmed'], ['stance', 'hard limit'], ['act', ''], ['words', 'record, camera ,']]) fd.set(k, v);
    assert.deepEqual(stanceFormOp(fd), { op: 'stance.set', who: 'robin-hale', what: 'being filmed', stance: 'hard limit', words: ['record', 'camera'] });
    go(stanceFormOp(fd));
    go({ op: 'stance.set', who: 'Robin', what: 'anal sex', remove: id });
    assert.deepEqual(Object.values(s.stances['robin-hale']).map(x => x.what), ['being filmed']);
});
