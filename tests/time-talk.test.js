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
    assert.match(closingNote({ style: {}, playerName: 'Sam', playerMsg: 'Hi', now: '2026-10-05T19:30:00' }), /If anyone mentions the time, it is 7:30 PM \(say it the American way: "seven-thirty"\)\. Never guess another\./);
});
