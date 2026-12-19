import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT, checkCampaign } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { blankCampaign, campaignFromState, tryCampaign } from '../src/author.js';

const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };

function world() {
    const s = buildBase({
        format: CAMPAIGN_FORMAT, id: 'src', title: 'Source', version: '1.0.0',
        start: { time: '2026-03-02T08:00', ops: [
            { op: 'meter.define', id: 'energy', name: 'Energy', rest: 80, decayPerHour: 2, bands: [{ atLeast: 0, text: 'tired' }, { atLeast: 50, text: 'fine' }] },
            { op: 'place.add', name: 'Harbor View', kind: 'building' },
            { op: 'place.add', name: 'Loft', parent: 'Harbor View', kind: 'apartment' },
            { op: 'place.add', name: 'Studio', parent: 'Loft', kind: 'room', detail: 'Easels by the window', hours: '09–17 weekdays' },
            { op: 'place.add', name: 'Corner cafe', kind: 'cafe' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Studio', visual: '30-year-old man' },
            { op: 'char.add', name: 'Robin Hale', location: 'Studio', mood: 'Focused', visual: '29-year-old woman', posture: 'sitting' },
            { op: 'scene.set', location: 'Studio' },
            { op: 'item.add', name: 'Paint-stained apron', kind: 'apron', wornBy: 'Robin' },
            { op: 'item.add', name: 'Sketchbook', carriedBy: 'Sam' },
            { op: 'item.add', name: 'Easel', at: 'Studio', qty: 2 },
            { op: 'account.add', name: 'Robin checking', owner: 'Robin', cents: 123456 },
            { op: 'bill.set', name: 'Studio rent', cents: 90000, day: 1, account: 'Robin checking' },
            { op: 'fact.add', text: 'Robin Hale — Hair: Short black hair', tags: ['body'], about: 'Robin' },
            { op: 'fact.add', text: 'Robin is saving for a gallery show', knownBy: ['Robin'] },
            { op: 'rel.set', from: 'Robin', to: 'Sam', summary: 'Old friends', values: { trust: 70 } },
            { op: 'milestone.config', track: ['friends', 'close friends', 'dating'] },
            { op: 'rel.status', between: ['Robin', 'Sam'], status: 'friends', since: null },
            { op: 'milestone.add', between: ['Robin', 'Sam'], what: 'met at art school', before: true, when: '2015' },
            { op: 'drive.set', who: 'Robin', drive: 'creating', level: 40, grow: 2, act: 'painting' },
            { op: 'habit.set', who: 'Robin', what: 'morning run', perWeek: 4 },
            { op: 'trait.set', who: 'Robin', group: 'Personality', name: 'humor', value: 'dry', shared: true },
            { op: 'body.set', who: 'Robin', field: 'height', value: 170, unit: 'cm' },
            { op: 'limit.set', who: 'Robin', text: 'No one touches unfinished canvases', firm: true },
            { op: 'outlet.add', name: 'ArtHub', handle: '@robinpaints', feePct: 10, priceCents: 500 },
            { op: 'thread.add', title: 'Finish the commission' },
            { op: 'event.add', title: 'Gallery meeting', at: '2026-03-03T14:00' },
        ] },
    });
    ok(s, { op: 'meter.set', meter: 'energy', owner: 'Robin', value: 35 });
    ok(s, { op: 'deal.propose', title: 'Paint together tonight', parties: ['Robin', 'Sam'], by: 'Robin' });
    ok(s, { op: 'thread.add', title: 'Old errand' });
    ok(s, { op: 'thread.set', thread: 'Old errand', status: 'done' });
    return s;
}

test('a chat world becomes a campaign that rebuilds to the same world', () => {
    const s = world();
    const { campaign, report } = campaignFromState(s, { actions: [{ id: 'rest', label: 'Rest', minutes: 30 }], promptNotes: 'Cozy.' }, { title: 'Studio Days' });
    assert.deepEqual(checkCampaign(campaign), []);
    assert.equal(campaign.id, 'studio-days');
    assert.equal(campaign.start.time, '2026-03-02T08:00');
    assert.equal(campaign.promptNotes, 'Cozy.');
    const b = buildBase(campaign);
    for (const k of ['places', 'characters', 'items', 'accounts', 'meterDefs', 'meters', 'relationships', 'drives', 'habits', 'traits', 'bodies', 'bills'])
        assert.deepEqual(JSON.parse(JSON.stringify(b[k] ?? {})), JSON.parse(JSON.stringify(s[k] ?? {})), k);
    assert.equal(b.scene.location, s.scene.location);
    assert.equal(Object.values(b.bonds)[0].status, 'friends');
    assert.deepEqual(Object.values(b.bonds)[0].firsts.map(f => f.what), ['met at art school']);
    assert.deepEqual(Object.values(b.limits).map(l => l.text), ['No one touches unfinished canvases']);
    assert.deepEqual(Object.values(b.facts).map(f => f.text).sort(), Object.values(s.facts).map(f => f.text).sort());
    assert.equal(b.outlets.arthub.handle, '@robinpaints');
    assert.deepEqual(Object.values(b.threads).map(t => t.title), ['Finish the commission']);
    assert.deepEqual(Object.values(b.schedule).map(e => e.title), ['Gallery meeting']);
    assert.equal(report.left.agreements, 1);
    assert.equal(report.left['finished threads and past events'], 1);
    assert.equal(Object.keys(b.deals ?? {}).length, 0, 'agreements stay with the story');
});

test('platforms start fresh: no sales, followers or payouts carried over', () => {
    const s = world();
    s.outlets.arthub.metrics.followers = 900;
    s.outlets.arthub.grossCents = 5000;
    const b = buildBase(campaignFromState(s).campaign);
    assert.deepEqual(b.outlets.arthub.metrics, {});
    assert.equal(b.outlets.arthub.grossCents, 0);
});

test('parts can be left out', () => {
    const { campaign, report } = campaignFromState(world(), {}, { parts: ['world', 'people'] });
    const b = buildBase(campaign);
    assert.equal(Object.keys(b.items).length, 0);
    assert.equal(Object.keys(b.accounts).length, 0);
    assert.equal(Object.keys(b.characters).length, 2);
    assert.equal(report.included.items, undefined);
});

test('a blank campaign is valid; problems are reported, not thrown', () => {
    const blank = blankCampaign({ title: 'Night Shift' });
    assert.equal(blank.id, 'night-shift');
    const r = tryCampaign(blank);
    assert.ok(r.ok, r.errors.join('; '));
    assert.equal(Object.values(r.state.characters)[0].player, true);
    const bad = tryCampaign({ ...blank, version: 'one', start: { ops: [{ op: 'char.move', char: 'Nobody', to: 'Kitchen' }] } });
    assert.equal(bad.ok, false);
    assert.match(bad.errors.join('\n'), /version/);
    const broken = tryCampaign({ ...blank, start: { ops: [{ op: 'char.move', char: 'Nobody', to: 'Kitchen' }] } });
    assert.equal(broken.ok, false);
    assert.match(broken.errors[0], /start\.ops\[0\] \(char\.move\)/);
});
