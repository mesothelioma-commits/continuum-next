// The Lore: Sex, toys and adult work pack: valid, rebuilt from its script, and quiet on everyday talk.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { checkPack, loreFor } from '../src/packs.js';

const file = new URL('../packs/lore-adult.pack.json', import.meta.url);
const pack = JSON.parse(fs.readFileSync(file, 'utf8'));
const chat = { 'lore-adult': { on: true, pack } };
const hits = text => loreFor(chat, text, text).entries.map(e => e.id);

test('the pack is valid, adult, and matches its build script', () => {
    assert.deepEqual(checkPack(pack), []);
    assert.equal(pack.adult, true);
    const before = fs.readFileSync(file, 'utf8');
    execFileSync(process.execPath, [fileURLToPath(new URL('../packs/build-lore-adult.mjs', import.meta.url))]);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('lube, toys and creator terms bring their entries', () => {
    assert.ok(hits('Will silicone lube ruin her silicone dildo?').includes('silicone-lube'));
    assert.ok(hits('She takes the wand out of the nightstand').includes('wand'));
    assert.ok(hits('Robin wants to try a butt plug tonight').includes('anal-toys'));
    assert.ok(hits('A subscriber asked for a custom video, fifteen a minute').includes('customs'));
    assert.ok(hits('Let us get tested before we stop using condoms').includes('sti-testing'));
});

test('everyday sentences bring nothing', () => {
    for (const s of ['I need to plug in my phone and switch the TV on', 'She cooks with coconut oil', 'He was choking on his coffee',
        'Do you have a plan B?', 'He paddles the kayak past a teddy bear', 'Sam pulls out of the parking lot', 'A period of quiet'])
        assert.deepEqual(hits(s), [], s);
});
