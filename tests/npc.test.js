// NPC profiles (v0.99.26): who needs one, the prompt, the parse, the saved ops and the prompt lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { checkPack, withChatPacks } from '../src/packs.js';
import { identityLine, nameMentions, npcCandidates, npcOps, npcPrompt, parseNpc } from '../src/state/npc.js';

const pack = JSON.parse((await import('node:fs')).readFileSync(new URL('../packs/npcs.pack.json', import.meta.url), 'utf8'));

function base(options = {}) {
    const b = buildBase({
        format: CAMPAIGN_FORMAT, id: 'npc', title: 'N', version: '1.0.0',
        start: { time: '2026-10-10T19:00', ops: [
            { op: 'place.add', name: 'Harbor View' },
            { op: 'place.add', name: 'Living room', parent: 'Harbor View', kind: 'room' },
            { op: 'place.add', name: 'Kitchen', parent: 'Harbor View', kind: 'room' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Living room' },
            { op: 'char.add', name: 'Robin Hale', location: 'Living room' },
            { op: 'scene.set', location: 'Living room' },
        ] },
    });
    return withChatPacks(b, { npcs: { on: true, pack, options } }, (st, op) => applyOp(st, op, { src: 'campaign' }));
}
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); return r; };

const DRAFT = JSON.stringify({
    age: 45, gender: 'woman', pronouns: 'she/her', from: 'Leeds', home: 'a flat in Leeds', job: 'operations director', ties: 'A fan of their channel who flew over to meet them.',
    anatomy: ['vulva', 'breasts'], looks: 'Tall, auburn bob, freckles.', style: 'Tailored coats and scarves.', about: 'Recently divorced and starting over.',
    personality: 'shy, warm, dry, curious', manner: 'Apologizes before she asks for anything.', phrases: ['Go on then'], never: ['y\'all'], examples: ['Is this all right?'],
    stances: [{ what: 'kissing', act: null, stance: 'eager' }, { what: 'choking', act: null, stance: 'never' }],
    bed: { speed: 'slow', comesFrom: [], fast: [], slow: [], multiple: true, recovery: 0, moves: ['warm: slow kissing'], tells: ['close: she goes quiet'], likes: ['being talked through it'], noes: ['choking'], talk: 'quiet, polite, then very direct' },
    conflicts: ['Called 54 in one line and 45 in another'],
});

test('the pack: campaign people are skipped; a made-up person needs a profile until they have one', () => {
    assert.deepEqual(checkPack(pack), []);
    const s = base();
    assert.equal(s.npcConf.on, true);
    assert.deepEqual(npcCandidates(s), []);
    ok(s, { op: 'char.add', name: 'Margo Vale', location: 'Living room' }, 'model');
    assert.deepEqual(npcCandidates(s), ['margo-vale']);
    // Two bad answers and the writer stops asking about them.
    ok(s, { op: 'npc.tried', who: 'Margo' });
    ok(s, { op: 'npc.tried', who: 'Margo' });
    assert.deepEqual(npcCandidates(s), []);
    // With the pack off, nobody needs one.
    assert.deepEqual(npcCandidates(withChatPacks(base(), {}, () => {})), []);
});

test('the prompt keeps what the story and the facts already say; the draft becomes profile ops', () => {
    const s = base();
    ok(s, { op: 'char.add', name: 'Margo Vale', location: 'Living room', description: 'a fan from Leeds' }, 'model');
    ok(s, { op: 'anatomy.set', who: 'Margo', has: ['vulva', 'breasts', 'penis'] });
    ok(s, { op: 'fact.add', text: 'Margo is 45.', knownBy: 'all' });
    const texts = ['Robin waves.', 'Margo Vale walks in, nervous.', 'Robin: "Margo, sit."', 'Nothing here.', '"Fifty-four and blushing," Margo says.'];
    assert.equal(nameMentions(texts, 'Margo Vale').length, 3);
    const { systemPrompt, prompt } = npcPrompt(s, 'margo-vale', { texts, acts: [{ id: 'cunnilingus', label: 'Oral on her' }], world: 'Harbor View' });
    assert.match(systemPrompt, /keep everything it has already established/);
    assert.match(prompt, /Facts about them[^\n]*\n- Margo is 45\./);
    assert.match(prompt, /Anatomy \(fixed\): vulva, breasts, penis/);
    assert.match(prompt, /Fifty-four and blushing/);
    const p = parseNpc('```json\n' + DRAFT + '\n```', { acts: [{ id: 'cunnilingus', label: 'x' }], name: 'Margo Vale' });
    assert.equal(p.name, 'Margo Vale');
    assert.equal(p.age, 45);
    assert.deepEqual(p.conflicts, ['Called 54 in one line and 45 in another']);
    assert.equal(parseNpc('no json here'), null);
    const ops = npcOps(s, 'margo-vale', p);
    assert.ok(!ops.some(o => o.op === 'anatomy.set')); // her anatomy was already set by hand
    for (const o of ops) ok(s, o);
    assert.equal(s.npcs['margo-vale'].age, 45);
    assert.equal(s.npcs['margo-vale'].from, 'Leeds');
    assert.deepEqual(s.bodies['margo-vale'].anatomy, ['vulva', 'breasts', 'penis']);
    assert.equal(s.bed.profiles['margo-vale'].speed, 'slow');
    assert.ok(s.voices['margo-vale']);
    assert.deepEqual(npcCandidates(s), []);
    assert.equal(identityLine(s.npcs['margo-vale']), '45, woman (she/her), from Leeds; works as operations director; lives in a flat in Leeds; A fan of their channel who flew over to meet them');
});

test('the identity is locked and shown in the scene, shorter when elsewhere', () => {
    const s = base();
    ok(s, { op: 'char.add', name: 'Margo Vale', location: 'Living room' }, 'model');
    ok(s, { op: 'npc.profile', who: 'Margo', age: 45, gender: 'woman', pronouns: 'she/her', from: 'Leeds', job: 'operations director' });
    assert.equal(applyOp(s, { op: 'npc.profile', who: 'Margo', age: 54 }, { src: 'model' }).ok, false);
    assert.equal(applyOp(s, { op: 'npc.profile', who: 'Margo', age: 12 }, { src: 'user' }).ok, false);
    let t = renderPrompt(s, { budget: 20000 }).text;
    assert.match(t, /- Margo Vale: who: 45, woman \(she\/her\), from Leeds; works as operations director;/);
    ok(s, { op: 'char.move', char: 'Margo', to: 'Kitchen' }, 'model');
    t = renderPrompt(s, { budget: 20000 }).text;
    assert.match(t, /- Margo Vale \(45, she\/her, from Leeds\): Kitchen/);
    // The player can still change it.
    ok(s, { op: 'npc.profile', who: 'Margo', age: 46 });
    assert.equal(s.npcs['margo-vale'].age, 46);
});

test('with automatic profiles off, the pack still marks who needs one', () => {
    const s = base({ auto: false });
    assert.equal(s.npcConf.auto, false);
    ok(s, { op: 'char.add', name: 'Margo Vale' }, 'model');
    assert.deepEqual(npcCandidates(s), ['margo-vale']);
});

test('the line format parses through markdown, stray quotes, loose stance words and a stuck value', () => {
    const raw = `Here you go:
**AGE:** 45
GENDER: woman
PRONOUNS: she/her
FROM: Leeds
JOB: operations director
ANATOMY: vulva, breasts
LOOKS: "Tall, auburn bob, freckles."
PERSONALITY: shy, warm, dry
MANNER: Apologizes before she asks for anything.
PHRASE: Go on then
PHRASE: NOTE_NOTE_NOTE_NOTE_NOTE_NOTE
STANCE: Kissing | loves | - | -
STANCE: Choking | never | - | not ever
STANCE: Oral on her | adores | cunnilingus | -
STANCE: Something | sort of | - | -
BED SPEED: Slow
BED COMES FROM: cunnilingus, made-up-act
BED MULTIPLE: yes
BED MOVE: warm: slow kissing
BED MOVE: close: bigger circles
BED NO: being rushed
BED TALK: quiet, then very direct
END`;
    const p = parseNpc(raw, { acts: [{ id: 'cunnilingus', label: 'Oral on her' }], name: 'Margo Vale' });
    assert.equal(p.age, 45);
    assert.equal(p.looks, 'Tall, auburn bob, freckles.');
    assert.deepEqual(p.phrases, ['Go on then']);
    assert.deepEqual(p.stances.map(x => [x.what, x.stance, x.act]), [['Kissing', 'loves', null], ['Choking', 'hard limit', null], ['Oral on her', 'loves', 'cunnilingus']]);
    assert.equal(p.bed.speed, 'slow');
    assert.deepEqual(p.bed.comesFrom, ['cunnilingus']);
    assert.equal(p.bed.multiple, true);
    assert.deepEqual(p.bed.moves, ['warm: slow kissing', 'close: bigger circles']);
    assert.equal(parseNpc('AGE: 45\nJOB: x', { name: 'M' }), null); // too little to be a profile
});

test('a blank In bed section is left out; the second call fills it', async () => {
    const { npcBedPrompt, parseNpcBed } = await import('../src/state/npc.js');
    const p = parseNpc('AGE: 45\nGENDER: woman\nPRONOUNS: she/her\nFROM: Leeds\nJOB: Office manager\nPERSONALITY: shy\nMANNER: quiet\nSTANCE: Kissing | loves | - | -\nBED SPEED:\nBED MOVE:\nEND', { name: 'Margo Vale' });
    assert.equal(p.bed, null);
    assert.equal(identityLine({ age: 45, gender: 'woman', pronouns: 'she/her', from: 'Leeds, England', home: 'Leeds, England', job: 'Office manager' }), '45, woman (she/her), from Leeds, England; works as office manager');
    const s = base();
    ok(s, { op: 'char.add', name: 'Margo Vale' }, 'model');
    const { systemPrompt, prompt } = npcBedPrompt(s, 'margo-vale', p, { texts: ['Margo Vale kisses him.'], acts: [{ id: 'cunnilingus', label: 'x' }] });
    assert.match(systemPrompt, /BED MOVE: warm:/);
    assert.match(prompt, /Kissing: loves/);
    const bed = parseNpcBed('BED SPEED: slow\nBED MOVE: warm: long kisses\nBED MOVE: close: bigger circles\nBED NO: being rushed\nBED COMES FROM: cunnilingus', { acts: [{ id: 'cunnilingus', label: 'x' }] });
    assert.equal(bed.speed, 'slow');
    assert.deepEqual(bed.comesFrom, ['cunnilingus']);
    assert.equal(parseNpcBed('BED SPEED: slow'), null);
});
