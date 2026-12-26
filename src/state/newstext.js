// Local news written up: the town's headlines and a weekly column, as short articles.
//
// Articles live in one file per world (shared by every story set in it, see newswriter.js), so
// the same news reads the same everywhere. This module is pure: what still needs writing, the
// prompt, reading the answer, and putting the one-line ledes into the state for the prompt.

import { addMinutes, toMs } from '../clock.js';
import { hash } from './hash.js';

const DAY = 864e5;

export const newsKey = n => `n${hash(String(n.headline).toLowerCase())}`;
const monday = t => {
    const d = new Date(toMs(t));
    return addMinutes(`${String(t).slice(0, 10)}T00:00:00`, -((d.getUTCDay() + 6) % 7) * 1440);
};
export const columnKey = t => `w${monday(t).slice(0, 10)}`;

/** The public happenings of a week (venue news, closures) and what is on in the week after. */
function columnFacts(s, weekStart) {
    // v0.99.92 (audit TIME-006): only what has happened by now; the rest of the week has not happened yet.
    const from = toMs(weekStart), to = Math.min(from + 7 * DAY, toMs(s.clock.now) + 1);
    const town = (s.citylife?.log ?? []).filter(e => e.place && !e.who?.length && toMs(e.at) >= from && toMs(e.at) < to).map(e => e.text);
    const news = (s.news ?? []).filter(n => toMs(n.at) >= from && toMs(n.at) < to).map(n => n.headline);
    const coming = Object.values(s.calendar ?? {}).filter(e => !e.off && e.title).slice(0, 40).map(e => `${e.title}${e.when ? ` (${e.when})` : ''}`);
    return { town, news, coming };
}

/**
 * What still needs writing (newest first, at most `max`): headlines from the last two weeks with
 * no article, and this week's column once the week has some public news.
 */
export function pendingNews(s, have = {}, { max = 3, days = 14 } = {}) {
    const now = toMs(s.clock.now);
    const out = [];
    for (const n of [...(s.news ?? [])].reverse()) {
        if (toMs(n.at) > now || now - toMs(n.at) > days * DAY) continue;
        const key = newsKey(n);
        if (have[key]) continue;
        out.push({ key, kind: 'news', at: n.at, headline: n.headline, text: n.text ?? '', place: n.place ? s.places?.[n.place]?.name ?? '' : '' });
    }
    const week = monday(s.clock.now);
    const ck = columnKey(s.clock.now);
    if (!have[ck] && s.citylife) {
        const f = columnFacts(s, week);
        if (f.town.length + f.news.length >= 2) out.push({ key: ck, kind: 'column', at: week, headline: `Around ${s.campaign?.world?.title ?? 'town'}: the week of ${week.slice(0, 10)}`, facts: f });
    }
    return out.slice(0, max);
}

export function newsPrompt(s, items) {
    const town = s.campaign?.world?.title ?? 'the town';
    const people = Object.values(s.residents ?? {}).map(r => r.name).slice(0, 80).join(', ');
    const systemPrompt = `You write short local news for ${town}, a fictional town in a story. Plain, friendly local-paper style. Use only the facts given: never invent events, numbers, prices, dates, quotes or named people. You may name only places from the facts and these residents: ${people || 'none'}. A resident's private life is not news. Return JSON only.`;
    const blocks = items.map(it => it.kind === 'column'
        ? `${it.key} — weekly column "${it.headline}". This week: ${[...it.facts.news, ...it.facts.town].join('; ') || 'nothing much'}. Regular and coming events you may mention: ${it.facts.coming.slice(0, 12).join('; ')}. Write 120–180 words.`
        : `${it.key} — headline "${it.headline}" (${it.at.slice(0, 10)}${it.place ? `, ${it.place}` : ''})${it.text ? `. Known: ${it.text.replace(/[.\s]+$/, '')}` : ''}. Write 60–110 words.`).join('\n');
    const prompt = `Write these:\n${blocks}\n\nReturn {"articles":{"<id>":{"lede":"one sentence, at most 160 characters","body":"the article"}}} with every id above.`;
    return { systemPrompt, prompt };
}

export function parseNews(raw, items) {
    const text = String(raw ?? '');
    const a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a < 0 || b <= a) return {};
    let j;
    try { j = JSON.parse(text.slice(a, b + 1)); } catch { return {}; }
    const out = {};
    for (const it of items) {
        const x = j?.articles?.[it.key];
        const body = String(x?.body ?? '').trim();
        if (body.length < 40) continue;
        const lede = String(x?.lede ?? '').trim() || body.split(/(?<=[.!?])\s/)[0];
        out[it.key] = { headline: it.headline, kind: it.kind, at: it.at, lede: lede.slice(0, 200), body: body.slice(0, 1600) };
    }
    return out;
}

/** Ledes into the state, so the news lines in the prompt carry a sentence of substance. */
export function applyNews(s, articles) {
    if (!articles || !s.news?.length) return;
    for (const n of s.news) {
        const a = articles[newsKey(n)];
        if (a && !n.text) n.lede = a.lede;
    }
}
