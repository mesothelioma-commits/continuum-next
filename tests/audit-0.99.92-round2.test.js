// Round 2 of the outside code audit (v0.99.92): one check per fix. Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOp } from '../src/state/ops.js';
import { emptyState } from '../src/state/model.js';

const U = { src: 'user', limits: { maxAdvanceMinutes: 1e9 } };
const M = { src: 'model', limits: { maxAdvanceMinutes: 600 } };
function world() {
    const s = emptyState();
    s.clock.now = '2026-10-05T09:00:00';
    for (const op of [{ op: 'place.add', name: 'Cafe' }, { op: 'char.add', name: 'Sam Carter', player: true, location: 'Cafe' }, { op: 'char.add', name: 'Robin Hale', location: 'Cafe' }])
        assert.ok(applyOp(s, op, U).ok, op.op);
    return s;
}

test('ENG-002: tracking never changes who the player is', () => {
    const s = world();
    applyOp(s, { op: 'char.set', char: 'Robin Hale', player: true }, M);
    applyOp(s, { op: 'char.set', char: 'Sam Carter', player: false }, M);
    assert.equal(s.characters['robin-hale'].player, false);
    assert.equal(s.characters['sam-carter'].player, true);
    assert.ok(applyOp(s, { op: 'char.add', name: 'Lee Moss', player: true, location: 'Cafe' }, M).ok);
    assert.equal(s.characters['lee-moss'].player, false);
    assert.ok(applyOp(s, { op: 'char.set', char: 'Robin Hale', player: true }, U).ok, 'by hand it still works');
    assert.equal(s.characters['robin-hale'].player, true);
});

test('TIME-101: plans, questions and "not" move no clock; things told as done do', async () => {
    const { playerSkip } = await import('../src/timeskip.js');
    for (const t of ['*I will hit the gym after we finish dinner.*', '*If the movie is over by nine, we go out.*', '*We did not finish the episode.*', 'Should we get dinner after the gym?'])
        assert.equal(playerSkip(t), null, t);
    assert.equal(playerSkip('*Two hours later, the movie is over.*').minutes, 120);
    assert.equal(playerSkip('*The movie ends and we stretch.*').minutes, 120);
    assert.equal(playerSkip('*We finish dinner.* "Tea?" *I ask.*').minutes, 45);
});

test('LLM-105: the newest message is always in the prompt, and an overflow is reported', async () => {
    const { buildPrompt } = await import('../app/prompt.mjs');
    const { readPreset } = await import('../app/stimport.mjs');
    const preset = readPreset({ temp_openai: 0.7, openai_max_context: 600, openai_max_tokens: 100, new_chat_prompt: '', new_example_chat_prompt: '', prompts: [{ identifier: 'main', role: 'system', content: 'Write.' }, { identifier: 'chatHistory', marker: true }],
        prompt_order: [{ character_id: 100001, order: [{ identifier: 'main', enabled: true }, { identifier: 'chatHistory', enabled: true }] }] });
    const chat = [{ name: 'Robin', mes: 'Hi.' }, { name: 'Sam', is_user: true, mes: `I say ${'many words '.repeat(400)} THE END` }];
    const r = buildPrompt({ preset, card: { name: 'Robin', description: '' }, persona: { name: 'Sam', description: '' }, chat, maxContext: 600, maxTokens: 100 });
    assert.ok(r.messages.some(m => m.content.includes('THE END')), 'the player\'s words are sent');
    assert.equal(r.over, true);
});

test('APP-104: a stream that breaks off is "incomplete", a finished one is not', async () => {
    const { stream } = await import('../app/llm.mjs');
    const sse = lines => ({ ok: true, body: (async function* () { for (const l of lines) yield new TextEncoder().encode(l); })() });
    const conn = { url: 'https://api.example/v1', model: 'm', preset: {} };
    const piece = t => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n`;
    let r = await stream(conn, [], {}, { fetchImpl: async () => sse([piece('Hel'), piece('lo'), 'data: {"choices":[{"delta":{"content":"x"\n'] ) });
    assert.equal(r.finish, 'incomplete');
    assert.equal(r.text, 'Hello');
    r = await stream(conn, [], {}, { fetchImpl: async () => sse([piece('Hi.'), `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n`, 'data: [DONE]\n']) });
    assert.equal(r.finish, 'stop');
});

test('LLM-108 and AUTH-101: a fact that has ended is left out of the checks, builders and campaigns', async () => {
    const { allFactLines } = await import('../src/repair.js');
    const { personaKnown } = await import('../src/personawriter.js');
    const { campaignFromState } = await import('../src/author.js');
    const s = world();
    applyOp(s, { op: 'fact.add', text: 'Robin may not leave the cafe tonight.', knownBy: ['all'], until: '2026-10-05T12:00' }, U);
    applyOp(s, { op: 'fact.add', text: 'Robin owns the cafe.', knownBy: ['all'] }, U);
    applyOp(s, { op: 'clock.advance', minutes: 600 }, U);
    assert.doesNotMatch(allFactLines(s), /may not leave/);
    assert.match(allFactLines(s), /owns the cafe/);
    assert.ok(!personaKnown(s, 'robin-hale').join('\n').includes('may not leave'));
    const c = campaignFromState(s, {}, { parts: ['facts'] });
    const texts = JSON.stringify(c);
    assert.ok(texts.includes('owns the cafe') && !texts.includes('may not leave'));
});

test('STATE-002: final pay with nowhere to go is kept and paid once there is an account', () => {
    const s = world();
    assert.ok(applyOp(s, { op: 'job.add', title: 'Barista', payCents: 1500, payday: 'weekly' }, U).ok);
    assert.ok(applyOp(s, { op: 'job.take', job: 'Barista', who: 'Robin Hale' }, U).ok);
    assert.ok(applyOp(s, { op: 'job.shift', job: 'Barista', who: 'Robin Hale', hours: 4 }, U).ok);
    assert.ok(applyOp(s, { op: 'job.leave', job: 'Barista', who: 'Robin Hale' }, U).ok);
    assert.equal(s.wagesOwed?.[0]?.cents, 6000, 'kept, not lost');
    assert.ok(applyOp(s, { op: 'account.add', name: 'Robin checking', cents: 0, owner: 'Robin Hale' }, U).ok);
    assert.ok(applyOp(s, { op: 'clock.advance', minutes: 30 }, U).ok);
    assert.equal(s.accounts['robin-checking'].cents, 6000);
    assert.equal(s.wagesOwed.length, 0);
});

test('REPLAY-004: removing a memory finds that memory, whatever was removed before it', async () => {
    const { derive } = await import('../src/state/history.js');
    const { messageKey } = await import('../src/state/history.js');
    const base = world();
    const chat = ['one', 'two', 'three', 'four'].map((t, i) => ({ name: i % 2 ? 'Sam Carter' : 'Robin Hale', is_user: !!(i % 2), mes: `Line ${t}` }));
    const turns = {};
    ['A', 'B', 'C'].forEach((x, i) => { turns[messageKey(chat[i])] = { ops: [{ op: 'memory.add', text: `Memory ${x}`, src: 'user' }] }; });
    const first = derive(base, chat, turns, {});
    const idC = first.state.memories.find(m => m.text === 'Memory C').id;
    turns[messageKey(chat[3])] = { ops: [{ op: 'memory.remove', memory: idC, src: 'user' }] };
    turns[messageKey(chat[0])].ops.push({ op: 'memory.remove', memory: first.state.memories[0].id, src: 'user' }); // A removed right away
    const r = derive(base, chat, turns, {});
    assert.deepEqual(r.state.memories.map(m => m.text), ['Memory B'], 'C is removed, not B');
    const legacy = emptyState(); legacy.clock.now = '2026-10-05T09:00:00';
    applyOp(legacy, { op: 'memory.add', text: 'Old one' }, U);
    const h = legacy.memories[0].id.slice(2);
    assert.ok(applyOp(legacy, { op: 'memory.remove', memory: `m1-${h}` }, U).ok, 'ids from before still found by their hash');
});

test('DATA-102: two campaigns whose names make the same file name both stay', async () => {
    const { openDb } = await import('../app/db.mjs');
    const { createUser } = await import('../app/auth.mjs');
    const { addToLibrary } = await import('../app/library.mjs');
    const { readUserFile } = await import('../app/setup.mjs');
    const db = openDb(':memory:');
    const u = createUser(db, { name: 'sam', password: 'correct horse' });
    const camp = id => ({ format: 'continuum-next/campaign@1', id, title: id, version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [{ op: 'place.add', name: 'Cafe' }, { op: 'char.add', name: 'Sam Carter', player: true, location: 'Cafe' }, { op: 'scene.set', location: 'Cafe' }] } });
    assert.deepEqual(addToLibrary(db, u, camp('world-sight')).refused, []);
    assert.deepEqual(addToLibrary(db, u, camp('worldsight')).refused, []);
    const idx = JSON.parse(readUserFile(db, u, 'continuum-library.json'));
    const files = idx.items.map(x => x.file);
    assert.equal(new Set(files).size, 2, 'two files');
    for (const it of idx.items) assert.equal(JSON.parse(readUserFile(db, u, it.file)).id, it.id);
});

test('SEC-102: a saved key is not sent to another service, and can be cleared', async () => {
    const { openDb } = await import('../app/db.mjs');
    const { saveConnection } = await import('../app/setup.mjs');
    const { readStSetup } = await import('../app/stimport.mjs');
    const db = openDb(':memory:');
    const secret = () => db.prepare('SELECT secret FROM connections WHERE id = ?').get('x').secret;
    saveConnection(db, { id: 'x', name: 'X', url: 'https://api.one.example/v1', model: 'a', key: 'k1' });
    saveConnection(db, { id: 'x', name: 'X', url: 'https://api.one.example/v2', model: 'b', key: '' });
    assert.equal(secret(), 'k1', 'same service: kept');
    saveConnection(db, { id: 'x', name: 'X', url: 'https://other.example/v1', model: 'b', key: '' });
    assert.equal(secret(), '', 'another service: dropped');
    saveConnection(db, { id: 'x', name: 'X', url: 'https://other.example/v1', model: 'b', key: 'k2' });
    saveConnection(db, { id: 'x', name: 'X', url: 'https://other.example/v1', model: 'b', clearKey: true });
    assert.equal(secret(), '');
    const st = readStSetup({ oai_settings: { chat_completion_source: 'custom', custom_url: 'https://api.one.example/v1', custom_model: 'm', prompts: [], prompt_order: [] },
        extension_settings: { connectionManager: { profiles: [{ id: 'p1', name: 'Same', api: 'custom', 'api-url': 'https://api.one.example/v1' }, { id: 'p2', name: 'Other', api: 'custom', 'api-url': 'https://other.example/v1' }] } } },
        { api_key_custom: [{ value: 'k', active: true }] });
    assert.deepEqual(st.profiles.map(p => p.key), ['k', '']);
});

test('REPLAY-005: one chat\'s entries at the same moment keep their order', async () => {
    const { pendingEntries } = await import('../src/state/world.js');
    const at = '2026-10-05T10:00:00';
    const entries = [{ id: 'wz', chat: 'b', at, op: { op: 'x' } }, { id: 'wa', chat: 'b', at, op: { op: 'y' } }, { id: 'wm', chat: 'a', at, op: { op: 'z' } }];
    assert.deepEqual(pendingEntries(entries, 'me').map(e => e.id), ['wm', 'wz', 'wa']);
});

test('LLM-107: a long message keeps its end for tracking', async () => {
    const { clipMiddle } = await import('../src/extract.js');
    const t = `START ${'x'.repeat(20000)} THE END`;
    const c = clipMiddle(t);
    assert.ok(c.startsWith('START') && c.endsWith('THE END') && c.length < 9200);
    assert.equal(clipMiddle('short'), 'short');
});

test('LLM-104: the same clock advance twice in one answer counts once', async () => {
    const { screen } = await import('../src/extract.js');
    const { keep, dropped } = screen([{ op: 'clock.advance', minutes: 30 }, { op: 'clock.advance', minutes: 30 }, { op: 'clock.advance', minutes: 15 }]);
    assert.deepEqual(keep.filter(o => o.op === 'clock.advance').map(o => o.minutes), [30, 15]);
    assert.equal(dropped.length, 1);
});

test('TIME-001/002/003: events moved to the past are due; impossible times refused; decay is step-size free', async () => {
    const { isTime } = await import('../src/clock.js');
    const s = world();
    assert.ok(applyOp(s, { op: 'event.add', title: 'Call', at: '2026-10-05T15:00' }, U).ok);
    assert.ok(applyOp(s, { op: 'event.set', event: 'Call', at: '2026-10-05T08:00' }, U).ok);
    assert.equal(Object.values(s.schedule)[0].status, 'due');
    for (const t of ['2026-02-30T10:00', '2026-10-05T25:00', '0099-01-01T10:00', '2026-10-05T24:30']) assert.equal(isTime(t), false, t);
    for (const t of ['2028-02-29T10:00', '2026-10-05T24:00', '2026-10-05T23:59:59']) assert.equal(isTime(t), true, t);
    const run = step => {
        const x = world();
        applyOp(x, { op: 'meter.define', id: 'calm', name: 'Calm', min: 0, max: 100, decayPerHour: 1 }, U);
        applyOp(x, { op: 'meter.set', owner: 'Sam Carter', meter: 'calm', value: 50 }, U);
        for (let m = 0; m < 180; m += step) applyOp(x, { op: 'clock.advance', minutes: step }, U);
        return x.meters['sam-carter'].calm;
    };
    assert.ok(Math.abs(run(1) - run(180)) < 0.01, `${run(1)} vs ${run(180)}`);
});

test('TIME-006: the weekly column uses only news that has happened', async () => {
    const { pendingNews } = await import('../src/state/newstext.js');
    const s = world();
    s.clock.now = '2026-10-06T12:00:00'; // a Tuesday
    s.citylife = { log: [] };
    s.news = [{ at: '2026-10-05T10:00:00', headline: 'Market opens' }, { at: '2026-10-06T09:00:00', headline: 'Bridge repaired' }, { at: '2026-10-09T10:00:00', headline: 'Fair on Friday' }];
    const col = pendingNews(s, {}, { max: 10 }).find(x => x.kind === 'column');
    assert.deepEqual(col.facts.news, ['Market opens', 'Bridge repaired']);
});

test('LLM-005: a fan line with the price changed tenfold is not used', async () => {
    const { parseWriter } = await import('../src/state/fantext.js');
    const x = { id: 'c1', kind: 'request', text: 'Custom video, $20', user: 'pine' };
    assert.deepEqual(parseWriter('{"c1":"Could you make me one? $200 is fine"}', [{ o: null, x }]), {});
    assert.deepEqual(parseWriter('{"c1":"Would love a custom one for $20!"}', [{ o: null, x }]), { c1: 'Would love a custom one for $20!' });
});

test('LLM-109: the newest message keeps its end in a handoff', async () => {
    const { buildHandoff } = await import('../src/handoff.js');
    const chat = [{ name: 'Robin', mes: 'Hello.' }, { name: 'Sam', is_user: true, mes: `${'words '.repeat(2000)}THE QUESTION?` }];
    const h = buildHandoff({ chat });
    assert.match(h.quotes.at(-1).text, /THE QUESTION\?$/);
});

test('APP-105: a refused settings change leaves the reading settings as they were', async () => {
    const { openDb } = await import('../app/db.mjs');
    const { createUser } = await import('../app/auth.mjs');
    const { saveSettings, readingOf } = await import('../app/settings.mjs');
    const db = openDb(':memory:');
    const user = { id: createUser(db, { name: 'sam', password: 'correct horse' }), name: 'sam', admin: false };
    const before = JSON.stringify(readingOf(db, user.id));
    assert.throws(() => saveSettings(db, user, { reading: { size: 24 }, budget: 5 }));
    assert.equal(JSON.stringify(readingOf(db, user.id)), before);
});

test('PACK-001: a pack in a format this version cannot read is refused', async () => {
    const { checkCampaign } = await import('../src/campaign.js');
    const c = { format: 'continuum-next/campaign@1', id: 'p', title: 'P', version: '1.0.0', start: { ops: [] }, packs: [{ format: 'continuum-next/pack@2', id: 'gear', version: '2.0.0', ops: [] }] };
    assert.ok(checkCampaign(c).some(e => /pack gear: format/.test(e)));
});

test('REPLAY-002: a lost reply\'s own fixes are offered even when it shares one with a newer one', async () => {
    const { lostHandOps } = await import('../src/state/history.js');
    const pay = { op: 'money.tx', account: 'Bank', cents: -500, src: 'user' };
    const clock = { op: 'clock.advance', minutes: 20, src: 'user' };
    const turns = { old: { at: 1, ops: [pay, clock] }, newer: { at: 2, ops: [pay] } };
    const lost = lostHandOps(turns, new Set());
    assert.ok(lost.some(e => e.ops.some(o => o.op === 'clock.advance')), 'the older clock fix is offered');
});

test('STATE-001: removing someone leaves what is at a place of the same id, and clears what they owned', () => {
    const s = world();
    assert.ok(applyOp(s, { op: 'place.add', name: 'Lee', id: 'lee' }, U).ok);
    assert.ok(applyOp(s, { op: 'char.add', name: 'Lee', id: 'lee', location: 'Cafe' }, U).ok);
    assert.ok(applyOp(s, { op: 'item.add', name: 'Chair', at: 'lee' }, U).ok);
    assert.ok(applyOp(s, { op: 'item.add', name: 'Bag', carriedBy: 'lee', owner: 'lee' }, U).ok);
    assert.ok(applyOp(s, { op: 'char.remove', char: 'lee' }, U).ok);
    const chair = Object.values(s.items).find(i => i.name === 'Chair'), bag = Object.values(s.items).find(i => i.name === 'Bag');
    assert.deepEqual(chair.holder, { type: 'place', ref: 'lee' });
    assert.deepEqual(bag.holder, { type: 'place', ref: 'cafe' }, 'left where they were');
    assert.equal(bag.owner, null);
});

test('AUTH-102: a campaign of the world alone has who is where, not their details', async () => {
    const { campaignFromState } = await import('../src/author.js');
    const s = world();
    applyOp(s, { op: 'char.set', char: 'Robin Hale', appearance: 'red scarf', notes: 'secret note' }, U);
    const c = JSON.stringify(campaignFromState(s, {}, { parts: ['world'] }));
    assert.ok(c.includes('Robin Hale') && !c.includes('red scarf') && !c.includes('secret note'));
});
