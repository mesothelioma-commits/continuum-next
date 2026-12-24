// Accounts and sign-in: scrypt password hashes, random session tokens stored only as hashes.
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const SESSION_DAYS = 30;
const NAME = /^[A-Za-z0-9_.-]{2,32}$/;
const sha = t => createHash('sha256').update(t).digest('hex');

export function hashPassword(password) {
    const salt = randomBytes(16);
    const hash = scryptSync(String(password), salt, 32, { N: 16384, r: 8, p: 1 });
    return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function checkPassword(password, stored) {
    const [kind, salt, hash] = String(stored).split('$');
    if (kind !== 'scrypt' || !salt || !hash) return false;
    const want = Buffer.from(hash, 'base64');
    const got = scryptSync(String(password), Buffer.from(salt, 'base64'), want.length, { N: 16384, r: 8, p: 1 });
    return timingSafeEqual(want, got);
}

function checkNew(name, password) {
    if (!NAME.test(String(name ?? ''))) throw new Error('A user name is 2–32 letters, digits, dots, dashes or underscores');
    if (String(password ?? '').length < 10) throw new Error('A password needs at least 10 characters');
}

export function createUser(db, { name, password, admin = false }) {
    checkNew(name, password);
    if (db.prepare('SELECT 1 FROM users WHERE name = ?').get(name)) throw new Error('That user name is taken');
    const r = db.prepare('INSERT INTO users (name, hash, admin, created) VALUES (?, ?, ?, ?)').run(name, hashPassword(password), admin ? 1 : 0, Date.now());
    return Number(r.lastInsertRowid);
}

export function setPassword(db, userId, password) {
    checkNew('ok', password);
    db.prepare('UPDATE users SET hash = ? WHERE id = ?').run(hashPassword(password), userId);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}

export const listUsers = db => db.prepare('SELECT id, name, admin, created FROM users ORDER BY name').all().map(u => ({ ...u, admin: !!u.admin }));
export const userCount = db => db.prepare('SELECT COUNT(*) AS n FROM users').get().n;

/** A new session for a correct name and password, else null. */
export function signIn(db, name, password) {
    const u = db.prepare('SELECT id, hash FROM users WHERE name = ?').get(String(name ?? ''));
    // Hash anyway when the user is unknown, so timing does not tell which names exist.
    const ok = checkPassword(password ?? '', u?.hash ?? 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');
    if (!u || !ok) return null;
    const token = randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
    db.prepare('INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)').run(sha(token), u.id, Date.now() + SESSION_DAYS * 86400000);
    return { token, maxAge: SESSION_DAYS * 86400 };
}

export function userFor(db, token) {
    if (!token) return null;
    const u = db.prepare('SELECT u.id, u.name, u.admin FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires > ?').get(sha(token), Date.now());
    return u ? { id: u.id, name: u.name, admin: !!u.admin } : null;
}

export function signOut(db, token) {
    if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(sha(token));
}

/** Failed sign-ins per name and address: five in fifteen minutes locks that pair out for the rest of the window. */
export function makeThrottle({ max = 5, windowMs = 15 * 60000 } = {}) {
    const fails = new Map();
    const key = (name, ip) => `${String(name).toLowerCase()}|${ip}`;
    const live = k => (fails.get(k) ?? []).filter(t => Date.now() - t < windowMs);
    return {
        blocked: (name, ip) => live(key(name, ip)).length >= max,
        fail: (name, ip) => { const k = key(name, ip); fails.set(k, [...live(k), Date.now()]); },
        clear: (name, ip) => fails.delete(key(name, ip)),
    };
}
