// v0.94.1: the day a reply calls "today" is checked against the story clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dayCue, fixToday, weekdayOf, wrongToday } from '../src/weekday.js';
import { dayHistory } from '../src/inject.js';

test('a reply calling today another weekday is found and put right; plans for another day stay', () => {
    assert.equal(weekdayOf('2026-10-08T09:23:00'), 'Thursday');
    const r = '"Only it\'s 9:03 on a Friday morning and I\'ve got replies due." *She grins.* "Happy Friday, Sam."';
    assert.deepEqual(wrongToday(r, 'Thursday'), ['Friday']);
    assert.equal(fixToday(r, 'Thursday'), '"Only it\'s 9:03 on a Thursday morning and I\'ve got replies due." *She grins.* "Happy Thursday, Sam."');
    const plan = '"On Friday we film the mirror one. And Saturday morning we sleep in."';
    assert.deepEqual(wrongToday(plan, 'Thursday'), []);
    assert.equal(fixToday(plan, 'Thursday'), plan);
    assert.equal(fixToday('"It\'s Friday!"', 'Thursday'), '"It\'s Thursday!"');
    assert.equal(dayCue([r, plan], 'Thursday'), 'Today is Thursday, not Friday.');
    assert.equal(dayCue([plan], 'Thursday'), null);
});

test('the model\'s copy of the chat: each reply is checked against its own day', () => {
    const chat = [{ is_user: true, mes: 'Morning.' }, { is_user: false, mes: '"Happy Friday."' }, { is_user: false, mes: '"A Wednesday night in."' }];
    const n = dayHistory(chat, [{ index: 1, now: '2026-10-08T09:00:00' }, { index: 2, now: '2026-10-07T21:00:00' }]);
    assert.equal(n, 1);
    assert.equal(chat[1].mes, '"Happy Thursday."');
    assert.equal(chat[2].mes, '"A Wednesday night in."');
});

test('v0.99.27: the mood of the day is today too: "lazy Sunday contentment", "its Sunday hush"', async () => {
    const { wrongToday, fixToday } = await import('../src/weekday.js');
    const t = 'The apartment holds its Sunday hush. The bed radiates lazy Sunday contentment.';
    assert.deepEqual(wrongToday(t, 'Monday'), ['Sunday']);
    assert.equal(fixToday(t, 'Monday'), 'The apartment holds its Monday hush. The bed radiates lazy Monday contentment.');
    const keep = 'Every Sunday I have had. Last Sunday was wild. Sunday\'s video did well. A lazy Sunday\'s breakfast.';
    assert.deepEqual(wrongToday(keep, 'Monday'), []);
    assert.equal(fixToday(keep, 'Monday'), keep);
});

test('v0.99.27: the tracker moves someone who leaves home and notes when they are back', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../src/extract.js', import.meta.url), 'utf8');
    assert.match(src, /nobody who has left stays in the entry hall or at the door/);
    assert.match(src, /back home" at that time/);
});
