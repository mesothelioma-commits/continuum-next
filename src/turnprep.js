// What happens to a chat just before a story reply is written, in any host: the time the
// player's newest message skips goes on the clock first. Called by SillyTavern's generation
// interceptor (index.js) and by the Continuum app's play loop.

import * as store from './store.js';
import { messageKey } from './state/history.js';
import { playerSkip } from './timeskip.js';
import { host } from './host.js';

/**
 * v0.93: time the player's newest message skips ("the movie is over", "two hours later") is put on
 * the clock before the reply is written, recorded on that message, so what happened meanwhile
 * (fans, texts, routines) exists when a character looks. Once per message: a regenerate or a swipe
 * finds it there, and a skip removed by hand is not put back.
 */
export async function autoSkip(chat) {
    if (store.settings().autoSkip === false) return;
    const last = [...chat].reverse().find(x => !x.is_system);
    if (!last?.is_user) return;
    const live = store.ctx().chat || [];
    let idx = live.lastIndexOf(last);
    if (idx < 0) { const k = messageKey(last); idx = live.map(messageKey).lastIndexOf(k); }
    if (idx < 0) return;
    const m = store.meta();
    const key = messageKey(live[idx]);
    const t = m?.turns?.[key];
    if (!m || t?.skipChecked || (t?.ops ?? []).some(o => o.op === 'clock.advance' || o.op === 'clock.set')) return;
    const sk = playerSkip(live[idx].mes);
    if (sk) {
        // Half an hour or more away from it sets a fan conversation on the table down.
        const focus = Object.values(store.current()?.state?.outlets ?? {}).some(o => o.fans?.focus?.length);
        const r = await store.commitOps([{ op: 'clock.advance', minutes: sk.minutes, auto: 'skip', why: sk.why }, ...(focus && sk.minutes >= 30 ? [{ op: 'fans.focus', clear: true }] : [])], 'user', idx);
        if (r.applied && (store.settings().toasts)) host().notify('info', `Clock moved ${sk.minutes >= 60 ? `${Math.round(sk.minutes / 6) / 10} h` : `${sk.minutes} min`} for your message (${sk.why}). If that's wrong, set the time in the panel.`);
    }
    const turn = (m.turns[key] ??= { ops: [], at: Date.now(), idx });
    turn.skipChecked = true;
    await store.save();
}
