// Stances (v0.70): how a character feels about doing something (an act from a narration pack's
// catalog, or any plain topic), how willing they are right now, and what happens when someone
// pushes after a no. The player's message is an attempt, not an outcome: `willingness` says how
// the other character answers it, and the reply writes that answer in their own voice.
//
// Deterministic: the answer comes from the stance and the moment (arousal, stress, trust, how it
// was raised, recent pushing, impairment, agreements), never from chance, so a swipe agrees.

import { diffMinutes } from '../clock.js';
import { charId, fail, newId, relKey } from './model.js';

/** The ladder, worst to best. A hard limit is fixed; the rest can move one step at a time. */
export const STANCES = ['hard limit', 'strongly dislikes', 'dislikes', 'neutral', 'enjoys', 'loves', 'favorite'];
const LEAN = { 'strongly dislikes': -65, dislikes: -35, neutral: 0, enjoys: 35, loves: 60, favorite: 80 };
export const ANSWERS = ['yes', 'conditions', 'not now', 'no'];

/** Hours a push is remembered, for pushing again and for the prompt. */
export const PUSH_HOURS = 12;

const first = (s, id) => (s.characters[id]?.name ?? id).split(' ')[0];
const norm = t => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function stanceOf(v) {
    const n = norm(v).replace(/ +/g, ' ');
    const hit = STANCES.find(x => x === n) ?? { 'strong dislike': 'strongly dislikes', dislike: 'dislikes', 'personal favorite': 'favorite', love: 'loves', enjoy: 'enjoys', limit: 'hard limit' }[n];
    return hit ?? fail(`stance must be one of: ${STANCES.join(', ')}`);
}

/** The stance one character has on a thing: by its catalog id, its id here, or its words. */
export function stanceFor(s, who, key) {
    const all = Object.values(s.stances?.[who] ?? {});
    const k = norm(key);
    if (!k) return null;
    return all.find(x => x.id === key || x.act === key) ?? all.find(x => norm(x.what) === k)
        ?? all.find(x => (x.words ?? []).some(w => norm(w) === k))
        ?? all.find(x => k.length >= 3 && (` ${norm(x.what)} `.includes(` ${k} `) || ` ${k} `.includes(` ${norm(x.what)} `))) ?? null;
}

/** A firm limit of theirs that names the thing (its words appear in the limit). */
function limitFor(s, who, words) {
    const ws = words.map(norm).filter(w => w.length >= 3);
    return Object.values(s.limits ?? {}).find(l => l.who === who && l.firm && ws.some(w => ` ${norm(l.text)} `.includes(` ${w} `))) ?? null;
}

/** An agreement both have said a sober yes to, still open, that names the thing. */
function dealFor(s, who, by, words) {
    const ws = words.map(norm).filter(w => w.length >= 3);
    return Object.values(s.deals ?? {}).find(d => !d.closed && d.parties.includes(who) && d.parties.includes(by)
        && Object.values(d.responses).every(r => r.answer === 'yes' && !r.impaired)
        && ws.some(w => ` ${norm([d.title, ...d.terms].join(' '))} `.includes(` ${w} `))) ?? null;
}

/** Pushes by `by` on `who` in the last PUSH_HOURS (newest last). */
export function recentPushes(s, who, by) {
    return (s.pushes ?? []).filter(p => p.who === who && (!by || p.by === by) && diffMinutes(p.at, s.clock.now) < PUSH_HOURS * 60);
}

/**
 * How willing `who` is, right now, to do `key` with `by`. how: 'ask' (asked or suggested) or
 * 'narrate' (written as already happening). words: other names for it, for limits and agreements.
 * impaired: whether the campaign's capacity rule holds for `who` now (the caller checks it: the
 * rules module imports the ops, so this module cannot).
 * Returns { answer, score, stance, reasons } — answer is one of ANSWERS.
 */
export function willingness(s, who, by, key, { how = 'ask', words = [], impaired = false } = {}) {
    const st = stanceFor(s, who, key);
    const names = [key, st?.what, ...words].filter(Boolean);
    const reasons = [];
    const limit = limitFor(s, who, names);
    if (st?.stance === 'hard limit' || limit) {
        return { answer: 'no', score: -100, stance: 'hard limit', reasons: [limit ? `a firm limit: ${limit.text}` : 'a hard limit'], fixed: true };
    }
    const deal = dealFor(s, who, by, names);
    if (deal) return { answer: 'yes', score: 100, stance: st?.stance ?? 'neutral', reasons: [`they agreed to it: ${deal.title}`], deal: deal.id };
    const stance = st?.stance ?? 'neutral';
    let score = LEAN[stance];
    reasons.push(st ? `${stance}` : 'no recorded stance');
    const m = s.meters?.[who] ?? {};
    const arousal = Number(m.arousal ?? 0), stress = Number(m.stress ?? 0);
    // Arousal only helps: the tracker raises it after the message, so a cold meter says little.
    const turnedOn = Math.max(0, Math.min(20, Math.round((arousal - 30) / 3)));
    if (turnedOn) { score += turnedOn; reasons.push('worked up'); }
    if (stress > 50) { const d = Math.min(15, Math.round((stress - 50) / 4)); score -= d; if (d) reasons.push('stressed'); }
    const rel = s.relationships?.[relKey(who, by)]?.values ?? {};
    if (rel.trust != null || rel['emotional safety'] != null) {
        const t = ((rel.trust ?? rel['emotional safety']) + (rel['emotional safety'] ?? rel.trust)) / 2;
        const d = Math.max(-10, Math.min(10, Math.round((t - 50) / 5)));
        if (d) { score += d; reasons.push(d > 0 ? 'trusts them' : 'does not trust them'); }
    }
    if (rel.resentment > 0) { score -= Math.round(rel.resentment / 4); reasons.push('resentful'); }
    if (how === 'narrate') { score -= 10; reasons.push('it was presumed, not asked'); } else { score += 10; reasons.push('asked'); }
    const pushed = recentPushes(s, who, by).length;
    if (pushed) { score -= 25 * pushed; reasons.push(`pushed ${pushed} time${pushed > 1 ? 's' : ''} already`); }
    let answer = score >= 30 ? 'yes' : score >= 5 ? 'conditions' : score >= -25 ? 'not now' : 'no';
    // A strong dislike moves only through an agreement or a change of stance, not in the moment.
    if (stance === 'strongly dislikes') answer = 'no';
    // Impaired, something new (not something they enjoy) waits for a clear head.
    if (impaired && LEAN[stance] < 35 && answer !== 'no') { answer = 'not now'; reasons.push('impaired'); }
    return { answer, score, stance, reasons };
}

function stanceId(s, who, ref) {
    const st = stanceFor(s, who, ref);
    return st?.id ?? fail(`${first(s, who)} has no stance on "${ref}"`);
}

export const STANCE_OPS = {
    /**
     * Campaign or hand: { who, what, stance, act?, words?, note?, remove? } — how someone feels about
     * doing something. act: a narration pack's catalog id it stands for. words: other ways a message
     * says it ("record", "video" for filming). stance: one of STANCES.
     */
    'stance.set'(s, op, ctx) {
        if (ctx.src === 'model') fail('Stances are set by the campaign or by hand; the story changes them with stance.shift');
        const who = charId(s, op.who);
        const all = ((s.stances ??= {})[who] ??= {});
        if (op.remove) { delete all[stanceId(s, who, op.remove === true ? op.what : op.remove)]; return; }
        const what = String(op.what ?? '').trim();
        if (!what || what.length > 80) fail('what: the act or topic, up to 80 characters');
        const stance = stanceOf(op.stance);
        const note = op.note == null ? '' : String(op.note).slice(0, 200);
        const act = op.act == null ? null : String(op.act).slice(0, 60);
        if (op.words != null && (!Array.isArray(op.words) || op.words.length > 12 || op.words.some(w => typeof w !== 'string' || !w.trim() || w.length > 40)))
            fail('words: up to 12 other ways to say it, each up to 40 characters');
        const words = op.words ? op.words.map(w => w.trim()) : null;
        const had = Object.values(all).find(x => norm(x.what) === norm(what) || (act && x.act === act));
        const id = had?.id ?? newId(all, what);
        all[id] = { ...(had ?? { shifts: [] }), id, what, stance, act: act ?? had?.act ?? null, words: words ?? had?.words ?? [], note: note || had?.note || '' };
        return id;
    },
    /**
     * Story: { who, stance, toward: 'yes'|'no', why, deal? } — talking it through, trying it and
     * liking it, or a bad time moves a stance one step. Once a day per stance. A hard limit moves
     * only with `deal`: an open agreement they said a sober yes to.
     */
    'stance.shift'(s, op) {
        const who = charId(s, op.who);
        const st = s.stances?.[who]?.[stanceId(s, who, op.stance)];
        const why = String(op.why ?? '').trim();
        if (!why || why.length > 200) fail('why: what happened, up to 200 characters');
        if (!['yes', 'no'].includes(op.toward)) fail('toward: "yes" (more willing) or "no" (less)');
        const i = STANCES.indexOf(st.stance), j = i + (op.toward === 'yes' ? 1 : -1);
        if (j < 0 || j >= STANCES.length) fail(`${first(s, who)} is already at "${st.stance}"`);
        if (st.stance === 'hard limit') {
            const d = s.deals?.[op.deal];
            if (!d || d.closed || !d.parties.includes(who) || d.responses[who]?.answer !== 'yes' || d.responses[who]?.impaired)
                fail('A hard limit changes only with an open agreement they said a sober yes to (deal)');
        }
        if (j === 0) fail('Only the campaign or the player makes something a hard limit');
        const last = st.shifts.at(-1);
        if (last && diffMinutes(last.at, s.clock.now) < 24 * 60) fail(`${first(s, who)}'s stance on ${st.what} already changed in the last day`);
        st.shifts.push({ at: s.clock.now, from: st.stance, to: STANCES[j], why });
        st.stance = STANCES[j];
    },
    /**
     * Story: { who, by, what } — `by` pushed again after `who` said no (asked again, kept going,
     * pressed). Trust falls and resentment grows, more with each push and twice as much over a
     * hard limit; at three pushes in PUSH_HOURS they end the scene.
     */
    'push.record'(s, op) {
        const who = charId(s, op.who), by = charId(s, op.by);
        if (who === by) fail('A push is by one person on another');
        const what = String(op.what ?? '').trim();
        if (!what || what.length > 120) fail('what: what they pushed for, up to 120 characters');
        const n = recentPushes(s, who, by).length + 1;
        const hard = stanceFor(s, who, what)?.stance === 'hard limit' || !!limitFor(s, who, [what]);
        const k = (n >= 2 ? 2 : 1) * (hard ? 2 : 1);
        const rel = (s.relationships[relKey(who, by)] ??= { from: who, to: by, summary: '', values: {} }).values;
        const add = (key, d) => { rel[key] = Math.max(-100, Math.min(100, (rel[key] ?? (key === 'resentment' ? 0 : 50)) + d)); };
        add('trust', -4 * k);
        add('resentment', 5 * k);
        if (n >= 2) add('emotional safety', -4 * k);
        (s.pushes ??= []).push({ who, by, what, at: s.clock.now, n, hard, ends: n >= 3 });
        if (s.pushes.length > 50) s.pushes.splice(0, s.pushes.length - 50);
    },
};

export const STANCE_MODEL_OPS = ['stance.shift', 'push.record'];

/**
 * For the prompt: anyone still put off by a push. The newest push per pair, while it is fresh;
 * at the third the scene is over for them.
 */
export function pushLines(s) {
    const latest = new Map();
    for (const p of s.pushes ?? []) if (diffMinutes(p.at, s.clock.now) < PUSH_HOURS * 60) latest.set(`${p.who}>${p.by}`, p);
    return [...latest.values()].map(p => {
        const a = first(s, p.who), b = first(s, p.by);
        const mins = diffMinutes(p.at, s.clock.now);
        const ago = mins < 60 ? 'just now' : `${Math.round(mins / 60)} hour${mins < 90 ? '' : 's'} ago`;
        if (p.ends && mins < 120) return `${a} has said no to ${b} about ${p.what} and ${b} kept pushing (${ago}): ${a} ends this, leaves or shuts it down, and is not in the mood for ${b} for now.`;
        return `${a} told ${b} no about ${p.what} and ${b} pushed anyway (${p.n > 1 ? `${p.n} times, ` : ''}${ago}). ${a} remembers it: ${p.n > 1 || p.hard ? 'hurt and wary' : 'a little put off'}, and will not be talked into it today.`;
    });
}
