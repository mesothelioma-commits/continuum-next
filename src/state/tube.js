// Browsing a free tube site (v0.76): a catalogue of other people's videos, built from the
// platform's own word lists (its `tube.catalog`), the same for everyone on the same story day,
// so a video stays the same each time it comes up. People browse, search and watch; the story
// is told what is on screen and must not invent other videos.

import { addMinutes, diffMinutes, formatLong } from '../clock.js';
import { hash } from './hash.js';
import { charId, fail, lookup, playerId } from './model.js';

const POOL = 240;           // videos on the site on one story day
const PAGE = 8;             // shown per page
const BROWSE_MIN = 45;      // a search stays on screen this long
const rnd = k => parseInt(hash(String(k)), 36) / 2 ** 53;
const pick = (list, k) => (list?.length ? list[Math.floor(rnd(k) * list.length) % list.length] : '');
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
const dayOf = at => String(at).slice(0, 10);
const words = t => String(t ?? '').toLowerCase().split(/[^a-z0-9']+/).filter(w => w.length > 1);

/** Fill a template's {slots} from the catalogue's word lists (and {tag}). */
function fill(tpl, cat, k, tags) {
    return String(tpl).replace(/\{(\w+)\}/g, (_, w) => (w === 'tag' ? tags[0] : pick(cat.words?.[w], `${k}:${w}`)) || '').replace(/\s+/g, ' ').trim();
}

/** One video on the site: the same for the same id, every time. */
export function tubeVideo(o, id) {
    const cat = o.tube?.catalog;
    if (!cat) return null;
    const m = /^(\d{4}-\d{2}-\d{2}):(\d+)$/.exec(String(id));
    if (!m) return null;
    const k = `${o.id}:${id}`;
    const tags = [...new Set([0, 1, 2, 3].slice(0, 2 + Math.floor(rnd(`${k}:n`) * 3)).map(i => pick(cat.tags, `${k}:t${i}`)).filter(Boolean))];
    const lo = cat.minMinutes ?? 5, hi = Math.max(lo, cat.maxMinutes ?? 40);
    const ageDays = 1 + Math.floor(rnd(`${k}:age`) ** 2 * 900);
    return {
        id: String(id),
        title: cap(fill(pick(cat.titles, `${k}:title`), cat, k, tags)),
        creator: pick(cat.creators, `${k}:by`),
        minutes: lo + Math.floor(rnd(`${k}:len`) * (hi - lo + 1)),
        views: Math.round(10 ** (2 + 4.6 * rnd(`${k}:views`) ** 1.4)),
        rating: 62 + Math.floor(rnd(`${k}:rate`) * 36),
        ageDays,
        tags,
        shows: cap(fill(pick(cat.describe, `${k}:what`), cat, k, tags)),
    };
}

/** The site's videos for a search on the story day (newest first for no search, best match first for one). */
export function tubeSearch(s, o, query = '', page = 0) {
    const day = dayOf(s.clock.now);
    const want = words(query);
    const pool = Array.from({ length: POOL }, (_, i) => tubeVideo(o, `${day}:${i}`)).filter(Boolean);
    // The chat's own free videos on this site are on it too, with their real numbers.
    const own = Object.values(s.projects ?? {}).filter(p => p.release?.outlet === o.id).map(p => ({
        id: `own:${p.id}`, title: p.release.title ?? p.title, creator: o.handle || 'their channel', minutes: p.minutes ?? null, views: p.views ?? 0,
        rating: null, ageDays: Math.max(0, Math.floor(diffMinutes(p.release.at, s.clock.now) / 1440)), tags: [], shows: '', own: true,
    }));
    const score = v => { const hay = new Set(words(`${v.title} ${v.tags.join(' ')} ${v.creator}`)); return want.filter(w => hay.has(w) || [...hay].some(h => h.startsWith(w))).length; };
    let list = [...own, ...pool];
    if (want.length) list = list.map(v => ({ v, n: score(v) })).filter(x => x.n > 0).sort((a, b) => b.n - a.n || b.v.views - a.v.views).map(x => x.v);
    else list = [...own, ...pool.sort((a, b) => a.ageDays - b.ageDays || b.views - a.views)];
    return { total: list.length, page, videos: list.slice(page * PAGE, page * PAGE + PAGE) };
}

function tubeOf(s, ref) {
    const id = lookup(s.outlets ?? {}, ref) ?? (ref ? null : Object.values(s.outlets ?? {}).find(o => o.kind === 'tube' && o.tube?.catalog)?.id);
    const o = id && s.outlets[id];
    if (!o) fail(`Unknown platform "${ref ?? ''}"`);
    if (o.kind !== 'tube' || !o.tube?.catalog) fail(`${o.name} is not a tube site to browse`);
    return o;
}
const viewers = (s, who) => {
    if (who != null) return [].concat(who).map(w => charId(s, w));
    const me = playerId(s);
    const at = me && s.characters[me]?.location;
    return Object.values(s.characters).filter(c => c.id === me || (at && c.location === at)).map(c => c.id);
};
const findOwn = (s, o, id) => { const p = s.projects?.[String(id).slice(4)]; return p?.release?.outlet === o.id ? { id, title: p.release.title ?? p.title, creator: o.handle || 'their channel', minutes: p.minutes ?? 20, views: p.views ?? 0, tags: [], shows: 'their own video', own: true } : null; };

export const TUBE_OPS = {
    /** Someone opens the site or searches it (the tracker, or by hand). */
    'tube.browse'(s, op) {
        const o = tubeOf(s, op.outlet);
        const q = String(op.search ?? '').trim().slice(0, 80);
        s.browsing = { outlet: o.id, search: q, page: Math.max(0, Math.min(20, Math.round(Number(op.page) || 0))), at: s.clock.now, who: viewers(s, op.who) };
    },
    /** Someone puts a video on: by its id, by its title among what is on screen, or the first match for a search. */
    'tube.watch'(s, op) {
        const o = tubeOf(s, op.outlet);
        let v = null;
        // A video from an earlier day is still on the site; one from a later day is not there yet.
        const okId = id => { const m = /^(\d{4}-\d{2}-\d{2}):(\d+)$/.exec(String(id)); return m && m[1] <= dayOf(s.clock.now) && Number(m[2]) < POOL; };
        if (op.video) v = String(op.video).startsWith('own:') ? findOwn(s, o, op.video) : okId(op.video) ? tubeVideo(o, op.video) : null;
        if (!v && (op.title || op.search)) {
            const shown = s.browsing?.outlet === o.id ? tubeSearch(s, o, s.browsing.search, s.browsing.page).videos : [];
            const t = words(op.title ?? '').join(' ');
            v = (t && shown.find(x => words(x.title).join(' ') === t)) || (t && shown.find(x => words(x.title).join(' ').includes(t)))
                || tubeSearch(s, o, op.search ?? op.title ?? '').videos[0] || null;
        }
        if (!v) fail(op.video ? `No video "${op.video}" on ${o.name} today` : `Nothing on ${o.name} matches that: browse or search first`);
        s.watching = { outlet: o.id, video: v, who: viewers(s, op.who), since: s.clock.now, until: addMinutes(s.clock.now, (v.minutes ?? 20) + 5) };
        s.browsing = null;
    },
    /** They stop watching, or close the site. */
    'tube.stop'(s) {
        s.watching = null;
        s.browsing = null;
    },
};
export const TUBE_MODEL_OPS = ['tube.browse', 'tube.watch', 'tube.stop'];

/** As story time passes: a video ends, a page left open is forgotten. */
export function tubePass(s) {
    if (s.watching && diffMinutes(s.watching.until, s.clock.now) >= 0) s.watching = null;
    if (s.browsing && diffMinutes(s.browsing.at, s.clock.now) > BROWSE_MIN) s.browsing = null;
}

const ago = d => (d === 0 ? 'today' : d < 30 ? `${d} day${d === 1 ? '' : 's'} ago` : d < 365 ? `${Math.round(d / 30)} month${Math.round(d / 30) === 1 ? '' : 's'} ago` : `${Math.round(d / 365)} year${Math.round(d / 365) === 1 ? '' : 's'} ago`);
const shortViews = n => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
/** One line for a video in a list. */
export function videoLine(v) {
    return `"${v.title}" by ${v.creator}${v.minutes ? `, ${v.minutes} min` : ''}, ${shortViews(v.views)} views${v.rating ? `, ${v.rating}% liked` : ''}, ${ago(v.ageDays)}${v.tags.length ? ` [${v.tags.join(', ')}]` : ''}${v.own ? ' (their own video)' : ''}`;
}

/** Prompt lines: what is on screen right now (a video playing, or a page of results). */
export function tubeLines(s) {
    const nm = ids => ids.map(id => s.characters[id]?.name.split(' ')[0]).filter(Boolean).join(' and ');
    const out = [];
    const w = s.watching;
    if (w && s.outlets?.[w.outlet]) {
        const o = s.outlets[w.outlet];
        const mins = Math.max(0, Math.round(diffMinutes(w.since, s.clock.now)));
        out.push(`- ${nm(w.who) || 'They'} ${w.who.length > 1 ? 'are' : 'is'} watching ${videoLine(w.video)} on ${o.name}, ${mins} of ${w.video.minutes ?? '?'} min in. What it shows: ${w.video.shows || 'their own video'}. Describe only what this video shows; it ends on its own.`);
    } else if (s.browsing && s.outlets?.[s.browsing.outlet]) {
        const b = s.browsing, o = s.outlets[b.outlet];
        const r = tubeSearch(s, o, b.search, b.page);
        out.push(`- ${nm(b.who) || 'They'} ${b.who.length > 1 ? 'are' : 'is'} on ${o.name}${b.search ? `, searching "${b.search}"` : ', front page'} (${r.total.toLocaleString('en-US')} videos${r.total > PAGE ? `, page ${b.page + 1}` : ''}). On screen:`);
        for (const v of r.videos) out.push(`  - ${videoLine(v)}`);
        if (!r.videos.length) out.push('  - nothing matches');
        out.push('  These are the only videos on screen; anyone browsing picks from them (or searches again). Do not invent other titles.');
    }
    return out;
}

/** The dashboard's view of a tube site: a page of results. */
export function tubeModel(s, outlet, search = '', page = 0) {
    const o = Object.values(s.outlets ?? {}).find(x => x.kind === 'tube' && x.tube?.catalog && (!outlet || x.id === outlet));
    if (!o) return null;
    const r = tubeSearch(s, o, search, page);
    return { outlet: o.id, name: o.name, search, page, total: r.total, pages: Math.ceil(r.total / PAGE), videos: r.videos.map(v => ({ ...v, line: videoLine(v) })),
        watching: s.watching?.outlet === o.id ? { ...s.watching.video, since: formatLong(s.watching.since) } : null,
        sites: Object.values(s.outlets ?? {}).filter(x => x.kind === 'tube' && x.tube?.catalog).map(x => ({ id: x.id, name: x.name })) };
}
