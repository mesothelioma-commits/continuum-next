// v0.99.45: an income split: bills first, then shares out; the rest stays as the account's own share.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { billReserve } from '../src/state/split.js';
import { payPlan } from '../app/skip.mjs';

function world() {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'sp', title: 'SP', version: '1.0.0',
        start: { time: '2026-11-06T12:00', ops: [
            { op: 'place.add', name: 'Harbor View' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
            { op: 'char.add', name: 'Robin Hale', location: 'Harbor View' },
            { op: 'account.add', id: 'sam', name: 'Sam checking', owner: 'Sam Carter', cents: 0 },
            { op: 'account.add', id: 'robin', name: 'Robin checking', owner: 'Robin Hale', cents: 0 },
            { op: 'account.add', id: 'biz', name: 'Business', cents: 1000000 },
            { op: 'debt.set', debt: 'Rent', cents: 0 },
            { op: 'bill.set', name: 'Rent', cents: 250000, day: 19, hour: 17, debt: 'rent', noticeDays: 7 },
            { op: 'bill.set', name: 'Internet', cents: 8000, day: 31, hour: 17 },
            { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'x', priceCents: 1000, payoutAccount: 'biz', holdHours: 0, settleHour: 9 },
        ] },
    });
}
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };
const no = (s, op, src = 'user') => assert.equal(applyOp(s, op, { src }).ok, false, `${op.op} should fail`);
const SPLIT = { op: 'money.split', account: 'Business', shares: [{ to: 'Sam checking', pct: 40 }, { to: 'Robin checking', pct: 40 }] };

test('v0.99.45: money.split is by hand, checks its shares; setting it shares out what is there beyond the bills', () => {
    const s = world();
    no(s, SPLIT, 'model');
    no(s, { ...SPLIT, shares: [{ to: 'Business', pct: 40 }] });
    no(s, { ...SPLIT, shares: [{ to: 'Sam checking', pct: 60 }, { to: 'Robin checking', pct: 50 }] });
    assert.equal(billReserve(s, 31), 258000, 'rent on the 19th + internet on the 30th');
    ok(s, SPLIT);
    // $10,000 − $2,580 reserve = $7,420: 40% each = $2,968; 20% = $1,484 kept.
    assert.equal(s.accounts.sam.cents, 296800);
    assert.equal(s.accounts.robin.cents, 296800);
    assert.equal(s.accounts.biz.cents, 258000 + 148400);
    assert.equal(s.splits.biz.kept, 148400);
    assert.match(renderPrompt(s, { budget: 30000 }).text, /Income split \(their own rule, done automatically\): money landing in Business first covers the next 31 days of bills, then 40% to Sam checking, 40% to Robin checking, 20% stays in Business\./);
});

test('v0.99.45: a payout landing is split as it lands; the kept share is never split again; spending eats it first', () => {
    const s = world();
    ok(s, SPLIT);
    ok(s, { op: 'sale.record', outlet: 'Starlight', count: 1, priceCents: 100000 });
    const before = { sam: s.accounts.sam.cents, kept: s.splits.biz.kept };
    ok(s, { op: 'clock.advance', minutes: 24 * 60 });
    const net = s.ledger.find(l => /Starlight payout/.test(l.memo)).cents;
    assert.ok(net > 0);
    assert.ok(Math.abs(s.accounts.sam.cents - before.sam - Math.floor(net * 0.4)) <= 1, 'Sam got 40% of the payout');
    assert.ok(s.ledger.some(l => /Split: 40% to Robin checking/.test(l.memo)));
    // Spending from the business comes out of its kept share, not the bill money.
    const kept = s.splits.biz.kept;
    ok(s, { op: 'money.tx', account: 'Business', cents: -50000, memo: 'Ring light' });
    ok(s, { op: 'sale.record', outlet: 'Starlight', count: 1, priceCents: 1000 });
    ok(s, { op: 'clock.advance', minutes: 24 * 60 });
    assert.ok(s.splits.biz.kept < kept + 1000);
    ok(s, { op: 'money.split', account: 'Business', off: true });
    assert.equal(s.splits.biz, undefined);
});

test('v0.99.45: Skip ahead pays bills from the split account first', () => {
    const s = world();
    ok(s, SPLIT);
    ok(s, { op: 'money.tx', account: 'Sam checking', cents: 900000 });
    ok(s, { op: 'clock.set', time: '2026-11-13T12:00' });
    const p = payPlan(s, '2026-11-20T00:00:00').find(x => x.d?.id === 'rent');
    assert.equal(p.from, 'Business');
});

test('v0.99.77: money put into a split account by hand is its own; the next payout shares only the payout', () => {
    const s = world();
    ok(s, SPLIT);
    ok(s, { op: 'money.tx', account: 'Business', cents: 26000000, memo: 'House sale' });
    const sam = s.accounts.sam.cents;
    ok(s, { op: 'sale.record', outlet: 'Starlight', count: 1, priceCents: 1000 });
    ok(s, { op: 'clock.advance', minutes: 48 * 60 });
    const net = s.ledger.filter(l => /Starlight payout/.test(l.memo)).reduce((t, l) => t + l.cents, 0);
    assert.ok(net > 0);
    assert.ok(s.accounts.sam.cents - sam <= Math.ceil(net * 0.4), 'Sam got 40% of the payout only, none of the sale');
    assert.ok(s.accounts.biz.cents >= 26000000 - 1, 'the sale stays in Business');
});
