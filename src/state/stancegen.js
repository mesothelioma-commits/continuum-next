// Stance suggestions (v0.99.76): the model drafts how a character feels about acts and topics they
// have no stance on yet, from what is known about them (card, personality, sex profile, love
// languages, facts). Pure: the prompt and the parser. The player reviews the draft on the phone and
// saves what they keep as stance.set ops; nothing is applied without them.
import { STANCES } from './stances.js';
import { personaOf } from './persona.js';

const norm = t => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const cut = (t, n) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
export const MAX_SUGGESTIONS = 30;

/** What is known about them, for the prompt: a few labelled lines. */
function knownAbout(s, id) {
    const c = s.characters[id], out = [];
    if (c.description) out.push(`Card: ${cut(c.description, 1500)}`);
    const p = personaOf(s, id);
    if (p?.core) out.push(`Personality: ${Object.values(p.core).filter(Boolean).map(x => cut(x, 300)).join(' | ')}`);
    if (p?.situations) out.push(`How they act: ${Object.entries(p.situations).map(([k, v]) => `${k}: ${cut(v, 200)}`).join(' | ')}`);
    const b = s.bed?.profiles?.[id];
    if (b) out.push(`In bed: ${[b.likes?.length && `likes ${b.likes.join('; ')}`, b.noes?.length && `never ${b.noes.join('; ')}`, b.moves?.length && `does ${b.moves.join('; ')}`, b.talk && `talks: ${b.talk}`].filter(Boolean).join('. ')}`);
    const n = s.npcs?.[id];
    if (n) out.push(`Profile: ${cut([n.about, n.personality, n.style].filter(Boolean).join(' '), 600)}`);
    const facts = Object.values(s.facts ?? {}).filter(f => (f.knownBy === 'all' || [].concat(f.knownBy ?? []).includes(id) || [].concat(f.knownBy ?? []).includes('all')) && new RegExp(`\\b${(c.name.split(' ')[0]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(f.text ?? '')).slice(-25);
    if (facts.length) out.push(`Facts:\n${facts.map(f => `- ${cut(f.text, 220)}`).join('\n')}`);
    return out.join('\n');
}

/** The prompt: { systemPrompt, prompt }. acts: the catalog's acts ([{ id, label }]). seed: the player's few words. */
export function stancePrompt(s, id, acts = [], { seed = '' } = {}) {
    const c = s.characters[id], name = c.name.split(' ')[0];
    const had = Object.values(s.stances?.[id] ?? {});
    const open = acts.filter(a => !had.some(x => x.act === a.id || norm(x.what) === norm(a.label)));
    const systemPrompt = 'You write how a fictional adult character feels about things they might be asked or pushed to do, for an interactive story. Be specific to this person and true to what is known about them; where nothing is known, choose what fits their personality and say so in the note. Use the whole range: a believable person dislikes some things and has a few firm limits, not only likes. Reply with JSON only.';
    const prompt = [
        `Character: ${c.name}.`,
        knownAbout(s, id),
        had.length ? `Already set (keep, do not repeat): ${had.map(x => `${x.what}: ${x.stance}`).join('; ')}.` : '',
        open.length ? `Sex acts from the story's catalog with no stance yet (id: name): ${open.map(a => `${a.id}: ${a.label}`).join('; ')}.` : '',
        seed ? `The player adds: ${cut(seed, 300)}` : '',
        `Write up to ${MAX_SUGGESTIONS} stances ${name} has no stance on yet: the catalog acts above that matter most for ${name}, and everyday things the story could have ${name} do or be pushed into (spending or lending money, sharing a secret, being filmed or photographed, public affection, drinking or smoking, changing plans, house rules), at least a third of them not sexual. Each stance is one of: ${STANCES.join(', ')}.`,
        `JSON: {"stances":[{"what":"short name of the act or topic","act":"catalog id or null","stance":"dislikes","words":["other ways to say it"],"note":"why, in a few words; say (guess) when nothing in the story says so"}]}`,
    ].filter(Boolean).join('\n\n');
    return { systemPrompt, prompt };
}

/** The model's reply → [{ what, act, stance, words, note }], checked: known stances only, nothing already set, no repeats. */
export function parseStances(s, id, text, acts = []) {
    const m = String(text ?? '').match(/\{[\s\S]*\}/);
    if (!m) return [];
    let raw;
    try { raw = JSON.parse(m[0]); } catch { return []; }
    const had = Object.values(s.stances?.[id] ?? {});
    const ids = new Set(acts.map(a => a.id));
    const out = [];
    for (const x of Array.isArray(raw?.stances) ? raw.stances : []) {
        const what = cut(x?.what, 80), stance = norm(x?.stance);
        if (!what || !STANCES.includes(stance)) continue;
        const act = x?.act && ids.has(String(x.act)) ? String(x.act) : null;
        if (had.some(y => (act && y.act === act) || norm(y.what) === norm(what))) continue;
        if (out.some(y => (act && y.act === act) || norm(y.what) === norm(what))) continue;
        const words = (Array.isArray(x?.words) ? x.words : []).map(w => cut(w, 40)).filter(Boolean).slice(0, 12);
        out.push({ what, act, stance, words, note: cut(x?.note, 200) });
        if (out.length >= MAX_SUGGESTIONS) break;
    }
    return out;
}

/** The ops that save the kept suggestions. */
export const stanceSaveOps = (who, items) => items.map(x => ({ op: 'stance.set', who, what: x.what, stance: x.stance, ...(x.act ? { act: x.act } : {}), ...(x.words?.length ? { words: x.words } : {}), ...(x.note ? { note: x.note } : {}) }));
