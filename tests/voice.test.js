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

test('v0.86: the tic tracker finds a pet phrase over a long window, not places or everyday speech', async () => {
    const { findTics, chatTics, ticCues } = await import('../src/tics.js');
    const filler = i => [`"I don't know what you want from me, Sam. Not ${i} times."`, `"Put the ${i} bags in the car."`, `"Honestly? Give me ${i} minutes."`][i % 3];
    const replies = Array.from({ length: 40 }, (_, i) => i % 5 === 0
        ? `*She folds her arms.* "Here's what I'll say about ${['the rent', 'this', 'Tuesday', 'your mother'][i % 4]}: it waits. Do it properly." ${filler(i)}`
        : `*She looks out the window.* ${filler(i)} "Number ${i}."`);
    const tics = findTics(replies, { names: ['Sam Carter', 'Robin Hale'] });
    const phrases = tics.map(t => t.phrase);
    assert.ok(phrases.includes("here's what i'll say about"), phrases.join(' | '));
    assert.ok(phrases.includes('proper'), 'properly counts as proper');
    assert.ok(phrases.includes('honestly'), 'a filler word said in a third of replies');
    assert.ok(!phrases.some(p => /car|don't know|sam/.test(p)), `no places, everyday speech or names: ${phrases.join(' | ')}`);
    assert.equal(tics.find(t => t.phrase === 'proper').count, 8);
    // Banned or marked fine: not a tic any more.
    assert.deepEqual(findTics(replies, { names: ['Sam Carter'], skip: ['"here\'s what I\'ll say"', '"proper"', 'honestly'] }), []);
    // Too few replies to judge.
    assert.deepEqual(findTics(replies.slice(0, 8)), []);
    // From a chat: by the name on the message, never the player's messages.
    const s = cast();
    const chat = replies.flatMap(mes => [{ is_user: true, name: 'Sam Carter', mes: '"Here\'s what I\'ll say about it. Properly."' }, { is_user: false, name: 'Robin Hale', mes }]);
    const t = chatTics(s, chat);
    assert.equal(t.length, 1);
    assert.equal(t[0].name, 'Robin Hale');
    assert.match(ticCues(s, chat)[0].text, /^Robin has pet phrases: "honestly" \(in 13 of 40 recent replies\), "here's what i'll say about" \(in 8 of 40 recent replies\), "proper" \(in 8 of 40 recent replies\)\. Leave them out/);
});

test('v0.86: banning a tic adds it, quoted, to the Never list; Fine stops the flag; a full list refuses', () => {
    const s = cast();
    assert.ok(applyOp(s, { op: 'voice.tic', who: 'Robin Hale', phrase: 'proper', forms: ['proper', 'properly'] }, U).ok);
    assert.deepEqual(s.voices[s.characters[Object.keys(s.characters).find(k => s.characters[k].name === 'Robin Hale')].id].never.slice(-2), ['"proper"', '"properly"']);
    assert.ok(applyOp(s, { op: 'voice.tic', who: 'Robin Hale', phrase: 'you know what', ban: false }, U).ok);
    const v = Object.values(s.voices).find(x => x.ticsOk);
    assert.deepEqual(v.ticsOk, ['you know what']);
    assert.equal(applyOp(s, { op: 'voice.tic', who: 'Robin Hale', phrase: 'x' }, { src: 'model', limits: {} }).ok, false);
    assert.ok(applyOp(s, { op: 'voice.set', who: 'Robin Hale', never: Array.from({ length: 16 }, (_, i) => `"w${i}"`) }, U).ok);
    const r = applyOp(s, { op: 'voice.tic', who: 'Robin Hale', phrase: 'honestly' }, U);
    assert.equal(r.ok, false);
    assert.match(r.reason, /Never list is full \(16 of 16\)/);
});

test('v0.86: a list that is too full or an entry too long is noted on the sheet, until that field is set again', async () => {
    const s = cast();
    const id = Object.values(s.characters).find(c => c.name === 'Robin Hale').id;
    const never = [...Array.from({ length: 17 }, (_, i) => `"w${i}"`), 'one more', `"${'x'.repeat(90)}"`];
    assert.ok(applyOp(s, { op: 'voice.set', who: 'Robin Hale', never }, U).ok);
    assert.equal(s.voices[id].never.length, 16);
    assert.match(s.voices[id].cut.never, /^Never: full at 16: 3 more dropped \("\\"w16\\""|^Never: full at 16: 3 more dropped/);
    assert.match(s.voices[id].cut.never, /"one more"/);
    assert.ok(applyOp(s, { op: 'voice.set', who: 'Robin Hale', dialect: 'x'.repeat(70) }, U).ok);
    assert.match(s.voices[id].cut.dialect, /^Dialect: cut to 60 characters/);
    assert.ok(s.voices[id].cut.never, 'another field leaves the note');
    const { healthChecks } = await import('../src/health.js');
    assert.ok(healthChecks({ state: s, chat: [] }).some(c => c.id === 'voice-cut' && c.level === 'watch'));
    assert.ok(applyOp(s, { op: 'voice.set', who: 'Robin Hale', never: ['"mate"'], dialect: 'American English' }, U).ok);
    assert.equal(s.voices[id].cut, undefined);
    assert.ok(!healthChecks({ state: s, chat: [] }).some(c => c.id === 'voice-cut'));
});

test('v0.86: a habit reaches the prompt only when its topic comes up', () => {
    const s = cast();
    assert.ok(applyOp(s, { op: 'voice.set', who: 'Robin Hale', habits: 'title, caption, description: pitches three ideas at once, one a terrible pun\nthe rent: changes the subject' }, U).ok);
    assert.equal(voiceLines(s).join('').includes('pitches'), false, 'no talk, no habit');
    assert.equal(voiceLines(s, { talk: 'We should eat.' }).join('').includes('pitches'), false);
    const line = voiceLines(s, { talk: '"What about the captions?"' })[0];
    assert.match(line, /Now that caption has come up: pitches three ideas at once, one a terrible pun/);
    assert.ok(!line.includes('changes the subject'));
    // A habit without topic words is refused, and the sheet stays as it was.
    const before = JSON.stringify(s.voices);
    const r = applyOp(s, { op: 'voice.set', who: 'Robin Hale', manner: 'Changed.', habits: 'just be nice' }, U);
    assert.equal(r.ok, false);
    assert.equal(JSON.stringify(s.voices), before);
    // Objects work too; an empty list clears them.
    assert.ok(applyOp(s, { op: 'voice.set', who: 'Robin Hale', habits: [{ when: ['naming'], does: 'jumps in first' }] }, U).ok);
    assert.match(voiceLines(s, { talk: 'naming it now' })[0], /Now that naming has come up: jumps in first/);
    assert.ok(applyOp(s, { op: 'voice.set', who: 'Robin Hale', habits: '' }, U).ok);
    assert.equal(Object.values(s.voices).some(v => v.habits), false);
});

test('v0.87: a one-word sentence said again and again ("Right.") is a tic; the same gesture in the narration is named too', async () => {
    const { findTics, findGestures } = await import('../src/tics.js');
    const lines = ['the coffee is on', 'we should go to the pier', 'that light is good', 'my back hurts a bit', 'the rain is loud tonight', 'you look tired', 'that was fun', 'I want pancakes', 'the cat next door is back', 'we need milk'];
    const replies = lines.map((l, i) => i % 5 === 4
        ? `*Robin stretches.* "Yeah. ${l}."`
        : `*Robin's eyebrows go up.* "Right. ${l}." *She tips her head at him.*`);
    replies.push(...replies.slice(0, 10));
    const tics = findTics(replies, { names: ['Robin Hale', 'Sam Carter'] }).map(t => t.phrase);
    assert.ok(tics.includes('right.'), tics.join(', '));
    assert.ok(!tics.includes('yeah.'), 'said now and then is not a tic');
    const g = findGestures(replies, { names: ['Robin Hale', 'Sam Carter'] }).map(t => t.phrase);
    assert.ok(g.includes('her eyebrows go up') && g.includes('she tips her head'), g.join(', '));
    assert.deepEqual(findGestures(replies.map(r => r.replace(/\*[^*]*\*/g, '')), { names: ['Robin Hale'] }), [], 'no action lines, no gestures');
});

test('v0.87.1: untic takes one-word tics and repeated gestures out of the copy the model reads', async () => {
    const { untic } = await import('../src/tics.js');
    const { unticHistory } = await import('../src/inject.js');
    const t = { words: ['right.'], gestures: ['her eyebrows go up', 'she tips her head'], name: 'Robin Hale' };
    assert.equal(untic('*Robin sits back.*\n\n"Right. Export it, then." *Her eyebrows go up.* "And the title?"', t),
        '*Robin sits back.*\n\n"Export it, then. And the title?"');
    assert.equal(untic('"Right, but you missed a word." *Robin tips her head. She grins.*', t), '"But you missed a word." *She grins.*');
    assert.equal(untic('"Right." *She tips her head.*\n\n"Righteous, all right."', t), '"Righteous, all right."');
    const reply = n => ({ name: 'Robin Hale', mes: `"Right. Take ${n}." *Her eyebrows go up.* "Go on."` });
    const saved = Array.from({ length: 30 }, (_, i) => reply(i));
    const copy = saved.map(x => ({ ...x }));
    const s = { characters: { robin: { id: 'robin', name: 'Robin Hale' }, sam: { id: 'sam', name: 'Sam Carter', player: true } }, voices: {} };
    assert.equal(unticHistory(copy, s), 30);
    assert.equal(copy[0].mes, '"Take 0. Go on."');
    assert.equal(saved[0].mes, '"Right. Take 0." *Her eyebrows go up.* "Go on."');
});

test('v0.91.1: the model\'s copy loses "And Sam —" directions and "A pause while…" filler beats', async () => {
    const { untic } = await import('../src/tics.js');
    const t = '"Fine." *A pause while she works through it.* "And Sam — read it to me first. So Sam — no rush."';
    assert.equal(untic(t, { name: 'Robin Hale', address: ['Sam'], beats: true }), '"Fine. Read it to me first. No rush."');
    assert.equal(untic(t, { name: 'Robin Hale' }), t, 'nothing changes without them');
});

test('v0.92: a home mood shows beside a passing one; the tone check reminds who someone is when replies go flat', async () => {
    const { toneCues, toneScore } = await import('../src/tics.js');
    const { renderPrompt } = await import('../src/render.js');
    const s = cast();
    applyOp(s, { op: 'voice.set', who: 'Robin', manner: 'Bubbly first: warm and giggly. Funny underneath.', home: 'bubbly', examples: ['Ow. Worth it.'], tone: { signs: ['laugh', 'giggl', 'grin', 'tease', '!'], drift: ['works her jaw', 'we said'] } }, { src: 'campaign' });
    applyOp(s, { op: 'char.set', char: 'Robin', mood: 'dry, calm' }, { src: 'user' });
    assert.match(renderPrompt(s, { budget: 100000 }).text, /mood: dry, calm \(usually bubbly; back to it once this passes\)/);
    applyOp(s, { op: 'char.set', char: 'Robin', mood: 'bubbly, giddy' }, { src: 'user' });
    assert.match(renderPrompt(s, { budget: 100000 }).text, /mood: bubbly, giddy[;,\n]/);
    assert.deepEqual(toneScore('*She laughs.* "No way! Stop!" *She grins.*', Object.values(s.voices).find(v => v.tone).tone), { signs: 4, drift: 0 });
    const flat = { name: 'Robin Hale', mes: '*She works her jaw.* "We said before, nothing tonight."' };
    const fun = { name: 'Robin Hale', mes: '*She giggles.* "Oh my god, yes!" *She grins at him.*' };
    const chat = [{ name: 'Robin Hale', mes: 'hi' }, ...[flat, flat, flat, fun].flatMap(r => [{ is_user: true, name: 'Sam', mes: 'ok' }, r])];
    const cue = toneCues(s, chat);
    assert.equal(cue.length, 1);
    assert.match(cue[0], /Robin's last replies have been flatter.*usually bubbly.*Bubbly first: warm and giggly\. Like: "Ow\. Worth it\."/);
    const better = [{ name: 'Robin Hale', mes: 'hi' }, ...[flat, fun, flat, fun].flatMap(r => [{ is_user: true, name: 'Sam', mes: 'ok' }, r])];
    assert.deepEqual(toneCues(s, better), []);
});

test('v0.93.1: the tone check also says when a sign turns into filler, and bare laughs leave the model\'s copy', async () => {
    const { toneCues, ticsToStrip, untic } = await import('../src/tics.js');
    const s = cast();
    applyOp(s, { op: 'voice.set', who: 'Robin', manner: 'Bubbly first.', home: 'bubbly', tone: { signs: ['laugh', 'giggl', 'grin', '!'], drift: ['we said'] } }, { src: 'campaign' });
    const gig = { name: 'Robin Hale', mes: '*She giggles.* "Arms. Now." *She burrows into him, giggling.*' };
    const quiet = { name: 'Robin Hale', mes: '*She goes still, then presses her face into his chest.* "More of them."' };
    const chat = [{ name: 'Robin Hale', mes: 'hi' }, ...[gig, gig, quiet, gig].flatMap(r => [{ is_user: true, name: 'Sam', mes: 'ok' }, r])];
    const cue = toneCues(s, chat);
    assert.equal(cue.length, 1);
    assert.match(cue[0], /Robin's last replies have leaned on giggling\. This reply, none of it in the narration/);
    const t = ticsToStrip(s, chat).get('Robin Hale');
    assert.equal(t.laughs, true);
    assert.equal(untic(gig.mes, t), '"Arms. Now." *She burrows into him, giggling.*');
    const mixed = [{ name: 'Robin Hale', mes: 'hi' }, ...[gig, quiet, quiet, gig].flatMap(r => [{ is_user: true, name: 'Sam', mes: 'ok' }, r])];
    assert.deepEqual(toneCues(s, mixed).filter(c => /leaned on/.test(c)), []);
});
