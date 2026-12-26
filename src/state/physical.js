// Physical presence: structured body measurements, relative positions, timed
// contacts, clothing coverage by body zone, room light, sight ("seeing is
// knowing"), touch ("feeling is knowing"), and derived physical notes such as
// grip fit, hug height and thigh room. Everything here is deterministic, so it
// replays identically on swipes and edits.
//
// Geometry is approximate (round cross-sections, landmark heights as fractions
// of standing height). It is meant for prose, not for engineering.

import { addMinutes, diffMinutes } from '../clock.js';
import { charId, fail, itemId, newId, placeId, playerId } from './model.js';
import { fluidNotes, justReleased, wetText } from './fluids.js';
import { anatomyOf } from './acts.js';

const MM = 25.4;

// ---------- measurements ----------
const LEN = { mm: 1, cm: 10, m: 1000, in: MM, ft: 12 * MM };
const MASS = { kg: 1, lb: 0.45359237 };

/** Known body fields. Lengths are stored in mm, weight in kg. */
export const BODY_FIELDS = {
    height: 'length', weight: 'mass',
    chest: 'length', bust: 'length', underbust: 'length', waist: 'length', hips: 'length', thigh: 'length', arm: 'length', inseam: 'length',
    handLength: 'length', palmWidth: 'length', fingerLoop: 'length', thighWidth: 'length', thighDepth: 'length',
    flaccidLength: 'length', flaccidCirc: 'length', erectLength: 'length', erectCirc: 'length',
};
export const BODY_LABELS = {
    height: 'Height', weight: 'Weight', chest: 'Chest', bust: 'Bust', underbust: 'Underbust', waist: 'Waist', hips: 'Hips',
    thigh: 'Thigh (around)', arm: 'Arm (around)', inseam: 'Inseam', handLength: 'Hand length', palmWidth: 'Palm width',
    fingerLoop: 'Finger loop (grip circle)', thighWidth: 'Thigh width', thighDepth: 'Thigh depth',
    flaccidLength: 'Penis length (soft)', flaccidCirc: 'Penis girth (soft)', erectLength: 'Penis length (erect)', erectCirc: 'Penis girth (erect)',
};

export function toBase(field, value, unit) {
    const dim = BODY_FIELDS[field];
    if (!dim) fail(`Unknown body field "${field}" (known: ${Object.keys(BODY_FIELDS).join(', ')})`);
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0 || n > 1e5) fail(`${field} must be a positive number`);
    const table = dim === 'mass' ? MASS : LEN;
    const u = unit ?? (dim === 'mass' ? 'kg' : 'mm');
    if (!table[u]) fail(`${field}: unit must be one of ${Object.keys(table).join(', ')}`);
    return n * table[u];
}
/** "5 in", "2.5 in", "18 in". Half-inch steps below two feet. */
export function fmtIn(mm) {
    const i = Math.abs(mm) / MM;
    if (i >= 24) return `${Math.round(i)} in`;
    return `${Math.max(0.5, Math.round(i * 2) / 2)} in`;
}
export const bodyOf = (s, id) => s.bodies?.[id] ?? {};
const nm = (s, id) => (s.characters[id]?.name ?? id).split(' ')[0];

/** Is this character aroused enough to be erect (campaign-configurable meter)? */
export function isErect(s, id) {
    const cfg = s.physical ?? {};
    return (s.meters[id]?.[cfg.erectMeter ?? 'arousal'] ?? 0) >= (cfg.erectAt ?? 50);
}

// ---------- positions ----------
export const POSES = ['standing', 'walking', 'seated', 'seated upright', 'reclining', 'lying down', 'kneeling', 'crouching', 'leaning forward', 'on all fours', 'straddling'];
export const LEGS = ['crossed', 'uncrossed', 'tucked', 'spread'];
export const FACING = ['toward', 'away', 'side-on'];
export const DISTANCE = ['touching', 'close', 'near', 'apart', 'across the room'];

/** Pose from the structured position, else guessed from the free-text posture. */
export function poseOf(c) {
    if (c?.position?.pose) return c.position.pose;
    const t = String(c?.posture ?? '').toLowerCase();
    if (/\b(walk|pac(e|ing)|strid)/.test(t)) return 'walking';
    if (/\bstraddl/.test(t)) return 'straddling';
    if (/\b(lying|lies|lay|sprawl)/.test(t)) return 'lying down';
    if (/\b(reclin|lounging|leaning back|leans back)/.test(t)) return 'reclining';
    if (/\bkneel/.test(t)) return 'kneeling';
    if (/\b(sit|sits|sitting|seated|cross-legged|perched|curled up)/.test(t)) return 'seated';
    if (/\b(stand|standing|stands)/.test(t)) return 'standing';
    return null;
}
const SEATED = new Set(['seated', 'seated upright', 'reclining', 'straddling']);
const UPRIGHT = new Set(['standing', 'walking']);

// ---------- contacts ----------
// a = the one doing it: whose hand it is, who sits on the lap, who starts the hug.
export const CONTACT_KINDS = {
    hug: 5, kiss: 3, 'hold-hands': 20, 'hand-waist': 15, 'hand-breast': 10, 'hand-penis': 15,
    lap: 60, 'side-by-side': 120, cuddle: 90, touch: 10, oral: 10, intercourse: 15, 'hand-pussy': 10,
};
// Only hands (and a lap) learn by touch; a hug through clothes teaches nothing new.
const TOUCH_ZONES = { 'hand-penis': ['hips'], 'hand-pussy': ['hips'], 'hand-breast': ['chest'], 'hand-waist': ['waist'], lap: ['legs'], oral: ['hips'], intercourse: ['hips'] };
const VISUAL_ONLY = /pigment|colou?r|tattoo|artwork|freckle|skin tone|areola|eye/i;
const contactKey = (a, b, kind) => `${[a, b].sort().join('+')}:${kind}`;

export function expireContacts(s, to) {
    for (const [k, c] of Object.entries(s.contacts ?? {})) if (diffMinutes(c.until, to) >= 0) delete s.contacts[k];
    // Acts (state/acts.js) run out the same way.
    for (const [k, x] of Object.entries(s.acts ?? {})) if (diffMinutes(x.until, to) >= 0) delete s.acts[k];
}

// ---------- clothing coverage ----------
export const ZONES = ['head', 'chest', 'waist', 'hips', 'back', 'arms', 'hands', 'legs', 'feet'];
const COVER_RULES = [
    [/\b(robe|kimono|dressing gown|housecoat)\b/, ['chest', 'waist', 'hips', 'back', 'arms', 'legs']],
    [/\btowel\b/, ['chest', 'waist', 'hips']],
    [/\b(dress|sundress|gown|nightgown|nightie|chemise|babydoll)\b/, ['chest', 'waist', 'hips', 'back']],
    [/\b(bra|bralette|bikini top|pasties|sports bra|bustier|corset)\b/, ['chest']],
    [/\b(briefs?|panties|panty|thong|g-string|underwear|boxers?|knickers|bikini bottoms?|trunks)\b/, ['hips']],
    [/\b(hoodie|sweater|sweatshirt|cardigan|jacket|coat|long-sleeve|long sleeve|flannel)\b/, ['chest', 'waist', 'back', 'arms']],
    [/\b(t-shirt|tee|shirt|top|blouse|tank|camisole|crewneck|polo|crop top)\b/, ['chest', 'waist', 'back']],
    [/\b(joggers|pants|jeans|trousers|leggings|sweatpants|slacks|overalls)\b/, ['hips', 'legs']],
    [/\bshorts\b/, ['hips']],
    [/\b(skirt|miniskirt)\b/, ['hips']],
    [/\b(stockings|thigh-highs|tights|pantyhose)\b/, ['legs']],
    [/\b(socks?|shoes?|boots?|sneakers|slippers|heels|sandals)\b/, ['feet']],
    [/\bgloves?\b/, ['hands']],
    [/\b(hat|cap|beanie|hood)\b/, ['head']],
];
const SHEER = /\b(lace|lacy|chiffon|mesh|sheer|tulle|fishnet|organza|see-through)\b/;
const FRONT = new Set(['chest', 'waist', 'hips']);
const INTIMATE = new Set(['chest', 'hips']);

/** Zones an item covers and how. Explicit fields (wear.set) beat name-based guesses. */
export function coverage(item) {
    const name = `${item.name} ${item.kind ?? ''}`.toLowerCase();
    let zones = item.covers;
    if (!Array.isArray(zones)) zones = COVER_RULES.find(([re]) => re.test(name))?.[1] ?? [];
    // Explicit sheer = see-through. Guessed from the fabric (lace, chiffon) = thin: shapes show, intimate details do not.
    const sheer = item.sheer ?? false;
    const thin = !sheer && item.sheer !== false && SHEER.test(name);
    const open = item.open ?? /\b(open|untied|unbuttoned|unzipped)\b/.test(`${item.condition ?? ''}`.toLowerCase());
    return { zones: open ? zones.filter(z => !FRONT.has(z)) : zones, sheer, thin, open };
}

const RANK = { bare: 0, sheer: 1, thin: 2, covered: 3 };
/** Per zone: 'covered' | 'thin' | 'sheer' | 'bare'. The most covering layer wins. null when no worn clothing is tracked (unknown). */
// Known to be naked for this long; after that, with nothing tracked as worn, clothing is
// unknown again (people get dressed off the page, and the tracker misses some of it).
export const NUDE_HOURS = 4;
export function nudeNow(s, who) {
    const b = s.bodies?.[who];
    return !!b?.nude && (!b.nudeAt || diffMinutes(b.nudeAt, s.clock.now) <= NUDE_HOURS * 60);
}
export function exposure(s, who) {
    const worn = Object.values(s.items).filter(it => it.holder?.type === 'worn' && it.holder.ref === who);
    // Jewelry covers nothing: with only that tracked, clothing is as unknown as with nothing.
    if (!worn.some(it => coverage(it).zones.length) && !nudeNow(s, who) && !/\b(naked|nude)\b/i.test(s.characters[who]?.appearance ?? '')) return null;
    const out = Object.fromEntries(ZONES.map(z => [z, 'bare']));
    for (const it of worn) {
        const c = coverage(it);
        const level = c.sheer ? 'sheer' : c.thin ? 'thin' : 'covered';
        for (const z of c.zones) if (RANK[level] > RANK[out[z]]) out[z] = level;
    }
    return out;
}

/** Which zone a body fact is about, from its text. Campaigns can set `zone` explicitly instead. */
export function factZone(text) {
    const t = String(text).toLowerCase();
    // v0.99.91: and the piercings and words the story uses ("a Prince Albert … beneath the glans", "the top of her pussy").
    if (/genital|penis|erect|flaccid|circumcis|pubic|vulva|labia|clit|christina|groin|foreskin|testic|scrot|glans|urethr|prince albert|ampallang|apadravya|frenum|guiche|hafada|dydoe|lorum|fourchette|\bintimate\b|\bhood\b|\bvch\b|\bhch\b|\bpussy\b|\bcock\b|\bdick\b/.test(t)) return 'hips';
    if (/bust|breast|nipple|areola|underbust/.test(t)) return 'chest';
    if (/navel|belly|abdomen|stomach/.test(t)) return 'waist';
    if (/buttock|lower back|shoulder blade/.test(t)) return 'back';
    if (/thigh|\bleg|knee|calf/.test(t)) return 'legs';
    if (/sleeve|forearm|\barm\b|bicep/.test(t)) return 'arms';
    return null;
}

export function lightAt(s, place) {
    // v0.98.13: a light the story turned on or off (lightNow) holds for that visit; the campaign's (light) always.
    for (let p = place; p; p = s.places[p]?.parent) { const l = s.places[p]?.lightNow ?? s.places[p]?.light; if (l) return l; }
    return 'lit';
}

/** The scene moved: lights switched during visits to rooms it left go back to each room's own. */
export function resetVisitLights(s, to) {
    const keep = new Set();
    for (let p = to; p && !keep.has(p); p = s.places[p]?.parent) keep.add(p);
    for (const [id, p] of Object.entries(s.places ?? {})) if (p.lightNow && !keep.has(id)) delete p.lightNow;
}

/** Can `viewer` see `target`'s `zone` ('any' = whenever they share a room that is not dark)? */
export function canSee(s, viewer, target, zone) {
    const a = s.characters[viewer], b = s.characters[target];
    if (!a || !b || viewer === target || !a.location || a.location !== b.location) return false;
    const light = lightAt(s, a.location);
    if (light === 'dark') return false;
    if (zone === 'any') return true;
    const p = b.position;
    // Turned away hides the front, except the hips of someone lying with legs drawn up or
    // apart, bent forward, or on all fours: from behind, those show between the thighs.
    const behind = zone === 'hips' && (p?.legs === 'spread' || ['on all fours', 'leaning forward'].includes(p?.pose) || (p?.pose === 'lying down' && p?.legs === 'tucked'));
    if (p?.to === viewer && p.facing === 'away' && FRONT.has(zone) && !behind) return false;
    if (p?.to === viewer && p.facing === 'toward' && zone === 'back') return false;
    const ex = exposure(s, target);
    if (!ex) return false;
    return ex[zone] === 'bare' || (light === 'lit' && (ex[zone] === 'sheer' || (ex[zone] === 'thin' && !INTIMATE.has(zone))));
}

/**
 * v0.99.91: whose body a body fact is about. Facts from a profile or the tracker often have no \`about\`
 * but start with the person's name ("Sam Carter — Piercings and locations: …"); without this they
 * never showed in view, so a Prince Albert or a new Christina went unmentioned in sex scenes.
 */
export function bodyOwner(s, f) {
    if (f.about) return f.about;
    const m = /^([^—:\n]{1,60}?)\s+—\s/.exec(String(f.text ?? ''));
    if (!m) return null;
    const name = m[1].trim().toLowerCase();
    const hits = Object.values(s.characters ?? {}).filter(c => { const n = String(c.name ?? '').toLowerCase(); return n === name || n.split(' ')[0] === name; });
    return hits.length === 1 ? hits[0].id : null;
}

function factShowsNow(s, f) {
    if (/\berect/i.test(f.text)) return isErect(s, bodyOwner(s, f));
    if (/\bflaccid/i.test(f.text)) return !isErect(s, bodyOwner(s, f));
    return true;
}

function remember(s, who, factId, how) {
    (s.noticed ??= []).push({ who, fact: factId, how, at: s.clock.now });
    if (s.noticed.length > 30) s.noticed.splice(0, s.noticed.length - 30);
}

/** Seeing is knowing: reveal body facts someone can now plainly see. Returns how many. */
export function sightPass(s) {
    let n = 0;
    const chars = Object.keys(s.characters);
    for (const f of Object.values(s.facts)) {
        const who = f.tags?.includes('body') ? bodyOwner(s, f) : null;
        if (!who || f.tags.includes('told') || f.knownBy.includes('all')) continue;
        const zone = f.zone ?? factZone(f.text);
        if (!zone || !factShowsNow(s, f)) continue;
        for (const v of chars) {
            if (f.knownBy.includes(v) || !canSee(s, v, who, zone)) continue;
            f.knownBy.push(v);
            remember(s, v, f.id, 'sees');
            n++;
        }
    }
    return n;
}

/** Feeling is knowing: touching a zone reveals what is there (except things one can only be told). */
function touchReveal(s, actor, target, zones) {
    for (const f of Object.values(s.facts)) {
        if (!f.tags?.includes('body') || bodyOwner(s, f) !== target || f.tags.includes('told') || f.knownBy.includes('all') || f.knownBy.includes(actor)) continue;
        if (!zones.includes(f.zone ?? factZone(f.text)) || !factShowsNow(s, f) || VISUAL_ONLY.test(f.text)) continue;
        f.knownBy.push(actor);
        remember(s, actor, f.id, 'feels');
    }
}

/** After each turn: contacts and facing need both people in the same place; then the sight pass. */
export function physicalPass(s) {
    for (const [k, c] of Object.entries(s.contacts ?? {})) {
        const A = s.characters[c.a], B = s.characters[c.b];
        if (!A || !B || !A.location || A.location !== B.location) { delete s.contacts[k]; continue; }
        // v0.99.91: moving to another room ends a touch, unless it is held hands, which go along.
        // Two people who walked from the bed to the shower stayed "sitting pressed side by side".
        c.place ??= A.location;
        if (c.place !== A.location && c.kind !== 'hold-hands') delete s.contacts[k];
    }
    for (const [k, x] of Object.entries(s.acts ?? {})) {
        const A = s.characters[x.a], B = s.characters[x.b];
        if (!A || !B || !A.location || A.location !== B.location) delete s.acts[k];
    }
    for (const c of Object.values(s.characters)) {
        const p = c.position;
        if (p?.to && s.characters[p.to]?.location !== c.location) {
            delete p.to; delete p.facing; delete p.distance;
        }
    }
    return sightPass(s);
}

// Contact that needs the hips bare: oral (b is whose genitals), intercourse (both).
const BARES = { oral: 'b', intercourse: 'both' };
/** Take off or open whatever covers someone's hips. Returns the names taken off. */
export function bareHips(s, who) {
    const off = [];
    const where = s.characters[who]?.location;
    for (const it of Object.values(s.items)) {
        if (it.holder?.type !== 'worn' || it.holder.ref !== who || !coverage(it).zones.includes('hips')) continue;
        if (['robe', 'dress', 'outer', 'top'].includes(layerOf(it))) { it.open = true; continue; }
        it.holder = where ? { type: 'place', ref: where } : { type: 'nowhere', ref: null };
        it.movedAt = s.clock.now;
        delete it.picked;
        off.push(it.name);
    }
    if (off.length) (s.autoUndress ??= []).push({ who, items: off, at: s.clock.now });
    if (s.autoUndress?.length > 20) s.autoUndress.splice(0, s.autoUndress.length - 20);
    return off;
}

// ---------- outfit changes ----------
// Which slot a garment fills. Putting on a new one in the same slot takes the old one off,
// and dressing takes off a towel. Only for automatic tracking (hand edits may layer freely).
const LAYERS = [
    ['towel', /\btowel\b/],
    ['robe', /\b(robe|kimono|dressing gown|housecoat)\b/],
    ['garter', /\bgarter/],
    ['bra', /\b(bra|bralette|bikini top|sports bra|bustier|corset)\b/],
    ['under', /\b(briefs?|panties|panty|thong|g-string|underwear|boxers?|knickers|bikini bottoms?|trunks)\b/],
    ['dress', /\b(dress|sundress|gown|nightgown|nightie|chemise|babydoll)\b/],
    ['outer', /\b(hoodie|sweater|sweatshirt|cardigan|jacket|coat|windbreaker|parka|blazer)\b/],
    ['top', /\b(t-shirt|tee|shirt|top|blouse|tank|camisole|crewneck|polo)\b/],
    ['bottom', /\b(joggers|pants|jeans|trousers|leggings|sweatpants|slacks|overalls|shorts|skirt|miniskirt)\b/],
    ['legwear', /\b(stockings|thigh-highs|tights|pantyhose)\b/],
    ['shoes', /\b(shoes?|boots?|sneakers|slippers|heels|sandals|loafers)\b/],
    ['socks', /\bsocks?\b/],
];
export function layerOf(item) {
    const name = String(item?.name ?? '').toLowerCase();
    return LAYERS.find(([, re]) => re.test(name))?.[0] ?? null;
}
/** `who` just put on `itemId`: take off what it replaces. Returns the names taken off. */
export function dressOver(s, who, itemId) {
    const layer = layerOf(s.items[itemId]);
    if (!layer) return [];
    const off = [];
    const where = s.characters[who]?.location;
    for (const it of Object.values(s.items)) {
        if (it.id === itemId || it.holder?.type !== 'worn' || it.holder.ref !== who) continue;
        const l = layerOf(it);
        const clash = l === layer || (l === 'towel' && !['shoes', 'socks', 'robe'].includes(layer));
        if (!clash) continue;
        // v0.99.37: a picked piece the story never showed goes back where it came from (or away).
        if (it.picked) { if (it.picked.from) { it.holder = it.picked.from; delete it.movedAt; delete it.picked; } else delete s.items[it.id]; continue; }
        it.holder = where ? { type: 'place', ref: where } : { type: 'nowhere', ref: null };
        it.movedAt = s.clock.now;
        off.push(it.name);
    }
    return off;
}

// ---------- body details in view ----------
// Sizes of the torso are not something anyone sees at a glance.
const NOT_SEEN = /\b(chest|hip|waist|bust|underbust|thigh|arm|hand|palm|finger)\b[^:]{0,12}\b(circumference|measurement|width|length|loop)\b|\bhand length\b/i;
const short = t => String(t).replace(/^[^—:]{0,60}—\s*/, '');
// A bare measurement ("Natural waist: 34 in") is not something one sees; sizes of a penis are.
const JUST_SIZE = /:\s*(about\s*)?[\d.,]+\s*(in|inches|cm|mm|ft|lb|lbs|kg)\.?\s*$/i;
const seenSize = t => /\b(erect|flaccid)\b/i.test(t);

/**
 * What of each present person's body is plainly in view of someone else there, or under
 * someone's hand: the body facts and zoned traits (piercings, grooming, marks of birth)
 * for each bare zone. Shown for as long as it stays in view, not just the first time.
 */
/** Body details of `t` in `zones`, most intimate first: [{z, t}]. */
function detailBits(s, t, zones) {
    const bits = [];
    const clip = x => (x.length > 170 ? `${x.slice(0, 170)}…` : x);
    for (const f of Object.values(s.facts)) {
        if (!f.tags?.includes('body') || bodyOwner(s, f) !== t.id || f.tags.includes('told') || f.tags.includes('learned')) continue;
        const z = f.zone ?? factZone(f.text);
        if (!z || !zones.has(z) || !factShowsNow(s, f) || NOT_SEEN.test(f.text) || (JUST_SIZE.test(f.text) && !seenSize(f.text))) continue;
        bits.push({ z, t: clip(short(f.text)) });
    }
    for (const [group, vals] of Object.entries(s.traits?.[t.id] ?? {})) {
        for (const [name, v] of Object.entries(vals)) if (v.zone && zones.has(v.zone)) bits.push({ z: v.zone, t: clip(`${group} (${name}): ${v.value}`) });
    }
    const ORDER = ['hips', 'chest', 'waist', 'legs', 'back', 'arms', 'head', 'hands', 'feet'];
    // v0.99.91: in each zone, jewelry and marks first and sizes last, so a cut-short line keeps what is
    // most telling; a profile's "no distinguishing marks" gives way to a piercing or mark in that zone.
    const MARK = /pierc|jewel|barbell|ring-top|\bstud\b|tattoo|scar\b|birthmark/i;
    const NONE = /\bno (additional )?(distinguishing marks|piercings?|tattoos?)\b/i;
    const rank = b => (NONE.test(b.t) ? 3 : MARK.test(b.t) ? 0 : /\b(length|circumference|girth)\b/i.test(b.t) ? 2 : 1);
    const marked = new Set(bits.filter(b => MARK.test(b.t) && !NONE.test(b.t)).map(b => b.z));
    return bits.filter(b => !(NONE.test(b.t) && marked.has(b.z))).sort((a, b) => ORDER.indexOf(a.z) - ORDER.indexOf(b.z) || rank(a) - rank(b));
}

export function inViewLines(s, extra = []) {
    const loc = s.scene.location;
    if (!loc) return [];
    const here = Object.values(s.characters).filter(c => c.location === loc);
    const ids = new Set(here.map(c => c.id));
    const out = [];
    for (const t of here) {
        const others = here.filter(v => v.id !== t.id);
        if (!others.length) continue;
        const zones = new Set(['chest', 'waist', 'hips', 'back', 'legs'].filter(z => others.some(v => canSee(s, v.id, t.id, z))));
        // v0.98.13: and touches the player's newest message is making (anticipated, this reply only).
        for (const c of [...Object.values(s.contacts ?? {}), ...extra]) if (c.b === t.id && ids.has(c.a)) for (const z of TOUCH_ZONES[c.kind] ?? []) zones.add(z);
        if (!zones.size) continue;
        // The most intimate first, so a long list loses the least telling details.
        const bits = detailBits(s, t, zones);
        if (!bits.length) continue;
        const text = [...new Set(bits.map(x => x.t))].join('; ');
        out.push(`${nm(s, t.id)} (${[...zones].join(', ')} in view): ${text.length > 900 ? `${text.slice(0, 900)}…` : text}`);
    }
    return out;
}

// ---------- derived notes ----------
const nearest = (v, marks) => marks.reduce((b, m) => (Math.abs(m[0] - v) < Math.abs(b[0] - v) ? m : b));
// Landmark heights as a fraction of standing height (standard adult proportions).
const FACE_MARKS = [[0.815, 'collarbone'], [0.845, 'throat'], [0.87, 'chin'], [0.89, 'mouth'], [0.915, 'nose'], [0.936, 'eyes']];
const HUG_MARKS = [[0.79, 'chest'], [0.82, 'shoulder'], [0.86, 'neck'], [0.89, 'jaw']];
const TORSO_MARKS = [[0.8, 'collarbone'], [0.74, 'upper chest'], [0.69, 'lower chest'], [0.62, 'stomach']];
const FRACTION = r => r >= 0.95 ? 'about the same as' : r >= 0.85 ? 'nearly' : r >= 0.7 ? 'about three-quarters of' : r >= 0.6 ? 'about two-thirds of' : r >= 0.45 ? 'about half of' : 'well under half of';

function heightNote(s, a, b) {
    const ha = bodyOf(s, a).height, hb = bodyOf(s, b).height;
    if (!ha || !hb) return null;
    if (Math.abs(ha - hb) < 25) return `${nm(s, a)} and ${nm(s, b)} stand about eye to eye`;
    const [t, sh] = ha > hb ? [a, b] : [b, a];
    const T = Math.max(ha, hb), S = Math.min(ha, hb);
    const mark = nearest((S * 0.936) / T, FACE_MARKS)[1];
    return `${nm(s, t)} is about ${fmtIn(T - S)} taller than ${nm(s, sh)}; standing close, ${nm(s, sh)}'s eyes are level with ${nm(s, t)}'s ${mark}${mark === 'eyes' ? '' : `, so ${nm(s, sh)} looks up to meet ${nm(s, t)}'s eyes`}`;
}

function gripNote(s, a, b) {
    const A = bodyOf(s, a), B = bodyOf(s, b);
    const erect = isErect(s, b);
    const girth = erect ? B.erectCirc : B.flaccidCirc, len = erect ? B.erectLength : B.flaccidLength;
    if (!girth || !A.fingerLoop) return null;
    const what = erect ? `${nm(s, b)}'s erection` : `${nm(s, b)}'s soft penis`;
    const gap = A.fingerLoop - girth;
    let out = gap < 0 ? `${nm(s, a)}'s fingers do not meet around ${what} (about ${fmtIn(-gap)} short)`
        : gap < 15 ? `${nm(s, a)}'s thumb and fingers only just meet around ${what}`
            : `${nm(s, a)}'s hand closes easily around ${what}`;
    if (len && A.palmWidth) {
        const one = len - A.palmWidth, two = len - 2 * A.palmWidth;
        out += one <= 10 ? '; one hand covers its length'
            : two <= 10 ? `; about ${fmtIn(one)} shows past one fist, and two hands cover it`
                : `; about ${fmtIn(one)} shows past one fist and about ${fmtIn(two)} past two stacked fists`;
    }
    return out;
}

const bustDepth = B => (B.bust && B.underbust ? B.bust - B.underbust : null);

function hugNotes(s, a, b) {
    const out = [];
    const ha = bodyOf(s, a).height, hb = bodyOf(s, b).height;
    if (ha && hb && Math.abs(ha - hb) >= 25) {
        const [t, sh] = ha > hb ? [a, b] : [b, a];
        const mark = nearest((Math.min(ha, hb) * 0.91) / Math.max(ha, hb), HUG_MARKS)[1];
        out.push(`in the hug ${nm(s, sh)}'s cheek comes to ${nm(s, t)}'s ${mark}`);
    }
    for (const [x, y] of [[a, b], [b, a]]) {
        const X = bodyOf(s, x), Y = bodyOf(s, y);
        const d = bustDepth(X);
        if (!d || d < 75) continue;
        const spot = X.height && Y.height ? nearest((X.height * 0.72) / Y.height, TORSO_MARKS)[1] : 'chest';
        const ex = exposure(s, x), ey = exposure(s, y);
        const skin = ex?.chest === 'bare' && ey?.chest === 'bare' ? ', skin to skin' : ['sheer', 'thin'].includes(ex?.chest) ? ', through thin fabric' : '';
        out.push(`${nm(s, x)}'s ${d >= 125 ? 'large, full' : 'full'} breasts press into ${nm(s, y)}'s ${spot} before the rest of ${nm(s, x)} does${skin}`);
    }
    return out;
}

function kissNote(s, a, b) {
    if (!UPRIGHT.has(poseOf(s.characters[a])) || !UPRIGHT.has(poseOf(s.characters[b]))) return null;
    const ha = bodyOf(s, a).height, hb = bodyOf(s, b).height;
    if (!ha || !hb || Math.abs(ha - hb) < 75) return null;
    const [t, sh] = ha > hb ? [a, b] : [b, a];
    return Math.abs(ha - hb) >= 200
        ? `standing, ${nm(s, t)} has to bend well down to kiss ${nm(s, sh)}, or ${nm(s, sh)} rises on tiptoe`
        : `standing, ${nm(s, t)} dips down and ${nm(s, sh)} tips up to kiss`;
}

function handsNote(s, a, b) {
    const ha = bodyOf(s, a).handLength, hb = bodyOf(s, b).handLength;
    if (!ha || !hb) return null;
    if (Math.abs(ha - hb) < 8) return `${nm(s, a)}'s and ${nm(s, b)}'s hands are about the same size`;
    const [big, small] = ha > hb ? [a, b] : [b, a];
    return Math.abs(ha - hb) >= 25
        ? `${nm(s, big)}'s hand is much larger; ${nm(s, small)}'s hand disappears inside it`
        : `${nm(s, big)}'s hand is a little larger and wraps around ${nm(s, small)}'s`;
}

function waistNote(s, a, b) {
    const hand = bodyOf(s, a).handLength, waist = bodyOf(s, b).waist;
    if (!hand || !waist) return null;
    const r = (2 * hand) / waist;
    return `${nm(s, a)}'s two hands span ${r >= 0.85 ? 'nearly all the way around' : r >= 0.45 ? 'about half of' : 'only a small part of'} ${nm(s, b)}'s waist`;
}

function breastNote(s, a, b) {
    const d = bustDepth(bodyOf(s, b));
    if (!d) return null;
    return d >= 125 ? `${nm(s, b)}'s breast fills ${nm(s, a)}'s hand and spills past the fingers, heavy in the palm`
        : d >= 75 ? `${nm(s, b)}'s breast fills ${nm(s, a)}'s hand`
            : `${nm(s, b)}'s breast fits inside ${nm(s, a)}'s hand`;
}

function lapNotes(s, a, b) {
    const A = bodyOf(s, a), B = bodyOf(s, b);
    const out = [];
    if (A.weight && B.weight) {
        const r = A.weight / B.weight;
        out.push(r > 1.05 ? `${nm(s, a)} is heavier than ${nm(s, b)}; ${nm(s, b)} takes real weight across the thighs`
            : `${nm(s, a)} weighs ${FRACTION(r)} ${nm(s, b)}'s weight; ${nm(s, b)} feels it settle across the thighs`);
    }
    if (A.height && B.height) {
        const lift = A.height * 0.43 + 140 - B.height * 0.43; // seated eye height plus a thigh's thickness
        out.push(lift > 25 ? `on ${nm(s, b)}'s lap, ${nm(s, a)}'s eyes sit about ${fmtIn(lift)} above ${nm(s, b)}'s, so ${nm(s, b)} looks up`
            : lift < -25 ? `even on ${nm(s, b)}'s lap, ${nm(s, a)} sits a little lower than ${nm(s, b)}` : `on ${nm(s, b)}'s lap, they are eye to eye`);
    }
    if (poseOf(s.characters[a]) === 'straddling' && A.thigh && B.hips) {
        out.push(`straddling, ${nm(s, a)}'s knees spread about ${fmtIn((2 * A.thigh) / Math.PI + B.hips / Math.PI)} apart around ${nm(s, b)}'s hips`);
    }
    return out;
}

const tempF = s => {
    const m = String(s.clock.weather ?? '').match(/(-?\d+)\s*°?\s*F\b/i);
    return m ? Number(m[1]) : null;
};

/** Notes about one body on its own: thighs touching, room taken on a seat. */
function bodyNotes(s, id, sharing) {
    const B = bodyOf(s, id);
    const full = B.thigh >= 590 || (B.thigh && B.hips && B.thigh / B.hips >= 0.58);
    if (!full) return [];
    const out = [];
    const pose = poseOf(s.characters[id]);
    const ex = exposure(s, id);
    if (UPRIGHT.has(pose)) {
        const bare = ex?.legs === 'bare';
        const hot = (tempF(s) ?? 0) >= 75;
        out.push(`${nm(s, id)}'s full thighs touch when standing and brush together ${pose === 'walking' ? 'with each step' : 'when walking'}${bare ? ', skin on skin' : ''}${bare && hot ? '; in this heat they can chafe' : ''}`);
    } else if (SEATED.has(pose)) {
        const across = B.thighWidth ? 2 * B.thighWidth * 1.15 : ((2 * B.thigh) / Math.PI) * 1.15;
        out.push(`seated, ${nm(s, id)}'s thighs spread and soften across about ${fmtIn(across)} of the seat, more room than ${nm(s, id)}'s frame suggests`);
        for (const o of sharing) out.push(`sharing the seat, ${nm(s, id)}'s thigh presses along ${nm(s, o)}'s`);
    }
    return out;
}

/** The notes one contact produces. */
export function contactNotes(s, c) {
    switch (c.kind) {
        case 'hand-penis': return [gripNote(s, c.a, c.b)];
        case 'hug': return hugNotes(s, c.a, c.b);
        case 'kiss': return [kissNote(s, c.a, c.b)];
        case 'hold-hands': return [handsNote(s, c.a, c.b)];
        case 'hand-waist': return [waistNote(s, c.a, c.b)];
        case 'hand-breast': return [breastNote(s, c.a, c.b)];
        case 'lap': return lapNotes(s, c.a, c.b);
        default: return [];
    }
}

export const CONTACT_TEXT = {
    hug: 'is hugging', kiss: 'is kissing', 'hold-hands': 'is holding hands with', 'hand-waist': 'has hands on the waist of', 'hand-breast': 'has a hand on the breast of',
    'hand-penis': 'has a hand around the penis of', 'hand-pussy': 'has fingers on the pussy of', oral: 'is going down on', intercourse: 'is having sex with', lap: 'is sitting on the lap of', 'side-by-side': 'is sitting pressed beside', cuddle: 'is cuddled up with', touch: 'is touching',
};

/**
 * Everything physical for the prompt: positions, what is uncovered, contact,
 * derived notes and first sightings. `extra` holds contacts anticipated from
 * the player's message (for this reply only, never stored).
 */
export function physicalLines(s, { extra = [] } = {}) {
    const loc = s.scene.location;
    const here = Object.values(s.characters).filter(c => loc && c.location === loc);
    const ids = new Set(here.map(c => c.id));
    const player = playerId(s);
    const others = here.filter(c => c.id !== player);
    const presence = [], notes = [];

    for (const c of here) {
        const p = c.position ?? {};
        const bits = [p.pose, p.legs && `legs ${p.legs}`,
            p.to && ids.has(p.to) && `${p.facing === 'away' ? 'turned away from' : p.facing === 'side-on' ? 'side-on to' : 'facing'} ${nm(s, p.to)}${p.distance ? ` (${p.distance})` : ''}`].filter(Boolean);
        const ex = exposure(s, c.id);
        if (ex) {
            const show = ['chest', 'waist', 'hips', 'back', 'legs'];
            const by = st => show.filter(z => ex[z] === st);
            if (by('bare').length) bits.push(`uncovered: ${by('bare').join(', ')}`);
            if (by('sheer').length) bits.push(`see-through fabric over: ${by('sheer').join(', ')}`);
            if (by('thin').length) bits.push(`only thin fabric over: ${by('thin').join(', ')}`);
            // Bare hips: say what the body has, so the reply cannot give someone parts they lack
            // (a mid-story character the story never described). Set by hand, what is absent is said too.
            if (ex.hips === 'bare' || ex.hips === 'sheer') {
                const has = anatomyOf(s, c.id), set = Array.isArray(bodyOf(s, c.id).anatomy);
                const lacks = set ? ['penis', 'vulva', 'breasts'].filter(x => !has?.has(x)) : [];
                if (has?.size) bits.push(`body has: ${[...has].join(', ')}${lacks.length ? ` (no ${lacks.join(', no ')})` : ''}`);
            }
        }
        if (bits.length) presence.push(`${c.name}: ${bits.join('; ')}`);
    }
    const light = loc ? lightAt(s, loc) : 'lit';
    if (light !== 'lit') presence.push(`Light: ${light}${light === 'dark' ? ' (nobody can see details)' : ' (fine details are hard to make out)'}`);

    const live = Object.values(s.contacts ?? {}).filter(c => ids.has(c.a) && ids.has(c.b));
    const have = new Set(live.map(c => contactKey(c.a, c.b, c.kind)));
    for (const c of live) presence.push(`Touching: ${nm(s, c.a)} ${CONTACT_TEXT[c.kind] ?? c.kind} ${nm(s, c.b)}`);
    // v0.68: the act and position they are in (state/acts.js), as recorded.
    const acts = Object.values(s.acts ?? {}).filter(x => ids.has(x.a) && ids.has(x.b));
    for (const x of acts) presence.push(`Doing: ${actLine(s, x)}`);
    const cand = [...live, ...extra.filter(c => ids.has(c.a) && ids.has(c.b) && !have.has(contactKey(c.a, c.b, c.kind))).map(c => ({ ...c, anticipated: true }))];
    for (const c of cand) {
        for (const line of contactNotes(s, c).filter(Boolean)) notes.push(c.anticipated ? `If this happens now: ${line}` : line);
    }

    // Standing together without a hug: the height difference matters.
    const standers = here.filter(c => UPRIGHT.has(poseOf(c)));
    if (standers.length >= 2 && !cand.some(c => c.kind === 'hug')) {
        const h = heightNote(s, standers[0].id, standers[1].id);
        if (h) notes.push(h);
    }
    // Bodies on their own. The player's body is described only if someone else is here to notice.
    for (const c of here) {
        if (c.id === player && !others.length) continue;
        const sharing = here.filter(o => o.id !== c.id && SEATED.has(poseOf(o)) && (
            live.some(k => k.kind === 'side-by-side' && [k.a, k.b].includes(c.id) && [k.a, k.b].includes(o.id))
            || (c.position?.to === o.id && c.position.distance === 'touching'))).map(o => o.id);
        notes.push(...bodyNotes(s, c.id, sharing));
    }
    // What someone saw or felt for the first time, within the last ten in-story minutes.
    const groups = new Map();
    for (const n of s.noticed ?? []) {
        const f = s.facts[n.fact];
        if (!ids.has(n.who) || !f || diffMinutes(n.at, s.clock.now) > 10) continue;
        const k = `${n.who}|${n.how}|${bodyOwner(s, f)}`;
        if (!groups.has(k)) groups.set(k, { n, items: [] });
        groups.get(k).items.push(f.text.replace(/^[^—]*—\s*/, ''));
    }
    const just = [...groups.values()].map(({ n, items }) => {
        const list = items.join('; ');
        return `${nm(s, n.who)} ${n.how === 'feels' ? 'feels' : 'sees'} for the first time (${nm(s, bodyOwner(s, s.facts[n.fact]))}): ${list.length > 400 ? `${list.slice(0, 400)}…` : list}`;
    });
    const intimate = cand.some(c => ['oral', 'intercourse', 'hand-penis', 'hand-pussy', 'hand-breast'].includes(c.kind));
    // v0.52.2: sex is starting: someone is touched while their hips are bare (or legs spread with only
    // thin fabric over them), or the player's message is plainly heading there. The explicit-writing note
    // then reaches the reply that starts it, not the one after.
    const touching = cand.some(c => c.kind !== 'foreplay' && c.kind !== 'side-by-side');
    const open = here.some(c => { const ex = exposure(s, c.id); return ex && (ex.hips === 'bare' || ex.hips === 'sheer' || (c.position?.legs === 'spread' && ex.hips === 'thin')); });
    const heading = !intimate && touching && (open || cand.some(c => c.kind === 'foreplay'));
    // Fluids and marks that just landed (last ten story minutes): the reply should show them.
    const scene = new Set([loc, ...Object.values(s.places).filter(p => p.parent === loc).map(p => p.id)]);
    const fresh = Object.values(s.marks ?? {}).filter(m => diffMinutes(m.at, s.clock.now) <= 10 && (
        (m.on.type === 'char' && ids.has(m.on.ref)) || (m.on.type === 'place' && scene.has(m.on.ref)) ||
        (m.on.type === 'item' && (s.items[m.on.ref]?.holder?.type !== 'place' || scene.has(s.items[m.on.ref]?.holder?.ref)))))
        .map(m => `${m.on.type === 'char' ? nm(s, m.on.ref) : m.on.type === 'item' ? s.items[m.on.ref]?.name : s.places[m.on.ref]?.name}: ${m.what}${m.where ? ` (${m.where})` : ''}${m.drops ? ` — ${wetText(s, m)}` : ''}`);
    // Amounts: what each person close to it would release now, and what just came out (from their profiles).
    const fluids = [...(intimate || heading ? fluidNotes(s, ids) : []), ...justReleased(s, ids)];
    return { presence, notes: [...new Set([...fluids, ...notes])].slice(0, 10), just, view: inViewLines(s, extra), intimate: intimate || heading || fresh.length > 0, heading, aftermath: !intimate && !heading && fresh.length > 0, fresh,
        kinds: [...new Set(cand.map(c => c.kind))], ids: [...ids], released: justReleased(s, ids).length > 0, acts };
}

// Who does what in each kind of act (state/acts.js FAMILIES; repeated here to keep imports one-way).
const ROLE_WORDS = { penetration: ['penetrating', 'receiving'], oral: ['mouth', 'receiving'], hands: ['hands', 'receiving'], breasts: ['breasts', 'receiving'], watch: ['touching themselves', 'watching'] };
/** "Sam (penetrating) and Robin (receiving): vaginal sex, reverse cowgirl; on the couch". */
export function actLine(s, x) {
    const r = ROLE_WORDS[x.family];
    const who = r ? `${nm(s, x.a)} (${r[0]}) and ${nm(s, x.b)} (${r[1]})` : `${nm(s, x.a)} and ${nm(s, x.b)}`;
    return `${who}: ${[x.label, x.position?.label].filter(Boolean).join(', ')}${x.mods?.length ? `; ${x.mods.map(m => m.label).join(', ')}` : ''}`;
}

export const STAGES = ['flirting', 'foreplay', 'sex', 'close', 'climax', 'afterglow'];
const CLOSE_AT = 90;
const WARM_AT = 30;

/**
 * v0.67: where an intimate scene stands, from what is tracked (contact now or implied by the
 * player's message, arousal, a release in the last ten minutes, fresh marks). Null when nothing
 * intimate is going on. Narration packs key their notes to it.
 */
// The player's message makes someone come now, or says someone is at the edge (negated forms do not count).
const ORGASM = /\b(?:cum(?:s|ming)?|com(?:e|es|ing)(?! (?:on|back|here|over|with|to|up|down|out|along|by|around|across|from|after|inside the|in(?:to)? the|and)\b)|orgasm\w*|climax\w*|finish(?:es|ing)?(?! (?:the|my|your|her|his|their|it|up|off)\b)|unload\w*|squirt\w*|gush(?:es|ing)?|(?:blow|blows|blowing|shoot|shoots|shooting|dump|dumps|dumping) (?:my|his|a|their) load)\b/i;
const EDGE = /\b(?:(?:i'?m|i am|she'?s|he'?s|they'?re|you'?re|getting|so|almost|really) close|on the edge|edg(?:e|es|ing) (?:me|her|him|them|you)|about to (?:cum|come))\b/i;
const NEGATED = /\b(?:not|never|don'?t|doesn'?t|didn'?t|won'?t|can'?t|always) (?:\w+ ){0,2}$/i;
function says(re, text) {
    const t = String(text ?? '');
    for (const m of t.matchAll(new RegExp(re.source, 'gi'))) if (!NEGATED.test(t.slice(Math.max(0, m.index - 40), m.index))) return true;
    return false;
}

// v0.67.1: someone touching themselves (no contact kind covers it). Counts only with someone's genitals bare.
const SELF = /\b(?:masturbat\w*|jerk\w* (?:off|myself|himself|herself|themselves|it)|strok\w* (?:my|his|her|their|your)(?:self| cock| dick| shaft)|strok\w* (?:myself|himself|herself|it)|finger\w* (?:myself|himself|herself|yourself|(?:my|her|your|their) (?:pussy|clit|ass))|rub\w* (?:my|her|his|your|their) (?:clit|pussy|cock|dick)|play\w* with (?:myself|himself|herself|yourself|(?:my|her|his|your) (?:clit|pussy|cock|dick))|touch\w* (?:myself|himself|herself|yourself|themselves))\b/i;
// Flirty or sexual intent in the player's message (bare anatomy words do not count: they are everyday talk too).
const FLIRT = /\b(?:sexy|horny|turn(?:s|ed|ing)? (?:me|you|her|him|them) on|kiss\w*|make out|making out|flirt\w*|teas(?:e|es|ed|ing)\b|seduc\w*|strip\w*|in the mood|wet for|hard for|fuck (?:me|you|her|him)|take (?:it|this) off|come to bed|bedroom eyes)\b/i;

export function sceneStage(s, phys, { playerMsg = '', recent = '' } = {}) {
    if (!phys) return null;
    const k = new Set(phys.kinds ?? []);
    const present = phys.ids ?? [];
    if (present.length < 2) return phys.aftermath ? 'afterglow' : null;
    const arousal = id => Number(s.meters?.[id]?.arousal ?? 0);
    const bare = present.some(id => { const ex = exposure(s, id); return ex && (ex.hips === 'bare' || ex.hips === 'sheer'); });
    // Masturbation, in the player's message or the reply before it, with someone's genitals bare or someone
    // clearly aroused (undressing is not always tracked): sex, for the stages. Talk about it alone is not.
    const self = (bare || present.some(id => arousal(id) >= 50)) && (SELF.test(playerMsg) || SELF.test(recent));
    // A recorded act says it outright: hands are foreplay, every other kind of act is sex.
    const acts = phys.acts ?? [];
    const sex = k.has('oral') || k.has('intercourse') || self || acts.some(x => x.family !== 'hands');
    const hands = k.has('hand-penis') || k.has('hand-breast') || acts.some(x => x.family === 'hands');
    // Climax is the reply in which someone comes: the player's message makes it happen. (A release
    // the tracker has recorded was written in the reply before: the scene goes on from there.)
    const inBed = sex || hands || phys.heading;
    if (inBed && says(ORGASM, playerMsg)) return 'climax';
    // Someone came within the hour (not pee: an arousal leak is not an orgasm) and contact is over:
    // the afterglow, unless they are still worked up for another round.
    // v0.70.2: past 20 minutes only while someone is known to be bare: once they have dressed, showered
    // or moved on (clothing the tracker never saw counts as moved on), an afterglow note would drag the
    // story back to the mess.
    const spent = new Set((s.fluidLog ?? []).filter(e => present.includes(e.who) && e.kind !== 'pee' && diffMinutes(e.at, s.clock.now) <= (bare ? 60 : 20)).map(e => e.who));
    const came = spent.size > 0;
    // Arousal is not lowered after an orgasm, so only those who have not come yet count as worked up.
    const hot = present.some(id => !spent.has(id) && arousal(id) >= 70);
    if (!sex && !hands && came) return hot ? 'foreplay' : 'afterglow';
    // Marks and no contact, but still worked up: a pause between acts, not the end.
    if (phys.aftermath) return present.some(id => arousal(id) >= 50) ? 'foreplay' : 'afterglow';
    if (inBed && (present.some(id => arousal(id) >= CLOSE_AT) || says(EDGE, playerMsg))) return 'close';
    if (sex) return 'sex';
    if (hands || phys.heading) return 'foreplay';
    // Flirting needs a flirting cue: a kiss, a lap, flirty words, or closeness while someone is
    // clearly worked up. A hug, a cuddle on the couch or arousal left over from earlier are not enough.
    if (k.has('kiss') || k.has('lap') || says(FLIRT, playerMsg)) return 'flirting';
    const close = ['hug', 'cuddle', 'hand-waist', 'touch'].some(x => k.has(x));
    if (close && present.some(id => arousal(id) >= WARM_AT + 20)) return 'flirting';
    return null;
}

/**
 * The "[This scene]" block for the reply-style slot while sex is happening (or right after):
 * the campaign's writing note, a length and dialogue override, and the details to use now.
 * `notes` are the active condition notes; those about bodies are passed through.
 */
// ---------- naked by description ----------
const NAKED = /\b(naked|nude|bare-naked|undressed|wearing nothing)\b/;
const NOT_QUITE = /\b(half|almost|nearly|partly|partially|semi|mostly|not|isn't|wasn't|never)[\s-]*$/;
/**
 * The tracker wrote that someone is naked (in their posture or look, or "finds Robin naked"
 * in the scene summary) but recorded no undressing: take off their clothes, keeping
 * jewelry and other things that cover nothing. Returns the names taken off.
 */
export function undressIfNaked(s, text, who = null) {
    const t = String(text ?? '').toLowerCase();
    if (!NAKED.test(t)) return [];
    const targets = [];
    if (who) {
        const m = t.match(NAKED);
        if (!NOT_QUITE.test(t.slice(0, m.index))) targets.push(who);
    } else {
        for (const c of Object.values(s.characters)) {
            const first = c.name.split(' ')[0].toLowerCase();
            const re = new RegExp(`\\b${first.replace(/[^a-z0-9]/g, '.')}\\b[^.;,]{0,25}?\\b(?:is |lies |lying |sits |stands |waits |sprawled |stretched out )?(naked|nude|bare-naked|undressed)\\b|\\b(naked|nude)\\s+${first.replace(/[^a-z0-9]/g, '.')}\\b`);
            const m = t.match(re);
            if (m && !NOT_QUITE.test(t.slice(0, m.index + m[0].search(NAKED)))) targets.push(c.id);
        }
    }
    const off = [];
    for (const id of targets) {
        const where = s.characters[id]?.location;
        for (const it of Object.values(s.items)) {
            if (it.holder?.type !== 'worn' || it.holder.ref !== id || !coverage(it).zones.length) continue;
            it.holder = where ? { type: 'place', ref: where } : { type: 'nowhere', ref: null };
            it.movedAt = s.clock.now;
            delete it.picked;
            off.push(it.name);
        }
        if (!Object.values(s.items).some(i => i.holder?.type === 'worn' && i.holder.ref === id && coverage(i).zones.length)) Object.assign(((s.bodies ??= {})[id] ??= {}), { nude: true, nudeAt: s.clock.now });
    }
    if (off.length) (s.autoUndress ??= []).push({ who: targets.join(','), items: off, at: s.clock.now });
    return off;
}

// ---------- looking ----------
const GAZE = /\b(see|sees|seeing|saw|look\w*|stare\w*|star(?:e|ing)|gaz\w*|watch\w*|ey(?:e|es|ing)|camera|film\w*|record\w*|zoom\w*|lens|explor\w*|admir\w*|study\w*|tak\w* in|pan\w*|lead\w* the camera|point\w* the (?:camera|phone))\b/;
const LOOK_ZONES = [
    ['hips', /\b(vagina|pussy|vulva|clit\w*|labia|lips|between (?:her|his|their) (?:legs|thighs)|crotch|mound|cock|dick|penis|balls|piercing)\b/],
    ['chest', /\b(breasts?|boobs?|tits?|nipples?|chest)\b/],
];
/**
 * What the player's newest message looks at, or films, on someone else's body: [{who, zone}].
 * Only bare parts in view count. Never stored.
 */
export function gazeAt(s, text) {
    const player = playerId(s);
    const loc = s.scene.location;
    if (!player || !loc) return [];
    const others = Object.values(s.characters).filter(c => c.id !== player && c.location === loc);
    const out = [];
    for (const sentence of String(text ?? '').toLowerCase().split(/(?<=[.!?*])\s+|\n+/)) {
        if (!GAZE.test(sentence)) continue;
        const who = others.length === 1 ? others[0] : others.find(c => sentence.includes(c.name.split(' ')[0].toLowerCase()));
        if (!who) continue;
        for (const [zone, re] of LOOK_ZONES) if (re.test(sentence) && canSee(s, player, who.id, zone) && !out.some(g => g.who === who.id && g.zone === zone)) out.push({ who: who.id, zone });
    }
    return out;
}

/** "[This scene]" lines for a close look at someone's bare body: the details to describe now. */
function gazeLines(s, gaze) {
    const player = playerId(s);
    const lines = [];
    for (const g of gaze) {
        const bits = detailBits(s, s.characters[g.who], new Set([g.zone]));
        if (!bits.length) continue;
        const rec = Object.values(s.cameras ?? {}).some(c => c.on && c.holder === player) || Object.values(s.projects ?? {}).some(p => p.recording);
        lines.push(`${nm(s, player)} is looking${rec ? ', camera on it,' : ''} at ${nm(s, g.who)}'s bare ${g.zone === 'hips' ? 'sex' : 'breasts'}. Describe exactly what is seen, close and concrete, and include every one of these details (do not skip or blur them; where jewelry lists several options, show just one piece):`);
        lines.push(...[...new Set(bits.map(b => b.t))].map(t => `- ${t}`));
    }
    return lines;
}

export function sceneFocus(s, phys, { style = null, notes = [], gaze = [], pack = null } = {}) {
    // Narration packs (v0.67): `pack` = { lines, replaceIntimate, words } for this stage.
    const packLines = pack?.lines ?? [];
    if (!phys?.intimate) {
        const look = gazeLines(s, gaze);
        if (!look.length) return packLines.length ? `[This scene]\n${packLines.join('\n')}` : '';
        look.push(...packLines);
        if (style?.enabled !== false) look.push(`This reply: at least ${Math.max(style?.max ?? 0, 300)} words, mostly what is seen, close up, and how she reacts to being looked at. Dialogue is at most a fifth of it, whatever the usual style says.`);
        return `[This scene]\n${look.join('\n')}`;
    }
    const lines = [phys.aftermath ? 'Right after sex.' : phys.heading ? 'Sex is starting now.' : 'Sex is happening now.'];
    if (!pack?.replaceIntimate) lines.push(s.physical?.intimateNote ?? 'Write the bodies concretely: what is seen, felt, tasted, smelled and heard, and how bodies respond (wetness, hardness, fluids). Do not skip past them or keep it vague.');
    lines.push(...packLines);
    if (style?.enabled !== false) {
        const min = Math.max(style?.max ?? 0, 300, pack?.words ?? 0);
        lines.push(`This reply: at least ${min} words, and mostly physical description. Dialogue is at most a fifth of it, whatever the usual style says.`);
    }
    // v0.67: body states only. "Hard rule: …" and "comes up now and then" are not about bodies.
    const BODY = /\b(?:wet\w*|soak\w*|erect\w*|precum|leak\w*|squirt\w*|cum|nipples?|orgasm\w*|throb\w*|hard-on|sensitive|(?:is|are|gets?|getting) (?:rock |fully |half )?hard|comes? (?:when|every|inside|on|in)|coming)\b/;
    const use = [
        ...notes.filter(n => BODY.test(n)),
        ...phys.fresh.map(f => `Fresh: ${f}`),
        ...phys.view.map(v => (v.length > 420 ? `${v.slice(0, 420)}…` : v)),
    ];
    if (use.length) lines.push('Use these in this reply:', ...use.map(u => `- ${u}`));
    return `[This scene]\n${lines.join('\n')}`;
}

// ---------- same-turn anticipation ----------
const CUES = [
    ['hug', /\b(hug|hugs|hugged|hugging|embrac\w*|pulls? (?:her|him|them) (?:in|close|into)|wraps? (?:my|his|her|their) arms around)\b/],
    ['kiss', /\bkiss(?:es|ed|ing)?\b/],
    ['hold-hands', /\b(?:hold\w*|tak\w*|squeez\w*|grab\w*) (?:her|his|their|my) hand\b|\blac\w* (?:our|their) fingers\b/],
    ['hand-waist', /\bhands? (?:on|around|at|to) (?:her|his|my|their) (?:waist|hips)\b/],
    ['hand-breast', /\b(?:cup\w*|squeez\w*|grab\w*|fondl\w*|touch\w*|palm\w*|hold\w*|knead\w*)\b[^.!?*]{0,40}\b(?:breasts?|boobs?|tits?)\b/],
    ['hand-penis', /\b(?:grab\w*|grip\w*|strok\w*|wrap\w*|hold\w*|guid\w*|touch\w*|tak\w*|squeez\w*|jerk\w*)\b[^.!?*]{0,50}\b(?:cock|dick|penis|shaft|erection)\b/],
    // v0.98.13: fingers on someone's pussy, so what is there (piercings, grooming) reaches the reply that starts it.
    ['hand-pussy', /\b(?:finger\w*|touch\w*|strok\w*|rub\w*|teas\w*|spread\w*|explor\w*|reach\w*|cup\w*|play\w* with)\b[^.!?*]{0,50}\b(?:pussy|clit|clitoris|labia|folds|cunt)\b|\b(?:pussy|clit)\b[^.!?*]{0,40}\bfingers?\b/],
    ['lap', /\b(?:lap|straddl\w*)\b/],
    ['side-by-side', /\b(?:sits?|sitting|plops?|drops?|settles?|squeezes?) (?:back )?(?:down )?(?:right )?(?:next to|beside)\b|\bscoot\w* (?:over|closer)\b/],
    ['cuddle', /\b(?:cuddl\w*|snuggl\w*|spoon\w*)\b/],
    ['oral', /\b(?:eat\w* (?:her|him|me|you) out|go(?:es|ing)? down on|sit on my face|sits? on (?:his|her) face|lick\w*[^.!?*]{0,30}\b(?:pussy|clit|cock|dick)|blow ?job|suck\w*[^.!?*]{0,20}\b(?:cock|dick))\b/],
    // v0.52.2: not a contact of its own: words that say sex is on the way. Counts only with touching
    // or kissing (now or in the same message) or bare hips, so "I put my underwear on" alone does nothing.
    ['foreplay', /\b(?:inner thighs?|panties|briefs|thong|underwear|lingerie|undress\w*|naked|nude|pussy|clit\w*|cock|dick|nipples?|tits|strip\w* (?:her|him|me|you|down|off))\b/],
    ['intercourse', /\b(?:fuck\w* (?:her|him|me|you)|(?:slide|slides|push\w*|sink\w*) (?:inside|into) (?:her|him|me|you)|rid(?:e|es|ing) (?:me|him|his cock))\b/],
];

/**
 * Contacts the player's message implies, between the player and the one other
 * person present (or the one named). Never stored: the tracker records what
 * actually happened after the reply.
 */
export function anticipate(s, text) {
    const t = String(text ?? '').toLowerCase();
    const player = playerId(s);
    if (!t || !player) return [];
    const loc = s.scene.location;
    const others = Object.values(s.characters).filter(c => c.id !== player && loc && c.location === loc);
    const other = others.length === 1 ? others[0] : others.find(c => t.includes(c.name.split(' ')[0].toLowerCase()));
    if (!other) return [];
    const p = player, o = other.id;
    const out = [];
    for (const [kind, re] of CUES) {
        if (!re.test(t)) continue;
        let a = p, b = o;
        if (kind === 'hand-penis') {
            if (bodyOf(s, p).erectLength && !bodyOf(s, o).erectLength) [a, b] = [o, p];
        } else if (kind === 'hand-pussy') {
            if (/\bmy (?:pussy|clit|clitoris|labia|folds|cunt)\b/.test(t)) [a, b] = [o, p];
        } else if (kind === 'hand-breast') {
            if ((bustDepth(bodyOf(s, p)) ?? 0) > (bustDepth(bodyOf(s, o)) ?? 0)) [a, b] = [o, p];
        } else if (kind === 'lap') {
            const wp = bodyOf(s, p).weight, wo = bodyOf(s, o).weight;
            if (wp && wo && wo < wp) [a, b] = [o, p];
        }
        out.push({ a, b, kind });
    }
    return out;
}

// ---------- ops ----------
const ZONE_KEYS = {
    hips: ['cock', 'dick', 'penis', 'erection', 'hard', 'grip', 'stroke', 'pussy', 'between'],
    chest: ['breast', 'breasts', 'boobs', 'tits', 'chest', 'hug', 'cleavage'],
    waist: ['waist', 'hips', 'stomach', 'belly'],
    legs: ['thigh', 'thighs', 'legs', 'lap'],
};

function learnFromContact(s, c) {
    const zones = TOUCH_ZONES[c.kind];
    if (!zones) return;
    sightPass(s); // what is in plain view is seen before it is felt
    touchReveal(s, c.a, c.b, zones);
    // The derived feel becomes something the toucher knows from now on.
    for (const line of contactNotes(s, c).filter(Boolean)) {
        if (/cheek comes to|eye to eye|taller than/.test(line)) continue; // heights are visible anyway
        const text = `${nm(s, c.a)} has felt: ${line}`;
        if (Object.values(s.facts).some(f => f.text === text)) continue;
        const id = newId(s.facts, text.slice(0, 40));
        s.facts[id] = { id, text, knownBy: [c.a], at: s.clock.now, tags: ['body', 'learned'], keys: ZONE_KEYS[zones[0]] ?? [], about: c.b };
    }
}

export const PHYSICAL_OPS = {
    'body.set'(s, op, ctx) {
        if (ctx.src === 'model') fail('Body measurements are set by the campaign or by hand');
        const who = charId(s, op.who);
        const b = ((s.bodies ??= {})[who] ??= {});
        const vals = op.values ?? { [op.field]: op.value };
        for (const [k, v] of Object.entries(vals)) {
            if (v === null || v === '') { delete b[k]; continue; }
            b[k] = Math.round(toBase(k, v, op.unit) * 10) / 10;
        }
    },
    'physical.config'(s, op, ctx) {
        if (ctx.src === 'model') fail('Physical settings come from the campaign or by hand');
        s.physical = { ...(s.physical ?? {}) };
        if (op.erectMeter !== undefined) s.physical.erectMeter = String(op.erectMeter);
        if (op.erectAt !== undefined) s.physical.erectAt = Number(op.erectAt) || 0;
        // How explicit sex scenes should be written; replaces the engine's plain default.
        if (op.intimateNote !== undefined) {
            const t = String(op.intimateNote ?? '').trim();
            if (t.length > 2000) fail('intimateNote is longer than 2000 characters');
            if (t) s.physical.intimateNote = t; else delete s.physical.intimateNote;
        }
    },
    'pos.set'(s, op, ctx, deps) {
        const who = charId(s, op.who);
        const c = s.characters[who];
        const p = { ...(c.position ?? {}) };
        const pick = (k, list) => {
            if (op[k] === undefined) return;
            if (op[k] && !list.includes(op[k])) fail(`${k} must be one of: ${list.join(', ')}`);
            p[k] = op[k] || undefined;
        };
        pick('pose', POSES); pick('legs', LEGS); pick('facing', FACING); pick('distance', DISTANCE);
        if (op.to !== undefined) p.to = op.to ? charId(s, op.to) : undefined;
        if (p.to === who) fail('A position is relative to someone else');
        if (p.to && op.to) bringTogether(s, who, p.to, ctx, deps);
        if (p.to && s.characters[p.to].location !== c.location) fail(`${s.characters[p.to].name} is not in the same place`);
        if (!p.to) { delete p.facing; delete p.distance; }
        c.position = Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined));
    },
    'contact.set'(s, op, ctx, deps) {
        const a = charId(s, op.a), b = charId(s, op.b);
        if (a === b) fail('Contact needs two people');
        if (!(op.kind in CONTACT_KINDS)) fail(`kind must be one of: ${Object.keys(CONTACT_KINDS).join(', ')}`);
        bringTogether(s, a, b, ctx, deps);
        if (!s.characters[a].location || s.characters[a].location !== s.characters[b].location) fail('They are not in the same place');
        // The tracker tends to give the minutes that just passed; contact lasts at least its usual length
        // (it ends early with contact.end).
        const asked = op.minutes != null ? Math.max(1, Math.min(600, Number(op.minutes) || 1)) : null;
        const mins = asked == null ? CONTACT_KINDS[op.kind] : ctx?.src === 'model' ? Math.max(asked, CONTACT_KINDS[op.kind]) : asked;
        const c = { a, b, kind: op.kind, at: s.clock.now, until: addMinutes(s.clock.now, mins) };
        (s.contacts ??= {})[contactKey(a, b, op.kind)] = c;
        // Oral sex and intercourse cannot happen through underwear: whatever covered the
        // genitals has come off (or been pulled aside), even if the prose skipped over it.
        for (const who of BARES[op.kind] === 'both' ? [a, b] : BARES[op.kind] === 'b' ? [b] : []) bareHips(s, who);
        learnFromContact(s, c);
    },
    'contact.end'(s, op) {
        const a = charId(s, op.a), b = op.b ? charId(s, op.b) : null;
        for (const [k, c] of Object.entries(s.contacts ?? {})) {
            const pair = (c.a === a || c.b === a) && (!b || c.a === b || c.b === b);
            if (pair && (!op.kind || c.kind === op.kind)) delete s.contacts[k];
        }
        // The act that contact belonged to is over too.
        for (const [k, x] of Object.entries(s.acts ?? {})) {
            const pair = (x.a === a || x.b === a) && (!b || x.a === b || x.b === b);
            if (pair && (!op.kind || x.contact === op.kind)) delete s.acts[k];
        }
    },
    'wear.set'(s, op) {
        const it = s.items[itemId(s, op.item)];
        delete it.picked;
        if (op.open !== undefined) it.open = !!op.open;
        if (op.sheer !== undefined) it.sheer = !!op.sheer;
        if (op.covers !== undefined) {
            if (op.covers === null) delete it.covers;
            else {
                const z = [].concat(op.covers).map(String);
                if (z.some(x => !ZONES.includes(x))) fail(`covers must use zones: ${ZONES.join(', ')}`);
                it.covers = z;
            }
        }
    },
    /** Someone takes off everything (a shower, bed). keep: words for what stays on (earrings, piercing jewelry). */
    'wear.off'(s, op) {
        const who = charId(s, op.who);
        const keep = [].concat(op.keep ?? []).map(k => String(k).toLowerCase()).filter(Boolean);
        const where = s.characters[who].location;
        const off = [];
        for (const it of Object.values(s.items)) {
            if (it.holder?.type !== 'worn' || it.holder.ref !== who) continue;
            const name = `${it.name} ${it.kind ?? ''}`.toLowerCase();
            if (keep.some(k => name.includes(k))) continue;
            it.holder = where ? { type: 'place', ref: where } : { type: 'nowhere', ref: null };
            it.movedAt = s.clock.now;
            delete it.picked;
            off.push(it.name);
        }
        if (off.length && !Object.values(s.items).some(i => i.holder?.type === 'worn' && i.holder.ref === who && coverage(i).zones.length)) Object.assign(((s.bodies ??= {})[who] ??= {}), { nude: true, nudeAt: s.clock.now });
        return off.length;
    },
    'light.set'(s, op) {
        const ref = op.place ?? s.scene.location;
        if (!ref) fail('No place to light');
        if (!['lit', 'dim', 'dark'].includes(op.light)) fail('light must be lit, dim or dark');
        const p = s.places[placeId(s, ref)];
        if (op._src === 'campaign') p.light = op.light;
        else p.lightNow = op.light;
    },
};

/**
 * Two people the tracker places together (touching, positioned relative to each other)
 * must share a place. If STATE has them apart, one is where the scene is and the other
 * is the player character, the tracker missed a move the player narrated in their own
 * message ("I follow her"): move the player to the scene. AI characters' moves are in
 * the AI's own text, so for them the op still fails rather than undo a real exit.
 * Otherwise the op fails as before.
 */
function bringTogether(s, a, b, ctx, deps) {
    if (ctx?.src !== 'model' || !deps?.OPS) return;
    const la = s.characters[a].location, lb = s.characters[b].location, here = s.scene?.location;
    if (!here || la === lb) return;
    const away = la === here ? b : lb === here ? a : null;
    if (!away || !s.characters[away].player) return;
    deps.OPS['char.move'](s, { char: away, to: here }, ctx, deps);
    (s.autoMoves ??= []).push({ who: away, to: here, at: s.clock.now });
    if (s.autoMoves.length > 20) s.autoMoves.splice(0, s.autoMoves.length - 20);
}

export const PHYSICAL_MODEL_OPS = ['pos.set', 'contact.set', 'contact.end', 'wear.set', 'wear.off', 'light.set'];
