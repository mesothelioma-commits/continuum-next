// v0.99.33: fixes from the ninth long-chat audit (places, scenes, deliveries, texts, fans, old plans).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT, tidyPlaces } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { screen } from '../src/extract.js';

function world(extra = []) {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'a9', title: 'A9', version: '1.0.0',
        start: { time: '2026-10-05T09:00', ops: [
            { op: 'place.add', name: 'Bayside', kind: 'city' },
            { op: 'place.add', name: 'Harbor District', kind: 'district', parent: 'Bayside' },
            { op: 'place.add', name: 'Harbor View', kind: 'apartment', parent: 'Harbor District' },
            { op: 'place.add', name: "Robin's bedroom", kind: 'room', parent: 'Harbor View' },
            { op: 'place.add', name: 'Kitchen', kind: 'room', parent: 'Harbor View' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: "Robin's bedroom" },
            { op: 'char.add', name: 'Robin Hale', location: "Robin's bedroom" },
            { op: 'scene.set', location: "Robin's bedroom" },
            ...extra,
        ] },
    });
}
const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };
const where = (s, id) => s.places[s.characters[id].location]?.name;

test('a restaurant named while the scene is a room at home goes in the town, not the home', () => {
    const s = world();
    ok(s, { op: 'scene.set', location: 'Harbor Grill' });
    const grill = Object.values(s.places).find(p => p.name === 'Harbor Grill');
    assert.equal(s.places[grill.parent].name, 'Bayside');
    ok(s, { op: 'scene.set', location: 'Harbor Grill patio' });
    assert.equal(s.places[Object.values(s.places).find(p => p.name === 'Harbor Grill patio').parent].name, 'Harbor Grill');
});

test('a spot in a known room is that room; a new room word stays in the home', () => {
    const s = world();
    ok(s, { op: 'char.move', char: 'Robin', to: "Robin's bedroom doorway" });
    assert.equal(where(s, 'robin-hale'), "Robin's bedroom");
    ok(s, { op: 'char.move', char: 'Robin', to: 'Guest bathroom' });
    assert.equal(s.places[s.places[s.characters['robin-hale'].location].parent].name, 'Harbor View');
});

test('moving the scene out of the home takes the player and the people with them', () => {
    const s = world();
    ok(s, { op: 'scene.set', location: 'Harbor Grill' });
    assert.equal(where(s, 'sam-carter'), 'Harbor Grill');
    assert.equal(where(s, 'robin-hale'), 'Harbor Grill');
    assert.match(renderPrompt(s, { budget: 20000 }).text, /Present:\n- Sam Carter[^\n]*\n- Robin Hale/);
});

test('moving the scene to another room takes everyone there; a reply can leave someone behind', () => {
    const s = world();
    ok(s, { op: 'scene.set', location: 'Kitchen' });
    assert.equal(where(s, 'sam-carter'), 'Kitchen');
    assert.equal(where(s, 'robin-hale'), 'Kitchen');
    ok(s, { op: 'scene.set', location: "Robin's bedroom" });
    ok(s, { op: 'char.move', char: 'Robin', to: 'Kitchen' });
    assert.equal(where(s, 'sam-carter'), "Robin's bedroom");
    assert.equal(where(s, 'robin-hale'), 'Kitchen');
});

test('a delivery waiting where the scene was is collected when the scene leaves', () => {
    const s = world([{ op: 'place.add', name: 'Harbor Grill', parent: 'Bayside' }]);
    ok(s, { op: 'scene.set', location: 'Harbor Grill' });
    ok(s, { op: 'order.add', items: ['Desserts to go'], from: 'Harbor Grill', arrives: 1, to: 'Harbor Grill' });
    ok(s, { op: 'clock.advance', minutes: 90 }, 'user');
    assert.equal(Object.values(s.orders)[0].status, 'arrived');
    ok(s, { op: 'scene.set', location: 'Kitchen' });
    assert.equal(Object.values(s.orders)[0].status, 'received');
    assert.doesNotMatch(renderPrompt(s, { budget: 20000 }).text, /Delivered and waiting/);
});

test('an old unread text on someone else\'s phone shows its day, and one days old is left out', () => {
    const s = world([{ op: 'char.add', name: 'Jo Park' }]);
    ok(s, { op: 'text.add', from: 'Jo Park', to: 'Robin Hale', text: 'Thursday confirmed' }, 'user');
    ok(s, { op: 'clock.advance', minutes: 26 * 60 }, 'user');
    assert.match(renderPrompt(s, { budget: 20000 }).text, /Unread text on Robin's phone from Jo Park \(Monday, October 5/);
    ok(s, { op: 'clock.advance', minutes: 24 * 60 }, 'user');
    assert.doesNotMatch(renderPrompt(s, { budget: 20000 }).text, /Thursday confirmed/);
});

test('tracking cannot add a second person for a fan who already is someone; replays still can', () => {
    const s = world([{ op: 'char.add', name: 'Jo Park' }]);
    s.characters['jo-park'].fan = { outlet: 'x', user: 'harbor_j22' };
    const add = { op: 'char.add', name: 'Jody', description: 'the fan harbor_j22, nervous' };
    const r = screen([add, { op: 'char.add', name: 'Lee', description: 'a waiter' }], { state: s });
    assert.deepEqual(r.keep.map(o => o.name), ['Lee']);
    assert.match(r.dropped[0].reason, /harbor_j22 is Jo Park/);
    assert.equal(applyOp(s, add, { src: 'model' }).ok, true);
});

test('a plan tied to a day that has passed is listed apart, and an old proposal says so', () => {
    const s = world();
    ok(s, { op: 'thread.add', title: 'Buy cuffs before tomorrow' });
    ok(s, { op: 'thread.add', title: 'Work out the marketing' });
    ok(s, { op: 'deal.propose', title: 'Lazy afternoon in', by: 'Robin', parties: ['Robin', 'Sam'] });
    ok(s, { op: 'clock.advance', minutes: 3 * 1440 }, 'user');
    const t = renderPrompt(s, { budget: 30000 }).text;
    assert.match(t, /Open threads:\n- Work out the marketing/);
    assert.match(t, /Plans whose day has passed[^\n]*\n- Buy cuffs before tomorrow/);
    assert.match(t, /OLD PROPOSAL[^\n]*: Lazy afternoon in/);
});

test('a place renamed by a campaign update keeps its id, and a copy made by name folds back', () => {
    const base = { places: {
        apt: { id: 'apt', name: 'Harbor View', parent: null, kind: 'apartment' },
        bathroom: { id: 'bathroom', name: 'Bathroom', parent: 'apt', kind: 'room' },
        'bathroom-0': { id: 'bathroom-0', name: "Sam's bathroom", parent: 'apt', kind: 'room', detail: 'Big shower' },
    }, characters: { r: { id: 'r', location: 'bathroom-0' } }, items: { towel: { holder: { type: 'place', ref: 'bathroom-0' } } }, scene: { location: 'bathroom-0' } };
    const fresh = { places: { apt: { id: 'apt', name: 'Harbor View' }, bathroom: { id: 'bathroom', name: "Sam's bathroom", parent: 'apt' } } };
    assert.deepEqual(tidyPlaces(base, fresh), ['bathroom-0']);
    assert.equal(base.places.bathroom.name, "Sam's bathroom");
    assert.equal(base.places.bathroom.detail, 'Big shower');
    assert.equal(base.places['bathroom-0'], undefined);
    assert.equal(base.characters.r.location, 'bathroom');
    assert.equal(base.items.towel.holder.ref, 'bathroom');
    assert.equal(base.scene.location, 'bathroom');
});

test('the prompt lists who is with the player even when only the player was moved', () => {
    const s = world();
    ok(s, { op: 'char.move', char: 'Sam Carter', to: 'Kitchen' });
    ok(s, { op: 'char.move', char: 'Robin Hale', to: 'Kitchen' });
    assert.equal(s.places[s.scene.location].name, "Robin's bedroom");
    assert.match(renderPrompt(s, { budget: 20000 }).text, /Location: Kitchen[\s\S]*Present:\n- Sam Carter[^\n]*\n- Robin Hale/);
});

test('someone the reply shows back within reach is moved to the player; a call from the other room is not', async () => {
    const { cameBack } = await import('../src/extract.js');
    const s = world();
    applyOp(s, { op: 'char.move', char: 'Robin', to: 'Kitchen' }, { src: 'model' });
    assert.deepEqual(cameBack(s, '*Robin leans in over his shoulder to read the screen.* "Hi."'), [{ op: 'char.move', char: 'Robin Hale', to: "Robin's bedroom" }]);
    assert.deepEqual(cameBack(s, '*Robin calls from the kitchen, laughing.* "Coming!"'), []);
    assert.deepEqual(cameBack(s, '*He looks at Robin, who leans against the counter.*'), []);
    applyOp(s, { op: 'char.add', name: 'Jo Park', location: 'Kitchen' }, { src: 'user' });
    assert.deepEqual(cameBack(s, '*Robin leans into Jo, giggling.*'), [], 'with company in the kitchen');
});
