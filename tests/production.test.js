import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { test as cond } from '../src/rules.js';
import { derive } from '../src/state/history.js';
import { outletMoney } from '../src/state/production.js';

function base() {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'prod-test', title: 'P', version: '1.0.0',
        start: {
            time: '2026-10-05T09:00', ops: [
                { op: 'place.add', name: 'Home' },
                { op: 'char.add', name: 'Sam Carter', player: true, location: 'Home' },
                { op: 'char.add', name: 'Robin Hale', location: 'Home' },
                { op: 'account.add', name: 'Robin checking', cents: 25000 },
                { op: 'outlet.add', name: 'Starlight', feePct: 20, holdHours: 48, settleHour: 9, minPayoutCents: 2500, payoutAccount: 'Robin checking', priceCents: 1299, metrics: { followers: 0, subscribers: 0 } },
            ],
        },
    });
}
const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); return r; };
const no = (s, op, re, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, false); assert.match(r.reason, re); };

test('recording is shown to the AI; stopping makes a take', () => {
    const s = base();
    ok(s, { op: 'project.add', title: 'First video', participants: ['Robin', 'Sam'] });
    ok(s, { op: 'project.record', project: 'First video', on: true });
    assert.match(renderPrompt(s).text, /Recording now:\n- The camera is ROLLING for "First video" \(since 9:00 AM\)/);
    ok(s, { op: 'clock.advance', minutes: 25 });
    ok(s, { op: 'project.record', project: 'First video', on: false });
    assert.equal(s.projects['first-video'].assets[0].detail, '25 min');
    assert.doesNotMatch(renderPrompt(s).text, /ROLLING/);
    assert.match(renderPrompt(s).text, /First video \(video\): recorded; NOT posted anywhere yet; 1 file\(s\); no release agreement yet/);
});

test('tracking releases what the story posts, unless a linked agreement was refused; posting registers the channel (0.75.3, 0.86.4)', () => {
    const s = base();
    ok(s, { op: 'project.add', title: 'Clip' });
    ok(s, { op: 'project.add', title: 'Other' });
    ok(s, { op: 'deal.propose', title: 'Release Other', by: 'Robin', with: ['Sam'] });
    ok(s, { op: 'project.set', project: 'Other', deal: 'Release Other' });
    ok(s, { op: 'deal.respond', deal: 'Release Other', who: 'Sam', answer: 'no' });
    no(s, { op: 'project.release', project: 'Other', outlet: 'Starlight' }, /is declined: someone said no/);
    assert.equal(s.outlets.starlight.registered, false, 'a refused release registers nothing');
    // No agreement, or one still pending: the story posting it is enough.
    ok(s, { op: 'deal.propose', title: 'Release Clip', by: 'Robin', with: ['Sam'] });
    ok(s, { op: 'project.set', project: 'Clip', deal: 'Release Clip' });
    ok(s, { op: 'project.release', project: 'Clip', outlet: 'Starlight', handle: '@afterhours' });
    ok(s, { op: 'project.add', title: 'Third' });
    ok(s, { op: 'project.release', project: 'Third', outlet: 'Starlight' });
    assert.equal(s.projects.clip.stage, 'released');
    assert.equal(s.outlets.starlight.handle, '@afterhours');
    assert.equal(s.outlets.starlight.registeredAt, s.clock.now);
    assert.equal(cond(s, { project: 'Clip', stage: 'released' }), true);
    assert.equal(cond(s, { outlet: 'Starlight', registered: true }), true);
    no(s, { op: 'outlet.set', outlet: 'Starlight', feePct: 0 }, /only be changed by hand/);
});

test('sales net the fee, hold 48h, then pay out at 9 AM once the minimum is met', () => {
    const s = base();
    ok(s, { op: 'outlet.set', outlet: 'Starlight', registered: true }, 'user');
    ok(s, { op: 'project.add', title: 'Clip' });
    ok(s, { op: 'project.release', project: 'Clip', outlet: 'Starlight' }, 'user');
    ok(s, { op: 'sale.record', project: 'Clip', count: 1 });
    const v = s.outlets.starlight;
    assert.equal(v.receipts[0].net, 1039, '$12.99 less 20% ≈ $10.39');
    // 1 sale ($10.39) is under the $25 minimum: nothing paid even after maturing
    ok(s, { op: 'clock.set', time: '2026-10-08T10:00' }, 'user');
    assert.equal(s.accounts['robin-checking'].cents, 25000);
    assert.equal(outletMoney(v, s.clock.now).cleared, 1039);
    ok(s, { op: 'sale.record', project: 'Clip', count: 2 });
    // The new sales mature Oct 10 10:00, so the next 9 AM settlement is Oct 11.
    ok(s, { op: 'clock.set', time: '2026-10-11T08:59' }, 'user');
    assert.equal(s.accounts['robin-checking'].cents, 25000, 'not before 9 AM');
    ok(s, { op: 'clock.advance', minutes: 2 });
    assert.equal(s.accounts['robin-checking'].cents, 25000 + 3 * 1039);
    assert.equal(s.ledger.at(-1).at, '2026-10-11T09:00:00');
    assert.match(renderPrompt(s).text, /Starlight: 0 followers, 0 subscribers; earned \$38\.97 gross \(after Starlight's 20% cut: \$31\.17\), \$0 still on hold, \$0 cleared and ready, \$31\.17 paid out/);
});

test('metrics need registration; payouts follow swipes (replay)', () => {
    const s0 = base();
    no(s0, { op: 'outlet.metric', outlet: 'Starlight', key: 'followers', value: 10 }, /not registered/);
    const chat = [
        { is_user: false, name: 'K', mes: 'greeting' },
        { is_user: true, name: 'E', mes: 'post it' },
        { is_user: false, name: 'K', mes: 'posted, 3 sales' },
    ];
    const turns = {};
    const hist = import('../src/state/history.js');
    return hist.then(({ messageKey: mk }) => {
        turns[mk(chat[2])] = { ops: [
            { op: 'outlet.set', outlet: 'Starlight', registered: true, _src: 'user' },
            { op: 'project.add', title: 'Clip' },
            { op: 'project.release', project: 'Clip', outlet: 'Starlight', _src: 'user' },
            { op: 'sale.record', project: 'Clip', count: 3 },
            { op: 'clock.advance', minutes: 60 * 72, _src: 'user' },
        ] };
        const a = derive(s0, chat, turns).state;
        assert.equal(a.accounts['robin-checking'].cents, 25000 + Math.round(3 * 1299 * 0.8));
        const swiped = derive(s0, [...chat.slice(0, 2), { ...chat[2], mes: 'different swipe' }], turns).state;
        assert.equal(swiped.accounts['robin-checking'].cents, 25000, 'swipe removes the sale and the payout');
    });
});

test('a pay-per-view release given price 0 keeps the price set on the project', async () => {
    const { buildBase, CAMPAIGN_FORMAT } = await import('../src/campaign.js');
    const { applyOp } = await import('../src/state/ops.js');
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'ppv-zero', title: 'P', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'char.add', name: 'Sam Carter', player: true },
        { op: 'outlet.add', name: 'Starlight', registered: true },
    ] } });
    for (const op of [{ op: 'project.add', id: 'v', title: 'V' }, { op: 'project.set', project: 'v', priceCents: 1000 }, { op: 'project.release', project: 'v', outlet: 'Starlight', access: 'ppv', priceCents: 0 }]) {
        const r = applyOp(s, op, { src: op.op === 'project.set' ? 'model' : 'user' });
        if (!r.ok) throw new Error(r.reason);
    }
    if (s.projects.v.release.priceCents !== 1000) throw new Error(`price ${s.projects.v.release.priceCents}`);
});

test('a channel the state never registered still gets the "nothing posted, 0 sales" line when the talk turns to sales (0.75.3)', () => {
    const s = base();
    s.outlets.starlight.audience = { discovery: 100 };
    const p = renderPrompt(s, { budget: 20000, recentText: 'She checks Starlight. Three people bought it?' }).text;
    assert.match(p, /Platform facts:[\s\S]*Starlight[\s\S]*EMPTY/);
});

test('turns about a finished account or profile bring the platform rules to the tracker (0.75.3)', async () => {
    const { trackerGroups, trackerGuide } = await import('../src/extract.js');
    const s = base();
    assert.ok(trackerGroups(s, '"That\u2019s the profile done. Salt and Ember, your arm, the line."').has('fans'));
    assert.match(trackerGuide(new Set(['fans'])).extra, /- Accounts: a finished sign-up or profile/);
    assert.doesNotMatch(trackerGuide(new Set()).core, /- Accounts:/);
});

test('a channel with a video gets its real numbers at the top when the talk turns to sales (0.75.4)', () => {
    const s = base();
    ok(s, { op: 'outlet.set', outlet: 'Starlight', registered: true }, 'user');
    ok(s, { op: 'project.add', title: 'Clip' });
    ok(s, { op: 'project.release', project: 'Clip', outlet: 'Starlight', priceCents: 1299 }, 'user');
    const p = renderPrompt(s, { budget: 20000, recentText: 'She checks the phone. Four sales?' }).text;
    assert.match(p, /Platform facts:[\s\S]*Starlight shows exactly this right now:.*0 sold.*These are the only numbers/);
    const quiet = renderPrompt(s, { budget: 20000, recentText: 'They make tea.' }).text;
    assert.doesNotMatch(quiet, /shows exactly this right now/);
});

test('v0.95: cashing out takes only what has cleared, from the minimum; the story may do it too', () => {
    const s = base();
    s.outlets.starlight.settleHour = null; s.outlets.starlight.registered = true;
    // Drop the automatic settling so only the cash-out moves money in this test.
    const o = s.outlets.starlight;
    o.receipts.push({ project: null, count: 1, gross: 2000, net: 1600, at: '2026-10-03T09:00:00', maturesAt: '2026-10-05T08:00:00', paid: false, memo: '' });
    o.receipts.push({ project: null, count: 1, gross: 5000, net: 4000, at: '2026-10-05T08:30:00', maturesAt: '2026-10-07T08:30:00', paid: false, memo: '' });
    const before = s.accounts['robin-checking'].cents;
    no(s, { op: 'outlet.payout', outlet: 'Starlight' }, /Only \$16\.00 has cleared; Starlight pays out from \$25\.00/, 'user');
    o.receipts[0].net = 3000;
    ok(s, { op: 'outlet.payout', outlet: 'Starlight' }, 'model');
    assert.equal(s.accounts['robin-checking'].cents - before, 3000, 'only the cleared sale');
    assert.equal(outletMoney(o, s.clock.now).holding, 4000);
    assert.equal(outletMoney(o, s.clock.now).nextAt, '2026-10-07T08:30:00');
    no(s, { op: 'outlet.payout', outlet: 'Starlight' }, /Nothing has cleared yet; the next sales clear Wednesday, October 7, 2026, 8:30 AM/, 'user');
});

test('v0.96: the notes say what can be cashed out, the minimum, and when more clears', () => {
    const s = base();
    const o = s.outlets.starlight;
    o.registered = true; o.grossCents = 7000;
    o.receipts.push({ project: null, count: 1, gross: 2000, net: 1600, at: '2026-10-03T09:00:00', maturesAt: '2026-10-05T08:00:00', paid: false, memo: '' });
    o.receipts.push({ project: null, count: 1, gross: 5000, net: 4000, at: '2026-10-05T08:30:00', maturesAt: '2026-10-07T08:30:00', paid: false, memo: '' });
    const t = renderPrompt(s).text;
    assert.match(t, /\$16 cleared and ready \(Starlight pays out from \$25, so none of it can be withdrawn yet\)/);
    assert.match(t, /the next held sales clear Wednesday, October 7, 8:30 AM, paid out automatically at the daily 9:00 AM payout once \$25 has cleared/);
});

test('v0.98: the notes say when all the held money has cleared', () => {
    const s = base();
    const o = s.outlets.starlight;
    o.registered = true; o.grossCents = 9000;
    o.receipts.push({ project: null, count: 1, gross: 5000, net: 4000, at: '2026-10-05T08:30:00', maturesAt: '2026-10-07T08:30:00', paid: false, memo: '' });
    o.receipts.push({ project: null, count: 1, gross: 4000, net: 3200, at: '2026-10-05T08:50:00', maturesAt: '2026-10-07T18:15:00', paid: false, memo: '' });
    assert.match(renderPrompt(s).text, /the next held sales clear Wednesday, October 7, 8:30 AM and all \$72 on hold has cleared by Wednesday, October 7, 6:15 PM/);
});
