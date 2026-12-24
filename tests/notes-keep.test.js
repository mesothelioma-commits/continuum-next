// v0.99.15: the core of the story notes survives any size limit; notes speak only for people here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { activeNotes } from '../src/rules.js';
import { galleryLines } from '../src/state/gallery.js';

function world() {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'keep', title: 'Keep', version: '1.0.0',
        start: { time: '2026-10-05T09:00', ops: [
            { op: 'place.add', name: 'Harbor View' },
            { op: 'place.add', name: 'Harbor Gym' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
            { op: 'char.add', name: 'Robin Hale', location: 'Harbor View' },
            { op: 'char.add', name: 'Jo Park', location: 'Harbor Gym' },
            { op: 'char.add', name: 'Lee Fan' },
        ] },
    });
}
const ok = (s, op) => { const r = applyOp(s, op, { src: 'user' }); assert.ok(r.ok, `${op.op}: ${r.reason}`); };
const here = s => { s.scene.location = 'harbor-view'; return s; };

test('a tight budget trims and drops the rest, but keeps who is here, limits and the story so far', () => {
    const s = here(world());
    for (let i = 0; i < 60; i++) ok(s, { op: 'fact.add', text: `Filler fact ${i} about the gardening club and its long rota`, knownBy: 'all' });
    for (let i = 0; i < 20; i++) ok(s, { op: 'memory.add', text: `Ordinary evening number ${i} in front of the television` });
    ok(s, { op: 'limit.set', who: 'Robin Hale', text: 'No filming her face', firm: true });
    const chapters = ['Robin tied Sam to the chair with a scarf and rode him.', 'They posted the video together.'];
    const r = renderPrompt(s, { budget: 1500, chapters });
    assert.match(r.text, /Present:\n- Sam Carter[^\n]*\n- Robin Hale/);
    assert.match(r.text, /No filming her face \(firm\)/);
    assert.match(r.text, /Robin tied Sam to the chair/);
    assert.match(r.text, /They posted the video together/);
    assert.ok(!r.dropped.includes('Present') && !r.dropped.includes('Earlier in the story (messages no longer in view)'));
    assert.ok(r.trimmed['Established facts'] > 0, 'facts are still trimmed');
    assert.equal((r.text.match(/Ordinary evening/g) ?? []).length, 6, 'memories keep six');
});

test('a wildcard rule note speaks only for people in the scene', () => {
    const s = here(world());
    s.ruleDefs = [{ id: 'tired', title: 'Tired', when: { meter: 'energy', owner: '*', atMost: 10 }, note: '{{ownerName}} is exhausted.' }];
    ok(s, { op: 'meter.define', id: 'energy', name: 'Energy', min: 0, max: 100 });
    const notes = activeNotes(s).join('\n');
    assert.match(notes, /Robin Hale is exhausted/);
    assert.match(notes, /Sam Carter is exhausted/);
    assert.doesNotMatch(notes, /Jo Park/, 'in another place');
    assert.doesNotMatch(notes, /Lee Fan/, 'nowhere in the story');
});

test('an open thread from an earlier day says when it was opened', () => {
    const s = world();
    ok(s, { op: 'thread.add', title: 'Buy a mirror today (Monday)' });
    ok(s, { op: 'clock.advance', minutes: 3 * 24 * 60 });
    ok(s, { op: 'thread.add', title: 'Call the landlord' });
    const t = renderPrompt(s, { budget: 100000 }).text;
    assert.match(t, /- Buy a mirror today \(Monday\) \(opened Monday, October 5, 3 days ago\)/);
    assert.match(t, /- Call the landlord\n|- Call the landlord$/m);
});

test('a filmed video carries its shoot plan, marked as the player\'s words when it says "me"', () => {
    const s = world();
    s.media = { v1: { id: 'v1', kind: 'video', title: 'Scarf night — Take 1', at: s.clock.now, by: ['sam-carter'], shows: ['sam-carter', 'robin-hale'], purpose: 'channel', project: 'p1', minutes: 20, copies: [] } };
    s.shoots = { sh: { id: 'sh', title: 'Scarf night', project: 'p1', idea: 'Robin ties me up and rides me.' } };
    assert.match(galleryLines(s).join('\n'), /What happens in it \(the plan, in Sam's words\): "Robin ties me up and rides me\."/);
});
