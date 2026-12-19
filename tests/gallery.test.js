import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { galleryLines } from '../src/state/gallery.js';
import { trackerGroups, buildExtractionPrompt } from '../src/extract.js';
import { copyMediaOps, deleteMediaOps, mediaModel, recordMediaOps, sendMediaOps, textsModel } from '../src/dashboard.js';

// Monday, October 5, 2026, 9:30 AM
function base() {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'gal', title: 'G', version: '1.0.0',
        start: { time: '2026-10-05T09:30', ops: [
            { op: 'place.add', name: 'Apartment' },
            { op: 'place.add', name: 'Living room', parent: 'Apartment' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Living room' },
            { op: 'char.add', name: 'Robin Hale', location: 'Living room' },
            { op: 'scene.set', location: 'Living room' },
            { op: 'item.add', name: 'Smartphone', owner: 'Sam Carter', kind: 'equipment', holder: { type: 'carried', ref: 'Sam Carter' } },
            { op: 'item.add', name: 'Smartphone', owner: 'Robin Hale', kind: 'equipment', holder: { type: 'carried', ref: 'Robin Hale' } },
            { op: 'item.add', name: 'Laptop', owner: 'Robin Hale', kind: 'equipment', holder: { type: 'place', ref: 'Living room' } },
            { op: 'item.add', name: 'External disk', kind: 'equipment', holder: { type: 'place', ref: 'Living room' } },
        ] },
    });
}
const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); return r; };
const no = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, false, `${JSON.stringify(op)} should fail`); return r; };
const only = s => Object.values(s.media)[0];

test('a photo taken on someone\u2019s phone lands on that phone, taken by them, private by default', () => {
    const s = base();
    ok(s, { op: 'media.add', kind: 'photo', title: 'Robin in the green dress', by: 'Sam', shows: ['Robin'], on: "Sam's phone" });
    const m = only(s);
    assert.deepEqual(m.by, ['sam-carter']);
    assert.deepEqual(m.shows, ['robin-hale']);
    assert.equal(m.purpose, 'private');
    assert.equal(m.copies.length, 1);
    assert.equal(s.items[m.copies[0].item].owner, 'sam-carter');
    assert.equal(m.copies[0].holder, 'sam-carter');
    assert.match(galleryLines(s).join('\n'), /Photo "Robin in the green dress" \(9:30 AM; taken by Sam; shows Robin; private\): copies: Sam's smartphone\./);
});

test('sending by text gives the other person a copy on their phone and a text with it', () => {
    const s = base();
    ok(s, { op: 'media.add', kind: 'video', title: 'The thing Robin asked for', by: 'Sam', on: "Sam's phone" }, 'user');
    const m = only(s);
    const r = sendMediaOps(s, { media: m.id, to: 'Robin', caption: 'as requested' });
    assert.match(r.line, /^\*I send Robin the video "The thing Robin asked for" by text: "as requested"\.\*$/);
    for (const op of r.ops) ok(s, op, 'user');
    assert.equal(m.copies.length, 2);
    assert.equal(m.copies[1].holder, 'robin-hale');
    assert.equal(s.items[m.copies[1].item].owner, 'robin-hale');
    const t = textsModel(s).threads[0];
    assert.equal(t.name, 'Robin Hale');
    assert.equal(t.last.text, '[Video: The thing Robin asked for] as requested');
    // Robin can send it on, even to someone outside this story; Sam cannot send what Sam no longer has.
    ok(s, { op: 'media.send', media: m.id, from: 'Robin', to: 'Jordan Vale', via: 'email' });
    const out = m.copies.at(-1);
    assert.equal(out.holder, 'Jordan Vale');
    assert.equal(out.where, "Jordan Vale's email");
    assert.equal(mediaModel(s).list[0].holders.find(h => h.name === 'Jordan Vale').kind, 'outside');
    ok(s, { op: 'media.delete', media: m.id, from: "Sam's phone" }, 'user');
    no(s, { op: 'media.send', media: m.id, from: 'Sam', to: 'Robin' });
});

test('copies move between devices only when someone copies, moves or deletes them', () => {
    const s = base();
    ok(s, { op: 'media.add', kind: 'photo', title: 'Harbor sunset', by: 'Robin', on: "Robin's phone" });
    const m = only(s);
    ok(s, { op: 'media.copy', media: m.id, to: 'Laptop' });
    ok(s, { op: 'media.copy', media: m.id, to: 'External disk', from: 'Laptop', move: true });
    assert.deepEqual(m.copies.map(c => c.where), ['Smartphone', 'External disk']);
    no(s, { op: 'media.copy', media: m.id, to: 'External disk' });
    ok(s, { op: 'media.copy', media: m.id, to: 'a thumb drive in the glovebox' });
    ok(s, { op: 'media.upload', media: m.id, to: 'a cloud folder' });
    assert.match(galleryLines(s).join('\n'), /copies: Robin's smartphone, External disk \(shared\), a thumb drive in the glovebox, a cloud folder \(online\)\./);
    const r = copyMediaOps(s, { media: m.id, to: 'Laptop' });
    assert.match(r.line, /^\*I copy the photo "Harbor sunset" to Robin's laptop\.\*$/);
    ok(s, { op: 'media.delete', media: m.id, all: true });
    assert.match(galleryLines(s).join('\n'), /no copies left \(deleted\)/);
    assert.equal(deleteMediaOps(s, { media: m.id, copy: 'copy' }).error, 'That copy is gone already.');
});

test('a channel take is recorded by everyone in the project, on the camera that shot it', () => {
    const s = base();
    ok(s, { op: 'project.add', title: 'First video', participants: ['Sam', 'Robin'] }, 'user');
    ok(s, { op: 'camera.set', camera: "Robin's phone", place: 'Living room', target: 'Robin', project: 'first-video', on: true });
    ok(s, { op: 'clock.advance', minutes: 20 });
    ok(s, { op: 'camera.set', camera: "Robin's phone", on: false });
    const m = only(s);
    assert.equal(m.kind, 'video');
    assert.equal(m.purpose, 'channel');
    assert.deepEqual(m.by.sort(), ['robin-hale', 'sam-carter']);
    assert.equal(m.minutes, 20);
    assert.equal(s.items[m.copies[0].item].owner, 'robin-hale');
    // A still photo from a camera is recorded too, by whoever holds it.
    ok(s, { op: 'camera.set', camera: "Sam's phone", holder: 'Sam', target: 'Robin', shot: 'medium', photo: true });
    const p = Object.values(s.media).find(x => x.kind === 'photo');
    assert.deepEqual(p.by, ['sam-carter']);
    assert.equal(s.items[p.copies[0].item].owner, 'sam-carter');
});

test('the player records from the dashboard on their own phone, and the story is told', () => {
    const s = base();
    const r = recordMediaOps(s, { kind: 'photo', title: 'Robin asleep on the couch', shows: ['Robin'] });
    assert.match(r.line, /^\*I take a photo on my smartphone: Robin asleep on the couch\.\*$/);
    for (const op of r.ops) ok(s, op, 'user');
    assert.equal(s.items[only(s).copies[0].item].owner, 'sam-carter');
    assert.match(renderPrompt(s, { budget: 8000 }).text, /Photos and videos:[\s\S]*Robin asleep on the couch/);
    assert.equal(recordMediaOps(s, { title: ' ' }).error, 'Say what it is.');
});

test('the tracker sees photos and videos by id, and "send it" brings the media rules once something exists', () => {
    const s = base();
    assert.ok(!trackerGroups(s, 'Can you send it to me?').has('media'));
    ok(s, { op: 'media.add', kind: 'photo', title: 'Pier selfie', by: 'Robin', on: "Robin's phone" });
    assert.ok(trackerGroups(s, 'Can you send it to me?').has('media'));
    const p = buildExtractionPrompt(s, [{ name: 'Sam', mes: 'Send me the selfie', is_user: true }]);
    const text = typeof p === 'string' ? p : JSON.stringify(p);
    assert.match(text, /Media: photo \\?"Pier selfie\\?" \[pier-selfie\] copies: Robin's smartphone/);
    assert.match(text, /media\.send/);
});

test('releasing a project puts its footage on the platform too', () => {
    const s = base();
    ok(s, { op: 'account.add', name: 'Biz', cents: 0, owner: 'Robin' }, 'campaign');
    ok(s, { op: 'outlet.add', name: 'Starlight', registered: true, priceCents: 1500, payoutAccount: 'Biz' }, 'campaign');
    ok(s, { op: 'project.add', title: 'First video', participants: ['Sam', 'Robin'] }, 'user');
    ok(s, { op: 'project.record', project: 'first-video', on: true }, 'user');
    ok(s, { op: 'project.record', project: 'first-video', on: false }, 'user');
    ok(s, { op: 'project.release', project: 'first-video', outlet: 'Starlight' }, 'user');
    const m = only(s);
    assert.match(galleryLines(s).join('\n'), /for the channel; posted on Starlight\): copies: the camera it was shot on, Starlight \(online\)\./);
    assert.equal(m.copies.at(-1).public, true);
});
