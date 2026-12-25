// The phone's fan app: the fan page with conversations, requests and comments, and what its buttons
// do (the same ops SillyTavern's fan desk commits; the browser sends ids, words and numbers only).
import { registerDealt } from '../src/actions.js';
import { formatClock } from '../src/clock.js';
import { BOOKED_KINDS, CALL_KINDS, REQUEST_KINDS, bookedTerms, fanThread, requestText, showLine, soloFocus, talkLine, videoComments } from '../src/state/fans.js';
import { playerId } from '../src/state/model.js';
import { statsLine } from '../src/dashboard.js';
import { fanPerson } from '../src/state/fanperson.js';
import { openPerks } from '../src/state/business.js';
import { autopilotOf, goOps } from '../src/state/autopilot.js';

const OPEN = ['offered', 'new', 'countered', 'accepted'];
const safe = fn => { try { return fn(); } catch { return null; } };
const draftOf = x => x.draft?.text ? { text: x.draft.text, by: x.draft.by ? String(x.draft.by).split(' ')[0] : null } : null;

/** The fan page an app shows: the first outlet with fans. */
export function fanOutlet(s) {
    return Object.values(s.outlets ?? {}).find(x => x.fans) ?? null;
}

/** Everything the fan app shows, newest first. */
export function fansModel(s, o = fanOutlet(s)) {
    if (!o) return null;
    const now = s.clock?.now;
    const solo = safe(() => soloFocus(s, o));
    // The newest 40, and every request still open however old (it would drop off the Requests tab).
    const all = (o.inbox ?? []).filter(m => !m.blocked), recent = new Set(all.slice(-40));
    const inbox = all.filter(m => recent.has(m) || (m.req && OPEN.includes(m.req.status))).reverse().map(m => ({
        id: m.id, user: m.user, text: m.text ?? '', kind: m.kind ?? 'message', read: !!m.read || !!m.outbound,
        when: m.at ? formatClock(m.at) : '', day: String(m.at ?? '').slice(0, 10),
        outbound: !!m.outbound, by: m.by ? String(m.by).split(' ')[0] : null,
        request: m.req ? safe(() => requestText(m, now)) : null, open: !!(m.req && OPEN.includes(m.req.status)), status: m.req?.status ?? null,
        reqKind: m.req?.kind ?? null, booked: m.req ? (m.req.kind === 'meet' ? 'meet' : CALL_KINDS.includes(m.req.kind) ? 'call' : null) : null,
        minutes: m.req?.minutes ?? null, terms: m.req ? safe(() => bookedTerms(m.req)) : null,
        replied: !!m.reply, reply: m.reply ?? null, cents: m.req?.priceCents ?? m.tipCents ?? null, draft: m.reply ? null : draftOf(m), tags: tagNames(s, m),
    }));
    const comments = (o.comments ?? []).filter(c => !c.removed && !c.blocked).slice(-40).reverse().map(c => {
        const p = s.projects?.[c.project];
        return { id: c.id, user: c.user, text: c.text ?? '', read: !!c.read, reply: c.reply ?? c.answer ?? null, when: c.at ? formatClock(c.at) : '', pinned: !!c.pinned, on: p ? (p.release?.title ?? p.title) : null, project: p?.release ? p.id : null, draft: c.reply ? null : draftOf(c), tags: tagNames(s, c) };
    });
    // One conversation per fan who wrote lately (comments, messages both ways, requests).
    const users = [...new Set([...inbox, ...comments].map(x => x.user).filter(u => u && u !== 'anonymous'))].slice(0, 30);
    const threads = users.map(user => {
        const t = safe(() => fanThread(s, o, user)) ?? [];
        const last = [...t].reverse().find(e => !e.us);
        const waiting = !!last && !t.some(e => e.us && e.at >= last.at);
        // The fan's newest private message, if it is still unanswered: a reply answers it.
        const mine = (o.inbox ?? []).filter(m => m.user === user);
        const latest = [...mine].reverse().find(m => !m.outbound && !m.req && m.kind !== 'tip');
        const replyTo = latest && !latest.reply && !mine.some(m => m.outbound && m.at > latest.at) ? latest.id : null;
        const drafted = [...mine].reverse().find(m => m.draft?.text && !m.reply && !m.req);
        // v0.99.29: the fan's newest own item (a message or a comment), for a business tag.
        const theirs = [...mine.filter(m => !m.outbound && m.kind !== 'tip'), ...(o.comments ?? []).filter(c => c.user === user && !c.removed)].sort((a, b) => String(a.at).localeCompare(String(b.at))).at(-1);
        return {
            user, solo: solo === user, waiting, anchor: t.at(-1)?.id ?? null, replyTo,
            person: safe(() => fanPerson(s, o, user))?.name ?? null,
            lastFan: theirs ? { id: theirs.id, replied: !!(theirs.reply ?? theirs.answer), tags: tagNames(s, theirs) } : null,
            draft: drafted ? { item: drafted.id, ...draftOf(drafted) } : null,
            open: mine.filter(m => m.req && OPEN.includes(m.req.status)).map(m => safe(() => requestText(m, now))).filter(Boolean),
            entries: t.slice(-14).map(e => ({ us: e.us, by: e.by ? String(e.by).split(' ')[0] : null, text: e.text, kind: e.kind, when: e.at ? formatClock(e.at) : '' })),
        };
    });
    // v0.99.29: businesses the channel can name (referrals, perks, tagging a release).
    const releases = Object.values(s.projects ?? {}).filter(p => p.release?.outlet === o.id).sort((a, b) => b.release.at.localeCompare(a.release.at));
    const shops = Object.values(s.businesses ?? {}).map(b => {
        const n = Math.floor(b.referrals ?? 0);
        const next = (b.tiers ?? []).find(t => t.at > n);
        return {
            id: b.id, name: b.name, kind: b.kind ?? '', handle: b.handle ?? '', person: b.person ?? '', about: b.about ?? '',
            named: (b.tags ?? []).length, told: b.told ?? 0, referrals: n, next: next ? { at: next.at, text: next.text } : null,
            perks: openPerks(b).map(p => p.text), tiers: (b.tiers ?? []).map(t => ({ at: t.at, text: t.text, got: n >= t.at })),
            untagged: releases.filter(p => !(p.release.tags ?? []).includes(b.id)).map(p => ({ id: p.id, title: p.release.title ?? p.title })),
        };
    });
    return {
        outlet: o.id, inbox, comments, threads, solo, shops,
        kinds: Object.entries(REQUEST_KINDS).filter(([k]) => !CALL_KINDS.includes(k)),
    };
}

/**
 * v0.99.53: one video's page: its numbers, and every comment kept on it, oldest first. Comments still
 * live carry what the fan desk's buttons need; archived ones are read-only.
 */
export function videoPageModel(s, o, projectId) {
    const p = s.projects?.[projectId];
    if (!o || !p?.release || p.release.outlet !== o.id) return null;
    const live = new Set((o.comments ?? []).map(c => c.id));
    const access = ['free', 'subscribers'].includes(p.release.access) ? p.release.access : 'paid';
    return {
        id: p.id, title: p.release.title ?? p.title, posted: formatClock(p.release.at), access, price: p.release.priceCents ?? 0,
        views: p.views ?? 0, sales: p.sales ?? 0, gross: (p.grossCents ?? 0) + (p.adCents ?? 0), newSubs: p.newSubs ?? 0,
        comments: videoComments(o, p.id).map(c => ({
            id: c.id, user: c.user, text: c.text ?? '', when: c.at ? formatClock(c.at) : '', badge: c.badge ?? null, kind: c.kind ?? null,
            reply: c.reply ?? c.answer ?? null, by: c.by ? String(c.by).split(' ')[0] : null, pinned: !!c.pinned, live: live.has(c.id),
            read: live.has(c.id) ? !!c.read : true, draft: live.has(c.id) && !c.reply ? draftOf(c) : null, tags: tagNames(s, c),
        })),
    };
}

const tagNames = (s, x) => (x.tags ?? []).map(id => s.businesses?.[id]?.handle || s.businesses?.[id]?.name).filter(Boolean);
const playerName = s => s.characters?.[playerId(s)]?.name;
const words = t => String(t ?? '').trim();
const dollars = v => Math.round(Number(String(v ?? '').replace(/[$,\s]/g, '')) * 100);
const itemOf = (s, id) => {
    for (const o of Object.values(s.outlets ?? {})) {
        const x = [...(o.inbox ?? []), ...(o.comments ?? [])].find(y => y.id === id);
        if (x) return { o, x, comment: (o.comments ?? []).includes(x) };
    }
    return null;
};
const need = (s, id) => itemOf(s, String(id ?? '')) ?? { error: 'That fan item is gone.' };

/** The fan app's actions, by kind. Each gives { ops, line? } or { line, dealt } or { error }. */
export const FANS = {
    // v0.99.73: the autopilot: on/off, pause, each part, the most a custom request may cost.
    autopilotSet: (s, a) => {
        const op = { op: 'autopilot.set' };
        if (a.on !== undefined) op.on = !!a.on;
        if (a.paused !== undefined) op.paused = !!a.paused;
        if (a.part) op.parts = { [String(a.part)]: typeof a.value === 'string' ? a.value : !!a.value };
        if (a.adId !== undefined) op.adId = a.adId || null;
        if (a.voice !== undefined) op.voice = a.voice || null;
        if (a.maxCents !== undefined) op.maxCents = Math.round(Number(a.maxCents));
        return { ops: [op] };
    },
    // Do a waiting item now (a yes to an Ask item, or Do it now on Coming up), or take it over yourself.
    autopilotGo: (s, a) => {
        const it = autopilotOf(s).queue.find(x => x.id === String(a.id ?? ''));
        if (!it) return { error: 'That item is gone. Reload the phone.' };
        const choice = a.choice == null ? null : Math.round(Number(a.choice));
        if (choice != null && !it.choices?.[choice]) return { error: 'No such choice.' };
        return { ops: goOps(it, choice) };
    },
    autopilotDrop: (s, a) => ({ ops: [{ op: 'autopilot.set', drop: String(a.id ?? ''), log: `left for you: ${String(autopilotOf(s).queue.find(x => x.id === String(a.id ?? ''))?.text ?? 'an item').replace(/^./, c => c.toLowerCase())}` }] }),
    // v0.99.48: sponsorship deals (accept, decline, ask for more, mark the post that delivered it).
    dealAccept: (s, a) => ({ ops: [{ op: 'sponsor.accept', deal: String(a.deal ?? '') }] }),
    dealDecline: (s, a) => ({ ops: [{ op: 'sponsor.decline', deal: String(a.deal ?? '') }] }),
    dealCounter: (s, a) => ({ ops: [{ op: 'sponsor.counter', deal: String(a.deal ?? ''), cents: Math.round(Number(a.cents)) }] }),
    dealDeliver: (s, a) => ({ ops: [{ op: 'sponsor.deliver', deal: String(a.deal ?? ''), project: String(a.project ?? '') }] }),
    // v0.99.44: the posting schedule (how many videos a week, which days, by when, who is in them).
    postPlan: (s, a) => {
        const o = fanOutlet(s);
        if (!o) return { error: 'No channel.' };
        const n = Math.round(Number(a.perWeek));
        return { ops: [{ op: 'post.plan', outlet: o.id, perWeek: n, ...(n ? { days: [].concat(a.days ?? []), time: String(a.time ?? '19:00'), cast: [].concat(a.cast ?? []) } : {}) }] };
    },
    // v0.99.29: name a business on a comment or message (the reply carries the tag), or on a release.
    tag: (s, a) => {
        const f = need(s, a.item); if (f.error) return f;
        const b = s.businesses?.[String(a.business ?? '')];
        if (!b) return { error: 'Pick a business.' };
        const ops = [];
        if (!(f.x.reply ?? f.x.answer)) {
            const text = words(a.text);
            if (!text) return { error: 'Write the reply with the tag.' };
            ops.push(f.comment ? { op: 'comment.set', comment: f.x.id, reply: text, by: playerName(s) } : { op: 'message.reply', message: f.x.id, text, by: playerName(s) });
        }
        ops.push({ op: 'business.tag', business: b.id, item: f.x.id });
        return { ops };
    },
    tagRelease: (s, a) => (s.businesses?.[String(a.business ?? '')] && s.projects?.[String(a.project ?? '')]?.release
        ? { ops: [{ op: 'business.tag', business: String(a.business), project: String(a.project) }] } : { error: 'Pick a business and a released video.' }),
    // v0.99.28: the channel's numbers put in the player's message, to talk about in the story.
    statsShare: s => { const line = statsLine(s); return line ? { line } : { error: 'There is no channel with numbers yet.' }; },
    // A private message to a fan (from a comment, a request or a conversation).
    dm: (s, a) => {
        const f = need(s, a.item); if (f.error) return f;
        return words(a.text) ? { ops: [{ op: 'fan.dm', to: f.x.id, text: words(a.text), by: playerName(s) }] } : { error: 'Write the message first.' };
    },
    // A drafted reply sent as it is, or thrown away.
    sendDraft: (s, a) => {
        const f = need(s, a.item); if (f.error) return f;
        const d = f.x.draft;
        if (!d?.text) return { error: 'There is no draft.' };
        return { ops: [f.comment ? { op: 'comment.set', comment: f.x.id, reply: d.text, by: d.by } : { op: 'message.reply', message: f.x.id, text: d.text, by: d.by }] };
    },
    dropDraft: (s, a) => ({ ops: [{ op: 'fans.draft', item: String(a.item ?? ''), clear: true }] }),
    // A request: a counter price (per minute for a call, per hour for a meetup), and a call or meetup done for so long.
    counter: (s, a) => {
        const c = dollars(a.price);
        return c > 0 ? { ops: [{ op: 'request.answer', request: String(a.request ?? ''), answer: 'counter', priceCents: c }] } : { error: 'Enter a price.' };
    },
    done: (s, a) => {
        const f = need(s, a.request); if (f.error) return f;
        const kind = f.x.req?.kind;
        if (!BOOKED_KINDS.includes(kind)) return { ops: [{ op: 'request.deliver', request: f.x.id }] };
        const minutes = kind === 'meet' ? Math.round(Number(a.hours) * 60) : Math.round(Number(a.minutes));
        return minutes > 0 ? { ops: [{ op: 'request.deliver', request: f.x.id, minutes }] } : { error: kind === 'meet' ? 'Enter the hours.' : 'Enter the minutes.' };
    },
    // Your price for something a fan asked for in a conversation.
    offer: (s, a) => {
        const f = need(s, a.item); if (f.error) return f;
        const kind = Object.hasOwn(REQUEST_KINDS, a.what) && !CALL_KINDS.includes(a.what) ? a.what : 'video';
        const c = dollars(a.price), days = Math.max(1, Math.min(30, Math.round(Number(a.days) || 5)));
        if (!(c > 0)) return { error: 'Enter a price.' };
        const meet = kind === 'meet' ? { hours: Math.max(0.5, Math.min(24, Number(a.hours) || 3)), at: `${dayAfter(s.clock.now, days)}T19:00:00` } : {};
        return { ops: [{ op: 'request.offer', outlet: f.o.id, user: f.x.user, kind, priceCents: c, days, ...meet, by: playerName(s) }] };
    },
    block: (s, a) => { const f = need(s, a.item); return f.error ? f : { ops: [{ op: 'fan.block', user: f.x.id }] }; },
    pin: (s, a) => { const f = need(s, a.comment); return f.error ? f : { ops: [{ op: 'comment.set', comment: f.x.id, pinned: !f.x.pinned }] }; },
    remove: (s, a) => { const f = need(s, a.comment); return f.error ? f : { ops: [{ op: 'comment.set', comment: f.x.id, removed: true }] }; },
    // Into the story: show one item to whoever is here (counts when sent), or put a whole conversation on the table now.
    show: (s, a) => {
        const r = safe(() => showLine(s, String(a.item ?? '')));
        if (!r) return { error: 'That fan item is gone.' };
        registerDealt(r.line, [r.op]);
        return { line: r.line, dealt: true };
    },
    talk: (s, a) => {
        const r = safe(() => talkLine(s, String(a.item ?? '')));
        return r ? { ops: [r.op], line: r.line } : { error: 'That fan item is gone.' };
    },
    talkDone: () => ({ ops: [{ op: 'fans.focus', clear: true }] }),
};

/** The date `days` after `iso` (yyyy-mm-dd). */
function dayAfter(iso, days) {
    const d = new Date(`${String(iso).slice(0, 10)}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
}
