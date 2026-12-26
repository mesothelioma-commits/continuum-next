// Background news writer: after tracking, the model writes up the town's new headlines and the
// weekly column (see state/newstext.js). Articles go into one file per world on the server
// (user/files/continuum-news-<world>.json), so every story set in that world reads the same
// article; a story that reaches news another already wrote just uses it. Never blocks the story.

import { ctx, meta, settings, current, invalidate, setNewsArticles } from './store.js';
import { callModel } from './model.js';
import { newsPrompt, parseNews, pendingNews } from './state/newstext.js';
import { host } from './host.js';

const FORMAT = 'continuum-next/news@1';
const MAX = 400;
let busy = false;
const tries = new Map(); // key → failed attempts this session (never more than two calls for one article)
let loaded = { world: null, at: 0 };
const generating = () => { const sp = ctx().streamingProcessor; return !!(sp && !sp.isFinished); };
const fileName = id => `continuum-news-${String(id).replace(/[^a-z0-9-]/gi, '-')}.json`;
const worldOf = () => (meta()?.enabled ? meta()?.base?.campaign?.world ?? null : null);

async function readFile(id) {
    const text = await host().readFile(fileName(id));
    if (text == null) return { format: FORMAT, world: id, articles: {} };
    const j = JSON.parse(text);
    return j?.format === FORMAT && j.articles ? j : { format: FORMAT, world: id, articles: {} };
}
async function writeFile(id, data) {
    await host().writeFile(fileName(id), JSON.stringify(data));
}

/** v0.99.92 (audit SEC-201): forget the loaded articles (another account is opening stories). */
export function forgetNews() {
    loaded = { world: null, at: 0 };
    tries.clear();
    setNewsArticles(null, {});
}

/** Read the world's articles (for the prompt's ledes and the City tab). */
export async function loadNews({ force = false } = {}) {
    const w = worldOf();
    if (!w) return null;
    if (!force && loaded.world === w.id && Date.now() - loaded.at < 60e3) return null;
    const f = await readFile(w.id);
    loaded = { world: w.id, at: Date.now() };
    setNewsArticles(w.id, f.articles);
    return f.articles;
}

/** Write what is pending. Returns how many articles were written. */
export async function writeNews() {
    const m = meta();
    const w = worldOf();
    if (!w || busy || settings().newsWriter === false || generating()) return 0;
    busy = true;
    try {
        const have = (await loadNews({ force: true })) ?? {};
        const s = current()?.state;
        if (!s || meta() !== m) return 0;
        const items = pendingNews(s, have, { max: 6 }).filter(it => (tries.get(it.key) ?? 0) < 2).slice(0, 3);
        if (!items.length) return 0;
        const { systemPrompt, prompt } = newsPrompt(s, items);
        const raw = await callModel({ systemPrompt, prompt, maxTokens: 1200, purpose: 'news' });
        const written = parseNews(raw, items);
        for (const it of items) if (!written[it.key]) tries.set(it.key, (tries.get(it.key) ?? 0) + 1);
        const n = Object.keys(written).length;
        if (!n) return 0;
        // Merge with the file as it is now (another story may have written meanwhile); theirs stay.
        const f = await readFile(w.id);
        const campaign = s.campaign?.title ?? '';
        for (const [k, a] of Object.entries(written)) if (!f.articles[k]) f.articles[k] = { ...a, by: campaign, written: Date.now() };
        const keys = Object.keys(f.articles).sort((a, b) => (f.articles[a].written ?? 0) - (f.articles[b].written ?? 0));
        for (const k of keys.slice(0, Math.max(0, keys.length - MAX))) delete f.articles[k];
        await writeFile(w.id, f);
        setNewsArticles(w.id, f.articles);
        invalidate();
        host().changed();
        return n;
    } catch (e) {
        console.warn('[Continuum Next] news writer failed', e);
        return 0;
    } finally {
        busy = false;
    }
}
