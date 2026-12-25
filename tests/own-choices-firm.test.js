// v0.99.76: the Firm setting (every message: the others decide what they do) and stance suggestions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOp } from '../src/state/ops.js';
import { emptyState } from '../src/state/model.js';
import { attemptLines, readAttempts } from '../src/attempts.js';
import { parseStances, stancePrompt, stanceSaveOps } from '../src/state/stancegen.js';

const U = { src: 'user', limits: { maxAdvanceMinutes: 1e9 } };
function room() {
    const s = emptyState();
    s.clock.now = '2026-10-05T20:00:00';
    const go = op => { const r = applyOp(s, op, U); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };
    go({ op: 'place.add', name: 'Harbor View', kind: 'building' });
    go({ op: 'place.add', name: 'Kitchen', kind: 'room', parent: 'Harbor View' });
    go({ op: 'char.add', name: 'Robin Hale', location: 'Kitchen' });
    go({ op: 'char.add', name: 'Sam Carter', player: true, location: 'Kitchen' });
    go({ op: 'scene.set', location: 'Harbor View' });
    go({ op: 'stance.set', who: 'Robin', what: 'lending money', stance: 'dislikes' });
    return { s, go };
}

test('firm: any message with someone here says the player writes only for their character, with what each dislikes', () => {
    const { s } = room();
    // "she", not the name: the old reading never noticed it.
    const r = readAttempts(s, null, 'I come up behind her and she melts into my arms, kissing me back.');
    assert.deepEqual(r.present, ['robin-hale']);
    const firm = attemptLines(s, r, { strict: 'firm' }).join('\n');
    assert.match(firm, /writes only for Sam/);
    assert.match(firm, /not bound by it/);
    assert.match(firm, /Robin \(.*dislikes lending money/);
    assert.match(firm, /only the gist/);
    // Lighter: no name as a subject, no line.
    assert.equal(attemptLines(s, r, { strict: 'hope' }).length, 0);
});

test('stance suggestions: the prompt lists open catalog acts; the parser keeps only new, valid stances; save ops', () => {
    const { s } = room();
    const acts = [{ id: 'anal', label: 'Anal sex' }, { id: 'kissing', label: 'Kissing' }];
    const { prompt } = stancePrompt(s, 'robin-hale', acts);
    assert.match(prompt, /lending money: dislikes/);
    assert.match(prompt, /anal: Anal sex/);
    const out = parseStances(s, 'robin-hale', 'Here: {"stances":[{"what":"Anal sex","act":"anal","stance":"dislikes","note":"(guess)"},{"what":"lending money","stance":"loves"},{"what":"Being filmed","act":"nope","stance":"enjoys","words":["on camera"]},{"what":"Skydiving","stance":"sort of"}]}', acts);
    assert.deepEqual(out.map(x => [x.what, x.act, x.stance]), [['Anal sex', 'anal', 'dislikes'], ['Being filmed', null, 'enjoys']]);
    const ops = stanceSaveOps('Robin Hale', out);
    for (const op of ops) assert.ok(applyOp(s, op, U).ok);
    assert.equal(Object.keys(s.stances['robin-hale']).length, 3);
    assert.deepEqual(parseStances(s, 'robin-hale', 'not json'), []);
});
