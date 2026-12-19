// v0.20.0: body details in view, outfit changes, upkeep over time skips, put-down,
// stale looks, button de-duplication and the card table.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { gazeAt, inViewLines, layerOf, sceneFocus, physicalLines } from '../src/state/physical.js';
import { screen } from '../src/extract.js';
import { compare, describe, playHand, score5 } from '../src/state/games.js';

function world(extra = []) {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'tune', title: 'Tune', version: '1.0.0',
        start: { time: '2026-10-05T18:00', ops: [
            { op: 'place.add', name: 'Flat' },
            { op: 'place.add', name: 'Bedroom', parent: 'Flat', kind: 'room', detail: 'Bed, nightstand, lamp' },
            { op: 'place.add', name: 'Kitchen', parent: 'Flat', kind: 'room' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Bedroom' },
            { op: 'char.add', name: 'Robin Hale', location: 'Bedroom' },
            { op: 'scene.set', location: 'Bedroom' },
            { op: 'meter.define', id: 'bladder', name: 'Bladder', rest: 100, decayPerHour: 9 },
            { op: 'meter.define', id: 'thirst', name: 'Thirst', rest: 100, decayPerHour: 7 },
            { op: 'meter.define', id: 'energy', name: 'Energy', rest: 0, decayPerHour: 4 },
            { op: 'meter.set', owner: 'Sam Carter', meter: 'bladder', value: 30 },
            { op: 'meter.set', owner: 'Robin Hale', meter: 'bladder', value: 30 },
            { op: 'meter.set', owner: 'Sam Carter', meter: 'thirst', value: 30 },
            { op: 'meter.set', owner: 'Sam Carter', meter: 'energy', value: 40 },
            { op: 'fact.add', text: 'Robin Hale — Piercing: a small silver hoop below the navel', knownBy: ['Robin Hale'], tags: ['body'], about: 'Robin Hale', zone: 'hips' },
            { op: 'trait.set', who: 'Sam Carter', group: 'Grooming', name: 'now', value: 'short trimmed', zone: 'hips' },
            { op: 'item.add', name: 'Grey T-shirt', kind: 'garment', wornBy: 'Robin Hale' },
            { op: 'item.add', name: 'Black briefs', kind: 'garment', wornBy: 'Robin Hale' },
            { op: 'item.add', name: 'Blue jeans', kind: 'garment', wornBy: 'Sam Carter' },
            ...extra,
        ] },
    });
}
const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };

test('body details stay in view while the area is bare, for the player too', () => {
    const s = world();
    assert.deepEqual(inViewLines(s), []);
    ok(s, { op: 'item.move', item: 'Black briefs', at: 'Bedroom' });
    ok(s, { op: 'item.move', item: 'Blue jeans', at: 'Bedroom' });
    const lines = inViewLines(s);
    assert.ok(lines.some(l => /^Robin \(.*hips.*\): .*silver hoop/.test(l)), lines.join('\n'));
    assert.ok(lines.some(l => /^Sam .*Grooming \(now\): short trimmed/.test(l)), lines.join('\n'));
    // An hour later it is still there, not only in the first ten minutes.
    ok(s, { op: 'clock.advance', minutes: 60 });
    assert.match(renderPrompt(s, { budget: 20000 }).text, /In view right now[\s\S]*silver hoop/);
    // The campaign sets where a trait shows; the tracker cannot.
    assert.equal(applyOp(s, { op: 'trait.set', who: 'Robin', group: 'G', name: 'x', value: 'y', zone: 'hips' }, { src: 'model' }).ok, false);
});

test('oral sex and intercourse bare the hips, and the prompt asks for concrete bodies', () => {
    const s = world();
    ok(s, { op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'oral' });
    const briefs = Object.values(s.items).find(i => i.name === 'Black briefs');
    assert.deepEqual(briefs.holder, { type: 'place', ref: 'bedroom' });
    const text = renderPrompt(s, { budget: 20000 }).text;
    assert.match(text, /Sex is happening\. Write the bodies concretely/);
    assert.match(text, /silver hoop/);
});

test('changing outfits takes off what is replaced, and dressing takes off a towel', () => {
    const s = world([{ op: 'item.add', name: 'Bath towel', kind: 'garment', wornBy: 'Sam Carter' }]);
    assert.equal(layerOf({ name: 'Green lace bra' }), 'bra');
    assert.equal(layerOf({ name: 'Midnight-blue mid-rise lace bikini briefs' }), 'under');
    ok(s, { op: 'item.add', name: 'Green lace briefs', kind: 'garment', wornBy: 'Robin Hale' });
    const worn = who => Object.values(s.items).filter(i => i.holder?.type === 'worn' && i.holder.ref === who).map(i => i.name).sort();
    assert.deepEqual(worn('robin-hale'), ['Green lace briefs', 'Grey T-shirt']);
    assert.equal(s.items[Object.keys(s.items).find(k => s.items[k].name === 'Black briefs')].holder.ref, 'bedroom');
    ok(s, { op: 'item.add', name: 'Charcoal T-shirt', kind: 'garment', wornBy: 'Sam Carter' });
    assert.deepEqual(worn('sam-carter'), ['Blue jeans', 'Charcoal T-shirt']);
    // Hand edits may layer freely.
    ok(s, { op: 'item.add', name: 'Spare T-shirt', kind: 'garment', wornBy: 'Sam Carter' }, 'user');
    assert.equal(worn('sam-carter').length, 3);
});

test('a time skip takes care of ordinary needs, and a night is sleep', () => {
    const s = world([{ op: 'upkeep.config', rules: [
        { meter: 'bladder', after: 45, above: 50, set: 10, text: 'used the bathroom' },
        { meter: 'thirst', after: 60, above: 50, set: 20, text: 'had something to drink' },
    ], sleep: { after: 300, set: { energy: 100 }, text: 'slept' } }]);
    ok(s, { op: 'clock.advance', minutes: 20 });
    ok(s, { op: 'clock.advance', minutes: 20 });
    assert.ok(s.meters['sam-carter'].bladder > 35, 'short steps are not a skip');
    ok(s, { op: 'clock.advance', minutes: 240 });
    assert.equal(s.meters['sam-carter'].bladder, 10);
    assert.equal(s.meters['sam-carter'].thirst, 20);
    assert.match(renderPrompt(s, { budget: 20000 }).text, /During the time skip .*used the bathroom/);
    ok(s, { op: 'clock.advance', minutes: 9 * 60 }); // 22:40 → 07:40
    assert.equal(s.meters['sam-carter'].energy, 100);
    assert.match(s.offscreen.text, /slept/);
});

test('cups get put down, phones stay; tracker looks fade; wardrobes stay out of the room list', () => {
    const s = world([
        { op: 'item.add', name: 'Mug of tea', carriedBy: 'Robin Hale' },
        { op: 'item.add', name: "Robin's phone", carriedBy: 'Robin Hale' },
        ...Array.from({ length: 30 }, (_, i) => ({ op: 'item.add', name: `Stored shirt ${i}`, kind: 'garment', at: 'Bedroom' })),
    ]);
    ok(s, { op: 'char.set', char: 'Robin', appearance: 'towel wrapped around her' });
    ok(s, { op: 'clock.advance', minutes: 45 });
    const mug = Object.values(s.items).find(i => i.name === 'Mug of tea');
    assert.deepEqual(mug.holder, { type: 'place', ref: 'bedroom' });
    assert.equal(Object.values(s.items).find(i => i.name === "Robin's phone").holder.type, 'carried');
    let text = renderPrompt(s, { budget: 20000 }).text;
    assert.match(text, /towel wrapped around her/);
    assert.match(text, /plus 30 clothes and accessories put away/);
    assert.match(text, /In this room: Bed, nightstand, lamp/);
    ok(s, { op: 'clock.advance', minutes: 120 });
    text = renderPrompt(s, { budget: 20000 }).text;
    assert.doesNotMatch(text, /towel wrapped around her/);
    ok(s, { op: 'char.move', char: 'Robin', to: 'Kitchen' });
    assert.match(renderPrompt(s, { budget: 20000 }).text, /Robin Hale: Kitchen \(same home, another room/);
});

test('the tracker does not repeat a meter change a button already recorded', () => {
    const s = world();
    const already = [{ op: 'meter.add', owner: 'sam-carter', meter: 'alcohol', delta: 1 }];
    const { keep } = screen([
        { op: 'meter.add', owner: 'Sam Carter', meter: 'alcohol', delta: 1 },
        { op: 'meter.add', owner: 'Sam Carter', meter: 'alcohol', delta: 1 },
        { op: 'clock.advance', minutes: 2 },
    ], { already, state: s });
    assert.equal(keep.filter(o => o.op === 'meter.add').length, 1);
});

test('poker hands are scored and compared correctly', () => {
    const sc = h => score5(h.split(' '));
    assert.equal(describe(sc('A♠ K♠ Q♠ J♠ T♠')), 'a royal flush');
    assert.equal(describe(sc('5♠ 4♥ 3♦ 2♣ A♠')), 'a straight, five high');
    assert.equal(describe(sc('Q♥ Q♣ 8♦ 8♠ A♥')), 'two pair, queens and eights');
    assert.equal(describe(sc('6♥ 6♣ 6♦ 9♠ 9♥')), 'a full house, sixes over nines');
    assert.ok(compare(sc('Q♥ Q♣ 8♦ 8♠ A♥'), sc('Q♦ Q♠ 8♥ 8♣ K♥')) > 0, 'kicker decides');
    assert.ok(compare(sc('2♥ 2♣ 3♦ 4♠ 5♥'), sc('A♦ K♠ Q♥ J♣ 9♥')) > 0, 'a pair beats ace high');
});

test('a dealt hand is fair, fixed and recorded; the tracker cannot record one', () => {
    let i = 0;
    const seq = [7, 3, 11, 0, 5, 2, 9, 1, 4, 6, 8, 10, 12, 13, 14, 15];
    const rand = n => seq[i++ % seq.length] % n;
    const players = [{ id: 'sam-carter', name: 'Sam Carter' }, { id: 'robin-hale', name: 'Robin Hale' }];
    for (const g of ['draw', 'holdem', 'high-card', 'dice']) {
        const r = playHand(g, players, rand);
        assert.ok(r.winners.length >= 1 && r.summary.includes('Sam') && r.summary.includes('Robin'), r.summary);
    }
    const s = world();
    const r = playHand('draw', players, rand);
    ok(s, { op: 'game.hand', game: 'draw', summary: r.summary, winners: r.winners, stake: 'a shot' }, 'action');
    assert.equal(applyOp(s, { op: 'game.hand', game: 'draw', summary: 'x', winners: ['Sam'] }, { src: 'model' }).ok, false);
    const text = renderPrompt(s, { budget: 20000 }).text;
    assert.match(text, /Last hand \(dealt fairly, fixed/);
    assert.match(text, /Hands won tonight so far/);
    ok(s, { op: 'clock.advance', minutes: 30 });
    assert.doesNotMatch(renderPrompt(s, { budget: 20000 }).text, /Last hand/);
});

test('during sex the scene block goes in the style slot, arousal holds, and old activity is dated', async () => {
    const { sceneFocus, physicalLines } = await import('../src/state/physical.js');
    const s = world([{ op: 'meter.define', id: 'arousal', name: 'Arousal', rest: 0, decayPerHour: 35, holdDuring: ['oral', 'intercourse'] },
        { op: 'meter.set', owner: 'Robin Hale', meter: 'arousal', value: 60 },
        { op: 'physical.config', intimateNote: 'Write it explicitly.' }]);
    ok(s, { op: 'char.set', char: 'Sam', activity: 'going down on Robin' });
    ok(s, { op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'oral' });
    ok(s, { op: 'clock.advance', minutes: 8 });
    assert.equal(s.meters['robin-hale'].arousal, 60, 'arousal holds during oral');
    const block = sceneFocus(s, physicalLines(s), { style: { max: 350 }, notes: ['Robin is wet.', 'Rent is due.'] });
    assert.match(block, /^\[This scene\]\nSex is happening now\.\nWrite it explicitly\./);
    assert.match(block, /at least 350 words/);
    assert.match(block, /- Robin is wet\./);
    assert.doesNotMatch(block, /Rent/);
    assert.match(block, /silver hoop/);
    assert.match(renderPrompt(s, { budget: 20000 }).text, /doing: going down on Robin \(as of 6:00 PM; may have changed since\)/);
});

test('showering undresses, cleaning the sheets clears a mark left on the room, and waking lands in the morning', async () => {
    const { morningSync } = await import('../src/extract.js');
    const s = world([{ op: 'item.add', name: 'Gold earrings', kind: 'garment', wornBy: 'Robin Hale' }]);
    ok(s, { op: 'wear.off', who: 'Robin', keep: ['earrings'] });
    const worn = Object.values(s.items).filter(i => i.holder?.type === 'worn' && i.holder.ref === 'robin-hale').map(i => i.name);
    assert.deepEqual(worn, ['Gold earrings']);
    ok(s, { op: 'mark.add', on: "Robin's bed sheets", what: 'wet' });
    assert.equal(Object.values(s.marks).length, 1);
    ok(s, { op: 'item.add', name: 'Bed sheets', at: 'Kitchen' });
    ok(s, { op: 'mark.clear', on: 'Bed sheets' });
    assert.equal(Object.values(s.marks).length, 0);
    // 18:00 + 8 h = 02:00: they woke, so it becomes 7:30 the next morning.
    const r = morningSync(s, [{ op: 'clock.advance', minutes: 480 }], 'Robin wakes first, and the light is thin.');
    assert.deepEqual(r.ops[0], { op: 'clock.set', time: '2026-10-06T07:30:00' });
    assert.equal(morningSync(s, [{ op: 'clock.advance', minutes: 30 }], 'tomorrow morning').ops[0].op, 'clock.advance');
});

test('the tracker drops meter changes a happening already makes, and a declared couple may skip steps', () => {
    const s = world([
        { op: 'milestone.config', track: ['best friends', 'attraction recognized', 'considering dating', 'relationship established'] },
        { op: 'rel.status', between: ['Sam', 'Robin'], status: 'best friends', since: null },
    ]);
    s.macroDefs = [{ id: 'orgasm', describe: 'x', ops: [{ op: 'meter.set', owner: '{{who}}', meter: 'arousal', value: 15 }] }];
    const { keep, dropped } = screen([{ op: 'macro', id: 'orgasm', who: 'Robin' }, { op: 'meter.add', owner: 'Robin Hale', meter: 'arousal', delta: -30 }], { state: s });
    assert.equal(keep.length, 1);
    assert.match(dropped[0].reason, /already changes this meter/);
    assert.equal(applyOp(s, { op: 'rel.status', between: ['Sam', 'Robin'], status: 'relationship established', because: 'they said so' }, { src: 'model' }).ok, false);
    ok(s, { op: 'rel.status', between: ['Sam', 'Robin'], status: 'relationship established', because: '"We are a couple now"', declared: true });
});

test('naked by description, seen from behind, and a close look gets its details', () => {
    const s = world();
    ok(s, { op: 'item.add', name: 'Gold studs', kind: 'garment', detail: 'earrings', wornBy: 'Robin Hale' }, 'user');
    ok(s, { op: 'scene.set', summary: 'Sam follows the trail and finds Robin naked on the bed' });
    const worn = Object.values(s.items).filter(i => i.holder?.type === 'worn' && i.holder.ref === 'robin-hale').map(i => i.name);
    assert.deepEqual(worn, ['Gold studs'], 'clothes off, jewelry kept');
    ok(s, { op: 'char.set', char: 'Sam Carter', posture: 'half naked, shirt open' });
    assert.ok(Object.values(s.items).some(i => i.name === 'Blue jeans' && i.holder.type === 'worn'), 'half naked is not naked');
    ok(s, { op: 'pos.set', who: 'Robin Hale', pose: 'lying down', legs: 'tucked', facing: 'away', to: 'Sam Carter', distance: 'near' });
    assert.match(inViewLines(s).join('\n'), /Robin \([^)]*hips[^)]*\): .*silver hoop/, 'hips show from behind when lying with legs drawn up');
    ok(s, { op: 'pos.set', who: 'Robin Hale', pose: 'standing', legs: 'uncrossed', facing: 'away', to: 'Sam Carter' });
    assert.doesNotMatch(inViewLines(s).join('\n'), /silver hoop/, 'standing turned away hides them');
    ok(s, { op: 'pos.set', who: 'Robin Hale', pose: 'lying down', legs: 'spread', facing: 'away', to: 'Sam Carter' });
    const gaze = gazeAt(s, '*I lead the camera up her leg and see her pussy between her legs*');
    assert.deepEqual(gaze, [{ who: 'robin-hale', zone: 'hips' }]);
    const block = sceneFocus(s, physicalLines(s), { gaze });
    assert.match(block, /\[This scene\]\nSam is looking.*Robin's bare sex[\s\S]*silver hoop/);
    // Known nakedness goes stale: hours later, with nothing worn, clothing is unknown again.
    ok(s, { op: 'clock.advance', minutes: 5 * 60 });
    assert.equal(inViewLines(s).join('\n').includes('silver hoop'), false);
});
