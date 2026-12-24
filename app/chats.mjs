// Chats in the app's database: import from SillyTavern's chat files, list, read, export, and the
// state with its replay points.
import { inTransaction } from './db.mjs';
import { deriveChat, engineMeta, overview, trimCache } from './engine.mjs';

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

/** Back to SillyTavern's format, byte for byte what it would write (no trailing newline). */
export function toStChat(header, messages) {
    return [header, ...messages].map(r => JSON.stringify(r)).join('\n');
}

export function importChat(db, userId, text, { title = null, source = null } = {}) {
    const { header, messages } = parseStChat(text);
    const now = Date.now();
    return inTransaction(db, () => {
        const r = db.prepare('INSERT INTO chats (user_id, title, character, persona, header, source, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
            .run(userId, String(title || header.character_name || 'Imported chat').slice(0, 200), header.character_name ?? null, header.user_name ?? null, JSON.stringify(header), source, now, now);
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

/** What a chat screen needs: the newest messages and the overview of the state. */
export function chatView(db, chat, { last = 60 } = {}) {
    const st = chatState(db, chat);
    const count = db.prepare('SELECT COUNT(*) AS n FROM messages WHERE chat_id = ?').get(chat.id).n;
    const from = Math.max(0, count - last);
    const messages = st ? st.messages.slice(from) : messagesOf(db, chat.id, { from });
    return {
        id: chat.id, title: chat.title, character: chat.character, persona: chat.persona, count, from,
        messages: messages.map((m, i) => ({ i: from + i, name: m.name, user: !!m.is_user, system: !!m.is_system, text: m.mes })),
        engine: !!st, overview: st ? overview(st.state, st.messages) : null, ms: st?.ms ?? null,
    };
}
