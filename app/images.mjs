// Pictures for the app, made the way SillyTavern's Image Generation makes them with ComfyUI: the
// chosen workflow with its %placeholders% filled in, queued on the ComfyUI server, then fetched.
// The engine asks with an /imagine command (src/director.js imagineCommand); the app answers it here.
import { randomInt } from 'node:crypto';

/** The parts of an /imagine command: { prompt, negative, width, height, quiet }. */
export function parseImagine(cmd) {
    let rest = String(cmd ?? '').trim().replace(/^\/(imagine|sd|img)\b/i, '').trim();
    const out = { prompt: '', negative: '', width: null, height: null, quiet: false };
    // Named arguments come first: key=value or key="value with spaces".
    for (;;) {
        const m = rest.match(/^([a-z_]+)=("([^"]*)"|\S+)\s*/i);
        if (!m) break;
        const key = m[1].toLowerCase(), val = m[3] ?? m[2];
        if (key === 'negative') out.negative = val;
        else if (key === 'width' || key === 'height') out[key] = Number(val) || null;
        else if (key === 'quiet') out.quiet = val === 'true';
        rest = rest.slice(m[0].length);
    }
    out.prompt = rest.trim();
    return out;
}

const join = (...parts) => parts.map(p => String(p ?? '').trim().replace(/,$/, '')).filter(Boolean).join(', ');

// SillyTavern fills these from its settings, by the same names ("denoise" is denoising_strength).
const FROM_SETTINGS = { model: 'model', vae: 'vae', sampler: 'sampler', scheduler: 'scheduler', steps: 'steps', scale: 'scale', denoise: 'denoising_strength', clip_skip: 'clip_skip' };

/**
 * The workflow with its placeholders filled in, as SillyTavern does: each quoted "%name%" becomes a
 * JSON value (text quoted, numbers bare). Returns the workflow as an object.
 */
export function fillWorkflow(text, { prompt, negative, width, height, seed }, sd = {}) {
    const values = { prompt, negative_prompt: negative, seed, width, height };
    for (const [ph, key] of Object.entries(FROM_SETTINGS)) if (sd[key] !== undefined) values[ph] = sd[key];
    let wf = String(text);
    for (const [ph, v] of Object.entries(values)) if (v !== undefined && v !== null) wf = wf.replaceAll(`"%${ph}%"`, JSON.stringify(v));
    return JSON.parse(wf);
}

/** What one picture request becomes, from the command and the user's Image Generation settings. */
export function pictureRequest(cmd, sd = {}) {
    const a = typeof cmd === 'string' ? parseImagine(cmd) : cmd;
    if (!a.prompt) throw new Error('No picture prompt');
    return {
        prompt: join(sd.prompt_prefix, a.prompt),
        negative: join(sd.negative_prompt, a.negative),
        width: a.width || Number(sd.width) || 832,
        height: a.height || Number(sd.height) || 832,
        seed: Number(sd.seed) >= 0 ? Number(sd.seed) : randomInt(0, 2 ** 47),
        quiet: !!a.quiet,
        raw: a.prompt,
    };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

/**
 * Queue `workflow` on ComfyUI at `url`, wait for it, and fetch the first picture it made.
 * Returns { data: Buffer, format }. `timeoutMs` covers the whole wait.
 */
export async function comfyRun(url, workflow, { fetchImpl = fetch, timeoutMs = 5 * 60_000, pollMs = 1000, signal = null } = {}) {
    const base = String(url ?? '').replace(/\/+$/, '');
    if (!/^https?:\/\//.test(base)) throw new Error('No ComfyUI address is set');
    const reach = async (path, init) => {
        try { return await fetchImpl(base + path, { ...init, signal }); } catch (e) { throw new Error(`Could not reach ComfyUI at ${base} (${e?.cause?.code ?? e.message})`); }
    };
    const q = await reach('/prompt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: workflow, client_id: 'continuum' }) });
    if (!q.ok) throw new Error(`ComfyUI turned the workflow down: ${(await q.text()).slice(0, 300)}`);
    const { prompt_id: id } = await q.json();
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
        if (signal?.aborted) throw new Error('Stopped');
        const r = await reach(`/history/${encodeURIComponent(id)}`);
        const job = r.ok ? (await r.json())?.[id] : null;
        if (job?.status?.status_str === 'error') throw new Error('ComfyUI could not make the picture (see its log)');
        const img = job && Object.values(job.outputs ?? {}).flatMap(o => o.images ?? [])[0];
        if (img) {
            const v = await reach(`/view?${new URLSearchParams({ filename: img.filename, subfolder: img.subfolder ?? '', type: img.type ?? 'output' })}`);
            if (!v.ok) throw new Error(`Could not fetch the picture from ComfyUI (${v.status})`);
            const format = (String(img.filename).match(/\.(png|jpe?g|webp)$/i)?.[1] ?? 'png').toLowerCase().replace('jpg', 'jpeg');
            return { data: Buffer.from(await v.arrayBuffer()), format };
        }
        await sleep(pollMs);
    }
    throw new Error('ComfyUI took too long; the picture may still turn up in its output folder');
}

/** Keep a picture; returns its address in the app. */
export function saveImage(db, userId, chatId, { data, format }, prompt = '') {
    const r = db.prepare('INSERT INTO images (user_id, chat_id, format, data, prompt, created) VALUES (?, ?, ?, ?, ?, ?)').run(userId, chatId ?? null, format, data, String(prompt).slice(0, 4000), Date.now());
    return `/api/images/${Number(r.lastInsertRowid)}`;
}

/** A user's picture, or null. */
export function imageOf(db, userId, id) {
    return db.prepare('SELECT format, data FROM images WHERE id = ? AND user_id = ?').get(Number(id), userId) ?? null;
}
