import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { openStatus, parseHours, habitCount, habitNow, openAwaits, replyTime } from '../src/state/life.js';

// Monday, October 5, 2026, 9:30 AM
function base(extra = []) {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'life', title: 'L', version: '1.0.0',
        start: { time: '2026-10-05T09:30', ops: [
            { op: 'place.add', name: 'Apartment' },
            { op: 'place.add', name: 'Living room', parent: 'Apartment' },
            { op: 'place.add', name: 'Entry hall', parent: 'Apartment' },
            { op: 'place.add', name: 'Harbor Row' },
            { op: 'place.add', name: 'Brass Rail', parent: 'Harbor Row', kind: 'bar', hours: '16–01' },
            { op: 'place.add', name: 'Pier café', parent: 'Harbor Row', hours: 'Open 07:00–17:00.' },
            { op: 'place.add', name: 'Temp desk', hours: '08:00–17:00 weekdays' },
            { op: 'place.add', name: 'Night Owl', hours: '24h' },
            { op: 'place.add', name: 'Pineglass Manor', hours: 'Private' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Living room' },
            { op: 'char.add', name: 'Robin Hale', location: 'Living room' },
            { op: 'scene.set', location: 'Living room' },
            { op: 'account.add', name: 'Robin checking', cents: 13658, owner: 'Robin' },
            ...extra,
        ] },
    });
}
const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); return r; };
const no = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, false, `${JSON.stringify(op)} should fail`); return r; };
const text = (s, recent = '') => renderPrompt(s, { budget: 8000, recentText: recent }).text;
const id = (s, name) => Object.values(s.places).find(p => p.name === name).id;

test('opening hours: daytime, weekdays only, past midnight, 24h, private', () => {
    const s = base();
    assert.equal(openStatus(s, id(s, 'Pier café')).text, 'open now, closes 5:00 PM');
    assert.equal(openStatus(s, id(s, 'Brass Rail')).text, 'closed now, opens 4:00 PM');
    assert.equal(openStatus(s, id(s, 'Night Owl')).text, 'open 24 hours');
    assert.match(openStatus(s, id(s, 'Pineglass Manor')).text, /private/);
    // Brass Rail at 12:30 AM Tuesday: still open from Monday night
    assert.equal(openStatus(s, id(s, 'Brass Rail'), '2026-10-06T00:30').text, 'open now, closes 1:00 AM');
    // Temp desk on Saturday morning: closed until Monday
    assert.equal(openStatus(s, id(s, 'Temp desk'), '2026-10-10T09:00').text, 'closed now, opens 8:00 AM Monday');
    // Pier café after closing: opens tomorrow
    assert.equal(openStatus(s, id(s, 'Pier café'), '2026-10-05T18:00').text, 'closed now, opens 7:00 AM tomorrow');
    assert.throws(() => parseHours('whenever'), /Cannot read opening hours/);
    no(s, { op: 'place.set', place: 'Pier café', hours: 'sometimes' });
});

test('the prompt shows hours for the place you are in and places just mentioned, nothing else', () => {
    const s = base();
    let t = text(s, 'Want to get a drink at the Brass Rail later?');
    assert.match(t, /- Brass Rail \(Harbor Row\): closed now, opens 4:00 PM/);
    assert.doesNotMatch(t, /Pier café/);
    ok(s, { op: 'char.move', char: 'Robin', to: 'Pier café' });
    ok(s, { op: 'char.move', char: 'Sam', to: 'Pier café' });
    ok(s, { op: 'scene.set', location: 'Pier café' });
    t = text(s);
    assert.match(t, /- Here — Pier café \(Harbor Row\): open now, closes 5:00 PM/);
});

test('monthly bills become debts on their day; automatic payments come out of the account', () => {
    const s = base();
    ok(s, { op: 'bill.set', name: 'Internet', cents: 7900, day: 12, hour: 9 }, 'campaign');
    ok(s, { op: 'bill.set', name: 'Phone plan', cents: 4500, day: 6, account: 'Robin checking', autopay: true }, 'campaign');
    no(s, { op: 'bill.set', name: 'Gym', cents: 3000, day: 1 }); // the model cannot add bills
    ok(s, { op: 'clock.advance', minutes: 24 * 60 }, 'user');      // Tue 9:30: phone plan paid
    assert.equal(s.accounts['robin-checking'].cents, 13658 - 4500);
    assert.ok(!Object.values(s.debts).some(d => d.name === 'Internet'));
    ok(s, { op: 'clock.set', time: '2026-10-12T10:00' }, 'user');
    const net = Object.values(s.debts).find(d => d.name === 'Internet');
    assert.equal(net.cents, 7900);
    assert.equal(net.due, '2026-10-12T09:00:00');
    ok(s, { op: 'clock.set', time: '2026-11-12T10:00' }, 'user');   // a month later it adds up
    assert.equal(Object.values(s.debts).find(d => d.name === 'Internet').cents, 15800);
    assert.equal(s.accounts['robin-checking'].cents, 13658 - 4500 * 2);
});

test('bills with notice arrive days ahead; card minimums are due by the date and paying the balance meets them', () => {
    const s = base();
    ok(s, { op: 'debt.set', debt: 'Rent', cents: 250000, due: '2026-10-19T17:00' }, 'campaign');
    ok(s, { op: 'debt.set', debt: 'Robin card', cents: 400000, min: 10000, due: '2026-10-31T09:00' }, 'campaign');
    ok(s, { op: 'bill.set', name: 'Rent', cents: 250000, day: 19, hour: 17, noticeDays: 7, debt: 'Rent', next: '2026-11-19T17:00' }, 'campaign');
    ok(s, { op: 'bill.set', name: 'Robin card minimum', cents: 10000, day: 31, min: true, noticeDays: 10, debt: 'Robin card', next: '2026-11-30T09:00' }, 'campaign');
    assert.match(renderPrompt(s, { budget: 20000 }).text, /Owes \$4,000: Robin card \(minimum payment \$100 due Saturday, October 31/);
    // Rent paid in October; November's rent arrives a week ahead, due the 19th at 5 PM.
    ok(s, { op: 'debt.set', debt: 'Rent', cents: 0 }, 'user');
    ok(s, { op: 'clock.set', time: '2026-11-12T18:00' }, 'user');
    assert.equal(s.debts.rent.cents, 250000);
    assert.equal(s.debts.rent.due, '2026-11-19T17:00:00');
    // Paying $150 on the card meets the $100 minimum: nothing more is due this month.
    ok(s, { op: 'debt.set', debt: 'Robin card', cents: 385000 }, 'model');
    assert.equal(s.debts['robin-card'].min, 0);
    assert.equal(s.debts['robin-card'].due, null);
    // The next statement (10 days before Nov 30) puts a new minimum on, not more balance.
    ok(s, { op: 'clock.set', time: '2026-11-21T10:00' }, 'user');
    assert.equal(s.debts['robin-card'].cents, 385000);
    assert.equal(s.debts['robin-card'].min, 10000);
    assert.equal(s.debts['robin-card'].due, '2026-11-30T09:00:00');
    no(s, { op: 'bill.set', name: 'Loose minimum', cents: 100, day: 1, min: true }, 'user');
});

test('orders: paid when ordered, arrive on their own as items at the door, then shown until taken in', () => {
    const s = base();
    ok(s, { op: 'order.add', items: ['Waterproof sheets', 'Ring light'], from: 'Byte Market', cents: 6400, account: 'Robin checking', arrives: '2026-10-07T14:00', to: 'Entry hall' });
    assert.equal(s.accounts['robin-checking'].cents, 13658 - 6400);
    assert.match(text(s), /Delivery on the way: Waterproof sheets, Ring light from Byte Market, arrives Wednesday, October 7, 2026, 2:00 PM \(in 2 days\)/);
    no(s, { op: 'order.set', order: 'waterproof-sheets', status: 'arrived' });
    no(s, { op: 'order.add', items: ['Lamp'], arrives: '2026-10-01T10:00' });
    ok(s, { op: 'clock.set', time: '2026-10-07T15:00' }, 'user');
    const it = Object.values(s.items).find(i => i.name === 'Ring light');
    assert.equal(it.holder.type, 'place');
    assert.equal(s.places[it.holder.ref].name, 'Entry hall');
    assert.match(text(s), /Delivered and waiting at Entry hall: Waterproof sheets, Ring light from Byte Market/);
    ok(s, { op: 'order.set', order: 'waterproof-sheets', status: 'received' });
    assert.doesNotMatch(text(s), /Delivered and waiting/);
});

test('texts: future texts arrive on time; the AI sees its own unread texts but not the player\'s', () => {
    const s = base();
    ok(s, { op: 'text.add', from: 'Nina Park', to: 'Robin', text: 'Brunch Saturday? I need gossip.', at: '2026-10-05T11:00' }, 'campaign');
    assert.doesNotMatch(text(s), /Nina/);
    ok(s, { op: 'text.add', from: 'Marcus Reed', to: 'Sam', text: 'You alive?' });
    let t = text(s);
    assert.match(t, /Sam's phone has 1 unread text \(from Marcus Reed\); only Sam decides when to read them/);
    assert.doesNotMatch(t, /You alive\?/);
    ok(s, { op: 'clock.set', time: '2026-10-05T11:05' }, 'user');
    t = text(s);
    assert.match(t, /Unread text on Robin's phone from Nina Park \(11:00 AM\): "Brunch Saturday\? I need gossip\."/);
    ok(s, { op: 'text.read', who: 'Robin' });
    ok(s, { op: 'text.add', from: 'Robin', to: 'Nina Park', text: 'Yes. Bring the gossip.' });
    t = text(s);
    assert.doesNotMatch(t, /Unread text on Robin/);
    assert.match(t, /Text Nina Park → Robin Hale \(11:00 AM\): "Brunch Saturday/);
    assert.match(t, /Text Robin Hale → Nina Park \(11:05 AM\): "Yes\. Bring the gossip\."/);
    no(s, { op: 'text.add', from: 'Robin', to: 'Nina Park', text: 'Yes. Bring the gossip.' }); // no duplicates
});

test('habits: counted per week, reset on Monday, never counted twice within the hour; player habits stay out', () => {
    const s = base();
    ok(s, { op: 'habit.set', id: 'robin-gym', who: 'Robin', what: 'gym', perWeek: 5 }, 'campaign');
    ok(s, { op: 'habit.set', id: 'sam-weights', who: 'Sam', what: 'weights', perWeek: 3 }, 'campaign');
    no(s, { op: 'habit.set', who: 'Robin', what: 'run' });
    assert.match(text(s), /Robin's usual week: gym 0 of 5 this week. A real part of their life/);
    assert.doesNotMatch(text(s), /weights/);
    ok(s, { op: 'habit.done', habit: 'robin-gym' });
    no(s, { op: 'habit.done', habit: 'robin-gym' });
    ok(s, { op: 'clock.set', time: '2026-10-07T08:00' }, 'user');
    ok(s, { op: 'habit.done', habit: 'robin-gym' });
    assert.equal(habitCount(s, s.habits['robin-gym']), 2);
    assert.match(text(s), /gym 2 of 5 this week/);
    ok(s, { op: 'clock.set', time: '2026-10-12T08:00' }, 'user'); // next Monday
    assert.equal(habitCount(s, s.habits['robin-gym']), 0);
});

test('habits with usual days and hours: a cue when it is time, none once done, and a note when falling behind', () => {
    const s = base();
    ok(s, { op: 'habit.set', id: 'robin-yoga', who: 'Robin', what: 'yoga', perWeek: 5, days: [1, 2, 3, 4, 5], hours: { from: 18, to: 20 } }, 'campaign');
    ok(s, { op: 'clock.set', time: '2026-10-05T12:00' }, 'user');
    assert.doesNotMatch(text(s), /usual time for Robin's yoga/);
    assert.match(text(s), /yoga 0 of 5 this week \(weekdays 6 PM–8 PM\)/);
    ok(s, { op: 'clock.set', time: '2026-10-05T18:15' }, 'user');
    assert.match(text(s), /Routine \(their real routine; let it show\):\n- It is the usual time for Robin's yoga \(weekdays 6 PM–8 PM\); 0 of 5 this week\. It is 6:15 PM now; Robin can still start any time until 7 PM\. Robin would normally go/);
    ok(s, { op: 'habit.done', habit: 'robin-yoga' });
    assert.doesNotMatch(text(s), /usual time for Robin's yoga/);
    // Wednesday night, only 1 of 5 done and two weekdays left: behind.
    // In steps under 12 hours: a longer skip counts routines whose hours it passed (v0.81.2).
    for (const t of ['2026-10-06T05:00', '2026-10-06T15:00', '2026-10-07T01:00', '2026-10-07T11:00', '2026-10-07T21:00']) ok(s, { op: 'clock.set', time: t }, 'user');
    assert.match(text(s), /Robin skipped yoga today; 1 of 5 this week\. That puts Robin behind this week \(2 usual days left\)\./);
    // Thursday morning, nothing done yet today: the plain behind note.
    ok(s, { op: 'clock.set', time: '2026-10-08T09:00' }, 'user');
    assert.match(text(s), /Robin is behind this week on yoga \(1 of 5, 2 usual days left\)/);
});

test('routines: a start-by time, a last call near the end of the window, and a skipped day once it closes', () => {
    const s = base();
    ok(s, { op: 'habit.set', id: 'robin-gym', who: 'Robin', what: 'gym session', perWeek: 5, days: [1, 2, 3, 4, 5, 6], hours: { from: 11, to: 15 } }, 'campaign');
    ok(s, { op: 'clock.set', time: '2026-10-05T11:30' }, 'user');
    assert.match(text(s), /usual time for Robin's gym session .*It is 11:30 AM now; Robin can still start any time until 2 PM\. .*at the next natural pause .* Robin brings it up: going, going later, or skipping today and why\./);
    const st = habitNow(s, s.habits['robin-gym']);
    assert.deepEqual([st.now, st.late, st.missed, st.startBy], [true, false, false, '2 PM']);
    ok(s, { op: 'clock.set', time: '2026-10-05T13:45' }, 'user');
    assert.match(text(s), /Last chance today for Robin's gym session .*it is 1:45 PM now, and the latest Robin can start is 2 PM\. In this reply Robin either heads out for it or says out loud that Robin is skipping today, and why\./);
    ok(s, { op: 'clock.set', time: '2026-10-05T15:10' }, 'user');
    assert.ok(habitNow(s, s.habits['robin-gym']).missed);
    assert.match(text(s), /Robin skipped gym session today; 0 of 5 this week\. Robin knows it/);
    assert.doesNotMatch(text(s), /usual time for Robin's gym/);
    // Done today: not missed.
    ok(s, { op: 'habit.done', habit: 'robin-gym' });
    assert.equal(habitNow(s, s.habits['robin-gym']).missed, false);
    assert.doesNotMatch(text(s), /skipped gym/);
});

test('campaign corrections reword a chat\u2019s starting limits and facts on refresh (store)', async () => {
    const md = {};
    globalThis.SillyTavern = { getContext: () => ({ chatMetadata: md, chat: [], extensionSettings: {}, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'x' }) };
    const store = await import('../src/store.js');
    const { buildBase: bb } = await import('../src/campaign.js');
    const camp = { format: 'continuum-next/campaign@1', id: 'fix-test', title: 'Fix test', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'char.add', name: 'Robin Hale' }, { op: 'limit.set', who: 'Robin', text: 'No old wording here', firm: true }, { op: 'fact.add', text: 'Robin: No old wording here.', knownBy: 'all' }] } };
    store.enable({ base: bb(camp), campaign: camp });
    await store.refreshCampaign({ ...camp, version: '1.0.1', corrections: [{ from: 'No old wording here', to: 'New wording' }] });
    const s = store.current().state;
    assert.deepEqual(Object.values(s.limits).map(l => l.text), ['New wording']);
    assert.ok(Object.values(s.facts).some(f => f.text === 'Robin: New wording.'));
});

test('refresh gives an upcoming event the campaign\u2019s current wording (store)', async () => {
    const md = {};
    globalThis.SillyTavern = { getContext: () => ({ chatMetadata: md, chat: [], extensionSettings: {}, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'y' }) };
    const store = await import('../src/store.js');
    const { buildBase: bb } = await import('../src/campaign.js');
    const ev = detail => ({ format: 'continuum-next/campaign@1', id: 'ev-test', title: 'Event test', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'char.add', name: 'Robin Hale' }, { op: 'event.add', title: 'Robin calls the clinic', at: '2026-10-05T10:00', detail }] } });
    store.enable({ base: bb(ev('Outcome unknown')), campaign: ev('Outcome unknown') });
    await store.refreshCampaign({ ...ev('Her checkup booking'), version: '1.0.1' });
    assert.equal(Object.values(store.current().state.schedule)[0].detail, 'Her checkup booking');
});

test('refresh adds new plain items, but never a second one by the same name (store)', async () => {
    const md = {};
    globalThis.SillyTavern = { getContext: () => ({ chatMetadata: md, chat: [], extensionSettings: {}, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'w' }) };
    const store = await import('../src/store.js');
    const { buildBase: bb } = await import('../src/campaign.js');
    const camp = extra => ({ format: 'continuum-next/campaign@1', id: 'item-test', title: 'Item test', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'place.add', name: 'Bedroom', kind: 'room' }, { op: 'char.add', name: 'Robin Hale', location: 'Bedroom' },
        { op: 'item.add', name: 'Lamp', at: 'Bedroom' }, ...extra] } });
    store.enable({ base: bb(camp([])), campaign: camp([]) });
    await store.refreshCampaign({ ...camp([{ op: 'item.add', name: 'Mattress pad 1', owner: 'Robin', at: 'Bedroom', detail: 'Under the fitted sheet' }, { op: 'item.add', name: 'Lamp', at: 'Bedroom' }]), version: '1.0.1' });
    const names = Object.values(store.current().state.items).map(i => i.name).sort();
    assert.deepEqual(names, ['Lamp', 'Mattress pad 1']);
});

test('refresh adds new starting facts and rewords changed ones (store)', async () => {
    const md = {};
    globalThis.SillyTavern = { getContext: () => ({ chatMetadata: md, chat: [], extensionSettings: {}, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'v' }) };
    const store = await import('../src/store.js');
    const { buildBase: bb } = await import('../src/campaign.js');
    const camp = facts => ({ format: 'continuum-next/campaign@1', id: 'fact-test', title: 'Fact test', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'char.add', name: 'Robin Hale' }, ...facts.map(([id, text]) => ({ op: 'fact.add', id, text, knownBy: 'all' }))] } });
    store.enable({ base: bb(camp([['shifts', 'Shifts come through the agency.']])), campaign: camp([]) });
    await store.refreshCampaign({ ...camp([['shifts', 'Shifts come through the agency, only when it has work.'], ['pads', 'Robin keeps a pad on the bed.']]), version: '1.0.1' });
    assert.deepEqual(Object.values(store.current().state.facts).map(f => f.text).sort(), ['Robin keeps a pad on the bed.', 'Shifts come through the agency, only when it has work.']);
});

test('refresh gives starting traits and fluid profiles the campaign\u2019s current values (store)', async () => {
    const md = {};
    globalThis.SillyTavern = { getContext: () => ({ chatMetadata: md, chat: [], extensionSettings: {}, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'u' }) };
    const store = await import('../src/store.js');
    const { buildBase: bb } = await import('../src/campaign.js');
    const camp = (freq, often) => ({ format: 'continuum-next/campaign@1', id: 'trait-test', title: 'Trait test', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'char.add', name: 'Robin Hale' }, { op: 'trait.set', who: 'Robin', group: 'Body', name: 'blushing', value: `frequency: ${freq}` },
        { op: 'fluid.set', who: 'Robin', kind: 'sweat', label: 'sweat', often, typical: 5 }] } });
    store.enable({ base: bb(camp('Frequently', 'often')), campaign: camp('Frequently', 'often') });
    await store.refreshCampaign({ ...camp('Every time', 'every time'), version: '1.0.1' });
    const s = store.current().state;
    assert.equal(s.traits['robin-hale'].Body.blushing.value, 'frequency: Every time');
    assert.equal(s.fluids['robin-hale'].sweat.often, 'every time');
});

test('refresh gives starting facts the campaign\u2019s current trigger words (store)', async () => {
    const md = {};
    globalThis.SillyTavern = { getContext: () => ({ chatMetadata: md, chat: [], extensionSettings: {}, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'k' }) };
    const store = await import('../src/store.js');
    const { buildBase: bb } = await import('../src/campaign.js');
    const camp = keys => ({ format: 'continuum-next/campaign@1', id: 'key-test', title: 'Key test', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'char.add', name: 'Robin Hale' }, { op: 'fact.add', id: 'hands', text: 'Robin (private) — hands: favorite', knownBy: ['Robin'], keys }] } });
    store.enable({ base: bb(camp(['favorite'])), campaign: camp(['favorite']) });
    await store.refreshCampaign({ ...camp(['hands']), version: '1.0.1' });
    assert.deepEqual(store.current().state.facts.hands.keys, ['hands']);
});

test('replies people wait on: the engine picks when, the story writes what, and the text closes the wait', () => {
    const s = base();
    ok(s, { op: 'await.add', who: 'Robin', from: 'Alex Moss', about: 'the spare key' });
    no(s, { op: 'await.add', who: 'Robin', from: 'Alex Moss', about: 'again' }); // already waiting
    no(s, { op: 'await.add', who: 'Robin', from: 'Robin', about: 'x' });
    no(s, { op: 'await.add', who: 'Robin', from: 'Alex Moss' });
    const [w] = openAwaits(s);
    assert.equal(w.due, false);
    const wait = (new Date(w.at) - new Date(w.since)) / 60000;
    assert.ok(wait >= 40 && wait < 240, String(wait)); // a person: within an hour or a few
    assert.equal(replyTime(w.since, 'same key'), replyTime(w.since, 'same key')); // stable, not random
    assert.match(text(s), /Robin is waiting to hear back from Alex Moss about the spare key \(since 9:30 AM\)\. No reply yet; it comes by itself/);
    assert.doesNotMatch(text(s), /A reply comes now/);
    ok(s, { op: 'clock.set', time: w.at }, 'user');
    assert.match(text(s), /Due now:\n- A reply comes now: Alex Moss texts Robin back about the spare key \(Robin has been waiting since 9:30 AM\)\. In this reply Robin's phone buzzes and Robin reads it/);
    ok(s, { op: 'text.add', from: 'Alex Moss', to: 'Robin', text: 'Under the mat' });
    assert.equal(openAwaits(s).length, 0);
    assert.equal(s.awaits[w.id].status, 'answered');
    assert.doesNotMatch(text(s), /A reply comes now/);
});

test('waiting on the player: the lock screen only; a business answers in office hours; a wait can end another way', () => {
    const s = base();
    // Friday 4:50 PM: an office answers on Monday morning.
    ok(s, { op: 'clock.set', time: '2026-10-09T16:50' }, 'user');
    ok(s, { op: 'await.add', who: 'Sam', from: 'Temp desk', about: 'Monday shifts' });
    const w = openAwaits(s)[0];
    assert.equal(w.kind, 'business'); // a place with hours
    assert.match(w.at, /^2026-10-12T09:/);
    ok(s, { op: 'clock.set', time: w.at }, 'user');
    assert.match(text(s), /Sam's phone buzzes and the lock screen shows it is from Temp desk, with the first line as a preview; Sam decides when to open it/);
    // A person texting late at night answers in the morning.
    assert.match(replyTime('2026-10-05T22:50', 'k'), /^2026-10-06T08:/);
    ok(s, { op: 'await.add', who: 'Robin', from: 'Jo', about: 'dinner' });
    ok(s, { op: 'await.done', from: 'Jo', how: 'answered' }); // Jo called instead
    no(s, { op: 'await.done', from: 'Jo' });
    assert.equal(openAwaits(s).filter(x => x.from === 'Jo').length, 0);
});

test('phones: people elsewhere and residents tied to those here may text, with a reason', () => {
    const s = base([{ op: 'resident.add', name: 'Pat Lowe', job: 'baker', ties: [{ to: 'Robin Hale', text: 'sister' }] }]);
    const t = text(s);
    assert.match(t, /Phones:\n- People who are not here can text the people who are, when they have a real reason/);
    assert.match(t, /a text to Sam shows only the lock-screen preview until Sam opens it/);
    assert.match(t, /Last text to anyone here: none yet in this story\./);
});

test('a routine nobody has mentioned 45 minutes into its window is brought up in this reply; a mention calms it', () => {
    const s = base();
    ok(s, { op: 'habit.set', id: 'robin-gym', who: 'Robin', what: 'gym session', perWeek: 5, days: [1, 2, 3, 4, 5, 6], hours: { from: 11, to: 15 } }, 'campaign');
    ok(s, { op: 'clock.set', time: '2026-10-05T11:30' }, 'user');
    const quiet = 'They edit the video on the laptop.';
    assert.match(text(s, quiet), /at the next natural pause/); // only 30 minutes in
    ok(s, { op: 'clock.set', time: '2026-10-05T12:01' }, 'user');
    assert.match(text(s, quiet), /It has been the usual time for Robin's gym session \(Mon–Sat 11 AM–3 PM\) for over an hour, and nobody has mentioned it \(0 of 5 this week\)\. It is 12:01 PM now; Robin can still start any time until 2 PM\. In this reply Robin brings it up in a natural way/);
    assert.match(text(s, 'I should hit the gym later'), /at the next natural pause/);
    assert.match(text(s, 'Skipping the gym today.'), /at the next natural pause/);
});

test('refresh gives a chat started before its campaign had a cast the default cast (store)', async () => {
    const md = {};
    globalThis.SillyTavern = { getContext: () => ({ chatMetadata: md, chat: [], extensionSettings: {}, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'cast-old' }) };
    const store = await import('../src/store.js');
    const { buildBase: bb } = await import('../src/campaign.js');
    const plain = { format: 'continuum-next/campaign@1', id: 'cast-old', title: 'Cast old', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [{ op: 'char.add', name: 'Sam Carter', player: true }, { op: 'char.add', name: 'Robin Hale' }] } };
    store.enable({ base: bb(plain), campaign: plain });
    const cast = {
        roles: [
            { id: 'lead', label: 'Lead', player: true, versions: [{ id: 'sam', name: 'Sam Carter', pronouns: 'he', char: 'sam-carter' }] },
            { id: 'friend', label: 'Friend', versions: [{ id: 'robin', name: 'Robin Hale', pronouns: 'she', char: 'robin-hale' }] },
        ],
        pairings: [{ id: 'mf', label: 'Default', versions: { lead: 'sam', friend: 'robin' } }],
    };
    await store.refreshCampaign({ ...plain, version: '1.1.0', start: { time: '2026-10-05T09:00', ops: [] }, cast,
        rules: [{ id: 'with-robin', title: 'With {friend}', when: { cast: { friend: 'robin' } }, note: '{Friend} is here.' }] });
    const s = store.current().state;
    assert.equal(s.cast?.picks?.pairing, 'mf');
    assert.equal(s.ruleDefs.find(r => r.id === 'with-robin').note, 'Robin is here.');
});

test('refresh gives drives the campaign\u2019s current wording, keeping the chat\u2019s starting level (store)', async () => {
    const md = {};
    globalThis.SillyTavern = { getContext: () => ({ chatMetadata: md, chat: [], extensionSettings: {}, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'd' }) };
    const store = await import('../src/store.js');
    const { buildBase: bb } = await import('../src/campaign.js');
    const camp = (act, level) => ({ format: 'continuum-next/campaign@1', id: 'drive-test', title: 'Drive test', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'char.add', name: 'Robin Hale' }, { op: 'drive.set', who: 'Robin', drive: 'security', level, act }] } });
    store.enable({ base: bb(camp('check the numbers', 75)), campaign: camp('check the numbers', 75) });
    await store.refreshCampaign({ ...camp('plan the next video', 20), version: '1.0.1' });
    const d = store.current().state.drives['robin-hale'].security;
    assert.equal(d.act, 'plan the next video');
    assert.equal(d.level, 75);
});

test('refresh brings starting tolerance and how someone is on a substance into an older chat, once (store, 0.75.2)', async () => {
    const md = {};
    globalThis.SillyTavern = { getContext: () => ({ chatMetadata: md, chat: [], extensionSettings: {}, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'sub' }) };
    const store = await import('../src/store.js');
    const { buildBase: bb } = await import('../src/campaign.js');
    const camp = extra => ({ format: 'continuum-next/campaign@1', id: 'sub-test', title: 'Sub test', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'char.add', name: 'Robin Hale' }, ...extra] } });
    store.enable({ base: bb(camp([])), campaign: camp([]) });
    const extra = [{ op: 'substance.set', who: 'Robin', substance: 'herb', tolerance: 1, lastUse: 'now' }, { op: 'substance.profile', who: 'Robin', substance: 'herb', text: 'goes quiet' }];
    await store.refreshCampaign({ ...camp(extra), version: '1.0.1' });
    let s = store.current().state;
    assert.equal(s.intake['robin-hale'].herb.tol, 1);
    assert.equal(s.substanceProfiles['robin-hale'].herb, 'goes quiet');
    await store.refreshCampaign({ ...camp([{ op: 'substance.set', who: 'Robin', substance: 'herb', tolerance: 0.2 }]), version: '1.0.2' });
    s = store.current().state;
    assert.equal(s.intake['robin-hale'].herb.tol, 1, 'the chat keeps its own once it has them');
});

test('v0.77.2: refresh gives drives the campaign\u2019s current wording, keeping the chat\u2019s level (store)', async () => {
    const md = {};
    globalThis.SillyTavern = { getContext: () => ({ chatMetadata: md, chat: [], extensionSettings: {}, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'dr' }) };
    const store = await import('../src/store.js');
    const { buildBase: bb } = await import('../src/campaign.js');
    const camp = act => ({ format: 'continuum-next/campaign@1', id: 'drive-test', title: 'Drive test', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'char.add', name: 'Robin Hale' }, { op: 'drive.set', who: 'Robin', drive: 'security', level: 75, act }] } });
    const base = bb(camp('push the money plan forward'));
    base.drives['robin-hale'].security.level = 40;
    store.enable({ base, campaign: camp('push the money plan forward') });
    await store.refreshCampaign({ ...camp('daydream about the money'), version: '1.0.1' });
    const d = store.current().state.drives['robin-hale'].security;
    assert.equal(d.act, 'daydream about the money');
    assert.equal(d.level, 40);
});
