// Campaign authoring: turn a chat's current world into a campaign module others can start from.
//
// The result is ordinary campaign data (start ops, rules, macros, actions), so it goes
// through the same validation as any campaign. In-progress story business (agreements,
// projects, cameras, beliefs, marks, texts, orders, contacts) is left out and reported.

import { CAMPAIGN_FORMAT, actionOps, buildBase, checkCampaign } from './campaign.js';
import { applyOp, factLive } from './state/ops.js';
import { BODY_FIELDS } from './state/physical.js';

export const PARTS = {
    world: 'Places, room light, weather and where the story starts',
    people: 'Characters, picture looks, bodies, positions, limits and relationships',
    items: 'Items and who has or wears them',
    facts: 'Facts and memories',
    money: 'Accounts, debts, bills and platforms (without their sales)',
    story: 'Open threads, upcoming events and notes',
    meters: 'Meters (definitions and current values)',
    bonds: 'Relationship status, past milestones, drives, habits and on-camera privacy',
    rules: 'Rules, happenings, action buttons, reply style and AI notes',
};

const DAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const clean = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)));
const slugId = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);

/** Places parents-first so every parent exists before its children. */
function placeOrder(places) {
    const out = [], seen = new Set();
    const visit = p => {
        if (!p || seen.has(p.id)) return;
        seen.add(p.id);
        if (p.parent && places[p.parent]) visit(places[p.parent]);
        out.push(p);
    };
    Object.values(places).forEach(visit);
    return out;
}

function holderFields(h) {
    if (!h || h.type === 'nowhere') return { nowhere: true };
    if (h.type === 'worn') return { wornBy: h.ref };
    if (h.type === 'carried') return { carriedBy: h.ref };
    return { at: h.ref };
}

/**
 * Build a campaign from `state`. `runtime` is the chat's campaign record (actions, notes, style).
 * Returns { campaign, report: { included, left } }.
 */
export function campaignFromState(state, runtime = {}, { title = 'My campaign', id, version = '1.0.0', author = '', description = '', parts = Object.keys(PARTS) } = {}) {
    const has = k => parts.includes(k);
    const s = state;
    const ops = [];
    const add = o => ops.push(clean(o));
    const included = {}, left = {};
    const count = (k, n) => { if (n) included[k] = (included[k] ?? 0) + n; };
    const skip = (k, n) => { if (n) left[k] = (left[k] ?? 0) + n; };

    if (has('meters')) {
        for (const d of Object.values(s.meterDefs ?? {})) add({ op: 'meter.define', ...d, hidden: d.hidden || undefined, private: d.private || undefined });
        count('meters', Object.keys(s.meterDefs ?? {}).length);
    }
    if (has('world')) {
        for (const p of placeOrder(s.places ?? {})) add({ op: 'place.add', id: p.id, name: p.name, parent: p.parent, kind: p.kind, detail: p.detail, hours: p.hours });
        for (const p of Object.values(s.places ?? {})) if (p.light) add({ op: 'light.set', place: p.id, light: p.light });
        if (s.clock?.weather) add({ op: 'weather.set', text: s.clock.weather });
        count('places', Object.keys(s.places ?? {}).length);
    }
    const chars = Object.values(s.characters ?? {});
    if (has('people') || has('world')) {
        // v0.99.92 (audit AUTH-102): with the world alone, only who is where (names and places); looks, notes and
        // the rest of a person come only when People is picked too.
        const full = has('people');
        for (const c of chars) add({ op: 'char.add', id: c.id, name: c.name, player: c.player || undefined, location: has('world') ? c.location : undefined, ...(full ? { posture: c.posture, appearance: c.appearance, mood: c.mood, activity: c.activity, description: c.description, notes: c.notes, visual: c.visual } : {}) });
        count('characters', chars.length);
    }
    if (has('world') && s.scene?.location) add({ op: 'scene.set', location: s.scene.location });
    if (has('people')) {
        if (s.physical && Object.keys(s.physical).length) add({ op: 'physical.config', ...s.physical });
        for (const [who, b] of Object.entries(s.bodies ?? {})) {
            if (!s.characters[who]) continue;
            const lengths = Object.fromEntries(Object.entries(b).filter(([k, v]) => BODY_FIELDS[k] === 'length' && Number.isFinite(v)));
            if (Object.keys(lengths).length) add({ op: 'body.set', who, unit: 'mm', values: lengths });
            if (Number.isFinite(b.weight)) add({ op: 'body.set', who, field: 'weight', value: b.weight, unit: 'kg' });
        }
        for (const c of chars) if (c.position && Object.keys(c.position).length && (!c.position.to || s.characters[c.position.to])) add({ op: 'pos.set', who: c.id, ...c.position });
        for (const l of Object.values(s.limits ?? {})) if (s.characters[l.who]) add({ op: 'limit.set', who: l.who, text: l.text, firm: l.firm, when: l.when });
        for (const r of Object.values(s.relationships ?? {})) add({ op: 'rel.set', from: r.from, to: r.to, summary: r.summary, values: Object.keys(r.values ?? {}).length ? r.values : undefined });
        for (const [who, groups] of Object.entries(s.traits ?? {})) {
            if (!s.characters[who]) continue;
            for (const [group, all] of Object.entries(groups ?? {})) for (const [name, t] of Object.entries(all ?? {})) add({ op: 'trait.set', who, group, name, value: t.value, shared: t.shared || undefined, keys: t.keys });
        }
        count('character traits', Object.values(s.traits ?? {}).reduce((n, a) => n + Object.values(a ?? {}).reduce((m, g) => m + Object.keys(g ?? {}).length, 0), 0));
        count('limits', Object.keys(s.limits ?? {}).length);
        count('relationships', Object.keys(s.relationships ?? {}).length);
    }
    if (has('meters')) {
        for (const [owner, vals] of Object.entries(s.meters ?? {})) {
            if (owner !== 'world' && !s.characters[owner]) continue;
            for (const [m, v] of Object.entries(vals)) {
                const d = s.meterDefs?.[m];
                if (d && Number.isFinite(v)) add({ op: 'meter.set', owner, meter: m, value: Math.round(v * 100) / 100 });
            }
        }
    }
    if (has('items')) {
        for (const it of Object.values(s.items ?? {})) {
            add({ op: 'item.add', id: it.id, name: it.name, kind: it.kind, detail: it.detail, owner: it.owner, condition: it.condition, qty: it.qty !== 1 ? it.qty : undefined, ...holderFields(it.holder) });
            if (it.covers || it.open || it.sheer) add({ op: 'wear.set', item: it.id, covers: it.covers, open: it.open || undefined, sheer: it.sheer || undefined });
        }
        count('items', Object.keys(s.items ?? {}).length);
    }
    if (has('money')) {
        for (const a of Object.values(s.accounts ?? {})) add({ op: 'account.add', id: a.id, name: a.name, owner: a.owner, cents: a.cents });
        for (const d of Object.values(s.debts ?? {})) add({ op: 'debt.set', debt: d.name, cents: d.cents, due: d.due, owner: d.owner, ...(d.min > 0 ? { min: d.min } : {}) });
        for (const b of Object.values(s.bills ?? {})) add({ op: 'bill.set', id: b.id, name: b.name, cents: b.cents, every: b.every, day: b.every === 'week' ? DAY[b.day] : b.day, hour: b.hour, account: b.account, ...(b.debt && s.debts?.[b.debt] ? { debt: s.debts[b.debt].name } : {}), ...(b.noticeDays ? { noticeDays: b.noticeDays } : {}), ...(b.min ? { min: true } : {}) });
        // Platforms as set up, without their sales or audience history (a new story starts fresh).
        for (const o of Object.values(s.outlets ?? {})) {
            add({ op: 'outlet.add', id: o.id, name: o.name, registered: o.registered || undefined, handle: o.handle, feePct: o.feePct, holdHours: o.holdHours, settleHour: o.settleHour, minPayoutCents: o.minPayoutCents, payoutAccount: o.payoutAccount, priceCents: o.priceCents, detail: o.detail });
            if (o.audience) add({ op: 'audience.config', outlet: o.id, ...o.audience });
        }
        count('platforms (without sales or followers)', Object.keys(s.outlets ?? {}).length);
        count('accounts', Object.keys(s.accounts ?? {}).length);
        count('debts', Object.keys(s.debts ?? {}).length);
        count('bills', Object.keys(s.bills ?? {}).length);
    }
    if (has('facts')) {
        // v0.99.92 (audit AUTH-101): only facts still in force; an ended one (last night's rules) would start true.
        for (const f of Object.values(s.facts ?? {}).filter(f => !f.ended && factLive(s, f))) add({ op: 'fact.add', id: f.id, text: f.text, knownBy: f.knownBy, tags: f.tags, keys: f.keys, about: f.about, zone: f.zone });
        for (const m of s.memories ?? []) add({ op: 'memory.add', text: m.text, weight: m.weight });
        count('facts', Object.values(s.facts ?? {}).filter(f => !f.ended && factLive(s, f)).length);
        count('memories', (s.memories ?? []).length);
    }
    if (has('story')) {
        const open = Object.values(s.threads ?? {}).filter(t => t.status === 'open');
        for (const t of open) add({ op: 'thread.add', id: t.id, title: t.title, detail: t.detail, kind: t.kind !== 'thread' ? t.kind : undefined });
        const coming = Object.values(s.schedule ?? {}).filter(e => ['pending', 'due'].includes(e.status));
        for (const e of coming) add({ op: 'event.add', id: e.id, title: e.title, at: e.at, detail: e.detail });
        if (s.notes) add({ op: 'notes.set', text: s.notes });
        count('open threads', open.length);
        count('upcoming events', coming.length);
        skip('finished threads and past events', Object.keys(s.threads ?? {}).length - open.length + Object.keys(s.schedule ?? {}).length - coming.length);
    }
    if (has('bonds')) {
        if (s.bondConfig && (s.bondConfig.track?.length || s.bondConfig.watch?.length)) add({ op: 'milestone.config', track: s.bondConfig.track, watch: s.bondConfig.watch });
        for (const p of Object.values(s.bonds ?? {})) {
            const between = p.pair ?? p.between ?? [p.a, p.b];
            if (!between?.every?.(x => s.characters[x])) continue;
            if (p.status) add({ op: 'rel.status', between, status: p.status, since: null });
            for (const f of p.firsts ?? []) add({ op: 'milestone.add', between, what: f.what, before: true, when: f.when ?? (f.at ? f.at.slice(0, 10) : undefined) });
        }
        for (const [who, all] of Object.entries(s.drives ?? {})) for (const d of Object.values(all)) if (s.characters[who]) add({ op: 'drive.set', who, drive: d.id, name: d.name, level: d.level, grow: d.grow, floor: d.floor, act: d.act });
        for (const h of Object.values(s.habits ?? {})) if (s.characters[h.who]) add({ op: 'habit.set', id: h.id, who: h.who, what: h.what, perWeek: h.perWeek, when: h.when, place: h.place, private: h.private || undefined });
        for (const [who, r] of Object.entries(s.privacy ?? {})) if (s.characters[who]) add({ op: 'privacy.set', who, ...r });
        count('relationship statuses', Object.keys(s.bonds ?? {}).length);
        count('drives', Object.values(s.drives ?? {}).reduce((n, a) => n + Object.keys(a).length, 0));
        count('habits', Object.keys(s.habits ?? {}).length);
    }
    // Story business in progress stays in the chat.
    skip('agreements', Object.keys(s.deals ?? {}).length);
    skip('projects', Object.keys(s.projects ?? {}).length);
    skip('cameras', Object.keys(s.cameras ?? {}).length);
    skip('beliefs', Object.values(s.beliefs ?? {}).reduce((n, a) => n + Object.keys(a ?? {}).length, 0));
    skip('marks on bodies', Object.keys(s.marks ?? {}).length);
    skip('texts and orders', (s.texts ?? []).length + Object.keys(s.orders ?? {}).length);
    skip('cycles', Object.keys(s.cycles ?? {}).length);

    const campaign = clean({
        format: CAMPAIGN_FORMAT,
        id: id || slugId(title) || 'my-campaign',
        title, version, author, description,
        start: { time: String(s.clock?.now ?? '').slice(0, 16), ops },
        extractionNotes: has('rules') ? runtime?.extractionNotes : undefined,
        promptNotes: has('rules') ? runtime?.promptNotes : undefined,
        style: has('rules') ? runtime?.style ?? undefined : undefined,
        actions: has('rules') ? runtime?.actions : undefined,
        rules: has('rules') ? s.ruleDefs : undefined,
        macros: has('rules') ? s.macroDefs : undefined,
        capacity: has('rules') ? s.capacityWhen ?? undefined : undefined,
    });
    if (!has('rules')) { skip('rules', (s.ruleDefs ?? []).length); skip('happenings', (s.macroDefs ?? []).length); }
    return { campaign, report: { included, left, ops: ops.length } };
}

/**
 * Validate a campaign and build its opening state. Returns { ok, errors, warnings, state }.
 * Warnings: action buttons whose ops fail when pressed at the very start (they may still
 * work later in a story, so they do not block saving).
 */
export function tryCampaign(c) {
    const errors = checkCampaign(c);
    if (errors.length) return { ok: false, errors, warnings: [], state: null };
    try {
        const state = buildBase(c);
        const warnings = [];
        for (const a of c.actions ?? []) {
            const s = structuredClone(state);
            for (const op of actionOps(a, s)) {
                const r = applyOp(s, op, { src: 'user' });
                if (!r.ok) { warnings.push(`Button "${a.label}": ${op?.op ?? 'op'} fails at the start: ${r.reason}`); break; }
            }
        }
        return { ok: true, errors: [], warnings, state };
    } catch (e) {
        return { ok: false, warnings: [], errors: String(e.message).split('\n').filter(l => l.startsWith('- ')).map(l => l.slice(2)).concat(String(e.message).includes('\n') ? [] : [String(e.message)]), state: null };
    }
}

/** A minimal new campaign to start writing from. */
export function blankCampaign({ title = 'New campaign', author = '' } = {}) {
    return {
        format: CAMPAIGN_FORMAT, id: slugId(title) || 'new-campaign', title, version: '0.1.0', author,
        description: '',
        start: {
            time: '2026-01-01T09:00',
            ops: [
                { op: 'place.add', name: 'Home', kind: 'house' },
                { op: 'place.add', name: 'Kitchen', parent: 'Home', kind: 'room' },
                { op: 'char.add', name: 'Alex', player: true, location: 'Kitchen', description: 'The player character.' },
                { op: 'scene.set', location: 'Kitchen' },
            ],
        },
        actions: [{ id: 'wait-15', label: '+15 min', minutes: 15, draft: '' }],
        promptNotes: '',
        extractionNotes: '',
    };
}
