// Shared world history: noticeable changes to a world that many campaigns are set in.
//
// Each chat is the only source of its own entries. Replaying a chat finds the ops that change
// the shared world (a city happening, a new business or venue, a business's artist, a venue's
// hours). Those are published to one history file per world, with the story time they
// happened. Every other chat set in that world applies them when its own clock reaches that
// time. A swipe, edit or delete changes the chat's ops, so its next publish drops the entry.
//
// Pure functions only: reading and writing the file is in ../worldsync.js.

import { hash } from './hash.js';
import { lookup } from './model.js';
import { residentId } from './residents.js';
import { toMs } from '../clock.js';
import { localService, remoteService } from './services.js';

const usd = c => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
const REQ_NAMES = { video: 'personal video', photos: 'photo set', audio: 'audio clip', message: 'personal message', videoCall: 'video call', audioCall: 'audio call' };

/** A fan inbox item by id, or the newest from that person. */
function fanItem(s, ref) {
    const r = String(ref ?? '').trim();
    if (!r) return null;
    const all = Object.values(s.outlets ?? {}).flatMap(o => (o.inbox ?? []).map(x => ({ o, x })));
    return all.find(h => h.x.id === r) ?? all.reverse().find(h => String(h.x.user).toLowerCase() === r.toLowerCase().replace(/^@/, '')) ?? null;
}
function replyTo(h, text, kind, cents) {
    const svc = h.o.handle && h.o.handle !== h.o.name ? `${h.o.handle} on ${h.o.name}` : h.o.name;
    return { op: { op: 'service.reply', service: svc, to: h.x.user, text, ...(kind ? { kind } : {}), ...(cents ? { cents } : {}) }, text: `${svc} answers ${h.x.user}`, entity: null, to: h.x.cross };
}

const PUBLIC_PARENTS = new Set(['city', 'district', 'town', 'neighborhood', 'neighbourhood', 'area']);

export function placeOf(s, ref) {
    if (!ref) return null;
    const id = lookup(s.places ?? {}, ref);
    return id ? s.places[id] : null;
}

/** A place out in the world (a venue in a district), not a room inside someone's home. */
function isPublicPlace(s, p) {
    if (!p) return false;
    const parent = p.parent ? s.places[p.parent] : null;
    return PUBLIC_PARENTS.has(String(p.kind).toLowerCase()) || PUBLIC_PARENTS.has(String(parent?.kind ?? '').toLowerCase());
}

/**
 * The shared part of an op, with a line describing it, judged on the state before the op.
 * Null when the op only concerns this story.
 */
export function publicPart(s, op) {
    if (!op || typeof op !== 'object') return null;
    switch (op.op) {
        case 'city.event': {
            const text = String(op.text ?? '').trim();
            if (!text) return null;
            const p = placeOf(s, op.place);
            return { op: { op: 'city.event', text, ...(p ? { place: p.name } : {}) }, text, entity: p ? `place:${p.name.toLowerCase()}` : null };
        }
        case 'business.add': {
            if (!op.name) return null;
            const p = placeOf(s, op.place);
            const out = { op: 'business.add', name: op.name, ...(op.id ? { id: op.id } : {}), ...(op.kind ? { kind: op.kind } : {}), ...(op.handle ? { handle: op.handle } : {}), ...(op.person ? { person: op.person } : {}), ...(p ? { place: p.name } : {}) };
            return { op: out, text: `${op.name} is a ${op.kind ?? 'business'}${p ? ` (${p.name})` : ''}`, entity: `business:${String(op.id ?? op.name).toLowerCase()}` };
        }
        case 'business.set': {
            const id = lookup(s.businesses ?? {}, op.business);
            const b = id && s.businesses[id];
            if (!b) return null;
            if (op.remove) return { op: { op: 'business.set', business: b.name, remove: true }, text: `${b.name} closes`, entity: `business:${b.id}` };
            if (!op.person || op.person === b.person) return null;
            return { op: { op: 'business.set', business: b.name, person: op.person }, text: `${b.name}: ${op.person}`, entity: `business:${b.id}` };
        }
        case 'place.add': {
            const parent = placeOf(s, op.parent);
            if (!op.name || !parent || !PUBLIC_PARENTS.has(String(parent.kind).toLowerCase())) return null;
            const out = { op: 'place.add', name: op.name, parent: parent.name, ...(op.kind ? { kind: op.kind } : {}), ...(op.hours ? { hours: op.hours } : {}), ...(op.detail ? { detail: String(op.detail).slice(0, 300) } : {}) };
            return { op: out, text: `New in ${parent.name}: ${op.name}${op.kind ? ` (${op.kind})` : ''}`, entity: `place:${String(op.name).toLowerCase()}` };
        }
        case 'place.set': {
            const p = placeOf(s, op.place);
            if (!isPublicPlace(s, p) || op.hours === undefined || op.hours === p.hours) return null;
            return { op: { op: 'place.set', place: p.name, hours: op.hours }, text: `${p.name} hours: ${op.hours || 'none'}`, entity: `place:${p.name.toLowerCase()}` };
        }
        case 'resident.add': {
            if (!op.name) return null;
            const out = { op: 'resident.add', name: op.name };
            for (const k of ['age', 'about', 'look', 'manner', 'job']) if (op[k] != null && op[k] !== '') out[k] = op[k];
            for (const k of ['home', 'work']) { const p = placeOf(s, op[k]); if (p && isPublicPlace(s, p)) out[k] = p.name; }
            return { op: out, text: `${op.name}${op.job ? `, ${op.job}` : ''}, lives in the city`, entity: `resident:${String(op.name).toLowerCase()}` };
        }
        case 'resident.set': {
            const id = residentId(s, op.resident);
            const r = id && s.residents[id];
            if (!r) return null;
            const out = { op: 'resident.set', resident: r.name };
            const said = [];
            if (op.job && op.job !== r.job) { out.job = op.job; said.push(`now ${op.job}`); }
            if (op.look && op.look !== r.look) { out.look = op.look; said.push(`looks: ${op.look}`); }
            for (const k of ['home', 'work']) {
                const p = placeOf(s, op[k]);
                if (p && isPublicPlace(s, p) && p.id !== r[k]) { out[k] = p.name; said.push(k === 'home' ? `lives in ${p.name}` : `works at ${p.name}`); }
            }
            if (!said.length) return null;
            return { op: out, text: `${r.name}: ${said.join(', ')}`, entity: `resident:${r.name.toLowerCase()}` };
        }
        case 'resident.note': {
            const id = residentId(s, op.resident);
            const r = id && s.residents[id];
            const text = String(op.text ?? '').trim();
            if (!r || !text) return null;
            return { op: { op: 'resident.note', resident: r.name, text }, text: `${r.name}: ${text}`, entity: `resident:${r.name.toLowerCase()}` };
        }
        case 'venue.offer': {
            const p = placeOf(s, op.place);
            if (!isPublicPlace(s, p) || !op.item) return null;
            const out = { op: 'venue.offer', place: p.name, item: op.item, cents: op.cents ?? null };
            return { op: out, text: op.cents == null ? `${p.name} no longer has ${op.item}` : `${p.name}: ${op.item} $${(op.cents / 100).toFixed(2)}`, entity: `place:${p.name.toLowerCase()}` };
        }
        case 'venue.set': {
            const p = placeOf(s, op.place);
            if (!isPublicPlace(s, p) || op.priceLevel === undefined || op.priceLevel === p.priceLevel) return null;
            return { op: { op: 'venue.set', place: p.name, priceLevel: op.priceLevel }, text: `${p.name}: price level ${op.priceLevel || 'unknown'}`, entity: `place:${p.name.toLowerCase()}` };
        }
        case 'price.set': {
            if (!op.item) return null;
            const out = { op: 'price.set', item: op.item, cents: op.cents ?? null, ...(op.per ? { per: op.per } : {}), ...(op.note ? { note: op.note } : {}) };
            return { op: out, text: `Typical price: ${op.item} ${op.cents == null ? 'unknown' : `$${(op.cents / 100).toFixed(2)}${op.per && op.per !== 'each' ? `/${op.per}` : ''}`}`, entity: `price:${String(op.item).toLowerCase()}` };
        }
        case 'job.add': {
            if (!op.title) return null;
            const p = placeOf(s, op.place);
            const out = { op: 'job.add', title: op.title, ...(op.id ? { id: op.id } : {}), ...(p ? { place: p.name } : {}) };
            for (const k of ['payCents', 'shiftHours', 'schedule', 'about', 'payday']) if (op[k] != null) out[k] = op[k];
            return { op: out, text: `Hiring: ${op.title}${p ? ` at ${p.name}` : ''}`, entity: `job:${String(op.title).toLowerCase()}` };
        }
        case 'job.set': {
            const id = lookup(s.jobs ?? {}, op.job);
            const j = id && s.jobs[id];
            if (!j || op.open === undefined || !!op.open === j.open) return null;
            return { op: { op: 'job.set', job: j.title, open: !!op.open }, text: `${j.title}${j.place ? ` at ${s.places[j.place]?.name}` : ''}: ${op.open ? 'hiring again' : 'no longer hiring'}`, entity: `job:${j.title.toLowerCase()}` };
        }
        case 'job.take': case 'job.leave': {
            // Who works where is public for residents of the world.
            const id = lookup(s.jobs ?? {}, op.job);
            const j = id && s.jobs[id];
            const c = s.characters[lookup(s.characters, op.who) ?? ''];
            const rid = c && residentId(s, c.name);
            if (!j || !rid) return null;
            const name = s.residents[rid].name;
            return op.op === 'job.take'
                ? { op: { op: 'resident.set', resident: name, job: j.title, ...(j.place ? { work: s.places[j.place].name } : {}) }, text: `${name} starts as ${j.title}${j.place ? ` at ${s.places[j.place].name}` : ''}`, entity: `resident:${name.toLowerCase()}` }
                : { op: { op: 'resident.note', resident: name, text: `Left the job as ${j.title}` }, text: `${name} leaves the job as ${j.title}`, entity: `resident:${name.toLowerCase()}` };
        }
        case 'calendar.add': {
            if (!op.title || !op.when) return null;
            const p = placeOf(s, op.place);
            const out = { op: 'calendar.add', title: op.title, when: op.when };
            for (const k of ['from', 'to', 'about', 'price']) if (op[k]) out[k] = op[k];
            if (p && isPublicPlace(s, p)) out.place = p.name;
            return { op: out, text: `On the calendar: ${op.title}${p ? ` at ${p.name}` : ''} (${op.when})`, entity: `event:${String(op.title).toLowerCase()}` };
        }
        case 'calendar.set': {
            const id = lookup(s.calendar ?? {}, op.event);
            const e = id && s.calendar[id];
            if (!e || !(op.cancel || op.off)) return null;
            return { op: { op: 'calendar.set', event: e.title, ...(op.cancel ? { cancel: op.cancel } : { off: true }) }, text: op.off ? `${e.title} is no more` : `${e.title} is off on ${op.cancel}`, entity: `event:${e.title.toLowerCase()}` };
        }
        case 'news.add': {
            const headline = String(op.headline ?? op.text ?? '').trim();
            if (!headline) return null;
            const p = placeOf(s, op.place);
            return { op: { op: 'news.add', headline, ...(op.headline && op.text ? { text: op.text } : {}), ...(p ? { place: p.name } : {}) }, text: `News: ${headline}`, entity: null };
        }
        case 'service.use': {
            // Used in this story: nothing to share. Run in another story: sent there only.
            if (localService(s, op.service)) return null;
            const svc = remoteService(s, op.service);
            if (!svc?.chat || !op.by) return null;
            const who = s.characters[lookup(s.characters, op.by) ?? '']?.name ?? String(op.by);
            const out = { op: 'service.use', service: svc.name, by: who, action: op.action };
            for (const k of ['text', 'cents', 'item', 'kind', 'minutes', 'when']) if (op[k] != null && op[k] !== '') out[k] = op[k];
            const res = s.residents?.[residentId(s, who) ?? ''];
            if (res) out.who = `${res.name}${res.job ? `, ${res.job}` : ''}${res.work && s.places[res.work] ? ` at ${s.places[res.work].name}` : ''}, a real person in the city`;
            return { op: out, text: `${who}: ${op.action} ${svc.name}`, entity: null, to: svc.chat };
        }
        case 'message.reply': case 'fan.dm': {
            const h = fanItem(s, op.message ?? op.to ?? op.user);
            const text = String(op.text ?? op.reply ?? '').trim();
            if (!h?.x.cross || !text) return null;
            return replyTo(h, text);
        }
        case 'request.answer': {
            const h = fanItem(s, op.request);
            if (!h?.x.cross || !h.x.req) return null;
            const what = REQ_NAMES[h.x.req.kind] ?? 'request';
            const said = op.answer === 'accept' ? `Accepted your ${what} request.` : op.answer === 'decline' ? `Declined your ${what} request.` : op.answer === 'counter' ? `About your ${what} request: we can do it for ${usd(op.priceCents ?? 0)}.` : null;
            if (!said) return null;
            return replyTo(h, op.text ? `${said} "${String(op.text).trim()}"` : said, `request ${op.answer}`);
        }
        case 'request.deliver': {
            const h = fanItem(s, op.request);
            if (!h?.x.cross || !h.x.req || h.x.req.status !== 'accepted') return null;
            const r = h.x.req;
            const cents = r.minutes ? (op.minutes ?? r.minutes) * r.perMinCents : r.priceCents;
            return replyTo(h, r.minutes ? `The ${REQ_NAMES[r.kind]} happened (${op.minutes ?? r.minutes} min, ${usd(cents)} charged).` : `Your ${REQ_NAMES[r.kind]} is ready (${usd(cents)} charged).`, 'delivered', cents);
        }
        default:
            return null;
    }
}

/** Stable id of a published op: the message it came from and the op itself. */
export function entryId(messageKey, op) {
    return 'w' + hash(`${messageKey}|${JSON.stringify(op)}`);
}

/**
 * Entries from other chats that a replay should fold in, oldest first. Own entries are
 * left out (the chat replays them itself), and so are withdrawn ones.
 */
export function pendingEntries(entries, chatId) {
    return (entries ?? [])
        .filter(e => e && e.chat !== chatId && e.status !== 'withdrawn' && e.op && e.at && (!e.to || e.to === chatId))
        // v0.99.92 (audit REPLAY-005): at the same moment, one chat's entries keep the order that chat wrote them in
        // (its story's order; the sort is stable). Ordering by id (a hash) could put a step before what it needs.
        .sort((a, b) => toMs(a.at) - toMs(b.at) || String(a.chat).localeCompare(String(b.chat)));
}

/**
 * Apply every pending entry the state's clock has reached. `queue` is consumed from the front.
 * `apply` is applyOp (passed in to keep this module free of an import cycle).
 */
export function catchUp(s, queue, apply) {
    s.worldSeen ??= {};
    const now = toMs(s.clock.now);
    while (queue.length && toMs(queue[0].at) <= now) {
        const e = queue.shift();
        if (s.worldSeen[e.id]) continue;
        s.worldSeen[e.id] = 1;
        const dated = e.op.op === 'city.event' || e.op.op === 'resident.note' || e.op.op === 'news.add';
        const svc = /^service\./.test(e.op.op) ? { _chat: e.chat, _campaign: e.campaign ?? null, ...(e.op.op === 'service.list' ? { stamp: e.recordedAt ?? 0 } : {}) } : {};
        const r = apply(s, { ...e.op, ...(dated ? { at: e.at, from: e.campaign ?? '' } : {}), ...svc }, { src: 'world' });
        if (!r.ok) (s.worldSkipped ??= []).push({ id: e.id, reason: r.reason });
    }
}

/** What other stories have already fixed in this world after the state's time. */
export function aheadOf(queue, max = 50) {
    return queue.slice(0, max).map(e => ({ at: e.at, text: e.text, campaign: e.campaign ?? '', entity: e.entity ?? null }));
}


/** Recent city happenings for the story prompt. */
export function cityLines(s, { days = 10, max = 6 } = {}) {
    const now = toMs(s.clock.now);
    return (s.city?.log ?? [])
        .filter(x => toMs(x.at) <= now && now - toMs(x.at) <= days * 864e5)
        .slice(-max)
        .map(x => `- ${x.at.slice(0, 16).replace('T', ' ')}: ${x.text}`);
}
