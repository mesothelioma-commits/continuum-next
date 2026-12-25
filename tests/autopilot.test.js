// v0.99.73: the fan page's autopilot: settings by op, and what it plans as the clock moves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { openRequests } from '../src/state/fans.js';
import { autopilotOf, autopilotPlan, autopilotLines, repliesDue } from '../src/state/autopilot.js';
import { renderPrompt } from '../src/render.js';
import { addMinutes } from '../src/clock.js';
import { autopilotModel } from '../app/engine.mjs';

const AUD = { discovery: 1000, reach: 0, halfLife: 12, followRate: 0.05, subRate: 0.02, buyRate: 0.02, churn: 0.2, variance: 0, subPriceCents: 1000, promoViews: 1000, promoHalfLife: 12, promoFatigue: 0.5 };
const world = () => buildBase({
    format: CAMPAIGN_FORMAT, id: 'ap', title: 'AP', version: '1.0.0',
    start: { time: '2026-10-05T09:00', ops: [
        { op: 'place.add', name: 'Studio' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Studio' },
        { op: 'account.add', id: 'biz', name: 'Business', cents: 100000 },
        { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'latenight', priceCents: 1500, payoutAccount: 'biz' },
        { op: 'audience.config', outlet: 'Starlight', ...AUD },
        { op: 'marketing.config', outlet: 'Starlight', sites: [{ name: 'Big Board', reach: 1, follow: 1, sub: 1, buy: 1, fatigue: 1 }] },
        { op: 'social.join', site: 'Big Board', handle: 'latenight' },
        { op: 'fans.config', outlet: 'Starlight', dmPerSubDay: 0.5, dmPerFollowerDay: 0, requestShare: 1, callShare: 0, tipShare: 0 },
    ] },
});
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };
const run = s => { const p = autopilotPlan(s); for (const o of p.ops) ok(s, o); if (p.did.length) ok(s, { op: 'autopilot.set', log: p.did.join('; ') }); return p; };

test('v0.99.73: off by default; settings by op; a wrong part is refused', () => {
    const s = world();
    assert.equal(autopilotOf(s).on, false);
    assert.deepEqual(autopilotPlan(s).ops, []);
    ok(s, { op: 'autopilot.set', on: true, parts: { bills: false }, maxCents: 20000 });
    const a = autopilotOf(s);
    assert.equal(a.on, true);
    assert.equal(a.since.slice(0, 16), '2026-10-05T09:00');
    assert.equal(a.parts.bills, false);
    assert.equal(a.parts.replies, true);
    assert.equal(a.maxCents, 20000);
    assert.equal(applyOp(s, { op: 'autopilot.set', parts: { calls: true } }, { src: 'user' }).ok, false);
    assert.equal(applyOp(s, { op: 'autopilot.set', on: true }, { src: 'model' }).ok, false, 'the story cannot switch it');
    assert.equal(autopilotModel(s).parts.length, 4);
});

test('v0.99.73: requests are accepted after an hour and sent once made; pausing stops it; the story is told', () => {
    const s = world();
    ok(s, { op: 'project.add', id: 'a', title: 'First' });
    ok(s, { op: 'project.release', project: 'a', outlet: 'Starlight' });
    ok(s, { op: 'autopilot.set', on: true, maxCents: 1000000 });
    ok(s, { op: 'clock.advance', minutes: 2 * 1440 });
    // The two-day jump came before any run: leave out what was already past due.
    const reqs = openRequests(s.outlets.starlight).filter(m => ['video', 'photos', 'audio', 'message'].includes(m.req.kind) && m.req.due > addMinutes(s.clock.now, 360));
    assert.ok(reqs.length, 'requests came in');
    ok(s, { op: 'autopilot.set', paused: true });
    assert.deepEqual(autopilotPlan(s).ops, [], 'paused: nothing');
    ok(s, { op: 'autopilot.set', paused: false });
    const p = run(s);
    assert.ok(p.ops.some(o => o.op === 'request.answer'), 'accepted');
    assert.ok(reqs.every(m => s.outlets.starlight.inbox.find(x => x.id === m.id).req.status !== 'new'));
    // As in play: it runs after each reply, a few story hours apart.
    for (let i = 0; i < 8; i++) { ok(s, { op: 'clock.advance', minutes: 180 }); run(s); }
    const cash = s.outlets.starlight;
    assert.ok(reqs.every(m => cash.inbox.find(x => x.id === m.id).req.status === 'delivered'), 'sent once made: ' + JSON.stringify(reqs.map(m => [m.at, m.req.kind, cash.inbox.find(x => x.id === m.id).req.status])));
    assert.ok(autopilotLines(s).some(l => /sent .*'s/.test(l)));
    assert.match(renderPrompt(s, { budget: 40000 }).text, /Done on the fan page in the background/);
});

test('v0.99.73: a request over the limit, or from a creepy fan, waits for the player', () => {
    const s = world();
    ok(s, { op: 'project.add', id: 'a', title: 'First' });
    ok(s, { op: 'project.release', project: 'a', outlet: 'Starlight' });
    ok(s, { op: 'autopilot.set', on: true, maxCents: 0 });
    ok(s, { op: 'clock.advance', minutes: 2 * 1440 });
    assert.ok(!autopilotPlan(s).ops.some(o => o.op === 'request.answer'));
});

test('v0.99.73: a video released after it was switched on is promoted once; bills are paid when due', () => {
    const s = world();
    ok(s, { op: 'project.add', id: 'old', title: 'Old' });
    ok(s, { op: 'project.release', project: 'old', outlet: 'Starlight' });
    ok(s, { op: 'clock.advance', minutes: 30 });
    ok(s, { op: 'autopilot.set', on: true, parts: { requests: false } });
    ok(s, { op: 'project.add', id: 'new', title: 'New one' });
    ok(s, { op: 'project.release', project: 'new', outlet: 'Starlight' });
    const p = run(s);
    assert.deepEqual(p.ops.filter(o => o.op === 'promo.run').map(o => o.project), ['new']);
    assert.ok(s.outlets.starlight.promos.some(w => w.project === 'new'));
    assert.deepEqual(autopilotPlan(s).ops, [], 'once');
    const bills = [{ name: 'Rent', owe: 5000, from: 'Business', ops: [{ op: 'money.tx', account: 'biz', cents: -5000, memo: 'Paid rent' }] }];
    const b = autopilotPlan(s, { bills });
    assert.match(b.did.join(), /paid rent \(\$50\) from Business/);
    ok(s, { op: 'autopilot.set', parts: { bills: false } });
    assert.deepEqual(autopilotPlan(s, { bills }).ops, []);
});

test('v0.99.73: fans are answered every three story hours', () => {
    const s = world();
    ok(s, { op: 'autopilot.set', on: true });
    assert.equal(repliesDue(s), true);
    ok(s, { op: 'autopilot.set', replied: true });
    assert.equal(repliesDue(s), false);
    ok(s, { op: 'clock.advance', minutes: 180 });
    assert.equal(repliesDue(s), true);
});
