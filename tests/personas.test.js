// v0.99.65: the Personalities pack: a deeper personality, built, kept in full, and fed to the prompt by situation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp, MODEL_OPS } from '../src/state/ops.js';
import { parsePersona, personaCandidates, personaGaps, personaLine, personaPrompt } from '../src/state/persona.js';
import { renderPrompt } from '../src/render.js';
import { phoneModel } from '../app/engine.mjs';
import { PHONE } from '../app/play.mjs';

const pack = JSON.parse(readFileSync(new URL('../packs/personalities.pack.json', import.meta.url), 'utf8'));
const world = () => {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'pp', title: 'PP', version: '1.0.0', start: { time: '2026-11-07T13:10', ops: [
        { op: 'place.add', name: 'Harbor View', kind: 'apartment' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
        { op: 'char.add', name: 'Robin Hale', location: 'Harbor View', description: 'Warm, nervous, funny.' },
        { op: 'scene.set', location: 'Harbor View' },
    ] } });
    for (const op of pack.ops.filter(o => !o.if)) assert.ok(applyOp(s, op, { src: 'campaign' }).ok);
    return s;
};
const ROBIN = {
    core: { traits: 'very conscientious; anxious but warm', values: 'being chosen and kept', attachment: 'anxious, healing toward secure', belief: 'I\u2019m welcome as long as I\u2019m useful.' },
    contradictions: ['Bold in bed, timid about small things.', 'Organizes everyone, cannot organize her own feelings.'],
    situations: { stressed: 'Makes lists and cleans.', hurt: 'Apologizes first, then withdraws to her room.', jealous: 'Gets extra helpful and formal.', secure: 'Playful and filthy-funny.', drunk: 'Sentimental, toasts everyone.' },
    history: ['Eldest daughter who kept the house running.'],
    growth: { toward: 'Welcome, full stop.', milestone: 'Asks for something just for herself.', risk: 'Feeling like staff.' },
    new: ['core.belief', 'contradictions.0', 'situations.jealous', 'nope.x'],
};

test('v0.99.65: the people there when the pack goes on are the campaign\u2019s; made-up regulars become candidates after three story days', () => {
    const s = world();
    assert.deepEqual(s.personaConf.canon, ['robin-hale']);
    assert.deepEqual(personaCandidates(s), []);
    applyOp(s, { op: 'char.add', name: 'Alex Moore', location: 'Harbor View' }, { src: 'model' });
    for (const day of ['2026-11-08', '2026-11-09', '2026-11-10']) {
        applyOp(s, { op: 'clock.set', to: `${day}T12:00` }, { src: 'user' });
        // The derive step runs the pass; here, by hand.
        applyOp(s, { op: 'char.move', char: 'Alex Moore', to: 'Harbor View' }, { src: 'user' });
        (await_pass(s));
    }
    assert.deepEqual(personaCandidates(s), ['alex-moore']);
});
import { knowledgePass } from '../src/state/knowledge.js';
const await_pass = s => knowledgePass(s);

test('v0.99.65: a personality is cleaned, checked and saved by hand or the builder only', () => {
    const s = world();
    assert.equal(applyOp(s, { op: 'persona.set', who: 'Robin Hale', ...ROBIN }, { src: 'model' }).ok, false);
    assert.ok(applyOp(s, { op: 'persona.set', who: 'Robin Hale', ...ROBIN }, { src: 'user' }).ok);
    assert.deepEqual(s.personas['robin-hale'].new, ['core.belief', 'contradictions.0', 'situations.jealous'], 'unknown paths dropped');
    assert.deepEqual(personaGaps({ core: {}, contradictions: ['a'], situations: {} }).length, 3);
    assert.equal(parsePersona('no json'), null);
    assert.equal(parsePersona(JSON.stringify({ core: { belief: 'x' } })), null, 'too thin to keep');
    assert.ok(parsePersona(`Here: ${JSON.stringify(ROBIN)}`));
    const { systemPrompt, prompt } = personaPrompt(s, 'robin-hale', { seed: 'guarded ex-dancer', known: ['Description: Warm, nervous, funny.'] });
    assert.match(systemPrompt, /only fill what the story leaves open/, 'the campaign\u2019s own character');
    assert.match(prompt, /guarded ex-dancer/);
});

test('v0.99.65: the prompt gets the lines the scene calls for, not the whole personality', () => {
    const s = world();
    applyOp(s, { op: 'persona.set', who: 'Robin Hale', ...ROBIN }, { src: 'user' });
    const calm = personaLine(s, 'robin-hale', 'They watch a film on the couch.');
    assert.match(calm, /believes "I’m welcome as long as I’m useful\."/);
    assert.match(calm, /feeling secure: Playful/);
    assert.doesNotMatch(calm, /Makes lists/);
    const fight = personaLine(s, 'robin-hale', 'Sam forgot her birthday and she is upset, crying a little; they open the wine.');
    assert.match(fight, /hurt: Apologizes first/);
    assert.match(fight, /drunk or high: Sentimental/);
    assert.doesNotMatch(fight, /feeling secure/);
    assert.ok(fight.split(' ').length < 90, 'short');
    const text = renderPrompt(s, { budget: 8000, recentText: 'They watch a film.' }).text;
    assert.match(text, /personality \(Robin, as it applies now\)/);
});

test('v0.99.65: the story suggests a change; the player accepts or dismisses it; the phone shows and saves personalities', () => {
    const s = world();
    assert.ok(MODEL_OPS.has('persona.suggest'));
    assert.equal(applyOp(s, { op: 'persona.suggest', who: 'Robin Hale', change: 'Trusts Sam with her fears now.' }, { src: 'model' }).ok, false, 'no personality yet');
    const save = PHONE.personaSave(s, { who: 'robin-hale', persona: ROBIN });
    for (const op of save.ops) assert.ok(applyOp(s, op, { src: 'user' }).ok);
    assert.ok(applyOp(s, { op: 'persona.suggest', who: 'Robin Hale', change: 'Trusts Sam with her fears now.', why: 'She told him about the divorce.' }, { src: 'model' }).ok);
    applyOp(s, { op: 'persona.suggest', who: 'Robin Hale', change: 'trusts sam with her fears now.' }, { src: 'model' });
    const people = phoneModel(s).apps.find(a => a.id === 'people');
    assert.equal(people.personas.suggestions.length, 1, 'no duplicate');
    assert.equal(people.badge, 1);
    const robin = people.people.find(p => p.id === 'robin-hale');
    assert.ok(robin.persona.has && robin.persona.canon);
    const sug = people.personas.suggestions[0];
    assert.equal(applyOp(s, { op: 'persona.answer', suggestion: sug.id, answer: 'accept' }, { src: 'model' }).ok, false);
    for (const op of PHONE.personaAnswer(s, { suggestion: sug.id, answer: 'accept' }).ops) assert.ok(applyOp(s, op, { src: 'user' }).ok);
    assert.equal(s.personas['robin-hale'].changes[0].text, 'Trusts Sam with her fears now.');
    assert.match(personaLine(s, 'robin-hale', ''), /lately: Trusts Sam/);
    for (const op of PHONE.personaSave(s, { who: 'robin-hale', clear: true }).ops) applyOp(s, op, { src: 'user' });
    assert.equal(s.personas['robin-hale'], undefined);
});
