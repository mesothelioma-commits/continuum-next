// v0.99.67: Skip ahead can promote each new video on the player's accounts and run a paid ad on each
// within a budget; these are the choices it offers and the ops it uses, and the summary line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { marketingPlan, skipLine, socialFollowers } from '../app/skip.mjs';

const AUD = { discovery: 100, reach: 0, halfLife: 12, followRate: 0.05, subRate: 0.02, buyRate: 0.02, churn: 0.2, variance: 0, subPriceCents: 1000, promoViews: 1000, promoHalfLife: 12, promoFatigue: 0.5 };
const MKT = {
    sites: [{ name: 'Big Board', reach: 2, follow: 0.5, sub: 0.5, buy: 0.5, fatigue: 1.5 }, { name: 'Couples Corner', reach: 0.5, follow: 2, sub: 3, buy: 3, fatigue: 0.5, limitPerWeek: 2 }],
    ads: [{ id: 'boost', name: 'Boosted post', site: 'Big Board', costCents: 2000, views: 3000, follow: 1, sub: 1, buy: 1, halfLife: 12 }],
};
const world = () => buildBase({
    format: CAMPAIGN_FORMAT, id: 'mkt', title: 'Mkt', version: '1.0.0',
    start: { time: '2026-10-05T09:00', ops: [
        { op: 'place.add', name: 'Studio' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Studio' },
        { op: 'account.add', id: 'chk', name: 'Checking', cents: 0 },
        { op: 'account.add', id: 'biz', name: 'Business', cents: 10000 },
        { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'latenight', priceCents: 1500, payoutAccount: 'chk' },
        { op: 'audience.config', outlet: 'Starlight', ...AUD },
        { op: 'marketing.config', outlet: 'Starlight', ...MKT },
        { op: 'social.join', site: 'Big Board', handle: 'latenight' }, { op: 'social.set', site: 'Big Board', followers: 50 },
        { op: 'social.join', site: 'Couples Corner', handle: 'latenight' }, { op: 'social.set', site: 'Couples Corner', followers: 20 },
    ] },
});
const ok = (s, op) => { const r = applyOp(s, op, { src: 'user' }); assert.ok(r.ok, `${op.op}: ${r.reason}`); };

test('v0.99.67: the skip offers their accounts, the paid ads and the Business account to pay for them', () => {
    const m = marketingPlan(world());
    assert.equal(m.outlet, 'starlight');
    assert.deepEqual(m.sites, ['Big Board', 'Couples Corner']);
    assert.deepEqual(m.ads.map(a => [a.id, a.cents]), [['boost', 2000]]);
    assert.equal(m.pays.name, 'Business');
});

test('v0.99.67: promoting as the agent keeps a site\'s weekly limit; the ad is paid from Business', () => {
    const s = world();
    ok(s, { op: 'ads.set', outlet: 'starlight', on: true, account: 'biz' });
    for (const id of ['a', 'b', 'c']) {
        ok(s, { op: 'project.add', id, title: id });
        ok(s, { op: 'project.release', project: id, outlet: 'Starlight' });
        ok(s, { op: 'promo.run', outlet: 'starlight', project: id, sites: ['Big Board', 'Couples Corner'], by: 'agent' });
        ok(s, { op: 'ad.run', outlet: 'starlight', ad: 'boost', project: id });
    }
    const posts = s.outlets.starlight.promos.filter(w => !w.ad);
    assert.equal(posts.filter(w => w.site === 'Couples Corner').length, 2, 'two a week there');
    assert.equal(posts.filter(w => w.site === 'Big Board').length, 3);
    assert.ok(!s.outlets.starlight.bans?.['couples corner'], 'no ban: the agent skipped it');
    assert.equal(s.accounts.biz.cents, 10000 - 3 * 2000);
    assert.equal(s.accounts.chk.cents, 0);
    for (let i = 0; i < 3; i++) ok(s, { op: 'clock.advance', minutes: 24 * 60 });
    assert.ok(socialFollowers(s) > 70, 'the accounts grew');
});

test('v0.99.67: the summary says what promotion and ads did', () => {
    const t = { from: '2026-10-05T09:00', to: '2026-10-12T09:00', accepted: [], delivered: [], paid: [], replied: 0, messaged: 0, short: [], videos: [],
        promoPosts: 5, promoSites: ['Big Board', 'Couples Corner'], followersFrom: 70, followersTo: 1240, ads: ['Boosted post', 'Boosted post'], adSpent: 4000, adFrom: 'Business' };
    const line = skipLine(t);
    assert.match(line, /promoted the new videos with 5 posts on our accounts \(Big Board, Couples Corner\), which went from 70 to 1,240 followers in all/);
    assert.match(line, /ran 2 paid ads \(Boosted post\) for \$40\.00 from Business/);
});

test('v0.99.71: a long skip says the old moment is over; a short one does not', () => {
    const base = { accepted: [], delivered: [], paid: [], replied: 0, messaged: 0, short: [], videos: [] };
    assert.match(skipLine({ ...base, from: '2026-11-07T14:30', to: '2026-12-07T15:04' }), /Whatever we were doing on Saturday, November 7, 2026 is long over: that moment is 30 days in the past/);
    assert.doesNotMatch(skipLine({ ...base, from: '2026-11-07T14:30', to: '2026-11-07T18:30' }), /long over/);
});
