import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';

const AUD = { discovery: 1000, reach: 0, halfLife: 12, followRate: 0.05, subRate: 0.02, buyRate: 0.02, churn: 0.2, variance: 0, subPriceCents: 1000 };
function world() {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'fis', title: 'FIS', version: '1.0.0',
        start: { time: '2026-10-05T09:00', ops: [
            { op: 'place.add', name: 'Studio' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Studio' },
            { op: 'char.add', name: 'Robin Hale', location: 'Studio' },
            { op: 'char.add', name: 'Mara Lind' },
            { op: 'account.add', id: 'biz', name: 'Business', cents: 0 },
            { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'latenight', priceCents: 1500, payoutAccount: 'biz' },
            { op: 'audience.config', outlet: 'Starlight', ...AUD },
            { op: 'fans.config', outlet: 'Starlight', dmPerSubDay: 0.5, dmPerFollowerDay: 0, loyalPick: 1 },
        ] },
    });
}
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };
const days = (s, n) => { for (let i = 0; i < n; i++) ok(s, { op: 'clock.advance', minutes: 24 * 60 }); };

test('v0.99.42: a fan who is in the story (staying with the cast) gets no simulated messages; away, they still can', () => {
    for (const away of [false, true]) {
        const s = world();
        ok(s, { op: 'project.add', id: 'a', title: 'a' });
        ok(s, { op: 'project.release', project: 'a', outlet: 'Starlight' });
        days(s, 2);
        const o = s.outlets.starlight;
        // The only regular is the fan who became Mara.
        o.fans.loyal = { mara_x: 5 };
        o.fans.regulars = ['mara_x'];
        ok(s, { op: 'fan.person', outlet: 'Starlight', user: 'mara_x', who: 'Mara Lind' });
        if (!away) ok(s, { op: 'char.move', char: 'Mara Lind', to: 'Studio' }, 'model');
        const before = o.inbox.length, cBefore = o.comments.length;
        days(s, 6);
        const fresh = o.inbox.slice(before).filter(m => !m.about);
        assert.ok(fresh.length > 5, `messages keep coming (${fresh.length})`);
        const hers = fresh.filter(m => m.user === 'mara_x').length;
        if (away) assert.ok(hers > 0, 'not met yet: their handle still writes');
        else assert.equal(hers, 0, 'staying with the cast: never a simulated message from them');
        if (!away) assert.ok(!o.comments.slice(cBefore).some(c => c.user === 'mara_x'), 'nor comments');
    }
});
