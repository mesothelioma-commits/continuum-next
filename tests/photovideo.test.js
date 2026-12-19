import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { applyOp } from '../src/state/ops.js';
import { buildBase } from '../src/campaign.js';
import { gearLines, skillLines, taskLines } from '../src/state/gear.js';

const pack = JSON.parse(fs.readFileSync(new URL('../packs/photo-video.pack.json', import.meta.url), 'utf8'));
const M = { src: 'model', limits: { maxAdvanceMinutes: 1e9 } };
function studio() {
    return buildBase({
        format: 'continuum-next/campaign@1', id: 'studio-test', title: 'Studio test', version: '1.0.0', packs: [pack],
        start: { time: '2026-10-05T12:00:00', ops: [
            { op: 'place.add', name: 'Flat 2', kind: 'home' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Flat 2' },
            { op: 'char.add', name: 'Robin Hale', location: 'Flat 2' },
            { op: 'scene.set', location: 'Flat 2' },
            { op: 'item.add', name: 'Old tripod', at: 'Flat 2' },
            { op: 'item.add', name: 'Little ring light', at: 'Flat 2' },
            { op: 'item.add', name: 'Backup drive', at: 'Flat 2' },
            { op: 'gear.fit', item: 'Old tripod', profile: 'tripod', parts: { locks: 600 } },
            { op: 'gear.fit', item: 'Little ring light', profile: 'ring-light' },
            { op: 'gear.fit', item: 'Backup drive', profile: 'portable-drive', stats: { free: 150 } },
            { op: 'skill.set', who: 'Robin Hale', skill: 'photography', level: 80 },
        ] },
    });
}

test('five creator-gear profiles and ten jobs', () => {
    const s = studio();
    assert.deepEqual(Object.keys(s.gearDefs).sort(), ['microphone-kit', 'mirrorless-camera', 'portable-drive', 'ring-light', 'tripod']);
    assert.equal(Object.keys(s.taskDefs).length, 10);
});

test('gear the scene is about gets a line even when nothing is wrong; everyday words do not trigger it', () => {
    const s = studio();
    const lines = gearLines(s, 'Robin sets up the tripod and the ring light').join('\n');
    assert.match(lines, /Old tripod.*works; showing its age \(leg locks\)/);
    assert.match(lines, /Little ring light.*in good working order/);
    assert.equal(gearLines(s, 'She is standing there; it sounds like rain.').length, 0);
    assert.equal(skillLines(s, 'Robin sets up the tripod').some(l => /repair/.test(l)), false, 'buying a new tripod needs no skill');
});

test('setups wear the tripod; filling the drive shows as low on its own', () => {
    const s = studio();
    for (let k = 0; k < 2; k++) assert.ok(applyOp(s, { op: 'gear.use', item: 'Old tripod', uses: 100 }, M).ok);
    assert.match(gearLines(s, '').join('\n'), /Old tripod.*a leg lock slips/);
    assert.ok(applyOp(s, { op: 'gear.set', item: 'Backup drive', stats: { free: 60 } }, M).ok);
    assert.match(gearLines(s, '').join('\n'), /Backup drive.*Space free 60 GB of 1,000 \(running low\)/);
});

test('inflected phrases find their job ("frames the shot")', () => {
    const s = studio();
    const t = taskLines(s, 'Robin frames the shot and then they edit the video').join('\n');
    assert.match(t, /Frame and focus the shot.*Robin \(photography expert, 80\/100\)/);
    assert.match(t, /Edit a video/);
});
