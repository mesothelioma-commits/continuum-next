// Savings and investments (v0.99.56): an account set to grow earns on the 1st of each month.
// Savings pay interest (APY); investments move with a simulated market, the same on every replay
// (each month's move comes from a hash of the account and the month, never Math.random).
// Set by hand only (account.grow).

import { diffMinutes } from '../clock.js';
import { hash } from './hash.js';
import { fail, lookup } from './model.js';

const KINDS = ['savings', 'invest'];

export const GROWTH_OPS = {
    /** { account, kind: 'savings'|'invest'|'off', apy? (savings, % a year, 4), mean? (invest, % a year, 7.5), vol? (invest, % a year, 15) } */
    'account.grow'(s, op, ctx) {
        if (ctx?.src === 'model') fail('How an account grows is set by hand');
        const id = lookup(s.accounts ?? {}, op.account) ?? fail(`Unknown account "${op.account}"`);
        const a = s.accounts[id];
        if (op.kind === 'off') { delete a.growth; return; }
        if (!KINDS.includes(op.kind)) fail('kind must be savings, invest or off');
        const pct = (v, def, lo, hi, name) => {
            const n = v == null ? def : Number(v);
            if (!(Number.isFinite(n) && n >= lo && n <= hi)) fail(`${name} must be ${lo}–${hi}`);
            return n;
        };
        a.growth = op.kind === 'savings'
            ? { kind: 'savings', apy: pct(op.apy, 4, 0, 20, 'apy'), since: s.clock.now, earned: a.growth?.earned ?? 0 }
            : { kind: 'invest', mean: pct(op.mean, 7.5, -20, 30, 'mean'), vol: pct(op.vol, 15, 0, 60, 'vol'), since: s.clock.now, earned: a.growth?.earned ?? 0 };
    },
};

// The 1st of each month at midnight from `from` (exclusive) to `to` (inclusive).
function monthStarts(from, to) {
    const out = [];
    let y = Number(String(from).slice(0, 4)), m = Number(String(from).slice(5, 7));
    for (let n = 0; n < 240; n++) {
        m += 1; if (m > 12) { m = 1; y += 1; }
        const at = `${y}-${String(m).padStart(2, '0')}-01T00:00:00`;
        if (diffMinutes(at, to) < 0) break;
        if (diffMinutes(from, at) > 0) out.push(at);
    }
    return out;
}

// A normal draw from two hashes (Box-Muller), the same for this account and month on every replay.
function draw(key) {
    const u = k => (parseInt(hash(key + k).slice(-8), 36) % 1000000 + 0.5) / 1000000;
    return Math.sqrt(-2 * Math.log(u('|a'))) * Math.cos(2 * Math.PI * u('|b'));
}

/** This month's move for an investment, as a fraction (0.012 = +1.2%). */
export function marketMove(id, month, g) {
    const r = g.mean / 100 / 12 + (g.vol / 100 / Math.sqrt(12)) * draw(`${id}|${month}`);
    return Math.max(-0.25, Math.min(0.25, r));
}

export function runGrowth(s, from, to) {
    const grow = Object.values(s.accounts ?? {}).filter(a => a.growth);
    if (!grow.length) return;
    for (const at of monthStarts(from, to)) {
        const month = at.slice(0, 7);
        for (const a of grow) {
            if (diffMinutes(a.growth.since, at) <= 0 || a.cents <= 0) continue;
            const g = a.growth;
            const rate = g.kind === 'savings' ? g.apy / 100 / 12 : marketMove(a.id, month, g);
            const cents = Math.round(a.cents * rate);
            g.last = { month, pct: Math.round(rate * 10000) / 100, cents };
            if (!cents) continue;
            a.cents += cents;
            g.earned = (g.earned ?? 0) + cents;
            const memo = g.kind === 'savings' ? 'Interest' : `Market ${cents > 0 ? 'gain' : 'loss'} (${rate > 0 ? '+' : ''}${(rate * 100).toFixed(1)}%)`;
            s.ledger.push({ at, account: a.id, cents, memo });
            if (s.ledger.length > 300) s.ledger.splice(0, s.ledger.length - 300);
        }
    }
}

const usd = c => `${c < 0 ? '-' : ''}$${(Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** How a growing account is said: in the prompt, on the phone. */
export function growthText(a) {
    const g = a?.growth;
    if (!g) return '';
    const base = g.kind === 'savings' ? `savings, ${g.apy}% a year, interest on the 1st` : 'investments: moves with the market each month (up most months, sometimes down)';
    const last = g.last ? `; last month ${g.last.cents >= 0 ? '+' : ''}${usd(g.last.cents)}${g.kind === 'invest' ? ` (${g.last.pct > 0 ? '+' : ''}${g.last.pct}%)` : ''}` : '';
    const total = g.earned ? `; ${g.earned >= 0 ? 'earned' : 'down'} ${usd(Math.abs(g.earned))} so far` : '';
    return `${base}${last}${total}`;
}
