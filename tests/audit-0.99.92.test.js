// v0.99.92: fixes from an outside engineering audit (ids are the audit's).
import test from 'node:test';
import assert from 'node:assert/strict';
import { setHost } from '../src/host.js';

test('LLM-101: an answer the tracker cannot read changes nothing; the turn keeps its tracking', async () => {
    const saved = globalThis.SillyTavern;
    delete globalThis.SillyTavern;
    const md = {}, settings = {}, said = [];
    let answer = '';
    const chat = [{ is_user: true, name: 'Sam Carter', mes: '*I put the kettle on.*' }, { is_user: false, name: 'Robin Hale', mes: '*Robin finds the good mugs.* "Tea it is."' }];
    setHost({
        name: 'test',
        ctx: () => ({ chat, chatMetadata: md, name1: 'Sam Carter', extensionSettings: settings, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'llm101', generateRaw: async () => answer }),
        notify: (level, text) => said.push([level, text]),
        changed() {}, newChat: async () => {}, hideMessage: async () => {}, imagine: async () => '',
    });
    try {
        const store = await import('../src/store.js');
        const { track } = await import('../src/tracker.js');
        const { messageKey } = await import('../src/state/history.js');
        const { buildBase } = await import('../src/campaign.js');
        const camp = { format: 'continuum-next/campaign@1', id: 'llm101', title: 'LLM-101', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
            { op: 'place.add', name: 'Kitchen' }, { op: 'char.add', name: 'Sam Carter', player: true, location: 'Kitchen' },
            { op: 'char.add', name: 'Robin Hale', location: 'Kitchen' }, { op: 'scene.set', location: 'Kitchen' }] } };
        await store.enable({ base: buildBase(camp), campaign: camp });
        Object.assign(store.settings(), { continuityCheck: false, continuityCall: false, replyRepair: false, toasts: true });
        answer = '{"ops":[{"op":"clock.advance","minutes":5},{"op":"fact.add","text":"Robin keeps the good mugs on the top shelf."}]}';
        const first = await track(1);
        assert.equal(first.applied, 2);
        const turn = () => md.continuumNext.turns[messageKey(chat[1])];
        assert.equal(turn().ops.length, 2);
        for (const bad of ['Sure! Here are the changes: none of note', '{"ops":[{"op":"clock.advance"', '']) {
            answer = bad;
            const r = await track(1, { force: true });
            assert.equal(r?.failed, true, JSON.stringify(bad));
            assert.equal(turn().ops.length, 2, 'the good tracking stays');
        }
        assert.match(said.at(-1)[1], /nothing was changed/);
        answer = '{"ops":[]}';
        const empty = await track(1, { force: true });
        assert.equal(empty.applied, 0, 'an answer that says "no changes" is still an answer');
    } finally {
        setHost(null);
        if (saved) globalThis.SillyTavern = saved;
    }
});

test('STATE-004: the receipt cap never drops a sale that has not been paid', async () => {
    const { applyOp } = await import('../src/state/ops.js');
    const { emptyState } = await import('../src/state/model.js');
    const U = { src: 'user', limits: { maxAdvanceMinutes: 1e9 } };
    for (const n of [499, 500, 501, 750]) {
        const s = emptyState();
        s.clock.now = '2026-10-05T09:00:00';
        assert.ok(applyOp(s, { op: 'account.add', name: 'Bank', cents: 0 }, U).ok);
        assert.ok(applyOp(s, { op: 'outlet.add', name: 'Site', holdHours: 24, payoutAccount: 'Bank', priceCents: 100 }, U).ok);
        for (let i = 0; i < n; i++) assert.ok(applyOp(s, { op: 'sale.record', outlet: 'Site' }, U).ok);
        assert.equal(s.outlets.site.receipts.length, n, 'nothing unpaid is dropped');
        assert.ok(applyOp(s, { op: 'clock.advance', minutes: 25 * 60 }, U).ok);
        assert.equal(s.accounts.bank.cents, n * 100, `${n} sales pay ${n * 100} cents`);
        assert.equal(s.outlets.site.paidCents, n * 100);
        assert.ok(applyOp(s, { op: 'sale.record', outlet: 'Site' }, U).ok);
        assert.ok(s.outlets.site.receipts.length <= Math.max(500, 1), 'paid ones are trimmed once over the cap');
        assert.ok(s.outlets.site.receipts.some(r => !r.paid), 'the new unpaid sale is kept');
    }
});

test('TIME-004: a long skip charges every bill, each dated when it came in, as stepping day by day does', async () => {
    const { applyOp } = await import('../src/state/ops.js');
    const { emptyState } = await import('../src/state/model.js');
    const U = { src: 'user', limits: { maxAdvanceMinutes: 1e9 } };
    const run = (stepDays, bill) => {
        const s = emptyState();
        s.clock.now = '2026-01-01T00:00:00';
        assert.ok(applyOp(s, { op: 'account.add', name: 'Bank', cents: 10_000_000 }, U).ok);
        assert.ok(applyOp(s, { op: 'bill.set', name: 'Bill', cents: 1000, account: 'Bank', autopay: true, ...bill }, U).ok);
        const end = Date.parse('2027-03-01T00:00:00Z');
        if (stepDays >= 1000) assert.ok(applyOp(s, { op: 'clock.set', time: '2027-03-01T00:00' }, U).ok);
        while (Date.parse(s.clock.now + 'Z') < end) {
            const left = (end - Date.parse(s.clock.now + 'Z')) / 60000;
            assert.ok(applyOp(s, { op: 'clock.advance', minutes: Math.min(left, stepDays * 1440) }, U).ok);
        }
        const tx = s.ledger.filter(l => /Bill/.test(l.memo));
        return { balance: s.accounts.bank.cents, count: tx.length, times: tx.map(l => l.at) };
    };
    for (const bill of [{ every: 'week', day: 'fri' }, { every: 'month', day: 31 }]) {
        const jump = run(1000, bill), stepped = run(1, bill);
        assert.equal(jump.count, stepped.count, `${bill.every}: same number of charges`);
        assert.equal(jump.balance, stepped.balance);
        assert.deepEqual(jump.times, stepped.times, 'each charge carries its own date');
        assert.equal(new Set(jump.times).size, jump.count);
    }
    const weekly = run(1000, { every: 'week', day: 'fri' });
    assert.equal(weekly.count, 60 + 1, 'Fridays from Jan 2, 2026 to Feb 26, 2027');
});

test('DATA-101: a deleted chat\'s open session never saves over a new chat that got its id', async () => {
    const { openDb } = await import('../app/db.mjs');
    const { createUser } = await import('../app/auth.mjs');
    const { importChat, messagesOf, toStChat, deleteChat } = await import('../app/chats.mjs');
    const { saveCharacter } = await import('../app/setup.mjs');
    const { closeSession, removeChat, view } = await import('../app/play.mjs');
    const { buildBase } = await import('../src/campaign.js');
    const camp = { format: 'continuum-next/campaign@1', id: 'data101', title: 'Data', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'place.add', name: 'Cafe' }, { op: 'char.add', name: 'Sam Carter', player: true, location: 'Cafe' }, { op: 'char.add', name: 'Robin Hale', location: 'Cafe' }, { op: 'scene.set', location: 'Cafe' }] } };
    const file = n => toStChat({ chat_metadata: { continuumNext: { v: 1, enabled: true, base: buildBase(camp), turns: {}, review: [] } }, user_name: 'Sam Carter', character_name: 'Robin Hale' },
        Array.from({ length: n }, (_, i) => ({ name: i % 2 ? 'Sam Carter' : 'Robin Hale', is_user: !!(i % 2), mes: `Line ${i}`, swipes: [`Line ${i}`], swipe_id: 0 })));
    for (const remove of ['removeChat', 'deleteChat (old path)']) {
        const db = openDb(':memory:');
        const u = createUser(db, { name: 'sam', password: 'correct horse' });
        const user = { id: u, name: 'sam', admin: false };
        saveCharacter(db, u, { name: 'Robin Hale', description: '', personality: '', scenario: '', first_mes: '', mes_example: '' });
        const keep = importChat(db, u, file(2), { source: 'upload' });
        const a = importChat(db, u, file(1), { source: 'upload' });
        await view(db, user, a);                                      // a is the open chat
        if (remove === 'removeChat') await removeChat(db, user, a); else deleteChat(db, u, a);
        const b = importChat(db, u, file(5), { source: 'upload' });
        assert.equal(b, a, 'the id is reused: the case that went wrong');
        await view(db, user, keep);                                   // switching saves whatever session is open
        assert.equal(messagesOf(db, b).length, 5, `${remove}: the new chat keeps all five messages`);
        closeSession();
    }
});

test('REPLAY-001: a message repeated word for word has its own turn; old chats keep theirs', async () => {
    const { derive, messageKey, stampKeys } = await import('../src/state/history.js');
    const { emptyState } = await import('../src/state/model.js');
    const { applyOp } = await import('../src/state/ops.js');
    const base = emptyState();
    base.clock.now = '2026-10-05T09:00:00';
    applyOp(base, { op: 'account.add', name: 'Bank', cents: 1000 }, { src: 'user' });
    const say = t => ({ is_user: true, name: 'Sam', mes: t });
    const chat = [say('I buy a coffee.'), { is_user: false, name: 'Robin', mes: 'Here you go.' }, say('I buy a coffee.'), { is_user: false, name: 'Robin', mes: 'Another one.' }];
    const k0 = messageKey(chat[0]);
    assert.equal(messageKey(chat[2]), k0, 'before: the same key');
    const turns = { [k0]: { ops: [{ op: 'money.tx', account: 'Bank', cents: -200, memo: 'coffee', src: 'user' }] } };
    let r = derive(base, chat, turns, {});
    assert.equal(r.state.accounts.bank.cents, 800, 'the first purchase counts once, not for both lines');
    assert.equal(stampKeys(chat), 0, 'already marked by derive');
    assert.equal(chat[2].extra.cnDup, 2);
    assert.equal(messageKey(chat[0]), k0, 'the first copy keeps its key (old chats keep their turns)');
    turns[messageKey(chat[2])] = { ops: [{ op: 'money.tx', account: 'Bank', cents: -200, memo: 'coffee 2', src: 'user' }] };
    assert.equal(derive(base, chat, turns, {}).state.accounts.bank.cents, 600, 'each purchase once');
    const left = chat.slice(2);                                     // the first exchange deleted
    assert.equal(derive(base, left, turns, {}).state.accounts.bank.cents, 800, 'deleting one keeps the other\'s');
    const sw = messageKey({ ...chat[2], mes: 'I buy a tea.' });
    assert.match(sw, /~2$/, 'its swipes stay apart from the first copy too');
});

test('ENG-001: a refused op leaves the state exactly as it was, nested steps included', async () => {
    const { applyOp } = await import('../src/state/ops.js');
    const { emptyState } = await import('../src/state/model.js');
    const U = { src: 'user', limits: { maxAdvanceMinutes: 1e9 } };
    const s = emptyState();
    s.clock.now = '2026-10-05T09:00:00';
    for (const op of [{ op: 'place.add', name: 'Home' }, { op: 'place.add', name: 'Pier' }, { op: 'char.add', name: 'Sam Carter', player: true, location: 'Home' },
        { op: 'account.add', name: 'Bank', cents: 5000, owner: 'Sam Carter' }, { op: 'travel.map', coords: { Home: [0, 0], Pier: [2, 0] } }]) assert.ok(applyOp(s, op, U).ok, op.op);
    const before = JSON.stringify(s);
    let r = applyOp(s, { op: 'money.tx', account: 'Bank', cents: -100, memo: { note: 'coffee' } }, U);
    assert.equal(r.ok, false, 'a memo that is not text is refused');
    assert.equal(JSON.stringify(s), before, 'and the balance is not lowered');
    r = applyOp(s, { op: 'travel', who: 'Sam Carter', to: 'Pier', by: 'rideshare', payFrom: 'Nobody Here' }, U);
    assert.equal(r.ok, false, 'an unknown payer is refused');
    assert.equal(JSON.stringify(s), before, 'and Sam has not moved');
    assert.ok(applyOp(s, { op: 'money.tx', account: 'Bank', cents: -100, memo: 'coffee' }, U).ok);
    assert.equal(s.accounts.bank.cents, 4900, 'an accepted op still writes');
    const kept = s.ledger;
    assert.ok(applyOp(s, { op: 'money.tx', account: 'Bank', cents: 50 }, U).ok);
    assert.equal(s.ledger, kept, 'the state holds its own objects, not the recorder\'s views');
    assert.equal(structuredClone(s).accounts.bank.cents, 4950);
    assert.ok(applyOp(s, { op: 'fact.add', text: 'Sam keeps a spare key.', knownBy: ['Sam Carter'], about: ['Sam Carter'] }, U).ok, 'about as a list of one');
    assert.ok(Object.values(s.facts).some(f => f.about === 'sam-carter'));
});

test('ENG-001: the recorder undoes bulk array changes and nested steps, and stores no views', async () => {
    const { guarded, rawOf } = await import('../src/state/journal.js');
    const s = { list: [{ n: 1 }, { n: 2 }, { n: 3 }, { n: 4 }], nums: [3, 1, 2], m: { a: 1 } };
    const before = JSON.stringify(s);
    assert.throws(() => guarded(s, v => {
        v.list.splice(0, 2);
        v.list.push({ n: 9, ref: v.m });
        v.nums.sort();
        v.nums.shift();
        v.list.unshift(v.list[0]);
        delete v.m.a;
        v.extra = { inner: v.list };
        throw new Error('refused');
    }), /refused/);
    assert.equal(JSON.stringify(s), before, 'all undone');
    // A nested step that fails is undone alone; the outer op keeps its own writes.
    guarded(s, v => {
        v.m.b = 2;
        assert.throws(() => guarded(v, w => { w.m.c = 3; w.list.reverse(); throw new Error('inner'); }));
        assert.equal(v.m.c, undefined);
        assert.equal(v.list[0].n, 1);
        v.list.splice(1, 1);
        v.keep = { ref: v.m, arr: [v.list[0]] };
    });
    assert.equal(s.m.b, 2);
    assert.deepEqual(s.list.map(x => x.n), [1, 3, 4]);
    assert.equal(rawOf(s.keep.ref), s.keep.ref, 'stored objects are plain, not views');
    assert.equal(s.keep.ref, s.m);
    assert.equal(s.keep.arr[0], s.list[0]);
    assert.doesNotThrow(() => structuredClone(s));
});
