// Turn state into the text block injected into the prompt.
// Sections carry a priority. When the block exceeds the character budget the
// packer trims the least relevant lines of low-priority sections first, then
// drops whole sections; "Now" is never dropped.

import { diffMinutes, formatClock, formatLong, partOfDay, relative, toMs } from './clock.js';
import { herePlace, placePath } from './state/model.js';
import { autopilotLines, bookedSoon, crewNote } from './state/autopilot.js';

const RELATIVE_DAY = /\b(tonight|tomorrow|today|this (?:morning|afternoon|evening)|yesterday|later today)\b/i;
// v0.99.40: "Saturday's meet" read as this coming Saturday a week after that Saturday had passed.
const WEEKDAY = /\b(sun|mon|tues|wednes|thurs|fri|satur)day\b/gi;
const WEEKDAYS = ['sun', 'mon', 'tues', 'wednes', 'thurs', 'fri', 'satur'];
/** Every weekday named in words, taken as its first date on or after `at`, is before `now`'s day. */
export function namedDaysPassed(words, at, now) {
    const names = [...String(words).matchAll(WEEKDAY)].map(m => WEEKDAYS.indexOf(m[1].toLowerCase()));
    if (!names.length || !at) return false;
    const day = v => Date.UTC(+String(v).slice(0, 4), +String(v).slice(5, 7) - 1, +String(v).slice(8, 10));
    const from = day(at), today = day(now), wd = new Date(from).getUTCDay();
    return names.every(n => from + ((n - wd + 7) % 7) * 864e5 < today);
}
import { activeNotes } from './rules.js';
import { backEvents, dealStatus, factLive } from './state/ops.js';
import { outletMoney, outletFigures } from './state/production.js';
import { releaseNumber } from './state/fans.js';
import { KIND_TEXT } from './state/platforms.js';
import { tubeLines } from './state/tube.js';
import { liveLines } from './state/live.js';
import { cyclePhase, marksOn } from './state/body.js';
import { coverage, exposure, physicalLines } from './state/physical.js';
import { bedLines } from './state/bed.js';
import { arrivedTexts, habitCount, habitNow, habitWhen, openAwaits, openStatus, partyName } from './state/life.js';
import { beliefLines } from './state/knowledge.js';
import { bondLines } from './state/bonds.js';
import { permitLines } from './state/permits.js';
import { pushLines } from './state/stances.js';
import { mediaLines } from './state/media.js';
import { BOOKED_KINDS, REQUEST_KINDS, fanLines } from './state/fans.js';
import { businessLines } from './state/business.js';
import { cityLines } from './state/world.js';
import { cityLifeLines } from './state/citylife.js';
import { gearLines, skillLines, taskLines, timerLines, tripLines } from './state/gear.js';
import { wetText } from './state/fluids.js';
import { residentLines, staffAt } from './state/residents.js';
import { economyLines, HERE_OFFERS, offerText } from './state/economy.js';
import { serviceLines } from './state/services.js';
import { calendarLines } from './state/calendar.js';
import { marketingLines } from './state/marketing.js';
import { gameLines } from './state/games.js';
import { playerId } from './state/model.js';
import { galleryLines } from './state/gallery.js';
import { encounterLines } from './state/encounters.js';
import { identityLine, npcOf, shortIdentity } from './state/npc.js';
import { personLine } from './state/people.js';
import { loveLine } from './state/love.js';
import { personaLine } from './state/persona.js';
import { activeShoot, shootLines } from './state/shoot.js';
import { stashLabel, substanceLines, substanceReadings } from './state/substances.js';

const money = c => `${c < 0 ? '-' : ''}$${(Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: Math.abs(c) % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

export { money };

function itemsHeldBy(s, type, ref) {
    return Object.values(s.items).filter(i => i.holder?.type === type && i.holder.ref === ref);
}

function itemLabel(i, s = null) {
    let t = i.name;
    if (i.qty != null && i.qty !== 1) t += ` ×${i.qty}`;
    // v0.75: a bottle or an eighth says how much is left (its condition says "empty" once it is).
    const left = s && i.stash ? stashLabel(s, i) : '';
    const extra = [left && left !== 'empty' ? left : '', i.condition].filter(Boolean).join(', ');
    return extra ? `${t} (${extra})` : t;
}

function meterLine(s, owner) {
    const vals = s.meters[owner] || {};
    const out = [];
    const isPlayer = !!s.characters[owner]?.player;
    for (const def of Object.values(s.meterDefs)) {
        if (def.hidden || (def.private && isPlayer)) continue;
        if (def.substance) continue; // read with tolerance below (v0.72)
        const v = vals[def.id];
        if (typeof v !== 'number') continue;
        const band = [...def.bands].reverse().find(b => v >= b.atLeast);
        if (band) out.push(band.text);
        else if (def.bands.length === 0) out.push(`${def.name} ${Math.round(v * 10) / 10}${def.unit ? ' ' + def.unit : ''}`);
    }
    if (s.substances) out.push(...substanceReadings(s, owner));
    return out;
}

/** A standing permission (v0.48): tagged, or in older chats recognized by its wording. */
export const isPermission = f => f.tags?.includes('permission') || /\b(standing|blanket|open-ended) (permission|offer|consent)\b|\bpermission to [^.]{0,60}\b(any ?time|whenever)\b/i.test(f.text);

/** Which characters the AI should "see" facts for: everyone who isn't the player. */
function aiSide(s) {
    return new Set(Object.values(s.characters).filter(c => !c.player).map(c => c.id));
}

/** Whole-word-ish match so "bra" doesn't fire on "brave". */
export function keyHit(text, key) {
    if (!text || !key) return false;
    // "tattoos" should also fire on "tattoo"
    if (key.length > 4 && key.endsWith('s') && keyHit(text, key.slice(0, -1))) return true;
    let i = text.indexOf(key);
    while (i >= 0) {
        const before = text[i - 1], after = text[i + key.length];
        const edge = c => c === undefined || !/[\p{L}\p{N}]/u.test(c);
        if (edge(before) && (edge(after) || after === 's')) return true;
        i = text.indexOf(key, i + 1);
    }
    return false;
}

import { STOP, sigWords } from './state/words.js';
import { postPlanLines } from './state/postplan.js';
import { splitLines } from './state/split.js';
import { growthText } from './state/growth.js';
import { kitLines } from './state/kit.js';
import { dealLines } from './state/deals.js';
export { sigWords };

/**
 * How related a line is to the current moment, 0..~3. focus.words maps a word to its weight
 * (the newest message counts more); focus.rarity(word) is 0..1, low for words that half the
 * lines share (v0.49: before, "morning" counted as much as "tripod").
 */
export function relevance(text, focus) {
    if (!focus?.words?.size) return 0;
    const w = sigWords(text);
    if (!w.size) return 0;
    let hits = 0;
    for (const x of w) {
        const wt = focus.words.get?.(x) ?? (focus.words.has(x) ? 1 : 0);
        if (wt) hits += wt * (focus.rarity ? focus.rarity(x) : 1);
    }
    let score = hits / Math.sqrt(w.size);
    const low = String(text).toLowerCase();
    if (focus.names.some(n => n && low.includes(n))) score += 0.5;
    return score;
}

/** v0.78.2: "This story began Monday, October 5, 9:15 AM: today is its day 2 (22 hours in)." */
export function storyDayLine(start, now) {
    if (!start || !now || String(start) > String(now)) return '';
    const day = Math.round((Date.parse(String(now).slice(0, 10)) - Date.parse(String(start).slice(0, 10))) / 864e5) + 1;
    const mins = Math.max(0, Math.round(diffMinutes(start, now)));
    const span = mins < 120 ? `${mins} minutes in` : mins < 72 * 60 ? `${Math.round(mins / 60)} hours in` : `${Math.round(mins / 1440)} days in`;
    return `This story began ${formatLong(start)}: today is its day ${day} (${span}). Anyone counting days since it started counts ${day === 1 ? 'today only' : `${day} days`}.`;
}

// Words too general to be trigger keys, whatever a campaign says (v0.49).
const GENERIC_KEYS = new Set('one two none back time times next type day days week weeks year years way thing things lot bit first last new old good bad high low like likes love loves favorite personal private essential strong moderate enjoys yes without together afterward afterwards taking started little testing experiences sometimes usually always never often'.split(' '));

/**
 * Trigger keys that still mean something here: not generic, and not shared by so many facts
 * that hitting one says nothing (a key on more than 4% of keyed facts, and at least 10).
 */
export function usefulKeys(facts) {
    const df = new Map();
    let keyed = 0;
    for (const f of facts) if (f.keys?.length) { keyed++; for (const k of new Set(f.keys.map(k => String(k).toLowerCase()))) df.set(k, (df.get(k) || 0) + 1); }
    const limit = Math.max(10, keyed * 0.04);
    return k => { k = String(k).toLowerCase(); return !GENERIC_KEYS.has(k) && !STOP.has(k) && (df.get(k) || 0) <= limit; };
}

/** Rarity of each word across a set of lines: 1 for a word in one line, near 0 for a word in all. */
export function rarityOf(texts) {
    const df = new Map();
    for (const t of texts) for (const w of sigWords(t)) df.set(w, (df.get(w) || 0) + 1);
    const n = Math.max(2, texts.length), top = Math.log(1 + n);
    return w => { const d = df.get(w); return d ? Math.log(1 + n / d) / top : 1; };
}

export function sections(s, opts = {}) {
    const out = [];
    const now = s.clock.now;
    // trim: which end of the list to cut when space is short ('end' = last lines go first)
    // keep (v0.99.15): the section is never dropped for space, and keeps at least this many lines
    // (Infinity: all of them). Who is here, how they stand, what was settled and what happened
    // before the visible chat outrank any budget: without them the model guesses (a 4,000-character
    // budget once left a 1,200-message story with the time and the room and nothing else).
    const add = (priority, title, lines, { trim = false, keep = 0 } = {}) => {
        lines = lines.filter(Boolean);
        if (lines.length) out.push({ priority, title, lines, trim, keep });
    };
    const ALL = Infinity;
    const loc0 = herePlace(s);
    // The newest message weighs 1.5, the rest of the recent text and the place 1.
    const fw = new Map([...sigWords(`${opts.recentText ?? ''} ${loc0 ? placePath(s, loc0).join(' ') : ''}`)].map(w => [w, 1]));
    for (const w of sigWords(opts.latestText ?? '')) fw.set(w, 1.5);
    const focus = {
        words: fw,
        rarity: rarityOf([...Object.values(s.facts).map(f => f.text), ...s.memories.map(m => m.text)]),
        names: Object.values(s.characters).filter(c => c.location && c.location === loc0).map(c => c.name.split(' ')[0].toLowerCase()),
    };

    // Time & place (always first)
    const loc = herePlace(s);
    add(0, 'Now', [
        // v0.99.41: weather is as of when it was set; "Sunrise breaking" still showed at dusk after a skip.
        `Time: ${formatLong(now)} (${partOfDay(now)})${s.clock.weather && !(s.clock.weatherAt && diffMinutes(s.clock.weatherAt, now) > 240) ? ` · Weather: ${s.clock.weather}` : ''}`,
        // v0.49.1: the next thing on the clock, at the top. A model once said "forty minutes" with
        // fourteen left, counting down from a number in the opening message instead of the clock.
        (() => {
            const next = Object.values(s.schedule ?? {}).filter(e => e.status === 'pending' && diffMinutes(now, e.at) > 0 && diffMinutes(now, e.at) <= 360)
                .sort((a, b) => diffMinutes(b.at, a.at))[0];
            if (!next) return '';
            const left = Math.round(diffMinutes(now, next.at));
            const span = left < 60 ? `${left} minute${left === 1 ? '' : 's'}` : relative(now, next.at).replace(/^in /, '');
            return `Next on the clock: ${next.title} at ${formatClock(next.at)}, ${span} from now. If anyone says how long is left, it is ${span}; times said in earlier messages are out of date.`;
        })(),
        // v0.77.1: a reply once said "only about half seven" with the clock at 5:56 PM.
        `When anyone says, thinks or checks what time it is, it is ${formatClock(now)}: never another time.`,
        // v0.78.2: how long the story has run. A reply on its second morning said "we're six days in".
        storyDayLine(opts.storyStart, now),
        loc ? `Location: ${placePath(s, loc).join(', ')}` : '',
        // v0.47.1: say whose home the room is in (a model once had a roommate suggest "your place" in their shared apartment).
        loc && s.places[loc]?.kind === 'room' && s.places[s.places[loc].parent]?.detail ? `${s.places[s.places[loc].parent].name}: ${s.places[s.places[loc].parent].detail}` : '',
        loc && s.places[loc]?.detail ? `In this room: ${s.places[loc].detail}` : '',
        loc && s.places[loc]?.parent && s.places[loc].kind === 'room' ? (() => {
            const rooms = Object.values(s.places).filter(p => p.parent === s.places[loc].parent && p.id !== loc && p.kind === 'room').map(p => p.name);
            return rooms.length && rooms.length <= 12 ? `Other rooms of ${s.places[s.places[loc].parent].name}: ${rooms.join(', ')}` : '';
        })() : '',
        s.offscreen && diffMinutes(s.offscreen.at, now) <= 30 ? `During the time skip (${formatClock(s.offscreen.from)}–${formatClock(s.offscreen.at)}) they also ${s.offscreen.text}; treat it as done, off-screen.` : '',
        // A scene summary goes stale: shown for 30 story minutes after it was set.
        // v0.99.81: older than ten minutes it says so (a half-hour-old "prepares to measure him" read as now).
        s.scene.summary && (!s.scene.summaryAt || diffMinutes(s.scene.summaryAt, now) <= 30) ? `Scene${s.scene.summaryAt && diffMinutes(s.scene.summaryAt, now) > 10 ? ` (as of ${formatClock(s.scene.summaryAt)}; things have moved on since)` : ''}: ${s.scene.summary}` : '',
    ]);

    add(0, 'Cards', gameLines(s, at => diffMinutes(at, now)));

    // Characters present, then elsewhere
    const chars = Object.values(s.characters);
    const here = chars.filter(c => loc && c.location === loc);
    const away = chars.filter(c => !(loc && c.location === loc));
    // v0.84.4: a mark on a part their clothes now cover can't be seen (dried come under a buttoned shirt).
    const MARK_ZONES = [[/chest|ribs|breast|tits|nipple/, 'chest'], [/belly|stomach|navel|waist/, 'waist'], [/cock|penis|balls|crotch|groin|pussy|vulva|pubic/, 'hips'], [/back\b|shoulder blade/, 'back'], [/thigh|\bleg/, 'legs']];
    const hidden = (s, id, m) => {
        const ex = exposure(s, id);
        if (!ex) return false;
        const t = `${m.where ?? ''} ${m.what ?? ''}`.toLowerCase();
        const zones = MARK_ZONES.filter(([re]) => re.test(t)).map(([, z]) => z);
        return zones.length > 0 && zones.every(z => ex[z] === 'covered');
    };
    const charBlock = c => {
        // v0.99.37: an outfit the Outfits pack picked, not yet shown: describe it so when it first shows, or say otherwise.
        const worn = itemsHeldBy(s, 'worn', c.id).map(i => itemLabel(i) + (i.picked ? ' [picked, not yet described]' : ''));
        const carried = itemsHeldBy(s, 'carried', c.id).map(i => itemLabel(i, s));
        const bits = [
            // v0.99.26: a made-up person's locked identity (NPC pack), so their age and background hold.
            npcOf(s, c.id) && `who: ${identityLine(npcOf(s, c.id), now)}`,
            // v0.99.39: age, gender and pronouns set by hand or filled by the people check (locked).
            !npcOf(s, c.id) && personLine(s, c.id) && `who: ${personLine(s, c.id)}`,
            // Posture and activity not updated for a while may be out of date; say when they were true.
            ...(() => {
                const old = c.doingAt && diffMinutes(c.doingAt, now) >= 6 ? ` (as of ${formatClock(c.doingAt)}; may have changed since)` : '';
                // v0.99.81: an activity set before their latest change of position may be over.
                const before = c.activity && c.activityAt && c.postureAt && c.activityAt < c.postureAt;
                return [c.posture && `posture: ${c.posture}${c.activity && !before ? '' : old}`, c.activity && (before ? `earlier, before that change of position: ${c.activity} (may be over; the posture is newer)` : `doing: ${c.activity}${old}`)];
            })(),
            // v0.92: a passing mood is shown next to the one they come back to, so a flat spell is not kept.
            (() => {
                const home = s.voices?.[c.id]?.home;
                // v0.99.88: a mood set before their latest change of position may have passed.
                if (c.mood && c.moodAt && c.postureAt && c.moodAt < c.postureAt) return `mood earlier, before that change of position: ${c.mood} (may have passed)${home ? `; usually ${home}` : ''}`;
                if (!home) return c.mood && `mood: ${c.mood}`;
                if (!c.mood) return `mood: ${home} (usual)`;
                const key = home.toLowerCase().split(/[\s,]+/)[0];
                return `mood: ${c.mood}${c.mood.toLowerCase().includes(key) ? '' : ` (usually ${home}; back to it once this passes)`}`;
            })(),
            c.appearance && (!c.appearanceAt || diffMinutes(c.appearanceAt, now) <= 120) && `looks: ${c.appearance}`,
            // v0.99.32: how they feel loved and show it (Love languages pack).
            loveLine(s, c.id),
            // v0.99.65: the lines of their personality this scene calls for (Personalities pack).
            personaLine(s, c.id, `${opts.recentText ?? ''} ${opts.latestText ?? ''}`),
            // v0.84.2: known to have nothing on is said plainly, so a stray fact about underwear can't win.
            worn.length ? `wearing: ${worn.join(', ')}${worn.some(w => w.endsWith('[picked, not yet described]')) ? ' (when these first show, describe them this way; a different outfit the story gives instead replaces them)' : ''}` : exposure(s, c.id) ? 'wearing: nothing (naked)' : 'wearing: (nothing recorded)',
            // v0.99.80: bared with no grooming on record: the model gave one woman the other's.
            exposure(s, c.id)?.hips === 'bare' && !groomingKnown(s, c.id) && 'grooming: not on record (it is not anyone else\'s; if it shows, describe it once, plainly, and keep it)',
            // v0.99.80: out at a business in only sleepwear or underwear (nobody dressed before leaving home).
            (() => { const u = underdressedOut(s, c.id); return u && `wears only ${u.join(', ')} out at a public place: unless the story sent them out like this on purpose, they dressed before leaving home; show what they actually have on now`; })(),
            carried.length && `holding/carrying: ${carried.join(', ')}`,
            ...meterLine(s, c.id),
            ...Object.values(s.cycles ?? {}).filter(cy => cy.owner === c.id && !(cy.private && c.player)).map(cy => cyclePhase(s, cy)?.phase?.text).filter(Boolean),
            marksOn(s, 'char', c.id).length && `on body: ${marksOn(s, 'char', c.id).map(m => `${m.what}${m.where ? ` (${m.where})` : ''}${m.drops ? ` — ${wetText(s, m)}` : ''}${hidden(s, c.id, m) ? ' — under clothes now, not visible' : ''}`).join('; ')}`,
        ].filter(Boolean);
        return `- ${c.name}${c.player ? ' (player)' : ''}: ${bits.join('; ')}`;
    };
    add(1, 'Present', here.map(charBlock), { keep: ALL });
    // v0.99.58: written profiles (char.profile), every turn, never cut: the card describes one person,
    // and a second lead with only a line of identity was given the card's history, family and words.
    const profiled = Object.values(s.characters).filter(c => c.profile && !c.player);
    add(0, 'Who they are (each is their own person: their history, family, job, body and words are theirs alone, never another\'s; the reply is written under one card but anyone may speak in it)',
        profiled.map(c => `- ${c.name}: ${c.profile.replace(/\s*\n+\s*/g, ' ')}`), { keep: ALL });
    // Someone in another room of the same home can be heard, called, or walk in.
    const home = loc && s.places[loc]?.kind === 'room' ? s.places[loc].parent : null;
    // v0.99.91: what someone off-scene was doing is left out after twelve hours: weeks after the
    // appointment, the piercer was still "holding the clamp steady, ready for the piercing".
    add(home ? 1 : 4, 'Elsewhere', away.map(c => {
        const same = home && c.location && s.places[c.location]?.parent === home;
        // v0.89: a fan drafted for a meetup has no place until they turn up.
        if (c.fan && !c.location) return `- ${c.name}: the fan "${c.fan.user}" on ${s.outlets?.[c.fan.outlet]?.name ?? 'the fan site'}, not met in person yet. They know this person only by that handle until ${c.name.split(' ')[0]} gives their name.`;
        const who = shortIdentity(npcOf(s, c.id));
        // v0.99.54: out until a stated time: said here, where the story looks for who can walk in.
        // A housemate at the gym "back by one" walked in at 10:20 when only the schedule had it.
        const back = same ? null : backEvents(s, c).find(e => diffMinutes(now, e.at) > 10);
        const first = c.name.split(' ')[0];
        const out = back ? ` — OUT until about ${formatClock(back.at)} (${relative(now, back.at)}). ${first} is not here and does not walk in, call out or appear before then, however natural an entrance would feel; ${first} comes back sooner only if the player's message brings ${first} back or ${first} texts first to say so` : '';
        return `- ${c.name}${who ? ` (${who})` : ''}: ${c.location ? placePath(s, c.location)[0] : 'location unknown'}${same ? ' (same home, another room: can be heard or called, cannot see in here)' : ''}${c.activity && !(c.activityAt && diffMinutes(c.activityAt, now) > 12 * 60) ? ` (${c.activity})` : ''}${out}`;
    }), { trim: 'end' });

    // Items lying around the current place (and its sub-places, e.g. furniture)
    if (loc) {
        const inside = new Set([loc]);
        let grew = true;
        while (grew) {
            grew = false;
            for (const p of Object.values(s.places)) if (p.parent && inside.has(p.parent) && !inside.has(p.id)) { inside.add(p.id); grew = true; }
        }
        // Clothes put away in a room (a wardrobe) are listed only once someone has moved them.
        const putAway = i => !i.movedAt && /garment|clothing|accessor|jewel|shoe|underwear|lingerie/i.test(i.kind ?? '');
        const all = Object.values(s.items).filter(i => i.holder?.type === 'place' && inside.has(i.holder.ref));
        const lying = all.filter(i => !putAway(i));
        const stored = all.length - lying.length;
        const byPlace = new Map();
        for (const i of lying) {
            const name = s.places[i.holder.ref]?.name ?? '?';
            if (!byPlace.has(name)) byPlace.set(name, []);
            byPlace.get(name).push(itemLabel(i, s));
        }
        const max = opts.maxRoomItems ?? 25;
        add(2, 'Objects here', [...byPlace].map(([p, list]) => `- ${p}: ${list.slice(0, max).join(', ')}${list.length > max ? `, +${list.length - max} more` : ''}`)
            .concat(stored ? [`- (plus ${stored} clothes and accessories put away)`] : []), { trim: 'end' });
    }

    // Schedule
    const events = Object.values(s.schedule).filter(e => e.status === 'pending' || e.status === 'due')
        .sort((a, b) => a.at.localeCompare(b.at));
    const horizon = opts.scheduleHorizonHours ?? 72;
    // v0.45.3: something due is never dropped, and the story is told to act on it. A passive
    // "should notice" line, buried mid-block, let a 10 AM call slide by during a long talk.
    // An empty channel, said at the top whenever the talk turns to it or to audience numbers: lower down,
    // the story still invented views and buyers for a channel nothing had been posted to (v0.59.2).
    {
        const talk = `${opts.recentText ?? ''} ${opts.latestText ?? ''}`.toLowerCase();
        // v0.75.3: also a channel not registered in the state: the story posted to one the tracker missed and invented its buyers.
        const empty = Object.values(s.outlets ?? {}).filter(o => (o.registered || o.fans || o.audience) && !Object.values(s.projects ?? {}).some(p => p.release?.outlet === o.id));
        const named = o => [o.name, o.handle].filter(Boolean).some(n => talk.includes(String(n).toLowerCase()));
        const numbers = /\b(views?|viewers?|followers?|subscribers?|subs|sales?|sold|buyers?|bought|traffic|clicks?|channel|profile|page|platform)\b/.test(talk);
        // v0.66: private messages to fans still waiting for an answer. The story invented a fan's
        // reply (with a price) overnight; a reply exists only when the page shows it.
        const clip = (t, n) => (t.length > n ? `${t.slice(0, n).replace(/\s+\S*$/, '')}…` : t);
        const asked = /\b(wrote back|written back|writes? back|repl(y|ied|ies)|answer(ed)?|messag\w*|dms?|inbox|offer\w*)\b/.test(talk);
        const waitingDm = Object.values(s.outlets ?? {}).filter(o => o.fans).flatMap(o => (o.inbox ?? [])
            .filter(m => m.outbound && diffMinutes(m.at, now) <= 14 * 24 * 60)
            .filter(m => asked || named(o) || talk.includes(String(m.user).toLowerCase()))
            .map(m => {
                // What the fan has written since, anywhere on the page: only that exists.
                const since = (o.inbox ?? []).filter(r => r.user === m.user && !r.outbound && diffMinutes(m.at, r.at) >= 0).sort((a, b) => a.at.localeCompare(b.at));
                const sent = `${m.by ? `${m.by.split(' ')[0]} messaged` : 'They messaged'} ${m.user} on ${o.name} privately (${formatLong(m.at)}): "${clip(String(m.text).replace(/^["“']+|["”']+$/g, ''), 160)}".`;
                const answer = since.length
                    ? `Since then ${m.user} has written only: ${since.slice(-3).map(r => `"${clip(String(r.text), 160)}"`).join(', ')}. Nothing else from them exists: no other reply, offer or price, until the page shows one.`
                    : `${m.user} has NOT written back. Nobody reads, quotes or reacts to a reply from ${m.user}, and no offer or price from them exists, until the page shows one.`;
                return `- ${sent} ${answer}`;
            }));
        // v0.75.4: a channel with videos on it gets its real numbers here too, whenever the talk turns
        // to it: with "0 sold" only in the project list, the story found three, then four, sales.
        const live = Object.values(s.outlets ?? {}).filter(o => o.registered && !empty.includes(o) && (named(o) || numbers));
        add(0, 'Platform facts', [...live.map(o =>
            `- ${o.name}${o.handle ? ` (${o.handle})` : ''} shows exactly this right now: ${outletFigures(s, o).join('; ')}. These are the only numbers on the page. No other sale, buyer, view, follower or subscriber exists; anyone who checks sees these.`),
        ...empty.filter(o => named(o) || numbers).map(o =>
            `- ${o.name}${o.handle ? ` (${o.handle})` : ''} is EMPTY: nothing has been posted there. Until a video is actually posted on it, it has 0 views, 0 followers, 0 subscribers and 0 sales, and nobody can watch or buy anything; time passing or promotion elsewhere does not change that. Do not describe any activity on it.`), ...waitingDm]);
    }
    add(1, 'Someone here tonight', encounterLines(s));
    add(1, 'Under the influence (where each one is; let it show in how they talk and move)', substanceLines(s, here.map(c => c.id), formatClock), { trim: 'end' });
    add(0, 'On screen', tubeLines(s));
    add(0, 'Live', liveLines(s));
    add(0, activeShoot(s) ? 'On set' : 'Shoots', shootLines(s, opts.recentText ?? null));
    // v0.99.91: a monthly duty missed several times is one line ("also missed: …"), not one per month.
    const dueList = [];
    for (const e of events.filter(e => e.status === 'due')) {
        const twin = dueList.find(x => x.title === e.title && x.detail === e.detail);
        if (twin) { (twin.alsoAt ??= []).push(twin.at); twin.at = e.at; } else dueList.push({ ...e });
    }
    add(0, 'Due now', dueList.map(e => {
        const late = diffMinutes(e.at, now);
        const what = `- ${e.title}${e.detail ? ` (${e.detail})` : ''}`;
        const ago = late >= 1 ? `, ${relative(e.at, now).replace(/^in /, '')} ago` : '';
        // Within three hours it is pressing; after that it is a loose end to bring up when it fits.
        if (late < 180) return `${what}: due at ${formatClock(e.at)}${ago}, and it has not happened yet. The people it involves have not forgotten it: in this reply they do it, or notice the time and say why it waits${late >= 15 ? ' (they are running late and know it)' : ''}. Only the player's character may decide to drop it.`;
        const also = e.alsoAt?.length ? ` (the same was also due ${e.alsoAt.map(a => formatLong(a)).join(' and ')}, and did not happen either)` : '';
        return `${what}: was due ${formatLong(e.at)}${ago}${also}, and still has not happened. The people it involves remember it: bring it up when it fits (do it, set a new time, or let the player's character drop it).`;
    }).concat(awaitLines(s, true)));
    // v0.99.91: accepted fan calls and meetups are appointments too. They lived only in the fan section,
    // which is cut first when the notes run long, so a call booked for tonight was not in the notes at all.
    const booked = Object.values(s.outlets ?? {}).flatMap(o => (o.inbox ?? []).filter(m => m.req && BOOKED_KINDS.includes(m.req.kind) && m.req.status === 'accepted' && m.req.callAt
        && diffMinutes(now, m.req.callAt) >= -120 && diffMinutes(now, m.req.callAt) <= horizon * 60).map(m => ({ o, m })))
        .sort((a, b) => a.m.req.callAt.localeCompare(b.m.req.callAt));
    add(2, 'Schedule', events.filter(e => e.status !== 'due' && diffMinutes(now, e.at) <= horizon * 60).map(e =>
            `- ${e.title}: ${formatLong(e.at)} (${relative(now, e.at)})${e.detail ? ` — ${e.detail}` : ''}`)
        .concat(booked.map(({ o, m }) => `- Booked on ${o.name}: ${REQUEST_KINDS[m.req.kind]} with ${m.user}, ${m.req.minutes >= 120 ? `${m.req.minutes / 60} hours` : `${m.req.minutes} min`}, ${formatLong(m.req.callAt)} (${diffMinutes(now, m.req.callAt) < 0 ? 'started already' : relative(now, m.req.callAt)}); accepted, paid when it happens`))
        .concat(events.some(e => e.status !== 'due' && diffMinutes(now, e.at) <= 180)
            ? [`- It is ${formatClock(now)} now. Scheduled things happen at their time: do not start them early, count down faster than the clock, or treat them as minutes away when they are not. Only the player's own choice moves them earlier.`]
            : []));

    // Daily life: opening hours that matter now, deliveries, texts, habits
    {
        const lines = [];
        const recent = String(opts.recentText ?? '').toLowerCase();
        const seen = new Set();
        const venue = (id, why) => {
            if (seen.has(id)) return;
            const st = openStatus(s, id);
            if (!st) return;
            seen.add(id);
            const prices = why ? offerText(s.places[id], why.startsWith('Here') ? HERE_OFFERS : 8) : '';
            lines.push(`- ${why}${s.places[id].name}${s.places[id].parent ? ` (${s.places[s.places[id].parent]?.name})` : ''}: ${st.text}${prices ? `; prices: ${prices}` : ''}`);
        };
        for (let p = herePlace(s); p; p = s.places[p]?.parent) venue(p, 'Here — ');
        for (const p of Object.values(s.places)) {
            if (seen.size >= 6) break;
            if (p.hours && p.name.length > 3 && recent.includes(p.name.toLowerCase())) venue(p.id, '');
        }
        for (const o of Object.values(s.orders ?? {})) {
            if (o.status === 'ordered') lines.push(`- Delivery on the way: ${o.items.join(', ')}${o.from ? ` from ${o.from}` : ''}, arrives ${formatLong(o.arrives)} (${relative(now, o.arrives)})`);
            else if (o.status === 'arrived') lines.push(`- Delivered and waiting${o.to ? ` at ${s.places[o.to]?.name}` : ''}: ${o.items.join(', ')}${o.from ? ` from ${o.from}` : ''} (arrived ${relative(now, o.arrives).replace(/^in /, '')})`);
        }
        const player = playerId(s);
        const herePeople = new Set(chars.filter(c => loc && c.location === loc).map(c => c.id));
        const texts = arrivedTexts(s);
        for (const id of herePeople) {
            const unread = texts.filter(x => x.to === id && !x.read);
            if (!unread.length) continue;
            const who = s.characters[id].name.split(' ')[0];
            if (id === player) lines.push(`- ${who}'s phone has ${unread.length} unread text${unread.length > 1 ? 's' : ''} (from ${[...new Set(unread.map(x => partyName(s, x.from)))].join(', ')}); only ${who} decides when to read them`);
            // v0.99.33: a text from days ago showed as "(4:16 PM)" and read as today's. Someone the
            // player can't speak for has read anything older than two days by now.
            else lines.push(...unread.filter(x => diffMinutes(x.at, now) <= 48 * 60).slice(-3).map(x => `- Unread text on ${who}'s phone from ${partyName(s, x.from)} (${String(x.at).slice(0, 10) === String(now).slice(0, 10) ? formatClock(x.at) : formatLong(x.at)}): "${x.text}"`));
        }
        // Recent texts someone here sent, or received and has read (last 24 hours).
        const convo = texts.filter(x => diffMinutes(x.at, now) <= 24 * 60 && (herePeople.has(x.from) || (herePeople.has(x.to) && x.read)))
            .slice(-4).map(x => `- Text ${partyName(s, x.from)} → ${partyName(s, x.to)} (${formatClock(x.at)}): "${x.text}"`);
        lines.push(...convo);
        lines.push(...awaitLines(s, false));
        const habits = Object.values(s.habits ?? {}).filter(h => h.who !== player && s.characters[h.who] && !h.private);
        const byWho = new Map();
        const routine = [];
        for (const h of habits) {
            const when = habitWhen(h), where = h.place ? s.places[h.place]?.name : '';
            const at = [when, where].filter(Boolean).join(', ');
            const st = habitNow(s, h);
            const bit = h.perWeek ? `${h.what} ${st.done} of ${h.perWeek} this week${st.doneToday ? ' (done today)' : ''}${at ? ` (${at})` : ''}` : `${h.what}${at ? ` (${at})` : ''}`;
            byWho.set(h.who, [...(byWho.get(h.who) ?? []), bit]);
            const first = s.characters[h.who].name.split(' ')[0];
            const week = h.perWeek ? `; ${st.done} of ${h.perWeek} this week` : '';
            if (st.now && st.late) routine.push(`- Last chance today for ${first}'s ${h.what}${at ? ` (${at})` : ''}${week}: it is ${formatClock(s.clock.now)} now, and the latest ${first} can start is ${st.startBy}. In this reply ${first} either heads out for it or says out loud that ${first} is skipping today, and why.`);
            // v0.57.1: the usual time has been on for 45 minutes and nobody has said a word about it in
            // the last few messages: the choice gets made out loud now (going, later, or skipping).
            else if (st.now && st.openFor >= 45 && opts.recentText != null && !mentions(opts.recentText, h, where))
                routine.push(`- It has been the usual time for ${first}'s ${h.what}${at ? ` (${at})` : ''} for ${spanWords(st.openFor)}, and nobody has mentioned it${h.perWeek ? ` (${st.done} of ${h.perWeek} this week)` : ''}. It is ${formatClock(s.clock.now)} now; ${first} can still start any time until ${st.startBy ?? 'the end of that window'}. In this reply ${first} brings it up in a natural way: going now, going later, or skipping today and why. ${first} chooses; it only has to be said.`);
            else if (st.now) routine.push(`- It is the usual time for ${first}'s ${h.what}${at ? ` (${at})` : ''}${week}. It is ${formatClock(s.clock.now)} now; ${first} can still start any time until ${st.startBy ?? 'the end of that window'}. ${first} would normally go, unless something more pressing or more fun is happening; at the next natural pause (an activity wrapping up, a change of room) ${first} brings it up: going, going later, or skipping today and why.`);
            else if (st.missed) routine.push(`- ${first} skipped ${h.what} today${week}.${st.behind ? ` That puts ${first} behind this week (${st.left} usual day${st.left === 1 ? '' : 's'} left).` : ''} ${first} knows it; it can come up (a shrug, a plan to make it up, or a pang about it).`);
            else if (st.behind && !st.doneToday) routine.push(`- ${first} is behind this week on ${h.what} (${st.done} of ${h.perWeek}, ${st.left} usual day${st.left === 1 ? '' : 's'} left) and notices it: restless, or planning to catch up.`);
        }
        for (const [who, bits] of byWho) lines.push(`- ${s.characters[who].name.split(' ')[0]}'s usual week: ${bits.join('; ')}. A real part of their life; it comes up in conversation and plans.`);
        if (routine.length) add(1, 'Routine (their real routine; let it show)', routine);
        add(3, 'Phones', phoneLines(s, herePeople, player), { trim: 'end' }); // goes before facts when space is short
        add(2, 'Daily life', lines, { trim: 'end' });
    }

    // World meters
    add(3, 'World', meterLine(s, 'world'));

    // Money
    const accounts = Object.values(s.accounts).map(a => `- ${a.name}: ${money(a.cents)}${a.growth ? ` (${growthText(a)}; kept, not spent on everyday things)` : ''}`);
    const debts = Object.values(s.debts).filter(d => d.cents).map(d => `- Owes ${money(d.cents)}: ${d.name}${d.due ? ` (${d.min > 0 ? `minimum payment ${money(Math.min(d.min, d.cents))} ` : ''}due ${formatLong(d.due)}, ${relative(now, d.due)})` : ''}`);
    add(2, 'Money', [...accounts, ...debts, ...splitLines(s)]);

    // Productions
    const outlets = Object.values(s.outlets ?? {});
    const projects = Object.values(s.projects ?? {});
    const pname = id => s.characters[id]?.name ?? id;
    add(0, 'Recording now', projects.filter(p => p.recording).map(p => `- The camera is ROLLING for "${p.title}" (since ${formatClock(p.recordingSince)})${p.participants.length ? ` — ${p.participants.map(pname).join(', ')}` : ''}.`));
    add(2, 'Projects', projects.filter(p => !['archived'].includes(p.stage) && !p.recording).slice(-8).map(p => {
        const d = p.deal && s.deals?.[p.deal];
        // Said plainly: a finished video that is not up anywhere is easy for the story to assume posted.
        // v0.78.1: the listing title and which release it was, so a comment on it is not read as about another video.
        const n = p.release ? releaseNumber(s, p) : 0;
        const rel = p.release ? `released on ${s.outlets[p.release.outlet]?.name ?? '?'}${p.release.title && p.release.title !== p.title ? ` as "${p.release.title}"` : ''} ${formatLong(p.release.at)}${n === 1 ? ' (their first release there)' : n ? ` (release #${n} there)` : ''}, ${p.sales} sold` : p.custom ? `${p.custom.user}'s custom, sent to them ${formatLong(p.custom.at)} (private: never posted on the channel)` : `${p.stage}; NOT posted anywhere yet`;
        return `- ${p.title} (${p.kind}): ${rel}${p.assets.length ? `; ${p.assets.length} file(s)` : ''}${!p.release && !p.custom && d ? `; release agreement ${dealStatus(d)}` : ''}${!p.release && !p.custom && !d ? '; no release agreement yet' : ''}`;
    }).concat(madeSoFar(), projects.length ? emptyChannels() : []));
    // v0.99.44: the player's posting schedule; kept near the top so a video due today is never trimmed.
    add(1, 'Posting schedule', postPlanLines(s));
    add(2, 'Creator gear', kitLines(s));
    add(1, 'Sponsorships', dealLines(s));
    // v0.99.36: the count said outright. A story that lists each video but never totals them drifted into calling
    // the next shoot their first, once a guest's first time on set was mentioned.
    function madeSoFar() {
        const done = ['recorded', 'editing', 'ready', 'released', 'archived'];
        const made = projects.filter(p => done.includes(p.stage));
        if (!made.length) return [];
        const byKind = {};
        for (const p of made) byKind[p.kind] = (byKind[p.kind] ?? 0) + 1;
        const parts = Object.entries(byKind).map(([k, n]) => `${n} ${k}${n === 1 ? '' : 's'}`);
        const posted = made.filter(p => p.release).length;
        return [`- Made so far: ${parts.join(', ')} (${posted} posted). Any shoot still to come is the next one after these, never their first; a guest's first time on set is only the guest's first.`];
    }
    // Kept with the projects (Platforms is trimmed early): a live channel with nothing on it has nothing to watch.
    function emptyChannels() {
        return outlets.filter(o => o.registered && !projects.some(p => p.release?.outlet === o.id))
            .map(o => `- ${o.name}${o.handle ? ` (${o.handle})` : ''} is registered but EMPTY: nothing has been posted there yet, so it has no views and nobody can watch or buy anything on it.`);
    }
    add(3, 'Platforms', outlets.map(o => {
        // v0.76: what kind of platform it is (a clip store sells no subscriptions, a tube site is free).
        const kind = o.kind && o.kind !== 'subscription' ? ` [${KIND_TEXT[o.kind]}]` : '';
        if (!o.registered) return `- ${o.name}${kind}: not registered`;
        const m = outletMoney(o, now);
        const metrics = Object.entries(o.metrics).map(([k, v]) => `${v.toLocaleString('en-US')} ${k}`).join(', ');
        // v0.96: what can be cashed out now, from what minimum, and when more clears.
        const short = m.cleared && m.min && m.cleared < m.min ? ` (${o.name} pays out from ${money(m.min)}, so none of it can be withdrawn yet)` : m.cleared ? ' (can be cashed out now)' : '';
        const next = m.nextAt ? `; the next held sales clear ${formatLong(m.nextAt).replace(/, \d{4}/, '')}${m.lastAt && m.lastAt !== m.nextAt ? ` and all ${money(m.holding)} on hold has cleared by ${formatLong(m.lastAt).replace(/, \d{4}/, '')}` : ''}${o.settleHour != null ? `, paid out automatically at the daily ${formatClock(`2000-01-01T${String(o.settleHour).padStart(2, '0')}:00:00`)} payout once ${money(m.min || 0)} has cleared` : ''}` : '';
        const cash = m.gross ? `; earned ${money(m.gross)} gross (after ${o.name}'s ${o.feePct}% cut: ${money(m.cleared + m.holding + m.paid)}), ${money(m.holding)} still on hold, ${money(m.cleared)} cleared and ready${short}, ${money(m.paid)} paid out${next}` : '';
        const posted = projects.filter(p => p.release?.outlet === o.id).length;
        const empty = posted ? '' : '; nothing posted there yet: the page has no videos, so nobody can watch, view or buy anything on it';
        return `- ${o.name}${kind}${o.handle ? ` (${o.handle})` : ''}: ${metrics || 'no audience yet'}${empty}${cash}`;
    }));

    // Relationships
    // v0.99.91: a summary or score is as old as its last update. Written in the first week and never
    // touched again, "platonic roommate" and "thinking over their offer to move in" were still shown,
    // undated, months after the move and the "wives" talk. An old summary now carries its date, and a
    // score nobody has changed in 30 story days (or since the start) is left out.
    const startAt = opts.storyStart ?? null;
    const ageDays = t => (t ? diffMinutes(t, now) / 1440 : startAt ? diffMinutes(startAt, now) / 1440 : 0);
    const rels = Object.values(s.relationships).filter(r => s.characters[r.from] && s.characters[r.to]).map(r => {
        // Zero means "none"; leaving those out keeps the line readable.
        const vals = Object.entries(r.values).filter(([k, v]) => v && ageDays(r.valuesAt?.[k]) <= 30).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).map(([k, v]) => `${k} ${v}`).join(', ');
        const old = r.summary && ageDays(r.summaryAt) > 21;
        const sum = old ? `${r.summary} (written ${r.summaryAt ? formatLong(r.summaryAt).split(',').slice(0, 2).join(',') : 'at the start'}; where the story has moved on since, the story wins)` : r.summary;
        return `- ${s.characters[r.from].name} → ${s.characters[r.to].name}: ${[sum, vals].filter(Boolean).join(' · ')}`;
    }).filter(l => !/:\s*$/.test(l));
    const media = mediaLines(s);
    if (media.cams.length) add(1, 'Camera', media.cams, { trim: 'end' });
    if (media.releases.length) add(3, 'Releases', media.releases, { trim: 'end' });
    add(2, 'Photos and videos', galleryLines(s), { trim: 'end' });
    if (media.prices.length) add(1, 'Prices to decide', media.prices);
    const mkt = marketingLines(s);
    if (mkt.length) add(3, 'Marketing', mkt, { trim: 'end' });
    const fans = fanLines(s, opts.recentText);
    if (fans.length) add(2, 'Fans', fans, { trim: 'end' });
    // v0.99.73: what the fan page's autopilot did lately: it is done, nobody needs to do it again.
    const auto = autopilotLines(s);
    if (auto.length) add(3, 'Done on the fan page in the background (already handled; mention it only if it comes up)', auto, { trim: 'start' });
    const soon = bookedSoon(s);
    if (soon.length) add(1, 'Booked on the fan page, coming up', soon);
    const crew = crewNote(s);
    if (crew) add(2, 'Fan page news someone may bring up', [crew]);
    const shops = businessLines(s);
    if (shops.length) add(3, 'Businesses they know', shops, { trim: 'end' });
    const people = residentLines(s, opts.recentText);
    if (people.named.length) add(2, `People in ${s.campaign?.world?.title ?? 'town'} mentioned lately`, people.named, { trim: 'end' });
    // v0.99.80: the people who work here are the ones the story uses (priority 1: a made-up piercer
    // ran a whole visit while the studio's own staff were cut for room).
    if (people.around.length) add(1, 'Who works or is usually here now (use these people for the jobs here; do not invent other staff)', people.around, { trim: 'end' });
    const arriving = arrivalLines(s, opts.latestText);
    if (arriving.length) add(0, 'Where the player\'s message takes them (they arrive there in this reply)', arriving, { keep: ALL });
    const econ = economyLines(s, opts.recentText);
    if (econ.work.length) add(1, 'Work', econ.work, { trim: 'end' });
    if (econ.going.length) add(3, `Jobs going in ${s.campaign?.world?.title ?? 'town'}`, econ.going, { trim: 'end' });
    if (econ.prices.length) add(3, 'Typical prices', econ.prices, { trim: 'end' });
    const cal = calendarLines(s, opts.recentText);
    const [today, tomorrow] = cal.weather ? cal.weather.split('; tomorrow: ') : [];
    const calLines = [
        ...(today && !s.clock.weather ? [`- ${today} (the story may vary it)`] : []),
        ...(tomorrow ? [`- Forecast tomorrow: ${tomorrow}`] : []),
        ...cal.today, ...(cal.coming.length ? ['Coming up:', ...cal.coming] : []),
    ];
    if (calLines.length) add(3, `${s.campaign?.world?.title ?? 'Town'} calendar`, calLines, { trim: 'end' });
    if (cal.news.length) add(3, `Local news (what someone checking the news would see)`, cal.news, { trim: 'end' });
    const services = serviceLines(s, opts.recentText);
    if (services.length) add(3, `Sites and businesses in ${s.campaign?.world?.title ?? 'town'} anyone can use`, services, { trim: 'end' });
    const gear = gearLines(s, opts.recentText), skills = skillLines(s, opts.recentText), trips = tripLines(s, opts.recentText), jobs = taskLines(s, opts.recentText);
    if (gear.length) add(2, 'Vehicles and gear (actual readings; use them: what the gauges show, what it sounds like, what it costs)', gear, { trim: 'end' });
    if (skills.length) add(2, 'Skills (how well each one actually does this; let results match)', skills, { trim: 'end' });
    const timers = timerLines(s);
    if (timers.length) add(1, 'Timers (real cooking times; things finish and spoil on the clock)', timers, { trim: 'end' });
    if (jobs.length) add(2, 'Skilled jobs (already settled: if someone tries now, this is how it goes; let the story match)', jobs, { trim: 'end' });
    if (trips.length) add(3, 'Getting there from here', trips, { trim: 'end' });
    const life = cityLifeLines(s);
    const city = [...cityLines(s), ...life.town];
    if (city.length) add(3, `Around ${s.campaign?.world?.title ?? 'town'} lately (public; people may have heard)`, city, { trim: 'start' });
    if (life.circle.length) add(3, 'In their circle lately', ['News from people they know, which they would have heard if they keep in touch. Bring it up only when it fits; never as a list.', ...life.circle], { trim: 'start' });
    const bonds = bondLines(s);
    if (bonds.milestones.length) add(1, 'Where they stand', ['Milestones already reached. Do not replay a first as if new, and do not move the relationship past its status unless both clearly choose to.', ...bonds.milestones], { trim: 'end', keep: 5 });
    if (bonds.drives.length) add(2, 'What pulls at them', ['Reasons to take initiative when the moment allows. They can ignore them; never force one into the scene.', ...bonds.drives], { trim: 'end' });
    // v0.69: standing go-aheads, and the ones gone unused long enough to bring up now.
    const permits = permitLines(s);
    if (permits.due.length) add(1, 'Use it now', permits.due, { trim: 'end' });
    // v0.70: pushing past a no is remembered.
    const pushed = pushLines(s);
    if (pushed.length) add(1, 'After a no', pushed, { trim: 'end' });
    if (permits.lines.length) add(2, 'Standing go-aheads (no need to ask; the one who gave it wants it used)', permits.lines, { trim: 'end' });
    add(2, 'Relationships', rels, { trim: 'end', keep: 8 });

    // Threads / goals
    // v0.99.15: an older thread says when it was opened, so its own "today" or "tomorrow" reads as
    // that day's (a Thursday to-do still said "today (Thursday)" on Sunday).
    const opened = t => {
        if (!t.at || String(t.at).slice(0, 10) === String(now).slice(0, 10)) return '';
        const days = Math.round(diffMinutes(`${String(t.at).slice(0, 10)}T00:00:00`, `${String(now).slice(0, 10)}T00:00:00`) / 1440);
        return ` (opened ${formatLong(t.at).split(',').slice(0, 2).join(',')}${days >= 1 ? `, ${days} day${days === 1 ? '' : 's'} ago` : ''})`;
    };
    // v0.99.33: a thread tied to its day ("get cuffs before tomorrow's shoot") stayed open for a week
    // and read as still to do. Once its day has passed it is shown as such.
    const pastDay = t => {
        if (!t.at) return false;
        const days = diffMinutes(`${String(t.at).slice(0, 10)}T00:00:00`, `${String(now).slice(0, 10)}T00:00:00`) / 1440;
        const words = `${t.title} ${t.detail ?? ''}`;
        return (days >= 1 && RELATIVE_DAY.test(words)) || namedDaysPassed(words, t.at, now) || (days >= 2 && /\btomorrow\b/i.test(words)) || (days > 7 && /\bthis week(end)?\b/i.test(words));
    };
    const openT = Object.values(s.threads).filter(t => t.status === 'open');
    add(2, 'Open threads', openT.filter(t => !pastDay(t)).map(t => `- ${t.title}${opened(t)}${t.detail ? `: ${t.detail}` : ''}`), { trim: 'end' });
    add(3, 'Plans whose day has passed (done or dropped off-page unless the story shows otherwise; never bring one up as still to do)', openT.filter(pastDay).map(t => `- ${t.title}${opened(t)}`), { trim: 'end' });

    // Facts with visibility
    const ai = aiSide(s);
    const recent = String(opts.recentText ?? '').toLowerCase();
    const useful = usefulKeys(Object.values(s.facts));
    // A keyed fact whose keys are all too general is treated as unkeyed: relevance decides.
    const keyHits = f => (f.keys ?? []).filter(k => useful(k) && keyHit(recent, String(k).toLowerCase())).length;
    // v0.98.1: a core fact needs no keyword to show.
    const triggered = f => f.tags?.includes('core') || !f.keys?.length || !f.keys.some(useful) || keyHits(f) > 0;
    // Most relevant first, so trimming removes the least relevant.
    // v0.48: standing permissions are rules between people, not background. They are never cut,
    // and the holder may act on them unprompted. Older chats saved them untagged, so wording counts too.
    const live = Object.values(s.facts).filter(f => factLive(s, f));
    const perms = live.filter(isPermission).map(f => {
        const knowers = f.knownBy.includes('all') ? null : f.knownBy.filter(id => ai.has(id)).map(id => s.characters[id]?.name).filter(Boolean);
        return knowers && !knowers.length ? null : `- ${f.text}`;
    }).filter(Boolean);
    add(1, 'Standing permissions', perms.length ? ['Given outright and still in force. Using one needs no new ask and settles any general rule about asking first, within its own terms and limits. The one who holds it may act on it on their own initiative, now and then when a moment suits, as a real person with that permission would.', ...perms] : [], { trim: 'end', keep: 6 });
    // v0.49: shorter "who knows" labels. Nothing when every AI-played character and the player
    // know it; with one AI-played character, "*" marks what only they know (one key line);
    // otherwise the names, and who does not know.
    const pid = playerId(s), playerFirst = s.characters[pid]?.name?.split(' ')[0];
    const aiIds = [...ai];
    const solo = aiIds.length === 1 && pid;
    let secrets = 0;
    const facts = live.filter(f => !isPermission(f)).filter(triggered).map((f, i) => {
        let line;
        if (f.knownBy.includes('all')) line = `- ${f.text}`;
        else {
            const knowers = f.knownBy.filter(id => ai.has(id));
            if (!knowers.length) return null; // only the player knows: keep it out of the AI's view
            const playerKnows = !pid || f.knownBy.includes(pid);
            // "Robin Hale (private) — hands: …" known only to Robin reads "* Robin — hands: …"
            const own = knowers.length === 1 ? s.characters[knowers[0]]?.name : null;
            const text = own ? f.text.replace(`${own} (private) — `, `${own.split(' ')[0]} — `) : f.text;
            if (playerKnows && knowers.length === aiIds.length) line = `- ${text}`;
            else if (solo && !playerKnows) { line = `- * ${text}`; secrets++; }
            else line = `- (${knowers.map(id => s.characters[id]?.name?.split(' ')[0]).join(', ')}${playerKnows ? '' : `; not ${playerFirst}`}) ${text}`;
        }
        // v0.94.2: "tonight" in a fact from yesterday read as tonight: such a fact says when it was said.
        if (f.at && (RELATIVE_DAY.test(f.text) || /\b(sun|mon|tues|wednes|thurs|fri|satur)day\b/i.test(f.text)) && String(f.at).slice(0, 10) !== String(s.clock.now).slice(0, 10)) line += ` (said ${formatLong(f.at).split(', ').slice(0, 2).join(', ')})`;
        // Recent facts matter most: a day old adds 0.5, a week old about 0.1 (v0.32.2; before,
        // ties kept the oldest and the newest things the story established were cut first).
        const hours = f.at ? Math.max(0, (toMs(s.clock.now) - toMs(f.at)) / 36e5) : 1e4;
        // v0.57.1: what the story established in play in the last two story days is this session's
        // continuity; it outranks the campaign's background facts.
        // v0.98: "core" facts (the backstory a reply leans on: when they lost their jobs, how long
        // they've known each other) are always shown; long notes used to trim them off the end.
        const fresh = (!!f.played && hours <= 48) || !!f.tags?.includes('core');
        return { line, i, fresh, score: relevance(f.text, focus) + Math.min(1.5, 0.75 * keyHits(f)) + 1 / (1 + hours / 24) + (fresh ? 2 : 0) };
    }).filter(Boolean).sort((a, b) => b.score - a.score || b.i - a.i);
    const factKey = secrets ? [`(* = only ${s.characters[aiIds[0]]?.name?.split(' ')[0]} knows; ${playerFirst} does not)`] : [];
    // v0.49: the most relevant facts outrank city listings and business detail; the rest stay
    // low and are trimmed first (before, a busy story could cut facts down to two lines).
    // Recent ones always join the twelve most relevant (up to 40 of them; past that, the least relevant wait in "More facts").
    const TOP = 12;
    const top = facts.filter((f, n) => n < TOP || (f.fresh && n < TOP + 40));
    const rest = facts.filter(f => !top.includes(f));
    // v0.90.1: a long list of agreements read as a rulebook, and the model played the character who
    // set them as a manager who restates and enforces them. Settled means quiet.
    const settled = facts.length ? ['(Settled things. They show quietly in what people do: nobody recites, restates or enforces them, and none is a reason to set a new rule. What happened before is only what these notes and the chat show: never invent a past event ("yesterday I…").)'] : [];
    add(2, 'Established facts', facts.length ? [...settled, ...factKey, ...top.map(f => f.line)] : [], { trim: 'end', keep: 14 });
    add(4, 'More facts', rest.map(f => f.line), { trim: 'end' });

    // Memories: importance + relevance to the moment + a little recency
    const n = s.memories.length;
    const mems = s.memories.map((m, i) => ({ m, score: m.weight + 4 * relevance(m.text, focus) + (n > 1 ? 0.5 * i / (n - 1) : 0) }))
        .sort((a, b) => b.score - a.score).slice(0, opts.maxMemories ?? 12);
    add(2, 'Memories', mems.map(x => `- ${x.m.text}`), { trim: 'end', keep: 6 });

    // Beliefs, mistakes and things a character missed while out of the room
    const believed = beliefLines(s, { words: [...focus.words.keys()] });
    if (believed.length) add(1, 'What they believe', ['Write each character from what they believe, not from the truth; they act on mistakes until they find out.', ...believed.map(l => `- ${l}`)], { trim: 'end' });

    // Physical presence: positions, what is uncovered, contact and what it physically means
    const phys = physicalLines(s, { extra: opts.anticipate ?? [] });
    add(1, 'Bodies and contact', [
        ...phys.presence.map(l => `- ${l}`),
        ...(phys.intimate ? [`${phys.aftermath ? 'Right after sex' : phys.heading ? 'Sex is starting' : 'Sex is happening'}. ${s.physical?.intimateNote ?? 'Write the bodies concretely from the details below, as the one watching or touching meets them (what is seen, felt, tasted, smelled, heard), along with how bodies respond (wetness, hardness, fluids); do not skip past them or keep it vague.'}`] : []),
        ...(phys.view.length ? [phys.intimate ? 'In view right now:' : 'In view right now (what the others can plainly see or feel; describe it when it matters, as it is):', ...phys.view.map(l => `- ${l}`)] : []),
        ...(phys.fresh.length ? ['Just happened, still fresh (show it and the mess it leaves, not just that it happened):', ...phys.fresh.map(l => `- ${l}`)] : []),
        ...(phys.notes.length || phys.just.length ? ['Physical reality (use it in the prose when it matters; describe, never recite numbers):', ...phys.just.map(l => `- ${l}`), ...phys.notes.map(l => `- ${l}`)] : []),
    ], { keep: ALL });
    // v0.85: arousal, wants and tells while a sex scene is on (state/bed.js); show it, never recite numbers.
    add(1, 'In bed', bedLines(s, Object.values(s.characters).filter(c => loc0 && c.location === loc0).map(c => c.id)), { keep: ALL });

    // Marks on things in this scene
    const inScene = new Set([loc0, ...Object.values(s.places).filter(p => p.parent === loc0).map(p => p.id)]);
    add(1, 'Marks on things here', Object.values(s.marks ?? {}).filter(m =>
        (m.on.type === 'place' && inScene.has(m.on.ref)) ||
        (m.on.type === 'item' && (s.items[m.on.ref]?.holder?.type !== 'place' || inScene.has(s.items[m.on.ref]?.holder?.ref)))).map(m =>
        `- ${m.on.type === 'item' ? s.items[m.on.ref]?.name : s.places[m.on.ref]?.name}: ${m.what}${m.where ? ` (${m.where})` : ''}${m.drops ? ` — ${wetText(s, m)}` : ''}`));

    // Character traits: AI-played characters fully; the player only for traits marked shared
    const traitLines = [];
    for (const [who, groups] of Object.entries(s.traits ?? {})) {
        const c = s.characters[who];
        // v0.89: a fan not met yet stays a handle until they turn up.
        if (!c || (c.fan && !c.location)) continue;
        for (const [group, vals] of Object.entries(groups)) {
            // keyed traits (like keyed facts) appear only when their trigger words come up
            const shown = Object.entries(vals).filter(([, v]) => (!c.player || v.shared) && (!v.keys?.length || v.keys.some(k => keyHit(recent, k))));
            if (shown.length) traitLines.push(`- ${c.name} — ${group}: ${shown.map(([k, v]) => `${k}: ${v.value}`).join('; ')}`);
        }
    }
    add(2, 'Character traits', traitLines.map((l, i) => ({ l, i, sc: relevance(l, focus) })).sort((a, b) => b.sc - a.sc || a.i - b.i).map(x => x.l), { trim: 'end', keep: 4 });

    // Summaries of messages the model can no longer see (oldest are trimmed first)
    if (opts.chapters?.length) add(2, 'Earlier in the story (messages no longer in view)', opts.chapters.map(c => `- ${c}`), { trim: 'start', keep: ALL });

    // Agreements and limits: consent-relevant, so high priority.
    const name = id => s.characters[id]?.name ?? id;
    const limits = Object.values(s.limits ?? {}).filter(l => s.characters[l.who]);
    add(1, 'Limits', limits.map(l => `- ${name(l.who)}: ${l.text}${l.firm ? ' (firm)' : ' (soft; may change)'}`), { keep: ALL });
    const LABEL = { agreed: 'AGREED', pending: 'PROPOSED, not agreed yet', recheck: 'AGREED WHILE IMPAIRED, needs a sober re-check', declined: 'DECLINED', withdrawn: 'WITHDRAWN' };
    // v0.99.33: a proposal nobody answered for a day is old news (one was still "PROPOSED, not
    // agreed yet" a week after it happened); it is shown as such instead of as an open question.
    const stale = d => dealStatus(d) === 'pending' && d.at && diffMinutes(d.at, now) > 24 * 60;
    LABEL.stale = 'OLD PROPOSAL, never formally answered (it may have happened or been dropped since; go by the story)';
    // v0.99.40: an agreed plan tied to its day ("ten minutes tonight before Saturday's meet") stayed
    // AGREED a week on and read as still to come. Once its day has passed it says so, and any
    // agreement from an earlier day says when it was made.
    const dayGone = d => {
        if (!d.at) return false;
        const words = `${d.title} ${d.terms.join(' ')}`;
        const days = diffMinutes(`${String(d.at).slice(0, 10)}T00:00:00`, `${String(now).slice(0, 10)}T00:00:00`) / 1440;
        return (days >= 1 && RELATIVE_DAY.test(words)) || namedDaysPassed(words, d.at, now);
    };
    LABEL.past = 'AGREED, and its day has passed (done or dropped off-page unless the story shows otherwise; never bring it up as still to do)';
    const when = d => !d.at || String(d.at).slice(0, 10) === String(now).slice(0, 10) ? '' : ` (${formatLong(d.at).split(', ').slice(0, 2).join(', ')})`;
    const deals = Object.values(s.deals ?? {}).map(d => ({ d, st: stale(d) ? 'stale' : dealStatus(d) === 'agreed' && dayGone(d) ? 'past' : dealStatus(d) })).filter(({ st }) => LABEL[st]);
    add(1, 'Agreements', deals.map(({ d, st }) => {
        const who = d.parties.map(p => {
            const r = d.responses[p];
            return `${name(p)}: ${r.answer === 'pending' ? 'no answer yet' : r.answer}${r.impaired ? ' (impaired)' : ''}`;
        }).join(', ');
        return `- ${LABEL[st]}${when(d)}: ${d.title}${d.terms.length ? ` — terms: ${d.terms.join('; ')}` : ''} [${who}]`;
    }), { keep: ALL });
    add(1, 'Current conditions', activeNotes(s).map(n => `- ${n}`), { keep: ALL });
    if (s.notes) add(1, 'Notes', [s.notes], { keep: ALL });
    return out;
}

/**
 * Pack sections under a character budget. Lowest priority (highest number) goes first:
 * trimmable sections lose lines one at a time down to one line, then the section is dropped.
 * Returns the text, dropped section titles, and how many lines were trimmed per section.
 */
export function pack(secs, budget) {
    const order = secs.map((x, i) => ({ ...x, lines: [...(x.lines ?? String(x.text).split('\n'))], i, alive: true }));
    const size = x => x.title.length + 2 + x.lines.reduce((a, l) => a + l.length + 1, -1);
    let total = order.reduce((a, x) => a + size(x) + 2, -2);
    const dropped = [], trimmed = {};
    const byDrop = [...order].sort((a, b) => b.priority - a.priority || b.i - a.i);
    const cut = (x, floor) => {
        floor = Math.max(floor, x.keep ?? 0);
        while (total > budget && x.trim && x.lines.length > floor) {
            const l = x.trim === 'start' ? x.lines.shift() : x.lines.pop();
            total -= l.length + 1;
            trimmed[x.title] = (trimmed[x.title] || 0) + 1;
        }
        // v0.99.91: a line that introduces a list (ends in ":") never stays without its list. The notes
        // once said "exactly this is new since they last looked:" with nothing after it.
        if (trimmed[x.title] && x.trim === 'end') while (x.lines.length > 1 && /:\s*$/.test(x.lines.at(-1))) { total -= x.lines.pop().length + 1; trimmed[x.title]++; }
    };
    // Pass 1 (v0.49), one priority level at a time from the lowest: trim its lists to their three
    // most relevant lines; at levels 3 and below, then drop its sections whole, before anything
    // more important is touched. (Before, every list was cut to three lines first, so low city
    // listings outlived the most relevant facts.)
    const levels = [...new Set(byDrop.map(x => x.priority))].filter(p => p > 0).sort((a, b) => b - a);
    for (const lvl of levels) {
        if (total <= budget) break;
        const xs = byDrop.filter(x => x.priority === lvl);
        for (const x of xs) cut(x, 3);
        if (lvl < 3) continue;
        for (const x of xs) {
            if (total <= budget) break;
            cut(x, 1);
            if (total > budget && !x.keep) { total -= size(x) + 2; x.alive = false; dropped.push(x.title); }
        }
    }
    // Pass 2: trim to one line, then drop whole sections.
    for (const x of byDrop.filter(x => x.alive)) {
        if (total <= budget || x.priority === 0) break; // never drop "Now"
        cut(x, 1);
        if (total > budget && !x.keep) {
            total -= size(x) + 2;
            x.alive = false;
            dropped.push(x.title);
        }
    }
    let text = order.filter(x => x.alive).map(x => `${x.title}:\n${x.lines.join('\n')}`).join('\n\n');
    // Kept sections may run past the budget; only what is left over beyond them is cut short.
    const floor = order.filter(x => x.alive && (x.keep || x.priority === 0)).reduce((a, x) => a + size(x) + 2, 0);
    const limit = Math.max(budget, floor);
    if (text.length > limit) text = text.slice(0, limit - 1) + '…';
    return { text, dropped, trimmed };
}

export function renderPrompt(s, { budget = 4000, header, ...opts } = {}) {
    const head = header ?? '[Story state — authoritative continuity notes. Keep the reply consistent with them (including how much time has passed); where the character description, scenario or World Info says otherwise, these notes are newer and win. Do not mention these notes.]';
    const { text, dropped, trimmed } = pack(sections(s, opts), Math.max(200, budget - head.length - 1));
    return { text: `${head}\n${text}`, dropped, trimmed };
}

// ---------- grooming and dressing for going out (v0.99.80) ----------
const GROOM_FACT = /\b(groom\w*|pubic|landing strip|bush|trimmed|shaved smooth|waxed)\b/i;
const aboutOf = f => [].concat(f.about ?? []);
export function groomingKnown(s, id) {
    if (Object.keys(s.traits?.[id] ?? {}).some(g => /groom/i.test(g))) return true;
    return Object.values(s.facts ?? {}).some(f => aboutOf(f).includes(id) && GROOM_FACT.test(f.text));
}
const UNDER_WORDS = /\b(briefs|boxers?|panties|panty|thong|g-string|knickers|bra|bralette|undershirt|tanga|hipsters?|lingerie|underwear)\b/i;
const SLEEP_WORDS = /\b(pajamas?|pyjamas?|sleep\w*|nightgown|nightie|nightshirt|bathrobe|robe|slippers|onesie)\b/i;
const NOT_STREET = /\b(pool|beach|spa|sauna|bath\w*|swim\w*|gym|hot tub)\b/i;

/** Names of what someone wears if that is only sleepwear or underwear and they are out at a business, else null. */
export function underdressedOut(s, id) {
    const c = s.characters?.[id];
    let b = c?.location ? s.places[c.location] : null;
    while (b && (b.kind === 'room' || !b.kind) && b.parent) b = s.places[b.parent];
    if (!b || !(b.hours || Object.keys(b.offers ?? {}).length) || NOT_STREET.test(`${b.name} ${b.kind ?? ''}`)) return null;
    const worn = Object.values(s.items ?? {}).filter(i => i.holder?.type === 'worn' && i.holder.ref === id && coverage(i).zones.length);
    if (!worn.length) return null;
    const words = i => `${i.name} ${i.kind ?? ''}`;
    const street = i => coverage(i).zones.includes('hips') && !UNDER_WORDS.test(words(i)) && !SLEEP_WORDS.test(words(i));
    const inside = x => { for (let p = x; p; p = s.places[p]?.parent) if (p === b.id) return true; return false; };
    // Street clothes taken off here (on a piercing table, in a fitting room) mean they came dressed.
    if (Object.values(s.items).some(i => i.owner === id && i.holder?.type === 'place' && inside(i.holder.ref) && street(i))) return null;
    if (!worn.some(i => SLEEP_WORDS.test(words(i))) && worn.some(street)) return null;
    return worn.map(i => i.name);
}

// ---------- arriving somewhere (v0.99.80) ----------
// The reply to "we step inside the studio" was written while the scene was still at home, so the
// prompt had neither the studio nor its staff, and the model made up a room and a piercer.
const MOVE_WORDS = /\b(?:go(?:es|ing)?|went|head(?:s|ed|ing)?|walk(?:s|ed|ing)?|step(?:s|ped|ping)?|arriv\w*|get(?:s|ting)? to|got to|driv(?:e|es|ing)|drove|ride|rode|enter(?:s|ed|ing)?|pull(?:s|ed)? up|make (?:it|our way|their way) to|show up|turn up|inside|into)\b/i;
const escRe = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The known place (not a room, not where they are) the player's newest message goes to, or null. */
export function arrivingAt(s, text) {
    const t = String(text ?? '');
    if (!t || !MOVE_WORDS.test(t)) return null;
    const here = herePlace(s);
    const inHere = id => { for (let x = here; x; x = s.places[x]?.parent) if (x === id) return true; return false; };
    const hits = Object.values(s.places ?? {}).filter(p => p.name && p.name.length >= 5 && p.kind !== 'room'
        && !inHere(p.id) && new RegExp(`(?<![\\w'’])${escRe(p.name)}(?![\\w'’])`, 'i').test(t));
    return hits.sort((a, b) => b.name.length - a.name.length)[0] ?? null;
}

function arrivalLines(s, text) {
    const p = arrivingAt(s, text);
    if (!p) return [];
    const detail = String(p.detail ?? '').trim();
    const staff = staffAt(s, p.id);
    return [
        `- ${placePath(s, p.id).join(', ')}${p.hours ? ` (hours ${p.hours})` : ''}.${detail ? ` ${detail.length > 700 ? `${detail.slice(0, 700).replace(/\s+\S*$/, '')}…` : detail}` : ''} Describe it this way, not as some other room.`,
        ...(staff.length ? ['Working there now (these are the people they meet; do not invent other staff for these jobs):', ...staff] : []),
    ];
}

// ---------- texts people are waiting on, and texts from people who are not here (v0.57) ----------
const first = (s, v) => String(partyName(s, v)).split(' ')[0];
const lookupName = (s, name) => Object.values(s.characters).find(c => c.name === name)?.id ?? '';
const whenText = (s, t) => String(t).slice(0, 10) === String(s.clock.now).slice(0, 10) ? formatClock(t) : formatLong(t);

/** Due replies (for "Due now") or the ones still on their way (for "Daily life"). */
function awaitLines(s, due) {
    const player = playerId(s);
    return openAwaits(s).filter(w => w.due === due && (!due || diffMinutes(w.at, s.clock.now) < 48 * 60)).map(w => {
        const who = first(s, w.who), from = partyName(s, w.from);
        if (!due) return `- ${who} is waiting to hear back from ${from} about ${w.about} (since ${whenText(s, w.since)}). No reply yet; it comes by itself when it comes, so do not have it arrive early.`;
        const head = `- A reply comes now: ${from} texts ${who} back about ${w.about} (${who} has been waiting since ${whenText(s, w.since)}).`;
        const tail = 'Write what it says from what the story knows about them and the situation; it does not have to be good news.';
        return w.who === player
            ? `${head} In this reply ${who}'s phone buzzes and the lock screen shows it is from ${from}, with the first line as a preview; ${who} decides when to open it. ${tail}`
            : `${head} In this reply ${who}'s phone buzzes and ${who} reads it, or glances at it and leaves it for later if busy. ${tail}`;
    });
}

/** Phones: people elsewhere can text when they have a reason. Any campaign, no setup. */
function phoneLines(s, here, player) {
    if (!here.size) return [];
    // Who could text: characters who are elsewhere, and the world's residents tied to someone here
    // (friends, family, a building manager, a work contact), with how they know them.
    const hereNames = new Set([...here].map(id => s.characters[id]?.name).filter(Boolean));
    // A fan not met yet has no number to text from (they write on the fan site).
    const away = Object.values(s.characters).filter(c => !here.has(c.id) && c.id !== player && !(c.fan && !c.location)).map(c => c.name);
    for (const r of Object.values(s.residents ?? {})) {
        if (hereNames.has(r.name) || away.includes(r.name) || s.characters[lookupName(s, r.name)]) continue;
        const ties = (r.ties ?? []).filter(t => hereNames.has(t.to));
        if (!ties.length) continue;
        const same = ties.every(t => t.text === ties[0].text);
        // "Pat Lowe (Robin: sister)"; one tie shared by everyone here needs no name.
        away.push(`${r.name} (${same && ties.length === hereNames.size && ties.length > 1 ? ties[0].text : ties.map(t => `${hereNames.size > 1 ? `${String(t.to).split(' ')[0]}: ` : ''}${t.text}`).join('; ')})`);
    }
    away.splice(14);
    const texts = arrivedTexts(s);
    const last = texts.filter(x => here.has(x.to)).at(-1);
    const p = player && here.has(player) ? first(s, player) : null;
    return [
        `- People who are not here can text the people who are, when they have a real reason: a reply they owe, a plan or a change of plans, news, a worry, a favor, work. When a text arrives, show the phone buzzing and who it is from${p ? `; a text to ${p} shows only the lock-screen preview until ${p} opens it` : ''}. No reason, no text: at most one unprompted text in a few hours of story time.`,
        ...(away.length ? [`- Elsewhere right now (they could text): ${away.join(', ')}.`] : []),
        `- Last text to anyone here: ${last ? `${partyName(s, last.from)}, ${relative(last.at, s.clock.now).replace(/^in /, '')} ago` : 'none yet in this story'}.`,
    ];
}

// Does recent talk mention a habit? Its own words ("gym", "yoga", "weights") or its place's name.
const HABIT_GENERIC = new Set(['session', 'sessions', 'class', 'classes', 'occasional', 'usual', 'moderate', 'light', 'heavy', 'some']);
function mentions(text, h, where) {
    const low = String(text ?? '').toLowerCase();
    const words = String(h.what).toLowerCase().split(/[^a-z]+/).filter(w => w.length >= 3 && !HABIT_GENERIC.has(w));
    return words.some(w => new RegExp(`\\b${w.replace(/s$/, '')}`).test(low)) || (!!where && low.includes(String(where).toLowerCase()));
}
const spanWords = m => m < 60 ? `${m} minutes` : m < 120 ? `over an hour` : `about ${Math.round(m / 60)} hours`;
