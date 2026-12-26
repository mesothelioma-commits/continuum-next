// What a story is played with: model connections (shared by everyone; keys never leave the
// server), each user's engine settings, characters, personas and shared files (world history,
// news), and taking all of it over from a SillyTavern user folder.
import { readFile, readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { inTransaction } from './db.mjs';
import { readCard, readStSetup } from './stimport.mjs';

// ---------- connections ----------
/** A connection with its key, for calls on the server only. */
export function connection(db, id) {
    const r = db.prepare('SELECT * FROM connections WHERE id = ?').get(String(id));
    return r ? { ...JSON.parse(r.data), id: r.id, name: r.name, key: r.secret } : null;
}
/** Connections for screens: no keys, only whether one is set. */
export function listConnections(db) {
    return db.prepare('SELECT * FROM connections ORDER BY id = \'main\' DESC, name').all().map(r => {
        const d = JSON.parse(r.data);
        return { id: r.id, name: r.name, url: d.url, model: d.model, preset: d.preset?.name ?? '', hasKey: !!r.secret };
    });
}
const originOf = u => { try { return new URL(String(u)).origin; } catch { return String(u ?? ''); } };
/**
 * v0.99.92 (audit SEC-102): a key left blank keeps the saved one only while the address stays on the same
 * service; pointed somewhere else, the old key is not sent there (it is dropped until a key is entered).
 * clearKey: true drops it.
 */
export function saveConnection(db, c) {
    const { id, name, key, clearKey, ...data } = c;
    const was = db.prepare('SELECT data FROM connections WHERE id = ?').get(String(id));
    const moved = was && originOf(JSON.parse(was.data).url) !== originOf(data.url);
    const drop = clearKey || (moved && !key) ? 1 : 0;
    db.prepare(`INSERT INTO connections (id, name, data, secret) VALUES (?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET name = excluded.name, data = excluded.data, secret = CASE WHEN ? = 1 THEN '' WHEN excluded.secret = '' THEN connections.secret ELSE excluded.secret END`)
        .run(String(id), String(name ?? id), JSON.stringify(data), String(key ?? ''), drop);
}

// ---------- the engine's settings, per user ----------
export function userSettings(db, userId) {
    const r = db.prepare('SELECT data FROM user_settings WHERE user_id = ?').get(userId);
    return r ? JSON.parse(r.data) : {};
}
export function saveUserSettings(db, userId, data) {
    db.prepare('INSERT INTO user_settings (user_id, data) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data').run(userId, JSON.stringify(data ?? {}));
}

// ---------- characters and personas ----------
export function listCharacters(db, userId) {
    const first = t => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, 140);
    return db.prepare('SELECT id, name, card, avatar IS NOT NULL AS hasAvatar FROM characters WHERE user_id = ? ORDER BY name').all(userId).map(r => {
        const c = JSON.parse(r.card);
        return { id: r.id, name: r.name, hasAvatar: !!r.hasAvatar, about: first(c.description), greetings: [c.first_mes, ...(c.alternate_greetings ?? [])].filter(g => String(g ?? '').trim()).map(first) };
    });
}
export function characterByName(db, userId, name) {
    const r = db.prepare('SELECT id, name, card FROM characters WHERE user_id = ? AND name = ?').get(userId, String(name ?? ''));
    return r ? { id: r.id, ...JSON.parse(r.card) } : null;
}
export function saveCharacter(db, userId, card, avatar = null) {
    db.prepare(`INSERT INTO characters (user_id, name, card, avatar) VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id, name) DO UPDATE SET card = excluded.card, avatar = COALESCE(excluded.avatar, characters.avatar)`).run(userId, card.name, JSON.stringify(card), avatar);
}
export function listPersonas(db, userId) {
    return db.prepare('SELECT id, name, data, avatar IS NOT NULL AS hasAvatar FROM personas WHERE user_id = ? ORDER BY name, id').all(userId)
        .map(r => { const d = JSON.parse(r.data); return { id: r.id, name: r.name, description: d.description ?? '', characters: d.characters ?? [], hasAvatar: !!r.hasAvatar }; });
}
export function persona(db, userId, id) {
    const r = db.prepare('SELECT id, name, data FROM personas WHERE user_id = ? AND id = ?').get(userId, Number(id));
    return r ? { id: r.id, name: r.name, ...JSON.parse(r.data) } : null;
}
/**
 * The persona a chat plays as: the one picked for it, else the one tied to its character with a
 * description, else any with the chat's player name and a description.
 */
export function personaFor(db, userId, chat) {
    if (chat.persona_id) { const p = persona(db, userId, chat.persona_id); if (p) return p; }
    const every = db.prepare('SELECT id, name, data FROM personas WHERE user_id = ?').all(userId).map(r => ({ id: r.id, name: r.name, ...JSON.parse(r.data) }));
    const tied = p => (p.characters ?? []).some(c => c.replace(/\.png$/, '') === chat.character);
    const named = chat.persona ? every.filter(p => p.name === chat.persona) : every.filter(tied);
    return named.find(p => p.description && tied(p)) ?? named.find(p => p.description) ?? named[0]
        ?? (chat.persona ? { name: chat.persona, description: '', position: 0, depth: 2, role: 0 } : null);
}
/**
 * Make or change a persona: its name and description (how the story model reads who you play).
 * Other fields SillyTavern keeps (where the description sits, which characters it is tied to) stay.
 */
export function savePersona(db, userId, { id = null, name, description } = {}) {
    const nm = String(name ?? '').trim();
    if (!nm || nm.length > 80) throw new Error('A persona needs a name (up to 80 characters)');
    const desc = String(description ?? '').slice(0, 20000);
    if (id == null) {
        const r = db.prepare('INSERT INTO personas (user_id, name, data) VALUES (?, ?, ?)').run(userId, nm, JSON.stringify({ description: desc, position: 0, depth: 2, role: 0, characters: [] }));
        return persona(db, userId, Number(r.lastInsertRowid));
    }
    const cur = persona(db, userId, id);
    if (!cur) throw Object.assign(new Error('No such persona'), { code: 404 });
    const { id: _i, name: _n, ...data } = cur;
    db.prepare('UPDATE personas SET name = ?, data = ? WHERE id = ? AND user_id = ?').run(nm, JSON.stringify({ ...data, description: desc }), cur.id, userId);
    // Chats that play as it follow the new name.
    db.prepare('UPDATE chats SET persona = ? WHERE persona_id = ? AND user_id = ?').run(nm, cur.id, userId);
    return persona(db, userId, cur.id);
}
export function avatarOf(db, userId, kind, id) {
    const table = kind === 'persona' ? 'personas' : 'characters';
    return db.prepare(`SELECT avatar FROM ${table} WHERE user_id = ? AND id = ?`).get(userId, Number(id))?.avatar ?? null;
}

// ---------- shared files (world history, news, library) ----------
export function readUserFile(db, userId, name) {
    return db.prepare('SELECT text FROM files WHERE user_id = ? AND name = ?').get(userId, String(name))?.text ?? null;
}
export function writeUserFile(db, userId, name, text) {
    db.prepare('INSERT INTO files (user_id, name, text) VALUES (?, ?, ?) ON CONFLICT(user_id, name) DO UPDATE SET text = excluded.text').run(userId, String(name), String(text));
}

// ---------- from SillyTavern ----------
const readJson = async p => JSON.parse(await readFile(p, 'utf8'));

/**
 * Take over a SillyTavern user's setup: connections (shared), and for this app user the engine's
 * settings, characters, personas and the world and news files. Running it again updates them;
 * chats are imported one by one, separately.
 */
/** Where Image Generation's settings and workflows are kept among a user's files. */
export const IMAGE_SETTINGS = 'image-settings.json';
export const WORKFLOW_PREFIX = 'comfy-workflow/';
const IMAGE_KEYS = ['source', 'comfy_url', 'comfy_workflow', 'model', 'vae', 'sampler', 'scheduler', 'steps', 'scale', 'width', 'height', 'prompt_prefix', 'negative_prompt', 'seed', 'clip_skip', 'denoising_strength'];

export async function importStSetup(db, userId, dir, { connections = true } = {}) {
    const settings = await readJson(join(dir, 'settings.json'));
    const secrets = await readJson(join(dir, 'secrets.json')).catch(() => ({}));
    const presetFiles = {};
    for (const f of await readdir(join(dir, 'OpenAI Settings')).catch(() => [])) {
        if (extname(f) === '.json') presetFiles[f.replace(/\.json$/, '')] = await readJson(join(dir, 'OpenAI Settings', f)).catch(() => null);
    }
    const st = readStSetup(settings, secrets, presetFiles);
    const cards = [];
    for (const f of await readdir(join(dir, 'characters')).catch(() => [])) {
        if (extname(f) !== '.png') continue;
        const buf = await readFile(join(dir, 'characters', f));
        const card = readCard(buf);
        if (card) cards.push({ card, buf });
    }
    const avatars = {};
    for (const p of st.personas) avatars[p.avatar] = await readFile(join(dir, 'User Avatars', p.avatar)).catch(() => null);
    const files = {};
    for (const f of await readdir(join(dir, 'user', 'files')).catch(() => [])) {
        if (/^continuum-(world|news|lib)-.*\.json$|^continuum-library\.json$/.test(f)) files[f] = await readFile(join(dir, 'user', 'files', f), 'utf8');
    }
    // Image Generation: SillyTavern's settings for it, and its ComfyUI workflows.
    const sd = settings?.extension_settings?.sd;
    if (sd) files[IMAGE_SETTINGS] = JSON.stringify(Object.fromEntries(IMAGE_KEYS.filter(k => sd[k] !== undefined).map(k => [k, sd[k]])));
    for (const f of await readdir(join(dir, 'user', 'workflows')).catch(() => [])) {
        if (extname(f) === '.json') files[`${WORKFLOW_PREFIX}${f}`] = await readFile(join(dir, 'user', 'workflows', f), 'utf8');
    }
    inTransaction(db, () => {
        if (connections) {
            saveConnection(db, st.story);
            for (const p of st.profiles) saveConnection(db, p);
        }
        const engine = { ...userSettings(db, userId), ...st.engine, prefer: st.prefer };
        delete engine.usageTotals;
        saveUserSettings(db, userId, engine);
        for (const { card, buf } of cards) saveCharacter(db, userId, card, buf);
        const known = db.prepare('SELECT id, data FROM personas WHERE user_id = ?').all(userId).map(r => ({ id: r.id, d: JSON.parse(r.data) }));
        for (const p of st.personas) {
            const data = JSON.stringify({ description: p.description, position: p.position, depth: p.depth, role: p.role, characters: p.characters, stAvatar: p.avatar });
            const had = known.find(k => k.d.stAvatar === p.avatar);
            if (had) db.prepare('UPDATE personas SET name = ?, data = ?, avatar = COALESCE(?, avatar) WHERE id = ?').run(p.name, data, avatars[p.avatar], had.id);
            else db.prepare('INSERT INTO personas (user_id, name, data, avatar) VALUES (?, ?, ?, ?)').run(userId, p.name, data, avatars[p.avatar]);
        }
        for (const [name, text] of Object.entries(files)) writeUserFile(db, userId, name, text);
    });
    return { connections: connections ? 1 + st.profiles.length : 0, characters: cards.length, personas: st.personas.length, files: Object.keys(files).filter(f => f.startsWith('continuum-')).length, workflows: Object.keys(files).filter(f => f.startsWith(WORKFLOW_PREFIX)).length, images: !!sd, keySet: !!st.story.key };
}
