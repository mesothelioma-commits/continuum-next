// Tests for reply repair (v0.97).
import test from 'node:test';
import assert from 'node:assert/strict';
import { repairReply } from '../src/repair.js';

const reply = '"You were laid off eleven days ago, Sam. Eleven." *She grins.* "Rent gets paid Friday."';

test('v0.97: exact, single matches are swapped for the true words', () => {
    const r = repairReply(reply, [
        { op: 'slip.add', find: 'laid off eleven days ago, Sam. Eleven.', fix: 'laid off three months ago, Sam. Three months.' },
        { op: 'slip.add', find: 'Rent gets paid Friday.', fix: 'Rent gets paid before the nineteenth.' },
    ]);
    assert.equal(r.text, '"You were laid off three months ago, Sam. Three months." *She grins.* "Rent gets paid before the nineteenth."');
    assert.equal(r.done.length, 2);
});

test('v0.97: missing, repeated, tiny or excess matches leave the reply alone', () => {
    const r = repairReply('one Eleven two Eleven', [
        { find: 'twelve', fix: 'x' }, { find: 'Eleven', fix: 'Three' }, { find: 'on', fix: 'x' },
    ]);
    assert.equal(r.text, 'one Eleven two Eleven');
    assert.deepEqual(r.skipped.map(x => x.why), ['not in the reply word for word', 'appears more than once', 'too short or too long to swap safely']);
    const many = repairReply('aaa bbb ccc ddd', [{ find: 'aaa', fix: '1' }, { find: 'bbb', fix: '2' }, { find: 'ccc', fix: '3' }, { find: 'ddd', fix: '4' }]);
    assert.equal(many.text, '1 2 3 ddd');
});

test('v0.97: a removal tidies the spacing; slips without find are not repairs', () => {
    const r = repairReply('She laughs , like last week at the gym , and sips.', [{ find: 'like last week at the gym ,', fix: '' }, { said: 'x', truth: 'y' }]);
    assert.equal(r.text, 'She laughs, and sips.');
    assert.equal(r.done.length, 1);
});

test('v0.99.16: a reply built on a mistake is marked whole: not patched, written again with the correction', async () => {
    const { parseCheck, redoLines, buildCheckPrompt } = await import('../src/repair.js');
    assert.match(buildCheckPrompt('notes', [], 'reply'), /"whole": true when the reply is built on the mistake/);
    assert.match(buildCheckPrompt('notes', [], 'reply'), /who showers first/);
    const ops = parseCheck('[{"said":"Robin is dressed and showers last","truth":"Robin showers next, right after Sam","find":"I\'m showering last","fix":"I\'m next","whole":true}]');
    assert.equal(ops[0].whole, true);
    const r = repairReply("Robin twirls in her dress. I'm showering last, remember?", ops);
    assert.equal(r.done.length, 0, 'not patched');
    assert.deepEqual(redoLines(ops), ['Correction: an earlier attempt at this reply had "Robin is dressed and showers last"; in fact Robin showers next, right after Sam. Write this reply by what is true.']);
    assert.deepEqual(redoLines(parseCheck('[{"said":"a","truth":"b","find":"xx a","fix":"xx b"}]')), [], 'an ordinary slip is patched, not redone');
});

test('v0.99.27: a find quoted without the reply\'s *italics* still matches, and the italics stay balanced', async () => {
    const { repairReply } = await import('../src/repair.js');
    const reply = '*Robin lies curled up.* "It\'s a good twist!" *He defends it and Robin cackles.* "It\'s the best twist," *he insists.* *Sam listens.*';
    const r = repairReply(reply, [{ find: 'He defends it and Robin cackles. "It\'s the best twist," he insists.', fix: 'Robin cackles.' }]);
    assert.equal(r.done.length, 1);
    assert.equal(r.text, '*Robin lies curled up.* "It\'s a good twist!" *Robin cackles.* *Sam listens.*');
    const opener = repairReply('"Hi." *She waves and he laughs.*', [{ find: 'Hi." She waves', fix: 'Hello." She waves' }]);
    assert.equal(opener.text, '"Hello." *She waves and he laughs.*');
});
