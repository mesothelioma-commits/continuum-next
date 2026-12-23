// Fan quote check (v0.98): a reply that quotes a fan is checked against what that fan really wrote, and
// a reply to a comment is filed under the fan the reply names (pure: state and text in, ops out).

const norm = t => String(t ?? '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
const words = t => norm(t).split(' ').filter(w => w.length > 2);
const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Everything each fan wrote on the platforms: user (lowercase) → [{ id, kind, text, user, replied, at }]. */
export function fanWords(state) {
    const out = new Map();
    for (const o of Object.values(state?.outlets ?? {}).filter(o => o.fans)) {
        const add = (x, kind) => {
            const u = String(x.user ?? '').toLowerCase();
            if (u.length < 3 || x.outbound || x.removed) return;
            if (!out.has(u)) out.set(u, []);
            out.get(u).push({ id: x.id, kind, text: String(x.text ?? ''), user: x.user, replied: !!x.reply, at: x.at ?? '' });
        };
        for (const x of o.comments ?? []) add(x, 'comment');
        for (const x of o.inbox ?? []) add(x, 'message');
    }
    return out;
}

/** What the story itself wrote to fans (replies, sent messages), so quoting it is not a misquote. */
function ourWords(state) {
    const out = [];
    for (const o of Object.values(state?.outlets ?? {}).filter(o => o.fans)) {
        for (const x of [...(o.comments ?? []), ...(o.inbox ?? [])]) {
            if (x.reply) out.push(x.reply);
            if (x.draft) out.push(x.draft);
            if (x.outbound) out.push(x.text);
        }
    }
    return out;
}

/** Does a quote match a text: contained either way, or most of its words. */
export function sameWords(quote, text) {
    const q = norm(quote), t = norm(text);
    if (!q || !t) return false;
    if (t.includes(q) || q.includes(t)) return true;
    const qw = words(quote), tw = new Set(words(text));
    if (!qw.length) return false;
    return qw.filter(w => tw.has(w)).length / qw.length >= 0.6;
}

function namePattern(users) {
    const names = [...users].sort((a, b) => b.length - a.length).map(esc);
    return names.length ? new RegExp(`(?<![a-z0-9_.@])(${names.join('|')})(?![a-z0-9_])`, 'gi') : null;
}

// Someone writing TO a fan ("she types to marrow: "…"") quotes their own words, not the fan's.
const WRITING_TO = /\b(to|for|reply|replies|replying|answer|answers|answering|types?|typing|writes?|writing|tells?|sends?|sent|dms?|messages?)\b[^.!?\n"“]{0,24}$/i;
const QUOTE = /^((?:'s)?[^"“'‘\n.!?]{0,25}?)(?:(["“])(?!\s)([^"”\n]{3,150})(["”])|(['‘])(?!\s)((?:[^'’\n]|['’](?=[a-z])){3,150}?)(['’])(?![a-z]))/i;

/**
 * Quotes the reply puts in a fan's mouth that the fan never wrote. Each comes back as a slip.add op;
 * when the fan did write something, it carries find/fix to put their real words in the quote.
 */
export function fanQuoteSlips(state, reply) {
    const fans = fanWords(state);
    const re = namePattern(fans.keys());
    if (!re) return [];
    const text = String(reply ?? '');
    const ours = ourWords(state);
    const all = [...fans.values()].flat();
    const out = [];
    for (const m of text.matchAll(re)) {
        const user = m[1].toLowerCase();
        const start = m.index;
        const after = text.slice(start + m[1].length);
        const q = QUOTE.exec(after);
        if (!q) continue;
        if (WRITING_TO.test(text.slice(Math.max(0, start - 40), start))) continue;
        const quote = q[3] ?? q[6];
        if (ours.some(t => sameWords(quote, t))) continue;
        const mine = fans.get(user) ?? [];
        if (mine.some(x => sameWords(quote, x.text))) continue;
        const name = mine[0]?.user ?? m[1];
        const elsewhere = all.find(x => x.user.toLowerCase() !== user && sameWords(quote, x.text));
        const said = `${name} wrote "${quote.slice(0, 120)}"`;
        if (elsewhere) { out.push({ op: 'slip.add', said, truth: `${elsewhere.user} wrote that, not ${name}`, engine: 'fanquote' }); continue; }
        if (!mine.length) { out.push({ op: 'slip.add', said, truth: `${name} has written nothing on the platform`, engine: 'fanquote' }); continue; }
        const real = [...mine].sort((a, b) => (a.replied - b.replied) || String(b.at).localeCompare(String(a.at)))[0];
        const open = q[2] ?? q[5], close = q[4] ?? q[7];
        const find = `${m[1]}${q[1]}${open}${quote}${close}`;
        const fix = `${m[1]}${q[1]}${open}${real.text}${close}`;
        out.push({ op: 'slip.add', said, truth: `${name} wrote "${real.text.slice(0, 120)}"`, find, fix, engine: 'fanquote' });
    }
    return out.slice(0, 3);
}

/**
 * A comment.set whose reply sits in the story under another fan's name is moved to that fan's comment
 * (the same words first, then one not answered yet, newest first). Returns the op and a note, or null.
 */
export function refileComment(state, op, reply) {
    if (op?.op !== 'comment.set' || typeof op.reply !== 'string') return null;
    const fans = fanWords(state);
    const target = [...fans.values()].flat().find(x => x.kind === 'comment' && x.id === op.comment);
    if (!target) return null;
    const text = String(reply ?? '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
    const head = op.reply.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/^['"\s]+/, '').slice(0, 24);
    const at = head.length >= 8 ? text.toLowerCase().indexOf(head.toLowerCase()) : -1;
    if (at < 0) return null;
    const re = namePattern(fans.keys());
    const before = text.slice(Math.max(0, at - 400), at);
    let named = null;
    for (const m of before.matchAll(re)) named = m[1].toLowerCase();
    if (!named || named === target.user.toLowerCase()) return null;
    const cands = (fans.get(named) ?? []).filter(x => x.kind === 'comment');
    if (!cands.length) return null;
    const pick = [...cands].sort((a, b) => (norm(b.text) === norm(target.text)) - (norm(a.text) === norm(target.text)) || (a.replied - b.replied) || String(b.at).localeCompare(String(a.at)))[0];
    return { op: { ...op, comment: pick.id }, note: `The reply answers ${pick.user}, not ${target.user}: filed under ${pick.id} ("${pick.text.slice(0, 60)}") instead of ${target.id}.` };
}
