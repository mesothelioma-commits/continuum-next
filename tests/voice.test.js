import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOp } from '../src/state/ops.js';
import { emptyState } from '../src/state/model.js';
import { neverPhrases, voiceLines, wantsAmerican } from '../src/state/voice.js';
import { measure } from '../src/style.js';

const U = { src: 'user', limits: {} };
function cast() {
    const s = emptyState();
    for (const op of [
        { op: 'place.add', name: 'Kitchen', kind: 'room' },
        { op: 'char.add', name: 'Robin Hale', location: 'Kitchen' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Kitchen' },
        { op: 'scene.set', location: 'Kitchen' },
        { op: 'voice.set', who: 'Robin Hale', dialect: 'American English', manner: 'Warm, quick, teasing.', names: 'calls him Carter', phrases: 'you absolute dork; okay, hear me out', never: ['"mate"', 'speeches about doing things halfway'], examples: 'I saved you the corner piece. Obviously the worse one.' },
        { op: 'voice.set', who: 'Sam Carter', manner: 'Dry.' },
    ]) { const r = applyOp(s, op, U); assert.ok(r.ok, `${op.op}: ${r.reason}`); }
    return s;
}

test('the voice sheet goes with every reply, for the characters the model writes, never the player', () => {
    const s = cast();
    const lines = voiceLines(s);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /^- Robin \(American English\): Warm, quick, teasing\. Names: calls him Carter Sounds like: "you absolute dork", "okay, hear me out" \(as flavor, not every reply\) Never: "mate"; speeches about doing things halfway Example lines/);
    assert.ok(wantsAmerican(s));
    const r = applyOp(s, { op: 'voice.set', who: 'Robin Hale', manner: 'x' }, { src: 'model', limits: {} });
    assert.equal(r.ok, false, 'automatic tracking cannot change a voice');
});

test('a quoted "never" phrase in recent dialogue becomes a cue; narration does not count', () => {
    const s = cast();
    const never = neverPhrases(s);
    assert.deepEqual(never, [{ who: 'Robin', phrase: 'mate' }]);
    const style = { window: 8, enabled: true };
    assert.equal(measure(['*She looks at her mate across the room.* "Hey."'], style, { never }).cues.filter(c => c.kind === 'never').length, 0);
    assert.equal(measure(['"Cheers, mate." *She grins.*'], style, { never }).cues.filter(c => c.kind === 'never').length, 1);
    assert.equal(measure(['"My roommate is late."'], style, { never }).cues.filter(c => c.kind === 'never').length, 0, 'whole words only');
});
