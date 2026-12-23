// v0.67 step 2: scene stages, and narration packs shaping the sex-scene note, length and banned words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOp } from '../src/state/ops.js';
import { emptyState } from '../src/state/model.js';
import { physicalLines, sceneFocus, sceneStage } from '../src/state/physical.js';
import { PACK_FORMAT, checkPack, packText } from '../src/packs.js';

const U = { src: 'user', limits: { maxAdvanceMinutes: 1e9 } };
function bed() {
    const s = emptyState();
    s.clock.now = '2026-10-05T23:00:00';
    const go = op => { const r = applyOp(s, op, U); assert.ok(r.ok, `${op.op}: ${r.reason}`); };
    go({ op: 'place.add', name: 'Bedroom', kind: 'room' });
    go({ op: 'meter.define', id: 'arousal', name: 'Arousal', private: true, bands: [{ atLeast: 0, text: '' }] });
    go({ op: 'char.add', name: 'Robin Hale', location: 'Bedroom' });
    go({ op: 'char.add', name: 'Sam Carter', player: true, location: 'Bedroom' });
    go({ op: 'scene.set', location: 'Bedroom' });
    go({ op: 'fluid.set', who: 'Sam Carter', kind: 'semen', label: 'semen', verb: 'comes', typical: 10, low: 7, high: 15, recoverHours: 24, dryHours: 1.5 });
    return { s, go };
}
const stage = (s, extra = [], playerMsg = '', recent = '') => sceneStage(s, physicalLines(s, { extra }), { playerMsg, recent });

test('the stage follows the scene: nothing, flirting, foreplay, sex, close, climax, afterglow', () => {
    const { s, go } = bed();
    assert.equal(stage(s), null);
    go({ op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'kiss' });
    assert.equal(stage(s), 'flirting');
    go({ op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'hand-breast' });
    assert.equal(stage(s), 'foreplay');
    assert.equal(stage(s, [{ a: 'sam-carter', b: 'robin-hale', kind: 'intercourse' }]), 'sex', 'what the player\u2019s message implies counts now');
    go({ op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'intercourse' });
    assert.equal(stage(s), 'sex');
    go({ op: 'meter.set', owner: 'Sam', meter: 'arousal', value: 95 });
    assert.equal(stage(s), 'close');
    assert.equal(stage(s, [], 'I can\u2019t hold it, I\u2019m going to cum'), 'climax', 'the player\u2019s message makes it happen');
    go({ op: 'meter.set', owner: 'Sam', meter: 'arousal', value: 60 });
    assert.equal(stage(s, [], 'I\u2019m so close'), 'close');
    assert.equal(stage(s, [], 'I don\u2019t always finish'), 'sex', 'negated');
    assert.equal(stage(s, [], 'come on, roll over'), 'sex', 'not an orgasm');
    go({ op: 'fluid.release', who: 'Sam Carter', kind: 'semen', on: 'Robin Hale', where: 'stomach' });
    assert.equal(stage(s), 'sex', 'a recorded release was the reply before; the scene goes on');
    go({ op: 'clock.advance', minutes: 20 });
    go({ op: 'meter.set', owner: 'Sam', meter: 'arousal', value: 10 });
    s.contacts = {};
    s.fluidLog = [];
    go({ op: 'mark.add', on: 'Robin Hale', what: 'semen', where: 'stomach' });
    assert.equal(stage(s), 'afterglow');
});

test('a pee leak is not a climax, and fresh marks while still worked up are a pause, not the afterglow', () => {
    const { s, go } = bed();
    go({ op: 'fluid.set', who: 'Robin Hale', kind: 'pee', label: 'pee', verb: 'leaks', typical: 5, low: 2, high: 10, dryHours: 1 });
    go({ op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'intercourse' });
    go({ op: 'fluid.release', who: 'Robin Hale', kind: 'pee', on: 'Bedroom' });
    assert.equal(stage(s), 'sex');
    s.contacts = {};
    go({ op: 'meter.set', owner: 'Robin', meter: 'arousal', value: 80 });
    go({ op: 'mark.add', on: 'Robin Hale', what: 'her juices', where: 'inner thighs' });
    assert.equal(stage(s), 'foreplay');
    go({ op: 'fluid.release', who: 'Sam Carter', kind: 'semen', on: 'Robin Hale', where: 'stomach' });
    s.bodies = { 'robin-hale': { nude: true, nudeAt: s.clock.now } }; // still naked in bed (as the undressing ops set it)
    go({ op: 'clock.advance', minutes: 30 });
    assert.equal(stage(s), 'foreplay', 'someone came, but Robin is still worked up: another round');
    go({ op: 'fluid.set', who: 'Robin Hale', kind: 'squirt', label: 'squirt', verb: 'squirts', typical: 30, low: 10, high: 60, dryHours: 2 });
    go({ op: 'fluid.release', who: 'Robin Hale', kind: 'squirt', on: 'Bedroom' });
    assert.equal(stage(s), 'afterglow', 'both came: their arousal no longer counts, contact is over');
});

test('everyday closeness is not flirting; flirting needs a kiss, a lap, flirty words or someone clearly worked up', () => {
    const { s, go } = bed();
    go({ op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'cuddle', minutes: 90 });
    assert.equal(stage(s, [], 'Did you know he directed Clerks too?'), null, 'a cuddle on the couch');
    go({ op: 'meter.set', owner: 'Robin', meter: 'arousal', value: 40 });
    assert.equal(stage(s), null, 'leftover arousal');
    assert.equal(stage(s, [], 'You look really sexy tonight.'), 'flirting');
    assert.equal(stage(s, [], 'My cock itches, I think it\u2019s the new detergent.'), null, 'an anatomy word in everyday talk');
    go({ op: 'meter.set', owner: 'Robin', meter: 'arousal', value: 60 });
    assert.equal(stage(s), 'flirting', 'close and clearly worked up');
    s.contacts = {};
    go({ op: 'meter.set', owner: 'Robin', meter: 'arousal', value: 60 });
    assert.equal(stage(s), null, 'worked up, but nobody close and no cue');
});

test('masturbation, solo or watched, counts as sex once someone\u2019s genitals are bare', () => {
    const { s, go } = bed();
    assert.equal(stage(s, [], 'I tell her I masturbated twice yesterday.'), null, 'talk about it, clothes on');
    go({ op: 'meter.set', owner: 'Sam', meter: 'arousal', value: 70 });
    assert.equal(stage(s, [], '*I keep stroking it, watching her*'), 'sex', 'clearly aroused, clothes not tracked');
    go({ op: 'meter.set', owner: 'Sam', meter: 'arousal', value: 0 });
    go({ op: 'char.set', char: 'Sam', appearance: 'naked on the bed' });
    assert.equal(stage(s, [], '*I keep stroking my cock, watching her*'), 'sex');
    assert.equal(stage(s, [], '*I lean back and watch*', '*She slides two fingers into her pussy and fingers herself slowly*'), 'sex', 'ongoing in the reply before');
    assert.equal(stage(s, [], '*I stroke myself faster* "I\u2019m going to cum"'), 'climax');
    go({ op: 'meter.set', owner: 'Sam', meter: 'arousal', value: 95 });
    assert.equal(stage(s, [], '*I jerk off slowly*'), 'close');
    assert.equal(stage(s, [], '*I blow my load all over my stomach*', '*She watches you stroke yourself, faster now*'), 'climax');
    assert.equal(stage(s, [], 'I want you to be up front with me.'), null, 'not a flirting cue');
});

const pack = {
    format: PACK_FORMAT, id: 'heat', title: 'Heat', version: '1.0.0', kind: 'narration', adult: true,
    options: [
        { id: 'pace', label: 'Pace', kind: 'choice', default: 'slow', choices: [{ id: 'slow', label: 'Slow burn' }, { id: 'fast', label: 'Fast' }] },
        { id: 'banned', label: 'Extra banned words', kind: 'text', default: 'her core, his length' },
    ],
    rules: [
        { id: 'flirt', when: { stage: 'flirting' }, place: 'scene', note: 'Let the tension build; no one undresses yet.' },
        { id: 'sexy', when: { stage: ['sex', 'close'] }, place: 'scene', note: 'Name every body part plainly.', replaceIntimate: true },
        { id: 'slow', when: { all: [{ stage: ['foreplay', 'sex'] }, { option: { pace: 'slow' } }] }, place: 'scene', note: 'One beat this reply; do not rush to the finish.', words: 450 },
        { id: 'words', when: { all: [] }, avoid: ['the wet of her', '{{opt.banned}}'] },
        { id: 'tone', when: { all: [] }, note: 'Frank, physical narration.' },
    ],
};

test('stage-keyed pack rules: scene lines, the default sex line replaced, a longer minimum, banned phrases', () => {
    assert.deepEqual(checkPack(pack), []);
    const { s, go } = bed();
    const chat = { heat: { on: true, options: {}, pack } };
    go({ op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'intercourse' });
    const pk = packText(s, chat, { stage: stage(s) });
    assert.equal(pk.stage, 'sex');
    assert.deepEqual(pk.scene, { lines: ['Name every body part plainly.', 'One beat this reply; do not rush to the finish.'], replaceIntimate: true, words: 450 });
    assert.deepEqual(pk.notes, ['Frank, physical narration.']);
    assert.deepEqual(pk.avoid, ['the wet of her', 'her core', 'his length']);
    const f = sceneFocus(s, physicalLines(s), { style: { enabled: true, max: 350 }, pack: pk.scene });
    assert.doesNotMatch(f, /Write the bodies concretely/);
    assert.match(f, /Name every body part plainly\.\nOne beat this reply/);
    assert.match(f, /at least 450 words/);
    const fast = packText(s, { heat: { on: true, options: { pace: 'fast' }, pack } }, { stage: 'sex' });
    assert.equal(fast.scene.words, 0);
    assert.equal(packText(s, chat, { stage: null }).scene.lines.length, 0, 'no stage, no stage notes');
});

test('a pack\u2019s flirting note stands on its own scene note, without a length of its own', () => {
    const { s, go } = bed();
    go({ op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'kiss' });
    const pk = packText(s, { heat: { on: true, options: {}, pack } }, { stage: stage(s) });
    const f = sceneFocus(s, physicalLines(s), { style: { enabled: true, max: 350 }, pack: pk.scene });
    assert.equal(f, '[This scene]\nLet the tension build; no one undresses yet.');
});

test('the new rule fields are checked', () => {
    const bad = checkPack({ ...pack, rules: [{ id: 'x', when: { stage: 'orgy' }, place: 'end', avoid: 'x', words: 5, replaceIntimate: 'yes' }] });
    for (const re of [/stage "orgy"/, /place must be/, /avoid must be a list/, /words must be a whole number/, /replaceIntimate must be/]) assert.ok(bad.some(e => re.test(e)), re);
    assert.match(checkPack({ ...pack, rules: [{ id: 'y', when: { all: [] } }] }).join(), /needs a note, avoid/);
});

test('in a chat, a switched-on pack reaches the reply notes: banned phrases, scene lines, the usual length kept while flirting', async () => {
    const { s, go } = bed();
    go({ op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'kiss' });
    const md = {};
    const chat = [{ is_user: false, mes: 'Hi.' }, { is_user: true, mes: 'I kiss Robin.' }];
    globalThis.SillyTavern = { getContext: () => ({ chatMetadata: md, chat, name1: 'Sam Carter', extensionSettings: {}, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'st' }) };
    const store = await import('../src/store.js');
    const { buildStyle, buildInjection } = await import('../src/inject.js');
    await store.enable({ base: s, campaign: { id: 'x', title: 'X', version: '1.0.0', style: { preset: 'Balanced' } }, packs: { heat: { on: true, adultOk: true, options: {}, pack } } });
    const b = buildStyle();
    assert.equal(b.stage, 'flirting');
    assert.match(b.text, /Let the tension build/);
    assert.match(b.closing, /Length: about/);
    assert.match(b.upper, /the wet of her/);
    assert.match(buildInjection().text, /\[Narration\]\n- Frank, physical narration\./);
    await store.setChatPack('heat', { on: false });
    const off = buildStyle();
    assert.doesNotMatch(off.text + off.upper, /tension build|the wet of her/);
    assert.doesNotMatch(buildInjection().text, /\[Narration\]/);
});

test('the afterglow ends after 20 minutes unless someone is still bare (0.70.2)', () => {
    const { s, go } = bed();
    go({ op: 'fluid.release', who: 'Sam Carter', kind: 'semen', on: 'Robin Hale', where: 'stomach' });
    s.contacts = {};
    go({ op: 'clock.advance', minutes: 15 });
    assert.equal(stage(s), 'afterglow');
    s.bodies = { 'robin-hale': { nude: true, nudeAt: s.clock.now } };
    go({ op: 'clock.advance', minutes: 20 });
    assert.equal(stage(s), 'afterglow', 'Robin is still naked: within the hour');
    s.bodies = {};
    assert.equal(stage(s), null, 'dressed, or clothing never tracked: they have moved on');
});

test('v0.93.2: in a chat, the tone check reads the story replies (it was given the off-story filter and never fired)', async () => {
    const { s, go } = bed();
    go({ op: 'voice.set', who: 'Robin', home: 'bubbly', tone: { signs: ['giggl', 'laugh'], drift: ['we said'] } });
    const gig = { is_user: false, name: 'Robin Hale', mes: '*She giggles.* "Arms." *She burrows in, giggling.*' };
    const chat = [gig, gig, gig, gig].flatMap(r => [{ is_user: true, name: 'Sam Carter', mes: 'ok' }, r]).concat([{ is_user: true, name: 'Sam Carter', mes: 'Night.' }]);
    const md = {};
    globalThis.SillyTavern = { getContext: () => ({ chatMetadata: md, chat, name1: 'Sam Carter', extensionSettings: {}, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'st2' }) };
    const store = await import('../src/store.js');
    const { buildStyle } = await import('../src/inject.js');
    await store.enable({ base: s, campaign: { id: 'x', title: 'X', version: '1.0.0', style: { preset: 'Balanced' } }, packs: {} });
    assert.match(buildStyle(chat).closing, /Robin's last replies have leaned on giggling/);
});

test('v0.94: in a chat, the closing notes say the player\'s character is the player\'s and correct a reply that moved them', async () => {
    const { s, go } = bed();
    s.cast = { picks: { player: 'lead' }, values: { 'lead.pronouns': 'he' } };
    const chat = [
        { is_user: true, name: 'Sam Carter', mes: '*I pull her shirt off.*' },
        { is_user: false, name: 'Robin Hale', mes: '*He kisses down her neck. His hands slide over her hips.* "Sam—"' },
        { is_user: true, name: 'Sam Carter', mes: '*I kiss her.*' },
    ];
    const md = {};
    globalThis.SillyTavern = { getContext: () => ({ chatMetadata: md, chat, name1: 'Sam Carter', extensionSettings: {}, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'st3' }) };
    const store = await import('../src/store.js');
    const { buildStyle } = await import('../src/inject.js');
    await store.enable({ base: s, campaign: { id: 'x', title: 'X', version: '1.0.0', style: { preset: 'Balanced' } }, packs: {} });
    const c = buildStyle(chat).closing;
    assert.match(c, /Sam is the player's\./);
    assert.match(c, /Correction: the last reply moved Sam \("He kisses down her neck\.", "His hands slide over her hips\."\)/);
});

test('v0.96: a continuity slip the tracker noted on the last reply corrects the next one', async () => {
    const { s } = bed();
    const chat = [
        { is_user: true, name: 'Sam Carter', mes: 'Morning.', send_date: 'a1' },
        { is_user: false, name: 'Robin Hale', mes: '"You have been saving it since yesterday."', send_date: 'a2' },
        { is_user: true, name: 'Sam Carter', mes: 'Ha.', send_date: 'a3' },
    ];
    const md = {};
    globalThis.SillyTavern = { getContext: () => ({ chatMetadata: md, chat, name1: 'Sam Carter', extensionSettings: {}, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'st4' }) };
    const store = await import('../src/store.js');
    const { buildStyle } = await import('../src/inject.js');
    const { messageKey } = await import('../src/state/history.js');
    await store.enable({ base: s, campaign: { id: 'x', title: 'X', version: '1.0.0', style: { preset: 'Balanced' } }, packs: {} });
    store.meta().turns[messageKey(chat[1])] = { ops: [{ op: 'slip.add', said: 'saving it since yesterday', truth: 'the plan to save it was made this morning', src: 'model' }], at: 1, idx: 1 };
    assert.match(buildStyle(chat).closing, /Correction: the last reply said "saving it since yesterday"; in fact the plan to save it was made this morning\./);
    // A slip that was already repaired in the reply itself is not corrected again (v0.97).
    store.meta().turns[messageKey(chat[1])].ops[0].fixed = true;
    assert.doesNotMatch(buildStyle(chat).closing, /Correction: the last reply said/);
    const r = applyOp(s, { op: 'slip.add', said: 'x', truth: 'y' }, { src: 'model' });
    assert.equal(r.ok, true);
    assert.equal(s.slips.length, 1);
});

test('v0.97: replacing a reply\'s text keeps its turn, review entries and saves the chat', async () => {
    const { s } = bed();
    const chat = [{ is_user: true, name: 'Sam Carter', mes: 'Hi.', send_date: 'b1' }, { is_user: false, name: 'Robin Hale', mes: 'Rent is due Friday.', swipes: ['Rent is due Friday.'], swipe_id: 0, send_date: 'b2' }];
    const md = {};
    let saved = 0, redrawn = null;
    globalThis.SillyTavern = { getContext: () => ({ chatMetadata: md, chat, name1: 'Sam Carter', extensionSettings: {}, saveSettingsDebounced() {}, saveMetadata: async () => {}, saveChat: async () => { saved++; }, updateMessageBlock: (i) => { redrawn = i; }, getCurrentChatId: () => 'st5' }) };
    const store = await import('../src/store.js');
    const { messageKey } = await import('../src/state/history.js');
    await store.enable({ base: s, campaign: { id: 'x', title: 'X', version: '1.0.0' }, packs: {} });
    const old = messageKey(chat[1]);
    store.meta().turns[old] = { tracked: true, ops: [{ op: 'slip.add', said: 'due Friday', truth: 'due the 19th', src: 'model' }], at: 1, idx: 1 };
    store.meta().review = [{ key: old, op: {}, reason: 'r' }];
    const key = await store.replaceMessageText(1, 'Rent is due on the 19th.');
    assert.equal(chat[1].swipes[0], 'Rent is due on the 19th.');
    assert.notEqual(key, old);
    assert.equal(store.meta().turns[key].ops[0].op, 'slip.add');
    assert.equal(store.meta().turns[old], undefined);
    assert.equal(store.meta().review[0].key, key);
    assert.equal(saved, 1);
    assert.equal(redrawn, 1);
});
