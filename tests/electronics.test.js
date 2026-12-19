import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { applyOp } from '../src/state/ops.js';
import { buildBase } from '../src/campaign.js';
import { gearLines, skillLines, taskLines } from '../src/state/gear.js';
import { renderPrompt } from '../src/render.js';

const read = f => JSON.parse(fs.readFileSync(new URL(`../packs/${f}`, import.meta.url), 'utf8'));
const pack = read('computers-electronics.pack.json'), car = read('car-workshop.pack.json');
const M = { src: 'model', limits: { maxAdvanceMinutes: 1e9 } };
function flat() {
    return buildBase({
        format: 'continuum-next/campaign@1', id: 'flat-test', title: 'Flat test', version: '1.0.0', packs: [car, pack],
        start: { time: '2026-10-05T12:00:00', ops: [
            { op: 'place.add', name: 'Flat 2', kind: 'home' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Flat 2' },
            { op: 'char.add', name: 'Robin Hale', location: 'Flat 2' },
            { op: 'account.add', name: 'Sam checking', owner: 'Sam Carter', cents: 50000 },
            { op: 'scene.set', location: 'Flat 2' },
            { op: 'item.add', name: 'Tower PC', owner: 'Sam Carter', at: 'Flat 2' },
            { op: 'item.add', name: 'Old laptop', owner: 'Robin Hale', at: 'Flat 2' },
            { op: 'item.add', name: 'Box server', owner: 'Sam Carter', at: 'Flat 2' },
            { op: 'gear.fit', item: 'Tower PC', profile: 'gaming-desktop', stats: { free: 300 }, parts: { dust: 1490 } },
            { op: 'gear.fit', item: 'Old laptop', profile: 'laptop', stats: { free: 30 }, parts: { battery: 380 } },
            { op: 'gear.fit', item: 'Box server', profile: 'home-server', parts: { updates: 70 } },
            { op: 'skill.set', who: 'Sam Carter', skill: 'pc building', level: 75 },
            { op: 'skill.set', who: 'Sam Carter', skill: 'soldering', level: 35 },
        ] },
    });
}

test('the pack brings four device profiles and twelve skilled jobs', () => {
    const s = flat();
    assert.deepEqual(Object.keys(s.gearDefs).sort(), ['compact-sedan', 'gaming-desktop', 'home-server', 'laptop', 'smartphone']);
    assert.equal(Object.keys(s.taskDefs).length, 12);
    assert.equal(applyOp(s, { op: 'task.define', id: 'x', name: 'X', skill: 'y' }, M).ok, false, 'tracking cannot define jobs');
});

test('gaming hours wear the desktop; its lines show only when the scene is about it or something is wrong', () => {
    const s = flat();
    assert.equal(gearLines(s, 'they make dinner').some(l => /Tower PC/.test(l)), false);
    assert.match(gearLines(s, 'Sam boots up a game on the pc').join('\n'), /Tower PC.*Storage free 300 GB of 2,000/);
    assert.ok(applyOp(s, { op: 'gear.use', item: 'Tower PC', hours: 20 }, M).ok);
    assert.match(gearLines(s, 'they make dinner').join('\n'), /Tower PC.*Problems: Dust in fans and heatsinks: the fans are loud/, 'a due part shows anyway');
});

test('a low storage reading shows without being asked; driving words do not pull in computers', () => {
    const s = flat();
    assert.match(gearLines(s, '').join('\n'), /Old laptop.*Storage free 30 GB of 512 \(running low\)/);
    assert.equal(gearLines(s, 'they drive to the store').some(l => /Tower PC/.test(l)), false);
});

test('an always-on server runs up hours with the clock unless switched off', () => {
    const s = flat();
    const box = Object.values(s.items).find(i => i.name === 'Box server');
    assert.ok(applyOp(s, { op: 'clock.advance', minutes: 2 * 1440 }, M).ok);
    assert.equal(box.gear.parts.drive.used, 48);
    assert.ok(applyOp(s, { op: 'gear.set', item: 'Box server', on: false }, { src: 'hand' }).ok);
    assert.ok(applyOp(s, { op: 'clock.advance', minutes: 1440 }, M).ok);
    assert.equal(box.gear.parts.drive.used, 48, 'switched off: no hours');
    assert.equal(box.gear.parts.updates.used, 73, 'days still pass');
});

test('a skilled job is settled before it is told: the prompt and task.do agree, and it counts as practice', () => {
    const s = flat();
    const lines = taskLines(s, 'Sam wants to solder the kit tonight').join('\n');
    const said = /Sam \(soldering learning, 35\/100\): if tried now, (.*?)(\. Robin|$)/m.exec(lines);
    assert.ok(said, lines);
    const r = applyOp(s, { op: 'task.do', task: 'solder-kit', who: 'Sam Carter' }, M);
    assert.ok(r.ok);
    const done = s.taskLog.at(-1);
    assert.equal(done.result === 'good', !/goes wrong/.test(said[1]), 'same result as the prompt said');
    assert.ok(s.meters['sam-carter']['skill-soldering'] > 35);
    assert.match(taskLines(s, '').join('\n'), /Earlier: Sam did "Solder a through-hole kit"/);
    assert.match(skillLines(s, 'the soldering iron heats up').join('\n'), /Sam: soldering/);
});

test('a text that plainly shows the result wins; a shop job always goes right and is paid', () => {
    const s = flat();
    assert.ok(applyOp(s, { op: 'task.do', task: 'Build a PC from parts', who: 'Sam Carter', outcome: 'botched' }, M).ok);
    assert.equal(s.taskLog.at(-1).result, 'botched');
    const before = s.accounts['sam-checking'].cents;
    assert.ok(applyOp(s, { op: 'task.do', task: 'build-pc', by: 'shop', payFrom: 'Sam Carter' }, M).ok);
    assert.equal(s.taskLog.at(-1).result, 'good');
    assert.equal(s.accounts['sam-checking'].cents, before - 15000);
});

test('the prompt carries a skilled-jobs block when the scene is about one', () => {
    const s = flat();
    const p = renderPrompt(s, { budget: 20000, recentText: 'Can you set up a home server for backups?' }).text;
    assert.match(p, /Skilled jobs \(already settled/);
    assert.match(p, /Set up a home server/);
});
