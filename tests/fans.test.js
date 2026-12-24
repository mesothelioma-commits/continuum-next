import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { communityLine, engagement, fanLines, fanStateLine, ignored, inboxLine, openRequests, retention, showLine, unread } from '../src/state/fans.js';
import { statsLine } from '../src/state/production.js';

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
            { op: 'fans.config', outlet: 'Starlight', dmPerSubDay: 0.5, dmPerFollowerDay: 0, ...fans },
        ] },
    });
}
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };
const no = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, false, `${op.op} should fail`); return r; };
const release = (s, id) => { ok(s, { op: 'project.add', id, title: id }); ok(s, { op: 'project.release', project: id, outlet: 'Starlight' }); };
const days = (s, n) => { for (let i = 0; i < n; i++) ok(s, { op: 'clock.advance', minutes: 24 * 60 }); };
const net = s => s.outlets.starlight.receipts.reduce((a, r) => a + r.net, 0);

test('viewers comment on releases; the stats line shows new comments and reading marks them read', () => {
    const s = world();
    release(s, 'a');
    days(s, 3);
    const o = s.outlets.starlight;
    assert.ok(Math.abs(o.comments.length - 20) <= 1, `about 2% of 1000 views comment, got ${o.comments.length}`);
    assert.ok(o.comments.every(c => c.text && c.user && !c.read));
    assert.match(statsLine(s), /\d+ new comments, newest: /);
    ok(s, { op: 'fans.read', what: 'comments' }, 'model');
    assert.equal(unread(o).comments.length, 0);
    assert.match(statsLine(s), /no new comments/);
});

test('messages, tips and requests arrive with the audience, and replay identically', () => {
    const run = () => { const s = world({ requestShare: 0.4, callShare: 0.1, tipShare: 0.3 }); release(s, 'a'); days(s, 6); return s; };
    const s = run(), t = run();
    const o = s.outlets.starlight;
    assert.deepEqual(o.inbox, t.outlets.starlight.inbox, 'deterministic');
    assert.ok(o.inbox.length >= 10, `inbox ${o.inbox.length}`);
    const kinds = new Set(o.inbox.map(m => m.kind));
    assert.ok(kinds.has('request') && kinds.has('tip') && kinds.has('message'), [...kinds].join());
    const tips = o.inbox.filter(m => m.kind === 'tip').reduce((a, m) => a + m.tipCents, 0);
    assert.ok(o.receipts.some(r => /^tip from/.test(r.memo)));
    assert.equal(o.receipts.filter(r => /^tip from/.test(r.memo)).reduce((a, r) => a + r.gross, 0), tips);
    // v0.98.11: counts only, and silent: no lock-screen previews, no buzzing phones.
    assert.match(fanLines(s).join('\n'), /Waiting unopened on Starlight: \d+ messages/);
    assert.match(fanLines(s).join('\n'), /Starlight is silent: never show a phone buzzing/);
    assert.doesNotMatch(fanLines(s).join('\n'), /lock-screen preview|notifications on their phones/);
});

test('a request: accept and deliver pays; unanswered requests expire; the tracker cannot invent or deliver early', () => {
    const s = world({ requestShare: 1, callShare: 0, tipShare: 0 });
    release(s, 'a');
    days(s, 2);
    const o = s.outlets.starlight;
    const [m, m2] = openRequests(o);
    assert.ok(m && m2);
    no(s, { op: 'request.deliver', request: m.id });
    ok(s, { op: 'request.answer', request: m.id, answer: 'accept' }, 'model');
    no(s, { op: 'request.answer', request: m.id, answer: 'decline' });
    // v0.98.12: the to-do and schedule entry for making it close on delivery; others stay.
    ok(s, { op: 'thread.add', title: `Film ${m.user}'s custom video and send it` });
    ok(s, { op: 'thread.add', title: `Answer ${m.user} about a meetup` });
    ok(s, { op: 'event.add', title: `Record ${m.user}'s custom: intro + scene`, at: s.clock.now.slice(0, 11) + '23:00' });
    const before = net(s);
    ok(s, { op: 'request.deliver', request: m.id }, 'model');
    assert.equal(m.req.status, 'delivered');
    const st = Object.fromEntries(Object.values(s.threads).map(t => [t.title, t.status]));
    assert.equal(st[`Film ${m.user}'s custom video and send it`], 'done');
    assert.equal(st[`Answer ${m.user} about a meetup`], 'open');
    assert.equal(Object.values(s.schedule).find(e => e.title.startsWith('Record'))?.status, 'done');
    assert.equal(net(s) - before, Math.round(m.req.priceCents * (100 - o.feePct) / 100), 'paid minus the platform fee');
    ok(s, { op: 'fans.read', what: 'inbox' }, 'model');
    assert.match(inboxLine(s), /no new messages|new:/);
    ok(s, { op: 'clock.advance', minutes: 73 * 60 });
    assert.equal(m2.req.status, 'expired', 'nobody answered for 3 days');
    no(s, { op: 'request.answer', request: 'm9999', answer: 'accept' });
});

test('a counter-offer: the fan answers hours later, accepting a modest raise and refusing a greedy one', () => {
    const s = world({ requestShare: 1, callShare: 0, tipShare: 0 });
    release(s, 'a');
    days(s, 2);
    const [a, b] = openRequests(s.outlets.starlight);
    ok(s, { op: 'request.answer', request: a.id, answer: 'counter', priceCents: Math.round(a.req.priceCents * 1.1) }, 'model');
    ok(s, { op: 'request.answer', request: b.id, answer: 'counter', priceCents: b.req.priceCents * 5 }, 'model');
    assert.equal(a.req.status, 'countered');
    const n = s.outlets.starlight.inbox.length;
    ok(s, { op: 'clock.advance', minutes: 8 * 60 + 5 });
    assert.equal(a.req.status, 'accepted');
    assert.equal(a.req.priceCents, Math.round(a.req.priceCents));
    assert.equal(b.req.status, 'refused');
    assert.ok(s.outlets.starlight.inbox.slice(n).some(m => m.about === a.id), 'the fan writes back');
});

test('a call pays per minute once it has taken place; replying to fans helps the next release', () => {
    const s = world({ requestShare: 0, callShare: 1, tipShare: 0 });
    release(s, 'a');
    days(s, 1);
    const [c] = openRequests(s.outlets.starlight);
    assert.ok(['videoCall', 'audioCall'].includes(c.req.kind));
    ok(s, { op: 'request.answer', request: c.id, answer: 'accept' }, 'model');
    no(s, { op: 'request.deliver', request: c.id, minutes: 10 });
    while (s.clock.now < c.req.callAt) ok(s, { op: 'clock.advance', minutes: 60 });
    const before = net(s);
    ok(s, { op: 'request.deliver', request: c.id, minutes: 12 }, 'model');
    assert.equal(net(s) - before, Math.round(12 * c.req.perMinCents * (100 - s.outlets.starlight.feePct) / 100));
    assert.match(fanStateLine(s), /^Fans: Starlight: /);
    const com = s.outlets.starlight.comments.at(-1);
    ok(s, { op: 'comment.set', comment: com.id, reply: 'Thank you!' }, 'model');
    ok(s, { op: 'comment.set', comment: com.id, pinned: true }, 'model');
    ok(s, { op: 'comment.add', user: 'quiet_one', text: 'Loved the ending' }, 'model');
    assert.match(fanLines(s).join('\n'), /Loved the ending/);
});

test('fan settings are the campaign\'s; a platform without them gets no fans', () => {
    const s = world();
    no(s, { op: 'fans.config', outlet: 'Starlight', commentRate: 1 });
    no(s, { op: 'fans.config', outlet: 'Starlight', menu: { pizza: {} } }, 'user');
    ok(s, { op: 'fans.config', outlet: 'Starlight', off: true });
    release(s, 'a');
    days(s, 3);
    assert.equal(s.outlets.starlight.comments, undefined);
    assert.equal(fanLines(s).length, 0);
    no(s, { op: 'fans.read' });
});

test('showing a fan item brings it into the scene; a draft is kept until it is sent; the fan may write back', () => {
    const s = world({ requestShare: 0, callShare: 0, tipShare: 0 });
    release(s, 'a');
    days(s, 2);
    const o = s.outlets.starlight;
    const c = o.comments[0];
    const { line, op } = showLine(s, c.id);
    assert.match(line, new RegExp(`^\\*I show Robin the comment from ${c.user} on "a": `));
    ok(s, op, 'action');
    assert.ok(c.read);
    let p = fanLines(s).join('\n');
    assert.match(p, /open on the screen and being talked about now/);
    assert.match(p, /Not answered yet/);
    assert.match(p, /Robin has a real opinion/);
    assert.match(fanStateLine(s), new RegExp(`open on screen now: \\[${c.id}\\]`));
    // Robin suggests the words; nothing is sent yet.
    ok(s, { op: 'fans.draft', item: c.id, text: 'Thank you, that means a lot', by: 'Robin' }, 'model');
    assert.equal(c.reply, undefined);
    assert.match(fanLines(s).join('\n'), /Draft reply so far \(Robin Hale's words\), not sent: "Thank you, that means a lot"/);
    // Sent with the draft's words: the draft's author is kept.
    ok(s, { op: 'comment.set', comment: c.id, reply: 'Thank you, that means a lot' }, 'model');
    assert.equal(c.replyBy, 'Robin Hale');
    assert.equal(c.draft, undefined);
    no(s, { op: 'fans.draft', item: c.id, text: 'again' });
    // Replay-safe ids: other messages keep their numbers. The fan may answer within six hours.
    const seq = s.fanSeq;
    ok(s, { op: 'clock.advance', minutes: 400 });
    const back = o.inbox.find(m => m.about === c.id);
    if (back) { assert.equal(back.id, `${c.id}r`); assert.ok(back.text); }
    assert.ok(c.followed);
    assert.ok(s.fanSeq >= seq);
    // Focus fades after three hours.
    ok(s, { op: 'clock.advance', minutes: 200 });
    assert.doesNotMatch(fanLines(s).join('\n'), /open on the screen/);
});

test('a request can be answered together with the words sent back', () => {
    const s = world({ requestShare: 1, callShare: 0, tipShare: 0 });
    release(s, 'a');
    days(s, 2);
    const m = openRequests(s.outlets.starlight)[0];
    ok(s, { op: 'fans.focus', item: m.id }, 'model');
    ok(s, { op: 'fans.draft', item: m.id, text: 'Happy to! We will have it to you by Friday', by: 'Robin Hale' }, 'model');
    ok(s, { op: 'request.answer', request: m.id, answer: 'accept', text: 'Happy to! We will have it to you by Friday', by: 'Robin' }, 'model');
    assert.equal(m.req.status, 'accepted');
    assert.equal(m.reply, 'Happy to! We will have it to you by Friday');
    assert.equal(m.replyBy, 'Robin Hale');
    assert.match(fanLines(s).join('\n'), /They already replied \(Robin Hale\)/);
});

test('a reply the story does not send yet is kept as a draft', async () => {
    const { sendGuard } = await import('../src/extract.js');
    const ops = [{ op: 'request.answer', request: 'm9', answer: 'accept', text: 'Happy to', by: 'Robin' }, { op: 'clock.advance', minutes: 3 }];
    const talk = sendGuard(ops, ['*Robin reads it.* "Right. I\'ll do it tonight."']);
    assert.deepEqual(talk.ops[0], { op: 'fans.draft', item: 'm9', text: 'Happy to', by: 'Robin' });
    assert.equal(talk.ops.length, 2);
    assert.equal(talk.notes.length, 1);
    const sent = sendGuard(ops, ['*She types it and sends it.*']);
    assert.deepEqual(sent.ops, ops);
    const pin = sendGuard([{ op: 'comment.set', comment: 'c3', reply: 'Thanks!', pinned: true }], ['"We should pin that."']);
    assert.deepEqual(pin.ops, [{ op: 'fans.draft', item: 'c3', text: 'Thanks!' }, { op: 'comment.set', comment: 'c3', pinned: true }]);
});

test('replies keep subscribers, make regulars, and are sometimes shared; ignoring questions costs follows', async () => {
    const { churnRate } = await import('../src/state/media.js');
    const s = world({ requestShare: 0.3, callShare: 0, tipShare: 0.2, shareChance: 1, shareMin: 100, shareMax: 100 });
    release(s, 'a');
    days(s, 1);
    const o = s.outlets.starlight;
    const base = churnRate(s, o);
    // Word of mouth: with shareChance 1 every reply brings a wave of about 100 viewers (quality 5 → ×1).
    const c = o.comments.find(x => x.kind !== 'creepy');
    ok(s, { op: 'comment.set', comment: c.id, reply: 'Thank you so much!', by: 'Robin' }, 'model');
    const wave = o.promos.find(w => w.share);
    assert.equal(wave.total, 100);
    assert.equal(wave.site, 'Word of mouth');
    assert.equal(c.shared, 100);
    const views = o.metrics.views;
    ok(s, { op: 'clock.advance', minutes: 24 * 60 });
    assert.ok(o.metrics.views > views, 'the shared reply brings viewers');
    // Retention: one reply out of ten cuts cancellations by 1.5%; ten replies by 15%.
    assert.ok(Math.abs(retention(s, o) - (1 - 0.015 * (c.badge === 'subscriber' ? 2 : 1))) < 1e-9);
    for (const x of o.comments.filter(x => !x.reply).slice(0, 12)) ok(s, { op: 'comment.set', comment: x.id, reply: 'Thanks!' });
    assert.ok(Math.abs(retention(s, o) - 0.85) < 1e-9);
    assert.ok(churnRate(s, o) < base);
    // Regulars: the fans answered now write more of the messages.
    assert.ok(Object.keys(o.fans.loyal).length >= 10);
    const before = o.inbox.length;
    days(s, 6);
    const fresh = o.inbox.slice(before).filter(m => !m.about);
    assert.ok(fresh.some(m => m.regular), 'some new messages come from regulars');
    assert.ok(fresh.filter(m => m.regular).every(m => o.fans.loyal[m.user]));
    // Ignoring: questions and requests left for two days each cost 1% of follows, up to 10%.
    const t = world({ requestShare: 0, callShare: 0, tipShare: 0 });
    release(t, 'a');
    days(t, 3);
    const q = t.outlets.starlight;
    const n = ignored(q, t.clock.now).length;
    assert.ok(n > 0, 'some questions went unanswered');
    assert.ok(Math.abs(engagement(t, q) - (1 - Math.min(0.1, 0.01 * n))) < 1e-9);
    assert.match(communityLine(t, q), /left unanswered \(−\d+%\)/);
});

test('a fan can be messaged privately and answers; a creepy one answers in kind; blocking hides them', () => {
    const s = world({ requestShare: 0, callShare: 0, tipShare: 0 });
    release(s, 'a');
    days(s, 3);
    const o = s.outlets.starlight;
    const nice = o.comments.find(c => c.kind === 'praise');
    ok(s, { op: 'comment.add', user: 'lurker_x', kind: 'creepy', text: 'Robin message me privately' });
    const creep = o.comments.find(c => c.user === 'lurker_x');
    ok(s, { op: 'fan.dm', to: nice.id, text: 'Thank you so much for watching!', by: 'Robin' }, 'model');
    const dm = o.inbox.find(m => m.outbound);
    assert.equal(dm.id, `${nice.id}d`);
    assert.equal(dm.by, 'Robin Hale');
    assert.match(fanLines(s).join('\n'), /Private message sent to .+ by Robin Hale: "Thank you so much for watching!"/);
    ok(s, { op: 'fan.dm', to: creep.id, text: 'Hi there', by: 'Sam' });
    ok(s, { op: 'clock.advance', minutes: 400 });
    const answers = o.inbox.filter(m => m.about === dm.id || m.about === `${creep.id}d`);
    for (const a of answers) {
        const creepy = a.user === creep.user;
        assert.ok(creepy ? /\$50|Washington|just for me|meet|isn't in the videos/.test(a.text) : /messag|DM|fan|reaching/i.test(a.text), a.text);
    }
    // Block: hidden from the story, and messaging them is refused.
    ok(s, { op: 'fan.block', user: creep.user });
    assert.ok(o.comments.filter(c => c.user === creep.user).every(c => c.blocked));
    assert.doesNotMatch(fanLines(s).join('\n').replace(/Blocked on [^\n]*/, ''), new RegExp(creep.user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    no(s, { op: 'fan.dm', to: creep.id, text: 'hello again' });
});

test('v0.78.1: the story\'s notes name a released video by listing, video and release number; a plan says it is not filmed', async () => {
    const { videoName, releaseNumber } = await import('../src/state/fans.js');
    const s = { projects: {
        a: { id: 'a', title: 'First night', release: { outlet: 'v', title: 'Real first timers', at: '2026-10-05T17:00:00' } },
        b: { id: 'b', title: 'Second', release: { outlet: 'v', at: '2026-10-07T17:00:00' } },
        c: { id: 'c', title: 'Planned one' },
    } };
    assert.equal(releaseNumber(s, s.projects.a), 1);
    assert.equal(videoName(s, s.projects.a), '"Real first timers" (the video "First night", their first release)');
    assert.equal(videoName(s, s.projects.b), '"Second" (their second release)');
    assert.equal(videoName(s, s.projects.c), '"Planned one"');
});

test('v0.88.1: a fan asked something in a private message answers it; the public reply gets no separate answer; a later creepy comment does not make it creepy', async () => {
    const { writerPrompt } = await import('../src/state/fantext.js');
    const s = world({ requestShare: 0, callShare: 0, tipShare: 0 });
    release(s, 'a');
    days(s, 3);
    const o = s.outlets.starlight;
    const c = o.comments.find(x => x.kind === 'request' || x.kind === 'praise');
    ok(s, { op: 'comment.set', comment: c.id, reply: 'We will talk about it.', by: 'Robin' });
    ok(s, { op: 'fan.dm', to: c.id, text: 'What are you picturing, and how long?', by: 'Sam' });
    ok(s, { op: 'clock.advance', minutes: 10 });
    ok(s, { op: 'comment.add', user: c.user, kind: 'creepy', text: 'Robin message me privately' });
    ok(s, { op: 'clock.advance', minutes: 400 });
    const answers = o.inbox.filter(m => m.user === c.user && m.about && !m.outbound);
    assert.deepEqual(answers.map(a => a.about), [`${c.id}d`]);
    const a = answers[0];
    assert.equal(a.followUp, 'answer');
    const { prompt, systemPrompt } = writerPrompt(s, null, [{ o, x: a }]);
    assert.match(prompt, /Sam wrote to them privately: "What are you picturing, and how long\?"/);
    assert.match(prompt, /answer Sam's question with concrete details/);
    assert.match(prompt, /gist \(their mood only\)/);
    assert.match(systemPrompt, /never ignore the question or just say thanks/);
});

test('v0.90: offers rise with subscribers and for high-end clientele; wealthy fans offer several times more', async () => {
    const { priceLevel } = await import('../src/state/fans.js');
    const o = { fans: {}, metrics: { subscribers: 6 } };
    assert.equal(priceLevel(o), 1);
    o.metrics.subscribers = 500; assert.equal(priceLevel(o), 1.75);
    o.metrics.subscribers = 20000; assert.equal(priceLevel(o), 6);
    o.fans.premium = 1; assert.equal(priceLevel(o), 15);
    o.fans.priceGrowth = 0; assert.equal(priceLevel(o), 2.5);

    const run = (cfg, subs) => {
        const s = world({ requestShare: 0.5, callShare: 0, tipShare: 0, ...cfg });
        release(s, 'a');
        s.outlets.starlight.metrics = { ...(s.outlets.starlight.metrics ?? {}), subscribers: subs };
        for (let i = 0; i < 20; i++) { s.outlets.starlight.metrics.subscribers = subs; ok(s, { op: 'clock.advance', minutes: 24 * 60 }); }
        return s.outlets.starlight.inbox.filter(m => m.req && m.req.kind === 'video');
    };
    const small = run({}, 5), big = run({}, 20000);
    assert.ok(small.length > 3 && big.length > 3);
    assert.ok(small.every(m => m.req.priceCents >= 6000 && m.req.priceCents <= 20000), 'beginner custom videos: $60–200');
    assert.ok(big.every(m => m.req.priceCents >= 36000 && m.req.priceCents <= 120000), 'a big channel: six times that');
    const rich = run({ richShare: 1 }, 5);
    assert.ok(rich.every(m => m.req.rich && m.req.priceCents >= 18000 && m.req.priceCents <= 120000));
});

test('v0.90: paid meetups are opt-in, priced by the hour from real rates, countered by the hour and paid in person', () => {
    const s = world({ requestShare: 0, callShare: 0, tipShare: 0, dmPerSubDay: 2, meetShare: 1 });
    release(s, 'a');
    days(s, 3);
    const o = s.outlets.starlight;
    assert.equal(o.inbox.filter(m => m.req?.kind === 'meet').length, 0, 'off by default');
    ok(s, { op: 'fans.config', outlet: 'Starlight', meets: 1 });
    for (let i = 0; i < 4; i++) { o.metrics.subscribers = Math.max(o.metrics.subscribers ?? 0, 20); ok(s, { op: 'clock.advance', minutes: 24 * 60 }); }
    const meets = o.inbox.filter(m => m.req?.kind === 'meet');
    assert.ok(meets.length > 0);
    for (const m of meets) {
        const hourly = m.req.perMinCents * 60;
        assert.ok(hourly >= 18000 && hourly <= 42000 * 1.01, `hourly ${hourly}`);
        assert.ok(m.req.minutes >= 60 && m.req.minutes <= 180);
        assert.match(m.text, /\$\d+ an hour|\$\d+\/hour/);
    }
    const m = meets.filter(x => x.req.status === 'new').at(-1);
    ok(s, { op: 'request.answer', request: m.id, answer: 'counter', priceCents: 30000 });
    assert.equal(m.req.counterCents * 60, 30000);
    m.req.status = 'new'; delete m.req.counterCents;
    ok(s, { op: 'request.answer', request: m.id, answer: 'accept' });
    const before = s.accounts.biz.cents, platform = net(s);
    ok(s, { op: 'request.deliver', request: m.id, minutes: 120 });
    assert.equal(s.accounts.biz.cents - before, Math.round(120 * m.req.perMinCents), 'paid in full, no platform fee');
    assert.equal(net(s), platform, 'not a platform sale');
});

test('v0.90: the fan writer may not add a price an item does not have', async () => {
    const { parseWriter } = await import('../src/state/fantext.js');
    const x = { id: 'c1', text: 'Do one where you talk to the camera', kind: 'request' };
    assert.deepEqual(parseWriter('{"c1": "talk to the camera pls, i\'d pay 15 bucks for that"}', [{ x }]), {});
    assert.deepEqual(parseWriter('{"c1": "talk to the camera pls"}', [{ x }]), { c1: 'talk to the camera pls' });
});

test('v0.91: a price offered to a fan becomes a request; the fan answers yes, haggles or says no', async () => {
    const { fanThread } = await import('../src/state/fans.js');
    const outcomes = new Set();
    for (const price of [8000, 30000, 200000]) {
        for (let k = 0; k < 6; k++) {
            const s = world({ requestShare: 0, callShare: 0, tipShare: 0 });
            release(s, 'a');
            days(s, 2 + k);
            const o = s.outlets.starlight;
            const c = o.comments.find(c => !c.blocked);
            ok(s, { op: 'comment.set', comment: c.id, reply: 'Love that idea, want a custom?', by: 'Robin Hale' });
            const { id } = ok(s, { op: 'request.offer', user: c.user, kind: 'video', priceCents: price, days: 4, text: 'Intro talking to you, then a short scene', by: 'Robin Hale' });
            const m = o.inbox.find(x => x.id === id);
            assert.equal(m.req.status, 'offered');
            assert.match(no(s, { op: 'request.offer', user: c.user, kind: 'video', priceCents: 5000 }, 'user').reason, /already has an open/);
            ok(s, { op: 'clock.advance', minutes: 7 * 60 });
            assert.ok(['accepted', 'new', 'refused'].includes(m.req.status), m.req.status);
            if (m.req.status === 'new') assert.ok(m.req.priceCents < price && m.req.askedCents === price, 'a haggle is lower');
            outcomes.add(m.req.status);
            const answer = o.inbox.find(x => x.id === `${id}a`);
            assert.ok(answer && answer.about === id && /offer/.test(answer.followUp));
            assert.ok(!o.inbox.some(x => x.id === `${c.id}r`), 'no separate thank-you for the comment reply');
            const t = fanThread(s, o, c.user);
            const oi = t.findIndex(e => e.us && /^offer: /.test(e.kind));
            assert.ok(oi > 0 && t[oi - 1].us && t[oi - 1].text === 'Love that idea, want a custom?', 'the reply, then the offer');
            assert.ok(t.slice(oi + 1).some(e => !e.us && e.id === `${id}a`), 'then their answer');
        }
    }
    assert.ok(outcomes.has('accepted') && outcomes.size >= 2, [...outcomes].join());
});

test('v0.91: "Talk about this" puts one fan\'s whole conversation on the table and holds the rest back', async () => {
    const { pageNote, fanLines, talkLine } = await import('../src/state/fans.js');
    const s = world({ requestShare: 0, callShare: 0, tipShare: 0 });
    release(s, 'a');
    days(s, 3);
    const o = s.outlets.starlight;
    const [c, other] = o.comments.filter(c => !c.blocked && c.user !== o.comments[0].user || c === o.comments[0]);
    ok(s, { op: 'fan.dm', to: c.id, text: 'What did you have in mind?', by: 'Robin Hale' });
    const { line, op } = talkLine(s, c.id);
    assert.match(line, new RegExp(`conversation with ${c.user}`));
    ok(s, op);
    const note = pageNote(s, '');
    assert.match(note, new RegExp(`whole conversation with ${c.user}`));
    assert.match(note, /What did you have in mind\?/);
    assert.ok(!note.includes(`"${other.text}"`) || other.user === c.user, 'other fans are not listed');
    assert.match(note, /wait for later/);
    assert.match(fanLines(s, 'the comments').join('\n'), /only thing on the table/);
    ok(s, { op: 'fans.focus', clear: true });
    assert.doesNotMatch(pageNote(s, 'the comments') ?? '', /only thing on the table/);
});

test('v0.91: a meetup can be offered for an evening: total price, hours and when', () => {
    const s = world({ requestShare: 0, callShare: 0, tipShare: 0 });
    release(s, 'a');
    days(s, 3);
    const o = s.outlets.starlight;
    const c = o.comments.find(c => !c.blocked);
    const { id } = ok(s, { op: 'request.offer', user: c.user, kind: 'meet', priceCents: 100000, hours: 4, text: 'Dinner somewhere quiet, then see where the night goes', by: 'Robin Hale' });
    const m = o.inbox.find(x => x.id === id);
    assert.equal(m.req.minutes, 240);
    assert.equal(Math.round(m.req.perMinCents * 60), 25000);
    assert.match(m.req.callAt, /T19:00:00$/);
    ok(s, { op: 'clock.advance', minutes: 7 * 60 });
    assert.ok(['accepted', 'new', 'refused'].includes(m.req.status));
});

test('v0.93: the notes always say what anyone opening the page finds, and who has not answered yet', async () => {
    const { fanLines } = await import('../src/state/fans.js');
    const s = world({ requestShare: 0, callShare: 0, tipShare: 0 });
    release(s, 'a');
    days(s, 2);
    ok(s, { op: 'fans.read', what: 'inbox' });
    ok(s, { op: 'fans.read', what: 'comments' });
    const o = s.outlets.starlight;
    const c = o.comments.find(c => !c.blocked);
    ok(s, { op: 'request.offer', user: c.user, kind: 'video', priceCents: 9000 });
    const lines = fanLines(s, '').join('\n');
    assert.match(lines, /If anyone opens Starlight now: nothing new since they last looked/);
    assert.match(lines, new RegExp(`Not answered yet: ${c.user} \\(your offer\\)`));
});

test('v0.94.2: with meetups on, ordinary requests never come out as a meetup without days (it crashed the clock move)', () => {
    const s = world({ requestShare: 1, callShare: 0, tipShare: 0, dmPerSubDay: 3, meetShare: 0 });
    release(s, 'a');
    ok(s, { op: 'fans.config', outlet: 'Starlight', meets: 1 });
    const o = s.outlets.starlight;
    for (let i = 0; i < 6; i++) { o.metrics.subscribers = Math.max(o.metrics.subscribers ?? 0, 40); ok(s, { op: 'clock.advance', minutes: 24 * 60 }); }
    const works = o.inbox.filter(m => m.req && !['videoCall', 'audioCall', 'meet'].includes(m.req.kind));
    assert.ok(works.length > 5);
    assert.ok(works.every(m => m.req.due));
});

test('v0.98.2: a private message about a request reaches the fan and leaves the request as it was', () => {
    const s = world({ requestShare: 1, callShare: 0, tipShare: 0 });
    release(s, 'a');
    days(s, 2);
    const o = s.outlets.starlight;
    const [m] = openRequests(o);
    const before = JSON.stringify(m.req);
    ok(s, { op: 'fan.dm', to: m.id, text: 'Quick question: any name you want me to say?', by: 'Sam Carter' }, 'user');
    const sent = o.inbox.find(x => x.outbound && x.user === m.user);
    assert.equal(sent.text, 'Quick question: any name you want me to say?');
    assert.equal(JSON.stringify(m.req), before);
});

test('v0.98.6: with variety on, every new fan has their own name (digits aside) and canned lines repeat far less', () => {
    const run = variety => {
        const s = world({ dmPerSubDay: 2 });
        if (variety) ok(s, { op: 'fans.config', outlet: 'Starlight', variety: true });
        release(s, 'a');
        release(s, 'b');
        days(s, 6);
        return s.outlets.starlight;
    };
    const base = n => n.toLowerCase().replace(/[\d_.-]+$/, '');
    const on = run(true), off = run(false);
    const users = o => [...new Set([...o.comments, ...o.inbox].map(x => x.user))];
    const clash = us => us.filter((u, i) => us.some((v, j) => j < i && base(v) === base(u) && v !== u));
    assert.ok(clash(users(off)).length > 0, 'without it, names collide (the old behaviour, kept for old chats)');
    assert.deepEqual(clash(users(on)), [], 'with it, no two fans share a name');
    const made = users(on).map(base).filter(u => /[_.]/.test(u));
    const pool = /^(night_owl|jt_moon|blue_hour|samwise_k|lowkey_lurker|mika\.r|coffee_cat|northern_d|patient_one|rainy_sunday|linen\.and\.ink|harbor_light|second_shift|jules_x)$/;
    const mine = made.filter(u => !pool.test(u));
    mine.forEach((u, i) => {
        const near = mine.slice(Math.max(0, i - 20), i).flatMap(v => v.split(/[_.]+/));
        assert.ok(!u.split(/[_.]+/).some(w => near.includes(w)), `${u} shares a word with one of the fans just before it`);
    });
    assert.ok(users(on).length > 25, `plenty of fans, got ${users(on).length}`);
    const repeats = o => o.comments.length - new Set(o.comments.map(c => c.text)).size;
    assert.ok(repeats(on) < repeats(off), `fewer repeated lines: ${repeats(on)} vs ${repeats(off)}`);

});

test('v0.98.7: fan.rename merges a lookalike into a fan, or gives a fan a new handle; by hand only', async () => {
    const { sigOf, applyFanText } = await import('../src/state/fantext.js');
    const s = world();
    const a = ok(s, { op: 'message.add', outlet: 'Starlight', user: 'pinecone', text: 'Loved it' }).id;
    const b = ok(s, { op: 'message.add', outlet: 'Starlight', user: 'pinecone98', text: 'Sound was quiet' }).id;
    const c = ok(s, { op: 'message.add', outlet: 'Starlight', user: 'Starlight commenter', text: 'Hi' }).id;
    const o = s.outlets.starlight;
    const x = id => o.inbox.find(m => m.id === id);
    o.fans.loyal = { pinecone: 2, pinecone98: 1 };
    o.fans.people = { pinecone98: 'robin-hale' };
    s.characters['robin-hale'].fan = { outlet: 'starlight', user: 'pinecone98' };
    const store = { items: { [b]: { sig: sigOf(x(b)), text: 'the sound was SO quiet lol' } } };
    assert.equal(applyOp(s, { op: 'fan.rename', user: 'pinecone98', to: 'pinecone' }, { src: 'model' }).ok, false);
    ok(s, { op: 'fan.rename', user: 'PINECONE98', to: 'pinecone' });
    assert.equal(x(b).user, 'pinecone');
    assert.equal(x(b).was, 'pinecone98');
    assert.deepEqual(o.fans.loyal, { pinecone: 3 });
    assert.deepEqual(o.fans.people, { pinecone: 'robin-hale' });
    assert.equal(s.characters['robin-hale'].fan.user, 'pinecone');
    applyFanText(s, store);
    assert.equal(x(b).text, 'the sound was SO quiet lol', 'the written words survive the rename');
    ok(s, { op: 'fan.rename', user: 'Starlight commenter', to: 'plum_lantern' });
    assert.equal(x(c).user, 'plum_lantern');
    assert.equal(x(a).user, 'pinecone');
    assert.match(applyOp(s, { op: 'fan.rename', user: 'nobody', to: 'x1' }, { src: 'user' }).reason, /No fan called/);
});

test('v0.99.15: an unanswered item the page list shows is not listed again as new', () => {
    const s = world({ requestShare: 0, callShare: 0, tipShare: 0 });
    release(s, 'a');
    days(s, 2);
    const o = s.outlets.starlight;
    const c = o.comments.filter(c => !c.blocked && !c.read && !c.reply).sort((a, b) => b.at.localeCompare(a.at))[0];
    assert.ok(c, 'an unread comment');
    const lines = fanLines(s, 'she scrolls the comments').join('\n');
    assert.match(lines, /still unanswered/);
    assert.ok(lines.includes(`from ${c.user}:`), 'in the unanswered list');
    assert.ok(!lines.includes(`· ${c.user} (comment on "a" (their first release)): "${c.text.slice(0, 20)}`), 'not again in the new list');
    assert.match(lines, /what is new since they last looked is (one|\d+) of the unanswered items above/);
});

test('v0.99.30: a request that came in during a jump of the clock gets its 72 hours from the end of the jump', async () => {
    const { awayModel } = await import('../src/dashboard.js');
    const s = world({ requestShare: 1, callShare: 0, tipShare: 0 });
    release(s, 'a');
    ok(s, { op: 'clock.advance', minutes: 5 * 24 * 60 });
    const o = s.outlets.starlight;
    const during = o.inbox.filter(m => m.req && m.at > '2026-10-05T09:00');
    assert.ok(during.some(m => m.at < '2026-10-07T09:00'), 'some came in more than 72 hours before the jump ended');
    assert.ok(during.every(m => m.req.status === 'new'), 'none expired unseen');
    const away = awayModel(s);
    assert.match(away.lines[0], /^Starlight: .*\d+ requests? \(\d+ waiting for you\)/);
    assert.deepEqual([away.from, away.to], ['Mon Oct 5, 9 AM', 'Sat Oct 10, 9 AM']);
    // In small steps afterwards, they expire 72 hours after the jump, not after they arrived.
    for (let i = 0; i < 71; i++) ok(s, { op: 'clock.advance', minutes: 60 });
    assert.ok(during.every(m => m.req.status === 'new'));
    for (let i = 0; i < 2; i++) ok(s, { op: 'clock.advance', minutes: 60 });
    assert.ok(during.every(m => m.req.status === 'expired'));
    assert.equal(awayModel(s), null, 'the summary is gone a day after the jump');
});

test('v0.99.30: jumps that follow straight on from each other count as one time away', async () => {
    const { awayModel } = await import('../src/dashboard.js');
    const s = world();
    for (let i = 0; i < 3; i++) ok(s, { op: 'clock.advance', minutes: 24 * 60 });
    assert.deepEqual(s.away, { from: '2026-10-05T09:00:00', to: '2026-10-08T09:00:00' });
    ok(s, { op: 'clock.advance', minutes: 60 });
    ok(s, { op: 'clock.advance', minutes: 8 * 60 });
    assert.deepEqual(s.away, { from: '2026-10-08T10:00:00', to: '2026-10-08T18:00:00' }, 'a short step in between starts a new one');
    assert.equal(awayModel(s), null, 'nothing came in on a fan page with no release');
});
