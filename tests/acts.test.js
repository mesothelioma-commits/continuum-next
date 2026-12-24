// v0.68 step 1: sex acts and positions from a narration pack's catalog: checks, lookup, bodies, stages, notes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOp } from '../src/state/ops.js';
import { emptyState } from '../src/state/model.js';
import { physicalLines, physicalPass, sceneStage } from '../src/state/physical.js';
import { anatomyOf } from '../src/state/acts.js';
import { PACK_FORMAT, anticipateAct, checkPack, packText, resolveActs, sceneNow } from '../src/packs.js';

const U = { src: 'user', limits: { maxAdvanceMinutes: 1e9 } };
const M = { src: 'model', limits: { maxAdvanceMinutes: 1e9 } };

const pack = {
    format: PACK_FORMAT, id: 'test-acts', title: 'Test acts', version: '1.0.0', kind: 'narration', adult: true,
    options: [{ id: 'detail', label: 'Detail', kind: 'toggle', default: true }],
    acts: [
        { id: 'vaginal', label: 'Vaginal sex', family: 'penetration', contact: 'intercourse', needs: { a: ['penis'], b: ['vulva'] }, words: ['fucking'], narrate: 'Show {a} filling {b}.' },
        { id: 'anal', label: 'Anal sex', family: 'penetration', contact: 'intercourse', needs: { a: ['penis'] }, narrate: 'Go slow at first.' },
        { id: 'blowjob', label: 'Blowjob', family: 'oral', contact: 'oral', needs: { b: ['penis'] }, narrate: '{a} works {b} with lips and tongue.', when: { option: { detail: true } } },
        { id: 'handjob', label: 'Handjob', family: 'hands', contact: 'hand-penis', needs: { b: ['penis'] } },
        { id: 'scissoring', label: 'Scissoring', family: 'rub', contact: 'touch', needs: { a: ['vulva'], b: ['vulva'] } },
    ],
    positions: [
        { id: 'cowgirl', label: 'Cowgirl', fits: ['penetration'], a: { pose: 'lying down', facing: 'toward' }, b: { pose: 'straddling', facing: 'toward' }, words: ['riding'], narrate: '{b} rides, setting the pace; {a} watches from below.' },
        { id: 'doggy', label: 'Doggy style', fits: ['penetration'], words: ['onto her stomach', 'on all fours', 'from behind'], narrate: '{a} behind {b}; no eye contact.', a: { pose: 'kneeling', facing: 'toward' }, b: { pose: 'on all fours', facing: 'away' } },
        { id: 'kneeling-oral', label: 'Kneeling in front', fits: ['oral'], a: { pose: 'kneeling' }, b: { pose: 'standing' } },
    ],
    mods: [
        { id: 'couch', label: 'On the couch', narrate: 'The cushions give under them.' },
        { id: 'strap-on', label: 'Strap-on', gives: 'penis' },
    ],
};
const chatPacks = { 'test-acts': { on: true, options: {}, pack } };

function room() {
    const s = emptyState();
    s.clock.now = '2026-10-05T23:00:00';
    const go = (op, ctx = U) => { const r = applyOp(s, op, ctx); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };
    go({ op: 'place.add', name: 'Living room', kind: 'room' });
    go({ op: 'place.add', name: 'Hallway', kind: 'room' });
    go({ op: 'char.add', name: 'Robin Hale', location: 'Living room' });
    go({ op: 'char.add', name: 'Sam Carter', player: true, location: 'Living room' });
    go({ op: 'scene.set', location: 'Living room' });
    return { s, go };
}
const act = (o, cp = chatPacks) => resolveActs([{ op: 'act.set', ...o }], cp).ops[0];

test('the catalog is checked with the pack', () => {
    assert.deepEqual(checkPack(pack), []);
    const bad = structuredClone(pack);
    bad.acts.push({ id: 'x', label: 'X', family: 'telepathy', needs: { a: ['tail'] } });
    bad.positions.push({ id: 'y', label: 'Y', fits: ['oral'], a: { pose: 'floating' } });
    bad.mods.push({ id: 'z', label: 'Z', gives: 'wings' });
    const errs = checkPack(bad).join('\n');
    assert.match(errs, /acts\[5\]\.family/);
    assert.match(errs, /acts\[5\]\.needs\.a/);
    assert.match(errs, /positions\[3\]\.a\.pose/);
    assert.match(errs, /mods\[2\]\.gives/);
});

test('the tracker\u2019s words find the catalog entries; unknown or ill-fitting positions are left out', () => {
    const r = resolveActs([
        { op: 'act.set', a: 'Sam', b: 'Robin', act: 'fucking', position: 'Riding', mods: ['couch', 'piano'] },
        { op: 'act.set', a: 'Sam', b: 'Robin', act: 'Blowjob', position: 'doggy' },
        { op: 'act.set', a: 'Sam', b: 'Robin', act: 'telepathy' },
        { op: 'meter.set', owner: 'Sam', meter: 'arousal', value: 5 },
    ], chatPacks);
    assert.equal(r.ops[0].spec.act.id, 'vaginal');
    assert.equal(r.ops[0].spec.position.id, 'cowgirl');
    assert.deepEqual(r.ops[0].spec.mods.map(m => m.id), ['couch']);
    assert.equal(r.ops[0].spec.act.narrate, undefined, 'the op carries only what the checks need');
    assert.equal(r.ops[1].spec.position, null);
    assert.equal(r.ops[2].spec, undefined);
    assert.equal(r.ops[3].op, 'meter.set');
    assert.deepEqual(r.dropped, ['modifier "piano"', 'position "doggy" (not for Blowjob)']);
    // Packs switched off have no catalog.
    assert.equal(act({ a: 'Sam', b: 'Robin', act: 'vaginal' }, { 'test-acts': { on: false, pack } }).spec, undefined);
});

test('act.set sets the contact and both poses, and shows in the prompt', () => {
    const { s, go } = room();
    go(act({ a: 'Sam', b: 'Robin', act: 'vaginal', position: 'cowgirl', mods: ['couch'] }), M);
    const x = Object.values(s.acts)[0];
    assert.equal(x.act, 'vaginal');
    assert.equal(x.position.id, 'cowgirl');
    assert.ok(Object.values(s.contacts).some(c => c.kind === 'intercourse'));
    assert.equal(s.characters['robin-hale'].position.pose, 'straddling');
    assert.equal(s.characters['sam-carter'].position.pose, 'lying down');
    assert.equal(s.characters['sam-carter'].position.to, 'robin-hale');
    const ph = physicalLines(s);
    assert.ok(ph.presence.includes('Doing: Sam (penetrating) and Robin (receiving): Vaginal sex, Cowgirl; On the couch'), ph.presence.join('\n'));
    assert.equal(sceneStage(s, ph), 'sex');
    // A new position replaces the old one.
    go(act({ a: 'Sam', b: 'Robin', act: 'vaginal', position: 'doggy' }), M);
    assert.equal(Object.keys(s.acts).length, 1);
    assert.equal(s.characters['robin-hale'].position.pose, 'on all fours');
    assert.equal(s.characters['robin-hale'].position.facing, 'away');
});

test('an act no switched-on pack has is refused', () => {
    const { s } = room();
    const r = applyOp(s, { op: 'act.set', a: 'Sam', b: 'Robin', act: 'telepathy' }, M);
    assert.equal(r.ok, false);
    assert.match(r.reason, /names no act from a narration pack/);
    assert.equal(applyOp(s, act({ a: 'Sam', b: 'Sam', act: 'vaginal' }), M).ok, false, 'two people');
});

test('bodies decide who can do what; roles swap when only the other way fits; unknown bodies are not refused', () => {
    const { s, go } = room();
    // Nothing known about either body: allowed as told.
    go(act({ a: 'Robin', b: 'Sam', act: 'blowjob' }), M);
    assert.equal(anatomyOf(s, 'robin-hale'), null);
    go({ op: 'body.set', who: 'Sam', field: 'erectLength', value: 6, unit: 'in' });
    go({ op: 'fact.add', text: 'Robin Hale — Genitals: shaved vulva, small labia.', about: 'Robin', tags: ['body'], knownBy: ['Robin'] });
    assert.deepEqual([...anatomyOf(s, 'sam-carter')], ['penis']);
    assert.deepEqual([...anatomyOf(s, 'robin-hale')], ['vulva']);
    // The tracker had the roles backwards: Robin gives, Sam receives.
    go(act({ a: 'Sam', b: 'Robin', act: 'blowjob' }), M);
    const x = Object.values(s.acts)[0];
    assert.equal(x.a, 'robin-hale');
    assert.equal(x.b, 'sam-carter');
    // Scissoring needs two vulvas: refused for this pair either way.
    const r = applyOp(s, act({ a: 'Robin', b: 'Sam', act: 'scissoring' }), M);
    assert.equal(r.ok, false);
    assert.match(r.reason, /Scissoring needs Sam to have a vulva/);
    // Pegging: Robin penetrates Sam with a strap-on.
    assert.equal(applyOp(s, act({ a: 'Robin', b: 'Sam', act: 'anal' }), M).ok, true, 'swapped: Sam penetrates');
    assert.equal(Object.values(s.acts)[0].a, 'sam-carter');
    go(act({ a: 'Robin', b: 'Sam', act: 'anal', mods: ['strap-on'] }), M);
    assert.equal(Object.values(s.acts)[0].a, 'robin-hale');
    // Set by hand, it wins over the story; the tracker cannot set it.
    go({ op: 'anatomy.set', who: 'Robin', has: ['vulva', 'breasts'] });
    assert.deepEqual([...anatomyOf(s, 'robin-hale')], ['vulva', 'breasts']);
    assert.equal(applyOp(s, { op: 'anatomy.set', who: 'Robin', has: ['penis'] }, M).ok, false);
});

test('acts end: act.end, contact.end, running out of time, leaving the room', () => {
    const { s, go } = room();
    go(act({ a: 'Sam', b: 'Robin', act: 'vaginal' }), M);
    go({ op: 'act.end', a: 'Sam', b: 'Robin' }, M);
    assert.equal(Object.keys(s.acts).length, 0);
    assert.equal(Object.values(s.contacts).filter(c => c.kind === 'intercourse').length, 0, 'the contact ends with it');
    go(act({ a: 'Sam', b: 'Robin', act: 'vaginal' }), M);
    go({ op: 'contact.end', a: 'Sam', b: 'Robin', kind: 'intercourse' }, M);
    assert.equal(Object.keys(s.acts).length, 0);
    go(act({ a: 'Sam', b: 'Robin', act: 'vaginal', minutes: 20 }), U);
    go({ op: 'clock.advance', minutes: 30 });
    assert.equal(Object.keys(s.acts).length, 0);
    go(act({ a: 'Sam', b: 'Robin', act: 'handjob' }), M);
    assert.equal(sceneStage(s, physicalLines(s)), 'foreplay', 'hands are foreplay');
    go({ op: 'char.move', char: 'Robin', to: 'Hallway' });
    physicalPass(s); // after each turn, as the store does
    assert.equal(Object.keys(s.acts).length, 0);
});

test('the scene note narrates the act and position from the pack; the tracker is told the ids', () => {
    const { s, go } = room();
    const quiet = packText(s, chatPacks);
    assert.match(quiet.extractionNotes, /Acts: vaginal, anal, blowjob, handjob, scissoring\./);
    assert.match(quiet.extractionNotes, /Positions: cowgirl, doggy, kneeling-oral\./);
    assert.match(quiet.extractionNotes, /Modifiers \(where, props\): couch, strap-on\./);
    assert.deepEqual(quiet.scene.lines, [], 'no stage, no act lines');
    go(act({ a: 'Sam', b: 'Robin', act: 'vaginal', position: 'cowgirl', mods: ['couch'] }), M);
    const t = packText(s, chatPacks, { stage: 'sex' });
    assert.deepEqual(t.scene.lines, ['Right now: Sam (penetrating) and Robin (receiving): Vaginal sex, Cowgirl; On the couch. Robin rides, setting the pace; Sam watches from below. Show Sam filling Robin. The cushions give under them.']);
    // An entry's narration follows the pack's options.
    go(act({ a: 'Robin', b: 'Sam', act: 'blowjob' }), M);
    assert.match(packText(s, chatPacks, { stage: 'sex' }).scene.lines[0], /Robin works Sam with lips and tongue/);
    const off = { 'test-acts': { on: true, options: { detail: false }, pack } };
    assert.equal(packText(s, off, { stage: 'sex' }).scene.lines[0], 'Right now: Robin (mouth) and Sam (receiving): Blowjob.');
});

test('replays: the op carries its catalog entry, so the same ops give the same state without the pack', () => {
    const ops = [act({ a: 'Sam', b: 'Robin', act: 'vaginal', position: 'doggy', mods: ['couch'] })];
    const one = room(), two = room();
    for (const o of ops) one.go(structuredClone(o), M);
    for (const o of JSON.parse(JSON.stringify(ops))) two.go(o, M);
    assert.deepEqual(one.s, two.s);
});

// ---------- step 2: the player's message ----------
const body = go => {
    go({ op: 'body.set', who: 'Sam', field: 'erectLength', value: 6, unit: 'in' });
    go({ op: 'fact.add', text: 'Robin Hale — Genitals: shaved vulva.', about: 'Robin', tags: ['body'], knownBy: ['Robin'] });
};

test('a position change in the player\u2019s message goes on with the act they are in, for this reply', () => {
    const { s, go } = room();
    body(go);
    go(act({ a: 'Sam', b: 'Robin', act: 'vaginal', position: 'cowgirl' }), M);
    const x = anticipateAct(s, chatPacks, '*I flip her onto her stomach and push back inside*');
    assert.equal(x.act, 'vaginal');
    assert.equal(x.position.id, 'doggy');
    assert.equal(x.a, 'sam-carter');
    const t = packText(s, chatPacks, { stage: 'sex', act: x });
    assert.deepEqual(t.scene.lines, ['Now (the player\u2019s message): Sam (penetrating) and Robin (receiving): Vaginal sex, Doggy style. Sam behind Robin; no eye contact. Show Sam filling Robin.']);
    assert.equal(Object.values(s.acts)[0].position.id, 'cowgirl', 'nothing is stored');
    // Saying what is already going on adds nothing.
    go(act({ a: 'Sam', b: 'Robin', act: 'vaginal', position: 'doggy' }), M);
    assert.equal(anticipateAct(s, chatPacks, '*I keep fucking her from behind*'), null);
});

test('an act in the message starts it, with roles from the bodies, and moves the stage now', () => {
    const { s, go } = room();
    body(go);
    assert.equal(sceneStage(s, sceneNow(s, chatPacks, '').phys), null);
    const now = sceneNow(s, chatPacks, '*Robin drops to her knees and gives me a blowjob*');
    assert.equal(now.act.act, 'blowjob');
    assert.equal(now.act.a, 'robin-hale', 'Robin has the mouth, Sam the penis');
    assert.equal(now.act.b, 'sam-carter');
    assert.ok(now.extra.some(c => c.kind === 'oral'));
    assert.equal(sceneStage(s, now.phys), 'sex');
    // Scissoring cannot happen with these bodies: nothing anticipated.
    assert.equal(anticipateAct(s, chatPacks, '*we start scissoring*'), null);
});

test('questions, negations, places alone and positions out of the blue start nothing', () => {
    const { s, go } = room();
    body(go);
    assert.equal(anticipateAct(s, chatPacks, '"Do you want to try cowgirl tonight?"'), null, 'a question');
    assert.equal(anticipateAct(s, chatPacks, '*I don\u2019t want a blowjob right now*'), null, 'negated');
    assert.equal(anticipateAct(s, chatPacks, '*I sit on the couch*'), null, 'a place alone');
    assert.equal(anticipateAct(s, chatPacks, '*I get on all fours to look under the couch for the remote*'), null, 'a position with nothing going on');
    go({ op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'kiss' });
    assert.equal(anticipateAct(s, chatPacks, '*I turn her around and take her from behind*').position.id, 'doggy', 'already intimate');
    assert.equal(anticipateAct(s, { 'test-acts': { on: false, pack } }, '*she gives me a blowjob*'), null, 'pack off');
});

test('the longest phrase wins: "reverse cowgirl" over "cowgirl"', () => {
    const p2 = structuredClone(pack);
    p2.positions.push({ id: 'reverse-cowgirl', label: 'Reverse cowgirl', fits: ['penetration'], b: { pose: 'straddling', facing: 'away' } });
    const cp = { 'test-acts': { on: true, options: {}, pack: p2 } };
    const { s, go } = room();
    body(go);
    go(act({ a: 'Sam', b: 'Robin', act: 'vaginal', position: 'cowgirl' }, cp), M);
    assert.equal(anticipateAct(s, cp, '*she turns around into reverse cowgirl*').position.id, 'reverse-cowgirl');
});

test('knowing someone has breasts says nothing about the rest; one kind of genitals rules out the other', async () => {
    const { lacks } = await import('../src/state/acts.js');
    const { s, go } = room();
    go({ op: 'fact.add', text: 'Robin Hale — Bust: full breasts.', about: 'Robin', tags: ['body'], knownBy: ['Robin'] });
    assert.equal(lacks(s, 'robin-hale', 'penis'), false);
    assert.equal(lacks(s, 'robin-hale', 'vulva'), false);
    go({ op: 'fact.add', text: 'Robin Hale — Piercing (Christina): healed.', about: 'Robin', tags: ['body'], knownBy: ['Robin'] });
    assert.equal(lacks(s, 'robin-hale', 'penis'), true, 'a Christina piercing means a vulva');
    go({ op: 'anatomy.set', who: 'Robin', has: ['vulva', 'penis'] });
    assert.equal(lacks(s, 'robin-hale', 'penis'), false, 'set by hand, it says exactly what is there');
    assert.equal(lacks(s, 'robin-hale', 'breasts'), true);
});

// ---------- step 4: the panel ----------
test('Body tab: what they are doing, a form that fits positions to the act, and each body\u2019s anatomy', async () => {
    const { actsBlock, actsFormOp, anatomyLine, catalogBlock } = await import('../src/ui/acts-ui.js');
    const { s, go } = room();
    const empty = actsBlock(s, chatPacks);
    assert.match(empty, /data-form="act.set"/);
    assert.match(empty, /<option value="doggy" data-fits="penetration">/, 'the first act is vaginal: doggy fits');
    assert.match(empty, /<option value="kneeling-oral" data-fits="oral" disabled>/, 'an oral position does not');
    go(act({ a: 'Sam', b: 'Robin', act: 'blowjob', position: 'kneeling-oral', mods: ['couch'] }), M);
    const html = actsBlock(s, chatPacks);
    assert.match(html, /<b>Doing:<\/b> Sam \(mouth\) and Robin \(receiving\): Blowjob, Kneeling in front; On the couch/);
    assert.match(html, /&quot;op&quot;:&quot;act.end&quot;/);
    assert.match(html, /<option value="kneeling-oral" data-fits="oral" selected>/);
    assert.match(html, /<option value="cowgirl" data-fits="penetration" disabled>/);
    assert.match(html, /value="couch" checked/);
    assert.equal(actsBlock(s, {}), html.slice(0, html.indexOf('\n')), 'no pack on: the line only');
    // The form reads back into an op.
    const fd = new FormData();
    for (const [k, v] of [['a', 'sam-carter'], ['act', 'vaginal'], ['b', 'robin-hale'], ['position', 'cowgirl'], ['mods', 'couch'], ['minutes', '20']]) fd.append(k, v);
    assert.deepEqual(actsFormOp('act.set', {}, fd), { op: 'act.set', a: 'sam-carter', b: 'robin-hale', act: 'vaginal', position: 'cowgirl', mods: ['couch'], minutes: 20 });
    // Anatomy.
    assert.match(anatomyLine(s, s.characters['robin-hale']), /not known: nothing is refused/);
    go({ op: 'anatomy.set', who: 'Robin', has: ['vulva'] });
    const a = anatomyLine(s, s.characters['robin-hale']);
    assert.match(a, /set by hand/);
    assert.match(a, /value="vulva" checked/);
    assert.match(a, /read it from the story/);
    const fa = new FormData(); fa.append('has', 'vulva'); fa.append('has', 'breasts');
    assert.deepEqual(actsFormOp('anatomy.set', { dataset: { who: 'robin-hale' } }, fa), { op: 'anatomy.set', who: 'robin-hale', has: ['vulva', 'breasts'] });
    // Packs tab: the catalog, with A and B for the two roles.
    const c = catalogBlock(pack);
    assert.match(c, /5 acts · 3 positions · 2 places and props/);
    assert.match(c, /B rides, setting the pace; A watches from below\./);
    assert.equal(catalogBlock({ ...pack, acts: [], positions: [] }), '');
});

test('picking an act greys out the positions that do not fit it', async () => {
    const { actsChange } = await import('../src/ui/acts-ui.js');
    const opts = [{ value: '', dataset: {} }, { value: 'cowgirl', dataset: { fits: 'penetration' }, selected: true }, { value: 'kneeling-oral', dataset: { fits: 'oral hands' } }];
    const pos = { options: opts, value: 'cowgirl' };
    const el = { matches: q => q === '[data-cn-act-pick]', selectedOptions: [{ dataset: { family: 'oral' } }], form: { querySelector: () => pos } };
    assert.equal(actsChange(el), true);
    assert.equal(opts[1].disabled, true);
    assert.equal(opts[2].disabled, false);
    assert.equal(pos.value, '', 'a position that no longer fits is cleared');
    assert.equal(actsChange({ matches: () => false }), false);
});

test('bare hips: the scene says what the body has, and with anatomy set by hand, what it lacks', () => {
    const { s, go } = room();
    go({ op: 'char.set', char: 'Robin', appearance: 'naked on the bed' });
    const line = () => physicalLines(s).presence.find(l => l.startsWith('Robin Hale:')) ?? '';
    assert.doesNotMatch(line(), /body has/, 'nothing known: nothing said, nothing invented');
    go({ op: 'anatomy.set', who: 'Robin', has: ['vulva', 'breasts'] });
    assert.match(line(), /body has: vulva, breasts \(no penis\)/);
    go({ op: 'char.set', char: 'Robin', appearance: 'in jeans' });
    assert.doesNotMatch(line(), /body has/, 'covered: not said');
});
