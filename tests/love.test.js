// Love languages (v0.99.32): the pack, love.set, the prompt line and rule, the reference, and the NPC writer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { checkPack, loreText, packText, withChatPacks } from '../src/packs.js';
import { loveKind, loveLine, loveList } from '../src/state/love.js';
import { npcOps, npcPrompt, parseNpc } from '../src/state/npc.js';

const pack = JSON.parse(readFileSync(new URL('../packs/love-languages.pack.json', import.meta.url), 'utf8'));
const npcs = JSON.parse(readFileSync(new URL('../packs/npcs.pack.json', import.meta.url), 'utf8'));

function base(packs = { 'love-languages': { on: true, pack } }) {
    const b = buildBase({
        format: CAMPAIGN_FORMAT, id: 'love', title: 'L', version: '1.0.0',
        start: { time: '2026-10-10T19:00', ops: [
            { op: 'place.add', name: 'Harbor View' },
            { op: 'place.add', name: 'Living room', parent: 'Harbor View', kind: 'room' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Living room' },
            { op: 'char.add', name: 'Robin Hale', location: 'Living room' },
            { op: 'scene.set', location: 'Living room' },
        ] },
    });
    return withChatPacks(b, packs, (st, op) => applyOp(st, op, { src: 'campaign' }));
}
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); return r; };
const no = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, false); return r; };
const prompt = s => renderPrompt(s, { budget: 30000 }).text;
const lore = text => loreText({ 'love-languages': { on: true, pack } }, text, text);

test('the pack checks; kinds are read from everyday words', () => {
    assert.deepEqual(checkPack(pack), []);
    assert.equal(loveKind('Physical Touch'), 'touch');
    assert.equal(loveKind('words of affirmation'), 'words');
    assert.equal(loveKind('acts of service'), 'service');
    assert.equal(loveKind('receiving gifts'), 'gifts');
    assert.equal(loveKind('quality time'), 'time');
    assert.equal(loveKind('money'), null);
    assert.deepEqual(loveList('touch, quality time > words, touch'), ['touch', 'time', 'words']);
    assert.throws(() => loveList(['touch', 'money']), /not a love language/);
});

test('love.set by the campaign or the player, never the tracker; the line shows while they are present and the pack is on', () => {
    const s = base();
    ok(s, { op: 'love.set', who: 'Robin', receives: ['physical touch', 'quality time'], gives: 'touch, words of affirmation' }, 'campaign');
    no(s, { op: 'love.set', who: 'Robin', receives: ['gifts'] });
    ok(s, { op: 'love.set', who: 'Sam', receives: ['touch', 'gifts', 'service'], gives: ['touch', 'gifts', 'service'] });
    assert.equal(loveLine(s, 'robin-hale'), 'love languages: feels most loved through physical touch, quality time; shows love through physical touch, words of affirmation');
    const text = String(prompt(s));
    assert.match(text, /Robin Hale: [^\n]*love languages: feels most loved through physical touch, quality time/);
    assert.match(text, /Sam Carter \(player\): [^\n]*love languages: feels most loved through physical touch, gifts, acts of service/);
    assert.match(packText(s, { 'love-languages': { on: true, pack } }).notes.join('\n'), /Love languages: someone with a "love languages" line/, 'the rule is in');
    // The receiving side alone can change; the giving side stays.
    ok(s, { op: 'love.set', who: 'Robin', receives: ['words'] });
    assert.deepEqual(s.love['robin-hale'], { receives: ['words'], gives: ['touch', 'words'] });
    // Pack off: nothing in the prompt, the data kept.
    const off = base({});
    ok(off, { op: 'love.set', who: 'Robin', receives: ['touch'] });
    assert.equal(loveLine(off, 'robin-hale'), null);
    assert.doesNotMatch(String(prompt(off)), /love languages/);
    assert.deepEqual(packText(off, {}).notes, []);
    ok(s, { op: 'love.set', who: 'Robin', clear: true });
    assert.equal(loveLine(s, 'robin-hale'), null);
});

test('the reference is sent only when the story talks about love languages', () => {
    assert.equal(lore('Robin puts the kettle on and we spend quality family hours.'), '');
    const t = lore('"What\u2019s your love language?" Robin asks. "Mine is physical touch."');
    assert.match(t, /Chapman/);
    assert.match(t, /Physical touch: feeling loved through touch/);
    assert.doesNotMatch(t, /Receiving gifts: feeling loved/);
});

test('with both packs on, the NPC writer asks for and saves a made-up person\u2019s love languages', () => {
    const s = base({ 'love-languages': { on: true, pack }, npcs: { on: true, pack: npcs } });
    ok(s, { op: 'char.add', name: 'Margo Vale', location: 'Living room' }, 'model');
    const { systemPrompt } = npcPrompt(s, 'margo-vale', { texts: [] });
    assert.match(systemPrompt, /LOVE RECEIVES:/);
    const lines = ['AGE: 45', 'GENDER: woman', 'PRONOUNS: she/her', 'FROM: Leeds', 'JOB: nurse', 'ABOUT: Starting over.', 'PERSONALITY: shy, warm', 'LOVE RECEIVES: physical touch, words of affirmation', 'LOVE GIVES: quality time, acts', 'END'].join('\n');
    const p = parseNpc(lines, { name: 'Margo Vale' });
    assert.deepEqual(p.love, { receives: ['touch', 'words'], gives: ['time', 'service'] });
    const ops = npcOps(s, 'margo-vale', p);
    const love = ops.find(o => o.op === 'love.set');
    assert.deepEqual(love, { op: 'love.set', who: 'Margo Vale', receives: ['touch', 'words'], gives: ['time', 'service'] });
    for (const o of ops) ok(s, o);
    assert.match(loveLine(s, 'margo-vale'), /physical touch, words of affirmation/);
    // Someone who already has them is not asked again.
    assert.doesNotMatch(npcPrompt(s, 'margo-vale', { texts: [] }).systemPrompt, /LOVE RECEIVES/);
    // Without the love pack, not asked.
    const s2 = base({ npcs: { on: true, pack: npcs } });
    ok(s2, { op: 'char.add', name: 'Margo Vale', location: 'Living room' }, 'model');
    assert.doesNotMatch(npcPrompt(s2, 'margo-vale', { texts: [] }).systemPrompt, /LOVE RECEIVES/);
});

test('the People app lists everyone with their love languages (you first) and sets them as your ops', async () => {
    const { phoneModel } = await import('../app/engine.mjs');
    const { PHONE } = await import('../app/play.mjs');
    const s = base();
    const people = phoneModel(s).apps.find(a => a.id === 'people');
    assert.equal(people.people[0].you, true);
    assert.equal(people.people[0].name, 'Sam Carter');
    assert.deepEqual(people.people[1].love, { receives: [], gives: [] });
    assert.equal(people.loveKinds.touch, 'physical touch');
    const r = PHONE.loveSet(s, { who: 'robin-hale', receives: ['touch', 'time', ''], gives: ['words'] });
    assert.deepEqual(r.ops, [{ op: 'love.set', who: 'Robin Hale', receives: ['touch', 'time'], gives: ['words'] }]);
    for (const o of r.ops) ok(s, o);
    assert.deepEqual(phoneModel(s).apps.find(a => a.id === 'people').people[1].love, { receives: ['touch', 'time'], gives: ['words'] });
    assert.deepEqual(PHONE.loveSet(s, { who: 'robin-hale' }).ops, [{ op: 'love.set', who: 'Robin Hale', clear: true }]);
    // Pack off: no love languages (you are still listed first, for what you wear, v0.99.34).
    const off = phoneModel(base({})).apps.find(a => a.id === 'people').people;
    assert.equal(off.some(p => p.love), false);
    assert.equal(off[0].you, true);
});
