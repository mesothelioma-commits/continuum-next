// Outfits pack (v0.99.37): who needs an outfit, the prompt, the parse, the picks, and the story replacing them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { checkPack, withChatPacks } from '../src/packs.js';
import { wearModel } from '../src/dashboard.js';
import { closetOf, onlyPicked, outfitCandidates, outfitOps, outfitPrompt, parseOutfits, shownOps } from '../src/state/outfits.js';

const pack = JSON.parse(readFileSync(new URL('../packs/outfits.pack.json', import.meta.url), 'utf8'));

function base(on = true, options = {}) {
    const b = buildBase({
        format: CAMPAIGN_FORMAT, id: 'outfit', title: 'O', version: '1.0.0',
        start: { time: '2026-10-10T08:00', ops: [
            { op: 'place.add', name: 'Harbor View' },
            { op: 'place.add', name: 'Living room', parent: 'Harbor View', kind: 'room' },
            { op: 'place.add', name: 'Robin\u2019s bedroom', parent: 'Harbor View', kind: 'room' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Living room', description: 'Sam wears band tees and jeans.' },
            { op: 'char.add', name: 'Robin Hale', location: 'Living room', description: 'Robin, a photographer who loves lingerie and wears it under everything.' },
            { op: 'item.add', name: 'Red lace bralette', kind: 'lingerie', owner: 'Robin Hale', at: 'Robin\u2019s bedroom' },
            { op: 'item.add', name: 'Gray oversized hoodie', kind: 'clothing', owner: 'Robin Hale', at: 'Robin\u2019s bedroom' },
            { op: 'scene.set', location: 'Living room' },
            { op: 'event.add', title: 'Gym session', at: '2026-10-10T10:00' },
        ] },
    });
    return on ? withChatPacks(b, { outfits: { on: true, pack, options } }, (st, op) => applyOp(st, op, { src: 'campaign' })) : b;
}
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); return r; };

test('the pack is valid; off, nobody is a candidate; on, everyone here with unknown clothes is', () => {
    assert.deepEqual(checkPack(pack), []);
    assert.deepEqual(outfitCandidates(base(false)), []);
    const s = base();
    assert.equal(s.outfitConf.on, true);
    assert.deepEqual(outfitCandidates(s).sort(), ['robin-hale', 'sam-carter']);
    assert.equal(base(true, { auto: false }).outfitConf.auto, false);
    // Someone known naked is not dressed.
    ok(s, { op: 'outfit.pick', who: 'Sam Carter', naked: true });
    assert.deepEqual(outfitCandidates(s), ['robin-hale']);
    assert.equal(wearModel(s, 'sam-carter').state, 'naked');
});

test('the prompt carries the description, the closet, the plans and the latest lines; the answer parses', () => {
    const s = base();
    const { systemPrompt, prompt } = outfitPrompt(s, ['robin-hale', 'sam-carter'], { texts: ['Robin stretches on the couch.'] });
    assert.match(systemPrompt, /Name \| piece \| id or -/);
    assert.match(prompt, /loves lingerie/);
    assert.match(prompt, /\[red-lace-bralette\] Red lace bralette/);
    assert.match(prompt, /10:00 AM: Gym session/);
    assert.match(prompt, /Robin stretches on the couch/);
    assert.deepEqual(closetOf(s, 'sam-carter'), []);
    const picks = parseOutfits(s, ['robin-hale', 'sam-carter'], 'Robin | Red lace bralette | red-lace-bralette\nRobin Hale | Black yoga leggings | -\n**Sam Carter** | Faded band tee | -\nSam | Gray boxer briefs | -\nMorgan | Coat | -');
    assert.deepEqual(picks['robin-hale'].wear, [{ item: 'red-lace-bralette' }, { name: 'Black yoga leggings' }]);
    assert.deepEqual(picks['sam-carter'].wear, [{ name: 'Faded band tee' }, { name: 'Gray boxer briefs' }]);
    assert.deepEqual(parseOutfits(s, ['sam-carter'], 'Sam | naked'), { 'sam-carter': { naked: true } });
    assert.deepEqual(outfitOps(s, ['robin-hale', 'sam-carter'], { 'robin-hale': picks['robin-hale'] }).map(o => o.op), ['outfit.pick', 'outfit.tried']);
});

test('a pick dresses them from the closet, shows as picked, and is not asked about again', () => {
    const s = base();
    ok(s, { op: 'outfit.pick', who: 'Robin Hale', wear: [{ item: 'red-lace-bralette' }, { name: 'Black yoga leggings' }] });
    assert.equal(s.items['red-lace-bralette'].holder.ref, 'robin-hale');
    assert.deepEqual(outfitCandidates(s), ['sam-carter']);
    const w = wearModel(s, 'robin-hale');
    assert.equal(w.state, 'dressed');
    assert.ok(w.worn.every(x => x.picked));
    assert.match(renderPrompt(s, { budget: 20000 }).text, /Black yoga leggings \[picked, not yet described\].*a different outfit the story gives instead replaces them/);
    // Without replace, someone dressed is left alone; the model may never pick.
    assert.equal(applyOp(s, { op: 'outfit.pick', who: 'Robin Hale', wear: [{ name: 'Blue dress' }] }, { src: 'user' }).ok, false);
    assert.equal(applyOp(s, { op: 'outfit.pick', who: 'Sam Carter', wear: [{ name: 'Blue dress' }] }, { src: 'model' }).ok, false);
});

test('the story replaces a pick over the same part of the body; a closet piece goes back, a made-up one away', () => {
    const s = base();
    ok(s, { op: 'outfit.pick', who: 'Robin Hale', wear: [{ item: 'red-lace-bralette' }, { name: 'Black yoga leggings' }] });
    ok(s, { op: 'item.add', name: 'Denim cutoff shorts', wornBy: 'Robin Hale' }, 'model');
    assert.equal(s.items['black-yoga-leggings'], undefined);
    assert.equal(s.items['red-lace-bralette'].holder.ref, 'robin-hale');
    ok(s, { op: 'item.add', name: 'White sports bra', wornBy: 'Robin Hale' }, 'model');
    assert.equal(s.items['red-lace-bralette'].holder.type, 'place');
    assert.equal(s.items['red-lace-bralette'].picked, undefined);
    assert.ok(closetOf(s, 'robin-hale').some(i => i.id === 'red-lace-bralette'));
    assert.equal(onlyPicked(s, 'robin-hale'), false);
});

test('a reply that names a picked piece makes it the story\u2019s own; re-picking by hand replaces picks', () => {
    const s = base();
    ok(s, { op: 'outfit.pick', who: 'Robin Hale', wear: [{ item: 'gray-oversized-hoodie' }, { name: 'Black yoga leggings' }] });
    const shown = shownOps(s, 'Robin tugs the hoodie down over her knees.');
    assert.deepEqual(shown, [{ op: 'outfit.shown', item: 'gray-oversized-hoodie' }]);
    ok(s, shown[0], 'model');
    assert.equal(s.items['gray-oversized-hoodie'].picked, undefined);
    ok(s, { op: 'outfit.pick', who: 'Robin Hale', replace: true, wear: [{ name: 'Green sundress' }] });
    assert.equal(s.items['black-yoga-leggings'], undefined);
    assert.equal(s.items['gray-oversized-hoodie'].holder.type, 'place');
    assert.equal(s.items['green-sundress'].holder.ref, 'robin-hale');
});

test('no outfit is picked on its own while sex is happening; jewelry is never a pick; re-picking takes picked jewelry too', () => {
    const s = base();
    assert.deepEqual(outfitCandidates(s, { texts: ['Sam kisses Robin.', 'Robin laughs at the coffee machine.'] }).length, 2);
    assert.deepEqual(outfitCandidates(s, { texts: ['Sam licks her clit slowly.', 'Robin arches off the bed.'] }), []);
    const picks = parseOutfits(s, ['robin-hale'], 'Robin | Gold belly chain | -\nRobin | Yellow gold barbell, Christina piercing | -\nRobin | Oversized sleep shirt (hiked up) | -');
    assert.deepEqual(picks['robin-hale'].wear, [{ name: 'Oversized sleep shirt' }]);
    ok(s, { op: 'outfit.pick', who: 'Robin Hale', wear: [{ name: 'Green sundress' }, { name: 'Silver anklet' }] });
    ok(s, { op: 'outfit.pick', who: 'Robin Hale', replace: true, naked: true });
    assert.equal(s.items['silver-anklet'], undefined);
    assert.equal(wearModel(s, 'robin-hale').state, 'naked');
});
