// The Lore: Marijuana pack: valid, rebuilt from its script, and quiet on everyday talk.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { checkPack, loreFor } from '../src/packs.js';

const file = new URL('../packs/lore-cannabis.pack.json', import.meta.url);
const pack = JSON.parse(fs.readFileSync(file, 'utf8'));
const chat = { 'lore-cannabis': { on: true, pack } };
const found = text => loreFor(chat, text, text);
const hits = text => found(text).entries.map(e => e.id);

test('the pack is valid, not adult, and matches its build script', () => {
    assert.deepEqual(checkPack(pack), []);
    assert.equal(pack.adult, false);
    const before = fs.readFileSync(file, 'utf8');
    execFileSync(process.execPath, [fileURLToPath(new URL('../packs/build-lore-cannabis.mjs', import.meta.url))]);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('weed talk brings its entries, at most three, with the note on experience', () => {
    assert.ok(hits('Robin packs a bowl and offers Sam the greens').includes('packing-bowl'));
    assert.ok(hits('he takes a long bong rip and coughs').includes('bong'));
    assert.ok(hits('two weed gummies and nothing yet after an hour').includes('edibles'));
    assert.ok(hits('this Blue Dream smells like berries').includes('known-strains'));
    assert.ok(hits('she greened out on the couch').includes('greening-out'));
    assert.ok(hits('the terps on this are all limonene').includes('terpenes'));
    const many = found('pack a bowl, grab the bong, the weed grinder and the dab rig, then edibles and the vape pen');
    assert.equal(many.entries.length, 3);
    assert.match(many.notes.join(' '), /regular .* packs, rolls/);
});

test('everyday sentences bring nothing', () => {
    for (const s of ['She strained a muscle at the gym', 'Her waxing appointment is Thursday', 'He grinds coffee in the grinder',
        'A roach ran under the fridge', 'The joint account is empty', 'They baked a wedding cake', 'Her eyes are red from crying',
        'The shelf is too high to reach', 'Gelato after dinner', 'Hey buds, what is up', 'She concentrates on the screen', 'Margot dabs at her eyes with a napkin', 'The printer cartridge is empty', 'She has a high tolerance for pain'])
        assert.deepEqual(hits(s), [], s);
});
