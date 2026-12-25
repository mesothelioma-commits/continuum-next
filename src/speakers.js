// v0.99.60: who says each line of a reply. A reply is written under one card, but anyone may speak in
// it; checks that went by the name on the message gave every line to the card's character, so a
// second lead's pet phrases were the card's and her British words were "drift". Pure: text in, parts out.

const QUOTE = /["“]([^"“”]{1,2000})["”]/g;
const VERB = /\b(says?|said|asks?|asked|adds?|added|murmurs?|whispers?|laughs?|grins?|calls?|tells?|answers?|replies|replied|mutters?|breathes?|sighs?|groans?|gasps?|moans?|shouts?|yells?|squeals?|giggles?|teases?|announces?|declares?|admits?|offers?|counters?|snorts?|hums?|purrs?|manages?|continues?|goes on|finishes|starts?)\b/i;
const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * people: [{ id, name }] (everyone who may speak, the player included).
 * Returns [{ kind: 'quote'|'narration', text, who }] in order; who is an id or null.
 * A quote goes to the name in the words right after it ("…," Robin says), else the last name in the
 * narration before it in the same paragraph, else the speaker of the paragraph's previous quote.
 */
export function speakerParts(text, people = []) {
    const firsts = people.map(p => ({ id: p.id, re: new RegExp(`(?<![\\p{L}])(?:${[p.name, String(p.name).split(' ')[0]].filter(n => n && n.length >= 2).map(esc).join('|')})(?:'s|’s)?(?![\\p{L}])`, 'gu') }));
    // The one a sentence is about: a name that opens it ("*Robin laughs.", "Robin's voice drops").
    const subjectIn = t => {
        let best = null, at = -1;
        for (const f of firsts) for (const m of t.matchAll(f.re)) {
            const pre = t.slice(0, m.index);
            if (m.index > at && /(^|[*.!?—–]\s*|\n\s*)$/.test(pre.replace(/\s+$/, '') ? pre : '')) { at = m.index; best = f.id; }
        }
        return best;
    };
    const anyName = t => {
        let best = null, at = -1;
        for (const f of firsts) for (const m of t.matchAll(f.re)) if (m.index > at) { at = m.index; best = f.id; }
        return best;
    };
    const firstName = t => {
        let best = null, at = Infinity;
        for (const f of firsts) { f.re.lastIndex = 0; const m = f.re.exec(t); if (m && m.index < at) { at = m.index; best = f.id; } }
        return best;
    };
    const out = [];
    // Who the narration is following, carried across paragraphs (an action beat on its own line, then her line).
    let subject = null, prev = null;
    for (const para of String(text ?? '').split(/(\n+)/)) {
        if (/^\n+$/.test(para)) { out.push({ kind: 'narration', text: para, who: null }); continue; }
        let pos = 0;
        const quotes = [...para.matchAll(QUOTE)];
        const note = t => { const w = subjectIn(t) ?? (prev ? null : anyName(t)); if (w) subject = w; };
        quotes.forEach((m, i) => {
            const before = para.slice(pos, m.index);
            const afterEnd = i + 1 < quotes.length ? quotes[i + 1].index : para.length;
            const after = para.slice(m.index + m[0].length, Math.min(afterEnd, m.index + m[0].length + 80));
            if (before) { out.push({ kind: 'narration', text: before, who: null }); note(before); }
            // "…," Robin says / "…," she tells Robin (the name after a verb is the listener).
            // A tag follows a quote that ends with a comma, dash, ? or ! (not a period), outside an action beat.
            const tagOk = !/^\s*\*/.test(after) && !/\.\s*$/.test(m[1]);
            const tag = tagOk ? after.match(/^[\s,—–-]*([^.!?"“*]{0,60})/)?.[1] ?? '' : '';
            const v = tag.search(VERB);
            const tagWho = v >= 0 ? firstName(tag.slice(0, v)) : null;
            const who = tagWho ?? subject ?? prev;
            out.push({ kind: 'quote', text: m[0], who });
            prev = who;
            if (tagWho) subject = tagWho;
            pos = m.index + m[0].length;
        });
        if (pos < para.length) { const rest = para.slice(pos); out.push({ kind: 'narration', text: rest, who: null }); note(rest); }
    }
    return out;
}

/** Everyone who may speak, from state. */
export const speakersOf = s => Object.values(s?.characters ?? {}).map(c => ({ id: c.id, name: c.name }));

/**
 * The spoken lines of each character, reply by reply (oldest first): Map(id → [string]). A reply in
 * which someone says nothing adds nothing for them. Each entry keeps its quote marks.
 */
export function speechBy(s, chat, isStory = () => true) {
    const people = speakersOf(s);
    const by = new Map();
    for (const m of chat ?? []) {
        if (!m || m.is_user || m.is_system || !isStory(m)) continue;
        // A line that names nobody stays with the character whose card the reply was written under.
        const card = people.find(p => p.name.toLowerCase() === String(m.name ?? '').toLowerCase())?.id ?? null;
        const mine = new Map();
        for (const p of speakerParts(m.mes, people)) { const who = p.who ?? card; if (p.kind === 'quote' && who) mine.set(who, `${mine.get(who) ?? ''} ${p.text}`.trim()); }
        for (const [id, t] of mine) { if (!by.has(id)) by.set(id, []); by.get(id).push(t); }
    }
    return by;
}
