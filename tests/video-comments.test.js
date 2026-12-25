import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { LIVE_COMMENTS, videoComments } from '../src/state/fans.js';
import { videoPageModel } from '../app/fans.mjs';

function world() {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'vc', title: 'Video comments', version: '1.0.0',
        start: { time: '2026-10-05T09:00', ops: [
            { op: 'place.add', name: 'Studio' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Studio' },
            { op: 'account.add', id: 'biz', name: 'Business', cents: 0 },
            { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'latenight', priceCents: 1500, payoutAccount: 'biz' },
            { op: 'fans.config', outlet: 'Starlight', commentRate: 0, dmPerSubDay: 0, dmPerFollowerDay: 0 },
        ] },
    });
}
const ok = (s, op) => { const r = applyOp(s, op, { src: 'user' }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };

test('comments past the live 300 move to an archive, and a video page lists them all, oldest first', () => {
    const s = world();
    for (const id of ['a', 'b']) { ok(s, { op: 'project.add', id, title: id }); ok(s, { op: 'project.release', project: id, outlet: 'Starlight' }); }
    for (let i = 0; i < 400; i++) {
        ok(s, { op: 'comment.add', project: i % 2 ? 'b' : 'a', user: `fan${i}`, text: `comment ${i}`, ...(i === 0 ? { reply: 'thanks!' } : {}) });
        ok(s, { op: 'clock.advance', minutes: 1 });
    }
    const o = s.outlets.starlight;
    assert.equal(o.comments.length, LIVE_COMMENTS);
    assert.equal(o.pastComments.length, 100);
    const a = videoComments(o, 'a');
    assert.equal(a.length, 200);
    assert.equal(a[0].text, 'comment 0');
    assert.equal(a[0].reply, 'thanks!');
    assert.ok(a.every((c, i) => !i || a[i - 1].at <= c.at));
    const page = videoPageModel(s, o, 'b');
    assert.equal(page.title, 'b');
    assert.equal(page.comments.length, 200);
    assert.equal(page.comments[0].text, 'comment 1');
    assert.equal(page.comments[0].live, false);
    assert.equal(page.comments.at(-1).live, true);
    assert.equal(videoPageModel(s, o, 'nope'), null);
    // Blocking a fan hides their archived comments too.
    ok(s, { op: 'comment.add', project: 'b', user: 'fan1', text: 'back again' });
    ok(s, { op: 'fan.block', user: 'fan1' });
    const b = videoComments(o, 'b');
    assert.equal(b[0].text, 'comment 3');
    assert.ok(!b.some(c => c.user === 'fan1'));
});
