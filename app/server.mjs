// The Continuum app's web server: sign-in, chats, import from SillyTavern, and the screens.
// Settings come from the environment (see app/README.md). No dependencies beyond Node 22.
import { createServer } from 'node:http';
import { readFile, readdir, stat } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { mkdirSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.mjs';
import { addToLibrary, libraryItems, pullFromSillyTavern } from './library.mjs';
import { imageOf } from './images.mjs';
import { editConnection, readingOf, saveSettings, settingsView } from './settings.mjs';
import { createUser, listUsers, makeThrottle, setPassword, signIn, signOut, userCount, userFor } from './auth.mjs';
import { deleteChat, getChat, importChat, listChats, messagesOf, toStChat } from './chats.mjs';
import { closeSession, exclusive, deleteMessages, removeChat, updateCampaign, editMessage, continueChat, hideMessage, phoneAction, pictureScene, pickVersion, playTurn, reviewAction, reviewView, view } from './play.mjs';
import { listCampaigns, newChat } from './campaigns.mjs';
import { avatarOf, characterByName, importStSetup, listCharacters, listConnections, listPersonas, persona, savePersona } from './setup.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC = join(HERE, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const MAX_BODY = 64 * 1024 * 1024;
const COOKIE = 'cn_session';

export function makeApp({ db, stData = null, secureCookies = false, setupCode = null }) {
    const throttle = makeThrottle();

    const send = (res, code, body, headers = {}) => {
        const json = typeof body !== 'string' && !Buffer.isBuffer(body);
        res.writeHead(code, { 'Content-Type': json ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
        res.end(json ? JSON.stringify(body) : body);
    };
    const fail = (res, code, error) => send(res, code, { error });
    const cookieOf = req => Object.fromEntries(String(req.headers.cookie ?? '').split(';').map(p => p.trim().split('=')).filter(p => p[0]))[COOKIE] ?? null;
    const setCookie = (token, maxAge) => `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureCookies ? '; Secure' : ''}`;
    const ipOf = req => String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim();

    async function body(req, { raw = false } = {}) {
        const parts = [];
        let size = 0;
        for await (const c of req) {
            size += c.length;
            if (size > MAX_BODY) throw Object.assign(new Error('Too large'), { code: 413 });
            parts.push(c);
        }
        const text = Buffer.concat(parts).toString('utf8');
        if (raw) return text;
        try { return text ? JSON.parse(text) : {}; } catch { throw Object.assign(new Error('Not JSON'), { code: 400 }); }
    }

    // SillyTavern's own chats, read-only, for import: <stData>/<user>/chats/<character>/<file>.jsonl
    function stPath(rel) {
        if (!stData) throw Object.assign(new Error('No SillyTavern folder is set'), { code: 404 });
        const root = resolve(stData);
        const p = resolve(root, String(rel ?? ''));
        if (!p.startsWith(root + sep) || extname(p) !== '.jsonl') throw Object.assign(new Error('Not a chat file'), { code: 400 });
        return p;
    }
    async function stChats() {
        if (!stData) return [];
        const out = [];
        for (const user of await readdir(stData).catch(() => [])) {
            const base = join(stData, user, 'chats');
            for (const ch of await readdir(base).catch(() => [])) {
                for (const f of await readdir(join(base, ch)).catch(() => [])) {
                    if (extname(f) !== '.jsonl') continue;
                    const s = await stat(join(base, ch, f)).catch(() => null);
                    if (s?.isFile()) out.push({ path: [user, 'chats', ch, f].join('/'), user, character: ch, file: f, size: s.size, modified: s.mtimeMs });
                }
            }
        }
        return out.sort((a, b) => b.modified - a.modified);
    }

    // A turn streams its progress as server-sent events: user, text (pieces), reply, tracking, note, done or error.
    const running = new Map();
    // A long job answered with server-sent events: a turn, or continuing in a new chat.
    async function turn(res, user, chatId, args, run = (emit, signal) => playTurn(db, user, chatId, args, emit, signal)) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
        const emit = (event, data) => { if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
        // One turn at a time per story: a second send (another tab, a double tap) waits for no one.
        if (running.has(chatId)) { emit('error', { error: 'The story is still busy with the last turn. Wait a moment, or press Stop.' }); return res.end(); }
        const ac = new AbortController();
        running.set(chatId, ac);
        // Once the reply is in, the story is free: tracking and the writers go on in the queue, and the
        // next send (or a phone tap) waits behind them on the server instead of being turned away.
        const free = () => { if (running.get(chatId) === ac) running.delete(chatId); };
        try {
            const r = await run((event, data) => { if (event === 'reply') free(); emit(event, data); }, ac.signal);
            emit('done', r);
        } catch (e) {
            // v0.99.31: a failed turn is logged too (the message only, short), so it can be looked into later.
            if (e?.name !== 'AbortError') console.error(`Turn failed in story ${chatId}: ${String(e?.message ?? e).slice(0, 300)}`);
            emit('error', { error: e?.name === 'AbortError' ? 'Stopped' : e?.message ?? String(e) });
        } finally {
            if (running.get(chatId) === ac) running.delete(chatId);
            res.end();
        }
    }

    async function api(req, res, url, user) {
        const p = url.pathname, m = req.method;
        const chatMatch = p.match(/^\/api\/chats\/(\d+)(\/[a-z]+)?$/);
        if (p === '/api/me' && m === 'GET') return send(res, 200, { user, reading: readingOf(db, user.id) });
        if (p === '/api/chats' && m === 'GET') return send(res, 200, { chats: listChats(db, user.id) });
        if (p === '/api/chats' && m === 'POST') {
            const { character, personaId, campaignId, greeting, title } = await body(req);
            const card = characterByName(db, user.id, character);
            if (!card) return fail(res, 404, 'No such character');
            const pr = personaId != null ? persona(db, user.id, personaId) : null;
            return send(res, 200, { id: newChat(db, user.id, { card, persona: pr, campaignId: campaignId || null, greeting, title }) });
        }
        if (p === '/api/personas' && m === 'POST') {
            const r = savePersona(db, user.id, await body(req));
            return send(res, 200, { id: r.id, name: r.name });
        }
        const pm = p.match(/^\/api\/personas\/(\d+)$/);
        if (pm && m === 'POST') {
            const { name, description } = await body(req);
            const r = savePersona(db, user.id, { id: Number(pm[1]), name, description });
            // An open story re-reads its persona on its next turn.
            await exclusive(async () => closeSession());
            return send(res, 200, { id: r.id, name: r.name });
        }
        if (p === '/api/settings' && m === 'GET') return send(res, 200, settingsView(db, user));
        if (p === '/api/settings' && m === 'POST') {
            const changes = await body(req);
            // Only how the story looks: nothing for the open story to re-read.
            if (Object.keys(changes ?? {}).length === 1 && changes.reading) return send(res, 200, saveSettings(db, user, changes));
            // The open story re-reads its settings on its next turn.
            await exclusive(async () => closeSession());
            return send(res, 200, saveSettings(db, user, changes));
        }
        const cm = p.match(/^\/api\/connections\/([\w.-]+)$/);
        if (cm && m === 'POST') {
            const r = editConnection(db, user, cm[1], await body(req));
            await exclusive(async () => closeSession());
            return send(res, 200, { connections: r });
        }
        if (p === '/api/campaigns' && m === 'GET') return send(res, 200, { campaigns: listCampaigns(db, user.id) });
        if (chatMatch) {
            const chat = getChat(db, user.id, chatMatch[1]);
            if (!chat) return fail(res, 404, 'No such chat');
            const sub = chatMatch[2];
            if (!sub && m === 'GET') return send(res, 200, await view(db, user, chat.id, { last: Math.min(500, Number(url.searchParams.get('last')) || 60) }));
            if ((sub === '/send' || sub === '/regenerate') && m === 'POST') {
                const { text } = sub === '/send' ? await body(req) : {};
                return turn(res, user, chat.id, { kind: sub.slice(1), text });
            }
            if (sub === '/stop' && m === 'POST') { running.get(chat.id)?.abort(); return send(res, 200, { ok: true }); }
            if (sub === '/edit' && m === 'POST') {
                const { index, text } = await body(req);
                return send(res, 200, await editMessage(db, user, chat.id, index, text));
            }
            if (sub === '/remove' && m === 'POST') {
                const { index, andAfter } = await body(req);
                return send(res, 200, await deleteMessages(db, user, chat.id, index, { andAfter: !!andAfter }));
            }
            if (sub === '/hide' && m === 'POST') {
                const { index, hidden } = await body(req);
                return send(res, 200, await hideMessage(db, user, chat.id, index, hidden !== false));
            }
            if (sub === '/rename' && m === 'POST') {
                const { title } = await body(req);
                if (!String(title ?? '').trim()) return fail(res, 400, 'Give it a name');
                db.prepare('UPDATE chats SET title = ? WHERE id = ?').run(String(title).trim().slice(0, 200), chat.id);
                return send(res, 200, { ok: true });
            }
            if (sub === '/persona' && m === 'POST') {
                const { personaId } = await body(req);
                const p = persona(db, user.id, personaId);
                if (!p) return fail(res, 404, 'No such persona');
                await exclusive(async () => closeSession());
                db.prepare('UPDATE chats SET persona_id = ?, persona = ?, updated = ? WHERE id = ?').run(p.id, p.name, Date.now(), chat.id);
                return send(res, 200, { ok: true, persona: p.name });
            }
            if (sub === '/review' && m === 'GET') return send(res, 200, await reviewView(db, user, chat.id));
            if (sub === '/review' && m === 'POST') {
                if (running.has(chat.id)) return fail(res, 409, 'A reply is still being written. Try again when it is in.');
                const r = await reviewAction(db, user, chat.id, await body(req));
                return r.error && !r.ok ? fail(res, 400, r.error) : send(res, 200, r);
            }
            if (sub === '/continue' && m === 'POST') return turn(res, user, chat.id, null, emit => continueChat(db, user, chat.id, emit));
            if (sub === '/picture' && m === 'POST') {
                const { view } = await body(req);
                return send(res, 200, await pictureScene(db, user, chat.id, { view }));
            }
            if (sub === '/phone' && m === 'POST') {
                if (running.has(chat.id)) return fail(res, 409, 'The story is busy with a turn. Try again when it is done.');
                const r = await phoneAction(db, user, chat.id, await body(req));
                return send(res, r.error ? 400 : 200, r);
            }
            if (sub === '/update-campaign' && m === 'POST') {
                if (running.has(chat.id)) return fail(res, 409, 'The story is busy with a turn. Try again when it is done.');
                const r = await updateCampaign(db, user, chat.id);
                return send(res, r.error ? 400 : 200, r);
            }
            if (sub === '/version' && m === 'POST') {
                const { index, version } = await body(req);
                return send(res, 200, await pickVersion(db, user, chat.id, index, version));
            }
            if (!sub && m === 'DELETE') { await removeChat(db, user, chat.id); return send(res, 200, { ok: true }); }
            if (sub === '/export' && m === 'GET') {
                const name = String(chat.title).replace(/[^\w .-]+/g, '_').slice(0, 80) || 'chat';
                return send(res, 200, toStChat(chat.header, messagesOf(db, chat.id)), { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.jsonl"` });
            }
            return fail(res, 404, 'Not found');
        }
        // v0.99.22: the campaign library (campaigns, worlds, packs): newer copies from a file or from SillyTavern.
        if (p === '/api/campaign-library' && m === 'GET') return send(res, 200, { items: libraryItems(db, user.id), canPull: !!(stData && user.admin) });
        if (p === '/api/campaign-library' && m === 'POST') {
            let file;
            try { file = JSON.parse(await body(req, { raw: true })); } catch { return fail(res, 400, 'That is not a campaign file (it is not JSON).'); }
            return send(res, 200, addToLibrary(db, user.id, file));
        }
        if (p === '/api/campaign-library/sillytavern' && m === 'POST') {
            if (!user.admin) return fail(res, 403, 'Only an admin can bring things over from SillyTavern');
            return send(res, 200, await pullFromSillyTavern(db, user.id, stData));
        }
        if (p === '/api/library' && m === 'GET') return send(res, 200, { characters: listCharacters(db, user.id), personas: listPersonas(db, user.id), connections: user.admin ? listConnections(db) : [] });
        const im = p.match(/^\/api\/images\/(\d+)$/);
        if (im && m === 'GET') {
            const img = imageOf(db, user.id, im[1]);
            if (!img) return fail(res, 404, 'No picture');
            res.writeHead(200, { 'Content-Type': `image/${img.format}`, 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
            return res.end(Buffer.from(img.data));
        }
        // Pictures in chats brought over from SillyTavern point at its /user/images/ folder (read-only).
        // v0.99.21: the file comes as ?f=, so the address never ends in .png: a proxy that caches every .png for
        // everyone (Nginx Proxy Manager's "Cache Assets" ignores sign-in) must not hand one user's picture to another.
        if (p === '/api/st-image' && m === 'GET' && stData) {
            const rel = String(url.searchParams.get('f') ?? '');
            if (!/\.(png|jpe?g|webp|gif)$/i.test(rel) || rel.split('/').some(x => x === '..' || !x)) return fail(res, 404, 'No picture');
            // v0.99.92 (audit SEC-101): only a picture one of this user's own chats shows; any other SillyTavern
            // user's pictures stay theirs.
            const mine = db.prepare('SELECT 1 FROM messages m JOIN chats c ON c.id = m.chat_id WHERE c.user_id = ? AND (instr(m.data, ?) > 0 OR instr(m.data, ?) > 0) LIMIT 1').get(user.id, rel, rel.split('/').map(encodeURIComponent).join('/'));
            if (!mine) return fail(res, 404, 'No picture');
            for (const stUser of await readdir(stData).catch(() => [])) {
                const root = resolve(stData, stUser, 'user', 'images');
                const f = resolve(root, rel);
                if (!f.startsWith(root + sep)) continue;
                const data = await readFile(f).catch(() => null);
                if (data) {
                    res.writeHead(200, { 'Content-Type': TYPES[extname(f).toLowerCase()] ?? 'image/png', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
                    return res.end(data);
                }
            }
            return fail(res, 404, 'No picture');
        }
        const av = p.match(/^\/api\/avatar\/(character|persona)\/(\d+)$/);
        if (av && m === 'GET') {
            const img = avatarOf(db, user.id, av[1], av[2]);
            if (!img) return fail(res, 404, 'No picture');
            res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=3600' });
            return res.end(Buffer.from(img));
        }
        if (p === '/api/import/upload' && m === 'POST') {
            const text = await body(req, { raw: true });
            const id = importChat(db, user.id, text, { title: url.searchParams.get('title'), source: 'upload' });
            return send(res, 200, { id });
        }
        if (p.startsWith('/api/import/sillytavern') && !user.admin) return fail(res, 403, 'Only an admin can import from SillyTavern');
        if (p === '/api/import/sillytavern' && m === 'GET') return send(res, 200, { available: !!stData, users: stData ? (await readdir(stData, { withFileTypes: true }).catch(() => [])).filter(d => d.isDirectory() && !d.name.startsWith('_')).map(d => d.name) : [], chats: await stChats() });
        if (p === '/api/import/sillytavern/setup' && m === 'POST') {
            // Characters, personas, settings and the world's files for this user; connections for everyone.
            const { stUser } = await body(req);
            if (!stData || !/^[\w.-]+$/.test(String(stUser ?? ''))) return fail(res, 400, 'Pick a SillyTavern user');
            return send(res, 200, await importStSetup(db, user.id, join(stData, stUser)));
        }
        if (p === '/api/import/sillytavern' && m === 'POST') {
            const { path, title } = await body(req);
            const text = await readFile(stPath(path), 'utf8');
            const id = importChat(db, user.id, text, { title: title || String(path).split('/').at(-1).replace(/\.jsonl$/, ''), source: `sillytavern:${path}` });
            return send(res, 200, { id });
        }
        if (p === '/api/password' && m === 'POST') {
            const { password } = await body(req);
            setPassword(db, user.id, password);
            return send(res, 200, { ok: true }, { 'Set-Cookie': setCookie('', 0) });
        }
        if (p === '/api/users') {
            if (!user.admin) return fail(res, 403, 'Only an admin can manage users');
            if (m === 'GET') return send(res, 200, { users: listUsers(db) });
            if (m === 'POST') {
                const { name, password, admin } = await body(req);
                return send(res, 200, { id: createUser(db, { name, password, admin: !!admin }) });
            }
        }
        return fail(res, 404, 'Not found');
    }

    // v0.99.21: the page asks for app.js and app.css under a fingerprint of their contents. A proxy that keeps
    // scripts and styles for hours (Nginx Proxy Manager's "Cache Assets") then still hands out each release at once.
    let stampCache = null;
    async function stamped(p) {
        if (stampCache) return stampCache;
        let html = await readFile(p, 'utf8');
        for (const f of ['app.js', 'app.css']) {
            const v = createHash('sha256').update(await readFile(join(PUBLIC, f))).digest('hex').slice(0, 10);
            html = html.split(`="${f}"`).join(`="${f}?v=${v}"`);
        }
        return (stampCache = html);
    }

    async function staticFile(res, pathname) {
        const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
        const p = resolve(PUBLIC, rel);
        if (!p.startsWith(resolve(PUBLIC) + sep)) return fail(res, 404, 'Not found');
        try {
            const data = rel === 'index.html' ? Buffer.from(await stamped(p)) : await readFile(p);
            res.writeHead(200, { 'Content-Type': TYPES[extname(p)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
            res.end(data);
        } catch {
            fail(res, 404, 'Not found');
        }
    }

    return async function handle(req, res) {
        const url = new URL(req.url, 'http://local');
        try {
            if (!url.pathname.startsWith('/api/')) return await staticFile(res, url.pathname);
            // Changes come only from this site's own pages (the cookie is SameSite=Lax as well).
            if (req.method !== 'GET' && req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) return fail(res, 403, 'Wrong origin');
            if (url.pathname === '/api/setup' && req.method === 'GET') return send(res, 200, { needsAdmin: userCount(db) === 0 });
            if (url.pathname === '/api/setup' && req.method === 'POST') {
                // The first account, made from the browser once, becomes the admin.
                if (userCount(db) > 0) return fail(res, 403, 'Setup is done');
                const { name, password, code } = await body(req);
                // The code is printed in the server's log, so only whoever runs the server can claim it.
                if (!setupCode || String(code ?? '').trim() !== setupCode) return fail(res, 403, 'Wrong setup code (it is in the server log)');
                createUser(db, { name, password, admin: true });
                const s = signIn(db, name, password);
                return send(res, 200, { ok: true }, { 'Set-Cookie': setCookie(s.token, s.maxAge) });
            }
            if (url.pathname === '/api/login' && req.method === 'POST') {
                const { name, password } = await body(req);
                const ip = ipOf(req);
                if (throttle.blocked(name, ip)) return fail(res, 429, 'Too many tries. Wait fifteen minutes.');
                const s = signIn(db, name, password);
                if (!s) { throttle.fail(name, ip); return fail(res, 401, 'Wrong name or password'); }
                throttle.clear(name, ip);
                return send(res, 200, { ok: true }, { 'Set-Cookie': setCookie(s.token, s.maxAge) });
            }
            if (url.pathname === '/api/logout' && req.method === 'POST') {
                signOut(db, cookieOf(req));
                return send(res, 200, { ok: true }, { 'Set-Cookie': setCookie('', 0) });
            }
            const user = userFor(db, cookieOf(req));
            if (!user) return fail(res, 401, 'Sign in first');
            return await api(req, res, url, user);
        } catch (e) {
            const code = Number.isInteger(e?.code) ? e.code : e?.code === 'ENOENT' ? 404 : 400;
            return fail(res, code, e?.message ?? String(e));
        }
    };
}

// Run as a program: node app/server.mjs
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const port = Number(process.env.PORT ?? 8130);
    const file = process.env.CONTINUUM_DB ?? join(HERE, 'data', 'continuum.sqlite');
    mkdirSync(dirname(file), { recursive: true });
    const db = openDb(file);
    const setupCode = userCount(db) ? null : randomBytes(6).toString('hex');
    const handle = makeApp({ db, stData: process.env.ST_DATA || null, secureCookies: process.env.SECURE_COOKIES === '1', setupCode });
    createServer(handle).listen(port, () => {
        console.log(`Continuum is listening on port ${port}`);
        if (setupCode) console.log(`No accounts yet. Open the app and make the admin account with setup code ${setupCode}`);
    });
}
