// Switchable packs (v0.73): definitions, options and buttons a chat switches on or off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOp } from '../src/state/ops.js';
import { buildBase, withPacks } from '../src/campaign.js';
import { chatPackActions, chatPacksSig, checkPack, packText, seedPacks, withChatPacks } from '../src/packs.js';
import { derive } from '../src/state/history.js';

const pack = {
    format: 'continuum-next/pack@1', id: 'test-vices', title: 'Test vices', version: '1.0.0', kind: 'switchable',
    describe: 'Drinks for tests.',
    options: [
        { id: 'booze', label: 'Booze', kind: 'toggle', default: true },
        { id: 'herb', label: 'Herb', kind: 'toggle', default: false },
        { id: 'hangovers', label: 'Hangovers', kind: 'choice', default: 'normal', choices: [{ id: 'none', label: 'None' }, { id: 'normal', label: 'Normal' }, { id: 'harsh', label: 'Harsh' }] },
    ],
    ops: [
        { op: 'substance.define', if: { booze: true }, id: 'booze', name: 'Booze', unit: 'drinks', clearPerHour: 1, bands: [{ atLeast: 1, text: 'tipsy' }], forms: [{ id: 'pint', name: 'Pint', amount: 1 }], after: [{ peakAtLeast: 2, hours: 4, text: 'hungover' }] },
        { op: 'substance.define', if: { herb: true }, id: 'herb', name: 'Herb', halfLifeMin: 90, bands: [{ atLeast: 1, text: 'high' }], forms: [{ id: 'puff', name: 'Puff', amount: 0.5 }] },
        { op: 'substance.config', if: { hangovers: 'none' }, afterScale: 0 },
        { op: 'substance.config', if: { hangovers: 'harsh' }, afterScale: 2 },
    ],
    actions: [
        { id: 'pint', label: 'Pint', if: { booze: true }, draft: '*I drink a pint.*', ops: [{ op: 'substance.use', who: '{{player}}', form: 'pint' }] },
        { id: 'puff', label: 'Puff', if: { herb: true }, draft: '*I take a puff.*', ops: [{ op: 'substance.use', who: '{{player}}', form: 'puff' }] },
    ],
    rules: [{ id: 'herb-note', when: { option: { herb: true } }, note: 'Herb is in this story.' }],
};
const camp = {
    format: 'continuum-next/campaign@1', id: 'sw-test', title: 'Switch test', version: '1.0.0', packs: [pack],
    packSettings: { 'test-vices': { on: true } },
    start: { time: '2026-10-05T20:00:00', ops: [
        { op: 'place.add', name: 'Harbor View', kind: 'room' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
        { op: 'scene.set', location: 'Harbor View' },
    ] },
};
const apply = (s, op) => applyOp(s, op, { src: 'campaign' });

test('a switchable pack is checked: definitions only, and its ifs name real options and choices (0.73.0)', () => {
    assert.deepEqual(checkPack(pack), []);
    const bad = { ...pack, ops: [{ op: 'char.add', name: 'X' }, { op: 'price.set', if: { colour: 'red' } }], actions: [{ id: 'a', label: 'A', if: { hangovers: 'mild' } }] };
    const errs = checkPack(bad).join('\n');
    assert.match(errs, /ops\[0\]: a switchable pack only defines things/);
    assert.match(errs, /ops\[1\]\.if tests an option "colour"/);
    assert.match(errs, /actions\[0\]\.if\.hangovers: "mild" is not one of its choices/);
});

test('it is a chat pack, not built into the campaign start; options decide what it defines and which buttons show (0.73.0)', () => {
    const c = withPacks(camp);
    assert.ok(!c.start.ops.some(o => o.op === 'substance.define'), 'not in the campaign start');
    const packs = seedPacks(camp);
    assert.equal(packs['test-vices'].on, true);
    const base = buildBase(c);
    assert.equal(base.substances, undefined);
    let s = withChatPacks(base, packs, apply);
    assert.deepEqual(Object.keys(s.substances), ['booze']);
    assert.deepEqual(chatPackActions(packs).map(a => a.id), ['pint']);
    packs['test-vices'].options = { ...packs['test-vices'].options, herb: true, hangovers: 'harsh' };
    s = withChatPacks(base, packs, apply);
    assert.deepEqual(Object.keys(s.substances).sort(), ['booze', 'herb']);
    assert.equal(s.substanceConfig.afterScale, 2);
    assert.deepEqual(chatPackActions(packs).map(a => a.id), ['pint', 'puff']);
    assert.match(packText(s, packs).notes.join('\n'), /Herb is in this story/);
    packs['test-vices'].on = false;
    assert.equal(withChatPacks(base, packs, apply), base, 'off: the base is untouched');
    assert.deepEqual(chatPackActions(packs), []);
    assert.equal(chatPacksSig(packs), '');
});

test('the replay uses what the pack defines: a use is tracked and hangovers follow the option (0.73.0)', () => {
    const base = buildBase(withPacks(camp));
    const packs = seedPacks(camp);
    const chat = [{ is_user: true, name: 'Sam', mes: 'Cheers.' }, { is_user: false, name: 'N', mes: 'Later.' }];
    const run = hang => {
        packs['test-vices'].options = { ...packs['test-vices'].options, hangovers: hang };
        const b = withChatPacks(base, packs, apply);
        const turns = {};
        const r0 = derive(b, chat.slice(0, 1), {}, {}).rows;
        turns[r0[0].key] = { ops: [{ op: 'substance.use', who: 'Sam Carter', form: 'pint', count: 3, src: 'model' }] };
        const r1 = derive(b, chat, {}, {}).rows;
        turns[r1[1].key] = { ops: [{ op: 'clock.advance', minutes: 4 * 60, src: 'model' }] };
        return derive(b, chat, turns, { maxAdvanceMinutes: 1e9 }).state;
    };
    const normal = run('normal');
    assert.equal(normal.meters['sam-carter'].booze, 0);
    assert.equal(normal.intake['sam-carter'].booze.after.text, 'hungover');
    assert.equal(run('none').intake['sam-carter'].booze.after, undefined);
});
