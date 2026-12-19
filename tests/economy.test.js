import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, composeCampaign, CAMPAIGN_FORMAT, WORLD_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { derive, messageKey } from '../src/state/history.js';
import { renderPrompt } from '../src/render.js';

const world = {
    format: WORLD_FORMAT, id: 'harbor-town', title: 'Harbor Town', version: '1.0.0',
    start: { ops: [
        { op: 'place.add', name: 'Harbor Town', kind: 'city' },
        { op: 'place.add', name: 'Dockside', parent: 'Harbor Town', kind: 'district' },
        { op: 'place.add', name: 'Brass Tap', parent: 'Dockside', kind: 'bar', hours: '16–01' },
        { op: 'place.add', name: 'Hiring Desk', parent: 'Dockside', kind: 'office', hours: '08–17' },
        { op: 'job.add', id: 'dock-temp', title: 'Dock temp', place: 'Hiring Desk', payCents: 2000, shiftHours: 8, schedule: 'weekdays, call in by 8 AM', payday: 'weekly' },
        { op: 'price.set', item: 'Rent, two-bedroom in Dockside', cents: 250000, per: 'month' },
        { op: 'resident.add', name: 'Robin Hale', job: '' },
    ] },
};
const base = (ops = []) => buildBase(composeCampaign({
    format: CAMPAIGN_FORMAT, id: 'story', title: 'Story', version: '1.0.0', world: { id: 'harbor-town' },
    start: { time: '2026-10-05T09:00', ops: [
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Brass Tap' },
        { op: 'char.add', name: 'Robin Hale', location: 'Brass Tap' },
        { op: 'account.add', id: 'sam-checking', name: 'Sam checking', owner: 'Sam Carter', cents: 1000 },
        { op: 'account.add', id: 'robin-checking', name: 'Robin checking', owner: 'Robin Hale', cents: 0 },
        { op: 'scene.set', location: 'Brass Tap' },
        ...ops,
    ] },
}, world));
const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); };

test('a weekly job pays its shifts on Friday at 17:00', () => {
    const s = base();
    ok(s, { op: 'job.take', job: 'dock-temp', who: 'Sam Carter' });
    ok(s, { op: 'job.shift', job: 'dock-temp', who: 'Sam' });
    ok(s, { op: 'job.shift', job: 'dock-temp', who: 'Sam', hours: 4 });
    assert.equal(s.accounts['sam-checking'].cents, 1000, 'nothing until payday');
    assert.match(renderPrompt(s, { budget: 8000, recentText: '' }).text, /Sam Carter: Dock temp at Hiring Desk, \$20\/h.*2 shifts so far, \$240 due on Friday's payday/);
    ok(s, { op: 'clock.set', time: '2026-10-09T16:00' }, 'user');
    assert.equal(s.accounts['sam-checking'].cents, 1000);
    ok(s, { op: 'clock.advance', minutes: 120 });
    assert.equal(s.accounts['sam-checking'].cents, 1000 + 24000);
    assert.equal(s.ledger.at(-1).at, '2026-10-09T17:00:00');
    assert.equal(applyOp(s, { op: 'job.shift', job: 'dock-temp', who: 'Robin Hale' }, { src: 'model' }).ok, false, 'not hired');
});

test('a job that pays per shift pays at once; leaving pays what is owed', () => {
    const s = base([{ op: 'job.add', id: 'bar', title: 'Bar back', place: 'Brass Tap', payCents: 1800, shiftHours: 5 }]);
    ok(s, { op: 'job.take', job: 'bar', who: 'Robin' });
    ok(s, { op: 'job.shift', job: 'bar', who: 'Robin' });
    assert.equal(s.accounts['robin-checking'].cents, 9000);
    ok(s, { op: 'job.leave', job: 'bar', who: 'Robin' });
    assert.equal(s.employment['robin-hale'].length, 0);
});

test('venue prices, the jobs board and typical prices show when they matter', () => {
    const s = base();
    ok(s, { op: 'venue.offer', place: 'Brass Tap', item: 'Pint', cents: 800 });
    ok(s, { op: 'venue.set', place: 'Brass Tap', priceLevel: '$$' });
    ok(s, { op: 'clock.set', time: '2026-10-05T18:00' }, 'user');
    const quiet = renderPrompt(s, { budget: 8000, recentText: 'nice evening' }).text;
    assert.match(quiet, /Here — Brass Tap \(Dockside\): .*prices: price level \$\$; Pint \$8/);
    assert.doesNotMatch(quiet, /Jobs going/);
    const talk = renderPrompt(s, { budget: 8000, recentText: 'I need a job, the rent is due' }).text;
    assert.match(talk, /Jobs going in Harbor Town:\n- Dock temp at Hiring Desk: \$20\/h, 8 h shifts, weekdays, call in by 8 AM/);
    assert.match(talk, /Typical prices:\n- Rent, two-bedroom in Dockside: \$2500\/month/);
});

test('prices, jobs and who a resident works for are shared with the world', () => {
    const s0 = base([{ op: 'job.add', id: 'bar', title: 'Bar back', place: 'Brass Tap', payCents: 1800 }]);
    const chat = [{ is_user: true, name: 'P', mes: 'hi' }, { is_user: false, name: 'N', mes: 'Robin gets the bar job; pints are $8.' }];
    const turns = { [messageKey(chat[1])]: { tracked: true, ops: [
        { op: 'venue.offer', place: 'Brass Tap', item: 'Pint', cents: 800, src: 'model' },
        { op: 'job.take', job: 'bar', who: 'Robin Hale', src: 'model' },
        { op: 'job.take', job: 'dock-temp', who: 'Sam Carter', src: 'model' },
    ] } };
    const shared = derive(s0, chat, turns).rows.flatMap(r => r.world ?? []);
    assert.deepEqual(shared.map(x => x.text), ['Brass Tap: Pint $8.00', 'Robin Hale starts as Bar back at Brass Tap']);
});
