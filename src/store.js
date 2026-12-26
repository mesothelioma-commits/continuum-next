// Glue between SillyTavern's per-chat metadata and the pure state engine.
// Everything Continuum Next keeps for a chat lives in chatMetadata.continuumNext,
// so it is saved with the chat file and copied into branches automatically.

import { emptyState } from './state/model.js';
import { applyOp } from './state/ops.js';
import { derive, messageKey, stampKeys, prune, clone, offStory, swipeHandOps, worldEntriesFor, lostHandOps, regenHandOps } from './state/history.js';
import { runRules } from './rules.js';
import { physicalPass } from './state/physical.js';
import { knowledgePass } from './state/knowledge.js';
import { cameraPass } from './state/media.js';
import { encounterPass } from './state/encounters.js';
import { arrivalPass } from './state/arrivals.js';
import { shootPass } from './state/shoot.js';
import { OPS } from './state/ops.js';
import { normalizeStyle } from './style.js';
import { buildBase, castState, compareVersions, tidyPlaces, withPacks } from './campaign.js';
import { castCampaign } from './cast.js';
import { checkPack, chatPackActions, chatPacksSig, packOptions, packText, seedPacks, withChatPacks } from './packs.js';
import { enabledPlatforms, lockedPlatforms, platformKey } from './state/platforms.js';
import { applyFanText } from './state/fantext.js';
import { applyNews } from './state/newstext.js';
import { host } from './host.js';

export { messageKey as messageKeyOf };

export const META_KEY = 'continuumNext';
export const SETTINGS_KEY = 'continuumNext';

export const DEFAULT_SETTINGS = {
    autoTrack: true,
    budget: 4000,
    position: 1, // 1 = in chat at depth, 0 = after story string, 2 = before story string
    depth: 1,
    role: 0, // 0 system, 1 user, 2 assistant
    maxAdvanceMinutes: 24 * 60,
    responseLength: 900,
    toasts: true,
    showActionBar: true,
    styleDepth: 0, // reply-style guidance sits at this in-chat depth (0 = after the last message)
    defaultPreset: 'Balanced',
    autoBudget: true,  // size the state block from the model's context length
    budgetPct: 15,     // …as this % of the context
    chapters: true,    // summarize messages before they leave the context
    chapterSize: 16,
    trackerProfile: '',    // '' = the story model; else a Connection Manager profile id
    trackerFallback: true, // if that profile fails, use the story model
    prices: {},            // { [profileId | 'main']: { inPerM, outPerM } } USD per million tokens
    fanWriter: true,       // the model writes new fan comments and messages from their gists
    newsWriter: true,      // the model writes up the town's news (shared by every story in the world)
    faceMode: 'off', // v0.81: 'face' keeps one person's face from their uploaded portrait (ComfyUI + IP-Adapter)
    faceWeight: 0.6,
    loreTotal: 6, // v0.84: lore entries a reply, all packs together (each pack also keeps its own limit)
    loreChars: 5000,
    promptStyle: 'tags', // v0.79: picture prompts for photos and videos: 'tags' (SDXL) or 'sentences'
    americanHistory: true, // v0.77.4: when every voice is American, earlier replies reach the model with British words put the American way
    untic: true, toneCheck: true, autoSkip: true, playerAgency: true, dayHistory: true, continuityCheck: true, replyRepair: true, continuityCall: true, // v0.87.1: earlier replies reach the model without a character's one-word tics and repeated gestures
    sceneInUserTurn: true, // during sex or a close look, the scene note rides on the player's latest message
    fanWriterBatch: 8,
};

export const ctx = () => host().ctx();

export function settings() {
    const all = ctx().extensionSettings;
    // Fill missing defaults in place: callers may keep a reference to this object.
    const cur = all[SETTINGS_KEY] && typeof all[SETTINGS_KEY] === 'object' ? all[SETTINGS_KEY] : (all[SETTINGS_KEY] = {});
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) if (!(k in cur)) cur[k] = v && typeof v === 'object' ? structuredClone(v) : v;
    return cur;
}

export function saveSettings() {
    ctx().saveSettingsDebounced();
}

export function chatId() {
    const c = ctx();
    return (typeof c.getCurrentChatId === 'function' ? c.getCurrentChatId() : c.chatId) ?? null;
}

/** This chat's record, or null if Continuum Next was never enabled here. */
export function meta() {
    const m = ctx().chatMetadata?.[META_KEY];
    return m && typeof m === 'object' ? m : null;
}

export function isActive() {
    return !!(chatId() && meta()?.enabled);
}

/** The old Continuum keeps its link at chatMetadata.continuum. */
export function oldContinuumActive() {
    return !!ctx().chatMetadata?.continuum;
}

export async function save() {
    bump();
    const c = ctx();
    if (typeof c.saveMetadata === 'function') await c.saveMetadata();
    else if (typeof c.saveChat === 'function') await c.saveChat();
}

export function enable({ base = emptyState(), campaign = null, packs = {} } = {}) {
    const c = ctx();
    if (base?.clock?.now && !base.localFansFrom) base.localFansFrom = base.clock.now;
    c.chatMetadata[META_KEY] = {
        v: 1,
        enabled: true,
        createdAt: Date.now(),
        base,
        campaign, // runtime parts of a campaign: actions, notes. Never start ops.
        packs, // narration packs: { [id]: { on, options, pack } }, switched per chat (v0.67)
        turns: {},
        review: [],
        lastExtraction: null,
    };
    return save();
}

export function disable() {
    const m = meta();
    if (m) m.enabled = false;
    return save();
}

export function reenable() {
    const m = meta();
    if (m) m.enabled = true;
    return save();
}

export function forget() {
    delete ctx().chatMetadata[META_KEY];
    return save();
}

// ---- derived state cache ----
let version = 0;
let cache = null;

export function bump() {
    version++;
    recent = [];
}

function signature(chat) {
    const last = chat[chat.length - 1];
    return `${chatId()}|${version}|${chat.length}|${last ? messageKey(last) : ''}`;
}

/**
 * Current state derived from base + ops of the messages now in the chat.
 * Pass `chatOverride` to derive from a different message list (the generation
 * interceptor does this: during a swipe the message being replaced is excluded).
 */
export function current(chatOverride = null) {
    const m = meta();
    if (!m) return null;
    if (chatOverride) return derived(chatOverride);
    const chat = ctx().chat || [];
    const sig = signature(chat);
    if (cache?.sig === sig) return cache.result;
    // The signature only looks at the last message; earlier edits call bump().
    const result = derived(chat);
    cache = { sig, result };
    return result;
}

// Rebuilding the state replays every message, which is slow on a phone in a long chat.
// The same message list (the generation, the style block, the tracker's "state before")
// is asked for several times per turn, so the last few results are kept by their exact
// message keys. Any change to the turns calls bump(), which empties this.
let recent = [];
let snapshots = { chat: null, cache: {} };
let lastDeriveMs = 0;
/** How long the last full replay of a long chat took (for the health check). */
export function deriveTime() { return lastDeriveMs; }

// The world's written-up news (loaded by newswriter.js): ledes go into the state.
let newsArticles = { id: null, articles: {}, rev: 0 };
export function setNewsArticles(id, articles) {
    newsArticles = { id, articles: articles ?? {}, rev: newsArticles.rev + 1 };
    invalidate();
}
export function newsFor(id) {
    return newsArticles.id === id ? newsArticles.articles : {};
}

// The shared history of the world this chat's campaign is set in (loaded by worldsync.js).
let worldHistory = { id: null, entries: [], rev: 0 };
export function setWorldHistory(id, entries) {
    worldHistory = { id, entries, rev: worldHistory.rev + 1 };
    invalidate();
}
export function worldHistoryFor(id) {
    return worldHistory.id === id ? worldHistory : null;
}

function derived(chat) {
    const m = meta();
    const wid = m.base?.campaign?.world?.id ?? null;
    const world = wid && worldHistory.id === wid ? worldEntriesFor(worldHistory.entries, { shared: sharesWorld(), campaign: m.campaign?.title ?? '' }) : null;
    // v0.73: switchable packs' definitions (substances) sit in the base; switching one replays.
    const psig = chatPacksSig(m.packs);
    stampKeys(chat);
    const sig = `${chatId()}|${version}|${psig}|${world ? worldHistory.rev : '-'}|${sharesWorld() ? 's' : 'p'}|${newsArticles.rev}|${chat.map(messageKey).join(',')}`;
    const hit = recent.find(r => r.sig === sig);
    if (hit) return hit.result;
    const t0 = Date.now();
    // Snapshots along the chat (one set, for the open chat): a new reply, a swipe or an edit replays from the nearest one.
    if (snapshots.chat !== chatId() || snapshots.packs !== psig) snapshots = { chat: chatId(), packs: psig, cache: {} };
    const base = withChatPacks(m.base, m.packs, (s, op) => applyOp(s, op, { src: 'campaign' }));
    const result = derive(base, chat, m.turns, { maxAdvanceMinutes: settings().maxAdvanceMinutes }, { world, chatId: chatId(), cache: snapshots.cache });
    applyFanText(result.state, m.fanText);
    if (wid && newsArticles.id === wid) applyNews(result.state, newsArticles.articles);
    if (chat.length > 50) lastDeriveMs = Date.now() - t0;
    recent = [{ sig, result }, ...recent].slice(0, 4);
    return result;
}

/**
 * Use replay points kept elsewhere for the open chat (the app keeps them in its database, so a
 * chat opened again does not replay every message). `cache` is changed in place as the chat grows.
 */
export function adoptSnapshots(points) {
    const m = meta();
    snapshots = { chat: chatId(), packs: chatPacksSig(m?.packs), cache: points && typeof points === 'object' ? points : {} };
    recent = [];
    cache = null;
    return snapshots.cache;
}

/** The open chat's replay points now (to keep them for next time). */
export function snapshotPoints() {
    return snapshots.cache;
}

export function invalidate() {
    bump();
    cache = null;
}

/**
 * State just before message `index` (for extraction of that message). Callers that
 * change it must clone it first: it may be the cached state.
 */
export function stateBefore(index) {
    return derived((ctx().chat || []).slice(0, index)).state;
}

/** Index of the last non-system message, or -1. */
export function lastIndex() {
    const chat = ctx().chat || [];
    for (let i = chat.length - 1; i >= 0; i--) if (!offStory(chat[i])) return i;
    return -1;
}

/**
 * Apply ops by hand (or from an action). They are anchored to the latest message,
 * or written into the base when the chat has no messages yet.
 * Returns {applied, rejected}.
 */
export async function commitOps(ops, src = 'user', anchorIndex = lastIndex()) {
    const m = meta();
    if (!m) throw new Error('Continuum Next is not enabled for this chat');
    const chat = ctx().chat || [];
    const limits = { maxAdvanceMinutes: settings().maxAdvanceMinutes };
    const rejected = [];
    let applied = 0;
    stampKeys(chat);
    if (anchorIndex < 0 || !chat[anchorIndex]) {
        const next = clone(m.base);
        for (const op of ops) {
            const r = applyOp(next, op, { src, limits });
            if (r.ok) applied++;
            else rejected.push({ op, reason: r.reason });
        }
        runRules(next, { limits });
        physicalPass(next);
        knowledgePass(next);
        cameraPass(next);
        encounterPass(next);
        arrivalPass(next);
        shootPass(next, OPS);
        m.base = next;
    } else {
        // Validate against the state at that point before storing.
        const scratch = clone(current().state);
        const keep = [];
        for (const op of ops) {
            const r = applyOp(scratch, op, { src, limits });
            if (r.ok) { applied++; keep.push({ ...op, src }); }
            else rejected.push({ op, reason: r.reason });
        }
        if (keep.length) {
            const key = messageKey(chat[anchorIndex]);
            const t = (m.turns[key] ??= { ops: [], at: Date.now() });
            t.ops.push(...keep);
            t.at = Date.now();
            t.idx = anchorIndex;
        }
    }
    invalidate();
    await save();
    return { applied, rejected };
}

/**
 * Take a newer copy of the chat's campaign from the library: rules, action buttons
 * and tracker guidance. The world state itself is left alone.
 */
export async function refreshCampaign(c) {
    c = withPacks(c);
    const m = meta();
    if (!m) throw new Error('Continuum Next is not enabled for this chat');
    // A customized cast (v0.65): the newer copy is read with the picks this chat started with.
    if (c.cast) c = castCampaign(c, m.base?.cast?.picks);
    // Never go back: a browser's library can hold an older copy (each web address has its own library).
    const had = m.base?.campaign;
    if (had?.version && compareVersions(c.version, had.version) < 0)
        throw new Error(`This chat already uses ${had.title ?? c.title} ${had.version}, and this browser's library has the older ${c.version}. Nothing was changed. Import the newer campaign file in this browser first (each web address keeps its own library).`);
    if (had?.world?.version && c.world?.version && compareVersions(c.world.version, had.world.version) < 0)
        throw new Error(`This chat already uses ${had.world.title} ${had.world.version}, and this browser's library has the older ${c.world.version}. Nothing was changed. Import the newer world file in this browser first.`);
    m.campaign = { ...(m.campaign || {}), id: c.id, title: c.title, version: c.version, actions: c.actions || [], extractionNotes: c.extractionNotes || '', promptNotes: c.promptNotes || '', style: c.style || null, dashboard: c.dashboard || null };
    // Narration packs the campaign carries: newer copies come in; the chat's on/off and options stay.
    m.packs = seedPacks(c, m.packs);
    const base = clone(m.base);
    // Locals who find the characters' sites on their own (v0.31): from now on, never back in time.
    if (!base.localFansFrom) { try { base.localFansFrom = current().state.clock.now; } catch { base.localFansFrom = base.clock.now; } }
    // A chat started before its campaign had a cast plays the default cast, so the cast's rules apply to it.
    if (c._cast && !base.cast) base.cast = castState(c);
    const enabled = new Map((base.ruleDefs || []).map(r => [r.id, r.enabled]));
    base.macroDefs = clone(c.macros || []);
    base.marks ??= {};
    base.traits ??= {};
    base.cycles ??= {};
    base.ruleDefs = clone(c.rules || []).map(r => (enabled.get(r.id) === false ? { ...r, enabled: false } : r));
    base.ruleState ??= {};
    base.capacityWhen = c.capacity ? clone(c.capacity) : null;
    // v0.75.2: where each one starts with substances and how each is on them (tolerance, profiles),
    // for a chat that started before its campaign had them: added once, never over the chat's own.
    if (!base.intake && !base.substanceProfiles) {
        for (const op of withPacks(c).start?.ops ?? []) if (op.op === 'substance.set' || op.op === 'substance.profile') applyOp(base, op, { src: 'campaign' });
    }
    // v0.76: the platforms its world and campaign define, for a chat
    // that started before. An outlet the chat already has stays as it is.
    if (!base.platformDefs) {
        for (const op of withPacks(c).start?.ops ?? []) if (op.op === 'platform.define' || op.op === 'platform.channel') applyOp(base, op, { src: 'campaign' });
    }
    base.deals ??= {};
    base.limits ??= {};
    // Bring in the campaign's starting limits if this chat has none yet (older chats).
    if (!Object.keys(base.limits).length) {
        try {
            const fresh = buildBase(c);
            for (const l of Object.values(fresh.limits ?? {})) if (base.characters[l.who]) base.limits[l.id] = l;
        } catch { /* a broken library copy should not block the refresh */ }
    }
    base.outlets ??= {};
    base.projects ??= {};
    // Older chats: add platforms the campaign defines but this chat lacks.
    try {
        const fresh = buildBase(c);
        for (const o of Object.values(fresh.outlets ?? {})) if (!base.outlets[o.id]) base.outlets[o.id] = o;
        // Audience rates follow the campaign (the economy is the campaign's to tune). Numbers
        // already earned are not in the rates, and a subscription price the chat set later
        // is a recorded change, so it still applies on top.
        for (const o of Object.values(fresh.outlets ?? {})) {
            const mine = base.outlets[o.id];
            if (!o.audience || !mine) continue;
            mine.audience = { ...o.audience, subPriceCents: mine.audience?.subPriceCents || o.audience.subPriceCents };
        }
        // Fan settings (v0.18) follow the campaign too: rates, menu, phrase lists.
        for (const o of Object.values(fresh.outlets ?? {})) {
            const mine = base.outlets[o.id];
            if (o.fans && mine) mine.fans = clone(o.fans);
        }
        // Chance encounters (v0.60) are the campaign's setup, like its rules: they follow the campaign.
        // Encounters that already happened stay.
        base.encounterDefs = clone(fresh.encounterDefs ?? {});
        base.shootConcepts = clone(fresh.shootConcepts ?? {});
        base.shootScoring = clone(fresh.shootScoring ?? null);
        // Residents (v0.29): new ones from the world or campaign are added; the chat's own notes and changes stay.
        base.residents ??= {};
        for (const r of Object.values(fresh.residents ?? {})) {
            const mine = Object.values(base.residents).find(x => x.name.toLowerCase() === r.name.toLowerCase());
            if (!mine) base.residents[r.id] = r;
            else for (const k of ['about', 'look', 'manner', 'age', 'routine', 'ties']) if (r[k] != null && (mine[k] == null || mine[k] === '' || (Array.isArray(mine[k]) && !mine[k].length))) mine[k] = r[k];
        }
        // Venue details, price levels and prices (v0.30.1): filled in where the chat has none; the chat's own stay.
        for (const p of Object.values(fresh.places ?? {})) {
            const mine = base.places?.[p.id];
            if (!mine) continue;
            if (p.detail && !mine.detail) mine.detail = p.detail;
            if (p.priceLevel && !mine.priceLevel) mine.priceLevel = p.priceLevel;
            if (p.offers) { mine.offers ??= {}; for (const [k, o] of Object.entries(p.offers)) if (!mine.offers[k]) mine.offers[k] = o; else if (o.kit && !mine.offers[k].kit) mine.offers[k].kit = clone(o.kit); }
        }
        // v0.99.49: sponsors follow the world and campaign (terms, bars, rates); whether one has dropped the chat stays the chat's.
        for (const sp of Object.values(fresh.sponsors ?? {})) {
            const mine = base.sponsors?.[sp.id];
            (base.sponsors ??= {})[sp.id] = { ...clone(sp), burned: mine?.burned ?? false };
        }
        // Starting facts (v0.45.4): new ones join the chat; ones the campaign has reworded since take
        // its current text. Facts learned in play are ops on messages and are untouched.
        const factTexts = new Set(Object.values(base.facts ?? {}).map(f => f.text));
        for (const [k, f] of Object.entries(fresh.facts ?? {})) {
            const mine = base.facts?.[k];
            if (mine) {
                if (mine.text !== f.text) mine.text = f.text;
                // v0.49: trigger words too (campaigns fix keys that fired on everyday words).
                if (JSON.stringify(mine.keys ?? []) !== JSON.stringify(f.keys ?? [])) mine.keys = clone(f.keys ?? []);
            }
            else if (!factTexts.has(f.text)) (base.facts ??= {})[k] = clone(f);
        }
        // Scheduled events (v0.45.3): one still to come or due takes the campaign's current wording,
        // so a chat started on an older version doesn't keep text the campaign has since corrected.
        for (const [k, e] of Object.entries(fresh.schedule ?? {})) {
            const mine = base.schedule?.[k];
            if (mine && mine.title === e.title && (mine.status === 'pending' || mine.status === 'due') && e.detail != null) mine.detail = e.detail;
        }
        // Calendar, climate and news (v0.32): events and stories the chat lacks are added.
        base.calendar ??= {};
        for (const [k, e] of Object.entries(fresh.calendar ?? {})) if (!base.calendar[k]) base.calendar[k] = e;
        if (fresh.climate && Object.keys(fresh.climate).length) base.climate = fresh.climate;
        // New places from the world or campaign (shops, garages…) are added, parents first.
        base.places ??= {};
        for (let pass = 0; pass < 6; pass++) for (const p of Object.values(fresh.places ?? {})) if (!base.places[p.id] && (!p.parent || base.places[p.parent])) base.places[p.id] = p;
        // Gear (v0.40): profiles and the map follow the campaign; gear and skills the chat lacks are added as they stood at the start.
        if (fresh.gearDefs) base.gearDefs = clone(fresh.gearDefs);
        if (fresh.taskDefs) base.taskDefs = clone(fresh.taskDefs);
        if (fresh.travelMap) base.travelMap = clone(fresh.travelMap);
        for (const it of Object.values(fresh.items ?? {})) if (it.gear && base.items?.[it.id] && !base.items[it.id].gear) base.items[it.id].gear = clone(it.gear);
        // v0.43: geared things new in the campaign (a pantry, herb pots) join the chat as they stood at the start.
        // v0.45.4: so does any other new item (bedding, supplies), unless the chat already has one by that name.
        const names = new Set(Object.values(base.items ?? {}).map(i => i.name.toLowerCase()));
        for (const it of Object.values(fresh.items ?? {})) {
            if (base.items?.[it.id] || (!it.gear && names.has(it.name.toLowerCase()))) continue;
            const where = it.holder?.type === 'place' ? base.places?.[it.holder.ref] : it.holder?.type === 'carried' || it.holder?.type === 'worn' ? base.characters?.[it.holder.ref] : true;
            if (where) (base.items ??= {})[it.id] = clone(it);
        }
        for (const [who, list] of Object.entries(fresh.skillLog ?? {})) if (base.characters?.[who]) for (const [k, v] of Object.entries(list)) if (!base.skillLog?.[who]?.[k]) ((base.skillLog ??= {})[who] ??= {})[k] = clone(v);
        // Voice sheets (v0.38) follow the campaign; edits by hand are recorded changes and still apply.
        base.voices = {};
        for (const [who, v] of Object.entries(fresh.voices ?? {})) if (base.characters?.[who]) base.voices[who] = v;
        // v0.77.2: what each drive moves someone to do follows the campaign's wording; how strong it is stays the chat's.
        for (const [who, list] of Object.entries(fresh.drives ?? {})) for (const [k, d] of Object.entries(list)) {
            const mine = base.drives?.[who]?.[k];
            if (mine) { mine.act = d.act; mine.name = d.name; }
        }
        // Body fluid profiles (v0.36): kinds the chat lacks are added. Since v0.45.5 the ones it has take the
        // campaign's current settings (how often, how much), keeping when they last happened.
        for (const [who, kinds] of Object.entries(fresh.fluids ?? {})) {
            if (!base.characters?.[who]) continue;
            for (const [k, p] of Object.entries(kinds)) {
                const mine = base.fluids?.[who]?.[k];
                ((base.fluids ??= {})[who] ??= {})[k] = { ...p, last: mine?.last ?? null };
            }
        }
        // v0.99.39: In bed profiles the campaign now writes for its people are added to a chat that lacks them
        // (a chat begun before the campaign had them); a profile the chat has, its own or written for it, stays.
        for (const [who, p] of Object.entries(fresh.bed?.profiles ?? {})) {
            if (!base.characters?.[who] || base.bed?.profiles?.[who]) continue;
            ((base.bed ??= {}).profiles ??= {})[who] = structuredClone(p);
        }
        // The city's life (v0.35): the world's start date and trips; residents marked as the world's own.
        if (fresh.citylife?.since && !base.citylife?.since) base.citylife = { since: fresh.citylife.since, ...(fresh.citylife.trips ? { trips: fresh.citylife.trips } : {}) };
        for (const [id, r] of Object.entries(fresh.residents ?? {})) if (r.inWorld && base.residents?.[id] && !base.residents[id].inWorld) base.residents[id].inWorld = true;
        base.news ??= [];
        for (const n of fresh.news ?? []) if (!base.news.some(x => x.headline === n.headline)) base.news.push(n);
        base.news.sort((a, b) => a.at.localeCompare(b.at));
        // Jobs and typical prices (v0.30): ones the chat lacks are added; the chat's own stay.
        base.jobs ??= {};
        for (const j of Object.values(fresh.jobs ?? {})) if (!base.jobs[j.id]) base.jobs[j.id] = j;
        base.prices ??= {};
        for (const [k, p] of Object.entries(fresh.prices ?? {})) if (!base.prices[k]) base.prices[k] = p;
        // Businesses (v0.23): new ones are added; the campaign owns perks, rates and details
        // (a person the story named is kept).
        base.businesses ??= {};
        for (const b of Object.values(fresh.businesses ?? {})) {
            const mine = base.businesses[b.id];
            if (!mine) base.businesses[b.id] = b;
            else {
                Object.assign(mine, { name: b.name, kind: b.kind, person: mine.person ?? b.person, handle: b.handle, about: b.about, tiers: b.tiers, knownBy: b.knownBy, client: b.client, askConvert: b.askConvert, viewerRate: b.viewerRate });
                delete mine.reach; delete mine.followed;
                mine.leads ??= []; mine.told ??= 0; mine.referrals = Math.floor(mine.referrals ?? 0);
            }
        }
        // Marketing sites and ad options (v0.19) follow the campaign; the chat's ad choices stay.
        for (const o of Object.values(fresh.outlets ?? {})) if (o.marketing && base.outlets[o.id]) base.outlets[o.id].marketing = clone(o.marketing);
        // …and meters, cycles and traits added in later campaign versions (existing values are kept).
        for (const [id, def] of Object.entries(fresh.meterDefs)) {
            if (!base.meterDefs[id]) base.meterDefs[id] = def;
            else base.meterDefs[id] = { ...def }; // definitions (bands, decay) follow the campaign
            for (const [owner, vals] of Object.entries(fresh.meters)) {
                if (vals[id] !== undefined && base.meters[owner]?.[id] === undefined && (owner === 'world' || base.characters[owner])) (base.meters[owner] ??= {})[id] = vals[id];
            }
        }
        for (const cy of Object.values(fresh.cycles ?? {})) if (!base.cycles[cy.id] && base.characters[cy.owner]) base.cycles[cy.id] = cy;
        for (const [who, groups] of Object.entries(fresh.traits ?? {})) {
            if (!base.characters[who]) continue;
            for (const [g, vals] of Object.entries(groups)) for (const [k, v] of Object.entries(vals)) {
                const tg = ((base.traits[who] ??= {})[g] ??= {});
                // v0.45.5: a starting trait takes the campaign's current value (play changes are ops on messages).
                if (!(k in tg)) tg[k] = v;
                else tg[k] = { ...v, ...(tg[k].zone && !v.zone ? { zone: tg[k].zone } : {}) };
            }
        }
        // v0.70: starting stances take the campaign's current ones (shifts in play are ops on messages).
        for (const [who, all] of Object.entries(fresh.stances ?? {})) if (base.characters[who]) ((base.stances ??= {})[who] = { ...(base.stances?.[who] ?? {}), ...clone(all) });
        // v0.69: drives follow the campaign's wording and settings; the starting level stays (play moves it with ops).
        for (const [who, all] of Object.entries(fresh.drives ?? {})) {
            if (!base.characters[who]) continue;
            for (const [id, d] of Object.entries(all)) {
                const mine = ((base.drives ??= {})[who] ??= {});
                mine[id] = mine[id] ? { ...mine[id], name: d.name, act: d.act, grow: d.grow, floor: d.floor } : clone(d);
            }
        }
        // Physical presence (v0.8): measurements fill in, settings follow the campaign,
        // and body facts learn which body and zone they describe (existing knowledge is kept).
        // Off-screen upkeep over time skips (v0.20) follows the campaign.
        if (fresh.upkeep) base.upkeep = clone(fresh.upkeep); else delete base.upkeep;
        base.bodies ??= {};
        base.contacts ??= {};
        base.noticed ??= [];
        base.physical = { ...(fresh.physical ?? {}) };
        for (const [who, vals] of Object.entries(fresh.bodies ?? {})) {
            if (!base.characters[who]) continue;
            base.bodies[who] = { ...vals, ...(base.bodies[who] ?? {}) };
        }
        const byText = new Map(Object.values(fresh.facts).map(f => [f.text, f]));
        for (const f of Object.values(base.facts)) {
            const n = byText.get(f.text);
            if (!n) continue;
            if (n.about && !f.about) f.about = n.about;
            if (n.zone && !f.zone) f.zone = n.zone;
            for (const t of n.tags ?? []) if (!(f.tags ??= []).includes(t)) f.tags.push(t);
        }
        // Wording corrections (v0.45.1): a campaign can correct text its older versions gave a chat's
        // starting limits, facts and character notes ({ from, to } pairs, exact text).
        for (const { from, to } of c.corrections ?? []) {
            if (typeof from !== 'string' || from.length < 8 || typeof to !== 'string') continue;
            const fix = t => (typeof t === 'string' && t.includes(from) ? t.split(from).join(to) : t);
            for (const l of Object.values(base.limits ?? {})) l.text = fix(l.text);
            for (const f of Object.values(base.facts ?? {})) f.text = fix(f.text);
            for (const ch of Object.values(base.characters ?? {})) for (const k of ['notes', 'description', 'appearance']) ch[k] = fix(ch[k]);
        }
        // v0.99.33: places keep their ids across updates; a renamed one is renamed, not added again.
        tidyPlaces(base, fresh);
        // Daily life (v0.9): add places the campaign has that this chat lacks (parents first),
        // give known places their opening hours, and add missing habits and bills.
        const byName = new Map(Object.values(base.places).map(p => [p.name.toLowerCase(), p.id]));
        const pending = Object.values(fresh.places).filter(p => !byName.has(p.name.toLowerCase()));
        for (let pass = 0; pass < 6 && pending.length; pass++) {
            for (let i = pending.length - 1; i >= 0; i--) {
                const p = pending[i];
                const parent = p.parent ? byName.get(fresh.places[p.parent]?.name.toLowerCase()) : null;
                if (p.parent && !parent) continue;
                const id = base.places[p.id] ? `${p.id}-${pass}` : p.id;
                base.places[id] = { ...clone(p), id, parent: parent ?? null };
                byName.set(p.name.toLowerCase(), id);
                pending.splice(i, 1);
            }
        }
        for (const p of Object.values(fresh.places)) {
            const id = byName.get(p.name.toLowerCase());
            if (p.hours && id && !base.places[id].hours) base.places[id].hours = p.hours;
        }
        base.habits ??= {}; base.habitLog ??= {}; base.bills ??= {}; base.orders ??= {}; base.texts ??= [];
        for (const h of Object.values(fresh.habits ?? {})) if (!base.habits[h.id] && base.characters[h.who]) base.habits[h.id] = h;
        // v0.45: usual days, hours and places follow the campaign for habits the chat already has.
        for (const h of Object.values(fresh.habits ?? {})) {
            const mine = base.habits[h.id];
            if (!mine) continue;
            for (const k of ['days', 'hours', 'place']) if (h[k] != null) mine[k] = clone(h[k]);
        }
        for (const b of Object.values(fresh.bills ?? {})) if (!base.bills[b.id]) base.bills[b.id] = b;
        // What is visible in the chat's starting state counts as already known.
        physicalPass(base);
        base.noticed = [];
        base.beliefs ??= {};
        // Milestones and drives (v0.11): take the campaign's track, and any pair or drive the chat lacks.
        base.bondConfig = clone(fresh.bondConfig ?? base.bondConfig ?? { track: [], watch: [] });
        base.bonds ??= {}; base.drives ??= {}; base.cameras ??= {}; base.privacy ??= {};
        // Audience models and camera privacy (v0.12)
        for (const o of Object.values(fresh.outlets ?? {})) if (o.audience && base.outlets?.[o.id] && !base.outlets[o.id].audience) base.outlets[o.id].audience = clone(o.audience);
        for (const [who, r] of Object.entries(fresh.privacy ?? {})) if (base.characters[who]) base.privacy[who] = { ...clone(r), ...(base.privacy[who] ?? {}) };
        for (const [k, p] of Object.entries(fresh.bonds ?? {})) if (!base.bonds[k]) base.bonds[k] = clone(p);
        // Picture looks (v0.14): the campaign's, unless the chat set its own.
        for (const c of Object.values(fresh.characters ?? {})) if (c.visual && base.characters[c.id] && !base.characters[c.id].visual) base.characters[c.id].visual = c.visual;
        for (const [who, all] of Object.entries(fresh.drives ?? {})) {
            if (!base.characters[who]) continue;
            base.drives[who] ??= {};
            for (const [id, d] of Object.entries(all)) if (!base.drives[who][id]) base.drives[who][id] = clone(d);
        }
        knowledgePass(base);
    } catch { /* ignore */ }
    base.ruleLog ??= [];
    if (base.campaign) {
        base.campaign.version = c.version;
        if (c.world?.title) base.campaign.world = { ...c.world };
    }
    m.base = base;
    invalidate();
    await save();
}

// ---- narration packs (v0.67) ----

/** v0.73: the buttons this chat shows: the campaign's, then those of its switched-on packs (a campaign button wins on the same id). */
export function chatActions() {
    const m = meta();
    const own = m?.campaign?.actions || [];
    const ids = new Set(own.map(a => a.id));
    return [...own, ...chatPackActions(m?.packs).filter(a => !ids.has(a.id))];
}

/** This chat's narration packs: { [id]: { on, options, pack, from } }. */
export function chatPacks() {
    return meta()?.packs ?? {};
}

/**
 * v0.76: the platforms this chat could use (from its world, campaign and packs), each with whether
 * it is on and whether it is locked on (a registered channel or a posted video in this chat).
 */
export function chatPlatforms() {
    const m = meta();
    if (!m?.base) return [];
    const plat = Object.values(m.packs ?? {}).find(e => e?.pack?.platforms);
    if (!plat) return [];
    const opts = packOptions(plat.pack, plat.options);
    // Every definition, whether switched on or not: the base with this pack on and all its platforms' definitions.
    const s = withChatPacks(m.base, { ...m.packs, [plat.pack.id]: { ...plat, on: true } }, (st, op) => op.op !== 'platform.enable' && applyOp(st, op, { src: 'campaign' }));
    const on = new Set(plat.on ? enabledPlatforms(s, opts) : []);
    const st = current()?.state;
    const locked = new Set(st ? lockedPlatforms(st) : []);
    return Object.values(s.platformDefs ?? {}).map(d => ({ id: d.id, name: d.name, kind: d.kind, about: d.about ?? '', on: on.has(d.id), locked: locked.has(d.id), from: d.from ?? '' }));
}

/** What the switched-on packs add for this state (notes for the story and the tracker). */
export function packNotes(state) {
    return packText(state, chatPacks());
}

/**
 * Switch a pack on or off, or change its options. An adult pack needs `adultOk` the first time
 * it is switched on in a chat (the person confirmed they want adult content), unless its
 * campaign switched it on.
 */
export async function setChatPack(id, { on, options, adultOk = false } = {}) {
    const m = meta();
    const e = m?.packs?.[id];
    if (!e) throw new Error(`This chat has no pack "${id}"`);
    if (on === true && !e.on && e.pack.adult && !e.adultOk && !adultOk) throw new Error(`${e.pack.title} is for adult content: confirm before switching it on`);
    // v0.76: a platform with a channel or a post in this chat stays on (switching it off would break what is recorded).
    if (e.pack.platforms) {
        const locked = chatPlatforms().filter(x => x.locked && x.on);
        const off = on === false ? locked : locked.filter(x => options?.[platformKey(x.id)] === false);
        if (off.length) throw new Error(`${off.map(x => x.name).join(' and ')} can't be switched off in this chat: ${off.length === 1 ? 'it has' : 'they have'} a registered channel or a posted video here.`);
    }
    if (on != null) e.on = !!on;
    if (on === true && e.pack.adult) e.adultOk = true;
    if (options) e.options = packOptions(e.pack, { ...e.options, ...options });
    await save();
    return e;
}

/** Add a pack to this chat (from the library or a file), off until switched on. A newer copy updates it. */
export async function addChatPack(pack) {
    const errs = checkPack(pack);
    if (errs.length) throw new Error(`Pack invalid:\n- ${errs.join('\n- ')}`);
    const m = meta();
    if (!m) throw new Error('Continuum Next is not enabled for this chat');
    const had = m.packs?.[pack.id];
    m.packs = { ...(m.packs ?? {}), [pack.id]: had ? { ...had, pack, options: packOptions(pack, had.options) } : { on: false, options: packOptions(pack), pack, from: 'library' } };
    await save();
    return m.packs[pack.id];
}

/** Take a pack off this chat. A pack its campaign carries is only switched off. */
export async function removeChatPack(id) {
    const m = meta();
    const e = m?.packs?.[id];
    if (!e) return;
    if (e.from === 'campaign') e.on = false;
    else delete m.packs[id];
    await save();
}

/** This chat's reply style: chat setting, else campaign default, else global preset. */
export function chatStyle() {
    const m = meta();
    const st = normalizeStyle(m?.style ?? m?.campaign?.style ?? { preset: settings().defaultPreset });
    // The campaign's banned phrases apply unless this chat has its own list.
    if (!st.avoid.length && m?.campaign?.style?.avoid?.length) st.avoid = normalizeStyle(m.campaign.style).avoid;
    return st;
}

/** v0.71.0: whether this chat writes to its world's shared history (on unless switched off). */
export function sharesWorld() {
    return meta()?.shareWorld !== false;
}

export async function setShareWorld(on) {
    const m = meta();
    if (!m) return;
    if (on) delete m.shareWorld; else m.shareWorld = false;
    invalidate();
    await save();
}

export async function setChatStyle(style) {
    const m = meta();
    if (!m) return;
    m.style = normalizeStyle(style);
    await save();
}

/**
 * v0.97: change a message's text in place (reply repair and its undo). Its turn moves to the new
 * text's key so the ops stay with it, and the chat on screen and on disk follow.
 */
export async function replaceMessageText(index, text) {
    const c = ctx();
    const m = meta();
    const msg = (c.chat || [])[index];
    if (!m || !msg) return null;
    const oldKey = messageKey(msg);
    msg.mes = text;
    if (Array.isArray(msg.swipes)) msg.swipes[msg.swipe_id ?? 0] = text;
    stampKeys(c.chat);
    const newKey = messageKey(msg);
    if (newKey !== oldKey && m.turns[oldKey]) { m.turns[newKey] = m.turns[oldKey]; delete m.turns[oldKey]; }
    for (const r of m.review || []) if (r.key === oldKey) r.key = newKey;
    try { c.updateMessageBlock?.(index, msg); } catch (e) { console.warn('[Continuum Next] could not redraw the message', e); }
    invalidate();
    if (typeof c.saveChat === 'function') await c.saveChat();
    return newKey;
}

export function setTurn(index, data) {
    const m = meta();
    const msg = (ctx().chat || [])[index];
    if (!m || !msg) return;
    stampKeys(ctx().chat);
    const key = messageKey(msg);
    const prev = m.turns[key];
    // Keep hand edits and button actions; replace only automatic ops. A new swipe takes those of the
    // version it replaced (v0.70.3).
    let kept = prev ? prev.ops.filter(o => o.src !== 'model') : swipeHandOps(m.turns, msg);
    const live = liveKeys();
    // v0.81.1: a regenerated reply takes the fixes of the one it replaced.
    if (!prev && !kept.length) kept = regenHandOps(m.turns, index, live);
    m.turns[key] = { ...data, ops: [...(data.ops || []), ...kept], at: Date.now(), idx: index };
    prune(m.turns, live);
    invalidate();
}

/** Keys of every message and every swipe in the chat. */
function liveKeys() {
    const keys = new Set();
    for (const msg of ctx().chat || []) {
        keys.add(messageKey(msg));
        if (Array.isArray(msg.swipes)) for (const text of msg.swipes) keys.add(messageKey({ ...msg, mes: text }));
    }
    return keys;
}

/** v0.76.1: the player's fixes on replies that were deleted or regenerated (see lostHandOps). */
export function lostFixes() {
    const m = meta();
    return m ? lostHandOps(m.turns ?? {}, liveKeys()) : [];
}

/** Put a lost reply's fixes back, on the latest message; the lost reply is then dismissed. */
export async function restoreLost(i) {
    const e = lostFixes()[i];
    if (!e) return { applied: 0, rejected: [] };
    const r = await commitOps(e.ops.map(({ src, _src, ...o }) => o), 'user');
    if (r.applied) { for (const k of e.keys) if (meta().turns[k]) meta().turns[k].dismissed = true; await save(); }
    return r;
}

export async function dismissLost(i) {
    const e = lostFixes()[i];
    if (!e) return;
    for (const k of e.keys) if (meta().turns[k]) meta().turns[k].dismissed = true;
    await save();
}

export function turnFor(index) {
    const m = meta();
    const msg = (ctx().chat || [])[index];
    if (!m || !msg) return null;
    return m.turns[messageKey(msg)] ?? null;
}

/** Move non-automatic ops from an old message key to the message's new key (after an edit). */
export function migrateTurn(oldKey, index) {
    const m = meta();
    const msg = (ctx().chat || [])[index];
    if (!m || !msg || !oldKey) return false;
    stampKeys(ctx().chat);
    const newKey = messageKey(msg);
    if (newKey === oldKey || !m.turns[oldKey]) return false;
    const keep = m.turns[oldKey].ops.filter(o => o.src !== 'model');
    if (!keep.length) return false;
    const t = (m.turns[newKey] ??= { ops: [], at: Date.now() });
    t.ops.push(...keep);
    invalidate();
    return true;
}
