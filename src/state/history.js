// Story state is never stored directly. It is derived:
//   state = base + ops of every message currently in the chat, in order.
// Ops are keyed by a hash of each message's content, so swipes, edits,
// deletions and branches all "just work": whatever is in the chat right now
// determines the state, and switching back to an old swipe restores its ops.

import { applyOp, DEFAULT_LIMITS } from './ops.js';
import { runRules } from '../rules.js';
import { physicalPass } from './physical.js';
import { knowledgePass } from './knowledge.js';
import { bedPass } from './bed.js';
import { cameraPass } from './media.js';
import { encounterPass } from './encounters.js';
import { arrivalPass } from './arrivals.js';
import { shootPass } from './shoot.js';
import { OPS } from './ops.js';
import { aheadOf, catchUp, entryId, pendingEntries, publicPart } from './world.js';

/** cyrb53: small, fast, stable string hash. */
export { hash } from './hash.js';
import { hash } from './hash.js';

/** Identity of a chat message's current content (the visible swipe). */
/** Is this chat message a generated picture rather than story text? */
export function isImageMessage(msg) {
    const media = msg?.extra?.media;
    if (!Array.isArray(media) || !media.length) return false;
    if (!media.every(x => x?.source === 'generated')) return false;
    const text = String(msg.mes ?? '').trim();
    return !text || media.some(x => x?.title && (text === String(x.title).trim() || text.includes(String(x.title).trim())));
}

/** Messages that are not part of the story: system notes and generated pictures. */
export const offStory = msg => !msg || !!msg.is_system || isImageMessage(msg);

export function messageKey(msg) {
    if (!msg) return null;
    const base = hash(`${msg.is_user ? 'u' : msg.is_system ? 's' : 'a'}|${msg.name ?? ''}|${msg.mes ?? ''}`);
    return msg.extra?.cnDup ? `${base}~${msg.extra.cnDup}` : base;
}

/**
 * v0.99.92 (audit REPLAY-001): a message that repeats an earlier one word for word ("Continue", the same
 * line sent twice) gets its own key. The key is the text's, so both shared one turn: what was recorded
 * for one happened twice, and deleting one took the other's away. The later copy is marked (extra.cnDup,
 * saved with the message), so its key stays its own even if the earlier copy is edited or deleted.
 * The first copy keeps its old key, so chats saved before keep their turns. Returns how many were marked.
 */
export function stampKeys(chat) {
    const seen = new Set();
    let marked = 0;
    for (const msg of chat ?? []) {
        if (!msg) continue;
        let k = messageKey(msg);
        if (seen.has(k)) {
            let n = (msg.extra?.cnDup ?? 1) + 1;
            const base = messageKey({ ...msg, extra: { ...(msg.extra ?? {}), cnDup: 0 } });
            while (seen.has(`${base}~${n}`)) n++;
            (msg.extra ??= {}).cnDup = n;
            k = `${base}~${n}`;
            marked++;
        }
        seen.add(k);
    }
    return marked;
}

export function clone(x) {
    return typeof structuredClone === 'function' ? structuredClone(x) : JSON.parse(JSON.stringify(x));
}

/**
 * Replay ops over a base state.
 * @param base      starting state (not mutated)
 * @param chat      array of SillyTavern messages
 * @param turns     { [messageKey]: { ops: [{...op, src}] } }
 * @returns { state, rows: [{index, key, applied, conflicts:[{op, reason}]}] }
 */
export function derive(base, chat, turns, limits = DEFAULT_LIMITS, { world = null, chatId = null, cache = null } = {}) {
    // Shared world history: other stories' changes arrive when this story's clock reaches them.
    let queue = world ? pendingEntries(world, chatId) : [];
    const apply = (s, op, o) => applyOp(s, op, { ...o, limits });
    // Snapshots (see deriveCache): the state after a message only depends on the starting state,
    // the world's entries, the limit and every message up to it with its ops. Each message's
    // fingerprint chains all of that, so a snapshot whose fingerprint still matches is exactly
    // what a full replay would produce there, and the replay goes on from it.
    stampKeys(chat); // v0.99.92: repeated messages keep keys of their own (see stampKeys)
    const keys = [], chain = [];
    let start = 0, state = null, rows = [];
    if (cache) {
        const root = hash(`${hash(JSON.stringify(base))}|${limits?.maxAdvanceMinutes}|${chatId}|${queue.map(e => `${e.id}:${e.at}:${e.status ?? ''}:${e.chat ?? ''}:${e.campaign ?? ''}:${e.recordedAt ?? ''}`).join(',')}`);
        if (cache.root !== root) { cache.root = root; cache.points = []; }
        let sig = root;
        for (let i = 0; i < chat.length; i++) {
            const msg = chat[i];
            if (offStory(msg)) { chain.push(sig); keys.push(null); continue; }
            const key = messageKey(msg);
            const turn = turns?.[key];
            sig = hash(`${sig}|${i}|${key}|${turn ? (turn.ops?.length ? JSON.stringify(turn.ops) : '0') : '-'}`);
            chain.push(sig); keys.push(key);
        }
        const hit = [...cache.points].reverse().find(p => p.i < chat.length && chain[p.i] === p.sig);
        if (hit) {
            state = clone(hit.state);
            rows = hit.rows.slice();
            start = hit.i + 1;
            queue = queue.filter(e => !state.worldSeen?.[e.id]);
        }
    }
    if (!state) {
        state = clone(base);
        if (queue.length) catchUp(state, queue, apply);
        // A scene summary from before v0.12.1 has no time: it dates from the starting state.
        if (state.scene?.summary && !state.scene.summaryAt) state.scene.summaryAt = state.clock.now;
    }
    const last = chat.length - 1;
    const keep = i => {
        if (!cache) return;
        // Every 50 messages (the newest ten of those), and the last two: a new reply or a swipe
        // of the last one replays one message; an edit further back replays from the one before it.
        const every = i => i % 50 === 49;
        if (!every(i) && i < last - 1) return;
        if (cache.points.some(p => p.i === i && p.sig === chain[i])) return;
        cache.points = cache.points.filter(p => p.i !== i && (every(p.i) || p.i >= last - 3));
        cache.points.push({ i, sig: chain[i], state: clone(state), rows: rows.slice() });
        cache.points.sort((a, b) => a.i - b.i);
        const marks = cache.points.filter(p => every(p.i) && p.i < last - 3);
        if (marks.length > 10) cache.points = cache.points.filter(p => !marks.slice(0, marks.length - 10).includes(p));
    };
    for (let i = start; i < chat.length; i++) {
        const msg = chat[i];
        if (offStory(msg)) { keep(i); continue; }
        const key = keys[i] ?? messageKey(msg);
        const turn = turns?.[key];
        if (!turn?.ops?.length) {
            rows.push({ index: i, key, applied: 0, conflicts: [], tracked: !!turn, ...rec(state) });
            keep(i);
            continue;
        }
        let applied = 0;
        const conflicts = [], shared = [];
        for (const op of turn.ops) {
            const pub = world || state.campaign?.world ? publicPart(state, op) : null;
            const wid = pub && entryId(key, pub.op);
            // Already here from the world history (a branch or a continued chat): not twice.
            if (wid && state.worldSeen?.[wid]) { applied++; continue; }
            // The time-jump limit guards what tracking may record, not what it already did:
            // lowering it after a time skip must not undo the skip on replay.
            const r = applyOp(state, op, { src: op.src || 'user', limits: { ...limits, maxAdvanceMinutes: Infinity } });
            if (r.ok) {
                applied++;
                if (wid) { (state.worldSeen ??= {})[wid] = 1; shared.push({ id: wid, at: state.clock.now, ...pub }); }
            } else conflicts.push({ op, reason: r.reason });
            // The world catches up as the clock moves, so a later op can use what arrived.
            if (queue.length && r.ok) catchUp(state, queue, apply);
        }
        runRules(state, { limits });
        physicalPass(state);
        bedPass(state);
        knowledgePass(state);
        cameraPass(state);
        encounterPass(state);
        arrivalPass(state);
        shootPass(state, OPS);
        if (queue.length) catchUp(state, queue, apply);
        rows.push({ index: i, key, applied, conflicts, tracked: true, ...rec(state), ...(shared.length ? { world: shared } : {}) });
        keep(i);
    }
    if (world) state.worldAhead = aheadOf(queue);
    return { state, rows };
}

// Which projects are being recorded after a message (for what fans saw in a video).
function rec(state) {
    const on = Object.values(state.projects ?? {}).filter(p => p.recording).map(p => p.id);
    return on.length ? { recording: on, now: state.clock.now } : { now: state.clock.now };
}

/**
 * v0.70.3: what the player did by hand on the other versions (swipes) of a reply: a swipe tells the
 * same moment again, so a shoot started from the director bar or a fix pasted there carries over.
 * Each op once, in the order first done.
 */
export function swipeHandOps(turns, msg) {
    if (!msg || !Array.isArray(msg.swipes) || msg.swipes.length < 2) return [];
    const own = messageKey(msg);
    const seen = new Set(), out = [];
    for (const text of msg.swipes) {
        const k = messageKey({ ...msg, mes: text });
        if (k === own) continue;
        for (const o of turns[k]?.ops ?? []) {
            if (o.src === 'model') continue;
            const id = JSON.stringify(o);
            if (!seen.has(id)) { seen.add(id); out.push(o); }
        }
    }
    return out;
}

/**
 * v0.81.1: a regenerated reply (the old one deleted, a new one in its place, no swipes) keeps the
 * player's hand ops from the newest reply that stood at the same place and is gone now. Without
 * this a fix pasted on a reply was lost when that reply was regenerated.
 */
export function regenHandOps(turns, index, liveKeys) {
    const gone = Object.entries(turns).filter(([k, t]) => !liveKeys.has(k) && t.idx === index && !t.dismissed && (t.ops ?? []).some(o => o.src !== 'model'))
        .sort((a, b) => (b[1].at ?? 0) - (a[1].at ?? 0));
    return gone.length ? gone[0][1].ops.filter(o => o.src !== 'model').map(o => ({ ...o })) : [];
}

/**
 * v0.71.0: the shared-world entries a chat takes in. A chat that is not shared (an old save, a test
 * run, another timeline) leaves out its own campaign's entries: those belong to that campaign's main
 * story, not to this one. Other campaigns' entries still arrive.
 */
export function worldEntriesFor(entries, { shared = true, campaign = '' } = {}) {
    if (!entries || shared || !campaign) return entries;
    return entries.filter(e => e.campaign !== campaign);
}

/** Drop turns for messages that no longer exist anywhere (keeps metadata small). */
/**
 * v0.76.1: the player's own fixes (hand ops, button actions) on replies that are no longer in the
 * chat (deleted or regenerated, not swiped), newest first. An op that a live message already holds,
 * or that a newer lost reply already offers, is left out; a reply whose fixes were dismissed is too.
 * Each entry: { keys, at, idx, ops } (keys: every lost reply that held these ops).
 */
export function lostHandOps(turns, liveKeys) {
    const sig = o => JSON.stringify({ ...o, src: undefined, _src: undefined });
    const held = new Set();
    for (const [k, t] of Object.entries(turns)) if (liveKeys.has(k)) for (const o of t.ops ?? []) held.add(sig(o));
    const out = [];
    const lost = Object.entries(turns).filter(([k, t]) => !liveKeys.has(k) && !t.dismissed && (t.ops ?? []).some(o => o.src !== 'model'))
        .sort((a, b) => (b[1].at ?? 0) - (a[1].at ?? 0));
    for (const [k, t] of lost) {
        const own = t.ops.filter(o => o.src !== 'model');
        const fresh = own.filter(o => !held.has(sig(o)));
        const prev = out.find(e => own.some(o => e.sigs.has(sig(o))));
        // v0.99.92 (audit REPLAY-002): grouped with a newer one only when it has nothing of its own; fixes only it
        // had (an older clock correction) are offered on their own, and dismissing the newer keeps them.
        const unique = prev ? fresh.filter(o => !prev.sigs.has(sig(o))) : fresh;
        if (prev && !unique.length) { prev.keys.push(k); continue; }
        if (!unique.length) continue;
        for (const o of unique) held.add(sig(o));
        out.push({ keys: [k], at: t.at ?? 0, idx: Number.isInteger(t.idx) ? t.idx : null, ops: unique.map(o => ({ ...o })), sigs: new Set(own.map(sig)) });
    }
    return out.map(({ sigs, ...e }) => e);
}

export function prune(turns, keepKeys, maxOrphans = 400) {
    const orphans = Object.keys(turns).filter(k => !keepKeys.has(k));
    if (orphans.length <= maxOrphans) return 0;
    orphans.sort((a, b) => (turns[a].at ?? 0) - (turns[b].at ?? 0));
    const drop = orphans.slice(0, orphans.length - maxOrphans);
    for (const k of drop) delete turns[k];
    return drop.length;
}
