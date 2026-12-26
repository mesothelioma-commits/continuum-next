// Fan words written by the model. The simulation decides everything that matters (who,
// when, what kind, prices, timing); its phrase-list text is the gist. A background call can
// rewrite the gist into words a real fan would post. Those words are kept in the chat record
// beside the state (not as ops), keyed by item id and a signature of the item, and laid over
// the derived state for display and for the story. If a replay ever produces a different
// item under that id, the signature no longer matches and the gist shows again.

import { addMinutes } from '../clock.js';
import { hash } from './hash.js';

// v0.98.7: a renamed fan's items keep the handle they were written under (was), so their words stay.
export const sigOf = x => hash(`${x.was ?? x.user}|${x.kind}|${x.at}|${x.text}`);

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
    // v0.99.92 (audit TIME-005): two story days back, by the story clock. Date.parse read the time in the host's
    // time zone, so which fans got words depended on where the server runs.
    const cutoff = addMinutes(now, -2 * 1440);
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

// v0.98.5: an answer to the channel takes its mood from the gist, never a price: "what do I get for
// $50?" became "$50 works for me" in reply to a $350 custom.
const OFFER_ANSWERS = ['offerYes', 'offerHaggle', 'offerNo'];
const moodOnly = x => !!x.about && !OFFER_ANSWERS.includes(x.followUp);
const MONEY = /\$\d[\d,]*(?:\.\d\d)?/g;
const noMoney = t => String(t).replace(/\s*(?:for |of )?\$\d[\d,]*(?:\.\d\d)?/g, '').replace(/\s+([?!.,])/g, '$1');
const usdOf = c => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
/** The fan's own custom with the channel, newest first: what it is, the price, where it stands. */
function customOf(o, user) {
    const r = (o.inbox ?? []).filter(y => y.user === user && y.req && !y.outbound).at(-1);
    return r ? { text: r.text, price: usdOf(r.req.priceCents), status: r.req.status } : null;
}

function facts(s, o, x, store) {
    const bits = [`id ${x.id}`, `user ${x.user}`, `kind ${x.req ? `request (${x.req.kind})` : x.kind}`];
    if (x.badge) bits.push(`badge ${x.badge}`);
    if (x.regular) bits.push('a regular they have answered before');
    if (x.project) bits.push(`on "${s.projects?.[x.project]?.release?.title ?? s.projects?.[x.project]?.title}"`);
    if (x.req) {
        const r = x.req;
        const usd = c => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
        if (r.kind === 'meet') bits.push(`offers ${r.overnight ? `${usd(r.priceCents)} for a whole night` : `${usd(Math.round(r.perMinCents * 60))} an hour for ${r.minutes / 60} hours (${usd(r.priceCents)})`} to meet in person, on ${String(r.callAt).slice(0, 16).replace('T', ' ')}`);
        else if (r.perMinCents) bits.push(`offers ${usd(r.perMinCents)} a minute for ${r.minutes} minutes, call on ${String(r.callAt).slice(0, 16).replace('T', ' ')}`);
        else if (r.priceCents) bits.push(`offers ${usd(r.priceCents)}`);
        if (r.due) bits.push(`wants it by ${r.due.replace('T', ' ')}`);
    }
    if (x.req?.rich) bits.push('a wealthy fan: money is no object to them, and it shows in how they write');
    if (x.tipCents) bits.push(`tipped $${(x.tipCents / 100).toFixed(0)}`);
    // v0.89: a fan drafted as a person ("Meet this fan") writes in that person's voice.
    const pid = o.fans?.people?.[String(x.user ?? '').toLowerCase()];
    const pv = pid ? s.voices?.[pid] : null;
    if (pv?.manner) bits.push(`writes like this person: ${String(pv.manner).slice(0, 300)}`);
    let line = `- ${bits.join('; ')}\n  gist${x.about ? ' (their mood only)' : ''}: ${moodOnly(x) ? noMoney(x.text) : x.text}`;
    if (x.about) {
        const all = [...(o.comments ?? []), ...(o.inbox ?? [])];
        const src = all.find(y => y.id === x.about);
        // v0.88.1: what the channel said to them, which this message answers.
        // v0.91: their answer to a price the channel offered.
        if (src?.req?.offered) {
            const usd = c => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
            const by = String(src.replyBy ?? 'the channel').split(' ')[0];
            const earlier = all.filter(y => y.user === x.user && !y.outbound && !y.req && y.at < src.at).at(-1);
            if (earlier) line += `\n  what they had asked for: "${earlier.text}"`;
            line += `\n  ${by} offered them: "${src.text}" for ${usd(src.req.askedCents ?? src.req.priceCents)}\n  this item is their answer to that offer (${x.followUp === 'offerYes' ? 'yes' : x.followUp === 'offerHaggle' ? `a haggle: they offer ${usd(src.req.priceCents)} instead` : 'no, too much for them'}), in their own words; keep every amount exactly as in the gist`;
            return line;
        }
        const said = src?.outbound ? src.text : src?.reply;
        const by = String((src?.outbound ? src.by : src?.replyBy) ?? 'the channel').split(' ')[0];
        const before = src?.outbound ? all.find(y => y.id === src.about) : src;
        if (before && !before.outbound) line += `\n  their earlier ${before.kind === 'message' ? 'message' : 'comment'}: "${before.text}"`;
        const own = customOf(o, x.user);
        if (own) line += `\n  their custom with the channel: "${own.text}", ${own.price}, ${own.status}; any amount they mention is this one`;
        if (said) line += `\n  ${by} wrote to them${src?.outbound ? ' privately' : ''}: "${said}"\n  this item is their answer to that: reply to what ${by} said, first and directly${/\?/.test(said) ? `, and answer ${by}'s question with concrete details in the fan's own words, consistent with their earlier words` : ''}`;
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
    // v0.98.6: more of what fans already wrote, comments and messages, so new words do not echo it.
    const recent = (o.comments ?? []).filter(c => c.at <= s.clock.now && !c.blocked && !mine.has(c.id)).slice(-25).map(c => `- ${c.user}: ${c.text}`);
    const recentDms = (o.inbox ?? []).filter(m => m.at <= s.clock.now && !m.blocked && !m.outbound && !m.req && !mine.has(m.id)).slice(-15).map(m => `- ${m.user}: ${m.text}`);
    const replies = [...(o.comments ?? []), ...(o.inbox ?? [])].filter(x => x.reply).sort((a, b) => (a.replyAt ?? '').localeCompare(b.replyAt ?? '')).slice(-5).map(x => `- to ${x.user}: ${x.reply}`);
    const systemPrompt = `You write what fans post on ${o.name}, an adult subscription site. Each item already has who wrote it, what kind it is and a gist; you write the actual words that person would post. Rules:
- Keep each gist's meaning and intent, and every fact in it: what is requested, the price, the minutes, the deadline. A request still asks for the same thing at the same price. A creepy or rude item stays creepy or rude. A thank-you stays a thank-you.
- Sound like many different real people on an adult site: vary the length (a few words to three sentences), tone, spelling and punctuation; some lowercase, some emoji, slang, typos now and then; horny and explicit where it fits. Refer to specific moments of the video when the item is about one. No two items alike, and none like the recent comments or messages.
- A gist is only a topic, and several fans can share one: give each its own angle, details and wording. Never open two items the same way, and never reuse an opening from the recent ones (stock openers such as "omg you actually replied", "that's so kind", "can't wait for the next one", "no regrets" once used are spent).
- An item that answers the channel replies to what the channel actually said to them. When the channel asked something (what they had in mind, how long, what they want), the fan answers it concretely, building on their earlier comment; they never ignore the question or just say thanks. Its gist only sets their mood: a creepy fan stays creepy (pushy, wants more) while still answering.
- Money: only the amounts in an item's facts or gist. Never add a price, an offer or a dollar figure to an item that has none (a comment suggesting a video idea names no price).
- Fans know only what is in the videos and on the channel. Never mention anything off camera.
- Answer with JSON only: {"<id>": "<words>", ...} for every item.`;
    const prompt = [
        `Channel: ${o.handle ?? o.name}${creators.size ? `, run by ${[...creators].join(' and ')}` : ''}.`,
        releases.length ? 'Videos:\n' + releases.map(p => `- "${p.release.title ?? p.title}" (${p.release.access === 'subscribers' ? 'for subscribers' : 'pay-per-view'})${store?.releases?.[p.id]?.text ? `: ${store.releases[p.id].text}` : ''}`).join('\n') : '',
        recent.length ? 'Recent comments (do not repeat these):\n' + recent.join('\n') : '',
        recentDms.length ? 'Recent messages from fans (do not repeat these either):\n' + recentDms.join('\n') : '',
        replies.length ? 'How the channel answers fans:\n' + replies.join('\n') : '',
        'Write these:\n' + batch.map(({ o: oo, x }) => facts(s, oo, x, store)).join('\n'),
    ].filter(Boolean).join('\n\n');
    return { systemPrompt, prompt };
}

// Dollar amounts as whole numbers of cents ("$20", "$ 20.00", "$1,200" → "2000", "2000", "120000").
const amounts = t => (String(t ?? '').match(/\$\s?\d[\d,]*(?:\.\d+)?/g) ?? []).map(m => String(Math.round(Number(m.replace(/[$\s,]/g, '')) * 100)));
const cents = c => String(Math.round(c));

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
    for (const { o, x } of batch) {
        const w = typeof v?.[x.id] === 'string' ? v[x.id].trim().replace(/^"(.*)"$/s, '$1').slice(0, 600) : '';
        if (!w) continue;
        // Numbers that matter (prices) must survive; an answer's gist is mood only (v0.98.5).
        // v0.99.92 (audit LLM-005): compared as whole amounts. "Contains" let "$200" pass for "$20".
        const money = moodOnly(x) ? [] : amounts(x.text);
        const said = amounts(w);
        if (money.some(m => !said.includes(m))) continue;
        const allowed = new Set([...money, ...[x.tipCents, x.req?.priceCents, x.req?.perMinCents].filter(c => c > 0).map(c => cents(c))]);
        if (!moodOnly(x) && allowed.size && said.some(m => !allowed.has(m))) continue;
        if (moodOnly(x)) {
            // Only amounts already in the conversation: what the channel wrote, or their own custom.
            const all = [...(o?.comments ?? []), ...(o?.inbox ?? [])];
            const src = all.find(y => y.id === x.about);
            const own = o ? customOf(o, x.user) : null;
            const known = new Set([src?.text, src?.reply, own?.price].join(' ').match(MONEY) ?? []);
            if ((w.match(MONEY) ?? []).some(m => !known.has(m) && !known.has(m.replace(/\.00$/, '')))) continue;
            out[x.id] = w;
            continue;
        }
        // v0.90: and no amount the item does not have (a "$15" in a comment became a price the story used).
        if (!money.length && !x.tipCents && !x.req && /\$\s?\d|\b\d+\s*(?:bucks|dollars|usd)\b/i.test(w)) continue;
        out[x.id] = w;
    }
    return out;
}

// v0.88: auto-reply. The creators answer a few fans' comments in their own voices, written by
// the model; the replies are recorded as if typed on the fan desk.

/** The channel's creators: everyone in a video released there (character ids). */
export function channelCreators(s, o) {
    const ids = new Set();
    for (const p of Object.values(s.projects ?? {})) if (p.release?.outlet === o.id) for (const c of p.participants ?? []) if (s.characters?.[c]) ids.add(c);
    return [...ids];
}

/**
 * Up to n unanswered comments, picked at random from the 40 newest. Never a creepy one, or one
 * by someone who wrote a creepy one: those stay for the player.
 */
export function replyPicks(s, { n = 5, outlet = null, rand, what = 'comments' } = {}) {
    // The caller brings the randomness (a button press): state modules never roll their own.
    if (typeof rand !== 'function') throw new Error('replyPicks needs rand');
    const pool = [];
    for (const o of Object.values(s.outlets ?? {})) {
        if (!o.fans || (outlet && o.id !== outlet) || !channelCreators(s, o).length) continue;
        const creeps = new Set((o.comments ?? []).filter(c => c.kind === 'creepy').map(c => c.user));
        // v0.99.57: private messages too (not requests, which have their own answers, nor what the channel sent).
        const items = what === 'messages' ? (o.inbox ?? []).filter(x => !x.outbound && !x.req && x.kind !== 'creepy' && x.text) : (o.comments ?? []);
        for (const x of items) {
            if (x.reply || x.removed || x.blocked || x.kind === 'creepy' || creeps.has(x.user) || x.at > s.clock.now) continue;
            pool.push({ o, x });
        }
    }
    const recent = pool.sort((a, b) => b.x.at.localeCompare(a.x.at)).slice(0, 40);
    for (let i = recent.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [recent[i], recent[j]] = [recent[j], recent[i]]; }
    // v0.99.88: questions and requests first (a sort that keeps the shuffle within each group).
    const first = x => (['question', 'request'].includes(x.x.kind) ? 0 : 1);
    recent.sort((a, b) => first(a) - first(b));
    // One channel a batch: the voices and videos are that channel's.
    const o0 = recent[0]?.o;
    return recent.filter(r => r.o === o0).slice(0, n);
}

/** v0.99.88: how many comments or fan messages are waiting for an answer (creepy ones left out). */
export function replyBacklog(s, what = 'comments') {
    let n = 0;
    for (const o of Object.values(s.outlets ?? {})) {
        if (!o.fans || !channelCreators(s, o).length) continue;
        const creeps = new Set((o.comments ?? []).filter(c => c.kind === 'creepy').map(c => c.user));
        const items = what === 'messages' ? (o.inbox ?? []).filter(x => !x.outbound && !x.req && x.kind !== 'creepy' && x.text) : (o.comments ?? []);
        for (const x of items) if (!(x.reply || x.removed || x.blocked || x.kind === 'creepy' || creeps.has(x.user) || x.at > s.clock.now)) n++;
    }
    return n;
}
/** How many to answer in one go: 4 normally, up to 12 when a backlog has built up. */
export const replyBatch = backlog => Math.max(4, Math.min(12, Math.ceil(backlog / 6)));

/** Lines the player has said in the story (their voice, for replies written as them). */
export function spokenSamples(messages, { max = 10 } = {}) {
    const out = [];
    for (const t of [...messages].reverse()) {
        for (const m of String(t ?? '').matchAll(/["“]([^"“”]{12,220})["”]/g)) {
            const q = m[1].trim();
            if (!out.includes(q)) out.push(q);
            if (out.length >= max) return out;
        }
    }
    return out;
}

/** The prompt for auto-replies. voices: voice-sheet lines ("- Robin: …"); playerLines: the player's own spoken lines. */
export function replyPrompt(s, o, picks, { store = null, voices = [], playerLines = [], what = 'comments' } = {}) {
    const dm = what === 'messages';
    const creators = channelCreators(s, o).map(id => s.characters[id]);
    const firsts = creators.map(c => c.name.split(' ')[0]);
    const who = firsts.length > 1 ? `${firsts.slice(0, -1).join(', ')} and ${firsts.at(-1)}` : firsts[0];
    const voiceOf = c => {
        const first = c.name.split(' ')[0];
        const sheet = voices.find(v => v.replace(/^- /, '').startsWith(first));
        if (sheet) return sheet.replace(/^- /, '').replace(/ Now that [^:]+ has come up: .*$/, '');
        // Only the personality: a description's later sentences carry jobs and history, which replies must not.
        const word = String(s.traits?.[c.id]?.Personality?.['in a word']?.value ?? String(c.description ?? '').split(/(?<=[.!?])\s/)[0] ?? '').replace(/[.!?]+$/, '');
        const lines = c.player ? playerLines : [];
        return `${first}: ${word ? `${word}. ` : ''}${lines.length ? `Things ${first} has said in private (match how they talk, not what about): ${lines.map(l => `"${l}"`).join(' ')}` : ''}`.trim();
    };
    const releases = Object.values(s.projects ?? {}).filter(p => p.release?.outlet === o.id).sort((a, b) => a.release.at.localeCompare(b.release.at));
    const earlier = [...(o.comments ?? []), ...(o.inbox ?? [])].filter(x => x.reply).sort((a, b) => (a.replyAt ?? '').localeCompare(b.replyAt ?? '')).slice(-6)
        .map(x => `- ${x.replyBy ? x.replyBy.split(' ')[0] : 'The channel'} to ${x.user}: ${x.reply}`);
    const line = ({ x }) => {
        const bits = [`id ${x.id}`, `user ${x.user}`, `kind ${x.kind}`];
        if (x.badge) bits.push(`badge ${x.badge}`);
        if (x.regular) bits.push('a regular they have answered before');
        if (x.project) bits.push(`on "${s.projects?.[x.project]?.release?.title ?? s.projects?.[x.project]?.title}"`);
        return `- ${bits.join('; ')}\n  ${dm ? 'message' : 'comment'}: ${x.text}`;
    };
    const systemPrompt = `You write replies to fans' ${dm ? 'private messages' : 'comments'} on ${o.name}, an adult subscription site. ${who} run the channel ${o.handle ?? ''} together and answer ${dm ? 'their messages' : 'comments'} themselves. Rules:
- Each reply is from one of them, in that person's own voice as described below. Pick whoever fits the comment${firsts.length > 1 ? ', and share the batch between them' : ''}. No signature.
- Answer what that fan actually said: thank them, tease, flirt, joke, answer the question. Explicit talk is fine. One to three sentences, under 280 characters. Vary the length and wording; no two replies alike, and none like the earlier replies.
- ${dm ? 'Private replies, but to a stranger' : 'Public replies'}: only what is in the videos and on the channel. Never mention where they live, their jobs, money, family, real places or plans that are not posted.
- Never promise a new video, a custom, a price, a date or meeting up. A fan asking for something gets a playful answer and, if it fits, a nudge to send it as a request.
- A critique gets a good-natured answer, never a defensive one.
- Answer with JSON only: {"<id>": {"by": "<first name>", "reply": "<words>"}, ...} for every ${dm ? 'message' : 'comment'}.`;
    const prompt = [
        `Voices:\n${creators.map(c => `- ${voiceOf(c)}`).join('\n')}`,
        releases.length ? 'Videos:\n' + releases.map(p => `- "${p.release.title ?? p.title}"${store?.releases?.[p.id]?.text ? `: ${store.releases[p.id].text}` : ''}`).join('\n') : '',
        earlier.length ? 'Earlier replies (do not repeat these):\n' + earlier.join('\n') : '',
        `Reply to these ${dm ? 'private messages' : 'comments'}:\n` + picks.map(line).join('\n'),
    ].filter(Boolean).join('\n\n');
    return { systemPrompt, prompt };
}

/** The model's replies: [{ o, x, by (full name), reply }], for the comments it answered. */
export function parseReplies(raw, picks, s) {
    const t = String(raw ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a < 0 || b <= a) return [];
    let v;
    try { v = JSON.parse(t.slice(a, b + 1)); } catch {
        try { v = JSON.parse(t.slice(a, b + 1).replace(/,\s*}/g, '}').replace(/[“”]/g, '"')); } catch { return []; }
    }
    const out = [];
    let turn = 0;
    for (const { o, x } of picks) {
        const e = v?.[x.id];
        const reply = String(typeof e === 'string' ? e : e?.reply ?? '').trim().replace(/^"(.*)"$/s, '$1').slice(0, 300);
        if (!reply) continue;
        const creators = channelCreators(s, o).map(id => s.characters[id].name);
        const by = creators.find(n => n.split(' ')[0].toLowerCase() === String(e?.by ?? '').trim().split(' ')[0].toLowerCase()) ?? creators[turn++ % creators.length];
        out.push({ o, x, by, reply });
    }
    return out;
}
