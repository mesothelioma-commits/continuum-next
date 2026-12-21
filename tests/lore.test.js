import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPack, loreFor, loreText, PACK_FORMAT } from '../src/packs.js';

const pack = (lore, extra = {}) => ({ format: PACK_FORMAT, id: 'lore-test', title: 'Lore: Test', version: '1.0.0', kind: 'narration', lore, ...extra });
const LORE = [
    { id: 'starlight', title: 'Starlight Saga', keys: ['Starlight Saga', 'starlight'], text: 'A long-running film series about the harbor wars.' },
    { id: 'robin-hale', title: 'Robin Hale', keys: ['Robin Hale', 'Hale'], text: 'The saga hero, a pilot from Harbor View.' },
    { id: 'the-tide', title: 'The Force', keys: ['Force'], text: 'The mystic power in the saga.' },
    { id: 'blades', title: 'Light blades', keys: ['light blade', 'glowblade'], text: 'The saga swords.' },
];
const on = (lore = LORE, extra) => ({ 'lore-test': { on: true, options: {}, pack: pack(lore, extra) } });

test('v0.78: a lore pack checks out; everyday keys and bad entries are refused', () => {
    assert.deepEqual(checkPack(pack(LORE)), []);
    assert.match(checkPack(pack([{ id: 'x1', title: 'X', keys: ['force'], text: 't' }])).join(), /everyday word/);
    assert.deepEqual(checkPack(pack([{ id: 'x1', title: 'X', keys: ['Force'], text: 't' }])), []);
    assert.match(checkPack(pack([{ id: 'x1', title: 'X', keys: [], text: 't' }, { id: 'x1', title: 'Y', keys: ['yy'], text: 't' }])).join(), /keys must be.*used twice/);
    assert.match(checkPack(pack(LORE, { loreLimit: 12 })).join(), /loreLimit/);
});

test('v0.78: entries come only when their names come up; capitals match as written; the newest message counts double', () => {
    assert.equal(loreText(on(), 'We cook dinner and talk about rent.'), '');
    assert.equal(loreText(on(), "Don't force it."), '');
    assert.match(loreText(on(), 'May the Force be with you.'), /The Force: The mystic power/);
    assert.match(loreText(on(), 'tell me about robin hale'), /Robin Hale: /);
    assert.match(loreText(on(), 'Is Hale\'s glowblades any good?'), /Robin Hale.*\n- Light blades/s);
    // Tie-free: the Tide (one name, older message) against the glowblade (one name, in the newest message): limit 1.
    const r = loreFor(on(LORE, { loreLimit: 1 }), 'The Force rises.\nNow: the glowblade.', 'Now: the glowblade.');
    assert.deepEqual(r.entries.map(x => x.id), ['blades']);
    assert.equal(loreText({ 'lore-test': { ...on()['lore-test'], on: false } }, 'Robin Hale'), '');
});

test('v0.78: at most loreLimit entries and about 2,600 characters a reply', () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ id: `e${i}`, title: `Entry ${i}`, keys: ['Starlight'], text: 'x'.repeat(1100) }));
    const r = loreFor(on(many), 'Starlight', 'Starlight');
    assert.equal(r.matched, 10);
    assert.equal(r.entries.length, 2);
    const small = Array.from({ length: 10 }, (_, i) => ({ id: `e${i}`, title: `Entry ${i}`, keys: ['Starlight'], text: 'short' }));
    assert.equal(loreFor(on(small, { loreLimit: 5 }), 'Starlight').entries.length, 5);
    assert.equal(loreFor(on(small), 'Starlight').entries.length, 3);
});
