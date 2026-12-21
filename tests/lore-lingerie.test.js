// The Lore: Lingerie pack: valid, rebuilt from its script, and quiet on everyday talk.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { checkPack, loreFor } from '../src/packs.js';

const file = new URL('../packs/lore-lingerie.pack.json', import.meta.url);
const pack = JSON.parse(fs.readFileSync(file, 'utf8'));
const chat = { 'lore-lingerie': { on: true, pack } };
const hits = text => loreFor(chat, text, text).entries.map(e => e.id);

test('the pack is valid, adult, and matches its build script', () => {
    assert.deepEqual(checkPack(pack), []);
    assert.equal(pack.adult, true);
    const before = fs.readFileSync(file, 'utf8');
    execFileSync(process.execPath, [fileURLToPath(new URL('../packs/build-lore-lingerie.mjs', import.meta.url))]);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('lingerie terms bring their entries', () => {
    assert.ok(hits('Robin wears a black lace thong and a balconette bra').includes('thong'));
    assert.ok(hits('Robin wears a black lace thong and a balconette bra').includes('balconette'));
    assert.ok(hits('a garter belt and sheer stockings with a back seam').includes('garter-belt'));
    assert.ok(hits('the corset laces pulled tight').includes('corset'));
    assert.ok(hits('the bodysuit snaps open').includes('bodysuit'));
});

test('everyday sentences bring nothing', () => {
    for (const s of ['Sam hangs the Christmas stockings by the fire', 'He ties his shoelace and slips on the ice', 'She pulls on her robe and makes coffee',
        'She sits on the balcony in a hoodie and jeans', 'Robin does twenty push-ups'])
        assert.deepEqual(hits(s), [], s);
});
