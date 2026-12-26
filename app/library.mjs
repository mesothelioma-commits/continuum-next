// Continuum's campaign library: campaigns, worlds and packs kept among the user's files in the same shape
// as the SillyTavern extension's shared library (continuum-library.json plus one file each), so either side
// can read it. New copies come from a file the player adds or from SillyTavern's library; the newer version
// always wins and nothing is ever replaced by an older one.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { WORLD_FORMAT, checkCampaign, checkWorld, compareVersions, unpackFile } from '../src/campaign.js';
import { checkPack, isNarration } from '../src/packs.js';
import { castCampaign } from '../src/cast.js';
import { inTransaction } from './db.mjs';
import { readUserFile, writeUserFile } from './setup.mjs';

const INDEX = 'continuum-library.json';
const INDEX_FORMAT = 'continuum-next/library@1';
// The same keys and file names as src/library.js, so SillyTavern and Continuum agree on them.
const keyOf = c => (c.format === WORLD_FORMAT ? `world:${c.id}` : isNarration(c) ? `pack:${c.id}` : c.id);
const kindOf = c => (c.format === WORLD_FORMAT ? 'world' : isNarration(c) ? 'pack' : 'campaign');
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

function readIndex(db, userId) {
    try {
        const idx = JSON.parse(readUserFile(db, userId, INDEX) ?? 'null');
        if (idx?.format === INDEX_FORMAT && Array.isArray(idx.items)) return idx;
    } catch { /* a broken index starts over */ }
    return { format: INDEX_FORMAT, items: [], removed: [] };
}

/** What the library holds, by kind. */
export function libraryItems(db, userId) {
    return readIndex(db, userId).items.map(x => ({ key: x.key, id: x.id, title: x.title, version: x.version, kind: x.kind, at: x.at ?? null }))
        .sort((a, b) => a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title));
}

/** Problems with one campaign, world or pack (empty when it is fine). */
function problems(c) {
    // A campaign with a cast is checked as it is played: names filled in ({friend} is longer than a name,
    // so a note can only fit its limit once filled).
    try { return c?.format === WORLD_FORMAT ? checkWorld(c) : isNarration(c) ? checkPack(c) : checkCampaign(c?.cast ? castCampaign(c, undefined) : c); }
    catch (e) { return [String(e?.message ?? e)]; }
}

/**
 * Put campaigns, worlds and packs (one file, or a bundle of several) in the library. A copy goes in when
 * the library has none, or an older one. Returns { added: ["Title 1.2.0"], kept: [...], refused: [...] }.
 */
export function addToLibrary(db, userId, file) {
    let parts;
    try { parts = unpackFile(file); } catch (e) { return { added: [], kept: [], refused: [String(e.message)] }; }
    const all = [...parts.worlds, ...parts.packs, ...parts.campaigns];
    const added = [], kept = [], refused = [];
    if (!all.length) refused.push('The file holds no campaign, world or pack.');
    inTransaction(db, () => {
        const idx = readIndex(db, userId);
        for (const c of all) {
            const label = `${c?.title ?? c?.id ?? 'Something'} ${c?.version ?? ''}`.trim();
            const errs = problems(c);
            if (errs.length) { refused.push(`${label}: ${errs.slice(0, 3).join('; ')}`); continue; }
            const key = keyOf(c);
            const had = idx.items.find(x => x.key === key);
            if (had && compareVersions(c.version, had.version) <= 0) { kept.push(`${had.title} ${had.version}`); continue; }
            const file = fileOf(key, idx.items);
            writeUserFile(db, userId, file, JSON.stringify(c));
            idx.items = idx.items.filter(x => x.key !== key);
            idx.items.push({ key, id: c.id, title: c.title, version: c.version, kind: kindOf(c), file, at: new Date().toISOString() });
            idx.removed = (idx.removed ?? []).filter(k => k !== key);
            added.push(label);
        }
        writeUserFile(db, userId, INDEX, JSON.stringify(idx));
    });
    return { added, kept, refused };
}

/**
 * Take what is newer in SillyTavern's shared library (every SillyTavern user's files folder, read-only).
 * Returns the same as addToLibrary, plus `found` (how many SillyTavern library items were looked at).
 */
export async function pullFromSillyTavern(db, userId, stData) {
    const out = { added: [], kept: [], refused: [], found: 0 };
    if (!stData) { out.refused.push('SillyTavern\'s folder is not connected to Continuum.'); return out; }
    for (const stUser of await readdir(stData).catch(() => [])) {
        const dir = join(stData, stUser, 'user', 'files');
        let idx;
        try { idx = JSON.parse(await readFile(join(dir, INDEX), 'utf8')); } catch { continue; }
        for (const it of Array.isArray(idx?.items) ? idx.items : []) {
            if (!/^continuum-lib-[a-z0-9-]+\.json$/i.test(String(it.file ?? ''))) continue;
            out.found++;
            let c;
            try { c = JSON.parse(await readFile(join(dir, it.file), 'utf8')); } catch { out.refused.push(`${it.title ?? it.file}: could not be read`); continue; }
            const r = addToLibrary(db, userId, c);
            out.added.push(...r.added); out.kept.push(...r.kept); out.refused.push(...r.refused);
        }
    }
    if (!out.found) out.refused.push('SillyTavern\'s library is empty or could not be found.');
    return out;
}

/** The library's copy of a campaign, when it is newer than `version`: { title, version }, or null. */
export function newerCampaign(db, userId, id, version) {
    const it = readIndex(db, userId).items.find(x => x.kind === 'campaign' && x.id === id);
    return it && version && compareVersions(it.version, version) > 0 ? { title: it.title, version: it.version } : null;
}
