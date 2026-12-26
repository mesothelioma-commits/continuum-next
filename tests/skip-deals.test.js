// v0.99.57: Skip ahead takes care of cash sponsorships (yes, then the sponsored post before it is due)
// and leaves store-credit deals, which the story plays, for the player.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { videoOps } from '../src/state/postplan.js';
import { dealPlan, nextStop, skipLine, MAX_SKIP_MINUTES } from '../app/skip.mjs';

test('v0.99.57: cash deals are accepted and made on time; credit deals are left; skips run a month', () => {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'sd', title: 'SD', version: '1.0.0', start: { time: '2026-11-06T17:00', ops: [
        { op: 'place.add', name: 'Harbor View' },
        { op: 'place.add', name: 'Harbor Silks', parent: 'Harbor View', kind: 'shop', hours: '10–19' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
        { op: 'char.add', name: 'Robin Hale', location: 'Harbor View' },
        { op: 'account.add', id: 'biz', name: 'Business', cents: 0 },
        { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'x', priceCents: 1000, payoutAccount: 'biz', fans: true },
        { op: 'sponsor.add', name: 'Harbor Silks', place: 'Harbor Silks', minFollowers: 100000 },
        { op: 'sponsor.add', name: 'Glow Co', pay: 'cash', minFollowers: 100000, deliver: { kind: 'video', text: 'a video using their light' } },
    ] } });
    const ok = op => { const r = applyOp(s, op, { src: 'user' }); assert.ok(r.ok, `${op.op}: ${r.reason}`); };
    ok({ op: 'sponsor.offer', id: 'glow', sponsor: 'Glow Co', to: 'Robin Hale', pay: { kind: 'cash', cents: 50000 }, days: 10, at: '2026-11-08T12:00' });
    ok({ op: 'sponsor.offer', id: 'silks', sponsor: 'Harbor Silks', to: 'Robin Hale', pay: { kind: 'credit', cents: 100000 }, days: 14 });
    assert.equal(MAX_SKIP_MINUTES, 31 * 1440);
    // The skip stops when the offer arrives.
    assert.equal(nextStop(s, '2026-11-10T17:00', { deals: true }).slice(0, 16), '2026-11-07T17:00', 'a day at most');
    ok({ op: 'clock.advance', minutes: 24 * 60 });
    assert.equal(nextStop(s, '2026-11-10T17:00', { deals: true }).slice(0, 16), '2026-11-08T12:00');
    ok({ op: 'clock.advance', minutes: 19 * 60 });
    let dp = dealPlan(s);
    assert.deepEqual(dp.accept, ['glow']);
    assert.deepEqual(dp.left, ['Harbor Silks']);
    ok({ op: 'sponsor.accept', deal: 'glow' });
    assert.equal(dealPlan(s).make.length, 0, 'not on the day of the yes');
    assert.equal(nextStop(s, '2026-11-20T17:00', { deals: true }).slice(0, 16), '2026-11-09T12:00', 'still a day at most');
    ok({ op: 'clock.advance', minutes: 2 * 24 * 60 });
    dp = dealPlan(s);
    assert.equal(dp.make.length, 1);
    const x = dp.make[0];
    assert.equal(x.idea.title, 'Glow Co video');
    assert.deepEqual(x.plan.cast, ['robin-hale']);
    const ops = videoOps(s, x.plan, x.idea, x.slot);
    for (const op of [...ops, { op: 'sponsor.deliver', deal: 'glow', project: ops[0].id }]) ok(op);
    assert.equal(s.sponsorDeals.glow.status, 'done');
    assert.equal(s.accounts.biz.cents, 50000);
    assert.equal(s.sponsorDeals.silks.status, 'offered', 'credit deal untouched');
    const line = skipLine({ from: '2026-11-06T17:00', to: '2026-11-10T17:00', accepted: [], delivered: [], paid: [], replied: 3, messaged: 2, videos: [],
        dealsTaken: ['Glow Co'], dealsDone: [{ name: 'Glow Co', kind: 'video', cents: 50000 }], dealsLeft: ['Harbor Silks'] });
    assert.match(line, /3 comments answered; 2 private messages answered; said yes to Glow Co; the store-credit deal from Harbor Silks still waiting for us; posted the sponsored video for Glow Co \(\$500\.00\)/);
});

test('v0.99.57: private messages can be answered in a batch like comments; requests and sent ones are not picked', async () => {
    const { replyPicks, replyPrompt } = await import('../src/state/fantext.js');
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'dm', title: 'DM', version: '1.0.0', start: { time: '2026-11-06T17:00', ops: [
        { op: 'place.add', name: 'Harbor View' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
        { op: 'char.add', name: 'Robin Hale', location: 'Harbor View' },
        { op: 'account.add', id: 'biz', name: 'Business', cents: 0 },
        { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'x', priceCents: 1000, payoutAccount: 'biz', fans: true },
        { op: 'fans.config', outlet: 'Starlight', commentRate: 0, dmPerSubDay: 0, dmPerFollowerDay: 0 },
        { op: 'project.add', id: 'v1', title: 'First', participants: ['Sam Carter', 'Robin Hale'] },
        { op: 'project.release', project: 'v1', outlet: 'Starlight' },
    ] } });
    const o = s.outlets.starlight;
    o.inbox = [
        { id: 'm1', user: 'kestrel22', text: 'Loved the last one, you two are adorable', at: '2026-11-06T12:00' },
        { id: 'm2', user: 'kestrel22', text: 'Custom please', at: '2026-11-06T12:05', req: { kind: 'video', status: 'new' } },
        { id: 'm3', user: 'kestrel22', text: 'Thanks!', at: '2026-11-06T12:10', outbound: true },
        { id: 'm4', user: 'marrow58', text: 'Answered already', at: '2026-11-06T12:20', reply: 'x' },
    ];
    let i = 0; const rand = () => (i++ % 7) / 7;
    const picks = replyPicks(s, { n: 10, rand, what: 'messages' });
    assert.deepEqual(picks.map(p => p.x.id), ['m1']);
    const { systemPrompt, prompt } = replyPrompt(s, o, picks, { what: 'messages' });
    assert.match(systemPrompt, /replies to fans' private messages on Starlight/);
    assert.match(prompt, /Reply to these private messages:\n- id m1[^\n]*\n  message: Loved the last one/);
});

test('v0.99.85: a second deal from the same sponsor gets a title of its own, so its post is not refused', async () => {
    const { freeTitle } = await import('../app/skip.mjs');
    const s = { projects: { a: { title: 'Glow Co video' }, b: { title: 'Glow Co video (Nov 12)' } } };
    assert.equal(freeTitle(s, 'Glow Co photo set', '2026-11-12T10:00'), 'Glow Co photo set');
    assert.equal(freeTitle(s, 'Glow Co video', '2026-12-01T10:00'), 'Glow Co video (Dec 1)');
    assert.equal(freeTitle(s, 'Glow Co video', '2026-11-12T19:00'), 'Glow Co video (Nov 12, 2)');
});

test('v0.99.86: sponsor.forgive puts a burned sponsor back, by hand only', () => {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'sf', title: 'SF', version: '1.0.0', start: { time: '2026-11-06T17:00', ops: [
        { op: 'place.add', name: 'Harbor View' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
        { op: 'sponsor.add', name: 'Glow Co', pay: 'cash' },
    ] } });
    s.sponsors['glow-co'].burned = true;
    assert.equal(applyOp(s, { op: 'sponsor.forgive', sponsor: 'Glow Co' }, { src: 'model' }).ok, false);
    assert.ok(applyOp(s, { op: 'sponsor.forgive', sponsor: 'Glow Co' }, { src: 'user' }).ok);
    assert.equal(s.sponsors['glow-co'].burned, false);
    assert.equal(applyOp(s, { op: 'sponsor.forgive', sponsor: 'Glow Co' }, { src: 'user' }).ok, false, 'not burned now');
});

test('v0.99.88: Skip ahead books no clashing calls, and leaves meetups when the autopilot has them off', async () => {
    const { acceptPlan } = await import('../app/skip.mjs');
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'sc', title: 'SC', version: '1.0.0', start: { time: '2026-11-06T10:00', ops: [
        { op: 'place.add', name: 'Harbor View' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
        { op: 'account.add', id: 'biz', name: 'Business', cents: 0 },
        { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'x', priceCents: 1000, payoutAccount: 'biz', fans: true },
    ] } });
    const o = Object.values(s.outlets)[0];
    o.fans = { on: true };
    const req = (id, kind, callAt) => ({ id, user: id, at: '2026-11-06T09:00', kind: 'request', req: { kind, status: 'new', callAt, minutes: 60, cents: 10000 } });
    o.inbox = [req('a', 'videoCall', '2026-11-06T20:00'), req('b', 'audioCall', '2026-11-06T20:00'), req('c', 'audioCall', '2026-11-06T22:00'), req('d', 'meet', '2026-11-07T19:00')];
    let plan = acceptPlan(s);
    assert.deepEqual(plan.filter(x => x.op).map(x => x.m.id), ['a', 'c', 'd']);
    assert.equal(plan.find(x => x.m.id === 'b').held, 'clash');
    s.autopilot = { on: true, parts: { meetups: 'off' } };
    plan = acceptPlan(s);
    assert.equal(plan.find(x => x.m.id === 'd').held, 'meetups are off');
});
