// Dashboard tiles as data: which tiles a layout shows, in what order, and what each one says.
// Pure: reads a state and the campaign's dashboard settings, touches no page and no SillyTavern,
// so the same tiles can be drawn by the SillyTavern overlay or by any other front end.

import { diffMinutes, formatClock, formatLong, toMs } from './clock.js';
import { statusText } from './state/bonds.js';
import { playerId } from './state/model.js';
import { dealStatus, factLive } from './state/ops.js';
import { arrivedTexts, habitNow, habitWhen, openAwaits, partyName } from './state/life.js';
import { isPermission } from './render.js';
import { openRequests, unread } from './state/fans.js';
import { outletMoney, unchosenPrices } from './state/production.js';
import { copyLabel, holderKind, itemLabel, storageItems } from './state/gallery.js';

/** Every tile there is. `fixed`: always shown (it cannot be turned off). */
export const TILES = {
    scene: { label: 'Time and place', note: 'Clock, place and weather over the scene’s picture' },
    needs: { label: 'Needs you', note: 'What is due, waiting or running late; hidden when nothing is' },
    texts: { label: 'Texts', note: 'Your phone: conversations, unread texts, replies you are waiting on' },
    media: { label: 'Photos and videos', note: 'Everything recorded, who has a copy and where it is' },
    next: { label: 'Next on the clock', note: 'Countdown to the next scheduled thing' },
    objective: { label: 'Objective', note: 'Progress toward what is due' },
    portrait: { label: 'Portrait', note: 'The main character, your status together' },
    chat: { label: 'Latest message', note: 'Opens the chat', fixed: true },
    actions: { label: 'Quick actions', note: 'The campaign’s buttons' },
    studio: { label: 'Studio', note: 'The channel with fans; opens the fan desk' },
    accounts: { label: 'Accounts', note: 'Every balance and debt; opens Money' },
    today: { label: 'Today', note: 'Schedule, routines, timers' },
    meters: { label: 'Right now', note: 'How the main character is doing: energy, hunger…' },
    bond: { label: 'You two', note: 'Status, agreements, permissions' },
};

/**
 * Three layouts, by the window's width in CSS pixels. A Galaxy Z Fold 8 Wide's front screen
 * (about 476 wide) is "front"; open (about 932) is "open"; a computer is "desk".
 */
export function layoutFor(width) {
    if (width < 720) return 'front';
    if (width < 1200) return 'open';
    return 'desk';
}

export const DEFAULT_TILES = {
    front: ['scene', 'needs', 'portrait', 'next', 'objective', 'chat', 'texts', 'media', 'today', 'meters', 'bond', 'studio', 'accounts', 'actions'],
    open: ['scene', 'needs', 'next', 'objective', 'today', 'texts', 'media', 'actions', 'chat', 'portrait', 'meters', 'bond', 'studio', 'accounts'],
    desk: ['scene', 'needs', 'next', 'objective', 'today', 'texts', 'media', 'accounts', 'actions', 'chat', 'portrait', 'meters', 'bond', 'studio'],
};

/**
 * The tile list for a layout: the saved one, cleaned up (unknown tiles out, fixed tiles in). A tile
 * added in a later version, which the saved list has never seen (`seen`), goes in at its default place,
 * so arranging your tiles once does not hide every tile that comes after.
 */
export function tileOrder(saved, layout) {
    const def = DEFAULT_TILES[layout] ?? DEFAULT_TILES.front;
    const mine = Array.isArray(saved?.[layout]);
    const list = [...new Set((mine ? saved[layout] : def).filter(id => TILES[id]))];
    if (mine) {
        const seen = new Set(Array.isArray(saved.seen) ? saved.seen : LEGACY_TILES);
        def.forEach((id, i) => {
            if (seen.has(id) || list.includes(id)) return;
            const before = def.slice(0, i).reverse().find(x => list.includes(x));
            list.splice(before ? list.indexOf(before) + 1 : 0, 0, id);
        });
    }
    for (const [id, t] of Object.entries(TILES)) if (t.fixed && !list.includes(id)) list.push(id);
    return list;
}
// The tiles there were before `seen` was kept (0.51–0.55).
const LEGACY_TILES = ['scene', 'next', 'objective', 'portrait', 'chat', 'actions', 'studio', 'accounts', 'today', 'meters', 'bond'];
const withSeen = (saved, layout, list) => ({ ...(saved ?? {}), [layout]: list, seen: Object.keys(TILES) });

/** A new saved-tiles object with one tile moved by `step` places. */
export function moveTile(saved, layout, id, step) {
    const list = tileOrder(saved, layout);
    const i = list.indexOf(id), j = i + step;
    if (i < 0 || j < 0 || j >= list.length) return saved ?? {};
    [list[i], list[j]] = [list[j], list[i]];
    return withSeen(saved, layout, list);
}

/** A new saved-tiles object with a tile turned on (added at the end) or off. Fixed tiles stay. */
export function toggleTile(saved, layout, id, on) {
    if (!TILES[id] || (TILES[id].fixed && !on)) return saved ?? {};
    const list = tileOrder(saved, layout).filter(x => x !== id);
    if (on) list.push(id);
    return withSeen(saved, layout, list);
}

/** Wide screens: which tiles go in the side columns. The chat takes the middle. */
export function columns(list, layout) {
    if (layout === 'front') return { main: list };
    const side = list.filter(id => id !== 'chat');
    // Tiles about the main character and the channel go right, in the player's order; the rest go left.
    const RIGHT = ['portrait', 'studio', 'meters', 'bond'];
    const tall = id => RIGHT.includes(id);
    return { left: side.filter(id => !tall(id)), right: side.filter(tall) };
}

const isDay = t => { const h = new Date(toMs(t)).getUTCHours(); return h >= 7 && h < 19; };

/**
 * The picture for where the scene is: the place's own, else the nearest place above it that
 * has one (room → home → district → city), else the campaign's fallback. Day or night by the clock.
 */
export function sceneArt(s, art) {
    if (!art) return null;
    const day = isDay(s.clock.now);
    // A place with only a night picture (or only a day one) passes the other time to the place above it.
    const pick = e => (typeof e === 'string' ? e : e && (day ? e.day : e.night));
    let id = s.scene?.location, guard = 0;
    while (id && guard++ < 12) {
        const file = pick(art.places?.[id]);
        if (file) return url(art, file);
        id = s.places?.[id]?.parent;
    }
    const fb = art.fallback;
    const f = typeof fb === 'string' ? fb : fb && (day ? fb.day ?? fb.night : fb.night ?? fb.day);
    return f ? url(art, f) : null;
}

function url(art, file) {
    return `${art.base ?? ''}${file}`;
}

const RAIN = /\b(rain|rainy|drizzle|showers?|storm|downpour)\b/i;

export function sceneModel(s, cfg = {}) {
    const now = s.clock.now;
    const d = new Date(toMs(now));
    const place = s.places?.[s.scene?.location];
    const parent = place && s.places?.[place.parent];
    return {
        date: d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }),
        time: formatClock(now),
        place: place ? (parent && place.kind !== 'district' ? `${parent.name} · ${place.name}` : place.name) : '',
        weather: s.clock.weather ?? '',
        rain: RAIN.test(s.clock.weather ?? ''),
        art: sceneArt(s, cfg.art),
    };
}

/** The next pending event, with the minutes left. Null when nothing is scheduled ahead. */
export function nextModel(s) {
    const now = s.clock.now;
    const next = Object.values(s.schedule ?? {})
        .filter(e => e.status === 'pending' && diffMinutes(now, e.at) > 0)
        .sort((a, b) => diffMinutes(b.at, a.at))[0];
    if (!next) return null;
    const left = Math.round(diffMinutes(now, next.at));
    const big = left < 60 ? String(left) : left < 48 * 60 ? `${Math.floor(left / 60)}h ${left % 60}m` : `${Math.round(left / 1440)}`;
    const unit = left < 60 ? 'min' : left < 48 * 60 ? '' : 'days';
    return { title: next.title, at: formatClock(next.at), sameDay: String(next.at).slice(0, 10) === String(now).slice(0, 10), date: String(next.at).slice(0, 10), left, big, unit };
}

/** "13d 7h 11m" */
export function spanText(mins) {
    const m = Math.max(0, Math.round(mins));
    const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), r = m % 60;
    return d ? `${d}d ${h}h ${r}m` : h ? `${h}h ${r}m` : `${r}m`;
}

/**
 * The campaign's main money goal: a debt (by id) against the characters' own money.
 * cfg.objective = { debt, title, label }. Without one, the soonest debt that has a due date.
 */
export function objectiveModel(s, cfg = {}) {
    const o = cfg.objective ?? {};
    const debts = Object.values(s.debts ?? {});
    const debt = (o.debt && s.debts?.[o.debt]) || debts.filter(d => d.due && d.cents > 0).sort((a, b) => diffMinutes(b.due, a.due))[0];
    if (!debt) return null;
    const onHand = Object.values(s.accounts ?? {}).filter(a => a.owner && s.characters?.[a.owner]).reduce((t, a) => t + Math.max(0, a.cents), 0);
    const left = debt.due ? diffMinutes(s.clock.now, debt.due) : null;
    return {
        label: o.label ?? 'Objective',
        title: o.title ?? `Pay ${debt.name.toLowerCase()}`,
        owed: debt.cents, onHand, pct: debt.cents > 0 ? Math.min(100, Math.round((onHand / debt.cents) * 1000) / 10) : 100,
        due: debt.due, dueText: debt.due ? new Date(toMs(debt.due)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) + ` · ${formatClock(debt.due)}` : '',
        overdue: left != null && left < 0, paid: debt.cents <= 0,
        leftText: left == null ? '' : left < 0 ? `${spanText(-left)} overdue` : `${spanText(left)} left`,
    };
}

/** The campaign's main character (cfg.focus, else the first who is not the player). */
/**
 * The portrait tile. The character is the one the player picked (cfg.pick), else the campaign's focus,
 * else anyone who is not the player. A photo the player uploaded (cfg.portraits[name] = { url, y })
 * beats the campaign's art; y is where the picture is framed, 0 top to 100 bottom (v0.59).
 */
export function portraitModel(s, cfg = {}) {
    const pid = playerId(s);
    const chars = Object.values(s.characters ?? {});
    const find = v => { const w = String(v ?? '').toLowerCase(); return w ? chars.find(x => x.name.toLowerCase() === w || x.id === v) : null; };
    const c = find(cfg.pick) ?? find(cfg.focus) ?? chars.find(x => x.id !== pid);
    if (!c) return null;
    const bond = pid ? s.bonds?.[[c.id, pid].sort().join('+')] : null;
    const m = s.meters?.[c.id] ?? {};
    const bits = ['energy', 'stress'].filter(k => typeof m[k] === 'number').map(k => `${k} ${Math.round(m[k])}`);
    const pic = portraitArt(cfg, c);
    const choices = portraitPeople(s, cfg).filter(x => x.url && x.name !== c.name);
    return {
        name: c.name, first: c.name.split(' ')[0],
        status: c.id === pid ? '' : bond?.status ? statusText(s, bond) : '',
        here: !!(s.scene?.location && c.location === s.scene.location),
        meters: bits.join(' · '),
        art: pic.url, y: pic.y, custom: pic.custom,
        next: choices[0]?.name ?? null,
    };
}

/** A character's picture: the player's own upload, else the campaign's art. */
export function portraitArt(cfg = {}, c) {
    const own = cfg.portraits?.[c.name] ?? cfg.portraits?.[c.id];
    if (own?.url) return { url: own.url, y: clampY(own.y), custom: true };
    const file = cfg.art?.characters?.[c.name] ?? cfg.art?.characters?.[c.id];
    return { url: file ? url(cfg.art, file) : null, y: clampY(own?.y ?? 16), custom: false };
}
const clampY = v => Math.max(0, Math.min(100, Math.round(Number.isFinite(+v) ? +v : 16)));

/**
 * Who can have a portrait: the player, the focus character, and anyone with art or an uploaded photo,
 * main characters first. The tile switches between those who have a picture.
 */
export function portraitPeople(s, cfg = {}) {
    const pid = playerId(s);
    const focus = String(cfg.focus ?? '').toLowerCase();
    const rank = c => (c.name.toLowerCase() === focus ? 0 : c.id === pid ? 2 : 1);
    return Object.values(s.characters ?? {})
        .filter(c => c.id === pid || c.name.toLowerCase() === focus || portraitArt(cfg, c).url)
        .sort((a, b) => rank(a) - rank(b))
        .map(c => ({ name: c.name, id: c.id, player: c.id === pid, ...portraitArt(cfg, c) }));
}

const plain = t => t.replace(/\*([^*]+)\*/g, '$1').replace(/\s+/g, ' ').trim();

/** The last few story messages, oldest first, for the middle column on wide screens. */
export function recentModel(messages, count = 8, max = 1500) {
    return (messages ?? []).filter(m => m && !m.is_system && typeof m.mes === 'string' && m.mes.trim()).slice(-count)
        .map(m => { const text = plain(m.mes); return { name: m.name ?? '', user: !!m.is_user, text: text.length > max ? `${text.slice(0, max - 1).replace(/\s+\S*$/, '')}…` : text }; });
}

/** The last story message, as a short preview (action asterisks removed). */
export function latestModel(messages, max = 240) {
    const last = [...(messages ?? [])].reverse().find(m => m && !m.is_system && typeof m.mes === 'string' && m.mes.trim());
    if (!last) return null;
    const text = plain(last.mes);
    return { name: last.name ?? '', user: !!last.is_user, text: text.length > max ? `${text.slice(0, max - 1).replace(/\s+\S*$/, '')}…` : text };
}

/** The channel that has fans, if any (the first one). */
export function studioModel(s, cfg = {}) {
    const o = Object.values(s.outlets ?? {}).find(x => x.fans);
    if (!o) return null;
    const v = cfg.art?.studio;
    const m = o.metrics ?? {};
    const cash = Array.isArray(o.receipts) ? outletMoney(o, s.clock.now) : { gross: 0, holding: 0, cleared: 0, paid: 0 };
    const u = unread(o);
    const mine = Object.values(s.projects ?? {}).filter(p => p.release?.outlet === o.id || !p.release);
    const released = Object.values(s.projects ?? {}).filter(p => p.release?.outlet === o.id);
    return {
        id: o.id, name: o.name, handle: o.handle ?? '', live: !!o.registered, art: typeof v === 'string' ? url(cfg.art, v) : null,
        followers: m.followers ?? 0, subscribers: m.subscribers ?? 0, views: m.views ?? 0,
        gross: cash.gross ?? 0, holding: cash.holding ?? 0, cleared: cash.cleared ?? 0, paid: cash.paid ?? 0,
        waiting: { requests: openRequests(o).filter(x => x.req?.status === 'new').length, inbox: u.inbox.filter(x => !x.req).length, comments: u.comments.length },
        recording: mine.find(p => p.recording)?.title ?? null,
        releases: released.length,
        prices: { video: o.priceCents ?? 0, sub: o.audience ? o.audience.subPriceCents ?? 0 : null, open: unchosenPrices(o), suggested: [...(o.suggested ?? [])] },
    };
}

// ---------- money ----------

const owned = (s, a) => !!(a.owner && s.characters?.[a.owner]);

/** Accounts by person (people first), debts soonest first, bills, and the latest entries. */
export function moneyModel(s) {
    const now = s.clock.now;
    const accounts = Object.values(s.accounts ?? {});
    const people = [...new Set(accounts.filter(a => owned(s, a)).map(a => a.owner))].map(id => {
        const list = accounts.filter(a => a.owner === id);
        return { id, name: s.characters[id].name, total: list.reduce((t, a) => t + a.cents, 0), accounts: list.map(a => ({ id: a.id, name: a.name, cents: a.cents })) };
    });
    const shared = accounts.filter(a => !owned(s, a)).map(a => ({ id: a.id, name: a.name, cents: a.cents }));
    const debts = Object.values(s.debts ?? {}).filter(d => d.cents > 0)
        .map(d => ({ id: d.id, name: d.name, cents: d.cents, owner: s.characters?.[d.owner]?.name ?? '', due: d.due, left: d.due ? diffMinutes(now, d.due) : null }))
        .sort((a, b) => (a.left ?? Infinity) - (b.left ?? Infinity));
    const bills = Object.values(s.bills ?? {}).map(b => ({ id: b.id, name: b.name, cents: b.cents, next: b.next, auto: !!b.autopay, account: s.accounts?.[b.account]?.name ?? '' }));
    const ledger = (s.ledger ?? []).slice(-12).reverse().map(t => ({ at: t.at, account: s.accounts?.[t.account]?.name ?? t.account, cents: t.cents, memo: t.memo }));
    return { people, shared, onHand: people.reduce((t, p) => t + Math.max(0, p.total), 0), debts, bills, ledger };
}

const toCents = v => { const n = Math.round(Number(String(v ?? '').replace(/[$,\s]/g, '')) * 100); return Number.isFinite(n) ? n : NaN; };
export { toCents };

/** Ops for paying (part of) a debt from an account, or { error } in plain words. */
export function payOps(s, { debt, account, cents }) {
    const d = s.debts?.[debt], a = s.accounts?.[account];
    if (!d) return { error: 'Pick a debt.' };
    if (!a) return { error: 'Pick the account it comes from.' };
    if (!(cents > 0)) return { error: 'Enter an amount.' };
    if (cents > d.cents) return { error: `Only ${dollars(d.cents)} is owed.` };
    if (cents > a.cents) return { error: `${a.name} has ${dollars(Math.max(0, a.cents))}.` };
    return { ops: [
        { op: 'money.tx', account: a.id, cents: -cents, memo: `Paid ${d.name.toLowerCase()}` },
        { op: 'debt.set', debt: d.id, cents: d.cents - cents },
    ] };
}

/** Ops for moving money between two accounts, or { error }. */
export function moveOps(s, { from, to, cents }) {
    const a = s.accounts?.[from], b = s.accounts?.[to];
    if (!a || !b) return { error: 'Pick both accounts.' };
    if (a.id === b.id) return { error: 'Pick two different accounts.' };
    if (!(cents > 0)) return { error: 'Enter an amount.' };
    if (cents > a.cents) return { error: `${a.name} has ${dollars(Math.max(0, a.cents))}.` };
    return { ops: [
        { op: 'money.tx', account: a.id, cents: -cents, memo: `Moved to ${b.name}` },
        { op: 'money.tx', account: b.id, cents, memo: `Moved from ${a.name}` },
    ] };
}

export const dollars = c => `${c < 0 ? '-' : ''}$${(Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: Math.abs(c) % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

// ---------- today, the main character, the two of you ----------

const sameDay = (a, b) => String(a).slice(0, 10) === String(b).slice(0, 10);

/** Today's schedule (done ones too), routines and where they stand, and kitchen-style timers. */
export function todayModel(s) {
    const now = s.clock.now;
    const events = Object.values(s.schedule ?? {}).filter(e => sameDay(e.at, now) && e.status !== 'cancelled')
        .sort((a, b) => diffMinutes(b.at, a.at))
        .map(e => ({ title: e.title, at: formatClock(e.at), done: e.status === 'done', missed: e.status === 'missed', past: diffMinutes(now, e.at) < 0 }));
    const routines = Object.values(s.habits ?? {}).filter(h => (h.days?.length || h.hours) && s.characters?.[h.who]).map(h => {
        const x = habitNow(s, h);
        const onDay = !h.days?.length || h.days.includes(((new Date(toMs(now)).getUTCDay() + 6) % 7) + 1);
        return { who: s.characters[h.who].name.split(' ')[0], what: h.what, when: habitWhen(h), state: x.doneToday ? 'done' : x.now ? (x.late ? 'last call' : 'now') : x.missed ? 'missed' : x.behind ? 'behind' : onDay ? 'later' : 'off', startBy: x.now ? x.startBy : null, place: s.places?.[h.place]?.name ?? '' };
    }).filter(r => r.state !== 'off');
    const timers = (s.timers ?? []).map(t => ({ what: t.what, left: Math.round(diffMinutes(now, t.until)) })).filter(t => t.left > -180);
    return { events, routines, timers };
}

/**
 * "Needs you": what is due, waiting or running late, most urgent first. Each item says where to go
 * to deal with it: 'money', 'fans', 'chat' or 'panel' (the tracker). `level` is 'urgent' or 'soon'.
 */
export function needsModel(s, max = 6) {
    const now = s.clock.now;
    const pid = playerId(s);
    const out = [];
    const add = (level, text, detail, go, order) => out.push({ level, text, detail, go, order });
    const inDays = m => m < 0 ? `${spanText(-m)} overdue` : `due in ${spanText(m)}`;
    // The time alone today; with the weekday and date on any other day.
    const when = t => sameDay(t, now) ? formatClock(t) : formatLong(t).replace(/, \d{4},/, ',');
    for (const d of Object.values(s.debts ?? {})) {
        if (!(d.cents > 0) || !d.due) continue;
        const left = diffMinutes(now, d.due);
        if (left > 7 * 1440) continue;
        add(left <= 2 * 1440 ? 'urgent' : 'soon', `${d.name}: ${dollars(d.cents)} owed`, `${inDays(left)} · ${when(d.due)}`, 'money', left);
    }
    for (const b of Object.values(s.bills ?? {})) {
        if (b.autopay || !b.next) continue;
        const left = diffMinutes(now, b.next);
        if (left > 3 * 1440) continue;
        add(left <= 1440 ? 'urgent' : 'soon', `${b.name}: ${dollars(b.cents)}`, `${inDays(left)} · ${when(b.next)} · not on autopay`, 'money', left);
    }
    for (const e of Object.values(s.schedule ?? {})) {
        if (e.status !== 'pending' && e.status !== 'due') continue; // 'due': its time came and it is not marked done yet
        const left = diffMinutes(now, e.at);
        if (left < -15) add('urgent', `Overdue: ${e.title}`, `was ${when(e.at)} · mark it done or missed`, 'panel', left);
        else if (left <= 60) add('soon', `${left <= 0 ? 'Now' : `In ${Math.max(1, Math.round(left))} min`}: ${e.title}`, formatClock(e.at), 'chat', left);
    }
    for (const t of s.timers ?? []) {
        const left = diffMinutes(now, t.until);
        if (left <= 0 && left > -180) add('soon', `Timer done: ${t.what}`, `${Math.round(-left)} min ago`, 'chat', 0);
    }
    const unreadTexts = pid ? arrivedTexts(s).filter(x => x.to === pid && !x.read) : [];
    if (unreadTexts.length) {
        const from = [...new Set(unreadTexts.map(x => s.characters?.[x.from]?.name.split(' ')[0] ?? x.from))];
        add('soon', `${unreadTexts.length} unread text${unreadTexts.length === 1 ? '' : 's'}`, `from ${from.join(', ')}`, 'texts', 30);
    }
    let requests = 0, inbox = 0, comments = 0;
    for (const o of Object.values(s.outlets ?? {})) {
        if (!o.fans && !o.inbox && !o.comments) continue;
        requests += openRequests(o).filter(m => m.req?.status === 'new').length;
        const u = unread(o);
        inbox += u.inbox.filter(m => !m.req).length;
        comments += u.comments.length;
    }
    if (requests) add('soon', `${requests} fan request${requests === 1 ? '' : 's'} to answer`, 'accept, counter or decline', 'fans', 40);
    if (inbox || comments) add('soon', [inbox && `${inbox} fan message${inbox === 1 ? '' : 's'}`, comments && `${comments} comment${comments === 1 ? '' : 's'}`].filter(Boolean).join(' · '), 'unread', 'fans', 50);
    for (const h of Object.values(s.habits ?? {})) {
        if (!s.characters?.[h.who] || h.who === pid || h.private) continue;
        const x = habitNow(s, h);
        if (x.now && x.late) add('soon', `${s.characters[h.who].name.split(' ')[0]}'s ${h.what}: last call`, `start by ${x.startBy}`, 'chat', 20);
    }
    // A video waiting to go up on a platform whose prices are still only its suggestion (v0.58.1).
    for (const o of Object.values(s.outlets ?? {})) {
        const open = unchosenPrices(o);
        if (!open.length || !Object.values(s.projects ?? {}).some(p => !p.release && ['recorded', 'editing', 'ready'].includes(p.stage))) continue;
        add('soon', `Choose ${o.name} prices`, `${open.join(' and ')} not decided · nothing can be posted until then`, 'fans', 45);
    }
    for (const d of Object.values(s.deals ?? {})) {
        if (dealStatus(d) === 'recheck') add('soon', `Ask again: ${d.title}`, 'an agreement to check in on', 'chat', 60);
    }
    out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'urgent' ? -1 : 1) || a.order - b.order);
    return { items: out.slice(0, max).map(({ order, ...x }) => x), more: Math.max(0, out.length - max) };
}

/**
 * The player's phone: one thread per person they text with (newest first, unread counted), the
 * replies anyone is waiting on, and who they can text (characters, and residents tied to them).
 */
export function textsModel(s) {
    const pid = playerId(s);
    if (!pid) return null;
    const name = v => partyName(s, v);
    const key = v => String(name(v)).toLowerCase();
    const threads = new Map();
    for (const x of arrivedTexts(s)) {
        if (x.from !== pid && x.to !== pid) continue;
        const other = x.from === pid ? x.to : x.from;
        const k = key(other);
        const t = threads.get(k) ?? { id: other, name: name(other), messages: [], unread: 0 };
        t.messages.push({ text: x.text, at: x.at, when: formatClock(x.at), day: String(x.at).slice(0, 10), mine: x.from === pid, read: x.read });
        if (x.to === pid && !x.read) t.unread++;
        threads.set(k, t);
    }
    const list = [...threads.values()].map(t => ({ ...t, last: t.messages.at(-1) })).sort((a, b) => toMs(b.last.at) - toMs(a.last.at));
    const waits = openAwaits(s).map(w => ({ id: w.id, who: name(w.who), from: name(w.from), about: w.about, mine: w.who === pid, since: formatClock(w.since), due: w.due }));
    const pname = s.characters[pid].name;
    const contacts = [...new Set([
        ...Object.values(s.characters).filter(c => c.id !== pid).map(c => c.name),
        ...Object.values(s.residents ?? {}).filter(r => (r.ties ?? []).some(t => t.to === pname)).map(r => r.name),
        ...list.map(t => t.name),
    ])];
    return { me: pname.split(' ')[0], threads: list, unread: list.reduce((n, t) => n + t.unread, 0), waits, contacts,
        people: Object.values(s.characters).map(c => c.name) };
}

/**
 * Ops for the player sending a text: the text itself and, when the person is not in the scene, a
 * wait for their reply (unless one is open), so the answer comes back at a believable time.
 */
export function sendTextOps(s, { to, text }) {
    const pid = playerId(s);
    const body = String(text ?? '').trim();
    const who = String(to ?? '').trim();
    if (!pid) return { error: 'This chat has no player character.' };
    if (!who) return { error: 'Who is it to?' };
    if (!body) return { error: 'Write the text first.' };
    if (body.length > 600) return { error: 'Keep a text under 600 characters.' };
    const c = Object.values(s.characters).find(x => x.name.toLowerCase() === who.toLowerCase() || x.name.split(' ')[0].toLowerCase() === who.toLowerCase());
    if (c?.id === pid) return { error: 'That is you.' };
    const here = c && c.location && c.location === s.characters[pid].location;
    const ops = [{ op: 'text.add', from: pid, to: c?.id ?? who, text: body }];
    const waiting = openAwaits(s).some(w => w.who === pid && String(partyName(s, w.from)).toLowerCase() === (c?.name ?? who).toLowerCase());
    if (!here && !waiting) ops.push({ op: 'await.add', who: pid, from: c?.id ?? who, about: `the text "${body.length > 80 ? `${body.slice(0, 77)}...` : body}"` });
    return { ops, line: `*I text ${(c?.name ?? who).split(' ')[0]}: "${body}"*` };
}

/** The main character's visible meters, as bars with what the reading means. */
export function metersModel(s, cfg = {}) {
    const p = portraitModel(s, cfg);
    if (!p) return null;
    const id = Object.values(s.characters).find(c => c.name === p.name)?.id;
    const vals = s.meters?.[id] ?? {};
    const list = Object.values(s.meterDefs ?? {}).filter(d => !d.hidden && typeof vals[d.id] === 'number').map(d => {
        const v = vals[d.id];
        const band = [...(d.bands ?? [])].reverse().find(b => v >= b.atLeast);
        const span = (d.max ?? 100) - (d.min ?? 0) || 1;
        return { id: d.id, name: d.name, value: Math.round(v), pct: Math.max(0, Math.min(100, Math.round(((v - (d.min ?? 0)) / span) * 100))), text: band?.text ?? '' };
    });
    return { name: p.first, list };
}

/** The pair's statuses, agreements (open and agreed) and standing permissions. */
export function bondModel(s, cfg = {}) {
    const pid = playerId(s);
    const p = portraitModel(s, cfg);
    const c = p && Object.values(s.characters).find(x => x.name === p.name);
    if (!c || !pid) return null;
    const pair = new Set([c.id, pid]);
    const bond = s.bonds?.[[c.id, pid].sort().join('+')];
    const deals = Object.values(s.deals ?? {}).filter(d => d.parties?.some(x => pair.has(x)))
        .map(d => ({ title: d.title, status: dealStatus(d) })).filter(d => ['agreed', 'pending', 'recheck'].includes(d.status)).reverse();
    const permissions = Object.values(s.facts ?? {}).filter(f => factLive(s, f) && isPermission(f)).map(f => f.text);
    return {
        names: `${c.name.split(' ')[0]} & ${s.characters[pid].name.split(' ')[0]}`,
        status: bond?.status ? statusText(s, bond) : '',
        firsts: (bond?.firsts ?? []).filter(f => !f.before).map(f => f.what).slice(-3),
        deals, permissions,
    };
}

// ---------- photos and videos (v0.58) ----------
const KIND_WORD = { photo: 'photo', video: 'video', audio: 'voice clip' };
const firstOf = (s, v) => String(partyName(s, v) ?? v ?? '').split(' ')[0];

/** Every photo, video and clip, newest first, with its copies and who holds them. */
export function mediaModel(s) {
    const pid = playerId(s);
    if (!pid) return null;
    const who = v => ({ name: partyName(s, v), kind: holderKind(s, v), me: v === pid });
    const list = Object.values(s.media ?? {}).sort((a, b) => toMs(b.at) - toMs(a.at)).map(m => ({
        id: m.id, kind: m.kind, title: m.title, purpose: m.purpose, minutes: m.minutes, detail: m.detail,
        when: String(m.at).slice(0, 10) === String(s.clock.now).slice(0, 10) ? formatClock(m.at) : formatLong(m.at),
        by: m.by.map(v => partyName(s, v)), shows: m.shows.map(v => partyName(s, v)),
        project: m.project ? s.projects?.[m.project]?.title ?? null : null,
        posted: !!(m.project && s.projects?.[m.project]?.release),
        copies: m.copies.map(c => ({ id: c.id, label: copyLabel(s, c), online: !!c.online, public: !!c.public, holder: c.holder ? who(c.holder) : null, via: c.via })),
        holders: [...new Map(m.copies.filter(c => c.holder && !c.online).map(c => [c.holder, who(c.holder)])).values()],
        mine: m.copies.some(c => c.holder === pid || (c.item && s.items?.[c.item] && !s.items[c.item].owner)),
        log: [...(m.log ?? [])].reverse().slice(0, 6).map(l => ({ when: formatClock(l.at), text: l.text })),
    }));
    // Devices that can hold files, the player's own first.
    const devices = storageItems(s).sort((a, b) => (b.owner === pid) - (a.owner === pid))
        .map(i => ({ id: i.id, label: itemLabel(s, i), mine: i.owner === pid }));
    const people = Object.values(s.characters).filter(c => c.id !== pid).map(c => c.name);
    return { me: firstOf(s, pid), list, devices, people, count: list.length };
}

const quote = t => `"${t}"`;

/** The player takes a photo or video (on their phone unless they say which device). */
export function recordMediaOps(s, { kind = 'photo', title, shows = [], on, purpose = 'private' }) {
    const pid = playerId(s);
    if (!pid) return { error: 'This chat has no player character.' };
    const t = String(title ?? '').trim();
    if (!t) return { error: 'Say what it is.' };
    const dev = on || storageItems(s).find(i => i.owner === pid && /phone/i.test(`${i.name} ${i.gear?.profile ?? ''}`))?.id || `${s.characters[pid].name}'s phone`;
    const op = { op: 'media.add', kind, title: t, by: pid, shows: [].concat(shows).filter(Boolean), on: dev, purpose };
    const device = s.items?.[dev] ? s.items[dev].name.toLowerCase() : 'phone';
    return { ops: [op], line: `*I ${kind === 'photo' ? 'take a photo' : kind === 'audio' ? 'record a voice clip' : 'record a video'} on my ${device}: ${t}.*` };
}

/** The player sends a photo or video to someone. */
export function sendMediaOps(s, { media, to, via = 'text', caption = '' }) {
    const pid = playerId(s);
    const m = s.media?.[media];
    if (!pid || !m) return { error: 'Pick a photo or video.' };
    const who = String(to ?? '').trim();
    if (!who) return { error: 'Who is it to?' };
    const c = Object.values(s.characters).find(x => x.name.toLowerCase() === who.toLowerCase() || x.name.split(' ')[0].toLowerCase() === who.toLowerCase());
    if (c?.id === pid) return { error: 'That is you.' };
    const cap = String(caption ?? '').trim();
    const how = { text: 'by text', email: 'by email', airdrop: 'over AirDrop', message: 'in a message' }[via] ?? `by ${via}`;
    return { ops: [{ op: 'media.send', media, from: pid, to: c?.id ?? who, via, caption: cap || undefined }],
        line: `*I send ${(c?.name ?? who).split(' ')[0]} the ${KIND_WORD[m.kind]} ${quote(m.title)} ${how}${cap ? `: "${cap}"` : ''}.*` };
}

/** Copy or move to a device (an item id) or anywhere named in words. */
export function copyMediaOps(s, { media, to, from, move = false }) {
    const m = s.media?.[media];
    if (!m) return { error: 'Pick a photo or video.' };
    const dest = String(to ?? '').trim();
    if (!dest) return { error: 'Where to?' };
    if (move && !from) return { error: 'Move it from which copy?' };
    const named = Object.values(s.items ?? {}).filter(i => i.name.toLowerCase() === dest.toLowerCase());
    const it = s.items?.[dest] ?? (named.length === 1 ? named[0] : null);
    const label = it ? (it.owner ? itemLabel(s, it) : it.name.toLowerCase()) : dest;
    return { ops: [{ op: 'media.copy', media, to: dest, from: from || undefined, move: move || undefined }],
        line: `*I ${move ? 'move' : 'copy'} the ${KIND_WORD[m.kind]} ${quote(m.title)} to ${/^(the|a|an|my|our)\b/i.test(label) || /'s /.test(label) ? '' : 'the '}${label}.*` };
}

export function uploadMediaOps(s, { media, to, isPublic = false }) {
    const m = s.media?.[media];
    if (!m) return { error: 'Pick a photo or video.' };
    const dest = String(to ?? '').trim();
    if (!dest) return { error: 'Upload it where?' };
    return { ops: [{ op: 'media.upload', media, to: dest, public: !!isPublic }],
        line: `*I upload the ${KIND_WORD[m.kind]} ${quote(m.title)} to ${dest}${isPublic ? ', public' : ', private'}.*` };
}

export function deleteMediaOps(s, { media, copy, all = false }) {
    const m = s.media?.[media];
    if (!m) return { error: 'Pick a photo or video.' };
    if (all) return { ops: [{ op: 'media.delete', media, all: true }], line: `*I delete every copy of the ${KIND_WORD[m.kind]} ${quote(m.title)}.*` };
    const c = m.copies.find(x => x.id === copy);
    if (!c) return { error: 'That copy is gone already.' };
    return { ops: [{ op: 'media.delete', media, from: c.item ?? c.where }],
        line: c.online ? `*I take the ${KIND_WORD[m.kind]} ${quote(m.title)} down from ${c.where}.*` : `*I delete the ${KIND_WORD[m.kind]} ${quote(m.title)} from ${copyLabel(s, c)}.*` };
}

// ---------- platform prices (v0.58.1) ----------
/** The player settles a platform's prices from the dashboard: per video and/or per month. */
export function priceOps(s, { outlet, video, sub }) {
    const o = s.outlets?.[outlet];
    if (!o) return { error: 'No such platform.' };
    const op = { op: 'outlet.set', outlet: o.id };
    const said = [];
    if (String(video ?? '').trim() !== '') {
        const c = toCents(video);
        if (!(c > 0) || c > 100000) return { error: 'A video price is a dollar amount, like 12.99.' };
        op.priceCents = c; said.push(`${dollars(c)} a video`);
    }
    if (o.audience && String(sub ?? '').trim() !== '') {
        const c = toCents(sub);
        if (!(c >= 0) || c > 100000) return { error: 'A subscription price is a dollar amount, like 9.99 (0 for free).' };
        op.subPriceCents = c; said.push(c ? `${dollars(c)} a month for subscribers` : 'free to subscribe');
    }
    if (!said.length) return { error: 'Fill in a price first.' };
    return { ops: [op], line: `*We settle our ${o.name} prices: ${said.join(', ')}.*` };
}

/** Mark a platform's prices as not decided yet (a chat started before prices were tracked as choices). */
export function undecidedPriceOps(s, outlet) {
    const o = s.outlets?.[outlet];
    if (!o) return { error: 'No such platform.' };
    return { ops: [{ op: 'outlet.set', outlet: o.id, suggested: o.audience ? ['price', 'sub'] : ['price'] }], line: null };
}
