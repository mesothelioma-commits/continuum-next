import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { directScene, imagineCommand, safe } from '../src/director.js';
import { offStory } from '../src/state/history.js';

function base(extra = []) {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'dir', title: 'D', version: '1.0.0',
        start: { time: '2026-10-05T21:30', ops: [
            { op: 'place.add', name: 'Harbor View 804', kind: 'apartment' },
            { op: 'place.add', name: 'Bedroom', parent: 'Harbor View 804', detail: 'Harbor View 804. Queen bed by the window. Light: Lamp' },
            { op: 'place.add', name: 'Kitchen', parent: 'Harbor View 804' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Bedroom', visual: '31-year-old man', posture: 'standing' },
            { op: 'char.add', name: 'Robin Hale', location: 'Bedroom', visual: '31-year-old woman', posture: 'sitting on the bed', mood: 'Amused', activity: 'Reading' },
            { op: 'char.add', name: 'Mara Quinn', location: 'Kitchen', visual: 'woman in her fifties' },
            { op: 'scene.set', location: 'Bedroom' },
            { op: 'weather.set', text: 'Light rain, 54°F' },
            { op: 'fact.add', text: 'Robin Hale — Hair: Long wavy honey-blonde hair.', tags: ['body'] },
            { op: 'fact.add', text: 'Robin Hale — Eye color: Blue', tags: ['body'] },
            { op: 'fact.add', text: 'Robin Hale — Tattoos and locations: Flower behind right shoulder. Matched inner thighs, left peonies, right roses. Gray, dusty rose.', tags: ['body'] },
            { op: 'fact.add', text: 'Robin Hale — Bra cup: DDD', tags: ['body'] },
            { op: 'fact.add', text: 'Sam Carter — Erect length: 8 in', tags: ['body'] },
            { op: 'fact.add', text: 'Sam Carter — Hair: Short brown hair.', tags: ['body'] },
            { op: 'item.add', name: 'Navy chiffon robe', kind: 'robe', wornBy: 'Robin' },
            { op: 'item.add', name: 'Lace bra', kind: 'bra', wornBy: 'Robin' },
            { op: 'item.add', name: 'Gold stud earrings', kind: 'jewelry', wornBy: 'Robin' },
            { op: 'item.add', name: 'Charcoal T-shirt', kind: 'shirt', wornBy: 'Sam' },
            { op: 'item.add', name: 'Joggers', kind: 'joggers', wornBy: 'Sam' },
            ...extra,
        ] },
    });
}
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, r.reason); return r; };

test('a scene shows who is in the room, their look and clothing, never private facts or other rooms', () => {
    const s = base();
    const r = directScene(s, { view: 'scene' });
    assert.match(r.prompt, /^two people, medium shot/);
    assert.match(r.prompt, /Robin: 31-year-old woman, long wavy honey-blonde hair, blue eyes/);
    assert.match(r.prompt, /wearing Navy chiffon robe/);
    assert.doesNotMatch(r.prompt, /Lace bra/, 'a bra under a closed robe is hidden');
    assert.match(r.prompt, /amused expression/);
    assert.match(r.prompt, /setting: bedroom, queen bed by the window/);
    assert.doesNotMatch(r.prompt, /Light: Lamp|Harbor View 804\./);
    assert.match(r.prompt, /\. night\./);
    assert.match(r.prompt, /weather outside: light rain/);
    assert.doesNotMatch(r.prompt, /DDD|8 in|Mara/);
    assert.equal(r.width, null);
    assert.deepEqual(r.warnings, []);
});

test('tattoos appear only where the shot and clothing leave them visible', () => {
    const s = base();
    assert.doesNotMatch(directScene(s, { view: 'scene' }).prompt, /tattoo/, 'robe covers the back and legs');
    ok(s, { op: 'item.move', item: 'Navy chiffon robe', nowhere: true });
    const wide = directScene(s, { view: 'wide' }).prompt;
    assert.match(wide, /tattoos: flower behind right shoulder; Matched inner thighs, left peonies, right roses; Gray, dusty rose/);
    const portrait = directScene(s, { view: 'portrait', focus: 'robin-hale' }).prompt;
    assert.doesNotMatch(portrait, /tattoo/, 'a front-on portrait shows neither the back nor the thighs');
});

test('views: point of view leaves the player out, portrait picks one person, room has nobody', () => {
    const s = base();
    const pov = directScene(s, { view: 'pov' });
    assert.deepEqual(pov.people, ['robin-hale']);
    assert.match(pov.prompt, /seen through Sam's eyes/);
    const por = directScene(s, { view: 'portrait' });
    assert.deepEqual(por.people, ['robin-hale']);
    assert.deepEqual([por.width, por.height], [832, 1216]);
    assert.equal(directScene(s, { view: 'portrait', focus: 'sam-carter' }).people[0], 'sam-carter');
    const room = directScene(s, { view: 'room' });
    assert.deepEqual(room.people, []);
    assert.match(room.prompt, /^interior view, no people/);
    assert.equal(room.negative, 'people, person');
});

test('nudity follows tracked clothing; untracked clothing and a dark room are warned about', () => {
    const s = base();
    ok(s, { op: 'item.move', item: 'Navy chiffon robe', nowhere: true });
    ok(s, { op: 'item.move', item: 'Lace bra', nowhere: true });
    assert.match(directScene(s, { view: 'portrait', focus: 'robin-hale' }).prompt, /topless/);
    assert.match(directScene(s, { view: 'wide', focus: 'robin-hale' }).prompt, /Robin: [^.]*\bnude\b/);
    ok(s, { op: 'item.move', item: 'Charcoal T-shirt', nowhere: true });
    ok(s, { op: 'item.move', item: 'Joggers', nowhere: true });
    const r = directScene(s, { view: 'scene' });
    assert.doesNotMatch(r.warnings.join(' '), /Sam's clothing/, 'he took everything off: known to be bare');
    assert.match(r.prompt, /Sam: [^.]*\bnude\b/);
    ok(s, { op: 'item.move', item: 'Joggers', wornBy: 'Sam' });
    assert.doesNotMatch(directScene(s, { view: 'scene' }).prompt, /Sam: [^.]*\bnude\b/, 'dressing again ends it');
    ok(s, { op: 'char.add', name: 'Lee Park', location: 'Bedroom' });
    assert.match(directScene(s, { view: 'scene' }).warnings.join(' '), /Lee's clothing is not tracked/);
    ok(s, { op: 'char.set', char: 'Lee', appearance: 'Naked' });
    assert.doesNotMatch(directScene(s, { view: 'scene' }).warnings.join(' '), /Lee's clothing/);
    ok(s, { op: 'light.set', place: 'Bedroom', light: 'dark' });
    assert.match(directScene(s, {}).warnings.join(' '), /dark/);
});

test('the picture look is set by the campaign or by hand, not by automatic tracking', () => {
    const s = base();
    const r = applyOp(s, { op: 'char.set', char: 'Robin', visual: 'teenager' }, { src: 'model' });
    assert.equal(r.ok, false);
    assert.equal(s.characters['robin-hale'].visual, '31-year-old woman');
    ok(s, { op: 'char.set', char: 'Robin', visual: '31-year-old woman, athletic' });
    const add = applyOp(s, { op: 'char.add', name: 'Stranger', visual: 'child' }, { src: 'model' });
    assert.equal(add.ok, false);
});

test('the image command is safe to run and picture messages are not story', () => {
    const cmd = imagineCommand({ prompt: 'a | b {{char}} "x"', negative: 'extra people', width: 832, height: 1216 });
    assert.equal(cmd, '/imagine extend=false negative="extra people" width=832 height=1216 a b char x');
    assert.equal(safe('one|two'), 'one two');
    const pic = { name: 'Robin', is_user: false, is_system: false, mes: 'two people, medium shot', extra: { media: [{ url: '/x.png', title: 'two people, medium shot', source: 'generated' }] } };
    assert.equal(offStory(pic), true);
    assert.equal(offStory({ name: 'Robin', mes: 'She laughs.', extra: { media: [{ url: '/x.png', title: 'p', source: 'upload' }] } }), false);
    assert.equal(offStory({ name: 'Robin', mes: 'She laughs.' }), false);
    assert.equal(offStory({ is_system: true, mes: 'x' }), true);
});
