// v0.69: standing go-aheads: given, widened, used, taken back, and brought up when unused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOp } from '../src/state/ops.js';
import { emptyState } from '../src/state/model.js';
import { renderPrompt } from '../src/render.js';
import { permitLines } from '../src/state/permits.js';

const M = { src: 'model', limits: { maxAdvanceMinutes: 1e9 } };
function home() {
    const s = emptyState();
    s.clock.now = '2026-10-05T09:00:00';
    const go = (op, ctx = M) => { const r = applyOp(s, op, ctx); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };
    go({ op: 'place.add', name: 'Living room', kind: 'room' }, { src: 'user' });
    go({ op: 'place.add', name: 'Harbor Gym', kind: 'gym' }, { src: 'user' });
    go({ op: 'char.add', name: 'Robin Hale', location: 'Living room' }, { src: 'user' });
    go({ op: 'char.add', name: 'Sam Carter', player: true, location: 'Living room' }, { src: 'user' });
    go({ op: 'scene.set', location: 'Living room' }, { src: 'user' });
    return { s, go };
}

test('a go-ahead is recorded once, can be widened, used and taken back', () => {
    const { s, go } = home();
    const id = go({ op: 'permit.add', who: 'Robin', from: 'Sam', what: 'photograph or film Sam any time for Robin\u2019s own collection, just telling Sam' }).id;
    assert.equal(go({ op: 'permit.add', who: 'Robin', from: 'Sam', what: 'Photograph or film Sam any time for Robin\u2019s own collection, just telling Sam' }).id, id, 'the same words again add nothing');
    assert.equal(Object.keys(s.permits).length, 1);
    go({ op: 'permit.add', who: 'Robin', from: 'Sam', what: 'photograph or film Sam any time, and keep copies of channel footage', permit: id });
    assert.match(s.permits[id].what, /channel footage/);
    assert.equal(applyOp(s, { op: 'permit.add', who: 'Sam', from: 'Sam', what: 'x' }, M).ok, false);
    go({ op: 'clock.advance', minutes: 30 }, { src: 'user' });
    go({ op: 'permit.use', permit: id });
    assert.equal(s.permits[id].uses, 1);
    assert.equal(s.permits[id].lastUsed, s.clock.now);
    go({ op: 'permit.end', permit: id });
    assert.deepEqual(s.permits, {});
});

test('an unused go-ahead is brought up once its hours pass, only with both there, and never for the player', () => {
    const { s, go } = home();
    const id = go({ op: 'permit.add', who: 'Robin', from: 'Sam', what: 'photograph or film Sam any time', every: 24 }).id;
    go({ op: 'permit.add', who: 'Sam', from: 'Robin', what: 'borrow Robin\u2019s car', every: 1 });
    assert.equal(permitLines(s).due.length, 0, 'just given');
    go({ op: 'clock.advance', minutes: 25 * 60 }, { src: 'user' });
    const due = permitLines(s).due;
    assert.equal(due.length, 1, 'the player\u2019s own go-ahead is never pushed');
    assert.match(due[0], /^Robin has a standing go-ahead from Sam \(photograph or film Sam any time\) and has not used it yet\. Sam wants it used: when a moment in this scene fits, Robin does it without asking/);
    const t = renderPrompt(s, { budget: 20000 }).text;
    assert.match(t, /Use it now[^]*Robin has a standing go-ahead/);
    assert.match(t, /Standing go-aheads[^]*- Robin may, without asking Sam first: photograph or film Sam any time \(not used yet\)/);
    go({ op: 'char.move', char: 'Sam', to: 'Harbor Gym' }, { src: 'user' });
    assert.equal(permitLines(s).due.length, 0, 'Sam is not here');
    go({ op: 'char.move', char: 'Sam', to: 'Living room' }, { src: 'user' });
    go({ op: 'permit.use', permit: id });
    assert.equal(permitLines(s).due.length, 0, 'just used');
    assert.match(permitLines(s).lines[0], /last used under an hour ago/);
    go({ op: 'clock.advance', minutes: 24 * 60 }, { src: 'user' });
    assert.match(permitLines(s).due[0], /has not used it since 24 hours ago/);
});

test('a go-ahead recorded the wrong way round (it names its own holder, not the giver) is turned round', () => {
    const { s, go } = home();
    const a = go({ op: 'permit.add', who: 'Sam', from: 'Robin', what: 'film or photograph Sam any time for her own collection, without asking' }).id;
    assert.equal(s.permits[a].who, s.characters[Object.keys(s.characters).find(k => s.characters[k].name === 'Robin Hale')].id);
    assert.match(s.permits[a].from, /sam/i);
    const b = go({ op: 'permit.add', who: 'Robin', from: 'Sam', what: 'grab Sam whenever she wants, without asking' }).id;
    assert.match(s.permits[b].who, /robin/i, 'the right way round stays as it is');
    const { due } = permitLines((s.clock.now = '2026-10-06T12:00:00', s));
    assert.ok(due.length === 2 && due.every(l => l.startsWith('Robin has a standing go-ahead from Sam')), due.join('\n'));
});
