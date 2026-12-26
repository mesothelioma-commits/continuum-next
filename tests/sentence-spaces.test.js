import test from 'node:test';
import assert from 'node:assert/strict';
import { sentenceSpaces } from '../src/style.js';
import { spaceHistory } from '../src/inject.js';

test('v0.99.89: glued sentences get their space back', () => {
    assert.equal(sentenceSpaces('"Deal.Noted.File it under \'unlikely but honorable.\'"'), '"Deal. Noted. File it under \'unlikely but honorable.\'"');
    assert.equal(sentenceSpaces('"Committee adjourned then.Current configuration final."'), '"Committee adjourned then. Current configuration final."');
    assert.equal(sentenceSpaces('"Logistics TBD.That\'s a someday-file item. I WANT IT.Now."'), '"Logistics TBD. That\'s a someday-file item. I WANT IT. Now."');
    assert.equal(sentenceSpaces('Really?I think so.I\'m in.A pause.'), 'Really? I think so. I\'m in. A pause.');
    for (const ok of ['Already spaced. Fine.', 'U.S. trip', 'U.S.Army', 'e.g. this', 'version 0.99.89', 'example.com', 'Mr. Smith', '...Then what?', 'Wait…Then']) assert.equal(sentenceSpaces(ok), ok);
});

test('v0.99.89: the history the model reads has the spaces back; player messages are left', () => {
    const chat = [{ is_user: true, mes: 'ok.Go' }, { is_user: false, mes: 'Alright.Under oath.' }];
    assert.equal(spaceHistory(chat), 1);
    assert.equal(chat[1].mes, 'Alright. Under oath.');
    assert.equal(chat[0].mes, 'ok.Go');
});
