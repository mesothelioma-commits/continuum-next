// v0.79: picture prompts for photos and videos taken in the story.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { directShot, videoPrompt, imagineCommand } from '../src/director.js';

globalThis.SillyTavern ??= { getContext: () => ({ chat: [], chatMetadata: {}, extensionSettings: {} }) };
const { findFrames } = await import('../src/shots.js');

function base() {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'shots', title: 'S', version: '1.0.0',
        start: { time: '2026-10-06T20:00', ops: [
            { op: 'place.add', name: 'Harbor View' },
            { op: 'place.add', name: 'Bedroom', parent: 'Harbor View', kind: 'room' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Bedroom', visual: '30-year-old man, short dark hair' },
            { op: 'char.add', name: 'Robin Hale', location: 'Bedroom', visual: '29-year-old woman, long red hair', mood: 'giggly' },
            { op: 'item.add', name: "Sam's phone", holder: 'Sam' },
            { op: 'scene.set', location: 'Bedroom' },
        ] },
    });
}
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); return r; };

test('v0.79: directShot frames the shot the way it was taken, in tags or sentences', () => {
    const s = base();
    ok(s, { op: 'mark.add', on: 'Robin Hale', what: 'paint on her cheek', where: 'face' });
    const tags = directShot(s, { people: ['robin-hale'], holder: 'sam-carter', shot: 'close', moment: 'Robin laughing at the camera' });
    assert.match(tags.prompt, /^amateur smartphone photo, close-up, shot by sam, handheld, one person, robin laughing at the camera, 29-year-old woman, long red hair/);
    assert.match(tags.prompt, /paint on her cheek/);
    assert.doesNotMatch(tags.prompt, /Robin:/);
    assert.deepEqual([tags.width, tags.height], [832, 1216]);
    const sent = directShot(s, { people: ['robin-hale'], holder: null, shot: 'wide', kind: 'video', style: 'sentences' });
    assert.match(sent.prompt, /^Still frame from amateur home video, wide shot, full bodies, camera set down and left running, static angle, horizontal frame, showing one person\. Robin: 29-year-old woman/);
    assert.deepEqual([sent.width, sent.height], [1216, 832]);
    const selfie = directShot(s, { people: ['sam-carter'], holder: 'sam-carter', shot: 'selfie', moment: 'Photo of Sam, 8:00 PM' });
    assert.match(selfie.prompt, /selfie at arm's length, taken by sam/);
    assert.doesNotMatch(selfie.prompt, /photo of sam, 8:00/);
});

test('v0.79: videoPrompt is plain sentences about motion and the camera', () => {
    const s = base();
    const v = videoPrompt(s, { people: ['robin-hale'], holder: 'sam-carter', shot: 'pov', moment: 'She pulls him onto the bed' });
    assert.match(v, /^Amateur vertical phone video, about five seconds, real and unpolished\. First-person view from Sam, one-handed/);
    assert.match(v, /What happens: She pulls him onto the bed\./);
    assert.match(v, /Setting: bedroom, evening\./);
});

test('v0.79: imagineCommand can keep the picture out of the chat', () => {
    assert.match(imagineCommand({ prompt: 'a', quiet: true }), /^\/imagine extend=false quiet=true a$/);
});

test('v0.79: findFrames finds a photo at its message and a video at its start, beats and marks', () => {
    const states = [];
    const s = base();
    states[0] = structuredClone(s);
    ok(s, { op: 'media.add', kind: 'photo', title: 'Robin on the bed, close', by: 'Sam', shows: ['Robin Hale'] });
    states[1] = structuredClone(s);
    ok(s, { op: 'project.add', title: 'Our tape', kind: 'video', participants: ['Sam Carter', 'Robin Hale'] });
    ok(s, { op: 'camera.set', camera: "Sam's phone", place: 'Bedroom', target: 'Robin Hale', shot: 'wide', project: 'Our tape', on: true });
    states[2] = structuredClone(s);
    states[3] = structuredClone(s);
    ok(s, { op: 'camera.set', camera: "Sam's phone", on: false });
    states[4] = structuredClone(s);
    const ops = [[], [{ op: 'media.add', title: 'Robin on the bed, close' }], [{ op: 'camera.set', project: 'Our tape', on: true }], [{ op: 'shoot.mark', note: 'the laugh' }], [{ op: 'camera.set', on: false }]];
    const env = { now: states[4], length: 5, opsAt: i => ops[i], stateAt: i => states[i] };
    const photo = findFrames(env, Object.values(states[4].media).find(m => m.kind === 'photo').id);
    assert.equal(photo.length, 1);
    assert.equal(photo[0].index, 1);
    assert.equal(photo[0].shot.shot, 'close');
    assert.deepEqual(photo[0].shot.people, ['robin-hale']);
    const video = findFrames(env, Object.values(states[4].media).find(m => m.kind === 'video').id);
    assert.deepEqual(video.map(f => [f.index, f.label]), [[2, 'Rolling'], [3, 'Marked: the laugh'], [3, 'Last moment']]);
    assert.equal(video[0].shot.shot, 'wide');
});

test('v0.80: a storyboard frames each beat from the plan, not from what they wear now', async () => {
    const { storyboardFrames, promptsFor } = await import('../src/shots.js');
    const s = base();
    ok(s, { op: 'place.add', name: 'Bathroom', parent: 'Harbor View', kind: 'room' });
    ok(s, { op: 'shoot.plan', title: 'Bath night', room: 'Bathroom', wardrobe: 'a white towel', cast: ['Sam Carter', 'Robin Hale'],
        beats: [{ text: 'Robin runs the bath', angle: 'wide' }, { text: 'Sam films her from the doorway', angle: 'pov' }] });
    const id = Object.keys(s.shoots)[0];
    const frames = storyboardFrames(s, id);
    assert.deepEqual(frames.map(f => [f.key, f.shot.shot, f.shot.holder]), [['beat-1', 'wide', null], ['beat-2', 'pov', 'sam-carter']]);
    assert.deepEqual(frames[1].shot.people, ['robin-hale']);
    const p = promptsFor(s, frames[0], 'tags');
    assert.match(p.prompt, /robin runs the bath/);
    assert.match(p.prompt, /wearing a white towel/);
    assert.match(p.prompt, /bathroom/);
    assert.doesNotMatch(p.prompt, /giggly expression/);
    assert.match(p.video, /Wearing: a white towel\./);
});

test('v0.80: the live still follows the rolling camera and the current beat', async () => {
    const { liveFrame } = await import('../src/shots.js');
    const s = base();
    assert.equal(liveFrame(s), null);
    ok(s, { op: 'shoot.plan', title: 'Our tape', cast: ['Sam Carter', 'Robin Hale'], beats: ['She laughs at the camera', 'He kisses her'] });
    ok(s, { op: 'shoot.start', shoot: 'Our tape' });
    ok(s, { op: 'camera.set', camera: "Sam's phone", target: 'Robin Hale', shot: 'close', holder: 'Sam', on: true });
    const f = liveFrame(s);
    assert.equal(f.shot.shot, 'close');
    assert.equal(f.shot.holder, 'sam-carter');
    assert.equal(f.shot.moment, 'She laughs at the camera');
});

test('v0.81: the face workflow keeps one face through IP-Adapter and uses the chosen model', async () => {
    const { faceWorkflow, FACE_NODE } = await import('../src/comfy.js');
    const FACE_NODE_SOURCE = (await import('node:fs')).readFileSync(new URL('../extras/comfyui/cn_load_image_base64.py', import.meta.url), 'utf8');
    const wf = faceWorkflow({ prompt: 'a', negative: 'b', width: 832, height: 1216, face: 'QUJD', model: 'm.safetensors', steps: '30', cfg: 5, seed: 7 });
    assert.equal(wf[2].class_type, FACE_NODE);
    assert.equal(wf[3].inputs.preset, 'PLUS FACE (portraits)');
    assert.deepEqual(wf[8].inputs.model, ['4', 0]);
    assert.equal(wf[8].inputs.steps, 30);
    assert.equal(wf[4].inputs.weight, 0.6);
    assert.equal(wf[1].inputs.ckpt_name, 'm.safetensors');
    assert.throws(() => faceWorkflow({ prompt: 'a', model: 'm' }), /No face/);
    assert.match(FACE_NODE_SOURCE, new RegExp(`"${FACE_NODE}": CNLoadImageBase64`));
});
