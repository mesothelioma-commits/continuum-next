import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, composeCampaign, CAMPAIGN_FORMAT, WORLD_FORMAT } from '../src/campaign.js';
import { derive, messageKey, hash } from '../src/state/history.js';
import { applyOp } from '../src/state/ops.js';
import { serviceListings, serviceLines, simulateLocals } from '../src/state/services.js';
import { fanLines } from '../src/state/fans.js';
import { renderPrompt } from '../src/render.js';

const world = {
    format: WORLD_FORMAT, id: 'harbor-town', title: 'Harbor Town', version: '1.0.0',
    start: { ops: [
        { op: 'place.add', name: 'Harbor Town', kind: 'city' },
        { op: 'place.add', name: 'Dockside', parent: 'Harbor Town', kind: 'district' },
        { op: 'place.add', name: 'Flat 3', parent: 'Dockside', kind: 'apartment' },
        { op: 'place.add', name: 'Brass Tap', parent: 'Dockside', kind: 'bar', hours: '16–01' },
        { op: 'resident.add', name: 'Gus Moreno', age: 58, job: 'bartender', work: 'Brass Tap' },
        { op: 'resident.add', name: 'Tina Young', age: 19, job: 'student' },
        { op: 'resident.add', name: 'Lee Grant', age: 40, job: 'florist', ties: [{ to: 'Robin Hale', text: 'ex' }] },
    ] },
};
// Story A runs a fan site; story B's player is somebody else in the same town.
const storyA = () => buildBase(composeCampaign({
    format: CAMPAIGN_FORMAT, id: 'story-a', title: 'Story A', version: '1.0.0', world: { id: 'harbor-town' },
    start: { time: '2026-11-01T10:00', ops: [
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Flat 3' },
        { op: 'char.add', name: 'Robin Hale', location: 'Flat 3' },
        { op: 'account.add', id: 'biz', name: 'Business', cents: 0 },
        { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'Late Night', payoutAccount: 'biz' },
        { op: 'audience.config', outlet: 'Starlight', discovery: 0, reach: 0, halfLife: 12, followRate: 0, subRate: 0, buyRate: 0, churn: 0, variance: 0, subPriceCents: 1000 },
        { op: 'fans.config', outlet: 'Starlight', dmPerSubDay: 0, dmPerFollowerDay: 0 },
    ] },
}, world));
const storyB = () => buildBase(composeCampaign({
    format: CAMPAIGN_FORMAT, id: 'story-b', title: 'Story B', version: '1.0.0', world: { id: 'harbor-town' },
    start: { time: '2026-11-01T09:00', ops: [
        { op: 'char.add', name: 'Alex Moore', player: true, location: 'Flat 3' },
        { op: 'account.add', id: 'alex-checking', name: 'Alex checking', owner: 'Alex Moore', cents: 50000 },
    ] },
}, world));
const msg = (mes, user = false) => ({ is_user: user, name: user ? 'P' : 'N', mes });
const listingEntries = (s, chat) => serviceListings(s).map(op => ({ id: 'L' + hash(chat + JSON.stringify(op)), at: '2026-11-01T10:00:00', op, chat, recordedAt: 1 }));
const entriesOf = (rows, chat) => rows.flatMap(r => (r.world ?? []).map(x => ({ ...x, chat, key: r.key })));

test('a site in one story is listed for the others, and a use there lands in its inbox, paid', () => {
    const a = storyA();
    const listed = listingEntries(a, 'chat-a');
    assert.equal(listed.length, 1);
    assert.equal(listed[0].op.name, 'Late Night on Starlight');
    assert.deepEqual(listed[0].op.owners, ['Sam Carter', 'Robin Hale']);

    // Story B finds it, and Alex subscribes and sends a custom request.
    const chatB = [msg('start', true), msg('Alex subscribes.')];
    const turnsB = { [messageKey(chatB[1])]: { tracked: true, ops: [
        { op: 'clock.advance', minutes: 120, src: 'model' },
        { op: 'service.use', service: 'Late Night', by: 'Alex Moore', action: 'subscribe', src: 'model' },
        { op: 'service.use', service: 'Late Night', by: 'Alex Moore', action: 'request', kind: 'video', cents: 15000, text: 'A video for my birthday?', src: 'model' },
    ] } };
    const b = derive(storyB(), chatB, turnsB, undefined, { world: listed, chatId: 'chat-b' });
    assert.equal(b.state.services['late-night-on-starlight'].chat, 'chat-a');
    assert.equal(b.state.accounts['alex-checking'].cents, 50000 - 1000, 'the subscription is paid; the request only when delivered');
    assert.match(serviceLines(b.state, 'should I subscribe to that site').join('\n'), /Late Night on Starlight .*\$10\/month.*Run by Sam Carter and Robin Hale \(not public/);
    const sent = entriesOf(b.rows, 'chat-b');
    assert.equal(sent.length, 2);
    assert.ok(sent.every(e => e.to === 'chat-a'));

    // Story A takes them in when its clock gets there; story B's own other entries never land elsewhere.
    const chatA = [msg('start', true), msg('later')];
    const turnsA = { [messageKey(chatA[1])]: { tracked: true, ops: [{ op: 'clock.advance', minutes: 240, src: 'model' }] } };
    const all = [...listed, ...sent, { ...sent[0], id: 'other', to: 'chat-z' }];
    const s = derive(a, chatA, turnsA, undefined, { world: all, chatId: 'chat-a' }).state;
    const o = s.outlets.starlight;
    assert.equal(o.metrics.subscribers, 1);
    const req = o.inbox.find(m => m.req);
    assert.equal(req.user, 'Alex Moore');
    assert.equal(req.cross, 'chat-b');
    assert.equal(req.req.priceCents, 15000);
    assert.equal(o.inbox.length, 2);
    assert.match(fanLines(s).join('\n'), /Alex Moore \(a real name, not a handle\)/);
});

test('the owners\' answers travel back as messages, and a delivery is charged there', () => {
    const a = storyA();
    const listed = listingEntries(a, 'chat-a');
    const chatB = [msg('start', true), msg('Alex writes in.')];
    const turnsB = { [messageKey(chatB[1])]: { tracked: true, ops: [
        { op: 'clock.advance', minutes: 60, src: 'model' },
        { op: 'service.use', service: 'Late Night on Starlight', by: 'Alex', action: 'request', kind: 'photos', cents: 5000, text: 'A photo set?', src: 'model' },
    ] } };
    const sent = entriesOf(derive(storyB(), chatB, turnsB, undefined, { world: listed, chatId: 'chat-b' }).rows, 'chat-b');

    const chatA = [msg('start', true), msg('They read it.'), msg('They make it.')];
    const turnsA = {
        [messageKey(chatA[1])]: { tracked: true, ops: [{ op: 'clock.advance', minutes: 120, src: 'model' }] },
    };
    const mid = derive(a, chatA, turnsA, undefined, { world: [...listed, ...sent], chatId: 'chat-a' }).state;
    const id = mid.outlets.starlight.inbox[0].id;
    turnsA[messageKey(chatA[1])].ops.push({ op: 'request.answer', request: id, answer: 'accept', text: 'Sure, Friday.', src: 'model' });
    turnsA[messageKey(chatA[2])] = { tracked: true, ops: [{ op: 'clock.advance', minutes: 60, src: 'model' }, { op: 'request.deliver', request: id, src: 'model' }] };
    const done = derive(a, chatA, turnsA, undefined, { world: [...listed, ...sent], chatId: 'chat-a' });
    const back = entriesOf(done.rows, 'chat-a');
    assert.deepEqual(back.map(e => [e.op.op, e.to]), [['service.reply', 'chat-b'], ['service.reply', 'chat-b']]);
    assert.match(back[0].op.text, /Accepted your photo set request\. "Sure, Friday\."/);
    assert.equal(back[1].op.cents, 5000);

    // Back in story B.
    const chatB2 = [...chatB, msg('a day later')];
    turnsB[messageKey(chatB2[2])] = { tracked: true, ops: [{ op: 'clock.advance', minutes: 1440, src: 'model' }] };
    const b = derive(storyB(), chatB2, turnsB, undefined, { world: [...listed, ...back], chatId: 'chat-b' }).state;
    const texts = b.texts.filter(t => t.service);
    assert.equal(texts.length, 2);
    assert.equal(texts[0].from, 'Late Night on Starlight');
    assert.equal(texts[0].to, 'alex-moore');
    assert.equal(b.accounts['alex-checking'].cents, 50000 - 5000);
});

test('a business a character owns takes bookings from other stories; the owner gets a text', () => {
    const b = storyB();
    applyOp(b, { op: 'business.add', name: 'Moore Photo', kind: 'photo studio', owner: 'Alex Moore', place: 'Brass Tap' }, { src: 'user' });
    const listed = serviceListings(b);
    assert.deepEqual(listed.map(x => [x.name, x.owners[0], x.ownersKnown]), [['Moore Photo', 'Alex Moore', true]]);
    const r = applyOp(b, { op: 'service.use', service: 'Moore Photo', by: 'Gus Moreno', action: 'book', cents: 20000, text: 'Headshots for the bar website?', _chat: 'chat-a' }, { src: 'world' });
    assert.ok(r.ok, r.reason);
    const t = b.texts.at(-1);
    assert.equal(t.to, 'alex-moore');
    assert.match(t.text, /Booking request for Moore Photo: "Headshots/);
    assert.equal(b.accounts['alex-checking'].cents, 50000 + 20000);
});

test('locals find a site on their own, only from localFansFrom on, never minors, the same on replay', () => {
    const run = (from, steps) => {
        const s = storyA();
        s.outlets.starlight.metrics.subscribers = 200;
        if (from) s.localFansFrom = from;
        for (let i = 0; i < steps.length; i++) applyOp(s, { op: 'clock.advance', minutes: steps[i] }, { src: 'user' });
        return s.outlets.starlight.inbox ?? [];
    };
    assert.equal(run(null, Array(30).fill(1440)).length, 0, 'not without localFansFrom');
    const a = run('2026-11-01T10:00:00', Array(60).fill(1440));
    const b = run('2026-11-01T10:00:00', Array(240).fill(360));
    assert.equal(a.length, 1, 'the one eligible local writes in once (not the minor, not the ex)');
    assert.deepEqual(a.map(m => [m.id, m.user, m.at]), b.map(m => [m.id, m.user, m.at]));
    assert.ok(a.every(m => m.user === 'Gus Moreno' && m.named && /really Gus Moreno, bartender at Brass Tap/.test(m.who)));
    assert.equal(typeof simulateLocals, 'function');
    const late = run('2026-11-20T00:00:00', Array(60).fill(1440));
    assert.ok(late.every(m => m.at >= '2026-11-20'));
});

test('the prompt lists other stories\' services only when they come up', () => {
    const b = storyB();
    applyOp(b, { op: 'service.list', name: 'Late Night on Starlight', kind: 'subscription site', owners: ['Sam Carter'], subCents: 1000, _chat: 'chat-a' }, { src: 'world' });
    assert.doesNotMatch(renderPrompt(b, { budget: 20000, recentText: 'Breakfast.' }).text, /Late Night/);
    assert.match(renderPrompt(b, { budget: 20000, recentText: 'Have you seen Late Night?' }).text, /anyone can use:\n- Late Night on Starlight/);
    assert.equal(applyOp(b, { op: 'service.list', name: 'X', _chat: 'c' }, { src: 'model' }).ok, false);
});

test('a story played again never sees its own site as another story\'s', async () => {
    const { applyOp } = await import('../src/state/ops.js');
    const { emptyState } = await import('../src/state/model.js');
    const s = emptyState();
    s.outlets = { site: { id: 'site', name: 'Starlight', kind: 'subscription site', public: true, comments: [], inbox: [], metrics: {}, fans: {} } };
    const r = applyOp(s, { op: 'service.list', name: 'Starlight', owners: ['Sam Carter'], _chat: 'earlier chat' }, { src: 'world', limits: { maxAdvanceMinutes: 1440 } });
    assert.ok(r.ok);
    assert.deepEqual(Object.keys(s.services ?? {}), []);
});

test('the same story in an earlier chat, under a name it picked later, is still this story\'s own site', async () => {
    const { applyOp } = await import('../src/state/ops.js');
    const { emptyState } = await import('../src/state/model.js');
    const s = emptyState();
    s.campaign = { title: 'Harbor Nights' };
    s.outlets = { site: { id: 'site', name: 'Starlight', kind: 'subscription site', comments: [], inbox: [], metrics: {}, fans: {} } };
    const ctx = { src: 'world', limits: { maxAdvanceMinutes: 1440 } };
    applyOp(s, { op: 'service.list', name: 'Robin & Sam on Starlight', outlet: 'site', _campaign: 'Harbor Nights', _chat: 'earlier chat' }, ctx);
    assert.deepEqual(Object.keys(s.services ?? {}), []);
    applyOp(s, { op: 'service.list', name: 'Moonrise on Starlight', outlet: 'site', _campaign: 'Another Story', _chat: 'other chat' }, ctx);
    assert.deepEqual(Object.keys(s.services), ['moonrise-on-starlight']);
});

test('a site is listed for other stories only once registered, dated from then (0.71.0)', () => {
    const a = storyA();
    const o = Object.values(a.outlets)[0];
    applyOp(a, { op: 'outlet.set', outlet: o.id, registered: false }, { src: 'user' });
    assert.equal(serviceListings(a).length, 0);
    applyOp(a, { op: 'clock.advance', minutes: 90 }, { src: 'user' });
    applyOp(a, { op: 'outlet.set', outlet: o.id, registered: true }, { src: 'user' });
    const [l] = serviceListings(a);
    assert.equal(l.name, 'Late Night on Starlight');
    assert.equal(l.since, a.clock.now);
});
