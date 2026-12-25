// The phone's GPS (v0.99.64): a map of the story's city from the world's district layout (travel.map
// coords), a pin for every place people can visit, and "go there", which hands the trip to the
// player's next message. Pure: reads the state, returns plain data and ops.

import { tripEstimate } from './state/gear.js';
import { hash } from './state/hash.js';

// Places that are not somewhere to go: the city itself, its districts, rooms of a home.
const NOT_A_PIN = /^(city|district|room|region|area|country|world)$/i;
const HOME_KIND = /^(apartment|house|home|estate|penthouse|condo)$/i;

/** The nearest place up the tree (itself included) that the layout has coordinates for. */
function anchor(s, id) {
    const coords = s.travelMap?.coords ?? {};
    for (let p = id, n = 0; p && n < 12; p = s.places?.[p]?.parent, n++) if (coords[p]) return { id: p, xy: coords[p] };
    return null;
}

/** Whether `hours` ("08–23", "9:30-17", "11 AM–2 AM") holds the clock now; null when it can't be read. */
export function openNow(hours, now) {
    const m = String(hours ?? '').match(/(\d{1,2})(?::(\d\d))?\s*(am|pm)?\s*[–—-]\s*(\d{1,2})(?::(\d\d))?\s*(am|pm)?/i);
    if (!m || !now) return null;
    const t = (h, mi, ap) => { let x = Number(h) % 24; if (ap) { x %= 12; if (/pm/i.test(ap)) x += 12; } return x * 60 + Number(mi ?? 0); };
    const open = t(m[1], m[2], m[3]), close = t(m[4], m[5], m[6]);
    const at = Number(String(now).slice(11, 13)) * 60 + Number(String(now).slice(14, 16));
    if (open === close) return true;
    return close > open ? at >= open && at < close : at >= open || at < close;
}

const dollars = c => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** What things cost at a place: its own price list, else its price level. */
export function priceRange(p) {
    const list = Object.values(p.offers ?? {}).filter(o => Number.isFinite(o.cents));
    const paid = list.filter(o => o.cents > 0).map(o => o.cents);
    if (paid.length) {
        const lo = Math.min(...paid), hi = Math.max(...paid);
        return { text: lo === hi ? dollars(lo) : `${dollars(lo)} – ${dollars(hi)}`, level: p.priceLevel ?? '', items: list.length };
    }
    if (p.priceLevel) return { text: p.priceLevel, level: p.priceLevel, items: list.length };
    return list.length ? { text: 'Free', level: '', items: list.length } : null;
}

/** The city map: districts and pins, laid out in the world's miles. Null when the world has no layout. */
export function gpsModel(s) {
    const coords = s.travelMap?.coords;
    if (!coords || !Object.keys(coords).length) return null;
    const places = s.places ?? {};
    const pid = Object.values(s.characters ?? {}).find(c => c.player)?.id;
    const here = pid ? s.characters[pid].location : s.scene?.location;
    const hereAnchor = here ? anchor(s, here) : null;
    const homes = new Set(Object.values(s.characters ?? {}).filter(c => c.home).map(c => c.home));
    const districts = Object.entries(coords).filter(([id]) => places[id]).map(([id, xy]) => ({ id, name: places[id].name, x: xy[0], y: xy[1] }));
    const pins = [];
    const elsewhere = [];
    for (const p of Object.values(places)) {
        if (NOT_A_PIN.test(p.kind ?? '') || coords[p.id]) continue;
        // A room (or anything inside a pin) belongs to that pin, not the map.
        const parent = places[p.parent];
        if (parent && !NOT_A_PIN.test(parent.kind ?? '') && !coords[parent.id]) continue;
        const a = anchor(s, p.id);
        const price = priceRange(p);
        const pin = {
            id: p.id, name: p.name, kind: p.kind ?? '', district: a ? places[a.id]?.name ?? '' : '',
            detail: String(p.detail ?? ''), hours: p.hours ?? '', open: openNow(p.hours, s.clock?.now),
            price, offers: Object.values(p.offers ?? {}).filter(o => Number.isFinite(o.cents)).sort((x, y) => x.cents - y.cents).slice(0, 8).map(o => ({ item: o.item, cents: o.cents, note: o.note ?? '' })),
            home: homes.has(p.id) || HOME_KIND.test(p.kind ?? ''),
            here: !!here && (here === p.id || isInside(s, here, p.id)),
            people: Object.values(s.characters ?? {}).filter(c => c.id !== pid && (c.location === p.id || isInside(s, c.location, p.id))).map(c => c.name),
        };
        if (!a) { elsewhere.push(pin); continue; }
        // Spread the pins of one district around its center, the same way every time.
        const n = parseInt(hash(p.id).slice(-6), 36);
        const ang = (n % 360) * Math.PI / 180, r = 0.12 + ((n >> 9) % 100) / 100 * 0.3;
        pins.push({ ...pin, x: Math.round((a.xy[0] + Math.cos(ang) * r) * 100) / 100, y: Math.round((a.xy[1] + Math.sin(ang) * r) * 100) / 100 });
    }
    pins.sort((a, b) => a.district.localeCompare(b.district) || a.name.localeCompare(b.name));
    elsewhere.sort((a, b) => a.name.localeCompare(b.name));
    return { districts, pins, elsewhere, here: hereAnchor ? { x: hereAnchor.xy[0], y: hereAnchor.xy[1], place: places[here]?.name ?? '' } : null };
}

function isInside(s, id, outer) {
    for (let p = s.places?.[id]?.parent, n = 0; p && n < 12; p = s.places?.[p]?.parent, n++) if (p === outer) return true;
    return false;
}

const MODE_WORDS = { walk: 'walk', bus: 'take the bus', rideshare: 'take a rideshare', bike: 'bike', ferry: 'take the ferry' };

/** The ways to get from where the player is to `to`, with minutes and cost: walking, the bus, a rideshare, their own vehicles. */
export function tripChoices(s, to) {
    const pid = Object.values(s.characters ?? {}).find(c => c.player)?.id;
    const from = pid ? s.characters[pid].location : null;
    if (!from || !s.places?.[to]) return [];
    const out = [];
    for (const by of ['walk', 'bus', 'rideshare']) {
        const e = tripEstimate(s, from, to, by);
        if (e) out.push({ by, label: by === 'walk' ? 'Walk' : by === 'bus' ? 'Bus' : 'Rideshare', minutes: e.minutes, cost: e.cost, miles: e.miles });
    }
    for (const it of Object.values(s.items ?? {})) {
        const prof = it.gear ? s.gearDefs?.[it.gear.profile] : null;
        if (!prof?.economy || !(it.owner === pid || it.holder?.ref === pid)) continue;
        const e = tripEstimate(s, from, to, 'car', it);
        if (e) out.push({ by: it.id, label: it.name, minutes: e.minutes, cost: 0, miles: e.miles });
    }
    // Long walks are not a choice anyone makes.
    return out.filter(o => o.by !== 'walk' || o.minutes <= 60);
}

/**
 * "Go there": the line for the player's message and the ops it carries (the trip and the scene),
 * which wait for that line to be sent. `with`: ids of the people here who come along.
 */
export function goPlan(s, { to, by = 'walk', with: withIds = [] } = {}) {
    const p = s.places?.[to];
    if (!p) return { error: 'Pick a place.' };
    const player = Object.values(s.characters ?? {}).find(c => c.player);
    if (!player) return { error: 'This story has no player character.' };
    if (player.location === to) return { error: `You are at ${p.name} already.` };
    const choice = tripChoices(s, to).find(c => c.by === by);
    if (!choice) return { error: 'Pick how you get there.' };
    const along = [].concat(withIds).map(id => s.characters?.[id]).filter(c => c && !c.player && c.location === player.location);
    const who = [player, ...along];
    const names = along.map(c => c.name.split(' ')[0]);
    const subject = along.length ? (along.length === 1 ? `${names[0]} and I` : `${names.slice(0, -1).join(', ')} and ${names.at(-1)} and I`) : 'I';
    const how = MODE_WORDS[choice.by] ?? `take ${s.items[choice.by]?.name ?? 'the car'}`;
    const district = (() => { const a = anchor(s, to); return a && a.id !== to ? ` in ${s.places[a.id].name}` : ''; })();
    const line = `*${subject} ${how} to ${p.name}${district} (about ${choice.minutes} minutes).*`;
    const ops = [
        { op: 'travel', who: who.map(c => c.id), to, by: choice.by },
        { op: 'scene.set', location: to },
    ];
    return { line, ops };
}
