import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { buildExtractionPrompt } from '../src/extract.js';
import { needsModel, priceOps, studioModel, undecidedPriceOps } from '../src/dashboard.js';

// A platform whose prices are only its suggestion until the two choose their own (v0.58.1).
function base(suggested = true) {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'pr', title: 'P', version: '1.0.0',
        start: { time: '2026-10-05T09:30', ops: [
            { op: 'place.add', name: 'Apartment' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Apartment' },
            { op: 'char.add', name: 'Robin Hale', location: 'Apartment' },
            { op: 'scene.set', location: 'Apartment' },
            { op: 'account.add', name: 'Biz', cents: 0, owner: 'Robin' },
            { op: 'outlet.add', id: 'starlight', name: 'Starlight', registered: true, handle: 'Harbor Lights', priceCents: 1299, payoutAccount: 'Biz', suggested },
            { op: 'audience.config', outlet: 'starlight', subPriceCents: 999 },
            { op: 'fans.config', outlet: 'starlight' },
            { op: 'deal.propose', id: 'sell', title: 'Sell a video', by: 'Robin', with: ['Sam'] },
            { op: 'deal.respond', deal: 'sell', who: 'Sam', answer: 'yes' },
            { op: 'project.add', id: 'first', title: 'First video', participants: ['Sam', 'Robin'], deal: 'sell' },
            { op: 'project.record', project: 'first', on: true },
            { op: 'project.record', project: 'first', on: false },
        ] },
    });
}
const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); return r; };
const no = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, false, `${JSON.stringify(op)} should fail`); return r.reason; };

test('suggested prices: the story is told they are open, and nothing is posted until both are chosen', () => {
    const s = base();
    const t = renderPrompt(s, { budget: 8000 }).text;
    assert.match(t, /Prices to decide:\n- Harbor Lights on Starlight: no price chosen yet for single videos \(Starlight suggests \$12\.99\) or the monthly subscription \(Starlight suggests \$9\.99\)\. Before anything is posted there they decide both together, out loud; nothing can go up until they have\./);
    assert.match(JSON.stringify(buildExtractionPrompt(s, [{ name: 'Sam', mes: 'Lets post it', is_user: true }])), /subscription 9\.99\/month \(only the platform's suggestion; not chosen yet\)/);
    assert.match(no(s, { op: 'project.release', project: 'first', outlet: 'starlight' }), /No video price or subscription price chosen yet on Starlight/);
    assert.equal(needsModel(s).items.find(i => /prices/.test(i.text)).text, 'Choose Starlight prices');
    // A price said in the story for this one video is enough for it; the subscription still holds it back.
    assert.match(no(s, { op: 'project.release', project: 'first', outlet: 'starlight', priceCents: 1500 }), /No subscription price chosen/);
    ok(s, { op: 'outlet.set', outlet: 'starlight', subPriceCents: 799 });
    ok(s, { op: 'project.release', project: 'first', outlet: 'starlight', priceCents: 1500 });
    assert.equal(s.projects.first.release.priceCents, 1500);
    assert.doesNotMatch(renderPrompt(s, { budget: 8000 }).text, /no price chosen yet for the monthly/);
    assert.match(renderPrompt(s, { budget: 8000 }).text, /no price chosen yet for single videos/); // the platform default is still open
});

test('a campaign without suggested prices works as before; the model cannot mark prices as suggestions', () => {
    const s = base(false);
    assert.doesNotMatch(renderPrompt(s, { budget: 8000 }).text, /Prices to decide/);
    no(s, { op: 'outlet.set', outlet: 'starlight', suggested: true });
    ok(s, { op: 'project.release', project: 'first', outlet: 'starlight' });
    assert.equal(s.projects.first.release.priceCents, 1299);
});

test('the dashboard sets prices (and tells the story) or marks old ones as never chosen', () => {
    const s = base(false);
    const x = studioModel(s);
    assert.deepEqual(x.prices, { video: 1299, sub: 999, open: [], suggested: [] });
    const u = undecidedPriceOps(s, 'starlight');
    for (const op of u.ops) ok(s, op, 'user');
    assert.deepEqual(studioModel(s).prices.open, ['video price', 'subscription price']);
    assert.equal(priceOps(s, { outlet: 'starlight', video: 'abc' }).error, 'A video price is a dollar amount, like 12.99.');
    const r = priceOps(s, { outlet: 'starlight', video: '14.99', sub: '$7.99' });
    assert.equal(r.line, '*We settle our Starlight prices: $14.99 a video, $7.99 a month for subscribers.*');
    for (const op of r.ops) ok(s, op, 'user');
    assert.deepEqual(studioModel(s).prices, { video: 1499, sub: 799, open: [], suggested: [] });
});

test('a registered channel with nothing on it says so, and an unposted video says it is not up anywhere', () => {
    const s = base(false);
    const t = renderPrompt(s, { budget: 8000 }).text;
    assert.match(t, /- First video \(video\): recorded; NOT posted anywhere yet/);
    assert.match(t, /- Starlight \(Harbor Lights\): [^\n]*nothing posted there yet: the page has no videos, so nobody can watch, view or buy anything on it/);
    assert.match(t, /Projects:[^]*- Starlight \(Harbor Lights\) is registered but EMPTY: nothing has been posted there yet/);
    applyOp(s, { op: 'project.release', project: 'first', outlet: 'starlight' }, { src: 'user' });
    assert.doesNotMatch(renderPrompt(s, { budget: 8000 }).text, /nothing posted there yet|NOT posted anywhere|EMPTY/);
});

test('talk about the channel or its numbers puts the empty channel at the top as a hard fact', () => {
    const s = base(false);
    assert.doesNotMatch(renderPrompt(s, { budget: 8000, recentText: 'They make lunch.' }).text, /Platform facts/);
    const t = renderPrompt(s, { budget: 8000, recentText: 'I check Tumblr and research how to market Starlight channels' }).text;
    assert.match(t, /Platform facts:\n- Starlight \(Harbor Lights\) is EMPTY: nothing has been posted there\. Until a video is actually posted on it, it has 0 views/);
    assert.ok(t.indexOf('Platform facts') < t.indexOf('Projects:'));
    assert.match(renderPrompt(s, { budget: 8000, recentText: 'Any new views?' }).text, /Platform facts/);
    applyOp(s, { op: 'project.release', project: 'first', outlet: 'starlight' }, { src: 'user' });
    const after = renderPrompt(s, { budget: 8000, recentText: 'Any new views on Starlight?' }).text;
    assert.doesNotMatch(after, /is EMPTY/);
    assert.match(after, /Platform facts:\n- Starlight \(Harbor Lights\) shows exactly this right now/, 'posted: the real numbers instead (0.75.4)');
});
