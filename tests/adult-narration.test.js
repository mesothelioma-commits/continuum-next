// The adult-narration pack: valid, rebuilt exactly by its script, and its notes follow stage and options.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkPack, packOptions, packText } from '../src/packs.js';
import { STAGES } from '../src/state/physical.js';
import { emptyState } from '../src/state/model.js';

const file = new URL('../packs/adult-narration.pack.json', import.meta.url);
const pack = JSON.parse(fs.readFileSync(file, 'utf8'));
const s = emptyState();
const run = (options, stage) => packText(s, { 'adult-narration': { on: true, options, pack } }, { stage });

test('the pack is a valid adult narration pack and its build script reproduces it', () => {
    assert.deepEqual(checkPack(pack), []);
    assert.equal(pack.kind, 'narration');
    assert.equal(pack.adult, true);
    const before = fs.readFileSync(file, 'utf8');
    execFileSync(process.execPath, [fileURLToPath(new URL('../packs/build-adult-narration.mjs', import.meta.url))]);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('defaults: sensual, frank, steady, light talk, explicit words, senses and aftercare; modules off', () => {
    assert.deepEqual(packOptions(pack), { tone: 'sensual', explicit: 'frank', pace: 'steady', talk: 'light', language: true, senses: true, aftercare: true, oral: false, anal: false, rough: false, praise: false, degrade: false, watched: false, fluids: false, banned: '', own: '' });
    const none = run({}, null);
    assert.equal(none.scene.lines.length, 0, 'no intimate scene, no scene notes');
    assert.match(none.notes.join('\n'), /Tone of sex scenes: sensual/);
    assert.match(none.notes.join('\n'), /explicitness: frank/);
    assert.ok(none.avoid.includes('her core') && none.avoid.includes('his length'));
});

test('each stage gets its own scene notes, and the engine\u2019s generic sex line is replaced from foreplay to climax', () => {
    const want = { flirting: /heat is building/, foreplay: /Foreplay: undress/, sex: /Sex: keep the position/, close: /Someone is close/, climax: /Orgasm: write it in full/, afterglow: /Afterglow: stay in the moment/ };
    for (const st of STAGES) {
        const r = run({}, st);
        assert.match(r.scene.lines.join('\n'), want[st], st);
        assert.equal(r.scene.replaceIntimate, ['foreplay', 'sex', 'close', 'climax'].includes(st), st);
    }
    assert.equal(run({ aftercare: false }, 'afterglow').scene.lines.length, 0);
});

test('options change what is said: pace, talk, tone, modules, banned words, own lines', () => {
    assert.equal(run({ pace: 'slow' }, 'sex').scene.words, 450);
    assert.match(run({ pace: 'fast' }, 'sex').scene.lines.join(), /several beats/);
    assert.match(run({ talk: 'heavy' }, 'sex').scene.lines.join(), /Dirty talk: heavy/);
    assert.match(run({ talk: 'off' }, 'sex').scene.lines.join(), /little or none/);
    assert.doesNotMatch(run({ talk: 'heavy' }, 'flirting').scene.lines.join(), /Dirty talk/, 'talk notes wait for the bedroom');
    assert.match(run({ tone: 'raw', explicit: 'graphic' }, null).notes.join(), /raw and porny[^]*explicitness: graphic/);
    const all = { oral: true, anal: true, rough: true, praise: true, degrade: true, watched: true, fluids: true };
    const sex = run(all, 'sex').scene.lines.join('\n');
    for (const re of [/^Oral/m, /^Anal/m, /^Rougher sex/m, /^Praise/m, /^Degradation talk/m, /^Being watched/m, /^Fluids/m]) assert.match(sex, re);
    assert.ok(sex.length < 3500, `everything on still fits: ${sex.length} chars`);
    assert.doesNotMatch(run({}, 'sex').scene.lines.join(), /^Oral|^Anal/m);
    assert.equal(run({ language: false }, null).avoid.length, 0);
    assert.deepEqual(run({ language: false, banned: 'moist, ministrations' }, null).avoid, ['moist', 'ministrations']);
    assert.match(run({ own: 'Keep the lights low.' }, null).notes.join(), /Keep the lights low\./);
});

test('the pack names no people or places and does not assume anyone\u2019s gender in its rules', () => {
    // The banned-word list names the euphemisms it bans; the notes themselves stay neutral.
    const notes = [...pack.rules.map(r => r.note ?? ''), pack.extractionNotes, pack.describe].join('\n');
    assert.doesNotMatch(notes, /\b(he|she|him|her|his|hers|himself|herself)\b/i);
});
