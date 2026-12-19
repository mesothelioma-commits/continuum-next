import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { businessLines, openPerks } from '../src/state/business.js';
import { renderPrompt } from '../src/render.js';

const AUD = { discovery: 2000, reach: 0, halfLife: 12, followRate: 0.05, subRate: 0.02, buyRate: 0.02, churn: 0.2, variance: 0, subPriceCents: 1000 };
function world(extra = {}) {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'biz', title: 'Biz', version: '1.0.0',
        start: { time: '2026-10-05T09:00', ops: [
            { op: 'place.add', name: 'Studio' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Studio' },
            { op: 'char.add', name: 'Robin Hale', location: 'Studio' },
            { op: 'account.add', id: 'cash', name: 'Cash', cents: 100000 },
            { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'latenight', priceCents: 1500, payoutAccount: 'cash' },
            { op: 'audience.config', outlet: 'Starlight', ...AUD },
            { op: 'fans.config', outlet: 'Starlight', dmPerSubDay: 0, dmPerFollowerDay: 0, commentRate: 0 },
            { op: 'business.add', id: 'inkwell', name: 'Inkwell Tattoo', kind: 'tattoo studio', handle: 'inkwell.tattoo', knownBy: ['Sam'], client: 'Sam',
              tiers: [{ at: 2, text: 'a free touch-up', pct: 100 }, { at: 4, text: '20% off the next piece', pct: 20 }], ...extra },
        ] },
    });
}
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };
const no = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, false, `${op.op} should fail`); return r; };

test('naming a business: only fans who actually go count, weeks later; perks come by text, never on the site', () => {
    const s = world({ askConvert: 1 });
    ok(s, { op: 'project.add', id: 'a', title: 'First' });
    ok(s, { op: 'project.release', project: 'a', outlet: 'Starlight' });
    const o = s.outlets.starlight;
    const inbox0 = (o.inbox ??= []).length;
    for (const u of ['fan1', 'fan2', 'fan1']) ok(s, { op: 'comment.add', user: u, kind: 'question', text: 'Who did the tattoos?' });
    const [c1, c2, c3] = o.comments.slice(-3);
    for (const c of [c1, c2, c3]) {
        ok(s, { op: 'comment.set', comment: c.id, reply: 'Inkwell Tattoo, @inkwell.tattoo', by: 'Sam' });
        ok(s, { op: 'business.tag', business: '@inkwell.tattoo', item: c.id }, 'model');
    }
    no(s, { op: 'business.tag', business: 'inkwell', item: c1.id });
    const b = s.businesses.inkwell;
    assert.equal(b.told, 2, 'fan1 asked twice and counts once');
    assert.equal(b.leads.length, 2);
    ok(s, { op: 'clock.advance', minutes: 24 * 60 });
    assert.equal(b.referrals, 0, 'nobody gets tattooed the next day');
    for (let i = 0; i < 45; i++) ok(s, { op: 'clock.advance', minutes: 24 * 60 });
    assert.equal(b.referrals, 2);
    assert.ok(openPerks(b).some(p => p.text === 'a free touch-up'));
    assert.ok(!o.inbox.slice(inbox0).some(m => m.business), 'the business never writes on the site');
    assert.ok(!o.promos?.some(w => /Shared by/.test(w.site)), 'no reposts');
    const text = s.texts.find(t => t.to === 'sam-carter' && /free touch-up is yours/.test(t.text));
    assert.ok(text && text.from === 'Inkwell Tattoo', 'the studio texts its client');
    assert.match(businessLines(s).join('\n'), /not used yet: a free touch-up/);
    assert.match(renderPrompt(s, { budget: 20000 }).text, /Businesses they know/);
    // Paying: the free touch-up costs nothing; the next piece costs full price.
    ok(s, { op: 'business.buy', business: 'inkwell', what: 'touch-up', priceCents: 8000, account: 'cash' }, 'model');
    const after = s.accounts.cash.cents;
    ok(s, { op: 'business.buy', business: 'inkwell', what: 'new piece', priceCents: 30000, account: 'cash' }, 'model');
    assert.equal(s.accounts.cash.cents, after - 30000);
    // The model may name the artist, but not change perks.
    ok(s, { op: 'business.set', business: 'inkwell', person: 'Jo Park' }, 'model');
    no(s, { op: 'business.set', business: 'inkwell', tiers: [] });
});

test('most people told never go; a tagged release sends a few viewers; replay is identical', () => {
    const run = () => {
        const s = world();
        ok(s, { op: 'project.add', id: 'a', title: 'First' });
        ok(s, { op: 'project.release', project: 'a', outlet: 'Starlight' });
        for (let i = 0; i < 40; i++) {
            ok(s, { op: 'comment.add', user: `fan${i}`, kind: 'question', text: 'Who did them?' });
            ok(s, { op: 'business.tag', business: 'inkwell', item: s.outlets.starlight.comments.at(-1).id });
        }
        ok(s, { op: 'business.tag', business: 'inkwell', project: 'a' });
        for (let i = 0; i < 60; i++) ok(s, { op: 'clock.advance', minutes: 24 * 60 });
        return s;
    };
    const s = run(), t = run();
    assert.deepEqual(s.businesses, t.businesses, 'deterministic');
    const b = s.businesses.inkwell;
    const askers = b.leads.filter(l => l.user).length;
    assert.ok(askers > 2 && askers < 20, `about a quarter of 40 go: ${askers}`);
    assert.equal(b.referrals, b.leads.filter(l => l.done).length);
});
