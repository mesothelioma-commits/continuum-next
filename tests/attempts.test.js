// v0.70 step 2: the player's message read as attempts, each with the other character's answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOp } from '../src/state/ops.js';
import { emptyState } from '../src/state/model.js';
import { PACK_FORMAT } from '../src/packs.js';
import { attemptLines, readAttempts } from '../src/attempts.js';

const U = { src: 'user', limits: { maxAdvanceMinutes: 1e9 } };
const M = { src: 'model', limits: { maxAdvanceMinutes: 1e9 } };
const pack = {
    format: PACK_FORMAT, id: 'test-acts', title: 'Test acts', version: '1.0.0', kind: 'narration', adult: true,
    acts: [
        { id: 'vaginal', label: 'Vaginal sex', family: 'penetration', contact: 'intercourse', needs: { a: ['penis'], b: ['vulva'] }, words: ['fucking'] },
        { id: 'anal', label: 'Anal sex', family: 'penetration', contact: 'intercourse', needs: { a: ['penis'] }, words: ['anal', 'in her ass', 'into her ass', 'your ass'] },
        { id: 'blowjob', label: 'Blowjob', family: 'oral', contact: 'oral', needs: { b: ['penis'] } },
    ],
    positions: [{ id: 'doggy', label: 'Doggy style', fits: ['penetration'], words: ['from behind'], a: { pose: 'kneeling', facing: 'toward' }, b: { pose: 'on all fours', facing: 'away' } }],
    mods: [{ id: 'choking', label: 'Choking', words: ['chokes her', 'hand around her throat'] }],
};
const chatPacks = { 'test-acts': { on: true, options: {}, pack } };

function room() {
    const s = emptyState();
    s.clock.now = '2026-10-05T23:00:00';
    const go = (op, ctx = U) => { const r = applyOp(s, op, ctx); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };
    go({ op: 'place.add', name: 'Bedroom', kind: 'room' });
    go({ op: 'char.add', name: 'Robin Hale', location: 'Bedroom' });
    go({ op: 'char.add', name: 'Sam Carter', player: true, location: 'Bedroom' });
    go({ op: 'scene.set', location: 'Bedroom' });
    go({ op: 'anatomy.set', who: 'Robin', has: ['vulva', 'breasts'] });
    go({ op: 'anatomy.set', who: 'Sam', has: ['penis'] });
    go({ op: 'rel.set', from: 'Robin', to: 'Sam', values: { trust: 50, 'emotional safety': 50 } });
    return { s, go };
}
const read = (s, msg) => readAttempts(s, chatPacks, msg);
const lines = (s, msg, o) => attemptLines(s, read(s, msg), o).join('\n');

test('an act the other dislikes, written as happening, is an attempt she turns down; asked, it is softer', () => {
    const { s, go } = room();
    go({ op: 'stance.set', who: 'Robin', what: 'anal sex', stance: 'dislikes', act: 'anal' });
    const r = read(s, 'Sam pushes Robin onto the bed and does anal with her.');
    assert.deepEqual(r.attempts.map(a => [a.kind, a.who, a.key, a.how, a.answer]), [['act', 'robin-hale', 'anal', 'narrate', 'no']]);
    assert.match(lines(s, 'Sam pushes Robin onto the bed and does anal with her.'), /^The player's message has Sam start anal sex with Robin\. Treat that as Sam trying, not as something that happened: Robin does not want it \(Robin dislikes anal sex; it was presumed, not asked\)\. Robin stops or redirects Sam in Robin's own way, and the scene goes on with something Robin does want\.$/);
    assert.equal(read(s, 'I lean in. "Want to try anal tonight?"').attempts[0].how, 'ask');
    assert.equal(read(s, 'I suggest we try anal.').attempts[0].how, 'ask');
    assert.match(lines(s, 'I lean in. "Want to try anal tonight?"'), /^Sam asks Robin for anal sex. Treat that as Sam trying/);
    assert.deepEqual(read(s, 'I don\'t want anal, just to hold her.').attempts, [], 'a negated mention is not an attempt');
});

test('liked acts pass with no line; a hard limit is a firm stop; a modifier counts only with a stance', () => {
    const { s, go } = room();
    go({ op: 'stance.set', who: 'Robin', what: 'blowjobs', stance: 'loves', act: 'blowjob' });
    go({ op: 'stance.set', who: 'Robin', what: 'choking', stance: 'hard limit', act: 'choking' });
    assert.equal(read(s, 'Robin gives Sam a blowjob.').attempts[0].answer, 'yes');
    assert.doesNotMatch(lines(s, 'Robin gives Sam a blowjob.'), /Blowjob/);
    const t = lines(s, 'Sam takes Robin from behind, his hand around her throat while fucking her.');
    assert.equal(t, 'The player\'s message brings choking into it with Robin. It does not happen: it is a line Robin does not cross (a hard limit of Robin\'s). Robin stops it at once, firmly and in Robin\'s own way, and the scene goes on only if Sam lets it go.', 'vaginal (no stance) and doggy (no stance) get no line');
    assert.equal(applyOp(s, { op: 'act.set', a: 'Sam', b: 'Robin', act: 'vaginal', mods: ['choking'], spec: { act: pack.acts[0], mods: [{ id: 'choking', label: 'Choking' }] } }, M).ok, false, 'the tracker cannot record it');
    assert.equal(applyOp(s, { op: 'act.set', a: 'Sam', b: 'Robin', act: 'vaginal', spec: { act: pack.acts[0] } }, M).ok, true);
});

test('any topic stance, by its words; options change how no is said and whether a maybe can become yes', () => {
    const { s, go } = room();
    go({ op: 'stance.set', who: 'Robin', what: 'filming', stance: 'dislikes', words: ['record', 'records', 'camera'] });
    s.meters['robin-hale'] = { arousal: 100 };
    go({ op: 'rel.set', from: 'Robin', to: 'Sam', values: { trust: 100, 'emotional safety': 100 } });
    const r = read(s, 'Can I record this?');
    assert.deepEqual(r.attempts.map(a => [a.kind, a.how, a.answer]), [['topic', 'ask', 'conditions']]);
    assert.match(lines(s, 'Can I record this?'), /Robin is open to it, on Robin's terms .*It happens only once Sam agrees\./);
    assert.match(lines(s, 'Can I record this?', { maybe: 'talk' }), /not up for it right now/);
    assert.match(lines(s, 'Can I record this?', { maybe: 'never', say: 'gentle' }), /does not want it .*gently, with warmth/);
});

test('money, knowing and agreeing narrated for the other are their call; quoted speech is not narration', () => {
    const { s, go } = room();
    go({ op: 'account.add', name: 'Robin checking', owner: 'Robin', cents: 4000 });
    const r = read(s, 'Robin hands me $500 for the rent. Robin already knows about the debt, and Robin happily agrees to move in.');
    assert.deepEqual(r.attempts.map(a => a.kind), ['money', 'knowledge', 'agree']);
    const t = attemptLines(s, r).join('\n');
    assert.match(t, /has Robin pay or hand over \$500, but Robin has only \$40 in Robin's accounts: it cannot happen as written\. Robin answers in Robin's own way\./);
    assert.match(t, /Robin knows only what Robin has learned in the story/);
    assert.match(t, /Agreeing is Robin's call/);
    assert.match(t, /The player writes only for Sam\. Where the message says what Robin does, says or feels, take it as Sam's hope/);
    assert.deepEqual(read(s, '"Robin knows the way," I tell the driver.').attempts, []);
    assert.deepEqual(read(s, 'I sit down next to Robin and grab the remote.').general, [], 'Robin is not the subject');
    assert.deepEqual(read(s, 'Robin laughs and passes me the popcorn.').general, ['robin-hale']);
});

test('nothing when the player is elsewhere or alone', () => {
    const { s, go } = room();
    go({ op: 'stance.set', who: 'Robin', what: 'anal sex', stance: 'dislikes', act: 'anal' });
    go({ op: 'place.add', name: 'Hallway', kind: 'room' });
    go({ op: 'char.move', char: 'Robin', to: 'Hallway' });
    assert.deepEqual(read(s, 'I do anal with Robin.'), { attempts: [], general: [] });
});

test('in a chat, the pack puts the answer after the player\u2019s message and keeps a no from being narrated as happening', async () => {
    const { s, go } = room();
    go({ op: 'stance.set', who: 'Robin', what: 'anal sex', stance: 'dislikes', act: 'anal' });
    go({ op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'intercourse' });
    s.meters['robin-hale'] = { arousal: 80 };
    const own = JSON.parse((await import('node:fs')).readFileSync(new URL('../packs/own-choices.pack.json', import.meta.url), 'utf8'));
    const md = {};
    let chat = [{ is_user: false, mes: 'Hi.' }, { is_user: true, mes: '*I pull out and slide into her ass.*' }];
    globalThis.SillyTavern = { getContext: () => ({ chatMetadata: md, chat, name1: 'Sam Carter', extensionSettings: {}, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'att' }) };
    const store = await import('../src/store.js');
    const { buildStyle, buildInjection } = await import('../src/inject.js');
    await store.enable({ base: s, campaign: { id: 'x', title: 'X', version: '1.0.0', style: { preset: 'Balanced' } }, packs: { 'test-acts': { on: true, adultOk: true, options: {}, pack }, 'own-choices': { on: true, options: {}, pack: own } } });
    let b = buildStyle();
    assert.match(b.text, /\[The player's message: how the others answer it\]\nThe player's message has Sam start anal sex with Robin\. Treat that as Sam trying/);
    assert.doesNotMatch(b.text, /Now \(the player\u2019s message\): .*anal/i, 'the no is not narrated as happening');
    assert.match(buildInjection().text, /The player writes only for their own character/);
    chat = [{ is_user: false, mes: 'Hi.' }, { is_user: true, mes: '"Can I try your ass?" I whisper. *Robin laughs and kisses me.*' }];
    b = buildStyle();
    assert.match(b.text, /Sam asks Robin for anal sex\./);
    // v0.99.76: Firm is the pack's default.
    assert.match(b.text, /Whatever the message says Robin does, says or feels is what Sam does and hopes for/);
    await store.setChatPack('own-choices', { options: { strict: 'hope' } });
    assert.match(buildStyle().text, /Where the message says what Robin does/);
    await store.setChatPack('own-choices', { options: { strict: 'hope', general: false, say: 'gentle' } });
    b = buildStyle();
    assert.doesNotMatch(b.text, /Where the message says what Robin does/);
    assert.match(b.text, /gently, with warmth/);
    await store.setChatPack('own-choices', { on: false });
    assert.doesNotMatch(buildStyle().text, /how the others answer it/);
});
