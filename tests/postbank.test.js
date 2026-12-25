// v0.99.82: banked videos: filmed ahead, then one goes up by itself at each posting time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, composeCampaign, CAMPAIGN_FORMAT, WORLD_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { bankOf, bankOps, postPlanLines, postPlanModel } from '../src/state/postplan.js';
import { videoCount, skipLine } from '../app/skip.mjs';

const world = { format: WORLD_FORMAT, id: 'harbor-town', title: 'Harbor Town', version: '1.0.0', start: { ops: [
    { op: 'place.add', name: 'Harbor Town', kind: 'city' }, { op: 'place.add', name: 'Harbor View', parent: 'Harbor Town', kind: 'apartment' },
] } };
const story = () => {
    const s = buildBase(composeCampaign({ format: CAMPAIGN_FORMAT, id: 'story', title: 'Story', version: '1.0.0', world: { id: 'harbor-town' },
        start: { time: '2026-10-10T12:00', ops: [ // a Saturday
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
            { op: 'char.add', name: 'Robin Hale', location: 'Harbor View' },
            { op: 'outlet.add', name: 'ClipHub', kind: 'subscription' },
        ] } }, world));
    ok(s, { op: 'post.plan', outlet: 'ClipHub', perWeek: 2, cast: ['Sam Carter', 'Robin Hale'] }); // Tue, Fri 19:00
    return s;
};
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); };

test('banked videos go up one per posting time, dated then, and the story is told nobody needs to film', () => {
    const s = story();
    const plan = s.postPlans.cliphub;
    for (const title of ['First Light', 'Rain Day', 'Late Show']) for (const op of bankOps(s, plan, { title, idea: '', minutes: 20 })) ok(s, op);
    assert.equal(bankOf(s, 'cliphub').length, 3);
    assert.ok(Object.values(s.projects).every(p => !p.release));
    assert.match(postPlanLines(s).join('\n'), /3 finished videos are banked[\s\S]*Next to go up: "First Light"/);
    assert.deepEqual(postPlanModel(s, 'cliphub').banked, ['First Light', 'Rain Day', 'Late Show']);
    assert.deepEqual(videoCount(s, s.clock.now, '2026-10-17T12:00'), { cliphub: 0 }); // 2 slots, 3 banked
    ok(s, { op: 'clock.advance', minutes: 7 * 1440 });
    const up = Object.values(s.projects).filter(p => p.release).map(p => [p.title, p.release.at]);
    assert.deepEqual(up, [['First Light', '2026-10-13T19:00:00'], ['Rain Day', '2026-10-16T19:00:00']]);
    assert.deepEqual(bankOf(s, 'cliphub').map(id => s.projects[id].title), ['Late Show']);
    assert.equal(applyOp(s, { op: 'post.bank', outlet: 'ClipHub', project: 'Late Show', remove: true }, { src: 'model' }).ok, false);
    ok(s, { op: 'post.bank', outlet: 'ClipHub', project: 'Late Show', remove: true });
    assert.equal(bankOf(s, 'cliphub').length, 0);
});

test('the skip summary says what was banked', () => {
    const line = skipLine({ from: '2026-10-10T12:00:00', to: '2026-10-24T12:00:00', accepted: [], delivered: [], paid: [], replied: 0, messaged: 0, left: 0, short: [], videos: [], videoFail: 0,
        banked: ['A', 'B'], bankCast: 'Sam and Robin', bankOutlet: 'ClipHub', bankLeft: 2, bankPosted: 0 });
    assert.match(line, /also filmed 2 extra videos with Sam and Robin for the bank on ClipHub, finished and not posted yet/);
});

test('v0.99.83: a clock step that holds the bank (Skip ahead filming the schedule) posts nothing from it; the model cannot hold it', () => {
    const s = story();
    for (const op of bankOps(s, s.postPlans.cliphub, { title: 'Kept Back', idea: '', minutes: 20 })) ok(s, op);
    ok(s, { op: 'clock.advance', minutes: 7 * 1440, holdBank: true });
    assert.ok(Object.values(s.projects).every(p => !p.release));
    assert.equal(bankOf(s, 'cliphub').length, 1);
    ok(s, { op: 'clock.advance', minutes: 60, holdBank: true }, 'model');
    ok(s, { op: 'clock.advance', minutes: 7 * 1440 - 60 });
    assert.deepEqual(Object.values(s.projects).filter(p => p.release).map(p => p.title), ['Kept Back']);
});

test('v0.99.83: video ideas keep to the rooms of the cast\'s home', async () => {
    const { ideaPrompt, homeRooms } = await import('../src/state/postplan.js');
    const s = story();
    ok(s, { op: 'place.add', id: 'hv-bedroom', name: 'Main bedroom', parent: 'harbor-view', kind: 'room' });
    ok(s, { op: 'place.add', id: 'hv-kitchen', name: 'Galley kitchen', parent: 'harbor-view', kind: 'room' });
    ok(s, { op: 'item.add', id: 'robe', name: 'Silk robe', owner: 'robin-hale', at: 'hv-bedroom' });
    assert.deepEqual(homeRooms(s, ['sam-carter', 'robin-hale']).sort(), ['Galley kitchen', 'Main bedroom']);
    assert.match(ideaPrompt(s, s.postPlans.cliphub, 2).prompt, /use only these[^\n]*Main bedroom/);
});
