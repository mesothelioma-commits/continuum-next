// Scene Director: turn the tracked state into an image prompt for SillyTavern's
// Image Generation (ComfyUI or any other source the user configured there).
//
// Deterministic and local: no model call. It only describes what can be seen
// from the chosen viewpoint: people in the room, their lasting look, what is
// visible of their clothing and body for the shot, pose, contact and the setting.
// Private facts, measurements and anything covered stay out.

import { partOfDay } from './clock.js';
import { CONTACT_TEXT, exposure, coverage, lightAt, poseOf, ZONES } from './state/physical.js';
import { tattooZones } from './state/media.js';

export const VIEWS = {
    scene: { label: 'Scene', zones: ['head', 'chest', 'waist', 'hips', 'back', 'arms', 'hands'], size: null, phrase: 'medium shot' },
    wide: { label: 'Wide', zones: ZONES, size: [1216, 832], phrase: 'wide shot, full bodies, the room visible' },
    portrait: { label: 'Portrait', zones: ['head', 'chest', 'waist', 'arms', 'hands'], size: [832, 1216], phrase: 'portrait, waist up', one: true },
    close: { label: 'Close-up', zones: ['head'], size: [832, 1216], phrase: 'close-up of the face', one: true },
    pov: { label: 'Through the player\'s eyes', zones: ['head', 'chest', 'waist', 'hips', 'back', 'arms', 'hands', 'legs'], size: null, phrase: 'first-person point of view' },
    room: { label: 'Room only', zones: [], size: [1216, 832], phrase: 'interior view, no people', empty: true },
};

// Lasting look from body facts ("Robin Hale — Hair: Long wavy honey-blonde hair.").
const LOOK_KEYS = [
    [/^hair$/i, 'hair'], [/^eye colou?r$/i, 'eyes'], [/^skin tone$/i, 'skin'], [/^body type$|^build$/i, 'build'],
    [/^facial hair$/i, 'facial'], [/^freckles$/i, 'freckles'],
];
const ZONE_OF_SCAR = [[/eyebrow|face|cheek|lip|chin|forehead|nose/i, 'head'], [/arm|hand|wrist/i, 'arms'], [/leg|knee|thigh/i, 'legs']];

function factsAbout(s, id) {
    const name = s.characters[id]?.name ?? '';
    return Object.values(s.facts ?? {}).filter(f => f.tags?.includes('body') && !f.tags.includes('learned') && (f.about === id || (!f.about && f.text.startsWith(name + ' —'))));
}

const clean = t => String(t ?? '').replace(/\s+/g, ' ').replace(/[.;]+\s*$/, '').trim();
const low = t => { const x = clean(t); return /^[A-Z][a-z]/.test(x) ? x[0].toLowerCase() + x.slice(1) : x; };
const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
/** Strip characters the image command could misread (pipes, macros, quotes). */
export const safe = t => String(t ?? '').replace(/[|{}<>"`\\]/g, ' ').replace(/\s+/g, ' ').trim();

export function lookOf(s, id) {
    const c = s.characters[id];
    const out = {};
    for (const f of factsAbout(s, id)) {
        const m = f.text.match(/—\s*([^:]+):\s*(.+)$/);
        if (!m) continue;
        const key = LOOK_KEYS.find(([re]) => re.test(m[1].trim()))?.[1];
        if (key) out[key] = low(m[2]);
        if (/^scars?/i.test(m[1].trim()) && !/none/i.test(m[2])) {
            out.scars = low(m[2]);
            out.scarZone = ZONE_OF_SCAR.find(([re]) => re.test(m[2]))?.[1] ?? null;
        }
    }
    return { visual: clean(c?.visual), ...out };
}

const PLACE_RE = [[/\b(shoulder|back|spine)/, 'back'], [/\b(thighs?|legs?|calf|ankle|knee)/, 'legs'], [/\b(sleeve|arms?|forearm|wrist|bicep)/, 'arms'], [/\b(chest|breast|ribs?|sternum)\b/, 'chest'], [/\b(hips?|pelvi|groin)/, 'hips'], [/\b(belly|stomach|navel|waist)/, 'waist'], [/\b(neck|face|ears?)\b/, 'head']];
function tattooText(s, id, zones) {
    const f = factsAbout(s, id).find(x => /tattoo/i.test(x.text) && !/\bno tattoos?\b|:\s*none/i.test(x.text));
    if (!f) return '';
    // In shot and uncovered (bare or see-through). Unknown clothing: only arms, hands and head.
    const ex = exposureOf(s, id);
    const shown = tattooZones(s, id).filter(z => zones.includes(z) && (ex ? ex[z] === 'bare' || ex[z] === 'sheer' : ['arms', 'hands', 'head'].includes(z)));
    if (!shown.length) return '';
    // Keep the sentences about zones in shot, plus ones that name no place (colours, style).
    const sentences = f.text.replace(/^.*?tattoos?( and locations)?:\s*/i, '').split(/(?<=\.)\s+/).map(clean).filter(Boolean);
    const zoneOf = t => PLACE_RE.filter(([re]) => re.test(t.toLowerCase())).map(([, z]) => z);
    const keep = sentences.filter(t => { const z = zoneOf(t); return !z.length || z.some(x => shown.includes(x)); });
    return `tattoos: ${keep.map((t, i) => i ? t : low(t)).join('; ')}`;
}

/** Visible clothing: items covering a shown zone, outer layers only. */
function clothing(s, id, zones) {
    const worn = Object.values(s.items).filter(it => it.holder?.type === 'worn' && it.holder.ref === id);
    const cov = worn.map(it => ({ it, c: coverage(it) }));
    const UNDER = /\b(bra|bralette|panties|panty|briefs?|thong|underwear|boxers?|knickers|g-string)\b/i;
    return cov.filter(({ it, c }) => {
        const inShot = c.zones.length ? c.zones.some(z => zones.includes(z)) : zones.includes('head');
        if (!inShot) return false;
        if (UNDER.test(it.name) && c.zones.length && cov.some(o => o.it !== it && !UNDER.test(o.it.name) && !o.c.sheer && !o.c.open && c.zones.every(z => o.c.zones.includes(z)))) return false;
        return true;
    }).map(({ it, c }) => `${clean(it.name)}${c.open ? ' (open)' : ''}${it.condition && !c.open ? ` (${clean(it.condition)})` : ''}`);
}

/** Exposure, treating "Naked" in the looks as nothing worn when no clothing is tracked. */
function exposureOf(s, id) {
    const ex = exposure(s, id);
    if (!ex && /\b(naked|nude)\b/i.test(s.characters[id]?.appearance ?? '')) return Object.fromEntries(ZONES.map(z => [z, 'bare']));
    return ex;
}

function nudity(s, id, zones) {
    const ex = exposureOf(s, id);
    if (!ex) return { text: '', bare: [] };
    const bare = zones.filter(z => !['head', 'hands', 'arms', 'feet', 'back'].includes(z) && ex[z] === 'bare');
    const torso = ['chest', 'waist', 'hips'].filter(z => zones.includes(z));
    if (torso.length && torso.every(z => ex[z] === 'bare')) return { text: zones.includes('hips') ? 'nude' : 'topless', bare };
    if (bare.length) return { text: `bare ${bare.join(', ')}`, bare };
    return { text: '', bare };
}

const nm = (s, id) => (s.characters[id]?.name ?? id).split(' ')[0];

function poseText(s, c, people) {
    const bits = [];
    const pose = poseOf(c);
    if (pose) bits.push(pose);
    const p = c.position;
    if (p?.to && people.includes(p.to)) {
        if (p.distance) bits.push({ touching: `touching ${nm(s, p.to)}`, close: `close to ${nm(s, p.to)}`, near: `near ${nm(s, p.to)}`, apart: `apart from ${nm(s, p.to)}`, 'across the room': `across the room from ${nm(s, p.to)}` }[p.distance] ?? '');
        if (p.facing === 'away') bits.push(`facing away from ${nm(s, p.to)}`);
    }
    if (p?.legs && !['uncrossed'].includes(p.legs)) bits.push(`legs ${p.legs}`);
    return bits.join(', ');
}

/** Who appears for this view. */
export function castFor(s, { view = 'scene', focus = null, viewer = null } = {}) {
    const v = VIEWS[view] ?? VIEWS.scene;
    const player = viewer ?? Object.values(s.characters).find(c => c.player)?.id ?? null;
    const place = s.scene?.location ?? s.characters[player]?.location ?? null;
    if (!place || v.empty) return { place, people: [], player };
    let people = Object.values(s.characters).filter(c => c.location === place).map(c => c.id);
    if (view === 'pov' && player) people = people.filter(id => id !== player);
    if (v.one) {
        const pick = focus && people.includes(focus) ? focus : people.find(id => id !== player) ?? people[0];
        people = pick ? [pick] : [];
    } else if (focus && people.includes(focus)) {
        people = [focus, ...people.filter(id => id !== focus)];
    }
    return { place, people, player };
}

/**
 * Build the image prompt.
 * Returns { prompt, negative, people, width, height, warnings }.
 */
export function directScene(s, { view = 'scene', focus = null, viewer = null, direction = '' } = {}) {
    const v = VIEWS[view] ?? VIEWS.scene;
    const { place, people, player } = castFor(s, { view, focus, viewer });
    const warnings = [];
    if (!place) warnings.push('No scene location is tracked, so the setting is left out.');
    const light = place ? lightAt(s, place) : 'lit';
    if (light === 'dark' && !v.empty) warnings.push('The room is dark: nobody could see much. The picture will be dim.');

    const parts = [];
    const count = people.length;
    const who = count === 0 ? '' : count === 1 ? 'one person' : `${NUM[count] ?? count} people`;
    parts.push([who, v.phrase].filter(Boolean).join(', '));
    if (view === 'pov' && player) parts.push(`seen through ${nm(s, player)}'s eyes`);

    const described = [];
    for (const id of people) {
        const c = s.characters[id];
        const look = lookOf(s, id);
        const zones = v.zones;
        const bits = [];
        if (look.visual) bits.push(look.visual);
        if (look.hair) bits.push(look.hair);
        if (look.eyes && zones.includes('head')) bits.push(`${look.eyes} eyes`);
        if (look.skin) bits.push(`skin ${look.skin}`);
        if (look.freckles && zones.includes('head')) bits.push(`freckles: ${look.freckles}`);
        if (look.facial && zones.includes('head')) bits.push(look.facial);
        if (look.build && zones.length > 2) bits.push(`build: ${look.build}`);
        if (look.scars && (!look.scarZone || zones.includes(look.scarZone))) bits.push(look.scars);
        const tat = tattooText(s, id, zones);
        if (tat) bits.push(tat);
        const nude = nudity(s, id, zones);
        const clothes = clothing(s, id, zones);
        if (nude.text) bits.push(nude.text);
        if (clothes.length) bits.push(`wearing ${clothes.join(', ')}`);
        if (!nude.text && !clothes.length && exposure(s, id) === null && !/\b(naked|nude)\b/i.test(c.appearance ?? '')) {
            warnings.push(`${nm(s, id)}'s clothing is not tracked; the picture will guess it.`);
        }
        const pose = view === 'close' ? '' : poseText(s, c, people);
        if (pose) bits.push(pose);
        if (c.activity && view !== 'close') bits.push(low(c.activity));
        if (c.appearance && !/^\s*(naked|nude)\s*$/i.test(c.appearance)) bits.push(low(c.appearance));
        if (c.mood) bits.push(`${low(c.mood)} expression`);
        if (!look.visual) warnings.push(`${nm(s, id)} has no picture look (age, build) set; add one in the People tab for consistent pictures.`);
        described.push(`${c.name.split(' ')[0]}: ${bits.join(', ')}`);
    }
    parts.push(...described);

    // Contact between people in shot
    for (const k of Object.values(s.contacts ?? {})) {
        if (people.includes(k.a) && people.includes(k.b) && CONTACT_TEXT[k.kind]) parts.push(`${nm(s, k.a)} ${CONTACT_TEXT[k.kind]} ${nm(s, k.b)}`);
    }

    if (place) {
        const pl = s.places[place];
        const parent = pl?.parent ? s.places[pl.parent]?.name : null;
        const detail = clean(String(pl?.detail ?? '').replace(/\bLight:\s*[^.]*\.?/i, '').replace(new RegExp(`^${(parent ?? '#').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.?\\s*`), ''));
        parts.push(`setting: ${low(pl?.name ?? place)}${detail ? `, ${low(detail)}` : ''}`);
    }
    const lightText = { dark: 'very dark, barely lit', dim: 'dim low light', lit: '' }[light] ?? '';
    const tod = s.clock?.now ? partOfDay(s.clock.now) : '';
    parts.push([tod, lightText].filter(Boolean).join(', '));
    if (s.clock?.weather) parts.push(`weather outside: ${low(s.clock.weather)}`);
    if (direction.trim()) parts.push(clean(direction));

    const negative = count === 0 ? 'people, person' : count === 1 ? 'multiple people, extra person' : 'extra people, merged bodies, extra limbs';
    const prompt = safe(parts.filter(Boolean).join('. '));
    return { prompt, negative, people, width: v.size?.[0] ?? null, height: v.size?.[1] ?? null, warnings: [...new Set(warnings)] };
}

/** Slash command that renders `prompt` with SillyTavern's Image Generation. */
export function imagineCommand({ prompt, negative, width, height }) {
    const args = ['extend=false'];
    if (negative) args.push(`negative="${safe(negative)}"`);
    if (width && height) args.push(`width=${width}`, `height=${height}`);
    return `/imagine ${args.join(' ')} ${safe(prompt)}`;
}

export { isImageMessage } from './state/history.js';
