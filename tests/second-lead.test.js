// v0.99.58: a second lead holds as steady as the card's character: a written profile goes with every
// turn, the tracker reads replies as the story (not as the card's character), and a fact about someone
// away that they are not told is held for a check instead of saved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { buildExtractionPrompt, screen, absentSubject } from '../src/extract.js';

const world = () => buildBase({ format: CAMPAIGN_FORMAT, id: 'sl', title: 'SL', version: '1.0.0', start: { time: '2026-11-07T10:00', ops: [
    { op: 'place.add', name: 'Harbor View', kind: 'apartment' },
    { op: 'place.add', name: 'Kitchen', parent: 'Harbor View', kind: 'room' },
    { op: 'place.add', name: 'Downtown', kind: 'town' },
    { op: 'char.add', name: 'Sam Carter', player: true, location: 'Kitchen' },
    { op: 'char.add', name: 'Robin Hale', location: 'Downtown', activity: 'at the gym' },
    { op: 'char.add', name: 'Alex Moore', location: 'Kitchen' },
] } });

test('v0.99.58: a written profile is sent every turn and only by hand', () => {
    const s = world();
    assert.equal(applyOp(s, { op: 'char.profile', char: 'Alex Moore', text: 'Grew up by the sea. Talks fast when nervous.' }, { src: 'model' }).ok, false);
    assert.ok(applyOp(s, { op: 'char.profile', char: 'Alex Moore', text: 'Grew up by the sea.\nTalks fast when nervous.' }, { src: 'user' }).ok);
    const p = renderPrompt(s, { budget: 3000 }).text;
    assert.match(p, /Who they are \(each is their own person/);
    assert.match(p, /- Alex Moore: Grew up by the sea\. Talks fast when nervous\./);
    applyOp(s, { op: 'char.profile', char: 'Alex Moore', text: '' }, { src: 'user' });
    assert.doesNotMatch(renderPrompt(s, { budget: 3000 }).text, /Who they are/);
});

test('v0.99.58: the tracker reads a reply as the story, and holds a fact credited to someone away', () => {
    const s = world();
    const { prompt, systemPrompt } = buildExtractionPrompt(s, [{ name: 'Robin Hale', is_user: false, mes: 'Alex laughs. "I showed my mother the video."' }]);
    assert.match(prompt, /### Story reply \(written under Robin Hale's card; anyone may speak or act in it\)/);
    assert.doesNotMatch(prompt, /### Robin Hale:/);
    assert.match(systemPrompt, /Who did it:/);
    const wrong = { op: 'fact.add', text: "Robin showed her mother the video. Her mother approved.", knownBy: ['Sam Carter', 'Alex Moore'] };
    assert.deepEqual(absentSubject(s, wrong), { name: 'Robin', here: ['Alex'] });
    const r = screen([wrong], { state: s });
    assert.equal(r.keep.length, 0);
    assert.match(r.dropped[0].reason, /Robin is not here[^]*Alex said or did/);
    // Where she is, something she is told, or someone present: kept.
    for (const ok of [
        { op: 'fact.add', text: 'Robin is at the gym until one.', knownBy: ['Sam Carter', 'Alex Moore'] },
        { op: 'fact.add', text: 'Robin showed her mother the video.', knownBy: ['Robin Hale', 'Sam Carter'] },
        { op: 'fact.add', text: 'Alex showed her mother the video.', knownBy: ['Sam Carter', 'Alex Moore'] },
        { op: 'fact.add', text: 'Robin showed her mother the video.' },
    ]) assert.equal(screen([ok], { state: s }).keep.length, 1, ok.text);
});
