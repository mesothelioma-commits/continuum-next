// The Vices pack (1.0.0): realistic nights, options, buttons and the morning after.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { applyOp } from '../src/state/ops.js';
import { buildBase } from '../src/campaign.js';
import { chatPackActions, checkPack, packOptions, packText, withChatPacks } from '../src/packs.js';
import { renderPrompt } from '../src/render.js';

const file = new URL('../packs/vices.pack.json', import.meta.url);
const pack = JSON.parse(fs.readFileSync(file, 'utf8'));
const M = { src: 'model', limits: { maxAdvanceMinutes: 1e9 } };
const U = { src: 'user', limits: { maxAdvanceMinutes: 1e9 } };

function story(options = {}) {
    const base = buildBase({
        format: 'continuum-next/campaign@1', id: 'vice-test', title: 'Vice test', version: '1.0.0',
        start: { time: '2026-10-09T20:00:00', ops: [
            { op: 'place.add', name: 'Harbor View', kind: 'room' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
            { op: 'char.add', name: 'Robin Hale', location: 'Harbor View' },
            { op: 'scene.set', location: 'Harbor View' },
            { op: 'meter.define', id: 'bladder', name: 'Bladder', min: 0, max: 100 },
            { op: 'meter.define', id: 'thirst', name: 'Thirst', min: 0, max: 100, rest: 50 },
        ] },
    });
    const packs = { vices: { on: true, options: packOptions(pack, options), pack } };
    return { s: withChatPacks(base, packs, (s, op) => applyOp(s, op, { src: 'campaign' })), packs };
}
const use = (s, who, form, count = 1) => assert.ok(applyOp(s, { op: 'substance.use', who, form, count }, M).ok, form);
const wait = (s, minutes) => assert.ok(applyOp(s, { op: 'clock.advance', minutes }, U).ok);
const prompt = s => renderPrompt(s, { budget: 30000, recentText: '' }).text;

test('the built pack matches its build script and passes the pack check', () => {
    const before = fs.readFileSync(file, 'utf8');
    execFileSync(process.execPath, [fileURLToPath(new URL('../packs/build-vices.mjs', import.meta.url))]);
    assert.equal(fs.readFileSync(file, 'utf8'), before, 'run node packs/build-vices.mjs and commit the result');
    assert.deepEqual(checkPack(pack), []);
});

test('by default: alcohol, cannabis and caffeine, with their buttons; the rest only when switched on', () => {
    const { s, packs } = story();
    assert.deepEqual(Object.keys(s.substances).sort(), ['alcohol', 'caffeine', 'cannabis']);
    assert.deepEqual(chatPackActions(packs).map(a => a.id), ['beer', 'wine', 'shot', 'cocktail', 'bong', 'joint', 'vape', 'edible', 'coffee']);
    const all = story({ nicotine: true, party: true, psychedelics: true });
    assert.deepEqual(Object.keys(all.s.substances).sort(), ['alcohol', 'caffeine', 'cannabis', 'cocaine', 'lsd', 'mdma', 'mushrooms', 'nicotine']);
    assert.equal(chatPackActions(all.packs).length, 14);
});

test('a night of wine: drunk by eleven, sober by morning, hungover until the afternoon', () => {
    const { s } = story();
    use(s, 'Robin Hale', 'wine', 2);
    assert.equal(s.meters['robin-hale'].bladder, 24, 'wine fills the bladder through the form');
    wait(s, 60);
    use(s, 'Robin Hale', 'wine', 3);
    use(s, 'Robin Hale', 'shot', 2);
    wait(s, 60);
    assert.match(prompt(s), /Robin, alcohol: drunk: clumsy hands/);
    wait(s, 9 * 60); // 7 AM
    assert.equal(s.meters['robin-hale'].alcohol, 0);
    assert.match(prompt(s), /Robin, alcohol: hungover: headache/);
    wait(s, 6 * 60);
    assert.doesNotMatch(prompt(s), /hungover/);
});

test('an edible: nothing for the first half hour, high an hour in, and the pack note only while it lasts', () => {
    const { s, packs } = story();
    assert.equal(packText(s, packs).notes.length, 0, 'nobody is on anything: no note');
    use(s, 'Sam Carter', 'edible');
    wait(s, 20);
    assert.ok(s.meters['sam-carter'].cannabis < 0.9, 'barely');
    assert.match(prompt(s), /more is still coming on \(Edible \(10 mg\) taken at/);
    wait(s, 60);
    assert.match(prompt(s), /Sam, cannabis: high: slow, hungry/);
    assert.match(packText(s, packs).notes.join(' '), /Under the influence/);
});

test('a daily smoker feels four bong hits as a little high; the same four put a newcomer at high', () => {
    const { s } = story();
    for (let d = 0; d < 6; d++) { use(s, 'Robin Hale', 'bong', 10); wait(s, 24 * 60); }
    use(s, 'Robin Hale', 'bong', 4);
    use(s, 'Sam Carter', 'bong', 4);
    wait(s, 10); // a hit takes a few minutes
    const p = prompt(s);
    assert.match(p, /Robin, cannabis: a little high/);
    assert.match(p, /a daily smoker: it takes a lot more/);
    assert.match(p, /Sam, cannabis: high: slow/);
});

test('mixing shows its line; hangover strength follows the option', () => {
    const { s } = story();
    use(s, 'Robin Hale', 'beer', 4);
    use(s, 'Robin Hale', 'joint', 4);
    wait(s, 20);
    assert.match(prompt(s), /Robin, alcohol with cannabis: crossfaded/);
    const none = story({ hangovers: 'none' }).s;
    use(none, 'Robin Hale', 'shot', 6);
    wait(none, 10 * 60);
    assert.doesNotMatch(prompt(none), /hungover/);
    const brutal = story({ hangovers: 'brutal' }).s;
    use(brutal, 'Robin Hale', 'shot', 6);
    wait(brutal, 6 * 60 + 15 * 60);
    assert.match(prompt(brutal), /hungover: headache/, 'still hungover after 15 hours');
});

test('a pill comes on in under an hour and leaves a comedown the next day', () => {
    const { s } = story({ party: true });
    use(s, 'Robin Hale', 'pill');
    wait(s, 15);
    assert.doesNotMatch(prompt(s), /rolling/);
    wait(s, 45);
    assert.match(prompt(s), /Robin, mdma: rolling: euphoric/);
    wait(s, 16 * 60);
    assert.match(prompt(s), /the comedown: low, drained/);
});

test('supply: a bottle at home runs out glass by glass; a bar drink takes nothing; stocking needs the option (1.1.0)', () => {
    const off = story().s;
    assert.match(applyOp(off, { op: 'substance.stock', stash: 'wine-bottle', at: 'Harbor View' }, M).reason, /Supply is not tracked/);
    const { s } = story({ supply: true });
    assert.equal(s.prices['bottle of wine'].cents, 1800);
    assert.ok(applyOp(s, { op: 'substance.stock', stash: 'wine-bottle', at: 'Harbor View' }, M).ok);
    use(s, 'Robin Hale', 'wine', 2);
    use(s, 'Sam Carter', 'wine');
    assert.match(prompt(s), /Bottle of wine \(about 2 drinks left\)/);
    use(s, 'Sam Carter', 'wine', 3);
    const bottle = Object.values(s.items).find(i => i.stash);
    assert.equal(bottle.stash.left, 0);
    assert.equal(bottle.condition, 'empty');
    use(s, 'Sam Carter', 'shot'); // no liquor here: it came from somewhere else
    assert.ok(applyOp(s, { op: 'substance.stock', stash: 'Eighth of weed', who: 'Sam Carter' }, M).ok);
    use(s, 'Robin Hale', 'bong', 2); // Sam is here with it
    assert.equal(Object.values(s.items).find(i => i.stash?.id === 'eighth').stash.left, 12);
});

test('cravings: a regular who goes without wants it, more the longer it goes; never a newcomer, never with the option off (1.1.0)', () => {
    const run = opts => {
        const { s } = story({ nicotine: true, ...opts });
        for (let d = 0; d < 3; d++) for (let h = 0; h < 8; h++) { use(s, 'Robin Hale', 'cigarette'); wait(s, 60); }
        use(s, 'Sam Carter', 'cigarette');
        wait(s, 3 * 60);
        return s;
    };
    const s = run({ cravings: true });
    let p = prompt(s);
    assert.match(p, /Robin, nicotine: wants a cigarette \(last had some 4 hours ago; a want, not an order/);
    assert.doesNotMatch(p, /Sam, nicotine/);
    wait(s, 6 * 60);
    assert.match(prompt(s), /craving one hard: irritable/);
    use(s, 'Robin Hale', 'cigarette');
    wait(s, 30);
    assert.doesNotMatch(prompt(s), /craving|wants a cigarette/);
    assert.doesNotMatch(prompt(run({ cravings: false })), /wants a cigarette/);
});
