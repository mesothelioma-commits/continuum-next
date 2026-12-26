// Gear, skills and getting around.
//
// A gear profile (gear.define, from a pack or campaign) says what a kind of thing has: stats such
// as fuel or an odometer, and parts that wear by miles, hours of use, uses or days, each with the
// symptom it shows when worn, what happens when it fails, and how it is fixed (by a shop or by
// hand, with a skill). gear.fit puts a profile on an item with its current readings.
//
// Skills are the campaign's 0–100 "skill-…" meters (skill.set, skill.practice make one if needed);
// practice raises them with diminishing returns, and a skill left alone for a month slowly rusts
// (never below 70% of its best).
//
// travel moves people (and the vehicle they take) using the world's map: distance from district
// coordinates, time by mode and time of day, fuel by economy, and the wear that comes with miles.
// What happens is decided from a hash of the situation, so every replay gives the same result.

import { rawOf } from './journal.js';
import { charId, fail, itemId, lookup, slug } from './model.js';
import { addMinutes, diffMinutes, toMs } from '../clock.js';

let OPS = null;
/** ops.js hands over the op table (an import would be a cycle). */
export function bindGearOps(ops) { OPS = ops; }

const str = (v, max) => String(v ?? '').trim().slice(0, max);
const num = (v, name, { min = -Infinity, max = Infinity } = {}) => {
    const n = Number(v);
    if (!Number.isFinite(n)) fail(`${name} must be a number`);
    return Math.min(max, Math.max(min, n));
};
const fnv = t => { let h = 2166136261; for (let k = 0; k < t.length; k++) { h ^= t.charCodeAt(k); h = Math.imul(h, 16777619); } return h >>> 0; };
const rnd = key => fnv(key) / 4294967296;
const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const money = c => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
const UNITS = ['miles', 'hours', 'uses', 'days'];

function profileOf(s, it) { return it?.gear ? s.gearDefs?.[it.gear.profile] ?? null : null; }
function gearItem(s, ref) {
    const id = itemId(s, ref);
    const it = s.items[id];
    if (!it.gear) fail(`${it.name} has no gear profile`);
    return it;
}
function accountFor(s, ref) {
    const id = lookup(s.accounts ?? {}, ref);
    if (id) return id;
    const who = charId(s, ref, { required: false });
    const own = who && Object.values(s.accounts ?? {}).find(a => a.owner === who);
    return own?.id ?? fail(`Unknown account "${ref}"`);
}
function pay(s, from, cents, memo) {
    if (!from || !cents) return;
    OPS['money.tx'](s, { account: accountFor(s, from), cents: -Math.round(cents), memo }, { src: 'campaign' });
}

// ---------- parts ----------
/** How worn a part is: 0 new, 1 at the end of its life. */
const wearOf = (def, p) => (def.life ? p.used / def.life : 0);
function partState(def, p) {
    const w = wearOf(def, p);
    if (p.failed) return 'failed';
    if (w >= (def.failAt ?? 1.5)) return 'failing';
    if (w >= 1) return 'due';
    if (w >= (def.warnAt ?? 0.85)) return 'soon';
    return 'ok';
}
/** Wear parts that count `unit`; a part past its life may fail (a hash of item, part and amount decides). */
function wear(s, it, unit, amount, why) {
    const prof = profileOf(s, it);
    if (!prof || !(amount > 0)) return [];
    const news = [];
    for (const def of prof.parts) {
        if (def.by !== unit) continue;
        const p = (it.gear.parts[def.id] ??= { used: 0 });
        const before = partState(def, p);
        p.used = round(p.used + amount, 2);
        const after = partState(def, p);
        // Past its life, each stretch of use has a growing chance to fail outright.
        if (!p.failed && def.failure && wearOf(def, p) > 1) {
            const over = wearOf(def, p) - 1;
            const chance = Math.min(0.9, over * (def.failRate ?? 0.6) * (amount / (def.life * 0.05)));
            if (rnd(`${it.id}|${def.id}|${p.used}|${why}`) < chance) {
                p.failed = s.clock.now;
                news.push(`${it.name}: ${def.failure}`);
                continue;
            }
        }
        if (before !== after && def.symptom && after === 'due') news.push(`${it.name}: ${def.symptom}`);
        if (before !== after && after === 'failing') news.push(`${it.name}: ${def.name.toLowerCase()} getting worse (${def.symptom || 'badly worn'})`);
    }
    if (news.length) (it.gear.news ??= []).push(...news.map(text => ({ at: s.clock.now, text })));
    if (it.gear.news?.length > 20) it.gear.news.splice(0, it.gear.news.length - 20);
    return news;
}
/** Days-based parts age with the clock. */
export function ageGear(s, from, to) {
    const days = diffMinutes(from, to) / 1440;
    if (!(days > 0)) return;
    for (const [id, r] of Object.entries(rawOf(s.items ?? {}))) if (r.gear) {
        const it = s.items[id];
        wear(s, it, 'days', days, `${to}`);
        drift(s, it, days);
        // Always-on gear (a home server) runs up hours with the clock unless it is switched off.
        if (profileOf(s, it)?.alwaysOn && !it.gear.off) wear(s, it, 'hours', days * 24, `${to}|on`);
    }
    rustSkills(s, from, to);
}

/** Stats that change by themselves (a plant drying out, wilting or growing), in steps of at most six hours. */
function drift(s, it, days) {
    const prof = profileOf(s, it);
    const moving = prof?.stats.filter(st => st.perDay != null || st.elsePerDay != null);
    if (!moving?.length) return;
    const g = it.gear.stats;
    const zeroBefore = moving.filter(st => st.zeroText && (g[st.id] ?? 0) <= (st.min ?? 0)).map(st => st.id);
    for (let left = days; left > 1e-9; left -= 0.25) {
        const step = Math.min(0.25, left);
        const next = {};
        for (const st of moving) {
            const w = st.while, v = w ? g[w.stat] ?? 0 : 0;
            const holds = !w || ((w.atLeast == null || v >= w.atLeast) && (w.below == null || v < w.below));
            const rate = holds ? st.perDay ?? 0 : st.elsePerDay ?? 0;
            next[st.id] = Math.min(st.max ?? Infinity, Math.max(st.min ?? 0, (g[st.id] ?? 0) + rate * step));
        }
        for (const [k, v] of Object.entries(next)) g[k] = round(v, 2);
    }
    for (const st of moving) if (st.zeroText && !zeroBefore.includes(st.id) && g[st.id] <= (st.min ?? 0)) (it.gear.news ??= []).push({ at: s.clock.now, text: `${it.name}: ${st.zeroText}` });
}

// ---------- skills ----------
const BANDS = [[95, 'master'], [80, 'expert'], [60, 'skilled'], [40, 'competent'], [20, 'learning'], [1, 'beginner'], [0, 'none']];
export const skillBand = v => BANDS.find(([a]) => v >= a)[1];
// v0.99.91: other words for a skill the campaign already has. One character's camera skill was saved as
// "camerawork", so a filming job (skill "film") read her as never having held a camera.
const SKILL_WORDS = { camerawork: 'film', 'camera-work': 'film', 'camera-operation': 'film', cinematography: 'film', videography: 'film', filming: 'film', 'video-production': 'film', 'photo': 'photography', 'video-editing': 'editing', 'cooking-and-baking': 'cooking', cook: 'cooking' };
export const skillMeter = name => { const k = slug(String(name).replace(/^skill[-: ]+/i, '')); return `skill-${SKILL_WORDS[k] ?? k}`; };
/** The meter behind a skill, defined when a pack or the story first needs it. */
function skillDef(s, name) {
    const id = skillMeter(name);
    if (!s.meterDefs[id]) OPS['meter.define'](s, { id, name: `Skill: ${String(name).replace(/^skill[-: ]+/i, '').toLowerCase()}`, min: 0, max: 100, hidden: true }, { src: 'campaign' });
    return id;
}
export const skillLevel = (s, who, name) => s.meters?.[who]?.[skillMeter(name)] ?? 0;
function rustSkills(s, from, to) {
    for (const [who, list] of Object.entries(s.skillLog ?? {})) for (const [id, sk] of Object.entries(list)) {
        const v = s.meters?.[who]?.[id];
        if (typeof v !== 'number' || !sk.last) continue;
        const idle = (toMs(to) - toMs(sk.last)) / 864e5 - 30;
        if (idle <= 0) continue;
        const days = Math.min(idle, diffMinutes(from, to) / 1440);
        s.meters[who][id] = round(Math.max((sk.peak ?? v) * 0.7, v - days * 0.02), 2);
    }
}
/** Practice: about 2 points an hour for a beginner, a fraction of that near the top. */
function practice(s, who, skill, hours) {
    const id = skillDef(s, skill);
    const v = s.meters[who]?.[id] ?? 0;
    const next = round(Math.min(100, v + hours * 2 * (1 - v / 100) ** 1.6), 2);
    (s.meters[who] ??= {})[id] = next;
    const log = ((s.skillLog ??= {})[who] ??= {})[id] ??= {};
    log.peak = Math.max(log.peak ?? 0, next);
    log.last = s.clock.now;
    return next;
}

// ---------- the map ----------
/** The district a place is in (the nearest ancestor with coordinates). */
function mapPoint(s, pid) {
    const coords = s.travelMap?.coords ?? {};
    for (let id = pid, n = 0; id && n < 12; id = s.places[id]?.parent, n++) if (coords[id]) return { id, xy: coords[id] };
    return null;
}
/** Straight-line distance between districts times the road factor; a short hop inside a district. */
export function routeMiles(s, from, to) {
    if (!from || !to || from === to) return 0;
    const a = mapPoint(s, from), b = mapPoint(s, to);
    if (!a || !b) return null;
    if (a.id === b.id) return s.places[from]?.parent === s.places[to]?.parent ? 0.1 : (s.travelMap.local ?? 1.2);
    const d = Math.hypot(a.xy[0] - b.xy[0], a.xy[1] - b.xy[1]);
    return round(d * (s.travelMap.road ?? 1.35), 1);
}
const MODES = {
    car: { mph: 24, fixed: 4 },          // city average with lights; a few minutes to park
    walk: { mph: 3, fixed: 0 },
    bike: { mph: 10, fixed: 2 },
    bus: { mph: 13, fixed: 10 },         // waiting and walking to the stop
    rideshare: { mph: 24, fixed: 7 },    // waiting for the car
    ferry: { mph: 14, fixed: 15 },
};
function rushHour(t) {
    const d = new Date(toMs(t)), h = d.getUTCHours() + d.getUTCMinutes() / 60, wd = d.getUTCDay() % 6 !== 0;
    return wd && ((h >= 7 && h < 9.5) || (h >= 16 && h < 18.75));
}
/** Minutes, cost and fuel for a trip; null when the map does not know one of the places. */
export function tripEstimate(s, from, to, by, vehicle = null) {
    const miles = routeMiles(s, from, to);
    if (miles == null) return null;
    const mode = MODES[by] ?? MODES.car;
    const speed = (by === 'car' || by === 'rideshare' || by === 'bus') && miles > 8 ? mode.mph * 1.6 : mode.mph;
    let minutes = Math.round(mode.fixed + (miles / speed) * 60 * (rushHour(s.clock.now) && by !== 'walk' && by !== 'bike' && by !== 'ferry' ? 1.4 : 1));
    if (miles === 0) minutes = 0;
    const prof = vehicle ? profileOf(s, vehicle) : null;
    const mpg = prof?.economy ? (miles > 8 ? prof.economy.highway : prof.economy.city) : null;
    const fuel = mpg ? round(miles / mpg, 2) : 0;
    const fares = s.travelMap?.fares ?? {};
    const cost = by === 'bus' ? fares.bus ?? 275 : by === 'ferry' ? fares.ferry ?? 450 : by === 'rideshare' ? Math.round((fares.rideshareBase ?? 600) + miles * (fares.ridesharePerMile ?? 210)) : 0;
    return { miles, minutes, fuel, cost, rush: rushHour(s.clock.now) };
}

// ---------- ops ----------
export const GEAR_OPS = {
    /** { id, name, kind?, stats:[{id,name,unit,max?,min?,fuel?}], parts:[{id,name,by,life,warnAt?,failAt?,symptom?,failure?,blocks?,fix:{work,hours,partsCents,shopCents,skill,difficulty,tools}}], economy?:{city,highway}, fuelStat? } */
    'gear.define'(s, op, ctx) {
        if (ctx.src === 'model') fail('Gear profiles come from a pack, the campaign or by hand');
        const id = str(op.id, 48) || fail('Missing id');
        const stats = (op.stats ?? []).slice(0, 12).map(x => ({ id: str(x.id, 32), name: str(x.name ?? x.id, 60), unit: str(x.unit, 20), ...(x.max != null ? { max: Number(x.max) } : {}), min: Number(x.min ?? 0), ...(x.low != null ? { low: Number(x.low) } : {}),
            // v0.43: a stat that changes by itself each day, optionally only while another stat holds (plants).
            ...(x.perDay != null ? { perDay: Number(x.perDay) } : {}), ...(x.elsePerDay != null ? { elsePerDay: Number(x.elsePerDay) } : {}),
            ...(x.while ? { while: { stat: str(x.while.stat, 32), ...(x.while.atLeast != null ? { atLeast: Number(x.while.atLeast) } : {}), ...(x.while.below != null ? { below: Number(x.while.below) } : {}) } } : {}),
            ...(x.lowText ? { lowText: str(x.lowText, 120) } : {}), ...(x.zeroText ? { zeroText: str(x.zeroText, 120) } : {}),
            ...(x.ready != null ? { ready: Number(x.ready), readyText: str(x.readyText ?? 'ready', 120) } : {}),
            ...(x.unitCents != null ? { unitCents: Math.round(Number(x.unitCents)) } : {}), ...(x.price ? { price: str(x.price, 60) } : {}) }));
        const parts = (op.parts ?? []).slice(0, 30).map(p => {
            if (!UNITS.includes(p.by)) fail(`Part ${p.id}: by must be one of ${UNITS.join(', ')}`);
            return {
                id: str(p.id, 40), name: str(p.name ?? p.id, 80), by: p.by, life: num(p.life, 'life', { min: 0.01 }),
                ...(p.warnAt != null ? { warnAt: Number(p.warnAt) } : {}), ...(p.failAt != null ? { failAt: Number(p.failAt) } : {}),
                ...(p.failRate != null ? { failRate: Number(p.failRate) } : {}),
                symptom: str(p.symptom, 200), failure: str(p.failure, 200), ...(p.blocks ? { blocks: true } : {}),
                ...(p.fix ? { fix: { work: str(p.fix.work ?? `replace ${p.name}`, 80), hours: Number(p.fix.hours ?? 1), partsCents: Math.round(Number(p.fix.partsCents ?? 0)), shopCents: Math.round(Number(p.fix.shopCents ?? 0)), skill: str(p.fix.skill, 40), difficulty: Number(p.fix.difficulty ?? 30), tools: str(p.fix.tools, 160) } } : {}),
            };
        });
        (s.gearDefs ??= {})[id] = {
            id, name: str(op.name ?? id, 80), kind: str(op.kind, 40), stats, parts,
            ...(op.economy ? { economy: { city: num(op.economy.city, 'economy.city', { min: 1 }), highway: num(op.economy.highway ?? op.economy.city, 'economy.highway', { min: 1 }) } } : {}),
            fuelStat: str(op.fuelStat ?? (stats.find(x => x.id === 'fuel') ? 'fuel' : ''), 32),
            fuelPrice: str(op.fuelPrice, 60),
            describe: str(op.describe, 300),
            // v0.41: words that make the scene about this kind of gear; gear that runs all the time.
            ...(Array.isArray(op.words) && op.words.length ? { words: op.words.slice(0, 40).map(w => str(w, 40)).filter(Boolean) } : {}),
            ...(op.alwaysOn ? { alwaysOn: true } : {}),
        };
    },
    /** { item, profile, stats:{id:value}, parts:{id:used}, notes? } */
    'gear.fit'(s, op, ctx) {
        if (ctx.src === 'model') fail('Gear is fitted by a pack, the campaign or by hand');
        const it = s.items[itemId(s, op.item)];
        const prof = s.gearDefs?.[op.profile] ?? fail(`Unknown gear profile "${op.profile}"`);
        const stats = {};
        for (const st of prof.stats) stats[st.id] = op.stats?.[st.id] != null ? num(op.stats[st.id], st.id) : st.max ?? st.min ?? 0;
        const parts = {};
        for (const p of prof.parts) parts[p.id] = { used: op.parts?.[p.id] != null ? num(op.parts[p.id], p.id, { min: 0 }) : 0 };
        it.gear = { profile: prof.id, stats, parts, news: [], ...(op.notes ? { notes: str(op.notes, 300) } : {}) };
    },
    /** By hand or from the story: { item, stats?:{id:value}, part?, used?, failed?, notes? } */
    'gear.set'(s, op) {
        const it = gearItem(s, op.item), prof = profileOf(s, it);
        const stats = { ...(op.stats ?? {}), ...(op.stat ? { [op.stat]: op.value } : {}) };
        for (const [k, v] of Object.entries(stats)) {
            const st = prof.stats.find(x => x.id === k) ?? fail(`Unknown stat "${k}"`);
            it.gear.stats[k] = Math.min(st.max ?? Infinity, Math.max(st.min ?? -Infinity, num(v, k)));
        }
        if (op.part) {
            const def = prof.parts.find(p => p.id === op.part || p.name.toLowerCase() === String(op.part).toLowerCase()) ?? fail(`Unknown part "${op.part}"`);
            const p = (it.gear.parts[def.id] ??= { used: 0 });
            if (op.used != null) p.used = num(op.used, 'used', { min: 0 });
            if (op.failed === false) delete p.failed; else if (op.failed) p.failed = s.clock.now;
        }
        if (op.notes !== undefined) it.gear.notes = str(op.notes, 300);
        if (op.on === false) it.gear.off = true; else if (op.on === true) delete it.gear.off;
    },
    /** Fuel up or top off: { item, amount? (default: to full), payFrom?, cents? (per unit; default the price list) } */
    'gear.fill'(s, op) {
        const it = gearItem(s, op.item), prof = profileOf(s, it);
        const stat = prof.stats.find(x => x.id === (op.stat ?? prof.fuelStat)) ?? fail(`${it.name} has nothing to fill`);
        const cur = it.gear.stats[stat.id] ?? 0, max = stat.max ?? Infinity;
        const amount = op.amount != null ? Math.min(num(op.amount, 'amount', { min: 0 }), max - cur) : max - cur;
        if (!(amount > 0)) fail(`${it.name} is already full`);
        it.gear.stats[stat.id] = round(cur + amount, 2);
        const fuel = stat.id === prof.fuelStat;
        const per = op.cents != null ? Math.round(op.cents) : fuel ? priceOf(s, prof.fuelPrice || 'Gas') ?? stat.unitCents ?? null : stat.price ? priceOf(s, stat.price) ?? stat.unitCents ?? null : stat.unitCents ?? null;
        if (op.payFrom && per) pay(s, op.payFrom, amount * per, `${fuel ? prof.fuelPrice || 'Fuel' : stat.name}: ${round(amount, 1)} ${stat.unit} for ${it.name}`);
        return it.id;
    },
    /** A part fixed: { item, part, by?:'shop'|person, payFrom?, outcome?:'good'|'botched' } */
    'gear.service'(s, op) {
        const it = gearItem(s, op.item), prof = profileOf(s, it);
        const def = prof.parts.find(p => p.id === op.part || p.name.toLowerCase() === String(op.part).toLowerCase() || p.fix?.work.toLowerCase() === String(op.part).toLowerCase()) ?? fail(`Unknown part "${op.part}" (one of: ${prof.parts.map(p => p.id).join(', ')})`);
        const shop = !op.by || /shop|mechanic|garage/i.test(op.by);
        const p = it.gear.parts[def.id] ??= { used: 0 };
        let result = 'good';
        if (!shop) {
            const who = charId(s, op.by);
            const skill = def.fix?.skill;
            const level = skill ? skillLevel(s, who, skill) : 50;
            // The better the hand against how hard the job is, the more likely it goes right.
            const odds = Math.min(0.97, Math.max(0.15, 0.6 + (level - (def.fix?.difficulty ?? 30)) / 80));
            result = op.outcome ?? (rnd(`${it.id}|${def.id}|${s.clock.now}|${who}`) < odds ? 'good' : 'botched');
            if (skill) practice(s, who, skill, def.fix?.hours ?? 1);
        }
        const cost = shop ? def.fix?.shopCents ?? 0 : def.fix?.partsCents ?? 0;
        if (op.payFrom && cost) pay(s, op.payFrom, cost, `${def.fix?.work ?? def.name}${shop ? ' (shop)' : ' (parts)'}: ${it.name}`);
        delete p.failed;
        p.used = result === 'good' ? 0 : round(def.life * 0.9, 2);
        p.done = { at: s.clock.now, by: shop ? 'shop' : s.characters[charId(s, op.by)].name, result };
        (it.gear.news ??= []).push({ at: s.clock.now, text: `${it.name}: ${def.fix?.work ?? def.name} ${shop ? 'done at a shop' : `done by ${p.done.by}`}${result === 'botched' ? ', but not quite right (it will need another look soon)' : ''}` });
        return result;
    },
    /** Use that wears parts without travel: { item, hours?, uses? } */
    'gear.use'(s, op) {
        const it = gearItem(s, op.item);
        if (op.hours) wear(s, it, 'hours', num(op.hours, 'hours', { min: 0, max: 48 }), `${s.clock.now}|h`);
        if (op.uses) wear(s, it, 'uses', num(op.uses, 'uses', { min: 0, max: 100 }), `${s.clock.now}|u`);
    },
    /** { who, skill, level, note? } by hand or campaign */
    'skill.set'(s, op, ctx) {
        if (ctx.src === 'model') fail('Skill levels are set by the campaign or by hand; practice raises them');
        const who = charId(s, op.who), id = skillDef(s, str(op.skill, 40) || fail('Missing skill'));
        const v = num(op.level, 'level', { min: 0, max: 100 });
        (s.meters[who] ??= {})[id] = v;
        const log = ((s.skillLog ??= {})[who] ??= {})[id] ??= {};
        log.peak = Math.max(log.peak ?? 0, v);
        if (op.note != null) log.note = str(op.note, 200);
        if (op.last) log.last = String(op.last).slice(0, 19);
    },
    /** { who, skill, hours } */
    'skill.practice'(s, op) {
        const who = charId(s, op.who), name = str(op.skill, 40) || fail('Missing skill');
        practice(s, who, name, num(op.hours, 'hours', { min: 0.1, max: 12 }));
    },
    /** World map: { coords:{place:[x,y]} (miles), road?, local?, fares?:{bus,ferry,rideshareBase,ridesharePerMile} } */
    'travel.map'(s, op, ctx) {
        if (ctx.src === 'model') fail('The map comes from the world');
        const m = (s.travelMap ??= { coords: {} });
        for (const [ref, xy] of Object.entries(op.coords ?? {})) {
            const id = lookup(s.places, ref) ?? fail(`Unknown place "${ref}"`);
            m.coords[id] = [num(xy[0], 'x'), num(xy[1], 'y')];
        }
        if (op.road != null) m.road = num(op.road, 'road', { min: 1, max: 3 });
        if (op.local != null) m.local = num(op.local, 'local', { min: 0, max: 10 });
        if (op.fares) m.fares = { ...(m.fares ?? {}), ...op.fares };
    },
    /** People go somewhere: { who, to, by: vehicle item | walk | bike | bus | rideshare | ferry, payFrom?, miles? } */
    'travel'(s, op) {
        const people = (Array.isArray(op.who) ? op.who : String(op.who ?? '').split(/\s*(?:,|\band\b)\s*/)).filter(Boolean).map(w => charId(s, w));
        if (!people.length) fail('Who is going?');
        const to = lookup(s.places, op.to) ?? fail(`Unknown place "${op.to}"`);
        const from = s.characters[people[0]].location;
        const mode = String(op.by ?? 'car').toLowerCase();
        const vehicle = MODES[mode] ? null : s.items[itemId(s, op.by)];
        const by = vehicle ? 'car' : mode;
        if (vehicle) {
            const prof = profileOf(s, vehicle) ?? fail(`${vehicle.name} is not a vehicle with a gear profile`);
            const stuck = prof.parts.find(p => p.blocks && vehicle.gear.parts[p.id]?.failed);
            if (stuck) fail(`${vehicle.name} cannot be driven: ${stuck.failure || `${stuck.name} failed`}`);
            if (vehicle.holder?.type === 'place' && from && mapPoint(s, vehicle.holder.ref)?.id !== mapPoint(s, from)?.id) fail(`${vehicle.name} is parked at ${s.places[vehicle.holder.ref]?.name}, not here`);
        }
        const est = tripEstimate(s, from, to, by, vehicle);
        const miles = op.miles != null ? num(op.miles, 'miles', { min: 0, max: 3000 }) : est?.miles ?? (s.travelMap?.local ?? 1.2);
        if (vehicle) {
            const prof = profileOf(s, vehicle), fs = prof.fuelStat;
            const need = prof.economy ? round(miles / (miles > 8 ? prof.economy.highway : prof.economy.city), 2) : 0;
            if (fs && need > (vehicle.gear.stats[fs] ?? 0)) fail(`${vehicle.name} has ${round(vehicle.gear.stats[fs], 1)} gal, not enough for ${miles} mi (needs about ${need})`);
            if (fs) vehicle.gear.stats[fs] = round(vehicle.gear.stats[fs] - need, 2);
            if ('odometer' in vehicle.gear.stats) vehicle.gear.stats.odometer = Math.round(vehicle.gear.stats.odometer + miles);
            wear(s, vehicle, 'miles', miles, `${s.clock.now}|${to}`);
            // Parked: the destination's own parking when it has one (a garage under the building).
            const lot = Object.values(s.places).find(p => p.kind === 'parking' && (p.parent === to || (p.parent && p.parent === s.places[to]?.parent)));
            vehicle.holder = { type: 'place', ref: lot?.id ?? to };
            vehicle.movedAt = s.clock.now;
        }
        for (const who of people) OPS['char.move'](s, { char: who, to, _src: 'campaign' }, { src: 'campaign' });
        // v0.60.1: a paid ride with no payer named is paid by the first one going who has an account
        // (the tracker often leaves payFrom out; a ride is never free).
        const payer = op.payFrom || ((by === 'rideshare' || by === 'bus' || by === 'ferry') && people.find(p => Object.values(s.accounts ?? {}).some(a => a.owner === p)));
        if (payer && est?.cost) pay(s, payer, est.cost * (by === 'rideshare' ? 1 : people.length), `${by === 'rideshare' ? 'Rideshare' : by === 'bus' ? 'Bus fare' : 'Ferry fare'} to ${s.places[to].name}`);
        (s.trips ??= []).push({ at: s.clock.now, who: people, from, to, by: vehicle ? vehicle.id : by, miles, minutes: est?.minutes ?? null });
        if (s.trips.length > 60) s.trips.splice(0, s.trips.length - 60);
        return to;
    },
};
// ---------- skilled jobs (v0.41) ----------
// A pack lists jobs that take skill (solder a kit, build a PC, set up a server). Whether a try goes
// right is settled before the story tells it: the prompt says what happens if someone tries now, and
// task.do records the same result unless the text plainly shows otherwise.
export const taskOdds = (level, difficulty) => Math.min(0.97, Math.max(0.15, 0.6 + (level - difficulty) / 80));
function taskDef(s, ref) {
    const r = String(ref ?? '').toLowerCase();
    return s.taskDefs?.[ref] ?? Object.values(s.taskDefs ?? {}).find(t => t.name.toLowerCase() === r || slug(t.name) === slug(r)) ?? fail(`Unknown job "${ref}"${s.taskDefs ? ` (one of: ${Object.keys(s.taskDefs).join(', ')})` : ''}`);
}
/** The settled roll for this person's next try at this job. */
function taskRoll(s, def, who) {
    const tries = (s.taskLog ?? []).filter(x => x.task === def.id && x.who === who).length;
    const odds = taskOdds(skillLevel(s, who, def.skill), def.difficulty);
    return rnd(`${def.id}|${who}|${tries}`) < odds ? 'good' : 'botched';
}
export const TASK_OPS = {
    /** { id, name, skill, difficulty, hours, tools?, partsCents?, shopCents?, good?, botched?, words? } */
    'task.define'(s, op, ctx) {
        if (ctx.src === 'model') fail('Jobs come from a pack, the campaign or by hand');
        const id = str(op.id, 48) || fail('Missing id');
        (s.taskDefs ??= {})[id] = {
            id, name: str(op.name ?? id, 80), skill: str(op.skill, 40) || fail('Missing skill'),
            difficulty: num(op.difficulty ?? 30, 'difficulty', { min: 0, max: 100 }), hours: num(op.hours ?? 1, 'hours', { min: 0.1, max: 48 }),
            tools: str(op.tools, 160), partsCents: Math.round(Number(op.partsCents ?? 0)), ...(op.shopCents ? { shopCents: Math.round(Number(op.shopCents)) } : {}),
            good: str(op.good, 200), botched: str(op.botched, 200),
            ...(Array.isArray(op.words) && op.words.length ? { words: op.words.slice(0, 20).map(w => str(w, 40)).filter(Boolean) } : {}),
            // v0.43: what a try uses up (gear stats, e.g. flour from the pantry) and a kitchen timer it starts.
            ...(op.consumes ? { consumes: Object.fromEntries(Object.entries(op.consumes).slice(0, 10).map(([k, v]) => [str(k, 32), num(v, k, { min: 0 })])) } : {}),
            ...(op.timer ? { timer: timerDef(op.timer) } : {}),
            // v0.44: what a try does to the person (meters such as energy and soreness), extra on a botch, and the habit it counts toward.
            ...(op.effects ? { effects: meterMap(op.effects) } : {}),
            ...(op.botchedEffects ? { botchedEffects: meterMap(op.botchedEffects) } : {}),
            ...(op.wear?.profile ? { wear: { profile: str(op.wear.profile, 48), by: UNITS.includes(op.wear.by) ? op.wear.by : 'uses', amount: num(op.wear.amount ?? 1, 'wear amount', { min: 0, max: 100 }) } } : {}),
            ...(op.habit ? { habit: [].concat(op.habit).slice(0, 6).map(h => str(h, 60)).filter(Boolean) } : {}),
        };
    },
    /** { task, who | by:'shop', item?, payFrom?, hours?, outcome?:'good'|'botched' } */
    'task.do'(s, op) {
        const def = taskDef(s, op.task);
        const shop = /^(shop|repair shop|store|pro)$/i.test(String(op.by ?? ''));
        const who = shop ? null : charId(s, op.who ?? op.by);
        if (!shop && def.consumes) useUp(s, def, op.item);
        const result = shop ? 'good' : (op.outcome === 'good' || op.outcome === 'botched') ? op.outcome : taskRoll(s, def, who);
        const hours = op.hours != null ? num(op.hours, 'hours', { min: 0.1, max: 24 }) : def.hours;
        if (who) practice(s, who, def.skill, hours);
        const cost = shop ? def.shopCents ?? 0 : def.partsCents;
        if (op.payFrom && cost) pay(s, op.payFrom, cost, `${def.name}${shop ? ' (shop)' : ' (parts)'}`);
        const it = op.item ? s.items[itemId(s, op.item)] : null;
        (s.taskLog ??= []).push({ at: s.clock.now, task: def.id, who: who ?? 'shop', result, ...(it ? { item: it.id } : {}) });
        if (s.taskLog.length > 40) s.taskLog.splice(0, s.taskLog.length - 40);
        if (it?.gear) (it.gear.news ??= []).push({ at: s.clock.now, text: `${def.name} by ${who ? s.characters[who].name : 'a shop'}: ${result === 'good' ? def.good || 'it went right' : def.botched || 'it went wrong'}` });
        if (def.timer && !shop) startTimer(s, { ...def.timer, who });
        if (who) personEffects(s, def, who, result);
        if (who && def.wear) {
            const named = op.item ? s.items[itemId(s, op.item)] : null;
            const mine = named?.gear?.profile === def.wear.profile ? named : Object.values(s.items ?? {}).find(i => i.gear?.profile === def.wear.profile && i.owner === who) ?? Object.values(s.items ?? {}).find(i => i.gear?.profile === def.wear.profile && !i.owner);
            if (mine) wear(s, mine, def.wear.by, def.wear.amount, `${s.clock.now}|task`);
        }
        return result;
    },
    /** A kitchen timer: { what, minutes, overAfter?, done?, over?, who? } */
    'timer.start'(s, op) {
        startTimer(s, { ...timerDef(op), who: op.who ? charId(s, op.who) : null });
    },
    /** { what } taken out, finished or called off */
    'timer.stop'(s, op) {
        const w = String(op.what ?? '').toLowerCase();
        const t = (s.timers ?? []).find(x => x.what.toLowerCase() === w) ?? (s.timers ?? []).find(x => x.what.toLowerCase().includes(w) && w.length > 2) ?? fail(`No timer "${op.what}"${s.timers?.length ? ` (running: ${s.timers.map(x => x.what).join(', ')})` : ''}`);
        s.timers.splice(s.timers.indexOf(t), 1);
    },
};
export const GEAR_MODEL_OPS = ['gear.set', 'gear.fill', 'gear.service', 'gear.use', 'skill.practice', 'travel', 'task.do', 'timer.start', 'timer.stop'];

const meterMap = m => Object.fromEntries(Object.entries(m).slice(0, 8).map(([k, v]) => [str(k, 48), num(v, k, { min: -100, max: 100 })]));
/** A job's effect on the one who did it. Meters the campaign lacks are skipped; a habit already counted this hour stays counted once. */
function personEffects(s, def, who, result) {
    const all = {};
    for (const src of [def.effects, result === 'botched' ? def.botchedEffects : null]) for (const [k, v] of Object.entries(src ?? {})) all[k] = (all[k] ?? 0) + v;
    for (const [meter, delta] of Object.entries(all)) {
        if (!lookup(s.meterDefs ?? {}, meter)) continue;
        OPS['meter.add'](s, { meter, owner: who, delta }, { src: 'campaign' });
    }
    if (!def.habit) return;
    const want = def.habit.map(h => h.toLowerCase());
    const h = Object.values(s.habits ?? {}).find(x => x.who === who && want.includes(String(x.what).toLowerCase()));
    if (h) try { OPS['habit.done'](s, { habit: h.id }, { src: 'campaign' }); } catch { /* counted within the hour already */ }
}

/** Take what a job uses from the gear that holds it (the named item first). Not enough: the try is refused. */
function useUp(s, def, ref) {
    const holders = Object.values(s.items ?? {}).filter(i => i.gear);
    const first = ref ? s.items[itemId(s, ref)] : null;
    const plan = [];
    for (const [stat, amount] of Object.entries(def.consumes)) {
        if (!(amount > 0)) continue;
        const it = [first, ...holders].find(i => i?.gear && profileOf(s, i)?.stats.some(x => x.id === stat));
        if (!it) fail(`${def.name} needs ${stat}, and nothing here holds any`);
        const st = profileOf(s, it).stats.find(x => x.id === stat);
        const have = it.gear.stats[stat] ?? 0;
        if (have + 1e-9 < amount) fail(`Not enough ${st.name.toLowerCase()} for ${def.name.toLowerCase()}: ${round(have, 1)} ${st.unit} in ${it.name}, needs ${amount}`);
        plan.push([it, stat, amount]);
    }
    for (const [it, stat, amount] of plan) it.gear.stats[stat] = round(it.gear.stats[stat] - amount, 2);
}

// ---------- kitchen timers (v0.43) ----------
function timerDef(t) {
    return {
        what: str(t.what, 60) || fail('Missing what'), minutes: num(t.minutes, 'minutes', { min: 1, max: 1440 * 14 }),
        ...(t.overAfter != null ? { overAfter: num(t.overAfter, 'overAfter', { min: 0, max: 1440 }) } : {}),
        done: str(t.done, 120), over: str(t.over, 120),
    };
}
function startTimer(s, t) {
    s.timers = (s.timers ?? []).filter(x => x.what.toLowerCase() !== t.what.toLowerCase());
    s.timers.push({ ...t, from: s.clock.now, until: addMinutes(s.clock.now, t.minutes) });
    if (s.timers.length > 12) s.timers.splice(0, s.timers.length - 12);
}
const mins = m => m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h${Math.round(m % 60) ? ` ${Math.round(m % 60)} min` : ''}`;
/** Running timers, and finished ones that still matter (until three hours after they finished). */
export function timerLines(s) {
    const out = [];
    for (const t of s.timers ?? []) {
        const left = diffMinutes(s.clock.now, t.until);
        if (left > 0) { out.push(`- ${t.what}: ${mins(left)} left`); continue; }
        const past = -left;
        if (past > 180) continue;
        if (t.overAfter != null && past > t.overAfter) out.push(`- ${t.what}: done ${mins(past)} ago and left too long${t.over ? `: ${t.over}` : ''}`);
        else out.push(`- ${t.what}: done${past >= 1 ? ` ${mins(past)} ago` : ' now'}${t.done ? ` (${t.done})` : ''}${t.overAfter != null ? `; spoils if left more than ${mins(Math.max(1, t.overAfter - past))} longer` : ''}`);
    }
    return out;
}

function priceOf(s, name) {
    const p = Object.values(s.prices ?? {}).find(x => String(x.item).toLowerCase() === String(name).toLowerCase());
    return p?.cents ?? null;
}

// ---------- prompt lines ----------
const GEAR_WORDS = /\b(car|drive|drives|driving|drove|civic|gas|fuel|tank|garage|mechanic|oil|brakes?|tires?|engine|battery|parking|parked|errand|road ?trip|pick (?:you|her|him) up|ride|bus|ferry|uber|lyft|walk over|head (?:out|over|to))\b/i;
const WORD_RES = new Map();
/** A regex for a list of words (plurals and -ing forms allowed), cached by the list. */
function wordsRe(words) {
    const key = words.join('|');
    const one = w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').split(/\s+/).join('(?:s|es|ing|ed)?\\s+');
    if (!WORD_RES.has(key)) WORD_RES.set(key, new RegExp(`\\b(?:${words.map(one).join('|')})(?:s|es|ing|ed)?\\b`, 'i'));
    return WORD_RES.get(key);
}
/** Is the recent text about this kind of gear? Vehicles also answer to driving words. */
function gearTalked(prof, text) {
    if (!text) return false;
    if (prof.words?.length && wordsRe(prof.words).test(text)) return true;
    return (!prof.words?.length || prof.economy || prof.kind === 'vehicle') && GEAR_WORDS.test(text);
}
function taskTalked(t, text) {
    return !!text && wordsRe([t.name, ...(t.words ?? [])]).test(text);
}
function fuelWords(st, max) {
    const f = st / max;
    return f <= 0.06 ? 'on empty, the low-fuel light on' : f < 0.15 ? 'about an eighth of a tank, the low-fuel light on' : f < 0.31 ? 'about a quarter tank' : f < 0.44 ? 'about a third of a tank' : f < 0.6 ? 'about half a tank' : f < 0.81 ? 'about three quarters of a tank' : 'nearly full';
}
/** One line per piece of gear worth mentioning; `full` when the scene is about it. */
/** For the panel: each part with its state and how far along it is. */
export function gearParts(s, it) {
    const prof = profileOf(s, it);
    return prof ? prof.parts.map(def => { const p = it.gear.parts[def.id] ?? { used: 0 }; return { def, p, state: partState(def, p), pct: Math.round(100 * wearOf(def, p)) }; }) : [];
}
export function gearLines(s, recentText = '') {
    const out = [];
    for (const it of Object.values(s.items ?? {})) {
        const prof = profileOf(s, it);
        if (!prof) continue;
        const full = gearTalked(prof, recentText) || (it.name.length > 3 && recentText.toLowerCase().includes(it.name.toLowerCase()));
        const g = it.gear, parts = prof.parts.map(def => ({ def, p: g.parts[def.id] ?? { used: 0 }, st: partState(def, g.parts[def.id] ?? { used: 0 }) }));
        const trouble = parts.filter(x => x.st === 'failed' || x.st === 'failing' || x.st === 'due');
        const fs = prof.fuelStat && prof.stats.find(x => x.id === prof.fuelStat);
        const lowFuel = fs && fs.max && g.stats[fs.id] / fs.max < 0.15;
        const lowStats = prof.stats.filter(st => st.id !== prof.fuelStat && st.low != null && (g.stats[st.id] ?? 0) <= st.low);
        const dead = prof.stats.some(st => st.zeroText && (g.stats[st.id] ?? 0) <= (st.min ?? 0));
        const readyStats = dead ? [] : prof.stats.filter(st => st.ready != null && (g.stats[st.id] ?? 0) >= st.ready);
        if (!full && !trouble.length && !lowFuel && !lowStats.length && !readyStats.length) continue;
        const bits = [];
        if (fs) {
            const range = prof.economy ? Math.round(g.stats[fs.id] * (prof.economy.city * 0.6 + prof.economy.highway * 0.4)) : null;
            bits.push(`${fuelWords(g.stats[fs.id], fs.max)} (${round(g.stats[fs.id], 1)} of ${fs.max} ${fs.unit}${range != null ? `, about ${range} mi of range` : ''})`);
        }
        for (const st of prof.stats) if (st.id !== prof.fuelStat && (full || lowStats.includes(st) || readyStats.includes(st))) {
            const v = g.stats[st.id] ?? 0;
            const say = st.zeroText && v <= (st.min ?? 0) ? st.zeroText : lowStats.includes(st) && v <= (st.min ?? 0) && !st.lowText ? 'none left' : lowStats.includes(st) ? st.lowText || 'running low' : readyStats.includes(st) ? st.readyText : '';
            const unit = Math.round(v) === 1 && /^[a-z]+s$/.test(st.unit) ? st.unit.slice(0, -1) : st.unit;
            bits.push(`${st.name} ${Math.round(v).toLocaleString('en-US')}${unit ? `${unit === '%' ? '' : ' '}${unit}` : ''}${st.max != null && st.unit && st.unit !== '%' ? ` of ${st.max.toLocaleString('en-US')}` : ''}${say ? ` (${say})` : ''}`);
        }
        if (g.off) bits.push('switched off');
        if (full && !bits.length) {
            const worn = parts.filter(x => x.st === 'ok' && x.def.life && x.p.used / x.def.life >= 0.6).map(x => x.def.name.toLowerCase());
            bits.push(worn.length ? `works; showing its age (${worn.join(', ')})` : 'in good working order');
        }
        const say = x => x.st === 'failed' ? `${x.def.name}: ${x.def.failure || 'failed'}` : x.st === 'failing' ? `${x.def.name}: ${x.def.symptom || 'badly worn'}, getting worse` : `${x.def.name}: ${x.def.symptom || 'due'}`;
        if (trouble.length) bits.push(`Problems: ${trouble.map(say).join('; ')}`);
        if (full) {
            const soon = parts.filter(x => x.st === 'soon').map(x => `${x.def.name.toLowerCase()} (${x.def.by === 'days' ? `${Math.round(x.def.life - x.p.used)} days` : x.def.by === 'miles' ? `${Math.round(x.def.life - x.p.used).toLocaleString('en-US')} mi` : `${round(x.def.life - x.p.used)} ${x.def.by}`} left)`);
            if (soon.length) bits.push(`Due soon: ${soon.join(', ')}`);
            const fixes = trouble.filter(x => x.def.fix).map(x => `${x.def.fix.work}: shop about ${money(x.def.fix.shopCents)}, by hand parts about ${money(x.def.fix.partsCents)}, ${x.def.fix.hours} h${x.def.fix.tools && x.def.fix.tools !== 'nothing' ? `, needs ${x.def.fix.tools}` : ''}`);
            if (fixes.length) bits.push(`Fixing it: ${fixes.join('; ')}`);
            if (g.notes) bits.push(g.notes);
        }
        const pl = it.holder?.type === 'place' ? s.places[it.holder.ref] : null;
        const where = pl ? ` (at ${pl.name}${pl.kind === 'parking' && s.places[pl.parent] ? `, ${s.places[pl.parent].name}` : ''})` : '';
        // Two things with one name (two smartphones) are told apart by whose they are.
        const twin = Object.values(s.items).some(x => x !== it && x.gear && x.name === it.name);
        const label = twin && s.characters[it.owner] ? `${s.characters[it.owner].name.split(' ')[0]}'s ${it.name.toLowerCase()}` : it.name;
        if (bits.length) out.push(`- ${label}${where}: ${bits.join('. ')}`);
    }
    return out;
}
/** Skills worth naming in the scene: the ones its gear needs, and any the text mentions. */
export function skillLines(s, recentText = '') {
    const out = [];
    // A skill is worth naming when the scene is about gear or a job that needs it.
    const needed = new Set([
        ...Object.values(s.gearDefs ?? {}).filter(d => gearTalked(d, recentText)).flatMap(d => d.parts.map(p => p.fix?.skill && skillMeter(p.fix.skill)).filter(Boolean)),
        ...Object.values(s.taskDefs ?? {}).filter(t => taskTalked(t, recentText)).map(t => skillMeter(t.skill)),
    ]);
    const defs = Object.values(s.meterDefs ?? {}).filter(d => d.id.startsWith('skill-'));
    for (const c of Object.values(s.characters ?? {})) {
        const shown = defs.filter(d => typeof s.meters?.[c.id]?.[d.id] === 'number' && (
            needed.has(d.id) ||
            (d.id.length > 8 && new RegExp(`\\b${d.name.replace(/^Skill:\s*/i, '').replace(/[^\w ]/g, '').trim()}`, 'i').test(recentText))));
        if (!shown.length) continue;
        const note = id => s.skillLog?.[c.id]?.[id]?.note;
        out.push(`- ${c.name.split(' ')[0]}: ${shown.map(d => { const v = s.meters[c.id][d.id]; return `${d.name.replace(/^Skill:\s*/i, '')} ${skillBand(v)} (${Math.round(v)}/100)${note(d.id) ? `, ${note(d.id)}` : ''}`; }).join('; ')}`);
    }
    return out;
}
/** Travel times from here to the places the recent text names. */
export function tripLines(s, recentText = '') {
    if (!s.travelMap || !GEAR_WORDS.test(recentText)) return [];
    const from = s.scene?.location;
    const car = Object.values(s.items ?? {}).find(i => profileOf(s, i)?.economy && i.holder?.type === 'place' && mapPoint(s, i.holder.ref)?.id === mapPoint(s, from)?.id);
    const low = recentText.toLowerCase();
    const named = Object.values(s.places).filter(p => p.id !== from && p.name.length > 3 && low.includes(p.name.toLowerCase())).slice(0, 4);
    return named.map(p => {
        const c = car ? tripEstimate(s, from, p.id, 'car', car) : null;
        const b = tripEstimate(s, from, p.id, 'bus'), w = tripEstimate(s, from, p.id, 'walk');
        if (!b) return null;
        return `- To ${p.name}: ${b.miles} mi${c ? `; by ${car.name} about ${c.minutes} min` : ''}; bus about ${b.minutes} min; walking about ${w.minutes} min${b.rush ? ' (rush hour)' : ''}`;
    }).filter(Boolean);
}

/** Jobs the scene is about: who could do them and how it would go right now; and recent results. */
export function taskLines(s, recentText = '') {
    const out = [];
    const here = Object.values(s.characters ?? {}).filter(c => c.location && c.location === s.scene?.location);
    const money = c => `$${Math.round(c / 100)}`;
    for (const t of Object.values(s.taskDefs ?? {}).filter(t => taskTalked(t, recentText)).slice(0, 4)) {
        // v0.99.91: only people whose skill is known. Someone with no level on record was shown as
        // "none (0/100): it goes wrong", so a woman who cooks every day was told to burn a quick meal.
        const who = here.filter(c => typeof s.meters?.[c.id]?.[skillMeter(t.skill)] === 'number').map(c => {
            const v = skillLevel(s, c.id, t.skill), r = taskRoll(s, t, c.id);
            return `${c.name.split(' ')[0]} (${t.skill} ${skillBand(v)}, ${Math.round(v)}/100): if tried now, ${r === 'good' ? (t.good || 'it goes right') : `it goes wrong: ${t.botched || 'it needs another go'}`}`;
        });
        const facts = [`difficulty ${t.difficulty}/100`, `about ${t.hours} h`, t.tools && t.tools !== 'nothing' ? `needs ${t.tools}` : '', t.partsCents ? `parts about ${money(t.partsCents)}` : '', t.shopCents ? `a shop charges about ${money(t.shopCents)}` : ''].filter(Boolean).join(', ');
        out.push(`- ${t.name} (${facts})${who.length ? `. ${who.join('. ')}` : ''}`);
    }
    const day = 1440;
    for (const x of (s.taskLog ?? []).slice(-6)) {
        const t = s.taskDefs?.[x.task];
        if (!t || diffMinutes(x.at, s.clock.now) > day) continue;
        out.push(`- Earlier: ${x.who === 'shop' ? 'a shop' : s.characters[x.who]?.name.split(' ')[0]} did "${t.name}": ${x.result === 'good' ? t.good || 'it went right' : t.botched || 'it went wrong'}`);
    }
    return out;
}
