// v0.99.73: the fan page's autopilot: settings by op, and what it plans as the clock moves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { openRequests } from '../src/state/fans.js';
import { autopilotOf, autopilotPlan, autopilotLines, bookedSoon, crewNote, goOps, repliesDue } from '../src/state/autopilot.js';
import { renderPrompt } from '../src/render.js';
import { addMinutes } from '../src/clock.js';
import { autopilotModel } from '../app/engine.mjs';

const AUD = { discovery: 1000, reach: 0, halfLife: 12, followRate: 0.05, subRate: 0.02, buyRate: 0.02, churn: 0.2, variance: 0, subPriceCents: 1000, promoViews: 1000, promoHalfLife: 12, promoFatigue: 0.5 };
const world = () => buildBase({
    format: CAMPAIGN_FORMAT, id: 'ap', title: 'AP', version: '1.0.0',
    start: { time: '2026-10-05T09:00', ops: [
        { op: 'place.add', name: 'Studio' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Studio' },
        { op: 'account.add', id: 'biz', name: 'Business', cents: 100000 },
        { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'latenight', priceCents: 1500, payoutAccount: 'biz' },
        { op: 'audience.config', outlet: 'Starlight', ...AUD },
        { op: 'marketing.config', outlet: 'Starlight', sites: [{ name: 'Big Board', reach: 1, follow: 1, sub: 1, buy: 1, fatigue: 1 }] },
        { op: 'social.join', site: 'Big Board', handle: 'latenight' },
        { op: 'fans.config', outlet: 'Starlight', dmPerSubDay: 0.5, dmPerFollowerDay: 0, requestShare: 1, callShare: 0, tipShare: 0 },
    ] },
});
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };
// One pass as the writer makes it after a reply (without the model's replies or bills).
const run = s => {
    const p = autopilotPlan(s);
    if (p.drop.length) ok(s, { op: 'autopilot.set', drop: p.drop });
    for (const it of p.go) for (const o of goOps(it)) applyOp(s, o, { src: 'user' });
    if (p.add.length) ok(s, { op: 'autopilot.set', queue: p.add });
    return p;
};
const pass = (s, minutes) => { ok(s, { op: 'clock.advance', minutes }); return run(s); };

test('v0.99.73: off by default; modes by op; a mode a part does not allow is refused', () => {
    const s = world();
    assert.equal(autopilotOf(s).on, false);
    assert.deepEqual(autopilotPlan(s), { go: [], add: [], drop: [] });
    ok(s, { op: 'autopilot.set', on: true, parts: { bills: 'off', calls: 'auto' }, maxCents: 20000 });
    const a = autopilotOf(s);
    assert.equal(a.since.slice(0, 16), '2026-10-05T09:00');
    assert.equal(a.parts.bills, 'off');
    assert.equal(a.parts.calls, 'auto');
    assert.equal(a.parts.deals, 'ask', 'the default');
    assert.equal(a.parts.meetups, 'off', 'the default');
    assert.equal(applyOp(s, { op: 'autopilot.set', parts: { meetups: 'auto' } }, { src: 'user' }).ok, false, 'meetups are never automatic');
    assert.equal(applyOp(s, { op: 'autopilot.set', parts: { nope: 'auto' } }, { src: 'user' }).ok, false);
    assert.equal(applyOp(s, { op: 'autopilot.set', on: true }, { src: 'model' }).ok, false, 'the story cannot switch it');
    assert.equal(autopilotModel(s).parts.length, 9);
});

function withRequests(maxCents = 1000000) {
    const s = world();
    ok(s, { op: 'project.add', id: 'a', title: 'First' });
    ok(s, { op: 'project.release', project: 'a', outlet: 'Starlight' });
    ok(s, { op: 'autopilot.set', on: true, maxCents, parts: { promos: 'off', ads: 'off' } });
    ok(s, { op: 'clock.advance', minutes: 1440 });
    return s;
}
const made = s => openRequests(s.outlets.starlight).filter(m => ['video', 'photos', 'audio', 'message'].includes(m.req.kind) && m.req.due > addMinutes(s.clock.now, 600));

test('v0.99.73: Auto waits on Coming up for two hours, then goes; requests are sent once made; the story is told', () => {
    const s = withRequests();
    const reqs = made(s);
    assert.ok(reqs.length, 'requests came in');
    const p = run(s);
    assert.ok(p.add.some(x => x.key.startsWith('req:') && !x.ask), 'queued, not done');
    assert.ok(reqs.every(m => m.req.status === 'new'), 'nothing yet');
    pass(s, 60);
    assert.ok(reqs.every(m => m.req.status === 'new'), 'still waiting');
    pass(s, 61);
    assert.ok(reqs.every(m => m.req.status === 'accepted'), 'accepted after the wait');
    for (let i = 0; i < 10; i++) pass(s, 180);
    assert.ok(reqs.every(m => m.req.status === 'delivered'), 'sent once made: ' + JSON.stringify(reqs.map(m => [m.req.kind, m.req.status])));
    assert.ok(autopilotOf(s).days[s.clock.now.slice(0, 10)] || Object.keys(autopilotOf(s).days).length, 'counted for the report');
    assert.ok(autopilotLines(s).length);
    assert.match(renderPrompt(s, { budget: 40000 }).text, /Done on the fan page in the background/);
});

test('v0.99.73: taking an item over drops it for good; Ask items wait for a yes; pausing stops everything', () => {
    const s = withRequests(0);
    run(s);
    const a = autopilotOf(s);
    assert.ok(a.queue.length && a.queue.every(x => x.ask), 'over the limit: asked');
    const [first, second] = a.queue;
    for (const o of goOps(first)) ok(s, o);
    assert.equal(s.outlets.starlight.inbox.find(m => `req:${m.id}` === first.id).req.status, 'accepted', 'a yes does it');
    ok(s, { op: 'autopilot.set', drop: second.id });
    pass(s, 300);
    assert.ok(!autopilotOf(s).queue.some(x => x.id === second.id), 'not offered again');
    ok(s, { op: 'autopilot.set', paused: true });
    assert.deepEqual(autopilotPlan(s), { go: [], add: [], drop: [] });
});

test('v0.99.73: a new video gets a promo and, on Ask, a paid ad to approve; old videos are left alone', () => {
    const s = world();
    ok(s, { op: 'marketing.config', outlet: 'Starlight', sites: [{ name: 'Big Board', reach: 1, follow: 1, sub: 1, buy: 1, fatigue: 1 }], ads: [{ id: 'boost', name: 'Boosted post', site: 'Big Board', costCents: 2000, views: 3000, follow: 1, sub: 1, buy: 1, halfLife: 12 }] });
    ok(s, { op: 'project.add', id: 'old', title: 'Old' });
    ok(s, { op: 'project.release', project: 'old', outlet: 'Starlight' });
    ok(s, { op: 'clock.advance', minutes: 30 });
    ok(s, { op: 'autopilot.set', on: true, parts: { requests: 'off', bigRequests: 'off' } });
    ok(s, { op: 'project.add', id: 'new', title: 'New one' });
    ok(s, { op: 'project.release', project: 'new', outlet: 'Starlight' });
    const p = run(s);
    assert.deepEqual(p.add.map(x => [x.key, x.ask]), [['promo:new', false], ['ad:new', true]]);
    pass(s, 121);
    assert.ok(s.outlets.starlight.promos.some(w => w.project === 'new' && !w.ad), 'promoted');
    const ad = autopilotOf(s).queue.find(x => x.id === 'ad:new');
    for (const o of goOps(ad)) ok(s, o);
    assert.equal(s.accounts.biz.cents, 100000 - 2000, 'paid from Business');
    assert.deepEqual(autopilotOf(s).queue, []);
});

test('v0.99.73: the crew member named mentions today\'s report once a day, from 10 AM', () => {
    const s = withRequests();
    ok(s, { op: 'char.add', name: 'Robin Hale', location: 'Studio' });
    for (let i = 0; i < 4; i++) pass(s, 120);
    assert.equal(crewNote(s), '', 'nobody named');
    ok(s, { op: 'autopilot.set', voice: 'Robin Hale' });
    const note = crewNote(s);
    assert.match(note, /Robin Hale has been keeping up with the fan page/);
    assert.match(note, /accepted \d+ custom request/);
    assert.match(renderPrompt(s, { budget: 40000 }).text, /Fan page news someone may bring up/);
    ok(s, { op: 'autopilot.set', mentioned: true });
    assert.equal(crewNote(s), '', 'once a day');
});

test('v0.99.73: fans are answered every three story hours', () => {
    const s = world();
    ok(s, { op: 'autopilot.set', on: true });
    assert.equal(repliesDue(s), true);
    ok(s, { op: 'autopilot.set', replied: true });
    assert.equal(repliesDue(s), false);
    ok(s, { op: 'clock.advance', minutes: 180 });
    assert.equal(repliesDue(s), true);
});

test('v0.99.73: calls are booked without clashes; v0.99.78: at its time a call waits for the player', () => {
    const s = world();
    ok(s, { op: 'fans.config', outlet: 'Starlight', dmPerSubDay: 2, dmPerFollowerDay: 0, requestShare: 1, callShare: 1, tipShare: 0 });
    ok(s, { op: 'project.add', id: 'a', title: 'First' });
    ok(s, { op: 'project.release', project: 'a', outlet: 'Starlight' });
    ok(s, { op: 'autopilot.set', on: true, parts: { calls: 'auto', requests: 'off', bigRequests: 'off', promos: 'off', ads: 'off' } });
    ok(s, { op: 'clock.advance', minutes: 1440 });
    const calls = () => s.outlets.starlight.inbox.filter(m => ['videoCall', 'audioCall'].includes(m.req?.kind));
    assert.ok(calls().length >= 2, 'calls came in: ' + calls().length);
    for (let i = 0; i < 30 && !autopilotOf(s).queue.some(x => x.id.startsWith('due:')); i++) pass(s, 60);
    const booked = calls().filter(m => ['accepted', 'delivered'].includes(m.req.status)).map(m => [m.req.callAt, m.req.minutes]).sort();
    assert.ok(booked.length, 'some booked');
    for (let i = 1; i < booked.length; i++) assert.ok(addMinutes(booked[i - 1][0], booked[i - 1][1] + 30) <= booked[i][0], `no clash: ${JSON.stringify(booked)}`);
    assert.ok(!calls().some(m => m.req.status === 'delivered'), 'never held off-screen');
    const due = autopilotOf(s).queue.find(x => x.id.startsWith('due:'));
    assert.ok(due?.ask && due.choices.length === 3, 'asked, with three choices: ' + JSON.stringify(autopilotOf(s).queue.map(x => x.id)));
    // Move it: tomorrow, same time; the item goes and it is logged.
    const id = due.id.slice(4), at = calls().find(m => m.id === id).req.callAt;
    for (const o of goOps(due, 1)) ok(s, o);
    assert.equal(calls().find(m => m.id === id).req.callAt, addMinutes(at, 1440));
    assert.ok(autopilotOf(s).log.at(-1).text.startsWith('moved the '));
    assert.ok(!autopilotOf(s).queue.some(x => x.id === due.id));
});

test('v0.99.78: a call booked within the hour is named in the prompt; the story cannot move or cancel it', () => {
    const s = world();
    ok(s, { op: 'fans.config', outlet: 'Starlight', dmPerSubDay: 2, dmPerFollowerDay: 0, requestShare: 1, callShare: 1, tipShare: 0 });
    ok(s, { op: 'project.add', id: 'a', title: 'First' });
    ok(s, { op: 'project.release', project: 'a', outlet: 'Starlight' });
    ok(s, { op: 'clock.advance', minutes: 1440 });
    const m = s.outlets.starlight.inbox.find(x => ['videoCall', 'audioCall'].includes(x.req?.kind) && x.req.status === 'new');
    assert.ok(m, 'a call request came in');
    ok(s, { op: 'request.answer', request: m.id, answer: 'accept', callAt: addMinutes(s.clock.now, 45) });
    assert.match(bookedSoon(s).join(' '), /In 45 minutes .* it happens only if the player takes it/);
    assert.match(renderPrompt(s, { budget: 40000 }).text, /Booked on the fan page, coming up/);
    assert.equal(applyOp(s, { op: 'request.move', request: m.id, cancel: true }, { src: 'model' }).ok, false);
    ok(s, { op: 'request.move', request: m.id, cancel: true });
    assert.equal(m.req.status, 'cancelled');
    assert.equal(bookedSoon(s).length, 0);
});

test('v0.99.73: what was done is logged in the past tense', () => {
    const s = withRequests();
    run(s);
    pass(s, 121);
    assert.ok(autopilotOf(s).log.some(x => /^accepted \S+'s /.test(x.text)), JSON.stringify(autopilotOf(s).log.slice(-2)));
});
