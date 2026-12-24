// The Continuum app's web server: sign-in, chats, import from SillyTavern, and the screens.
// Settings come from the environment (see app/README.md). No dependencies beyond Node 22.
import { createServer } from 'node:http';
import { readFile, readdir, stat } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.mjs';
import { createUser, listUsers, makeThrottle, setPassword, signIn, signOut, userCount, userFor } from './auth.mjs';
import { chatView, deleteChat, getChat, importChat, listChats, messagesOf, toStChat } from './chats.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC = join(HERE, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png' };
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

    async function api(req, res, url, user) {
        const p = url.pathname, m = req.method;
        const chatMatch = p.match(/^\/api\/chats\/(\d+)(\/[a-z]+)?$/);
        if (p === '/api/me' && m === 'GET') return send(res, 200, { user });
        if (p === '/api/chats' && m === 'GET') return send(res, 200, { chats: listChats(db, user.id) });
        if (chatMatch) {
            const chat = getChat(db, user.id, chatMatch[1]);
            if (!chat) return fail(res, 404, 'No such chat');
            const sub = chatMatch[2];
            if (!sub && m === 'GET') return send(res, 200, chatView(db, chat, { last: Math.min(500, Number(url.searchParams.get('last')) || 60) }));
            if (!sub && m === 'DELETE') { deleteChat(db, user.id, chat.id); return send(res, 200, { ok: true }); }
            if (sub === '/export' && m === 'GET') {
                const name = String(chat.title).replace(/[^\w .-]+/g, '_').slice(0, 80) || 'chat';
                return send(res, 200, toStChat(chat.header, messagesOf(db, chat.id)), { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.jsonl"` });
            }
            return fail(res, 404, 'Not found');
        }
        if (p === '/api/import/upload' && m === 'POST') {
            const text = await body(req, { raw: true });
            const id = importChat(db, user.id, text, { title: url.searchParams.get('title'), source: 'upload' });
            return send(res, 200, { id });
        }
        if (p.startsWith('/api/import/sillytavern') && !user.admin) return fail(res, 403, 'Only an admin can import from SillyTavern');
        if (p === '/api/import/sillytavern' && m === 'GET') return send(res, 200, { available: !!stData, chats: await stChats() });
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

    async function staticFile(res, pathname) {
        const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
        const p = resolve(PUBLIC, rel);
        if (!p.startsWith(resolve(PUBLIC) + sep)) return fail(res, 404, 'Not found');
        try {
            const data = await readFile(p);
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
