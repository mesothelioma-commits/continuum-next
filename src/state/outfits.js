// Outfits pack (v0.99.37): when someone in the scene has no clothes recorded, the background model picks
// what they are wearing from their description, facts, the clothes they own, the place, the hour, the
// weather and the day's plans. A pick is real worn clothing marked "picked" until the story shows it;
// anything the story itself puts on them over the same part of the body replaces the pick.

import { charId, fail, herePlace, itemId } from './model.js';
import { coverage, exposure } from './physical.js';
import { diffMinutes, formatClock, formatLong } from '../clock.js';
import { hash } from './hash.js';

// v0.99.62: what someone wears at home by choice ("lingerie"), set by hand. A standing rule lost to
// 600 clothes in the room list: dressing, the model reached for bike shorts. Now dressing at home names
// pieces of the kind they own, and the Outfits pack sees those first.
const PREF_KINDS = {
    lingerie: {
        top: /\b(bra|bralette|balconette|plunge|bustier|corset|camisole|cami|chemise|babydoll|teddy|bodysuit|negligee|slip|basque)\b/i,
        bottom: /\b(panties|panty|thong|g-string|knickers|hipsters?|tanga)\b/i,
        extra: /\b(stockings?|garter|suspenders?|thigh-highs?|robe|kimono|peignoir)\b/i,
        not: /\b(sports?|t-shirt|athletic|running|nursing|stretch cotton|seamless)\b/i,
    },
};
const prefOf = (s, id) => s.dressPrefs?.[id] ?? null;
/** Whether a piece is of the kind someone prefers, and which part (top, bottom, extra). */
function prefPart(pref, it) {
    const k = PREF_KINDS[pref?.home];
    const name = `${it.name} ${it.detail ?? ''}`;
    // v0.99.63: a sports or t-shirt bra is a bra, but not what someone means by lingerie.
    if (k) { if (k.not?.test(it.name)) return null; for (const part of ['top', 'bottom', 'extra']) if (k[part].test(it.name)) return part; return null; }
    const words = [].concat(pref?.home ?? []).map(w => String(w).toLowerCase());
    return words.some(w => name.toLowerCase().includes(w)) ? 'top' : null;
}
const buildingOf = (s, id) => { let p = s.places?.[id]; while (p && (p.kind === 'room' || !p.kind) && p.parent) p = s.places[p.parent]; return p?.id ?? null; };

export const outfitConfig = s => (s.outfitConf?.on ? s.outfitConf : null);
// Someone picked for (or tried and left) is not asked about again for this long, unless by hand.
export const TRY_HOURS = 6;
const GARMENT_KIND = /garment|cloth|accessor|jewel|shoe|underwear|lingerie|sleepwear|swim/i;
// A fact about what someone wears, sleeps in or dresses for.
const CLOTHES_FACT = /\b(wears?|wearing|wore|dress(?:es|ed)?|clothes|clothing|lingerie|style|outfits?|underwear|bras?|panties|naked|nude|pajamas|sleepwear|uniform|robe|gym clothes)\b/i;
const str = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const wornBy = (s, who) => Object.values(s.items ?? {}).filter(i => i.holder?.type === 'worn' && i.holder.ref === who);
const isGarment = it => GARMENT_KIND.test(it.kind ?? '') || coverage(it).zones.length > 0;

/** Someone's clothes are unknown: nothing that covers anything is recorded on them and they are not known naked. */
export const unknownClothes = (s, id) => exposure(s, id) === null;

/** Nothing the story itself put on them covers anything: their clothes are unknown or only picked. */
export const onlyPicked = (s, id) => wornBy(s, id).every(i => i.picked || !coverage(i).zones.length);

// Words that show sex in the story's latest lines: no outfit is picked on its own while it happens.
const SEX_TEXT = /\b(pussy|cock|clit|cunt|dick|cum|orgasm\w*|fuck(?:s|ed|ing)?|thrust\w*|nipples?|naked|nude)\b/i;
/** Sex is happening: the engine's record (touching, an act) or the latest story lines say so. */
export function sexNow(s, texts = []) {
    const here = herePlace(s);
    const ids = new Set(Object.values(s.characters ?? {}).filter(c => c.location === here).map(c => c.id));
    if (Object.values(s.contacts ?? {}).some(c => ids.has(c.a) && ids.has(c.b) && ['oral', 'intercourse', 'hand-penis', 'hand-pussy', 'hand-breast', 'foreplay'].includes(c.kind))) return true;
    if (Object.values(s.acts ?? {}).some(x => ids.has(x.a) && ids.has(x.b))) return true;
    return texts.slice(-2).some(t => SEX_TEXT.test(String(t ?? '')));
}

/** People in the scene whose clothes are unknown and who were not picked for in the last TRY_HOURS. */
export function outfitCandidates(s, { texts = [] } = {}) {
    if (!outfitConfig(s) || sexNow(s, texts)) return [];
    const here = herePlace(s);
    if (!here) return [];
    return Object.values(s.characters ?? {}).filter(c => c.location === here && unknownClothes(s, c.id)
        && !(s.outfitConf.tried?.[c.id] && diffMinutes(s.outfitConf.tried[c.id], s.clock.now) < TRY_HOURS * 60)).map(c => c.id);
}

/** Clothes someone could put on from what they own: owned and put away, or put away where they live. */
export function closetOf(s, id) {
    const c = s.characters[id];
    const home = c?.home ?? null;
    return Object.values(s.items ?? {}).filter(i => isGarment(i) && (i.holder?.type === 'place' || i.holder?.type === 'nowhere')
        && !i.movedAt && (i.owner === id || (!i.owner && home && i.holder.ref === home))
        // Clothes, not watches, ties and caps: what covers more than the head.
        && coverage(i).zones.some(z => z !== 'head'))
        // v0.99.62: what they choose to wear at home comes first, so it is among the 50.
        .sort((a, b) => (prefPart(prefOf(s, id), b) ? 1 : 0) - (prefPart(prefOf(s, id), a) ? 1 : 0)).slice(0, 50);
}

/** Where someone's put-away clothes are kept (the place most of their owned clothes sit), else where they are. */
function closetPlace(s, id) {
    const n = {};
    for (const i of Object.values(s.items ?? {})) if (i.owner === id && i.holder?.type === 'place' && !i.movedAt && isGarment(i)) n[i.holder.ref] = (n[i.holder.ref] ?? 0) + 1;
    const best = Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0];
    return best ?? s.characters[id]?.location ?? null;
}

/** A pick goes back: a closet piece to where it was, a made-up piece away. */
function unpick(s, it) {
    if (it.picked?.from) { it.holder = it.picked.from; delete it.movedAt; delete it.picked; }
    else delete s.items[it.id];
}

/**
 * Called after automatic tracking moves or adds a piece of clothing. A pick the story touches becomes
 * the story's own; a garment the story puts on someone replaces any pick over the same part of the body.
 */
export function storyDresses(s, it) {
    if (!it) return;
    if (it.picked) { delete it.picked; return; }
    if (it.holder?.type !== 'worn') return;
    const zones = new Set(coverage(it).zones);
    if (!zones.size) return;
    for (const o of wornBy(s, it.holder.ref)) if (o.picked && o.id !== it.id && coverage(o).zones.some(z => zones.has(z))) unpick(s, o);
}

/** Picked pieces whose kind of garment the reply names: the story has now shown them. */
export function shownOps(s, replyText) {
    const t = String(replyText ?? '').toLowerCase();
    if (!t || !outfitConfig(s)) return [];
    const out = [];
    for (const it of Object.values(s.items ?? {})) {
        if (!it.picked || it.holder?.type !== 'worn') continue;
        const head = it.name.toLowerCase().replace(/[^a-z\s-]/g, ' ').trim().split(/\s+/).pop();
        if (head && head.length > 2 && new RegExp(`(?<![a-z])${head}(?:s|es)?(?![a-z])`).test(t)) out.push({ op: 'outfit.shown', item: it.id });
    }
    return out;
}

const DRESSING = /\b(get(?:s|ting)? dressed|dress(?:es|ing)?\b(?! up as)|chang(?:e|es|ing) (?:into|clothes|out of)|puts? (?:something|clothes|some clothes) on|putting (?:something|clothes) on|throws? (?:something|some clothes) on|pulls? (?:on|something on)|slips? (?:into|on)|after (?:the|our|a) shower|getting ready)\b/i;
const OUT = /\b(gym|heading out|head out|go(?:ing)? out|errands?|leav(?:e|ing) for|work|restaurant|out to (?:dinner|lunch|eat))\b/i;
/**
 * v0.99.62: someone in the scene with a home-wear choice is getting dressed at home: name pieces of
 * that kind from their own clothes (a different set each hour), as a line for the scene note, or ''.
 */
export function dressingNote(s, text) {
    if (!DRESSING.test(String(text ?? ''))) return '';
    const player = Object.values(s.characters ?? {}).find(c => c.player);
    const here = player?.location;
    const lines = [];
    for (const c of Object.values(s.characters ?? {})) {
        const pref = prefOf(s, c.id);
        if (!pref || c.player || c.location !== here) continue;
        const closet = closetPlace(s, c.id);
        if (!closet || buildingOf(s, closet) !== buildingOf(s, c.location)) continue;
        const mine = Object.values(s.items ?? {}).filter(i => isGarment(i) && i.holder?.type === 'place' && (i.owner === c.id || (!i.owner && i.holder.ref === closet)));
        const parts = { top: [], bottom: [], extra: [] };
        for (const i of mine) { const p = prefPart(pref, i); if (p) parts[p].push(i); }
        const seed = parseInt(hash(`${c.id}|${String(s.clock.now).slice(0, 13)}`).slice(-6), 36);
        const pick = (list, k) => (list.length ? list[(seed + k * 7919) % list.length].name : null);
        const set = [pick(parts.top, 0), pick(parts.bottom, 1), pick(parts.extra, 2)].filter(Boolean);
        if (!set.length) continue;
        const first = c.name.split(' ')[0];
        const kind = PREF_KINDS[pref.home] ? pref.home : [].concat(pref.home).join(', ');
        const out = OUT.test(String(text));
        lines.push(`${first} is getting dressed at home, and ${kind} is ${first}'s first pick at home${pref.note ? ` (${pref.note})` : ''}. From ${first}'s own drawers, for example: ${set.join(', ')}. ${out
            ? `${first} is heading out, so ${kind} goes underneath whatever ${first} wears out.`
            : `Dress ${first} in these or other ${kind} of ${first}'s own; a shirt or robe over it is fine. Not bike shorts, joggers, gym or everyday clothes at home.`}`);
    }
    return lines.join('\n');
}

export const OUTFIT_OPS = {
    /** v0.99.62: { who, home: 'lingerie' | [words], note?, clear? } What someone chooses to wear at home. By hand or the campaign. */
    'outfit.prefer'(s, op, ctx) {
        if (ctx?.src === 'model') fail('What someone wears by choice is set by hand');
        const id = charId(s, op.who);
        s.dressPrefs ??= {};
        if (op.clear) { delete s.dressPrefs[id]; return; }
        const home = typeof op.home === 'string' && PREF_KINDS[op.home.toLowerCase()] ? op.home.toLowerCase()
            : [].concat(op.home ?? []).flatMap(x => String(x).split(',')).map(x => x.trim().toLowerCase()).filter(Boolean).slice(0, 12);
        if (!home || (Array.isArray(home) && !home.length)) fail('home is "lingerie" or a list of words for the clothes');
        s.dressPrefs[id] = { home, ...(op.note ? { note: String(op.note).trim().slice(0, 200) } : {}) };
    },
    /** { on?, auto? } — by the Outfits pack. */
    'outfit.config'(s, op, ctx) {
        if (ctx?.src === 'model') fail('Outfits are switched on by their pack');
        const c = (s.outfitConf ??= {});
        if (op.on != null) c.on = !!op.on;
        if (op.auto != null) c.auto = !!op.auto;
    },
    /**
     * { who, wear: [{ name, item?, detail? }], replace?, naked? } — by the outfit writer or by hand.
     * item: a put-away piece they own (taken from where it is kept). replace: take off what they have on
     * first (picks go back, the story's own clothes are put away). naked: known to be wearing nothing.
     */
    'outfit.pick'(s, op, ctx) {
        if (ctx?.src === 'model') fail('An outfit is picked by the outfit writer or by hand');
        const who = charId(s, op.who);
        const list = [].concat(op.wear ?? []);
        if (!op.naked && (!list.length || list.length > 12)) fail('wear: 1 to 12 pieces');
        const worn = wornBy(s, who).filter(i => coverage(i).zones.length);
        if (!op.replace && worn.length) fail(`${s.characters[who].name} already has clothes on: replace them, or leave them`);
        const pieces = op.naked ? [] : list.map(w => {
            if (w?.item) {
                const id = itemId(s, w.item);
                const it = s.items[id];
                if (it.holder?.type === 'worn' && it.holder.ref !== who) fail(`${it.name} is on someone else`);
                return { id };
            }
            return { name: str(w?.name ?? w, 120) || fail('Each piece needs a name'), detail: str(w?.detail, 200) };
        });
        // Checked: now change.
        if (op.replace) {
            const away = closetPlace(s, who);
            for (const it of wornBy(s, who)) {
                if (it.picked) unpick(s, it);
                else if (coverage(it).zones.length) { it.holder = away ? { type: 'place', ref: away } : { type: 'nowhere', ref: null }; delete it.movedAt; }
            }
        }
        const body = ((s.bodies ??= {})[who] ??= {});
        if (op.naked) Object.assign(body, { nude: true, nudeAt: s.clock.now });
        else body.nude = false;
        const made = [];
        for (const p of pieces) {
            if (p.id) {
                const it = s.items[p.id];
                if (it.holder?.type === 'worn' && it.holder.ref === who) continue;
                it.picked = { from: it.holder };
                it.holder = { type: 'worn', ref: who };
                made.push(it.id);
                continue;
            }
            let id = p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'garment';
            for (let n = 2; s.items[id]; n++) id = `${id.replace(/-\d+$/, '')}-${n}`;
            s.items[id] = { id, name: p.name, kind: 'clothing', detail: p.detail, owner: who, condition: '', qty: 1, holder: { type: 'worn', ref: who }, picked: { from: null } };
            made.push(id);
        }
        (s.outfitConf ??= {}).tried = { ...(s.outfitConf.tried ?? {}), [who]: s.clock.now };
        return made.length;
    },
    /** { who } — the writer asked about someone and got nothing usable: wait before asking again. */
    'outfit.tried'(s, op) {
        const who = charId(s, op.who);
        (s.outfitConf ??= {}).tried = { ...(s.outfitConf.tried ?? {}), [who]: s.clock.now };
    },
    /** { item } — the story has shown a picked piece, so it is no longer only a pick. */
    'outfit.shown'(s, op) {
        const it = s.items[itemId(s, op.item)];
        delete it.picked;
    },
};
export const OUTFIT_MODEL_OPS = ['outfit.shown'];

/** The prompt that picks clothes for `ids`. texts: the latest story messages, oldest first. */
export function outfitPrompt(s, ids, { texts = [] } = {}) {
    const names = ids.map(id => s.characters[id].name);
    const systemPrompt = `You decide what people in a roleplay story are wearing right now, when the story has not said. Pick clothes that fit each person (their description, style, facts and the clothes they own), the place, the hour, the weather and what they are doing or about to do. Rules:
- If the story lines below already say what someone has on, use exactly that. Anyone the lines show having sex, being touched sexually or bared for it is naked (only what the lines name is still on). Asleep in bed with nothing said: decide from the facts whether they would be naked or in sleepwear.
- Clothes only: no jewelry, piercings, watches or makeup.
- Use the clothes they own when they fit, by their id in square brackets. Otherwise name new pieces plainly and specifically, with color and fabric where it matters ("Black lace balconette bra", "Gray oversized hoodie").
- A whole, realistic outfit: underwear included for anyone who would wear it, the layers on top, and shoes only when they are out or about to go out. 2 to 7 pieces.
- Nothing that contradicts the facts.
Answer with one line per piece, exactly "Name | piece | id or -", or "Name | naked", and nothing else. Use these names: ${names.join(', ')}.`;
    const here = herePlace(s);
    const place = s.places?.[here];
    const today = String(s.clock.now).slice(0, 10);
    const events = Object.values(s.schedule ?? {}).filter(e => ['pending', 'due'].includes(e.status) && String(e.at).slice(0, 10) === today).map(e => `- ${formatClock(e.at)}: ${str(e.title, 160)}`);
    const shoots = Object.values(s.shoots ?? {}).filter(p => p.wardrobe && !['wrapped', 'dropped'].includes(p.status)).map(p => `- Shoot plan "${str(p.title, 80)}": wardrobe ${str(p.wardrobe, 200)}`);
    const people = ids.map(id => {
        const c = s.characters[id];
        const first = c.name.split(' ')[0].toLowerCase();
        const facts = Object.values(s.facts ?? {}).filter(f => !f.ended && f.text.toLowerCase().includes(first) && CLOTHES_FACT.test(f.text)).slice(-10).map(f => `  - ${str(f.text, 260)}`);
        const closet = closetOf(s, id).map(i => `[${i.id}] ${i.name}`);
        const off = Object.values(s.items ?? {}).filter(i => i.owner === id && i.movedAt && i.holder?.type === 'place' && isGarment(i) && diffMinutes(i.movedAt, s.clock.now) < 24 * 60).map(i => i.name);
        return [
            `${c.name}${c.player ? ' (the player\u2019s character)' : ''}:`,
            c.description && `  Description: ${str(c.description, 900)}`,
            c.appearance && `  Looks: ${str(c.appearance, 400)}`,
            s.npcs?.[id]?.style && `  Style: ${str(s.npcs[id].style, 300)}`,
            prefOf(s, id) && `  At home ${c.name.split(' ')[0]} chooses to wear: ${PREF_KINDS[prefOf(s, id).home] ? prefOf(s, id).home : [].concat(prefOf(s, id).home).join(', ')}${prefOf(s, id).note ? ` (${prefOf(s, id).note})` : ''}`,
            (c.posture || c.activity) && `  Now: ${str([c.posture, c.activity].filter(Boolean).join('; '), 200)}`,
            facts.length && `  Facts:\n${facts.join('\n')}`,
            closet.length ? `  Clothes they own, put away: ${closet.join(', ')}` : '  No clothes of theirs are recorded.',
            off.length && `  Taken off in the last day: ${off.join(', ')}`,
        ].filter(Boolean).join('\n');
    });
    const prompt = [
        `Now: ${formatLong(s.clock.now)}${s.weather ? `; weather: ${str(s.weather.text ?? s.weather, 120)}` : ''}`,
        place && `Place: ${place.name}${place.kind ? ` (${place.kind})` : ''}`,
        events.length && `Today:\n${events.join('\n')}`,
        shoots.length && shoots.join('\n'),
        people.join('\n\n'),
        texts.length && `The latest story lines:\n${texts.slice(-6).map(x => `- ${str(x, 900)}`).join('\n')}`,
    ].filter(Boolean).join('\n\n');
    return { systemPrompt, prompt };
}

/** The model's answer as { [id]: { naked } | { wear: [...] } } for the people asked about. */
export function parseOutfits(s, ids, text) {
    const byFirst = new Map(ids.map(id => [s.characters[id].name.toLowerCase(), id]).concat(ids.map(id => [s.characters[id].name.split(' ')[0].toLowerCase(), id])));
    const out = {};
    for (const line of String(text ?? '').split(/\r?\n/)) {
        const parts = line.replace(/\*\*/g, '').replace(/^\s*[-*]\s*/, '').split('|').map(x => x.trim());
        if (parts.length < 2) continue;
        const id = byFirst.get(parts[0].toLowerCase()) ?? byFirst.get(parts[0].split(' ')[0].toLowerCase());
        if (!id) continue;
        if (/^naked|^nothing$/i.test(parts[1])) { out[id] = { naked: true }; continue; }
        if (out[id]?.naked) continue;
        const ref = (parts[2] ?? '').replace(/[[\]]/g, '').trim();
        const owned = ref && ref !== '-' && s.items?.[ref] && closetOf(s, id).some(i => i.id === ref);
        const name = str(parts[1].replace(/\s*\[[^\]]*\]\s*$/, '').replace(/\s*\([^)]*\)\s*$/, ''), 120);
        if (!name && !owned) continue;
        // Clothes only: a made-up piece that covers nothing (jewelry, a piercing) is dropped.
        if (!owned && !coverage({ name }).zones.length) continue;
        const w = (out[id] ??= { wear: [] }).wear;
        if (w.length < 12 && !w.some(x => (owned && x.item === ref) || (!owned && x.name?.toLowerCase() === name.toLowerCase()))) w.push(owned ? { item: ref } : { name });
    }
    return out;
}

/** Ops for a parsed answer; people with no usable answer are marked tried. */
export function outfitOps(s, ids, picks, { replace = false } = {}) {
    return ids.map(id => {
        const p = picks[id];
        const who = s.characters[id].name;
        if (p?.naked) return { op: 'outfit.pick', who, naked: true, ...(replace ? { replace: true } : {}) };
        if (p?.wear?.length) return { op: 'outfit.pick', who, wear: p.wear, ...(replace ? { replace: true } : {}) };
        return { op: 'outfit.tried', who };
    });
}
