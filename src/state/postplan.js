// Posting schedule (v0.99.44): the player sets how many videos a week go up on a channel, on which
// days, by what time and with whom. In play the story is told what is due; Skip ahead films and
// posts the due ones (app/skip.mjs). Set by hand only: post.plan is never a model op.

import { addMinutes, diffMinutes, formatLong, toMs } from '../clock.js';
import { charId, fail, lookup } from './model.js';
import { kitBonus, operatorBonus } from './kit.js';

export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_NAMES = { sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' };
/** Days spread over the week for each count; Monday-first weeks. */
export const DEFAULT_DAYS = {
    1: ['wed'], 2: ['tue', 'fri'], 3: ['mon', 'wed', 'fri'], 4: ['mon', 'tue', 'thu', 'sat'],
    5: ['mon', 'tue', 'wed', 'thu', 'fri'], 6: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], 7: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
};
const ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

const dayOf = t => WEEKDAYS[new Date(toMs(String(t).slice(0, 10) + 'T00:00:00')).getUTCDay()];
const dateOf = t => String(t).slice(0, 10);
/** Monday 00:00 of the week `t` is in. */
export function weekStart(t) {
    const back = (ORDER.indexOf(dayOf(t)) + 7) % 7;
    return addMinutes(dateOf(t) + 'T00:00:00', -back * 24 * 60);
}

export const POSTPLAN_OPS = {
    /** { outlet, perWeek (0 = off), cast: [names], days?: ['mon',…], time?: 'HH:MM', access? } */
    'post.plan'(s, op, ctx) {
        if (ctx?.src === 'model') fail('A posting schedule is set by hand');
        const id = lookup(s.outlets ?? {}, op.outlet) ?? fail(`Unknown channel "${op.outlet}"`);
        const n = Math.round(Number(op.perWeek));
        if (!(n >= 0 && n <= 7)) fail('perWeek must be 0–7');
        s.postPlans ??= {};
        if (n === 0) { delete s.postPlans[id]; return; }
        const days = op.days?.length ? [...new Set([].concat(op.days).map(d => String(d).toLowerCase().slice(0, 3)))] : DEFAULT_DAYS[n];
        if (days.some(d => !WEEKDAYS.includes(d))) fail(`days must be from: ${WEEKDAYS.join(', ')}`);
        if (days.length !== n) fail(`Pick ${n} day${n === 1 ? '' : 's'} (got ${days.length})`);
        const time = String(op.time ?? '19:00').trim();
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) fail('time must be HH:MM');
        const cast = [].concat(op.cast ?? []).map(c => charId(s, c));
        if (!cast.length) fail('Who is in them (cast)?');
        s.postPlans[id] = { outlet: id, perWeek: n, days: ORDER.filter(d => days.includes(d)), time, cast, access: op.access ?? null, at: s.clock.now };
    },
    /**
     * v0.99.82: a finished video kept back for the posting schedule (filmed ahead, for a break in filming).
     * { outlet, project } puts it at the back of the queue; { outlet, project, remove: true } takes it out.
     * At each posting time the first banked video goes up by itself. By hand or Skip ahead only.
     */
    'post.bank'(s, op, ctx) {
        if (ctx?.src === 'model') fail('Banked videos are set by hand or Skip ahead');
        const id = lookup(s.outlets ?? {}, op.outlet) ?? fail(`Unknown channel "${op.outlet}"`);
        const p = s.projects?.[op.project] ?? Object.values(s.projects ?? {}).find(x => x.title === op.project) ?? fail(`Unknown video "${op.project}"`);
        const bank = ((s.postBanks ??= {})[id] ??= []);
        if (op.remove) { const i = bank.indexOf(p.id); if (i < 0) fail(`"${p.title}" is not banked`); bank.splice(i, 1); return; }
        if (p.release) fail(`"${p.title}" is already posted`);
        if (bank.includes(p.id)) fail(`"${p.title}" is already banked`);
        bank.push(p.id);
    },
};

/** v0.99.82: banked videos still waiting on a channel (dropping any posted or gone since). */
export function bankOf(s, outlet) {
    return (s.postBanks?.[outlet] ?? []).filter(id => s.projects?.[id] && !s.projects[id].release);
}

/**
 * v0.99.82: called as time passes: at each posting time in (from, to] still to do, the first banked
 * video goes up, dated at that time. Runs before the audience, so the post earns like any other.
 */
export function runBank(s, from, to, OPS) {
    for (const p of Object.values(s.postPlans ?? {})) {
        if (!s.outlets?.[p.outlet] || !s.postBanks?.[p.outlet]?.length) continue;
        s.postBanks[p.outlet] = bankOf(s, p.outlet);
        for (const t of slots(p, from, to)) {
            const id = s.postBanks[p.outlet][0];
            if (!id) break;
            if (!uncovered(s, p, t)) continue;
            const keep = s.clock.now;
            s.clock.now = t;
            try { OPS['project.release'](s, { project: id, outlet: p.outlet, ...(p.access ? { access: p.access } : {}) }, { src: 'user' }, {}); s.postBanks[p.outlet].shift(); }
            catch { s.postBanks[p.outlet].shift(); } // a banked video that cannot go up is dropped from the queue, not retried forever
            finally { s.clock.now = keep; }
        }
    }
}

/** Posting times of a plan in (from, to]. */
export function slots(plan, from, to) {
    const out = [];
    for (let d = dateOf(from) + 'T00:00:00'; diffMinutes(d, to) >= 0; d = addMinutes(d, 24 * 60)) {
        if (!plan.days.includes(dayOf(d))) continue;
        const t = `${dateOf(d)}T${plan.time}:00`;
        if (diffMinutes(from, t) > 0 && diffMinutes(t, to) >= 0) out.push(t);
    }
    return out;
}

/** Releases on the plan's channel from Monday of `t`'s week up to `t`. */
function postedBy(s, plan, t) {
    const from = weekStart(t);
    return Object.values(s.projects ?? {}).filter(p => p.release?.outlet === plan.outlet && diffMinutes(from, p.release.at) >= 0 && diffMinutes(p.release.at, t) >= 0).length;
}

/** Is the posting at `slot` still to do? The k-th of its week is covered once k videos are up that week. */
export function uncovered(s, plan, slot) {
    const k = slots(plan, addMinutes(weekStart(slot), -1), slot).length;
    return postedBy(s, plan, addMinutes(dateOf(slot) + 'T00:00:00', 24 * 60 - 1)) < k;
}

/** This week for one plan: due so far, posted, what is due today, the next one. */
export function weekStatus(s, plan, now = s.clock.now) {
    const from = weekStart(now), end = addMinutes(from, 7 * 24 * 60 - 1);
    const all = slots(plan, addMinutes(from, -1), end);
    const posted = postedBy(s, plan, now);
    const today = all.filter(t => dateOf(t) === dateOf(now));
    const dueSoFar = all.filter(t => dateOf(t) <= dateOf(now)).length;
    const next = all.find((t, i) => i >= posted && dateOf(t) >= dateOf(now)) ?? slots(plan, end, addMinutes(end, 7 * 24 * 60))[0] ?? null;
    return { posted, total: all.length, behind: Math.max(0, dueSoFar - posted), dueToday: today.length > 0 && posted < dueSoFar, today: today[0] ?? null, next };
}

const firstName = (s, id) => (s.characters?.[id]?.name ?? id).split(' ')[0];
const and = xs => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
const clock12 = t => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`; };

/** Prompt lines: the schedule, this week, and what is due. */
export function postPlanLines(s) {
    return Object.values(s.postPlans ?? {}).filter(p => s.outlets?.[p.outlet]).map(p => {
        const w = weekStatus(s, p);
        const name = s.outlets[p.outlet].name;
        let line = `- Posting schedule on ${name} (their own plan): ${p.perWeek} video${p.perWeek === 1 ? '' : 's'} a week (${p.days.map(d => DAY_NAMES[d]).join(', ')}, up by ${clock12(p.time)}) with ${and(p.cast.map(id => firstName(s, id)))}. This week: ${w.posted} of ${w.total} posted.`;
        // v0.99.82: filmed ahead: the next one goes up by itself; nobody films for the schedule meanwhile.
        const banked = bankOf(s, p.outlet);
        if (banked.length) return `${line} ${banked.length} finished video${banked.length === 1 ? ' is' : 's are'} banked (filmed ahead): at each posting time the next goes up by itself, so nobody needs to film for the schedule while the bank lasts (they may still film if they want). Next to go up: "${s.projects[banked[0]].title}"${w.next ? `, ${formatLong(w.next)}` : ''}.`;
        if (w.dueToday) line += ` One is due today: ${and(p.cast.map(id => firstName(s, id)))} plan, film and post one when it suits the story (by ${clock12(p.time)}); nobody forgets it, nobody makes it a chore.`;
        else if (w.behind) line += ` They are ${w.behind} behind this week.`;
        else if (w.next) line += ` Next one due ${formatLong(w.next)}.`;
        return line;
    });
}

// ---------- Skip ahead: what each video is about (one background model call) ----------

/** The prompt for `n` video ideas with the plan's cast, from their stances; never a hard limit. */
/**
 * v0.99.83: the rooms of the cast's home: the place whose rooms hold the most of the cast's own things.
 * Video ideas keep to them (no stairwell or sunroom the home does not have).
 */
export function homeRooms(s, cast) {
    const places = s.places ?? {}, count = {};
    for (const it of Object.values(s.items ?? {})) {
        if (!cast.includes(it.owner) || it.holder?.type !== 'place') continue;
        const room = places[it.holder.ref];
        if (room?.kind !== 'room' || !places[room.parent]) continue;
        count[room.parent] = (count[room.parent] ?? 0) + 1;
    }
    const home = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
    return home ? Object.values(places).filter(p => p.parent === home && p.kind === 'room').map(p => p.name) : [];
}

export function ideaPrompt(s, plan, n) {
    const cast = plan.cast.filter(id => s.characters?.[id]);
    const likes = id => Object.values(s.stances?.[id] ?? {}).filter(x => ['enjoys', 'loves', 'favorite'].includes(x.stance)).map(x => `${x.what} (${x.stance})`);
    const noes = id => Object.values(s.stances?.[id] ?? {}).filter(x => ['hard limit', 'strongly dislikes', 'dislikes'].includes(x.stance)).map(x => x.what);
    const people = cast.map(id => {
        const c = s.characters[id];
        return `${c.name}${c.player ? ' (the player)' : ''}: likes ${likes(id).join('; ') || 'not recorded'}. Never: ${noes(id).join('; ') || 'nothing recorded'}.`;
    });
    const rooms = homeRooms(s, cast);
    const done = Object.values(s.projects ?? {}).filter(p => p.release?.outlet === plan.outlet).map(p => p.release.title ?? p.title).slice(-20);
    const systemPrompt = 'You plan short adult videos two consenting adults film for their own creator channel. Reply with JSON only.';
    const prompt = [
        `Plan ${n} different videos for ${s.outlets[plan.outlet]?.name ?? 'their channel'}, each starring ${and(cast.map(id => s.characters[id].name))} together.`,
        ...people,
        done.length ? `Already posted (do not repeat these): ${done.join(' | ')}` : '',
        rooms.length ? `They film at home. Its rooms (use only these, by these names; no other rooms): ${rooms.join(', ')}.` : '',
        // v0.99.69: only the cast is in them: an invented guest has no name, and the story then guesses who it was.
        `Only ${and(cast.map(id => s.characters[id].name))} appear: no guests, friends, other creators, collaborations, threesomes or anyone else on camera.`,
        'Each video uses things they like (for anyone with no likes recorded, go by the others\' likes); nothing anyone listed under Never. Vary the acts, rooms, moods and times of day. Titles are short and catchy, like a real listing (no quotes inside).',
        `Answer: [{"title":"…","idea":"one sentence: what happens","minutes":10-40}, …] with exactly ${n + 3} items.`,
    ].filter(Boolean).join('\n');
    return { systemPrompt, prompt };
}

/** Ideas from the model's answer, cleaned; missing ones filled with plain titles. */
// v0.99.69: an idea that brings in someone outside the cast (a guest, a friend, a collab, a threesome, or
// another character by name) is dropped; the spare ideas the model was asked for take its place.
const GUEST_RE = /\b(guests?|friends?|girlfriend|boyfriend|threesomes?|foursomes?|three-?way|collab\w*|another creator|other creators?|third|joins them|joined by|the three|all three|two on one|stranger|neighbou?r|swap\w*|orgy|group)\b/i;
/**
 * v0.99.84: the list of ideas in a model's answer: the complete JSON array with the most titled entries.
 * Models sometimes ramble on after the list (more fenced blocks, "final answer" arrays), and reading from the
 * first "[" to the last "]" then failed and left every video with a plain title.
 */
export function ideaList(text) {
    const t = String(text ?? '').slice(0, 30000);
    const opens = [], closes = [];
    for (let i = 0; i < t.length; i++) { if (t[i] === '[') opens.push(i); else if (t[i] === ']') closes.push(i); }
    let best = [], score = 0;
    for (const i of opens.slice(0, 400)) {
        for (const j of closes) {
            if (j <= i) continue;
            let v;
            try { v = JSON.parse(t.slice(i, j + 1)); } catch { continue; }
            const n = Array.isArray(v) ? v.filter(x => x && typeof x === 'object' && typeof x.title === 'string' && x.title.trim()).length : 0;
            if (n > score) { best = v; score = n; }
            break; // the shortest complete array from this "[" is the one it opens
        }
    }
    return best;
}

export function parseIdeas(text, n, { taken = [], castSize = 2, outsiders = [] } = {}) {
    const raw = ideaList(text);
    const seen = new Set(taken.map(t => String(t).toLowerCase()));
    const out = [];
    for (const x of Array.isArray(raw) ? raw : []) {
        const title = String(x?.title ?? '').replace(/["“”]/g, '').trim().slice(0, 90);
        if (!title || seen.has(title.toLowerCase())) continue;
        const words = `${title} ${x?.idea ?? ''}`;
        if (castSize <= 2 && GUEST_RE.test(words)) continue;
        if (outsiders.some(o => o && new RegExp(`\\b${o.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(words))) continue;
        seen.add(title.toLowerCase());
        const m = Math.round(Number(x.minutes));
        out.push({ title, idea: String(x?.idea ?? '').trim().slice(0, 280), minutes: m >= 5 && m <= 90 ? m : 20 });
        if (out.length === n) break;
    }
    return out;
}

/** A plain title when no idea is left: the weekday and a running number. */
export function plainIdea(slot, k) {
    const d = new Date(toMs(dateOf(slot) + 'T00:00:00'));
    return { title: `${DAY_NAMES[dayOf(slot)]} session, ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}${k > 1 ? ` (${k})` : ''}`, idea: '', minutes: 20 };
}

/** For the phone: one channel's schedule and the people who can be in it. */
export function postPlanModel(s, outletId) {
    const p = s.postPlans?.[outletId] ?? null;
    const people = Object.values(s.characters ?? {}).filter(c => !c.npc).map(c => ({ id: c.id, name: c.name }));
    if (!p) return { on: false, perWeek: 3, days: DEFAULT_DAYS[3], time: '19:00', cast: people.slice(0, 2).map(c => c.id), people };
    const w = weekStatus(s, p);
    return { on: true, banked: bankOf(s, outletId).map(id => s.projects[id].title), perWeek: p.perWeek, days: p.days, time: p.time, cast: p.cast, people, posted: w.posted, total: w.total, dueToday: w.dueToday, behind: w.behind, next: w.next ? formatLong(w.next) : null };
}

/** v0.99.82: the ops that film one video for the bank now (made like a scheduled one, not posted). */
export function bankOps(s, plan, idea) {
    const ops = videoOps(s, plan, idea, s.clock.now, { bank: true });
    return [...ops.filter(o => o.op !== 'project.release'), { op: 'post.bank', outlet: plan.outlet, project: ops[0].id }];
}

/** The ops that make and post one scheduled video at its slot time (the clock is there already). */
export function videoOps(s, plan, idea, slot, { bank = false } = {}) {
    const id = `${bank ? 'bank' : 'sched'}-${dateOf(slot)}-${idea.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`.slice(0, 48);
    const names = plan.cast.map(c => s.characters[c]?.name).filter(Boolean);
    // v0.99.47: their usual filming (gear taken out), plus what the gear they own now adds.
    const past = Object.values(s.projects ?? {}).filter(p => p.release?.outlet === plan.outlet && Number.isFinite(p.quality)).map(p => p.quality - (p.gear ?? 0) / 10);
    const base = past.length ? Math.round(past.reduce((a, b) => a + b, 0) / past.length) : 5;
    // v0.99.52: whoever films it (the best camera operator not in front of the camera) adds theirs too;
    // it is stored with the gear points, as what the base leaves out.
    const crew = Object.values(s.characters ?? {}).filter(c => !c.npc && !plan.cast.includes(c.id)).map(c => c.id);
    const gear = Math.round((kitBonus(s).points + operatorBonus(s, crew).points) * 10) / 10;
    const quality = Math.min(10, Math.round((base + gear / 10) * 10) / 10);
    return [
        { op: 'project.add', id, title: idea.title, kind: 'video', stage: 'ready', participants: names, notes: bank ? `Filmed ahead for the bank (${formatLong(slot)}): finished, waiting to go up on the posting schedule.${idea.idea ? ` ${idea.idea}` : ''}` : `Filmed and posted on the posting schedule (${formatLong(slot)}).${idea.idea ? ` ${idea.idea}` : ''}` },
        { op: 'media.add', kind: 'video', title: idea.title, by: names, shows: names, purpose: 'channel', project: id, minutes: idea.minutes, on: `${names[0]}'s phone` },
        { op: 'project.quality', project: id, quality, ...(gear ? { gear } : {}) },
        { op: 'project.release', project: id, outlet: plan.outlet, ...(plan.access ? { access: plan.access } : {}) },
    ];
}
