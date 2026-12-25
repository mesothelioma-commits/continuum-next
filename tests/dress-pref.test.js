// v0.99.62: what someone chooses to wear at home is named when they dress there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { closetOf, dressingNote } from '../src/state/outfits.js';

const world = () => {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'dp', title: 'DP', version: '1.0.0', start: { time: '2026-11-07T13:10', ops: [
        { op: 'place.add', name: 'Harbor View', kind: 'apartment' },
        { op: 'place.add', name: 'Bedroom', parent: 'Harbor View', kind: 'room' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Bedroom' },
        { op: 'char.add', name: 'Robin Hale', location: 'Bedroom' },
        { op: 'scene.set', location: 'Bedroom' },
        ...Array.from({ length: 60 }, (_, i) => ({ op: 'item.add', name: `Gray cotton tee ${i}`, kind: 'garment', owner: 'Robin Hale', at: 'Bedroom' })),
        { op: 'item.add', name: 'Gray sports bra', kind: 'garment', owner: 'Robin Hale', at: 'Bedroom' },
        { op: 'item.add', name: 'Black stretch bike shorts', kind: 'garment', owner: 'Robin Hale', at: 'Bedroom' },
        { op: 'item.add', name: 'Black lace balconette bra', kind: 'garment', owner: 'Robin Hale', at: 'Bedroom' },
        { op: 'item.add', name: 'Black lace thong', kind: 'garment', owner: 'Robin Hale', at: 'Bedroom' },
        { op: 'item.add', name: 'Ivory silk robe', kind: 'garment', owner: 'Robin Hale', at: 'Bedroom' },
    ] } });
    return s;
};

test('v0.99.62: dressing at home names lingerie from her own drawers; heading out puts it underneath', () => {
    const s = world();
    assert.equal(dressingNote(s, 'We get dressed after the shower.'), '');
    assert.equal(applyOp(s, { op: 'outfit.prefer', who: 'Robin Hale', home: 'lingerie' }, { src: 'model' }).ok, false);
    const r = applyOp(s, { op: 'outfit.prefer', who: 'Robin Hale', home: 'lingerie', note: 'it makes her feel good' }, { src: 'user' });
    assert.ok(r.ok, r.reason);
    const n = dressingNote(s, 'We get dressed after the shower.');
    assert.match(n, /Robin is getting dressed at home, and lingerie is Robin's first pick at home \(it makes her feel good\)/);
    assert.match(n, /Black lace balconette bra, Black lace thong, Ivory silk robe/);
    assert.match(n, /Not bike shorts/);
    assert.doesNotMatch(n, /sports bra/);
    assert.match(dressingNote(s, 'We get dressed to go out to dinner.'), /lingerie goes underneath/);
    assert.equal(dressingNote(s, 'We watch the film.'), '');
    // The Outfits pack sees the lingerie among the 50 pieces it is shown.
    assert.ok(closetOf(s, 'robin-hale').slice(0, 3).every(i => /lace|robe/i.test(i.name)));
});
