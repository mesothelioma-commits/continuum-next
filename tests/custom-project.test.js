import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { openRequests } from '../src/state/fans.js';
import { renderPrompt } from '../src/render.js';

const AUD = { discovery: 1000, reach: 0, halfLife: 12, followRate: 0.05, subRate: 0.02, buyRate: 0.02, churn: 0.2, variance: 0, subPriceCents: 1000 };
function world() {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'cp', title: 'CP', version: '1.0.0',
        start: { time: '2026-10-05T09:00', ops: [
            { op: 'place.add', name: 'Studio' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Studio' },
            { op: 'char.add', name: 'Robin Hale', location: 'Studio' },
            { op: 'account.add', id: 'biz', name: 'Business', cents: 0 },
            { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'latenight', priceCents: 1500, payoutAccount: 'biz' },
            { op: 'audience.config', outlet: 'Starlight', ...AUD },
            { op: 'fans.config', outlet: 'Starlight', dmPerSubDay: 0.5, dmPerFollowerDay: 0, requestShare: 1, callShare: 0, tipShare: 0 },
        ] },
    });
}
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };
const days = (s, n) => { for (let i = 0; i < n; i++) ok(s, { op: 'clock.advance', minutes: 24 * 60 }); };

function setup() {
    const s = world();
    ok(s, { op: 'project.add', id: 'a', title: 'a' });
    ok(s, { op: 'project.release', project: 'a', outlet: 'Starlight' });
    days(s, 2);
    const m = openRequests(s.outlets.starlight).find(x => x.req.kind === 'video');
    assert.ok(m, 'a video request');
    ok(s, { op: 'request.answer', request: m.id, answer: 'accept' }, 'model');
    return { s, m };
}

test('v0.99.43: a custom filmed as a project and delivered is the fan\'s: never posted by the story, said plainly', () => {
    const { s, m } = setup();
    // Named for the fan, as the tracker does: linked without being told.
    const name = m.user.replace(/[\d_.\-]+$/, '');
    ok(s, { op: 'project.record', on: true, project: `film-${name}-s-custom`, kind: 'video' }, 'model');
    ok(s, { op: 'clock.advance', minutes: 20 });
    const id = Object.values(s.projects).find(p => p.recording).id;
    ok(s, { op: 'project.record', on: false, project: id }, 'model');
    ok(s, { op: 'project.add', id: 'b', title: 'Next channel video' });
    ok(s, { op: 'request.deliver', request: m.id }, 'model');
    const p = s.projects[id];
    assert.equal(p.custom.user, m.user);
    assert.equal(s.projects.b.custom, undefined, 'the other project is not the fan\'s');
    assert.ok(Object.values(s.media).filter(x => x.project === id).every(x => x.purpose !== 'channel'));
    const r = applyOp(s, { op: 'project.release', project: id, outlet: 'Starlight' }, { src: 'model' });
    assert.equal(r.ok, false);
    assert.match(r.reason, /custom/);
    const text = renderPrompt(s, { budget: 30000 }).text;
    assert.match(text, new RegExp(`${m.user}'s custom, sent to them .*never posted`));
    assert.doesNotMatch(text.split('\n').find(l => l.includes(p.title)) ?? '', /NOT posted anywhere yet/);
    ok(s, { op: 'project.release', project: 'b', outlet: 'Starlight' }, 'model');
});

test('v0.99.43: request.deliver can name the project; a posted project is left as it is', () => {
    const { s, m } = setup();
    ok(s, { op: 'project.add', id: 'c', title: 'Made for a fan' });
    ok(s, { op: 'request.deliver', request: m.id, project: 'c' }, 'model');
    assert.equal(s.projects.c.custom.request, m.id);
    assert.equal(s.projects.a.custom, undefined);
});
