import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT, checkCampaign } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { extraPages, channelModel, readyToPost, postModel, postOps, bondModel, metersModel, moneyModel, moveOps, needsModel, payOps, sendTextOps, textsModel, todayModel, toCents, columns, latestModel, recentModel, layoutFor, moveTile, nextModel, objectiveModel, portraitModel, portraitPeople, sceneArt, studioModel, sceneModel, spanText, tileOrder, toggleTile } from '../src/dashboard.js';

function base(time = '2026-10-05T09:46') {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'dash', title: 'D', version: '1.0.0',
        start: { time, ops: [
            { op: 'place.add', name: 'Harbor Town' },
            { op: 'place.add', name: 'Harbor View', parent: 'Harbor Town' },
            { op: 'place.add', name: 'Living room', parent: 'Harbor View', kind: 'room' },
            { op: 'place.add', name: 'Pantry', parent: 'Harbor View', kind: 'room' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Living room' },
            { op: 'char.add', name: 'Robin Hale', location: 'Living room' },
            { op: 'scene.set', location: 'Living room' },
            { op: 'milestone.config', track: ['best friends', 'friends with benefits'], keep: ['best friends'] },
            { op: 'rel.status', between: ['Robin', 'Sam'], status: 'friends with benefits' },
            { op: 'account.add', name: 'Sam checking', owner: 'Sam', cents: 20000 },
            { op: 'account.add', name: 'Robin cash', owner: 'Robin', cents: 5000 },
            { op: 'account.add', name: 'Card', cents: -900 },
            { op: 'debt.set', debt: 'Rent', cents: 250000, due: '2026-10-19T17:00' },
            { op: 'event.add', title: 'Robin calls the agency', at: '2026-10-05T10:00' },
        ] },
    });
}
const ART = { base: '/user/files/art/', places: { 'living-room': { day: 'living-day.webp', night: 'living-night.webp' }, 'harbor-view': 'home.webp' }, fallback: { day: 'sky-day.webp', night: 'sky-night.webp' }, characters: { 'Robin Hale': 'robin.webp' }, studio: 'studio.webp' };

test('layouts by width: a wide foldable front screen, open, and a computer', () => {
    assert.equal(layoutFor(476), 'front');
    assert.equal(layoutFor(932), 'open');
    assert.equal(layoutFor(1440), 'desk');
});

test('tiles: saved order is cleaned, moved, turned off; the chat tile cannot be removed', () => {
    assert.deepEqual(tileOrder({ front: ['next', 'bogus', 'next'] }, 'front'), ['needs', 'next', 'texts', 'media', 'shoots', 'tube', 'marketing', 'chat']); // a tile newer than the saved list joins it
    let saved = moveTile({}, 'front', 'needs', -1);
    assert.deepEqual(tileOrder(saved, 'front').slice(0, 2), ['needs', 'scene']);
    assert.deepEqual(moveTile(saved, 'front', 'needs', -1), saved); // already first
    saved = toggleTile(saved, 'front', 'objective', false);
    assert.ok(!tileOrder(saved, 'front').includes('objective'));
    assert.deepEqual(toggleTile(saved, 'front', 'chat', false), saved);
    saved = toggleTile(saved, 'front', 'objective', true);
    assert.equal(tileOrder(saved, 'front').at(-1), 'objective');
    assert.deepEqual(tileOrder(saved, 'open'), tileOrder({}, 'open')); // each layout keeps its own
});

test('wide layouts put the chat in the middle and the portrait on the right', () => {
    const c = columns(tileOrder({}, 'desk'), 'desk');
    assert.ok(!c.left.includes('chat') && !c.right.includes('chat'));
    assert.deepEqual(c.right, ['portrait', 'meters', 'bond', 'studio']);
    assert.deepEqual(c.left, ['scene', 'needs', 'next', 'objective', 'today', 'texts', 'media', 'shoots', 'tube', 'marketing', 'accounts', 'actions']);
    assert.deepEqual(columns(['scene', 'chat'], 'front'), { main: ['scene', 'chat'] });
});

test('scene art: the room, else the place above it, else the fallback; day or night by the clock', () => {
    const s = base();
    assert.equal(sceneArt(s, ART), '/user/files/art/living-day.webp');
    applyOp(s, { op: 'clock.advance', minutes: 12 * 60 }, { src: 'user' });
    assert.equal(sceneArt(s, ART), '/user/files/art/living-night.webp');
    applyOp(s, { op: 'scene.set', location: 'Pantry' }, { src: 'user' });
    assert.equal(sceneArt(s, ART), '/user/files/art/home.webp');
    const nightOnly = { ...ART, places: { ...ART.places, pantry: { night: 'pantry-night.webp' } } };
    assert.equal(sceneArt(s, nightOnly), '/user/files/art/pantry-night.webp');
    applyOp(s, { op: 'clock.advance', minutes: 12 * 60 }, { src: 'user' });
    assert.equal(sceneArt(s, nightOnly), '/user/files/art/home.webp'); // daytime: the place above
    s.scene.location = null;
    assert.equal(sceneArt(s, ART), '/user/files/art/sky-day.webp');
    applyOp(s, { op: 'clock.advance', minutes: 12 * 60 }, { src: 'user' });
    assert.equal(sceneArt(s, ART), '/user/files/art/sky-night.webp');
    assert.equal(sceneArt(s, null), null);
    const m = sceneModel(base(), { art: ART });
    assert.equal(m.time, '9:46 AM');
    assert.equal(m.place, 'Harbor View · Living room');
});

test('next on the clock counts down and drops what is done', () => {
    const s = base();
    const n = nextModel(s);
    assert.deepEqual([n.title, n.at, n.left, n.big, n.unit], ['Robin calls the agency', '10:00 AM', 14, '14', 'min']);
    applyOp(s, { op: 'event.set', event: 'Robin calls the agency', status: 'done' }, { src: 'user' });
    assert.equal(nextModel(s), null);
});

test('objective: the due debt against the money that can pay it', () => {
    const o = objectiveModel(base());
    assert.equal(o.owed, 250000);
    assert.equal(o.onHand, 25000); // the unowned card does not count
    assert.equal(o.pct, 10);
    assert.equal(o.leftText, '14d 7h 14m left');
    assert.equal(o.title, 'Pay rent');
    assert.equal(objectiveModel(base(), { objective: { debt: 'rent', title: 'Keep the apartment', label: 'Primary objective' } }).title, 'Keep the apartment');
    // Shared money that can pay counts (a business account); money held or set aside does not.
    const s = base();
    for (const [name, c] of [['Business account', 300000], ['Tax reserve', 50000], ['Pending payouts', 9000]]) applyOp(s, { op: 'account.add', name, cents: c }, { src: 'user' });
    assert.equal(objectiveModel(s).onHand, 325000);
    assert.equal(objectiveModel(s).pct, 100);
    assert.equal(spanText(59), '59m');
});

test('portrait: the main character, both statuses, and the campaign’s picture', () => {
    const p = portraitModel(base(), { art: ART });
    assert.equal(p.name, 'Robin Hale');
    assert.equal(p.status, 'best friends + friends with benefits');
    assert.equal(p.here, true);
    assert.equal(p.art, '/user/files/art/robin.webp');
});

test('studio: the channel with fans and its picture', () => {
    const s = base();
    assert.equal(studioModel(s, { art: ART }), null);
    applyOp(s, { op: 'outlet.add', name: 'Harbor Cam' }, { src: 'campaign' });
    assert.equal(studioModel(s, { art: ART }), null); // no fans set up yet
    assert.equal(applyOp(s, { op: 'fans.config', outlet: 'Harbor Cam', dmPerSubDay: 0.5 }, { src: 'campaign' }).ok, true);
    const x = studioModel(s, { art: ART });
    assert.equal(x?.name, 'Harbor Cam');
    assert.equal(x.art, '/user/files/art/studio.webp');
    assert.deepEqual([x.followers, x.subscribers, x.views, x.gross, x.releases, x.recording], [0, 0, 0, 0, 0, null]);
    assert.deepEqual(x.waiting, { requests: 0, inbox: 0, comments: 0 });
});

test('latest message: the last real message, actions unstarred, cut at a word', () => {
    const m = latestModel([{ name: 'Robin', mes: '*She waves.* Hi there' }, { is_system: true, mes: 'x' }]);
    assert.deepEqual(m, { name: 'Robin', user: false, text: 'She waves. Hi there' });
    assert.ok(latestModel([{ name: 'R', mes: 'word '.repeat(100) }], 40).text.endsWith('…'));
    assert.equal(latestModel([]), null);
    const r = recentModel([{ name: 'Sam', is_user: true, mes: 'One' }, { is_system: true, mes: 'x' }, { name: 'Robin', mes: '*Two*' }, { name: 'Sam', is_user: true, mes: 'Three' }], 2);
    assert.deepEqual(r.map(x => [x.name, x.user, x.text]), [['Robin', false, 'Two'], ['Sam', true, 'Three']]);
});

test('campaign dashboard settings are checked', () => {
    const c = { format: CAMPAIGN_FORMAT, id: 'dash', title: 'D', version: '1.0.0', start: { ops: [] } };
    assert.deepEqual(checkCampaign({ ...c, dashboard: { focus: 'Robin Hale', art: ART, objective: { debt: 'rent' } } }), []);
    assert.ok(checkCampaign({ ...c, dashboard: 'x' }).length);
    assert.ok(checkCampaign({ ...c, dashboard: { art: { base: 'javascript:alert(1)//' } } }).length);
    assert.ok(checkCampaign({ ...c, dashboard: { art: { places: { a: 'x"onerror=1.webp' } } } }).length);
});

const run = (s, ops) => ops.forEach(op => assert.equal(applyOp(s, op, { src: 'user' }).ok, true, JSON.stringify(op)));

test('money: people first, shared after, debts soonest first; paying and moving check the numbers', () => {
    const s = base();
    applyOp(s, { op: 'debt.set', debt: 'Card', cents: 47800, owner: 'Sam' }, { src: 'user' });
    const m = moneyModel(s);
    assert.deepEqual(m.people.map(p => [p.name, p.total]), [['Sam Carter', 20000], ['Robin Hale', 5000]]);
    assert.deepEqual(m.shared.map(a => a.name), ['Card']);
    assert.equal(m.onHand, 25000);
    assert.deepEqual(m.debts.map(d => d.name), ['Rent', 'Card']); // the one with a due date first
    assert.equal(toCents('$1,250.50'), 125050);
    assert.ok(Number.isNaN(toCents('lots')));
    assert.match(payOps(s, { debt: 'rent', account: 'sam-checking', cents: 30000 }).error, /has \$200/);
    assert.match(payOps(s, { debt: 'rent', account: 'sam-checking', cents: 0 }).error, /amount/);
    const pay = payOps(s, { debt: 'rent', account: 'sam-checking', cents: 15000 });
    run(s, pay.ops);
    assert.equal(s.debts.rent.cents, 235000);
    assert.equal(s.accounts['sam-checking'].cents, 5000);
    assert.equal(s.ledger.at(-1).memo, 'Paid rent');
    assert.match(moveOps(s, { from: 'robin-cash', to: 'robin-cash', cents: 100 }).error, /different/);
    run(s, moveOps(s, { from: 'robin-cash', to: 'sam-checking', cents: 2500 }).ops);
    assert.deepEqual([s.accounts['robin-cash'].cents, s.accounts['sam-checking'].cents], [2500, 7500]);
    assert.equal(moneyModel(s).ledger[0].memo, 'Moved from Robin cash');
});

test('today: the schedule, routines by where they stand, and timers', () => {
    const s = base();
    run(s, [
        { op: 'event.add', title: 'Lunch', at: '2026-10-05T12:30' },
        { op: 'event.add', title: 'Tomorrow thing', at: '2026-10-06T09:00' },
        { op: 'habit.set', who: 'Robin', what: 'swim', perWeek: 3, days: [1, 3, 5], hours: { from: 9, to: 11 }, place: 'Harbor Town' },
        { op: 'habit.set', who: 'Sam', what: 'weights', perWeek: 2, days: [2, 4] },
    ]);
    const t = todayModel(s);
    assert.deepEqual(t.events.map(e => e.title), ['Robin calls the agency', 'Lunch']);
    assert.deepEqual(t.routines.map(r => [r.who, r.what, r.state]), [['Robin', 'swim', 'last call']]); // under 90 minutes of the window left; Sam's is not on Mondays
});

test('right now and you two: the main character’s meters, statuses, agreements and permissions', () => {
    const s = base();
    const m = metersModel(s);
    assert.equal(m.name, 'Robin');
    assert.ok(m.list.every(x => x.pct >= 0 && x.pct <= 100));
    run(s, [
        { op: 'deal.propose', title: 'Start a channel together', by: 'Robin', parties: ['Robin', 'Sam'] },
        { op: 'fact.add', text: 'Sam gave Robin standing permission to film him whenever she likes', knownBy: 'all', tags: ['permission'] },
    ]);
    const b = bondModel(s);
    assert.equal(b.names, 'Robin & Sam');
    assert.equal(b.status, 'best friends + friends with benefits');
    assert.deepEqual(b.deals.map(d => d.title), ['Start a channel together']);
    assert.equal(b.permissions.length, 1);
});

test('needs you: due debts and bills, events about to start or overdue, unread texts, last calls; urgent first', () => {
    const s = base();
    assert.deepEqual(needsModel(s).items.map(i => i.text), ['In 14 min: Robin calls the agency']); // rent is two weeks out
    run(s, [
        { op: 'debt.set', debt: 'Card bill', cents: 4500, due: '2026-10-06T12:00' },
        { op: 'bill.set', name: 'Phone', cents: 3000, day: 7, account: 'Sam checking' },
        { op: 'bill.set', name: 'Streaming', cents: 1500, day: 6, account: 'Sam checking', autopay: true },
        { op: 'habit.set', who: 'Robin', what: 'swim', perWeek: 3, days: [1, 3, 5], hours: { from: 9, to: 11 } },
        { op: 'text.add', from: 'Robin', to: 'Sam', text: 'Bring milk', at: '2026-10-05T09:40', read: false },
    ]);
    const n = needsModel(s);
    assert.deepEqual(n.items.map(i => [i.level, i.text, i.go]), [
        ['urgent', 'Card bill: $45 owed', 'money'],
        ['soon', 'In 14 min: Robin calls the agency', 'chat'],
        ['soon', 'Robin\'s swim: last call', 'chat'],
        ['soon', '1 unread text', 'texts'],
        ['soon', 'Phone: $30', 'money'],
    ]);
    assert.equal(n.items[0].detail, 'due in 1d 2h 14m · Tuesday, October 6, 12:00 PM');
    assert.equal(n.items[2].detail, 'start by 10 AM');
    assert.equal(n.items[3].detail, 'from Robin');
    // Half an hour after the call should have happened, still pending: overdue, and urgent.
    run(s, [{ op: 'clock.set', time: '2026-10-05T10:30' }]);
    assert.deepEqual(needsModel(s).items.slice(0, 2).map(i => i.text), ['Overdue: Robin calls the agency', 'Card bill: $45 owed']); // already late beats due tomorrow
    assert.equal(needsModel(s, 2).more, 3);
});

test('tiles added in a later version show up in a saved layout once, then stay where the player puts them', () => {
    const old = { front: ['scene', 'portrait', 'chat', 'today'] }; // saved before "Needs you" existed
    assert.deepEqual(tileOrder(old, 'front'), ['scene', 'needs', 'portrait', 'chat', 'texts', 'media', 'shoots', 'tube', 'marketing', 'today']);
    const off = toggleTile(old, 'front', 'needs', false);
    assert.ok(off.seen.includes('needs'));
    assert.deepEqual(tileOrder(off, 'front'), ['scene', 'portrait', 'chat', 'texts', 'media', 'shoots', 'tube', 'marketing', 'today']);
});

test('texts: the player\u2019s threads newest first with unread counts; sending records it and waits on a reply from someone away', () => {
    const s = base();
    run(s, [
        { op: 'char.add', name: 'Alex Moss', location: 'Pantry' },
        { op: 'text.add', from: 'Alex', to: 'Sam', text: 'You up?', at: '2026-10-05T09:00' },
        { op: 'text.add', from: 'Robin', to: 'Alex', text: 'not ours to see', at: '2026-10-05T09:10' },
        { op: 'text.add', from: 'Pat Lowe', to: 'Sam', text: 'Ferry is late', at: '2026-10-05T09:20' },
        { op: 'text.add', from: 'Sam', to: 'Pat Lowe', text: 'Thanks', at: '2026-10-05T09:30', read: false },
    ]);
    const t = textsModel(s);
    assert.deepEqual(t.threads.map(x => [x.name, x.unread, x.last.text, x.last.mine]), [['Pat Lowe', 1, 'Thanks', true], ['Alex Moss', 1, 'You up?', false]]);
    assert.equal(t.unread, 2);
    assert.ok(t.contacts.includes('Robin Hale') && t.contacts.includes('Pat Lowe'));
    assert.deepEqual(sendTextOps(s, { to: '', text: 'hi' }), { error: 'Who is it to?' });
    assert.deepEqual(sendTextOps(s, { to: 'Alex', text: '  ' }), { error: 'Write the text first.' });
    assert.deepEqual(sendTextOps(s, { to: 'Sam', text: 'hi' }), { error: 'That is you.' });
    // Alex is in another room: the text and a wait for the reply.
    const r = sendTextOps(s, { to: 'Alex', text: 'Coffee?' });
    assert.deepEqual(r.ops.map(o => o.op), ['text.add', 'await.add']);
    assert.equal(r.line, '*I text Alex: "Coffee?"*');
    run(s, r.ops);
    assert.deepEqual(textsModel(s).waits.map(w => [w.who, w.from, w.mine]), [['Sam Carter', 'Alex Moss', true]]);
    // Robin is right here: no wait; and a second text to Alex does not open a second wait.
    assert.deepEqual(sendTextOps(s, { to: 'Robin', text: 'look' }).ops.map(o => o.op), ['text.add']);
    assert.deepEqual(sendTextOps(s, { to: 'Alex', text: 'Hello?' }).ops.map(o => o.op), ['text.add']);
    // Unread texts send Needs you to the texts screen.
    assert.equal(needsModel(s).items.find(i => /unread text/.test(i.text)).go, 'texts');
});

test('portraits: an uploaded photo beats the campaign art; the tile switches to whoever has a picture; framing is kept', () => {
    const s = base();
    let p = portraitModel(s, { art: ART });
    assert.equal(p.name, 'Robin Hale');
    assert.equal(p.next, null); // only Robin has a picture
    assert.equal(p.y, 16);
    const cfg = { art: ART, portraits: { 'Sam Carter': { url: '/user/files/sam.webp', y: 30 }, 'Robin Hale': { url: '/user/files/robin-mine.webp', y: 140 } } };
    p = portraitModel(s, cfg);
    assert.equal(p.art, '/user/files/robin-mine.webp');
    assert.equal(p.custom, true);
    assert.equal(p.y, 100);
    assert.equal(p.next, 'Sam Carter');
    p = portraitModel(s, { ...cfg, pick: 'Sam Carter' });
    assert.equal(p.name, 'Sam Carter');
    assert.equal(p.status, ''); // no "status with yourself"
    assert.equal(p.next, 'Robin Hale');
    assert.deepEqual(portraitPeople(s, { art: ART }).map(x => [x.name, x.player, !!x.url]), [['Robin Hale', false, true], ['Sam Carter', true, false]]);
    assert.equal(portraitModel(s, { art: ART, pick: 'Nobody Here' }).name, 'Robin Hale'); // a pick that left the story falls back
});

test('v0.86.2: the pages past the front screen\'s five buttons, for its More page', () => {
    assert.deepEqual(extraPages(null), []);
    const pages = extraPages(base());
    assert.ok(pages.length >= 1, 'a chat with a player has more pages');
    assert.equal(pages[0].d, 'texts');
    for (const p of pages) {
        assert.ok(['texts', 'media', 'shoots', 'tube', 'marketing', 'channel'].includes(p.d), p.d);
        assert.ok(p.icon && p.label);
    }
    assert.ok(!pages.some(p => ['home', 'chat', 'money', 'fans'].includes(p.d)), 'the bar already has these');
});

test('v0.86.3: a video finished in the story, with no filmed shoot, can be posted from the dashboard', () => {
    const s = base();
    const ok = op => { const r = applyOp(s, op, { src: 'user' }); assert.ok(r.ok, `${op.op}: ${r.reason}`); };
    ok({ op: 'outlet.add', id: 'starlight', name: 'Starlight', registered: true, priceCents: 1299 });
    // Planned with the shoot tools, then filmed in the story: the plan never wrapped.
    ok({ op: 'shoot.plan', title: 'Rainy night' });
    const sh = Object.values(s.shoots)[0];
    const pid = sh.project;
    ok({ op: 'project.set', project: pid, stage: 'ready' });
    ok({ op: 'project.add', title: 'Photo set', kind: 'photos' });
    assert.deepEqual(readyToPost(s), [{ id: pid, title: s.projects[pid].title, stage: 'ready' }], 'videos only, ready ones');
    const m = postModel(s, pid);
    assert.equal(m.edited, true);
    const r = postOps(s, { shoot: pid, outlet: 'starlight', title: 'Rain' });
    assert.equal(r.ops[0].op, 'project.release');
    ok(r.ops[0]);
    assert.equal(s.projects[pid].release.outlet, 'starlight');
    assert.deepEqual(readyToPost(s), []);
    assert.equal(postModel(s, pid), null, 'posted once');
});

test('v0.86.5: the fan platform dashboard: numbers, money, and each posted video with what fans see', () => {
    const s = base();
    const ok = (op, src = 'campaign') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); };
    assert.equal(channelModel(s), null);
    ok({ op: 'account.add', id: 'biz', name: 'Business', cents: 0 });
    ok({ op: 'outlet.add', id: 'starlight', name: 'Starlight', registered: true, handle: '@robinandsam', priceCents: 1299, feePct: 20, holdHours: 48, minPayoutCents: 2500, payoutAccount: 'biz' });
    ok({ op: 'fans.config', outlet: 'Starlight', dmPerSubDay: 0.5 });
    assert.ok(extraPages(s).some(p => p.d === 'channel' && p.label === 'Starlight'));
    ok({ op: 'project.add', id: 'clip', title: 'Clip' });
    ok({ op: 'project.add', id: 'later', title: 'Later' });
    ok({ op: 'project.set', project: 'later', stage: 'ready' });
    ok({ op: 'project.release', project: 'clip', outlet: 'Starlight', title: 'Rainy night', priceCents: 1299 }, 'user');
    ok({ op: 'sale.record', project: 'clip', count: 2 });
    const x = channelModel(s, { clip: { text: 'They kiss on the couch, then…' } });
    assert.deepEqual([x.name, x.handle, x.live, x.feePct, x.holdHours, x.minPayout, x.payoutTo], ['Starlight', '@robinandsam', true, 20, 48, 2500, 'Business']);
    assert.equal(x.videos.length, 1);
    const v = x.videos[0];
    assert.deepEqual([v.title, v.access, v.price, v.sales, v.gross, v.quality, v.about, v.aboutFrom], ['Rainy night', 'ppv', 1299, 2, 2598, null, 'They kiss on the couch, then…', 'footage']);
    assert.equal(x.holding, 2078, 'two sales less the 20% fee, still on hold');
    assert.equal(x.unposted, 1);
    assert.equal(channelModel(s).videos[0].aboutFrom, 'pending', 'not written yet');
});

test('v0.99.28: the Stats tab lists each video newest first, and Bring it up writes the real numbers', async () => {
    const { statsLine } = await import('../src/dashboard.js');
    const { FANS } = await import('../app/fans.mjs');
    const s = base();
    applyOp(s, { op: 'outlet.add', name: 'Harbor Cam' }, { src: 'campaign' });
    applyOp(s, { op: 'fans.config', outlet: 'Harbor Cam', dmPerSubDay: 0.5 }, { src: 'campaign' });
    assert.match(FANS.statsShare(s).line, /Nothing posted yet/);
    const o = Object.values(s.outlets)[0];
    Object.assign(o.metrics ??= {}, { followers: 412, subscribers: 38, views: 9120 });
    s.projects = {
        a: { id: 'a', title: 'First', views: 1200, sales: 10, grossCents: 9990, release: { outlet: o.id, at: '2026-10-05T17:25', access: 'ppv', priceCents: 999 } },
        b: { id: 'b', title: 'Beach', views: 300, sales: 0, grossCents: 0, newSubs: 4, release: { outlet: o.id, at: '2026-10-08T12:00', access: 'subscribers', title: 'Beach day' } },
    };
    const m = studioModel(s);
    assert.deepEqual(m.videos.map(v => [v.title, v.views, v.sales, v.gross]), [['Beach day', 300, 0, 0], ['First', 1200, 10, 9990]]);
    const line = statsLine(s);
    assert.match(line, /^\*I pull up our Harbor Cam page and show Robin: 412 followers, 38 subscribers, 9,120 views in total\./);
    assert.match(line, /"Beach day" 300 views, 4 new subscribers; "First" 1,200 views, 10 sold, \$99\.90 in sales\./);
    assert.ok(!/"Beach day"[^;]*sold/.test(line), 'a subscribers-only video has no sales');
    assert.match(line, /Earned \$[\d,.]+ after fees/);
});
