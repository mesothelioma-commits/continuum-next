// Pop-ups for the player when fan messages, tips, requests or counter-offer answers arrive.
// Items replay identically on swipes and edits, so ids already shown are not shown again.

import { CALL_KINDS, REQUEST_KINDS, usd } from '../state/fans.js';

const seen = new Map(); // chat id -> Set of message ids

export function notifyFans(chatId, state) {
    if (!chatId || !state) return;
    const outs = Object.values(state.outlets ?? {}).filter(o => o.fans);
    const ids = outs.flatMap(o => (o.inbox ?? []).map(m => [o, m]));
    let known = seen.get(chatId);
    if (!known) { seen.set(chatId, new Set(ids.map(([, m]) => m.id))); return; }
    const fresh = ids.filter(([, m]) => !known.has(m.id) && !m.read);
    for (const [, m] of ids) known.add(m.id);
    const toast = globalThis.toastr;
    if (!toast || !fresh.length) return;
    const shown = fresh.slice(-4);
    for (const [o, m] of shown) {
        const what = m.kind === 'tip' ? `💸 Tip ${usd(m.tipCents)} from ${m.user}`
            : m.req ? `${m.req.kind === 'meet' ? '🤝' : CALL_KINDS.includes(m.req.kind) ? '📞' : '🎬'} ${REQUEST_KINDS[m.req.kind]} request from ${m.user}: ${usd(m.req.priceCents)}`
                : `✉️ ${m.user}`;
        toast.info(m.text.length > 140 ? m.text.slice(0, 137) + '…' : m.text, `${o.name}: ${what}`, { timeOut: 9000 });
    }
    if (fresh.length > shown.length) toast.info(`${fresh.length - shown.length} more in the inbox`, 'Fans');
}
