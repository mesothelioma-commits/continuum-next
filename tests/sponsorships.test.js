// v0.99.48: sponsorships: offers by message, store credit spent off the price list, deadlines, auto offers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';

function world(followers = 0) {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'dl', title: 'DL', version: '1.0.0', start: { time: '2026-11-06T17:00', ops: [
        { op: 'place.add', name: 'Harbor View' },
        { op: 'place.add', name: 'Harbor Silks', parent: 'Harbor View', kind: 'shop', hours: '10–19' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
        { op: 'char.add', name: 'Robin Hale', location: 'Harbor View' },
        { op: 'char.add', name: 'Alex Moore', location: 'Harbor View' },
        { op: 'account.add', id: 'sam', name: 'Sam checking', owner: 'Sam Carter', cents: 50000 },
        { op: 'account.add', id: 'biz', name: 'Business', cents: 0 },
        { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'x', priceCents: 1000, payoutAccount: 'biz', fans: true },
        { op: 'venue.offer', place: 'Harbor Silks', item: 'Silk set', cents: 40000 },
        { op: 'venue.offer', place: 'Harbor Silks', item: 'Robe', cents: 30000 },
        { op: 'sponsor.add', name: 'Harbor Silks', place: 'Harbor Silks', person: 'Jo Lane', minFollowers: 100000 },
        { op: 'sponsor.add', name: 'Glow Co', category: 'lighting', pay: 'cash', minFollowers: 50, rate: [100, 100], deliver: { kind: 'video', text: 'a video using their light' } },
    ] } });
    s.outlets.starlight.metrics = { ...(s.outlets.starlight.metrics ?? {}), followers };
    return s;
}
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };
const no = (s, op, src = 'user') => assert.equal(applyOp(s, op, { src }).ok, false, `${op.op} should fail`);

test('v0.99.48: a later offer arrives by text; credit is spent off the price list by anyone; delivered; credit stays', () => {
    const s = world();
    no(s, { op: 'sponsor.offer', sponsor: 'Harbor Silks', to: 'Robin Hale', pay: { kind: 'credit', cents: 100000 } }, 'model');
    ok(s, { op: 'sponsor.offer', id: 'silks', sponsor: 'Harbor Silks', to: 'Robin Hale', pay: { kind: 'credit', cents: 100000 }, who: 'Alex may shop too but needn\'t be in the photos', days: 14, at: '2026-11-07T10:30' });
    assert.equal(s.sponsorDeals.silks.status, 'scheduled');
    assert.ok(!s.texts?.some(t => t.id === 'deal-silks-offer'));
    ok(s, { op: 'clock.advance', minutes: 18 * 60 });
    assert.equal(s.sponsorDeals.silks.status, 'offered');
    const t = s.texts.find(x => x.id === 'deal-silks-offer');
    assert.equal(t.from, 'Jo Lane (Harbor Silks)');
    assert.equal(t.at, '2026-11-07T10:30');
    assert.match(renderPrompt(s, { budget: 40000 }).text, /Sponsorship offer from Jo Lane \(Harbor Silks\) to Robin/);
    ok(s, { op: 'sponsor.accept', deal: 'Harbor Silks' }, 'model');
    ok(s, { op: 'kit.buy', item: 'Silk set', place: 'Harbor Silks', owner: 'Robin Hale' }, 'model');
    ok(s, { op: 'kit.buy', item: 'Robe', place: 'Harbor Silks', owner: 'Alex Moore' }, 'model');
    assert.equal(s.sponsorDeals.silks.credit.left, 30000);
    assert.equal(s.accounts.sam.cents, 50000, 'credit paid for both');
    ok(s, { op: 'kit.buy', item: 'Silk set', place: 'Harbor Silks', owner: 'Robin Hale', account: 'Sam checking' }, 'model');
    assert.equal(s.sponsorDeals.silks.credit.left, 0);
    assert.equal(s.accounts.sam.cents, 50000 - 10000, 'the rest from the account');
    ok(s, { op: 'project.add', id: 'set1', title: 'Silk set photos', kind: 'photos' });
    ok(s, { op: 'project.release', project: 'set1', outlet: 'Starlight' });
    ok(s, { op: 'sponsor.deliver', deal: 'silks', project: 'set1' }, 'model');
    assert.equal(s.sponsorDeals.silks.status, 'done');
});

test('v0.99.48: nudges, then a missed date burns the sponsor and cancels the credit', () => {
    const s = world();
    ok(s, { op: 'sponsor.offer', id: 'silks', sponsor: 'Harbor Silks', to: 'Robin Hale', pay: { kind: 'credit', cents: 100000 }, days: 7 });
    ok(s, { op: 'sponsor.counter', deal: 'silks', cents: 200000 });
    assert.ok(s.sponsorDeals.silks.pay.cents > 100000 && s.sponsorDeals.silks.pay.cents <= 135000);
    no(s, { op: 'sponsor.counter', deal: 'silks', cents: 300000 });
    ok(s, { op: 'sponsor.accept', deal: 'silks' });
    ok(s, { op: 'clock.advance', minutes: 8 * 1440 });
    assert.equal(s.sponsorDeals.silks.status, 'lapsed');
    assert.equal(s.sponsorDeals.silks.credit.left, 0);
    assert.ok(s.sponsors['harbor-silks'].burned);
    assert.equal(s.texts.filter(t => /deal-silks-nudge/.test(t.id)).length, 2);
    no(s, { op: 'kit.buy', item: 'Robe', place: 'Harbor Silks', account: 'Business' }, 'model');
});

test('v0.99.48: a channel past a sponsor\'s bar gets offers on its own; cash is paid on delivery', () => {
    const s = world(3000);
    ok(s, { op: 'clock.advance', minutes: 60 * 1440 });
    const d = Object.values(s.sponsorDeals ?? {}).find(x => x.sponsor === 'glow-co');
    assert.ok(d, 'an offer came');
    assert.equal(d.pay.kind, 'cash');
    assert.ok(!Object.values(s.sponsorDeals).some(x => x.sponsor === 'harbor-silks'), 'not under its bar');
    if (d.status !== 'offered') return;
    ok(s, { op: 'sponsor.accept', deal: d.id });
    ok(s, { op: 'project.add', id: 'v1', title: 'Light test', kind: 'video' });
    ok(s, { op: 'project.release', project: 'v1', outlet: 'Starlight' });
    ok(s, { op: 'sponsor.deliver', deal: d.id, project: 'v1' });
    assert.equal(s.accounts.biz.cents, d.pay.cents);
});

test('v0.99.49: a campaign update brings its sponsors and new gear grades on prices the chat already had (store)', async () => {
    const md = {};
    globalThis.SillyTavern = { getContext: () => ({ chatMetadata: md, chat: [], extensionSettings: {}, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'sp-refresh' }) };
    const store = await import('../src/store.js');
    const camp = extra => ({ format: CAMPAIGN_FORMAT, id: 'sp-refresh', title: 'S', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'place.add', name: 'Harbor View' }, { op: 'place.add', name: 'Harbor Camera', parent: 'Harbor View', kind: 'shop' },
        { op: 'char.add', name: 'Sam Carter', player: true }, ...extra] } });
    const old = camp([{ op: 'venue.offer', place: 'Harbor Camera', item: 'Used camera', cents: 50000 }]);
    store.enable({ base: buildBase(old), campaign: old });
    await store.refreshCampaign({ ...camp([{ op: 'venue.offer', place: 'Harbor Camera', item: 'Used camera', cents: 50000, kit: { role: 'camera', grade: 5 } },
        { op: 'sponsor.add', name: 'Harbor Camera', place: 'Harbor Camera', minFollowers: 10 }]), version: '1.0.1' });
    const s = store.current().state;
    assert.equal(s.sponsors['harbor-camera'].place, 'harbor-camera');
    assert.deepEqual(s.places['harbor-camera'].offers['used camera'].kit, { role: 'camera', grade: 5 });
});
