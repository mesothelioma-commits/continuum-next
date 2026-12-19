import test from 'node:test';
import assert from 'node:assert/strict';
import { applyFanText, parseWriter, pendingFanText, recordingMessages, sigOf, writerPrompt } from '../src/state/fantext.js';

function world() {
    const o = { id: 'v', name: 'Starlight', handle: '@late', fans: {}, comments: [
        { id: 'c1', at: '2026-10-07T07:00', user: 'old', kind: 'praise', text: 'Old and read', read: true, project: 'a' },
        { id: 'c2', at: '2026-10-07T08:00', user: 'kes', kind: 'question', text: 'Who did the tattoos?', read: false, project: 'a' },
        { id: 'c3', at: '2026-10-09T08:00', user: 'future', kind: 'praise', text: 'later', read: false, project: 'a' },
    ], inbox: [
        { id: 'm1', at: '2026-10-07T08:10', user: 'minty', kind: 'request', text: 'Could you record a good luck message? $20, by Thursday.', read: false, req: { kind: 'message', priceCents: 2000, due: '2026-10-08T20:00' } },
        { id: 'm2', at: '2026-10-07T08:20', user: 'x', kind: 'message', text: 'hi', read: false, blocked: true },
    ] };
    return { clock: { now: '2026-10-07T09:00' }, characters: { k: { name: 'Robin Hale' } }, outlets: { v: o },
        projects: { a: { id: 'a', title: 'First', participants: ['k'], release: { outlet: 'v', at: '2026-10-05T12:00', title: 'First', access: 'ppv' } } } };
}

test('pending fan words: arrived, unwritten, unblocked; requests first; old read items kept', () => {
    const s = world();
    const p = pendingFanText(s, { items: {} });
    assert.deepEqual(p.map(b => b.x.id), ['m1', 'c2']);
    const { systemPrompt, prompt } = writerPrompt(s, { items: {}, releases: { a: { text: 'Robin on the couch.' } } }, p);
    assert.match(systemPrompt, /adult subscription site/);
    assert.match(prompt, /run by Robin/);
    assert.match(prompt, /offers \$20; wants it by 2026-10-08 20:00/);
    assert.match(prompt, /"First" \(pay-per-view\): Robin on the couch/);
});

test('written words keep prices, lay over the state, and fall back when the item changes', () => {
    const s = world();
    const batch = pendingFanText(s, { items: {} });
    const words = parseWriter('```json\n{"m1": "omg could Robin do a lil good luck vid for my exam?? $20, need it by thurs 🙏", "c2": "ok but WHO did that sleeve"}\n```', batch);
    assert.equal(Object.keys(words).length, 2);
    assert.deepEqual(parseWriter('{"m1": "good luck vid pls"}', batch), {}, 'a request that lost its price is dropped');
    const store = { items: Object.fromEntries(batch.map(({ x }) => [x.id, { sig: sigOf(x), text: words[x.id] }])) };
    applyFanText(s, store);
    assert.equal(s.outlets.v.comments[1].text, 'ok but WHO did that sleeve');
    assert.equal(s.outlets.v.comments[1].gist, 'Who did the tattoos?');
    assert.equal(pendingFanText(s, store).length, 0);
    const t = world();
    t.outlets.v.comments[1].user = 'someone_else';
    applyFanText(t, store);
    assert.equal(t.outlets.v.comments[1].text, 'Who did the tattoos?', 'a different item under the same id keeps its own gist');
});

test('recording messages: while the project records, plus the message that stops it', () => {
    const rows = [{ index: 0 }, { index: 1, recording: ['a'] }, { index: 2, recording: ['a', 'b'] }, { index: 3 }, { index: 4 }];
    assert.deepEqual(recordingMessages(rows, 'a'), [1, 2, 3]);
});
