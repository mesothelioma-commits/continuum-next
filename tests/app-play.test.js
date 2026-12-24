// The Continuum app's play loop: SillyTavern setup import, the prompt as SillyTavern builds it, and a
// turn (send, stream, track, regenerate) against a fake model service.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { openDb } from '../app/db.mjs';
import { createUser } from '../app/auth.mjs';
import { importChat, messagesOf, getChat, toStChat } from '../app/chats.mjs';
import { saveCharacter, saveConnection } from '../app/setup.mjs';
import { buildPrompt, exampleBlocks, macros, requestBody } from '../app/prompt.mjs';
import { parseYamlish, readCard, readPreset, readStSetup } from '../app/stimport.mjs';
import { closeSession, playTurn, pickVersion, useModel, view } from '../app/play.mjs';
import { buildBase } from '../src/campaign.js';

const PRESET = readPreset({
    temp_openai: 0.7, openai_max_context: 4000, openai_max_tokens: 200, new_chat_prompt: '[Start a new Chat]', new_example_chat_prompt: '[Example Chat]',
    custom_include_body: 'min_p: 0.05\nvenice_parameters:\n  include_venice_system_prompt: false\nstop_list: ["\\n", ":"]',
    prompts: [
        { identifier: 'main', role: 'system', content: "Write {{char}}'s next reply in a fictional chat between {{char}} and {{user}}." },
        { identifier: 'personaDescription', marker: true }, { identifier: 'charDescription', marker: true }, { identifier: 'charPersonality', marker: true },
        { identifier: 'dialogueExamples', marker: true }, { identifier: 'chatHistory', marker: true },
        { identifier: 'jailbreak', role: 'system', content: 'Stay in the present tense.' },
    ],
    prompt_order: [{ character_id: 100001, order: ['main', 'personaDescription', 'charDescription', 'charPersonality', 'dialogueExamples', 'chatHistory', 'jailbreak'].map(identifier => ({ identifier, enabled: true })) }],
});
const CARD = { name: 'Robin Hale', description: 'Robin runs the cafe at Harbor View.', personality: 'Warm and quick.', scenario: '', first_mes: '', mes_example: '<START>\n{{user}}: "Hi."\n{{char}}: "Hello there."\r\nShe waves.', system_prompt: '', post_history_instructions: '', depth_prompt: { prompt: 'Keep Robin cheerful.', depth: 1, role: 'system' } };
const PERSONA = { name: 'Sam Carter', description: 'I am {{user}}, a regular at the cafe.', position: 0, depth: 2, role: 0 };

function chatFile() {
    const camp = { format: 'continuum-next/campaign@1', id: 'app-test', title: 'App test', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'place.add', name: 'Harbor View' }, { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
        { op: 'char.add', name: 'Robin Hale', location: 'Harbor View' }, { op: 'scene.set', location: 'Harbor View' }] } };
    const header = { chat_metadata: { continuumNext: { v: 1, enabled: true, base: buildBase(camp), turns: {}, review: [] } }, user_name: 'unused', character_name: 'unused' };
    return toStChat(header, [{ name: 'Robin Hale', is_user: false, mes: 'Morning. *She hands over a mug.*', swipes: ['Morning. *She hands over a mug.*'], swipe_id: 0 }]);
}

test('a character card reads from its PNG text chunk; the include-body YAML and live sampler names read', () => {
    const json = Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: 'Robin Hale', description: 'd', extensions: { depth_prompt: { prompt: 'p', depth: 2, role: 'system' } } } })).toString('base64');
    const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8); return b; };
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', Buffer.alloc(13)), chunk('tEXt', Buffer.from(`chara\0${json}`, 'latin1')), chunk('IDAT', deflateSync(Buffer.alloc(1))), chunk('IEND', Buffer.alloc(0))]);
    const card = readCard(png);
    assert.equal(card.name, 'Robin Hale');
    assert.deepEqual(card.depth_prompt, { prompt: 'p', depth: 2, role: 'system' });
    assert.deepEqual(parseYamlish('a: 1\nb:\n  c: "x"\n  d: false\ne: ["\\n", "*"]'), { a: 1, b: { c: 'x', d: false }, e: ['\n', '*'] });
    assert.equal(PRESET.temperature, 0.7);
    const setup = readStSetup({ oai_settings: { chat_completion_source: 'custom', custom_url: 'https://api.example/v1', custom_model: 'm1', prompts: [], prompt_order: [] }, power_user: { custom_stopping_strings: '["\\nOOC:"]', personas: { 'a.png': 'Sam Carter' }, persona_descriptions: { 'a.png': { description: 'x', connections: [{ type: 'character', id: 'Robin Hale.png' }] } } } }, { api_key_custom: [{ value: 'k', active: true }] });
    assert.equal(setup.story.key, 'k');
    assert.deepEqual(setup.story.stop, ['\nOOC:']);
    assert.deepEqual(setup.personas[0].characters, ['Robin Hale.png']);
});

test('the prompt follows SillyTavern: preset order, persona and card in their slots, examples, notes at a depth, history that fits', () => {
    assert.equal(macros('{{char}} and {{user}}{{// gone}}', { char: 'A', user: 'B' }), 'A and B');
    assert.deepEqual(exampleBlocks('<START>\nB: "hi"\nA: "yo"\nmore', 'B', 'A')[0].map(x => x.name), ['example_user', 'example_assistant']);
    const chat = Array.from({ length: 40 }, (_, i) => ({ name: i % 2 ? 'Sam Carter' : 'Robin Hale', is_user: !!(i % 2), mes: `Message ${i} ${'words '.repeat(60)}` }));
    const ext = { 'continuum-next': { value: 'Story notes', position: 1, depth: 1, role: 0 }, 'continuum-next-style': { value: 'Your turn', position: 1, depth: 0, role: 0 }, DEPTH_PROMPT: { value: 'Keep Robin cheerful.', position: 1, depth: 1, role: 0 } };
    const { messages, first } = buildPrompt({ preset: PRESET, card: CARD, persona: PERSONA, chat, ext });
    assert.equal(messages[0].content, "Write Robin Hale's next reply in a fictional chat between Robin Hale and Sam Carter.");
    assert.equal(messages[1].content, 'I am Sam Carter, a regular at the cafe.');
    assert.equal(messages[2].content, CARD.description);
    assert.deepEqual(messages.slice(4, 7).map(m => [m.content, m.name]), [['[Example Chat]', undefined], ['"Hi."', 'example_user'], ['"Hello there."\nShe waves.', 'example_assistant']]);
    assert.equal(messages.at(-1).content, 'Stay in the present tense.');
    assert.equal(messages.at(-2).content, 'Your turn');
    assert.equal(messages.at(-3).content, chat.at(-1).mes);
    assert.equal(messages.at(-4).content, 'Keep Robin cheerful.\nStory notes', 'same depth and role: joined, in key order');
    assert.ok(first > 0 && first < 40, 'older messages that do not fit are left out');
    assert.equal(messages.find(m => m.content === '[Start a new Chat]') ? 1 : 0, 1);
    const body = requestBody({ model: 'm1', preset: PRESET, stop: ['\nOOC:'] }, messages, { stream: true });
    assert.equal(body.temperature, 0.7);
    assert.equal(body.min_p, 0.05);
    assert.deepEqual(body.venice_parameters, { include_venice_system_prompt: false });
    assert.deepEqual(body.stop, ['\nOOC:']);
});

test('a turn: the player writes, the reply streams in and is tracked; Regenerate keeps the old reply as a version', async () => {
    const db = openDb(':memory:');
    const u = createUser(db, { name: 'sam', password: 'correct horse' });
    const user = { id: u, name: 'sam', admin: false };
    saveConnection(db, { id: 'main', name: 'Story', url: 'https://api.example/v1', model: 'story-1', key: 'secret', preset: PRESET, stop: [] });
    saveCharacter(db, u, CARD);
    db.prepare('INSERT INTO personas (user_id, name, data) VALUES (?, ?, ?)').run(u, 'Sam Carter', JSON.stringify({ description: PERSONA.description, position: 0, depth: 2, role: 0, characters: ['Robin Hale.png'] }));
    const id = importChat(db, u, chatFile(), { source: 'sillytavern:default-user/chats/Robin Hale/Robin - 1.jsonl' });
    assert.equal(getChat(db, u, id).character, 'Robin Hale', 'the character comes from the folder when the header says "unused"');

    const sent = [];
    let n = 0;
    useModel({
        async stream(conn, messages, _o, { onText }) {
            sent.push({ conn, messages });
            n++;
            for (const piece of [`Reply ${n}: `, '*She smiles.* ', '"Twenty minutes later, then."']) onText(piece);
            return { text: `Reply ${n}: *She smiles.* "Twenty minutes later, then."`, usage: null };
        },
        async complete(conn, messages) {
            const sys = messages[0]?.content ?? '';
            // The tracker gets ops; any other background call gets a plain answer.
            const content = /ops/i.test(sys) ? '{"ops":[{"op":"clock.advance","minutes":20}]}' : 'OK';
            return { choices: [{ message: { content } }] };
        },
    });
    try {
        const events = [];
        const r = await playTurn(db, user, id, { kind: 'send', text: 'I sip the coffee.' }, (e, d) => events.push([e, d]));
        assert.deepEqual(events.filter(([e]) => e === 'text').map(([, d]) => d).join(''), 'Reply 1: *She smiles.* "Twenty minutes later, then."');
        assert.deepEqual(events.map(([e]) => e).filter(e => e !== 'text' && e !== 'note'), ['user', 'reply', 'tracking']);
        assert.equal(r.message.text, 'Reply 1: *She smiles.* "Twenty minutes later, then."');
        assert.equal(sent[0].conn.key, 'secret');
        assert.equal(sent[0].messages.at(-3).content, 'I sip the coffee.', 'the player\u2019s message, the engine\u2019s closing note, the preset\u2019s last word');
        assert.ok(sent[0].messages.some(m => /Harbor View/.test(m.content)), 'the engine\u2019s notes are in the prompt');
        let msgs = messagesOf(db, id);
        assert.equal(msgs.length, 3);
        assert.equal(msgs[1].name, 'Sam Carter');
        assert.equal(r.overview.clock, '2026-10-05T09:20:00', 'the tracker\u2019s ops are kept and replayed');

        await playTurn(db, user, id, { kind: 'regenerate' });
        msgs = messagesOf(db, id);
        assert.equal(msgs.length, 3);
        assert.deepEqual(msgs[2].swipes.map(t => t.slice(0, 7)), ['Reply 1', 'Reply 2']);
        assert.equal(msgs[2].swipe_id, 1);
        assert.equal(sent[1].messages.filter(m => /^Reply/.test(m.content)).length, 0, 'a regenerate does not show the model the reply it replaces');
        await pickVersion(db, user, id, 2, 1);
        assert.equal(messagesOf(db, id)[2].mes.slice(0, 7), 'Reply 1');
        const v = await view(db, user, id);
        assert.equal(v.messages.at(-1).versions, 2);
        assert.equal(v.persona, 'Sam Carter');
        assert.equal(v.canPlay, true);
        // v0.99.31: the player's message last with no reply after it (the reply failed, or was
        // deleted): the same turn writes a fresh one after it and keeps the message.
        const { deleteMessages } = await import('../app/play.mjs');
        await deleteMessages(db, user, id, 2);
        assert.equal(messagesOf(db, id).length, 2);
        await playTurn(db, user, id, { kind: 'regenerate' });
        msgs = messagesOf(db, id);
        assert.equal(msgs.length, 3);
        assert.equal(msgs[1].mes, 'I sip the coffee.');
        assert.match(msgs[2].mes, /^Reply 3/);
        assert.equal(sent[2].messages.at(-3).content, 'I sip the coffee.', 'written as the answer to the player’s message');
    } finally {
        useModel(null);
        closeSession();
    }
});

test('a new chat starts from the library\u2019s campaign with the character\u2019s greeting; edit, hide and delete keep the world in step', async () => {
    const { newChat, listCampaigns } = await import('../app/campaigns.mjs');
    const { writeUserFile, characterByName } = await import('../app/setup.mjs');
    const { editMessage, deleteMessages, hideMessage } = await import('../app/play.mjs');
    const db = openDb(':memory:');
    const u = createUser(db, { name: 'sam', password: 'correct horse' });
    const user = { id: u, name: 'sam', admin: false };
    saveConnection(db, { id: 'main', name: 'Story', url: 'https://api.example/v1', model: 'story-1', key: '', preset: PRESET, stop: [] });
    saveCharacter(db, u, { ...CARD, first_mes: 'Hi {{user}}, coffee?', alternate_greetings: ['Back again?'] });
    db.prepare('INSERT INTO personas (user_id, name, data) VALUES (?, ?, ?)').run(u, 'Sam Carter', JSON.stringify({ description: 'x', position: 0, depth: 2, role: 0, characters: [] }));
    const camp = { format: 'continuum-next/campaign@1', id: 'cafe', title: 'Cafe', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'place.add', name: 'Harbor View' }, { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' }, { op: 'char.add', name: 'Robin Hale', location: 'Harbor View' }, { op: 'scene.set', location: 'Harbor View' }] } };
    writeUserFile(db, u, 'continuum-lib-cafe.json', JSON.stringify(camp));
    writeUserFile(db, u, 'continuum-library.json', JSON.stringify({ format: 'continuum-next/library@1', items: [{ key: 'cafe', id: 'cafe', title: 'Cafe', version: '1.0.0', kind: 'campaign', file: 'continuum-lib-cafe.json' }] }));
    assert.deepEqual(listCampaigns(db, u), [{ id: 'cafe', title: 'Cafe', version: '1.0.0' }]);
    const p = db.prepare('SELECT id, name FROM personas').get();
    const id = newChat(db, u, { card: characterByName(db, u, 'Robin Hale'), persona: { id: p.id, name: 'Sam Carter' }, campaignId: 'cafe', greeting: 1 });
    let v = await view(db, user, id);
    assert.equal(v.messages[0].text, 'Back again?');
    assert.equal(v.messages[0].versions, 2);
    assert.equal(v.overview.clock, '2026-10-05T09:00:00');
    assert.equal(v.persona, 'Sam Carter');

    useModel({ async stream(c, m, o, { onText }) { onText('Sure.'); return { text: 'Sure.' }; }, async complete() { return { choices: [{ message: { content: '{"ops":[]}' } }] }; } });
    try {
        await playTurn(db, user, id, { kind: 'send', text: 'Two hours later I come back.' });
        v = await view(db, user, id);
        assert.equal(v.overview.clock, '2026-10-05T11:00:00', 'the skip in the player\u2019s message is on the clock');
        await editMessage(db, user, id, 1, 'Two hours later I come back, soaked.');
        v = await view(db, user, id);
        assert.equal(v.messages[1].text, 'Two hours later I come back, soaked.');
        assert.equal(v.overview.clock, '2026-10-05T11:00:00', 'the skip set for the player\u2019s message follows the edit');
        await hideMessage(db, user, id, 1, true);
        assert.equal((await view(db, user, id)).messages[1].system, true);
        await hideMessage(db, user, id, 1, false);
        await deleteMessages(db, user, id, 1, { andAfter: true });
        v = await view(db, user, id);
        assert.equal(v.count, 1);
        assert.equal(v.overview.clock, '2026-10-05T09:00:00');
        assert.equal(messagesOf(db, id).length, 1);
    } finally {
        useModel(null);
        closeSession();
    }
});

test('the phone pays, moves money and texts as the player; the browser names an action, never ops', async () => {
    const { phoneAction } = await import('../app/play.mjs');
    const db = openDb(':memory:');
    const u = createUser(db, { name: 'sam', password: 'correct horse' });
    const user = { id: u, name: 'sam', admin: false };
    saveConnection(db, { id: 'main', name: 'Story', url: 'https://api.example/v1', model: 'story-1', key: '', preset: PRESET, stop: [] });
    const camp = { format: 'continuum-next/campaign@1', id: 'app-phone', title: 'Phone', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'place.add', name: 'Harbor View' }, { op: 'place.add', name: 'Harbor Gym' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' }, { op: 'char.add', name: 'Robin Hale', location: 'Harbor Gym' },
        { op: 'scene.set', location: 'Harbor View' },
        { op: 'account.add', id: 'chk', name: 'Sam checking', owner: 'Sam Carter', cents: 10000 }, { op: 'account.add', id: 'sav', name: 'Sam savings', owner: 'Sam Carter', cents: 0 },
        { op: 'debt.set', debt: 'rent', name: 'Rent', cents: 6000, owner: 'Sam Carter' }] } };
    const header = { chat_metadata: { continuumNext: { v: 1, enabled: true, base: buildBase(camp), turns: {}, review: [] } }, user_name: 'unused', character_name: 'unused' };
    const id = importChat(db, u, toStChat(header, [{ name: 'Robin Hale', is_user: false, mes: 'Hi.', swipes: ['Hi.'], swipe_id: 0 }]), { source: 'upload' });
    try {
        let r = await phoneAction(db, user, id, { kind: 'pay', debt: 'rent', account: 'chk', cents: 4000 });
        assert.ok(r.ok, r.error);
        const bank = () => r.overview.phone.apps.find(a => a.id === 'bank');
        assert.equal(bank().debts[0].cents, 2000);
        assert.equal(r.overview.phone.kind, 'phone');
        assert.equal(bank().people[0].accounts.find(a => a.id === 'chk').cents, 6000);
        r = await phoneAction(db, user, id, { kind: 'pay', debt: 'rent', account: 'chk', cents: 9000 });
        assert.match(r.error, /Only \$20 is owed/);
        r = await phoneAction(db, user, id, { kind: 'move', from: 'chk', to: 'sav', cents: 1500 });
        assert.equal(bank().people[0].accounts.find(a => a.id === 'sav').cents, 1500);
        r = await phoneAction(db, user, id, { kind: 'text', to: 'Robin', text: 'Running late.' });
        assert.ok(r.ok, r.error);
        assert.equal(r.line, '*I text Robin: "Running late."*');
        assert.ok(r.overview.phone.apps.find(a => a.id === 'texts').threads.some(t => t.name === 'Robin Hale'));
        assert.match((await phoneAction(db, user, id, { kind: 'op', op: 'money.tx', account: 'chk', cents: 99999 })).error, /cannot do that/);
        assert.match((await phoneAction(db, user, id, { kind: 'constructor' })).error, /cannot do that/);
        closeSession();
        const v = await view(db, user, id);
        assert.equal(v.overview.phone.apps.find(a => a.id === 'bank').debts[0].cents, 2000, 'the change is saved with the chat');
    } finally {
        closeSession();
    }
});

test('continue in a new chat: same character and persona, the world as it stands, the last stretch handed over', async () => {
    const { continueChat, dryRun } = await import('../app/play.mjs');
    const db = openDb(':memory:');
    const u = createUser(db, { name: 'sam', password: 'correct horse' });
    const user = { id: u, name: 'sam', admin: false };
    saveConnection(db, { id: 'main', name: 'Story', url: 'https://api.example/v1', model: 'story-1', key: '', preset: PRESET, stop: [] });
    saveCharacter(db, u, { ...CARD, first_mes: 'Hello again, {{user}}.' });
    db.prepare('INSERT INTO personas (user_id, name, data) VALUES (?, ?, ?)').run(u, 'Sam Carter', JSON.stringify({ description: PERSONA.description, position: 0, depth: 2, role: 0, characters: ['Robin Hale.png'] }));
    const id = importChat(db, u, chatFile(), { source: 'sillytavern:default-user/chats/Robin Hale/Robin - 1.jsonl' });
    useModel({
        async stream(c, m, o, { onText }) { onText('*She laughs.* "Deal."'); return { text: '*She laughs.* "Deal."' }; },
        async complete(conn, messages) {
            const sys = messages[0]?.content ?? '';
            return { choices: [{ message: { content: /ops/i.test(sys) ? '{"ops":[{"op":"clock.advance","minutes":30}]}' : 'Sam and Robin made a deal over coffee.' } }] };
        },
    });
    try {
        await playTurn(db, user, id, { kind: 'send', text: 'I offer to help at the counter.' });
        const before = (await view(db, user, id)).overview.clock;
        const steps = [];
        const r = await continueChat(db, user, id, (ev, d) => { if (ev === 'step') steps.push(d.text); });
        assert.notEqual(r.id, id);
        assert.match(r.title, /\(continued\)$/);
        assert.ok(steps.some(t => /new chat/i.test(t)), steps.join(' | '));
        const fresh = getChat(db, u, r.id);
        assert.equal(fresh.character, 'Robin Hale');
        assert.equal(fresh.persona, 'Sam Carter');
        const v = await view(db, user, r.id);
        assert.equal(v.overview.clock, before, 'the new chat starts where the world stands');
        assert.equal(v.messages[0].system, true, 'the greeting is kept from the model');
        assert.deepEqual(v.continued, { id, title: getChat(db, u, id).title, handoff: true });
        assert.equal(v.overview.phone.kind, 'journal', 'a story with no texts, fans or money keeps a journal');
        assert.ok(!v.overview.phone.apps.some(a => a.id === 'story' || a.id === 'texts'), 'no story so far yet, and no texts app in a journal');
        // The story so far: an earlier chat's summary (as the handoff carries it), then this chat's own chapters.
        const h2 = getChat(db, u, r.id).header;
        h2.chat_metadata.continuumNext.handoff.earlier = ['Sam and Robin made a deal over coffee.'];
        closeSession();
        db.prepare('UPDATE chats SET header = ?, updated = ? WHERE id = ?').run(JSON.stringify(h2), Date.now(), r.id);
        const v2 = await view(db, user, r.id);
        assert.deepEqual(v2.overview.phone.apps.find(a => a.id === 'story')?.parts, [{ text: 'Sam and Robin made a deal over coffee.', before: true }]);
        assert.equal(fresh.header.chat_metadata.continuumNext.continuedFrom, getChat(db, u, id).engine_id);
        const prompt = (await dryRun(db, user, r.id)).messages.map(m => m.content).join('\n');
        assert.match(prompt, /I offer to help at the counter/, 'the last exchange is handed over');
        assert.ok(getChat(db, u, id).header.chat_metadata.continuumNext.continuedAt, 'the old chat knows it was continued');
        const again = await continueChat(db, user, r.id);
        assert.match(again.title, /\(continued 2\)$/);
    } finally {
        useModel(null);
        closeSession();
    }
});

test('once the reply is in, the next move can be sent: it waits on the server for tracking, then goes out with the tracked world', async () => {
    const { createServer } = await import('node:http');
    const { makeApp } = await import('../app/server.mjs');
    const { signIn } = await import('../app/auth.mjs');
    const db = openDb(':memory:');
    const u = createUser(db, { name: 'sam', password: 'correct horse' });
    saveConnection(db, { id: 'main', name: 'Story', url: 'https://api.example/v1', model: 'story-1', key: '', preset: PRESET, stop: [] });
    saveCharacter(db, u, CARD);
    const id = importChat(db, u, chatFile(), { source: 'upload' });
    let open;
    const gate = new Promise(r => { open = r; });
    const order = [];
    let n = 0;
    useModel({
        async stream(c, messages, o, { onText }) { n++; order.push(`story ${n}`); const t = `Reply ${n}.`; onText(t); return { text: t }; },
        async complete(c, messages) {
            const ops = /ops/i.test(messages[0]?.content ?? '');
            if (ops) { order.push('tracking'); await gate; order.push('tracked'); }
            return { choices: [{ message: { content: ops ? '{"ops":[{"op":"clock.advance","minutes":45}]}' : 'OK' } }] };
        },
    });
    const server = createServer(makeApp({ db }));
    await new Promise(ok => server.listen(0, ok));
    const cookie = `cn_session=${signIn(db, 'sam', 'correct horse').token}`;
    // Reads a turn's events; resolves `at` when the named event arrives, `all` when the stream ends.
    const turn = (text, at) => {
        let hit; const seen = new Promise(r => { hit = r; });
        const all = (async () => {
            const r = await fetch(`http://127.0.0.1:${server.address().port}/api/chats/${id}/send`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify({ text }) });
            const events = [];
            const dec = new TextDecoder();
            let buf = '';
            for await (const chunk of r.body) {
                buf += dec.decode(chunk, { stream: true });
                for (const ev of buf.match(/^event: .*$/gm) ?? []) events.push(ev.slice(7));
                buf = buf.slice(buf.lastIndexOf('\n\n') + 2);
                if (events.includes(at)) hit();
            }
            hit();
            return events;
        })();
        return { seen, all };
    };
    try {
        const a = turn('First.', 'reply');
        await a.seen;
        const b = turn('Second.', 'user');
        await new Promise(r => setTimeout(r, 50));
        assert.deepEqual(order, ['story 1', 'tracking'], 'the second move waits while the first reply is tracked');
        open();
        const [ea, eb] = await Promise.all([a.all, b.all]);
        assert.ok(ea.includes('done') && eb.includes('done'), `${ea} / ${eb}`);
        assert.ok(!eb.includes('error'), 'the second send is not turned away');
        assert.deepEqual(order.slice(0, 4), ['story 1', 'tracking', 'tracked', 'story 2']);
        const v = await view(db, { id: u, name: 'sam', admin: false }, id);
        assert.deepEqual(v.messages.slice(-4).map(m => m.text), ['First.', 'Reply 1.', 'Second.', 'Reply 2.']);
    } finally {
        open();
        server.close();
        useModel(null);
        closeSession();
    }
});

test('pictures: an /imagine command reads like SillyTavern\u2019s; the workflow is filled and run on ComfyUI; the picture lands in the story, out of the prompt', async () => {
    const { parseImagine, fillWorkflow, pictureRequest, imageOf } = await import('../app/images.mjs');
    const { imagineCommand } = await import('../src/director.js');
    const { pictureScene, dryRun } = await import('../app/play.mjs');
    const { writeUserFile, IMAGE_SETTINGS, WORKFLOW_PREFIX } = await import('../app/setup.mjs');
    const { createServer } = await import('node:http');

    const cmd = imagineCommand({ prompt: 'one person, medium shot, a cafe', negative: 'blurry', width: 832, height: 1216, quiet: true });
    assert.deepEqual(parseImagine(cmd), { prompt: 'one person, medium shot, a cafe', negative: 'blurry', width: 832, height: 1216, quiet: true });
    const wfText = JSON.stringify({ 1: { inputs: { ckpt_name: '%model%' } }, 5: { inputs: { text: '%prompt%' } }, 6: { inputs: { text: '%negative_prompt%' } }, 7: { inputs: { width: '%width%', height: '%height%' } }, 8: { inputs: { seed: '%seed%', steps: '%steps%' } }, 9: { class_type: 'SaveImage', inputs: {} } });
    const sd = { source: 'comfy', comfy_workflow: 'Test.json', model: 'model-a.safetensors', steps: 20, prompt_prefix: 'best quality,', negative_prompt: 'lowres', seed: 7 };
    const req = pictureRequest(cmd, sd);
    assert.equal(req.prompt, 'best quality, one person, medium shot, a cafe');
    assert.equal(req.negative, 'lowres, blurry');
    const wf = fillWorkflow(wfText, req, sd);
    assert.deepEqual([wf[1].inputs.ckpt_name, wf[5].inputs.text, wf[7].inputs.width, wf[8].inputs.seed, wf[8].inputs.steps], ['model-a.safetensors', req.prompt, 832, 7, 20]);

    // A stand-in ComfyUI: takes the workflow, has the picture ready on the second look.
    const posted = [];
    let looks = 0;
    const png = Buffer.from('89504e470d0a1a0a', 'hex');
    const comfy = createServer(async (rq, rs) => {
        let b = ''; for await (const c of rq) b += c;
        if (rq.url === '/prompt') { posted.push(JSON.parse(b).prompt); rs.writeHead(200, { 'Content-Type': 'application/json' }); return rs.end('{"prompt_id":"p1"}'); }
        if (rq.url === '/history/p1') { rs.writeHead(200, { 'Content-Type': 'application/json' }); return rs.end(++looks < 2 ? '{}' : JSON.stringify({ p1: { outputs: { 9: { images: [{ filename: 'cn_00001_.png', subfolder: '', type: 'output' }] } } } })); }
        if (rq.url.startsWith('/view?filename=cn_00001_.png')) { rs.writeHead(200, { 'Content-Type': 'image/png' }); return rs.end(png); }
        rs.writeHead(404); rs.end();
    });
    await new Promise(ok => comfy.listen(0, ok));

    const db = openDb(':memory:');
    const u = createUser(db, { name: 'sam', password: 'correct horse' });
    const user = { id: u, name: 'sam', admin: false };
    saveConnection(db, { id: 'main', name: 'Story', url: 'https://api.example/v1', model: 'story-1', key: '', preset: PRESET, stop: [] });
    saveCharacter(db, u, CARD);
    const id = importChat(db, u, chatFile(), { source: 'upload' });
    try {
        await assert.rejects(pictureScene(db, user, id, { view: 'wide' }), /Bring your SillyTavern setup over first/);
        writeUserFile(db, u, IMAGE_SETTINGS, JSON.stringify({ ...sd, comfy_url: `http://127.0.0.1:${comfy.address().port}` }));
        writeUserFile(db, u, `${WORKFLOW_PREFIX}Test.json`, wfText);
        const r = await pictureScene(db, user, id, { view: 'wide' });
        assert.equal(posted.length, 1);
        assert.match(posted[0][5].inputs.text, /^best quality, two people, wide shot/);
        assert.match(r.message.picture, /^\/api\/images\/\d+$/);
        assert.deepEqual(imageOf(db, u, r.message.picture.split('/').pop()).data.length, png.length);
        assert.equal(imageOf(db, u + 1, r.message.picture.split('/').pop()), null, 'only its owner sees a picture');
        const v = await view(db, user, id);
        assert.equal(v.messages.at(-1).picture, r.message.picture);
        const sent = (await dryRun(db, user, id)).messages.map(m => m.content).join('\n');
        assert.ok(!sent.includes('wide shot'), 'the picture\u2019s prompt is not story');
        await assert.rejects(playTurn(db, user, id, { kind: 'regenerate' }), /last message is a picture/);
    } finally {
        comfy.close();
        closeSession();
    }
});

test('bringing the SillyTavern setup over takes Image Generation\u2019s settings and ComfyUI workflows too (no keys in them)', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { importStSetup, readUserFile, IMAGE_SETTINGS, WORKFLOW_PREFIX } = await import('../app/setup.mjs');
    const dir = mkdtempSync(join(tmpdir(), 'cn-st-'));
    mkdirSync(join(dir, 'user', 'workflows'), { recursive: true });
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ oai_settings: { temp_openai: 0.7 }, extension_settings: { sd: { source: 'comfy', comfy_url: 'http://127.0.0.1:8188', comfy_workflow: 'Test.json', steps: 25, auto_auth: 'user:pass', horde: true } } }));
    writeFileSync(join(dir, 'user', 'workflows', 'Test.json'), '{"5":{"inputs":{"text":"%prompt%"}}}');
    writeFileSync(join(dir, 'user', 'workflows', 'notes.txt'), 'not a workflow');
    const db = openDb(':memory:');
    const u = createUser(db, { name: 'sam', password: 'correct horse' });
    const r = await importStSetup(db, u, dir);
    assert.equal(r.workflows, 1);
    assert.equal(r.images, true);
    const sd = JSON.parse(readUserFile(db, u, IMAGE_SETTINGS));
    assert.deepEqual(sd, { source: 'comfy', comfy_url: 'http://127.0.0.1:8188', comfy_workflow: 'Test.json', steps: 25 }, 'only the picture settings, never a stored password');
    assert.match(readUserFile(db, u, `${WORKFLOW_PREFIX}Test.json`), /%prompt%/);
});

test('settings: a player changes engine settings from a checked list; an admin edits shared connections, keys write-only', async () => {
    const { settingsView, saveSettings, editConnection } = await import('../app/settings.mjs');
    const { writeUserFile, IMAGE_SETTINGS, WORKFLOW_PREFIX, connection, userSettings } = await import('../app/setup.mjs');
    const db = openDb(':memory:');
    const u = createUser(db, { name: 'sam', password: 'correct horse' });
    const player = { id: u, name: 'sam', admin: false }, admin = { id: u, name: 'sam', admin: true };
    saveConnection(db, { id: 'main', name: 'Story', url: 'https://api.example/v1', model: 'story-1', key: 'secret-1', preset: PRESET, stop: [] });
    saveConnection(db, { id: 'trk', name: 'Tracker', url: 'https://api.example/v1', model: 'small-1', key: '', preset: PRESET, stop: [] });
    writeUserFile(db, u, IMAGE_SETTINGS, JSON.stringify({ source: 'comfy', comfy_workflow: 'A.json' }));
    writeUserFile(db, u, `${WORKFLOW_PREFIX}A.json`, '{}');
    writeUserFile(db, u, `${WORKFLOW_PREFIX}B.json`, '{}');

    let v = settingsView(db, player);
    assert.equal(v.values.autoTrack, true, 'defaults show');
    assert.deepEqual(v.workflows, ['A.json', 'B.json']);
    assert.equal(v.connections, null, 'only an admin sees connection addresses');
    assert.ok(!JSON.stringify(settingsView(db, admin)).includes('secret-1'), 'no key ever reaches a screen');

    v = saveSettings(db, player, { fanWriter: false, trackerProfile: 'trk', maxAdvanceMinutes: 120, workflow: 'B.json' });
    assert.deepEqual([v.values.fanWriter, v.values.trackerProfile, v.values.maxAdvanceMinutes, v.values.workflow], [false, 'trk', 120, 'B.json']);
    assert.equal(userSettings(db, u).fanWriter, false);
    assert.throws(() => saveSettings(db, player, { depth: 2 }), /Unknown setting/);
    assert.throws(() => saveSettings(db, player, { autoTrack: 'yes' }), /on or off/);
    assert.throws(() => saveSettings(db, player, { maxAdvanceMinutes: 5 }), /from 60/);
    assert.throws(() => saveSettings(db, player, { trackerProfile: 'nope' }), /does not exist/);
    assert.throws(() => saveSettings(db, player, { workflow: '../x.json' }), /not in the app/);

    assert.throws(() => editConnection(db, player, 'main', { model: 'x' }), /Only an admin/);
    editConnection(db, admin, 'main', { model: 'story-2', key: '' });
    assert.deepEqual([connection(db, 'main').model, connection(db, 'main').key], ['story-2', 'secret-1'], 'an empty key keeps the stored one');
    editConnection(db, admin, 'main', { key: 'secret-2' });
    assert.equal(connection(db, 'main').key, 'secret-2');
    assert.throws(() => editConnection(db, admin, 'main', { url: 'ftp://x' }), /http/);
});

test('personas: made and edited in the app, other SillyTavern fields kept; a story playing as one follows its new name', async () => {
    const { savePersona, persona, listPersonas, personaFor } = await import('../app/setup.mjs');
    const db = openDb(':memory:');
    const u = createUser(db, { name: 'sam', password: 'correct horse' });
    const other = createUser(db, { name: 'robin', password: 'battery staple' });
    assert.throws(() => savePersona(db, u, { name: '  ' }), /needs a name/);
    const p = savePersona(db, u, { name: 'Sam Carter', description: 'Tall, quiet.' });
    db.prepare('UPDATE personas SET data = ? WHERE id = ?').run(JSON.stringify({ ...JSON.parse(db.prepare('SELECT data FROM personas WHERE id = ?').get(p.id).data), depth: 4, characters: ['Robin Hale.png'] }), p.id);
    const chat = db.prepare("INSERT INTO chats (user_id, title, character, persona, persona_id, header, created, updated) VALUES (?, 'Harbor View', 'Robin Hale', 'Sam Carter', ?, '{}', 0, 0)").run(u, p.id).lastInsertRowid;
    const e = savePersona(db, u, { id: p.id, name: 'Sam C.', description: 'Tall, quiet, a scar on one hand.' });
    assert.equal(e.name, 'Sam C.');
    assert.equal(e.depth, 4);
    assert.deepEqual(e.characters, ['Robin Hale.png']);
    assert.equal(db.prepare('SELECT persona FROM chats WHERE id = ?').get(chat).persona, 'Sam C.');
    assert.match(personaFor(db, u, db.prepare('SELECT * FROM chats WHERE id = ?').get(chat)).description, /scar/);
    assert.throws(() => savePersona(db, other, { id: p.id, name: 'Taken' }), /No such persona/);
    assert.equal(persona(db, other, p.id), null);
    assert.deepEqual(listPersonas(db, u).map(x => x.name), ['Sam C.']);
});

test('a SillyTavern "?" silhouette counts as no picture; a real picture does not', async () => {
    const { isPlaceholderPicture, flatness } = await import('../app/avatars.mjs');
    const png = (w, h, px) => {
        const raw = Buffer.alloc(h * (w * 3 + 1));
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(px(x, y), y * (w * 3 + 1) + 1 + x * 3);
        const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); return Buffer.concat([len, Buffer.from(t, 'latin1'), d, Buffer.alloc(4)]); };
        const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
        return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
    };
    const silhouette = png(64, 96, (x, y) => ((x - 32) ** 2 + (y - 40) ** 2 < 400 || y > 70 ? [0, 0, 0] : [150, 128, 145]));
    const photo = png(64, 96, (x, y) => [(x * 7 + y * 3) % 256, (x * y) % 256, (y * 11) % 256]);
    assert.ok(flatness(silhouette) > 0.97);
    assert.equal(isPlaceholderPicture(silhouette), true);
    assert.equal(isPlaceholderPicture(photo), false);
    assert.equal(isPlaceholderPicture(Buffer.from('RIFF....WEBP')), false, 'not a PNG: kept as a picture');
    assert.equal(isPlaceholderPicture(null), true);
});

test('review: a refused change waits; the player applies a corrected one, dismisses another, and fixes by hand', async () => {
    const { reviewView, reviewAction } = await import('../app/play.mjs');
    const db = openDb(':memory:');
    const u = createUser(db, { name: 'sam', password: 'correct horse' });
    const user = { id: u, name: 'sam', admin: false };
    saveConnection(db, { id: 'main', name: 'Story', url: 'https://api.example/v1', model: 'story-1', key: '', preset: PRESET, stop: [] });
    const camp = { format: 'continuum-next/campaign@1', id: 'app-review', title: 'Review', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'place.add', name: 'Harbor View' }, { op: 'place.add', name: 'Harbor Gym' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' }, { op: 'char.add', name: 'Robin Hale', location: 'Harbor Gym' },
        { op: 'scene.set', location: 'Harbor View' }] } };
    const msg = { name: 'Robin Hale', is_user: false, mes: 'Hi.', swipes: ['Hi.'], swipe_id: 0 };
    const { messageKey } = await import('../src/state/history.js');
    const review = [
        { key: messageKey(msg), op: { op: 'char.move', char: 'Robbin Hale', to: 'Harbor View' }, reason: 'No such character', at: 1 },
        { key: messageKey(msg), op: { op: 'char.move', char: 'Nobody', to: 'Harbor View' }, reason: 'No such character', at: 2 }];
    const header = { chat_metadata: { continuumNext: { v: 1, enabled: true, base: buildBase(camp), turns: {}, review } }, user_name: 'unused', character_name: 'unused' };
    const id = importChat(db, u, toStChat(header, [msg]), { source: 'upload' });
    try {
        let r = await reviewView(db, user, id);
        assert.equal(r.engine, true);
        assert.equal(r.items.length, 2);
        assert.equal(r.items[0].idx, 0, 'the entry names its message');
        assert.match((await reviewAction(db, user, id, { action: 'apply', i: 0 })).error, /.+/, 'as proposed, it is still refused');
        let a = await reviewAction(db, user, id, { action: 'apply', i: 0, op: { op: 'char.move', char: 'Robin Hale', to: 'Harbor View' } });
        assert.ok(a.ok, a.error);
        a = await reviewAction(db, user, id, { action: 'dismiss', i: 0 });
        assert.ok(a.ok, a.error);
        assert.equal((await reviewView(db, user, id)).items.length, 0);
        a = await reviewAction(db, user, id, { action: 'ops', op: [{ op: 'char.move', char: 'Robin Hale', to: 'Harbor Gym' }] });
        assert.equal(a.applied, 1);
        assert.match((await reviewAction(db, user, id, { action: 'ops', op: { nope: 1 } })).error, /op/);
        assert.match((await reviewAction(db, user, id, { action: 'erase-everything' })).error, /Unknown/);
        closeSession();
        const store = await import('../src/store.js');
        await view(db, user, id);
        const robin = Object.values(store.current().state.characters).find(c => c.name === 'Robin Hale');
        assert.equal(robin.location, 'harbor-gym', 'the fixes are saved with the chat');
        assert.equal(store.meta().review.length, 0);
    } finally {
        closeSession();
    }
});

test('shoots in the app: plan, start, film with the director bar, wrap, edit with a score, post; the browser sends drafts and picks, never ops', async () => {
    const { phoneAction } = await import('../app/play.mjs');
    const db = openDb(':memory:');
    const u = createUser(db, { name: 'sam', password: 'correct horse' });
    const user = { id: u, name: 'sam', admin: false };
    saveConnection(db, { id: 'main', name: 'Story', url: 'https://api.example/v1', model: 'story-1', key: '', preset: PRESET, stop: [] });
    saveCharacter(db, u, CARD);
    // Each reply takes six minutes; the director's lines carry their own ops when sent.
    useModel({
        async stream(conn, messages, _o, { onText }) { onText('*They keep going.*'); return { text: '*They keep going.*', usage: null }; },
        async complete(conn, messages) { return { choices: [{ message: { content: /ops/i.test(messages[0]?.content ?? '') ? '{"ops":[{"op":"clock.advance","minutes":6}]}' : 'OK' } }] }; },
    });
    const send = text => playTurn(db, user, id, { kind: 'send', text });
    const camp = { format: 'continuum-next/campaign@1', id: 'app-shoot', title: 'Shoot', version: '1.0.0', start: { time: '2026-10-05T20:00', ops: [
        { op: 'place.add', name: 'Harbor View' }, { op: 'place.add', name: 'Studio', parent: 'Harbor View', kind: 'room' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Studio' }, { op: 'char.add', name: 'Robin Hale', location: 'Studio' },
        { op: 'scene.set', location: 'Studio' },
        { op: 'item.add', name: 'Sam\u2019s phone', carriedBy: 'Sam Carter', owner: 'Sam Carter', kind: 'phone' },
        { op: 'outlet.add', name: 'Starlight', id: 'starlight', registered: true, handle: 'samrobin', priceCents: 1200 }] } };
    const header = { chat_metadata: { continuumNext: { v: 1, enabled: true, base: buildBase(camp), turns: {}, review: [] } }, user_name: 'Sam Carter', character_name: 'Robin Hale' };
    const id = importChat(db, u, toStChat(header, [{ name: 'Robin Hale', is_user: false, mes: 'Hi.', swipes: ['Hi.'], swipe_id: 0 }]), { source: 'upload' });
    const go = async (a, ok = true) => { const r = await phoneAction(db, user, id, a); if (ok) assert.ok(!r.error, `${a.kind}: ${r.error}`); return r; };
    try {
        // A draft comes from the server; what the browser sends back is cleaned (an unknown person is dropped).
        const { data } = await go({ kind: 'shootDraft' });
        assert.equal(data.draft.roles['sam-carter'], 'cast');
        const draft = { ...data.draft, title: 'Night swim', beats: [{ text: 'They talk', minutes: 4 }, { text: 'They kiss', minutes: 6 }], roles: { ...data.draft.roles, 'robin-hale': 'cast', nobody: 'cast' } };
        assert.equal((await go({ kind: 'shootLength', draft })).data.length.planned, 10);
        let r = await go({ kind: 'shootPlan', draft, start: true });
        const app = () => r.overview.phone.apps.find(a => a.id === 'shoots');
        assert.equal(app().onSet.title, 'Night swim');
        assert.deepEqual(app().onSet.cast, ['Sam', 'Robin']);
        assert.equal(r.overview.director.camera, 'Sam\u2019s phone');
        assert.equal((await go({ kind: 'shootStart', shoot: 'x' }, false)).error.includes('still on set'), true);
        // A director action in the room: a line for the message; its ops wait for that line to be sent.
        r = await go({ kind: 'dirRecord' });
        assert.equal(r.line, '*I hit record on Sam\u2019s phone.*');
        assert.equal(r.dealt, true);
        await send(r.line);
        r = await go({ kind: 'dirMark' });
        assert.equal(r.overview.director.rolling.length, 1, 'sent: the camera rolls');
        assert.equal(r.overview.director.marks, 1, 'a mark happens at once');
        r = await go({ kind: 'dirNext' });
        assert.equal(r.overview.director.beat.n, 2);
        await send('*We keep going.*');
        await send(`${(await go({ kind: 'dirCut' })).line}\n${(await go({ kind: 'dirWrap' })).line}`);
        const v = await view(db, user, id);
        const shoot = v.overview.phone.apps.find(a => a.id === 'shoots').wrapped[0];
        assert.equal(v.overview.director, null, 'wrapped: no director bar');
        assert.ok(shoot.edit.score > 0);
        assert.equal(shoot.edit.usable, true, JSON.stringify(shoot.takes) + JSON.stringify(shoot.length));
        // Another editor: the score is shown again, nothing saved.
        const pre = (await go({ kind: 'shootEditPreview', shoot: shoot.id, by: 'robin-hale' })).data;
        assert.equal(pre.by, 'robin-hale');
        r = await go({ kind: 'shootEdit', shoot: shoot.id, by: 'sam-carter' });
        assert.match(r.line, /I sit down to edit "Night swim"/);
        const edited = r.overview.phone.apps.find(a => a.id === 'shoots').wrapped[0];
        assert.ok(edited.edit.done);
        assert.equal(edited.post.outlets[0].id, 'starlight');
        assert.match((await go({ kind: 'shootPost', shoot: shoot.id, outlet: 'starlight', price: 'lots' }, false)).error, /dollar amount/);
        r = await go({ kind: 'shootPost', shoot: shoot.id, outlet: 'starlight', price: '9.99' });
        assert.match(r.line, /We post "Night swim" on Starlight at \$9\.99/);
        assert.ok(r.overview.phone.apps.find(a => a.id === 'shoots').wrapped[0].edit.posted);
        assert.match((await go({ kind: 'dirWrap' }, false)).error, /Nothing is on set/);
        assert.match((await go({ kind: 'op', op: 'shoot.wrap' }, false)).error, /cannot do that/);
    } finally {
        closeSession();
    }
});

test('v0.99.15: a setting saved while a chat is open reaches it, and the open chat does not save over it', async () => {
    const { sessionSettings } = await import('../app/play.mjs');
    const { saveSettings } = await import('../app/settings.mjs');
    const { userSettings } = await import('../app/setup.mjs');
    const db = openDb(':memory:');
    const u = createUser(db, { name: 'sam', password: 'correct horse' });
    const user = { id: u, name: 'sam', admin: false };
    saveConnection(db, { id: 'main', name: 'Story', url: 'https://api.example/v1', model: 'story-1', key: '', preset: PRESET, stop: [] });
    saveCharacter(db, u, CARD);
    useModel({
        async stream(conn, messages, _o, { onText }) { onText('*They nod.*'); return { text: '*They nod.*', usage: null }; },
        async complete() { return { choices: [{ message: { content: '{"ops":[]}' } }] }; },
    });
    const camp = { format: 'continuum-next/campaign@1', id: 'app-sync', title: 'Sync', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'place.add', name: 'Harbor View' }, { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
        { op: 'char.add', name: 'Robin Hale', location: 'Harbor View' }, { op: 'scene.set', location: 'Harbor View' }] } };
    const header = { chat_metadata: { continuumNext: { v: 1, enabled: true, base: buildBase(camp), turns: {}, review: [] } }, user_name: 'Sam Carter', character_name: 'Robin Hale' };
    const id = importChat(db, u, toStChat(header, [{ name: 'Robin Hale', is_user: false, mes: 'Hi.', swipes: ['Hi.'], swipe_id: 0 }]), { source: 'upload' });
    try {
        await view(db, user, id);
        saveSettings(db, user, { autoBudget: false, budget: 6000 });
        await view(db, user, id);
        assert.equal(sessionSettings().autoBudget, false, 'the open chat has the saved setting');
        assert.equal(sessionSettings().budget, 6000);
        saveSettings(db, user, { autoBudget: true });
        await playTurn(db, user, id, { kind: 'send', text: 'Hello.' });
        assert.equal(sessionSettings().autoBudget, true);
        assert.equal(userSettings(db, u).autoBudget, true, 'a turn did not save the old copy back');
    } finally {
        closeSession();
        useModel(null);
    }
});

test('v0.99.16: a reply that forgets what was just settled is written again once, with the correction; the wrong one stays as an earlier version', async () => {
    const { messageKey } = await import('../src/state/history.js');
    const db = openDb(':memory:');
    const u = createUser(db, { name: 'sam', password: 'correct horse' });
    const user = { id: u, name: 'sam', admin: false };
    saveConnection(db, { id: 'main', name: 'Story', url: 'https://api.example/v1', model: 'story-1', key: '', preset: PRESET, stop: [] });
    saveCharacter(db, u, CARD);
    const prompts = [];
    let replies = 0, checks = 0;
    useModel({
        async stream(conn, messages, _o, { onText }) {
            prompts.push(messages.map(m => m.content).join('\n'));
            const t = replies++ === 0 ? '*Robin twirls in her dress.* "I\'m showering last, remember?"' : '*Robin grabs a towel and heads for the shower.*';
            onText(t);
            return { text: t, usage: null };
        },
        async complete(conn, messages) {
            const all = messages.map(m => m.content).join('\n');
            if (/proofread/i.test(all)) return { choices: [{ message: { content: checks++ === 0 ? '[{"said":"Robin is dressed and showers last","truth":"Robin showers next, right after Sam","whole":true}]' : '[]' } }] };
            return { choices: [{ message: { content: '{"ops":[]}' } }] };
        },
    });
    const camp = { format: 'continuum-next/campaign@1', id: 'app-redo', title: 'Redo', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'place.add', name: 'Harbor View' }, { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
        { op: 'char.add', name: 'Robin Hale', location: 'Harbor View' }, { op: 'scene.set', location: 'Harbor View' }] } };
    const header = { chat_metadata: { continuumNext: { v: 1, enabled: true, base: buildBase(camp), turns: {}, review: [] } }, user_name: 'Sam Carter', character_name: 'Robin Hale' };
    const id = importChat(db, u, toStChat(header, [{ name: 'Robin Hale', is_user: false, mes: 'Hi.', swipes: ['Hi.'], swipe_id: 0 }]), { source: 'upload' });
    const events = [];
    try {
        await playTurn(db, user, id, { kind: 'send', text: 'I\'m out of the shower. Your turn, Robin.' }, (ev, d) => events.push([ev, d]));
        assert.equal(replies, 2, 'written twice');
        assert.ok(events.some(([ev, d]) => ev === 'redo' && /Robin showers next/.test(d.text)));
        assert.match(prompts[1], /Correction: an earlier attempt at this reply had "Robin is dressed and showers last"; in fact Robin showers next, right after Sam\./);
        assert.doesNotMatch(prompts[0], /earlier attempt/);
        const last = messagesOf(db, id).at(-1);
        assert.equal(last.mes, '*Robin grabs a towel and heads for the shower.*');
        assert.equal(last.swipes.length, 2, 'the wrong one is kept as an earlier version');
        assert.equal(getChat(db, u, id).header.chat_metadata.continuumNext.redo, undefined, 'done once the new reply is right');
        // A second wrong attempt is not written a third time.
        checks = 0; replies = 0;
        await playTurn(db, user, id, { kind: 'regenerate' });
        await playTurn(db, user, id, { kind: 'regenerate' });
        assert.ok(replies <= 3);
    } finally {
        closeSession();
        useModel(null);
    }
});

test('v0.99.18: the fan app does what the fan desk does: conversations, private messages, counters, offers, drafts, pins, block, show and talk', async () => {
    const { phoneAction } = await import('../app/play.mjs');
    const { applyOp } = await import('../src/state/ops.js');
    const db = openDb(':memory:');
    const u = createUser(db, { name: 'sam', password: 'correct horse' });
    const user = { id: u, name: 'sam', admin: false };
    saveConnection(db, { id: 'main', name: 'Story', url: 'https://api.example/v1', model: 'story-1', key: '', preset: PRESET, stop: [] });
    const base = buildBase({ format: 'continuum-next/campaign@1', id: 'app-fans', title: 'Fans', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'place.add', name: 'Studio' }, { op: 'char.add', name: 'Sam Carter', player: true, location: 'Studio' }, { op: 'char.add', name: 'Robin Hale', location: 'Studio' },
        { op: 'scene.set', location: 'Studio' },
        { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'latenight', priceCents: 1500 },
        { op: 'audience.config', outlet: 'Starlight', discovery: 1000, reach: 0, halfLife: 12, followRate: 0.05, subRate: 0.02, buyRate: 0.02, churn: 0.2, variance: 0, subPriceCents: 1000 },
        { op: 'fans.config', outlet: 'Starlight', dmPerSubDay: 2, dmPerFollowerDay: 0, requestShare: 0.5, callShare: 0, tipShare: 0 }] } });
    const op = o => { const r = applyOp(base, o, { src: 'user' }); assert.ok(r.ok, `${o.op}: ${r.reason}`); };
    op({ op: 'project.add', id: 'a', title: 'a' }); op({ op: 'project.release', project: 'a', outlet: 'Starlight' });
    for (let i = 0; i < 3; i++) op({ op: 'clock.advance', minutes: 24 * 60 });
    const o0 = base.outlets.starlight;
    const comment = o0.comments.find(c => !c.blocked), req = o0.inbox.find(m => m.req?.status === 'new'), dm = o0.inbox.filter(m => !m.req && m.kind !== 'tip' && m.user !== req?.user && !o0.inbox.some(x => x.req && x.user === m.user)).at(-1);
    assert.ok(comment && req && dm, 'a comment, a request and a message to work with');
    op({ op: 'fans.draft', item: comment.id, text: 'Thank you, that means a lot!', by: 'Robin Hale' });
    const header = { chat_metadata: { continuumNext: { v: 1, enabled: true, base, turns: {}, review: [] } }, user_name: 'Sam Carter', character_name: 'Robin Hale' };
    const id = importChat(db, u, toStChat(header, [{ name: 'Robin Hale', is_user: false, mes: 'Hi.', swipes: ['Hi.'], swipe_id: 0 }]), { source: 'upload' });
    const go = async (a, good = true) => { const r = await phoneAction(db, user, id, a); if (good) assert.ok(!r.error, `${a.kind}: ${r.error}`); return r; };
    const fans = r => r.overview.phone.apps.find(a => a.id === 'fans');
    try {
        let r = await go({ kind: 'fansRead', what: 'inbox' });
        let app = fans(r);
        assert.ok(app.threads.length > 0 && app.threads.every(t => t.entries.length), 'one conversation per fan');
        assert.equal(app.comments.find(c => c.id === comment.id).draft.text, 'Thank you, that means a lot!');
        // The drafted reply goes out as written, by the one who drafted it.
        r = await go({ kind: 'sendDraft', item: comment.id });
        assert.equal(fans(r).comments.find(c => c.id === comment.id).reply, 'Thank you, that means a lot!');
        await go({ kind: 'sendDraft', item: comment.id }, false).then(x => assert.match(x.error, /no draft/));
        // A private message to the commenter shows in their conversation.
        r = await go({ kind: 'dm', item: comment.id, text: 'Glad you liked it.' });
        const t = fans(r).threads.find(x => x.user === comment.user);
        assert.ok(t.entries.some(e => e.us && e.text === 'Glad you liked it.' && e.by === 'Sam'));
        assert.match((await go({ kind: 'dm', item: comment.id, text: '  ' }, false)).error, /Write the message/);
        // Pin, then delete.
        r = await go({ kind: 'pin', comment: comment.id });
        assert.equal(fans(r).comments.find(c => c.id === comment.id).pinned, true);
        // A counter on a request.
        assert.match((await go({ kind: 'counter', request: req.id, price: 'abc' }, false)).error, /price/);
        r = await go({ kind: 'counter', request: req.id, price: '$45.50' });
        assert.equal(fans(r).inbox.find(m => m.id === req.id).status, 'countered');
        // An offer in a conversation becomes a request waiting on the fan.
        app = fans(r);
        const conv = app.threads.find(x => x.user === dm.user);
        assert.equal(conv.replyTo, dm.id, 'a reply answers their newest message');
        r = await go({ kind: 'offer', item: conv.anchor, what: 'photos', price: '80', days: '4' });
        assert.ok(fans(r).inbox.some(m => m.user === dm.user && m.status === 'offered' && m.reqKind === 'photos'));
        // Show one item to Robin (counts when sent); talk puts the whole conversation on the table now.
        r = await go({ kind: 'show', item: dm.id });
        assert.match(r.line, /^\*I show Robin the message from /);
        assert.equal(r.dealt, true);
        r = await go({ kind: 'talk', item: dm.id });
        assert.match(r.line, /my conversation with/);
        assert.equal(fans(r).threads.find(x => x.user === dm.user).solo, true);
        r = await go({ kind: 'talkDone' });
        assert.equal(fans(r).solo, null);
        // Block: everything from that fan is hidden.
        r = await go({ kind: 'block', item: comment.id });
        assert.ok(!fans(r).comments.some(c => c.user === comment.user));
        assert.match((await go({ kind: 'block', item: 'nope' }, false)).error, /gone/);
    } finally {
        closeSession();
    }
});

test('v0.99.22: the campaign library takes newer copies only, from a file or SillyTavern, and a story updates to its newer campaign', async () => {
    const { addToLibrary, libraryItems, pullFromSillyTavern } = await import('../app/library.mjs');
    const { updateCampaign } = await import('../app/play.mjs');
    const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const db = openDb(':memory:');
    const u = createUser(db, { name: 'sam', password: 'correct horse' });
    const user = { id: u, name: 'sam', admin: true };
    saveConnection(db, { id: 'main', name: 'Story', url: 'https://api.example/v1', model: 'story-1', key: '', preset: PRESET, stop: [] });
    saveCharacter(db, u, { name: 'Robin Hale', description: 'Robin.', first_mes: 'Hi.' });
    const camp = (version, extra = {}) => ({ format: 'continuum-next/campaign@1', id: 'lib-test', title: 'Library test', version,
        start: { time: '2026-10-05T09:00', ops: [{ op: 'place.add', name: 'Harbor View' }, { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' }, { op: 'char.add', name: 'Robin Hale', location: 'Harbor View' }, { op: 'scene.set', location: 'Harbor View' }, ...(extra.ops ?? [])] },
        rules: extra.rules ?? [] });
    // A file: added; the same version again and an older one: kept as they are; a broken one: refused.
    assert.deepEqual(addToLibrary(db, u, camp('1.0.0')).added, ['Library test 1.0.0']);
    assert.deepEqual(addToLibrary(db, u, camp('1.0.0')).kept, ['Library test 1.0.0']);
    assert.equal(addToLibrary(db, u, { format: 'continuum-next/campaign@1', id: 'x' }).refused.length, 1);
    // A story started on 1.0.0.
    const base = buildBase(camp('1.0.0'));
    const header = { chat_metadata: { continuumNext: { v: 1, enabled: true, base, campaign: { id: 'lib-test', title: 'Library test', version: '1.0.0', actions: [] }, turns: {}, review: [] } }, user_name: 'Sam Carter', character_name: 'Robin Hale' };
    const id = importChat(db, u, toStChat(header, [{ name: 'Robin Hale', is_user: false, mes: 'Hi.', swipes: ['Hi.'], swipe_id: 0 }]), { source: 'upload' });
    try {
        assert.equal((await view(db, user, id)).campaignUpdate, null, 'nothing newer yet');
        // SillyTavern's library has 1.1.0 with a new rule and a new starting fact.
        const st = mkdtempSync(join(tmpdir(), 'cn-st-'));
        const files = join(st, 'default-user', 'user', 'files');
        mkdirSync(files, { recursive: true });
        const newer = camp('1.1.0', { rules: [{ id: 'robin-sings', title: 'Robin sings', when: { all: [] }, note: 'Robin hums while she works.' }], ops: [{ op: 'fact.add', id: 'robin-harbor', text: 'Robin grew up by the harbor.', knownBy: 'all' }] });
        writeFileSync(join(files, 'continuum-lib-lib-test.json'), JSON.stringify(newer));
        writeFileSync(join(files, 'continuum-library.json'), JSON.stringify({ format: 'continuum-next/library@1', items: [{ key: 'lib-test', id: 'lib-test', title: 'Library test', version: '1.1.0', kind: 'campaign', file: 'continuum-lib-lib-test.json' }] }));
        const pulled = await pullFromSillyTavern(db, u, st);
        assert.deepEqual(pulled.added, ['Library test 1.1.0']);
        assert.equal(libraryItems(db, u).find(x => x.id === 'lib-test').version, '1.1.0');
        assert.deepEqual(addToLibrary(db, u, camp('1.0.0')).kept, ['Library test 1.1.0'], 'never back to an older copy');
        // The story offers the update, and taking it brings the rule and the fact in.
        const v = await view(db, user, id);
        assert.deepEqual(v.campaignUpdate, { title: 'Library test', from: '1.0.0', to: '1.1.0' });
        const r = await updateCampaign(db, user, id);
        assert.ok(!r.error, r.error);
        assert.equal(r.to, '1.1.0');
        const after = getChat(db, u, id).header.chat_metadata.continuumNext;
        assert.ok(after.base.ruleDefs.some(x => x.id === 'robin-sings'), 'the new rule is in');
        assert.ok(Object.values(after.base.facts).some(f => f.text === 'Robin grew up by the harbor.'), 'the new fact is in');
        assert.equal(after.base.campaign.version, '1.1.0');
        assert.equal((await view(db, user, id)).campaignUpdate, null, 'up to date now');
    } finally {
        closeSession();
    }
});

test('v0.99.29: the fan app tags a business, meets a fan (draft, edit, save) and auto-replies to comments', async () => {
    const { phoneAction } = await import('../app/play.mjs');
    const { applyOp } = await import('../src/state/ops.js');
    const db = openDb(':memory:');
    const u = createUser(db, { name: 'sam', password: 'correct horse' });
    const user = { id: u, name: 'sam', admin: false };
    saveConnection(db, { id: 'main', name: 'Story', url: 'https://api.example/v1', model: 'story-1', key: '', preset: PRESET, stop: [] });
    const base = buildBase({ format: 'continuum-next/campaign@1', id: 'app-desk', title: 'Desk', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'place.add', name: 'Studio' }, { op: 'char.add', name: 'Sam Carter', player: true, location: 'Studio' }, { op: 'char.add', name: 'Robin Hale', location: 'Studio' },
        { op: 'scene.set', location: 'Studio' },
        { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'latenight', priceCents: 1500 },
        { op: 'audience.config', outlet: 'Starlight', discovery: 1000, reach: 0, halfLife: 12, followRate: 0.05, subRate: 0.02, buyRate: 0.02, churn: 0.2, variance: 0, subPriceCents: 1000 },
        { op: 'fans.config', outlet: 'Starlight', dmPerSubDay: 2, dmPerFollowerDay: 0, requestShare: 0, callShare: 0, tipShare: 0 },
        { op: 'business.add', name: 'Harbor Ink', kind: 'tattoo studio', handle: 'harborink', person: 'Jo' }] } });
    const op = o => { const r = applyOp(base, o, { src: 'user' }); assert.ok(r.ok, `${o.op}: ${r.reason}`); };
    op({ op: 'project.add', id: 'a', title: 'First video', participants: ['Sam Carter', 'Robin Hale'] }); op({ op: 'project.release', project: 'a', outlet: 'Starlight' });
    for (let i = 0; i < 3; i++) op({ op: 'clock.advance', minutes: 24 * 60 });
    const o0 = base.outlets.starlight;
    const open = o0.comments.filter(c => !c.blocked && !c.reply && c.user !== 'anonymous');
    assert.ok(open.length >= 2, 'comments to work with');
    const [first, second] = open;
    const header = { chat_metadata: { continuumNext: { v: 1, enabled: true, base, turns: {}, review: [] } }, user_name: 'Sam Carter', character_name: 'Robin Hale' };
    const id = importChat(db, u, toStChat(header, [{ name: 'Robin Hale', is_user: false, mes: 'Hi.', swipes: ['Hi.'], swipe_id: 0 }]), { source: 'upload' });
    const person = { name: 'Mara Lind', age: 27, gender: 'woman', pronouns: 'she/her', anatomy: ['vulva', 'breasts'], looks: 'Short, curvy, dark bob.', style: 'Band shirts.', job: 'Barista',
        about: 'Lives alone, night owl.', personality: 'eager, chatty', manner: 'Talks fast.', phrases: ['ok but'], never: ['"Indeed."'], examples: ['ok but you two are unreal'],
        stances: [{ what: 'Being filmed', act: null, stance: 'enjoys' }],
        bed: { speed: 'quick', comesFrom: [], fast: [], slow: [], multiple: true, recovery: 10, moves: ['kisses first'], tells: ['swears'], likes: ['praise'], noes: ['spitting'], talk: 'Chatty.' } };
    useModel({
        async stream() { return { text: 'OK', usage: null }; },
        async complete(conn, messages) {
            const sys = messages[0]?.content ?? '', prompt = messages.at(-1)?.content ?? '';
            let content = 'OK';
            if (/believable adult person/.test(sys)) content = JSON.stringify(person);
            else if (/Reply to these comments/.test(prompt)) content = JSON.stringify(Object.fromEntries(o0.comments.map(c => [c.id, { by: 'Robin', reply: `Thanks, ${c.user}!` }])));
            return { choices: [{ message: { content } }] };
        },
    });
    const go = async (a, good = true) => { const r = await phoneAction(db, user, id, a); if (good) assert.ok(!r.error, `${a.kind}: ${r.error}`); return r; };
    const fans = r => r.overview.phone.apps.find(a => a.id === 'fans');
    try {
        // Business tags: a reply that names the shop, and a tag on a release.
        let r = await go({ kind: 'fansRead', what: 'comments' });
        let app = fans(r);
        assert.deepEqual(app.shops.map(b => [b.name, b.named, b.untagged.length]), [['Harbor Ink', 0, 1]]);
        assert.match((await go({ kind: 'tag', item: first.id, business: 'harbor-ink', text: '' }, false)).error, /Write the reply/);
        r = await go({ kind: 'tag', item: first.id, business: 'harbor-ink', text: 'Jo at Harbor Ink @harborink did it!' });
        const c1 = fans(r).comments.find(c => c.id === first.id);
        assert.equal(c1.reply, 'Jo at Harbor Ink @harborink did it!');
        assert.deepEqual(c1.tags, ['@harborink']);
        r = await go({ kind: 'tagRelease', business: 'harbor-ink', project: 'a' });
        assert.deepEqual(fans(r).shops.map(b => [b.named, b.untagged.length]), [[2, 0]]);
        // Meet this fan: a draft to review (nothing saved), then the edited person is saved.
        r = await go({ kind: 'fanMeet', outlet: 'starlight', user: second.user });
        assert.equal(r.data.person.name, 'Mara Lind');
        assert.match(r.data.summary[0], /^Mara Lind, 27, woman/);
        const edited = JSON.stringify({ ...r.data.person, name: 'Mara Lindqvist' });
        assert.match((await go({ kind: 'fanMeetSave', outlet: 'starlight', user: second.user, person: '{broken' }, false)).error, /not valid/);
        r = await go({ kind: 'fanMeetSave', outlet: 'starlight', user: second.user, person: edited });
        assert.equal(r.note, `${second.user} is now Mara Lindqvist.`);
        assert.equal(fans(r).threads.find(t => t.user === second.user).person, 'Mara Lindqvist');
        // Auto-reply: the model answers unanswered comments as the creators.
        r = await go({ kind: 'fanAuto', n: 3 });
        assert.match(r.note, /^Robin answered \d+ comments?\.$/);
        assert.ok(fans(r).comments.some(c => c.id !== first.id && /^Thanks, /.test(c.reply ?? '')));
    } finally {
        closeSession();
        useModel(null);
    }
});

test('v0.99.30: Skip ahead accepts requests, sends made things, holds a meetup at its time, pays what comes due and answers comments', async () => {
    const { phoneAction } = await import('../app/play.mjs');
    const { applyOp } = await import('../src/state/ops.js');
    const { playerSkip } = await import('../src/timeskip.js');
    const db = openDb(':memory:');
    const u = createUser(db, { name: 'sam', password: 'correct horse' });
    const user = { id: u, name: 'sam', admin: false };
    saveConnection(db, { id: 'main', name: 'Story', url: 'https://api.example/v1', model: 'story-1', key: '', preset: PRESET, stop: [] });
    const base = buildBase({ format: 'continuum-next/campaign@1', id: 'app-skip', title: 'Skip', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'place.add', name: 'Studio' }, { op: 'char.add', name: 'Sam Carter', player: true, location: 'Studio' }, { op: 'char.add', name: 'Robin Hale', location: 'Studio' },
        { op: 'scene.set', location: 'Studio' },
        { op: 'account.add', id: 'chk', name: 'Checking', owner: 'Sam Carter', cents: 50000 },
        { op: 'debt.set', debt: 'Electricity', cents: 12000, due: '2026-10-06T17:00' },
        { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'latenight', priceCents: 1500 },
        { op: 'audience.config', outlet: 'Starlight', discovery: 1000, reach: 0, halfLife: 12, followRate: 0.05, subRate: 0.02, buyRate: 0.02, churn: 0.2, variance: 0, subPriceCents: 1000 },
        { op: 'fans.config', outlet: 'Starlight', dmPerSubDay: 2, dmPerFollowerDay: 0, requestShare: 0.5, callShare: 0, tipShare: 0 }] } });
    const op = o => { const r = applyOp(base, o, { src: 'user' }); assert.ok(r.ok, `${o.op}: ${r.reason}`); };
    op({ op: 'project.add', id: 'a', title: 'First video', participants: ['Sam Carter', 'Robin Hale'] }); op({ op: 'project.release', project: 'a', outlet: 'Starlight' });
    op({ op: 'clock.advance', minutes: 60 });
    // A fan's paid meetup, booked for tomorrow evening, already accepted.
    const o0 = base.outlets.starlight;
    o0.inbox.push({ id: 'meet1', at: base.clock.now, user: 'night_owl', kind: 'request', text: 'Dinner?', read: false, req: { kind: 'meet', minutes: 120, perMinCents: 100, priceCents: 12000, callAt: '2026-10-06T19:00:00', status: 'accepted' } });
    const header = { chat_metadata: { continuumNext: { v: 1, enabled: true, base, turns: {}, review: [] } }, user_name: 'Sam Carter', character_name: 'Robin Hale' };
    const id = importChat(db, u, toStChat(header, [{ name: 'Robin Hale', is_user: false, mes: 'Hi.', swipes: ['Hi.'], swipe_id: 0 }]), { source: 'upload' });
    useModel({
        async stream() { return { text: 'OK', usage: null }; },
        async complete(conn, messages) {
            const last = messages.at(-1)?.content ?? '';
            const ids = [...last.matchAll(/\bid (\S+?);/g)].map(m => m[1]);
            return { choices: [{ message: { content: /Reply to these comments/.test(last) ? JSON.stringify(Object.fromEntries(ids.map(i => [i, { by: 'Robin', reply: 'Thank you!' }]))) : 'OK' } }] };
        },
    });
    try {
        assert.match((await phoneAction(db, user, id, { kind: 'skipAhead', minutes: 5 })).error, /30 minutes to 14 days/);
        const r = await phoneAction(db, user, id, { kind: 'skipAhead', minutes: 3 * 24 * 60 });
        assert.ok(!r.error, r.error);
        const s = (await import('../src/store.js')).current().state;
        assert.equal(s.clock.now.slice(0, 16), '2026-10-08T10:00', 'three days on');
        const reqs = s.outlets.starlight.inbox.filter(m => m.req);
        assert.equal(reqs.find(m => m.id === 'meet1').req.status, 'delivered', 'the meetup was held');
        assert.ok(reqs.filter(m => m.id !== 'meet1').length > 0);
        assert.ok(reqs.every(m => ['delivered', 'accepted'].includes(m.req.status) || BOOKED.includes(m.req.kind)), 'nothing left new or expired');
        assert.equal(Object.values(s.debts).find(d => d.name === 'Electricity').cents, 0, 'the bill was paid before it came due');
        assert.match(r.line, /^\*Time skipped from .* to .*\. On the fan page meanwhile: .*accepted/);
        assert.match(r.line, /a paid meetup with night_owl \(\$120\.00\): each stayed a simple paid meetup, the fan went home after, and nothing else came of it/);
        assert.match(r.line, /\d+ comments? answered/);
        assert.match(r.line, /paid Electricity \(\$120\.00\)/);
        assert.equal(playerSkip(r.line), null, 'the summary is not read as another skip');
        assert.ok(r.overview.away?.lines?.length, 'the phone shows what came in');
        assert.equal(r.overview.away.from, 'Mon Oct 5, 10 AM', 'over the whole skip, not its last day');
    } finally {
        closeSession();
        useModel(null);
    }
});
const BOOKED = ['videoCall', 'audioCall', 'meet'];
