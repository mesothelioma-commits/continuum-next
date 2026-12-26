// Autopilot writer (v0.99.73): after each reply, does what the fan page's autopilot is set to do
// (src/state/autopilot.js): requests, promos and bills as plain ops, then, every few story hours,
// a few comment and message replies in the creators' voices. Saved as the player's ops, with one
// log line so the phone and the story know what was done. Never blocks the story.
import { ctx, current, commitOps } from './store.js';
import { autopilotOf, autopilotPlan, crewNote, goOps, repliesDue, running } from './state/autopilot.js';

const usd = c => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
import { owedNow, spendable } from './dashboard.js';
import { diffMinutes } from './clock.js';
import { autoReply } from './fanwriter.js';
import { replyBacklog, replyBatch } from './state/fantext.js';
import { host } from './host.js';

let busy = false;
const generating = () => { const sp = ctx().streamingProcessor; return !!(sp && !sp.isFinished); };

/** Bills due by now: the minimum (or all), from the account that holds the bill money, else the richest that covers it. */
export function billsDue(s) {
    const out = [], now = s.clock.now;
    const left = Object.fromEntries(Object.values(s.accounts ?? {}).filter(a => spendable(s, a)).map(a => [a.id, a.cents]));
    for (const d of Object.values(s.debts ?? {})) {
        const owe = owedNow(d);
        if (!(owe > 0) || !d.due || diffMinutes(now, d.due) > 0) continue;
        const from = Object.entries(left).sort((a, b) => (s.splits?.[b[0]] ? 1 : 0) - (s.splits?.[a[0]] ? 1 : 0) || b[1] - a[1]).find(([, c]) => c >= owe);
        if (!from) continue;
        left[from[0]] -= owe;
        out.push({ name: d.name, owe, from: s.accounts[from[0]].name, ops: [
            { op: 'money.tx', account: from[0], cents: -owe, memo: `Paid ${String(d.name).toLowerCase()}` },
            { op: 'debt.set', debt: d.id, cents: d.cents - owe },
        ] });
    }
    return out;
}

export async function writeAutopilot() {
    const s = current()?.state;
    if (!s || busy || !autopilotOf(s).on || autopilotOf(s).paused || generating()) return 0;
    busy = true;
    try {
        let done = 0;
        const st = () => current()?.state ?? s;
        // The reply just written was given today's report for the crew member to mention: once a day.
        if (crewNote(st())) await commitOps([{ op: 'autopilot.set', mentioned: true }], 'user');
        const { go, add, drop } = autopilotPlan(st());
        if (drop.length) await commitOps([{ op: 'autopilot.set', drop }], 'user');
        // Each item on its own, so one that no longer fits (done by hand meanwhile) does not stop the rest.
        for (const item of go) {
            const r = await commitOps(item.ops, 'user');
            await commitOps([{ op: 'autopilot.set', drop: item.id, ...(r.applied && !r.rejected.length ? { log: goOps(item).at(-1).log, ...(item.tally ? { tally: item.tally } : {}) } : {}) }], 'user');
            if (r.applied && !r.rejected.length) done++;
        }
        if (add.length) await commitOps([{ op: 'autopilot.set', queue: add }], 'user');
        if (running(st(), 'bills')) for (const b of billsDue(st())) {
            const r = await commitOps(b.ops, 'user');
            if (!r.rejected.length) { await commitOps([{ op: 'autopilot.set', log: `paid ${String(b.name).toLowerCase()} (${usd(b.owe)}) from ${b.from}`, tally: { bills: 1, billCents: b.owe } }], 'user'); done++; }
        }
        const waiting = { comments: replyBacklog(st(), 'comments'), messages: replyBacklog(st(), 'messages') };
        if (repliesDue(st(), Math.max(waiting.comments, waiting.messages))) {
            const c = await autoReply({ n: replyBatch(waiting.comments) }).catch(() => ({ done: 0 }));
            const m = await autoReply({ n: replyBatch(waiting.messages), what: 'messages' }).catch(() => ({ done: 0 }));
            const line = [c.done ? `answered ${c.done} comment${c.done === 1 ? '' : 's'}` : '', m.done ? `answered ${m.done} fan message${m.done === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ');
            await commitOps([{ op: 'autopilot.set', replied: true, ...(line ? { log: line, tally: { comments: c.done ?? 0, messages: m.done ?? 0 } } : {}) }], 'user');
            done += (c.done ?? 0) + (m.done ?? 0);
        }
        if (done || add.length) host().changed();
        return done;
    } finally {
        busy = false;
    }
}
