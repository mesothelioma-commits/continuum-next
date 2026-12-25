// v0.99.56: savings earn interest and investments move with a simulated market on the 1st of each month.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { spendable } from '../src/dashboard.js';
import { marketMove } from '../src/state/growth.js';

function world() {
    return buildBase({ format: CAMPAIGN_FORMAT, id: 'gr', title: 'GR', version: '1.0.0', start: { time: '2026-11-07T10:00', ops: [
        { op: 'place.add', name: 'Harbor View', kind: 'apartment' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
        { op: 'account.add', id: 'biz', name: 'Business', cents: 100000 },
        { op: 'account.add', id: 'save', name: 'Joint savings', cents: 1000000 },
        { op: 'account.add', id: 'inv', name: 'Joint investments', cents: 1000000 },
    ] } });
}
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); };

test('v0.99.56: savings pay interest and investments move on the 1st; set by hand only', () => {
    const s = world();
    assert.equal(applyOp(s, { op: 'account.grow', account: 'save', kind: 'savings' }, { src: 'model' }).ok, false);
    ok(s, { op: 'account.grow', account: 'save', kind: 'savings', apy: 4 });
    ok(s, { op: 'account.grow', account: 'inv', kind: 'invest' });
    ok(s, { op: 'clock.advance', minutes: 60 * 24 * 30 });   // past Dec 1
    assert.equal(s.accounts.save.cents, 1000000 + Math.round(1000000 * 0.04 / 12));
    const move = marketMove('inv', '2026-12', s.accounts.inv.growth);
    assert.equal(s.accounts.inv.cents, 1000000 + Math.round(1000000 * move));
    assert.equal(s.accounts.biz.cents, 100000, 'other accounts untouched');
    assert.ok(s.ledger.some(l => l.account === 'save' && l.memo === 'Interest'));
    // The same on every replay; most months are up, about 7.5% a year on average.
    assert.equal(marketMove('inv', '2026-12', s.accounts.inv.growth), move);
    const moves = Array.from({ length: 600 }, (_, i) => marketMove('inv', `m${i}`, { mean: 7.5, vol: 15 }));
    const avg = moves.reduce((a, x) => a + x, 0) / moves.length * 12;
    assert.ok(avg > 0.03 && avg < 0.12, `average a year ${avg}`);
    assert.ok(moves.filter(x => x > 0).length > 300 && moves.some(x => x < 0));
    // Never spent on bills; the prompt says what they are.
    assert.equal(spendable(s, s.accounts.save), false);
    assert.equal(spendable(s, s.accounts.biz), true);
    const p = renderPrompt(s, { budget: 20000 }).text;
    assert.match(p, /Joint savings: \$10,033\.33 \(savings, 4% a year, interest on the 1st; last month \+\$33\.33/);
    assert.match(p, /Joint investments: [^\n]*moves with the market/);
    ok(s, { op: 'account.grow', account: 'save', kind: 'off' });
    assert.equal(s.accounts.save.growth, undefined);
});
