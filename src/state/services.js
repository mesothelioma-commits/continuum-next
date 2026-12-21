// Services across stories: a site or business run by characters in one story can be found and
// used from every other story set in the same world, and the owners' answers find their way back.
//
// - Each chat lists its own public services (fan sites, businesses its characters own) in the
//   world history as `service.list`. Other chats keep them in s.services.
// - `service.use` in any story: subscribe, buy, tip, message, request, book. When the service is
//   run in this story it takes effect here (an inbox message from a named person, a sale). When
//   it is run in another story, the use is published for that story only, which applies it when
//   its clock gets there.
// - What the owners send back (a reply, an answer to a request, a delivery) is published as
//   `service.reply` for the story it came from, which shows it as a message to that person.
// - Residents of the world sometimes find a site on their own: an occasional message, tip or
//   request from a local who writes under their real name (from the chat's localFansFrom on).

import { addMinutes, diffMinutes, toMs } from '../clock.js';
import { hash } from './hash.js';
import { charId, fail, lookup, newId } from './model.js';

export const USE_ACTIONS = ['subscribe', 'unsubscribe', 'buy', 'tip', 'message', 'request', 'book'];
const REQ_KINDS = ['video', 'photos', 'audio', 'message', 'videoCall', 'audioCall'];
const CALLS = ['videoCall', 'audioCall'];

const rnd = key => parseInt(hash(String(key)), 36) / 2 ** 53;
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const usd = c => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
const slug = t => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'service';

/** Outlets that are open to the public: they have an audience or fans. */
export function publicOutlets(s) {
    return Object.values(s.outlets ?? {}).filter(o => o.fans || o.audience);
}
/** The name people know a site by: the page's handle on the platform. */
export function siteName(o) {
    return o.handle && o.handle !== o.name ? `${o.handle} on ${o.name}` : o.name;
}
function ownersOf(s, o) {
    const ids = o.owners?.length ? o.owners : Object.keys(s.characters);
    return ids.map(id => s.characters[id]?.name ?? id).filter(Boolean);
}

/** This story's own services, as listings for the world history. */
export function serviceListings(s) {
    const out = [];
    // v0.71.0: a site is open to other stories once it is registered, from that moment.
    for (const o of publicOutlets(s).filter(x => x.registered)) {
        const a = o.audience ?? {};
        const ppv = Object.values(s.projects ?? {}).filter(p => p.release?.outlet === o.id && p.release.priceCents)
            .sort((x, y) => String(x.release.at).localeCompare(String(y.release.at))).slice(-5)
            .map(p => ({ title: p.release.title || p.title || p.id, cents: p.release.priceCents }));
        const menu = {};
        for (const [k, v] of Object.entries(o.fans?.menu ?? {})) {
            if (!v) continue;
            menu[k] = v.perMin ? { perMin: v.perMin } : { min: v.min, max: v.max };
        }
        out.push({
            op: 'service.list', name: siteName(o), kind: o.kind ?? 'subscription site', outlet: o.id, ...(o.registeredAt ? { since: o.registeredAt } : {}),
            owners: ownersOf(s, o), ownersKnown: !!o.ownersKnown,
            about: str(o.about ?? '', 300),
            ...(a.subPriceCents ? { subCents: a.subPriceCents } : {}),
            ...(ppv.length ? { ppv } : {}),
            ...(Object.keys(menu).length ? { menu } : {}),
        });
    }
    for (const b of Object.values(s.businesses ?? {})) {
        const owner = b.owner && s.characters[b.owner];
        if (!owner) continue;
        out.push({
            op: 'service.list', name: b.name, kind: b.kind ?? 'business', business: b.id,
            owners: [owner.name], ownersKnown: true, about: str(b.about, 300),
            ...(b.place && s.places[b.place] ? { place: s.places[b.place].name } : {}),
        });
    }
    return out;
}

/** A service run in this story (an outlet or an owned business), by name or handle. */
export function localService(s, ref) {
    const r = String(ref ?? '').trim().toLowerCase();
    if (!r) return null;
    for (const o of publicOutlets(s)) {
        if ([o.id, o.name, o.handle, siteName(o)].some(x => x && String(x).toLowerCase() === r)) return { outlet: o };
    }
    for (const o of publicOutlets(s)) {
        if (o.handle && r.includes(o.handle.toLowerCase())) return { outlet: o };
    }
    const bid = lookup(s.businesses ?? {}, ref);
    if (bid && s.businesses[bid].owner) return { business: s.businesses[bid] };
    return null;
}
/** A service run in another story, known from the world history. */
export function remoteService(s, ref) {
    const r = String(ref ?? '').trim().toLowerCase();
    if (!r) return null;
    const list = Object.values(s.services ?? {});
    return list.find(x => x.id === r || x.name.toLowerCase() === r)
        ?? list.find(x => r.includes(x.name.toLowerCase().split(' on ')[0]))
        ?? null;
}

/** Someone's name: a character of this story, else the name as given. */
function personName(s, who) {
    const id = charId(s, who, { required: false });
    return id ? s.characters[id].name : str(who, 60);
}
/** A person's account to pay from or into: checking first. */
function accountOf(s, who) {
    const id = charId(s, who, { required: false });
    if (!id) return null;
    const own = Object.values(s.accounts ?? {}).filter(a => a.owner === id);
    return (own.find(a => /checking/i.test(a.name)) ?? own[0])?.id ?? null;
}
function pay(s, OPS, who, centsAmount, memo) {
    const acc = accountOf(s, who);
    if (acc && centsAmount) OPS['money.tx'](s, { account: acc, cents: centsAmount, memo }, { src: 'campaign' });
}
function itemId(s, op) {
    const base = `x${hash(`${op.service}|${op.by}|${op.action}|${op.text ?? ''}|${s.clock.now}`).slice(0, 6)}`;
    let id = base, k = 2;
    const taken = new Set(Object.values(s.outlets ?? {}).flatMap(o => (o.inbox ?? []).map(m => m.id)));
    while (taken.has(id)) id = `${base}${k++}`;
    return id;
}
function cleanCents(v, name) {
    if (v == null || v === '') return null;
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 0 || n > 1e7) fail(`${name} must be a number of cents`);
    return n;
}

/** What a use does to a site run in this story. */
function useOutlet(s, o, op, ctx, OPS) {
    const by = personName(s, op.by);
    const id = itemId(s, op);
    const who = op.who ? str(op.who, 160) : (ctx.src === 'world' ? 'a real person in the city, writing under their own name' : '');
    const base = { id, at: s.clock.now, user: by, read: false, named: true, ...(who ? { who } : {}), ...(op._chat ? { cross: op._chat } : {}) };
    const c = cleanCents(op.cents, 'cents');
    const push = m => { (o.inbox ??= []).push(m); return id; };
    switch (op.action) {
        case 'subscribe': {
            o.metrics.subscribers = (o.metrics.subscribers ?? 0) + 1;
            const price = o.audience?.subPriceCents ?? 0;
            if (price) OPS['sale.record'](s, { outlet: o.id, count: 1, priceCents: price, memo: `subscription from ${by}` }, { src: 'campaign' });
            return o.fans ? push({ ...base, kind: 'message', notice: 'subscribed', text: str(op.text, 600) || 'Just subscribed.' }) : null;
        }
        case 'unsubscribe':
            o.metrics.subscribers = Math.max(0, (o.metrics.subscribers ?? 0) - 1);
            return null;
        case 'buy': {
            const t = String(op.item ?? '').toLowerCase();
            const p = Object.values(s.projects ?? {}).find(p => p.release?.outlet === o.id && t && [p.release.title, p.title].some(x => x && String(x).toLowerCase().includes(t)))
                ?? Object.values(s.projects ?? {}).filter(p => p.release?.outlet === o.id && p.release.priceCents).at(-1);
            if (!p) fail(`Nothing for sale on ${o.name}`);
            OPS['sale.record'](s, { project: p.id, count: 1, memo: `bought by ${by}` }, { src: 'campaign' });
            return o.fans ? push({ ...base, kind: 'message', notice: `bought "${p.release.title ?? p.title}"`, text: str(op.text, 600) || `Bought "${p.release.title ?? p.title}".` }) : null;
        }
        case 'tip': {
            if (!c) fail('A tip needs cents');
            OPS['sale.record'](s, { outlet: o.id, count: 1, priceCents: c, memo: `tip from ${by}` }, { src: 'campaign' });
            return push({ ...base, kind: 'tip', tipCents: c, text: str(op.text, 600) || 'A tip.' });
        }
        case 'request': {
            const kind = REQ_KINDS.includes(op.kind) ? op.kind : 'video';
            if (!c) fail('A request needs the price offered (cents; per minute for a call)');
            const req = CALLS.includes(kind)
                ? { kind, minutes: Math.max(5, Math.min(120, Math.round(Number(op.minutes) || 15))), perMinCents: c, callAt: op.when ? String(op.when).slice(0, 19) : addMinutes(s.clock.now, 2 * 1440), status: 'new' }
                : { kind, priceCents: c, due: op.when ? String(op.when).slice(0, 19) : addMinutes(s.clock.now, 4 * 1440), status: 'new' };
            if (req.minutes) req.priceCents = req.minutes * req.perMinCents;
            return push({ ...base, kind: 'request', req, text: str(op.text, 600) || 'A custom request.' });
        }
        case 'message': case 'book':
            if (!op.text) fail('A message needs text');
            return push({ ...base, kind: 'message', text: str(op.text, 600) });
    }
    return null;
}

/** What a use does to a business owned by a character of this story: the owner hears of it. */
function useBusiness(s, b, op, ctx, OPS) {
    const by = personName(s, op.by);
    const c = cleanCents(op.cents, 'cents');
    (b.customers ??= []).push({ at: s.clock.now, by, action: op.action, text: str(op.text, 300), ...(c ? { cents: c } : {}), ...(op._chat ? { cross: op._chat } : {}) });
    if (b.customers.length > 60) b.customers.shift();
    if (c && ['buy', 'tip', 'book'].includes(op.action)) pay(s, OPS, b.owner, c, `${b.name}: ${by}`);
    const words = op.text ? `: "${str(op.text, 400)}"` : '';
    const text = { book: `Booking request for ${b.name}${words}`, buy: `Paid ${c ? usd(c) : ''} at ${b.name}${words}`, tip: `Tip for ${b.name}${words}`, message: `Message to ${b.name}${words}` }[op.action] ?? `${op.action} at ${b.name}${words}`;
    (s.texts ??= []).push({ id: newId(Object.fromEntries(s.texts.map(x => [x.id, 1])), `${by}-${b.name}`), from: by, to: b.owner, text: text.slice(0, 600), at: s.clock.now, read: false, ...(op._chat ? { cross: op._chat, service: b.name } : {}) });
    if (s.texts.length > 200) s.texts.splice(0, s.texts.length - 200);
}

export const SERVICE_OPS = {
    /** A service run in another story (from the world history). */
    'service.list'(s, op, ctx) {
        if (ctx.src === 'model') fail('Services are listed from the stories that run them');
        const name = str(op.name, 120);
        if (!name) fail('Missing name');
        // This story runs it itself (another chat of the same story, played again): never someone else's.
        if (localService(s, name)) return null;
        const same = op._campaign && op._campaign === s.campaign?.title;
        if (same && ((op.outlet && s.outlets?.[op.outlet]) || (op.business && s.businesses?.[op.business]))) return null;
        s.services ??= {};
        const id = slug(name);
        const old = s.services[id];
        if (old && (old.stamp ?? 0) > (op.stamp ?? 0) && old.chat !== op._chat) return id;
        s.services[id] = {
            id, name, kind: str(op.kind, 60) || 'service', owners: [].concat(op.owners ?? []).map(x => str(x, 60)).slice(0, 6),
            ownersKnown: !!op.ownersKnown, about: str(op.about, 300), place: op.place ? str(op.place, 80) : null,
            subCents: op.subCents ?? null, ppv: Array.isArray(op.ppv) ? op.ppv.slice(0, 5) : [], menu: op.menu ?? null,
            chat: op._chat ?? old?.chat ?? null, stamp: op.stamp ?? 0, since: old?.since ?? s.clock.now,
        };
        return id;
    },
    /** Someone uses a service: subscribe, unsubscribe, buy, tip, message, request, book. */
    'service.use'(s, op, ctx, { OPS }) {
        if (!USE_ACTIONS.includes(op.action)) fail(`action must be one of ${USE_ACTIONS.join(', ')}`);
        if (!op.by) fail('Say who uses it (by)');
        const local = localService(s, op.service);
        if (local?.outlet) return useOutlet(s, local.outlet, op, ctx, OPS);
        if (local?.business) return useBusiness(s, local.business, op, ctx, OPS);
        if (ctx.src === 'world') return null; // it closed in this story: nothing to land on
        const svc = remoteService(s, op.service) ?? fail(`No service called "${op.service}" is known in this world`);
        const c = cleanCents(op.cents, 'cents');
        (s.serviceUses ??= []).push({ at: s.clock.now, service: svc.id, by: personName(s, op.by), action: op.action, text: str(op.text, 300), ...(c ? { cents: c } : {}), ...(op.kind ? { kind: op.kind } : {}) });
        if (s.serviceUses.length > 100) s.serviceUses.shift();
        // Paying now: subscriptions, purchases and tips. Requests are paid when delivered.
        const price = op.action === 'subscribe' ? svc.subCents : op.action === 'buy' ? (c ?? svc.ppv?.find(p => String(op.item ?? '').toLowerCase() && p.title.toLowerCase().includes(String(op.item).toLowerCase()))?.cents ?? svc.ppv?.at(-1)?.cents) : ['tip', 'book'].includes(op.action) ? c : null;
        if (price) pay(s, OPS, op.by, -price, `${svc.name}: ${op.action}`);
        return svc.id;
    },
    /** The owners' answer, arriving in the story of the person who used the service. */
    'service.reply'(s, op, ctx, { OPS }) {
        if (ctx.src === 'model') fail('Replies come from the story that runs the service');
        const to = charId(s, op.to, { required: false }) ?? str(op.to, 80);
        const svc = remoteService(s, op.service);
        const from = svc ? svc.name : str(op.service, 120);
        const text = str(op.text, 600);
        if (!text) fail('Missing text');
        (s.texts ??= []).push({ id: newId(Object.fromEntries(s.texts.map(x => [x.id, 1])), `${from}-${text.slice(0, 20)}`), from, to, text, at: s.clock.now, read: false, service: from });
        if (s.texts.length > 200) s.texts.splice(0, s.texts.length - 200);
        if (op.cents && charId(s, op.to, { required: false })) pay(s, OPS, op.to, -Math.abs(Math.round(op.cents)), `${from}: ${op.kind ?? 'payment'}`);
    },
};
export const SERVICE_MODEL_OPS = ['service.use'];

// ---------- locals who find a site on their own ----------
const LOCAL_LINES = {
    message: ['Okay this is awkward, but I\'m pretty sure I\'ve seen you around {district}. I\'m {first}{workBit}. No weirdness, I just really like what you make.', 'Hi! {first} here, I live in {district}. Found your page by accident and then not by accident 🙈 Love it.', 'Small world. I\'m {first}{workBit}, and I\'m fairly sure we\'ve crossed paths. Your secret is safe with me, promise.'],
    tip: ['From a neighbor, sort of. {first} 💜', 'Local fan, {first}. Keep going.'],
    request: ['This is {first}{workBit}. Would you make something just for me? {price}, no rush.'],
};
/** Adults of the world who could plausibly find the site: not the owners, nobody tied to them. */
function localCandidates(s, o) {
    const owners = ownersOf(s, o);
    const firsts = owners.map(n => n.split(' ')[0].toLowerCase());
    return Object.values(s.residents ?? {}).filter(r => (r.age ?? 0) >= 21 && !owners.includes(r.name)
        && !firsts.some(f => `${r.about ?? ''} ${JSON.stringify(r.ties ?? '')}`.toLowerCase().includes(f)));
}
/**
 * Every day after localFansFrom, a small chance that a resident of the world writes in under
 * their real name. Seeded by day, so replays agree however the clock is stepped.
 */
export function simulateLocals(s, o, from, to, OPS) {
    if (!s.localFansFrom || !o.fans) return;
    const start = Math.max(toMs(from), toMs(s.localFansFrom)), end = toMs(to);
    if (end <= start) return;
    const rate = Math.min(0.15, 0.02 + 0.0005 * (o.metrics?.subscribers ?? 0));
    for (let day = Math.floor(start / 864e5); day <= Math.floor(end / 864e5); day++) {
        const key = `${o.id}|local|${day}`;
        if (rnd(key) >= rate) continue;
        const at = day * 864e5 + Math.round((10 + rnd(key + 'h') * 13) * 60) * 60e3;
        if (at <= start || at > end) continue;
        // Each local introduces themselves once; after that they are just a fan.
        const wrote = new Set((o.inbox ?? []).filter(m => m.local).map(m => m.local));
        const list = localCandidates(s, o).filter(r => !wrote.has(r.id));
        if (!list.length) return;
        const r = list[Math.floor(rnd(key + 'who') * list.length) % list.length];
        if (o.fans.blocked?.[r.name]) continue;
        const when = new Date(at).toISOString().slice(0, 19);
        const workBit = s.places[r.work] ? `, I work at ${s.places[r.work].name}` : r.job ? `, ${/^[aeiou]/i.test(r.job) ? 'an' : 'a'} ${r.job}` : '';
        const district = s.places[s.places[r.home ?? r.work]?.parent]?.name ?? s.places[r.home]?.name ?? 'the neighborhood';
        const k = rnd(key + 'k');
        const kind = k < 0.6 ? 'message' : k < 0.85 ? 'tip' : 'request';
        const lines = LOCAL_LINES[kind];
        const cents = kind === 'tip' ? 1000 + Math.round(rnd(key + 'c') * 8) * 500 : kind === 'request' ? 7500 + Math.round(rnd(key + 'c') * 10) * 1000 : 0;
        const text = lines[Math.floor(rnd(key + 't') * lines.length) % lines.length]
            .replace('{first}', r.name.split(' ')[0]).replace('{workBit}', workBit).replace('{district}', district).replace('{price}', usd(cents));
        const who = `a local, really ${r.name}${r.job ? `, ${r.job}` : ''}${s.places[r.work] ? ` at ${s.places[r.work].name}` : ''}`;
        const m = { id: `l${hash(key).slice(0, 6)}`, at: when, user: r.name, named: true, local: r.id, who, read: false };
        if (kind === 'tip') {
            Object.assign(m, { kind: 'tip', tipCents: cents, text });
            OPS['sale.record'](s, { outlet: o.id, count: 1, priceCents: cents, memo: `tip from ${r.name}` }, { src: 'campaign' });
        } else if (kind === 'request') Object.assign(m, { kind: 'request', req: { kind: 'video', priceCents: cents, due: addMinutes(when, 5 * 1440), status: 'new' }, text });
        else Object.assign(m, { kind: 'message', text });
        (o.inbox ??= []).push(m);
    }
}

// ---------- the prompt ----------
const SERVICE_WORDS = /\b(subscri\w*|site|page|onlyfans|fansly|porn|adult|creator|account|tip|custom|book|appointment)\b/i;
/** Services run in other stories, for the prompt: those the recent messages bring up. */
export function serviceLines(s, recentText = '') {
    const list = Object.values(s.services ?? {}).filter(x => !localService(s, x.name));
    if (!list.length) return [];
    const low = String(recentText).toLowerCase();
    const named = list.filter(x => x.name.toLowerCase().split(' on ').some(part => part.length > 2 && low.includes(part)) || x.owners.some(n => x.ownersKnown && low.includes(n.split(' ')[0].toLowerCase())));
    const show = named.length ? named : SERVICE_WORDS.test(low) ? list.slice(0, 4) : [];
    const lines = show.map(x => `- ${x.name} (${x.kind}${x.place ? `, ${x.place}` : ''})${x.subCents ? `: ${usd(x.subCents)}/month` : ''}${x.ppv?.length ? `; videos ${x.ppv.map(p => `"${p.title}" ${usd(p.cents)}`).join(', ')}` : ''}${x.menu ? `; takes custom requests` : ''}. Run by ${x.owners.join(' and ')}${x.ownersKnown ? '' : ' (not public: people know only the page)'}.${x.about ? ` ${x.about}` : ''}`);
    const mine = (s.serviceUses ?? []).filter(u => diffMinutes(u.at, s.clock.now) < 14 * 1440).slice(-4)
        .map(u => `- ${u.by} ${u.action === 'subscribe' ? 'subscribed to' : u.action === 'buy' ? 'bought from' : u.action === 'tip' ? `tipped${u.cents ? ` ${usd(u.cents)}` : ''}` : u.action === 'request' ? 'sent a request to' : u.action === 'book' ? 'booked' : 'messaged'} ${s.services[u.service]?.name ?? u.service}${u.text ? `: "${u.text}"` : ''}`);
    return [...lines, ...(mine.length ? ['Recently, from here:', ...mine] : [])];
}
/** For the tracker: the names it can use with service.use. */
export function serviceIndex(s) {
    const names = [...publicOutlets(s).map(siteName), ...Object.values(s.services ?? {}).map(x => x.name)];
    return [...new Set(names)].slice(0, 16);
}
/** The id of the story a fan item came from, when it came from another story. */
export function crossOf(x) {
    return x?.cross ?? null;
}
