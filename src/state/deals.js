// Sponsorships (v0.99.48): businesses pay a channel to feature them. A sponsor (local, with a shop,
// or an outside brand) offers a deal by message: cash on delivery, or store credit at its shop that
// buying from its price list spends. Accepted, it has a due date; the sponsor nudges as it nears and,
// if it passes, is unhappy, never offers again, and unspent credit is cancelled. As a channel grows,
// sponsors whose bar it clears send offers on their own (seeded by date, so replays match).

import { addMinutes, diffMinutes, formatLong } from '../clock.js';
import { hash } from './hash.js';
import { charId, fail, lookup, newId, playerId } from './model.js';
import { runSplit } from './split.js';

const rnd = key => parseInt(hash(String(key)), 36) / 2 ** 53;
const usd = c => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const str = (v, name, max = 300, optional = false) => {
    const t = String(v ?? '').trim();
    if (!t) { if (optional) return undefined; fail(`Missing ${name}`); }
    return t.slice(0, max);
};
const KINDS = ['photos', 'video'];
const OPEN = ['offered', 'accepted'];

function sponsorOf(s, ref) {
    const id = lookup(s.sponsors ?? {}, ref);
    return id ? s.sponsors[id] : fail(`Unknown sponsor "${ref}"`);
}
function dealOf(s, ref) {
    const id = lookup(s.sponsorDeals ?? {}, ref);
    if (id) return s.sponsorDeals[id];
    const low = String(ref ?? '').toLowerCase();
    const hit = Object.values(s.sponsorDeals ?? {}).filter(d => OPEN.includes(d.status) && s.sponsors[d.sponsor]?.name.toLowerCase().includes(low));
    return hit.length === 1 ? hit[0] : fail(`Unknown deal "${ref}"`);
}
const channelOf = s => Object.values(s.outlets ?? {}).find(o => o.fans) ?? Object.values(s.outlets ?? {})[0] ?? null;
const followers = o => o?.metrics?.followers ?? 0;
const fromLine = sp => (sp.person ? `${sp.person} (${sp.name})` : sp.name);

function text(s, sp, to, body, at, key) {
    if (!to || !s.characters[to]) return;
    (s.texts ??= []).push({ id: `deal-${key}`, from: fromLine(sp), to, text: body, at, read: false });
    if (s.texts.length > 200) s.texts.splice(0, s.texts.length - 200);
}

function termsText(s, d) {
    const sp = s.sponsors[d.sponsor];
    const pay = d.pay.kind === 'credit' ? `${usd(d.pay.cents)} to spend at ${s.places[sp.place]?.name ?? sp.name}` : `${usd(d.pay.cents)} paid when it's posted`;
    return `${pay}, for ${d.deliver.text}`;
}

function offerMessage(s, d) {
    const sp = s.sponsors[d.sponsor], first = s.characters[d.to]?.name.split(' ')[0] ?? '';
    const ch = s.outlets[d.outlet]?.name ?? 'your channel';
    return `Hi${first ? ` ${first}` : ''}, ${sp.person ? `this is ${sp.person} at ${sp.name}` : `it's the partnerships team at ${sp.name}`}. We've been following ${ch} and would love to sponsor you: ${termsText(s, d)}. ${d.days ? `Posted within ${d.days} days of saying yes. ` : ''}Let us know by ${formatLong(d.respondBy)}?`;
}

export const DEAL_OPS = {
    /**
     * A business that sponsors creators: { name, local?, place? (its shop: credit is spent there),
     * business?, person? (who writes), category?, about?, minFollowers? (200), pay? 'cash'|'credit',
     * rate? [lo, hi] cents per follower, minCents?, maxCents?, deliver?: { kind: photos|video, text }, days? (14) }
     */
    'sponsor.add'(s, op, ctx) {
        if (ctx?.src === 'model') fail('Sponsors are set by the world or by hand');
        const name = str(op.name, 'name', 80);
        const place = op.place ? (lookup(s.places, op.place) ?? fail(`Unknown place "${op.place}"`)) : null;
        const pay = op.pay ?? (place ? 'credit' : 'cash');
        if (!['cash', 'credit'].includes(pay)) fail('pay is cash or credit');
        if (pay === 'credit' && !place) fail('Store credit needs the shop (place)');
        const rate = [].concat(op.rate ?? [20, 60]).map(Number);
        if (rate.length !== 2 || !(rate[0] >= 0 && rate[1] >= rate[0])) fail('rate is [lo, hi] cents per follower');
        const kind = op.deliver?.kind ?? 'photos';
        if (!KINDS.includes(kind)) fail('deliver.kind is photos or video');
        const id = lookup(s.sponsors ?? {}, name) ?? (op.id && !s.sponsors?.[op.id] ? String(op.id) : newId(s.sponsors ??= {}, name));
        const had = s.sponsors[id];
        s.sponsors[id] = {
            id, name, local: !!(op.local ?? place), place, business: op.business ? lookup(s.businesses ?? {}, op.business) ?? null : null,
            person: str(op.person, 'person', 80, true) ?? null, category: str(op.category, 'category', 60, true) ?? '', about: str(op.about, 'about', 300, true) ?? '',
            minFollowers: Math.max(0, Math.round(Number(op.minFollowers ?? 200))), pay, rate,
            minCents: Math.max(0, Math.round(Number(op.minCents ?? 15000))), maxCents: Math.max(0, Math.round(Number(op.maxCents ?? 500000))),
            deliver: { kind, text: str(op.deliver?.text, 'deliver.text', 240, true) ?? (kind === 'video' ? `a video featuring ${name}, posted on the channel and tagging them` : `a photo set featuring ${name}, posted on the channel and tagging them`) },
            days: Math.max(3, Math.min(60, Math.round(Number(op.days ?? 14)))), burned: had?.burned ?? false,
        };
    },
    /** v0.99.86: { sponsor } by hand: a sponsor burned by a lapsed deal is willing to work together again (new offers can come). */
    'sponsor.forgive'(s, op, ctx) {
        if (ctx?.src === 'model') fail('Only the player can put a sponsor back');
        const sp = sponsorOf(s, op.sponsor);
        if (!sp.burned) fail(`${sp.name} is not burned`);
        sp.burned = false;
        return sp.id;
    },
    /**
     * An offer: { sponsor, to (who it's for), pay: { kind: cash|credit, cents }, deliver?: { kind, text },
     * who? (who takes part), days? (due after accepting), respondDays? (5), at? (a later time: it arrives then), text?, id? }
     */
    'sponsor.offer'(s, op, ctx) {
        if (ctx?.src === 'model') fail('Offers come from the sponsor, not the story');
        const sp = sponsorOf(s, op.sponsor);
        const o = op.outlet ? s.outlets?.[lookup(s.outlets ?? {}, op.outlet) ?? fail(`Unknown outlet "${op.outlet}"`)] : channelOf(s);
        if (!o) fail('No channel to sponsor');
        const to = charId(s, op.to ?? playerId(s));
        const kind = op.pay?.kind ?? sp.pay;
        if (!['cash', 'credit'].includes(kind)) fail('pay.kind is cash or credit');
        if (kind === 'credit' && !sp.place) fail(`${sp.name} has no shop for credit`);
        const cents = Math.round(Number(op.pay?.cents));
        if (!(cents > 0)) fail('pay.cents must be more than 0');
        const dk = op.deliver?.kind ?? sp.deliver.kind;
        if (!KINDS.includes(dk)) fail('deliver.kind is photos or video');
        const at = op.at ? String(op.at) : s.clock.now;
        const later = diffMinutes(s.clock.now, at) > 0;
        s.sponsorDeals ??= {};
        const id = op.id && !s.sponsorDeals[op.id] ? String(op.id) : newId(s.sponsorDeals, `${sp.name} ${at.slice(0, 10)}`);
        const d = s.sponsorDeals[id] = {
            id, sponsor: sp.id, outlet: o.id, to, status: later ? 'scheduled' : 'offered', at,
            respondBy: addMinutes(at, Math.max(1, Math.round(Number(op.respondDays ?? 5))) * 1440),
            pay: { kind, cents }, deliver: { kind: dk, text: str(op.deliver?.text, 'deliver.text', 240, true) ?? sp.deliver.text },
            who: str(op.who, 'who', 240, true) ?? '', days: Math.max(1, Math.min(90, Math.round(Number(op.days ?? sp.days)))),
            message: str(op.text, 'text', 1200, true) ?? null, countered: false, reminded: [], spent: [],
        };
        if (!later) text(s, sp, d.to, d.message ?? offerMessage(s, d), at, `${id}-offer`);
        return id;
    },
    /** { deal } They say yes: the clock to deliver starts; store credit is theirs to spend. */
    'sponsor.accept'(s, op) {
        const d = dealOf(s, op.deal);
        if (d.status !== 'offered') fail(`That deal is ${d.status}`);
        const sp = s.sponsors[d.sponsor];
        d.status = 'accepted';
        d.accepted = s.clock.now;
        d.due = addMinutes(s.clock.now, d.days * 1440);
        if (d.pay.kind === 'credit') d.credit = { place: sp.place, left: d.pay.cents };
        text(s, sp, d.to, `Wonderful! ${d.pay.kind === 'credit' ? `Your ${usd(d.pay.cents)} credit is on file at ${s.places[sp.place]?.name}: just give your name at the counter. ` : ''}We'll look for it by ${formatLong(d.due)}.`, s.clock.now, `${d.id}-yes`);
        return d.id;
    },
    /** { deal } They turn it down. */
    'sponsor.decline'(s, op) {
        const d = dealOf(s, op.deal);
        if (d.status !== 'offered') fail(`That deal is ${d.status}`);
        d.status = 'declined';
        d.closed = s.clock.now;
    },
    /** { deal, cents } Ask for more, once: the sponsor agrees up to its ceiling, else meets it there. */
    'sponsor.counter'(s, op) {
        const d = dealOf(s, op.deal);
        if (d.status !== 'offered') fail(`That deal is ${d.status}`);
        if (d.countered) fail('They already countered once');
        const ask = Math.round(Number(op.cents));
        if (!(ask > d.pay.cents)) fail(`Ask for more than ${usd(d.pay.cents)}`);
        const sp = s.sponsors[d.sponsor];
        const ceiling = Math.round(d.pay.cents * (1.1 + 0.25 * rnd(`${d.id}|counter`)) / 2500) * 2500;
        d.countered = true;
        d.pay.cents = Math.min(ask, Math.max(ceiling, d.pay.cents));
        d.respondBy = addMinutes(s.clock.now, 3 * 1440);
        text(s, sp, d.to, ask <= ceiling ? `Done: ${usd(d.pay.cents)}. Say the word and we're on.` : `We can stretch to ${usd(d.pay.cents)}, and that's our best. Still in?`, s.clock.now, `${d.id}-counter`);
        return d.pay.cents;
    },
    /** { deal, project } The sponsored post is up: the released project it was. Cash is paid now. */
    'sponsor.deliver'(s, op, ctx, { OPS }) {
        const d = dealOf(s, op.deal);
        if (d.status !== 'accepted') fail(`That deal is ${d.status}`);
        const pid = lookup(s.projects ?? {}, op.project) ?? fail(`Unknown project "${op.project}"`);
        const p = s.projects[pid];
        if (!p.release) fail(`"${p.title}" is not posted yet`);
        if (p.release.outlet !== d.outlet) fail(`"${p.title}" was posted somewhere else`);
        if (diffMinutes(d.accepted, p.release.at) < -60 * 24 * 2) fail(`"${p.title}" was posted before the deal`);
        const sp = s.sponsors[d.sponsor];
        const o = s.outlets[d.outlet];
        d.status = 'done';
        d.project = pid;
        d.closed = s.clock.now;
        p.sponsor = d.id;
        if (d.pay.kind === 'cash' && o.payoutAccount && s.accounts?.[o.payoutAccount]) {
            OPS['money.tx'](s, { account: o.payoutAccount, cents: d.pay.cents, memo: `Sponsorship: ${sp.name}`, income: true }, { src: 'campaign' });
            runSplit(s, o.payoutAccount);
        }
        text(s, sp, d.to, `Saw it go up. It's gorgeous, thank you!${d.pay.kind === 'cash' ? ` ${usd(d.pay.cents)} is on its way.` : d.credit?.left > 0 ? ` You still have ${usd(d.credit.left)} with us whenever you like.` : ''}`, s.clock.now, `${d.id}-done`);
    },
};

export const DEAL_MODEL_OPS = ['sponsor.accept', 'sponsor.decline', 'sponsor.counter', 'sponsor.deliver'];

/** Store credit open at a place: { deal, left } or null. */
export function creditAt(s, placeId) {
    const d = Object.values(s.sponsorDeals ?? {}).find(x => ['accepted', 'done'].includes(x.status) && x.credit?.place === placeId && x.credit.left > 0);
    return d ? { deal: d, left: d.credit.left } : null;
}
/** Spend credit at a place (up to `cents`); returns what it covered. */
export function spendCredit(s, placeId, cents, what) {
    const c = creditAt(s, placeId);
    if (!c) return 0;
    const use = Math.min(c.left, cents);
    c.deal.credit.left -= use;
    c.deal.spent.push({ at: s.clock.now, what, cents: use });
    return use;
}

/** The clock passing: offers arriving and lapsing, nudges, missed deadlines, new offers as the channel grows. */
export function runDeals(s, from, to) {
    for (const d of Object.values(s.sponsorDeals ?? {})) {
        const sp = s.sponsors?.[d.sponsor];
        if (!sp) continue;
        if (d.status === 'scheduled' && diffMinutes(d.at, to) >= 0) {
            d.status = 'offered';
            text(s, sp, d.to, d.message ?? offerMessage(s, d), d.at, `${d.id}-offer`);
        }
        if (d.status === 'offered' && diffMinutes(d.respondBy, to) >= 0) { d.status = 'expired'; d.closed = d.respondBy; }
        if (d.status === 'accepted') {
            for (const daysLeft of [3, 1]) {
                const at = addMinutes(d.due, -daysLeft * 1440);
                if (!d.reminded.includes(daysLeft) && diffMinutes(at, to) >= 0 && diffMinutes(d.accepted, at) > 0) {
                    d.reminded.push(daysLeft);
                    text(s, sp, d.to, `Just checking in: we're excited to see ${d.deliver.kind === 'video' ? 'the video' : 'the photos'}! ${daysLeft === 1 ? 'Tomorrow' : `${formatLong(d.due)}`} is the date we agreed.`, at, `${d.id}-nudge${daysLeft}`);
                }
            }
            if (diffMinutes(d.due, to) >= 0) {
                d.status = 'lapsed';
                d.closed = d.due;
                const lost = d.credit?.left ?? 0;
                if (d.credit) d.credit.left = 0;
                sp.burned = true;
                text(s, sp, d.to, `We're disappointed: the date we agreed has passed with nothing posted.${lost ? ` The ${usd(lost)} credit left has been cancelled.` : ''} We won't be working together again.`, d.due, `${d.id}-lapsed`);
            }
        }
    }
    autoOffers(s, from, to);
}

/** One chance a day, at 11:00, that a sponsor whose bar the channel clears makes an offer. */
function autoOffers(s, from, to) {
    const o = channelOf(s);
    const sponsors = Object.values(s.sponsors ?? {});
    if (!o || !sponsors.length || !o.registered && o.registered !== undefined) return;
    let day = `${from.slice(0, 10)}T11:00:00`;
    if (diffMinutes(day, from) >= 0) day = addMinutes(day, 1440);
    for (let n = 0; n < 60 && diffMinutes(day, to) >= 0; n++, day = addMinutes(day, 1440)) {
        const f = followers(o);
        const open = new Set(Object.values(s.sponsorDeals ?? {}).filter(d => OPEN.includes(d.status) || d.status === 'scheduled').map(d => d.sponsor));
        if (open.size >= 2) continue;
        const pool = sponsors.filter(sp => !sp.burned && !open.has(sp.id) && f >= sp.minFollowers
            && !Object.values(s.sponsorDeals ?? {}).some(d => d.sponsor === sp.id && d.closed && diffMinutes(d.closed, day) < 30 * 1440));
        if (!pool.length) continue;
        const chance = 0.03 + 0.07 * Math.min(1, f / 5000);
        if (rnd(`${o.id}|deal|${day}`) >= chance) continue;
        const sp = pool[Math.floor(rnd(`${o.id}|who|${day}`) * pool.length)];
        const per = sp.rate[0] + (sp.rate[1] - sp.rate[0]) * rnd(`${sp.id}|${day}|pay`);
        const cents = Math.round(Math.min(sp.maxCents, Math.max(sp.minCents, f * per)) / 2500) * 2500;
        DEAL_OPS['sponsor.offer'](s, { sponsor: sp.id, outlet: o.id, to: playerId(s), pay: { kind: sp.pay, cents } }, { src: 'campaign' });
        const d = Object.values(s.sponsorDeals).at(-1);
        // Arrives at its hour, not when the clock pass ran.
        d.at = day;
        d.respondBy = addMinutes(day, 5 * 1440);
        const t = s.texts?.at(-1);
        if (t?.id === `deal-${d.id}-offer`) t.at = day;
    }
}

/** Prompt lines: offers waiting for an answer, deals on, recent endings. */
export function dealLines(s) {
    const lines = [];
    const now = s.clock.now;
    for (const d of Object.values(s.sponsorDeals ?? {})) {
        const sp = s.sponsors?.[d.sponsor];
        if (!sp) continue;
        const who = s.characters[d.to]?.name.split(' ')[0] ?? '';
        const extra = d.who ? ` ${d.who}.` : '';
        if (d.status === 'offered') lines.push(`- Sponsorship offer from ${fromLine(sp)} to ${who} (by message, waiting for an answer until ${formatLong(d.respondBy)}): ${termsText(s, d)}, within ${d.days} days of saying yes.${extra} Saying yes is sponsor.accept; no is sponsor.decline; asking for more is sponsor.counter.`);
        else if (d.status === 'accepted') lines.push(`- Sponsorship on with ${sp.name}: ${termsText(s, d)}, due ${formatLong(d.due)}.${extra}${d.credit ? ` Store credit left at ${s.places[d.credit.place]?.name}: ${usd(d.credit.left)} (anyone with them can shop with it; buying off the price list spends it).` : ''} When the post is up, it is sponsor.deliver with that project.`);
        else if (d.status === 'done' && d.credit?.left > 0) lines.push(`- ${sp.name} sponsorship delivered; ${usd(d.credit.left)} store credit is still theirs to spend at ${s.places[d.credit.place]?.name}.`);
        else if (['lapsed', 'done', 'declined'].includes(d.status) && d.closed && diffMinutes(d.closed, now) < 3 * 1440) lines.push(`- ${sp.name} sponsorship ${d.status === 'lapsed' ? `fell through: the date passed with nothing posted${sp.burned ? ', and they will not work with them again' : '; they have since said they are open to working together again'}` : d.status === 'done' ? 'delivered and paid' : 'turned down'}.`);
    }
    return lines;
}

/** For the phone's Deals screen. */
export function dealsModel(s) {
    const o = channelOf(s);
    const released = Object.values(s.projects ?? {}).filter(p => p.release?.outlet === o?.id && !p.sponsor && !p.custom).sort((a, b) => b.release.at.localeCompare(a.release.at)).slice(0, 12).map(p => ({ id: p.id, title: p.title }));
    const deals = Object.values(s.sponsorDeals ?? {}).filter(d => d.status !== 'scheduled' && s.sponsors?.[d.sponsor]).sort((a, b) => String(b.at).localeCompare(String(a.at))).map(d => {
        const sp = s.sponsors[d.sponsor];
        return { id: d.id, sponsor: sp.name, local: sp.local, from: fromLine(sp), to: s.characters[d.to]?.name ?? '', status: d.status, terms: termsText(s, d), who: d.who, days: d.days,
            pay: d.pay, respondBy: d.respondBy ? formatLong(d.respondBy) : null, due: d.due ? formatLong(d.due) : null, credit: d.credit ?? null,
            shop: d.credit ? s.places[d.credit.place]?.name : null, countered: d.countered, project: d.project ? s.projects?.[d.project]?.title : null, spent: d.spent };
    });
    return { deals, released, open: deals.filter(d => d.status === 'offered').length };
}
