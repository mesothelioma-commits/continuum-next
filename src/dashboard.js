// Dashboard tiles as data: which tiles a layout shows, in what order, and what each one says.
// Pure: reads a state and the campaign's dashboard settings, touches no page and no SillyTavern,
// so the same tiles can be drawn by the SillyTavern overlay or by any other front end.

import { diffMinutes, formatClock, toMs } from './clock.js';
import { statusText } from './state/bonds.js';
import { playerId } from './state/model.js';

/** Every tile there is. `fixed`: always shown (it cannot be turned off). */
export const TILES = {
    scene: { label: 'Time and place', note: 'Clock, place and weather over the scene’s picture' },
    next: { label: 'Next on the clock', note: 'Countdown to the next scheduled thing' },
    objective: { label: 'Objective', note: 'Progress toward what is due' },
    portrait: { label: 'Portrait', note: 'The main character, your status together' },
    chat: { label: 'Latest message', note: 'Opens the chat', fixed: true },
    actions: { label: 'Quick actions', note: 'The campaign’s buttons' },
    studio: { label: 'Studio', note: 'The channel with fans; opens the fan desk' },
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
    front: ['scene', 'portrait', 'next', 'objective', 'chat', 'studio', 'actions'],
    open: ['scene', 'next', 'objective', 'actions', 'chat', 'portrait', 'studio'],
    desk: ['scene', 'next', 'objective', 'actions', 'chat', 'portrait', 'studio'],
};

/** The tile list for a layout: the saved one, cleaned up (unknown tiles out, fixed tiles in). */
export function tileOrder(saved, layout) {
    const base = Array.isArray(saved?.[layout]) ? saved[layout] : DEFAULT_TILES[layout] ?? DEFAULT_TILES.front;
    const list = [...new Set(base.filter(id => TILES[id]))];
    for (const [id, t] of Object.entries(TILES)) if (t.fixed && !list.includes(id)) list.push(id);
    return list;
}

/** A new saved-tiles object with one tile moved by `step` places. */
export function moveTile(saved, layout, id, step) {
    const list = tileOrder(saved, layout);
    const i = list.indexOf(id), j = i + step;
    if (i < 0 || j < 0 || j >= list.length) return saved ?? {};
    [list[i], list[j]] = [list[j], list[i]];
    return { ...(saved ?? {}), [layout]: list };
}

/** A new saved-tiles object with a tile turned on (added at the end) or off. Fixed tiles stay. */
export function toggleTile(saved, layout, id, on) {
    if (!TILES[id] || (TILES[id].fixed && !on)) return saved ?? {};
    const list = tileOrder(saved, layout).filter(x => x !== id);
    if (on) list.push(id);
    return { ...(saved ?? {}), [layout]: list };
}

/** Wide screens: which tiles go in the side columns. The chat takes the middle. */
export function columns(list, layout) {
    if (layout === 'front') return { main: list };
    const side = list.filter(id => id !== 'chat');
    // Tall tiles (the portrait, the studio) go right, in the player's order; the rest go left.
    const tall = id => id === 'portrait' || id === 'studio';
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
export function portraitModel(s, cfg = {}) {
    const pid = playerId(s);
    const chars = Object.values(s.characters ?? {});
    const want = String(cfg.focus ?? '').toLowerCase();
    const c = chars.find(x => x.name.toLowerCase() === want || x.id === cfg.focus) ?? chars.find(x => x.id !== pid);
    if (!c) return null;
    const bond = pid ? s.bonds?.[[c.id, pid].sort().join('+')] : null;
    const m = s.meters?.[c.id] ?? {};
    const bits = ['energy', 'stress'].filter(k => typeof m[k] === 'number').map(k => `${k} ${Math.round(m[k])}`);
    const file = cfg.art?.characters?.[c.name] ?? cfg.art?.characters?.[c.id];
    return {
        name: c.name, first: c.name.split(' ')[0],
        status: bond?.status ? statusText(s, bond) : '',
        here: !!(s.scene?.location && c.location === s.scene.location),
        meters: bits.join(' · '),
        art: file ? url(cfg.art, file) : null,
    };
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
    return { id: o.id, name: o.name, live: !!o.registered, art: typeof v === 'string' ? url(cfg.art, v) : null };
}
