// Fans: comments on releases, an inbox of messages and tips, custom requests and paid calls.
//
// Everything here is simulated from the platform's numbers and seeded by ids, so it replays
// exactly. The engine decides when something arrives and what kind it is; the words come
// from the campaign's phrase lists (or the defaults below). The tracker records what the
// characters do about it: reading, replying, accepting, declining, counter-offering,
// delivering. Money goes through sale.record, so platform fees, holds and payouts apply.

import { rawOf } from './journal.js';
import { addMinutes, diffMinutes, formatLong, relative } from '../clock.js';
import { hash } from './hash.js';
import { charId, fail, lookup } from './model.js';
import { runSplit } from './split.js';

export const REQUEST_KINDS = { video: 'personal video', photos: 'photo set', audio: 'audio clip', message: 'personal message', videoCall: 'video call', audioCall: 'audio call', meet: 'paid meetup' };
export const CALL_KINDS = ['videoCall', 'audioCall'];
// v0.90: booked for a time, for a length, at a rate: calls, and meetups in person (by the hour).
export const BOOKED_KINDS = [...CALL_KINDS, 'meet'];
export const COMMENT_KINDS = ['praise', 'request', 'question', 'critique', 'creepy'];

// Rates: comments per view; messages per subscriber / follower per day. Shares split messages.
export const FAN_DEFAULTS = {
    commentRate: 0.02, dmPerSubDay: 0.03, dmPerFollowerDay: 0.004,
    requestShare: 0.2, callShare: 0.06, tipShare: 0.2, tipMinCents: 300, tipMaxCents: 2500,
    answerHours: 72, replyBoost: 0.02, replyBoostMax: 0.2,
    // Retention: replies in the last 30 days cut subscriber cancellations, up to replyChurnCut
    // (a share of the usual rate) at replyChurnFull replies; a reply to a subscriber counts double.
    replyChurnCut: 0.15, replyChurnFull: 10,
    // Word of mouth: a reply is sometimes shared, bringing a small wave of new viewers.
    shareChance: 0.2, shareMin: 40, shareMax: 160,
    // Regulars: fans who got a reply write again more often, and tip and ask more.
    loyalPick: 0.35, loyalBoost: 1.6,
    // Ignoring people: questions, requests and messages left unanswered past ignoreHours
    // (within two weeks) each lower follows and subscriptions by ignorePenalty, up to ignoreMax.
    ignoreHours: 48, ignorePenalty: 0.01, ignoreMax: 0.1,
    // v0.90: prices. priceGrowth (0–1): offers rise with subscribers, as real creators' rates do
    // (beginners ~$5–15 a custom minute, mid-tier several times that). richShare: requests from a
    // wealthy fan offering 3–6 times as much. premium (0–1): high-end clientele only: offers ×2.5,
    // fewer of them. meets (0/1): fans may offer to pay for a meetup in person; meetShare of messages.
    priceGrowth: 1, richShare: 0, premium: 0, meets: 0, meetShare: 0.03,
};
const knob = (f, k) => f?.[k] ?? FAN_DEFAULTS[k];
// Prices: min/max in cents and days to deliver; calls: per-minute price and length.
export const MENU_DEFAULTS = {
    video: { min: 6000, max: 20000, days: [3, 5] },
    photos: { min: 2500, max: 6000, days: [1, 3] },
    audio: { min: 1500, max: 4000, days: [1, 3] },
    message: { min: 1000, max: 2500, days: [1, 2] },
    videoCall: { perMin: [400, 800], minutes: [10, 30] },
    audioCall: { perMin: [200, 400], minutes: [10, 30] },
    // In person, by the hour: independent companions' surveyed rates run a median of about $300 an
    // hour (high-end $600–1,500+); an amateur couple starts a little under that. Only with meets on.
    meet: { perHour: [18000, 42000], hours: [1, 3], optIn: true, minSubs: 10 },
};
// Placeholders: {name} a person in the video, {other} another, {title}, {handle},
// {price}, {minutes}, {due}.
export const PHRASE_DEFAULTS = {
    praise: ['This is the one. {name} is unreal 😍', 'The chemistry here is real, you can tell', 'Watched it twice already', 'Finally something that doesn\'t feel fake', '{name}\'s laugh at the end 😭', 'Instant follow', 'More like this please'],
    request: ['Do one in the shower next', 'Would love a longer version of this', 'Please do one with {name} in charge', 'Outdoor one when it gets warm?', 'More of {other} please, he\'s cute'],
    question: ['Are you two together for real?', 'How long have you been making these?', 'Is there a longer cut?', 'Do you do customs?', 'What camera is this?'],
    critique: ['Lighting could be better tbh', 'Too short for the price', 'Audio is a bit quiet', 'Hard to see in the middle part', 'Wish the camera was closer'],
    creepy: ['What city are you in? 👀', '{name} send me something private', 'I\'d pay a lot to meet you', 'Show more of your face next time'],
    message: ['Just wanted to say I love what you two do', 'Found you through a forum, so glad I did', 'Any plans for a new one this week?', 'You seem like genuinely nice people, keep going', 'Is {name} on any other sites?'],
    tip: ['A little something for "{title}" 💜', 'For coffee. Keep it up', 'Because you deserve it', 'Tip for the last one, worth every cent'],
    video: ['Could you make a video just for me? {name} saying my name, something slow and personal. I can pay {price}, no rush, {due} is fine.', 'Custom request: {name} and {other} together, about 10 minutes, made for me. Offering {price}. By {due}?'],
    photos: ['Would you do a private photo set of {name}? Nothing you\'re not comfortable with. {price}, by {due}.', 'Photo set request, 10–15 pics, your choice of outfit. {price}?'],
    audio: ['Could {name} record an audio clip for me? Just talking to me, five minutes. {price}.', 'Audio request: {name} whispering goodnight to me 🙈 {price} by {due}?'],
    personal: ['Could {name} record a short personal message for my birthday? {price}.', 'A short "hi" video from {name} with my name in it? {price}, by {due}.'],
    videoCall: ['Would you do a {minutes}-minute video call with {name}? I can pay {price} a minute.', 'Private video call? {minutes} minutes, {price}/min. Evenings work for me.'],
    audioCall: ['Could I call {name} for {minutes} minutes? Just to talk. {price} a minute.', 'Phone call request: {minutes} min at {price}/min, whenever suits you.'],
    meet: ['Would you two meet me in person? {hours} hours, {price} an hour. Discreet, respectful, completely on your terms.', 'Serious offer: {price} an hour to meet up, {hours} hours. Somewhere private, your rules, I\'ll follow them.', 'I\'d love to take you both out and see where the night goes. {price}/hour for {hours} hours?'],
    meetNight: ['I\'d like a whole night with you two. {total} for the night, somewhere nice, I\'ll handle the room.', 'Overnight, my place or a hotel of your choice. {total}. Discreet and no pressure, I mean that.'],
    accept: ['Deal 🙌 can\'t wait', 'Yes! That works for me', 'Perfect, thank you'],
    dmReply: ['Oh wow, you actually messaged me! Hi 😊', 'Hey! Didn\'t expect a DM, that\'s really sweet', 'Hi! Honestly just a big fan of what you two make', 'Thanks for reaching out 💜 hope the next one comes soon'],
    dmCreepy: ['Finally 😏 so what do I get for $50?', 'Where are you based? I\'m around Washington too', 'Send me something just for me. I\'ll make it worth it', 'Knew you\'d message. When can we meet?', 'Don\'t be shy. Show me what isn\'t in the videos'],
    loyal: ['Me again 🙈 still thinking about "{title}"', 'Hi {name}! Regular here, just saying hi 💜', 'Back again. Any chance of another one soon?', 'You two made my week again', 'Still can\'t believe you answered me last time. Keep going!'],
    // v0.88.1: a fan the channel asked something answers it (the fan writer fills in the details).
    answer: ['Oh you asked! Honestly just what I said, nothing fancy. A couple of minutes is plenty 💜', 'Ok so what I had in mind: you two being yourselves, short and sweet. Whatever you\'re comfortable with', 'Happy you asked 😊 nothing scripted, just a few minutes, your call on the rest'],
    // v0.91: answers to a price the channel offered them (the fan writer puts it in their words).
    offerYes: ['Yes!! {price} is totally fine, I\'m so excited 🙈', 'Deal. {price} works, take your time with it', 'Omg yes. {price}, done. Can\'t wait'],
    offerHaggle: ['That\'s a bit more than I can do… could you do {price}?', 'I really want this but I\'m at about {price}. Is that ok?', 'Would {price} work instead? I\'m not made of money 😅'],
    offerNo: ['Ah that\'s more than I can manage right now. Thank you for even considering it though 💜', 'Too steep for me sadly, no hard feelings', 'I can\'t swing that one, sorry. Still a fan!'],
    thanks: ['Omg you actually replied 😭 thank you!', '{name} replied to me?? Made my week', 'Thank you! Can\'t wait for the next one', 'Aw, you two are the best 💜', 'That\'s so kind, thank you', 'Didn\'t expect an answer, that\'s really sweet'],
    refuse: ['That\'s more than I can do, sorry', 'Too much for me, maybe another time', 'Ah, out of my budget. No worries'],
    names: ['night_owl', 'quietfan', 'jt_moon', 'blue_hour', 'samwise_k', 'lowkey_lurker', 'mika.r', 'driftwood', 'coffee_cat', 'northern_d', 'patient_one', 'rainy_sunday', 'kestrel22', 'linen.and.ink', 'slowburn', 'atlas_m', 'minty', 'harbor_light', 'second_shift', 'jules_x'],
};
// The phrase list for each request kind ("message" requests use "personal").
const REQ_PHRASES = { video: 'video', photos: 'photos', audio: 'audio', message: 'personal', videoCall: 'videoCall', audioCall: 'audioCall' };

const rnd = key => parseInt(hash(String(key)), 36) / 2 ** 53;
const pick = (arr, key) => arr[Math.floor(rnd(key) * arr.length) % arr.length];
const between = (lo, hi, key, step = 1) => Math.round((lo + (hi - lo) * rnd(key)) / step) * step;
export const usd = c => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
const first = (s, id) => s.characters[id]?.name.split(' ')[0];

function phrases(f, kind) {
    const list = f.phrases?.[kind];
    return Array.isArray(list) && list.length ? list : PHRASE_DEFAULTS[kind] ?? [];
}

/** First names of the people in a release: on camera, else its participants, else its agreement's parties. */
function people(s, o, p) {
    for (const ids of [Object.keys(p?.captured ?? {}), p?.participants ?? [], s.deals?.[p?.deal]?.parties ?? []]) {
        const names = [...new Set(ids.filter(id => s.characters[id]).map(id => first(s, id)))];
        if (names.length) return names;
    }
    return [];
}
/** Pick a phrase; when nobody is known, only phrases that do not need a name. */
function phrase(f, kind, key, names) {
    const list = phrases(f, kind);
    const usable = names.length ? list : list.filter(t => !/\{(name|other)\}/.test(t));
    return fresh(f, usable.length ? usable : list, key);
}

/**
 * v0.98.6: with fans.config variety on, a canned line is not one of the last ones used (the seeded
 * pick moves on to the next unused one). Off, it is the plain seeded pick, so older chats replay as they were.
 */
function fresh(f, list, key) {
    if (!f.variety || list.length < 2) return pick(list, key);
    const recent = (f.recentLines ??= []);
    const start = Math.floor(rnd(key) * list.length) % list.length;
    let t = list[start];
    for (let i = 0; i < list.length; i++) {
        const c = list[(start + i) % list.length];
        if (!recent.includes(c)) { t = c; break; }
    }
    recent.push(t);
    if (recent.length > 60) recent.shift();
    return t;
}

/** "pinecone98" and "pinecone" are the same name to a reader: the handle without trailing digits. */
const nameBase = n => String(n ?? '').toLowerCase().replace(/[\d_.\-]+$/, '');
// v0.98.6: parts for fresh handles once the campaign's own names are taken.
const HANDLE_A = ['quiet', 'late', 'salt', 'paper', 'copper', 'north', 'slow', 'lucky', 'misty', 'amber', 'silver', 'hollow', 'cedar', 'satin', 'static', 'winter', 'golden', 'dusty', 'lazy', 'neon', 'tiny', 'odd', 'sleepy', 'stormy', 'wild', 'gentle', 'midnight', 'rusty', 'mossy', 'foggy',
    'velour', 'crimson', 'pale', 'bright', 'hazy', 'soft', 'brave', 'idle', 'sly', 'humble', 'cosmic', 'frosty', 'sunlit', 'shady', 'lunar', 'solar', 'mellow', 'restless', 'crooked', 'secret', 'fuzzy', 'clever', 'weary', 'sweet', 'bitter', 'early', 'distant', 'river', 'prairie', 'coastal'];
const HANDLE_B = ['fox', 'owl', 'moth', 'reader', 'heron', 'wren', 'lark', 'otter', 'echo', 'spark', 'comet', 'fern', 'rook', 'finch', 'badger', 'kettle', 'lantern', 'pilot', 'sparrow', 'thistle', 'radio', 'marble', 'tortoise', 'biscuit', 'pebble', 'ghost', 'plum', 'bramble', 'anchor', 'clover',
    'raven', 'willow', 'hare', 'beetle', 'teacup', 'violin', 'compass', 'meadow', 'canyon', 'glacier', 'quill', 'saddle', 'magpie', 'puffin', 'walrus', 'cricket', 'juniper', 'acorn', 'falcon', 'gecko', 'mango', 'pretzel', 'nomad', 'drifter', 'sailor', 'baker', 'poet', 'tinker', 'ranger', 'wanderer'];

function fill(t, vars) {
    return String(t).replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m);
}

/**
 * v0.99.42: a fan who is a person in the story and is somewhere in it (staying with the cast,
 * at the table) talks to them in the story, so the simulation never writes as them.
 */
function inStory(s, f, user) {
    const id = f.people?.[String(user ?? '').toLowerCase()];
    return !!(id && s.characters?.[id]?.location);
}

/** A fan name: sometimes a regular who has written before. */
function fanName(s, o, key) {
    const f = o.fans;
    const regulars = f.regulars ?? [];
    if (regulars.length && rnd(key + 'reg') < 0.3) {
        const u = pick(regulars, key + 'who');
        if (!inStory(s, f, u)) return u;
        // The pick fell on a fan who is in the story: another regular instead, else a new name below.
        const free = regulars.filter(r => !inStory(s, f, r));
        if (free.length) return pick(free, key + 'who2');
    }
    const names = phrases(f, 'names');
    let n = pick(names, key + 'n');
    if (f.variety) {
        // v0.98.6: a new fan never shares a name with another fan, digits aside.
        const ro = rawOf(o); // the scans below only read (v0.99.92)
        const used = new Set([...(ro.inbox ?? []), ...(ro.comments ?? [])].map(x => nameBase(x.user)).concat(regulars.map(nameBase), Object.keys(f.people ?? {}).map(nameBase)));
        const free = names.filter(x => !used.has(nameBase(x)));
        n = free.length ? pick(free, key + 'n') : null;
        // Made-up names share no word with the last fans a reader has seen ("moth.amber" after "moth.golden").
        const seen = [...(ro.inbox ?? []), ...(ro.comments ?? [])].slice(-80).map(x => nameBase(x.user)).concat(regulars.slice(-40).map(nameBase));
        const words = new Set(seen.flatMap(u => u.split(/[_.\-]+/)).filter(w => w.length > 2));
        const freeA = HANDLE_A.filter(w => !words.has(w)), freeB = HANDLE_B.filter(w => !words.has(w));
        const A = freeA.length ? freeA : HANDLE_A, B = freeB.length ? freeB : HANDLE_B;
        for (let i = 0; !n && i < 120; i++) {
            const a = pick(A, `${key}a${i}`), b = pick(B, `${key}b${i}`);
            const c = rnd(`${key}f${i}`) < 0.5 ? `${a}_${b}` : `${b}.${a}`;
            if (!used.has(nameBase(c))) n = c;
        }
        for (let i = 0; !n && i < 120; i++) {
            const c = `${pick(A, `${key}c${i}`)}_${pick(HANDLE_A, `${key}d${i}`)}_${pick(B, `${key}e${i}`)}`;
            if (!used.has(nameBase(c))) n = c;
        }
        n ??= `${pick(HANDLE_B, key + 'g')}${Math.floor(rnd(key + 'x') * 9e5 + 1e5)}x`;
    }
    if (rnd(key + 'num') < 0.5) n += Math.floor(rnd(key + 'd') * 90 + 10);
    regulars.push(n);
    if (regulars.length > 40) regulars.shift();
    f.regulars = regulars;
    return n;
}

const nextId = (s, p) => `${p}${(s.fanSeq = (s.fanSeq ?? 0) + 1)}`;
/** Ids for items the story adds: never taken from the simulation's counter, so they shift nothing. */
function storyId(s, p, seed) {
    const taken = new Set(fanOutlets(s).flatMap(o => [...(o.inbox ?? []), ...(o.comments ?? [])].map(x => x.id)));
    let id = `${p}${hash(`${seed}|${s.clock.now}`).slice(0, 5)}`, k = 2;
    while (taken.has(id)) id = `${id.slice(0, 6)}${k++}`;
    return id;
}

/** Engagement: replying to fans makes viewers a little more likely to follow and subscribe. */
export function engagement(s, o, at = s.clock.now) {
    const f = o.fans;
    if (!f) return 1;
    const boost = f.replyBoost ? Math.min(f.replyBoostMax ?? 0.2, f.replyBoost * repliesWithin(f, at, 7)) : 0;
    const cost = Math.min(knob(f, 'ignoreMax'), knob(f, 'ignorePenalty') * ignored(o, at).length);
    return Math.max(0.5, 1 + boost - cost);
}

function repliesWithin(f, at, days) {
    const from = addMinutes(at, -days * 24 * 60);
    return (rawOf(f).replies ?? []).filter(t => diffMinutes(from, t) > 0 && diffMinutes(t, at) >= 0).length;
}

/** Questions, requests and messages nobody answered, older than ignoreHours and under two weeks old. */
export function ignored(o, at) {
    const f = o.fans;
    const lo = knob(f, 'ignoreHours') * 60, hi = 14 * 24 * 60;
    const age = x => diffMinutes(x.at, at);
    const out = [];
    o = rawOf(o); // v0.99.92: read only (callers count what it finds), so the plain objects, not the op's recorder
    for (const c of o.comments ?? []) if (['question', 'request'].includes(c.kind) && !c.reply && !c.removed && age(c) >= lo && age(c) < hi) out.push(c);
    for (const m of o.inbox ?? []) {
        if (m.reply || m.about || m.kind === 'tip' || age(m) < lo || age(m) >= hi) continue;
        if (!m.req || ['new', 'expired'].includes(m.req.status)) out.push(m);
    }
    return out;
}

/** Subscriber cancellations are multiplied by this (replies in the last 30 days keep people). */
export function retention(s, o, at = s.clock.now) {
    const f = o.fans;
    if (!f) return 1;
    const from = addMinutes(at, -30 * 24 * 60);
    const n = repliesWithin(f, at, 30) + (f.subReplies ?? []).filter(t => diffMinutes(from, t) > 0 && diffMinutes(t, at) >= 0).length;
    return 1 - knob(f, 'replyChurnCut') * Math.min(1, n / knob(f, 'replyChurnFull'));
}

/** For the fan desk: what answering (or not) is doing right now. */
export function communityLine(s, o) {
    const f = o.fans;
    if (!f) return '';
    const now = s.clock.now;
    const week = repliesWithin(f, now, 7);
    const boost = f.replyBoost ? Math.min(f.replyBoostMax ?? 0.2, f.replyBoost * week) : 0;
    const ig = ignored(o, now).length;
    const cost = Math.min(knob(f, 'ignoreMax'), knob(f, 'ignorePenalty') * ig);
    const keep = 1 - retention(s, o, now);
    const shares = (o.promos ?? []).filter(w => w.share && diffMinutes(w.at, now) < 7 * 24 * 60);
    const pct = v => `${Math.round(v * 100)}%`;
    return [
        `${week} repl${week === 1 ? 'y' : 'ies'} this week (follows and subscriptions +${pct(boost)})`,
        ig ? `${ig} left unanswered (−${pct(cost)})` : 'nothing left unanswered',
        keep ? `cancellations −${pct(keep)}` : '',
        shares.length ? `${shares.length} shared repl${shares.length === 1 ? 'y' : 'ies'} this week, about ${shares.reduce((a, w) => a + w.total, 0)} new viewers` : '',
        Object.keys(f.loyal ?? {}).length ? `${Object.keys(f.loyal).length} regular${Object.keys(f.loyal).length === 1 ? '' : 's'} you have answered` : '',
    ].filter(Boolean).join(' · ');
}

/** Views arrive on a release: some viewers comment. Called from the audience simulation. */
export function fanComments(s, o, p, w, views, subShare, at) {
    const f = o.fans;
    if (!f?.commentRate || views <= 0) return;
    w.cm = (w.cm ?? 0) + views * f.commentRate;
    const due = Math.floor(w.cm) - (w.cmn ?? 0);
    w.cmn = Math.floor(w.cm);
    const q = p.quality ?? 5;
    const weights = { praise: 4 + q * 0.4, request: 1.5, question: 1.2, critique: Math.max(0.3, 2 - q * 0.15), creepy: 0.8 };
    const sum = Object.values(weights).reduce((a, b) => a + b, 0);
    const names = people(s, o, p);
    for (let i = 0; i < Math.min(due, 20); i++) {
        const id = nextId(s, 'c');
        const key = `${o.id}|${id}`;
        let r = rnd(key + 'k') * sum, kind = 'praise';
        for (const [k, wgt] of Object.entries(weights)) { if ((r -= wgt) < 0) { kind = k; break; } }
        const forSubs = p.release.access === 'subscribers';
        const badge = rnd(key + 'b') < subShare ? 'subscriber' : (!forSubs && rnd(key + 'buy') < 0.25 ? 'buyer' : null);
        const name = names.length ? pick(names, key + 'p') : (o.handle ?? o.name);
        const other = names.find(x => x !== name) ?? name;
        const text = fill(phrase(f, kind, key + 't', names), { name, other, title: p.release.title ?? p.title, handle: o.handle ?? o.name });
        const user = fanName(s, o, key);
        const hide = f.blocked?.[user] ? { blocked: true, read: true } : { read: false };
        (o.comments ??= []).push({ id, at, project: p.id, user, kind, badge, text, ...hide });
    }
    trimComments(o);
}

/** v0.99.53: the newest 300 comments stay live; older ones move to an archive (a video's page shows them all). */
export const LIVE_COMMENTS = 300, ARCHIVED_COMMENTS = 3000;
function trimComments(o) {
    if (!(o.comments?.length > LIVE_COMMENTS)) return;
    const old = o.comments.splice(0, o.comments.length - LIVE_COMMENTS);
    const arc = (o.pastComments ??= []);
    for (const c of old) arc.push(Object.fromEntries(['id', 'at', 'project', 'user', 'kind', 'badge', 'text', 'reply', 'answer', 'by', 'pinned', 'blocked', 'removed', 'was'].filter(k => c[k] !== undefined && c[k] !== null).map(k => [k, c[k]])));
    if (arc.length > ARCHIVED_COMMENTS) arc.splice(0, arc.length - ARCHIVED_COMMENTS);
}

/** Every comment kept on one video, live and archived, oldest first (v0.99.53). */
export function videoComments(o, projectId) {
    return [...(o.pastComments ?? []), ...(o.comments ?? [])].filter(c => c.project === projectId && !c.removed && !c.blocked).sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

function newestRelease(s, o) {
    return Object.values(s.projects ?? {}).filter(p => p.release?.outlet === o.id).sort((a, b) => a.release.at.localeCompare(b.release.at)).at(-1);
}

function menuOf(f) {
    const menu = {};
    for (const [k, def] of Object.entries(MENU_DEFAULTS)) {
        const v = f.menu?.[k];
        if (v === false || v === null) continue;
        if (def.optIn && !v && !(k === 'meet' && knob(f, 'meets'))) continue;
        menu[k] = { ...def, ...(v && typeof v === 'object' ? v : {}) };
    }
    return menu;
}

function dueText(at) {
    return formatLong(at).replace(/, \d{4}/, '');
}

/**
 * v0.90: how much fans offer, as a multiplier: more subscribers, higher offers (real creators'
 * custom rates grow several times from beginner to mid-tier); high-end clientele pay more.
 */
export function priceLevel(o) {
    const f = o.fans ?? {};
    const subs = o.metrics?.subscribers ?? 0;
    const grow = subs < 100 ? 1 : subs < 1000 ? 1.75 : subs < 10000 ? 3.5 : 6;
    return (1 + (grow - 1) * Math.min(1, knob(f, 'priceGrowth'))) * (1 + 1.5 * Math.min(1, knob(f, 'premium')));
}

/** One new message: a note, a tip, or a request. */
function newMessage(s, o, at, OPS) {
    const f = o.fans;
    const id = nextId(s, 'm');
    const key = `${o.id}|${id}`;
    const p = newestRelease(s, o);
    const names = people(s, o, p);
    const name = names.length ? pick(names, key + 'p') : (o.handle ?? o.name), other = names.find(x => x !== name) ?? name;
    const vars = { name, other, title: p ? (p.release.title ?? p.title) : '', handle: o.handle ?? o.name };
    // Fans who got a reply come back more often, and tip and ask more.
    const loyal = Object.keys(f.loyal ?? {});
    let isLoyal = loyal.length > 0 && rnd(key + 'loyal') < knob(f, 'loyalPick');
    let user = isLoyal ? pick(loyal, key + 'lw') : fanName(s, o, key);
    if (isLoyal && inStory(s, f, user)) {
        const free = loyal.filter(u => !inStory(s, f, u));
        if (free.length) user = pick(free, key + 'lw2');
        else { isLoyal = false; user = fanName(s, o, key); }
    }
    const lb = isLoyal ? knob(f, 'loyalBoost') : 1;
    if (f.blocked?.[user]) {
        // Blocked: the message is kept (so ids stay put on replay) but never shown, and pays nothing.
        (o.inbox ??= []).push({ id, at, user, kind: 'message', text: '', read: true, blocked: true });
        trimInbox(o);
        return;
    }
    const fewer = 1 - 0.4 * Math.min(1, knob(f, 'premium'));
    const shares = { call: f.callShare * lb * fewer, req: f.requestShare * lb * fewer, tip: f.tipShare * lb };
    const menu = menuOf(f);
    const level = priceLevel(o);
    // A wealthy fan now and then (only with richShare set): 3 to 6 times the usual offer.
    const rich = knob(f, 'richShare') > 0 && rnd(key + 'rich') < knob(f, 'richShare');
    const richX = rich ? 3 + 3 * rnd(key + 'richx') : 1;
    const meetOk = menu.meet && (o.metrics?.subscribers ?? 0) >= (menu.meet.minSubs ?? 0);
    const calls = CALL_KINDS.filter(k => menu[k]);
    // v0.94.2: a meetup has its own branch above; as a "work" it had no days and crashed the whole clock move.
    const works = Object.keys(menu).filter(k => !BOOKED_KINDS.includes(k));
    const r = rnd(key + 'k');
    const m = { id, at, user, kind: 'message', text: '', read: false, ...(isLoyal ? { regular: true } : {}) };
    if (meetOk && rnd(key + 'meet') < knob(f, 'meetShare') * lb * fewer) {
        const d = menu.meet;
        // Overnight is a wealthy fan's offer: a longer booking at a lower hourly rate.
        const night = rich && rnd(key + 'night') < 0.25;
        const hours = night ? 12 : between(d.hours[0], d.hours[1], key + 'hrs');
        const hourly = between(d.perHour[0] * Math.sqrt(level) * richX * (night ? 0.5 : 1), d.perHour[1] * Math.sqrt(level) * richX * (night ? 0.5 : 1), key + 'ph', 3000);
        const date = addMinutes(at, (2 + Math.floor(rnd(key + 'mday') * 5)) * 1440).slice(0, 10);
        const meetAt = `${date}T${String(19 + Math.floor(rnd(key + 'mh') * 3)).padStart(2, '0')}:00:00`;
        m.kind = 'request';
        m.req = { kind: 'meet', minutes: hours * 60, perMinCents: hourly / 60, priceCents: hourly * hours, callAt: meetAt, status: 'new', ...(rich ? { rich: true } : {}), ...(night ? { overnight: true } : {}) };
        m.text = fill(phrase(f, night ? 'meetNight' : 'meet', key + 't', names), { ...vars, hours, price: usd(hourly), total: usd(hourly * hours) });
    } else if (r < shares.call && calls.length) {
        const kind = pick(calls, key + 'c'), d = menu[kind];
        const minutes = between(d.minutes[0], d.minutes[1], key + 'min', 5);
        const perMin = between(d.perMin[0] * Math.sqrt(level) * richX, d.perMin[1] * Math.sqrt(level) * richX, key + 'pm', 50);
        const date = addMinutes(at, (1 + Math.floor(rnd(key + 'day') * 3)) * 1440).slice(0, 10);
        const callAt = `${date}T${String(19 + Math.floor(rnd(key + 'h') * 4)).padStart(2, '0')}:00:00`;
        m.kind = 'request';
        m.req = { kind, minutes, perMinCents: perMin, priceCents: perMin * minutes, callAt, status: 'new', ...(rich ? { rich: true } : {}) };
        m.text = fill(phrase(f, REQ_PHRASES[kind], key + 't', names), { ...vars, minutes, price: usd(perMin) });
    } else if (r < shares.call + shares.req && works.length) {
        const wts = { video: 0.35, photos: 0.25, audio: 0.15, message: 0.25 };
        const avail = works.map(k => [k, wts[k] ?? 0.2]);
        let x = rnd(key + 'w') * avail.reduce((a, [, v]) => a + v, 0), kind = avail[0][0];
        for (const [k, v] of avail) { if ((x -= v) < 0) { kind = k; break; } }
        const d = menu[kind];
        const price = between(d.min * level * richX, d.max * level * richX, key + 'pr', 500);
        const due = addMinutes(at, between(d.days[0], d.days[1], key + 'dd') * 1440);
        m.kind = 'request';
        m.req = { kind, priceCents: price, due, status: 'new', ...(rich ? { rich: true } : {}) };
        m.text = fill(phrase(f, REQ_PHRASES[kind], key + 't', names), { ...vars, price: usd(price), due: dueText(due) });
    } else if (r < shares.call + shares.req + shares.tip) {
        const tip = between(f.tipMinCents, f.tipMaxCents, key + 'tip', 100);
        m.kind = 'tip';
        m.tipCents = tip;
        m.text = fill(phrase(f, 'tip', key + 't', names), vars);
        OPS['sale.record'](s, { outlet: o.id, count: 1, priceCents: tip, memo: `tip from ${user}` }, { src: 'campaign' });
    } else {
        m.text = fill(phrase(f, isLoyal ? 'loyal' : 'message', key + 't', names), vars);
    }
    (o.inbox ??= []).push(m);
    trimInbox(o);
}

function trimInbox(o) {
    if (o.inbox.length <= 150) return;
    const open = x => x.req && ['offered', 'new', 'countered', 'accepted'].includes(x.req.status);
    while (o.inbox.length > 150) {
        const i = o.inbox.findIndex(x => !open(x) && x.read);
        o.inbox.splice(i >= 0 ? i : o.inbox.findIndex(x => !open(x)), 1);
    }
}

/**
 * A fan whose comment or message got a reply sometimes writes back, a while later.
 * Seeded by ids, so replaying the chat gives the same answer.
 */
function followUps(s, o, to) {
    const f = o.fans;
    for (const x of [...(o.inbox ?? []), ...(o.comments ?? [])]) {
        if (!(x.reply || x.outbound) || !x.replyAt || x.followed) continue;
        const key = `${o.id}|${x.id}|thanks`;
        const at = addMinutes(x.replyAt, between(30, 360, key + 'w', 5));
        if (diffMinutes(at, to) < 0) continue;
        x.followed = true;
        // v0.88.1: a private message about this comment carries the conversation; the comment's
        // public reply gets no separate answer.
        if (!x.outbound && (o.inbox ?? []).some(y => y.outbound && y.about === x.id && y.user === x.user)) continue;
        // v0.91: a price offered to them is the answer they give (lifecycle), not a thank-you.
        if ((o.inbox ?? []).some(y => y.req?.offered && y.user === x.user && y.at >= x.replyAt)) continue;
        // A fan who was asked something answers it.
        const asked = /\?/.test(String(x.outbound ? x.text : x.reply ?? ''));
        if (f.blocked?.[x.user] || rnd(key) >= (asked ? 1 : x.outbound ? 0.85 : 0.55)) continue;
        const name = String(x.replyBy ?? x.by ?? '').split(' ')[0] || (o.handle ?? o.name);
        const list = isCreep(o, x.user, x.replyAt) ? 'dmCreepy' : asked ? 'answer' : x.outbound ? 'dmReply' : 'thanks';
        // Its own id: taking the next number would renumber everything after it on replay.
        // The text is the gist; the fan writer turns it into an answer to what the channel said.
        o.inbox.push({ id: `${x.id}r`, at, user: x.user, kind: 'message', about: x.id, followUp: list, text: fill(fresh(f, phrases(f, list), key + 't'), { name, handle: o.handle ?? o.name }), read: false });
        trimInbox(o);
    }
}

/** A fan who has left a creepy comment. */
function isCreep(o, user, before = null) {
    // v0.88.1: only what they had written by then (a later creepy comment made an earlier answer creepy).
    return (o.comments ?? []).some(c => c.user === user && c.kind === 'creepy' && (!before || c.at <= before));
}

/** Fan answers to counter-offers, expiry of unanswered requests, missed deadlines. */
function lifecycle(s, o, to, from = to) {
    const f = o.fans;
    o.inbox ??= [];
    followUps(s, o, to);
    for (const m of o.inbox ?? []) {
        const r = m.req;
        if (!r) continue;
        // v0.99.30: a request that came in during a jump of the clock is first seen when the jump ends,
        // so its time to answer starts then (a three-day skip used to expire requests nobody saw).
        if (r.status === 'new' && !r.openFrom && m.at > from) r.openFrom = to;
        if (r.status === 'offered' && diffMinutes(r.answerAt, to) >= 0) answerOffer(s, o, m);
        else if (r.status === 'new' && diffMinutes(r.haggledAt ?? r.openFrom ?? m.at, to) > f.answerHours * 60) r.status = 'expired';
        else if (r.status === 'countered' && diffMinutes(r.answerAt, to) >= 0) {
            const key = `${o.id}|${m.id}|counter`;
            const flex = 0.15 + rnd(key) * 0.6;
            const asked = BOOKED_KINDS.includes(r.kind) ? r.perMinCents : r.priceCents;
            const yes = r.counterCents <= asked * (1 + flex);
            if (yes) {
                if (BOOKED_KINDS.includes(r.kind)) { r.perMinCents = r.counterCents; r.priceCents = Math.round(r.counterCents * r.minutes); } else r.priceCents = r.counterCents;
            }
            r.status = yes ? 'accepted' : 'refused';
            o.inbox.push({ id: nextId(s, 'm'), at: r.answerAt, user: m.user, kind: 'message', about: m.id, text: fresh(f, phrases(f, yes ? 'accept' : 'refuse'), key + 't'), read: false });
            trimInbox(o);
        } else if (r.status === 'accepted') {
            if (BOOKED_KINDS.includes(r.kind) ? diffMinutes(addMinutes(r.callAt, 120), to) > 0 : diffMinutes(r.due, to) > 0) r.status = 'missed';
        }
    }
}

/**
 * v0.91: a fan answers the price the channel offered: yes, a haggle (a lower price you then
 * accept, decline or counter), or no. Fair prices for the channel's size mostly get a yes.
 */
function answerOffer(s, o, m) {
    const f = o.fans, r = m.req, key = `${o.id}|${m.id}|offer`;
    const d = menuOf(f)[r.kind] ?? MENU_DEFAULTS[r.kind];
    const ratio = r.kind === 'meet' ? (r.perMinCents * 60) / (d.perHour[1] * Math.sqrt(priceLevel(o)))
        : d?.max ? r.priceCents / (d.max * priceLevel(o)) : 1;
    const [yes, haggle] = ratio <= 1 ? [0.75, 0.2] : ratio <= 2 ? [0.45, 0.4] : [0.2, 0.45];
    const roll = rnd(key);
    let list;
    if (roll < yes) { r.status = 'accepted'; list = 'offerYes'; }
    else if (roll < yes + haggle) {
        r.askedCents = r.priceCents;
        r.priceCents = Math.max(500, Math.round(r.priceCents * (0.7 + 0.2 * rnd(key + 'h')) / 500) * 500);
        if (r.minutes) r.perMinCents = r.priceCents / r.minutes;
        r.status = 'new'; r.haggledAt = r.answerAt; list = 'offerHaggle';
    } else { r.status = 'refused'; list = 'offerNo'; }
    m.read = false;
    o.inbox.push({ id: `${m.id}a`, at: r.answerAt, user: m.user, kind: 'message', about: m.id, followUp: list, text: fill(fresh(f, phrases(f, list), key + 't'), { price: usd(r.priceCents) }), read: false });
    trimInbox(o);
}

/** Story time passes: messages, tips and requests arrive in proportion to the audience. */
export function simulateFans(s, o, from, to, OPS) {
    const f = o.fans;
    if (!f) return;
    const mins = diffMinutes(from, to);
    if (mins <= 0) return;
    const m = o.metrics ?? {};
    f.carry = (f.carry ?? 0) + mins / 1440 * ((m.subscribers ?? 0) * f.dmPerSubDay + (m.followers ?? 0) * f.dmPerFollowerDay);
    const n = Math.floor(f.carry);
    f.carry -= n;
    for (let i = 0; i < Math.min(n, 25); i++) newMessage(s, o, addMinutes(from, Math.round(mins * (i + 1) / (Math.min(n, 25) + 1))), OPS);
    lifecycle(s, o, to, from);
}

// ---------- ops ----------
function fanOutlets(s) {
    return Object.values(s.outlets ?? {}).filter(o => o.fans);
}
function outletFor(s, ref) {
    if (ref) {
        const id = lookup(s.outlets ?? {}, ref) ?? fail(`Unknown outlet "${ref}"`);
        if (!s.outlets[id].fans) fail(`${s.outlets[id].name} has no fan simulation`);
        return s.outlets[id];
    }
    const list = fanOutlets(s);
    if (!list.length) fail('No platform has a fan simulation');
    return list[0];
}
/** Find a message, comment or request by id, or by the fan's name (newest first). */
function find(s, listName, ref, filter = () => true) {
    const r = String(ref ?? '').trim();
    if (!r) fail('Say which one (id)');
    for (const o of fanOutlets(s)) {
        const hit = (o[listName] ?? []).find(x => x.id === r && filter(x));
        if (hit) return { o, x: hit };
    }
    const low = r.toLowerCase().replace(/^@/, '');
    for (const o of fanOutlets(s)) {
        const hit = [...(o[listName] ?? [])].reverse().find(x => x.user.toLowerCase() === low && filter(x));
        if (hit) return { o, x: hit };
    }
    fail(`Nothing matching "${r}"`);
}
const say = (v, name, max = 600) => {
    const t = String(v ?? '').trim();
    if (!t) fail(`Missing ${name}`);
    return t.slice(0, max);
};
const cents = (v, name) => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n <= 0 || n > 1e7) fail(`${name} must be a positive number of cents`);
    return n;
};
/** A character's name for "by" (a name the story uses that is not a character is kept as given). */
function byName(s, who) {
    if (!who) return null;
    const id = charId(s, who, { required: false });
    return id ? s.characters[id].name : String(who).slice(0, 40);
}
function setReply(s, o, x, text, by) {
    x.reply = text;
    x.replyAt = s.clock.now;
    x.read = true;
    if (by) x.replyBy = byName(s, by);
    else if (x.draft?.by && x.draft.text === text) x.replyBy = x.draft.by;
    delete x.draft;
    noteReply(s, o);
    afterReply(s, o, x);
}

/** What a reply sets going: a regular, a subscriber kept, and sometimes word of mouth. */
function afterReply(s, o, x) {
    const f = o.fans;
    if (x.user && x.user !== 'anonymous') {
        f.loyal ??= {};
        f.loyal[x.user] = (f.loyal[x.user] ?? 0) + 1;
        const names = Object.keys(f.loyal);
        if (names.length > 60) delete f.loyal[names[0]];
    }
    if (x.badge === 'subscriber') { (f.subReplies ??= []).push(s.clock.now); if (f.subReplies.length > 100) f.subReplies.shift(); }
    // Word of mouth: the fan shares it ("they actually answered me"). Pinned and longer replies travel further.
    const key = `${o.id}|${x.id}|share`;
    const chance = knob(f, 'shareChance') * (x.pinned ? 2 : 1) + (String(x.reply ?? '').length >= 80 ? 0.1 : 0);
    if (rnd(key) >= chance) return;
    const p = x.project ? s.projects?.[x.project] : newestRelease(s, o);
    if (!p?.release || p.release.outlet !== o.id) return;
    const total = Math.round(between(knob(f, 'shareMin'), knob(f, 'shareMax'), key + 'v') * (0.5 + (p.quality ?? 5) / 10));
    (o.promos ??= []).push({ at: s.clock.now, project: p.id, site: 'Word of mouth', by: 'share', text: `${x.user} shared your reply`, total, subTotal: 0,
        conv: { follow: 1.5, sub: 1.5, buy: 1.2 }, views: 0, followers: 0, subs: 0, buys: 0, grossCents: 0, done: false, promo: true, share: true });
    x.shared = total;
}
/** A message, request or comment by id (or the fan's name, newest first). */
function findAny(s, ref) {
    const r = String(ref ?? '').trim();
    if (!r) fail('Say which one (id)');
    for (const list of ['inbox', 'comments']) {
        for (const o of fanOutlets(s)) {
            const hit = (o[list] ?? []).find(x => x.id === r);
            if (hit) return { o, x: hit, list };
        }
    }
    for (const list of ['comments', 'inbox']) {
        try { return { ...find(s, list, r), list }; } catch { /* try the other list */ }
    }
    fail(`Nothing matching "${r}"`);
}
function noteReply(s, o) {
    (o.fans.replies ??= []).push(s.clock.now);
    if (o.fans.replies.length > 100) o.fans.replies.shift();
}

export const FAN_OPS = {
    /** Campaign or hand: a platform's fan simulation. */
    'fans.config'(s, op, ctx) {
        if (ctx.src === 'model') fail('Fan settings are set by the campaign or by hand');
        const id = lookup(s.outlets ?? {}, op.outlet) ?? fail(`Unknown outlet "${op.outlet}"`);
        const o = s.outlets[id];
        if (op.off) { delete o.fans; return; }
        const f = (o.fans ??= { ...FAN_DEFAULTS });
        for (const k of Object.keys(FAN_DEFAULTS)) {
            if (op[k] === undefined || op[k] === null) continue;
            const v = Number(op[k]);
            if (!Number.isFinite(v) || v < 0) fail(`${k} must be a number ≥ 0`);
            f[k] = v;
        }
        // v0.98.6: unique names and fewer repeated lines for what is generated from now on.
        if (op.variety !== undefined) f.variety = !!op.variety;
        if (op.menu !== undefined) {
            if (op.menu && typeof op.menu !== 'object') fail('menu must be an object');
            for (const k of Object.keys(op.menu ?? {})) if (!MENU_DEFAULTS[k]) fail(`Unknown request kind "${k}"`);
            f.menu = op.menu ? structuredClone(op.menu) : undefined;
        }
        if (op.phrases !== undefined) {
            if (op.phrases && typeof op.phrases !== 'object') fail('phrases must be an object of lists');
            for (const [k, v] of Object.entries(op.phrases ?? {})) if (!Array.isArray(v) || v.some(x => typeof x !== 'string')) fail(`phrases.${k} must be a list of text`);
            f.phrases = op.phrases ? structuredClone(op.phrases) : undefined;
        }
    },
    /** The characters open the inbox or the comments (marks them read). */
    'fans.read'(s, op) {
        const what = op.what ?? 'all';
        if (!['all', 'inbox', 'comments'].includes(what)) fail('what must be all, inbox or comments');
        const list = op.outlet ? [outletFor(s, op.outlet)] : fanOutlets(s);
        if (!list.length) fail('No platform has a fan simulation');
        for (const o of list) {
            if (what !== 'comments') for (const m of o.inbox ?? []) m.read = true;
            if (what !== 'inbox') for (const c of o.comments ?? []) c.read = true;
        }
    },
    /** A comment the story quotes that the simulation has not produced. */
    'comment.add'(s, op, ctx) {
        const o = outletFor(s, op.outlet);
        const p = op.project ? s.projects?.[lookup(s.projects ?? {}, op.project)] : newestRelease(s, o);
        if (!p?.release || p.release.outlet !== o.id) fail(`Comments need a release on ${o.name}`);
        // The shared counter, as always: chats already recorded rely on these ids. A repair by
        // hand may name its own id, so the simulated ones after it keep theirs.
        const fixed = ctx?.src !== 'model' && /^a\w{1,12}$/.test(op.id ?? '') && !(o.comments ?? []).some(c => c.id === op.id);
        const id = fixed ? op.id : nextId(s, 'c');
        const x = { id, at: s.clock.now, project: p.id, user: say(op.user ?? 'anonymous', 'user', 40), kind: COMMENT_KINDS.includes(op.kind) ? op.kind : 'praise', badge: null, text: say(op.text, 'text', 300), read: true, added: true };
        (o.comments ??= []).push(x);
        trimComments(o);
        if (op.reply) setReply(s, o, x, say(op.reply, 'reply', 300), op.by);
        return id;
    },
    /**
     * v0.98.7: by hand: rename a fan, or merge them into another fan ({ user, to, outlet? }). Every
     * comment and message they wrote moves to the new handle; the old one is kept on each item
     * (was), so words the fan writer already wrote for it stay.
     */
    'fan.rename'(s, op, ctx) {
        if (ctx.src === 'model') fail('Fans are renamed or merged by hand');
        const from = String(op.user ?? '').trim().toLowerCase();
        const to = String(op.to ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
        if (!from) fail('user: the fan to rename');
        if (to.length < 2) fail('to: the new handle (at least 2 characters)');
        if (to.toLowerCase() === from) fail('That is already their handle');
        const list = op.outlet ? [outletFor(s, op.outlet)] : fanOutlets(s);
        const hits = list.filter(o => [...(o.inbox ?? []), ...(o.comments ?? [])].some(x => String(x.user).toLowerCase() === from));
        if (!hits.length) fail(`No fan called "${op.user}"`);
        for (const o of hits) {
            const p = o.fans.people ?? {};
            if (p[from] && p[to.toLowerCase()] && p[from] !== p[to.toLowerCase()]) fail(`${op.user} and ${to} are two different people in the story`);
        }
        for (const o of hits) {
            const f = o.fans;
            const same = u => String(u ?? '').toLowerCase() === from;
            // An existing fan keeps their own spelling of the handle.
            const into = [...(o.inbox ?? []), ...(o.comments ?? [])].find(x => String(x.user).toLowerCase() === to.toLowerCase())?.user ?? to;
            for (const x of [...(o.inbox ?? []), ...(o.comments ?? []), ...(o.pastComments ?? [])]) if (same(x.user)) { x.was ??= x.user; x.user = into; }
            if (f.loyal) for (const k of Object.keys(f.loyal)) if (same(k)) { f.loyal[into] = (f.loyal[into] ?? 0) + f.loyal[k]; delete f.loyal[k]; }
            if (f.regulars) f.regulars = [...new Set(f.regulars.map(u => (same(u) ? into : u)))];
            if (f.blocked) for (const k of Object.keys(f.blocked)) if (same(k)) { f.blocked[into] ??= f.blocked[k]; delete f.blocked[k]; }
            if (f.people?.[from]) {
                const id = f.people[from];
                delete f.people[from];
                f.people[into.toLowerCase()] = id;
                if (s.characters?.[id]?.fan) s.characters[id].fan.user = into;
            }
        }
    },
    /** A message the story reads out that is not in the inbox (and, optionally, the answer). */
    'message.add'(s, op) {
        const o = outletFor(s, op.outlet);
        const id = storyId(s, 'n', `${op.user}|${op.text}`);
        const x = { id, at: s.clock.now, user: say(op.user ?? 'anonymous', 'user', 40), kind: 'message', text: say(op.text, 'text', 600), read: true, added: true };
        (o.inbox ??= []).push(x);
        trimInbox(o);
        if (op.reply) setReply(s, o, x, say(op.reply, 'reply', 600), op.by);
        return id;
    },
    /**
     * Someone brings a comment, message or request into the scene (shows it on a phone,
     * reads it out): its full text goes to the story until they are done with it.
     */
    'fans.focus'(s, op) {
        const list = fanOutlets(s);
        if (op.clear) { for (const o of list) delete o.fans.focus; return; }
        const { o, x } = findAny(s, op.item);
        x.read = true;
        // v0.91: one conversation on the table: everything else waits until it is done.
        if (op.solo) {
            for (const other of list) delete other.fans.focus;
            for (const y of fanThreadItems(o, x.user)) if (!y.outbound) y.read = true;
            o.fans.focus = [{ id: x.id, at: s.clock.now, solo: true, user: x.user }];
            return x.id;
        }
        o.fans.focus = [{ id: x.id, at: s.clock.now }, ...(o.fans.focus ?? []).filter(f => f.id !== x.id && !f.solo)].slice(0, 3);
        return x.id;
    },
    /** Someone messages a fan privately (a commenter, or anyone who wrote in). They answer later. */
    'fan.dm'(s, op) {
        const ref = String(op.to ?? op.user ?? '').trim();
        if (!ref) fail('Say who to message (a comment id or the fan\'s name)');
        let src = null;
        try { src = findAny(s, ref); } catch { /* by name below */ }
        const user = src?.x.user;
        if (!user) fail(`No fan called "${ref}" has written`);
        const o = src.o;
        if (o.fans.blocked?.[user]) fail(`${user} is blocked`);
        let id = `${src.x.id}d`, k = 2;
        while ((o.inbox ?? []).some(m => m.id === id)) id = `${src.x.id}d${k++}`;
        (o.inbox ??= []).push({ id, at: s.clock.now, user, kind: 'dm', outbound: true, about: src.x.id, text: say(op.text, 'text', 600), replyAt: s.clock.now, read: true, ...(op.by ? { by: byName(s, op.by) } : {}) });
        trimInbox(o);
        return id;
    },
    /** Block a fan: their comments and messages are hidden from now on. */
    'fan.block'(s, op) {
        const ref = String(op.user ?? op.item ?? '').trim();
        let user = null, o = null;
        try { const hit = findAny(s, ref); user = hit.x.user; o = hit.o; } catch { fail(`No fan matching "${ref}"`); }
        if (op.undo) { delete o.fans.blocked?.[user]; return; }
        (o.fans.blocked ??= {})[user] = s.clock.now;
        for (const x of [...(o.inbox ?? []), ...(o.comments ?? [])]) if (x.user === user) { x.blocked = true; x.read = true; }
        for (const x of o.pastComments ?? []) if (x.user === user) x.blocked = true;
        if (o.fans.focus) o.fans.focus = o.fans.focus.filter(f => [...o.inbox, ...o.comments].find(x => x.id === f.id)?.user !== user);
        delete o.fans.loyal?.[user];
    },
    /**
     * v0.89: by hand ("Meet this fan"): the character a fan's handle belongs to. { outlet, user, who }
     * Their later fan messages are written in that person's voice, and the story knows them by the
     * handle until they give their name.
     */
    'fan.person'(s, op, ctx) {
        if (ctx?.src === 'model') fail('A fan becomes a person by hand ("Meet this fan")');
        const o = outletFor(s, op.outlet);
        const user = String(op.user ?? '').trim().replace(/^@/, '');
        if (!user) fail('user: the fan\'s handle');
        const id = charId(s, op.who);
        if (s.characters[id].player) fail('The player is not a fan');
        (o.fans.people ??= {})[user.toLowerCase()] = id;
        s.characters[id].fan = { outlet: o.id, user };
        return id;
    },
    /** Exact words someone proposes for a reply, not sent yet. */
    'fans.draft'(s, op) {
        const { x } = findAny(s, op.item);
        if (x.reply && !x.req) fail('That one has already been answered');
        if (op.clear) { delete x.draft; return x.id; }
        x.draft = { text: say(op.text, 'text', 600), by: byName(s, op.by), at: s.clock.now };
        return x.id;
    },
    'comment.set'(s, op, ctx) {
        const { o, x } = find(s, 'comments', op.comment);
        if (op.reply !== undefined && ctx?.src === 'model' && x.reply && x.reply !== op.reply && !op.replace) fail(`${x.id} (${x.user}: "${preview(x.text)}") was already answered: "${preview(x.reply)}". If the story answers a different comment, find its id; if it is not listed, use comment.add with its words and the reply`);
        if (op.reply !== undefined) { setReply(s, o, x, say(op.reply, 'reply', 300), op.by); }
        if (op.pinned !== undefined) x.pinned = !!op.pinned;
        if (op.removed !== undefined) x.removed = !!op.removed;
        if (op.read !== undefined) x.read = !!op.read;
        return x.id;
    },
    'message.reply'(s, op, ctx) {
        const { o, x } = find(s, 'inbox', op.message);
        if (ctx?.src === 'model' && x.reply && x.reply !== (op.text ?? op.reply) && !op.replace) fail(`${x.id} (${x.user}) was already answered: "${preview(x.reply)}". If the story answers a different message, find its id; if it is not listed, use message.add with its words and the reply`);
        setReply(s, o, x, say(op.text ?? op.reply, 'text'), op.by);
        return x.id;
    },
    /** Answer a custom request or call: accept, decline, or counter with a price. */
    /**
     * v0.91: the channel names a price for something a fan wants (a custom worked out in messages).
     * It becomes a request; the fan answers it a while later.
     */
    'request.offer'(s, op) {
        const o = outletFor(s, op.outlet);
        const user = String(op.user ?? op.to ?? '').trim().replace(/^@/, '');
        if (!user) fail('Say which fan (user)');
        const known = [...(o.inbox ?? []), ...(o.comments ?? [])].find(x => x.user.toLowerCase() === user.toLowerCase());
        if (!known) fail(`No fan "${user}" on ${o.name}`);
        if (o.fans.blocked?.[known.user]) fail(`${known.user} is blocked`);
        const kind = op.kind ?? 'video';
        if (!REQUEST_KINDS[kind] || CALL_KINDS.includes(kind)) fail(`kind must be one of: ${Object.keys(REQUEST_KINDS).filter(k => !CALL_KINDS.includes(k)).join(', ')}`);
        if ((o.inbox ?? []).some(m => m.user === known.user && m.req?.kind === kind && ['offered', 'new', 'countered', 'accepted'].includes(m.req.status))) fail(`${known.user} already has an open ${REQUEST_KINDS[kind]} request`);
        const price = cents(op.priceCents, 'priceCents');
        const days = Math.max(1, Math.min(30, Math.round(Number(op.days ?? 5)) || 5));
        // A given id (an offer recorded later by hand, at the turn it was sent) leaves the numbering of what followed alone.
        const id = op.id && ![...(o.inbox ?? [])].some(m => m.id === String(op.id)) ? String(op.id).slice(0, 40) : nextId(s, 'm');
        // A meetup is priced for the whole evening: hours, and when (default: 3 days out, 7 PM).
        const hours = kind === 'meet' ? Math.max(0.5, Math.min(24, Number(op.hours ?? 3) || 3)) : null;
        const meetAt = kind === 'meet' ? (op.at ? String(op.at).slice(0, 19) : `${addMinutes(s.clock.now, 3 * 1440).slice(0, 10)}T19:00:00`) : null;
        o.inbox.push({ id, at: s.clock.now, user: known.user, kind: 'request', offered: true, read: true,
            text: op.text ? say(op.text, 'text') : `${REQUEST_KINDS[kind]} for ${usd(price)}`,
            ...(op.by ? { replyBy: byName(s, op.by) } : {}),
            req: { kind, priceCents: price, ...(hours ? { minutes: Math.round(hours * 60), perMinCents: price / Math.round(hours * 60), callAt: meetAt } : { due: addMinutes(s.clock.now, days * 1440) }), status: 'offered', offered: true, answerAt: addMinutes(s.clock.now, between(30, 360, `${id}|offer|w`, 5)) } });
        // What they said before this is answered by the offer, not by a separate thank-you.
        for (const x of [...(o.inbox ?? []), ...(o.comments ?? [])]) if (x.user === known.user && (x.reply || x.outbound)) x.followed = true;
        trimInbox(o);
        return id;
    },
    'request.answer'(s, op) {
        const { x } = find(s, 'inbox', op.request, m => m.req);
        const r = x.req;
        if (r.status !== 'new') fail(`That request is ${r.status}; only new requests can be answered`);
        x.read = true;
        // What they wrote back with the answer, and who wrote it.
        if (op.text) { setReply(s, find(s, 'inbox', x.id).o, x, say(op.text, 'text'), op.by); x.followed = true; }
        if (op.answer === 'accept') {
            r.status = 'accepted';
            if (op.callAt && BOOKED_KINDS.includes(r.kind)) r.callAt = String(op.callAt).slice(0, 19);
        } else if (op.answer === 'decline') r.status = 'declined';
        else if (op.answer === 'counter') {
            // A meetup is countered by the hour, a call by the minute; both are kept per minute.
            r.counterCents = r.kind === 'meet' ? cents(op.priceCents, 'priceCents (per hour)') / 60 : cents(op.priceCents, CALL_KINDS.includes(r.kind) ? 'priceCents (per minute)' : 'priceCents');
            r.status = 'countered';
            r.answerAt = addMinutes(s.clock.now, between(120, 480, `${x.id}|wait`, 10));
        } else fail('answer must be accept, decline or counter');
    },
    /**
     * v0.99.78: { request, callAt } moves an accepted call or meetup to a new time; { request, cancel: true }
     * calls it off (the fan is told; nobody is paid). By hand or the autopilot, not the story.
     */
    'request.move'(s, op, ctx) {
        if (ctx?.src === 'model') fail('A booking is moved or cancelled from the phone');
        const { x } = find(s, 'inbox', op.request, m => m.req);
        const r = x.req;
        if (!BOOKED_KINDS.includes(r.kind) || r.status !== 'accepted') fail('Only an accepted call or meetup can be moved or cancelled');
        if (op.cancel) { r.status = 'cancelled'; return; }
        const at = String(op.callAt ?? '').slice(0, 19);
        if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(at) || diffMinutes(s.clock.now, at) < 0) fail('callAt: a time from now on, like 2026-10-12T21:00');
        r.callAt = at.length === 16 ? `${at}:00` : at;
    },
    /** The finished item is sent, or the call took place: the fan pays. */
    'request.deliver'(s, op, ctx, { OPS }) {
        const { o, x } = find(s, 'inbox', op.request, m => m.req);
        const r = x.req;
        if (r.status !== 'accepted') fail(`That request is ${r.status}; only accepted requests can be delivered`);
        let gross = r.priceCents;
        if (BOOKED_KINDS.includes(r.kind)) {
            const early = diffMinutes(s.clock.now, r.callAt);
            if (ctx.src === 'model' && early > 15) fail(`The ${r.kind === 'meet' ? 'meetup' : 'call'} is booked for ${formatLong(r.callAt)}. Advance the clock first, or move it with request.answer before accepting`);
            const minutes = op.minutes != null ? Math.round(Number(op.minutes)) : r.minutes;
            if (!Number.isFinite(minutes) || minutes <= 0 || minutes > r.minutes * 2) fail(`minutes must be 1–${r.minutes * 2}`);
            r.minutesDone = minutes;
            gross = Math.round(minutes * r.perMinCents);
        }
        // A meetup is paid in person, not through the platform: no platform fee or hold.
        if (r.kind === 'meet' && o.payoutAccount) { OPS['money.tx'](s, { account: o.payoutAccount, cents: gross, memo: `meetup with ${x.user} (paid in person)`, income: true }, { src: 'campaign' }); runSplit(s, lookup(s.accounts, o.payoutAccount)); }
        else OPS['sale.record'](s, { outlet: o.id, count: 1, priceCents: gross, memo: `${REQUEST_KINDS[r.kind]} for ${x.user}` }, { src: 'campaign' });
        r.status = 'delivered';
        r.paidCents = gross;
        r.deliveredAt = s.clock.now;
        closeWorkFor(s, x.user, r.kind);
        if (MADE_KINDS.includes(r.kind)) linkCustom(s, o, x, op.project);
    },
};

// v0.99.43: a custom that was filmed as a project is that fan's, not the channel's. Unlinked, the
// project stayed "recorded; NOT posted anywhere yet" after it was sent and paid for, and the story
// later posted it with the next videos. Linked by the op's project, else by the one unposted
// project whose title names the fan ("Film marrow's custom").
const MADE_KINDS = ['video', 'photos', 'audio', 'message'];
function linkCustom(s, o, x, ref) {
    let id = ref ? lookup(s.projects ?? {}, ref) : null;
    if (ref && !id) fail(`No project "${ref}"`);
    if (!id) {
        const base = nameBase(x.user);
        if (base.length < 3) return;
        const fan = new RegExp(`\\b${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
        const hits = Object.values(s.projects ?? {}).filter(p => !p.release && !p.custom && fan.test(p.title.replace(/-/g, ' ')));
        if (hits.length !== 1) return;
        id = hits[0].id;
    }
    const p = s.projects[id];
    if (p.release) return; // posted already: the fan bought a copy of a channel video
    p.custom = { outlet: o.id, request: x.id, user: x.user, at: s.clock.now };
    for (const m of Object.values(s.media ?? {})) if (m.project === id && m.purpose === 'channel') m.purpose = 'other';
}

// v0.98.12: a delivered request closes the to-dos and schedule entries for doing it ("Film marrow's
// custom", "Record minty's message"). Before, they stayed open, and the story kept planning a shoot
// that was already filmed, sent and paid for. Only entries that name the fan and that kind of work.
const WORK = {
    meet: /\b(?:meet(?:ing|up|-up)?|dinner|date)\b/i,
    call: /\bcalls?\b/i,
    make: /\b(?:film|record|shoot|make|send|deliver)\b[^]*\b(?:custom|video|clip|message|photos?|pics?|audio|intro|scene)\b/i,
};
function closeWorkFor(s, user, kind) {
    const base = nameBase(user);
    if (base.length < 3) return;
    const fan = new RegExp(`\\b${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
    const work = kind === 'meet' ? WORK.meet : CALL_KINDS.includes(kind) ? WORK.call : WORK.make;
    const hit = t => fan.test(t) && work.test(t);
    for (const t of Object.values(s.threads ?? {})) if (t.status === 'open' && hit(t.title)) t.status = 'done';
    for (const e of Object.values(s.schedule ?? {})) if (['pending', 'due'].includes(e.status) && hit(e.title)) e.status = 'done';
}
export const FAN_MODEL_OPS = ['fans.read', 'fans.focus', 'fans.draft', 'fan.dm', 'fan.block', 'comment.add', 'message.add', 'comment.set', 'message.reply', 'request.offer', 'request.answer', 'request.deliver'];

// ---------- reading ----------
export function unread(o) {
    return {
        inbox: (o.inbox ?? []).filter(m => !m.read),
        comments: (o.comments ?? []).filter(c => !c.read && !c.removed),
    };
}
export function openRequests(o) {
    return (o.inbox ?? []).filter(m => m.req && ['offered', 'new', 'countered', 'accepted'].includes(m.req.status));
}
/** v0.90: the terms of a request: a price, minutes at a rate, or hours at an hourly rate. */
export function bookedTerms(r) {
    if (r.kind === 'meet') return r.overnight ? `overnight, ${usd(r.priceCents)}` : `${r.minutes / 60} h at ${usd(Math.round(r.perMinCents * 60))}/hour (${usd(r.priceCents)})${r.rich ? ', a wealthy fan' : ''}`;
    if (CALL_KINDS.includes(r.kind)) return `${r.minutes} min at ${usd(r.perMinCents)}/min (${usd(r.priceCents)})`;
    return usd(r.priceCents);
}
/** v0.90: a counter-offer as the fan sees it (a meetup's by the hour). */
export const counterText = r => (r.kind === 'meet' ? `${usd(Math.round(r.counterCents * 60))}/hour` : `${usd(r.counterCents)}${CALL_KINDS.includes(r.kind) ? '/min' : ''}`);

export function requestText(m, now = null) {
    const r = m.req;
    const what = REQUEST_KINDS[r.kind];
    const price = bookedTerms(r);
    const at = BOOKED_KINDS.includes(r.kind) ? r.callAt : r.due;
    const soon = now && ['new', 'countered', 'accepted'].includes(r.status) ? ` (${relative(now, at)})` : '';
    const when = `${r.kind === 'meet' ? 'meet' : CALL_KINDS.includes(r.kind) ? 'call' : 'due'} ${formatLong(at)}${soon}`;
    const state = { offered: `your offer, waiting for ${m.user} to answer`, new: r.askedCents ? `they offered ${usd(r.priceCents)} instead of your ${usd(r.askedCents)}; not answered yet` : 'not answered yet', countered: `they asked ${counterText(r)}, waiting for the answer`, accepted: 'accepted, still to do' }[r.status] ?? r.status;
    return `${m.user}: ${what}, ${price}, ${when}; ${state}`;
}
const preview = t => (t.length > 70 ? t.slice(0, 67).trimEnd() + '…' : t);
function itemLine(s, o, m) {
    const user = m.who ? `${m.user} (${m.who})` : m.user;
    if (m.notice) return `${user} ${m.notice}: "${m.text}"`;
    if (m.kind === 'tip') return `tip ${usd(m.tipCents)} from ${user}: "${m.text}"`;
    if (m.req) return `${REQUEST_KINDS[m.req.kind]} request from ${user} (${bookedTerms(m.req)}, ${BOOKED_KINDS.includes(m.req.kind) ? formatLong(m.req.callAt) : `by ${formatLong(m.req.due)}`}): "${m.text}"`;
    return `${user}: "${m.text}"`;
}
function commentLine(s, c, { plain = false } = {}) {
    const p = s.projects?.[c.project];
    // The player's own narration keeps the plain listing title; the story's notes say which video it is.
    return `${c.user}${c.badge ? ` (${c.badge})` : ''} on ${p ? (plain ? `"${p.release?.title ?? p.title}"` : videoName(s, p)) : '"?"'}: "${c.text}"`;
}

const ORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
/** Which number release this is on its outlet (1 for the first), or 0. */
export function releaseNumber(s, p) {
    if (!p?.release) return 0;
    const same = Object.values(s.projects ?? {}).filter(x => x.release?.outlet === p.release.outlet).sort((a, b) => String(a.release.at).localeCompare(String(b.release.at)) || a.id.localeCompare(b.id));
    return same.indexOf(p) + 1;
}
/**
 * v0.78.1: a released video named so the story cannot mix it up with another: its listing title,
 * the video it is, and which release it was ("Real first time amateurs" (the video "Our first
 * time on camera", their first release)). A comment on it was read as being about a planned video.
 */
export function videoName(s, p) {
    const listing = p.release?.title ?? p.title;
    if (!p.release) return `"${listing}"`;
    const n = releaseNumber(s, p);
    const bits = [listing !== p.title ? `the video "${p.title}"` : '', n ? `their ${ORD[n - 1] ?? `#${n}`} release` : ''].filter(Boolean);
    return `"${listing}"${bits.length ? ` (${bits.join(', ')})` : ''}`;
}

/** Narration for the message box: what opening the inbox shows. */
export function inboxLine(s) {
    const parts = [];
    for (const o of fanOutlets(s)) {
        const u = unread(o).inbox;
        if (!u.length) { parts.push(`${o.name}: no new messages`); continue; }
        parts.push(`${o.name}, ${u.length} new: ${u.slice(-8).map(m => itemLine(s, o, m)).join('; ')}${u.length > 8 ? ` (and ${u.length - 8} older)` : ''}`);
        const open = openRequests(o).filter(m => !u.includes(m));
        if (open.length) parts.push(`Still open: ${open.map(requestText).join('; ')}`);
    }
    return parts.length ? `*I open the inbox. ${parts.join('. ')}.*` : '';
}

/** The line for the message box when the player shows one item to the others, and its op. */
export function showLine(s, id) {
    const { o, x } = findAny(s, id);
    const player = Object.values(s.characters).find(c => c.player);
    const others = Object.values(s.characters).filter(c => !c.player && c.location && c.location === (player?.location ?? s.scene?.location)).map(c => c.name.split(' ')[0]);
    const to = others.length ? `show ${others.join(' and ')}` : 'read';
    const what = x.req ? `the ${REQUEST_KINDS[x.req.kind]} request from ${x.user} (${requestText(x).replace(/^[^:]*: [^,]*, /, '').replace(/; .*$/, '')}): "${x.text}"`
        : x.project ? `the comment from ${commentLine(s, x, { plain: true }).replace(/^[^ ]+ (\([^)]*\) )?on /, `${x.user} on `)}`
        : x.kind === 'tip' ? `the ${usd(x.tipCents)} tip from ${x.user}: "${x.text}"` : `the message from ${x.user}: "${x.text}"`;
    return { line: `*I ${to} ${what}*`, op: { op: 'fans.focus', item: x.id, outlet: o.id } };
}

/** v0.91: "Talk about this": the whole conversation with one fan goes on the table, alone. */
export function talkLine(s, id) {
    const { o, x } = findAny(s, id);
    const player = Object.values(s.characters).find(c => c.player);
    const others = Object.values(s.characters).filter(c => !c.player && c.location && c.location === (player?.location ?? s.scene?.location)).map(c => c.name.split(' ')[0]);
    const line = others.length ? `*I show ${others.join(' and ')} my conversation with ${x.user} on ${o.name}*` : `*I open my conversation with ${x.user} on ${o.name}*`;
    return { line, op: { op: 'fans.focus', item: x.id, outlet: o.id, solo: true } };
}

/** For the stats line: new comments and a few of them. */
export function commentSummary(s, o) {
    if (!o.fans) return '';
    const u = unread(o).comments;
    if (!u.length) return 'no new comments';
    return `${u.length} new comment${u.length === 1 ? '' : 's'}, newest: ${u.slice(-3).reverse().map(c => commentLine(s, c, { plain: true })).join('; ')}`;
}

const FOCUS_HOURS = 3;

/** v0.91: everything between the channel and one fan: comments, messages both ways, requests. */
export function fanThreadItems(o, user) {
    const u = String(user ?? '').toLowerCase();
    return [...(o.comments ?? []), ...(o.inbox ?? [])].filter(x => x.user?.toLowerCase() === u && !x.removed).sort((a, b) => a.at.localeCompare(b.at));
}
/** The conversation with one fan, oldest first, as entries: who said what, when. */
export function fanThread(s, o, user) {
    const out = [];
    const by = x => (x.replyBy ?? x.by ?? null);
    for (const x of fanThreadItems(o, user)) {
        if (x.outbound) out.push({ at: x.at, us: true, by: by(x), text: x.text, kind: 'private message', id: x.id });
        else if (x.req?.offered) out.push({ at: x.at, us: true, by: by(x), text: x.text, kind: `offer: ${bookedTerms(x.req)}`, id: x.id, req: x });
        else {
            const kind = x.project ? `comment on ${s.projects?.[x.project] ? videoName(s, s.projects[x.project]) : 'a video'}` : x.req ? `${REQUEST_KINDS[x.req.kind]} request (${bookedTerms(x.req)})` : x.kind === 'tip' ? `tip ${usd(x.tipCents)}` : 'private message';
            out.push({ at: x.at, us: false, text: x.text, kind, id: x.id, req: x.req ? x : null });
        }
        if (x.reply && !x.outbound) out.push({ at: x.replyAt ?? x.at, us: true, by: x.replyBy ?? null, text: x.reply, kind: x.project ? 'public reply' : 'reply', id: x.id });
    }
    return out.sort((a, b) => a.at.localeCompare(b.at));
}
/** The fan whose conversation is on the table now (solo focus), if any. */
export function soloFocus(s, o) {
    const f = (o.fans?.focus ?? []).find(f => f.solo && diffMinutes(f.at, s.clock.now) < FOCUS_HOURS * 60);
    return f?.user ?? null;
}
function threadLines(s, o, user) {
    const lines = fanThread(s, o, user).map(e => `  · ${formatLong(e.at).replace(/, \d{4},/, ',')}: ${e.us ? `${e.by ? e.by.split(' ')[0] : 'They'} (${e.kind})` : `${user} (${e.kind})`}: "${e.text}"`);
    for (const m of fanThreadItems(o, user).filter(m => m.req && ['offered', 'new', 'countered', 'accepted'].includes(m.req.status))) lines.push(`  · Now: ${requestText(m, s.clock.now)}`);
    return lines;
}
function othersWaiting(s, o, user) {
    const u = user.toLowerCase();
    return [...(o.comments ?? []).filter(c => !c.removed && !c.blocked && !c.reply), ...(o.inbox ?? []).filter(m => !m.blocked && !m.outbound && !m.reply && !m.req)].filter(x => x.user.toLowerCase() !== u).length;
}
function soloNote(s, o, user) {
    const n = othersWaiting(s, o, user);
    return [`On ${o.name}, open on the screen: the whole conversation with ${user}, oldest first. This is the only thing on the table:`,
        ...threadLines(s, o, user),
        `Talk about ${user} only: what they want, whether and how to answer, the actual words to send. ${n ? `${n} other comment${n === 1 ? '' : 's'} and message${n === 1 ? '' : 's'} wait for later; nobody reads, mentions or answers any of them now.` : ''} Never invent anything ${user} said that is not above.`].join('\n');
}
/** The items someone brought into the scene in the last few hours, newest first. */
export function focused(s, o) {
    return (o.fans?.focus ?? []).filter(f => diffMinutes(f.at, s.clock.now) < FOCUS_HOURS * 60)
        .map(f => [...(o.inbox ?? []), ...(o.comments ?? [])].find(x => x.id === f.id)).filter(Boolean);
}
function focusLine(s, o, x) {
    const what = x.req ? `request from ${x.user}: ${requestText(x, s.clock.now)}. Their words: "${x.text}"`
        : x.project ? `comment by ${commentLine(s, x)}` : `${x.kind === 'tip' ? 'tip message' : 'message'} from ${itemLine(s, o, x)}`;
    const about = x.about ? [...(o.inbox ?? []), ...(o.comments ?? [])].find(y => y.id === x.about) : null;
    const thread = about?.outbound ? ` (it answers their private message: "${about.text}")` : about?.reply ? ` (it answers their reply: "${about.reply}")` : '';
    const state = x.reply ? ` They already replied${x.replyBy ? ` (${x.replyBy})` : ''}: "${x.reply}".`
        : x.draft ? ` Draft reply so far${x.draft.by ? ` (${x.draft.by}'s words)` : ''}, not sent: "${x.draft.text}".` : ' Not answered yet.';
    return `  · ${what}${thread}.${state}`;
}

/** Prompt lines: notifications (previews only), and what the characters have read. */
/**
 * While the characters are on the page: the comments and messages that exist, for the note
 * that rides on the player's message (the model follows that one). Null when not on the page.
 */
export function pageNote(s, recentText = '') {
    const list = fanOutlets(s);
    const names = list.flatMap(o => [o.name, o.handle]).filter(Boolean).map(n => n.toLowerCase());
    const low = String(recentText).toLowerCase();
    const onPage = /\b(comments?|inbox|dms?|scroll\w*|the page|dashboard|notifications?)\b/.test(low) || names.some(n => low.includes(n));
    if (!list.some(o => o.fans.focus?.length) && !onPage) return null;
    for (const o of list) { const u = soloFocus(s, o); if (u) return soloNote(s, o, u); }
    const lines = [];
    for (const o of list) {
        const waiting = [...(o.comments ?? []).filter(c => !c.removed && !c.blocked && !c.reply), ...(o.inbox ?? []).filter(m => !m.blocked && !m.outbound && !m.reply && (m.kind !== 'tip' || !m.read) && (!m.req || m.req.status === 'new'))]
            .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
        lines.push(`On ${o.name} right now${waiting.length ? `, unanswered (newest first):` : ': nothing is waiting for an answer.'}`);
        for (const x of waiting) lines.push(`- ${x.project ? 'comment' : x.req ? 'request' : x.kind === 'tip' ? 'tip' : 'message'} from ${x.user}${x.who ? ` (${x.who})` : ''}: "${x.kind === 'tip' ? `${usd(x.tipCents)}: ` : ''}${x.text}"`);
    }
    lines.push('These are the only comments and messages on the page. When anyone reads, scrolls or answers, use only these, word for word. Never invent a comment, message, question or request; if they look for more, there is nothing else.');
    return lines.join('\n');
}
const PAGE_TALK = /\b(comments?|inbox|messages?|dms?|scroll\w*|the page|dashboard|repl(y|ies)|notifications?|fans?)\b/i;
export function fanLines(s, recentText = '') {
    const lines = [];
    for (const o of fanOutlets(s)) {
        const solo = soloFocus(s, o);
        if (solo) {
            lines.push(`- ${soloNote(s, o, solo)}`);
            continue;
        }
        let listed = new Set();
        if (o.fans.focus?.length || PAGE_TALK.test(recentText)) {
            // Reading the page: these are the comments and messages there are. Nothing else is on it.
            const waiting = [...(o.comments ?? []).filter(c => !c.removed && !c.blocked && !c.reply), ...(o.inbox ?? []).filter(m => !m.req && !m.blocked && !m.outbound && !m.reply && m.kind !== 'tip')]
                .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 10);
            listed = new Set(waiting);
            if (waiting.length) {
                lines.push(`- On ${o.name} now, still unanswered (these are the only comments and messages there are; read and answer from these, never make others up):`);
                for (const x of waiting) lines.push(`  · ${x.project ? `comment on ${s.projects?.[x.project] ? videoName(s, s.projects[x.project]) : '""'}` : 'message'} from ${x.user}${x.who ? ` (${x.who})` : ''}: "${x.text}"`);
            } else lines.push(`- On ${o.name} now: nothing left unanswered. Do not make up comments or messages.`);
        }
        const f = focused(s, o);
        if (f.length) {
            const where = Object.values(s.characters).find(c => c.player)?.location ?? s.scene?.location;
            const here = Object.values(s.characters).filter(c => !c.player && c.location && c.location === where).map(c => c.name.split(' ')[0]);
            lines.push(`- ${o.name}, open on the screen and being talked about now:`);
            for (const x of f) lines.push(focusLine(s, o, x));
            if (here.length) lines.push(`  (${here.join(' and ')} ${here.length === 1 ? 'has' : 'have'} a real opinion about ${f.length === 1 ? 'it' : 'these'}: what it says about the fan, whether to answer, and the actual words to write back, in their own voice. They can suggest wording, change the draft, argue for accepting, declining or a counter price, or type and send the reply when holding the phone. A reply is only sent when the story shows it sent.)`);
        }
        // A shared reply is news the characters would see on the dashboard.
        // v0.99.91: the same news once, not once per share.
        for (const t of new Set((o.promos ?? []).filter(w => w.share && diffMinutes(w.at, s.clock.now) < 24 * 60).slice(-2).map(w => w.text))) lines.push(`- ${t} on ${o.name}; new viewers are coming in from it.`);
        const u = unread(o);
        // v0.93: what anyone who opens the page right now finds, always: a character may check it on
        // their own, and with nothing listed the model made news up ("she replied!").
        lines.push(...sinceLooked(s, o, u, listed));
        const reqs = u.inbox.filter(m => m.req).length, tips = u.inbox.filter(m => m.kind === 'tip').length;
        if (u.inbox.length || u.comments.length) {
            // v0.98.11: fan activity is silent in the story. With lock-screen previews here, replies had
            // a phone buzz with a fan's message in nearly every scene, even in bed or asleep.
            lines.push(`- Waiting unopened on ${o.name}: ${[u.inbox.length && `${u.inbox.length} message${u.inbox.length === 1 ? '' : 's'}${reqs ? ` (${reqs} request${reqs === 1 ? '' : 's'})` : ''}${tips ? ` (${tips} tip${tips === 1 ? '' : 's'})` : ''}`, u.comments.length && `${u.comments.length} new comment${u.comments.length === 1 ? '' : 's'}`].filter(Boolean).join(', ')}. ${o.name} is silent: never show a phone buzzing, lighting up or showing a lock screen for it, and never have a fan's message arrive in the narration. Nobody knows what is waiting until someone in the story opens ${o.name}.`);
        }
        const open = openRequests(o).filter(m => m.read);
        for (const m of open) lines.push(`- Request: ${requestText(m, s.clock.now)}. Their words: "${m.text}"${m.reply ? ` They answered${m.replyBy ? ` (${m.replyBy})` : ''}: "${m.reply}"` : ''}`);
        const read = (o.inbox ?? []).filter(m => m.read && !m.req && !m.blocked && diffMinutes(m.at, s.clock.now) < 48 * 60).slice(-4);
        for (const m of read) lines.push(m.outbound ? `- Private message sent to ${m.user}${m.by ? ` by ${m.by}` : ''}: "${m.text}"` : `- Read message: ${itemLine(s, o, m)}${m.reply ? ` (they replied: "${m.reply}")` : ''}`);
        const blocked = Object.keys(o.fans.blocked ?? {});
        if (blocked.length) lines.push(`- Blocked on ${o.name}: ${blocked.slice(-6).join(', ')}`);
        const comments = (o.comments ?? []).filter(c => c.read && !c.removed && !c.blocked && diffMinutes(c.at, s.clock.now) < 72 * 60).slice(-4);
        if (comments.length) lines.push(`- Comments they have read: ${comments.map(c => `${commentLine(s, c)}${c.reply ? ` (replied: "${c.reply}")` : ''}${c.pinned ? ' [pinned]' : ''}`).join('; ')}`);
    }
    if (lines.length) lines.push('(They know a message or comment only once they have opened the platform and read it. Requests and calls pay only when delivered.)');
    return lines;
}

function newLine(s, o, x) {
    const what = x.project ? `comment on ${s.projects?.[x.project] ? videoName(s, s.projects[x.project]) : 'a video'}` : x.req ? `${REQUEST_KINDS[x.req.kind]} request` : x.about && (o.inbox ?? []).find(y => y.id === x.about)?.req?.offered ? 'answer to your offer' : x.kind === 'tip' ? `tip ${usd(x.tipCents)}` : 'private message';
    return `  · ${x.user}${x.named ? ' (a real name, not a handle)' : ''} (${what}): "${preview(x.text)}"`;
}

/** v0.93: exactly what is new on the page, and who has not answered yet. */
function sinceLooked(s, o, u = unread(o), listed = new Set()) {
    const all0 = [...u.comments, ...u.inbox.filter(m => !m.outbound)].filter(x => !x.blocked && !o.fans.blocked?.[x.user]).sort((a, b) => a.at.localeCompare(b.at));
    // v0.99.15: what the unanswered list above already shows is not listed a second time.
    const newItems = all0.filter(x => !listed.has(x));
    const above = all0.length - newItems.length;
    const out = [];
    if (above && !newItems.length) out.push(`- If anyone opens ${o.name} now, what is new since they last looked is ${above === 1 ? 'one' : above} of the unanswered items above; nothing else is new.`);
    else if (above) {
        out.push(`- If anyone opens ${o.name} now, what is new since they last looked is ${above} of the unanswered items above, and this (nothing else; no other replies or answers):`);
        for (const x of newItems.slice(-10)) out.push(newLine(s, o, x));
        if (newItems.length > 10) out.push(`  · and ${newItems.length - 10} older unread`);
    } else if (!newItems.length) out.push(`- If anyone opens ${o.name} now: nothing new since they last looked. No new comments, messages, replies or answers; it shows only what they have already read.`);
    else {
        out.push(`- If anyone opens ${o.name} now, exactly this is new since they last looked (nothing else; no other replies or answers):`);
        for (const x of newItems.slice(-10)) out.push(newLine(s, o, x));
        if (newItems.length > 10) out.push(`  · and ${newItems.length - 10} older unread`);
    }
    // Who they are waiting on: an offer, a private message or a reply of theirs with nothing back yet
    // (newest first; an offer says so, one entry per fan).
    const all = [...(o.inbox ?? []), ...(o.comments ?? [])];
    const answeredSince = (user, at) => all.some(y => y.user === user && !y.outbound && !y.req?.offered && y.at > at);
    const sent = [
        ...(o.inbox ?? []).filter(m => m.req?.status === 'offered').map(m => ({ user: m.user, at: m.at, what: 'your offer', rank: 0 })),
        ...(o.inbox ?? []).filter(m => m.outbound).map(m => ({ user: m.user, at: m.at, what: 'your message', rank: 1 })),
        ...all.filter(x => x.reply && x.replyAt && !x.outbound).map(x => ({ user: x.user, at: x.replyAt, what: x.project ? 'your public reply' : 'your reply', rank: x.project ? 2 : 1 })),
    ].filter(w => !o.fans.blocked?.[w.user] && diffMinutes(w.at, s.clock.now) < 2 * 24 * 60 && !answeredSince(w.user, w.at))
        .sort((a, b) => a.rank - b.rank || b.at.localeCompare(a.at));
    const waiting = [];
    for (const w of sent) if (!waiting.some(x => x.startsWith(`${w.user} (`))) waiting.push(`${w.user} (${w.what})`);
    if (waiting.length) out.push(`  Not answered yet: ${waiting.slice(0, 8).join(', ')}. Nothing from them until it shows here.`);
    return out;
}

/** For the tracker: ids of what can be answered or replied to. */
export function fanStateLine(s) {
    const bits = [];
    for (const o of fanOutlets(s)) {
        const u = unread(o);
        const open = openRequests(o).map(m => `[${m.id}] ${requestText(m, s.clock.now)}`);
        const recent = (o.inbox ?? []).filter(m => !m.req && !m.blocked && !m.outbound).slice(-8).map(m => `[${m.id}] ${m.user}: "${preview(m.text)}"${m.reply ? ' (answered)' : m.read ? '' : ' (unread)'}`);
        // Every comment still waiting for an answer (newest 20), plus the newest answered ones.
        const waiting = (o.comments ?? []).filter(c => !c.removed && !c.blocked && !c.reply).slice(-20);
        const done = (o.comments ?? []).filter(c => !c.removed && c.reply).slice(-4);
        const comments = [...done, ...waiting].sort((a, b) => a.at.localeCompare(b.at)).map(c => `[${c.id}] ${c.user}: "${preview(c.text)}"${c.reply ? ` (answered: "${preview(c.reply)}")` : c.read ? '' : ' (unread)'}`);
        const focus = focused(s, o).map(x => `[${x.id}] ${x.user}${x.reply ? ' (replied)' : x.draft ? ` (draft: "${preview(x.draft.text)}")` : ''}`);
        if (focus.length) bits.push(`${o.name} open on screen now: ${focus.join(' | ')}`);
        bits.push(`${o.name}: ${u.inbox.length} unread messages, ${u.comments.length} unread comments${open.length ? `; requests: ${open.join(' | ')}` : ''}${recent.length ? `; recent messages: ${recent.join(', ')}` : ''}${comments.length ? `; recent comments: ${comments.join(' | ')}` : ''}`);
    }
    return bits.length ? 'Fans: ' + bits.join(' || ') : '';
}
