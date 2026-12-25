// v0.99.66: every pack in packs/ can go in the library: narration and switchable packs pass the pack
// check, and each campaign gear pack has a switchable copy for any chat.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { checkPack, isNarration } from '../src/packs.js';

const dir = new URL('../packs/', import.meta.url);
const packs = readdirSync(dir).filter(f => f.endsWith('.pack.json')).map(f => JSON.parse(readFileSync(new URL(f, dir), 'utf8')));

test('v0.99.66: every per-chat pack passes the library\u2019s check, the Personalities pack included', () => {
    for (const p of packs.filter(isNarration)) assert.deepEqual(checkPack(p), [], p.id);
    assert.ok(packs.some(p => p.id === 'personalities' && isNarration(p)));
});

test('v0.99.66: each campaign gear pack has a switchable copy with the same definitions', () => {
    for (const p of packs.filter(x => !isNarration(x))) {
        const copy = packs.find(x => x.id === `${p.id}-chat`);
        assert.ok(copy, `${p.id} has a copy`);
        assert.equal(copy.kind, 'switchable');
        assert.deepEqual(copy.ops, p.ops);
    }
});
