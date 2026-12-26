// Reads and writes a world's shared history: one JSON file per world in SillyTavern's user
// files folder (data/<user>/user/files/), so every browser and every chat set in that world
// sees the same history. Uses SillyTavern's own file endpoints; no server plugin.
//
// File: { format, world, updatedAt, entries: [{ id, at, op, text, entity, chat, campaign, key, recordedAt }] }
// Each chat owns its entries (by chat id) and rewrites only those.

import * as store from './store.js';
import { hash } from './state/history.js';
import { serviceListings } from './state/services.js';
import { host } from './host.js';

const FORMAT = 'continuum-next/world-history@1';
const FRESH_MS = 30_000;
const fileName = id => `continuum-world-${id}.json`;

let loaded = { id: null, at: 0, text: '' };
let status = { id: null, lastLoad: 0, lastPublish: 0, error: '', count: 0, mine: 0 };
let publishTimer = null;
let publishing = null, again = false;

/** v0.99.92 (audit SEC-201): forget the loaded world (another account is opening stories). */
export function forgetWorld() {
    loaded = { id: null, at: 0, text: '' };
    status = { id: null, lastLoad: 0, lastPublish: 0, error: '', count: 0, mine: 0 };
    store.setWorldHistory(null, []);
}

export function worldStatus() {
    return { ...status };
}

function worldOf() {
    if (!store.isActive()) return null;
    return store.meta()?.base?.campaign?.world ?? null;
}

async function readFile(id) {
    const text = await host().readFile(fileName(id));
    if (text == null) return { text: '', data: { format: FORMAT, world: id, entries: [] } };
    const data = JSON.parse(text);
    if (data?.format !== FORMAT || !Array.isArray(data.entries)) throw new Error(`The ${id} history file is not readable`);
    return { text, data };
}

async function writeFile(id, data) {
    const json = JSON.stringify(data);
    await host().writeFile(fileName(id), json);
    return json;
}

/** Load the history of this chat's world (skipped when fresh, unless forced). */
export async function loadWorld({ force = false } = {}) {
    const w = worldOf();
    if (!w) return null;
    if (!force && loaded.id === w.id && Date.now() - loaded.at < FRESH_MS) return status;
    try {
        const { text, data } = await readFile(w.id);
        status = { ...status, id: w.id, lastLoad: Date.now(), error: '', count: data.entries.length };
        if (loaded.id !== w.id || text !== loaded.text) {
            loaded = { id: w.id, at: Date.now(), text };
            store.setWorldHistory(w.id, data.entries);
            host().changed();
        } else loaded.at = Date.now();
    } catch (e) {
        status = { ...status, id: w.id, error: String(e.message || e) };
        console.warn('[Continuum Next] world history', e);
    }
    return status;
}

/** This chat's own entries, from its replay: what it changed in the shared world, and when. */
function ownEntries(w) {
    const chat = store.chatId();
    const { state, rows } = store.current();
    const campaign = state.campaign?.title ?? '';
    const own = rows.flatMap(r => (r.world ?? []).filter(x => x.to !== chat).map(x => ({
        id: x.id, at: x.at, op: x.op, text: x.text, entity: x.entity ?? null,
        chat, campaign, key: r.key, ...(x.to ? { to: x.to } : {}),
    })));
    // This story's own sites and businesses, listed for the other stories from the start.
    const since = store.meta()?.base?.clock?.now ?? state.clock.now;
    for (const { since: from, ...op } of serviceListings(state)) {
        own.push({ id: 'L' + hash(`${chat}|${JSON.stringify(op)}`), at: from ?? since, op, text: `${op.name} (${op.kind}) is open for business`, entity: `service:${op.name.toLowerCase()}`, chat, campaign, key: 'listing' });
    }
    return own;
}

/** Write this chat's entries into the world's file (only when they changed). */
export async function publishWorld() {
    if (!worldOf() || !store.chatId()) return null;
    // v0.99.92 (audit WORLD-001): asked again while a write runs, it runs once more after it (with what changed
    // meanwhile); before, the second ask got the first one's result and its changes waited.
    if (publishing) { again = true; return publishing; }
    publishing = (async () => {
        let out = status;
        do { again = false; out = await publishOnce(); } while (again);
        publishing = null;
        return out;
    })();
    return publishing;
}

async function publishOnce() {
    const w = worldOf();
    const chat = store.chatId();
    if (!w || !chat) return status;
    {
        try {
            // v0.71.0: a chat that is not shared writes nothing, and its earlier entries are taken out.
            const mine = store.sharesWorld() ? ownEntries(w) : [];
            const { data } = await readFile(w.id);
            const theirs = data.entries.filter(e => e.chat !== chat);
            const before = data.entries.filter(e => e.chat === chat);
            const same = before.length === mine.length && before.every(e => mine.some(x => x.id === e.id && x.at === e.at));
            if (same) {
                status = { ...status, id: w.id, mine: mine.length, count: data.entries.length, error: '' };
                return status;
            }
            const keep = new Map(before.map(e => [e.id, e.recordedAt]));
            const entries = [...theirs, ...mine.map(e => ({ ...e, recordedAt: keep.get(e.id) ?? Date.now() }))];
            const text = await writeFile(w.id, { format: FORMAT, world: w.id, updatedAt: new Date().toISOString(), entries });
            loaded = { id: w.id, at: Date.now(), text };
            store.setWorldHistory(w.id, entries);
            status = { ...status, id: w.id, lastPublish: Date.now(), mine: mine.length, count: entries.length, error: '' };
        } catch (e) {
            status = { ...status, id: w.id, error: String(e.message || e) };
            console.warn('[Continuum Next] world history', e);
        }
        return status;
    }
}

/** Publish a little later (after a burst of edits, swipes or deletes settles). */
export function schedulePublish(ms = 4000) {
    if (!worldOf()) return;
    clearTimeout(publishTimer);
    publishTimer = setTimeout(() => { publishWorld().catch(() => {}); }, ms);
}
