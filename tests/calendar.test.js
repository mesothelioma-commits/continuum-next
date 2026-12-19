import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { calendarLines, forecast, occurrences, onDate, parseWhen } from '../src/state/calendar.js';
import { publicPart } from '../src/state/world.js';
import { renderPrompt } from '../src/render.js';

const town = (time = '2026-10-09T18:00') => buildBase({
    format: CAMPAIGN_FORMAT, id: 'cal', title: 'Cal', version: '1.0.0',
    start: { time, ops: [
        { op: 'place.add', name: 'Harbor Town', kind: 'city' },
        { op: 'place.add', name: 'Dockside', parent: 'Harbor Town', kind: 'district' },
        { op: 'place.add', name: 'Brass Tap', parent: 'Dockside', kind: 'bar', hours: '16–01' },
        { op: 'place.add', name: 'Square', parent: 'Dockside', kind: 'market' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Brass Tap' },
        { op: 'scene.set', location: 'Brass Tap' },
        { op: 'calendar.add', title: 'Pool league', when: 'fri', from: '17:00', to: '23:00', place: 'Brass Tap' },
        { op: 'calendar.add', title: 'Trivia', when: 'tue', from: '19:00', to: '21:30', place: 'Brass Tap' },
        { op: 'calendar.add', title: 'Art walk', when: 'first fri', from: '17:00', to: '21:00' },
        { op: 'calendar.add', title: 'Harvest Fair', when: '10-10..10-11', from: '10:00', to: '18:00', place: 'Square' },
        { op: 'calendar.add', title: 'Thanksgiving', when: 'fourth thu of nov' },
        { op: 'climate.set', months: { 10: { high: 59, low: 47, rain: 0.5 } } },
        { op: 'news.add', headline: 'Ferry fares go up in January', at: '2026-10-05T08:00' },
    ] },
});

test('when: weekly, monthly, yearly by date or weekday, once', () => {
    assert.deepEqual(parseWhen('tue,thu'), { every: 'week', days: [2, 4] });
    assert.ok(onDate(parseWhen('first fri'), '2026-10-02'));
    assert.ok(!onDate(parseWhen('first fri'), '2026-10-09'));
    assert.ok(onDate(parseWhen('last sun'), '2026-10-25'));
    assert.ok(onDate(parseWhen('fourth thu of nov'), '2026-11-26'));
    assert.ok(onDate(parseWhen('12-30..01-02'), '2027-01-01'));
    assert.ok(onDate(parseWhen('2026-11-05..2026-11-08'), '2026-11-07'));
    assert.equal(parseWhen('someday'), null);
});

test('the prompt shows what is on here now, festivals, and the week ahead when plans come up', () => {
    const s = town();
    const quiet = calendarLines(s, 'Another round?');
    assert.deepEqual(quiet.today, ['- Happening here now: Pool league at Brass Tap, today 5 PM–11 PM']);
    assert.equal(quiet.coming.length, 0);
    assert.match(quiet.weather, /^Forecast today: .*°F$/);
    const plans = calendarLines(s, 'What should we do this weekend?');
    assert.ok(plans.coming.some(l => /Harvest Fair at Square, tomorrow 10 AM–6 PM/.test(l)));
    assert.ok(plans.coming.some(l => /Trivia at Brass Tap, Tuesday 7 PM–9:30 PM/.test(l)));
    assert.match(plans.weather, /; tomorrow: /);
    const text = renderPrompt(s, { budget: 20000, recentText: 'Any plans tomorrow?' }).text;
    assert.match(text, /Forecast tomorrow: /);
});

test('the same date has the same weather everywhere; a called-off date is skipped', () => {
    assert.deepEqual(forecast(town(), '2026-10-12'), forecast(town('2026-10-01T09:00'), '2026-10-12'));
    const s = town();
    assert.ok(applyOp(s, { op: 'calendar.set', event: 'Pool league', cancel: '2026-10-09' }, { src: 'model' }).ok);
    assert.equal(calendarLines(s, '').today.length, 0);
    assert.equal(occurrences(s, '2026-10-16', 1).filter(o => o.e.title === 'Pool league').length, 1);
});

test('news: stories, the city\'s happenings and coming festivals, when someone checks', () => {
    const s = town();
    applyOp(s, { op: 'city.event', text: 'Fire at the old cannery', place: 'Square' }, { src: 'model' });
    assert.equal(calendarLines(s, 'hi').news.length, 0);
    const news = calendarLines(s, 'She scrolls the local news.').news.join('\n');
    assert.match(news, /Fire at the old cannery/);
    assert.match(news, /Ferry fares go up in January/);
    assert.match(news, /Coming up: Harvest Fair/);
    applyOp(s, { op: 'news.add', headline: 'Harvest Fair this weekend' }, { src: 'model' });
    assert.doesNotMatch(calendarLines(s, 'news?').news.join('\n'), /Coming up: Harvest/);
});

test('the story may add weekly or one-off events and news, shared with the world; festivals are the world\'s', () => {
    const s = town();
    assert.equal(applyOp(s, { op: 'calendar.add', title: 'Big fest', when: '07-04' }, { src: 'model' }).ok, false);
    const op = { op: 'calendar.add', title: 'Pop-up show', when: '2026-10-12', from: '20:00', to: '23:00', place: 'Brass Tap' };
    assert.equal(publicPart(s, op).op.place, 'Brass Tap');
    assert.ok(applyOp(s, op, { src: 'model' }).ok);
    assert.match(publicPart(s, { op: 'news.add', headline: 'Local bar wins award' }).text, /News: Local bar wins award/);
    assert.equal(applyOp(s, { op: 'climate.set', months: {} }, { src: 'model' }).ok, false);
});

test('when facts must be cut, the newest the story established stay', async () => {
    const { buildBase, CAMPAIGN_FORMAT } = await import('../src/campaign.js');
    const { applyOp } = await import('../src/state/ops.js');
    const { renderPrompt } = await import('../src/render.js');
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'facts-cut', title: 'F', version: '1.0.0', start: { time: '2026-10-01T09:00', ops: [
        { op: 'char.add', name: 'Sam Carter', player: true },
        ...Array.from({ length: 60 }, (_, i) => ({ op: 'fact.add', text: `Old background detail number ${i} about the neighborhood and its history.` })),
    ] } });
    applyOp(s, { op: 'clock.advance', minutes: 6 * 24 * 60 }, { src: 'user' });
    applyOp(s, { op: 'fact.add', text: 'Robin said I love you for the first time tonight.' }, { src: 'model' });
    const text = renderPrompt(s, { budget: 2500, recentText: 'quiet evening' }).text;
    if (!text.includes('I love you for the first time')) throw new Error('the newest fact was cut');
});
