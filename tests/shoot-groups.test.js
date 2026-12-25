// v0.99.68: kinds of video carry a heading; the planner lists them under it, and the story is offered
// a handful a day rather than the whole long list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { pitchConcepts } from '../src/state/shoot.js';
import { conceptChoices } from '../src/dashboard.js';

const pack = JSON.parse(readFileSync(new URL('../packs/adult-studio.pack.json', import.meta.url), 'utf8'));
const world = () => {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'grp', title: 'G', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'place.add', name: 'Harbor View' }, { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' }] } });
    for (const o of pack.ops) assert.ok(applyOp(s, o, { src: 'campaign' }).ok, o.id);
    return s;
};

test('v0.99.68: the adult studio pack has a long list, every kind under a heading, the old ids kept', () => {
    const s = world();
    const all = Object.values(s.shootConcepts);
    assert.ok(all.length >= 100, `${all.length}`);
    assert.ok(all.every(c => c.group), 'each has a heading');
    for (const id of ['pov-wake-up', 'shower', 'try-on', 'solo', 'massage', 'quickie', 'full-scene', 'strangers', 'new-toy', 'mirror', 'behind-scenes', 'with-guest']) assert.ok(s.shootConcepts[id], id);
    assert.doesNotMatch(JSON.stringify(pack), /Robin|Sam Carter|Harbor/, 'names no people or places');
});

test('v0.99.68: the planner lists kinds grouped under their headings', () => {
    const list = conceptChoices(world(), { roles: {} });
    const groups = list.map(c => c.group);
    const runs = groups.filter((g, i) => g !== groups[i - 1]);
    assert.equal(runs.length, new Set(groups).size, 'each heading in one run');
});

test('v0.99.68: the story is offered a handful a day, not the whole list, and a different handful the next day', () => {
    const s = world();
    const list = Object.values(s.shootConcepts);
    const today = pitchConcepts(s, list, 14).map(c => c.id);
    assert.ok(today.length > 8 && today.length <= 14);
    applyOp(s, { op: 'clock.advance', minutes: 1440 }, { src: 'user' });
    assert.notDeepEqual(pitchConcepts(s, list, 14).map(c => c.id), today);
});

test('v0.99.68: with a long list the tracker is told to name the kind, and a name finds it', async () => {
    const { shootTrackerLine } = await import('../src/state/shoot.js');
    const s = world();
    assert.match(shootTrackerLine(s), /114 kinds defined|\d+ kinds defined; for shoot.plan give concept as the kind's name/);
    assert.ok(shootTrackerLine(s).length < 300);
    const r = applyOp(s, { op: 'shoot.plan', title: 'Rainy one', concept: 'Rainy afternoon', cast: ['Sam'] }, { src: 'model' });
    assert.ok(r.ok, r.reason);
    assert.equal(Object.values(s.shoots).at(-1).concept, 'rainy-window');
});
