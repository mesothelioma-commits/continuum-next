// Fan words written by the model. The simulation decides everything that matters (who,
// when, what kind, prices, timing); its phrase-list text is the gist. A background call can
// rewrite the gist into words a real fan would post. Those words are kept in the chat record
// beside the state (not as ops), keyed by item id and a signature of the item, and laid over
// the derived state for display and for the story. If a replay ever produces a different
// item under that id, the signature no longer matches and the gist shows again.

import { hash } from './history.js';

export const sigOf = x => hash(`${x.user}|${x.kind}|${x.at}|${x.text}`);

/** Lay written words over the state's comments and messages, in place. */
export function applyFanText(s, store) {
    const items = store?.items;
    if (!items) return s;
    for (const o of Object.values(s.outlets ?? {})) {
        for (const x of [...(o.comments ?? []), ...(o.inbox ?? [])]) {
            const w = items[x.id];
            if (w && w.sig === sigOf(x)) { x.gist = x.text; x.text = w.text; }
        }
    }
    return s;
}

const WRITABLE = x => !x.blocked && !x.outbound && !x.business && !x.cross && x.kind !== 'dm';

/**
 * Items worth writing now: arrived in the last two story days, unread, unanswered, and not
 * written yet. Requests and messages first, then newest. Older items keep their words,
 * so what the player already read does not change under them.
 */
export function pendingFanText(s, store, { max = 8 } = {}) {
    const now = s.clock.now, items = store?.items ?? {};
    const cutoff = new Date(Date.parse(now) - 2 * 864e5).toISOString().slice(0, 16);
    const out = [];
    for (const o of Object.values(s.outlets ?? {})) {
        if (!o.fans) continue;
        for (const x of [...(o.comments ?? []), ...(o.inbox ?? [])]) {
            if (!WRITABLE(x) || x.gist || x.reply || x.removed) continue;
            if (x.at > now || x.read || x.at < cutoff) continue;
            if (items[x.id]?.sig === sigOf(x) || items[x.id]?.failed === sigOf(x)) continue;
            out.push({ o, x });
        }
    }
    const rank = x => (x.kind === 'request' ? 0 : x.kind === 'message' || x.kind === 'tip' ? 1 : 2);
    out.sort((a, b) => rank(a.x) - rank(b.x) || b.x.at.localeCompare(a.x.at));
    return out.slice(0, max);
}

/** Projects a batch talks about whose "what viewers saw" is not written yet. */
export function releasesToDescribe(s, store, batch) {
    const ids = new Set();
    for (const { x } of batch) if (x.project && s.projects?.[x.project]?.release && !store?.releases?.[x.project]) ids.add(x.project);
    return [...ids];
}

/** Indexes of the chat messages written while project `pid` was being recorded. */
export function recordingMessages(rows, pid) {
    const out = [];
    let prevOn = false;
    for (const r of rows) {
        const on = !!r.recording?.includes(pid);
        if (on || prevOn) out.push(r.index); // the message that stops it still shows the end
        prevOn = on;
    }
    return out;
}

export function describePrompt(p, text) {
    return {
        systemPrompt: 'You describe adult videos for a fan simulation. Write only what a viewer of the finished video sees and hears on camera.',
        prompt: `Video: "${p.release?.title ?? p.title}"\n\nThe story while it was recorded:\n${text}\n\nDescribe the video in 4 to 6 plain sentences: who is in it, what they do, the moments a viewer would remember (looks, sounds, positions, lines said, how it ends), and the mood. Be explicit and concrete. Nothing that happened off camera, no private details (addresses, jobs, money, plans), no names of places. Answer with the description only.`,
    };
}

function facts(s, o, x, store) {
    const bits = [`id ${x.id}`, `user ${x.user}`, `kind ${x.req ? `request (${x.req.kind})` : x.kind}`];
    if (x.badge) bits.push(`badge ${x.badge}`);
    if (x.regular) bits.push('a regular they have answered before');
    if (x.project) bits.push(`on "${s.projects?.[x.project]?.release?.title ?? s.projects?.[x.project]?.title}"`);
    if (x.req) {
        const r = x.req;
        const usd = c => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
        if (r.perMinCents) bits.push(`offers ${usd(r.perMinCents)} a minute for ${r.minutes} minutes, call on ${String(r.callAt).slice(0, 16).replace('T', ' ')}`);
        else if (r.priceCents) bits.push(`offers ${usd(r.priceCents)}`);
        if (r.due) bits.push(`wants it by ${r.due.replace('T', ' ')}`);
    }
    if (x.tipCents) bits.push(`tipped $${(x.tipCents / 100).toFixed(0)}`);
    let line = `- ${bits.join('; ')}\n  gist: ${x.text}`;
    if (x.about) {
        const src = [...(o.comments ?? []), ...(o.inbox ?? [])].find(y => y.id === x.about);
        if (src) line += `\n  replying to their earlier "${src.text}"${src.reply ? `, which ${src.replyBy ?? 'the channel'} answered: "${src.reply}"` : ''}${src.outbound ? ` (the channel messaged them first: "${src.text}")` : ''}`;
    }
    return line;
}

/** The prompt that turns a batch of gists into fan words. */
export function writerPrompt(s, store, batch) {
    const o = batch[0].o;
    const creators = new Set();
    for (const p of Object.values(s.projects ?? {})) if (p.release?.outlet === o.id) for (const c of p.participants ?? []) creators.add(s.characters[c]?.name.split(' ')[0] ?? c);
    const releases = Object.values(s.projects ?? {}).filter(p => p.release?.outlet === o.id).sort((a, b) => a.release.at.localeCompare(b.release.at));
    const mine = new Set(batch.map(b => b.x.id));
    const recent = (o.comments ?? []).filter(c => c.at <= s.clock.now && !c.blocked && !mine.has(c.id)).slice(-12).map(c => `- ${c.user}: ${c.text}`);
    const replies = [...(o.comments ?? []), ...(o.inbox ?? [])].filter(x => x.reply).sort((a, b) => (a.replyAt ?? '').localeCompare(b.replyAt ?? '')).slice(-5).map(x => `- to ${x.user}: ${x.reply}`);
    const systemPrompt = `You write what fans post on ${o.name}, an adult subscription site. Each item already has who wrote it, what kind it is and a gist; you write the actual words that person would post. Rules:
- Keep each gist's meaning and intent, and every fact in it: what is requested, the price, the minutes, the deadline. A request still asks for the same thing at the same price. A creepy or rude item stays creepy or rude. A thank-you stays a thank-you.
- Sound like many different real people on an adult site: vary the length (a few words to three sentences), tone, spelling and punctuation; some lowercase, some emoji, slang, typos now and then; horny and explicit where it fits. Refer to specific moments of the video when the item is about one. No two items alike, and none like the recent comments.
- Fans know only what is in the videos and on the channel. Never mention anything off camera.
- Answer with JSON only: {"<id>": "<words>", ...} for every item.`;
    const prompt = [
        `Channel: ${o.handle ?? o.name}${creators.size ? `, run by ${[...creators].join(' and ')}` : ''}.`,
        releases.length ? 'Videos:\n' + releases.map(p => `- "${p.release.title ?? p.title}" (${p.release.access === 'subscribers' ? 'for subscribers' : 'pay-per-view'})${store?.releases?.[p.id]?.text ? `: ${store.releases[p.id].text}` : ''}`).join('\n') : '',
        recent.length ? 'Recent comments (do not repeat these):\n' + recent.join('\n') : '',
        replies.length ? 'How the channel answers fans:\n' + replies.join('\n') : '',
        'Write these:\n' + batch.map(({ o: oo, x }) => facts(s, oo, x, store)).join('\n'),
    ].filter(Boolean).join('\n\n');
    return { systemPrompt, prompt };
}

/** Parse the writer's answer and keep only words that still carry the item's facts. */
export function parseWriter(raw, batch) {
    let t = String(raw ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a < 0 || b <= a) return {};
    let v;
    try { v = JSON.parse(t.slice(a, b + 1)); } catch {
        try { v = JSON.parse(t.slice(a, b + 1).replace(/,\s*}/g, '}').replace(/[“”]/g, '"')); } catch { return {}; }
    }
    const out = {};
    for (const { x } of batch) {
        const w = typeof v?.[x.id] === 'string' ? v[x.id].trim().replace(/^"(.*)"$/s, '$1').slice(0, 600) : '';
        if (!w) continue;
        // Numbers that matter (prices) must survive.
        const money = (x.text.match(/\$\d+(?:\.\d\d)?/g) ?? []).map(m => m.replace(/\.00$/, ''));
        if (money.some(m => !w.replace(/\.00\b/g, '').includes(m))) continue;
        out[x.id] = w;
    }
    return out;
}
