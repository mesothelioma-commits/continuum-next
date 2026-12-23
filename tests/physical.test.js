import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { derive } from '../src/state/history.js';
import { anticipate, canSee, exposure, physicalLines, physicalPass } from '../src/state/physical.js';

// Real Late Shift Day One measurements.
function base() {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'phys-test', title: 'P', version: '1.0.0',
        start: {
            time: '2026-10-05T09:15', ops: [
                { op: 'place.add', name: 'Living room' },
                { op: 'place.add', name: 'Kitchen' },
                { op: 'char.add', name: 'Sam Carter', player: true, location: 'Living room', posture: 'leaning back on the sectional' },
                { op: 'char.add', name: 'Robin Hale', location: 'Living room', posture: 'cross-legged on the left end of the sectional' },
                { op: 'scene.set', location: 'Living room' },
                { op: 'meter.define', id: 'arousal', name: 'Arousal', private: true, bands: [{ atLeast: 0, text: '' }] },
                { op: 'body.set', who: 'Robin', unit: 'in', values: { height: 66, bust: 40, underbust: 34, waist: 29, hips: 41, thigh: 25 } },
                { op: 'body.set', who: 'Robin', unit: 'lb', values: { weight: 148 } },
                { op: 'body.set', who: 'Robin', unit: 'mm', values: { handLength: 175, palmWidth: 76, fingerLoop: 145, thighWidth: 210, thighDepth: 193 } },
                { op: 'body.set', who: 'Sam', unit: 'in', values: { height: 72, chest: 41, waist: 34, hips: 39, flaccidLength: 5, flaccidCirc: 4.5, erectLength: 8, erectCirc: 5.5 } },
                { op: 'body.set', who: 'Sam', unit: 'lb', values: { weight: 190 } },
                { op: 'body.set', who: 'Sam', unit: 'mm', values: { handLength: 192, palmWidth: 87, fingerLoop: 166 } },
                { op: 'item.add', name: 'Navy chiffon robe', kind: 'garment', wornBy: 'Robin', condition: 'open' },
                { op: 'item.add', name: 'Midnight-blue lace bra', kind: 'garment', wornBy: 'Robin' },
                { op: 'item.add', name: 'Midnight-blue lace briefs', kind: 'garment', wornBy: 'Robin' },
                { op: 'item.add', name: 'Charcoal T-shirt', kind: 'garment', wornBy: 'Sam' },
                { op: 'item.add', name: 'Gray joggers', kind: 'garment', wornBy: 'Sam' },
                { op: 'fact.add', text: 'Robin — Tattoos: matched inner-thigh botanicals', knownBy: ['Robin'], tags: ['body'], about: 'Robin', zone: 'legs' },
                { op: 'fact.add', text: 'Robin — Breast shape: natural teardrop', knownBy: ['Robin'], tags: ['body'], about: 'Robin', zone: 'chest' },
                { op: 'fact.add', text: 'Robin — Bra cup: DDD', knownBy: ['Robin'], tags: ['body', 'told'], about: 'Robin', zone: 'chest' },
                { op: 'fact.add', text: 'Sam — Left sleeve tattoo: black-and-gray Celtic knot', knownBy: ['Sam'], tags: ['body'], about: 'Sam', zone: 'arms' },
                { op: 'fact.add', text: 'Sam — Erect length: 8 in', knownBy: ['Sam'], tags: ['body'], about: 'Sam', zone: 'hips' },
            ],
        },
    });
}
const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); return r; };
const no = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, false, `${JSON.stringify(op)} should fail`); return r; };
const all = s => { const p = physicalLines(s); return [...p.presence, ...p.notes, ...p.just].join('\n'); };

test('measurements convert units and only the campaign or a hand edit may set them', () => {
    const s = base();
    assert.equal(Math.round(s.bodies['robin-hale'].height), 1676);
    assert.equal(Math.round(s.bodies['robin-hale'].weight), 67);
    no(s, { op: 'body.set', who: 'Robin', field: 'height', value: 70, unit: 'in' });
    ok(s, { op: 'body.set', who: 'Robin', field: 'height', value: 168, unit: 'cm' }, 'user');
    assert.equal(s.bodies['robin-hale'].height, 1680);
    no(s, { op: 'body.set', who: 'Robin', field: 'shoeSize', value: 8 }, 'user');
});

test('grip: her fingers only just meet around him; length past one and two fists', () => {
    const s = base();
    ok(s, { op: 'meter.set', owner: 'Sam', meter: 'arousal', value: 80 }, 'user');
    ok(s, { op: 'contact.set', a: 'Robin', b: 'Sam', kind: 'hand-penis' });
    const t = all(s);
    assert.match(t, /Robin's thumb and fingers only just meet around Sam's erection/);
    assert.match(t, /about 5 in shows past one fist and about 2 in past two stacked fists/);
    // feeling is knowing: she now knows the erect length, and remembers the feel
    assert.ok(s.facts[Object.keys(s.facts).find(k => /Erect length/.test(s.facts[k].text))].knownBy.includes('robin-hale'));
    assert.ok(Object.values(s.facts).some(f => /^Robin has felt: .*only just meet/.test(f.text) && f.knownBy.join() === 'robin-hale'));
    // soft, her hand closes around him
    ok(s, { op: 'meter.set', owner: 'Sam', meter: 'arousal', value: 0 }, 'user');
    assert.match(all(s), /hand closes easily around Sam's soft penis/);
});

test('hug: height puts her cheek at his shoulder; her bust presses into his lower chest first', () => {
    const s = base();
    ok(s, { op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'hug' });
    const t = all(s);
    assert.match(t, /Touching: Sam is hugging Robin/);
    assert.match(t, /Robin's cheek comes to Sam's shoulder/);
    assert.match(t, /Robin's large, full breasts press into Sam's lower chest before the rest of Robin does, through thin fabric/);
});

test('thighs: seated room, sharing a seat, rubbing when walking, chafing only when bare and hot', () => {
    const s = base();
    let t = all(s);
    assert.match(t, /seated, Robin's thighs spread and soften across about 19 in of the seat/); // posture text says cross-legged
    ok(s, { op: 'contact.set', a: 'Robin', b: 'Sam', kind: 'side-by-side' });
    ok(s, { op: 'pos.set', who: 'Sam', pose: 'seated' });
    assert.match(all(s), /sharing the seat, Robin's thigh presses along Sam's/);
    ok(s, { op: 'pos.set', who: 'Robin', pose: 'walking' });
    t = all(s);
    assert.match(t, /Robin's full thighs touch when standing and brush together with each step/);
    assert.doesNotMatch(t, /chafe/); // robe covers her legs (sheer)
    ok(s, { op: 'item.move', item: 'Navy chiffon robe', at: 'Living room' });
    ok(s, { op: 'weather.set', text: 'Sunny, 82°F' });
    assert.match(all(s), /skin on skin; in this heat they can chafe/);
    // Sam's thighs are not full: no note about him
    assert.doesNotMatch(all(s), /Sam's full thighs/);
});

test('standing together: the height difference shows; kissing needs a dip', () => {
    const s = base();
    ok(s, { op: 'pos.set', who: 'Robin', pose: 'standing', to: 'Sam', facing: 'toward', distance: 'close' });
    ok(s, { op: 'pos.set', who: 'Sam', pose: 'standing' });
    let t = all(s);
    assert.match(t, /Robin Hale: standing; facing Sam \(close\)/);
    assert.match(t, /Sam is about 6 in taller than Robin; standing close, Robin's eyes are level with Sam's chin/);
    ok(s, { op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'kiss' });
    assert.match(all(s), /Sam dips down and Robin tips up to kiss/);
});

test('hands, waist, breast and lap notes come from the numbers', () => {
    const s = base();
    ok(s, { op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'hold-hands' });
    ok(s, { op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'hand-waist' });
    ok(s, { op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'hand-breast' });
    ok(s, { op: 'contact.set', a: 'Robin', b: 'Sam', kind: 'lap' });
    const t = all(s);
    assert.match(t, /Sam's hand is a little larger and wraps around Robin's/);
    assert.match(t, /Sam's two hands span about half of Robin's waist/);
    assert.match(t, /Robin's breast fills Sam's hand and spills past the fingers/);
    assert.match(t, /Robin weighs about three-quarters of Sam's weight/);
    assert.match(t, /on Sam's lap, Robin's eyes sit about 3 in above Sam's/);
});

test('contacts expire with time, end on request, and need both people in the room', () => {
    const s = base();
    ok(s, { op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'hug' });
    ok(s, { op: 'clock.advance', minutes: 6 });
    assert.equal(Object.keys(s.contacts).length, 0);
    ok(s, { op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'cuddle' });
    ok(s, { op: 'contact.end', a: 'Robin', kind: 'cuddle' });
    assert.equal(Object.keys(s.contacts).length, 0);
    ok(s, { op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'cuddle' });
    ok(s, { op: 'char.move', char: 'Robin', to: 'Kitchen' });
    physicalPass(s);
    assert.equal(Object.keys(s.contacts).length, 0);
    no(s, { op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'hug' });
    no(s, { op: 'pos.set', who: 'Sam', to: 'Robin', facing: 'toward' });
    no(s, { op: 'contact.set', a: 'Sam', b: 'Sam', kind: 'hug' });
    no(s, { op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'tackle' });
});

test('clothing coverage by zone: open robe, sheer lace, explicit overrides', () => {
    const s = base();
    const k = exposure(s, 'robin-hale');
    assert.equal(k.waist, 'bare');            // robe hangs open and nothing else covers the waist
    assert.equal(k.chest, 'thin');            // lace bra: shape shows, details do not
    assert.equal(k.legs, 'thin');             // chiffon robe
    assert.equal(exposure(s, 'sam-carter').arms, 'bare');
    ok(s, { op: 'wear.set', item: 'Navy chiffon robe', open: false, sheer: false });
    assert.equal(exposure(s, 'robin-hale').waist, 'covered');
    ok(s, { op: 'wear.set', item: 'Charcoal T-shirt', covers: ['chest', 'waist', 'back', 'arms'] });
    assert.equal(exposure(s, 'sam-carter').arms, 'covered');
    no(s, { op: 'wear.set', item: 'Charcoal T-shirt', covers: ['elbow'] });
});

test('seeing is knowing: the opening view is already known; new sights are noticed once; dark, dim, facing away and told-only hide', () => {
    const s = base();
    const f = re => Object.values(s.facts).find(x => re.test(x.text));
    // At the start, what they can see of each other is known, with no "first time" notices
    assert.ok(f(/Left sleeve/).knownBy.includes('robin-hale'));         // bare forearms
    assert.ok(f(/inner-thigh/).knownBy.includes('sam-carter'));        // legs under thin chiffon
    assert.ok(!f(/Breast shape/).knownBy.includes('sam-carter'));      // lace bra: shape, not detail
    assert.ok(!f(/Bra cup/).knownBy.includes('sam-carter'));           // only by being told
    assert.ok(!f(/Erect length/).knownBy.includes('robin-hale'));       // covered, and not erect
    assert.equal(physicalLines(s).just.length, 0);
    // The bra comes off in a lit room: Sam sees it for the first time, once
    ok(s, { op: 'item.move', item: 'Midnight-blue lace bra', at: 'Living room' });
    assert.equal(physicalPass(s), 1);
    assert.ok(f(/Breast shape/).knownBy.includes('sam-carter'));
    assert.ok(!f(/Bra cup/).knownBy.includes('sam-carter'));
    assert.ok(physicalLines(s).just.some(l => /^Sam sees for the first time \(Robin\): Breast shape: natural teardrop/.test(l)));
    assert.equal(physicalPass(s), 0);
    ok(s, { op: 'clock.advance', minutes: 11 });
    assert.equal(physicalLines(s).just.length, 0);                    // no longer new after ten minutes
    // Dark: nothing is seen
    const d = base();
    ok(d, { op: 'light.set', light: 'dark' });
    ok(d, { op: 'item.move', item: 'Midnight-blue lace bra', at: 'Living room' });
    assert.equal(physicalPass(d), 0);
    assert.match(all(d), /Light: dark \(nobody can see details\)/);
    // Dim: thin fabric hides what is under it; bare skin still shows
    const m = base();
    ok(m, { op: 'light.set', light: 'dim' });
    assert.equal(canSee(m, 'sam-carter', 'robin-hale', 'legs'), false);
    assert.equal(canSee(m, 'robin-hale', 'sam-carter', 'arms'), true);
    // Facing away hides the front
    ok(m, { op: 'item.move', item: 'Midnight-blue lace bra', at: 'Living room' });
    assert.equal(canSee(m, 'sam-carter', 'robin-hale', 'chest'), true);
    ok(m, { op: 'pos.set', who: 'Robin', to: 'Sam', facing: 'away' });
    assert.equal(canSee(m, 'sam-carter', 'robin-hale', 'chest'), false);
    // An explicitly see-through top does show the chest
    const t = base();
    ok(t, { op: 'wear.set', item: 'Midnight-blue lace bra', sheer: true });
    assert.equal(canSee(t, 'sam-carter', 'robin-hale', 'chest'), true);
});

test('same-turn anticipation: the player\'s message produces notes for this reply only', () => {
    const s = base();
    const a = anticipate(s, '*I pull her into a hug, then guide her hand to my cock.*');
    assert.deepEqual(a.map(c => `${c.a}>${c.b}:${c.kind}`).sort(), ['robin-hale>sam-carter:hand-penis', 'sam-carter>robin-hale:foreplay', 'sam-carter>robin-hale:hug']);
    ok(s, { op: 'meter.set', owner: 'Sam', meter: 'arousal', value: 80 }, 'user');
    const out = renderPrompt(s, { budget: 6000, anticipate: a }).text;
    assert.match(out, /If this happens now: Robin's thumb and fingers only just meet/);
    assert.match(out, /If this happens now: Robin's large, full breasts press into Sam's lower chest/);
    assert.equal(Object.keys(s.contacts).length, 0); // nothing stored
    assert.deepEqual(anticipate(s, 'Morning. Coffee?'), []);
    assert.deepEqual(anticipate(s, '"Come sit on my lap."').map(c => `${c.a}>${c.b}`), ['robin-hale>sam-carter']);
});

test('the player\'s private body is not described when nobody else is there', () => {
    const s = base();
    ok(s, { op: 'body.set', who: 'Sam', unit: 'in', values: { thigh: 26 } }, 'user');
    ok(s, { op: 'pos.set', who: 'Sam', pose: 'standing' });
    assert.match(all(s), /Sam's full thighs/);
    ok(s, { op: 'char.move', char: 'Robin', to: 'Kitchen' });
    assert.doesNotMatch(all(s), /Sam's full thighs/);
});

test('replay: positions and contacts follow swipes like every other op', () => {
    const b = base();
    const chat = [{ name: 'Robin', mes: 'hi', is_user: false }, { name: 'Sam', mes: 'hug', is_user: true }];
    const key = m => `${m.is_user}|${m.name}|${m.mes}`;
    // messageKey is a hash; derive looks turns up by it, so build turns through derive's own key function
    return import('../src/state/history.js').then(({ messageKey }) => {
        const turns = { [messageKey(chat[1])]: { ops: [{ op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'hug', src: 'model' }, { op: 'pos.set', who: 'Robin', pose: 'standing', src: 'model' }] } };
        const d1 = derive(b, chat, turns).state;
        assert.equal(Object.keys(d1.contacts).length, 1);
        assert.equal(d1.characters['robin-hale'].position.pose, 'standing');
        const d2 = derive(b, [chat[0], { ...chat[1], mes: 'wave' }], turns).state;
        assert.equal(Object.keys(d2.contacts).length, 0);
        assert.equal(b.contacts && Object.keys(b.contacts).length, 0); // base untouched
        void key;
    });
});

test('sex is starting: the explicit note comes with the foreplay, not a reply later', () => {
    const s = base();
    ok(s, { op: 'physical.config', intimateNote: 'Direct anatomical words, never euphemisms.' }, 'campaign');
    const note = (extra = []) => renderPrompt(s, { budget: 8000, anticipate: extra }).text;
    // Touching alone, briefs on, legs together: nothing yet.
    ok(s, { op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'touch' });
    assert.doesNotMatch(note(), /Sex is (starting|happening)/);
    assert.equal(physicalLines(s).heading, false);
    // Lying back, legs spread, only lace over her hips, while he touches her: it is starting.
    ok(s, { op: 'pos.set', who: 'Robin', pose: 'lying down', legs: 'spread' });
    assert.match(note(), /Sex is starting\. Direct anatomical words, never euphemisms\./);
    // Legs together again; the player's message says where it is going.
    ok(s, { op: 'pos.set', who: 'Robin', pose: 'lying down', legs: 'uncrossed' });
    assert.doesNotMatch(note(), /Sex is starting/);
    assert.match(note(anticipate(s, '*I slide her panties off and kiss her inner thigh.*')), /Sex is starting/);
    // Words alone, with nobody touching, do nothing.
    ok(s, { op: 'contact.end', a: 'Sam', b: 'Robin', kind: 'touch' });
    assert.doesNotMatch(note(anticipate(s, '*I pull on clean underwear.*')), /Sex is starting/);
    // Once it is oral, it is happening.
    ok(s, { op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'oral' });
    assert.match(note(), /Sex is happening\. Direct anatomical words/);
});

test('v0.84.2: nothing on is said plainly; a worn thing put away in another room means unknown, not naked', () => {
    const s = base();
    const line = () => renderPrompt(s, { budget: 24000 }).text.split('\n').find(l => l.startsWith('- Robin Hale'));
    assert.match(line(), /wearing: Navy chiffon robe/);
    // Undressing in the room: known naked.
    for (const n of ['Navy chiffon robe', 'Midnight-blue lace bra', 'Midnight-blue lace briefs']) ok(s, { op: 'item.move', item: n, at: 'Living room' });
    assert.equal(s.bodies['robin-hale'].nude, true);
    assert.match(line(), /wearing: nothing \(naked\)/);
    // Dressing again ends it.
    ok(s, { op: 'item.move', item: 'Midnight-blue lace briefs', wornBy: 'Robin' });
    assert.ok(!s.bodies['robin-hale'].nude);
    assert.doesNotMatch(line(), /naked/);
    // Her briefs taken off to another room later (the laundry) say nothing about what she has on.
    ok(s, { op: 'item.move', item: 'Midnight-blue lace briefs', at: 'Kitchen' });
    assert.ok(!s.bodies['robin-hale'].nude);
    assert.match(line(), /wearing: \(nothing recorded\)/);
});

test('v0.84.2: a look that says naked counts as nothing on', () => {
    const s = base();
    for (const n of ['Navy chiffon robe', 'Midnight-blue lace bra', 'Midnight-blue lace briefs']) ok(s, { op: 'item.move', item: n, at: 'Kitchen' });
    const line = () => renderPrompt(s, { budget: 24000 }).text.split('\n').find(l => l.startsWith('- Robin Hale'));
    assert.match(line(), /wearing: \(nothing recorded\)/);
    ok(s, { op: 'char.set', char: 'Robin', appearance: 'naked, hair down' }, 'user');
    assert.match(line(), /wearing: nothing \(naked\)/);
});

test('v0.84.4: a mark under clothes says it cannot be seen', () => {
    const s = base();
    ok(s, { op: 'mark.add', on: 'Sam', what: 'dried come', where: 'chest' }, 'user');
    const line = () => renderPrompt(s, { budget: 24000 }).text.split('\n').find(l => l.startsWith('- Sam Carter'));
    assert.match(line(), /dried come \(chest\) — under clothes now, not visible/);
    ok(s, { op: 'item.move', item: 'Charcoal T-shirt', at: 'Living room' });
    assert.doesNotMatch(line(), /not visible/);
});

test('a light switched in the story lasts for that visit; the campaign\'s stays', () => {
    const s = base();
    ok(s, { op: 'light.set', light: 'dark' });
    assert.match(all(s), /Light: dark/);
    ok(s, { op: 'scene.set', location: 'Kitchen' });
    ok(s, { op: 'scene.set', location: 'Living room' });
    assert.doesNotMatch(all(s), /Light:/);                              // the lamp is back on next visit
    ok(s, { op: 'light.set', place: 'Kitchen', light: 'dim' }, 'campaign');
    ok(s, { op: 'scene.set', location: 'Kitchen' });
    ok(s, { op: 'scene.set', location: 'Living room' });
    ok(s, { op: 'scene.set', location: 'Kitchen' });
    assert.match(all(s), /Light: dim/);                                 // the room's own light holds
});

test('fingers on her pussy: what is there reaches the reply that starts it, even in the dark', () => {
    const s = base();
    ok(s, { op: 'fact.add', text: 'Robin — Intimate jewelry site: Christina barbell at the top of her pussy (not her navel)', knownBy: ['Robin'], tags: ['body'], about: 'Robin', zone: 'hips' }, 'campaign');
    ok(s, { op: 'light.set', light: 'dark' });
    const a = anticipate(s, '*I reach her pussy and explore it with my fingers, then tease her clit.*');
    assert.ok(a.some(c => c.kind === 'hand-pussy' && c.a === 'sam-carter' && c.b === 'robin-hale'));
    assert.ok(physicalLines(s, { extra: a }).view.some(l => /Christina barbell/.test(l)));
    assert.equal(physicalLines(s).view.length, 0);
});
