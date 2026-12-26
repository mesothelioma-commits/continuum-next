// Background model calls (tracking, story summaries): which model, how long, how much.
//
// By default these go to the story model through generateRaw. A Connection Manager
// profile can be chosen instead, so a cheaper or local model does the bookkeeping while
// the story model writes. Each call is timed; tokens come from the API's usage report
// when it gives one, otherwise they are counted with SillyTavern's tokenizer; cost uses
// prices the user enters per model (USD per million tokens).

import { ctx, meta, settings, saveSettings } from './store.js';
import { host } from './host.js';

export const MAIN = 'main';

/** Connection profiles this SillyTavern can send background requests through. */
export function profiles() {
    try {
        const svc = ctx().ConnectionManagerRequestService;
        return svc ? svc.getSupportedProfiles().map(p => ({ id: p.id, name: p.name, api: p.api, model: p.model || '' })) : [];
    } catch {
        return [];
    }
}

export function profileName(id) {
    if (!id || id === MAIN) return 'the story model';
    return profiles().find(p => p.id === id)?.name ?? 'a missing profile';
}

/** Text out of a raw chat- or text-completion response. */
export function textOf(json) {
    if (typeof json === 'string') return json;
    const c = json?.choices?.[0];
    const t = c?.message?.content ?? c?.text ?? json?.results?.[0]?.text ?? json?.content ?? json?.output ?? '';
    return Array.isArray(t) ? t.map(x => x?.text ?? '').join('') : String(t ?? '');
}

/** Token usage from a raw response, if the API reported it. */
export function usageOf(json) {
    const u = json?.usage;
    if (u && (u.prompt_tokens != null || u.completion_tokens != null)) return { in: u.prompt_tokens ?? 0, out: u.completion_tokens ?? 0 };
    if (u && (u.input_tokens != null || u.output_tokens != null)) return { in: u.input_tokens ?? 0, out: u.output_tokens ?? 0 };
    return null;
}

async function countTokens(text) {
    try {
        const c = ctx();
        if (typeof c.getTokenCountAsync === 'function') return await c.getTokenCountAsync(String(text));
    } catch { /* fall through */ }
    return Math.ceil(String(text).length / 4);
}

export function priceFor(id) {
    const p = settings().prices?.[id || MAIN];
    return { inPerM: Number(p?.inPerM) || 0, outPerM: Number(p?.outPerM) || 0 };
}

export function costOf(id, inTok, outTok) {
    const p = priceFor(id);
    return (inTok * p.inPerM + outTok * p.outPerM) / 1e6;
}

function add(bucket, r) {
    bucket.calls = (bucket.calls ?? 0) + 1;
    bucket.ms = (bucket.ms ?? 0) + r.ms;
    bucket.in = (bucket.in ?? 0) + r.in;
    bucket.out = (bucket.out ?? 0) + r.out;
    bucket.cost = (bucket.cost ?? 0) + r.cost;
    if (r.failed) bucket.failed = (bucket.failed ?? 0) + 1;
}

// v0.99.92 (audit UI-101): every kind of background call, named, and one total over all of them (the screens
// added up two or three kinds and left the others out).
export const PURPOSES = { track: 'Tracking', summary: 'Summaries', check: 'Continuity checks', fans: 'Fan words', npcs: 'People', people: 'Missing details', personas: 'Personalities', outfits: 'Outfits', stances: 'Stances', channel: 'Channel replies', news: 'News' };
export const usageBuckets = u => Object.entries(u ?? {}).filter(([k, v]) => k !== 'last' && k !== 'since' && v && typeof v === 'object' && v.calls).map(([k, v]) => ({ key: k, label: PURPOSES[k] ?? k, ...v }));
export const usageTotal = u => usageBuckets(u).reduce((a, b) => a + (b.cost ?? 0), 0);

/** Record a call in this chat's totals and the all-chats totals. */
export function recordCall(purpose, r, m = meta()) {
    if (m) {
        m.usage ??= {};
        add((m.usage[purpose] ??= {}), r);
        m.usage.last = { purpose, at: Date.now(), ...r };
    }
    const s = settings();
    s.usageTotals ??= { since: Date.now() };
    add((s.usageTotals[purpose] ??= {}), r);
    saveSettings();
}

/**
 * Ask the background model. Returns the text. `purpose` is 'track' or 'summary'.
 * Falls back to the story model if the chosen profile fails and fallback is on.
 */
export async function callModel({ systemPrompt, prompt, maxTokens, purpose = 'track' }) {
    const s = settings();
    const c = ctx();
    // v0.99.92 (audit ST-102): counted in the chat that made the call, even if another is open when it ends.
    const own = meta();
    let id = s.trackerProfile || MAIN;
    if (id !== MAIN && !profiles().some(p => p.id === id)) {
        if (!s.trackerFallback) throw new Error('The tracking profile no longer exists; choose another in the Continuum Next settings');
        id = MAIN;
    }
    const t0 = performance.now();
    let text, usage = null, note = '';
    if (id !== MAIN) {
        try {
            const json = await c.ConnectionManagerRequestService.sendRequest(id, [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: prompt },
            ], maxTokens, { stream: false, extractData: false, includePreset: true, includeInstruct: true });
            text = textOf(json);
            usage = usageOf(json);
            if (!text.trim()) throw new Error('empty answer');
        } catch (e) {
            const why = e?.cause?.message || e?.message || String(e);
            if (!s.trackerFallback) {
                recordCall(purpose, { ms: performance.now() - t0, in: 0, out: 0, cost: 0, via: profileName(id), failed: true, estimated: true }, own);
                throw new Error(`${profileName(id)} failed: ${why}`);
            }
            note = `${profileName(id)} failed (${why}); used the story model`;
            text = undefined;
            id = MAIN;
        }
    }
    if (text === undefined) {
        if (typeof c.generateRaw !== 'function') throw new Error('This SillyTavern version has no generateRaw');
        text = await c.generateRaw({ systemPrompt, prompt, responseLength: maxTokens, trimNames: false });
    }
    const ms = Math.round(performance.now() - t0);
    const inTok = usage?.in ?? await countTokens(`${systemPrompt}\n${prompt}`);
    const outTok = usage?.out ?? await countTokens(text);
    const r = { ms, in: inTok, out: outTok, cost: costOf(id, inTok, outTok), via: profileName(id), model: id, estimated: !usage, note };
    recordCall(purpose, r, own);
    if (note && s.toasts) host().notify('warning', note);
    return String(text);
}

/** Tokens the state notes add to every story reply, and what that costs at the story model's price. */
export async function measureInjection(text) {
    const m = meta();
    if (!m || !text) return;
    const tokens = await countTokens(text);
    m.injected = { tokens, cost: costOf(MAIN, tokens, 0), at: Date.now() };
}

// ---------- display ----------
export const fmtMs = ms => ms >= 10000 ? `${Math.round(ms / 1000)} s` : `${(ms / 1000).toFixed(1)} s`;
export const fmtCost = c => !c ? '$0' : c < 0.01 ? `$${c.toFixed(4)}` : `$${c.toFixed(2)}`;
export const fmtTok = n => Number(n || 0).toLocaleString('en-US');

export function bucketText(b) {
    if (!b?.calls) return 'none yet';
    return `${b.calls} call${b.calls > 1 ? 's' : ''}, average ${fmtMs(b.ms / b.calls)}, ${fmtTok(b.in)} in / ${fmtTok(b.out)} out tokens, ${fmtCost(b.cost)}${b.failed ? `, ${b.failed} failed` : ''}`;
}

export function lastText(l) {
    if (!l) return '';
    return `${l.purpose === 'summary' ? 'Summary' : l.purpose === 'fans' ? 'Fan words' : l.purpose === 'news' ? 'News' : l.purpose === 'npcs' ? 'NPC profiles' : l.purpose === 'outfits' ? 'Outfits' : l.purpose === 'people' ? 'People check' : l.purpose === 'personas' ? 'Personalities' : 'Tracking'} via ${l.via}: ${fmtMs(l.ms)}, ${fmtTok(l.in)} in / ${fmtTok(l.out)} out${l.estimated ? ' (counted)' : ''}, ${fmtCost(l.cost)}${l.failed ? ' — failed' : ''}${l.note ? ` — ${l.note}` : ''}`;
}
