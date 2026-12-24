import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { marketingLine, marketingLines, marketingReport } from '../src/state/marketing.js';

const AUD = { discovery: 100, reach: 0, halfLife: 12, followRate: 0.05, subRate: 0.02, buyRate: 0.02, churn: 0.2, variance: 0, subPriceCents: 1000, promoViews: 1000, promoHalfLife: 12, promoFatigue: 0.5 };
const MKT = {
    sites: [
        { name: 'Big Board', note: 'huge, general', reach: 2, follow: 0.5, sub: 0.5, buy: 0.5, fatigue: 1.5, aliases: ['bigboard'] },
        { name: 'Couples Corner', note: 'niche forum', reach: 0.5, follow: 2, sub: 3, buy: 3, fatigue: 0.5 },
    ],
    ads: [{ id: 'boost', name: 'Boosted post', site: 'Big Board', costCents: 2000, views: 3000, follow: 1, sub: 1, buy: 1, halfLife: 12 }],
};
function world(cash = 10000) {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'mkt', title: 'Mkt', version: '1.0.0',
        start: { time: '2026-10-05T09:00', ops: [
            { op: 'place.add', name: 'Studio' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Studio' },
            { op: 'account.add', id: 'biz', name: 'Business', cents: cash },
            { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'latenight', priceCents: 1500, payoutAccount: 'biz' },
            { op: 'audience.config', outlet: 'Starlight', ...AUD },
            { op: 'marketing.config', outlet: 'Starlight', ...MKT },
        ] },
    });
}
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };
const no = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, false, `${op.op} should fail`); return r; };
const release = (s, id) => { ok(s, { op: 'project.add', id, title: id }); ok(s, { op: 'project.release', project: id, outlet: 'Starlight' }); };
const days = (s, n) => { for (let i = 0; i < n; i++) ok(s, { op: 'clock.advance', minutes: 24 * 60 }); };

test('each site behaves like itself: the big board brings views, the niche forum brings buyers', () => {
    const s = world();
    release(s, 'a');
    ok(s, { op: 'promo.run', sites: ['bigboard', 'Couples Corner', 'Somewhere New'] }, 'model');
    const [big, niche, other] = s.outlets.starlight.promos;
    assert.equal(big.site, 'Big Board', 'matched by alias');
    assert.equal(big.total, 2000);
    assert.equal(niche.total, 500);
    assert.equal(other.total, 1000, 'an unknown site gets the default profile');
    assert.ok(big.text.includes('"a"'), 'each post has its own text');
    days(s, 4);
    const r = marketingReport(s, s.outlets.starlight);
    const by = Object.fromEntries(r.bySite.map(x => [x.site, x]));
    assert.ok(by['Big Board'].views > by['Couples Corner'].views * 3);
    assert.ok(by['Couples Corner'].buys > by['Big Board'].buys, `niche buys ${by['Couples Corner'].buys} vs big ${by['Big Board'].buys}`);
    assert.equal(by['Couples Corner'].grossCents, by['Couples Corner'].buys * 1500 + by['Couples Corner'].subs * 1000, 'sales and first-month subscriptions credited to the post');
    const video = r.byVideo.find(v => v.project === 'a');
    assert.deepEqual(video.sources.map(x => x.source).sort(), ['Big Board', 'Couples Corner', 'Somewhere New', 'Starlight (own audience)']);
    assert.match(marketingLine(s), /Big Board: 1 post, [\d,]+ views/);
});

test('each site tires on its own: spreading posts across sites keeps reach up', () => {
    const s = world();
    release(s, 'a');
    ok(s, { op: 'promo.run', sites: ['Big Board'] });
    ok(s, { op: 'clock.advance', minutes: 25 * 60 });
    ok(s, { op: 'promo.run', sites: ['Big Board', 'Couples Corner'] });
    const p = s.outlets.starlight.promos;
    assert.equal(p[1].total, Math.round(2000 / (1 + 0.5 * 1.5)), 'second post on the big board this week');
    assert.equal(p[2].total, 500, 'first post on the forum is fresh');
});

test('paid ads: opt in and out any time, cost money, run automatically on releases when chosen', () => {
    const s = world(3000);
    release(s, 'a');
    no(s, { op: 'ad.run', ad: 'boost' }, 'user');
    ok(s, { op: 'ads.set', on: true }, 'model');
    ok(s, { op: 'ad.run', ad: 'Boosted post' }, 'model');
    assert.equal(s.accounts.biz.cents, 1000);
    const w = s.outlets.starlight.promos.at(-1);
    assert.equal(w.ad, 'boost');
    assert.equal(w.total, 3000);
    no(s, { op: 'ad.run', ad: 'boost' }, 'user'); // $10 left, the ad costs $20
    ok(s, { op: 'ads.set', auto: ['boost'] });
    ok(s, { op: 'money.tx', account: 'biz', cents: 5000 });
    release(s, 'b');
    assert.equal(s.outlets.starlight.promos.at(-1).by, 'auto');
    assert.equal(s.accounts.biz.cents, 4000);
    ok(s, { op: 'ads.set', on: false }, 'model');
    release(s, 'c');
    assert.notEqual(s.outlets.starlight.promos.at(-1)?.project, 'c', 'off: nothing runs');
    no(s, { op: 'ad.run', ad: 'boost' }, 'user');
    no(s, { op: 'ads.set', auto: ['nonsense'] });
    days(s, 3);
    const r = marketingReport(s, s.outlets.starlight);
    assert.equal(r.spendCents, 4000);
    assert.match(marketingLines(s).join('\n'), /Paid ads for Starlight: off\. Options: Boosted post \$20/);
    assert.match(marketingLine(s), /paid ads: \$40 spent, \$[\d.]+ earned back/);
});

test('automatic ads that cannot be paid for are skipped and noted, not charged', () => {
    const s = world(500);
    ok(s, { op: 'ads.set', on: true, auto: ['boost'] });
    release(s, 'a');
    assert.equal(s.accounts.biz.cents, 500);
    assert.match(s.outlets.starlight.adSkipped[0].why, /not enough/);
    no(s, { op: 'marketing.config', outlet: 'Starlight', sites: [] });
});

test('posting limits: the agent keeps to them; breaking one by hand gets the account banned there', () => {
    const s = world();
    ok(s, { op: 'marketing.config', outlet: 'Starlight', sites: [...MKT.sites.slice(0, 1), { ...MKT.sites[1], limitPerWeek: 2 }] });
    ok(s, { op: 'outlet.set', outlet: 'Starlight', autoPromote: ['Couples Corner', 'Big Board'] });
    release(s, 'a'); release(s, 'b'); release(s, 'c');
    const o = s.outlets.starlight;
    assert.equal(o.promos.filter(w => w.site === 'Couples Corner').length, 2, 'the third release is not posted there');
    assert.match(o.promoSkipped[0].why, /weekly limit of 2/);
    ok(s, { op: 'promo.run', sites: ['Couples Corner'] });
    assert.ok(o.bans['couples corner'], 'banned for 30 days');
    assert.equal(o.promos.at(-1).total, 0);
    ok(s, { op: 'clock.advance', minutes: 8 * 24 * 60 });
    release(s, 'd');
    assert.ok(!o.promos.some(w => w.project === 'd' && w.site === 'Couples Corner'), 'still banned');
    assert.match(marketingLines(s).join('\n'), /Banned for breaking posting rules: Couples Corner/);
});

test('the tracker must name sites, not describe them; the agent can post an older video', () => {
    const s = world();
    release(s, 'a');
    no(s, { op: 'outlet.set', outlet: 'Starlight', autoPromote: ["the promotion sites on Robin's list"] });
    no(s, { op: 'promo.run', sites: ['several forums'] });
    ok(s, { op: 'outlet.set', outlet: 'Starlight', autoPromote: ['Big Board', 'Some New Place'] }, 'model');
    ok(s, { op: 'promo.run', project: 'a', sites: ['Big Board'], by: 'agent' }, 'model');
    assert.equal(s.outlets.starlight.promos.at(-1).by, 'agent');
});

test('v0.77: an account on a site gains followers from its posts, and they see later posts', () => {
    const s = world();
    release(s, 'a');
    no(s, { op: 'social.join', site: 'Nowhere Board', handle: '@x' });
    no(s, { op: 'social.join', site: 'Big Board', handle: '@latenight', followers: 5000 });
    ok(s, { op: 'social.join', site: 'bigboard', handle: '@latenight' }, 'model');
    no(s, { op: 'social.join', site: 'Big Board', handle: '@someoneelse' }, 'model');
    ok(s, { op: 'social.join', site: 'Big Board', handle: 'LateNight' }, 'model'); // the same account again: nothing new
    ok(s, { op: 'social.join', site: 'Big Board' }, 'model');
    assert.equal(s.socials['big board'].site, 'Big Board');
    ok(s, { op: 'promo.run', sites: ['Big Board'] }, 'model');
    const first = s.outlets.starlight.promos.at(-1);
    assert.equal(first.total, 2000, 'no followers yet: strangers only');
    assert.equal(first.acct, 'big board');
    days(s, 3);
    const f = s.socials['big board'].followers;
    assert.ok(Math.abs(f - 2000 * 0.03) < 1, `about 3% of the views follow (${f})`);
    release(s, 'b');
    ok(s, { op: 'promo.run', project: 'b', sites: ['Big Board'] }, 'model');
    const second = s.outlets.starlight.promos.at(-1);
    assert.equal(second.fromAcct, Math.round(Math.floor(f) * 0.3), 'its followers see the next post');
    assert.ok(second.total > 2000 / (1 + 0.5 * 1.5) - 1, 'and add to the strangers');
    assert.match(marketingLines(s).join('\n'), /Big Board as @latenight, \d+ followers, last post today/);
    assert.match(marketingLine(s), /Our accounts: Big Board @latenight: \d+ followers, 2 posts/);
    no(s, { op: 'social.set', site: 'Big Board', followers: 9000 });
    ok(s, { op: 'social.set', site: 'Big Board', handle: '@latenight2' }, 'model');
    assert.equal(s.socials['big board'].handle, '@latenight2');
});

test('v0.77: an idle account fades after a week; spam costs followers; leaving ends it', () => {
    const s = world();
    ok(s, { op: 'marketing.config', outlet: 'Starlight', sites: [...MKT.sites.slice(0, 1), { ...MKT.sites[1], limitPerWeek: 1, account: { decay: 0.1 } }, { name: 'Anon Board', accounts: false }] });
    no(s, { op: 'social.join', site: 'Anon Board' });
    ok(s, { op: 'social.join', site: 'Couples Corner', handle: '@cc', followers: 1000 });
    days(s, 7);
    assert.equal(s.socials['couples corner'].followers, 1000, 'a week of quiet costs nothing');
    days(s, 2);
    assert.ok(Math.abs(s.socials['couples corner'].followers - 1000 * 0.9 ** 2) < 0.01, 'then 10% a day here');
    release(s, 'a');
    ok(s, { op: 'promo.run', sites: ['Couples Corner'] });
    const before = s.socials['couples corner'].followers;
    ok(s, { op: 'promo.run', sites: ['Couples Corner'] });
    assert.ok(s.outlets.starlight.promos.at(-1).banned);
    assert.ok(Math.abs(s.socials['couples corner'].followers - before * 0.85) < 0.01, 'breaking the weekly limit costs 15%');
    ok(s, { op: 'social.leave', site: 'Couples Corner' }, 'model');
    assert.equal(marketingLines(s).join('\n').includes('@cc'), false);
    ok(s, { op: 'social.join', site: 'Couples Corner', handle: '@cc' }, 'model');
    assert.equal(s.socials['couples corner'].followers, 0, 'a new account starts from nothing');
});

test('v0.77: the Marketing screen shows the channel, its sites with accounts, ads, the agent and traffic', async () => {
    const { marketingModel } = await import('../src/state/marketing.js');
    const s = world();
    assert.equal(marketingModel(s).releases.length, 0);
    release(s, 'a');
    ok(s, { op: 'social.join', site: 'Big Board', handle: '@late' });
    ok(s, { op: 'outlet.set', outlet: 'Starlight', autoPromote: ['Couples Corner'] });
    ok(s, { op: 'ads.set', on: true, auto: ['boost'] });
    ok(s, { op: 'promo.run', sites: ['Big Board'] });
    days(s, 2);
    const m = marketingModel(s);
    assert.equal(m.name, 'Starlight');
    assert.deepEqual(m.releases.map(r => r.title), ['a']);
    const big = m.sites.find(x => x.name === 'Big Board');
    assert.equal(big.account.handle, '@late');
    assert.ok(big.account.followers > 0);
    assert.equal(m.sites.find(x => x.name === 'Couples Corner').agent, true);
    assert.deepEqual(m.ads.map(a => [a.id, a.auto, a.ready]), [['boost', true, true]]);
    assert.equal(m.adAccount.name, 'Business');
    assert.equal(m.traffic[0].site, 'Big Board');
    // No registered channel and no accounts: no screen.
    const empty = world();
    ok(empty, { op: 'outlet.set', outlet: 'Starlight', registered: false });
    assert.equal(marketingModel(empty), null);
});

test('v0.86.7: the tracker re-recording a post already made (same video, same site, within 2 hours) adds nothing', () => {
    const s = world();
    release(s, 'a');
    ok(s, { op: 'promo.run', sites: ['Big Board', 'Couples Corner'] });
    ok(s, { op: 'clock.advance', minutes: 10 });
    ok(s, { op: 'promo.run', sites: ['bigboard', 'Couples Corner'] }, 'model');
    assert.equal(s.outlets.starlight.promos.length, 2, 'no second post');
    ok(s, { op: 'clock.advance', minutes: 180 });
    ok(s, { op: 'promo.run', sites: ['Big Board'] }, 'model');
    assert.equal(s.outlets.starlight.promos.length, 3, 'a real repost later still counts');
});

test('v0.86.8: the prompt says the sites have no content rules beyond the ones given', () => {
    const s = world();
    const line = marketingLines(s).find(l => l.includes('Promotion sites'));
    assert.match(line, /These are all their rules/);
});

test('v0.99.15: the same post in the last day is listed once, with how many', () => {
    const s = world();
    release(s, 'a');
    const o = s.outlets.starlight;
    o.promos = [0, 1, 2].map(() => ({ site: 'Word of mouth', project: 'a', at: s.clock.now, total: 10 }));
    assert.match(marketingLines(s).join('\n'), /Posted in the last day: post on Word of mouth for "a" \(×3\)\./);
});
