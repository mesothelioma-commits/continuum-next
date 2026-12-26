// Campaign library in the browser's IndexedDB (separate from the old Continuum's storage).
// Chats copy what they need from a campaign when tracking starts, so the library
// is only needed to start new chats.
//
// Shared library (v0.33): the library is also kept on the SillyTavern server, in the user's
// files folder (continuum-library.json plus one file per campaign or world), so every browser
// and every web address sees the same campaigns. On load the two are merged both ways; the
// newer version always wins and nothing is ever replaced by an older one.

import { WORLD_FORMAT, composeCampaign, compareVersions } from './campaign.js';
import { isNarration } from './packs.js';
import { host } from './host.js';

const INDEX = 'continuum-library.json';
const INDEX_FORMAT = 'continuum-next/library@1';
const baseFile = key => `continuum-lib-${key.replace(/[^a-z0-9-]/gi, '-').replace(/^world-?/, 'world-')}.json`;
// v0.99.92 (audit DATA-102): two keys can make the same name ("world:sight" and "worldsight"); the second one
// gets a short hash of its key, so it never writes over the first. Names already in use stay as they are.
const keyHash = k => { let h = 2166136261; for (let i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
const fileOf = (key, items = []) => {
    const mine = items.find(x => x.key === key)?.file;
    if (mine) return mine;
    const f = baseFile(key);
    return items.some(x => x.key !== key && x.file === f) ? f.replace(/\.json$/, `-${keyHash(key)}.json`) : f;
};
let shared = { ok: null, error: '', at: 0, pulled: [], pushed: [] };

async function readJson(name) {
    const text = await host().readFile(name);
    return text == null ? null : JSON.parse(text);
}
async function writeJson(name, data) {
    await host().writeFile(name, JSON.stringify(data));
}
// Worlds and narration packs (v0.67) share the store under "world:<id>" and "pack:<id>" keys.
const keyOf = c => (c.format === WORLD_FORMAT ? `world:${c.id}` : isNarration(c) ? `pack:${c.id}` : c.id);
const kindOf = c => (c.format === WORLD_FORMAT ? 'world' : isNarration(c) ? 'pack' : 'campaign');
async function readIndex() {
    const idx = await readJson(INDEX);
    return idx?.format === INDEX_FORMAT && Array.isArray(idx.items) ? idx : { format: INDEX_FORMAT, items: [], removed: [] };
}
/** Put one campaign or world on the server and list it in the index. */
async function pushOne(c) {
    const key = keyOf(c);
    const idx = await readIndex();
    const file = fileOf(key, idx.items);
    await writeJson(file, c);
    idx.items = idx.items.filter(x => x.key !== key);
    idx.items.push({ key, id: c.id, title: c.title, version: c.version, kind: kindOf(c), file, at: new Date().toISOString() });
    idx.removed = (idx.removed ?? []).filter(k => k !== key);
    await writeJson(INDEX, idx);
}

const DB = 'continuumNext';
const STORE = 'campaigns';
let mem = new Map();

function open() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function tx(mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const out = fn(t.objectStore(STORE));
        t.oncomplete = () => { db.close(); resolve(out?.result ?? out); };
        t.onerror = () => { db.close(); reject(t.error); };
    });
}

export const library = {
    async load() {
        try {
            const all = await tx('readonly', s => s.getAll());
            mem = new Map((all || []).map(c => [keyOf(c), c]));
        } catch (e) {
            console.warn('[Continuum Next] campaign library unavailable', e);
        }
    },
    /**
     * Merge with the shared library on the server: take what is newer there, send what is
     * newer here. Never replaces anything with an older version. Returns what changed.
     */
    async sync() {
        const pulled = [], pushed = [];
        try {
            const idx = await readIndex();
            const removed = new Set(idx.removed ?? []);
            // Removed in another browser: removed here too.
            for (const key of removed) if (mem.has(key) && !idx.items.some(x => x.key === key)) { await tx('readwrite', s => s.delete(key)); mem.delete(key); }
            for (const it of idx.items) {
                const mine = mem.get(it.key);
                if (mine && compareVersions(it.version, mine.version) <= 0) continue;
                const c = await readJson(it.file);
                if (!c || keyOf(c) !== it.key) continue;
                await tx('readwrite', s => s.put(c, it.key));
                mem.set(it.key, c);
                pulled.push(`${c.title} ${c.version}`);
            }
            for (const [key, c] of mem) {
                if (removed.has(key)) continue;
                const there = idx.items.find(x => x.key === key);
                if (there && compareVersions(c.version, there.version) <= 0) continue;
                await pushOne(c);
                pushed.push(`${c.title} ${c.version}`);
            }
            shared = { ok: true, error: '', at: Date.now(), pulled, pushed };
        } catch (e) {
            console.warn('[Continuum Next] shared library unavailable', e);
            shared = { ok: false, error: String(e?.message || e), at: Date.now(), pulled, pushed };
        }
        return shared;
    },
    sharedStatus() {
        return { ...shared };
    },
    // Worlds share the store under "world:<id>" keys.
    list() {
        return [...mem.entries()].filter(([k]) => !k.startsWith('world:') && !k.startsWith('pack:')).map(([, c]) => ({ id: c.id, title: c.title, version: c.version, world: c.world ? (c.world.id ?? c.world) : null })).sort((a, b) => a.title.localeCompare(b.title));
    },
    worlds() {
        return [...mem.entries()].filter(([k]) => k.startsWith('world:')).map(([, w]) => ({ id: w.id, title: w.title, version: w.version })).sort((a, b) => a.title.localeCompare(b.title));
    },
    /** Narration packs any chat can add (v0.67). */
    packs() {
        return [...mem.entries()].filter(([k]) => k.startsWith('pack:')).map(([, p]) => ({ id: p.id, title: p.title, version: p.version, adult: !!p.adult, describe: p.describe ?? '' })).sort((a, b) => a.title.localeCompare(b.title));
    },
    pack(id) {
        return mem.get(`pack:${id}`) ?? null;
    },
    get(id) {
        return mem.get(id) ?? null;
    },
    world(id) {
        return mem.get(`world:${id}`) ?? null;
    },
    /** The campaign as played: combined with its world. Throws when the world is missing or too old. */
    playable(id) {
        const c = mem.get(id);
        if (!c) return null;
        const w = c.world ? (c.world.id ?? c.world) : null;
        return composeCampaign(c, w ? mem.get(`world:${w}`) : null);
    },
    async put(c) {
        const key = keyOf(c);
        await tx('readwrite', s => s.put(c, key));
        mem.set(key, c);
        // Shared with every browser; a failure here leaves this browser's copy in place.
        try {
            const idx = await readIndex();
            const there = idx.items.find(x => x.key === key);
            if (!there || compareVersions(c.version, there.version) >= 0) await pushOne(c);
            shared = { ...shared, ok: true, error: '', pushed: [`${c.title} ${c.version}`] };
        } catch (e) {
            shared = { ...shared, ok: false, error: String(e?.message || e) };
        }
    },
    async remove(id) {
        await tx('readwrite', s => s.delete(id));
        mem.delete(id);
        // Removed everywhere: other browsers drop it from the shared list too.
        try {
            const idx = await readIndex();
            idx.items = idx.items.filter(x => x.key !== id);
            idx.removed = [...new Set([...(idx.removed ?? []), id])];
            await writeJson(INDEX, idx);
        } catch (e) {
            shared = { ...shared, ok: false, error: String(e?.message || e) };
        }
    },
};
