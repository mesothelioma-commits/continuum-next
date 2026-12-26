// The Continuum app's server: accounts, sign-in, chat import and export, per-user chats, the replay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../app/db.mjs';
import { createUser, makeThrottle, signIn, signOut, userFor } from '../app/auth.mjs';
import { chatState, getChat, importChat, messagesOf, parseStChat, toStChat } from '../app/chats.mjs';
import { makeApp } from '../app/server.mjs';
import { buildBase } from '../src/campaign.js';
import { messageKey } from '../src/state/history.js';

function fixture() {
    const camp = { format: 'continuum-next/campaign@1', id: 'app-test', title: 'App test', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'place.add', name: 'Harbor View' }, { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
        { op: 'char.add', name: 'Robin Hale', location: 'Harbor View' }, { op: 'scene.set', location: 'Harbor View' }] } };
    const messages = [
        { name: 'Robin Hale', is_user: false, mes: 'Morning. *She hands over a mug.*' },
        { name: 'Sam Carter', is_user: true, mes: '*I drink it slowly.*' },
        { name: 'Robin Hale', is_user: false, mes: 'Half an hour later the rain stops.' },
    ];
    const turns = { [messageKey(messages[2])]: { tracked: true, ops: [{ op: 'clock.advance', minutes: 30 }] } };
    const header = { user_name: 'Sam Carter', character_name: 'Robin Hale', create_date: '2026-10-05', chat_metadata: { continuumNext: { v: 1, enabled: true, base: buildBase(camp), turns } } };
    return toStChat(header, messages);
}

test('passwords hash and check; sessions open, resolve and close; failed tries lock out', () => {
    const db = openDb(':memory:');
    assert.throws(() => createUser(db, { name: 'x', password: 'long enough pw' }), /2–32/);
    assert.throws(() => createUser(db, { name: 'sam', password: 'short' }), /10 characters/);
    const id = createUser(db, { name: 'sam', password: 'correct horse' });
    assert.throws(() => createUser(db, { name: 'SAM', password: 'correct horse' }), /taken/);
    assert.equal(signIn(db, 'sam', 'wrong password'), null);
    assert.equal(signIn(db, 'nobody', 'correct horse'), null);
    const s = signIn(db, 'Sam', 'correct horse');
    assert.deepEqual(userFor(db, s.token), { id, name: 'sam', admin: false });
    assert.ok(!JSON.stringify(db.prepare('SELECT token FROM sessions').all()).includes(s.token), 'only a hash of the token is stored');
    signOut(db, s.token);
    assert.equal(userFor(db, s.token), null);
    const t = makeThrottle({ max: 2 });
    t.fail('sam', '1.2.3.4'); t.fail('sam', '1.2.3.4');
    assert.ok(t.blocked('sam', '1.2.3.4'));
    assert.ok(!t.blocked('sam', '5.6.7.8'));
});

test('a SillyTavern chat imports, exports byte for byte, and replays to the same state from its saved point', () => {
    const db = openDb(':memory:');
    const u = createUser(db, { name: 'sam', password: 'correct horse' });
    const text = fixture();
    assert.throws(() => parseStChat('not json'), /not a SillyTavern chat/);
    const id = importChat(db, u, text);
    const chat = getChat(db, u, id);
    assert.equal(chat.title, 'Robin Hale');
    assert.equal(toStChat(chat.header, messagesOf(db, id)), text);
    const a = chatState(db, chat);
    assert.equal(a.state.clock.now, '2026-10-05T09:30:00');
    assert.ok(db.prepare('SELECT cache FROM replay WHERE chat_id = ?').get(id), 'replay points are saved');
    const b = chatState(db, chat);
    assert.deepEqual(b.state, a.state);
    assert.equal(getChat(db, u + 1, id), null, 'another user cannot open it');
});

test('the server: setup code, sign-in, import, per-user chats, admin-only pages, same-site changes only', async () => {
    const db = openDb(':memory:');
    const st = mkdtempSync(join(tmpdir(), 'cn-st-'));
    mkdirSync(join(st, 'default-user', 'chats', 'Robin Hale'), { recursive: true });
    writeFileSync(join(st, 'default-user', 'chats', 'Robin Hale', 'Robin - 1.jsonl'), fixture());
    writeFileSync(join(st, 'secret.txt'), 'no');
    const server = createServer(makeApp({ db, stData: st, setupCode: 'abc123' }));
    await new Promise(ok => server.listen(0, ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const jar = {};
    const req = async (who, path, { method = 'GET', json, raw, origin } = {}) => {
        const r = await fetch(base + path, { method, headers: { ...(json ? { 'Content-Type': 'application/json' } : {}), ...(jar[who] ? { Cookie: jar[who] } : {}), ...(origin ? { Origin: origin } : {}) }, body: json ? JSON.stringify(json) : raw });
        const set = r.headers.get('set-cookie');
        if (set) jar[who] = set.split(';')[0];
        return { status: r.status, body: r.headers.get('content-type')?.includes('application/json') ? await r.json() : await r.text() };
    };
    try {
        assert.equal((await req('a', '/api/me')).status, 401);
        assert.deepEqual((await req('a', '/api/setup')).body, { needsAdmin: true });
        assert.equal((await req('a', '/api/setup', { method: 'POST', json: { name: 'admin', password: 'correct horse', code: 'nope' } })).status, 403);
        assert.equal((await req('a', '/api/setup', { method: 'POST', json: { name: 'admin', password: 'correct horse', code: 'abc123' } })).status, 200);
        assert.equal((await req('x', '/api/setup', { method: 'POST', json: { name: 'other', password: 'correct horse', code: 'abc123' } })).status, 403, 'setup works once');
        assert.equal((await req('a', '/api/me')).body.user.admin, true);

        const list = await req('a', '/api/import/sillytavern');
        assert.deepEqual(list.body.chats.map(c => c.path), ['default-user/chats/Robin Hale/Robin - 1.jsonl']);
        assert.equal((await req('a', '/api/import/sillytavern', { method: 'POST', json: { path: '../secret.txt' } })).status, 400);
        const imp = await req('a', '/api/import/sillytavern', { method: 'POST', json: { path: 'default-user/chats/Robin Hale/Robin - 1.jsonl' } });
        const view = await req('a', `/api/chats/${imp.body.id}`);
        assert.equal(view.body.count, 3);
        assert.equal(view.body.overview.clock, '2026-10-05T09:30:00');
        assert.equal((await req('a', `/api/chats/${imp.body.id}/export`)).body, fixture());

        assert.equal((await req('a', '/api/users', { method: 'POST', json: { name: 'player', password: 'another good one' } })).status, 200);
        assert.equal((await req('b', '/api/login', { method: 'POST', json: { name: 'player', password: 'another good one' } })).status, 200);
        assert.equal((await req('b', `/api/chats/${imp.body.id}`)).status, 404, 'a chat is its owner\u2019s alone');
        assert.deepEqual((await req('b', '/api/chats')).body.chats, []);
        assert.equal((await req('b', '/api/users')).status, 403);
        assert.equal((await req('b', '/api/import/sillytavern')).status, 403);
        const up = await req('b', '/api/import/upload?title=Mine', { method: 'POST', raw: fixture() });
        assert.equal((await req('b', '/api/chats')).body.chats[0].title, 'Mine');
        assert.equal((await req('b', `/api/chats/${up.body.id}`, { method: 'DELETE', origin: 'https://evil.example' })).status, 403);
        assert.equal((await req('b', `/api/chats/${up.body.id}`, { method: 'DELETE' })).status, 200);
        assert.equal((await req('b', '/../server.mjs')).status, 404);
    } finally {
        server.close();
    }
});

test('v0.99.21: the page asks for its script and styles under a fingerprint, so a caching proxy still gives out a new release', async () => {
    const server = createServer(makeApp({ db: openDb(':memory:') }));
    await new Promise(ok => server.listen(0, ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const html = await (await fetch(`${base}/`)).text();
        const js = html.match(/src="app\.js\?v=([0-9a-f]{10})"/), css = html.match(/href="app\.css\?v=([0-9a-f]{10})"/);
        assert.ok(js && css, 'both are stamped');
        const r = await fetch(`${base}/app.js?v=${js[1]}`);
        assert.equal(r.status, 200, 'the stamped address serves the file');
        assert.match(await r.text(), /phonebtn/);
    } finally {
        server.close();
    }
});

test('v0.99.21: pictures from SillyTavern come from an address that does not end in .png (a caching proxy keeps those for everyone)', async () => {
    const st = mkdtempSync(join(tmpdir(), 'cn-st-'));
    mkdirSync(join(st, 'default-user', 'user', 'images', 'Robin Hale'), { recursive: true });
    writeFileSync(join(st, 'default-user', 'user', 'images', 'Robin Hale', 'one.png'), 'PNGDATA');
    const db = openDb(':memory:');
    const server = createServer(makeApp({ db, stData: st, setupCode: 'abc123' }));
    await new Promise(ok => server.listen(0, ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const setup = await fetch(`${base}/api/setup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'admin', password: 'correct horse', code: 'abc123' }) });
        const cookie = setup.headers.get('set-cookie').split(';')[0];
        const get = (path, withCookie = true) => fetch(base + path, { headers: withCookie ? { Cookie: cookie } : {} });
        const f = encodeURIComponent('Robin Hale/one.png');
        assert.equal((await get(`/api/st-image?f=${f}`)).status, 404, 'v0.99.92: a picture none of this user\'s chats shows is not served');
        const uid = db.prepare('SELECT id FROM users').get().id;
        const now = new Date().toISOString();
        const chatId = db.prepare('INSERT INTO chats (user_id, title, character, persona, header, source, created, updated, engine_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(uid, 'T', 'Robin Hale', 'Sam', '{}', 'upload', now, now, null).lastInsertRowid;
        db.prepare('INSERT INTO messages (chat_id, idx, data) VALUES (?, ?, ?)').run(chatId, 0, JSON.stringify({ mes: 'x', extra: { image: '/user/images/Robin%20Hale/one.png' } }));
        assert.equal(await (await get(`/api/st-image?f=${f}`)).text(), 'PNGDATA', 'once a chat of theirs shows it (stored encoded)');
        assert.equal((await get(`/api/st-image?f=${f}`, false)).status, 401, 'signed in only');
        assert.equal((await get(`/api/st-image?f=${encodeURIComponent('../secret.png')}`)).status, 404);
        assert.equal((await get(`/api/st-image?f=${encodeURIComponent('Robin Hale/one.txt')}`)).status, 404);
        assert.equal((await get(`/api/st-images/${f}`)).status, 404, 'the old .png address is gone');
    } finally {
        server.close();
    }
});
