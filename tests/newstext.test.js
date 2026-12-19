import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/state/ops.js';
import { emptyState } from '../src/state/model.js';
import { applyNews, columnKey, newsKey, newsPrompt, parseNews, pendingNews } from '../src/state/newstext.js';
import { calendarLines } from '../src/state/calendar.js';

function town() {
    const s = emptyState();
    s.clock.now = '2026-10-14T12:00:00';
    s.campaign = { title: 'Harbor Nights', world: { id: 'harbor-town', title: 'Harbor Town' } };
    s.residents = { a: { name: 'Lee Park' } };
    s.news = [
        { at: '2026-09-01T08:00:00', headline: 'Old news nobody reads' },
        { at: '2026-10-12T08:00:00', headline: 'Ferry adds a late sailing' },
        { at: '2026-10-13T08:00:00', headline: 'Harbor market moves indoors', text: 'Rain all week.' },
        { at: '2026-10-20T08:00:00', headline: 'Future story' },
    ];
    s.citylife = { log: [
        { at: '2026-10-12T10:00:00', place: 'p1', kind: 'venue', text: 'Lamp Bar has a new happy-hour deal' },
        { at: '2026-10-13T10:00:00', place: 'p2', kind: 'closed', text: 'Clay Studio is closed for renovation until 2026-10-20' },
        { at: '2026-10-13T11:00:00', who: ['Lee Park'], kind: 'pet', text: 'Lee Park adopted a cat' },
        { at: '2026-10-13T12:00:00', who: ['Lee Park'], kind: 'class', place: 'p2', text: 'Lee Park has started pottery at Clay Studio' },
    ] };
    return s;
}

test('what needs writing: recent headlines without an article, newest first, and the week\'s column', () => {
    const s = town();
    const items = pendingNews(s, {}, { max: 5 });
    assert.deepEqual(items.map(i => i.headline), ['Harbor market moves indoors', 'Ferry adds a late sailing', 'Around Harbor Town: the week of 2026-10-12']);
    const col = items.at(-1);
    assert.equal(col.key, columnKey(s.clock.now));
    assert.ok(col.facts.town.some(t => /Lamp Bar/.test(t)));
    assert.ok(!col.facts.town.some(t => /Lee Park/.test(t)), 'private life is not news');
    const have = { [newsKey(s.news[2])]: {} };
    assert.equal(pendingNews(s, have, { max: 5 })[0].headline, 'Ferry adds a late sailing');
});

test('the prompt holds the writer to the facts and the known names; the answer is read back', () => {
    const s = town();
    const items = pendingNews(s, {}, { max: 2 });
    const { systemPrompt, prompt } = newsPrompt(s, items);
    assert.match(systemPrompt, /never invent events, numbers, prices, dates, quotes or named people/);
    assert.match(systemPrompt, /Lee Park/);
    assert.match(prompt, /Known: Rain all week\./);
    const raw = `Sure! {"articles":{"${items[0].key}":{"lede":"The Saturday market moves under cover.","body":"The harbor market is moving indoors this week as the rain settles in over the waterfront."},"${items[1].key}":{"body":"too short"}}}`;
    const got = parseNews(raw, items);
    assert.deepEqual(Object.keys(got), [items[0].key]);
    assert.equal(got[items[0].key].lede, 'The Saturday market moves under cover.');
});

test('a lede gives the news line in the prompt some substance', () => {
    const s = town();
    applyNews(s, { [newsKey(s.news[1])]: { lede: 'From Monday the last ferry leaves at 11:40 PM.' } });
    const lines = calendarLines(s, 'any news in town?').news.join('\n');
    assert.match(lines, /Ferry adds a late sailing — From Monday the last ferry leaves at 11:40 PM\./);
    assert.match(lines, /Harbor market moves indoors: Rain all week\./);
});
