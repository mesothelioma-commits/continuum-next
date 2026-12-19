// The living city: residents' lives and the town's venues move on between scenes.
//
// Deterministic, like the weather: what happens is a function of the world, the week and the
// person, so every story set in the same world sees the same city without sharing a file. It
// runs week by week from a fixed date (citylife.start, set by the world; else six weeks before
// the story's first tick), so two stories that start on different days still agree.
//
// Canon is protected: never the story's own characters; no moves or job changes for anyone tied
// to them; no new partner for someone whose profile already mentions one; venues only close for
// a short renovation now and then (and say so in their hours).

import { addMinutes, diffMinutes, toMs } from '../clock.js';
import { hash } from './history.js';
import { fail } from './model.js';

const rnd = key => parseInt(hash(String(key)), 36) / 2 ** 53;
const pick = (list, key) => list[Math.floor(rnd(key) * list.length) % list.length];
const WEEK = 7 * 1440;
const LOG_MAX = 160;
const TAKEN = /\b(husband|wife|married|girlfriend|boyfriend|partner|fianc[eé]e?|engaged|spouse)\b/i;

const TRIPS = ['out of town to visit family', 'away for a long weekend', 'on a work trip', 'on a short vacation', 'at a friend\'s wedding out of town'];
// Written around the name, never a pronoun: nobody's pronouns are guessed.
const PETS = ['{n} adopted a rescue dog', '{n} adopted a cat', '{n} adopted two kittens', '{n} took in a neighbor\'s old cat'];
const UPS = ['{n} got a raise', '{n} was promoted', '{n} finished a big project at work', '{n} won a small raffle prize', '{n} started saving for a trip', '{n} got good news from the doctor'];
const DOWNS = ['{n}\'s car broke down', '{n} is dealing with a leaky ceiling at home', '{n} lost a phone and is waiting for a new one', '{n} is sore after a fall on the wet pavement', '{n} had a rough week at work'];
const FAMILY = ['{n} has family visiting this week', '{n}\'s sibling just had a baby', '{n} is helping a parent move', '{n} reconnected with an old friend from school', '{n} is planning a birthday dinner'];
const fill = (t, r) => t.replace('{n}', r.name);
// Places the public visits: the only ones with news of their own.
const PUBLIC = new Set(['dining', 'bar', 'café', 'cafe', 'bakery', 'music', 'club', 'shop', 'boutique', 'gym', 'market', 'studio', 'gallery', 'books', 'cinema', 'games', 'salon', 'diner', 'tattoo', 'hotel']);
const CLASS_KINDS = { studio: ['a morning class', 'an evening workshop'], gym: ['a new training program'], gallery: ['a drawing class'], library: ['a book club'], music: ['open-mic nights'], books: ['a reading group'] };
const VENUE_NEWS = {
    any: ['is having a busy week', 'is quieter than usual this week', 'has a help-wanted sign in the window', 'got a glowing local review'],
    dining: ['has a new seasonal menu', 'is running a weeknight special'],
    bar: ['has a new happy-hour deal', 'is hosting a trivia night this week'],
    café: ['has a new seasonal drink', 'changed its pastry supplier'],
    bakery: ['sold out early every day this week', 'added a new bread'],
    music: ['booked a touring band', 'had a packed show'],
    club: ['has a guest DJ this weekend', 'had a line around the block Saturday'],
    shop: ['is having a sale', 'got a new shipment in'],
    boutique: ['is having a sale', 'got a new collection in'],
    gym: ['added early classes', 'is running a membership deal'],
    market: ['has fresh local produce in'],
};

/** A Monday 00:00 on or before t. */
function mondayOf(t) {
    const d = new Date(toMs(t));
    const back = (d.getUTCDay() + 6) % 7;
    return addMinutes(`${String(t).slice(0, 10)}T00:00:00`, -back * 1440);
}

function worldKey(s) {
    return s.campaign?.world?.id ?? s.campaign?.id ?? 'world';
}

export const CITYLIFE_OPS = {
    /** The world says from when its city has a life (and may name trips its people take). */
    'citylife.start'(s, op, ctx) {
        if (ctx?.src === 'model') fail('The city\'s life is set by the world');
        const since = String(op.since ?? '');
        if (!/^\d{4}-\d{2}-\d{2}/.test(since)) fail('since must be a date like 2026-08-24');
        s.citylife = { ...(s.citylife ?? {}), since: mondayOf(since.length === 10 ? `${since}T00:00:00` : since), ...(op.off ? { off: true } : {}) };
        if (Array.isArray(op.trips)) s.citylife.trips = op.trips.map(String).slice(0, 20);
        if (op.rate != null) s.citylife.rate = Math.max(0, Math.min(0.3, Number(op.rate) || 0));
    },
};

/** Run the city's weeks up to `to`. Called from the clock tick. */
export function runCityLife(s, from, to) {
    if (!Object.keys(s.residents ?? {}).length || s.citylife?.off) return;
    s.citylife ??= {};
    const L = s.citylife;
    L.since ??= mondayOf(addMinutes(from, -42 * 1440));
    let week = L.through ? addMinutes(L.through, WEEK) : L.since;
    // Only whole weeks that have begun; a long skip runs them all (at most two years).
    for (let n = 0; n < 104 && diffMinutes(week, to) >= 0; n++, week = addMinutes(week, WEEK)) {
        runWeek(s, week);
        L.through = week;
    }
}

function eligible(s) {
    const cast = Object.values(s.characters ?? {}).map(c => c.name.toLowerCase());
    const firsts = cast.map(n => n.split(' ')[0]).filter(n => n.length > 2);
    // Only the world's own people, so every story in it runs the same city (a story's own
    // additions would change who is free to date whom). Older bases without the mark: everyone
    // the story did not add.
    const all = Object.values(s.residents ?? {});
    const marked = all.some(r => r.inWorld);
    return all.filter(r => !cast.includes(r.name.toLowerCase()) && (marked ? r.inWorld : !r.story)).map(r => {
        const tieText = JSON.stringify(r.ties ?? []).toLowerCase();
        const anchored = cast.some(n => tieText.includes(n)) || firsts.some(f => tieText.includes(f) || new RegExp(`\\b${f}\\b`).test(String(r.about).toLowerCase()));
        return { r, anchored };
    });
}

const during = (span, t) => span && toMs(span.from) <= toMs(t) && toMs(t) < toMs(span.until);

function runWeek(s, week) {
    const L = s.citylife;
    const W = worldKey(s);
    const rate = L.rate ?? 0.07;
    const people = eligible(s);
    const log = (L.log ??= []);
    const at = (key, minDay = 0) => addMinutes(week, (minDay + Math.floor(rnd(`${key}|d`) * (7 - minDay))) * 1440 + 9 * 60 + Math.floor(rnd(`${key}|h`) * 11 * 60));
    const add = e => { log.push(e); };
    const partnered = new Set(people.filter(({ r }) => r.city?.partner && !r.city.partner.until).map(({ r }) => r.id));
    for (const { r, anchored } of people) {
        const key = `${W}|${r.id}|${week}`;
        if (rnd(key) >= rate) continue;
        const c = (r.city ??= {});
        const options = [];
        const single = !c.partner || c.partner.until;
        if (single && r.age && r.age >= 21 && !TAKEN.test(`${r.about} ${JSON.stringify(r.ties ?? [])}`)) options.push(['dating', 3]);
        if (c.partner && !c.partner.until && diffMinutes(c.partner.since, week) > 3 * WEEK) options.push(['breakup', 1], ...(diffMinutes(c.partner.since, week) > 16 * WEEK && !c.partner.engaged ? [['engaged', 1]] : []));
        if (!during(c.away, week)) options.push(['trip', 3], ['sick', 2]);
        options.push(['class', 2], ['up', 2], ['down', 2], ['family', 2]);
        if (!c.pet) options.push(['pet', 1]);
        if (!anchored) options.push(['move', 0.5]);
        const total = options.reduce((a, [, w]) => a + w, 0);
        let roll = rnd(`${key}|k`) * total, kind = options[0][0];
        for (const [k, w] of options) { if ((roll -= w) < 0) { kind = k; break; } }
        const when = at(key);
        if (kind === 'dating') {
            const pool = people.filter(({ r: o }) => o.id !== r.id && o.age && Math.abs(o.age - r.age) <= 8 && !partnered.has(o.id) && !(o.city?.partner && !o.city.partner.until)
                && o.name.split(' ').at(-1) !== r.name.split(' ').at(-1) && !TAKEN.test(`${o.about} ${JSON.stringify(o.ties ?? [])}`));
            if (!pool.length) continue;
            const o = pick(pool, `${key}|who`).r;
            c.partner = { name: o.name, since: when };
            (o.city ??= {}).partner = { name: r.name, since: when };
            partnered.add(r.id); partnered.add(o.id);
            add({ at: when, who: [r.name, o.name], kind, text: `${r.name} and ${o.name} have started seeing each other` });
        } else if (kind === 'breakup') {
            const o = Object.values(s.residents).find(x => x.name === c.partner.name);
            c.partner.until = when;
            if (o?.city?.partner?.name === r.name) o.city.partner.until = when;
            add({ at: when, who: [r.name, c.partner.name], kind, text: `${r.name} and ${c.partner.name} have split up` });
        } else if (kind === 'engaged') {
            const o = Object.values(s.residents).find(x => x.name === c.partner.name);
            c.partner.engaged = when;
            if (o?.city?.partner) o.city.partner.engaged = when;
            add({ at: when, who: [r.name, c.partner.name], kind, text: `${r.name} and ${c.partner.name} got engaged` });
        } else if (kind === 'trip') {
            const days = 3 + Math.floor(rnd(`${key}|len`) * 8);
            const where = pick(L.trips?.length ? L.trips : TRIPS, `${key}|where`);
            c.away = { from: when, until: addMinutes(when, days * 1440), where };
            add({ at: when, who: [r.name], kind, until: c.away.until, where, text: `${r.name} is ${/^(out|away|on|at|in|visiting)\b/.test(where) ? where : `away in ${where}`} until ${c.away.until.slice(0, 10)}` });
        } else if (kind === 'sick') {
            const days = 2 + Math.floor(rnd(`${key}|len`) * 4);
            c.sick = { from: when, until: addMinutes(when, days * 1440) };
            add({ at: when, who: [r.name], kind, until: c.sick.until, text: `${r.name} is home sick with ${pick(['a bad cold', 'the flu', 'a stomach bug'], `${key}|what`)}` });
        } else if (kind === 'class') {
            const venues = Object.values(s.places).filter(p => CLASS_KINDS[p.kind] && p.hours);
            if (!venues.length) continue;
            const v = pick(venues, `${key}|v`);
            add({ at: when, who: [r.name], kind, place: v.id, text: `${r.name} has started ${pick(CLASS_KINDS[v.kind], `${key}|c`)} at ${v.name}` });
        } else if (kind === 'pet') {
            c.pet = fill(pick(PETS, `${key}|p`), r);
            add({ at: when, who: [r.name], kind, text: c.pet });
        } else if (kind === 'move') {
            const homes = Object.values(s.places).filter(p => p.kind === 'district' && p.id !== r.home);
            if (!homes.length) continue;
            const h = pick(homes, `${key}|m`);
            r.home = h.id;
            add({ at: when, who: [r.name], kind, text: `${r.name} moved to ${h.name}` });
        } else {
            const list = { up: UPS, down: DOWNS, family: FAMILY }[kind];
            add({ at: when, who: [r.name], kind, text: fill(pick(list, `${key}|t`), r) });
        }
    }
    // Venues: a week's news now and then; a short renovation rarely.
    for (const p of Object.values(s.places)) {
        if (!p.hours || /private/i.test(p.hours) || !PUBLIC.has(p.kind)) continue;
        const key = `${W}|${p.id}|${week}`;
        const r0 = rnd(key);
        if (r0 < 0.003) {
            const days = 3 + Math.floor(rnd(`${key}|len`) * 8);
            const when = at(key);
            p.closed = { from: when, until: addMinutes(when, days * 1440), why: 'renovation' };
            add({ at: when, place: p.id, kind: 'closed', until: p.closed.until, text: `${p.name} is closed for renovation until ${p.closed.until.slice(0, 10)}` });
        } else if (r0 < 0.025) {
            const list = [...(VENUE_NEWS[p.kind] ?? []), ...VENUE_NEWS.any];
            add({ at: at(key), place: p.id, kind: 'venue', text: `${p.name} ${pick(list, `${key}|n`)}` });
        }
    }
    log.sort((a, b) => toMs(a.at) - toMs(b.at));
    if (log.length > LOG_MAX) log.splice(0, log.length - LOG_MAX);
}

/** A resident's state now: away, sick, partner (what the city has given them). */
export function lifeNow(s, r, t = s.clock.now) {
    const c = r.city ?? {};
    // From the dated log, so any moment is answered right (a person keeps only the latest trip).
    const span = kind => {
        const e = (s.citylife?.log ?? []).findLast(x => x.kind === kind && x.who?.[0] === r.name && toMs(x.at) <= toMs(t));
        return e && toMs(t) < toMs(e.until) ? { from: e.at, until: e.until, where: e.where ?? '' } : null;
    };
    return {
        away: span('trip'),
        sick: span('sick'),
        partner: c.partner && toMs(c.partner.since) <= toMs(t) && !(c.partner.until && toMs(c.partner.until) <= toMs(t)) ? c.partner : null,
    };
}

/** What has lately happened to someone (newest last). */
export function lifeOf(s, name, { days = 42, max = 3 } = {}) {
    const now = toMs(s.clock.now);
    return (s.citylife?.log ?? []).filter(e => e.who?.includes(name) && toMs(e.at) <= now && now - toMs(e.at) <= days * 864e5).slice(-max);
}

/** A venue closed for a while (renovation), or null. */
export function closedNow(p, t) {
    return p?.closed && toMs(p.closed.from) <= toMs(t) && toMs(t) < toMs(p.closed.until) ? p.closed : null;
}

/**
 * News from the circle of the story's own characters (people tied to them), last two weeks:
 * things they would have heard if they keep in touch. And the town's venue news, last week.
 */
export function cityLifeLines(s) {
    const now = toMs(s.clock.now);
    const log = (s.citylife?.log ?? []).filter(e => toMs(e.at) <= now);
    const cast = Object.values(s.characters ?? {}).map(c => c.name.toLowerCase());
    const close = new Set(Object.values(s.residents ?? {}).filter(r => cast.some(n => JSON.stringify(r.ties ?? []).toLowerCase().includes(n.split(' ')[0]))).map(r => r.name));
    const circle = log.filter(e => now - toMs(e.at) <= 14 * 864e5 && e.who?.some(n => close.has(n))).slice(-5).map(e => `- ${e.at.slice(0, 10)}: ${e.text}.`);
    const town = log.filter(e => e.place && now - toMs(e.at) <= 7 * 864e5).slice(-3).map(e => `- ${e.at.slice(0, 10)}: ${e.text}.`);
    return { circle, town };
}
