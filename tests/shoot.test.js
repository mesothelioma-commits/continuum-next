import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp, OPS } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { buildExtractionPrompt } from '../src/extract.js';
import { activeShoot, shootBarModel, shootFocus, shootLength, shootPass } from '../src/state/shoot.js';

function base() {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'shoot', title: 'S', version: '1.0.0',
        start: { time: '2026-10-06T10:00', ops: [
            { op: 'place.add', name: 'Harbor View' },
            { op: 'place.add', name: 'Bedroom', parent: 'Harbor View', kind: 'room' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Bedroom' },
            { op: 'char.add', name: 'Robin Hale', location: 'Bedroom' },
            { op: 'char.add', name: 'Jordan Vale', location: 'Bedroom' },
            { op: 'item.add', name: "Sam's phone", holder: 'Sam' },
            { op: 'scene.set', location: 'Bedroom' },
        ] },
    });
}
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); shootPass(s, OPS); return r; };
const PLAN = { op: 'shoot.plan', title: 'Coming home late', idea: 'POV: he finds her asleep', cast: ['Sam', 'Robin'], crew: ['Jordan'],
    beats: [{ text: 'He comes in and finds the trail', minutes: 2 }, { text: 'He wakes her slowly', minutes: 8 }, { text: 'She pulls him in', minutes: 5 }] };

test('a channel shoot: plan, start, record, beats, cut, retake, marks and the three lengths', () => {
    const s = base();
    ok(s, PLAN);
    const p = Object.values(s.projects)[0];
    assert.equal(p.title, 'Coming home late');
    assert.match(p.script, /^1\. He comes in and finds the trail\n2\. He wakes her slowly/);
    assert.match(renderPrompt(s, { budget: 9000 }).text, /Planned shoot \(not filmed yet; nobody has seen it, and no comment is about it\): "Coming home late"/);
    ok(s, { op: 'shoot.start' });
    assert.match(renderPrompt(s, { budget: 9000 }).text, /On set:\n- Filming "Coming home late" \(for the channel\)\. Cast: Sam, Robin\. Helping \(crew, not cast\): Jordan/);
    assert.match(shootFocus(s), /not rolling\. Play beat 1 of 3: He comes in/);
    // Record (the button's op): the take opens, and the project records.
    ok(s, { op: 'camera.set', camera: "Sam's phone", holder: 'Sam', target: 'Robin', shot: 'pov', on: true, project: p.id });
    assert.equal(p.recording, true);
    ok(s, { op: 'clock.advance', minutes: 3 });
    ok(s, { op: 'shoot.beat', to: 'next' });
    ok(s, { op: 'shoot.mark', note: 'her eyes opening', thumb: true });
    ok(s, { op: 'clock.advance', minutes: 4 });
    ok(s, { op: 'shoot.retake' });
    ok(s, { op: 'clock.advance', minutes: 6 });
    let bar = shootBarModel(s);
    assert.equal(bar.take.n, 2);
    assert.equal(bar.beat.n, 2);
    assert.deepEqual(bar.length, { planned: 15, footage: 13, final: 5 });
    // Cut: the take closes and the footage is on the phone.
    ok(s, { op: 'camera.set', camera: "Sam's phone", on: false });
    assert.equal(p.recording, false);
    assert.equal(shootBarModel(s).take, null);
    assert.equal(s.shoots[bar.id].takes[0].retake, true);
    assert.deepEqual(s.shoots[bar.id].takes[0].beats, [0, 1]);
    assert.equal(Object.values(s.media).filter(m => m.project === p.id).length, 1);
    ok(s, { op: 'shoot.wrap' });
    assert.equal(activeShoot(s), null);
    assert.equal(s.shoots[bar.id].marks[0].note, 'her eyes opening');
    assert.doesNotMatch(renderPrompt(s, { budget: 9000 }).text, /On set:/);
    assert.match(renderPrompt(s, { budget: 9000 }).text, /Shoots:\n- Filmed, not edited yet: "Coming home late" \(13 min of footage\)\. NOT posted anywhere\./);
});

test('the story turning a camera on during a channel shoot joins it; wrap stops it', () => {
    const s = base();
    ok(s, PLAN);
    ok(s, { op: 'shoot.start' });
    ok(s, { op: 'camera.set', camera: "Robin's phone", holder: 'Jordan', target: 'Robin', shot: 'wide', on: true }, 'model');
    const p = Object.values(s.projects)[0];
    assert.equal(s.cameras['robin-s-phone'].project, p.id);
    assert.equal(p.recording, true);
    ok(s, { op: 'clock.advance', minutes: 10 });
    ok(s, { op: 'shoot.wrap' });
    assert.equal(p.recording, false);
    assert.equal(shootLength(s, Object.values(s.shoots)[0]).footage, 10);
});

test('a private shoot has no project; its clip goes to Media as a private video', () => {
    const s = base();
    ok(s, { op: 'shoot.plan', title: 'Just us', private: true, idea: 'Slow morning', length: 10 });
    assert.equal(Object.keys(s.projects ?? {}).length, 0);
    ok(s, { op: 'shoot.start' });
    ok(s, { op: 'camera.set', camera: "Sam's phone", holder: 'Sam', target: 'Robin', shot: 'close', on: true });
    ok(s, { op: 'clock.advance', minutes: 7 });
    ok(s, { op: 'camera.set', camera: "Sam's phone", on: false });
    const clip = Object.values(s.media)[0];
    assert.equal(clip.project, null);
    assert.equal(clip.minutes, 7);
    assert.match(renderPrompt(s, { budget: 9000 }).text, /Filming "Just us" \(private: just for them, not for any channel\)/);
});

test('out of character and off script show in the notes; the tracker knows the shoot; model limits', () => {
    const s = base();
    ok(s, PLAN);
    ok(s, { op: 'shoot.start' }, 'model');
    ok(s, { op: 'shoot.offscript', note: 'she wakes up early' }, 'model');
    assert.match(shootFocus(s), /went off the plan: she wakes up early/);
    ok(s, { op: 'shoot.offscript', resolve: 'keep' });
    assert.equal(Object.values(s.shoots)[0].beats[1].text, '(kept) she wakes up early');
    ok(s, { op: 'shoot.ooc', on: true });
    assert.match(shootFocus(s), /out of character/);
    assert.equal(applyOp(s, { op: 'shoot.mark' }, { src: 'model' }).ok, false);
    assert.equal(applyOp(s, { op: 'shoot.start' }, { src: 'user' }).ok, false); // one on set at a time
    const tp = JSON.stringify(buildExtractionPrompt(s, [{ name: 'Sam', mes: 'Action.', is_user: true }]));
    assert.match(tp, /Shoot on set: \\"Coming home late\\"/);
    assert.match(tp, /- Shoots: while a shoot is on set/);
});

test('the full planner: draft, save, rename by id, start, lengths and pitch lines', async () => {
    const { shootsModel, shootDraft, draftLength, shootPlanOps, pitchLine } = await import('../src/dashboard.js');
    const s = base();
    const d = shootDraft(s);
    assert.equal(d.room, 'bedroom');
    assert.deepEqual(Object.entries(d.roles).filter(([, v]) => v).length, 3);
    assert.equal(shootPlanOps(s, d).error, 'Give the video a title.');
    Object.assign(d, { title: 'Morning light', idea: 'Slow, sleepy', length: '10', wardrobe: 'his shirt',
        beats: [{ text: 'She wakes up', minutes: '4', angle: 'wide' }, { text: 'He joins her', minutes: '', angle: 'pov' }, { text: '', minutes: '', angle: '' }] });
    const jordan = Object.values(s.characters).find(c => c.name === 'Jordan Vale').id;
    d.roles[jordan] = 'crew';
    assert.deepEqual(draftLength(d), { sum: 7, target: 10, planned: 10, final: 9, beats: 2, note: 'The beats fill ~7 min of the 10 min target.' });
    for (const op of shootPlanOps(s, d).ops) ok(s, op);
    const sh = Object.values(s.shoots)[0];
    assert.deepEqual(sh.beats, [{ text: 'She wakes up', minutes: 4, angle: 'wide' }, { text: 'He joins her', angle: 'pov' }]);
    assert.deepEqual([sh.room, sh.wardrobe, sh.length, sh.crew], ['bedroom', 'his shirt', 10, [jordan]]);
    // Edit by id: a new title renames the same plan (and keeps one plan).
    const e = shootDraft(s, sh.id);
    assert.equal(e.roles[jordan], 'crew');
    // A filming agreement makes its people cast (even out of the room); others in the room help.
    const t = base();
    const robin = Object.values(t.characters).find(c => c.name === 'Robin Hale');
    ok(t, { op: 'deal.propose', title: 'Make videos for the channel together', by: 'Sam', with: ['Robin'] });
    ok(t, { op: 'deal.respond', deal: Object.keys(t.deals)[0], who: 'Robin', answer: 'yes' });
    ok(t, { op: 'deal.propose', title: 'Drinks on Friday', by: 'Sam', with: ['Jordan Vale'] });
    ok(t, { op: 'deal.respond', deal: 'Drinks on Friday', who: 'Jordan Vale', answer: 'yes' });
    robin.location = 'harbor-view';
    const r2 = shootDraft(t).roles;
    assert.deepEqual([r2[robin.id], r2[jordan]], ['cast', 'crew']);
    e.title = 'Morning light (take two)';
    for (const op of shootPlanOps(s, e, { start: true }).ops) ok(s, op);
    assert.equal(Object.keys(s.shoots).length, 1);
    assert.equal(activeShoot(s).title, 'Morning light (take two)');
    const m = shootsModel(s);
    assert.equal(m.onSet.beats[0].now, true);
    assert.equal(m.partner, 'Robin');
    // Another plan cannot start while one is on set.
    assert.match(shootPlanOps(s, { ...shootDraft(s), title: 'Other' }, { start: true }).error, /still on set/);
    assert.match(pitchLine(s, null), /^\*I ask Robin what we should film next/);
    assert.match(pitchLine(s, e), /^\*I pitch Robin an idea for a video just for us: "Morning light \(take two\)", Slow, sleepy\. The way I see it: She wakes up; then He joins her\.\*$/);
});

test('the edit: a score from light, angles, beats, moments, retakes, editing, thumbnail and length', async () => {
    const { shootScore } = await import('../src/state/shoot.js');
    const s = base();
    ok(s, { ...PLAN, beats: PLAN.beats.slice(0, 2), length: 12 });
    ok(s, { op: 'skill.set', who: 'Robin', skill: 'editing', level: 75 });
    ok(s, { op: 'shoot.start' });
    const p = Object.values(s.projects)[0];
    ok(s, { op: 'camera.set', camera: "Sam's phone", holder: 'Sam', target: 'Robin', shot: 'pov', on: true, project: p.id });
    ok(s, { op: 'clock.advance', minutes: 6 });
    ok(s, { op: 'shoot.mark', note: 'the look', thumb: true });
    ok(s, { op: 'shoot.beat', to: 'next' });
    s.places.bedroom.light = 'dim';
    ok(s, { op: 'camera.set', camera: "Sam's phone", shot: 'close' });
    ok(s, { op: 'clock.advance', minutes: 7 });
    ok(s, { op: 'camera.set', camera: "Sam's phone", on: false });
    ok(s, { op: 'shoot.wrap' });
    const sh = Object.values(s.shoots)[0];
    assert.equal(sh.takes[0].light, 'dim');
    // Before anyone edits: the score with no editor, and with Robin.
    assert.equal(shootScore(s, sh).parts.find(x => x.key === 'editing').tip, 'Nobody has edited it yet.');
    const sc = shootScore(s, sh, { by: Object.values(s.characters).find(c => c.name === 'Robin Hale').id });
    const pts = Object.fromEntries(sc.parts.map(x => [x.key, x.points]));
    assert.deepEqual(pts, { light: 10, angles: 11, beats: 20, moments: 5, retakes: 7, editing: 15, thumb: 5, length: 5 });
    assert.equal(sc.score, 78);
    assert.match(sc.parts.find(x => x.key === 'moments').tip, /Mark more/);
    assert.equal(sc.final, 11);
    assert.match(sc.parts[0].tip, /Dim light/);
    // The edit: the project is ready, with that quality; the story hears how it came out.
    ok(s, { op: 'shoot.edit', by: 'Robin' }, 'model');
    assert.deepEqual([p.stage, p.quality, sh.edit.score], ['ready', 7.8, 78]);
    assert.match(renderPrompt(s, { budget: 9000 }).text, /Edited, NOT posted yet: "Coming home late", a 11 min cut by Robin; it came out well \(78\/100\); weak spots: light, natural moments\. Naming and describing it is the fun part: ideas get thrown around and built on, and a good-enough title is picked fast; nobody grades anyone's suggestions\./);
    assert.equal(applyOp(s, { op: 'shoot.edit', thumb: 4 }, { src: 'user' }).ok, false);
});

test('a planned shoot filmed without the shoot tools is done once its video has a take or is posted', () => {
    const s = base();
    ok(s, PLAN);
    const p = Object.values(s.projects)[0];
    ok(s, { op: 'project.asset', project: p.id, kind: 'take', label: 'Take 1', detail: '13 min' });
    const sh = Object.values(s.shoots)[0];
    assert.equal(sh.status, 'wrapped');
    assert.equal(sh.filmedOutside, true);
    assert.doesNotMatch(renderPrompt(s, { budget: 9000 }).text, /Planned shoot/);
    // A plan with nothing filmed stays planned.
    ok(s, { ...PLAN, title: 'Another night' });
    assert.equal(Object.values(s.shoots).find(x => x.title === 'Another night').status, 'planned');
});
