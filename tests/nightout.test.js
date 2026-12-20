import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { buildExtractionPrompt } from '../src/extract.js';

// A night out: a paid ride, prices at the bar, and a clip whose start the tracker never recorded.
function base() {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'night', title: 'N', version: '1.0.0',
        start: { time: '2026-10-05T20:00', ops: [
            { op: 'place.add', name: 'Harbor View' },
            { op: 'place.add', name: 'Bedroom', parent: 'Harbor View', kind: 'room' },
            { op: 'place.add', name: 'Dockside' },
            { op: 'place.add', name: 'Brass Anchor', parent: 'Dockside', kind: 'bar', hours: '16–01' },
            { op: 'travel.map', coords: { 'Harbor View': [0, 0], Dockside: [3, 0] }, fares: { rideshareBase: 600, ridesharePerMile: 200 } },
            { op: 'venue.offer', place: 'Brass Anchor', item: 'Pint', cents: 800 },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Bedroom' },
            { op: 'char.add', name: 'Robin Hale', location: 'Bedroom' },
            { op: 'account.add', name: 'Sam checking', owner: 'Sam', cents: 10000 },
            { op: 'item.add', name: "Sam's phone", holder: 'Sam' },
            { op: 'scene.set', location: 'Bedroom' },
        ] },
    });
}
const ok = (s, op) => { const r = applyOp(s, op, { src: 'model' }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); };
const cents = s => Object.values(s.accounts).find(a => a.name === 'Sam checking').cents;

test('a rideshare with no payer named is still paid, by the first one going who has an account', () => {
    const s = base();
    ok(s, { op: 'travel', who: ['Robin', 'Sam'], to: 'Brass Anchor', by: 'rideshare' });
    assert.ok(cents(s) < 10000, 'the fare was charged');
});

test('the tracker is told the prices where the player is, and how to record paying', () => {
    const s = base();
    ok(s, { op: 'travel', who: ['Sam', 'Robin'], to: 'Brass Anchor', by: 'rideshare', payFrom: 'Sam checking' });
    const p = JSON.stringify(buildExtractionPrompt(s, [{ name: 'Sam', mes: 'I order a beer', is_user: true }]));
    assert.match(p, /Prices at Brass Anchor: Pint \$8/);
    assert.match(p, /- Paying: when someone actually buys or orders something/);
});

test('a phone handed over and aimed, then stopped, leaves a clip even with no recorded start', () => {
    const s = base();
    ok(s, { op: 'camera.set', camera: "Sam's phone", holder: 'Robin', target: 'Sam', shot: 'close' });
    ok(s, { op: 'clock.advance', minutes: 6 });
    ok(s, { op: 'camera.set', camera: "Sam's phone", holder: 'Sam', target: 'Robin', on: false });
    const clips = Object.values(s.media ?? {}).filter(m => m.kind === 'video');
    assert.equal(clips.length, 1);
    assert.equal(clips[0].minutes, 6);
    assert.deepEqual([...clips[0].shows].sort(), ['robin-hale', 'sam-carter']);
    // A stop with nothing readied first leaves nothing.
    const t = base();
    ok(t, { op: 'camera.set', camera: "Sam's phone", holder: 'Sam', on: false });
    assert.equal(Object.values(t.media ?? {}).length, 0);
});

test('one video named three ways by the tracker stays one project, and its take lands there', () => {
    const s = base();
    ok(s, { op: 'project.add', title: 'Found-footage POV: coming home late', kind: 'video', participants: ['Sam', 'Robin'] });
    // A "take 1" project is the same project; recording under a guessed id still finds it.
    const r = applyOp(s, { op: 'project.add', title: 'Found-footage POV: coming home late — take 1', kind: 'video' }, { src: 'model' });
    assert.equal(r.ok, true);
    ok(s, { op: 'project.record', project: 'found-footage-pov-coming-home-late-take-1', on: true });
    ok(s, { op: 'clock.advance', minutes: 12 });
    ok(s, { op: 'project.record', project: 'found-footage-pov-coming-home-late-3', on: false });
    const ps = Object.values(s.projects);
    assert.equal(ps.length, 1);
    assert.equal(ps[0].stage, 'recorded');
    // A title's own number is a different video.
    ok(s, { op: 'project.add', title: 'Found-footage POV: coming home late 2', kind: 'video' });
    assert.equal(Object.values(s.projects).length, 2);
});

test('while a project is filming, a phone stopped without a start leaves no extra private clip', () => {
    const s = base();
    ok(s, { op: 'project.add', title: 'Shoot', kind: 'video' });
    ok(s, { op: 'camera.set', camera: "Sam's phone", holder: 'Sam', target: 'Robin' });
    ok(s, { op: 'project.record', project: 'shoot', on: true });
    ok(s, { op: 'camera.set', camera: "Sam's phone", holder: 'Sam', on: false });
    assert.equal(Object.values(s.media ?? {}).filter(m => !m.project).length, 0);
});
