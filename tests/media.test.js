import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { derive, messageKey } from '../src/state/history.js';
import { frame, waveText } from '../src/state/media.js';

function base(extra = []) {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'media', title: 'M', version: '1.0.0',
        start: { time: '2026-10-05T10:00', ops: [
            { op: 'place.add', name: 'Bedroom' },
            { op: 'place.add', name: 'Kitchen' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Bedroom' },
            { op: 'char.add', name: 'Robin Hale', location: 'Bedroom' },
            { op: 'scene.set', location: 'Bedroom' },
            { op: 'item.add', name: 'Silk robe', kind: 'robe', wornBy: 'Robin' },
            { op: 'item.add', name: 'T-shirt', kind: 'shirt', wornBy: 'Sam' },
            { op: 'item.add', name: 'Jeans', kind: 'jeans', wornBy: 'Sam' },
            { op: 'account.add', name: 'Business', cents: 0 },
            { op: 'outlet.add', id: 'starlight', name: 'STARLIGHT', registered: true, feePct: 20, holdHours: 48, settleHour: 9, minPayoutCents: 2500, payoutAccount: 'Business', priceCents: 1299, metrics: { views: 0, followers: 0, subscribers: 0 } },
            { op: 'audience.config', outlet: 'starlight', discovery: 400, reach: 0.5, halfLife: 24, followRate: 0.05, subRate: 0.02, buyRate: 0.01, churn: 0.2, variance: 0.3, subPriceCents: 999 },
            { op: 'project.add', id: 'test-clip', title: 'Test clip', kind: 'video' },
            ...extra,
        ] },
    });
}
const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); return r; };
const no = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, false, `${JSON.stringify(op)} should fail`); return r; };
const prompt = s => renderPrompt(s, { budget: 9000 }).text;

test('framing: wide shows everyone, close only the target; the holder is behind the camera; dark shows nothing', () => {
    const s = base();
    ok(s, { op: 'camera.set', camera: 'Robin\'s phone', place: 'Bedroom', shot: 'wide' });
    const cam = s.cameras['robin-s-phone'] ?? Object.values(s.cameras)[0];
    assert.deepEqual(frame(s, cam).people.map(p => p.id).sort(), ['robin-hale', 'sam-carter']);
    ok(s, { op: 'camera.set', camera: cam.id, holder: 'Sam', target: 'Robin', shot: 'close' });
    let f = frame(s, cam);
    assert.deepEqual(f.people.map(p => p.id), ['robin-hale']);
    assert.deepEqual(f.out, ['sam-carter']);
    ok(s, { op: 'pos.set', who: 'Robin', to: 'Sam', facing: 'away', distance: 'near' });
    assert.equal(frame(s, cam).people[0].face, false);
    ok(s, { op: 'light.set', place: 'Bedroom', light: 'dark' });
    assert.equal(frame(s, cam).people.length, 0);
    assert.match(prompt(s), /too dark to capture anything/);
});

test('medium shot includes whoever is close to the target; bare zones in shot are reported', () => {
    const s = base();
    ok(s, { op: 'camera.set', camera: 'Tripod phone', place: 'Bedroom', target: 'Robin', shot: 'medium' });
    const cam = Object.values(s.cameras)[0];
    assert.deepEqual(frame(s, cam).people.map(p => p.id), ['robin-hale']);
    ok(s, { op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'hug' });
    assert.deepEqual(frame(s, cam).people.map(p => p.id).sort(), ['robin-hale', 'sam-carter']);
    ok(s, { op: 'wear.set', item: 'Silk robe', open: true });
    const k = frame(s, cam).people.find(p => p.id === 'robin-hale');
    assert.ok(k.bare.includes('chest'), JSON.stringify(k));
    assert.match(prompt(s), /- Tripod phone \(set up, medium shot on Robin; not recording\)\. In frame: .*Robin \(face visible; bare in shot: [^)]*chest/);
});

test('recording logs what each take captured, and privacy conflicts are flagged', () => {
    const s = base([{ op: 'privacy.set', who: 'Sam', face: 'undecided' }]);
    no(s, { op: 'privacy.set', who: 'Sam', face: 'no' });   // the tracker needs a reason
    ok(s, { op: 'camera.set', camera: 'Tripod phone', place: 'Bedroom', shot: 'wide', project: 'test-clip', on: true });
    assert.equal(s.projects['test-clip'].recording, true);
    let t = prompt(s);
    assert.match(t, /Only what is in frame while recording ends up in the footage/);
    assert.match(t, /RECORDING "Test clip" for 0 min/);
    assert.match(t, /! Sam has not decided whether their face may be shown; do not decide it for them\./);
    // Derive replays the pass: what was in frame is logged on the take.
    const chat = [{ name: 'Robin', mes: 'Rolling.', is_user: false }, { name: 'Sam', mes: 'Cut.', is_user: true }];
    const turns = { [messageKey(chat[1])]: { ops: [{ op: 'clock.advance', minutes: 6, src: 'model' }, { op: 'camera.set', camera: 'Tripod phone', on: false, src: 'model' }] } };
    const d = derive(s, chat, turns).state;
    const take = d.projects['test-clip'].assets.find(a => a.kind === 'take');
    assert.match(take.detail, /^6 min; on camera: (Sam \(face visible\), Robin \(face visible\)|Robin \(face visible\), Sam \(face visible\))$/);
    assert.equal(d.projects['test-clip'].recording, false);
});

test('audience: a release brings views, followers, subscribers and sales over time, deterministically, through the platform\'s money rules', () => {
    const run = () => {
        const s = base();
        ok(s, { op: 'project.quality', project: 'test-clip', quality: 7 });
        no(s, { op: 'project.quality', project: 'test-clip', quality: 10 });
        ok(s, { op: 'project.release', project: 'test-clip', outlet: 'starlight' }, 'user');
        no(s, { op: 'outlet.metric', outlet: 'starlight', key: 'views', value: 5000 });
        no(s, { op: 'sale.record', project: 'test-clip', count: 3 });
        ok(s, { op: 'clock.advance', minutes: 24 * 60 }, 'user');
        const day1 = { ...s.outlets.starlight.metrics };
        ok(s, { op: 'clock.advance', minutes: 6 * 24 * 60 }, 'user');
        return { s, day1 };
    };
    const { s, day1 } = run();
    const v = s.outlets.starlight;
    const w = s.projects['test-clip'].wave;
    assert.ok(w.total > 250 && w.total < 900, `total ${w.total}`);
    assert.ok(day1.views >= Math.floor(w.total * 0.5) - 1 && day1.views <= Math.ceil(w.total * 0.5), `half-life: ${day1.views} of ${w.total}`);
    assert.ok(v.metrics.views > day1.views && v.metrics.followers > 0 && v.metrics.subscribers > 0);
    assert.ok(s.projects['test-clip'].sales > 0);
    assert.ok(v.grossCents > 0);
    assert.ok(s.accounts.business.cents > 0, 'payouts reached the account at 9 AM after the 48h hold');
    assert.match(prompt(s), /- "Test clip" on STARLIGHT \(released Monday, October 5, 2026, 10:00 AM\): \d+ views, \d+ sales \(settled|slowing down\)/);
    assert.deepEqual(run().s.outlets.starlight.metrics, v.metrics); // replays identically
    // A month later, subscribers renew with some churn.
    const subs = v.metrics.subscribers, gross = v.grossCents;
    ok(s, { op: 'clock.advance', minutes: 30 * 24 * 60 }, 'user');
    assert.ok(v.metrics.subscribers < subs && v.metrics.subscribers > 0);
    assert.ok(v.grossCents > gross);
});

test('tattoos: located from body facts, flagged only when bare in shot and not yet allowed', () => {
    const s = base([
        { op: 'fact.add', text: 'Sam Carter — Tattoos and locations: Full left sleeve, Ebon Hawk over Caribou, geometric wrist.', about: 'Sam' },
        { op: 'fact.add', text: 'Robin Hale — Tattoos and locations: Flower behind right shoulder. Matched inner thighs.', about: 'Robin' },
        { op: 'privacy.set', who: 'Robin', face: 'yes', tattoos: 'undecided' },
        { op: 'privacy.set', who: 'Sam', face: 'yes', tattoos: 'no' },
    ]);
    ok(s, { op: 'camera.set', camera: 'Tripod', place: 'Bedroom', shot: 'wide', project: 'test-clip', on: true });
    let t = prompt(s);
    assert.match(t, /! Sam's tattoos \(arms\) are in shot, but Sam does not want them shown\./);
    assert.doesNotMatch(t, /Robin's tattoos/);            // robe covers shoulder and thighs
    assert.doesNotMatch(t, /chest\)/);                     // "Caribou" is not a rib
    ok(s, { op: 'wear.set', item: 'Silk robe', covers: ['chest', 'waist', 'hips'] }); // a short wrap: back and legs show
    assert.match(prompt(s), /! Robin's tattoos \((back, legs|legs, back)\) are in shot and identify them; Robin has not decided/);
});

test('a new release says how far along its wave it is, so hours-old numbers are not read as a verdict', () => {
    const s = base();
    ok(s, { op: 'project.release', project: 'test-clip', outlet: 'starlight' }, 'user');
    ok(s, { op: 'clock.advance', minutes: 4 * 60 }, 'user');
    const p = s.projects['test-clip'];
    assert.match(waveText(s, p), /still picking up; 4 hours in, about 11% of the views it will get so far: a new release finds most of its viewers and buyers over its first 3 days, so early numbers say little\)/);
    ok(s, { op: 'clock.advance', minutes: 3 * 24 * 60 }, 'user');
    assert.doesNotMatch(waveText(s, p), /early numbers/, 'most of it is in');
});

test('a promoted new release gives its age and the same caution, without a share', () => {
    const s = base();
    ok(s, { op: 'project.release', project: 'test-clip', outlet: 'starlight' }, 'user');
    s.outlets.starlight.promos = [{ project: 'test-clip', at: s.clock.now, done: false }];
    ok(s, { op: 'clock.advance', minutes: 26 * 60 }, 'user');
    assert.match(waveText(s, s.projects['test-clip']), /promotion running; 26 hours in: a new release finds most of its viewers and buyers over its first 3 days, so early numbers say little\)/);
});
