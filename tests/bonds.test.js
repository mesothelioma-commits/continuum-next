import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';

const TRACK = ['best friends', 'attraction recognized', 'considering dating', 'exclusivity discussed', 'relationship established', 'ended'];
function base() {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'bonds', title: 'B', version: '1.0.0',
        start: { time: '2026-10-05T10:00', ops: [
            { op: 'place.add', name: 'Living room' },
            { op: 'place.add', name: 'Kitchen' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Living room' },
            { op: 'char.add', name: 'Robin Hale', location: 'Living room' },
            { op: 'scene.set', location: 'Living room' },
            { op: 'milestone.config', track: TRACK, watch: ['first kiss as adults', 'first date'] },
            { op: 'rel.status', between: ['Robin', 'Sam'], status: 'best friends', since: '2001-09-01T08:00' },
            { op: 'milestone.add', between: ['Robin', 'Sam'], what: 'kissed', before: true, when: 'high school' },
            { op: 'drive.set', who: 'Robin', drive: 'closeness', level: 45, grow: 2, act: 'a hug or sitting close' },
            { op: 'drive.set', who: 'Robin', drive: 'security', name: 'financial security', level: 80, floor: 40, act: 'push the plan forward' },
            { op: 'drive.set', who: 'Sam', drive: 'creativity', level: 90 },
        ] },
    });
}
const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); return r; };
const no = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, false, `${JSON.stringify(op)} should fail`); return r; };
const prompt = s => renderPrompt(s, { budget: 8000 }).text;

test('status moves one step at a time and needs a reason; ending is always allowed', () => {
    const s = base();
    assert.match(prompt(s), /- Robin & Sam: status: best friends · already happened: kissed \(high school\)/);
    no(s, { op: 'rel.status', between: ['Robin', 'Sam'], status: 'relationship established', because: 'they kissed' });
    no(s, { op: 'rel.status', between: ['Robin', 'Sam'], status: 'attraction recognized' });           // no reason
    no(s, { op: 'rel.status', between: ['Robin', 'Sam'], status: 'soulmates', because: 'x' });          // not on the track
    ok(s, { op: 'rel.status', between: ['Robin', 'Sam'], status: 'attraction recognized', because: 'Robin said she finds him hot' });
    ok(s, { op: 'rel.status', between: ['Robin', 'Sam'], status: 'ended', because: 'they called it off' });
    ok(s, { op: 'rel.status', between: ['Robin', 'Sam'], status: 'relationship established' }, 'user'); // by hand, anything
    assert.equal(s.bonds['robin-hale+sam-carter'].status, 'relationship established');
});

test('firsts are recorded once, never in the future, and history only by the campaign', () => {
    const s = base();
    ok(s, { op: 'milestone.add', between: ['Sam', 'Robin'], what: 'first kiss as adults' });
    no(s, { op: 'milestone.add', between: ['Robin', 'Sam'], what: 'First kiss as adults' });
    no(s, { op: 'milestone.add', between: ['Robin', 'Sam'], what: 'first date', at: '2026-10-06T19:00' });
    no(s, { op: 'milestone.add', between: ['Robin', 'Sam'], what: 'prom', before: true });
    assert.match(prompt(s), /already happened: kissed \(high school\); first kiss as adults \(today 10:00 AM\)/);
    no(s, { op: 'milestone.remove', between: ['Robin', 'Sam'], what: 'kissed' });
    ok(s, { op: 'milestone.remove', between: ['Robin', 'Sam'], what: 'kissed' }, 'user');
});

test('drives grow with time, are fed by what happens, and only the AI character\'s strong ones are prompted', () => {
    const s = base();
    let t = prompt(s);
    assert.match(t, /What pulls at them:\nReasons to take initiative when the moment allows/);
    assert.match(t, /- Robin: financial security \(strong\) — e\.g\. push the plan forward/);
    assert.doesNotMatch(t, /closeness/);    // 45: below noticeable
    assert.doesNotMatch(t, /creativity/);   // Sam is the player
    ok(s, { op: 'clock.advance', minutes: 180 }, 'user');
    assert.equal(s.drives['robin-hale'].closeness.level, 51);
    assert.match(prompt(s), /financial security \(strong\) — e\.g\. push the plan forward; closeness \(noticeable\) — e\.g\. a hug or sitting close/);
    ok(s, { op: 'drive.shift', who: 'Robin', drive: 'closeness', delta: -40, why: 'long cuddle on the couch' });
    assert.equal(s.drives['robin-hale'].closeness.level, 11);
    ok(s, { op: 'drive.shift', who: 'Robin', drive: 'security', delta: -50, why: 'rent covered' });
    assert.equal(s.drives['robin-hale'].security.level, 40); // floor
    no(s, { op: 'drive.shift', who: 'Robin', drive: 'closeness', delta: 90 });
    no(s, { op: 'drive.set', who: 'Robin', drive: 'romance', level: 90 });
    no(s, { op: 'drive.shift', who: 'Robin', drive: 'romance', delta: 10 });
    // out of the room: not prompted
    ok(s, { op: 'char.move', char: 'Robin', to: 'Kitchen' });
    assert.doesNotMatch(prompt(s), /What pulls at them|Where they stand/);
});

test('a status has other names, and rules can test it', async () => {
    const { buildBase } = await import('../src/campaign.js');
    const { activeNotes } = await import('../src/rules.js');
    const s = buildBase({ format: 'continuum-next/campaign@1', id: 'alias-test', title: 'A', version: '1.0.0',
        rules: [{ id: 'fwb', title: 'FWB', when: { bond: { between: ['Robin', 'Sam'], status: 'friends with benefits' } }, note: 'They are friends with benefits.' }],
        start: { time: '2026-10-05T09:00', ops: [
            { op: 'char.add', name: 'Robin Hale' }, { op: 'char.add', name: 'Sam Carter' },
            { op: 'milestone.config', track: ['best friends', 'friends with benefits', 'dating'], aliases: { 'fuck buddies': 'friends with benefits', fwb: 'friends with benefits' } },
            { op: 'rel.status', between: ['Robin', 'Sam'], status: 'best friends', since: null }] } });
    assert.deepEqual(activeNotes(s), []);
    const r = applyOp(s, { op: 'rel.status', between: ['Robin', 'Sam'], status: 'friends with benefits (fuck buddies)', because: 'they agreed to sleep together as friends' }, { src: 'model' });
    assert.ok(r.ok, r.reason);
    assert.equal(Object.values(s.bonds)[0].status, 'friends with benefits');
    const { runRules } = await import('../src/rules.js'); runRules(s);
    assert.deepEqual(activeNotes(s), ['They are friends with benefits.']);
    assert.ok(!applyOp(s, { op: 'rel.status', between: ['Robin', 'Sam'], status: 'FWB', because: 'x' }, { src: 'model' }).ok, 'same status again is refused');
    assert.match(applyOp(s, { op: 'rel.status', between: ['Robin', 'Sam'], status: 'soulmates', because: 'x' }, { src: 'model' }).reason, /Status must be one of/);
});

test('kept statuses stay under later ones; rules and the prompt see both; rel.keep drops one', async () => {
    const { buildBase } = await import('../src/campaign.js');
    const { activeNotes, runRules } = await import('../src/rules.js');
    const { statusText } = await import('../src/state/bonds.js');
    const s = buildBase({ format: 'continuum-next/campaign@1', id: 'keep-test', title: 'A', version: '1.0.0',
        rules: [{ id: 'bf', title: 'BF', when: { bond: { between: ['Robin', 'Sam'], status: 'best friends' } }, note: 'They are best friends.' }],
        start: { time: '2026-10-05T09:00', ops: [
            { op: 'place.add', name: 'Kitchen', kind: 'room' },
            { op: 'char.add', name: 'Robin Hale', location: 'Kitchen' }, { op: 'char.add', name: 'Sam Carter', location: 'Kitchen' }, { op: 'scene.set', location: 'Kitchen' },
            { op: 'milestone.config', track: ['best friends', 'friends with benefits', 'dating', 'ended'], keep: ['best friends'] },
            { op: 'rel.status', between: ['Robin', 'Sam'], status: 'best friends', since: null }] } });
    assert.ok(applyOp(s, { op: 'rel.status', between: ['Robin', 'Sam'], status: 'friends with benefits', because: 'they agreed' }, { src: 'model' }).ok);
    const p = Object.values(s.bonds)[0];
    assert.equal(statusText(s, p), 'best friends + friends with benefits');
    runRules(s);
    assert.deepEqual(activeNotes(s), ['They are best friends.'], 'the kept status still counts for rules');
    assert.match(renderPrompt(s).text, /status: best friends \+ friends with benefits/);
    assert.ok(applyOp(s, { op: 'rel.status', between: ['Robin', 'Sam'], status: 'ended', because: 'they stopped' }, { src: 'model' }).ok);
    assert.equal(statusText(s, p), 'ended (still best friends)');
    assert.equal(applyOp(s, { op: 'rel.keep', between: ['Robin', 'Sam'], status: 'best friends', keep: false }, { src: 'model' }).ok, false, 'model needs a because');
    assert.ok(applyOp(s, { op: 'rel.keep', between: ['Robin', 'Sam'], status: 'best friends', keep: false, because: 'a falling-out' }, { src: 'model' }).ok);
    assert.equal(statusText(s, p), 'ended');
    assert.equal(applyOp(s, { op: 'rel.keep', between: ['Robin', 'Sam'], status: 'dating', keep: false }).ok, false, 'only kept statuses');
});

test('"friends" is not an ending: the tracker cannot skip steps to a friends status', async () => {
    const { buildBase } = await import('../src/campaign.js');
    const s = buildBase({ format: 'continuum-next/campaign@1', id: 'end-test', title: 'A', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'char.add', name: 'Robin Hale' }, { op: 'char.add', name: 'Sam Carter' },
        { op: 'milestone.config', track: ['strangers', 'acquaintances', 'close friends', 'ended'] },
        { op: 'rel.status', between: ['Robin', 'Sam'], status: 'strangers', since: null }] } });
    assert.match(applyOp(s, { op: 'rel.status', between: ['Robin', 'Sam'], status: 'close friends', because: 'x' }, { src: 'model' }).reason, /Too big a step/);
    assert.ok(applyOp(s, { op: 'rel.status', between: ['Robin', 'Sam'], status: 'ended', because: 'x' }, { src: 'model' }).ok);
});
