// Creator kit (v0.99.47): gear bought from a shop's price list carries a role (camera, audio, light)
// and a grade 1–10. The best of each that they own lifts a video's score above what a phone, its
// built-in mic and a basic light give; buying is priced by the list, never by the story.

import { fail, lookup, charId, playerId } from './model.js';
import { creditAt, spendCredit } from './deals.js';
import { skillLevel } from './gear.js';

/**
 * v0.99.52: someone skilled behind the camera (framing, angles, focus, moving with the action) lifts a
 * video by up to 8 points. The best camerawork among `ids`; nothing under 20.
 */
export const OPERATOR_MAX = 8;
export function operatorBonus(s, ids) {
    let best = null;
    for (const id of ids ?? []) {
        const skill = skillLevel(s, id, 'camerawork');
        if (skill >= 20 && (!best || skill > best.skill)) best = { who: id, skill };
    }
    if (!best) return { points: 0, who: null, skill: 0 };
    return { ...best, points: Math.round(OPERATOR_MAX * Math.min(1, best.skill / 90) * 10) / 10 };
}

export const KIT_ROLES = {
    camera: { max: 5, base: 3, label: 'camera' },
    audio: { max: 4, base: 2, label: 'audio' },
    light: { max: 3, base: 3, label: 'lighting' },
};

/** Check a { role, grade } read from a price list or by hand. */
export function kitSpec(k) {
    if (!k || typeof k !== 'object') fail('kit is { role, grade }');
    if (!KIT_ROLES[k.role]) fail(`kit role is one of: ${Object.keys(KIT_ROLES).join(', ')}`);
    const grade = Math.round(Number(k.grade));
    if (!(grade >= 1 && grade <= 10)) fail('kit grade must be 1–10');
    return { role: k.role, grade };
}

/** The best grade owned for each role (items still in the story). */
export function kitBest(s) {
    const best = {};
    for (const [id, k] of Object.entries(s.kit ?? {})) {
        const it = s.items?.[id];
        if (!it || it.holder?.type === 'nowhere') continue;
        if (!best[k.role] || k.grade > best[k.role].grade) best[k.role] = { grade: k.grade, name: it.name };
    }
    return best;
}

/** Points (0–12) their gear adds to a video's 100-point score, with the parts behind it. */
export function kitBonus(s) {
    const best = kitBest(s);
    const parts = Object.entries(KIT_ROLES).map(([role, r]) => {
        const g = best[role]?.grade ?? r.base;
        return { role, name: best[role]?.name ?? null, grade: g, points: Math.round(r.max * Math.max(0, g - r.base) / (10 - r.base) * 10) / 10 };
    });
    return { points: Math.round(parts.reduce((a, p) => a + p.points, 0) * 10) / 10, parts };
}

/**
 * What a bought item is called (v0.99.50): "Strain: Wedding Cake (indica…)" with note "an eighth" is
 * "Wedding Cake, an eighth"; "Bra: balconette, plunge…" is "Bra"; a parenthesis is dropped.
 */
export function itemName(offer) {
    const bare = offer.item.replace(/\s*\([^)]*\)/g, '').trim();
    const [head, rest] = bare.includes(': ') ? [bare.slice(0, bare.indexOf(': ')), bare.slice(bare.indexOf(': ') + 2)] : [bare, ''];
    const name = rest && !rest.includes(',') ? rest : head;
    const note = offer.note && offer.note.length <= 12 && !/^(from|free|per )/i.test(offer.note) ? `, ${offer.note}` : '';
    return (name || offer.item) + note;
}

/** Find a priced item: at the named place, else where the player is (and the places around it). */
function findOffer(s, itemRef, placeRef) {
    const want = String(itemRef ?? '').trim().toLowerCase();
    if (!want) fail('Missing item');
    let places;
    if (placeRef) places = [lookup(s.places, placeRef) ?? fail(`Unknown place "${placeRef}"`)];
    else {
        places = [];
        for (let id = s.characters[playerId(s)]?.location ?? s.scene?.location, d = 0; id && d < 6; id = s.places[id]?.parent, d++) places.push(id);
    }
    for (const pid of places) {
        const offers = Object.values(s.places[pid]?.offers ?? {});
        const hit = offers.find(o => o.item.toLowerCase() === want) ?? (() => { const m = offers.filter(o => o.item.toLowerCase().includes(want)); return m.length === 1 ? m[0] : null; })();
        if (hit) return { place: pid, offer: hit };
    }
    fail(placeRef ? `"${itemRef}" is not on ${s.places[places[0]].name}'s price list` : `"${itemRef}" is not on the price list where they are: name the shop (place)`);
}

export const KIT_OPS = {
    /**
     * { item (as on the price list), place? (the shop; default where they are), account?, owner?, qty? }
     * Pays the listed price from the account and puts the item in the story; a priced piece of
     * creator gear joins their kit.
     */
    'kit.buy'(s, op, ctx, { OPS }) {
        const { place, offer } = findOffer(s, op.item, op.place);
        const qty = op.qty == null ? 1 : Math.round(Number(op.qty));
        if (!(qty >= 1 && qty <= 20)) fail('qty must be 1–20');
        const cents = offer.cents * qty;
        const owner = op.owner ? charId(s, op.owner) : playerId(s);
        let acct;
        if (op.account) acct = lookup(s.accounts ?? {}, op.account) ?? fail(`Unknown account "${op.account}"`);
        else acct = Object.values(s.accounts ?? {}).filter(a => !a.growth && (a.owner === owner || a.owner === s.characters[owner]?.name)).sort((a, b) => b.cents - a.cents)[0]?.id
            ?? Object.values(s.accounts ?? {}).filter(a => !a.growth).sort((a, b) => b.cents - a.cents)[0]?.id;
        // v0.99.48: sponsor store credit at this shop pays first; the account only the rest.
        const credit = Math.min(creditAt(s, place)?.left ?? 0, cents);
        const owe = cents - credit;
        if (owe > 0) {
            if (!acct) fail('No account to pay from');
            if (s.accounts[acct].cents < owe) fail(`${s.accounts[acct].name} has $${(s.accounts[acct].cents / 100).toFixed(2)}; ${offer.item} costs $${(owe / 100).toFixed(2)}${credit ? ' after the store credit' : ''}`);
        }
        const name = itemName(offer);
        const id = OPS['item.add'](s, { op: 'item.add', name, kind: offer.kit ? 'equipment' : 'purchase', owner, carriedBy: owner, ...(qty > 1 ? { qty } : {}), detail: `Bought at ${s.places[place].name}` }, { src: 'campaign' }, { OPS });
        if (credit) spendCredit(s, place, credit, `${qty > 1 ? `${qty}× ` : ''}${name}${s.characters[owner] ? ` (${s.characters[owner].name.split(' ')[0]})` : ''}`);
        if (owe > 0) OPS['money.tx'](s, { op: 'money.tx', account: acct, cents: -owe, memo: `${qty > 1 ? `${qty}× ` : ''}${name} (${s.places[place].name})` }, { src: 'campaign' }, { OPS });
        if (offer.kit && s.items[id]) (s.kit ??= {})[id] = { role: offer.kit.role, grade: offer.kit.grade, cents: offer.cents, at: s.clock.now };
        return id;
    },
    /** By hand: { item, role, grade } marks something they own as creator gear; { item, off } unmarks it. */
    'kit.set'(s, op, ctx) {
        if (ctx?.src === 'model') fail('Gear grades are set by hand or by a price list');
        const id = lookup(s.items ?? {}, op.item) ?? fail(`Unknown item "${op.item}"`);
        if (op.off) { delete s.kit?.[id]; return; }
        (s.kit ??= {})[id] = { ...kitSpec(op), at: s.clock.now };
    },
};

export const KIT_MODEL_OPS = ['kit.buy'];

/** A prompt line: the creator gear they own and what it does for a video. */
export function kitLines(s) {
    const b = kitBonus(s);
    if (!Object.keys(s.kit ?? {}).length) return [];
    const own = b.parts.filter(p => p.name).map(p => `${p.name} (${KIT_ROLES[p.role].label}, grade ${p.grade}/10)`);
    return own.length ? [`- Creator gear: ${own.join(', ')}. Footage looks and sounds like this gear makes it; it adds ${b.points} points to a video's score.`] : [];
}
