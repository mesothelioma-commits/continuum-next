// Income split (v0.99.45): money landing in a shared account (a channel's payouts, cash from a
// meetup) first covers the bills coming up, then is shared out by percentage; what is left over
// stays as the account's own share. Set by hand only (money.split); runs whenever money lands there.

import { addMinutes, diffMinutes } from '../clock.js';
import { fail, lookup } from './model.js';

const owed = d => (d.min > 0 ? Math.min(d.min, d.cents) : d.cents);

export const SPLIT_OPS = {
    /** { account, shares: [{ to, pct }], reserveDays? (31), off? } — the rest of each sum stays in `account`. */
    'money.split'(s, op, ctx) {
        if (ctx?.src === 'model') fail('An income split is set by hand');
        const id = lookup(s.accounts ?? {}, op.account) ?? fail(`Unknown account "${op.account}"`);
        if (op.off) { delete s.splits?.[id]; return; }
        const shares = [].concat(op.shares ?? []).map(x => {
            const to = lookup(s.accounts ?? {}, x?.to) ?? fail(`Unknown account "${x?.to}"`);
            if (to === id) fail('A share cannot go back into the same account');
            const pct = Number(x.pct);
            if (!(pct > 0 && pct <= 100)) fail('pct must be 1–100');
            return { to, pct };
        });
        if (!shares.length) fail('Give at least one share');
        if (new Set(shares.map(x => x.to)).size !== shares.length) fail('Each account once');
        if (shares.reduce((a, x) => a + x.pct, 0) > 100) fail('The shares add up to more than 100%');
        const days = op.reserveDays == null ? 31 : Math.round(Number(op.reserveDays));
        if (!(days >= 0 && days <= 90)) fail('reserveDays must be 0–90');
        const had = s.splits?.[id];
        (s.splits ??= {})[id] = { account: id, shares, reserveDays: days, kept: had?.kept ?? 0, at: s.clock.now };
        runSplit(s, id);
    },
};

/** What the bills coming up need: bills already arrived and unpaid, plus each bill due within `days`. */
export function billReserve(s, days, now = s.clock.now) {
    const until = addMinutes(now, days * 24 * 60);
    let sum = 0;
    for (const d of Object.values(s.debts ?? {})) if (d.due && owed(d) > 0) sum += owed(d);
    for (const b of Object.values(s.bills ?? {})) if (b.next && diffMinutes(b.next, until) >= 0 && b.cents > 0) sum += b.cents;
    return sum;
}

/**
 * Share out what an account holds beyond the coming bills and its own kept share. Moves money with
 * ledger lines; the account's share (the rest) is remembered as kept, so it is never split again.
 * Spending from the account comes out of the kept share first.
 */
export function runSplit(s, accountId) {
    const sp = s.splits?.[accountId];
    const a = s.accounts?.[accountId];
    if (!sp || !a) return null;
    const reserve = billReserve(s, sp.reserveDays);
    sp.kept = Math.max(0, Math.min(sp.kept, a.cents - reserve));
    const extra = a.cents - reserve - sp.kept;
    if (extra < 100) return null;
    const moved = [];
    for (const x of sp.shares) {
        if (!s.accounts[x.to]) continue;
        const c = Math.floor((extra * x.pct) / 100);
        if (c <= 0) continue;
        move(s, accountId, -c, `Split: ${x.pct}% to ${s.accounts[x.to].name}`);
        move(s, x.to, c, `Split: ${x.pct}% from ${a.name}`);
        moved.push({ to: x.to, cents: c });
    }
    sp.kept += extra - moved.reduce((t, m) => t + m.cents, 0);
    sp.last = { at: s.clock.now, extra, reserve, moved };
    return sp.last;
}

function move(s, id, cents, memo) {
    s.accounts[id].cents += cents;
    (s.ledger ??= []).push({ at: s.clock.now, account: id, cents, memo });
    if (s.ledger.length > 300) s.ledger.splice(0, s.ledger.length - 300);
}

/** A line for the prompt: how money from the account is shared out. */
export function splitLines(s) {
    return Object.values(s.splits ?? {}).filter(sp => s.accounts?.[sp.account]).map(sp => {
        const rest = 100 - sp.shares.reduce((a, x) => a + x.pct, 0);
        const parts = sp.shares.map(x => `${x.pct}% to ${s.accounts[x.to]?.name ?? x.to}`).concat(rest > 0 ? [`${rest}% stays in ${s.accounts[sp.account].name}`] : []);
        return `- Income split (their own rule, done automatically): money landing in ${s.accounts[sp.account].name} first covers the next ${sp.reserveDays} days of bills, then ${parts.join(', ')}.`;
    });
}
