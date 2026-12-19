import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { churnRate, mediaLines } from '../src/state/media.js';
import { statsLine } from '../src/state/production.js';

const AUD = { discovery: 1000, reach: 0, halfLife: 12, followRate: 0.05, subRate: 0.01, buyRate: 0.02, churn: 0.2, variance: 0, subPriceCents: 1000,
    subReach: 1, subRateSubs: 0.05, subBuyRate: 0.5, churnPerPost: 0.05, churnFloor: 0.08, churnIdle: 0.3, promoViews: 500, promoHalfLife: 12, promoFatigue: 0.5 };

function world(aud = AUD) {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'aud', title: 'Aud', version: '1.0.0',
        start: { time: '2026-10-05T09:00', ops: [
            { op: 'place.add', name: 'Studio' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Studio' },
            { op: 'account.add', id: 'biz', name: 'Business', cents: 0 },
            { op: 'outlet.add', name: 'Starlight', registered: true, priceCents: 1500, payoutAccount: 'biz' },
            { op: 'audience.config', outlet: 'Starlight', ...aud },
        ] },
    });
}
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };
const no = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, false, `${op.op} should fail`); return r; };
const release = (s, id, access, extra = {}) => { ok(s, { op: 'project.add', id, title: id }); ok(s, { op: 'project.release', project: id, outlet: 'Starlight', access, ...extra }); };
const days = (s, n) => { for (let i = 0; i < n; i++) ok(s, { op: 'clock.advance', minutes: 24 * 60 }); };

test('a video for subscribers is included in the subscription: no sales, more new subscribers', () => {
    const s = world();
    release(s, 'a', 'subscribers', { priceCents: 999 });
    assert.equal(s.projects.a.release.priceCents, 0, 'no price of its own');
    days(s, 4);
    assert.equal(s.projects.a.sales, 0);
    assert.ok(Math.abs(s.projects.a.newSubs - 50) <= 1, `about 5% of 1000 strangers subscribe, got ${s.projects.a.newSubs}`);
    assert.equal(s.outlets.starlight.metrics.subscribers, s.projects.a.newSubs);
    assert.ok(s.outlets.starlight.grossCents >= 49 * 1000, 'their first month is paid');
});

test('subscribers watch every new release and buy pay-per-view far more often than strangers', () => {
    const s = world();
    release(s, 'a', 'subscribers');
    days(s, 4);
    const subs = s.outlets.starlight.metrics.subscribers;
    release(s, 'b', 'ppv');
    assert.equal(s.projects.b.wave.subTotal, subs, 'one view per subscriber');
    days(s, 4);
    // strangers: 1000 × 2% = 20; subscribers: ~50 × 50% = 25 (the release-frequency rule halves strangers: 667 → ~13)
    assert.ok(s.projects.b.sales >= 30 && s.projects.b.sales <= 45, `sales ${s.projects.b.sales}`);
    assert.equal(s.projects.b.release.priceCents, 1500, 'pay-per-view uses the platform price');
});

test('regular posts for subscribers keep them; a month with none loses more', () => {
    const s = world();
    const o = s.outlets.starlight;
    release(s, 'a', 'subscribers');
    assert.ok(Math.abs(churnRate(s, o) - 0.15) < 1e-9);
    release(s, 'b', 'subscribers'); release(s, 'c', 'subscribers'); release(s, 'd', 'subscribers');
    assert.equal(churnRate(s, o), 0.08, 'never below the floor');
    days(s, 31);
    assert.equal(churnRate(s, o), 0.3);
});

test('promotion brings strangers to a release; repeating it in a week reaches fewer; the agent promotes each release', () => {
    const s = world();
    no(s, { op: 'promo.run', outlet: 'Starlight', sites: ['Board A'] }, 'user');
    release(s, 'a', 'subscribers');
    no(s, { op: 'promo.run', outlet: 'Starlight' }, 'user');
    ok(s, { op: 'promo.run', outlet: 'Starlight', sites: ['Board A', 'Board B'] }, 'model');
    const [first, second] = s.outlets.starlight.promos;
    assert.equal(first.total + second.total, 1000, 'one post per site, 500 strangers each');
    assert.deepEqual([first.site, second.site], ['Board A', 'Board B']);
    assert.equal(first.project, 'a', 'the newest release by default');
    ok(s, { op: 'clock.advance', minutes: 60 * 25 });
    ok(s, { op: 'promo.run', outlet: 'Starlight', sites: ['Board A', 'Board B'] });
    assert.equal(s.outlets.starlight.promos[2].total, Math.round(500 / 1.5), 'each site\'s audience tires of repeat posts');
    ok(s, { op: 'outlet.set', outlet: 'Starlight', autoPromote: ['Board A'] }, 'model');
    release(s, 'b', 'ppv');
    assert.equal(s.outlets.starlight.promos.at(-1).project, 'b');
    assert.equal(s.outlets.starlight.promos.at(-1).by, 'agent');
    assert.match(mediaLines(s).releases.join('\n'), /posting agent promoting new releases on Board A; 5 promotions running/);
    ok(s, { op: 'outlet.set', outlet: 'Starlight', autoPromote: [] }, 'model');
    assert.equal(s.outlets.starlight.autoPromote, undefined);
});

test('how a released video is sold is fixed for the tracker; the stats line names it', () => {
    const s = world();
    release(s, 'a', 'ppv');
    no(s, { op: 'project.set', project: 'a', access: 'subscribers' });
    ok(s, { op: 'project.set', project: 'a', access: 'subscribers' }, 'user');
    assert.equal(s.projects.a.release.priceCents, 0);
    days(s, 3);
    assert.match(statsLine(s), /"a" \(for subscribers\) [\d,]+ views, \d+ new subscribers/);
    assert.match(mediaLines(s).releases.join('\n'), /Starlight channel: \d+ subscribers at \$10\/month; last post for subscribers 3 days ago/);
});

test('without the new settings a platform behaves exactly as before', () => {
    const s = world({ discovery: 100, reach: 0, halfLife: 12, followRate: 0.05, subRate: 0.02, buyRate: 0.02, churn: 0.2, variance: 0 });
    release(s, 'a', undefined);
    days(s, 8);
    assert.equal(s.projects.a.release.access, 'ppv');
    assert.equal(s.projects.a.sales, 1); // a wave stops at 99.5%: 1.99 sales
    assert.equal(s.outlets.starlight.metrics.subscribers, 1);
    no(s, { op: 'promo.run', outlet: 'Starlight', sites: ['x'] }, 'user');
});

test('posting often crowds out strangers more than followers; subscribers always watch', () => {
    const s = world({ ...AUD, discovery: 1000, reach: 1, crowding: 0.4, followerFatigue: 0.1 });
    s.outlets.starlight.metrics.followers = 1000;
    s.outlets.starlight.metrics.subscribers = 100;
    release(s, 'a');
    release(s, 'b');
    release(s, 'c');
    // two other releases this week: strangers 1000 / 1.8, followers 1000 / 1.2
    assert.equal(s.projects.c.wave.total, Math.round(1000 / 1.8 + 1000 / 1.2));
    assert.equal(s.projects.c.wave.subTotal, 100);
});
