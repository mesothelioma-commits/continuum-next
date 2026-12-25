import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { applyOp, OPS } from '../src/state/ops.js';
import { buildBase } from '../src/campaign.js';
import { renderPrompt } from '../src/render.js';
import { shootPass, shootScore, conceptsFor } from '../src/state/shoot.js';
import { applyConcept, conceptChoices, shootDraft, shootPlanOps } from '../src/dashboard.js';

const pack = JSON.parse(fs.readFileSync(new URL('../packs/adult-studio.pack.json', import.meta.url), 'utf8'));
const base = () => buildBase({ format: 'continuum-next/campaign@1', id: 'tt', title: 'T', version: '1.0.0', packs: [pack],
    start: { time: '2026-10-05T09:00:00', ops: [
        { op: 'place.add', name: 'Flat' }, { op: 'place.add', name: 'Bedroom', parent: 'Flat', kind: 'room' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Bedroom' }, { op: 'char.add', name: 'Robin Hale', location: 'Bedroom' },
        { op: 'item.add', name: "Sam's phone", holder: 'Sam' }, { op: 'scene.set', location: 'Bedroom' }] } });
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); shootPass(s, OPS); return r; };

test('the pack: a long list of concepts and its own scoring weights', () => {
    const s = base();
    // v0.99.68 (pack 2.0.0): over a hundred kinds, the first twelve kept.
    assert.ok(Object.keys(s.shootConcepts).length > 100);
    assert.deepEqual(s.shootScoring.weights, { light: 15, angles: 15, beats: 10, moments: 25, retakes: 5, editing: 15, thumb: 10, length: 5 });
    assert.ok(conceptsFor(s, 1).some(c => c.id === 'solo') && conceptsFor(s, 1).every(c => c.cast === 1));
    assert.equal(conceptsFor(s, 3)[0].cast, 3);
    // Concepts are definitions: the tracker cannot add one.
    assert.equal(applyOp(s, { op: 'shoot.concept', id: 'x', name: 'X' }, { src: 'model' }).ok, false);
});

test('a plan from a concept: beats with the cast\'s names, length, the idea, and how it plays on set', () => {
    const s = base();
    ok(s, { op: 'shoot.plan', title: 'Sunday morning', concept: 'pov-wake-up', cast: ['Sam', 'Robin'] }, 'model');
    const sh = Object.values(s.shoots)[0];
    assert.equal(sh.beats[1].text, 'Sam wakes Robin with kisses and wandering hands; sleepy reactions');
    assert.deepEqual([sh.length, sh.concept, sh.beats[1].angle], [16, 'pov-wake-up', 'pov']);
    assert.match(sh.idea, /^Filmed from the waker's eyes/);
    ok(s, { op: 'shoot.start' });
    assert.match(renderPrompt(s, { budget: 9000 }).text, /- How it plays: Their real morning: soft voices/);
    // The pack's weights: natural moments count 25, beats 10.
    ok(s, { op: 'camera.set', camera: "Sam's phone", holder: 'Sam', target: 'Robin', shot: 'pov', on: true, project: sh.project });
    ok(s, { op: 'clock.advance', minutes: 10 });
    ok(s, { op: 'camera.set', camera: "Sam's phone", on: false });
    ok(s, { op: 'shoot.wrap' });
    const sc = shootScore(s, sh);
    assert.deepEqual(sc.parts.map(p => [p.key, p.max]), [['light', 15], ['angles', 15], ['beats', 10], ['moments', 25], ['retakes', 5], ['editing', 15], ['thumb', 10], ['length', 5]]);
    assert.equal(sc.parts.find(p => p.key === 'beats').points, 2.5);
});

test('talk of making a video brings up the kinds they could pitch, only then', () => {
    const s = base();
    assert.doesNotMatch(renderPrompt(s, { budget: 9000, recentText: 'What do you want for breakfast?' }).text, /Kinds of video/);
    assert.match(renderPrompt(s, { budget: 9000, recentText: 'Any idea what video we should film next?' }).text, /Kinds of video they could pitch \(each picks what suits who they are; mix or invent freely\): \S/);
});

test('the planner: pick a concept, fill the draft, save it', () => {
    const s = base();
    let d = shootDraft(s);
    assert.equal(conceptChoices(s, d)[0].cast, 2);
    d = applyConcept(s, d, 'try-on');
    assert.equal(d.title, 'Lingerie try-on');
    assert.match(d.idea, /^A tease: Robin models outfits for Sam's camera/);
    assert.equal(d.beats.length, 4);
    for (const op of shootPlanOps(s, d).ops) ok(s, op);
    assert.equal(Object.values(s.shoots)[0].concept, 'try-on');
});
