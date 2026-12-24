// Campaigns on the server: the shared library files (as the extension keeps them in SillyTavern's
// user files), and starting a new chat with a character, a persona and, if chosen, a campaign.
import { buildBase, composeCampaign, withPacks } from '../src/campaign.js';
import { castCampaign } from '../src/cast.js';
import { seedPacks } from '../src/packs.js';
import { META_KEY } from '../src/store.js';
import { inTransaction } from './db.mjs';
import { readUserFile } from './setup.mjs';
import { macros } from './prompt.mjs';

const INDEX = 'continuum-library.json';
const read = (db, userId, name) => { const t = readUserFile(db, userId, name); try { return t == null ? null : JSON.parse(t); } catch { return null; } };

/** The library's campaigns (not worlds or packs). */
export function listCampaigns(db, userId) {
    const idx = read(db, userId, INDEX);
    return (idx?.items ?? []).filter(x => x.kind === 'campaign').map(x => ({ id: x.id, title: x.title, version: x.version })).sort((a, b) => a.title.localeCompare(b.title));
}

/** A campaign as played: with its world composed in. Null when it is not in the library. */
export function playable(db, userId, id) {
    const idx = read(db, userId, INDEX);
    const it = (idx?.items ?? []).find(x => x.kind === 'campaign' && x.id === id);
    if (!it) return null;
    const c = read(db, userId, it.file);
    if (!c) return null;
    const wid = c.world ? (c.world.id ?? c.world) : null;
    const w = wid ? (idx.items.find(x => x.kind === 'world' && x.id === wid) ?? null) : null;
    return composeCampaign(c, w ? read(db, userId, w.file) : null);
}

/** The engine's record for a new chat, as the extension's "turn on" writes it (store.enable). */
export function engineRecord(found) {
    const c = found.cast ? castCampaign(found, undefined) : found;
    const base = buildBase(c);
    if (base?.clock?.now && !base.localFansFrom) base.localFansFrom = base.clock.now;
    const w = withPacks(c);
    return {
        v: 1, enabled: true, createdAt: Date.now(), base,
        campaign: { id: c.id, title: c.title, version: c.version, actions: c.actions || [], extractionNotes: w.extractionNotes || '', promptNotes: w.promptNotes || '', style: c.style || null, dashboard: c.dashboard || null },
        packs: seedPacks(c), turns: {}, review: [], lastExtraction: null,
    };
}

/**
 * Start a chat: the character's greeting (or one of its other greetings) as the first message,
 * the engine on with the campaign when one is picked. Returns the new chat's id.
 */
export function newChat(db, userId, { card, persona, campaignId = null, greeting = 0, title = null }) {
    if (!card) throw new Error('Pick a character');
    const header = { chat_metadata: {}, user_name: 'unused', character_name: 'unused' };
    if (campaignId) {
        const found = playable(db, userId, campaignId);
        if (!found) throw new Error('That campaign is not in the library');
        header.chat_metadata[META_KEY] = engineRecord(found);
    }
    const greetings = [card.first_mes, ...(card.alternate_greetings ?? [])].filter(g => String(g ?? '').trim());
    const text = greetings.length ? macros(greetings[Math.min(Math.max(0, Number(greeting) || 0), greetings.length - 1)], { char: card.name, user: persona?.name ?? 'User' }) : null;
    const now = new Date();
    const messages = text ? [{ name: card.name, is_user: false, is_system: false, send_date: now.toISOString(), mes: text, extra: {}, swipes: greetings.map(g => macros(g, { char: card.name, user: persona?.name ?? 'User' })), swipe_id: Math.min(Math.max(0, Number(greeting) || 0), greetings.length - 1), swipe_info: [] }] : [];
    const stamp = `${now.toISOString().slice(0, 10)}@${now.toTimeString().slice(0, 8).replace(/:/g, 'h').replace(/h(\d\d)$/, 'm$1s')}`;
    return inTransaction(db, () => {
        const r = db.prepare('INSERT INTO chats (user_id, title, character, persona, header, source, created, updated, persona_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .run(userId, String(title || `${card.name} - ${stamp}`).slice(0, 200), card.name, persona?.name ?? null, JSON.stringify(header), 'app', now.getTime(), now.getTime(), persona?.id ?? null);
        const id = Number(r.lastInsertRowid);
        db.prepare('UPDATE chats SET engine_id = ? WHERE id = ?').run(`app-${id}`, id);
        const put = db.prepare('INSERT INTO messages (chat_id, idx, data) VALUES (?, ?, ?)');
        messages.forEach((m, i) => put.run(id, i, JSON.stringify(m)));
        return id;
    });
}
