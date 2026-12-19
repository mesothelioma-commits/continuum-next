import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, checkCampaign, checkWorld, composeCampaign, unpackFile, compareVersions, CAMPAIGN_FORMAT, WORLD_FORMAT, BUNDLE_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';

const world = {
    format: WORLD_FORMAT, id: 'harbor-town', title: 'Harbor Town', version: '1.2.0',
    promptNotes: 'It rains a lot.',
    start: { ops: [
        { op: 'place.add', name: 'Harbor Town', kind: 'city' },
        { op: 'place.add', name: 'Dockside', parent: 'Harbor Town', kind: 'district' },
        { op: 'place.add', name: 'Flat 3', parent: 'Dockside', kind: 'apartment' },
        { op: 'business.add', id: 'inkwell', name: 'Inkwell Tattoo', kind: 'tattoo studio', tiers: [{ at: 2, text: 'a free touch-up', pct: 100 }] },
    ] },
};
const campaign = {
    format: CAMPAIGN_FORMAT, id: 'story', title: 'Story', version: '1.0.0',
    world: { id: 'harbor-town', version: '1.1.0' },
    promptNotes: 'Sam is broke.',
    start: { time: '2026-10-05T09:00', ops: [
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Flat 3' },
        { op: 'char.add', name: 'Robin Hale', location: 'Flat 3' },
        { op: 'business.set', business: 'inkwell', knownBy: ['Sam Carter'], client: 'Sam Carter', about: 'Did Sam\'s sleeve.' },
    ] },
};

test('a campaign set in a world starts with the world first, then its own content', () => {
    assert.deepEqual(checkWorld(world), []);
    assert.deepEqual(checkCampaign(campaign), []);
    const played = composeCampaign(campaign, world);
    const s = buildBase(played);
    assert.equal(s.characters['sam-carter'].location, 'flat-3');
    assert.equal(s.businesses.inkwell.client, 'sam-carter');
    assert.deepEqual(s.businesses.inkwell.knownBy, ['sam-carter']);
    assert.equal(s.businesses.inkwell.about, 'Did Sam\'s sleeve.');
    assert.deepEqual(s.campaign.world, { id: 'harbor-town', title: 'Harbor Town', version: '1.2.0' });
    assert.equal(played.promptNotes, 'It rains a lot.\n\nSam is broke.');
});

test('a missing or too-old world is reported clearly', () => {
    assert.throws(() => composeCampaign(campaign, null), /Import that world file first/);
    assert.throws(() => composeCampaign(campaign, { ...world, version: '1.0.9' }), /1\.1\.0 or newer/);
    assert.ok(compareVersions('1.10.0', '1.9.3') > 0);
    assert.equal(composeCampaign({ ...campaign, world: undefined }, null).world, undefined);
});

test('worlds have no start time, buttons or style; bundles unpack', () => {
    assert.ok(checkWorld({ ...world, start: { time: '2026-01-01T00:00', ops: [] } }).some(e => /start time/.test(e)));
    assert.ok(checkWorld({ ...world, actions: [] }).some(e => /belongs in a campaign/.test(e)));
    assert.ok(checkCampaign({ ...campaign, world: { id: 'Bad Id' } }).length);
    const { worlds, campaigns } = unpackFile({ format: BUNDLE_FORMAT, items: [world, campaign] });
    assert.equal(worlds[0].id, 'harbor-town');
    assert.equal(campaigns[0].id, 'story');
    assert.deepEqual(unpackFile(world).worlds.length, 1);
});

test('the tracker cannot change who knows a business', () => {
    const s = buildBase(composeCampaign(campaign, world));
    assert.equal(applyOp(s, { op: 'business.set', business: 'inkwell', knownBy: ['Robin Hale'] }, { src: 'model' }).ok, false);
    assert.equal(applyOp(s, { op: 'business.set', business: 'inkwell', knownBy: ['Robin Hale'] }, { src: 'user' }).ok, true);
});
