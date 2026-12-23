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
