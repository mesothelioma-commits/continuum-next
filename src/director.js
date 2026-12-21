// Scene Director: turn the tracked state into an image prompt for SillyTavern's
// Image Generation (ComfyUI or any other source the user configured there).
//
// Deterministic and local: no model call. It only describes what can be seen
// from the chosen viewpoint: people in the room, their lasting look, what is
// visible of their clothing and body for the shot, pose, contact and the setting.
// Private facts, measurements and anything covered stay out.

import { partOfDay } from './clock.js';
import { CONTACT_TEXT, exposure, coverage, lightAt, poseOf, ZONES } from './state/physical.js';
import { SHOT_ZONES, tattooZones } from './state/media.js';
import { actLine } from './state/physical.js';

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

// ---------- v0.79: shots taken in the story ----------
const SHOT_WORDS = { wide: 'wide shot, full bodies', medium: 'medium shot', close: 'close-up', selfie: 'selfie', pov: 'first-person point of view' };
const MARK_ZONES = [[/\b(face|lips?|mouth|chin|cheeks?|neck|hair)\b/, 'head'], [/\b(chest|breasts?|tits|nipples?)\b/, 'chest'], [/\b(belly|stomach|navel|waist)\b/, 'waist'], [/\b(hips?|pussy|groin|crotch|cock|penis|ass|butt|thighs?)\b/, 'hips'], [/\b(back|shoulders?)\b/, 'back'], [/\b(legs?|knees?|calf|ankles?)\b/, 'legs'], [/\b(hands?|fingers?|arms?|wrists?)\b/, 'arms']];
const cap = t => (t ? t[0].toUpperCase() + t.slice(1) : t);

/** What is on someone that this shot shows (marks with no place count as shown). */
function marksShown(s, id, zones) {
    return Object.values(s.marks ?? {}).filter(m => m.on?.type === 'char' && m.on.ref === id && !m.cleared)
        .filter(m => { const z = MARK_ZONES.filter(([re]) => re.test(String(m.where).toLowerCase())).map(([, x]) => x); return !z.length || z.some(x => zones.includes(x)); })
        // "her juices on his fingers" already says where: add the place only when the words do not.
        .map(m => { const w = low(m.where); return `${low(m.what)}${w && !String(m.what).toLowerCase().includes(w.split(/[ ,]/)[0]) ? ` on ${w}` : ''}`; })
        .slice(0, 3);
}
/** A title that only names the person and the time ("Photo of Robin, 5:42 PM") says nothing about the moment. */
const plainTitle = t => /^(photo|picture|video|clip|selfie)( of [^,]+)?(, \d{1,2}:\d{2}\s*[ap]m)?$/i.test(clean(t));

/** One person as the camera sees them: { name, bits }. */
function personInShot(s, id, zones, people, { close = false, planned = false } = {}) {
    const c = s.characters[id];
    const look = lookOf(s, id);
    const bits = [];
    if (look.visual) bits.push(look.visual);
    if (look.hair && zones.includes('head')) bits.push(look.hair);
    if (look.eyes && zones.includes('head')) bits.push(`${look.eyes} eyes`);
    if (look.skin) bits.push(`${look.skin} skin`);
    if (look.facial && zones.includes('head')) bits.push(look.facial);
    if (look.build && zones.length > 2) bits.push(look.build);
    const tat = tattooText(s, id, zones);
    if (tat) bits.push(tat);
    // v0.80: a storyboard is a plan: what they wear and do now says nothing about the shoot.
    if (!planned) {
        const nude = nudity(s, id, zones);
        if (nude.text) bits.push(nude.text);
        const clothes = clothing(s, id, zones);
        if (clothes.length) bits.push(`wearing ${clothes.join(', ')}`);
        bits.push(...marksShown(s, id, zones));
        const pose = close ? '' : poseText(s, c, people);
        if (pose) bits.push(pose);
        if (c.mood) bits.push(`${low(c.mood)} expression`);
    }
    return { id, name: nm(s, id), bits: bits.map(clean).filter(Boolean), looked: !!look.visual };
}

/**
 * v0.79: the prompt for a photo or a video frame as it was taken in the story.
 *   people      ids the camera saw;  holder  who held it (null: set down or on a tripod)
 *   shot        wide | medium | close | selfie | pov;  kind  photo | video
 *   orientation vertical | horizontal (default: vertical for a held phone, horizontal set down)
 *   style       tags (SDXL) | sentences;  moment  what is happening (a beat, a mark's note)
 * Returns { prompt, negative, width, height, warnings }.
 */
export function directShot(s, { people = [], holder = null, shot = 'medium', kind = 'photo', orientation = null, style = 'tags', moment = '', direction = '', plan = null } = {}) {
    const zones = SHOT_ZONES[shot] ?? SHOT_ZONES.medium;
    const warnings = [];
    // v0.80: plan { room, wardrobe }: a storyboard frame of a shoot not filmed yet.
    const place = (plan ? plan.room : null) ?? s.scene?.location ?? null;
    const light = place ? lightAt(s, place) : 'lit';
    const placed = !holder;
    const vertical = (orientation ?? (placed ? 'horizontal' : 'vertical')) === 'vertical';
    const by = holder ? nm(s, holder) : '';
    const medium = kind === 'video' ? 'still frame from amateur home video' : 'amateur smartphone photo';
    const camera = shot === 'selfie' ? `selfie at arm's length${by ? `, taken by ${by}` : ''}`
        : shot === 'pov' ? `first-person point of view${by ? ` from ${by}'s eyes, ${by}'s hands in frame` : ''}, handheld`
        : placed ? `${SHOT_WORDS[shot] ?? 'medium shot'}, camera set down and left running, static angle`
        : `${SHOT_WORDS[shot] ?? 'medium shot'}${by ? `, shot by ${by}` : ''}, handheld`;
    const list = people.filter(id => s.characters[id]);
    const who = list.map(id => personInShot(s, id, zones, list, { close: shot === 'close', planned: !!plan }));
    const wardrobe = plan?.wardrobe ? clean(plan.wardrobe) : '';
    for (const p of who) if (!p.looked) warnings.push(`${p.name} has no picture look (age, build) set; add one in the People tab for consistent pictures.`);
    if (light === 'dark') warnings.push('The room is dark: the picture will be dim.');
    const acts = plan ? [] : Object.values(s.acts ?? {}).filter(x => (list.includes(x.a) || x.a === holder) && (list.includes(x.b) || x.b === holder)).map(x => actLine(s, x));
    const contact = plan ? [] : Object.values(s.contacts ?? {}).filter(k => list.includes(k.a) && list.includes(k.b) && CONTACT_TEXT[k.kind]).map(k => `${nm(s, k.a)} ${CONTACT_TEXT[k.kind]} ${nm(s, k.b)}`);
    const pl = place ? s.places[place] : null;
    const setting = pl ? low(pl.name ?? place) : '';
    const lightText = { dark: 'very dark, barely lit', dim: 'dim low light', lit: '' }[light] ?? '';
    const tod = s.clock?.now ? partOfDay(s.clock.now) : '';
    const count = list.length === 0 ? 'no people' : list.length === 1 ? 'one person' : `${NUM[list.length] ?? list.length} people`;
    let prompt;
    if (style === 'sentences') {
        const lines = [`${cap(medium)}, ${camera}, ${vertical ? 'vertical' : 'horizontal'} frame, showing ${count}.`];
        if (moment && !plainTitle(moment)) lines.push(`The moment: ${clean(moment)}.`);
        for (const p of who) lines.push(`${p.name}: ${p.bits.join(', ')}.`);
        if (wardrobe) lines.push(`Wearing: ${wardrobe}.`);
        if (acts.length) lines.push(`${acts.join('. ')}.`);
        if (contact.length) lines.push(`${cap(contact.join(', '))}.`);
        if (setting) lines.push(`In ${setting}${tod ? `, ${tod}` : ''}${lightText ? `, ${lightText}` : ''}.`);
        if (direction.trim()) lines.push(`${clean(direction)}.`);
        prompt = lines.join(' ');
    } else {
        // SDXL reads tags: no names (it does not know them), the look first.
        // The moment is the most specific thing about the shot: it goes first.
        const tags = [medium, camera, count];
        if (moment && !plainTitle(moment)) tags.push(clean(moment));
        for (const p of who) tags.push(...p.bits);
        if (wardrobe) tags.push(`wearing ${wardrobe}`);
        if (acts.length) tags.push(...acts.map(a => a.replace(/^[^:]*:\s*/, '')));
        if (contact.length) tags.push(...contact);
        if (setting) tags.push(setting);
        tags.push(tod, lightText);
        if (direction.trim()) tags.push(clean(direction));
        prompt = tags.map(t => clean(t).toLowerCase()).filter(Boolean).join(', ');
    }
    const negative = ['text, watermark, logo, extra limbs, deformed hands', list.length === 1 ? 'extra person, second person' : list.length > 1 ? 'extra people, merged bodies' : 'people, person', 'professional studio lighting'].join(', ');
    return { prompt: safe(prompt), negative, width: vertical ? 832 : 1216, height: vertical ? 1216 : 832, warnings: [...new Set(warnings)] };
}

/**
 * v0.79: a prompt for an outside video tool, always plain sentences: who, what moves over about
 * five seconds, and how the camera moves.
 */
export function videoPrompt(s, { people = [], holder = null, shot = 'medium', orientation = null, moment = '', plan = null } = {}) {
    const placed = !holder;
    const vertical = (orientation ?? (placed ? 'horizontal' : 'vertical')) === 'vertical';
    const by = holder ? nm(s, holder) : '';
    const zones = SHOT_ZONES[shot] ?? SHOT_ZONES.medium;
    const list = people.filter(id => s.characters[id]);
    const lines = [`Amateur ${vertical ? 'vertical' : 'horizontal'} phone video, about five seconds, real and unpolished.`];
    lines.push(shot === 'selfie' ? `${by || 'One of them'} holds the phone at arm's length, selfie style; the frame wobbles a little.`
        : shot === 'pov' ? `First-person view from ${by || 'the person filming'}, one-handed; the camera moves with their body and their hands come into frame.`
        : placed ? 'The camera is set down and does not move; people move in and out of the frame.'
        : `${by} films handheld${shot === 'close' ? ', close in' : shot === 'wide' ? ', from across the room' : ''}, with small natural shakes${shot === 'close' ? '' : ' and a slow push in'}.`);
    for (const id of list) {
        const p = personInShot(s, id, zones, list, { planned: !!plan });
        lines.push(`${p.name}: ${p.bits.slice(0, 8).join(', ')}.`);
    }
    if (plan?.wardrobe) lines.push(`Wearing: ${clean(plan.wardrobe)}.`);
    const acts = plan ? [] : Object.values(s.acts ?? {}).filter(x => (list.includes(x.a) || x.a === holder) && (list.includes(x.b) || x.b === holder)).map(x => actLine(s, x));
    const doing = plan ? [] : [...acts, ...list.map(id => s.characters[id]?.activity ? `${nm(s, id)} is ${low(s.characters[id].activity)}` : '').filter(Boolean)];
    if (moment && !plainTitle(moment)) lines.push(`What happens: ${clean(moment)}.`);
    if (doing.length) lines.push(`${cap(doing.join('; '))}; the motion is continuous and natural.`);
    const place = (plan ? plan.room : null) ?? s.scene?.location;
    if (place) {
        const light = lightAt(s, place);
        lines.push(`Setting: ${low(s.places[place]?.name ?? place)}, ${partOfDay(s.clock.now)}${light === 'dim' ? ', dim light' : light === 'dark' ? ', nearly dark' : ''}.`);
    }
    return safe(lines.join(' '));
}

/** Slash command that renders `prompt` with SillyTavern's Image Generation. */
export function imagineCommand({ prompt, negative, width, height, quiet = false }) {
    const args = ['extend=false'];
    // v0.79: quiet keeps the picture out of the chat; the command returns its path.
    if (quiet) args.push('quiet=true');
    if (negative) args.push(`negative="${safe(negative)}"`);
    if (width && height) args.push(`width=${width}`, `height=${height}`);
    return `/imagine ${args.join(' ')} ${safe(prompt)}`;
}

export { isImageMessage } from './state/history.js';
