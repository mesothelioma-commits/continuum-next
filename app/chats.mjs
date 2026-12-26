// Chats in the app's database: import from SillyTavern's chat files, list, read, export, and the
// state with its replay points.
import { inTransaction } from './db.mjs';
import { deriveChat, engineMeta, trimCache } from './engine.mjs';

/** A SillyTavern chat file (.jsonl): its header line and its messages. */
export function parseStChat(text) {
    const lines = String(text ?? '').split(/\r?\n/).filter(l => l.trim());
    if (!lines.length) throw new Error('The file is empty');
    let rows;
    try { rows = lines.map(l => JSON.parse(l)); } catch { throw new Error('This is not a SillyTavern chat file: a line is not JSON'); }
    const [header, ...messages] = rows;
    if (!header || typeof header !== 'object' || !('chat_metadata' in header || 'user_name' in header)) throw new Error('This is not a SillyTavern chat file: the first line is not a chat header');
    if (messages.some(m => !m || typeof m !== 'object' || typeof m.mes !== 'string')) throw new Error('This is not a SillyTavern chat file: a message has no text');
    return { header, messages };
}

/** Back to SillyTavern's format, what SillyTavern itself would write (no trailing newline): byte for byte for a file it saved; other spacing or line endings come back in its layout (audit DATA-103). */
export function toStChat(header, messages) {
    return [header, ...messages].map(r => JSON.stringify(r)).join('\n');
}

export function importChat(db, userId, text, { title = null, source = null } = {}) {
    const { header, messages } = parseStChat(text);
    const now = Date.now();
    // Newer SillyTavern writes "unused" for both names in the header: the character is the chat's
    // folder, or whoever speaks most; the player is whoever writes the player's messages.
    const most = list => Object.entries(list.reduce((n, x) => ((n[x] = (n[x] ?? 0) + 1), n), {})).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const real = v => (v && v !== 'unused' ? v : null);
    const folder = String(source ?? '').startsWith('sillytavern:') ? String(source).split('/').at(-2) : null;
    const character = real(header.character_name) ?? folder ?? most(messages.filter(m => !m.is_user && !m.is_system).map(m => m.name));
    const player = real(header.user_name) ?? most(messages.filter(m => m.is_user).map(m => m.name));
    return inTransaction(db, () => {
        // The engine knows a chat by SillyTavern's chat name (its file name): entries it wrote into a
        // shared world's history carry it, so a copy keeps it to recognize them as its own.
        const engineId = String(source ?? '').startsWith('sillytavern:') ? String(source).split('/').at(-1).replace(/\.jsonl$/, '') : title || null;
        const r = db.prepare('INSERT INTO chats (user_id, title, character, persona, header, source, created, updated, engine_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .run(userId, String(title || character || 'Imported chat').slice(0, 200), character ?? null, player ?? null, JSON.stringify(header), source, now, now, engineId);
        const id = Number(r.lastInsertRowid);
        const put = db.prepare('INSERT INTO messages (chat_id, idx, data) VALUES (?, ?, ?)');
        messages.forEach((m, i) => put.run(id, i, JSON.stringify(m)));
        return id;
    });
}

export function listChats(db, userId) {
    return db.prepare(`SELECT c.id, c.title, c.character, c.persona, c.source, c.created, c.updated,
        (SELECT COUNT(*) FROM messages m WHERE m.chat_id = c.id) AS count FROM chats c WHERE c.user_id = ? ORDER BY c.updated DESC`).all(userId);
}

/** A chat the user owns, with its header parsed; null when there is none (or it is someone else's). */
export function getChat(db, userId, id) {
    const c = db.prepare('SELECT * FROM chats WHERE id = ? AND user_id = ?').get(Number(id), userId);
    return c ? { ...c, header: JSON.parse(c.header) } : null;
}

export function messagesOf(db, chatId, { from = 0, limit = 1e9 } = {}) {
    return db.prepare('SELECT data FROM messages WHERE chat_id = ? AND idx >= ? ORDER BY idx LIMIT ?').all(chatId, from, limit).map(r => JSON.parse(r.data));
}

export function deleteChat(db, userId, id) {
    return db.prepare('DELETE FROM chats WHERE id = ? AND user_id = ?').run(Number(id), userId).changes > 0;
}

/** The chat's state now, replaying from its newest saved point that still matches. */
export function chatState(db, chat) {
    if (!engineMeta(chat.header)) return null;
    const messages = messagesOf(db, chat.id);
    const row = db.prepare('SELECT cache FROM replay WHERE chat_id = ?').get(chat.id);
    let cache = {};
    if (row) { try { cache = JSON.parse(row.cache); } catch { cache = {}; } }
    const t0 = Date.now();
    const result = deriveChat(chat.header, messages, cache);
    const ms = Date.now() - t0;
    db.prepare('INSERT INTO replay (chat_id, cache) VALUES (?, ?) ON CONFLICT(chat_id) DO UPDATE SET cache = excluded.cache').run(chat.id, JSON.stringify(trimCache(cache)));
    return { state: result.state, rows: result.rows, ms, messages };
}
