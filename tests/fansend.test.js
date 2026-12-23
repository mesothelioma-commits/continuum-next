// Drafts and sends (v0.98.4): typed-out words become a draft, "I send it" sends it, and a video sent to
// the fan who ordered it delivers their custom.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { composedDrafts, sendDrafts } from '../src/fansend.js';

const AUD = { discovery: 1000, reach: 0, halfLife: 12, followRate: 0.05, subRate: 0.02, buyRate: 0.02, churn: 0.2, variance: 0, subPriceCents: 1000 };
function world(fans = {}) {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'fans', title: 'Fans', version: '1.0.0',
        start: { time: '2026-10-05T09:00', ops: [
            { op: 'place.add', name: 'Studio' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Studio' },
            { op: 'char.add', name: 'Robin Hale', location: 'Studio' },
            { op: 'account.add', id: 'biz', name: 'Business', cents: 0 },
            { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'latenight', priceCents: 1500, payoutAccount: 'biz' },
            { op: 'audience.config', outlet: 'Starlight', ...AUD },
            { op: 'fans.config', outlet: 'Starlight', dmPerSubDay: 0, dmPerFollowerDay: 0, ...fans },
        ] },
    });
}
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };
const MSG = 'Hi! We have you down for Saturday at seven, the corner table by the window. See you there!';
const REPLY = `*She grabs her phone.*\n\n*Typing:* "'${MSG}'"\n\n*She turns the screen toward him.* "Send it when you're ready."`;

function focusedMessage() {
    const s = world();
    const { id } = ok(s, { op: 'message.add', outlet: 'Starlight', user: 'kestrel22', text: 'Can not wait to meet you two' });
    ok(s, { op: 'fans.focus', item: id, solo: true });
    return { s, id, x: s.outlets.starlight.inbox.find(m => m.id === id) };
}

test('v0.98.4: words typed out for the fan in focus become a draft, and "I send the message" sends it', () => {
    const { s, id, x } = focusedMessage();
    const drafts = composedDrafts(s, REPLY, 'Robin Hale');
    assert.deepEqual(drafts, [{ op: 'fans.draft', item: id, text: MSG, by: 'Robin Hale' }]);
    for (const op of drafts) ok(s, op, 'model');
    assert.deepEqual(sendDrafts(s, '*I send the message* "Sounds good"'.replace('send', "don't send")), []);
    assert.deepEqual(sendDrafts(s, 'Looks good to me'), []);
    const sends = sendDrafts(s, '*I send the message*\n"I am excited"');
    assert.deepEqual(sends, [{ op: 'message.reply', message: id, text: MSG, by: 'Robin Hale' }]);
    for (const op of sends) ok(s, op, 'model');
    assert.equal(x.reply, MSG);
    assert.equal(x.replyBy, 'Robin Hale');
    assert.equal(x.draft, undefined);
    assert.deepEqual(sendDrafts(s, '*I send the message*'), [], 'nothing left to send');
});

test('v0.98.4: a reply that shows the typed message going out sends it at once; a text to someone else is left alone', () => {
    const { s, id } = focusedMessage();
    assert.deepEqual(composedDrafts(s, `*Typing:* "${MSG}" *She hits send.*`, 'Robin Hale'), [{ op: 'message.reply', message: id, text: MSG, by: 'Robin Hale' }]);
    assert.deepEqual(composedDrafts(s, REPLY, 'Robin Hale', [{ op: 'text.add', from: 'Robin Hale', to: 'Sam Carter', text: MSG }]), []);
    assert.deepEqual(composedDrafts(s, REPLY, 'Robin Hale', [{ op: 'message.reply', message: id, text: 'Yes' }]), [], 'the tracker already answered it');
    assert.deepEqual(composedDrafts(s, `She says "${MSG}" out loud.`, 'Robin Hale'), [], 'said, not typed');
    const s2 = world();
    ok(s2, { op: 'message.add', outlet: 'Starlight', user: 'kestrel22', text: 'Can not wait to meet you two' });
    assert.deepEqual(composedDrafts(s2, REPLY, 'Robin Hale'), [], 'no fan in focus');
});

test('v0.98.4: a video sent to the fan who ordered it delivers the custom, even from a camera nobody holds', () => {
    const s = world({ requestShare: 1, callShare: 0, tipShare: 0, meetShare: 0, dmPerSubDay: 3 });
    ok(s, { op: 'project.add', id: 'a', title: 'a' });
    ok(s, { op: 'project.release', project: 'a', outlet: 'Starlight' });
    const o = s.outlets.starlight;
    let r = null;
    for (let i = 0; i < 10 && !r; i++) {
        o.metrics.subscribers = Math.max(o.metrics.subscribers ?? 0, 40);
        ok(s, { op: 'clock.advance', minutes: 24 * 60 });
        r = o.inbox.find(m => m.req?.kind === 'video' && m.req.status === 'new');
    }
    assert.ok(r, 'a video request came in');
    ok(s, { op: 'request.answer', request: r.id, answer: 'accept' }, 'model');
    ok(s, { op: 'project.add', id: 'custom', title: 'Custom' });
    ok(s, { op: 'project.record', project: 'custom', on: true });
    ok(s, { op: 'clock.advance', minutes: 10 });
    ok(s, { op: 'project.record', project: 'custom', on: false });
    const media = Object.values(s.media).find(m => m.project === 'custom');
    assert.ok(media.copies.every(c => !c.holder), 'the take sits on a camera nobody holds');
    const before = o.receipts.length;
    ok(s, { op: 'media.send', media: media.id, from: 'Robin Hale', to: r.user, via: 'message' }, 'model');
    assert.equal(r.req.status, 'delivered');
    assert.equal(r.req.paidCents, r.req.priceCents);
    assert.equal(o.receipts.length, before + 1);
});
