// v0.99.80: arriving at a known place puts it and its staff in the reply's prompt; staff on shift
// come with their looks; a bared person with no grooming on record, and someone out at a business
// in only sleepwear or underwear, are flagged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, composeCampaign, CAMPAIGN_FORMAT, WORLD_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt, arrivingAt, groomingKnown, underdressedOut } from '../src/render.js';

const world = {
    format: WORLD_FORMAT, id: 'harbor-town', title: 'Harbor Town', version: '1.0.0',
    start: { ops: [
        { op: 'place.add', name: 'Harbor Town', kind: 'city' },
        { op: 'place.add', name: 'Dockside', parent: 'Harbor Town', kind: 'district' },
        { op: 'place.add', name: 'Harbor View', parent: 'Dockside', kind: 'apartment' },
        { op: 'place.add', name: 'Kitchen', parent: 'Harbor View', kind: 'room' },
        { op: 'place.add', name: 'Copper Ring Studio', parent: 'Dockside', kind: 'studio', hours: '11–19 Tue–Sat' },
        { op: 'place.set', place: 'Copper Ring Studio', detail: 'Cream walls, a brass counter and a lit gold case.' },
        { op: 'resident.add', name: 'Alex Moore', age: 47, job: 'piercer', look: 'silver crop, gold glasses', manner: 'calm', work: 'Copper Ring Studio', routine: [{ days: 'tue-sat', from: '11:00', to: '19:00', place: 'Copper Ring Studio', doing: 'piercing' }] },
    ] },
};
const story = () => buildBase(composeCampaign({
    format: CAMPAIGN_FORMAT, id: 'story', title: 'Story', version: '1.0.0', world: { id: 'harbor-town' },
    start: { time: '2026-10-10T11:30', ops: [ // a Saturday
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Kitchen' },
        { op: 'char.add', name: 'Robin Hale', location: 'Kitchen' },
    ] },
}, world));
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); };

test('a message going to a known place brings the place and its staff into that reply', () => {
    const s = story();
    assert.equal(arrivingAt(s, 'We step inside Copper Ring Studio at the booked time')?.name, 'Copper Ring Studio');
    assert.equal(arrivingAt(s, 'Copper Ring Studio has good reviews'), null); // named, not gone to
    const p = renderPrompt(s, { budget: 8000, latestText: '*we head over to Copper Ring Studio*' }).text;
    assert.match(p, /Where the player's message takes them/);
    assert.match(p, /Cream walls, a brass counter/);
    assert.match(p, /Alex Moore \(piercer\), now piercing\. 47\. Looks: silver crop, gold glasses/);
    // Already there: nothing to arrive at, and the staff show as who works here.
    ok(s, { op: 'scene.set', location: 'Copper Ring Studio' });
    ok(s, { op: 'char.move', char: 'Sam Carter', to: 'Copper Ring Studio' });
    assert.equal(arrivingAt(s, 'we walk into Copper Ring Studio'), null);
    const q = renderPrompt(s, { budget: 8000 }).text;
    assert.match(q, /do not invent other staff[\s\S]*Alex Moore \(piercer\) is usually here at this time: piercing\. 47\. Looks: silver crop/);
});

test('bared with no grooming on record says so; a record or fact clears it', () => {
    const s = story();
    ok(s, { op: 'item.add', name: 'Gray T-shirt', kind: 'garment', wornBy: 'Robin Hale' });
    assert.equal(groomingKnown(s, 'robin-hale'), false);
    assert.match(renderPrompt(s, { budget: 8000 }).text, /Robin Hale: .*grooming: not on record/);
    ok(s, { op: 'trait.set', who: 'Robin Hale', group: 'Grooming', name: 'now', value: 'neatly trimmed' });
    assert.equal(groomingKnown(s, 'robin-hale'), true);
    assert.doesNotMatch(renderPrompt(s, { budget: 8000 }).text, /grooming: not on record/);
});

test('out at a business in only sleepwear or underwear is flagged, unless street clothes came off there', () => {
    const s = story();
    ok(s, { op: 'item.add', name: 'Gray pajama shorts', kind: 'sleepwear', wornBy: 'Robin Hale' });
    ok(s, { op: 'item.add', name: 'Navy sleep tee', kind: 'sleepwear', wornBy: 'Robin Hale' });
    assert.equal(underdressedOut(s, 'robin-hale'), null); // at home: fine
    ok(s, { op: 'char.move', char: 'Robin Hale', to: 'Copper Ring Studio' });
    assert.deepEqual(underdressedOut(s, 'robin-hale'), ['Gray pajama shorts', 'Navy sleep tee']);
    ok(s, { op: 'item.move', item: 'gray-pajama-shorts', at: 'Kitchen' });
    ok(s, { op: 'item.move', item: 'navy-sleep-tee', at: 'Kitchen' });
    ok(s, { op: 'item.add', name: 'Cream sweater', kind: 'garment', wornBy: 'Robin Hale' });
    ok(s, { op: 'item.add', name: 'Black lace briefs', kind: 'underwear', wornBy: 'Robin Hale' });
    assert.ok(underdressedOut(s, 'robin-hale')); // a sweater and briefs: no trousers
    ok(s, { op: 'item.add', name: 'Dark jeans', kind: 'garment', owner: 'Robin Hale', at: 'Copper Ring Studio' });
    assert.equal(underdressedOut(s, 'robin-hale'), null); // jeans off on the table
});

test('v0.99.81: an activity older than the latest change of position is marked as maybe over; an old scene summary shows its time', () => {
    const s = story();
    ok(s, { op: 'scene.set', location: 'Kitchen', summary: 'Robin is being examined on the table' });
    ok(s, { op: 'char.set', char: 'Robin Hale', posture: 'lying on the table', activity: 'being examined' }, 'model');
    ok(s, { op: 'clock.advance', minutes: 3 });
    ok(s, { op: 'char.set', char: 'Robin Hale', posture: 'standing off the table, holding boots' }, 'model');
    const p = renderPrompt(s, { budget: 8000 }).text;
    assert.match(p, /posture: standing off the table, holding boots; earlier, before that change of position: being examined \(may be over/);
    assert.doesNotMatch(p, /Scene \(as of/);
    ok(s, { op: 'clock.advance', minutes: 12 });
    assert.match(renderPrompt(s, { budget: 8000 }).text, /Scene \(as of 11:30 AM; things have moved on since\): Robin is being examined/);
    ok(s, { op: 'char.set', char: 'Robin Hale', activity: 'writing in a notebook' }, 'model');
    assert.match(renderPrompt(s, { budget: 8000 }).text, /doing: writing in a notebook/);
});
