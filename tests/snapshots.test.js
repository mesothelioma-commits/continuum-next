import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/state/ops.js';
import { derive, messageKey } from '../src/state/history.js';
import { emptyState } from '../src/state/model.js';

function story(n) {
    const base = emptyState();
    base.clock.now = '2026-10-05T09:00:00';
    const chat = [], turns = {};
    for (let i = 0; i < n; i++) {
        const msg = { is_user: i % 2 === 1, name: i % 2 ? 'Sam' : 'Robin', mes: `message ${i}` };
        chat.push(msg);
        if (!msg.is_user) turns[messageKey(msg)] = { ops: [{ op: 'clock.advance', minutes: 7, src: 'model' }, { op: 'memory.add', text: `moment ${i}`, src: 'model' }] };
    }
    return { base, chat, turns };
}
const plain = r => JSON.parse(JSON.stringify({ state: r.state, rows: r.rows }));

test('replaying from snapshots gives exactly what a full replay gives, after a reply, a swipe, an edit and a retrack', () => {
    const { base, chat, turns } = story(230);
    const cache = {};
    const same = (c, t, label) => assert.deepEqual(plain(derive(base, c, t, undefined, { cache })), plain(derive(base, c, t)), label);
    same(chat, turns, 'first');
    assert.ok(cache.points.length >= 5);
    const more = [...chat, { is_user: true, name: 'Sam', mes: 'and then' }, { is_user: false, name: 'Robin', mes: 'new reply' }];
    const t2 = { ...turns, [messageKey(more.at(-1))]: { ops: [{ op: 'clock.advance', minutes: 30, src: 'model' }] } };
    same(more, t2, 'new reply');
    const swiped = [...more.slice(0, -1), { ...more.at(-1), mes: 'another swipe' }];
    same(swiped, t2, 'swipe');
    same(chat.map((x, i) => i === 120 ? { ...x, mes: 'edited' } : x), turns, 'edit in the middle');
    same(chat, { ...turns, [messageKey(chat[200])]: { ops: [{ op: 'clock.advance', minutes: 600, src: 'model' }] } }, 'retrack');
    same(chat, turns, 'back to the start');
});

test('a memory removed by hand stays removed on every replay', () => {
    const { base, chat, turns } = story(4);
    const first = derive(base, chat, turns);
    const id = first.state.memories[0].id;
    const t2 = { ...turns, [messageKey(chat[1])]: { ops: [{ op: 'memory.remove', memory: id, src: 'user' }] } };
    assert.deepEqual(derive(base, chat, t2).state.memories.map(m => m.text), ['moment 2']);
    const old = { ...turns, [messageKey(chat[1])]: { ops: [{ op: 'memory.remove', memory: 'm1-12345', src: 'user' }] } };
    assert.deepEqual(derive(base, chat, old).state.memories.map(m => m.text), ['moment 2'], 'an id from before v0.39 still finds it');
});
