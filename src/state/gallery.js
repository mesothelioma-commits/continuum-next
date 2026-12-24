// Photos, videos and audio as things that exist: who recorded them, who is in them, what they are
// for, and every copy: on which device, held by whom (a character, one of the world's residents, or
// anyone else, even someone from outside this story), and how it got there. A copy only moves when
// someone copies, sends, uploads or deletes it. v0.58.
//
// Pure state module: no DOM, no SillyTavern.

import { formatClock, formatLong } from '../clock.js';
import { charId, fail, lookup, newId, playerId } from './model.js';

export const MEDIA_KINDS = ['photo', 'video', 'audio'];
export const PURPOSES = ['private', 'channel', 'other'];
export const VIA = ['text', 'email', 'airdrop', 'message', 'cable', 'hand', 'cloud'];

// Words that name a kind of device, and how to find that device among someone's items.
const DEVICE_WORDS = [
    [/phone|cell|mobile/, /phone/],
    [/laptop|notebook|macbook/, /laptop|notebook/],
    [/pc|computer|desktop/, /pc|computer|desktop/],
    [/tablet|ipad/, /tablet|ipad/],
    [/camera|camcorder|dslr|go ?pro/, /camera|camcorder/],
    [/sd|memory card|card/, /sd|memory card|card/],
    [/thumb|usb|flash/, /thumb|usb|flash/],
    [/disk|drive|ssd|hdd/, /disk|drive|ssd|hdd/],
];
const STORAGE = /phone|laptop|notebook|pc|computer|desktop|tablet|ipad|camera|camcorder|sd|memory card|thumb|usb|flash|disk|drive|ssd|hdd|server|nas/i;

/** Items that can hold files (phones, laptops, drives, cards…). */
export const storageItems = s => Object.values(s.items ?? {}).filter(i => STORAGE.test(`${i.name} ${i.gear?.profile ?? ''}`));

const first = (s, v) => String(s.characters?.[v]?.name ?? v ?? '').split(' ')[0];
const nameOf = (s, v) => s.characters?.[v]?.name ?? v;

/** A person: a character's id, else the name as given (a resident, or anyone outside this story). */
export function party(s, v) {
    const t = String(v ?? '').trim();
    if (!t) return null;
    if (/^(both|everyone|all)$/i.test(t)) return null;
    let id = null;
    try { id = lookup(s.characters, t, { firstName: true }); } catch { id = null; }
    if (id) return id;
    const r = Object.values(s.residents ?? {}).find(x => x.name.toLowerCase() === t.toLowerCase() || x.name.split(' ')[0].toLowerCase() === t.toLowerCase());
    return r ? r.name : t.slice(0, 80);
}

/** v0.98.4: the oldest accepted custom of this kind a fan ordered and has not had yet. */
function fanOrder(s, to, kind) {
    const want = { video: 'video', photo: 'photos', audio: 'audio' }[kind];
    if (!want) return null;
    const who = String(to ?? '').toLowerCase();
    const hits = [];
    for (const o of Object.values(s.outlets ?? {}).filter(o => o.fans)) {
        for (const x of o.inbox ?? []) {
            if (x.req?.kind !== want || x.req.status !== 'accepted' || x.blocked) continue;
            const u = String(x.user).toLowerCase();
            if (u === who || o.fans.people?.[u] === to) hits.push(x);
        }
    }
    return hits.sort((a, b) => String(a.at).localeCompare(String(b.at)))[0] ?? null;
}

/** Who someone is, for lists: in this story, one of the world's people, or from outside it. */
export function holderKind(s, h) {
    if (!h) return 'shared';
    if (s.characters?.[h]) return 'character';
    if (Object.values(s.residents ?? {}).some(r => r.name === h)) return 'resident';
    return 'outside';
}

/**
 * Where a copy is: an item ("Laptop", "Robin's phone" when Robin owns one) or free words ("a thumb
 * drive in the glovebox", "Nina's phone"). Returns { item, where, holder }.
 */
export function deviceOf(s, ref, fallbackHolder = null) {
    const t = String(ref ?? '').trim();
    if (!t) fail('Say where it is (a device or a place)');
    let item = null;
    try { item = lookup(s.items ?? {}, t); } catch { item = null; }
    if (item) return { item, where: s.items[item].name, holder: s.items[item].owner ?? null };
    const m = t.match(/^(.+?)['’]s?\s+(.+)$/);
    if (m) {
        const who = party(s, m[1]);
        const word = m[2].toLowerCase();
        const kind = DEVICE_WORDS.find(([w]) => w.test(word));
        if (who && s.characters?.[who] && kind) {
            const own = storageItems(s).filter(i => i.owner === who && kind[1].test(`${i.name} ${i.gear?.profile ?? ''}`.toLowerCase()));
            if (own.length === 1) return { item: own[0].id, where: own[0].name, holder: who };
        }
        return { item: null, where: `${nameOf(s, who) ?? m[1]}'s ${m[2]}`.slice(0, 80), holder: who };
    }
    return { item: null, where: t.slice(0, 80), holder: fallbackHolder };
}

/** "Robin's laptop"; an item already named for its owner ("Robin's phone") keeps its name. */
export function itemLabel(s, it) {
    if (!it.owner) return `${it.name} (shared)`;
    const f = first(s, it.owner);
    return new RegExp(`^${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['’]s\\b`, 'i').test(it.name) ? it.name : `${f}'s ${it.name.toLowerCase()}`;
}

/** "Robin's smartphone", "External disk (shared)", "Jordan Vale's phone", "Starlight (online)". */
export function copyLabel(s, c) {
    if (c.online) return `${c.where} (online)`;
    if (c.item && s.items?.[c.item]) {
        return itemLabel(s, s.items[c.item]);
    }
    return c.where;
}

export function mediaOf(s, ref) {
    const id = lookup(s.media ?? {}, ref);
    if (!id) fail(`Unknown photo or video "${ref}"`);
    return s.media[id];
}

const list = (s, v) => [].concat(v ?? []).flatMap(x => String(x).split(/\s*(?:,|&|\band\b)\s*/)).map(x => party(s, x)).filter(Boolean);

function log(m, at, text) {
    (m.log ??= []).push({ at, text: text.slice(0, 200) });
    if (m.log.length > 40) m.log.splice(0, m.log.length - 40);
}

function addCopy(s, m, d, extra = {}) {
    if (m.copies.some(c => (d.item ? c.item === d.item : !c.item && c.where.toLowerCase() === d.where.toLowerCase()) && !!c.online === !!extra.online))
        fail(`There is already a copy on ${d.where}`);
    const c = { id: newId(Object.fromEntries(m.copies.map(x => [x.id, 1])), 'copy'), item: d.item ?? null, where: d.where, holder: d.holder ?? null, at: s.clock.now, ...extra };
    m.copies.push(c);
    return c;
}

/**
 * Record a new photo, video or audio clip. Used by media.add and by the cameras (a still photo, a
 * take that ends). Validates everything before it changes anything.
 */
export function addMedia(s, op) {
    const kind = op.kind ?? 'photo';
    if (!MEDIA_KINDS.includes(kind)) fail(`kind must be one of: ${MEDIA_KINDS.join(', ')}`);
    const title = String(op.title ?? '').trim().slice(0, 120);
    if (!title) fail('Say what it is (title)');
    const project = op.project ? (lookup(s.projects ?? {}, op.project) ?? fail(`Unknown project "${op.project}"`)) : null;
    const p = project && s.projects[project];
    // For the channel the default is everyone in it ("both"), unless the story says who.
    let by = list(s, op.by);
    if (!by.length && p) by = [...p.participants];
    const purpose = op.purpose ?? (p ? 'channel' : 'private');
    if (!PURPOSES.includes(purpose)) fail(`purpose must be one of: ${PURPOSES.join(', ')}`);
    const holder = op.holder ? party(s, op.holder) : null;
    if (!by.length) by = [holder ?? playerId(s)].filter(Boolean);
    const d = op.on ? deviceOf(s, op.on, op.unheld ? null : holder ?? by[0] ?? null) : by[0] ? deviceOf(s, `${nameOf(s, by[0])}'s phone`, by[0]) : fail('Say which device it is on');
    if (holder) d.holder = holder;
    if (Object.values(s.media ?? {}).some(x => x.title.toLowerCase() === title.toLowerCase() && x.kind === kind && x.at === s.clock.now)) fail('That is already recorded');
    const id = newId(s.media ??= {}, title.slice(0, 40));
    const m = s.media[id] = {
        id, kind, title, at: s.clock.now, by, shows: list(s, op.shows), purpose, project,
        minutes: op.minutes != null ? Math.max(0, Math.round(Number(op.minutes) || 0)) : null,
        detail: String(op.detail ?? '').slice(0, 300), copies: [], log: [],
    };
    addCopy(s, m, d, { via: 'recorded' });
    log(m, s.clock.now, `${kind === 'photo' ? 'Taken' : 'Recorded'} on ${copyLabel(s, m.copies[0])}`);
    return id;
}

export const GALLERY_OPS = {
    /** { kind, title, by?, shows?, purpose?, project?, on?, holder?, minutes?, detail? } a photo, video or clip is taken. */
    'media.add'(s, op) { return addMedia(s, op); },
    /** { media, title?, purpose?, by?, shows?, detail? } */
    'media.set'(s, op) {
        const m = mediaOf(s, op.media);
        if (op.purpose !== undefined && !PURPOSES.includes(op.purpose)) fail(`purpose must be one of: ${PURPOSES.join(', ')}`);
        if (op.title !== undefined) { const t = String(op.title).trim().slice(0, 120); if (!t) fail('Title cannot be empty'); m.title = t; }
        if (op.purpose !== undefined) m.purpose = op.purpose;
        if (op.by !== undefined) m.by = list(s, op.by);
        if (op.shows !== undefined) m.shows = list(s, op.shows);
        if (op.detail !== undefined) m.detail = String(op.detail).slice(0, 300);
    },
    /** { media, to, holder?, from?, move? } copied (or moved) to another device or place. */
    'media.copy'(s, op) {
        const m = mediaOf(s, op.media);
        if (!m.copies.length) fail(`"${m.title}" has no copy left to copy from`);
        const d = deviceOf(s, op.to, op.holder ? party(s, op.holder) : null);
        if (op.holder) d.holder = party(s, op.holder);
        let from = null;
        if (op.from) {
            const f = deviceOf(s, op.from);
            from = m.copies.find(c => (f.item ? c.item === f.item : c.where.toLowerCase() === f.where.toLowerCase())) ?? fail(`No copy of "${m.title}" on ${f.where}`);
        } else if (op.move) fail('Say where it moves from');
        const c = addCopy(s, m, d, { via: op.move ? 'moved' : 'copied' });
        if (op.move) m.copies.splice(m.copies.indexOf(from), 1);
        log(m, s.clock.now, `${op.move ? 'Moved' : 'Copied'}${from ? ` from ${copyLabel(s, from)}` : ''} to ${copyLabel(s, c)}`);
    },
    /** { media, from?, to, via?, caption? } sent to someone; by text it also shows in their texts. */
    'media.send'(s, op, ctx, { OPS }) {
        const m = mediaOf(s, op.media);
        const to = party(s, op.to) ?? fail('Say who it is sent to');
        const via = op.via ?? 'text';
        if (!VIA.includes(via)) fail(`via must be one of: ${VIA.join(', ')}`);
        const from = op.from ? party(s, op.from) : (m.copies.find(c => c.holder && s.characters?.[c.holder])?.holder ?? null);
        if (!from) fail('Say who sends it');
        if (from === to) fail('Nobody sends a copy to themselves');
        // v0.98.4: a copy nobody holds ("the camera it was shot on") can be sent by anyone in the story.
        if (!m.copies.some(c => c.holder === from || (!c.holder && (!c.item || (s.items?.[c.item] && !s.items[c.item].owner)))))
            fail(`${nameOf(s, from)} has no copy of "${m.title}" to send`);
        const order = fanOrder(s, to, m.kind);
        const d = deviceOf(s, `${nameOf(s, to)}'s phone`, to);
        d.holder = to;
        if (via === 'email') { d.where = `${nameOf(s, to)}'s email`; d.item = null; }
        const caption = String(op.caption ?? '').trim().slice(0, 300);
        const label = `[${m.kind === 'photo' ? 'Photo' : m.kind === 'video' ? 'Video' : 'Audio'}: ${m.title}]${caption ? ` ${caption}` : ''}`;
        // A text with the same words would be refused as a repeat: check before changing anything.
        if (via === 'text' && (s.texts ?? []).some(x => x.from === from && x.to === to && x.text === label)) fail('That was already sent');
        const already = m.copies.find(c => c.holder === to && (d.item ? c.item === d.item : c.where === d.where));
        if (!already) addCopy(s, m, d, { via, from });
        log(m, s.clock.now, `Sent by ${first(s, from)} to ${first(s, to)} (${via})${already ? '; they already had it' : ''}`);
        if (via === 'text') OPS['text.add'](s, { from, to, text: label }, ctx);
        // v0.98.4: sent to the fan who ordered it, it is their custom delivered: they pay.
        if (order) OPS['request.deliver'](s, { request: order.id, ...(m.project ? { project: m.project } : {}) }, ctx);
    },
    /** { media, to, public? } uploaded to a site, a cloud folder or a server. Posting for sale is project.release. */
    'media.upload'(s, op) {
        const m = mediaOf(s, op.media);
        const where = String(op.to ?? '').trim().slice(0, 80) || fail('Say where it is uploaded');
        if (!m.copies.length) fail(`"${m.title}" has no copy left to upload`);
        const c = addCopy(s, m, { item: null, where, holder: null }, { online: true, public: !!op.public, via: 'uploaded' });
        log(m, s.clock.now, `Uploaded to ${copyLabel(s, c)}${op.public ? ', public' : ''}`);
    },
    /** { media, from?, all? } a copy deleted (or every copy). */
    'media.delete'(s, op) {
        const m = mediaOf(s, op.media);
        if (op.all) {
            if (!m.copies.length) fail('No copies left');
            m.copies = [];
            log(m, s.clock.now, 'Every copy deleted');
            return;
        }
        const f = deviceOf(s, op.from);
        const i = m.copies.findIndex(c => (f.item ? c.item === f.item : c.where.toLowerCase() === f.where.toLowerCase()));
        if (i < 0) fail(`No copy of "${m.title}" on ${f.where}`);
        const [c] = m.copies.splice(i, 1);
        log(m, s.clock.now, `Deleted from ${copyLabel(s, c)}`);
    },
};
export const GALLERY_MODEL_OPS = ['media.add', 'media.set', 'media.copy', 'media.send', 'media.upload', 'media.delete'];

/** Everyone who has a copy (a shared device: everyone who shares it, shown as "shared"). */
export function holders(s, m) {
    return [...new Set(m.copies.map(c => c.online ? null : c.holder).filter(Boolean))];
}

/** One line per photo or video, newest first, for the story's prompt. */
export function galleryLines(s, max = 8) {
    const all = Object.values(s.media ?? {}).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    if (!all.length) return [];
    const names = l => l.map(x => first(s, x)).join(' and ');
    const lines = all.slice(0, max).map(m => {
        const when = String(m.at).slice(0, 10) === String(s.clock.now).slice(0, 10) ? formatClock(m.at) : formatLong(m.at);
        const kind = m.kind === 'photo' ? 'Photo' : m.kind === 'video' ? 'Video' : 'Audio';
        const what = [
            `${kind} "${m.title}" (${when}${m.minutes ? `, ${m.minutes} min` : ''}`,
            m.by.length ? `; taken by ${names(m.by)}` : '',
            m.shows.length ? `; shows ${names(m.shows)}` : '',
            m.purpose === 'channel' ? '; for the channel' : m.purpose === 'private' ? '; private' : '',
            m.project && s.projects?.[m.project]?.release ? `; posted on ${s.outlets?.[s.projects[m.project].release.outlet]?.name ?? 'the channel'}` : m.project ? '; not posted' : '',
            ')',
        ].join('');
        // v0.99.15: what the video shows, from its shoot's plan, so who did what to whom stays
        // straight (a reply swapped who tied whom up in a filmed scene).
        const plan = m.kind === 'video' && m.project ? Object.values(s.shoots ?? {}).find(x => x.project === m.project && x.idea)?.idea : null;
        const player = Object.values(s.characters ?? {}).find(c => c.player);
        const voice = plan && player && /\b(I|me|my|I'm)\b/.test(plan) ? `, in ${first(s, player.id)}'s words` : '';
        const shows = plan ? ` What happens in it (the plan${voice}): "${plan}"` : '';
        const copies = m.copies.length ? `copies: ${m.copies.map(c => `${copyLabel(s, c)}${c.holder && !c.online && !(c.item && s.items?.[c.item]?.owner === c.holder) ? ` (${first(s, c.holder)}${holderKind(s, c.holder) === 'outside' ? ', outside this story' : ''})` : ''}`).join(', ')}` : 'no copies left (deleted)';
        return `- ${what}: ${copies}.${shows}`;
    });
    if (all.length > max) lines.push(`- (${all.length - max} older)`);
    lines.unshift('Only the copies listed exist. A copy goes somewhere only when someone copies, sends, uploads or deletes it; whoever has no copy cannot watch or show it.');
    return lines;
}
