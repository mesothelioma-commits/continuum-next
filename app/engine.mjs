// The engine on the server: a chat's state from its saved base, packs and turns, as the extension
// derives it (src/store.js derived()), with replay points kept in the database so a long chat
// opens without replaying every message.
import { derive } from '../src/state/history.js';
import { applyOp } from '../src/state/ops.js';
import { withChatPacks } from '../src/packs.js';
import { applyFanText } from '../src/state/fantext.js';
import { DEFAULT_SETTINGS, META_KEY } from '../src/store.js';
import * as dash from '../src/dashboard.js';

/** The engine's record in a chat's metadata, or null when Continuum is off in it. */
export function engineMeta(header) {
    const m = header?.chat_metadata?.[META_KEY];
    return m && typeof m === 'object' && m.enabled ? m : null;
}

/**
 * State after `messages`. `cache` is the replay-point object derive() fills (or {}); it is
 * changed in place, so the caller can save it. Shared world history and written-up news are
 * not loaded on the server yet: chats that share a world replay without the other stories.
 */
export function deriveChat(header, messages, cache = {}, { maxAdvanceMinutes = DEFAULT_SETTINGS.maxAdvanceMinutes } = {}) {
    const m = engineMeta(header);
    if (!m) return null;
    const base = withChatPacks(m.base, m.packs, (s, op) => applyOp(s, op, { src: 'campaign' }));
    const result = derive(base, messages, m.turns, { maxAdvanceMinutes }, { chatId: header.chat_id ?? null, cache });
    applyFanText(result.state, m.fanText);
    return result;
}

/** Keep the newest few replay points: a reply, a regenerate or an edit near the end replays little. */
export function trimCache(cache, keep = 3) {
    if (!cache?.points) return cache;
    return { root: cache.root, points: cache.points.slice(-keep) };
}

/** What the screens show about the state now (the dashboard's models; pure functions of the state). */
export function overview(state, messages) {
    const at = (fn, ...a) => { try { return fn(state, ...a); } catch { return null; } };
    return {
        clock: state.clock?.now ?? null,
        scene: at(dash.sceneModel),
        next: at(dash.nextModel),
        objective: at(dash.objectiveModel),
        money: at(dash.moneyModel),
        needs: at(dash.needsModel),
        today: at(dash.todayModel),
        people: at(dash.portraitPeople),
        latest: (() => { try { return dash.latestModel(messages); } catch { return null; } })(),
    };
}
