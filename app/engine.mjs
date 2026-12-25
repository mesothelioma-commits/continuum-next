// The engine on the server: a chat's state from its saved base, packs and turns, as the extension
// derives it (src/store.js derived()), with replay points kept in the database so a long chat
// opens without replaying every message.
import { derive } from '../src/state/history.js';
import { directorBar, studioView } from './studio.mjs';
import { fanOutlet, fansModel } from './fans.mjs';
import { applyOp } from '../src/state/ops.js';
import { withChatPacks } from '../src/packs.js';
import { applyFanText } from '../src/state/fantext.js';
import { DEFAULT_SETTINGS, META_KEY } from '../src/store.js';
import * as dash from '../src/dashboard.js';
import { herePlace, playerId } from '../src/state/model.js';
import { outfitConfig } from '../src/state/outfits.js';
import { identityOf, peopleConfig, peopleGaps } from '../src/state/people.js';
import { anatomyOf } from '../src/state/acts.js';
import { addMinutes, formatClock, toMs } from '../src/clock.js';
import { postPlanModel } from '../src/state/postplan.js';
import { billReserve } from '../src/state/split.js';
import { dealsModel } from '../src/state/deals.js';
import { identityLine, npcConfig, npcOf } from '../src/state/npc.js';
import { LOVE_KINDS, loveConfig, loveOf } from '../src/state/love.js';
import { gpsModel } from '../src/gps.js';
import { marketingPlan } from './skip.mjs';
import { PERSONA_LABELS, personaConfig, personaOf } from '../src/state/persona.js';
import { growthText } from '../src/state/growth.js';
import { AUTOPILOT_PARTS, autopilotOf, reportText } from '../src/state/autopilot.js';
import { STANCES } from '../src/state/stances.js';

/** The engine's record in a chat's metadata, or null when Continuum is off in it. */
export function engineMeta(header) {
    const m = header?.chat_metadata?.[META_KEY];
    return m && typeof m === 'object' && m.enabled ? m : null;
}

/**
 * State after `messages`. `cache` is the replay-point object derive() fills (or {}); it is
 * changed in place, so the caller can save it. Shared world history and written-up news are
 * not loaded on the server yet: chats that share a world replay without the other stories.
 */
export function deriveChat(header, messages, cache = {}, { maxAdvanceMinutes = DEFAULT_SETTINGS.maxAdvanceMinutes } = {}) {
    const m = engineMeta(header);
    if (!m) return null;
    const base = withChatPacks(m.base, m.packs, (s, op) => applyOp(s, op, { src: 'campaign' }));
    const result = derive(base, messages, m.turns, { maxAdvanceMinutes }, { chatId: header.chat_id ?? null, cache });
    applyFanText(result.state, m.fanText);
    return result;
}

/** Keep the newest few replay points: a reply, a regenerate or an edit near the end replays little. */
export function trimCache(cache, keep = 3) {
    if (!cache?.points) return cache;
    return { root: cache.root, points: cache.points.slice(-keep) };
}

/** What the screens show about the state now (the dashboard's models; pure functions of the state). */
/**
 * Everything the story screens show. `story` is the story so far, oldest first: summaries of
 * earlier chats and of this chat's older parts ({ text, before }).
 */
export function overview(state, messages, { story = [] } = {}) {
    const at = (fn, ...a) => { try { return fn(state, ...a); } catch { return null; } };
    return {
        clock: state.clock?.now ?? null,
        scene: at(dash.sceneModel),
        next: at(dash.nextModel),
        objective: at(s => { const o = dash.objectiveModel(s); return o && { ...o, left: o.due && s.clock?.now ? Math.round((toMs(o.due) - toMs(s.clock.now)) / 60000) : null }; }),
        money: at(dash.moneyModel),
        needs: at(dash.needsModel),
        away: at(dash.awayModel),
        today: at(dash.todayModel),
        people: at(dash.portraitPeople),
        latest: (() => { try { return dash.latestModel(messages); } catch { return null; } })(),
        here: at(herePeople),
        phone: at(phoneModel, story),
        director: at(directorBar),
    };
}

/** v0.99.64: each account in full for the Bank app: whose it is, how it grows, its own history. */
function accountInfo(s) {
    const out = {};
    for (const a of Object.values(s.accounts ?? {})) {
        const own = (s.ledger ?? []).filter(t => t.account === a.id);
        const g = a.growth;
        out[a.id] = {
            id: a.id, name: a.name, cents: a.cents, owner: s.characters?.[a.owner]?.name ?? '',
            growth: g ? { kind: g.kind, apy: g.apy ?? null, mean: g.mean ?? null, vol: g.vol ?? null, earned: g.earned ?? 0, last: g.last ?? null, since: g.since, text: growthText(a) } : null,
            months: own.filter(t => /^(Interest|Market )/.test(t.memo ?? '')).slice(-24).reverse().map(t => ({ at: String(t.at).slice(0, 7), cents: t.cents, memo: t.memo })),
            ledger: own.slice(-40).reverse().map(t => ({ at: t.at, cents: t.cents, memo: t.memo ?? '' })),
        };
    }
    return out;
}

/** Who is in the scene with the player, the player first. */
function herePeople(s) {
    const loc = s.scene?.location, pid = playerId(s);
    return Object.values(s.characters ?? {}).filter(c => c.location === loc)
        .sort((a, b) => (a.id === pid ? -1 : b.id === pid ? 1 : 0))
        .map(c => ({ name: c.name, player: c.id === pid, mood: c.mood ?? '' }));
}

/**
 * The player's phone: one app per kind of thing the story keeps (a fan page, texts, money, the
 * calendar, people, places, shoots), only those the story has. Campaign-agnostic: names come from
 * the state, never from the app.
 */
export function phoneModel(s, story = []) {
    const pid = playerId(s);
    const me = pid ? s.characters[pid].name : null;
    const now = s.clock?.now;
    const safe = fn => { try { return fn(); } catch { return null; } };
    const apps = [];
    const o = fanOutlet(s);
    const fm = o ? safe(() => fansModel(s, o)) : null;
    if (fm) {
        const studio = safe(() => dash.studioModel(s));
        apps.push({ id: 'fans', name: o.name, badge: fm.inbox.filter(m => !m.read).length + fm.comments.filter(c => !c.read).length + (s.autopilot?.on ? (s.autopilot.queue ?? []).filter(x => x.ask).length : 0), studio, schedule: safe(() => postPlanModel(s, o.id)), deals: Object.keys(s.sponsors ?? {}).length ? safe(() => dealsModel(s)) : null, autopilot: safe(() => autopilotModel(s)), ...fm });
    }
    const texts = safe(() => dash.textsModel(s));
    if (texts && (texts.threads.length || texts.contacts.length)) apps.push({ id: 'texts', name: 'Texts', badge: texts.unread, ...texts });
    const money = safe(() => dash.moneyModel(s));
    if (money && (money.people.length || money.shared.length || money.debts.length)) apps.push({ id: 'bank', name: 'Bank', badge: 0, ...money,
        accountInfo: safe(() => accountInfo(s)) ?? {}, splits: Object.values(s.splits ?? {}).filter(sp => s.accounts?.[sp.account]).map(sp => ({ account: sp.account, name: s.accounts[sp.account].name, shares: sp.shares.map(x => ({ ...x, name: s.accounts[x.to]?.name ?? x.to })), reserveDays: sp.reserveDays, kept: sp.kept, reserve: safe(() => billReserve(s, sp.reserveDays)) ?? 0 })) });
    const today = safe(() => dash.todayModel(s));
    const ahead = Object.values(s.schedule ?? {}).filter(e => ['pending', 'due'].includes(e.status) && toMs(e.at) >= toMs(now)).sort((a, b) => toMs(a.at) - toMs(b.at)).slice(0, 12)
        .map(e => ({ title: e.title, at: formatClock(e.at), day: String(e.at).slice(0, 10) }));
    if (today || ahead.length) apps.push({ id: 'calendar', name: 'Calendar', badge: 0, today, ahead, day: String(now).slice(8, 10), weekday: new Date(toMs(now)).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }).toUpperCase() });
    // v0.99.26: made-up people carry their NPC profile (identity, looks, about) when the NPC pack is on.
    const npcOn = npcConfig(s), campaignPeople = new Set(npcOn?.skip ?? []);
    // v0.99.32: with the Love languages pack on, everyone (you first) carries theirs, to read and set.
    const loveOn = !!loveConfig(s);
    const love = id => (loveOn ? { love: { receives: loveOf(s, id)?.receives ?? [], gives: loveOf(s, id)?.gives ?? [] } } : {});
    // v0.99.34: everyone, you first, carries what they have on (worn, carried, what shows).
    const wear = id => ({ wear: safe(() => dash.wearModel(s, id)), ...basics(id) });
    // v0.99.39: with the Complete people pack on, everyone's basics and what is missing.
    const peopleOn = !!peopleConfig(s);
    const basics = id => {
        if (!peopleOn) return {};
        const w = identityOf(s, id) ?? {}, ana = anatomyOf(s, id);
        return { basics: { age: w.age, gender: w.gender, pronouns: w.pronouns, from: w.from, anatomy: ana ? [...ana] : [], assumed: s.people?.[id]?.assumed ?? [], missing: peopleGaps(s, id) } };
    };
    const herePl = herePlace(s);
    const people = Object.values(s.characters ?? {}).filter(c => c.id !== pid).map(c => ({ id: c.id, name: c.name, where: s.places?.[c.location]?.name ?? '', here: !!herePl && c.location === herePl, mood: c.mood ?? '', ...wear(c.id),
        ...(npcOn && !campaignPeople.has(c.id) ? { npc: { ...(npcOf(s, c.id) ?? {}), line: identityLine(npcOf(s, c.id)), about: c.description ?? '', looks: c.appearanceAt ? '' : c.appearance ?? '', has: !!npcOf(s, c.id), bed: !!s.bed?.profiles?.[c.id] } } : {}), ...love(c.id) }));
    if (pid && s.characters[pid]) people.unshift({ id: pid, name: s.characters[pid].name, you: true, where: s.places?.[s.characters[pid].location]?.name ?? '', here: true, mood: '', ...love(pid), ...wear(pid) });
    // v0.99.37: with the Outfits pack on, outfits can be picked from here.
    // v0.99.65: with the Personalities pack on, everyone's personality (or none yet), and suggested changes.
    const pc = personaConfig(s);
    // v0.99.76: how each of the others feels about things (Their own choices pack), worst first.
    for (const p of people) if (!p.you) p.stances = Object.values(s.stances?.[p.id] ?? {}).map(x => ({ id: x.id, what: x.what, stance: x.stance, note: x.note ?? '' })).sort((a, b) => STANCES.indexOf(a.stance) - STANCES.indexOf(b.stance) || a.what.localeCompare(b.what));
    if (pc) for (const p of people) p.persona = { has: !!personaOf(s, p.id), ...(personaOf(s, p.id) ?? {}), canon: (pc.canon ?? []).includes(p.id) };
    const personaSug = pc ? (pc.suggestions ?? []).map(x => ({ ...x, name: s.characters[x.who]?.name ?? x.who })) : [];
    if (people.length) apps.push({ id: 'people', name: 'People', badge: personaSug.length, people, ...(loveOn ? { loveKinds: LOVE_KINDS } : {}), ...(outfitConfig(s) ? { outfits: true } : {}),
        ...(pc ? { personas: { labels: PERSONA_LABELS, suggestions: personaSug } } : {}) });
    const places = Object.values(s.places ?? {}).map(p => ({ id: p.id, name: p.name, parent: s.places?.[p.parent]?.name ?? '', here: p.id === s.scene?.location, people: Object.values(s.characters ?? {}).filter(c => c.location === p.id).map(c => c.name) }));
    if (places.length) apps.push({ id: 'map', name: 'Map', badge: 0, places });
    // v0.99.64: the city map, when the world has a district layout.
    const gps = safe(() => gpsModel(s));
    if (gps && (gps.pins.length || gps.elsewhere.length)) apps.push({ id: 'gps', name: 'GPS', badge: 0, ...gps });
    const shoots = safe(() => studioView(s));
    if (shoots && (shoots.count || shoots.hasChannel || shoots.ready.length)) apps.push({ id: 'shoots', name: 'Shoots', badge: shoots.ready.length + shoots.wrapped.filter(x => x.edit && !x.edit.done).length, ...shoots, wrapped: shoots.wrapped.slice(0, 20) });
    if (story.length) apps.push({ id: 'story', name: 'Story so far', badge: 0, parts: story });
    // A story with texts, a fan page or a bank has a phone; any other keeps a journal (same apps, a book's look).
    // (Texts count only once someone has texted: every story with people has contacts.)
    const kind = apps.some(a => a.id === 'fans' || a.id === 'bank' || (a.id === 'texts' && a.threads.length)) ? 'phone' : 'journal';
    // v0.99.67: what Skip ahead can do to market new videos.
    const market = safe(() => marketingPlan(s));
    return { owner: me, kind, apps: kind === 'journal' ? apps.filter(a => a.id !== 'texts') : apps, market: market?.outlet ? market : null };
}

/** v0.99.73: the fan page's autopilot, for the phone: parts and modes, what waits, today's report, what it did lately. */
export function autopilotModel(s) {
    const a = autopilotOf(s), day = s.clock.now.slice(0, 10), yday = addMinutes(`${day}T12:00`, -1440).slice(0, 10);
    const o = Object.values(s.outlets ?? {}).find(x => x.registered && x.marketing?.ads?.length);
    return { on: a.on, paused: a.paused, maxCents: a.maxCents, adId: a.adId, voice: a.voice,
        parts: Object.entries(AUTOPILOT_PARTS).map(([id, d]) => ({ id, label: d.label, modes: d.modes, mode: a.parts[id] })),
        ask: a.queue.filter(x => x.ask).map(x => ({ id: x.id, text: x.text, ...(x.choices ? { choices: x.choices.map(c => c.label) } : {}) })),
        coming: a.queue.filter(x => !x.ask).map(x => ({ id: x.id, text: x.text, at: x.at })),
        today: reportText(a.days[day]), yesterday: reportText(a.days[yday]),
        ads: (o?.marketing?.ads ?? []).map(x => ({ id: x.id, name: x.name, cents: x.costCents })),
        people: Object.values(s.characters ?? {}).filter(c => !c.player).map(c => ({ id: c.id, name: c.name })).sort((x, y) => x.name.localeCompare(y.name)),
        log: a.log.slice(-12).reverse().map(x => ({ at: x.at, text: x.text })) };
}
