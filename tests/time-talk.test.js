import test from 'node:test';
import assert from 'node:assert/strict';

test('v0.77.1: a reply that says a different time of day is caught; plans and close times are not', async () => {
    const { spokenTimeOff: f } = await import('../src/extract.js');
    const now = '2026-10-05T17:56:00';
    assert.equal(f(now, "And it's only about half seven, so I'm awake").at, '2026-10-05T19:30:00');
    assert.equal(f(now, "It's only about seven, so we wait.").at, '2026-10-05T19:00:00');
    assert.equal(f(now, "It's quarter to eight already").at, '2026-10-05T19:45:00');
    assert.equal(f(now, "It's gone midnight").at, '2026-10-06T00:00:00');
    assert.equal(f('2026-10-05T23:50:00', "it's ten past... no, it's 12:40").at, '2026-10-06T00:40:00');
    for (const t of ["It's nearly six.", "it's 5:50", "it's seven tomorrow", "It's at seven", 'We film at half seven', "It's seven of us"]) assert.equal(f(now, t), null, t);
});

test('v0.77.1: the tracker is told a shared shower is one for each person', async () => {
    const { buildExtractionPrompt } = await import('../src/extract.js');
    assert.ok(typeof buildExtractionPrompt === 'function');
    const src = (await import('node:fs')).readFileSync(new URL('../src/extract.js', import.meta.url), 'utf8');
    assert.match(src, /Shared happenings: when several people do it together \(showering or bathing together/);
});

test('v0.77.2: video-plan details go in the plan, and moods are feelings', async () => {
    const src = (await import('node:fs')).readFileSync(new URL('../src/extract.js', import.meta.url), 'utf8');
    assert.match(src, /- Video plans: how a planned video will go[^\n]*Never fact\.add, memory\.add or thread\.add for those details\./);
    assert.match(src, /- Moods are feelings \(giggly, cozy/);
});

test('v0.77.3: "It\'s what, eight? Half eight." is caught; the closing note gives the time the American way', async () => {
    const { spokenTimeOff: f } = await import('../src/extract.js');
    const r = f('2026-10-05T19:30:00', '"Rest of the evening." *She tips her head.* "It\'s what, eight? Half eight. We could watch something."');
    assert.equal(r.at, '2026-10-05T20:30:00');
    assert.equal(r.said, 'Half eight');
    assert.equal(f('2026-10-05T19:30:00', '"Seven-thirty. Plenty of night left."'), null);
    assert.equal(f('2026-10-05T19:30:00', 'We film at half eight tomorrow.'), null);
    const { spokenClock } = await import('../src/clock.js');
    assert.deepEqual(['2026-10-05T19:30:00', '2026-10-05T19:45:00', '2026-10-05T20:00:00', '2026-10-05T00:00:00', '2026-10-05T09:05:00'].map(spokenClock),
        ['seven-thirty', 'a quarter to eight', "eight o'clock", 'midnight', '9:05']);
    globalThis.SillyTavern ??= { getContext: () => ({ chat: [], chatMetadata: {}, extensionSettings: {} }) };
    const { closingNote } = await import('../src/inject.js');
    assert.match(closingNote({ style: {}, playerName: 'Sam', playerMsg: 'Hi', now: '2026-10-05T19:30:00' }), /If anyone mentions the day or time, it is Monday, 7:30 PM \(say it the American way: "seven-thirty"\)\. Never guess another\./);
});

test('v0.78.2: the prompt says when the story began and which day it is', async () => {
    const { storyDayLine } = await import('../src/render.js');
    assert.equal(storyDayLine('2026-10-05T09:15:00', '2026-10-06T07:43:00'), 'This story began Monday, October 5, 2026, 9:15 AM: today is its day 2 (22 hours in). Anyone counting days since it started counts 2 days.');
    assert.match(storyDayLine('2026-10-05T09:15:00', '2026-10-05T10:00:00'), /day 1 \(45 minutes in\)\. Anyone counting days since it started counts today only\./);
    assert.match(storyDayLine('2026-10-05T09:15:00', '2026-10-12T09:15:00'), /day 8 \(7 days in\)/);
    assert.equal(storyDayLine(null, '2026-10-05T10:00:00'), '');
});

test('v0.78.2: a "for this scene" fact ends six story hours on, even in the same place', async () => {
    const { factLive } = await import('../src/state/ops.js');
    const s = { scene: { location: 'home' }, clock: { now: '2026-10-05T15:00:00' } };
    const f = { until: 'scene', scene: 'home', at: '2026-10-05T10:00:00' };
    assert.equal(factLive(s, f), true);
    s.clock.now = '2026-10-05T16:01:00';
    assert.equal(factLive(s, f), false);
    s.clock.now = '2026-10-05T11:00:00'; s.scene.location = 'gym';
    assert.equal(factLive(s, f), false);
});

test('v0.78.2: "be sat", "be stood" and "I\'d quite like" are British slips', async () => {
    const { americanize } = await import('../src/style.js');
    assert.equal(americanize("I'd quite like to be sat still for an hour; he was stood there."), "I'd really like to be sitting still for an hour; he was standing there.");
    assert.equal(americanize('She sat still. He stood up.'), 'She sat still. He stood up.');
});

test('v0.78.2: "It\'s for this scene." in a fact\'s text makes it a scene fact, without the words', async () => {
    const { applyOp } = await import('../src/state/ops.js');
    const { emptyState: createState } = await import('../src/state/model.js');
    const s = createState();
    s.clock.now = '2026-10-05T10:00:00';
    applyOp(s, { op: 'place.add', id: 'home', name: 'Home' }, { src: 'campaign' });
    applyOp(s, { op: 'scene.set', location: 'home' }, { src: 'campaign' });
    const r = applyOp(s, { op: 'fact.add', text: 'For the first take: lights low. It\'s for this scene. [for-the-first-take-lights-low]', knownBy: 'all' }, { src: 'model' });
    assert.equal(r.ok, true, r.reason);
    const f = Object.values(s.facts).at(-1);
    assert.equal(f.text, 'For the first take: lights low.');
    assert.equal(f.until, 'scene');
});

test('v0.99.55: an hour and minutes said in words ("One-thirteen") is caught too', async () => {
    const { spokenTimeOff: f } = await import('../src/extract.js');
    const now = '2026-11-07T10:17:00';
    const r = f(now, '"One-thirteen," *she notes, checking the time.* "She\'ll be home by one."');
    assert.equal(r.at, '2026-11-07T13:13:00');
    assert.equal(r.said, 'One-thirteen');
    assert.equal(f(now, "It's ten-oh-five already"), null, 'twelve minutes off is within the slack');
    assert.equal(f(now, "It's eleven-oh-five already").at, '2026-11-07T11:05:00');
    assert.equal(f('2026-11-07T10:17:00', '"Ten-seventeen. Plenty of time."'), null);
    assert.equal(f('2026-11-07T16:00:00', "It's four forty-five, we should go").at, '2026-11-07T16:45:00');
    assert.equal(f('2026-11-07T10:17:00', '"Ten-fifteen-ish, relax."'), null);
});
