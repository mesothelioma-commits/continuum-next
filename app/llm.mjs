// Calls to OpenAI-style chat-completion APIs (Venice, OpenRouter, a local server): one answer,
// or a stream of text as it is written.
import { requestBody } from './prompt.mjs';

function endpoint(conn) {
    if (!conn?.url) throw new Error('No model connection is set up');
    return `${String(conn.url).replace(/\/+$/, '')}/chat/completions`;
}
function headers(conn) {
    return { 'Content-Type': 'application/json', ...(conn.key ? { Authorization: `Bearer ${conn.key}` } : {}) };
}
async function failure(res) {
    let why = '';
    try { const j = await res.json(); why = j?.error?.message ?? j?.message ?? JSON.stringify(j).slice(0, 300); } catch { /* no body */ }
    return new Error(`The model service answered ${res.status}${why ? `: ${why}` : ''}`);
}

/** One answer: the raw JSON (choices, usage). */
export async function complete(conn, messages, opts = {}, { signal, fetchImpl = fetch } = {}) {
    const res = await fetchImpl(endpoint(conn), { method: 'POST', headers: headers(conn), body: JSON.stringify(requestBody(conn, messages, { ...opts, stream: false })), signal });
    if (!res.ok) throw await failure(res);
    return res.json();
}

/** A streamed answer: calls onText(piece) as text arrives; returns { text, usage, finish }. */
export async function stream(conn, messages, opts = {}, { signal, onText = () => {}, fetchImpl = fetch } = {}) {
    const res = await fetchImpl(endpoint(conn), { method: 'POST', headers: headers(conn), body: JSON.stringify({ ...requestBody(conn, messages, { ...opts, stream: true }), stream_options: { include_usage: true } }), signal });
    if (!res.ok) throw await failure(res);
    const dec = new TextDecoder();
    let buf = '', text = '', usage = null, finish = null, done = false, bad = 0;
    const take = line => {
        if (!line.startsWith('data:')) return;
        const data = line.slice(5).trim();
        if (data === '[DONE]') { done = true; return; }
        if (!data) return;
        let j;
        try { j = JSON.parse(data); } catch { bad++; return; }
        if (j.error) throw new Error(j.error.message ?? 'The model service sent an error');
        const c = j.choices?.[0];
        const piece = c?.delta?.content ?? c?.text ?? '';
        if (piece) { text += piece; onText(piece); }
        if (c?.finish_reason) finish = c.finish_reason;
        if (j.usage) usage = j.usage;
    };
    try {
        for await (const chunk of res.body) {
            buf += dec.decode(chunk, { stream: true });
            let nl;
            while ((nl = buf.indexOf('\n')) >= 0) { take(buf.slice(0, nl).trim()); buf = buf.slice(nl + 1); }
        }
    } catch (e) {
        // Stopped by the player: what was written so far stays, as in SillyTavern.
        if (signal?.aborted) return { text, usage, finish: 'stopped' };
        throw e;
    }
    if (buf.trim()) take(buf.trim());
    // v0.99.92 (audit APP-104): a stream that ends with neither a finish reason nor its end marker, or with
    // pieces that could not be read, broke off: 'incomplete', not a finished answer.
    if ((!finish && !done) || (bad && !finish)) finish = 'incomplete';
    return { text, usage, finish, bad };
}
