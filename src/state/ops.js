// State operations. Every change to the story state is one of these ops,
// whether it comes from the model, a button, a rule or a hand edit.
// Each handler validates its input and mutates `s` in place, or throws OpError.

import { guarded, rawOf } from './journal.js';
import { addMinutes, diffMinutes, isTime, normalize } from '../clock.js';
import { charId, fail, itemId, lookup, newId, normName, placeId, relKey } from './model.js';
import { sigWords } from './words.js';
import { test as conditionHolds } from '../rules.js';
import { PRODUCTION_MODEL_OPS, PRODUCTION_OPS, settleOutlets } from './production.js';
import { BODY_MODEL_OPS, BODY_OPS, UPKEEP_OPS, expireMarks, offscreenUpkeep } from './body.js';
import { GAME_OPS } from './games.js';
import { fill } from '../rules.js';
import { PHYSICAL_MODEL_OPS, PHYSICAL_OPS, ZONES, coverage, dressOver, expireContacts, poseOf, resetVisitLights, undressIfNaked } from './physical.js';
import { LIFE_MODEL_OPS, LIFE_OPS, checkHours, closeAwaitsTogether, runBills, runDeliveries, skipHabits } from './life.js';
import { KNOWLEDGE_MODEL_OPS, KNOWLEDGE_OPS } from './knowledge.js';
import { BOND_MODEL_OPS, BOND_OPS, growDrives } from './bonds.js';
import { MEDIA_MODEL_OPS, MEDIA_OPS, simulateAudience } from './media.js';
import { GALLERY_MODEL_OPS, GALLERY_OPS } from './gallery.js';
import { ENCOUNTER_OPS } from './encounters.js';
import { SHOOT_MODEL_OPS, SHOOT_OPS } from './shoot.js';
import { FAN_MODEL_OPS, FAN_OPS } from './fans.js';
import { AUTOPILOT_OPS } from './autopilot.js';
import { MARKETING_MODEL_OPS, MARKETING_OPS, socialPass } from './marketing.js';
import { BUSINESS_MODEL_OPS, BUSINESS_OPS, simulateBusinesses } from './business.js';
import { WORLD_MODEL_OPS, WORLD_OPS } from './cityops.js';
import { RESIDENT_MODEL_OPS, RESIDENT_OPS } from './residents.js';
import { ECONOMY_MODEL_OPS, ECONOMY_OPS, settlePayroll } from './economy.js';
import { SERVICE_MODEL_OPS, SERVICE_OPS } from './services.js';
import { CALENDAR_MODEL_OPS, CALENDAR_OPS } from './calendar.js';
import { CITYLIFE_OPS, runCityLife } from './citylife.js';
import { FLUID_MODEL_OPS, FLUID_OPS } from './fluids.js';
import { VOICE_OPS } from './voice.js';
import { ACT_MODEL_OPS, ACT_OPS } from './acts.js';
import { BED_OPS } from './bed.js';
import { NPC_OPS } from './npc.js';
import { OUTFIT_MODEL_OPS, OUTFIT_OPS, storyDresses } from './outfits.js';
import { POSTPLAN_OPS, runBank } from './postplan.js';
import { SPLIT_OPS } from './split.js';
import { GROWTH_OPS, runGrowth } from './growth.js';
import { KIT_MODEL_OPS, KIT_OPS } from './kit.js';
import { DEAL_MODEL_OPS, DEAL_OPS, runDeals } from './deals.js';
import { PEOPLE_OPS } from './people.js';
import { LOVE_OPS } from './love.js';
import { PERSONA_MODEL_OPS, PERSONA_OPS } from './persona.js';
import { PERMIT_MODEL_OPS, PERMIT_OPS } from './permits.js';
import { STANCE_MODEL_OPS, STANCE_OPS } from './stances.js';
import { ageGear, bindGearOps, GEAR_MODEL_OPS, GEAR_OPS, TASK_OPS } from './gear.js';
import { SUBSTANCE_MODEL_OPS, SUBSTANCE_OPS, runSubstances } from './substances.js';
import { PLATFORM_OPS } from './platforms.js';
import { TUBE_MODEL_OPS, TUBE_OPS, tubePass } from './tube.js';
import { LIVE_MODEL_OPS, LIVE_OPS, livePass } from './live.js';

const MAX_TEXT = 2000;

function text(v, name, { max = MAX_TEXT, optional = false } = {}) {
    if (v == null || v === '') {
        if (optional) return undefined;
        fail(`Missing ${name}`);
    }
    if (typeof v === 'number') v = String(v);
    if (typeof v !== 'string') fail(`${name} must be text`);
    v = v.trim();
    if (!v && !optional) fail(`Missing ${name}`);
    return v.slice(0, max);
}

function num(v, name, { min = -1e12, max = 1e12, int = false } = {}) {
    if (typeof v === 'string' && v.trim() !== '') v = Number(v);
    if (typeof v !== 'number' || !Number.isFinite(v)) fail(`${name} must be a number`);
    if (int && !Number.isInteger(v)) fail(`${name} must be a whole number`);
    if (v < min || v > max) fail(`${name} out of range (${min}–${max})`);
    return v;
}

function cents(v, name) {
    return Math.round(num(v, name, { min: -1e11, max: 1e11 }));
}

/**
 * A clock target: a full time, or a time of day ("15:00", "3 PM", "8:30 pm") meaning the next
 * time the clock reaches it (later today, else tomorrow). Null when it is neither.
 */
export function clockTarget(now, v) {
    if (typeof v !== 'string') return null;
    const m = v.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*([ap])?\.?\s*m?\.?$/i);
    if (!m || (!m[2] && !m[3])) return normalize(/^\d{4}-\d{2}-\d{2} \d/.test(v) ? v.replace(' ', 'T') : v) || null;
    let h = Number(m[1]);
    const min = Number(m[2] ?? 0);
    if (m[3]) { if (h < 1 || h > 12) return null; h = (h % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0); }
    if (h > 23 || min > 59) return null;
    const day = String(now).slice(0, 10);
    let t = normalize(`${day}T${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`);
    if (diffMinutes(now, t) < 0) t = addMinutes(t, 24 * 60);
    return t;
}

function time(v, name) {
    const t = normalize(typeof v === 'string' && /^\d{4}-\d{2}-\d{2} \d/.test(v) ? v.replace(' ', 'T') : v);
    if (!t) fail(`${name} must be a time like 2026-10-05T09:15`);
    return t;
}

const CHAR_FIELDS = ['posture', 'appearance', 'mood', 'activity', 'notes', 'description', 'visual'];

/** A new posture replaces the structured pose (so "standing" after a nap is not still "lying down"). */
function syncPose(c, before) {
    if (!c.position?.pose || c.posture === before) return;
    const guess = poseOf({ posture: c.posture });
    if (guess) c.position.pose = guess;
    else delete c.position.pose;
}

// v0.99.81: when posture and activity were each last set. Someone got off a piercing table (posture)
// while "being examined on the table" (activity) stayed, shown as current, and the reply put her back.
function stampDoing(s, c, op) {
    if (op.activity !== undefined) c.activityAt = s.clock.now;
    if (op.posture !== undefined) c.postureAt = s.clock.now;
    if (op.mood !== undefined) c.moodAt = s.clock.now;
}

/**
 * v0.99.87: the tracker sometimes writes the mood and activity into the posture ("lying on his chest;
 * mood: spent, giddy"), so the mood and activity fields kept their old values ("riding him … / close")
 * and the story was told both. Labeled parts go to their own fields (unless given); position: is dropped.
 */
export function splitPosture(op) {
    if (op._src === 'model') op = tidyPosture(op);
    if (typeof op.posture !== 'string' || !/;\s*(mood|activity|position)\s*:/i.test(op.posture)) return op;
    const parts = op.posture.split(/;\s*(?=(?:mood|activity|position)\s*:)/i);
    const out = { ...op, posture: parts[0].trim().replace(/[;,]\s*$/, '') };
    for (const p of parts.slice(1)) {
        const m = p.match(/^(mood|activity|position)\s*:\s*([\s\S]*)$/i);
        if (!m) continue;
        const k = m[1].toLowerCase(), v = m[2].trim().replace(/[;,]\s*$/, '');
        if (k !== 'position' && op[k] === undefined && v) out[k] = v;
    }
    return out;
}

/**
 * v0.99.88: the tracker once wrote a posture that looped ("…no — she lies against him. no — she lies against
 * him. …", 895 characters) and the story was shown it. A phrase repeated three times or more is cut at its
 * first repeat, second thoughts ("? no —") are dropped, and a posture is kept to 300 characters.
 */
export function tidyPosture(op) {
    if (typeof op.posture !== 'string') return op;
    let p = op.posture;
    const rep = p.match(/(.{12,}?)(?:\s*\1){2,}/s);
    if (rep) p = p.slice(0, rep.index + rep[1].length);
    p = p.replace(/\?\s*no\s*[—-][\s\S]*$/i, '').trim();
    if (p.length > 300) p = p.slice(0, 300).replace(/[,;]?\s+\S*$/, '');
    p = p.replace(/[;,]\s*$/, '');
    return p === op.posture ? op : { ...op, posture: p };
}

function setCharFields(c, op) {
    // The picture look (age, sex, build for images) is set by the campaign or by hand.
    if (op.visual !== undefined && op._src === 'model') fail('The picture look is set by the campaign or by hand');
    const before = c.posture;
    for (const k of CHAR_FIELDS) if (op[k] !== undefined) c[k] = text(op[k], k, { optional: true }) ?? '';
    syncPose(c, before);
}

/** Resolve a holder from {wornBy|carriedBy|at} style fields. */
function holder(s, op) {
    if (op.wornBy) return { type: 'worn', ref: charId(s, op.wornBy) };
    if (op.carriedBy) return { type: 'carried', ref: charId(s, op.carriedBy) };
    if (op.at) return { type: 'place', ref: ensurePlace(s, op.at, op._src) };
    if (op.nowhere) return { type: 'nowhere', ref: null };
    return null;
}

/** Places may be created on the fly by anyone: an unknown room name is harmless. */
function ensurePlace(s, ref, src) {
    const id = placeId(s, ref, { required: false });
    if (id) return id;
    const name = text(ref, 'place');
    // v0.99.33: "Sam's bedroom doorway" or "... nightstand" is a spot in a room the story has: the room.
    // "Harbor Grill patio" belongs to the venue it names.
    const low = x => String(x).toLowerCase().replace(/[’]/g, "'");
    const named = Object.values(s.places).filter(p => p.name.length >= 4 && low(name).includes(low(p.name)) && low(name) !== low(p.name))
        .sort((a, b) => b.name.length - a.name.length)[0];
    if (named && named.kind === 'room' && low(name).startsWith(low(named.name)) && name.length - named.name.length <= 24) return named.id;
    // v0.99.64: "Low Tide Dispensary" for the "Low Tide Cannabis Co." the world has: a business named
    // by its own words plus a word for what it is. One such place only, never a room or a district.
    const core = placeCore(name);
    if (core) {
        // ...and the words for what it is agree (a dispensary is a cannabis shop; a bar is not a gym).
        const kinds = placeSorts(name), fits = p => { const k = placeSorts(p.name); return !kinds.size || !k.size || [...kinds].some(x => k.has(x)); };
        const same = Object.values(s.places).filter(p => !['room', 'district', 'city'].includes(p.kind) && placeCore(p.name)?.core === core.core && fits(p));
        if (same.length === 1) return same[0].id;
    }
    const nid = newId(s.places, name);
    s.places[nid] = { id: nid, name, parent: named ? named.id : newPlaceParent(s, name), kind: '', detail: '', auto: src === 'model' };
    return nid;
}

// What a business calls itself without the words for what it is ("Low Tide" of "Low Tide Cannabis Co.").
const GENERIC_PLACE = new Set(['the', 'a', 'co', 'co.', 'company', 'inc', 'llc', 'ltd', '&', 'and', 'dispensary', 'cannabis', 'weed', 'shop', 'store', 'boutique', 'bar', 'pub', 'tavern', 'lounge', 'club', 'cafe', 'café', 'coffee', 'restaurant', 'grill', 'kitchen', 'diner', 'bakery', 'gym', 'fitness', 'studio', 'spa', 'salon', 'market', 'shoppe', 'house', 'hall', 'gallery', 'clinic', 'hotel', 'brewing', 'brewery', 'records', 'camera', 'cameras']);
function placeCore(name) {
    const words = String(name ?? '').toLowerCase().replace(/[’']s\b/g, '').replace(/[^a-z0-9&.\s-]/g, ' ').split(/\s+/).filter(Boolean);
    const core = words.filter(w => !GENERIC_PLACE.has(w));
    // Too little left to be a name ("The Bar"), or nothing generic taken away (a new name altogether).
    if (core.length === words.length || core.join(' ').length < 5) return null;
    return { core: core.join(' ') };
}
const PLACE_SORTS = { cannabis: /^(dispensary|cannabis|weed)$/, food: /^(cafe|café|coffee|restaurant|grill|kitchen|diner|bakery)$/, drink: /^(bar|pub|tavern|lounge|club|brewing|brewery)$/,
    shop: /^(shop|store|boutique|shoppe|market|records|camera|cameras)$/, fitness: /^(gym|fitness|studio|spa|salon)$/, stay: /^(hotel|house|hall)$/, care: /^(clinic)$/, art: /^(gallery)$/ };
function placeSorts(name) {
    const words = String(name ?? '').toLowerCase().split(/[^a-zé]+/);
    return new Set(Object.entries(PLACE_SORTS).filter(([, re]) => words.some(w => re.test(w))).map(([k]) => k));
}

const ROOM_WORDS = /\b(bedroom|bathroom|kitchen|hall(way)?|closet|wardrobe|laundry|balcony|living room|lounge|study|den|office|pantry|guest room|nursery|attic|basement|cellar|porch|garage|shower|en ?suite|landing|stairs?)\b/i;
const HOME_KINDS = new Set(['apartment', 'house', 'home', 'flat', 'cabin', 'condo', 'studio apartment']);
/**
 * Where a place the story names for the first time goes. It used to take the scene's parent, so a
 * restaurant named while the scene was still a room at home became a room of the home. Now a room
 * word keeps it in the home; anything else away from home goes in the town around it.
 */
function newPlaceParent(s, name) {
    const here = s.scene.location ? s.places[s.scene.location] : null;
    if (!here) return null;
    if (['city', 'district', 'town', 'region'].includes(here.kind)) return here.id;
    let home = null;
    for (let p = here; p; p = s.places[p.parent]) if (HOME_KINDS.has(p.kind)) { home = p; break; }
    if (!home) return here.parent ?? null;
    if (ROOM_WORDS.test(name)) return home.id;
    for (let p = s.places[home.parent]; p; p = s.places[p.parent]) if (p.kind === 'city' || p.kind === 'town') return p.id;
    return home.parent ?? null;
}

function meterDef(s, id) {
    const key = lookup(s.meterDefs, id);
    if (!key) fail(`Unknown meter "${id}"`);
    return s.meterDefs[key];
}

function meterOwner(s, def, owner) {
    if (def.scope === 'world') return 'world';
    return charId(s, owner);
}

function clampMeter(def, v) {
    return Math.min(def.max ?? Infinity, Math.max(def.min ?? -Infinity, v));
}

/** Advance consequences of time passing: meter decay and due appointments. */
// Small stable hash for ids that must be the same on every replay.
const fnv = t => { let h = 2166136261; for (let k = 0; k < t.length; k++) { h ^= t.charCodeAt(k); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };

/**
 * v0.99.91: as time passes, what nobody would still be doing stops. A thing carried in someone's hands for
 * twelve story hours is set down where they are (a guest held a market basket from November into a
 * February shower). A thread nobody touched in thirty story days is dropped: "drive out to watch the
 * rain" from the first morning was still listed as open five months later.
 */
function settleHands(s, to) {
    // v0.99.92: the few to change are found in the plain objects and changed through the op's recorder.
    for (const [id, r] of Object.entries(rawOf(s.items ?? {}))) {
        if (r.holder?.type !== 'carried' || !r.movedAt || diffMinutes(r.movedAt, to) < 12 * 60) continue;
        const it = s.items[id];
        const loc = s.characters[it.holder.ref]?.location;
        it.holder = loc ? { type: 'place', ref: loc } : { type: 'nowhere', ref: null };
        it.movedAt = to;
    }
    for (const t of Object.values(s.threads ?? {})) {
        // Missions and goals are long by nature, and stay until the story ends them.
        if (t.status === 'open' && t.at && !['mission', 'goal'].includes(t.kind) && diffMinutes(t.touched ?? t.at, to) >= 30 * 1440) { t.status = 'dropped'; t.droppedBy = 'age'; }
    }
}

export function tick(s, from, to, opt = {}) {
    const mins = diffMinutes(from, to);
    // v0.99.30: the last jump of six hours or more, for the phone's "while you were away"; a jump that
    // follows straight on from the last (Skip ahead goes a day at a time) extends it.
    if (mins >= 360) s.away = s.away?.to === from ? { from: s.away.from, to } : { from, to };
    if (mins > 0) {
        for (const def of Object.values(s.meterDefs)) {
            if (!def.decayPerHour) continue;
            const rest = def.rest ?? def.min ?? 0;
            const step = def.decayPerHour * mins / 60;
            for (const owner of Object.keys(s.meters)) {
                const v = s.meters[owner]?.[def.id];
                if (typeof v !== 'number') continue;
                // Held while that person is in one of these kinds of contact (arousal during sex).
                if (def.holdDuring?.length && Object.values(s.contacts ?? {}).some(c => (c.a === owner || c.b === owner) && def.holdDuring.includes(c.kind))) continue;
                const next = v > rest ? Math.max(rest, v - step) : Math.min(rest, v + step);
                // v0.99.92 (audit TIME-003): kept to 4 places, so many short steps decay as one long one does (at 2 places,
                // minute steps lost a fifth more per hour); screens and notes round for showing.
                s.meters[owner][def.id] = Math.round(next * 1e4) / 1e4;
            }
        }
    }
    for (const e of Object.values(s.schedule)) {
        if (e.status === 'pending' && diffMinutes(e.at, to) >= 0) e.status = 'due';
    }
    if (mins > 0) settleHands(s, to);
    if (mins > 0) settleOutlets(s, from, to);
    if (mins > 0) expireMarks(s, to);
    if (mins > 0) expireContacts(s, to);
    if (mins > 0) runBills(s, from, to, OPS);
    if (mins > 0) runGrowth(s, from, to);
    if (mins > 0) runDeliveries(s, to, OPS);
    if (mins > 0) growDrives(s, mins);
    // v0.99.82: banked videos go up at their posting times. v0.99.83: not while Skip ahead films the
    // schedule itself (holdBank): the bank is for the time after, when nobody films.
    if (mins > 0 && !opt.holdBank) runBank(s, from, to, OPS);
    if (mins > 0) simulateAudience(s, from, to, OPS);
    if (mins > 0) socialPass(s, from, to);
    if (mins > 0) simulateBusinesses(s, from, to);
    if (mins > 0) runDeals(s, from, to);
    if (mins > 0) settlePayroll(s, from, to);
    if (mins > 0) runCityLife(s, from, to);
    if (mins > 0) offscreenUpkeep(s, from, to, mins);
    // A long skip is ordinary life for everyone. v0.84.1: a shorter one is too for someone away from
    // the player's character (she left for work at 9:30; the skip to 6:15 PM is her workday), while
    // whoever is with the player is the scene, and what they do is what the story says.
    if (mins >= 720) skipHabits(s, from, to);
    else if (mins >= 60) skipHabits(s, from, to, { away: true });
    if (mins > 0) ageGear(s, from, to);
    if (mins > 0) setDownHeld(s, to);
    if (mins > 0) runSubstances(s, from, to);
    if (mins > 0) tubePass(s);
    if (mins > 0) livePass(s, from, to, OPS);
}

// Cups, food and other things in hand get put down within half an hour; nobody holds a
// mug for a day. Phones, bags and keys stay with their owner.
const PUT_DOWN = /\b(soap|shampoo|conditioner|sponge|loofah|washcloth|lotion|lighter|tea|coffee|mug|cup|glass|drink|beer|wine|whiskey|vodka|shot|bottle|can|soda|water|juice|plate|bowl|sandwich|snack|toast|food|cushion|pillow|cards?|deck|pen|remote|towel|book|magazine)\b/i;
const KEEP = /\b(phone|bag|purse|wallet|keys?|backpack|watch|vape|camera)\b/i;
function setDownHeld(s, to) {
    for (const [id, r] of Object.entries(rawOf(s.items))) {
        if (r.holder?.type !== 'carried' || !PUT_DOWN.test(r.name) || KEEP.test(r.name)) continue;
        const it = s.items[id];
        if (it.heldAt && diffMinutes(it.heldAt, to) < 30) continue;
        const where = s.characters[it.holder.ref]?.location;
        if (!where) continue;
        it.holder = { type: 'place', ref: where };
        it.movedAt = to;
    }
}

/** Remember when an item last changed hands; an outfit change by the tracker takes off what it replaces. */
function placed(s, it, op) {
    if (op._src === 'campaign') return;
    it.movedAt = s.clock.now;
    if (it.holder?.type === 'carried') it.heldAt = s.clock.now; else delete it.heldAt;
    if (it.holder?.type === 'worn' && op._src === 'model') dressOver(s, it.holder.ref, it.id);
}

/**
 * Someone whose last worn item comes off is known to be bare (not "unknown"); putting
 * anything on again ends that. People who never had clothing tracked stay unknown.
 */
/**
 * v0.99.33: the scene is where the player is. A scene moved to brunch, or to the bedroom ("we are now
 * all in my bedroom"), without moving anyone left everyone "elsewhere", and the prompt said nobody was
 * present for whole stretches. Everyone in the old scene goes with it, the player included; someone
 * who stays behind is moved back by the reply's own char.move, which comes after.
 */
const STAFFED = new Set(['studio', 'shop', 'clinic', 'salon', 'tattoo', 'boutique', 'office', 'gym', 'gallery', 'books', 'library', 'bakery', 'café', 'garage', 'gas', 'market']);
function sceneCarries(s, was, to) {
    // A delivery waiting where the scene was went with them (desserts to go stayed "waiting at the
    // restaurant" for two days after they were eaten at home).
    for (const o of Object.values(s.orders ?? {})) if (o.status === 'arrived' && o.to === was) o.status = 'received';
    const player = Object.values(s.characters).find(c => c.player);
    if (!player || player.location !== was) return;
    // v0.99.91: someone met at a business with staff (a studio, shop, clinic, salon, office …) works there
    // and stays when the others leave. The piercer came home with them from her own studio and was
    // still "in their bedroom, needle ready" eight weeks later. Elsewhere (a restaurant, a bar) whoever is
    // in the scene comes along, as a date does; the tracker's char.move says otherwise when it is not so.
    const staffed = STAFFED.has(s.places[was]?.kind ?? '');
    for (const c of Object.values(s.characters)) {
        if (c.location !== was) continue;
        if (!c.player && staffed && c.origin === was) continue;
        if (c.position) c.position = c.position.pose ? { pose: c.position.pose } : undefined;
        // v0.99.51: what they were doing stays in the room they left, as with char.move.
        if (c.activity) c.activity = '';
        c.location = to;
        closeAwaitsTogether(s, c.id);
    }
}
/** Is place `id` the place `outer` or inside it (a chair in the bedroom)? */
function placeWithin(s, id, outer) {
    const seen = new Set();
    for (let p = id; p && s.places[p] && !seen.has(p); p = s.places[p].parent) { if (p === outer) return true; seen.add(p); }
    return false;
}
function noteDress(s, before, after) {
    if (after?.type === 'worn' && s.bodies?.[after.ref]?.nude) delete s.bodies[after.ref].nude;
    if (before?.type !== 'worn' || (after?.type === 'worn' && after.ref === before.ref)) return;
    const who = before.ref;
    if (!s.characters[who]) return;
    // v0.84.2: a worn thing put away in another room (yesterday's towel to the laundry) says
    // nothing about what they have on now: unknown, not naked.
    if (after?.type === 'place' && s.characters[who].location && after.ref !== s.characters[who].location && !placeWithin(s, after.ref, s.characters[who].location)) return;
    if (!Object.values(s.items).some(i => i.holder?.type === 'worn' && i.holder.ref === who && coverage(i).zones.length)) Object.assign(((s.bodies ??= {})[who] ??= {}), { nude: true, nudeAt: s.clock.now });
}

export const OPS = {
    // ---- clock ----
    'clock.advance'(s, op, ctx) {
        const m = num(op.minutes, 'minutes', { min: 0, max: 60 * 24 * 366 });
        if (ctx.src === 'model' && m > ctx.limits.maxAdvanceMinutes) fail(`Advance of ${m} min exceeds the ${ctx.limits.maxAdvanceMinutes} min limit for automatic tracking`);
        if (s.clock.paused && ctx.src === 'model') fail('Clock is paused');
        const from = s.clock.now;
        s.clock.now = addMinutes(from, m);
        tick(s, from, s.clock.now, { holdBank: op.holdBank === true && ctx.src !== 'model' });
    },
    'clock.set'(s, op, ctx) {
        // v0.66: the tracker wrote "at" or "to" for the time, and could not say "later that night".
        const t = clockTarget(s.clock.now, op.time ?? op.at ?? op.to) ?? time(op.time ?? op.at ?? op.to, 'time');
        const d = diffMinutes(s.clock.now, t);
        if (ctx.src === 'model') {
            if (d < 0) fail('Automatic tracking cannot move the clock backward');
            if (d > ctx.limits.maxAdvanceMinutes) fail(`Jump of ${Math.round(d)} min exceeds the automatic limit`);
            if (s.clock.paused) fail('Clock is paused');
        }
        const from = s.clock.now;
        s.clock.now = t;
        if (d > 0) tick(s, from, t);
    },
    'clock.pause'(s, op) {
        s.clock.paused = !!op.paused;
    },
    'weather.set'(s, op) {
        s.clock.weather = text(op.text, 'weather', { max: 200, optional: true }) ?? '';
        s.clock.weatherAt = s.clock.now;
    },

    // ---- places & scene ----
    'place.add'(s, op) {
        const name = text(op.name, 'name', { max: 120 });
        if (lookup(s.places, name)) fail(`Place "${name}" already exists`);
        const id = op.id && !s.places[op.id] ? String(op.id) : newId(s.places, name);
        s.places[id] = {
            id, name,
            parent: op.parent ? placeId(s, op.parent) : null,
            kind: text(op.kind, 'kind', { max: 60, optional: true }) ?? '',
            detail: text(op.detail, 'detail', { optional: true }) ?? '',
        };
        if (op.hours) s.places[id].hours = checkHours(op.hours);
        return id;
    },
    'place.set'(s, op) {
        const p = s.places[placeId(s, op.place)];
        if (op.name !== undefined) p.name = text(op.name, 'name', { max: 120 });
        if (op.detail !== undefined) p.detail = text(op.detail, 'detail', { optional: true }) ?? '';
        if (op.kind !== undefined) p.kind = text(op.kind, 'kind', { max: 60, optional: true }) ?? '';
        if (op.hours !== undefined) { const h = checkHours(op.hours); if (h) p.hours = h; else delete p.hours; }
        if (op.parent !== undefined) {
            const parent = op.parent ? placeId(s, op.parent) : null;
            for (let x = parent; x; x = s.places[x]?.parent) if (x === p.id) fail('A place cannot be inside itself');
            p.parent = parent;
        }
        delete p.auto;
    },
    'place.remove'(s, op) {
        const id = placeId(s, op.place);
        if (Object.values(s.characters).some(c => c.location === id)) fail('Someone is still there');
        for (const p of Object.values(s.places)) if (p.parent === id) p.parent = s.places[id].parent;
        for (const i of Object.values(s.items)) if (i.holder?.type === 'place' && i.holder.ref === id) i.holder = { type: 'nowhere', ref: null };
        if (s.scene.location === id) s.scene.location = null;
        delete s.places[id];
    },
    'scene.set'(s, op) {
        if (op.location !== undefined) {
            const was = s.scene.location;
            s.scene.location = op.location ? ensurePlace(s, op.location, op._src) : null;
            s.scene.setN = s.moveN = (s.moveN ?? 0) + 1;
            if (s.scene.location !== was) resetVisitLights(s, s.scene.location);
            if (was && s.scene.location && s.scene.location !== was && op._src !== 'campaign') sceneCarries(s, was, s.scene.location);
        }
        if (op.summary !== undefined) { s.scene.summary = text(op.summary, 'summary', { optional: true }) ?? ''; s.scene.summaryAt = s.clock.now; }
        if (op._src === 'model' && op.summary) undressIfNaked(s, op.summary);
    },

    // ---- characters ----
    'char.add'(s, op) {
        const name = text(op.name, 'name', { max: 80 });
        if (lookup(s.characters, name)) fail(`Character "${name}" already exists`);
        const id = op.id && !s.characters[op.id] ? String(op.id) : newId(s.characters, name);
        // v0.99.92 (audit ENG-002): who the player is comes from the campaign or a hand edit, never from tracking.
        const c = { id, name, player: op._src === 'model' ? false : !!op.player, location: null, posture: '', appearance: '', mood: '', activity: '', notes: '', description: '' };
        setCharFields(c, op);
        if (op.location) c.location = ensurePlace(s, op.location, op._src);
        // v0.99.91: where they first turned up (see sceneCarries: staff stay at their work).
        if (c.location && !c.player) c.origin = c.location;
        s.characters[id] = c;
        return id;
    },
    // v0.99.58: a written profile for someone who is not the card's character (looks, voice, history,
    // habits, likes), sent with every turn so a second lead holds as steady as the card does. By hand only.
    'char.profile'(s, op, ctx) {
        if (ctx?.src === 'model') fail('A profile is written by hand');
        const c = s.characters[charId(s, op.char)];
        const t = String(op.text ?? '').replace(/\r/g, '').trim();
        if (!t) delete c.profile;
        else c.profile = t.slice(0, 4000);
    },
    'char.set'(s, op) {
        const c = s.characters[charId(s, op.char)];
        op = splitPosture(op);
        if (op.name !== undefined) c.name = text(op.name, 'name', { max: 80 });
        if (op.player !== undefined && op._src !== 'model') c.player = !!op.player;
        setCharFields(c, op);
        // Looks the tracker writes ("towel wrapped around her") are momentary; the campaign's last.
        if (op.appearance !== undefined) { if (op._src === 'model') c.appearanceAt = s.clock.now; else delete c.appearanceAt; }
        if (op.posture !== undefined || op.activity !== undefined) c.doingAt = s.clock.now;
        stampDoing(s, c, op);
        if (op.location !== undefined) c.location = op.location ? ensurePlace(s, op.location, op._src) : null;
        if (op._src === 'model') for (const k of ['posture', 'appearance']) if (op[k]) undressIfNaked(s, op[k], c.id);
    },
    'char.move'(s, op) {
        const c = s.characters[charId(s, op.char)];
        // v0.99.51: the tracker once moved someone asleep on the couch to nowhere ("to": null), so the
        // story stopped seeing her there and invented her waking in her room. A move says where to.
        if (!op.to && op._src === 'model') fail(`Say where ${c.name.split(' ')[0]} goes (to)`);
        const to = op.to ? ensurePlace(s, op.to, op._src) : null;
        // Positions relative to others do not survive a change of room.
        if (to !== c.location && c.position) c.position = c.position.pose ? { pose: c.position.pose } : undefined;
        // v0.99.33: a delivery waiting where the player was is collected when they leave.
        if (c.player && to !== c.location) c.movedN = s.moveN = (s.moveN ?? 0) + 1;
        if (c.player && c.location && to !== c.location) for (const o of Object.values(s.orders ?? {})) if (o.status === 'arrived' && o.to === c.location) o.status = 'received';
        // v0.99.51: what someone was doing stays in the room they left ("sleeping" on the couch is not
        // what they are doing at the breakfast counter); the tracker says what they do next.
        if (to !== c.location && c.activity && op.activity === undefined) c.activity = '';
        c.location = to;
        closeAwaitsTogether(s, c.id);
        // v0.99.54: back with the player: the "<Name> back home" event is done, so it never comes due later.
        const pl = Object.values(s.characters).find(x => x.player);
        if (!c.player && pl && to && (to === pl.location || (s.places[to]?.parent && s.places[to].parent === s.places[pl.location]?.parent))) for (const e of backEvents(s, c)) e.status = 'done';
        if (op.activity !== undefined) { c.activity = text(op.activity, 'activity', { optional: true }) ?? ''; c.doingAt = s.clock.now; }
        const before = c.posture;
        if (op.posture !== undefined) { c.posture = text(op.posture, 'posture', { optional: true }) ?? ''; c.doingAt = s.clock.now; }
        stampDoing(s, c, op);
        syncPose(c, before);
        if (op._src === 'model' && op.posture) undressIfNaked(s, op.posture, c.id);
    },
    'char.remove'(s, op) {
        const id = charId(s, op.char);
        // v0.99.92 (audit STATE-001): only what they carry or wear goes with them (left where they were), and they
        // no longer own anything. A place can share their id; what is at that place stays.
        const at = s.characters[id]?.location ?? null;
        for (const i of Object.values(s.items)) {
            if (['carried', 'worn'].includes(i.holder?.type) && i.holder.ref === id) i.holder = at ? { type: 'place', ref: at } : { type: 'nowhere', ref: null };
            if (i.owner === id) i.owner = null;
        }
        delete s.characters[id];
        delete s.meters[id];
    },

    // ---- items ----
    'item.add'(s, op) {
        let name = text(op.name, 'name', { max: 120 });
        // Automatic tracking re-adding something that exists: move that one instead of making a copy.
        if (op._src === 'model') {
            // "Towel [robin]": an id-style suffix is not part of a new item's name.
            name = name.replace(/\s*\[[^\]]*\]\s*$/, '') || name;
            // Something with stains or fluids on it is not silently picked up again as if clean.
            const marked = new Set(Object.values(s.marks ?? {}).filter(m => m.on?.type === 'item').map(m => m.on.ref));
            const same = Object.values(s.items).filter(i => normName(i.name) === normName(name) && !marked.has(i.id));
            let pick = same.length === 1 ? same[0] : null;
            if (same.length > 1) {
                const who = op.wornBy || op.carriedBy ? charId(s, op.wornBy || op.carriedBy) : null;
                pick = same.find(i => who && i.holder?.ref === who) ?? (same.filter(i => i.holder?.type === 'place' && i.holder.ref === s.scene.location).length === 1 ? same.find(i => i.holder?.type === 'place' && i.holder.ref === s.scene.location) : null);
            }
            // Someone else is wearing that one: this is a second one (a towel each).
            if (pick?.holder?.type === 'worn' && (op.wornBy || op.carriedBy) && pick.holder.ref !== charId(s, op.wornBy || op.carriedBy)) pick = null;
            if (pick) {
                const h = holder(s, op);
                if (h) { const before = pick.holder; pick.holder = h; placed(s, pick, op); noteDress(s, before, h); }
                if (op.condition !== undefined) pick.condition = text(op.condition, 'condition', { max: 200, optional: true }) ?? '';
                storyDresses(s, pick);
                return pick.id;
            }
        }
        const id = op.id && !s.items[op.id] ? String(op.id) : newId(s.items, name);
        s.items[id] = {
            id, name,
            kind: text(op.kind, 'kind', { max: 60, optional: true }) ?? '',
            detail: text(op.detail, 'detail', { optional: true }) ?? '',
            owner: op.owner ? charId(s, op.owner) : null,
            condition: text(op.condition, 'condition', { max: 200, optional: true }) ?? '',
            qty: op.qty != null ? num(op.qty, 'qty', { min: 0, max: 1e6 }) : 1,
            holder: holder(s, op) ?? { type: 'nowhere', ref: null },
        };
        placed(s, s.items[id], op);
        noteDress(s, null, s.items[id].holder);
        // v0.99.37: what the story puts on someone replaces a picked outfit over the same part of the body.
        if (op._src === 'model') storyDresses(s, s.items[id]);
        return id;
    },
    'item.move'(s, op) {
        const near = op.from ? charId(s, op.from, { required: false }) : op.wornBy || op.carriedBy ? charId(s, op.wornBy || op.carriedBy, { required: false }) : null;
        const it = s.items[itemId(s, op.item, { near })];
        const h = holder(s, op);
        if (!h) fail('item.move needs wornBy, carriedBy, at or nowhere');
        const before = it.holder;
        it.holder = h;
        placed(s, it, op);
        noteDress(s, before, h);
        if (op._src === 'model') storyDresses(s, it);
    },
    'item.set'(s, op) {
        const it = s.items[itemId(s, op.item)];
        if (op.name !== undefined) it.name = text(op.name, 'name', { max: 120 });
        for (const k of ['kind', 'detail', 'condition']) if (op[k] !== undefined) it[k] = text(op[k], k, { optional: true }) ?? '';
        if (op.owner !== undefined) it.owner = op.owner ? charId(s, op.owner) : null;
        if (op.qty !== undefined) it.qty = num(op.qty, 'qty', { min: 0, max: 1e6 });
    },
    'item.remove'(s, op) {
        const id = itemId(s, op.item);
        const before = s.items[id].holder;
        delete s.items[id];
        noteDress(s, before, null);
    },

    // ---- meters ----
    'meter.define'(s, op, ctx) {
        if (ctx.src === 'model') fail('Meters are defined by the campaign or by hand');
        const name = text(op.name, 'name', { max: 60 });
        const id = op.id ? text(op.id, 'id', { max: 48 }) : newId(s.meterDefs, name);
        const min = op.min != null ? num(op.min, 'min') : 0;
        const max = op.max != null ? num(op.max, 'max') : 100;
        if (min >= max) fail('min must be below max');
        s.meterDefs[id] = {
            id, name, min, max,
            scope: op.scope === 'world' ? 'world' : 'character',
            rest: op.rest != null ? num(op.rest, 'rest', { min, max }) : min,
            decayPerHour: op.decayPerHour ? num(op.decayPerHour, 'decayPerHour', { min: 0, max: 1e6 }) : 0,
            unit: text(op.unit, 'unit', { max: 20, optional: true }) ?? '',
            hidden: !!op.hidden,
            // private: shown to the AI for AI-played characters only, never for the player's own character
            private: !!op.private,
            bands: Array.isArray(op.bands) ? op.bands.slice(0, 20).map(b => ({ atLeast: num(b.atLeast, 'atLeast'), text: text(b.text, 'band text', { max: 300, optional: true }) ?? '' })).sort((a, b) => a.atLeast - b.atLeast) : [],
            describe: text(op.describe, 'describe', { max: 300, optional: true }) ?? '',
            ...(Array.isArray(op.holdDuring) && op.holdDuring.length ? { holdDuring: op.holdDuring.map(String).slice(0, 20) } : {}),
        };
        return id;
    },
    'meter.add'(s, op) {
        const def = meterDef(s, op.meter);
        const owner = meterOwner(s, def, op.owner);
        const delta = num(op.delta, 'delta');
        const cur = s.meters[owner]?.[def.id] ?? def.rest ?? def.min ?? 0;
        (s.meters[owner] ??= {})[def.id] = clampMeter(def, cur + delta);
    },
    'meter.set'(s, op) {
        const def = meterDef(s, op.meter);
        const owner = meterOwner(s, def, op.owner);
        (s.meters[owner] ??= {})[def.id] = clampMeter(def, num(op.value, 'value'));
    },

    // ---- money ----
    'account.add'(s, op) {
        const name = text(op.name, 'name', { max: 80 });
        const id = op.id && !s.accounts[op.id] ? String(op.id) : newId(s.accounts, name);
        s.accounts[id] = { id, name, owner: op.owner ? charId(s, op.owner) : null, cents: op.cents != null ? cents(op.cents, 'cents') : 0 };
        return id;
    },
    'account.set'(s, op) {
        const id = lookup(s.accounts, op.account) ?? fail(`Unknown account "${op.account}"`);
        const a = s.accounts[id];
        if (op.name !== undefined) a.name = text(op.name, 'name', { max: 80 });
        if (op.cents !== undefined) a.cents = cents(op.cents, 'cents');
        if (op.owner !== undefined) a.owner = op.owner ? charId(s, op.owner) : null;
    },
    /**
     * { account, cents, memo?, income? } — v0.99.77: money put into an account with an income split
     * (a gift, a sale, a transfer) is that account's own and is never shared out by the split; only
     * `income: true` (channel payouts, meetups, sponsorships) is.
     */
    'money.tx'(s, op) {
        const id = lookup(s.accounts, op.account) ?? fail(`Unknown account "${op.account}"`);
        const amount = cents(op.cents, 'cents');
        if (amount === 0) fail('Transaction amount is zero');
        s.accounts[id].cents += amount;
        if (amount > 0 && !op.income && s.splits?.[id]) s.splits[id].kept += amount;
        s.ledger.push({ at: s.clock.now, account: id, cents: amount, memo: text(op.memo, 'memo', { max: 200, optional: true }) ?? '' });
        if (s.ledger.length > 300) s.ledger.splice(0, s.ledger.length - 300);
    },
    'debt.set'(s, op) {
        let id = lookup(s.debts, op.debt);
        if (!id) {
            const name = text(op.debt, 'debt', { max: 80 });
            id = newId(s.debts, name);
            s.debts[id] = { id, name, owner: null, cents: 0, due: null };
        }
        const d = s.debts[id];
        const before = d.cents;
        if (op.cents !== undefined) d.cents = cents(op.cents, 'cents');
        // v0.99.25 min: the minimum payment due by `due` (a credit card); the balance is still `cents`.
        // Paying down the balance pays the minimum first; once it is met, nothing is due until the next bill.
        if (op.min !== undefined) d.min = op.min ? cents(op.min, 'min') : null;
        else if (d.min > 0 && d.cents < before) {
            d.min = Math.max(0, d.min - (before - d.cents));
            if (!d.min) d.due = null;
        }
        if (op.due !== undefined) d.due = op.due ? time(op.due, 'due') : null;
        if (op.owner !== undefined) d.owner = op.owner ? charId(s, op.owner) : null;
        if (op.name !== undefined) d.name = text(op.name, 'name', { max: 80 });
    },
    'debt.remove'(s, op) {
        const id = lookup(s.debts, op.debt) ?? fail(`Unknown debt "${op.debt}"`);
        delete s.debts[id];
    },

    // ---- relationships & knowledge ----
    'rel.set'(s, op) {
        const from = charId(s, op.from), to = charId(s, op.to);
        if (from === to) fail('A relationship needs two different characters');
        const r = (s.relationships[relKey(from, to)] ??= { from, to, summary: '', values: {} });
        // v0.99.91: when each part was last set, so an old summary reads as old (see render).
        if (op.summary !== undefined) { r.summary = text(op.summary, 'summary', { max: 600, optional: true }) ?? ''; r.summaryAt = s.clock.now; }
        if (op.values && typeof op.values === 'object') {
            for (const [k, v] of Object.entries(op.values).slice(0, 30)) { const key = text(k, 'key', { max: 40 }); r.values[key] = num(v, k, { min: -100, max: 100 }); (r.valuesAt ??= {})[key] = s.clock.now; }
        }
    },
    'rel.add'(s, op) {
        const from = charId(s, op.from), to = charId(s, op.to);
        if (from === to) fail('A relationship needs two different characters');
        const r = (s.relationships[relKey(from, to)] ??= { from, to, summary: '', values: {} });
        const k = text(op.key, 'key', { max: 40 });
        // Relationship values live on a -100..100 scale (0..100 for most positive traits).
        r.values[k] = Math.max(-100, Math.min(100, (r.values[k] ?? 0) + num(op.delta, 'delta', { min: -200, max: 200 })));
        (r.valuesAt ??= {})[k] = s.clock.now;
    },
    'fact.add'(s, op, ctx = {}) {
        // v0.78.2: the tracker sometimes writes "It's for this scene." (and a [slug]) into the text
        // instead of until:"scene", so the note never ended. The words are the mark.
        const raw = text(op.text, 'text', { max: 1500 });
        const sceneWords = /\s*It(?:'|’)?s for this scene\.?/i.test(raw);
        const t = sceneWords ? raw.replace(/\s*It(?:'|’)?s for this scene\.?/gi, ' ').replace(/\s*\[[a-z0-9-]{8,}\]\s*$/, '').replace(/\s{2,}/g, ' ').trim() || raw : raw.replace(/\s*\[[a-z0-9-]{8,}\]\s*$/, '').trim() || raw;
        if (sceneWords && op.until == null) op = { ...op, until: 'scene' };
        // An ended fact (its scene or time is over) can be stated again and starts over.
        if (Object.values(s.facts).some(f => factLive(s, f) && f.text.toLowerCase() === t.toLowerCase())) fail('That fact is already recorded');
        if (op.zone && op.zone !== 'any' && !ZONES.includes(op.zone)) fail(`zone must be any or one of: ${ZONES.join(', ')}`);
        const until = op.until === undefined || op.until === null ? null : op.until === 'scene' ? 'scene' : isTime(op.until) ? normalize(op.until) : fail('until must be "scene" or a time');
        const kb = knownBy(s, op.knownBy);
        // v0.49: the tracker restating a fact it already has (nearly the same words) updates
        // that fact to the newer wording instead of adding a second copy.
        if (ctx.src === 'model' && !until) {
            const twin = nearTwin(s, t);
            if (twin) {
                twin.text = t; twin.at = s.clock.now; twin.played = true;
                if (!twin.knownBy.includes('all')) twin.knownBy = kb.includes('all') ? ['all'] : [...new Set([...twin.knownBy, ...kb])];
                return twin.id;
            }
        }
        const id = op.id && !s.facts[op.id] ? String(op.id) : newId(s.facts, t.slice(0, 40));
        s.facts[id] = { id, text: t, knownBy: kb, at: s.clock.now, tags: Array.isArray(op.tags) ? op.tags.slice(0, 8).map(String).filter(t => !(t === 'core' && ctx.src === 'model')) : [], keys: keyList(op.keys) };
        // v0.57.1: established in play (by the tracker or by hand), not part of the campaign's start.
        if (ctx.src === 'model' || ctx.src === 'user') s.facts[id].played = true;
        // v0.99.92: about is one person; a list of them ("about": ["Sam"]) names its first.
        const about = Array.isArray(op.about) ? op.about[0] : op.about;
        if (about) s.facts[id].about = charId(s, about);
        if (op.zone) s.facts[id].zone = op.zone;
        // v0.49: a rule for one occasion ends with the scene (they leave this place) or at a time.
        if (until === 'scene') { s.facts[id].until = 'scene'; s.facts[id].scene = s.scene.location ?? null; }
        else if (until) s.facts[id].until = until;
        return id;
    },
    'fact.reveal'(s, op) {
        const id = lookup(s.facts, op.fact) ?? fail(`Unknown fact "${op.fact}"`);
        const f = s.facts[id];
        if (f.knownBy.includes('all')) return;
        for (const who of knownBy(s, op.to)) if (!f.knownBy.includes(who)) f.knownBy.push(who);
        if (f.knownBy.includes('all')) f.knownBy = ['all'];
    },
    'fact.set'(s, op, ctx) {
        const id = lookup(s.facts, op.fact) ?? fail(`Unknown fact "${op.fact}"`);
        // v0.98: tags (such as "core", always shown) are the campaign's or the player's to set.
        if (op.tags !== undefined && ctx?.src === 'model') fail('Tags are set by the campaign or by hand');
        if (op.tags !== undefined) s.facts[id].tags = Array.isArray(op.tags) ? op.tags.slice(0, 8).map(String) : [];
        if (op.text !== undefined) s.facts[id].text = text(op.text, 'text', { max: 1500 });
        if (op.knownBy !== undefined) s.facts[id].knownBy = knownBy(s, op.knownBy);
        if (op.keys !== undefined) s.facts[id].keys = keyList(op.keys);
    },
    'fact.remove'(s, op) {
        const id = lookup(s.facts, op.fact) ?? fail(`Unknown fact "${op.fact}"`);
        delete s.facts[id];
    },

    // ---- threads, schedule, memories ----
    'thread.add'(s, op) {
        const title = text(op.title, 'title', { max: 200 });
        if (Object.values(s.threads).some(t => t.status === 'open' && t.title.toLowerCase() === title.toLowerCase())) fail('That thread is already open');
        const id = op.id && !s.threads[op.id] ? String(op.id) : newId(s.threads, title);
        s.threads[id] = { id, title, detail: text(op.detail, 'detail', { optional: true }) ?? '', status: 'open', kind: text(op.kind, 'kind', { max: 30, optional: true }) ?? 'thread', at: s.clock.now };
        return id;
    },
    'thread.set'(s, op) {
        const id = lookup(s.threads, op.thread) ?? fail(`Unknown thread "${op.thread}"`);
        const t = s.threads[id];
        t.touched = s.clock.now;
        if (op.status !== undefined) {
            if (!['open', 'done', 'dropped'].includes(op.status)) fail('status must be open, done or dropped');
            t.status = op.status;
        }
        if (op.detail !== undefined) t.detail = text(op.detail, 'detail', { optional: true }) ?? '';
        if (op.title !== undefined) t.title = text(op.title, 'title', { max: 200 });
    },
    'event.add'(s, op) {
        const title = text(op.title, 'title', { max: 200 });
        const at = time(op.at, 'at');
        const id = op.id && !s.schedule[op.id] ? String(op.id) : newId(s.schedule, title);
        s.schedule[id] = { id, title, at, detail: text(op.detail, 'detail', { optional: true }) ?? '', status: diffMinutes(at, s.clock.now) >= 0 ? 'due' : 'pending' };
        return id;
    },
    'event.set'(s, op, ctx) {
        const id = lookup(s.schedule, op.event) ?? fail(`Unknown event "${op.event}"`);
        const e = s.schedule[id];
        if (op.status !== undefined) {
            if (!['pending', 'due', 'done', 'missed', 'cancelled'].includes(op.status)) fail('Bad event status');
            const early = diffMinutes(s.clock.now, e.at);
            if (ctx.src === 'model' && op.status === 'done' && early > 10) {
                fail(`"${e.title}" is scheduled for ${e.at.slice(11, 16)}, ${Math.round(early)} min after the story clock. If the story has reached that time, advance the clock first; if it really happened early, approve this.`);
            }
            e.status = op.status;
            // v0.50.1: a scheduled thing that has happened means its time has come. A story once
            // waited for a 10:00 call while the tracker advanced only to 9:53, so the next reply
            // was told the call was still minutes away. Done early, by the tracker: the clock catches up.
            if (op.status === 'done' && early > 0 && ctx.src === 'model' && !s.clock.paused) {
                const from = s.clock.now;
                s.clock.now = e.at;
                tick(s, from, e.at);
            }
        }
        if (op.at !== undefined) {
            e.at = time(op.at, 'at');
            if (e.status === 'due' && diffMinutes(e.at, s.clock.now) < 0) e.status = 'pending';
            // v0.99.92 (audit TIME-001): moved to a time already reached, it is due, as it is when added there.
            else if (e.status === 'pending' && diffMinutes(e.at, s.clock.now) >= 0) e.status = 'due';
        }
        if (op.detail !== undefined) e.detail = text(op.detail, 'detail', { optional: true }) ?? '';
        if (op.title !== undefined) e.title = text(op.title, 'title', { max: 200 });
    },
    'memory.add'(s, op) {
        const t = text(op.text, 'text', { max: 600 });
        if (s.memories.some(m => m.text.toLowerCase() === t.toLowerCase())) fail('Already remembered');
        // v0.99.92 (audit REPLAY-004): the id is the memory's own (its time and words), not its place in the list:
        // with the place in it, removing an earlier memory gave later ones other ids on replay.
        const h = fnv(`${s.clock.now}|${t}`);
        let id = `m-${h}`;
        for (let k = 2; s.memories.some(m => m.id === id); k++) id = `m-${h}-${k}`;
        s.memories.push({ id, at: s.clock.now, text: t, weight: op.weight != null ? num(op.weight, 'weight', { min: 1, max: 5, int: true }) : 2 });
        if (s.memories.length > 500) s.memories.splice(0, s.memories.length - 500);
    },
    // v0.96: a continuity slip the tracker noticed in a reply: what it claimed and what is true. It
    // changes nothing else; the next reply is corrected, and the panel's Review tab lists them.
    'slip.add'(s, op) {
        const said = text(op.said, 'said', { max: 200 });
        const truth = text(op.truth, 'truth', { max: 240 });
        const list = (s.slips ??= []);
        if (list.some(x => x.said.toLowerCase() === said.toLowerCase())) fail('That slip is already noted');
        const find = text(op.find, 'find', { max: 200, optional: true });
        const fix = op.fix == null ? undefined : String(op.fix).slice(0, 240);
        list.push({ said, truth, at: s.clock.now, ...(find ? { find, fix: fix ?? '', fixed: !!op.fixed } : {}), ...(op.whole ? { whole: true } : {}) });
        if (list.length > 20) list.splice(0, list.length - 20);
    },
    'memory.remove'(s, op) {
        const ref = String(op.memory ?? '');
        let i = s.memories.findIndex(m => m.id === ref);
        // v0.99.92: ids made before it ("m3-<hash>") are found by their hash, which new ids share.
        const old = /^m\d+-([0-9a-z]+)$/.exec(ref);
        if (i < 0 && old) i = s.memories.findIndex(m => m.id === `m-${old[1]}`);
        // Before v0.39 the id ended in the time it was recorded: its place when added (m3 = the third) finds it,
        // in the order the memories were added.
        if (i < 0) { const n = /^m(\d+)-\d+$/.exec(ref)?.[1]; if (n && s.memories[Number(n) - 1]) i = Number(n) - 1; }
        if (i < 0) fail('Unknown memory');
        s.memories.splice(i, 1);
    },
    // ---- agreements & limits ----
    'deal.propose'(s, op) {
        const title = text(op.title, 'title', { max: 200 });
        const by = charId(s, op.by);
        const withList = op.with === 'present' || op.with == null
            ? Object.values(s.characters).filter(c => c.id !== by && c.location && c.location === s.characters[by].location).map(c => c.id)
            : [].concat(op.with).map(x => charId(s, x));
        const parties = [...new Set([by, ...withList])];
        if (parties.length < 2) fail('A proposal needs at least two people');
        if (Object.values(s.deals ??= {}).some(d => d.status !== 'done' && d.status !== 'cancelled' && d.title.toLowerCase() === title.toLowerCase())) fail('That proposal is already open');
        const id = op.id && !s.deals[op.id] ? String(op.id) : newId(s.deals, title);
        const d = {
            id, title, by, parties, at: s.clock.now, closed: null,
            terms: termList(op.terms),
            responses: Object.fromEntries(parties.map(p => [p, { answer: 'pending', at: null, impaired: false, note: '' }])),
            history: [],
        };
        respond(s, d, by, 'yes', '', 'proposed');
        s.deals[id] = d;
        return id;
    },
    'deal.respond'(s, op) {
        const d = dealOf(s, op.deal);
        const who = charId(s, op.who);
        if (!d.parties.includes(who)) d.parties.push(who);
        if (!['yes', 'no', 'maybe'].includes(op.answer)) fail('answer must be yes, no or maybe');
        respond(s, d, who, op.answer, text(op.note, 'note', { max: 300, optional: true }) ?? '');
    },
    'deal.withdraw'(s, op) {
        const d = dealOf(s, op.deal);
        const who = charId(s, op.who);
        if (!d.parties.includes(who)) fail(`${s.characters[who].name} is not part of "${d.title}"`);
        respond(s, d, who, 'withdrawn', text(op.note, 'note', { max: 300, optional: true }) ?? '', 'withdrew');
    },
    'deal.terms'(s, op) {
        const d = dealOf(s, op.deal);
        const by = op.by ? charId(s, op.by) : null;
        const add = termList(op.add), remove = termList(op.remove).map(t => t.toLowerCase());
        if (!add.length && !remove.length) fail('deal.terms needs add or remove');
        d.terms = [...d.terms.filter(t => !remove.includes(t.toLowerCase())), ...add.filter(t => !d.terms.some(x => x.toLowerCase() === t.toLowerCase()))].slice(0, 20);
        // Changed terms need fresh answers from everyone except the person who changed them.
        for (const p of d.parties) if (p !== by && d.responses[p].answer !== 'no') d.responses[p] = { answer: 'pending', at: null, impaired: false, note: '' };
        if (by) respond(s, d, by, 'yes', '', 'changed the terms');
        else d.history.push({ at: s.clock.now, who: null, what: 'terms changed' });
    },
    'deal.close'(s, op) {
        const d = dealOf(s, op.deal);
        if (!['done', 'cancelled'].includes(op.status)) fail('status must be done or cancelled');
        // Automatic tracking: "done" means carried out, which needs everyone's yes first.
        if (op._src === 'model' && op.status === 'done') {
            const missing = d.parties.filter(p => d.responses?.[p]?.answer !== 'yes');
            if (missing.length) fail(`Not everyone has agreed yet (${missing.map(p => s.characters[p]?.name ?? p).join(', ')}); an agreement is done only once it has been carried out`);
        }
        d.closed = op.status;
        d.history.push({ at: s.clock.now, who: null, what: op.status });
    },
    'deal.reopen'(s, op) {
        const d = dealOf(s, op.deal);
        d.closed = null;
    },
    'limit.set'(s, op) {
        const who = charId(s, op.who);
        const t = text(op.text, 'text', { max: 300 });
        s.limits ??= {};
        const existing = Object.values(s.limits).find(l => l.who === who && l.text.toLowerCase() === t.toLowerCase());
        if (existing) {
            if (op.firm !== undefined) existing.firm = !!op.firm;
            return existing.id;
        }
        const id = newId(s.limits, `${s.characters[who].name.split(' ')[0]} ${t}`.slice(0, 40));
        s.limits[id] = { id, who, text: t, firm: op.firm !== false, at: s.clock.now };
        return id;
    },
    'limit.remove'(s, op) {
        const id = lookup(s.limits ?? {}, op.limit) ?? Object.values(s.limits ?? {}).find(l => l.text.toLowerCase() === String(op.limit).toLowerCase())?.id;
        if (!id) fail(`Unknown limit "${op.limit}"`);
        delete s.limits[id];
    },
    'capacity.set'(s, op, ctx) {
        if (ctx.src === 'model') fail('Capacity rules come from the campaign');
        s.capacityWhen = op.when && typeof op.when === 'object' ? op.when : null;
    },

    'rule.set'(s, op, ctx) {
        if (ctx.src === 'model') fail('Rules are changed by hand only');
        const r = (s.ruleDefs || []).find(x => x.id === op.rule);
        if (!r) fail(`Unknown rule "${op.rule}"`);
        if (op.enabled !== undefined) r.enabled = !!op.enabled;
    },
    'notes.set'(s, op) {
        s.notes = text(op.text, 'notes', { max: 4000, optional: true }) ?? '';
    },
};

/** Trigger words: a fact with keys is only sent when one of them appears in recent messages. */
function keyList(v) {
    if (v == null || v === '') return [];
    const list = Array.isArray(v) ? v : String(v).split(',');
    return [...new Set(list.map(k => String(k).trim().toLowerCase()).filter(k => k.length >= 2 && k.length <= 40))].slice(0, 12);
}

function termList(v) {
    if (v == null || v === '') return [];
    return [].concat(v).map(t => String(t).trim()).filter(Boolean).map(t => t.slice(0, 200)).slice(0, 20);
}

function dealOf(s, ref) {
    const id = lookup(s.deals ?? {}, ref);
    if (!id) fail(`Unknown proposal "${ref}"`);
    return s.deals[id];
}

/** Record an answer, flagging it when the campaign's capacity condition holds for that person. */
function respond(s, d, who, answer, note, what = null) {
    const impaired = answer === 'yes' && !!s.capacityWhen && conditionHolds(s, s.capacityWhen, who);
    d.responses[who] = { answer, at: s.clock.now, impaired, note };
    d.history.push({ at: s.clock.now, who, what: what ?? `answered ${answer}${impaired ? ' (while impaired)' : ''}` });
    if (d.history.length > 30) d.history.splice(0, d.history.length - 30);
}

/** agreed | declined | withdrawn | pending | recheck | done | cancelled */
/**
 * v0.99.54: pending events that say when someone gets back ("Robin back home", the tracker's
 * event for "back by one"), soonest first.
 */
export function backEvents(s, c) {
    const first = String(c?.name ?? '').split(' ')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!first) return [];
    const re = new RegExp(`^${first}\\b.*\\b(back|returns?|home)\\b`, 'i');
    return Object.values(s.schedule ?? {}).filter(e => ['pending', 'due'].includes(e.status) && re.test(e.title ?? '')).sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

export function dealStatus(d) {
    if (d.closed) return d.closed;
    const r = Object.values(d.responses);
    if (r.some(x => x.answer === 'withdrawn')) return 'withdrawn';
    if (r.some(x => x.answer === 'no')) return 'declined';
    if (r.every(x => x.answer === 'yes')) return r.some(x => x.impaired) ? 'recheck' : 'agreed';
    return 'pending';
}

function knownBy(s, v) {
    if (v == null || v === 'all' || (Array.isArray(v) && v.includes('all'))) return ['all'];
    const list = Array.isArray(v) ? v : [v];
    if (!list.length) return ['all'];
    return [...new Set(list.map(x => charId(s, x)))];
}

/** Ops the extraction model is allowed to emit. Everything else is user/campaign only. */
/** A recorded fact with nearly the same words (same story detail restated), or null. */
export function nearTwin(s, t) {
    const a = sigWords(t);
    if (a.size < 6) return null;
    for (const f of Object.values(s.facts)) {
        if (!factLive(s, f)) continue; // restating an ended fact records it anew
        const b = sigWords(f.text);
        if (b.size < 6) continue;
        let h = 0;
        for (const w of a) if (b.has(w)) h++;
        if (h / (a.size + b.size - h) >= 0.5 && h / Math.min(a.size, b.size) >= 0.75) return f;
    }
    return null;
}

// v0.65.1: a fact for one scene ends for good when the scene moves on. Before, it came back
// whenever the story returned to that room, so last night's "for tonight" rules held the next morning.
function endSceneFacts(s) {
    const here = s.scene?.location ?? null;
    for (const f of Object.values(s.facts ?? {})) if (f.until === 'scene' && f.scene !== here) f.until = s.clock.now;
}

/** Is a fact still in force? Facts for one occasion end with their scene or at their time. */
export const SCENE_FACT_MINUTES = 6 * 60;
export function factLive(s, f) {
    if (!f.until) return true;
    // v0.78.2: a scene's note also ends six story hours on: at home all day, Monday's "for this
    // scene" notes were still sent on Tuesday morning.
    if (f.until === 'scene') return (s.scene.location ?? null) === f.scene && !(f.at && diffMinutes(f.at, s.clock.now) > SCENE_FACT_MINUTES);
    return diffMinutes(f.until, s.clock.now) < 0;
}

export const MODEL_OPS = new Set([
    'clock.advance', 'clock.set', 'weather.set',
    'scene.set', 'place.add', 'place.set',
    'char.add', 'char.set', 'char.move',
    'item.add', 'item.move', 'item.set', 'item.remove',
    'meter.add', 'meter.set',
    'money.tx', 'debt.set',
    'rel.set', 'rel.add',
    'fact.add', 'fact.reveal', 'slip.add',
    'thread.add', 'thread.set',
    'event.add', 'event.set',
    'memory.add',
    'deal.propose', 'deal.respond', 'deal.withdraw', 'deal.terms', 'deal.close',
    'limit.set',
    ...PRODUCTION_MODEL_OPS,
    ...BODY_MODEL_OPS,
    ...PHYSICAL_MODEL_OPS,
    ...ACT_MODEL_OPS,
    ...PERMIT_MODEL_OPS,
    ...STANCE_MODEL_OPS,
    ...LIFE_MODEL_OPS,
    ...KNOWLEDGE_MODEL_OPS,
    ...BOND_MODEL_OPS,
    ...MEDIA_MODEL_OPS,
    ...KIT_MODEL_OPS,
    ...DEAL_MODEL_OPS,
    ...GALLERY_MODEL_OPS,
    ...SHOOT_MODEL_OPS,
    ...FAN_MODEL_OPS,
    ...MARKETING_MODEL_OPS,
    ...BUSINESS_MODEL_OPS,
    ...WORLD_MODEL_OPS,
    ...RESIDENT_MODEL_OPS,
    ...ECONOMY_MODEL_OPS,
    ...SERVICE_MODEL_OPS,
    ...CALENDAR_MODEL_OPS,
    ...FLUID_MODEL_OPS,
    ...GEAR_MODEL_OPS,
    ...SUBSTANCE_MODEL_OPS,
    ...TUBE_MODEL_OPS,
    ...LIVE_MODEL_OPS,
    ...OUTFIT_MODEL_OPS,
    ...PERSONA_MODEL_OPS,
]);

for (const [k, fn] of Object.entries(PRODUCTION_OPS)) OPS[k] = (s, op, ctx) => fn(s, op, ctx, { dealStatus });
Object.assign(OPS, STANCE_OPS, PERMIT_OPS, KNOWLEDGE_OPS, BOND_OPS, MARKETING_OPS, UPKEEP_OPS, GAME_OPS, WORLD_OPS, RESIDENT_OPS, ECONOMY_OPS, CALENDAR_OPS, CITYLIFE_OPS, FLUID_OPS, VOICE_OPS, GEAR_OPS, TASK_OPS, BED_OPS, NPC_OPS, LOVE_OPS, OUTFIT_OPS, PEOPLE_OPS, POSTPLAN_OPS, SPLIT_OPS, GROWTH_OPS, PERSONA_OPS);
bindGearOps(OPS);
for (const [k, fn] of Object.entries(KIT_OPS)) OPS[k] = (s, op, ctx) => fn(s, op, ctx, { OPS });
for (const [k, fn] of Object.entries(DEAL_OPS)) OPS[k] = (s, op, ctx) => fn(s, op, ctx, { OPS });
for (const [k, fn] of Object.entries(SERVICE_OPS)) OPS[k] = (s, op, ctx) => fn(s, op, ctx, { OPS });
for (const [k, fn] of Object.entries(PHYSICAL_OPS)) OPS[k] = (s, op, ctx) => fn(s, op, ctx, { OPS });
for (const [k, fn] of Object.entries(ACT_OPS)) OPS[k] = (s, op, ctx) => fn(s, op, ctx, { OPS });
for (const [k, fn] of Object.entries(LIFE_OPS)) OPS[k] = (s, op, ctx) => fn(s, op, ctx, { OPS });
for (const [k, fn] of Object.entries(MEDIA_OPS)) OPS[k] = (s, op, ctx) => fn(s, op, ctx, { OPS });
Object.assign(OPS, ENCOUNTER_OPS);
for (const [k, fn] of Object.entries(SUBSTANCE_OPS)) OPS[k] = (s, op, ctx) => fn(s, op, ctx, { OPS });
for (const [k, fn] of Object.entries(PLATFORM_OPS)) OPS[k] = (s, op, ctx) => fn(s, op, ctx, { OPS });
Object.assign(OPS, TUBE_OPS, LIVE_OPS);
for (const [k, fn] of Object.entries(SHOOT_OPS)) OPS[k] = (s, op, ctx) => fn(s, op, ctx, { OPS });
for (const [k, fn] of Object.entries(GALLERY_OPS)) OPS[k] = (s, op, ctx) => fn(s, op, ctx, { OPS });
for (const [k, fn] of Object.entries(FAN_OPS)) OPS[k] = (s, op, ctx) => fn(s, op, ctx, { OPS });
Object.assign(OPS, AUTOPILOT_OPS);
for (const [k, fn] of Object.entries(BUSINESS_OPS)) OPS[k] = (s, op, ctx) => fn(s, op, ctx, { OPS });
for (const [k, fn] of Object.entries(BODY_OPS)) OPS[k] = (s, op, ctx) => fn(s, op, ctx, { applyOp, fill });

export const DEFAULT_LIMITS = { maxAdvanceMinutes: 24 * 60 };

/**
 * Apply one op in place. Returns {ok:true, id?} or {ok:false, reason}.
 * A failed op leaves `s` untouched (handlers validate before mutating where it matters;
 * for safety the caller can pass a scratch copy).
 */
// v0.99.87: fields that take one value. The tracker sometimes sends them as one-item lists
// ({"who": ["Sam Carter"]}); those ops used to be thrown away (precum marks, fluids, contact ends).
const SCALAR_KEYS = new Set(['who', 'a', 'b', 'on', 'owner', 'char', 'item', 'kind', 'where', 'what', 'meter', 'to', 'from', 'at', 'act',
    'place', 'title', 'name', 'text', 'pose', 'legs', 'facing', 'distance', 'posture', 'activity', 'mood', 'appearance', 'location',
    'project', 'outlet', 'sponsor', 'deal', 'event', 'fact', 'media', 'find', 'fix', 'said', 'truth', 'position', 'detail']);
export function unwrapOne(op) {
    let out = op;
    for (const [k, v] of Object.entries(op)) {
        if (SCALAR_KEYS.has(k) && Array.isArray(v) && v.length === 1 && (typeof v[0] === 'string' || typeof v[0] === 'number')) {
            if (out === op) out = { ...op };
            out[k] = v[0];
        }
    }
    return out;
}

export function applyOp(s, op, { src = 'user', limits = DEFAULT_LIMITS } = {}) {
    if (!op || typeof op !== 'object' || Array.isArray(op)) return { ok: false, reason: 'Not an operation' };
    if (src === 'model') op = unwrapOne(op);
    const fn = OPS[op.op];
    if (!fn) return { ok: false, reason: `Unknown operation "${op.op}"` };
    if (src === 'model' && !MODEL_OPS.has(op.op)) return { ok: false, reason: `"${op.op}" is not allowed from automatic tracking` };
    try {
        // v0.99.92 (audit ENG-001): a refused op is undone whole (see journal.js).
        const id = guarded(s, v => fn(v, { ...op, _src: src }, { src, limits }));
        endSceneFacts(s); // after the op succeeded; it cannot fail, so it needs no recording
        return { ok: true, id };
    } catch (e) {
        return { ok: false, reason: String(e?.message || e) };
    }
}

