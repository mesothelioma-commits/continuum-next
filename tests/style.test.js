import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPreset, defaultStyle, measure, measureOne, normalizeStyle, renderStyle } from '../src/style.js';

test('measureOne counts words, paragraphs, dialogue share and closing questions', () => {
    const m = measureOne('*She sets the cup down.*\n\n"Okay. Your turn. What says no?"');
    assert.equal(m.words, 11);
    assert.equal(m.paragraphs, 2);
    assert.equal(m.dialogue, 55);
    assert.equal(m.closingQuestion, true);
});

test('normalizeStyle repairs bad input', () => {
    const s = normalizeStyle({ min: 500, max: 100, dialogue: 140, pace: 'Warp', preset: 'Nope', custom: 7 });
    assert.equal(s.min, 100);
    assert.equal(s.max, 500);
    assert.equal(s.dialogue, 100);
    assert.equal(s.pace, 'Natural');
    assert.equal(s.custom, '');
    assert.equal(applyPreset(s, 'Brief').max, 150);
});

test('watchdog: short replies, question endings and repeated openings produce corrections', () => {
    const style = defaultStyle('Balanced');
    const reply = i => `*She pulls her knees up and looks at him for a while.* "Is that a yes, number ${i}?"`;
    const { cues } = measure([1, 2, 3, 4].map(reply), style);
    const kinds = cues.map(c => c.kind);
    assert.ok(kinds.includes('length'));
    assert.ok(kinds.includes('questions'));
    assert.ok(cues.some(c => /she pulls her/.test(c.text)), JSON.stringify(cues));
});

test('watchdog is quiet for healthy varied replies and needs 3 replies', () => {
    const style = { ...defaultStyle('Brief'), min: 5, max: 40 };
    const replies = ['"Morning." *He yawns and stretches.*', '*Rain hits the window.* "Coffee first."', '"Fine, you win." *She laughs and stands up.*'];
    assert.deepEqual(measure(replies, style).cues.filter(c => c.kind !== 'dialogue'), []);
    assert.deepEqual(measure(replies.slice(0, 2), style).cues, []);
});

test('guidance text includes the player guard and corrections, and nothing when disabled', () => {
    const t = renderStyle(defaultStyle('Detailed'), { playerName: 'Sam Carter', cues: [{ text: 'Vary openings.' }] });
    assert.match(t, /260–380 words/);
    assert.match(t, /Never write Sam Carter's actions/);
    assert.match(t, /Correction: Vary openings\./);
    assert.equal(renderStyle({ ...defaultStyle(), enabled: false }), '');
});

test('banned phrases are sent and flagged when used', async () => {
    const { phraseList } = await import('../src/style.js');
    const st = normalizeStyle({ avoid: 'white knuckles, predatory,\nless like' });
    assert.deepEqual(st.avoid, ['white knuckles', 'predatory', 'less like']);
    assert.match(renderStyle(st), /Never use these words or phrases: white knuckles, predatory, less like\./);
    const { cues } = measure(['Her White Knuckles grip the mug.'], st);
    assert.match(cues[0].text, /"white knuckles"/);
    assert.deepEqual(phraseList(['a', 'a', '']), ['a']);
});

test('spoken tics, returning gestures and British drift in an American story are caught', async () => {
    const { measure, normalizeStyle } = await import('../src/style.js');
    const st = normalizeStyle({ preset: 'Custom', custom: 'Ordinary American speech in double quotes', min: 100, max: 300 });
    const reply = i => `*She tips her head.* "Right. That's the plan ${i}." *She sits back.* "God. Fine, the flat can wait, it's different to last time."`;
    const cues = measure([1, 2, 3, 4, 5].map(reply), st).cues.map(c => c.text).join('\n');
    assert.match(cues, /stop opening lines with "Right\."/);
    assert.match(cues, /"she tips her head…"/);
    assert.match(cues, /Keep American English: .*"the flat"/);
    const fine = measure([1, 2, 3, 4, 5].map(i => `"Okay, number ${i} is done!" *She laughs.*`), st).cues.map(c => c.kind);
    assert.ok(!fine.includes('dialect'));
});

test('reply style tells the story to read the player\u2019s jokes as jokes', () => {
    const t = renderStyle({ ...defaultStyle('Balanced'), enabled: true }, { playerName: 'Sam' });
    assert.match(t, /Read Sam's tone\. A joke, a tease or a deliberately absurd suggestion[^\n]*gets a reaction as a joke/);
    assert.match(t, /characters keep their own opinions instead of handing the choice to Sam/);
});

test('the reply style keeps references to the past to what really happened', () => {
    const t = renderStyle({ ...defaultStyle('Balanced'), enabled: true }, { playerName: 'Sam' });
    assert.match(t, /Continuity: a character refers back to something said or done only if it happened in this chat or is in the story notes\. Never invent an earlier conversation/);
    assert.match(t, /what a character has just seen, read or heard, they do not ask for again/);
});

test('the reply style rules out "not X, it\'s Y" contrasts and "not nothing" (0.70.6)', () => {
    const t = renderStyle({ ...defaultStyle('Balanced'), enabled: true }, { playerName: 'Sam' });
    assert.match(t, /Say what something is, plainly/);
    assert.match(t, /never "not nothing"/);
});

test('v0.77.2: British drift is caught without false alarms, and American voices are told how to say it', async () => {
    const { measure } = await import('../src/style.js');
    const style = { enabled: true, window: 6, watchRepetition: false };
    const say = t => measure(Array.from({ length: 4 }, (_, i) => `${t} ${i}`), style, { american: true }).cues.map(c => c.text).join('\n');
    assert.doesNotMatch(say('*Palms flat on the bed.* "Miss Fancy, it is brilliant."'), /Keep American English/);
    assert.match(say('"It\'s only half seven. Go on then, watch the telly, you lazy arse."'), /Keep American English: .*"half seven".*"go on then"|Keep American English: .*"go on then"/);
    const { voiceLines } = await import('../src/state/voice.js');
    const s = { scene: {}, characters: { sam: { id: 'sam', name: 'Sam Carter' } }, voices: { sam: { dialect: 'ordinary American English', manner: 'Warm.' } } };
    assert.match(voiceLines(s)[0], /American speech only: TV, ass, mom/);
});
