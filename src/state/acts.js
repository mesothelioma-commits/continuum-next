// Sex acts and positions (v0.68): what two people are doing together, in which position, with
// what props or places. The catalog of acts and positions lives in narration packs; the tracker's
// act.set op carries the catalog entry it names (`spec`, added by packs.js resolveActs before the
// op is applied), so a replay needs no pack and gives the same state. Code checks that the bodies
// fit (a blowjob needs a penis), then sets the contact and both people's poses from the position.

import { addMinutes } from '../clock.js';
import { charId, fail } from './model.js';
import { willingness } from './stances.js';
import { CONTACT_KINDS, FACING, POSES, bodyOf, factZone } from './physical.js';

/** Body parts an act can need. Everyone has a mouth, hands and an anus. */
export const PARTS = ['penis', 'vulva', 'breasts'];
/** Kinds of act. Positions say which kinds they fit; roles are the same within a kind. */
export const FAMILIES = {
    penetration: ['penetrating', 'receiving'],
    oral: ['using the mouth', 'receiving'],
    hands: ['using the hands', 'receiving'],
    rub: ['', ''],
    breasts: ['using the breasts', 'receiving'],
    mutual: ['', ''],
    watch: ['touching themselves', 'watching'],
};

const PART_WORDS = {
    penis: /\b(penis|cock|dick|foreskin|circumcis\w*|testic\w*|scrot\w*|erect(?:ion|ed)?|flaccid)\b/i,
    vulva: /\b(vulva|vagina|labia|clit\w*|pussy|christina|vch)\b/i,
    breasts: /\b(breasts?|bust|cup size|underbust|areola\w*)\b/i,
};

/**
 * What someone's body has, as far as the story says: set by hand (anatomy.set), else read from
 * their measurements and body facts. Null when nothing says (then nothing is refused: unknowns
 * are not invented).
 */
export function anatomyOf(s, who) {
    const b = bodyOf(s, who);
    if (Array.isArray(b.anatomy)) return new Set(b.anatomy);
    const has = new Set();
    if (b.erectLength || b.flaccidLength || b.erectCirc || b.flaccidCirc) has.add('penis');
    if (b.bust || b.underbust) has.add('breasts');
    for (const f of Object.values(s.facts ?? {})) {
        if (f.about !== who || !f.tags?.includes('body')) continue;
        const t = f.text.replace(/^[^—]*—\s*/, '');
        for (const [part, re] of Object.entries(PART_WORDS)) if (re.test(t) && (part === 'breasts' || factZone(f.text) === 'hips')) has.add(part);
    }
    return has.size ? has : null;
}

const pairKey = (a, b) => [a, b].sort().join('+');
const str = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;

/** The catalog entry an act.set carries: checked here, since a hand-made op could carry anything. */
function checkSpec(spec) {
    const a = spec?.act;
    if (!a || !str(a.id, 64) || !str(a.label, 80)) fail('act.set names no act from a narration pack that is switched on');
    if (!(a.family in FAMILIES)) fail(`act family must be one of: ${Object.keys(FAMILIES).join(', ')}`);
    if (a.contact != null && !(a.contact in CONTACT_KINDS)) fail(`act contact must be one of: ${Object.keys(CONTACT_KINDS).join(', ')}`);
    for (const r of ['a', 'b']) for (const p of a.needs?.[r] ?? []) if (!PARTS.includes(p)) fail(`act needs: "${p}" is not one of ${PARTS.join(', ')}`);
    const p = spec.position;
    if (p) {
        if (!str(p.id, 64) || !str(p.label, 80)) fail('position needs an id and a label');
        if (!Array.isArray(p.fits) || !p.fits.includes(a.family)) fail(`${p.label} is not a position for ${a.label}`);
        for (const r of ['a', 'b']) {
            if (p[r]?.pose && !POSES.includes(p[r].pose)) fail(`position pose must be one of: ${POSES.join(', ')}`);
            if (p[r]?.facing && !FACING.includes(p[r].facing)) fail(`position facing must be one of: ${FACING.join(', ')}`);
        }
    }
    for (const m of spec.mods ?? []) if (!str(m?.id, 64) || !str(m?.label, 80)) fail('each modifier needs an id and a label');
}

/**
 * Does the story say this person has no such part? Only when anatomy was set by hand, or for
 * genitals when the other kind is known (knowing someone has breasts says nothing about the rest).
 */
export function lacks(s, who, part) {
    if (Array.isArray(bodyOf(s, who).anatomy)) return !bodyOf(s, who).anatomy.includes(part);
    const has = anatomyOf(s, who);
    if (!has || has.has(part)) return false;
    return (part === 'penis' && has.has('vulva')) || (part === 'vulva' && has.has('penis'));
}

/** Which needed parts each side lacks, by what the story says about their bodies. */
export function missing(s, a, b, act, mods) {
    const out = [];
    for (const [r, who] of [['a', a], ['b', b]]) {
        for (const part of act.needs?.[r] ?? []) {
            if (!lacks(s, who, part)) continue;
            // A strap-on (any modifier that gives a penis) does for the one who penetrates.
            if (part === 'penis' && r === 'a' && mods.some(m => m.gives === 'penis')) continue;
            out.push({ who, part });
        }
    }
    return out;
}

/** Live acts among the people given (all when none), newest first. Expiry and the same-place
 * sweep run with the contacts' (state/physical.js), and contact.end ends the act it belongs to. */
export function liveActs(s, ids = null) {
    const set = ids ? new Set(ids) : null;
    return Object.values(s.acts ?? {}).filter(x => !set || (set.has(x.a) && set.has(x.b))).sort((x, y) => (x.at < y.at ? 1 : -1));
}

export const ACT_OPS = {
    /**
     * { a, b, act, position?, mods?, minutes?, spec } — a: the one penetrating, using the mouth or
     * the hands; b: the one receiving. If the bodies only fit the other way round, the roles swap.
     */
    'act.set'(s, op, ctx, deps) {
        let a = charId(s, op.a), b = charId(s, op.b);
        if (a === b) fail('An act needs two people (someone alone: no act.set)');
        checkSpec(op.spec);
        const { act, position = null } = op.spec;
        const mods = op.spec.mods ?? [];
        let lack = missing(s, a, b, act, mods);
        if (lack.length && !missing(s, b, a, act, mods).length) { [a, b] = [b, a]; lack = []; }
        if (lack.length) fail(`${act.label} needs ${lack.map(l => `${s.characters[l.who].name.split(' ')[0]} to have a ${l.part}`).join(' and ')}, and the story says otherwise`);
        if (!s.characters[a].location && !s.characters[b].location) fail('They are nowhere');
        // v0.70: the tracker never records something over a hard or firm limit (the player can, by hand).
        if (ctx?.src === 'model') {
            for (const [who, other] of [[a, b], [b, a]]) for (const [key, label] of [[act.id, act.label], ...(position ? [[position.id, position.label]] : []), ...mods.map(m => [m.id, m.label])]) {
                if (willingness(s, who, other, key, { words: [label] }).fixed) fail(`${label} is over ${s.characters[who].name.split(' ')[0]}'s limit; it did not happen (only the player can record it by hand)`);
            }
        }
        const asked = op.minutes != null ? Math.max(1, Math.min(600, Number(op.minutes) || 1)) : null;
        const usual = CONTACT_KINDS[act.contact] ?? 15;
        const mins = asked == null ? usual : ctx?.src === 'model' ? Math.max(asked, usual) : asked;
        // The contact (so stages, fluids and touch work as before), then the bodies.
        if (act.contact) deps.OPS['contact.set'](s, { a, b, kind: act.contact, minutes: mins }, ctx, deps);
        else if (s.characters[a].location !== s.characters[b].location) fail('They are not in the same place');
        if (position) {
            for (const [who, other, r] of [[a, b, 'a'], [b, a, 'b']]) {
                const p = position[r] ?? {};
                deps.OPS['pos.set'](s, { who, to: other, distance: 'touching', ...(p.pose ? { pose: p.pose } : {}), ...(p.facing ? { facing: p.facing } : {}) }, ctx, deps);
            }
        }
        // A new act between the same two replaces the old one (they changed what they are doing).
        (s.acts ??= {})[pairKey(a, b)] = {
            a, b, act: act.id, label: act.label, family: act.family, contact: act.contact ?? null,
            position: position ? { id: position.id, label: position.label } : null,
            mods: mods.map(m => ({ id: m.id, label: m.label })),
            at: s.clock.now, until: addMinutes(s.clock.now, mins),
        };
    },
    /** { a, b? } — they stop (b left out: everything a is doing with anyone). */
    'act.end'(s, op, ctx, deps) {
        const a = charId(s, op.a), b = op.b ? charId(s, op.b) : null;
        for (const [k, x] of Object.entries(s.acts ?? {})) {
            if (!(x.a === a || x.b === a) || (b && !(x.a === b || x.b === b))) continue;
            if (x.contact) deps.OPS['contact.end'](s, { a: x.a, b: x.b, kind: x.contact }, ctx, deps);
            delete s.acts[k];
        }
    },
    /** { who, has: ['penis' | 'vulva' | 'breasts', …] | null } — what someone's body has (null: read it from the story). */
    'anatomy.set'(s, op, ctx) {
        if (ctx.src === 'model') fail('Anatomy is set by the campaign or by hand');
        const who = charId(s, op.who);
        const b = ((s.bodies ??= {})[who] ??= {});
        if (op.has == null) { delete b.anatomy; return; }
        const has = [].concat(op.has).map(String);
        if (has.some(p => !PARTS.includes(p))) fail(`has must list: ${PARTS.join(', ')}`);
        b.anatomy = [...new Set(has)];
    },
};

export const ACT_MODEL_OPS = ['act.set', 'act.end'];
