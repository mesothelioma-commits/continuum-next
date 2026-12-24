import test from 'node:test';
import assert from 'node:assert/strict';
import { addMinutes, diffMinutes, formatLong, relative } from '../src/clock.js';
import { emptyState } from '../src/state/model.js';
import { applyOp } from '../src/state/ops.js';
import { derive, messageKey } from '../src/state/history.js';
import { renderPrompt } from '../src/render.js';
import { parseOps, screen } from '../src/extract.js';
import { actionOps, buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';

function world() {
    const s = emptyState();
    s.clock.now = '2026-10-05T09:15:00';
    const ok = op => assert.equal(applyOp(s, op, { src: 'campaign' }).ok, true, JSON.stringify(op));
    ok({ op: 'place.add', name: 'Harbor View 804' });
    ok({ op: 'place.add', name: 'Living room', parent: 'Harbor View 804' });
    ok({ op: 'place.add', name: 'Kitchen', parent: 'Harbor View 804' });
    ok({ op: 'place.add', name: 'Couch', parent: 'Living room', kind: 'furniture' });
    ok({ op: 'char.add', name: 'Sam Carter', player: true, location: 'Living room' });
    ok({ op: 'char.add', name: 'Robin Hale', location: 'Living room', posture: 'sitting on the couch' });
    ok({ op: 'scene.set', location: 'Living room' });
    ok({ op: 'item.add', name: 'Grey hoodie', kind: 'garment', wornBy: 'Robin' });
    ok({ op: 'item.add', name: 'Bed sheet', kind: 'bedding', at: 'Couch' });
    ok({ op: 'meter.define', id: 'alcohol', name: 'Alcohol', min: 0, max: 20, decayPerHour: 1, bands: [{ atLeast: 1, text: 'buzzed' }, { atLeast: 4, text: 'drunk' }] });
    ok({ op: 'account.add', name: 'Sam checking', owner: 'Sam', cents: 25000 });
    ok({ op: 'event.add', title: 'Agency call', at: '2026-10-05T10:00' });
    return s;
}

test('clock math', () => {
    assert.equal(addMinutes('2026-10-05T23:50:00', 15), '2026-10-06T00:05:00');
    assert.equal(diffMinutes('2026-10-05T09:15:00', '2026-10-05T10:00:00'), 45);
    assert.equal(formatLong('2026-10-05T09:15:00'), 'Monday, October 5, 2026, 9:15 AM');
    assert.equal(relative('2026-10-05T09:15:00', '2026-10-05T10:00:00'), 'in 45 min');
});

test('two +15 waits advance 30 minutes (old RC13 failure)', () => {
    const s = world();
    applyOp(s, { op: 'clock.advance', minutes: 15 }, { src: 'action' });
    applyOp(s, { op: 'clock.advance', minutes: 15 }, { src: 'action' });
    assert.equal(s.clock.now, '2026-10-05T09:45:00');
});

test('waiting past an appointment makes it due', () => {
    const s = world();
    applyOp(s, { op: 'clock.advance', minutes: 50 }, { src: 'model' });
    assert.equal(s.schedule['agency-call'].status, 'due');
    assert.match(renderPrompt(s).text, /Agency call[^\n]*: due at 10:00 AM, 5 min ago, and it has not happened yet\. The people it involves have not forgotten it: in this reply they do it/);
});

test('meters clamp and decay with time', () => {
    const s = world();
    applyOp(s, { op: 'meter.add', owner: 'Robin', meter: 'alcohol', delta: 5 });
    assert.equal(s.meters['robin-hale'].alcohol, 5);
    assert.match(renderPrompt(s).text, /drunk/);
    applyOp(s, { op: 'clock.advance', minutes: 120 }, { src: 'model' });
    assert.equal(s.meters['robin-hale'].alcohol, 3);
    applyOp(s, { op: 'meter.add', owner: 'Robin', meter: 'alcohol', delta: -50 });
    assert.equal(s.meters['robin-hale'].alcohol, 0);
});

test('model limits: no backward clock, no huge jumps, no meter definitions', () => {
    const s = world();
    assert.equal(applyOp(s, { op: 'clock.set', time: '2026-10-05T08:00' }, { src: 'model' }).ok, false);
    assert.equal(applyOp(s, { op: 'clock.advance', minutes: 5000 }, { src: 'model' }).ok, false);
    assert.equal(applyOp(s, { op: 'meter.define', name: 'x' }, { src: 'model' }).ok, false);
    assert.equal(s.clock.now, '2026-10-05T09:15:00');
});

test('clothing moves between worn and places; unknown items are rejected, not guessed', () => {
    const s = world();
    assert.equal(applyOp(s, { op: 'item.move', item: 'Grey hoodie', at: 'Couch' }, { src: 'model' }).ok, true);
    assert.deepEqual(s.items['grey-hoodie'].holder, { type: 'place', ref: 'couch' });
    const r = applyOp(s, { op: 'item.move', item: 'top corners of the sheet', wornBy: 'Robin' }, { src: 'model' });
    assert.equal(r.ok, false);
    assert.match(r.reason, /Unknown item/);
});

test('character first names resolve; ambiguous names are refused', () => {
    const s = world();
    assert.equal(applyOp(s, { op: 'char.move', char: 'Robin', to: 'Kitchen' }).ok, true);
    assert.equal(s.characters['robin-hale'].location, 'kitchen');
    applyOp(s, { op: 'char.add', name: 'Robin Moss' });
    const r = applyOp(s, { op: 'char.set', char: 'Robin', mood: 'x' });
    assert.equal(r.ok, false);
    assert.match(r.reason, /ambiguous/);
});

test('player-only facts stay out of the prompt', () => {
    const s = world();
    applyOp(s, { op: 'fact.add', text: 'Sam secretly lost his job', knownBy: ['Sam'] });
    applyOp(s, { op: 'fact.add', text: 'Rent is due on the 19th', knownBy: 'all' });
    const t = renderPrompt(s).text;
    assert.doesNotMatch(t, /lost his job/);
    assert.match(t, /Rent is due/);
    applyOp(s, { op: 'fact.reveal', fact: 'sam-secretly-lost-his-job', to: ['Robin'] });
    // Revealed to everyone in the scene: no label needed (v0.49).
    assert.match(renderPrompt(s).text, /\n- Sam secretly lost his job/);
});

test('history: swipes and deletions change state with no bookkeeping', () => {
    const base = world();
    const u = { is_user: true, name: 'Sam', mes: 'I wait.' };
    const a1 = { is_user: false, name: 'Robin', mes: 'Swipe one: ten minutes pass.' };
    const a2 = { is_user: false, name: 'Robin', mes: 'Swipe two: an hour passes.' };
    const turns = {
        [messageKey(a1)]: { ops: [{ op: 'clock.advance', minutes: 10, src: 'model' }] },
        [messageKey(a2)]: { ops: [{ op: 'clock.advance', minutes: 60, src: 'model' }] },
    };
    assert.equal(derive(base, [u, a1], turns).state.clock.now, '2026-10-05T09:25:00');
    assert.equal(derive(base, [u, a2], turns).state.clock.now, '2026-10-05T10:15:00');
    assert.equal(derive(base, [u], turns).state.clock.now, '2026-10-05T09:15:00');
    assert.equal(base.clock.now, '2026-10-05T09:15:00', 'base is not mutated');
});

test('parseOps tolerates fences, prose and trailing commas', () => {
    assert.deepEqual(parseOps('```json\n{"ops":[{"op":"clock.advance","minutes":3},]}\n```'), [{ op: 'clock.advance', minutes: 3 }]);
    assert.deepEqual(parseOps('Sure! {"ops":[]} hope that helps'), []);
    assert.throws(() => parseOps('nothing here'));
    const { keep, dropped } = screen([{ op: 'clock.advance', minutes: 5 }, { op: 'notes.set', text: 'x' }], { timeAlreadySet: true });
    assert.equal(keep.length, 0);
    assert.equal(dropped.length, 2);
});

test('campaign builds a base and actions fill {{player}}', () => {
    const c = {
        format: CAMPAIGN_FORMAT, id: 'demo', title: 'Demo', version: '1.0.0',
        start: {
            time: '2026-10-05T09:15', ops: [
                { op: 'place.add', name: 'Bar' },
                { op: 'char.add', name: 'Sam', player: true, location: 'Bar' },
                { op: 'meter.define', id: 'alcohol', name: 'Alcohol', max: 20 },
            ],
        },
        actions: [{ id: 'shot', label: 'Shot', draft: '*I take a shot.*', minutes: 5, ops: [{ op: 'meter.add', owner: '{{player}}', meter: 'alcohol', delta: 1 }] }],
    };
    const s = buildBase(c);
    const ops = actionOps(c.actions[0], s);
    for (const op of ops) assert.equal(applyOp(s, op, { src: 'action' }).ok, true);
    assert.equal(s.meters.sam.alcohol, 1);
    assert.equal(s.clock.now, '2026-10-05T09:20:00');
    assert.throws(() => buildBase({ ...c, start: { ops: [{ op: 'char.move', char: 'Nobody', to: 'Bar' }] } }), /Unknown character/);
});

test('budget drops low-priority sections but never the time', () => {
    const s = world();
    for (let i = 0; i < 40; i++) applyOp(s, { op: 'memory.add', text: `Memory number ${i} with some padding text to make it long` });
    const { text, dropped, trimmed } = renderPrompt(s, { budget: 600 });
    assert.match(text, /Time: Monday/);
    // v0.99.15: memories are trimmed to their six most important, never dropped.
    assert.ok(!dropped.includes('Memories') && trimmed.Memories > 0);
    assert.equal((text.match(/Memory number/g) ?? []).length, 6);
});

import { matchActions, actionOpsFor, removeLastLine, appendLine } from '../src/actions.js';

test('action lines: exact lines count, edited lines do not, cap at 8', () => {
    const actions = [{ id: 'shot', label: 'Shot', draft: '*I take a shot of whiskey.*', ops: [] }, { id: 'w15', label: '+15 min', draft: '*Fifteen minutes pass.*', minutes: 15 }];
    const text = '"Cheers."\n*I take a shot of whiskey.*\n*I take a shot of whiskey.*\n*I take a big shot of whiskey.*\n*Fifteen minutes pass.*\n*Fifteen minutes pass.*';
    const m = matchActions(text, actions);
    assert.deepEqual(m.map(x => [x.action.id, x.count]), [['shot', 2], ['w15', 2]]);
    const ops = actionOpsFor(text, actions, emptyState());
    assert.equal(ops.filter(o => o.op === 'clock.advance').reduce((a, o) => a + o.minutes, 0), 30);
    assert.equal(matchActions(Array(12).fill('*Fifteen minutes pass.*').join('\n'), actions)[0].count, 8);
    assert.equal(removeLastLine('a\n*Fifteen minutes pass.*\nb', '*Fifteen minutes pass.*'), 'a\nb');
    assert.equal(appendLine('Hello  ', 'X'), 'Hello\nX');
});

import { keyHit } from '../src/render.js';

test('keyed facts appear only when a trigger word is in recent text', () => {
    const s = world();
    applyOp(s, { op: 'fact.add', text: 'Robin has a flower tattoo behind her right shoulder', knownBy: 'all', keys: ['tattoo', 'shoulder'] });
    assert.doesNotMatch(renderPrompt(s, { recentText: 'She smiles.' }).text, /flower tattoo/);
    assert.match(renderPrompt(s, { recentText: 'He notices her tattoos.' }).text, /flower tattoo/);
    assert.equal(keyHit('a brave move', 'bra'), false);
    assert.equal(keyHit('her bra strap', 'bra'), true);
    assert.equal(keyHit('a small tattoo', 'tattoos'), true);
});

import { readFileSync } from 'node:fs';

test('example campaign builds', () => {
    const c = JSON.parse(readFileSync(new URL('../examples/tavern-night.continuum.json', import.meta.url), 'utf8'));
    const s = buildBase(c);
    assert.equal(Object.keys(s.characters).length, 2);
    assert.match(renderPrompt(s).text, /shivering/);
    assert.doesNotMatch(renderPrompt(s).text, /must not be opened/);
});

import { checkCampaign } from '../src/campaign.js';

test('old Continuum files and cards get a clear message', () => {
    assert.match(checkCampaign({ format: 'continuum-bundle/1', body: '', save: { state: {} } })[0], /original Continuum/);
    assert.match(checkCampaign({ spec: 'chara_card_v2', data: { first_mes: '' } })[0], /character card/);
    assert.match(checkCampaign({ entries: { 0: {} } })[0], /World Info/);
});

test('relationship values stay within -100..100', () => {
    const s = world();
    applyOp(s, { op: 'rel.set', from: 'Robin', to: 'Sam', values: { trust: 98 } });
    applyOp(s, { op: 'rel.add', from: 'Robin', to: 'Sam', key: 'trust', delta: 3 }, { src: 'model' });
    assert.equal(s.relationships['robin-hale>sam-carter'].values.trust, 100);
});

test('a long-overdue event says they are running late, and is kept on a tight budget', () => {
    const s = buildBase({ format: 'continuum-next/campaign@1', id: 'due-test', title: 'T', version: '1.0.0', start: { time: '2026-10-05T09:00:00', ops: [
        { op: 'place.add', name: 'Home', kind: 'room' }, { op: 'char.add', name: 'Robin Hale', location: 'Home' }, { op: 'scene.set', location: 'Home' },
        { op: 'event.add', title: 'Robin calls the clinic', at: '2026-10-05T10:00', detail: 'to book a checkup' },
        ...Array.from({ length: 60 }, (_, i) => ({ op: 'fact.add', text: `Filler fact number ${i} about the flat and the weather and other things.` }))] } });
    assert.ok(applyOp(s, { op: 'clock.advance', minutes: 80 }, { src: 'model' }).ok);
    const t = renderPrompt(s, { budget: 1500 }).text;
    assert.match(t, /Robin calls the clinic \(to book a checkup\): due at 10:00 AM, 20 min ago[^\n]*running late/);
});

test('an event overdue for days is a loose end, not an order for this reply', () => {
    const s = buildBase({ format: 'continuum-next/campaign@1', id: 'due-test-2', title: 'T', version: '1.0.0', start: { time: '2026-10-05T09:00:00', ops: [
        { op: 'place.add', name: 'Home', kind: 'room' }, { op: 'char.add', name: 'Robin Hale', location: 'Home' }, { op: 'scene.set', location: 'Home' },
        { op: 'event.add', title: 'Robin posts the video', at: '2026-10-05T10:00' }] } });
    assert.ok(applyOp(s, { op: 'clock.advance', minutes: 1440 }, { src: 'user' }).ok);
    const t = renderPrompt(s).text;
    assert.match(t, /Robin posts the video: was due Monday, October 5, 2026, 10:00 AM, 23 h ago[^\n]*bring it up when it fits/);
    assert.doesNotMatch(t, /in this reply they do it/);
});

test('the state block says it outranks the character card and World Info', () => {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'card-test', title: 'A', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [{ op: 'char.add', name: 'Robin Hale' }] } });
    assert.match(renderPrompt(s).text, /where the character description, scenario or World Info says otherwise, these notes are newer and win/);
});

test('a room in a home names whose home it is', () => {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'home-test', title: 'A', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'char.add', name: 'Robin Hale' },
        { op: 'place.add', name: 'Harbor View 3B', kind: 'apartment', detail: 'Robin and Sam’s shared apartment' },
        { op: 'place.add', name: 'Kitchen', parent: 'Harbor View 3B', kind: 'room' },
        { op: 'scene.set', location: 'Kitchen' }] } });
    assert.match(renderPrompt(s).text, /Harbor View 3B: Robin and Sam’s shared apartment/);
});

test('standing permissions are always shown, apart from other facts', () => {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'perm-test', title: 'A', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'char.add', name: 'Robin Hale' }, { op: 'char.add', name: 'Sam Carter', player: true },
        { op: 'fact.add', text: 'Sam lets Robin borrow the bike whenever she wants.', knownBy: ['Robin', 'Sam'], tags: ['permission'] },
        { op: 'fact.add', text: 'Sam gives Robin standing permission to photograph him anytime.', knownBy: ['Robin', 'Sam'] },
        ...Array.from({ length: 300 }, (_, i) => ({ op: 'fact.add', text: `Filler fact number ${i} about the weather and the harbor and other things.`, knownBy: 'all' }))] } });
    const t = renderPrompt(s, { budget: 2500 }).text;
    assert.match(t, /Standing permissions:[\s\S]*borrow the bike[\s\S]*standing permission to photograph/);
    assert.match(t, /on their own initiative/);
    assert.equal((t.match(/borrow the bike/g) || []).length, 1, 'not repeated under facts');
});

test('fact labels are short: a key for secrets, nothing for shared facts', () => {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'label-test', title: 'A', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'char.add', name: 'Robin Hale' }, { op: 'char.add', name: 'Sam Carter', player: true },
        { op: 'fact.add', text: 'Robin Hale (private) — hands: personal favorite', knownBy: ['Robin'] },
        { op: 'fact.add', text: 'They share the rent', knownBy: ['Robin', 'Sam'] }] } });
    const t = renderPrompt(s).text;
    assert.match(t, /\(\* = only Robin knows; Sam does not\)/);
    assert.match(t, /- \* Robin — hands: personal favorite/);
    assert.match(t, /\n- They share the rent/);
    assert.doesNotMatch(t, /knows\) /);
});

test('trigger keys shared by too many facts are ignored; rare words count more', async () => {
    const { usefulKeys, rarityOf, relevance } = await import('../src/render.js');
    const facts = Array.from({ length: 30 }, (_, i) => ({ keys: ['favorite', `topic${i}`] }));
    const useful = usefulKeys(facts);
    assert.equal(useful('favorite'), false);
    assert.equal(useful('topic3'), true);
    assert.equal(useful('back'), false, 'generic word');
    const texts = ['the morning tripod', 'morning coffee', 'morning run', 'morning rain'];
    const focus = { words: new Map([['morning', 1], ['tripod', 1]]), names: [], rarity: rarityOf(texts) };
    assert.ok(relevance('tripod on the balcony', focus) > relevance('morning on the balcony', focus));
});

test('a restated fact updates the old one; one-scene rules end with the scene', () => {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'twin-test', title: 'A', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'char.add', name: 'Robin Hale' }, { op: 'char.add', name: 'Sam Carter', player: true },
        { op: 'place.add', name: 'Bathroom', kind: 'room' }, { op: 'place.add', name: 'Kitchen', kind: 'room' }, { op: 'scene.set', location: 'Bathroom' }] } });
    assert.ok(applyOp(s, { op: 'fact.add', text: 'Robin is ordering the full breakfast with chips on the side and a coffee.', knownBy: 'all' }, { src: 'model' }).ok);
    const r = applyOp(s, { op: 'fact.add', text: 'Robin ordered the full breakfast with chips and a coffee.', knownBy: 'all' }, { src: 'model' });
    assert.ok(r.ok);
    assert.equal(Object.values(s.facts).filter(f => /breakfast/.test(f.text)).length, 1);
    assert.match(Object.values(s.facts).find(f => /breakfast/.test(f.text)).text, /Robin ordered/);
    assert.ok(applyOp(s, { op: 'fact.add', text: 'Ground rules for in here: no camera.', knownBy: ['Robin', 'Sam'], until: 'scene' }, { src: 'model' }).ok);
    assert.match(renderPrompt(s).text, /no camera/);
    applyOp(s, { op: 'scene.set', location: 'Kitchen' });
    assert.doesNotMatch(renderPrompt(s).text, /no camera/);
    assert.equal(applyOp(s, { op: 'fact.add', text: 'x y', until: 'someday' }).ok, false);
    assert.equal(applyOp(s, { op: 'fact.add', text: 'zone test', zone: 'elbow' }).ok, false);
    assert.ok(!Object.values(s.facts).some(f => f.text === 'zone test'), 'a refused fact leaves nothing behind');
});

test('the next event\u2019s countdown sits at the top of the block, in exact minutes', () => {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'next-test', title: 'A', version: '1.0.0', start: { time: '2026-10-05T09:46', ops: [
        { op: 'char.add', name: 'Robin Hale' }, { op: 'event.add', title: 'Robin calls the agency', at: '2026-10-05T10:00' },
        { op: 'event.add', title: 'Dinner', at: '2026-10-05T19:00' }] } });
    const t = renderPrompt(s).text;
    assert.match(t, /Now:\nTime: [^\n]*\nNext on the clock: Robin calls the agency at 10:00 AM, 14 minutes from now\. If anyone says how long is left, it is 14 minutes; times said in earlier messages are out of date\./);
    assert.doesNotMatch(t, /Next on the clock: Dinner/);
});

test('the tracker marking a scheduled event done a few minutes early moves the clock to its time', () => {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'done-test', title: 'A', version: '1.0.0', start: { time: '2026-10-05T09:53', ops: [
        { op: 'char.add', name: 'Robin Hale' }, { op: 'event.add', title: 'Robin calls the agency', at: '2026-10-05T10:00' }] } });
    assert.ok(applyOp(s, { op: 'event.set', event: 'Robin calls the agency', status: 'done' }, { src: 'model' }).ok);
    assert.equal(s.clock.now, '2026-10-05T10:00:00');
    const t = buildBase({ format: CAMPAIGN_FORMAT, id: 'done-test2', title: 'A', version: '1.0.0', start: { time: '2026-10-05T09:53', ops: [
        { op: 'event.add', title: 'Call', at: '2026-10-05T10:00' }] } });
    assert.ok(applyOp(t, { op: 'event.set', event: 'Call', status: 'done' }, { src: 'user' }).ok);
    assert.equal(t.clock.now, '2026-10-05T09:53:00', 'a hand edit does not move the clock');
});
