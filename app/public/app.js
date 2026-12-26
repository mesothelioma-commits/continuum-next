// Continuum app screens: setup, sign-in, stories (new, import), the story stage with the player's
// phone, users. Pages are built with DOM calls and textContent: story text never becomes HTML.

const app = document.getElementById('app');
const SVG = new Set(['svg', 'path', 'circle', 'rect', 'g', 'text', 'line']);

function h(tag, attrs = {}, ...kids) {
    const el = SVG.has(tag) ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
    for (const [k, v] of Object.entries(attrs ?? {})) {
        if (v == null || v === false) continue;
        if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k === 'class') el.setAttribute('class', v);
        else if (k === 'style') el.style.cssText = v;
        else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    return el;
}

// Line icons on a 24-unit grid, drawn in the current color. "C x y r" is a circle, "R x y w h r" a rectangle.
const ICONS = {
    send: ['M12 19V5', 'M5 12l7-7 7 7'], up: ['M6 15l6-6 6 6'], down: ['M6 9l6 6 6-6'], back: ['M15 6l-6 6 6 6'], more: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
    clock: ['C 12 12 9', 'M12 7v5l3 2'], phone: ['R 7 2.5 10 19 2.5', 'M11 18.5h2'], diamond: ['M12 3l9 9-9 9-9-9z'], chat: ['M4 5h16v11H9l-5 4z'],
    bank: ['M3 10l9-6 9 6', 'M5 10v9', 'M19 10v9', 'M9 10v9', 'M15 10v9', 'M3 20h18'], people: ['C 9 8 3.5', 'M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6', 'C 17 9 2.5'],
    map: ['M9 4l-5 2v14l5-2 6 2 5-2V4l-5 2z', 'M9 4v14', 'M15 6v14'], camera: ['M4 8h4l2-3h4l2 3h4v11H4z', 'C 12 13 3.5'], redo: ['M20 11a8 8 0 1 0-2.3 5.7', 'M20 4v7h-7'], stop: ['R 6 6 12 12 2'],
    book: ['M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z', 'M4 19V5', 'M9 7h6'],
    pin: ['M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z', 'C 12 9.5 2.5'],
};
function icon(name, size = 18) {
    const svg = h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
    for (const d of ICONS[name] ?? []) {
        const n = d.slice(1).trim().split(/\s+/);
        if (d.startsWith('C ')) svg.append(h('circle', { cx: n[0], cy: n[1], r: n[2] }));
        else if (d.startsWith('R ')) svg.append(h('rect', { x: n[0], y: n[1], width: n[2], height: n[3], rx: n[4] }));
        else svg.append(h('path', { d }));
    }
    return svg;
}

async function call(path, { method = 'GET', json, raw } = {}) {
    const r = await fetch(path, {
        method,
        headers: json ? { 'Content-Type': 'application/json' } : raw != null ? { 'Content-Type': 'application/x-ndjson' } : {},
        body: json ? JSON.stringify(json) : raw,
    });
    const data = r.headers.get('content-type')?.includes('application/json') ? await r.json() : await r.text();
    if (!r.ok) throw Object.assign(new Error(data?.error ?? `Error ${r.status}`), { status: r.status });
    return data;
}

/** POST that answers with server-sent events; calls on(event, data) for each. */
async function streamCall(path, json, on) {
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(json ?? {}) });
    if (!r.ok || !r.body) { let e = `Error ${r.status}`; try { e = (await r.json()).error ?? e; } catch { /* no body */ } throw new Error(e); }
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        let cut;
        while ((cut = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, cut); buf = buf.slice(cut + 2);
            const ev = block.match(/^event: (.*)$/m)?.[1], data = block.match(/^data: (.*)$/m)?.[1];
            if (ev) on(ev, data ? JSON.parse(data) : null);
        }
    }
}

/** Replace an element's children; nested lists are flattened and empty entries skipped. */
const fill = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter(k => k != null && k !== false && k !== '').map(k => (k instanceof Node ? k : document.createTextNode(String(k)))));
const show = (...nodes) => fill(app, ...nodes);
const go = hash => { location.hash = hash; };
const money = c => `${c < 0 ? '-' : ''}$${(Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: Math.abs(c) % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const dateOf = ms => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const first = name => String(name ?? '').split(' ')[0];
const initial = name => String(name ?? '?').trim().charAt(0).toUpperCase();
let me = null;

/** A round portrait: the picture when there is one, else the initial on a warm tint. */
// A fan request's text already starts with the fan's name ("sparrow: photo set…"): say it once.
function unprefix(text, who) {
    const t = String(text ?? '');
    return who && t.toLowerCase().startsWith(`${String(who).toLowerCase()}:`) ? t.slice(String(who).length + 1).trim() : t;
}
function face(name, art, size = 32) {
    const url = art?.[name];
    const style = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px`;
    return url ? h('img', { class: 'face', src: url, alt: '', style }) : h('span', { class: 'face blank', style, 'aria-hidden': 'true' }, initial(name));
}

// ---------- story text: paragraphs, *actions* in italics, "speech" marked for its own color ----------
// A quote is "straight" or “curly”, closed on the same paragraph; an unclosed one stays plain text.
const SPEECH = /("[^"\n]*"|“[^”\n]*”)/;
function withSpeech(text) {
    return text.split(SPEECH).filter(Boolean).map(bit => SPEECH.test(bit) && bit.length > 1 && /^["“]/.test(bit) && /["”]$/.test(bit) ? h('span', { class: 'speech' }, bit) : bit);
}
function storyBody(text) {
    const body = h('div', { class: 'body' });
    for (const para of String(text).split(/\n+/).map(p => p.trim()).filter(Boolean)) {
        const p = h('p');
        para.split(/(\*[^*]+\*)/).forEach(bit => {
            if (/^\*[^*]+\*$/.test(bit)) p.append(h('em', {}, withSpeech(bit.slice(1, -1))));
            else if (bit) p.append(...withSpeech(bit.replace(/\*/g, '')));
        });
        body.append(p);
    }
    return body;
}

// ---------- reading settings: typeface, size, colors (v0.99.90) ----------
// The fonts other than the page's own load only when chosen.
const READ_FONTS = {
    newsreader: { css: 'Newsreader, Georgia, serif' },
    literata: { css: 'Literata, Georgia, serif', g: 'Literata:ital,opsz,wght@0,7..72,400;1,7..72,400' },
    lora: { css: 'Lora, Georgia, serif', g: 'Lora:ital,wght@0,400;1,400' },
    merriweather: { css: 'Merriweather, Georgia, serif', g: 'Merriweather:ital,wght@0,400;1,400' },
    garamond: { css: '"EB Garamond", Garamond, Georgia, serif', g: 'EB+Garamond:ital,wght@0,400;1,400' },
    georgia: { css: 'Georgia, "Times New Roman", serif' },
    inter: { css: 'Inter, system-ui, sans-serif' },
    atkinson: { css: '"Atkinson Hyperlegible", system-ui, sans-serif', g: 'Atkinson+Hyperlegible:ital,wght@0,400;1,400' },
    opendyslexic: { css: 'OpenDyslexic, system-ui, sans-serif' }, // bundled in fonts/opendyslexic (SIL OFL 1.1)
    system: { css: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
};
function applyReading(r) {
    if (!r) return;
    const f = READ_FONTS[r.font] ?? READ_FONTS.newsreader;
    if (f.g && !document.querySelector(`link[data-font="${r.font}"]`))
        document.head.append(h('link', { rel: 'stylesheet', 'data-font': r.font, href: `https://fonts.googleapis.com/css2?family=${f.g}&display=swap` }));
    const st = document.documentElement.style;
    st.setProperty('--read-font', f.css);
    st.setProperty('--read-size', `${r.size}px`);
    st.setProperty('--read-text', r.text);
    st.setProperty('--read-action', r.action);
    st.setProperty('--read-speech', r.speech);
    try { localStorage.setItem('continuum.reading', JSON.stringify(r)); } catch { /* private mode */ }
}
// Before the server answers, the last settings this device saw, so the story does not flash in the old look.
try { applyReading(JSON.parse(localStorage.getItem('continuum.reading') ?? 'null')); } catch { /* none yet */ }

function readingCard(v) {
    let r = { ...v.reading };
    const said = h('div', { class: 'muted small', role: 'status', 'aria-live': 'polite' });
    const save = async change => {
        said.textContent = 'Saving…';
        try { const x = await call('/api/settings', { method: 'POST', json: { reading: change } }); r = { ...x.reading }; applyReading(r); said.textContent = 'Saved.'; return true; }
        catch (x) { said.textContent = x.message; applyReading(r); return false; }
    };
    const preview = h('div', { class: 'rd-preview msg' }, storyBody('*She sets her cup down and leans back.* "You\u2019re early," she says, smiling. *A pause.* "I like that."\nThe rain keeps on against the window.'));
    const font = h('select', { id: 'rd-font', class: 'select' }, v.fonts.map(([o, t]) => h('option', { value: o, ...(o === r.font ? { selected: true } : {}) }, t)));
    font.addEventListener('change', () => save({ font: font.value }));
    const sizeNum = h('span', { class: 'muted small' }, `${r.size} px`);
    const size = h('input', { id: 'rd-size', type: 'range', min: 12, max: 32, step: 1, value: r.size, class: 'rd-size' });
    size.addEventListener('input', () => { sizeNum.textContent = `${size.value} px`; applyReading({ ...r, size: Number(size.value) }); });
    size.addEventListener('change', () => save({ size: Number(size.value) }));
    const color = (key, label) => {
        const hex = h('span', { class: 'rd-hex' }, r[key]);
        const pick = h('input', { type: 'color', id: `rd-${key}`, value: r[key].toLowerCase() });
        pick.addEventListener('input', () => { hex.textContent = pick.value.toUpperCase(); applyReading({ ...r, [key]: pick.value }); });
        pick.addEventListener('change', () => save({ [key]: pick.value }));
        return h('label', { class: 'rd-color', for: `rd-${key}` }, pick, hex, h('span', {}, label));
    };
    const reset = h('button', { class: 'btn small', type: 'button', onclick: async () => {
        if (await save({ reset: true })) {
            font.value = r.font; size.value = r.size; sizeNum.textContent = `${r.size} px`;
            for (const k of ['text', 'action', 'speech']) { const el = document.getElementById(`rd-${k}`); el.value = r[k].toLowerCase(); el.nextSibling.textContent = r[k]; }
        }
    } }, 'Back to the defaults');
    return h('section', { class: 'card' }, h('div', { class: 'lbl' }, 'Reading'),
        h('p', { class: 'muted small', style: 'margin:4px 0 0' }, 'How the story looks on every device you sign in on. The model never sees this.'),
        preview,
        h('div', { class: 'set-field' }, h('label', { class: 'lbl', for: 'rd-font' }, 'Typeface'), h('div', { class: 'set-ctl' }, font)),
        h('div', { class: 'set-field' }, h('label', { class: 'lbl', for: 'rd-size' }, 'Text size'), h('div', { class: 'set-ctl' }, size, sizeNum)),
        h('div', { class: 'set-field' }, h('div', { class: 'lbl' }, 'Colors'),
            color('text', 'Plain text (narration)'), color('action', '*Text in asterisks* (actions, shown in italics)'), color('speech', '\u201cText in quotes\u201d (speech)')),
        h('div', { class: 'set-ctl' }, reset, said));
}

// ---------- gate ----------
function gate(title, fields, button, onSubmit, extra = null) {
    const err = h('div', { class: 'err', role: 'alert' });
    const form = h('form', { onsubmit: async e => {
        e.preventDefault();
        err.textContent = '';
        try { await onSubmit(Object.fromEntries(new FormData(form))); } catch (x) { err.textContent = x.message; }
    } },
        h('h1', {}, title), extra,
        fields.map(([name, label, type, auto]) => h('div', { class: 'field' }, h('label', { for: `f-${name}` }, label), h('input', { id: `f-${name}`, name, type, autocomplete: auto, required: true }))),
        err, h('button', { class: 'btn gold', type: 'submit' }, button));
    show(h('div', { class: 'gate' }, form));
}
const signInPage = () => gate('Continuum', [['name', 'Name', 'text', 'username'], ['password', 'Password', 'password', 'current-password']], 'Sign in',
    async d => { await call('/api/login', { method: 'POST', json: d }); route(); });
const setupPage = () => gate('Welcome', [['code', 'Setup code', 'text', 'off'], ['name', 'Your name', 'text', 'username'], ['password', 'Password (10 or more characters)', 'password', 'new-password']], 'Make the admin account',
    async d => { await call('/api/setup', { method: 'POST', json: d }); route(); },
    h('p', { class: 'muted' }, 'The setup code is in the server\u2019s log. This account can add everyone else.'));

// ---------- stories ----------
const linkBtn = (href, text, cls = 'btn small') => h('a', { class: `${cls} linkbtn`, href }, text);

async function newStoryCard() {
    const lib = await call('/api/library');
    const { campaigns } = await call('/api/campaigns');
    const card = h('div', { class: 'card' }, h('div', { class: 'lbl' }, 'New story'));
    if (!lib.characters.length) { card.append(h('p', { class: 'muted', style: 'margin:0' }, me.admin ? 'No characters yet. Bring over your SillyTavern setup below.' : 'No characters yet. Ask the admin to bring some over.')); return card; }
    const out = h('div', { class: 'err', role: 'status' });
    const ch = h('select', { id: 'ns-char', class: 'select' }, lib.characters.map(c => h('option', { value: c.name }, c.name)));
    const gr = h('select', { id: 'ns-greet', class: 'select' });
    const about = h('p', { class: 'muted small', style: 'margin:0' });
    const fillGreetings = () => {
        const c = lib.characters.find(x => x.name === ch.value);
        gr.replaceChildren(...(c?.greetings ?? []).map((g, i) => h('option', { value: i }, `${i + 1}. ${g.slice(0, 70)}${g.length > 70 ? '…' : ''}`)));
        if (!c?.greetings?.length) gr.append(h('option', { value: 0 }, 'No greeting: you write first'));
        about.textContent = c?.about ?? '';
    };
    ch.addEventListener('change', fillGreetings);
    fillGreetings();
    const pe = h('select', { id: 'ns-persona', class: 'select' }, [...lib.personas].sort((a, b) => !!b.description - !!a.description).map(p => h('option', { value: p.id }, `${p.name}${p.description ? '' : ' (no description)'}`)));
    const ca = h('select', { id: 'ns-camp', class: 'select' }, h('option', { value: '' }, 'None: a plain chat'), campaigns.map(c => h('option', { value: c.id }, `${c.title} ${c.version}`)));
    card.append(
        h('div', { class: 'grid2' },
            h('div', { class: 'field' }, h('label', { for: 'ns-char' }, 'Character'), ch),
            h('div', { class: 'field' }, h('label', { for: 'ns-persona' }, 'You play'), pe),
            h('div', { class: 'field' }, h('label', { for: 'ns-camp' }, 'Campaign'), ca),
            h('div', { class: 'field' }, h('label', { for: 'ns-greet' }, 'Opening'), gr)),
        about, out,
        h('button', { class: 'btn gold', onclick: async e => {
            e.target.disabled = true;
            try { const { id } = await call('/api/chats', { method: 'POST', json: { character: ch.value, personaId: pe.value ? Number(pe.value) : null, campaignId: ca.value || null, greeting: Number(gr.value) || 0 } }); go(`#/chat/${id}`); }
            catch (x) { out.textContent = x.message; e.target.disabled = false; }
        } }, 'Start'));
    return card;
}

async function chatsPage() {
    const { chats } = await call('/api/chats');
    const list = h('div', { class: 'list' }, chats.length ? chats.map(c => h('a', { class: 'item', href: `#/chat/${c.id}` },
        h('div', { style: 'flex:1;min-width:0' }, h('div', { class: 't' }, c.title), h('div', { class: 's' }, [c.character, c.persona && `as ${c.persona}`, `${c.count} messages`, `changed ${dateOf(c.updated)}`].filter(Boolean).join(' · '))),
        h('span', { class: 'flip' }, icon('back', 16)))) : h('p', { class: 'muted' }, 'No stories yet. Start one, or import one below.'));

    const status = h('div', { class: 'err', role: 'status' });
    const file = h('input', { type: 'file', accept: '.jsonl', id: 'up', style: 'max-width:100%' });
    const upload = h('div', { class: 'card' }, h('div', { class: 'lbl' }, 'Import a chat file'),
        h('p', { class: 'muted', style: 'margin:0' }, 'A SillyTavern chat (.jsonl), with everything Continuum Next kept in it.'),
        h('label', { for: 'up', class: 'muted' }, 'Chat file'), file,
        h('button', { class: 'btn small', onclick: async () => {
            const f = file.files?.[0];
            if (!f) return;
            status.textContent = 'Importing…';
            try { const { id } = await call(`/api/import/upload?title=${encodeURIComponent(f.name.replace(/\.jsonl$/, ''))}`, { method: 'POST', raw: await f.text() }); go(`#/chat/${id}`); } catch (x) { status.textContent = x.message; }
        } }, 'Import'), status);

    const fromSt = h('div', { class: 'card' }, h('div', { class: 'lbl' }, 'From SillyTavern'), h('p', { class: 'muted', style: 'margin:0' }, 'Loading…'));
    if (me.admin) call('/api/import/sillytavern').then(({ available, users, chats: st }) => {
        if (!available) { fromSt.lastChild.textContent = 'This server has no SillyTavern folder set.'; return; }
        fromSt.lastChild.remove();
        const pick = h('select', { 'aria-label': 'SillyTavern user', class: 'select' }, users.map(u => h('option', { value: u, selected: u === 'default-user' }, u)));
        const out = h('span', { class: 'muted', role: 'status' });
        fromSt.append(h('p', { class: 'muted', style: 'margin:0' }, 'To play here, first bring over your setup: characters, personas, the model connections and their settings, the campaign library, and the shared world\u2019s history and news. Running it again updates them.'),
            h('div', { style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap' }, pick, h('button', { class: 'btn small gold', onclick: async e => {
                e.target.disabled = true; out.textContent = 'Bringing it over…';
                try { const r = await call('/api/import/sillytavern/setup', { method: 'POST', json: { stUser: pick.value } }); out.textContent = `Done: ${r.characters} characters, ${r.personas} personas, ${r.connections} model connections${r.keySet ? ' (with the key)' : ' (no key found)'}, ${r.files} library and world files${r.workflows ? `, ${r.workflows} picture workflows` : ''}.`; } catch (x) { out.textContent = x.message; }
                e.target.disabled = false;
            } }, 'Bring over my setup'), out),
            h('div', { class: 'lbl', style: 'margin-top:8px' }, 'Chats'));
        const byChar = new Map();
        for (const c of st) (byChar.get(c.character) ?? byChar.set(c.character, []).get(c.character)).push(c);
        for (const [ch, files] of byChar) fromSt.append(h('details', {}, h('summary', {}, `${ch} (${files.length})`),
            h('div', { class: 'list', style: 'margin-top:8px' }, files.slice(0, 30).map(c => h('div', { class: 'item' },
                h('div', { style: 'flex:1;min-width:0' }, h('div', { class: 't', style: 'font-size:13px;word-break:break-all' }, c.file), h('div', { class: 's' }, `${(c.size / 1e6).toFixed(1)} MB · changed ${dateOf(c.modified)}`)),
                h('button', { class: 'btn small', onclick: async e => {
                    e.target.disabled = true; e.target.textContent = 'Importing…';
                    try { const { id } = await call('/api/import/sillytavern', { method: 'POST', json: { path: c.path } }); go(`#/chat/${id}`); } catch (x) { e.target.textContent = x.message; }
                } }, 'Import a copy'))))));
    }).catch(x => { fromSt.lastChild.textContent = x.message; });

    show(h('div', { class: 'page' },
        // v0.99.92 (audit UI-201): the buttons wrap on a narrow phone instead of running off the screen.
        h('div', { class: 'top' }, h('h1', {}, 'Your stories'), h('div', { class: 'top-actions' },
            linkBtn('#/personas', 'Personas'),
            linkBtn('#/settings', 'Settings'),
            me.admin && linkBtn('#/users', 'Users'),
            h('button', { class: 'btn small signout', title: `Sign out ${me.name}`, onclick: async () => { await call('/api/logout', { method: 'POST' }); route(); } }, `Sign out ${me.name}`))),
        list, await newStoryCard().catch(x => h('p', { class: 'err' }, x.message)), upload, me.admin && fromSt));
}

// ---------- the Shoots app: plan, start, edit and score, post (the SillyTavern dashboard's Shoots screen) ----------
// The planner's draft and the edit panel's picks live here, so a redraw of the phone (a reply arriving) keeps them.
let plan = null;   // { key, draft, concepts, length }
let cut = null;    // { id, model }
const fanOpen = {}; // the fan app's open message and offer forms, by key (kept across redraws)
const videoPages = {}; // v0.99.53: a video's page as the server last gave it, by video id
// v0.99.29: Meet-this-fan drafts by fan, Auto-reply's count, and the last result line (kept across redraws).
const meets = {};
let autoN = 5, autoBusy = false, fanNote = null;
// v0.99.30: Skip ahead's choices and its result line on the phone's home screen.
const skipPick = { n: '1', unit: 'days', accept: true, deliver: true, reply: true, pay: true, videos: true, deals: true, promote: true, adId: '', budget: '', bank: '' };
let homeNote = null;
const SHOT_NAMES = { wide: 'Wide', medium: 'Medium', close: 'Close-up', pov: 'POV', selfie: 'Selfie', overhead: 'Overhead' };
const scoreWord = n => (n >= 80 ? 'Great' : n >= 60 ? 'Good' : n >= 40 ? 'Okay' : 'Rough');

function shootSummary(sh) {
    const l = sh.length ?? {};
    const bits = [sh.private ? 'private' : 'channel'];
    if (sh.beats?.length) bits.push(`${sh.beats.length} beat${sh.beats.length === 1 ? '' : 's'}`);
    if (sh.status === 'planned') { if (l.planned) bits.push(`~${l.planned} min`); } else bits.push(`${l.footage ?? 0} min filmed`, `cut ~${l.final ?? 0} min`);
    if (sh.cast?.length) bits.push(sh.cast.join(' & '));
    return bits.join(' · ');
}

function scoreBox(score, text) {
    return h('div', { class: `sd-score ${scoreWord(score).toLowerCase()}` }, h('b', {}, String(score)), h('span', {}, `/ 100 · ${scoreWord(score)}${text ? ` · ${text}` : ''}`));
}

// ---------- the GPS (v0.99.64) ----------
// What sort of place a pin is, for its color and the filter chips.
const GPS_KINDS = [
    ['food', 'Food & drink', /din|café|cafe|bakery|restaurant|diner|coffee|food|brew|kitchen/i, '#E8B86A'],
    ['night', 'Nightlife', /bar|club|music|pub|lounge|cinema|theat|hall|games|bowl/i, '#C2506E'],
    ['shop', 'Shops', /shop|boutique|store|market|books|record|gallery|tattoo|mall|outlet/i, '#8FB7E0'],
    ['well', 'Wellness', /gym|spa|salon|yoga|clinic|studio|fitness|park|beach|trail/i, '#7FC7A8'],
    ['stay', 'Stays & travel', /hotel|resort|transit|station|ferry|airport|parking|gas|garage/i, '#B89CD9'],
];
const gpsKind = p => (p.home ? 'home' : GPS_KINDS.find(k => k[2].test(`${p.kind} ${p.name}`))?.[0] ?? 'other');
const gpsColor = k => (k === 'home' ? '#F3D9A4' : GPS_KINDS.find(x => x[0] === k)?.[3] ?? '#A8968C');
let gpsFilter = 'all';
// v0.99.65: a personality the builder came back with, waiting to be read, edited and saved.
let personaDraft = null;
let stanceDraft = null;

function gpsScreen(a, sub, P) {
    const { bar, render, act, kv, busyForm } = P;
    const all = [...a.pins, ...a.elsewhere];
    if (sub?.startsWith('pin:')) {
        const p = all.find(x => x.id === sub.slice(4));
        if (!p) return h('div', { class: 'app-scr' }, bar('GPS', () => render('gps')), h('p', { class: 'muted' }, 'That place is gone.'));
        const go = h('div', { class: 'gps-go' });
        const card = h('div', { class: 'app-scr' }, bar(p.name, () => render('gps')),
            h('div', { class: 'gps-head' }, h('span', { class: 'gps-dot', style: `background:${gpsColor(gpsKind(p))}` }),
                h('div', {}, h('div', { class: 'gps-name' }, p.name), h('div', { class: 'small muted' }, [p.kind, p.district].filter(Boolean).join(' · ')))),
            p.price ? kv('Prices', `${p.price.text}${p.price.level && p.price.text !== p.price.level ? ` · ${p.price.level}` : ''}`) : kv('Prices', 'Not listed'),
            p.hours ? kv('Hours', `${p.hours}${p.open === true ? ' · open now' : p.open === false ? ' · closed now' : ''}`, p.open === false ? 'neg' : '') : null,
            p.here ? kv('You', 'are here') : null,
            p.people.length ? kv('There now', p.people.join(', ')) : null,
            p.detail ? h('p', { class: 'gps-detail' }, p.detail) : null,
            p.offers.length ? [h('div', { class: 'cap' }, p.price?.items > p.offers.length ? `Some prices (${p.price.items} on the list)` : 'Prices'), p.offers.map(o => kv(`${o.item}${o.note ? ` · ${o.note}` : ''}`, o.cents ? money(o.cents) : 'free'))] : null,
            p.here ? null : go);
        // How to get there, and who comes: asked of the server when the card opens.
        if (!p.here && act) {
            go.append(h('p', { class: 'muted small' }, 'Working out the trip…'));
            act({ kind: 'goOptions', to: p.id }).then(r => {
                if (r?.error || !r?.data) { fill(go, h('p', { class: 'err small' }, r?.error ?? 'No route from here.')); return; }
                const { choices, people } = r.data;
                if (!choices.length) { fill(go, h('p', { class: 'muted small' }, 'The map has no route from where you are.')); return; }
                const how = h('select', { name: 'by', class: 'select' }, choices.map((c, i) => h('option', { value: c.by, ...(i === (choices.length > 1 && choices[0].by === 'walk' && choices[0].minutes > 25 ? 1 : 0) ? { selected: true } : {}) },
                    `${c.label} · about ${c.minutes} min${c.cost ? ` · ${money(c.cost)}` : ''}`)));
                const who = people.map(x => h('label', { class: 'gps-who' }, h('input', { type: 'checkbox', name: 'with', value: x.id, checked: true }), x.name));
                const done = h('p', { class: 'small c-gold', role: 'status' });
                fill(go, h('div', { class: 'cap' }, 'Go there'),
                    busyForm('ph-go', [h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, 'How'), how),
                        people.length ? [h('div', { class: 'lbl' }, 'Who comes with you'), who] : null,
                        h('p', { class: 'small muted' }, 'This puts the trip in your message. It happens when you send it: everyone going moves there, and fares are paid.')], 'Go there',
                        async f => {
                            const r2 = await act({ kind: 'go', to: p.id, by: f.elements.by.value, with: [...f.querySelectorAll('input[name=with]:checked')].map(i => i.value) });
                            if (!r2?.error) done.textContent = 'Added to your message. Send it to go.';
                            return r2;
                        }), done);
            });
        }
        return card;
    }
    // The map: districts as soft circles, a pin per place, the player's district marked.
    const shown = all.filter(p => gpsFilter === 'all' || gpsKind(p) === gpsFilter);
    const onMap = shown.filter(p => p.x != null);
    const xs = [...a.districts.map(d => d.x), ...onMap.map(p => p.x)], ys = [...a.districts.map(d => d.y), ...onMap.map(p => p.y)];
    const S = 40, pad = 1.2;
    const minX = Math.min(...xs) - pad, maxX = Math.max(...xs) + pad, minY = Math.min(...ys) - pad, maxY = Math.max(...ys) + pad;
    // North is up: the layout's y grows northward.
    const X = x => (x - minX) * S, Y = y => (maxY - y) * S;
    const map = h('svg', { class: 'gps-map', viewBox: `0 0 ${Math.round((maxX - minX) * S)} ${Math.round((maxY - minY) * S)}`, role: 'img', 'aria-label': 'Map of the city' },
        a.districts.map(d => h('g', {}, h('circle', { cx: X(d.x), cy: Y(d.y), r: 26, class: 'gps-district' }),
            h('text', { x: X(d.x), y: Y(d.y) + 38, class: 'gps-label', 'text-anchor': 'middle' }, d.name))),
        a.here ? h('circle', { cx: X(a.here.x), cy: Y(a.here.y), r: 34, class: 'gps-here' }) : null,
        onMap.map(p => h('g', { class: 'gps-pin', tabindex: 0, role: 'button', 'aria-label': p.name, onclick: () => render('gps', `pin:${p.id}`), onkeydown: e => { if (e.key === 'Enter') render('gps', `pin:${p.id}`); } },
            h('circle', { cx: X(p.x), cy: Y(p.y), r: 14, class: 'gps-hit' }),
            h('circle', { cx: X(p.x), cy: Y(p.y), r: p.here ? 7 : 5, fill: gpsColor(gpsKind(p)), class: p.here ? 'gps-me' : '' }))));
    const chips = h('div', { class: 'chips gps-chips' }, [['all', 'All'], ['home', 'Homes'], ...GPS_KINDS.map(k => [k[0], k[1]])].filter(([k]) => k === 'all' || all.some(p => gpsKind(p) === k)).map(([k, t]) =>
        h('button', { type: 'button', class: `chip${gpsFilter === k ? ' on' : ''}`, onclick: () => { gpsFilter = k; render('gps'); } }, k !== 'all' ? h('span', { class: 'gps-dot', style: `background:${gpsColor(k)}` }) : null, t)));
    const byDistrict = new Map();
    for (const p of shown) (byDistrict.get(p.district || 'Elsewhere') ?? byDistrict.set(p.district || 'Elsewhere', []).get(p.district || 'Elsewhere')).push(p);
    return h('div', { class: 'app-scr' }, bar('GPS'),
        a.here?.place ? h('p', { class: 'small muted' }, `You are at ${a.here.place}. Tap a pin or a place below.`) : null,
        chips, h('div', { class: 'gps-wrap' }, map),
        [...byDistrict].map(([d, list]) => [h('div', { class: 'cap' }, d), list.map(p => h('button', { class: 'kv kv-btn', type: 'button', onclick: () => render('gps', `pin:${p.id}`) },
            h('span', {}, h('span', { class: 'gps-dot', style: `background:${gpsColor(gpsKind(p))}` }), ` ${p.name}${p.here ? ' · you are here' : ''}`), h('b', {}, p.price?.text ?? '')))]));
}

function shootsScreen(a, sub, P) {
    const { bar, render, act } = P;
    const err = h('div', { class: 'err small', role: 'alert' });
    // A button that asks the server; an error shows under the screen's buttons.
    const go = (label, action, cls = 'btn small') => h('button', { class: cls, type: 'button', disabled: !act || null, onclick: async e => {
        const b = e.currentTarget; b.disabled = true; err.textContent = '';
        const r = await act(action);
        if (r?.error) { err.textContent = r.error; b.disabled = false; }
    } }, label);
    const find = id => [a.onSet, ...a.planned, ...a.wrapped].find(x => x?.id === id);

    if (sub?.startsWith('plan:')) return planner(a, sub.slice(5), P);
    if (sub?.startsWith('edit:')) return editScreen(a, sub.slice(5), P);
    if (sub?.startsWith('post:')) return postScreen(a, sub.slice(5), P);
    if (sub?.startsWith('takes:')) {
        const sh = find(sub.slice(6));
        if (!sh) return h('div', { class: 'app-scr' }, bar('Takes', () => render('shoots')), h('p', { class: 'muted' }, 'That shoot is gone.'));
        return h('div', { class: 'app-scr' }, bar(sh.title, () => render('shoots')),
            sh.takes.length ? h('div', { class: 'rows' }, sh.takes.map(t => h('div', { class: `row${t.retake ? ' dim' : ''}` }, h('span', { class: 'av' }, String(t.n)),
                h('div', { class: 'grow' }, h('div', { class: 'nm' }, `${t.minutes} min${t.retake ? ' · retake (left out)' : t.open ? ' · rolling' : ''}`, h('span', { class: 'muted' }, ` · ${t.when}`)),
                    h('div', { class: 'tx' }, [t.beats.length ? `beats ${t.beats.join(', ')}` : '', t.shots.join(', ')].filter(Boolean).join(' · ')))))) : h('p', { class: 'muted' }, 'No takes: the camera never rolled.'),
            sh.beats.length ? h('div', { class: 'sd-tags' }, sh.beats.map(b => h('span', { class: `sd-tag ${b.filmed ? 'ok' : 'miss'}`, title: b.text }, `${b.n} ${b.filmed ? '✓' : '—'}`)), h('span', { class: 'muted small' }, 'beats filmed')) : null,
            sh.marks.length ? h('p', { class: 'muted small' }, `Marked moments: ${sh.marks.map(m => `${m.when} (beat ${m.beat}${m.note && !/^beat \d+$/.test(m.note) ? `, ${m.note}` : ''})`).join('; ')}`) : null,
            h('p', { class: 'muted small' }, `Footage ${sh.length.footage} min · likely final cut ~${sh.length.final} min${sh.length.planned ? ` (planned ~${sh.length.planned})` : ''}.`));
    }

    const card = (sh, kind) => {
        const em = sh.edit;
        const state = kind === 'active' ? (sh.rolling ? '● REC' : 'on set') : kind === 'planned' ? 'planned' : em?.posted ? 'posted' : em?.done ? 'edited' : 'filmed';
        const btns = kind === 'active'
            ? [h('button', { class: 'btn small', type: 'button', onclick: () => render('shoots', `plan:${sh.id}`) }, 'Edit the plan'), h('span', { class: 'muted small' }, 'The director bar is above your message box.')]
            : kind === 'planned'
                ? [go('▶ Start', { kind: 'shootStart', shoot: sh.id }, 'btn small gold'), h('button', { class: 'btn small', type: 'button', onclick: () => render('shoots', `plan:${sh.id}`) }, 'Edit'),
                    go('Pitch it', { kind: 'shootPitch', shoot: sh.id }), h('button', { class: 'btn small', type: 'button', disabled: !act || null, onclick: async e => { if (!confirm('Drop this plan? Nothing filmed is lost.')) return; e.currentTarget.disabled = true; const r = await act({ kind: 'shootDrop', shoot: sh.id }); if (r?.error) err.textContent = r.error; } }, 'Drop')]
                : [em && !em.posted ? h('button', { class: `btn small${em.done ? '' : ' gold'}`, type: 'button', onclick: () => render('shoots', `edit:${sh.id}`) }, em.done ? 'Re-edit' : 'Edit & score') : null,
                    sh.post && em?.done ? h('button', { class: 'btn small gold', type: 'button', onclick: () => render('shoots', `post:${sh.id}`) }, 'Post') : null,
                    h('button', { class: 'btn small', type: 'button', onclick: () => render('shoots', `takes:${sh.id}`) }, 'Takes')];
        return h('div', { class: 'sd-card' },
            h('div', { class: 'nm' }, sh.title, h('span', { class: `muted${sh.rolling ? ' rec' : ''}` }, ` · ${state}`)),
            h('div', { class: 'tx muted' }, shootSummary(sh)),
            sh.idea ? h('div', { class: 'tx' }, sh.idea) : null,
            kind === 'active' && sh.beats.length ? h('div', { class: 'tx muted' }, `Beat ${sh.beats.findIndex(b => b.now) + 1} of ${sh.beats.length}`) : null,
            em?.done ? scoreBox(em.done.score, em.posted ? `posted on ${em.posted.outlet}, ${em.posted.price}` : `${em.done.final} min cut by ${em.done.by}`) : null,
            h('div', { class: 'ph-row' }, btns));
    };
    const section = (label, list, kind) => (list.length ? [h('div', { class: 'cap' }, label), list.map(sh => card(sh, kind))] : null);
    return h('div', { class: 'app-scr' }, bar('Shoots'),
        h('div', { class: 'sd-card lead' }, h('div', { class: 'nm' }, 'Plan a video'),
            h('div', { class: 'tx muted' }, `Plan it yourself beat by beat, or let ${a.partner ?? 'them'} pitch: a plan anyone describes in the story is saved too.`),
            h('div', { class: 'ph-row' }, h('button', { class: 'btn small gold', type: 'button', disabled: !act || null, onclick: () => render('shoots', 'plan:') }, 'New plan'), go(`Ask ${a.partner ?? 'them'} for an idea`, { kind: 'shootPitch' }))),
        err,
        a.ready.length ? [h('div', { class: 'cap' }, 'Ready to post'), a.ready.map(p => h('div', { class: 'sd-card' }, h('div', { class: 'nm' }, p.title, h('span', { class: 'muted' }, ` · ${p.stage === 'ready' ? 'finished' : p.stage}`)),
            h('div', { class: 'tx muted' }, 'Made in the story; not posted anywhere yet.'), p.post ? h('div', { class: 'ph-row' }, h('button', { class: 'btn small gold', type: 'button', onclick: () => render('shoots', `post:${p.id}`) }, 'Post')) : null))] : null,
        a.onSet ? section('On set', [a.onSet], 'active') : null,
        section('Planned', a.planned, 'planned'),
        section('Filmed', a.wrapped, 'wrapped'),
        !a.count && !a.ready.length ? h('p', { class: 'muted' }, 'No shoots yet.') : null);
}

function planner(a, id, P) {
    const { bar, render, act } = P;
    const key = id || 'new';
    const back = () => { plan = null; render('shoots'); };
    if (plan?.key !== key) {
        plan = { key, loading: true };
        act?.({ kind: 'shootDraft', ...(id ? { shoot: id } : {}) }).then(r => { if (plan?.key !== key) return; plan = r?.data ? { key, ...r.data } : { key, error: r?.error ?? 'Could not open the plan.' }; render('shoots', `plan:${id}`); });
        return h('div', { class: 'app-scr' }, bar(id ? 'Edit the plan' : 'New plan', back), h('p', { class: 'muted' }, 'Opening…'));
    }
    if (plan.loading) return h('div', { class: 'app-scr' }, bar(id ? 'Edit the plan' : 'New plan', back), h('p', { class: 'muted' }, 'Opening…'));
    if (plan.error) return h('div', { class: 'app-scr' }, bar('Plan', back), h('p', { class: 'err' }, plan.error));
    const d = plan.draft;
    const redraw = () => render('shoots', `plan:${id}`);
    const err = h('div', { class: 'err small', role: 'alert' });
    const total = h('div', { class: 'sd-len muted small', 'aria-live': 'polite' });
    const paintTotal = l => { fill(total, !l?.planned ? 'Add beats or a target length to see how long the video runs.' : [`Planned ~${l.planned} min`, l.sum != null && l.target ? ` · beats add up to ~${l.sum} min` : '', ` · likely final cut ~${l.final} min`, l.note ? h('div', { class: 'c-warm' }, l.note) : null]); };
    paintTotal(plan.length);
    let timer = null;
    const relength = () => { clearTimeout(timer); timer = setTimeout(async () => { const r = await act?.({ kind: 'shootLength', draft: d }); if (r?.data) { plan.length = r.data.length; paintTotal(plan.length); } }, 350); };
    const field = (label, el) => h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, label), el);
    const input = (k, attrs = {}) => h('input', { class: 'ph-input', value: d[k] ?? '', autocomplete: 'off', ...attrs, oninput: e => { d[k] = e.target.value; if (k === 'length') relength(); } });
    const area = (k, attrs = {}) => h('textarea', { class: 'ph-input', rows: 2, ...attrs, oninput: e => { d[k] = e.target.value; } }, d[k] ?? '');
    // v0.99.68: an option with a third entry goes under that heading.
    const select = (options, value, on, attrs = {}) => {
        const opt = ([v, t]) => h('option', { value: v, ...(String(v) === String(value ?? '') ? { selected: true } : {}) }, t);
        const kids = [];
        for (const o of options) {
            if (!o[2]) { kids.push(opt(o)); continue; }
            const last = kids.at(-1);
            if (last?.tagName === 'OPTGROUP' && last.label === o[2]) last.append(opt(o));
            else kids.push(h('optgroup', { label: o[2] }, opt(o)));
        }
        return h('select', { class: 'select', ...attrs, onchange: e => on(e.target.value) }, kids);
    };
    const beats = d.beats.map((b, i) => h('li', { class: 'sd-beat' },
        h('textarea', { class: 'ph-input', rows: 2, maxlength: 300, placeholder: 'What happens in this beat', 'aria-label': `Beat ${i + 1}`, oninput: e => { b.text = e.target.value; relength(); } }, b.text),
        h('div', { class: 'ph-row' },
            h('input', { class: 'ph-input sd-min', type: 'number', min: 0.5, max: 120, step: 0.5, inputmode: 'decimal', placeholder: 'min', value: b.minutes ?? '', 'aria-label': `Minutes for beat ${i + 1}`, oninput: e => { b.minutes = e.target.value; relength(); } }),
            select([['', 'Any framing'], ...a.shots.map(o => [o.id, o.label])], b.angle, v => { b.angle = v; }, { 'aria-label': `Framing for beat ${i + 1}` }),
            h('button', { class: 'round sm', type: 'button', disabled: i === 0 || null, 'aria-label': `Move beat ${i + 1} up`, onclick: () => { [d.beats[i - 1], d.beats[i]] = [d.beats[i], d.beats[i - 1]]; redraw(); } }, icon('up', 16)),
            h('button', { class: 'round sm', type: 'button', disabled: i === d.beats.length - 1 || null, 'aria-label': `Move beat ${i + 1} down`, onclick: () => { [d.beats[i + 1], d.beats[i]] = [d.beats[i], d.beats[i + 1]]; redraw(); } }, icon('down', 16)),
            h('button', { class: 'round sm', type: 'button', 'aria-label': `Remove beat ${i + 1}`, onclick: () => { d.beats.splice(i, 1); relength(); redraw(); } }, '×'))));
    const people = a.people.filter(p => p.here || d.roles[p.id]);
    const away = a.people.filter(p => !p.here && !d.roles[p.id]);
    const save = start => async e => {
        const b = e.currentTarget; b.disabled = true; err.textContent = '';
        const r = await act({ kind: 'shootPlan', draft: d, start }, { to: { id: 'shoots', sub: null } });
        if (r?.error) { err.textContent = r.error; b.disabled = false; return; }
        plan = null;
        if (start) document.body.classList.remove('phone-open');
    };
    const onSetOther = a.onSet && a.onSet.id !== d.id;
    return h('div', { class: 'app-scr sd-plan' }, bar(d.id ? 'Edit the plan' : 'New plan', back),
        a.concepts && plan.concepts?.length ? field('Start from', select([['', d.concept ? 'My own plan' : 'My own plan (or pick a kind of video)'], ...plan.concepts.map(c => [c.id, `${c.name}${c.cast !== 2 ? ` (${c.cast === 1 ? 'solo' : `${c.cast} people`})` : ''}${c.length ? ` · ~${c.length} min` : ''}`, c.group])], d.concept, async v => {
            if (d.beats.some(b => String(b.text).trim()) && v && !confirm('Replace your beats with this kind of video\'s?')) return redraw();
            const r = await act({ kind: 'shootConcept', draft: d, concept: v });
            if (r?.data) { plan = { key: plan.key, ...r.data }; redraw(); }
        })) : null,
        field('Title', input('title', { maxlength: 120, placeholder: 'What is this video called?' })),
        h('div', { class: 'ph-two' }, field('For', select([['channel', 'The channel'], ['private', 'Just for us (private)']], d.private ? 'private' : 'channel', v => { d.private = v === 'private'; })),
            field('Length (min)', input('length', { type: 'number', min: 1, max: 240, inputmode: 'numeric', placeholder: 'optional' }))),
        field('Idea', area('idea', { maxlength: 400, placeholder: 'The concept in a line or two' })),
        h('div', { class: 'ph-two' }, field('Where', select([['', 'Decide later'], ...a.rooms.map(r => [r.id, r.name])], d.room, v => { d.room = v; })),
            field('Wardrobe', input('wardrobe', { maxlength: 300, placeholder: 'What they wear' }))),
        field('Props', input('props', { maxlength: 300, list: 'sd-props', placeholder: 'What is on set' })),
        h('datalist', { id: 'sd-props' }, a.props.map(n => h('option', { value: n }))),
        h('div', { class: 'cap' }, 'Beats'),
        h('p', { class: 'muted small' }, 'The scenes in order. A beat with no minutes counts as 3. Framing is a suggestion for whoever holds the camera.'),
        beats.length ? h('ol', { class: 'sd-beats' }, beats) : null,
        h('div', { class: 'ph-row' }, h('button', { class: 'btn small', type: 'button', onclick: () => { d.beats.push({ text: '', minutes: '', angle: '' }); redraw(); setTimeout(() => [...document.querySelectorAll('.sd-beat textarea')].at(-1)?.focus(), 0); } }, '+ Add a beat')),
        total,
        h('div', { class: 'cap' }, 'Who is in it'),
        h('p', { class: 'muted small' }, 'Helping means crew: they hold a camera or the lights and stay out of frame unless asked.'),
        people.map(p => field(`${p.name}${p.me ? ' (you)' : ''}${p.here ? '' : ' (not here)'}`, select([['cast', 'In it'], ['crew', 'Helping (crew)'], ['', 'Not part of it']], d.roles[p.id] ?? '', v => { d.roles[p.id] = v; }))),
        away.length ? field('Add someone who is not here', select([['', 'Choose…'], ...away.map(p => [p.id, p.name])], '', v => { if (v) { d.roles[v] = 'cast'; redraw(); } })) : null,
        err,
        h('div', { class: 'ph-row sd-actions' },
            h('button', { class: 'btn small gold', type: 'button', disabled: !act || null, onclick: save(false) }, 'Save'),
            d.id && a.onSet?.id === d.id ? null : h('button', { class: 'btn small gold', type: 'button', disabled: !act || onSetOther || null, title: onSetOther ? 'Wrap the shoot on set first' : 'Save it and put it on set', onclick: save(true) }, '▶ Save & start'),
            h('button', { class: 'btn small', type: 'button', disabled: !act || null, title: 'Put the idea in your message, so it comes up in the story', onclick: async e => { e.currentTarget.disabled = true; const r = await act({ kind: 'shootPitch', draft: d }); if (r?.error) err.textContent = r.error; else document.body.classList.remove('phone-open'); } }, 'Pitch')));
}

function editScreen(a, id, P) {
    const { bar, render, act } = P;
    const sh = a.wrapped.find(x => x.id === id);
    if (cut?.id !== id) cut = { id, model: sh?.edit ?? null };
    const m = cut.model;
    const back = () => { cut = null; render('shoots'); };
    if (!m) return h('div', { class: 'app-scr' }, bar('Edit', back), h('p', { class: 'muted' }, 'Only a filmed shoot can be edited.'));
    const err = h('div', { class: 'err small', role: 'alert' });
    const repick = async (by, thumb) => {
        const r = await act({ kind: 'shootEditPreview', shoot: id, by, thumb });
        if (r?.data) { cut = { id, model: r.data }; render('shoots', `edit:${id}`); } else err.textContent = r?.error ?? '';
    };
    const select = (label, options, value, on) => h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, label),
        h('select', { class: 'select', onchange: e => on(e.target.value) }, options.map(([v, t]) => h('option', { value: v, ...(String(v) === String(value ?? '') ? { selected: true } : {}) }, t))));
    return h('div', { class: 'app-scr' }, bar(m.title, back),
        h('div', { class: 'ph-two' },
            select('Who edits', m.editors.map(e => [e.id, `${e.first}${e.me ? ' (you)' : ''} · editing ${e.skill}`]), m.by, v => repick(v, m.thumb ?? '')),
            select('Thumbnail', [['', m.marks.length ? 'Pick one later' : 'No marked moments'], ...m.marks.map(x => [x.n, x.label])], m.thumb ?? '', v => repick(m.by, v))),
        scoreBox(m.score, `a ~${m.final} min cut · about ${m.editTime} of editing`),
        h('ul', { class: 'sd-parts' }, m.parts.map(p => {
            const r = p.points / p.max;
            return h('li', { class: `sd-part${r >= 0.999 ? ' full' : r < 0.6 ? ' low' : ''}` }, h('span', {}, p.label), h('b', {}, `${Math.round(p.points)} / ${p.max}`),
                h('span', { class: 'bar', 'aria-hidden': 'true' }, h('div', { style: `width:${Math.round(r * 100)}%` })), p.tip ? h('span', { class: 'muted small' }, p.tip) : null);
        })),
        err,
        h('div', { class: 'ph-row' }, h('button', { class: 'btn small gold', type: 'button', disabled: !act || !m.usable || null, onclick: async e => {
            e.currentTarget.disabled = true; err.textContent = '';
            const b = e.currentTarget;
            cut = null;
            const r = await act({ kind: 'shootEdit', shoot: id, by: m.by, thumb: m.thumb ?? '' }, { to: x => ({ id: 'shoots', sub: x.overview?.phone?.apps?.find(y => y.id === 'shoots')?.wrapped?.find(y => y.id === id)?.post ? `post:${id}` : null }) });
            if (r?.error) { cut = { id, model: m }; err.textContent = r.error; b.disabled = false; }
        } }, m.done ? 'Edit it again' : 'Edit it')),
        h('p', { class: 'muted small' }, 'The score sets how good the video is, which is what the audience reacts to. Editing adds a line to your message, so the story knows it happened.'));
}

function postScreen(a, id, P) {
    const { bar, render, act } = P;
    const item = a.wrapped.find(x => x.id === id) ?? a.ready.find(x => x.id === id);
    const m = item?.post;
    const back = () => render('shoots');
    if (!m) return h('div', { class: 'app-scr' }, bar('Post', back), h('p', { class: 'muted' }, 'This video cannot be posted.'));
    if (!m.outlets.length) return h('div', { class: 'app-scr' }, bar(m.title, back), h('p', { class: 'muted' }, 'No platform is registered yet. Sign up for one in the story first.'));
    const err = h('div', { class: 'err small', role: 'alert' });
    const f = { outlet: m.outlets[0].id, access: 'ppv' };
    const priceBox = h('div');
    const paintPrice = () => {
        const o = m.outlets.find(x => x.id === f.outlet) ?? m.outlets[0];
        fill(priceBox, f.access === 'subscribers' ? null : [h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, 'Price ($)'),
            h('input', { class: 'ph-input', name: 'price', inputmode: 'decimal', autocomplete: 'off', placeholder: o.unchosen || !o.price ? 'not chosen yet' : (o.price / 100).toFixed(2) })),
            o.unchosen ? h('p', { class: 'muted small' }, `You have not settled a ${o.name} video price yet: type the one you agreed on.`) : null]);
        access.hidden = !o.subs;
    };
    const access = h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, 'Sold as'), h('select', { class: 'select', onchange: e => { f.access = e.target.value; paintPrice(); } },
        h('option', { value: 'ppv' }, 'Pay per view'), h('option', { value: 'subscribers' }, 'For subscribers')));
    const title = h('input', { class: 'ph-input', maxlength: 120, autocomplete: 'off', placeholder: m.title });
    const form = h('div', {},
        h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, 'Title'), title),
        h('div', { class: 'ph-two' }, h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, 'Where'), h('select', { class: 'select', onchange: e => { f.outlet = e.target.value; paintPrice(); } }, m.outlets.map(o => h('option', { value: o.id }, o.name)))), access),
        priceBox);
    paintPrice();
    return h('div', { class: 'app-scr' }, bar(m.title, back), form,
        m.edited ? null : h('p', { class: 'muted small' }, 'Not edited yet: it goes up as raw footage, at an ordinary quality.'),
        err,
        h('div', { class: 'ph-row' }, h('button', { class: 'btn small gold', type: 'button', disabled: !act || null, onclick: async e => {
            e.currentTarget.disabled = true; err.textContent = '';
            const b = e.currentTarget;
            const r = await act({ kind: 'shootPost', shoot: id, outlet: f.outlet, access: f.access, price: priceBox.querySelector('input')?.value ?? '', title: title.value }, { to: { id: 'shoots', sub: null } });
            if (r?.error) { err.textContent = r.error; b.disabled = false; }
        } }, 'Post it')),
        h('p', { class: 'muted small' }, 'Posting starts the audience\'s reaction: views, follows and sales over the next days. It adds a line to your message too.'));
}

// ---------- the phone ----------
const APP_LOOK = {
    fans: { icon: 'diamond', bg: 'linear-gradient(160deg,#C2506E,#7E2A44)' }, texts: { icon: 'chat', bg: 'linear-gradient(160deg,#F0C77E,#B98236)', ink: '#2A1A10' },
    bank: { icon: 'bank', bg: 'linear-gradient(160deg,#5F8F86,#2F574F)' }, calendar: { bg: '#EFE4D8' }, people: { icon: 'people', bg: 'linear-gradient(160deg,#8A6A9E,#4E3A62)' },
    map: { icon: 'map', bg: 'linear-gradient(160deg,#5E7EA0,#2F4766)' }, shoots: { icon: 'camera', bg: 'linear-gradient(160deg,#6E5E52,#3E332B)' },
    story: { icon: 'book', bg: 'linear-gradient(160deg,#B8865A,#6E4A2E)' },
    gps: { icon: 'pin', bg: 'linear-gradient(160deg,#4FA39A,#1F5C57)' },
};
function appIcon(a, size = 60) {
    const look = APP_LOOK[a.id] ?? { icon: 'more', bg: '#3A2E32' };
    const ic = h('span', { class: 'ic', style: `width:${size}px;height:${size}px;border-radius:${Math.round(size * 0.3)}px;background:${look.bg};color:${look.ink ?? '#fff'}` });
    if (a.id === 'calendar') ic.append(h('span', { class: 'cal-wd' }, a.weekday ?? ''), h('span', { class: 'cal-d' }, String(Number(a.day ?? 0))));
    else ic.append(icon(look.icon, Math.round(size * 0.43)));
    return ic;
}

/** The phone: a home screen and one screen per app. `onAway` puts it away (on a small screen). */
// Which phone screen is open, kept while the phone is redrawn after a change.
let phoneAt = { id: null, sub: null };

/**
 * The player's phone. `act(action)` asks the server to do something (pay, text, answer a fan) and
 * resolves to its answer; the page then redraws the phone with the new world.
 */
function phonePanel(o, { onAway = null, owner = '', act = null } = {}) {
    const root = h('div', { class: 'phone-in' });
    const apps = o?.phone?.apps ?? [];
    const scene = o?.scene;
    const journal = o?.phone?.kind === 'journal';
    root.classList.toggle('journal', journal);
    const render = (id = null, sub = null) => {
        const a = id === 'skip' ? { id: 'skip' } : apps.find(x => x.id === id);
        const same = phoneAt.id === (a ? id : null) && phoneAt.sub === (a ? sub : null);
        phoneAt = a ? { id, sub } : { id: null, sub: null };
        const top = root.scrollTop;
        fill(root, h('div', { class: 'grab', 'aria-hidden': 'true' }), a ? (a.id === 'skip' ? skipScreen() : appScreen(a, sub)) : home());
        root.scrollTop = same ? top : 0;
    };
    // One small form: its fields, a button, and the server's answer shown under it.
    const busyForm = (cls, fields, label, run) => {
        const err = h('div', { class: 'err small', role: 'alert' });
        const btn = h('button', { class: 'btn small gold', type: 'submit' }, label);
        const f = h('form', { class: `ph-form ${cls}` }, fields, h('div', { class: 'ph-row end' }, btn), err);
        f.addEventListener('submit', async e => {
            e.preventDefault();
            if (!act || btn.disabled) return;
            btn.disabled = true; err.textContent = '';
            const r = await run(f);
            if (r?.error) { err.textContent = r.error; btn.disabled = false; }
        });
        return f;
    };
    const dollarsIn = (name, label, value = '') => h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, label),
        h('input', { name, inputmode: 'decimal', autocomplete: 'off', value: value === '' ? '' : (value / 100).toFixed(2) }));
    const pick = (name, label, options, value) => h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, label),
        h('select', { name, class: 'select' }, options.map(([v, t]) => h('option', { value: v, ...(v === value ? { selected: true } : {}) }, t))));
    const cents = f => Math.round(parseFloat(String(f.value ?? '').replace(/[$,\s]/g, '')) * 100);
    const quick = (label, action, cls = 'btn small') => h('button', { class: cls, type: 'button', onclick: async e => { if (!act) return; e.currentTarget.disabled = true; await act(action); } }, label);
    const replyBox = (placeholder, make) => busyForm('ph-reply', h('input', { name: 'text', class: 'ph-input', placeholder, autocomplete: 'off', 'aria-label': placeholder }), 'Send', f => act(make(f.elements.text.value)));
    const bar = (title, back = () => render()) => h('div', { class: 'app-bar' },
        h('button', { class: 'ghost', type: 'button', onclick: back }, icon('back', 16), 'Back'), h('div', { class: 'app-title' }, title));
    const kv = (k, v, cls = '') => h('div', { class: `kv ${cls}` }, h('span', {}, k), h('b', {}, v));

    function home() {
        const fans = apps.find(x => x.id === 'fans');
        const top = fans?.inbox?.find(m => m.open) ?? fans?.inbox?.find(m => !m.read);
        const needs = o?.needs?.items?.[0];
        const kids = [h('div', { class: 'ph-head' },
            h('div', {}, h('div', { class: 'ph-sub' }, `${first(owner || o?.phone?.owner)}'s ${journal ? 'journal' : 'phone'} · ${scene?.date ?? ''}`), h('div', { class: 'ph-time' }, (scene?.time ?? '').replace(/\s?[AP]M$/i, ''))),
            onAway && h('button', { class: 'round', type: 'button', onclick: onAway, 'aria-label': journal ? 'Close the journal' : 'Put the phone away' }, icon('down')))];
        const note = homeNote; homeNote = null;
        if (note) kids.push(h('div', { class: 'notif', role: 'status' }, h('span', { class: 'grow' }, h('span', { class: 'n-x' }, note))));
        // v0.99.30: what came in during the last jump of the clock.
        if (o?.away?.lines?.length) kids.push(h('button', { class: 'notif', type: 'button', onclick: () => render('fans', 'messages') },
            h('span', { class: 'grow' }, h('span', { class: 'n-t' }, h('span', {}, 'While you were away'), h('span', { class: 'muted' }, `${o.away.from} – ${o.away.to}`)), o.away.lines.map(l => h('span', { class: 'n-x' }, l)))));
        if (top) kids.push(h('button', { class: 'notif', type: 'button', onclick: () => render('fans', top.request ? 'requests' : 'messages') },
            appIcon(fans, 38), h('span', { class: 'grow' }, h('span', { class: 'n-t' }, h('span', {}, `${fans.name} · ${top.user}`), h('span', { class: 'muted' }, top.when)), h('span', { class: 'n-x' }, top.request ?? top.text))));
        else if (needs) kids.push(h('div', { class: 'notif' }, h('span', { class: 'grow' }, h('span', { class: 'n-t' }, needs.text), needs.detail && h('span', { class: 'n-x' }, needs.detail))));
        const w = [];
        if (o?.next) w.push(h('div', { class: 'w' }, h('div', { class: 'cap' }, o.next.sameDay ? 'Today' : o.next.date), h('div', { class: 'w-big' }, o.next.at), h('div', { class: 'w-sm' }, o.next.title)));
        if (o?.objective) w.push(h('div', { class: 'w' }, h('div', { class: 'cap' }, `${o.objective.title}${o.objective.dueText ? ` · ${o.objective.dueText}` : ''}`), h('div', { class: 'w-big' }, money(o.objective.onHand ?? 0)),
            h('div', { class: 'bar' }, h('div', { style: `width:${Math.max(0, Math.min(100, o.objective.pct ?? 0))}%` })), h('div', { class: 'w-sm' }, `of ${money(o.objective.owed ?? 0)}`)));
        if (w.length) kids.push(h('div', { class: 'widgets' }, w));
        kids.push(h('div', { class: 'grid-apps' }, apps.map(a => h('button', { class: 'app', type: 'button', onclick: () => render(a.id) }, appIcon(a), h('span', {}, a.name), a.badge ? h('span', { class: 'badge' }, a.badge) : null))));
        if (!apps.length) kids.push(h('p', { class: 'muted' }, `Nothing ${journal ? 'in this journal' : 'on this phone'} yet.`));
        if (act) kids.push(h('div', { class: 'ph-row end' }, h('button', { class: 'btn small', type: 'button', title: 'Move the story clock ahead and do the minimum on the fan page along the way', onclick: () => render('skip') }, 'Skip ahead…')));
        return h('div', { class: 'ph-home' }, kids);
    }

    // v0.99.30: Skip ahead, for testing: the clock moves, and the fan page gets the minimum done.
    function skipScreen() {
        const check = (k, label) => h('label', { class: 'ph-check' }, h('input', { type: 'checkbox', ...(skipPick[k] ? { checked: true } : {}), onchange: e => { skipPick[k] = e.target.checked; } }), h('span', {}, label));
        const err = h('div', { class: 'err small', role: 'alert' });
        // v0.99.67: marketing the new videos while skipping.
        const mk = o?.phone?.market ?? null;
        const budgetBox = h('label', { class: 'ph-field', ...(skipPick.adId ? {} : { hidden: true }) }, h('span', { class: 'lbl' }, `Ad budget for the whole skip${mk?.pays ? ` (from ${mk.pays.name})` : ''}`),
            h('input', { class: 'ph-input', inputmode: 'decimal', placeholder: '$300', value: skipPick.budget, oninput: e => { skipPick.budget = e.target.value; } }));
        const adPick = mk?.ads.length ? h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, 'Paid ad on each new video'),
            h('select', { class: 'select', onchange: e => { skipPick.adId = e.target.value; budgetBox.hidden = !e.target.value; } },
                [['', 'No paid ads'], ...mk.ads.map(a => [a.id, `${a.name} · ${money(a.cents)}${a.note ? ` (${a.note})` : ''}`])].map(([v, l]) => h('option', { value: v, ...(v === skipPick.adId ? { selected: true } : {}) }, l)))) : null;
        const amount = h('input', { class: 'ph-input', inputmode: 'numeric', value: skipPick.n, 'aria-label': 'How long', oninput: e => { skipPick.n = e.target.value; } });
        const unit = h('select', { class: 'select', 'aria-label': 'Unit', onchange: e => { skipPick.unit = e.target.value; } }, [['hours', 'hours'], ['days', 'days']].map(([v, l]) => h('option', { value: v, ...(v === skipPick.unit ? { selected: true } : {}) }, l)));
        const go = h('button', { class: 'btn small gold', type: 'button', onclick: async e => {
            const b = e.currentTarget;
            const n = Number(String(skipPick.n).replace(',', '.'));
            if (!(n > 0)) { err.textContent = 'How long?'; return; }
            const ad = mk?.ads.find(x => x.id === skipPick.adId);
            if (ad && !(Number(String(skipPick.budget).replace(/[$,\s]/g, '')) * 100 >= ad.cents)) { err.textContent = `Set a budget of at least ${money(ad.cents)} for ${ad.name}, or pick No paid ads.`; return; }
            b.disabled = true; err.textContent = ''; b.textContent = 'Skipping…';
            const r = await act({ kind: 'skipAhead', minutes: Math.round(n * (skipPick.unit === 'days' ? 1440 : 60)), accept: skipPick.accept, deliver: skipPick.deliver, reply: skipPick.reply, pay: skipPick.pay, videos: skipPick.videos, deals: skipPick.deals,
                promote: !!(mk?.sites.length && skipPick.promote), adId: mk && skipPick.adId ? skipPick.adId : '', adBudgetCents: Math.round(Number(String(skipPick.budget).replace(/[$,\s]/g, '')) * 100) || 0,
                bank: Math.max(0, Math.min(40, Math.round(Number(skipPick.bank) || 0))) },
                { to: x => { homeNote = x.note ?? null; return { id: null, sub: null }; } });
            if (r?.error) { err.textContent = r.error; b.disabled = false; b.textContent = 'Skip ahead'; }
        } }, 'Skip ahead');
        return h('div', { class: 'app-scr' }, bar('Skip ahead'),
            h('p', { class: 'muted small' }, 'For testing: moves the story clock ahead now. On the way it stops at each booked call or meetup and at least once a day.'),
            h('div', { class: 'ph-two' }, amount, unit),
            check('accept', 'Accept new fan requests (not from fans who wrote something creepy)'),
            check('deliver', 'Send what is made, and hold calls and meetups at their time, kept brief'),
            check('reply', 'Answer comments (about 10 a week skipped) and waiting private messages at the end (one model call per 10)'),
            check('pay', 'Pay what comes due (the minimum, from the account with the most money)'),
            check('videos', 'Film and post the videos on your posting schedule (one model call picks what each is about; set the schedule in the channel app)'),
            check('deals', 'Say yes to cash sponsorships and post the sponsored video before it is due (store-credit deals, like a shopping spree, are left for you)'),
            // v0.99.82: film extra videos ahead, kept back to go up on the posting schedule later.
            h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, 'Also film extra videos to bank (0–40): finished but not posted; at each posting time after that, the next banked one goes up by itself'),
                h('input', { class: 'ph-input', inputmode: 'numeric', value: skipPick.bank, placeholder: '0', oninput: e => { skipPick.bank = e.target.value; } })),
            mk?.sites.length ? check('promote', `Promote each new video on our accounts (${mk.sites.join(', ')}), keeping each site's weekly limit`) : null,
            adPick, adPick ? budgetBox : null,
            h('div', { class: 'ph-row end' }, go), err,
            h('p', { class: 'muted small' }, 'A summary goes into your message box so the story knows what happened, including that each meetup stayed a simple paid meetup. Send it with whatever happens next.'));
    }

    // v0.99.44: the posting schedule: how many videos a week, on which days, by when, with whom.
    const WEEK = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
    const SPREAD = { 1: ['wed'], 2: ['tue', 'fri'], 3: ['mon', 'wed', 'fri'], 4: ['mon', 'tue', 'thu', 'sat'], 5: ['mon', 'tue', 'wed', 'thu', 'fri'], 6: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], 7: WEEK.map(d => d[0]) };
    function scheduleScreen(a) {
        const P = a.schedule;
        const boxes = (name, items, on) => h('div', { class: 'ph-checks' }, items.map(([v, l]) => h('label', { class: 'ph-check' }, h('input', { type: 'checkbox', name, value: v, ...(on.includes(v) ? { checked: true } : {}) }), h('span', {}, l))));
        const daysBox = h('div', {}, boxes('days', WEEK, P.days));
        const per = pick('perWeek', 'Videos a week', [0, 1, 2, 3, 4, 5, 6, 7].map(n => [String(n), n ? String(n) : 'Off']), String(P.on ? P.perWeek : 3));
        per.querySelector('select').addEventListener('change', e => { const n = Number(e.target.value); daysBox.replaceChildren(boxes('days', WEEK, SPREAD[n] ?? [])); });
        const vals = (f, name) => [...f.querySelectorAll(`input[name="${name}"]:checked`)].map(x => x.value);
        return h('div', { class: 'app-scr' }, bar('Posting schedule', () => render('fans')),
            P.on ? h('p', {}, `This week: ${P.posted} of ${P.total} posted.${P.dueToday ? ' One is due today.' : P.behind ? ` ${P.behind} behind.` : P.next ? ` Next: ${P.next}.` : ''}`) : h('p', { class: 'muted' }, 'No schedule yet.'),
            P.banked?.length ? h('p', { class: 'small' }, `Banked (filmed ahead, go up one per posting time): ${P.banked.length} — next: "${P.banked[0]}".`) : null,
            h('p', { class: 'muted small' }, 'In play the story is told when a video is due, and the characters film and post one. Skip ahead films and posts the due ones itself, the AI picking each from their likes (never a hard limit).'),
            busyForm('ph-sched', [per, h('div', { class: 'lbl' }, 'Days'), daysBox,
                h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, 'Up by'), h('input', { type: 'time', name: 'time', class: 'ph-input', value: P.time })),
                h('div', { class: 'lbl' }, 'Who is in them'), boxes('cast', P.people.map(x => [x.id, x.name]), P.cast)], 'Save',
            async f => { const r = await act({ kind: 'postPlan', perWeek: Number(f.elements.perWeek.value), days: vals(f, 'days'), time: f.elements.time.value, cast: vals(f, 'cast') }); if (!r?.error) render('fans', 'schedule'); return r; }));
    }

    // What can be done with one fan item, by tab (v0.99.18: the fan desk's tools).
    const draftBox = (d, send, drop) => d ? h('div', { class: 'fd-draft' }, h('div', { class: 'small muted' }, `Draft${d.by ? ` by ${d.by}` : ''}:`), h('div', { class: 'tx' }, `“${d.text}”`),
        h('div', { class: 'ph-row' }, quick('Send draft', send, 'btn small gold'), quick('Discard', drop))) : null;
    const toggle = (key, label) => h('button', { class: 'btn small', type: 'button', 'aria-expanded': String(!!fanOpen[key]), onclick: () => { fanOpen[key] = !fanOpen[key]; redrawFans(); } }, label);
    const dmBox = (m, key) => fanOpen[key] ? replyBox(`Private message to ${m.user}`, text => ({ kind: 'dm', item: m.id, text })) : null;
    const showBtn = m => quick('Show in chat', { kind: 'show', item: m.id });
    const blockBtn = m => h('button', { class: 'btn small', type: 'button', onclick: async e => { if (!act || !confirm(`Block ${m.user}? Their comments and messages are hidden from now on.`)) return; e.currentTarget.disabled = true; await act({ kind: 'block', item: m.id }); } }, 'Block');
    let redrawFans = () => render();
    let curShops = [];
    // v0.99.29: the fan app's tabs (Shops only when the story has businesses, Stats when it has a channel).
    const fanTabs = (a, tab) => {
        const reqs = a.inbox.filter(m => m.request && !m.outbound);
        const list = [['messages', 'Fans', a.threads.filter(t => t.waiting).length], ['requests', 'Requests', reqs.filter(m => m.open).length], ['comments', 'Comments', a.comments.filter(c => !c.read).length],
            ...(a.studio ? [['stats', 'Stats', 0]] : []), ...(a.deals ? [['deals', 'Deals', a.deals.open]] : []), ...(a.autopilot ? [['autopilot', a.autopilot.on ? (a.autopilot.paused ? 'Auto (paused)' : 'Auto on') : 'Auto', a.autopilot.ask.length]] : []), ...(a.shops?.length ? [['shops', 'Shops', 0]] : [])];
        return h('div', { class: 'tabs', role: 'tablist' }, list.map(([k, label, n]) =>
            h('button', { class: `tab${k === tab ? ' on' : ''}`, type: 'button', role: 'tab', 'aria-selected': String(k === tab), onclick: () => render('fans', k) }, n ? `${label} ${n}` : label)));
    };
    // Name a business in the reply to a fan item (the tattoo artist, the lingerie shop).
    const tagForm = (item, replied) => {
        const key = `tag:${item}`;
        if (!fanOpen[key] || !curShops.length) return null;
        const b0 = curShops[0];
        return busyForm('ph-tag', [
            pick('business', 'Business', curShops.map(b => [b.id, `${b.name}${b.handle ? ` ${b.handle}` : ''}`]), b0.id),
            h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, replied ? 'Add a line with the tag (optional)' : 'Reply with the tag'),
                h('textarea', { name: 'text', class: 'ph-input', rows: 2 }, replied ? '' : `${b0.person ? `${b0.person} at ` : ''}${b0.name} ${b0.handle}`.trim())),
            h('div', { class: 'small muted' }, 'The business never sees the site. Only people who go there and mention you count, and that takes weeks.'),
        ], 'Post', f => { fanOpen[key] = false; return act({ kind: 'tag', item, business: f.elements.business.value, text: f.elements.text.value }); });
    };
    const tagBits = (m, replied) => curShops.length ? [toggle(`tag:${m.id}`, 'Tag a business'), m.tags?.length ? h('span', { class: 'small muted' }, `tagged ${m.tags.join(', ')}`) : null] : [];
    function fanActions(tab, m) {
        if (tab === 'comments') {
            if (m.reply) return h('div', {}, h('div', { class: 'ph-row' }, showBtn(m), quick(m.pinned ? 'Unpin' : 'Pin', { kind: 'pin', comment: m.id }), toggle(`dm:${m.id}`, 'Message'), ...tagBits(m, true)), dmBox(m, `dm:${m.id}`), tagForm(m.id, true));
            return h('div', {}, draftBox(m.draft, { kind: 'sendDraft', item: m.id }, { kind: 'dropDraft', item: m.id }),
                replyBox(`Answer ${m.user}`, text => ({ kind: 'commentReply', comment: m.id, text })),
                h('div', { class: 'ph-row' }, showBtn(m), quick(m.pinned ? 'Unpin' : 'Pin', { kind: 'pin', comment: m.id }), toggle(`dm:${m.id}`, 'Message'), quick('Delete', { kind: 'remove', comment: m.id }), blockBtn(m), ...tagBits(m, false)),
                dmBox(m, `dm:${m.id}`), tagForm(m.id, false));
        }
        if (tab === 'requests') {
            const msg = h('div', { class: 'ph-row' }, showBtn(m), toggle(`dm:${m.id}`, 'Message'));
            if (m.status === 'new') return h('div', {}, m.draft && h('div', { class: 'tx muted' }, `Draft${m.draft.by ? ` by ${m.draft.by}` : ''}: “${m.draft.text}”`),
                h('div', { class: 'ph-row' }, quick(m.draft ? 'Accept + send draft' : 'Accept', { kind: 'answer', request: m.id, answer: 'accept', withDraft: !!m.draft }, 'btn small gold'), quick('Turn down', { kind: 'answer', request: m.id, answer: 'decline', withDraft: !!m.draft })),
                busyForm('ph-counter', dollarsIn('price', m.booked === 'meet' ? 'Counter ($ per hour)' : m.booked === 'call' ? 'Counter ($ per minute)' : 'Counter ($)'), 'Counter', f => act({ kind: 'counter', request: m.id, price: f.elements.price.value })),
                msg, dmBox(m, `dm:${m.id}`));
            if (m.status === 'accepted') {
                const done = m.booked === 'meet'
                    ? busyForm('ph-done', h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, 'Hours'), h('input', { name: 'n', inputmode: 'decimal', value: m.minutes ? String(m.minutes / 60) : '3' })), 'Met: get paid', f => act({ kind: 'done', request: m.id, hours: f.elements.n.value }))
                    : m.booked === 'call'
                    ? busyForm('ph-done', h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, 'Minutes'), h('input', { name: 'n', inputmode: 'numeric', value: String(m.minutes ?? 10) })), 'Call done: get paid', f => act({ kind: 'done', request: m.id, minutes: f.elements.n.value }))
                    : h('div', { class: 'ph-row' }, quick('Delivered: get paid', { kind: 'done', request: m.id }, 'btn small gold'));
                return h('div', {}, done, msg, dmBox(m, `dm:${m.id}`));
            }
            if (['offered', 'countered'].includes(m.status)) return h('div', {}, h('div', { class: 'muted small' }, m.status === 'offered' ? 'Your offer: waiting for their answer.' : 'Your counter: waiting for their answer.'), msg, dmBox(m, `dm:${m.id}`));
            return m.status ? h('div', { class: 'muted small' }, m.status) : null;
        }
        return null;
    }

    // One fan: the whole conversation, a reply or message, a price offer, and taking it into the story.
    function fanScreen(a, user) {
        const t = a.threads.find(x => x.user === user);
        if (!t) return h('div', { class: 'app-scr' }, bar(user, () => render('fans', 'messages')), h('p', { class: 'muted' }, 'This conversation is gone.'));
        const offerKey = `offer:${user}`;
        const offer = fanOpen[offerKey] ? busyForm('ph-offer', [
            pick('what', 'What', a.kinds, 'video'),
            h('div', { class: 'ph-two' }, dollarsIn('price', 'Total price ($)'), h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, 'Days'), h('input', { name: 'days', inputmode: 'numeric', value: '5' }))),
            h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, 'Hours (a meetup only)'), h('input', { name: 'hours', inputmode: 'decimal', value: '3' })),
            h('div', { class: 'small muted' }, 'Days: to deliver it, or until a meetup. They answer in a while: yes, a haggle, or no.'),
        ], 'Send offer', f => act({ kind: 'offer', item: t.anchor, what: f.elements.what.value, price: f.elements.price.value, days: f.elements.days.value, hours: f.elements.hours.value })) : null;
        const meet = t.person ? h('div', { class: 'small c-gold' }, `This fan is ${t.person} in the story.`)
            : act ? h('div', { class: 'ph-row' }, h('button', { class: 'btn small', type: 'button', title: `Draft the person behind ${user}; you review it before it is saved`, onclick: () => render('fans', `meet:${user}`) }, 'Meet this fan')) : null;
        const note = fanNote; fanNote = null;
        return h('div', { class: 'app-scr' }, bar(user, () => render('fans', 'messages')),
            note ? h('div', { class: 'small c-gold', role: 'status' }, note) : null,
            meet,
            t.solo && h('div', { class: 'small c-gold' }, 'On the table: everyone here is looking at this conversation.'),
            h('div', { class: 'fd-thread' }, t.entries.map(e => h('div', { class: `fd-b ${e.us ? 'us' : 'fan'}` }, h('div', { class: 'small muted' }, `${e.us ? (e.by ?? 'You') : user} · ${e.kind} · ${e.when}`), e.text))),
            t.open.map(r => h('div', { class: 'small' }, `Open: ${r.replace(/^[^:]*: /, '')}`)),
            t.draft && draftBox(t.draft, { kind: 'sendDraft', item: t.draft.item }, { kind: 'dropDraft', item: t.draft.item }),
            act && t.anchor ? replyBox(t.replyTo ? `Reply to ${user}` : `Message ${user}`, text => t.replyTo ? { kind: 'reply', message: t.replyTo, text } : { kind: 'dm', item: t.anchor, text }) : null,
            act && t.anchor ? h('div', { class: 'ph-row' },
                t.solo ? quick('Done with this one', { kind: 'talkDone' }) : quick('Talk about this', { kind: 'talk', item: t.anchor }),
                toggle(offerKey, 'Offer a price'), blockBtn({ id: t.anchor, user }), ...(t.lastFan ? tagBits(t.lastFan, t.lastFan.replied) : [])) : null,
            offer, t.lastFan ? tagForm(t.lastFan.id, t.lastFan.replied) : null);
    }

    // v0.99.29: Meet this fan: the model drafts the person behind a handle; nothing is saved until Save.
    function meetScreen(a, user) {
        const m = meets[user] ??= { gender: '' };
        const back = () => render('fans', `fan:${user}`);
        const err = h('div', { class: 'err small', role: 'alert' }, m.error ?? '');
        const draft = async () => {
            m.busy = true; m.error = null; m.person = null; m.edited = null; render('fans', `meet:${user}`);
            const r = await act({ kind: 'fanMeet', outlet: a.outlet, user, gender: m.gender }, { redraw: false });
            m.busy = false;
            if (r?.error) m.error = r.error; else { m.person = r.data.person; m.summary = r.data.summary; m.error = r.data.note; }
            render('fans', `meet:${user}`);
        };
        const gender = h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, `Who is behind ${user}`),
            h('select', { class: 'select', onchange: e => { m.gender = e.target.value; } }, [['', 'as the story has them'], ['woman', 'a woman'], ['man', 'a man'], ['nonbinary', 'nonbinary']].map(([v, l]) => h('option', { value: v, ...(v === m.gender ? { selected: true } : {}) }, l))));
        const kids = [bar(`Meet ${user}`, back), gender];
        if (m.busy) kids.push(h('p', { class: 'muted' }, `Drafting the person behind ${user} from everything they wrote…`));
        else if (!m.person) kids.push(h('p', { class: 'muted small' }, `The model drafts who ${user} really is from everything they wrote and everything you wrote back: name, age (21 or older), looks, personality, voice, what they will and won't do, and how they are in bed. You read and edit it before anything is saved.`),
            h('div', { class: 'ph-row' }, h('button', { class: 'btn small gold', type: 'button', disabled: !act || null, onclick: draft }, 'Draft this person')), err);
        else {
            const box = h('textarea', { class: 'ph-input mono', rows: 16, oninput: e => { m.edited = e.target.value; } }, m.edited ?? JSON.stringify(m.person, null, 2));
            const save = h('button', { class: 'btn small gold', type: 'button', onclick: async e => {
                const b = e.currentTarget;
                b.disabled = true; err.textContent = '';
                const r = await act({ kind: 'fanMeetSave', outlet: a.outlet, user, person: box.value }, { to: x => { delete meets[user]; fanNote = x.note ?? null; return { id: 'fans', sub: `fan:${user}` }; } });
                if (r?.error) { err.textContent = r.error; b.disabled = false; }
            } }, 'Save this person');
            kids.push(h('div', { class: 'card' }, (m.summary ?? []).map(l => h('p', { class: 'small' }, l))),
                h('p', { class: 'muted small' }, `Nothing is saved yet. Edit any field below, then save. They join the story as someone not met yet: the story knows them as ${user} until they give their name.`),
                box, err, h('div', { class: 'ph-row' }, save, h('button', { class: 'btn small', type: 'button', onclick: draft }, 'Regenerate'), h('button', { class: 'btn small', type: 'button', onclick: () => { delete meets[user]; back(); } }, 'Cancel')));
        }
        return h('div', { class: 'app-scr' }, kids);
    }

    // v0.99.29: the businesses the channel can name: referrals, perks, and tagging a release.
    // v0.99.48: sponsorships: offers to answer, deals on (credit left, due date), and how each ended.
    function dealsScreen(a) {
        const D = a.deals;
        const label = { offered: 'Offer', accepted: 'On', done: 'Delivered', declined: 'Turned down', expired: 'Expired', lapsed: 'Fell through' };
        const card = d => h('div', { class: 'card' },
            h('div', { class: 'nm' }, d.sponsor, h('span', { class: 'muted' }, ` · ${d.local ? 'local' : 'brand'} · ${label[d.status] ?? d.status}`)),
            h('div', { class: 'tx' }, `To ${d.to}: ${d.terms}.`),
            d.who ? h('div', { class: 'small muted' }, d.who) : null,
            d.status === 'offered' ? h('div', { class: 'small' }, `Answer by ${d.respondBy}; ${d.days} days to post once accepted.`) : null,
            d.status === 'accepted' ? h('div', { class: 'small' }, `Due ${d.due}.`) : null,
            d.credit ? h('div', { class: 'small c-gold' }, `Store credit at ${d.shop}: ${money(d.credit.left)} left of ${money(d.pay.cents)}`) : null,
            d.spent?.length ? h('div', { class: 'small muted' }, d.spent.map(x => `${x.what} ${money(x.cents)}`).join(' · ')) : null,
            d.project ? h('div', { class: 'small muted' }, `Delivered with "${d.project}"`) : null,
            act && d.status === 'offered' ? h('div', { class: 'ph-row' }, quick('Accept', { kind: 'dealAccept', deal: d.id }, 'btn small gold'), quick('Decline', { kind: 'dealDecline', deal: d.id }),
                d.countered ? null : h('button', { class: 'btn small', type: 'button', onclick: async e => { const v = prompt(`Ask ${d.sponsor} for how much? (now ${money(d.pay.cents)})`); const c = Math.round(Number(String(v ?? '').replace(/[$,]/g, '')) * 100); if (!(c > d.pay.cents)) return; e.currentTarget.disabled = true; await act({ kind: 'dealCounter', deal: d.id, cents: c }); } }, 'Ask for more')) : null,
            act && d.status === 'accepted' && D.released.length ? busyForm(`ph-deal-${d.id}`, [pick('project', 'The post that delivers it', D.released.map(p => [p.id, p.title]), D.released[0].id)], 'Mark delivered',
                async f => { const r = await act({ kind: 'dealDeliver', deal: d.id, project: f.elements.project.value }); if (!r?.error) render('fans', 'deals'); return r; }) : null);
        return h('div', { class: 'app-scr' }, bar('Deals', () => render('fans')), fanTabs(a, 'deals'),
            h('p', { class: 'muted small' }, 'Businesses pay to be featured: cash when the post goes up, or store credit that buying from their price list spends. Miss the due date and they drop you, and unspent credit is cancelled.'),
            D.deals.length ? D.deals.map(card) : h('p', { class: 'muted' }, 'No offers yet. They come as the channel grows.'));
    }

    // v0.99.73: Autopilot: the fan page runs itself as the story moves. Each part is Auto (done after a
    // short wait on Coming up, where you can still take it), Ask (waits for your yes) or Off.
    function autopilotScreen(a) {
        const A = a.autopilot;
        const sw = (label, checked, action, hint) => h('label', { class: 'ph-check' },
            h('input', { type: 'checkbox', ...(checked ? { checked: true } : {}), disabled: !act || null, onchange: async e => { e.currentTarget.disabled = true; await act(action(e.target.checked)); } }),
            h('span', {}, label, hint ? h('span', { class: 'small muted' }, ` ${hint}`) : null));
        const MODE = { auto: 'Auto', ask: 'Ask me', off: 'Off' };
        const sel = (label, value, options, action) => h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, label),
            h('select', { class: 'select', disabled: !act || null, onchange: async e => { e.currentTarget.disabled = true; await act(action(e.target.value)); } },
                options.map(([v, t]) => h('option', { value: v, ...(v === value ? { selected: true } : {}) }, t))));
        // v0.99.78: an item with choices (a booked call that is due) shows one button for each.
        const item = (x, yes, no, sub) => h('div', { class: 'card' }, h('div', { class: 'tx' }, x.text), sub ? h('div', { class: 'small muted' }, sub) : null,
            act ? h('div', { class: 'ph-row' }, x.choices ? x.choices.map((c, i) => quick(c, { kind: 'autopilotGo', id: x.id, choice: i }, i ? 'btn small' : 'btn small gold'))
                : [quick(yes, { kind: 'autopilotGo', id: x.id }, 'btn small gold'), quick(no, { kind: 'autopilotDrop', id: x.id })]) : null);
        const time = t => String(t).slice(11, 16);
        return h('div', { class: 'app-scr' }, bar('Autopilot', () => render('fans')), fanTabs(a, 'autopilot'),
            h('p', { class: 'muted small' }, 'Runs the fan page as the story moves, in your voices and at your prices. Auto items wait two story hours on Coming up first, so you can still take one over. Ask items wait for your yes.'),
            h('div', { class: 'card' },
                sw('Autopilot on', A.on, v => ({ kind: 'autopilotSet', on: v })),
                A.on ? sw('Pause everything', A.paused, v => ({ kind: 'autopilotSet', paused: v }), '(for a scene where you want full control)') : null),
            A.ask.length ? h('div', { class: 'cap' }, `Waiting for you (${A.ask.length})`) : null,
            A.ask.filter(x => !x.choices).length > 2 && act ? (yesAll => h('div', { class: 'ph-row' }, h('button', { class: 'btn small gold', type: 'button', onclick: async e => { e.currentTarget.disabled = true; for (const [i, x] of yesAll.entries()) await act({ kind: 'autopilotGo', id: x.id }, { redraw: i === yesAll.length - 1 }); } }, `Yes to all ${yesAll.length}`)))(A.ask.filter(x => !x.choices)) : null,
            ...A.ask.map(x => item(x, 'Yes', 'No, I’ll handle it')),
            A.coming.length ? h('div', { class: 'cap' }, 'Coming up') : null,
            ...A.coming.map(x => item(x, 'Do it now', 'I’ll handle it', `Goes through at ${time(x.at)}`)),
            A.on ? h('div', { class: 'card' }, kv('Today', A.today || 'nothing yet'), A.yesterday ? kv('Yesterday', A.yesterday) : null) : null,
            h('div', { class: 'cap' }, 'What it handles'),
            h('div', { class: 'card' }, A.parts.map(p => sel(p.label, p.mode, p.modes.map(m => [m, MODE[m]]), v => ({ kind: 'autopilotSet', part: p.id, value: v })))),
            act ? busyForm('ph-auto-max', dollarsIn('max', 'Largest custom request on Auto (bigger ones are asked)', A.maxCents), 'Save', f => act({ kind: 'autopilotSet', maxCents: cents(f.elements.max) })) : null,
            A.ads.length ? sel('Paid ad to use', A.adId ?? '', [['', 'The first one'], ...A.ads.map(x => [x.id, `${x.name} (${money(x.cents)})`])], v => ({ kind: 'autopilotSet', adId: v })) : null,
            sel('Who brings it up in the story, once a day', A.voice ?? '', [['', 'Nobody'], ...A.people.map(x => [x.id, x.name])], v => ({ kind: 'autopilotSet', voice: v })),
            h('p', { class: 'muted small' }, 'Requests from fans who wrote something creepy always wait for you in Requests. Store-credit sponsorships are always asked.'),
            h('div', { class: 'cap' }, 'Lately'),
            A.log.length ? h('div', { class: 'rows' }, A.log.map(x => h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'small muted' }, String(x.at).slice(0, 16).replace('T', ' ')), h('div', { class: 'tx' }, x.text))))) : h('p', { class: 'muted' }, A.on ? 'Nothing yet. It acts after each reply in the story.' : 'Off.'));
    }

    function shopsScreen(a) {
        return h('div', { class: 'app-scr' }, bar(a.name), fanTabs(a, 'shops'),
            a.shops.map(b => h('div', { class: 'card' },
                h('div', { class: 'nm' }, b.name, h('span', { class: 'muted' }, ` · ${b.kind}${b.handle ? ` · ${b.handle}` : ''}`)),
                b.person || b.about ? h('div', { class: 'small muted' }, [b.person, b.about].filter(Boolean).join(' · ')) : null,
                h('div', { class: 'tx' }, `Named ${b.named} time${b.named === 1 ? '' : 's'} · ${b.told} ${b.told === 1 ? 'person' : 'people'} looked them up · ${b.referrals} got work done there${b.next ? ` · next perk at ${b.next.at}: ${b.next.text}` : ''}`),
                b.perks.length ? h('div', { class: 'small c-gold' }, `Earned: ${b.perks.join('; ')} (applies by itself when you pay ${b.name} in the story)`) : null,
                b.tiers.length ? h('div', { class: 'small muted' }, `Perks: ${b.tiers.map(x => `${x.at} → ${x.text}${x.got ? ' ✓' : ''}`).join(' · ')}`) : null,
                b.untagged.length && act ? busyForm('ph-tagrel', pick('project', 'Tag on a release', b.untagged.map(p => [p.id, p.title]), b.untagged[0].id), 'Tag', f => act({ kind: 'tagRelease', business: b.id, project: f.elements.project.value })) : null)),
            h('p', { class: 'muted small' }, 'The business never sees the site. Only people who actually go there and mention you count, and that takes weeks.'));
    }

    // v0.99.29: Auto-reply: the model answers 3, 5 or 10 unanswered comments in your voices.
    function autoBox() {
        const msg = h('div', { class: 'small muted', role: 'status' }, autoBusy ? 'Writing replies…' : '');
        const sel = h('select', { class: 'select', 'aria-label': 'How many comments to answer', onchange: e => { autoN = Number(e.target.value); } }, [3, 5, 10].map(n => h('option', { value: String(n), ...(n === autoN ? { selected: true } : {}) }, String(n))));
        const go = h('button', { class: 'btn small', type: 'button', disabled: autoBusy || null, title: 'The model answers that many unanswered comments, picked at random from the newest, as you or a co-creator', onclick: async e => {
            const b = e.currentTarget;
            autoBusy = true; b.disabled = true; msg.textContent = 'Writing replies…';
            const r = await act({ kind: 'fanAuto', n: autoN }, { to: x => { autoBusy = false; fanNote = x.note ?? null; return { id: 'fans', sub: 'comments' }; } });
            autoBusy = false;
            if (r?.error) { msg.textContent = r.error; b.disabled = false; }
        } }, 'Auto-reply');
        return h('div', {}, h('div', { class: 'ph-row' }, sel, go), msg);
    }

    // v0.99.28: the channel's numbers, each video, and a button that brings them up in the story.
    function statsScreen(a, st) {
        const err = h('div', { class: 'err small', role: 'alert' });
        const n = x => Number(x ?? 0).toLocaleString('en-US');
        const tabs = fanTabs(a, 'stats');
        const share = h('button', { class: 'btn small gold', type: 'button', disabled: !act || null, title: 'Put the numbers in your message, so everyone in the scene can talk about them', onclick: async e => {
            const b = e.currentTarget;
            b.disabled = true; err.textContent = '';
            const r = await act({ kind: 'statsShare' }, { redraw: false });
            if (r?.error) { err.textContent = r.error; b.disabled = false; } else document.body.classList.remove('phone-open');
        } }, 'Bring it up');
        const access = v => (v.access === 'free' ? 'free' : v.access === 'subscribers' ? 'for subscribers' : `pay-per-view ${money(v.price)}`);
        return h('div', { class: 'app-scr' }, bar(a.name),
            h('div', { class: 'fan-hero' }, h('div', { class: 'fan-name' }, a.name), h('div', { class: 'w-sm' }, st.handle)),
            tabs,
            h('div', { class: 'card' },
                kv('Followers', n(st.followers)), kv('Subscribers', n(st.subscribers)), kv('Views', n(st.views)),
                kv('Earned after fees', money(st.cleared + st.holding + st.paid)), st.holding ? kv('On hold', money(st.holding)) : null, kv('Ready to pay out', money(st.cleared))),
            h('div', { class: 'cap' }, `Videos (${st.videos?.length ?? 0})`),
            st.videos?.length ? h('div', { class: 'rows' }, st.videos.map(v => h('button', { class: 'row', type: 'button', onclick: () => render('fans', `video:${v.id}`), 'aria-label': `Open ${v.title}: its numbers and comments` },
                h('div', { class: 'grow' }, h('div', { class: 'nm' }, v.title, h('span', { class: 'muted' }, ` · ${access(v)}`)),
                    h('div', { class: 'tx' }, [`${n(v.views)} views`, v.access === 'paid' ? `${n(v.sales)} sold` : '', v.gross ? `${money(v.gross)} in sales` : '', v.newSubs ? `${n(v.newSubs)} new subscribers` : ''].filter(Boolean).join(' · '))),
                h('span', { class: 'flip', 'aria-hidden': 'true' }, icon('back', 16))))) : h('p', { class: 'muted' }, 'Nothing posted yet.'),
            h('div', { class: 'ph-row' }, share), err,
            h('p', { class: 'muted small' }, 'Bring it up puts these numbers in your message: you show them to whoever is with you, and the story talks about the real figures.'));
    }

    // v0.99.53: one video: its numbers and every comment on it, oldest first. Read from the server
    // when opened and again whenever the phone changes (a reply, a new turn).
    function videoScreen(a, vid) {
        const n = x => Number(x ?? 0).toLocaleString('en-US');
        let pg = videoPages[vid];
        if (act && (!pg || pg.for !== a) && !pg?.busy) {
            pg = videoPages[vid] = { ...(pg ?? {}), busy: true, for: a };
            act({ kind: 'videoPage', project: vid }, { redraw: false }).then(r => {
                videoPages[vid] = { data: r?.data ?? pg.data ?? null, error: r?.error ?? null, for: a };
                if (phoneAt.id === 'fans' && phoneAt.sub === `video:${vid}` && root.isConnected) render('fans', `video:${vid}`);
            });
        }
        const v = pg?.data;
        const head = a.studio?.videos?.find(x => x.id === vid);
        const title = v?.title ?? head?.title ?? 'Video';
        const access = x => (x.access === 'free' ? 'Free' : x.access === 'subscribers' ? 'For subscribers' : `Pay-per-view ${money(x.price)}`);
        const kids = [bar(title, () => render('fans', 'stats'))];
        if (!act) kids.push(h('p', { class: 'muted' }, 'Open this story to read the comments.'));
        else if (!v) kids.push(pg?.error ? h('div', { class: 'err small', role: 'alert' }, pg.error) : h('p', { class: 'muted', role: 'status' }, 'Loading…'));
        if (v) {
            kids.push(h('div', { class: 'card' },
                kv('Posted', v.posted), kv('Access', access(v)), kv('Views', n(v.views)),
                v.access === 'paid' ? kv('Sold', n(v.sales)) : null, v.gross ? kv('Sales', money(v.gross)) : null, v.newSubs ? kv('New subscribers', n(v.newSubs)) : null),
                h('div', { class: 'cap' }, `Comments (${v.comments.length}), oldest first`));
            kids.push(v.comments.length ? h('div', { class: 'rows' }, v.comments.map(m => h('div', { class: 'row' },
                h('span', { class: 'av' }, initial(m.user)),
                h('div', { class: 'grow' },
                    h('div', { class: 'nm' }, h('button', { class: 'linkish', type: 'button', onclick: () => render('fans', `fan:${m.user}`) }, m.user),
                        m.badge ? h('span', { class: 'muted' }, ` · ${m.badge}`) : null, m.pinned ? h('span', { class: 'muted' }, ' · pinned') : null, h('span', { class: 'muted' }, ` · ${m.when}`)),
                    h('div', { class: 'tx' }, m.text),
                    m.reply && h('div', { class: 'tx muted' }, `${m.by ?? 'You'}: ${m.reply}`),
                    m.live && act ? fanActions('comments', m) : null),
                !m.read && h('span', { class: 'dot', role: 'img', 'aria-label': 'unread' })))) : h('p', { class: 'muted' }, 'No comments on this one yet.'));
            if (v.comments.some(m => !m.live)) kids.push(h('p', { class: 'muted small' }, 'Older comments are kept to read; answer and pin the newer ones.'));
        }
        return h('div', { class: 'app-scr' }, kids);
    }

    function appScreen(a, sub) {
        if (a.id === 'fans') {
            curShops = a.shops ?? [];
            if (String(sub ?? '').startsWith('video:')) { redrawFans = () => render('fans', sub); return videoScreen(a, sub.slice(6)); }
            if (String(sub ?? '').startsWith('fan:')) { redrawFans = () => render('fans', sub); return fanScreen(a, sub.slice(4)); }
            if (String(sub ?? '').startsWith('meet:')) { redrawFans = () => render('fans', sub); return meetScreen(a, sub.slice(5)); }
            const tab = sub ?? 'messages';
            redrawFans = () => render('fans', tab);
            const reqs = a.inbox.filter(m => m.request && !m.outbound);
            const st = a.studio;
            if (tab === 'stats') return statsScreen(a, st);
            if (tab === 'schedule' && a.schedule) return scheduleScreen(a);
            if (tab === 'shops' && a.shops?.length) return shopsScreen(a);
            if (tab === 'deals' && a.deals) return dealsScreen(a);
            if (tab === 'autopilot' && a.autopilot) return autopilotScreen(a);
            const note = fanNote; fanNote = null;
            const items = tab === 'requests' ? reqs : tab === 'comments' ? a.comments : [];
            const waiting = a.threads.filter(t => t.waiting).length;
            return h('div', { class: 'app-scr' }, bar(a.name),
                st && h('div', { class: 'fan-hero' }, h('div', { class: 'fan-name' }, a.name), h('div', { class: 'w-sm' }, `${st.handle} · ${st.followers.toLocaleString()} followers · ${st.subscribers.toLocaleString()} subscribers`),
                    h('div', { class: 'w-sm' }, `Earned ${money(st.gross)} · ${money(st.holding)} on hold · ${money(st.cleared)} ready`)),
                a.schedule ? h('div', { class: 'ph-row' }, h('button', { class: 'btn small', type: 'button', onclick: () => render('fans', 'schedule') },
                    a.schedule.on ? `Posting: ${a.schedule.perWeek} a week · ${a.schedule.posted} of ${a.schedule.total} this week${a.schedule.dueToday ? ' · one due today' : ''}` : 'Posting schedule…')) : null,
                fanTabs(a, tab),
                note ? h('div', { class: 'small c-gold', role: 'status' }, note) : null,
                tab === 'comments' && act ? autoBox() : null,
                (tab === 'messages' ? a.inbox.some(m => !m.read) : items.some(m => !m.read)) && act ? h('div', { class: 'ph-row end' }, quick('Mark all read', { kind: 'fansRead', what: tab === 'comments' ? 'comments' : 'inbox' })) : null,
                tab === 'messages'
                    ? (a.threads.length ? h('div', { class: 'rows' }, a.threads.map(t => h('button', { class: `row${t.waiting ? ' hot' : ''}`, type: 'button', onclick: () => render('fans', `fan:${t.user}`) },
                        h('span', { class: 'av' }, initial(t.user)),
                        h('div', { class: 'grow' }, h('div', { class: 'nm' }, t.user, t.solo ? h('span', { class: 'muted' }, ' · on the table') : null, h('span', { class: 'muted' }, ` · ${t.entries.at(-1)?.when ?? ''}`)),
                            h('div', { class: 'tx' }, `${t.entries.at(-1)?.us ? `${t.entries.at(-1).by ?? 'You'}: ` : ''}${t.entries.at(-1)?.text ?? ''}`)),
                        t.waiting && h('span', { class: 'dot', role: 'img', 'aria-label': 'waiting for an answer' })))) : h('p', { class: 'muted' }, 'Nothing here.'))
                    : items.length ? h('div', { class: 'rows' }, items.map(m => h('div', { class: `row${m.open ? ' hot' : ''}` },
                        h('span', { class: 'av' }, initial(m.user)),
                        h('div', { class: 'grow' }, h('div', { class: 'nm' }, h('button', { class: 'linkish', type: 'button', onclick: () => render('fans', `fan:${m.user}`) }, m.user), m.pinned ? h('span', { class: 'muted' }, ' · pinned') : null, h('span', { class: 'muted' }, ` · ${m.when}`)),
                            m.on && h('div', { class: 'small muted' }, 'on ', m.project ? h('button', { class: 'linkish', type: 'button', onclick: () => render('fans', `video:${m.project}`) }, `“${m.on}”`) : `“${m.on}”`),
                            h('div', { class: 'tx' }, m.request ? m.request.replace(/^[^:]*: /, '') : m.text), m.request && h('div', { class: 'tx muted' }, `“${m.text}”`), m.reply && h('div', { class: 'tx muted' }, `You: ${m.reply}`),
                            act ? fanActions(tab, m) : null),
                        !m.read && h('span', { class: 'dot', role: 'img', 'aria-label': 'unread' })))) : h('p', { class: 'muted' }, 'Nothing here.'));
        }
        if (a.id === 'texts') {
            if (sub) {
                const t = a.threads.find(x => x.name === sub);
                return h('div', { class: 'app-scr' }, bar(sub, () => render('texts')),
                    h('div', { class: 'bubbles' }, (t?.messages ?? []).map(m => h('div', { class: `bub${m.mine ? ' mine' : ''}` }, m.text, h('div', { class: 'when' }, m.when)))),
                    act && t?.messages.some(m => !m.mine) ? h('div', { class: 'ph-row end' }, h('button', { class: 'btn small', type: 'button', title: 'Show the people with you their latest text (it goes in your message box)', onclick: async e => {
                        e.currentTarget.disabled = true; await act({ kind: 'textShow', from: sub }); } }, 'Show in chat')) : null,
                    act ? replyBox(`Text ${first(sub)}`, text => ({ kind: 'text', to: sub, text })) : null,
                    act ? h('p', { class: 'muted small' }, 'A text you send here is also put in your next message, so the story sees it.') : null);
            }
            const open = t => { if (t.unread && act) act({ kind: 'textRead', from: t.name }, { redraw: false }); render('texts', t.name); };
            const newText = act ? busyForm('ph-new', [h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, 'To'), h('input', { name: 'to', class: 'ph-input', list: 'ph-contacts', autocomplete: 'off' })),
                h('datalist', { id: 'ph-contacts' }, (a.contacts ?? []).map(c => h('option', { value: c.name ?? c }))),
                h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, 'Text'), h('input', { name: 'text', class: 'ph-input', autocomplete: 'off' }))], 'Send',
                async f => { const to = f.elements.to.value.trim(); const r = await act({ kind: 'text', to, text: f.elements.text.value }); if (!r?.error) render('texts', a.threads.find(t => t.name.toLowerCase() === to.toLowerCase() || first(t.name).toLowerCase() === to.toLowerCase())?.name ?? null); return r; }) : null;
            return h('div', { class: 'app-scr' }, bar('Texts'), newText,
                a.threads.length ? h('div', { class: 'rows' }, a.threads.map(t => h('button', { class: 'row', type: 'button', onclick: () => open(t) },
                    h('span', { class: 'av' }, initial(t.name)), h('span', { class: 'grow' }, h('span', { class: 'nm' }, t.name, h('span', { class: 'muted' }, ` · ${t.last.when}`)), h('span', { class: 'tx' }, `${t.last.mine ? 'You: ' : ''}${t.last.text}`)),
                    t.unread ? h('span', { class: 'dot', role: 'img', 'aria-label': `${t.unread} unread` }) : null))) : h('p', { class: 'muted' }, 'No texts yet.'),
                a.waits?.length ? [h('div', { class: 'cap' }, 'Waiting on'), a.waits.map(w => h('div', { class: 'tx' }, `${w.who}: ${w.about} (since ${w.since})`))] : null);
        }
        if (a.id === 'bank') {
            const accounts = [...a.people.flatMap(p => p.accounts), ...a.shared];
            const payable = accounts.filter(x => x.cents > 0);
            if (sub?.startsWith('pay:') && act) {
                const d = a.debts.find(x => x.id === sub.slice(4));
                const from = payable[0];
                return h('div', { class: 'app-scr' }, bar(`Pay ${d?.name ?? ''}`, () => render('bank')),
                    d ? [kv('Owed', money(d.cents)), d.min ? kv(`Minimum due${d.due ? ` ${String(d.due).slice(5, 10)}` : ''}`, money(d.min)) : null, busyForm('ph-pay', [pick('account', 'From', payable.map(x => [x.id, `${x.name} · ${money(x.cents)}`]), from?.id), dollarsIn('amount', 'Amount', Math.min(d.min ?? d.cents, from?.cents ?? 0))], 'Pay',
                        async f => { const r = await act({ kind: 'pay', debt: d.id, account: f.elements.account.value, cents: cents(f.elements.amount) }); if (!r?.error) render('bank'); return r; })] : h('p', { class: 'muted' }, 'That is paid off.'));
            }
            // v0.99.45: the income split: money landing in a shared account covers the coming bills, then is shared out.
            if (sub === 'split' && act) {
                const cur = a.splits?.[0];
                const src = h('select', { name: 'account', class: 'select' }, accounts.map(x => h('option', { value: x.id, ...(x.id === (cur?.account ?? a.shared[0]?.id) ? { selected: true } : {}) }, x.name)));
                const pctOf = id => cur?.shares.find(x => x.to === id)?.pct ?? '';
                return h('div', { class: 'app-scr' }, bar('Income split', () => render('bank')),
                    h('p', { class: 'muted small' }, 'Whenever money lands in the account (payouts, cash from meetups), it first keeps enough for the bills due in the coming days, then moves each percentage below. The rest stays in it. Clear every box to turn it off.'),
                    cur ? h('p', {}, `Now: bills reserve ${money(cur.reserve)}; ${cur.name} keeps ${money(cur.kept)} as its own share.`) : null,
                    busyForm('ph-split', [h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, 'Money landing in'), src),
                        h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, 'Keep for bills due within (days)'), h('input', { name: 'reserveDays', class: 'ph-input', inputmode: 'numeric', value: String(cur?.reserveDays ?? 31) })),
                        h('div', { class: 'lbl' }, 'Then share out (%)'),
                        accounts.map(x => h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, x.name), h('input', { name: `pct-${x.id}`, class: 'ph-input', inputmode: 'numeric', value: String(pctOf(x.id)) })))], 'Save',
                    async f => { const from = f.elements.account.value; const shares = accounts.filter(x => x.id !== from).map(x => ({ to: x.id, pct: Number(f.elements[`pct-${x.id}`].value) || 0 })); const r = await act({ kind: 'split', account: from, reserveDays: Number(f.elements.reserveDays.value), shares }); if (!r?.error) render('bank'); return r; }));
            }
            if (sub === 'move' && act) {
                return h('div', { class: 'app-scr' }, bar('Move money', () => render('bank')),
                    busyForm('ph-move', [pick('from', 'From', payable.map(x => [x.id, `${x.name} · ${money(x.cents)}`]), payable[0]?.id), pick('to', 'To', accounts.map(x => [x.id, x.name]), accounts.find(x => x.id !== payable[0]?.id)?.id), dollarsIn('amount', 'Amount')], 'Move',
                        async f => { const r = await act({ kind: 'move', from: f.elements.from.value, to: f.elements.to.value, cents: cents(f.elements.amount) }); if (!r?.error) render('bank'); return r; }));
            }
            // v0.99.64: one account: whose it is, how it grows (and changing that), its own history.
            if (sub?.startsWith('acct:')) {
                const x = a.accountInfo?.[sub.slice(5)];
                if (!x) return h('div', { class: 'app-scr' }, bar('Account', () => render('bank')), h('p', { class: 'muted' }, 'That account is gone.'));
                const g = x.growth;
                const kindSel = h('select', { name: 'kind', class: 'select' }, [['off', 'None (a plain account)'], ['savings', 'Savings (interest)'], ['invest', 'Investments (the market)']].map(([v, t]) => h('option', { value: v, ...(v === (g?.kind ?? 'off') ? { selected: true } : {}) }, t)));
                const num = (name, label, value, hint) => h('label', { class: 'ph-field', 'data-for': name }, h('span', { class: 'lbl' }, label), h('input', { name, class: 'ph-input', inputmode: 'decimal', autocomplete: 'off', value: value ?? '', placeholder: hint }));
                const apy = num('apy', 'Interest, % a year', g?.kind === 'savings' ? g.apy : '', '4');
                const mean = num('mean', 'Average return, % a year', g?.kind === 'invest' ? g.mean : '', '7.5');
                const vol = num('vol', 'Swings (volatility), % a year', g?.kind === 'invest' ? g.vol : '', '15');
                const show = () => { const k = kindSel.value; apy.hidden = k !== 'savings'; mean.hidden = vol.hidden = k !== 'invest'; };
                kindSel.addEventListener('change', show); show();
                return h('div', { class: 'app-scr' }, bar(x.name, () => render('bank')),
                    h('div', { class: 'acct-bal' }, h('div', { class: 'cap' }, x.owner ? `${x.owner}'s account` : 'Shared account'), h('div', { class: 'acct-num' }, money(x.cents))),
                    g ? [h('p', { class: 'small' }, g.text), g.since ? kv('Growing since', String(g.since).slice(0, 10)) : null, kv(g.earned >= 0 ? 'Earned so far' : 'Down so far', money(g.earned), g.earned < 0 ? 'neg' : 'pos')] : h('p', { class: 'small muted' }, 'A plain account: it does not earn interest or follow the market.'),
                    x.months.length ? [h('div', { class: 'cap' }, 'Month by month'), x.months.map(m => kv(`${m.at} · ${m.memo}`, `${m.cents >= 0 ? '+' : ''}${money(m.cents)}`, m.cents < 0 ? 'neg' : 'pos'))] : null,
                    act ? [h('div', { class: 'cap' }, 'How it grows'),
                        busyForm('ph-grow', [h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, 'Kind'), kindSel), apy, mean, vol,
                            h('p', { class: 'small muted' }, 'Savings earn interest on the 1st of each month. Investments move with a simulated market on the 1st: up most months, sometimes down, further the higher the swings. Leave a box empty for the usual figure.')], 'Save',
                            async f => { const r = await act({ kind: 'grow', account: x.id, growKind: f.elements.kind.value, apy: f.elements.apy.value, mean: f.elements.mean.value, vol: f.elements.vol.value }); return r; })] : null,
                    h('div', { class: 'cap' }, 'History'),
                    x.ledger.length ? x.ledger.map(t => kv(`${String(t.at).slice(5, 10)} · ${t.memo}`, money(t.cents), t.cents < 0 ? 'neg' : 'pos')) : h('p', { class: 'muted small' }, 'Nothing yet.'));
            }
            const acctRow = x => h('button', { class: 'kv kv-btn', type: 'button', onclick: () => render('bank', `acct:${x.id}`) }, h('span', {}, x.name), h('b', {}, money(x.cents)));
            return h('div', { class: 'app-scr' }, bar('Bank'),
                a.people.map(p => [h('div', { class: 'cap' }, `${p.name} · ${money(p.total)}`), p.accounts.map(acctRow)]),
                a.shared.length ? [h('div', { class: 'cap' }, 'Shared'), a.shared.map(x => x.growth ? h('div', {}, acctRow(x), h('div', { class: 'small muted' }, x.growth)) : acctRow(x))] : null,
                h('p', { class: 'small muted' }, 'Tap an account for its history and how it grows.'),
                a.splits?.map(sp => h('p', { class: 'small muted' }, `Income split on ${sp.name}: bills first, then ${sp.shares.map(x => `${x.pct}% to ${x.name}`).join(', ')}; the rest stays.`)),
                act && accounts.length > 1 ? h('div', { class: 'ph-row end' }, payable.length ? h('button', { class: 'btn small', type: 'button', onclick: () => render('bank', 'move') }, 'Move money') : null, h('button', { class: 'btn small', type: 'button', onclick: () => render('bank', 'split') }, a.splits?.length ? 'Income split' : 'Income split…')) : null,
                a.debts.length ? [h('div', { class: 'cap' }, 'Owed'), a.debts.map(d => act && payable.length
                    ? h('button', { class: 'kv kv-btn', type: 'button', onclick: () => render('bank', `pay:${d.id}`) }, h('span', {}, `${d.name}${d.due ? ` · ${d.min ? `min ${money(d.min)} ` : ''}due ${String(d.due).slice(5, 10)}` : ''}`), h('b', {}, money(d.cents), h('span', { class: 'c-gold small' }, ' Pay')))
                    : kv(`${d.name}${d.due ? ` · ${d.min ? `min ${money(d.min)} ` : ''}due ${String(d.due).slice(5, 10)}` : ''}`, money(d.cents)))] : null,
                a.ledger.length ? [h('div', { class: 'cap' }, 'Latest'), a.ledger.map(t => kv(`${t.memo ?? ''} · ${t.account}`, money(t.cents), t.cents < 0 ? 'neg' : 'pos'))] : null);
        }
        if (a.id === 'calendar') {
            return h('div', { class: 'app-scr' }, bar('Calendar'),
                h('div', { class: 'cap' }, 'Today'),
                a.today?.events?.length ? a.today.events.map(e => kv(e.title, e.done ? 'done' : e.missed ? 'missed' : e.at)) : h('p', { class: 'muted' }, 'Nothing set for today.'),
                a.today?.routines?.length ? [h('div', { class: 'cap' }, 'Routines'), a.today.routines.map(r => kv(`${r.who}: ${r.what}`, r.state))] : null,
                a.ahead?.length ? [h('div', { class: 'cap' }, 'Coming up'), a.ahead.map(e => kv(e.title, `${e.day.slice(5)} · ${e.at}`))] : null);
        }
        if (a.id === 'people') {
            // v0.99.26: a made-up person's NPC profile (with the NPC pack on): read it, write it now, correct it.
            const p0 = sub?.startsWith('p:') ? a.people.find(x => x.id === sub.slice(2)) : null;
            // v0.99.32: love languages (Love languages pack): read them, and set them in order.
            const loveNames = l => l.map(k => a.loveKinds?.[k] ?? k).join(', ');
            const loveBox = p => {
                if (!p?.love) return null;
                const L = p.love, kinds = Object.entries(a.loveKinds ?? {});
                const slots = (side, label) => [0, 1, 2].map(i => pick(`${side}${i}`, `${label} ${['first', 'second', 'third'][i]}`, [['', '—'], ...kinds], L[side][i] ?? ''));
                return [h('div', { class: 'cap' }, 'Love languages'),
                    L.receives.length || L.gives.length
                        ? [L.receives.length ? h('p', {}, `Feels most loved through ${loveNames(L.receives)}.`) : null, L.gives.length ? h('p', {}, `Shows love through ${loveNames(L.gives)}.`) : null]
                        : h('p', { class: 'muted' }, 'Not set yet.'),
                    act ? busyForm('ph-love', [...slots('receives', 'Feels loved:'), ...slots('gives', 'Shows it:')], 'Save',
                        async f => { const r = await act({ kind: 'loveSet', who: p.id, receives: [0, 1, 2].map(i => f.elements[`receives${i}`].value).filter(Boolean), gives: [0, 1, 2].map(i => f.elements[`gives${i}`].value).filter(Boolean) }); if (!r?.error) render('people', sub); return r; }) : null];
            };
            // v0.99.65: Personalities pack: the personality (new parts marked), build it (with a seed), edit and save it.
            const personaBox = p => {
                const P = p?.persona;
                if (!P || !a.personas) return null;
                const L = a.personas.labels;
                const isNew = (path, src) => (src.new ?? []).includes(path);
                const tag = (path, src) => (isNew(path, src) ? h('span', { class: 'persona-new' }, 'new') : null);
                const show = src => [
                    Object.entries(L.core).filter(([k]) => src.core?.[k]).map(([k, t]) => h('p', { class: 'small' }, h('b', {}, `${t}: `), src.core[k], ' ', tag(`core.${k}`, src))),
                    src.contradictions?.length ? [h('div', { class: 'cap' }, 'Contradictions'), src.contradictions.map((x, i) => h('p', { class: 'small' }, x, ' ', tag(`contradictions.${i}`, src)))] : null,
                    Object.keys(src.situations ?? {}).length ? [h('div', { class: 'cap' }, 'How they act'), Object.entries(L.situations).filter(([k]) => src.situations[k]).map(([k, t]) => h('p', { class: 'small' }, h('b', {}, `${t}: `), src.situations[k], ' ', tag(`situations.${k}`, src)))] : null,
                    src.history?.length ? [h('div', { class: 'cap' }, 'History'), src.history.map((x, i) => h('p', { class: 'small' }, x, ' ', tag(`history.${i}`, src)))] : null,
                    Object.keys(src.growth ?? {}).length ? [h('div', { class: 'cap' }, 'Growth'), Object.entries(L.growth).filter(([k]) => src.growth[k]).map(([k, t]) => h('p', { class: 'small' }, h('b', {}, `${t}: `), src.growth[k], ' ', tag(`growth.${k}`, src)))] : null,
                    src.changes?.length ? [h('div', { class: 'cap' }, 'Changes you approved'), src.changes.map(c => h('p', { class: 'small muted' }, c.text))] : null,
                ];
                // The whole personality as boxes to edit: one per part; lists one item a line.
                const area = (name, label, value, rows = 2) => h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, label), h('textarea', { name, class: 'ph-input persona-area', rows }, value ?? ''));
                const form = (src, saveLabel) => busyForm('ph-persona', [
                    Object.entries(L.core).map(([k, t]) => area(`core.${k}`, t, src.core?.[k])),
                    area('contradictions', 'Contradictions (one a line)', (src.contradictions ?? []).join('\n'), 4),
                    Object.entries(L.situations).map(([k, t]) => area(`situations.${k}`, t, src.situations?.[k])),
                    area('history', 'History (one a line)', (src.history ?? []).join('\n'), 4),
                    Object.entries(L.growth).map(([k, t]) => area(`growth.${k}`, t, src.growth?.[k])),
                ], saveLabel, async f => {
                    const v = n => f.elements[n]?.value ?? '';
                    const lines = n => v(n).split('\n').map(x => x.trim()).filter(Boolean);
                    const pick = keys => Object.fromEntries(Object.keys(keys).map(k => [k, v(`${keys === L.core ? 'core' : keys === L.situations ? 'situations' : 'growth'}.${k}`)]));
                    const persona = { core: pick(L.core), contradictions: lines('contradictions'), situations: pick(L.situations), history: lines('history'), growth: pick(L.growth), new: src.new ?? [] };
                    const r = await act({ kind: 'personaSave', who: p.id, persona });
                    if (!r?.error) personaDraft = null;
                    return r;
                });
                const draft = personaDraft?.who === p.id ? personaDraft.persona : null;
                const seed = h('input', { class: 'ph-input', placeholder: 'A few words to build from (optional)', autocomplete: 'off', 'aria-label': 'Seed' });
                const err = h('p', { class: 'err small', role: 'alert' });
                const build = h('button', { class: 'btn small gold', type: 'button', onclick: async e => {
                    if (!act) return;
                    const b = e.currentTarget; b.disabled = true; b.textContent = 'Building… (about a minute)'; err.textContent = '';
                    const r = await act({ kind: 'personaBuild', who: p.id, seed: seed.value });
                    if (r?.error || !r?.data) { err.textContent = r?.error ?? 'Nothing came back.'; b.disabled = false; b.textContent = P.has ? 'Rebuild' : 'Build personality'; return; }
                    personaDraft = r.data; render('people', `p:${p.id}`);
                } }, P.has ? 'Rebuild' : 'Build personality');
                return [h('div', { class: 'cap' }, 'Personality'),
                    draft ? [h('p', { class: 'small c-gold' }, `A draft, not saved yet. Parts marked new were made up to fill what the story leaves open${P.canon ? '; nothing the story established was changed' : ''}. Edit anything, then save.`), show(draft), form(draft, 'Save this personality'),
                        h('div', { class: 'ph-row end' }, h('button', { class: 'btn small', type: 'button', onclick: () => { personaDraft = null; render('people', `p:${p.id}`); } }, 'Discard draft'))]
                        : P.has ? [show(P), h('details', {}, h('summary', { class: 'small' }, 'Edit'), form(P, 'Save'))]
                            : h('p', { class: 'muted small' }, P.canon ? 'None yet. A build fills only what the story leaves open, and you approve it before it is saved.' : 'None yet. Built on its own once they have been around on three story days, or now.'),
                    act && !draft ? [seed, h('div', { class: 'ph-row end' }, build), err] : null];
            };
            // v0.99.76: Their own choices pack: how they feel about things; draft more from what is known, keep what you want.
            const stanceBox = p => {
                if (!p?.stances) return null;
                const draft = stanceDraft?.who === p.id ? stanceDraft.items : null;
                const err = h('p', { class: 'err small', role: 'alert' });
                const seed = h('input', { class: 'ph-input', placeholder: 'A few words to steer it (optional)', autocomplete: 'off', 'aria-label': 'Seed' });
                const suggest = h('button', { class: 'btn small gold', type: 'button', onclick: async e => {
                    if (!act) return;
                    const b = e.currentTarget; b.disabled = true; b.textContent = 'Thinking… (about a minute)'; err.textContent = '';
                    const r = await act({ kind: 'stanceSuggest', who: p.id, seed: seed.value });
                    if (r?.error || !r?.data) { err.textContent = r?.error ?? 'Nothing came back.'; b.disabled = false; b.textContent = 'Suggest more'; return; }
                    stanceDraft = r.data; render('people', `p:${p.id}`);
                } }, 'Suggest more');
                const row = x => h('div', { class: 'kv' }, h('span', {}, x.what, x.note ? h('span', { class: 'muted small' }, ` · ${x.note}`) : null), h('b', {}, x.stance,
                    act ? h('button', { class: 'btn small', type: 'button', 'aria-label': `Remove ${x.what}`, onclick: async () => { const r = await act({ kind: 'stanceSave', who: p.id, remove: x.id }); if (!r?.error) render('people', sub); } }, '×') : null));
                return [h('div', { class: 'cap' }, 'What they will and won\u2019t do'),
                    p.stances.length ? p.stances.map(row) : h('p', { class: 'muted small' }, 'Nothing recorded, so they have no reason on record to say no.'),
                    draft ? [h('p', { class: 'small c-gold' }, 'Suggestions, not saved yet. Untick any you do not want, then keep the rest.'),
                        busyForm('ph-stances', draft.map((x, i) => h('label', { class: 'kv' }, h('span', {}, h('input', { type: 'checkbox', name: `k${i}`, checked: true }), ' ', x.what, x.note ? h('span', { class: 'muted small' }, ` · ${x.note}`) : null),
                            h('select', { name: `s${i}`, class: 'ph-input', 'aria-label': `How ${p.name.split(' ')[0]} feels about ${x.what}` }, ['hard limit', 'strongly dislikes', 'dislikes', 'neutral', 'enjoys', 'loves', 'favorite'].map(v => h('option', { value: v, ...(v === x.stance ? { selected: true } : {}) }, v))))), 'Keep ticked',
                            async f => { const items = draft.map((x, i) => (f.elements[`k${i}`].checked ? { ...x, stance: f.elements[`s${i}`].value } : null)).filter(Boolean); const r = await act({ kind: 'stanceSave', who: p.id, items }); if (!r?.error) { stanceDraft = null; render('people', sub); } return r; }),
                        h('div', { class: 'ph-row end' }, h('button', { class: 'btn small', type: 'button', onclick: () => { stanceDraft = null; render('people', sub); } }, 'Discard suggestions'))]
                        : act ? [seed, h('div', { class: 'ph-row end' }, suggest), err] : null];
            };
            // v0.99.34: what they have on, and what shows.
            const wearBox = p => {
                const w = p?.wear;
                if (!w) return null;
                const list = items => h('div', { class: 'rows' }, items.map(i => h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'nm' }, i.name), i.note ? h('div', { class: 'tx' }, i.note) : null))));
                return [h('div', { class: 'cap' }, 'Wearing'),
                    w.state === 'naked' ? h('p', {}, 'Nothing: naked.') : w.worn.length ? list(w.worn) : h('p', { class: 'muted' }, 'Nothing recorded, so the story decides.'),
                    w.bare.length || w.sheer.length ? h('p', { class: 'muted small' }, [w.bare.length ? `Bare: ${w.bare.join(', ')}.` : '', w.sheer.length ? `See-through: ${w.sheer.join(', ')}.` : ''].filter(Boolean).join(' ')) : null,
                    w.carried.length ? [h('div', { class: 'cap' }, 'Carrying'), list(w.carried)] : null,
                    // v0.99.37: Outfits pack: pick (or re-pick) what they have on from their description and closet.
                    act && a.outfits ? h('div', { class: 'ph-row end' }, quick(w.worn.length || w.state === 'naked' ? 'Pick another outfit' : 'Pick an outfit', { kind: 'outfitPick', who: p.id }, 'btn small gold')) : null];
            };
            // v0.99.39: Complete people pack: the basics, what is missing, fill now, or set them (locked against tracking).
            const basicsBox = p => {
                const b = p?.basics;
                if (!b) return null;
                const fills = ['gender', 'pronouns', 'age', 'anatomy', 'looks'];
                const line = [b.gender, b.pronouns, b.age && String(b.age), b.anatomy.length ? `${b.anatomy.join(', ')}${b.assumed.includes('anatomy') ? ' (assumed)' : ''}` : ''].filter(Boolean).join(' · ');
                const field = (name, label, value) => h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, label), h('input', { name, class: 'ph-input', autocomplete: 'off', value: value ?? '' }));
                return [h('div', { class: 'cap' }, 'Basics'),
                    line ? h('p', {}, line) : null,
                    b.missing.length ? h('p', { class: 'muted small' }, `Missing: ${b.missing.join(', ')}.`) : h('p', { class: 'muted small' }, 'Complete.'),
                    act && b.missing.some(g => fills.includes(g)) ? h('div', { class: 'ph-row end' }, quick('Fill in now', { kind: 'peopleFill', who: p.id }, 'btn small gold')) : null,
                    act && !p.npc ? busyForm('ph-basics', [field('age', 'Age', b.age), pick('gender', 'Gender', [['', '—'], ['woman', 'woman'], ['man', 'man'], ['nonbinary', 'nonbinary']], b.gender ?? ''), field('pronouns', 'Pronouns', b.pronouns),
                        pick('anatomy', 'Anatomy', [['', '—'], ['vulva,breasts', 'vulva, breasts'], ['penis', 'penis'], ['penis,breasts', 'penis, breasts'], ['vulva', 'vulva']], b.anatomy.slice().sort().join(',') === 'breasts,vulva' ? 'vulva,breasts' : b.anatomy.slice().sort().join(',') === 'breasts,penis' ? 'penis,breasts' : b.anatomy.join(','))], 'Save',
                        async f => { const r = await act({ kind: 'personSet', who: p.id, age: f.elements.age.value, gender: f.elements.gender.value, pronouns: f.elements.pronouns.value, anatomy: f.elements.anatomy.value }); if (!r?.error) render('people', sub); return r; }) : null];
            };
            if (p0 && !p0.npc) return h('div', { class: 'app-scr' }, bar(p0.you ? `${p0.name} (you)` : p0.name, () => render('people')), wearBox(p0), basicsBox(p0), loveBox(p0), personaBox(p0), stanceBox(p0));
            if (p0?.npc) {
                const n = p0.npc;
                const text = (name, label, value) => h('label', { class: 'ph-field' }, h('span', { class: 'lbl' }, label), h('input', { name, class: 'ph-input', autocomplete: 'off', value: value ?? '' }));
                return h('div', { class: 'app-scr' }, bar(p0.name, () => render('people')), wearBox(p0), basicsBox(p0),
                    n.has ? [h('p', {}, n.line), n.about && h('p', { class: 'muted' }, n.about), n.looks && h('p', { class: 'muted' }, n.looks),
                        h('p', { class: 'muted small' }, n.bed ? 'Has an In bed profile, used only during sex.' : 'No In bed profile yet.'),
                        n.conflicts?.length ? [h('div', { class: 'cap' }, 'The story contradicted itself'), n.conflicts.map(x => h('p', { class: 'muted small' }, x))] : null]
                        : h('p', { class: 'muted' }, 'No profile yet. The NPC pack writes one after a reply, or now with the button below.'),
                    act ? h('div', { class: 'ph-row end' }, quick(n.has ? 'Rewrite profile' : 'Write profile now', { kind: 'npcWrite', who: p0.id }, 'btn small gold')) : null,
                    act && n.has ? [h('div', { class: 'cap' }, 'Correct (only you can change these)'),
                        busyForm('ph-npc', [text('age', 'Age', n.age), text('pronouns', 'Pronouns', n.pronouns), text('from', 'From', n.from), text('job', 'Job', n.job), text('home', 'Lives in', n.home)], 'Save',
                            async f => { const r = await act({ kind: 'npcSet', who: p0.id, ...Object.fromEntries(['age', 'pronouns', 'from', 'job', 'home'].map(k => [k, f.elements[k].value])) }); if (!r?.error) render('people', sub); return r; })] : null,
                    loveBox(p0), personaBox(p0), stanceBox(p0));
            }
            const open = p => !!(p.npc || p.love || p.wear || p.basics || p.persona || p.stances);
            // v0.99.65: changes the story suggests to someone's personality, for you to accept or dismiss.
            const sugs = a.personas?.suggestions?.length ? [h('div', { class: 'cap' }, 'Personality changes to review'), a.personas.suggestions.map(x => h('div', { class: 'persona-sug' },
                h('p', { class: 'small' }, h('b', {}, `${x.name}: `), x.change), x.why ? h('p', { class: 'muted small' }, x.why) : null,
                act ? h('div', { class: 'ph-row end' }, quick('Dismiss', { kind: 'personaAnswer', suggestion: x.id, answer: 'dismiss' }), quick('Accept', { kind: 'personaAnswer', suggestion: x.id, answer: 'accept' }, 'btn small gold')) : null))] : null;
            const dressAll = act && a.outfits && a.people.some(p => p.here) ? h('div', { class: 'ph-row end' }, quick('Dress everyone here', { kind: 'outfitPick', all: true }, 'btn small')) : null;
            return h('div', { class: 'app-scr' }, bar('People'), sugs, dressAll, h('div', { class: 'rows' }, a.people.map(p => h(open(p) ? 'button' : 'div', { class: `row${open(p) ? ' kv-btn' : ''}`, ...(open(p) ? { type: 'button', onclick: () => render('people', `p:${p.id}`) } : {}) },
                h('span', { class: 'av' }, initial(p.name)), h('div', { class: 'grow' }, h('div', { class: 'nm' }, p.name, p.you ? h('span', { class: 'muted' }, ' · you') : p.here && h('span', { class: 'muted' }, ' · here')),
                    h('div', { class: 'tx' }, [p.npc?.has ? p.npc.line.split(';')[0] : p.npc ? 'no profile yet' : '', p.love?.receives?.length ? `loved through ${loveNames(p.love.receives.slice(0, 2))}` : '', p.where, p.mood].filter(Boolean).join(' · ')),
                    p.wear ? h('div', { class: 'tx' }, `wearing: ${p.wear.line}`) : null,
                    p.basics?.missing?.length ? h('div', { class: 'tx c-gold' }, `missing: ${p.basics.missing.join(', ')}`) : null)))));
        }
        if (a.id === 'map') {
            const groups = new Map();
            for (const p of a.places) (groups.get(p.parent) ?? groups.set(p.parent, []).get(p.parent)).push(p);
            return h('div', { class: 'app-scr' }, bar('Map'), [...groups].map(([parent, list]) => [h('div', { class: 'cap' }, parent || 'Places'),
                list.map(p => kv(p.here ? `${p.name} · you are here` : p.name, p.people.map(first).join(', '), p.here ? 'here' : ''))]));
        }
        if (a.id === 'gps') return gpsScreen(a, sub, { bar, render, act, kv, pick, busyForm });
        if (a.id === 'shoots') return shootsScreen(a, sub, { bar, render, act });
        if (a.id === 'story') {
            const before = a.parts.filter(p => p.before), here = a.parts.filter(p => !p.before);
            const part = p => h('p', { class: 'story-part' }, p.text);
            return h('div', { class: 'app-scr' }, bar(a.name),
                before.length ? [h('div', { class: 'cap' }, 'Before this chat'), before.map(part)] : null,
                here.length ? [h('div', { class: 'cap' }, before.length ? 'In this chat' : 'So far'), here.map(part)] : null,
                h('p', { class: 'muted small' }, 'The newest part is in the story itself; it is summarized here once it is older.'));
        }
        return h('div', { class: 'app-scr' }, bar(a.name));
    }
    render(phoneAt.id, phoneAt.sub);
    return root;
}

// ---------- the story stage ----------
async function chatPage(id, last = 60) {
    if (!app.querySelector('.play')) show(h('div', { class: 'gate' }, h('p', { class: 'muted', role: 'status' }, 'Opening the story…')));
    let v = await call(`/api/chats/${id}?last=${last}`);
    let o = v.overview;
    let busy = false;

    const notes = h('div', { class: 'notes', role: 'status', 'aria-live': 'polite' });
    // Notes stay small: a titled one (fixes made to a reply) folds to its title; plain info fades away.
    const note = (text, level = 'info', title = '') => {
        const close = h('button', { class: 'note-x', type: 'button', 'aria-label': 'Dismiss' }, '×');
        const el = title
            ? h('details', { class: `note ${level} fold` }, h('summary', {}, title), h('div', { class: 'note-body' }, text))
            : h('div', { class: `note ${level}` }, h('span', { class: 'note-t' }, text));
        (title ? el.querySelector('summary') : el).append(close);
        close.addEventListener('click', e => { e.preventDefault(); el.remove(); });
        notes.append(el);
        if (level === 'info' && !title) setTimeout(() => el.remove(), 10000);
        return el;
    };

    const pill = h('div', { class: 'pill' });
    const hereBtn = h('div', { class: 'here' });
    const bigTime = h('div', { class: 'big-time' });
    const left = h('aside', { class: 'left' });
    const chips = h('div', { class: 'chips' });
    // v0.99.20: a round button in the top bar (the bar along the bottom looked like an ad).
    const phoneTab = h('button', { class: 'round phonebtn', type: 'button', 'aria-label': 'Open the phone' });
    const phoneBox = h('aside', { class: 'phone', 'aria-label': 'Phone' });
    // The story's own menu: in the top bar on a phone, in the side column on a wide screen.
    function storyMenu(cls) {
        const menu = h('div', { class: 'menu story-menu', hidden: true, role: 'menu' },
            v.engine ? h('button', { role: 'menuitem', type: 'button', onclick: pictureChooser }, 'Picture this scene…') : null,
            v.engine && v.canPlay ? h('button', { role: 'menuitem', type: 'button', onclick: continueNew }, 'Continue in a new chat') : null,
            h('button', { role: 'menuitem', type: 'button', onclick: whoChooser }, 'Who you play…'),
            v.engine ? h('a', { role: 'menuitem', class: 'menu-link', href: `#/chat/${id}/review` }, 'Review tracking…') : null,
            v.campaignUpdate && v.canPlay ? h('button', { role: 'menuitem', type: 'button', onclick: updateCampaign }, `Update to ${v.campaignUpdate.title ?? 'the campaign'} ${v.campaignUpdate.to}…`) : null,
            h('button', { role: 'menuitem', type: 'button', onclick: rename }, 'Rename'),
            h('a', { role: 'menuitem', class: 'menu-link', href: `/api/chats/${id}/export` }, 'Save as a SillyTavern file'));
        const btn = h('button', { class: `round ${cls}`, type: 'button', 'aria-label': 'Story options', 'aria-haspopup': 'menu', onclick: e => { e.stopPropagation(); const open = menu.hidden; document.querySelectorAll('.menu').forEach(x => { x.hidden = true; }); menu.hidden = !open; } }, icon('more'));
        return h('div', { class: 'story-more' }, btn, menu);
    }
    // Pictures: pick a view; ComfyUI makes it while the story goes on, and it lands in the story.
    const PICTURE_VIEWS = [['scene', 'The scene'], ['wide', 'Wide, the whole room'], ['portrait', 'Portrait'], ['close', 'Close-up'], ['pov', 'Through your eyes'], ['room', 'The room only']];
    function pictureChooser() {
        document.querySelectorAll('.menu').forEach(x => { x.hidden = true; });
        notes.querySelector('.picker')?.remove();
        const card = h('div', { class: 'note picker' }, h('div', { class: 'lbl' }, 'Picture this scene'),
            h('div', { class: 'chips wrap' }, PICTURE_VIEWS.map(([k, label]) => h('button', { class: 'chip', type: 'button', onclick: () => { card.remove(); makePicture(k, label); } }, label)),
                h('button', { class: 'chip', type: 'button', onclick: () => card.remove() }, 'Cancel')));
        notes.append(card);
        card.scrollIntoView({ block: 'nearest' });
    }
    async function makePicture(view, label) {
        const wait = h('article', { class: 'msg ai pic live' }, h('div', { class: 'muted small', role: 'status' }, `Making a picture (${label.toLowerCase()})… the story goes on meanwhile.`));
        msgs.append(wait);
        window.scrollTo(0, document.body.scrollHeight);
        try {
            const r = await call(`/api/chats/${id}/picture`, { method: 'POST', json: { view } });
            wait.remove();
            msgs.append(messageEl(r.message));
            for (const w of r.warnings ?? []) note(w);
            paintActions();
        } catch (x) { wait.remove(); note(x.message, 'error'); }
    }
    // Who you play: pick another persona for this story; the next turn reads it.
    async function whoChooser() {
        document.querySelectorAll('.menu').forEach(x => { x.hidden = true; });
        notes.querySelector('.picker')?.remove();
        let lib;
        try { lib = await call('/api/library'); } catch (x) { return note(x.message, 'error'); }
        const card = h('div', { class: 'note picker' }, h('div', { class: 'lbl' }, 'Who you play in this story'),
            h('div', { class: 'chips wrap' }, lib.personas.map(p => [p, p.id === v.personaId || (v.personaId == null && p.name === v.persona)]).map(([p, on]) => h('button', { class: `chip${on ? ' on' : ''}`, type: 'button', 'aria-pressed': String(on), title: p.description.slice(0, 200), onclick: async () => {
                card.remove();
                try { const r = await call(`/api/chats/${id}/persona`, { method: 'POST', json: { personaId: p.id } }); v.persona = r.persona; v.personaId = p.id; input.placeholder = `What does ${first(v.persona) || 'your character'} do?`; paintStatus(); note(`You play ${r.persona} from the next turn.`); }
                catch (x) { note(x.message, 'error'); }
            } }, personaLabel(p, lib.personas))),
            h('a', { class: 'chip', href: '#/personas' }, 'Edit personas…'),
            h('button', { class: 'chip', type: 'button', onclick: () => card.remove() }, 'Cancel')));
        notes.append(card);
        card.scrollIntoView({ block: 'nearest' });
    }
    // v0.99.22: the library has a newer copy of this story's campaign (or its world).
    async function updateCampaign() {
        document.querySelectorAll('.menu').forEach(x => { x.hidden = true; });
        if (busy) return note('Wait for the story to finish this turn.');
        const u = v.campaignUpdate;
        const what = `${u.title ?? 'the campaign'} ${u.from} → ${u.to}${u.world ? ` (${u.world.title} ${u.world.from} → ${u.world.to})` : ''}`;
        if (!confirm(`Update this story to ${what}?\n\nIts rules, buttons, tracker guidance and packs follow the newer copy, and what the campaign adds (people, places, things, facts) joins the story. Everything that happened in play stays. The next reply reads it.`)) return;
        try {
            const r = await call(`/api/chats/${id}/update-campaign`, { method: 'POST' });
            v.campaignUpdate = null;
            if (r.overview) { o = r.overview; paintStatus({ keep: false }); }
            note(`Updated to ${r.title ?? 'the campaign'} ${r.to}${r.world ? `, world ${r.world}` : ''}.`);
        } catch (x) { note(x.message, 'error'); }
    }
    async function rename() {
        const title = prompt('Name this story', v.title);
        if (!title?.trim()) return;
        try { await call(`/api/chats/${id}/rename`, { method: 'POST', json: { title } }); v.title = title.trim(); paintStatus(); } catch (x) { note(x.message, 'error'); }
    }
    async function continueNew() {
        if (busy) return;
        if (!confirm('Continue in a new chat? The older story is summarized, and a new chat with the same character starts from the world as it stands now. This chat stays as it is.')) return;
        fill(notes);
        setBusy(true, 'Getting the new chat ready…');
        let next = null;
        try {
            await streamCall(`/api/chats/${id}/continue`, {}, (ev, d) => {
                if (ev === 'step') stateTxt.textContent = d.text;
                else if (ev === 'note') note(d.text, d.level === 'error' ? 'error' : 'info');
                else if (ev === 'error') note(d.error, 'error');
                else if (ev === 'done') next = d;
            });
        } catch (x) { note(x.message, 'error'); }
        setBusy(false);
        if (next?.id) go(`#/chat/${next.id}`);
    }
    const owner = () => (o?.here ?? []).find(p => p.player)?.name ?? o?.phone?.owner ?? v.persona ?? '';

    function paintStatus({ phone = true, keep = true } = {}) {
        const sc = o?.scene;
        fill(pill, h('div', { class: 'p-when' }, sc ? [(([, wd, rest]) => [wd ? h('span', { class: 'p-day' }, `${wd}, `) : null, rest])(sc.date.replace(/, \d{4}$/, '').match(/^(?:(\w+), )?(.*)$/)), ` · ${sc.time}`] : v.title), h('div', { class: 'p-where' }, sc?.place ?? v.character ?? ''));
        fill(hereBtn, ...(o?.here ?? []).slice(0, 4).map((p, k) => { const f = face(p.name, v.art, 32); if (k) f.style.marginLeft = '-10px'; f.title = p.name; return f; }));
        hereBtn.hidden = !o?.here?.length;
        fill(bigTime, h('div', { class: 'bt' }, sc?.time ?? v.title), h('div', { class: 'bs' }, [sc?.date, sc?.weather].filter(Boolean).join(' · ')));
        fill(left, 
            h('div', { class: 'l-head' }, h('div', { class: 'l-title grow' }, v.campaign ?? v.title), storyMenu('sm')),
            h('div', { class: 'scene-card' }, h('div', { class: 'sc-art', 'aria-hidden': 'true' }), h('div', { class: 'sc-in' }, h('div', { class: 'sc-place' }, sc?.place ?? v.character ?? ''), h('div', { class: 'muted small' }, sc?.weather ?? ''))),
            o?.here?.length ? [h('div', { class: 'lbl' }, 'Here now'), o.here.map(p => h('div', { class: 'who-row' }, face(p.name, v.art, 44), h('div', {}, h('div', { class: 'wr-n' }, first(p.name), p.player ? h('span', { class: 'muted' }, ' · you') : ''), h('div', { class: 'muted small' }, p.mood))))] : null,
            !v.engine ? h('p', { class: 'muted small' }, 'Continuum Next is off in this chat: no world to show.') : null,
            h('div', { class: 'grow' }),
            linkBtn('#/', '‹ Your stories'));
        paintDirector();
        fill(chips, 
            o?.next ? h('div', { class: 'chip warm' }, icon('clock', 14), `${o.next.title} · ${o.next.at}${o.next.left != null && o.next.left < 48 * 60 ? `, in ${o.next.big}${o.next.unit ? ` ${o.next.unit}` : ''}` : ''}`) : null,
            // The objective joins the chips only when it is close: overdue or due within three days.
            o?.objective && !o.objective.paid && o.objective.left != null && o.objective.left < 72 * 60 ? h('div', { class: `chip${o.objective.overdue ? ' warm' : ''}` }, `${o.objective.title} ${money(o.objective.owed ?? 0)}${o.objective.dueText ? ` · ${o.objective.dueText}` : ''}`) : null);
        const badge = (o?.phone?.apps ?? []).reduce((n, a) => n + (a.badge || 0), 0);
        const book = o?.phone?.kind === 'journal';
        phoneTab.setAttribute('aria-label', `${book ? 'Open the journal' : 'Open the phone'}${badge ? `, ${badge} new` : ''}`);
        phoneBox.setAttribute('aria-label', book ? 'Journal' : 'Phone');
        fill(phoneTab, icon(book ? 'book' : 'phone'), badge ? h('span', { class: 'badge', 'aria-hidden': 'true' }, badge > 99 ? '99+' : badge) : null);
        phoneTab.hidden = !o?.phone?.apps?.length;
        phoneBox.hidden = !o?.phone?.apps?.length;
        if (phone) {
            // What the player was typing on the phone survives a redraw from elsewhere (a reply finishing).
            const typed = keep ? [...phoneBox.querySelectorAll('input')].map(el => el.value) : [];
            const focus = keep ? [...phoneBox.querySelectorAll('input')].indexOf(document.activeElement) : -1;
            fill(phoneBox, phonePanel(o, { owner: owner(), act: v.canPlay && v.engine ? phoneAct : null, onAway: () => document.body.classList.remove('phone-open') }));
            const now = [...phoneBox.querySelectorAll('input')];
            if (now.length === typed.length) {
                now.forEach((el, k) => { if (typed[k]) el.value = typed[k]; });
                if (focus >= 0) now[focus]?.focus({ preventScroll: true });
            }
        }
    }
    phoneTab.addEventListener('click', () => document.body.classList.add('phone-open'));

    // The director bar while a shoot is on set (as in SillyTavern): what changes the plan's bookkeeping
    // happens at once; what happens in the room goes in the message, and counts when it is sent.
    const director = h('div', { class: 'director', hidden: true, role: 'region', 'aria-label': 'Director' });
    const dir = { cam: null, angles: false, small: false, pending: [] };
    function paintDirector() {
        const b = v.canPlay && v.engine ? o?.director : null;
        director.hidden = !b;
        if (!b) { dir.pending = []; return; }
        if (!dir.cam || !b.cameras.includes(dir.cam)) dir.cam = b.camera;
        const rolling = b.rolling.length > 0;
        const len = b.length ?? {};
        const err = h('div', { class: 'err small', role: 'alert' });
        const btn = (label, action, title, cls = '', note = '') => h('button', { class: `dbtn ${cls}`, type: 'button', title, onclick: async e => {
            const el = e.currentTarget; el.disabled = true;
            const r = await phoneAct({ ...action, camera: dir.cam });
            if (r?.error) { err.textContent = r.error; el.disabled = false; return; }
            if (r?.dealt && note) { dir.pending.push(note); dir.angles = false; paintDirector(); }
        } }, label);
        const toggle = (label, key, title) => h('button', { class: `dbtn${dir[key] ? ' on' : ''}`, type: 'button', title, 'aria-expanded': String(!!dir[key]), onclick: () => { dir[key] = !dir[key]; paintDirector(); } }, label);
        const top = h('div', { class: 'd-top' },
            rolling ? h('span', { class: 'd-rec' }, `● REC${b.take ? ` ${b.take.minutes} min` : ''}`) : h('span', { class: 'd-idle' }, '■ Not rolling'),
            h('span', { class: 'd-title grow' }, `${b.title}${b.private ? ' · private' : ''}`),
            h('span', { class: 'muted small' }, `${len.final ? `~${len.final}` : '0'}${len.planned ? ` of ~${len.planned}` : ''} min`),
            dir.small ? (rolling ? btn('■ Cut', { kind: 'dirCut' }, 'Stop recording', 'cut', 'Cut') : btn('● Rec', { kind: 'dirRecord' }, `Start recording on ${dir.cam ?? 'a camera'}`, 'rec', 'Record')) : null,
            h('button', { class: 'dbtn min', type: 'button', 'aria-label': dir.small ? 'Show the director bar' : 'Shrink the director bar', onclick: () => { dir.small = !dir.small; paintDirector(); } }, icon(dir.small ? 'up' : 'down', 14)));
        if (dir.small) return fill(director, top, err);
        fill(director, top,
            h('div', { class: 'd-line muted small' }, rolling ? b.rolling.map(c => `${c.name} · ${c.shot}${c.holder ? ` · ${c.holder}` : ''}`).join(', ') : dir.cam ?? 'No phone or camera here'),
            h('div', { class: 'd-beat' }, b.beat ? [h('b', {}, `Beat ${b.beat.n}/${b.beat.of}: `), b.beat.text, h('span', { class: 'muted' }, b.beat.next ? ` → ${b.beat.next}` : ' (last beat)')] : b.idea || 'No beats planned'),
            b.ooc ? h('div', { class: 'd-flag' }, 'Out of character') : b.offScript ? h('div', { class: 'd-flag' }, `Off script: ${b.offScript}`) : null,
            dir.pending.length ? h('div', { class: 'd-pending small' }, `On send: ${dir.pending.join(' · ')}`) : null,
            h('div', { class: 'd-btns' },
                rolling ? btn('■ Cut', { kind: 'dirCut' }, 'Stop recording', 'cut', 'Cut') : btn('● Record', { kind: 'dirRecord' }, `Start recording on ${dir.cam ?? 'a camera'}`, 'rec', 'Record'),
                b.beat?.next ? btn('▶ Next beat', { kind: 'dirNext' }, 'Move the script to the next beat') : null,
                toggle('Angle', 'angles', 'Reframe, hand the camera over, or set it down'),
                rolling || b.takes ? btn('⟲ Retake', { kind: 'dirRetake' }, 'Go again on this bit; the take so far is left out of the cut', '', 'Retake') : null,
                btn(`★ Mark${b.marks ? ` (${b.marks})` : ''}`, { kind: 'dirMark' }, 'Mark this moment as a highlight or thumbnail'),
                btn(b.ooc ? '↩ Back in' : '⏸ Out of character', { kind: 'dirOoc' }, b.ooc ? 'Step back into the scene' : 'Step out of the scene (the camera keeps rolling)', '', b.ooc ? 'Back in character' : 'Out of character'),
                b.offScript ? [btn('✓ Keep it', { kind: 'dirKeep' }, 'Keep what happened: the plan adapts'), btn('↶ Back to plan', { kind: 'dirBack' }, 'Go back to the planned beat')] : null,
                btn('🎬 Wrap', { kind: 'dirWrap' }, 'End the shoot', 'wrap', 'Wrap')),
            dir.angles ? h('div', { class: 'd-btns d-angles', role: 'group', 'aria-label': 'Angle' },
                b.cameras.length > 1 && !rolling ? h('select', { class: 'select', 'aria-label': 'Camera', onchange: e => { dir.cam = e.target.value; paintDirector(); } }, b.cameras.map(n => h('option', { value: n, ...(n === dir.cam ? { selected: true } : {}) }, n))) : null,
                b.shots.map(x => btn(x === 'pov' ? 'POV' : x[0].toUpperCase() + x.slice(1), { kind: 'dirShot', shot: x }, `${x} shot`, '', `Angle: ${x}`)),
                b.people.map(p => btn(`→ ${p.first}`, { kind: 'dirHand', who: p.id }, p.me ? 'Take the camera back' : `Hand the camera to ${p.first}`, '', `Camera → ${p.first}`)),
                btn('⬇ Set it down', { kind: 'dirDown' }, 'Put the camera on the tripod or a surface', '', 'Camera set down')) : null,
            err);
    }
    // A tap on the phone: the server does it, the world (and the phone) redraws. A text also goes in
    // the writing box, so the story sees it was sent.
    // `redraw: false` keeps the open phone screen as it is (marking a thread read while the player types in it).
    // `to`: the phone screen to show once it is done ({ id, sub }, or a function of the answer). On an
    // error the screen stays as it is, with the error under its button.
    async function phoneAct(action, { redraw = true, to = null } = {}) {
        if (busy) return { error: 'Wait for the story to finish this turn.' };
        try {
            const r = await call(`/api/chats/${id}/phone`, { method: 'POST', json: action });
            if (r.overview) {
                o = r.overview;
                if (to && !r.error) phoneAt = typeof to === 'function' ? to(r) : to;
                paintStatus({ phone: redraw && !r.error, keep: false });
            }
            if (r.line) { input.value = input.value.trim() ? `${input.value.trimEnd()}\n${r.line}` : r.line; grow(); }
            return r;
        } catch (x) { return { error: x.message }; }
    }

    // Messages.
    const msgs = h('div', { class: 'msgs' });
    const lastIsReply = () => { const l = [...msgs.querySelectorAll('article.msg')].at(-1); return !!l?.classList.contains('ai') && !l.classList.contains('pic'); };
    // v0.99.31: the player's message is last with no reply after it (the reply failed or was stopped
    // before any words, or was deleted): the same button writes one.
    const lastIsMine = () => !![...msgs.querySelectorAll('article.msg')].at(-1)?.classList.contains('user');
    // A picture in the story; one brought over from SillyTavern is read from its images folder.
    function pictureEl(m) {
        const src = String(m.picture).startsWith('/user/images/') ? `/api/st-image?f=${encodeURIComponent((x => { try { return decodeURIComponent(x); } catch { return x; } })(String(m.picture).slice('/user/images/'.length)))}` : m.picture;
        const img = h('img', { src, alt: m.caption ? `Picture: ${m.caption.slice(0, 160)}` : 'A picture of the scene', loading: 'lazy', decoding: 'async' });
        img.addEventListener('error', () => img.replaceWith(h('div', { class: 'muted small' }, 'This picture could not be loaded.')));
        return h('figure', { class: 'picture' }, h('a', { href: src, target: '_blank', rel: 'noopener' }, img),
            m.caption ? h('details', { class: 'small muted' }, h('summary', {}, 'Prompt'), h('p', {}, m.caption)) : null);
    }
    function messageEl(m) {
        const el = h('article', { class: `msg ${m.system ? 'sys' : m.user ? 'user' : 'ai'}${m.picture ? ' pic' : ''}`, 'data-i': m.i });
        const menu = h('div', { class: 'menu', hidden: true, role: 'menu' },
            m.picture ? null : h('button', { role: 'menuitem', type: 'button', onclick: () => editMode(el, m) }, 'Edit'),
            m.picture ? null : h('button', { role: 'menuitem', type: 'button', onclick: () => act('hide', { index: m.i, hidden: !m.system }) }, m.system ? 'Show to the story again' : 'Hide from the story'),
            h('button', { role: 'menuitem', type: 'button', onclick: () => confirm('Delete this message?') && act('remove', { index: m.i }) }, 'Delete'),
            h('button', { role: 'menuitem', type: 'button', onclick: () => confirm('Delete this message and everything after it?') && act('remove', { index: m.i, andAfter: true }) }, 'Delete from here on'));
        const more = h('button', { class: 'more-btn', type: 'button', 'aria-label': 'Message options', 'aria-haspopup': 'menu', onclick: e => { e.stopPropagation(); const open = menu.hidden; document.querySelectorAll('.menu').forEach(x => { x.hidden = true; }); menu.hidden = !open; } }, icon('more', 16));
        const who = m.user ? h('div', { class: 'lbl who' }, `You · ${first(m.name)}`) : h('div', { class: 'who-ai' }, face(m.name, v.art, 28), h('div', { class: 'lbl c-gold' }, first(m.name)));
        el.append(h('div', { class: 'm-head' }, who, more), menu, m.picture ? pictureEl(m) : storyBody(m.text));
        if (m.system) el.append(h('div', { class: 'muted small' }, 'Hidden: the story does not read this.'));
        if (!m.user && !m.system && m.versions > 1) el.append(h('div', { class: 'versions' },
            h('button', { class: 'round sm', type: 'button', 'aria-label': 'Earlier version', disabled: m.version <= 1, onclick: () => pickVersion(m.i, m.version - 1) }, icon('back', 14)),
            h('span', { class: 'muted small' }, `${m.version} of ${m.versions}`),
            h('button', { class: 'round sm flip', type: 'button', 'aria-label': 'Later version', disabled: m.version >= m.versions, onclick: () => pickVersion(m.i, m.version + 1) }, icon('back', 14))));
        return el;
    }
    function paintMessages(list) {
        const from = v.continued && v.from === 0 ? h('div', { class: 'note continued' }, 'Continued from ', v.continued.id ? h('a', { href: `#/chat/${v.continued.id}` }, v.continued.title) : 'an earlier chat',
            v.continued.handoff ? '. The story so far goes to the model as a summary and the last messages, until the first exchange here is done.' : '.') : '';
        fill(msgs, v.from > 0 ? h('button', { class: 'btn small more', type: 'button', onclick: () => chatPage(id, last + 100) }, `Show earlier (${v.from} more)`) : '', from, ...list.map(messageEl));
    }
    async function reload() { v = await call(`/api/chats/${id}?last=${Math.max(last, v.count - v.from)}`); o = v.overview; paintMessages(v.messages); paintStatus(); paintActions(); }
    async function act(what, json) {
        if (busy) return;
        try { await call(`/api/chats/${id}/${what}`, { method: 'POST', json }); await reload(); } catch (x) { note(x.message, 'error'); }
    }
    async function pickVersion(i, version) {
        if (busy) return;
        try {
            const m = await call(`/api/chats/${id}/version`, { method: 'POST', json: { index: i, version } });
            msgs.querySelector(`[data-i="${i}"]`)?.replaceWith(messageEl(m));
            if (m.overview) { o = m.overview; paintStatus({ keep: false }); }
        } catch (x) { note(x.message, 'error'); }
    }
    function editMode(el, m) {
        el.querySelector('.menu').hidden = true;
        const ta = h('textarea', { class: 'edit-input', 'aria-label': 'Message text' });
        ta.value = m.text;
        const body = el.querySelector('.body');
        const box = h('div', { class: 'edit' }, ta, h('div', { class: 'row-btns' },
            h('button', { class: 'btn small', type: 'button', onclick: () => box.replaceWith(body) }, 'Cancel'),
            h('button', { class: 'btn small gold', type: 'button', onclick: async () => {
                if (busy) return;
                setBusy(true, m.user ? 'Saving…' : 'Saving and tracking again…');
                try { await call(`/api/chats/${id}/edit`, { method: 'POST', json: { index: m.i, text: ta.value } }); await reload(); } catch (x) { note(x.message, 'error'); }
                setBusy(false);
            } }, 'Save')));
        const height = body.offsetHeight;
        body.replaceWith(box);
        ta.style.height = `${Math.min(window.innerHeight * 0.5, Math.max(120, height + 40))}px`;
        ta.focus();
    }

    // Writing.
    const input = h('textarea', { id: 'move', class: 'composer-input', rows: 1, placeholder: `What does ${first(v.persona) || 'your character'} do?` });
    const sendBtn = h('button', { class: 'send', type: 'submit', 'aria-label': 'Send' }, icon('send'));
    const regenLabel = h('span', {}, 'Regenerate');
    const regenBtn = h('button', { class: 'btn small', type: 'button', onclick: () => run('regenerate') }, icon('redo', 14), regenLabel);
    const stopBtn = h('button', { class: 'btn small', type: 'button', hidden: true, onclick: () => call(`/api/chats/${id}/stop`, { method: 'POST' }).catch(() => {}) }, icon('stop', 14), 'Stop');
    const stateTxt = h('span', { class: 'muted small', role: 'status' });
    const actions = h('div', { class: 'actions' }, stateTxt, h('div', { class: 'row-btns' }, stopBtn, regenBtn));
    const paintActions = () => { const mine = lastIsMine(); regenLabel.textContent = mine ? 'Write the reply' : 'Regenerate'; regenBtn.hidden = busy || !(lastIsReply() || mine); };
    let tracking = 0; // turns whose reply is in and whose world update is still running
    const setBusy = (b, label = '') => { busy = b; sendBtn.disabled = b; stopBtn.hidden = !b; stateTxt.textContent = label; paintActions(); };
    const grow = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, window.innerHeight * 0.35)}px`; };
    input.addEventListener('input', grow);
    // Enter sends on a keyboard; on a touch screen Enter is a new line and the button sends.
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(hover: hover)').matches) { e.preventDefault(); run('send'); } });

    async function run(kind) {
        if (busy || !v.canPlay) return;
        const text = input.value.trim();
        if (kind === 'send' && !text) return;
        if (kind === 'send') dir.pending = [];
        fill(notes);
        setBusy(true, tracking ? 'Waiting for the world to catch up…' : kind === 'send' ? 'Reading the story…' : lastIsMine() ? 'Writing the reply…' : 'Writing a new version…');
        let live = null, liveBody = null, raw = '', released = false, lost = null;
        // The reply is in: the player can read on and write the next move while the world catches up.
        const release = () => { if (released) return; released = true; tracking++; setBusy(false, 'Updating the world…'); };
        // The player's message shows at once; the saved one replaces it when the server has it.
        let pending = null;
        if (kind === 'send') {
            pending = messageEl({ i: -1, name: v.persona ?? 'You', user: true, text });
            pending.classList.add('pending');
            msgs.append(pending);
            input.value = ''; grow();
            window.scrollTo(0, document.body.scrollHeight);
        }
        const startLive = () => {
            if (kind === 'regenerate') { const l = [...msgs.querySelectorAll('article.msg')].at(-1); if (l?.classList.contains('ai')) l.remove(); }
            live = h('article', { class: 'msg ai live' }, h('div', { class: 'm-head' }, h('div', { class: 'who-ai' }, face(v.character, v.art, 28), h('div', { class: 'lbl c-gold' }, first(v.character)))), liveBody = h('div', { class: 'body' }));
            msgs.append(live);
        };
        const atBottom = () => window.innerHeight + window.scrollY >= document.body.scrollHeight - 200;
        try {
            await streamCall(`/api/chats/${id}/${kind}`, kind === 'send' ? { text } : {}, (ev, d) => {
                if (ev === 'user') { const el = messageEl(d); if (pending) pending.replaceWith(el); else msgs.append(el); pending = null; startLive(); window.scrollTo(0, document.body.scrollHeight); }
                else if (ev === 'text') { const stick = atBottom(); if (!live) startLive(); if (!raw) stateTxt.textContent = 'Writing…'; raw += d; const nb = storyBody(raw); liveBody.replaceWith(nb); liveBody = nb; if (stick) window.scrollTo(0, document.body.scrollHeight); }
                else if (ev === 'reply') { const el = messageEl(d); if (live) live.replaceWith(el); else msgs.append(el); live = el; release(); }
                else if (ev === 'note') note(d.text, d.level, d.title);
                // A reply built on a mistake is written again: the new one streams in its place.
                else if (ev === 'redo') { note(d.text, 'info'); if (live) live.remove(); live = null; raw = ''; stateTxt.textContent = 'Writing it again…'; }
                else if (ev === 'done') { if (d.message && live) { const el = messageEl(d.message); live.replaceWith(el); live = el; } if (d.overview) { o = d.overview; paintStatus(); } }
                else if (ev === 'error') note(d.error, 'error');
            });
        } catch (x) { lost = x; }
        if (lost) {
            // The connection dropped (the phone slept, the app was switched away): the server goes on
            // writing and saves the reply, so catch up from it instead of treating the turn as failed.
            const n = note('The connection dropped. The reply goes on on the server: catching up…', 'warning');
            stateTxt.textContent = 'Catching up…';
            let caught = false;
            for (let i = 0; i < 20 && !caught; i++) {
                try { await reload(); caught = true; } catch { await new Promise(r => setTimeout(r, 3000)); }
            }
            n.remove();
            if (!caught) note(lost.message, 'error');
            live = null;
            const mine = String((v.messages ?? []).filter(m => m.user).at(-1)?.text ?? '');
            // Saved on the server: nothing to give back. Not saved: the words go back in the box.
            if (caught && kind === 'send' && mine.trim() === text) pending = null;
        }
        if (live?.classList.contains('live')) live.remove();
        // Not saved: the words go back in the box to try again.
        if (pending) { pending.remove(); if (!input.value.trim()) { input.value = text; grow(); } }
        if (released) {
            tracking--;
            if (!busy && !tracking) stateTxt.textContent = '';
        } else {
            setBusy(false);
            if (matchMedia('(hover: hover)').matches) input.focus();
        }
    }

    const composer = h('form', { class: 'composer', onsubmit: e => { e.preventDefault(); run('send'); } },
        v.canPlay ? [actions, h('div', { class: 'cbox' }, h('label', { class: 'sr', for: 'move' }, 'Your next move'), input, sendBtn)] : h('p', { class: 'muted' }, v.needs));

    paintMessages(v.messages);
    paintStatus();
    show(h('div', { class: 'play' },
        left,
        h('main', { class: 'stage' },
            h('div', { class: 'hero', 'aria-hidden': 'true' }),
            h('header', { class: 'topbar' }, h('a', { class: 'round linkbtn', href: '#/', 'aria-label': 'Your stories' }, icon('back')), pill, h('div', { class: 'grow' }), hereBtn, phoneTab, storyMenu('')),
            bigTime, msgs, notes, h('div', { class: 'dock' }, director, chips, composer)),
        phoneBox,
        h('div', { class: 'scrim', onclick: () => document.body.classList.remove('phone-open') })));
    paintActions();
    window.scrollTo(0, document.body.scrollHeight);
}
// v0.99.19: keep your place when the phone turns. The page keeps its pixel offset, but the text reflows to the new
// width, so that offset lands somewhere else. Remember what you were reading (or that you were at the bottom),
// and put it back once the new width has settled.
const place = { width: window.innerWidth, bottom: true, i: null, frac: 0 };
function notePlace() {
    if (window.innerWidth !== place.width) return; // mid-turn: these scrolls come from the reflow, not from you
    const msgs = [...document.querySelectorAll('article.msg')];
    if (!msgs.length) return;
    place.bottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 80;
    const top = msgs.find(m => m.getBoundingClientRect().bottom > 0);
    place.i = top?.dataset.i ?? null;
    const r = top?.getBoundingClientRect();
    place.frac = r && r.height ? r.top / r.height : 0; // how far into that message you were (it reflows to a new height)
}
function restorePlace() {
    if (place.bottom) return window.scrollTo(0, document.documentElement.scrollHeight);
    const el = place.i != null && document.querySelector(`article.msg[data-i="${place.i}"]`);
    if (el) { const r = el.getBoundingClientRect(); window.scrollTo(0, window.scrollY + r.top - place.frac * r.height); }
}
let notePending = false;
window.addEventListener('scroll', () => { if (notePending) return; notePending = true; requestAnimationFrame(() => { notePending = false; notePlace(); }); }, { passive: true });
let turnTimer = null;
const turned = () => {
    if (window.innerWidth === place.width) return; // the keyboard or the address bar, not a turn
    clearTimeout(turnTimer);
    requestAnimationFrame(restorePlace);
    // Phones report the final size late; settle once more, then accept the new width.
    turnTimer = setTimeout(() => { restorePlace(); place.width = window.innerWidth; notePlace(); }, 350);
};
window.addEventListener('resize', turned);
window.addEventListener('orientationchange', () => setTimeout(turned, 50));
document.addEventListener('click', () => document.querySelectorAll('.menu').forEach(x => { x.hidden = true; }));
document.addEventListener('keydown', e => { if (e.key === 'Escape') { document.body.classList.remove('phone-open'); document.querySelectorAll('.menu').forEach(x => { x.hidden = true; }); } });

// ---------- users (admin) ----------
async function usersPage() {
    const { users } = await call('/api/users');
    const err = h('div', { class: 'err', role: 'alert' });
    const form = h('form', { class: 'card', onsubmit: async e => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(form));
        try { await call('/api/users', { method: 'POST', json: { name: d.name, password: d.password, admin: d.admin === 'on' } }); usersPage(); } catch (x) { err.textContent = x.message; }
    } }, h('div', { class: 'lbl' }, 'Add someone'),
        h('div', { class: 'field' }, h('label', { for: 'u-name' }, 'Name'), h('input', { id: 'u-name', name: 'name', required: true, autocomplete: 'off' })),
        h('div', { class: 'field' }, h('label', { for: 'u-pw' }, 'Password (10 or more characters)'), h('input', { id: 'u-pw', name: 'password', type: 'password', required: true, autocomplete: 'new-password' })),
        h('label', { style: 'display:flex;gap:8px;align-items:center;min-height:44px' }, h('input', { type: 'checkbox', name: 'admin' }), 'Admin (can add users and import from SillyTavern)'),
        err, h('button', { class: 'btn gold', type: 'submit' }, 'Add'));
    show(h('div', { class: 'page' }, h('div', { class: 'top' }, h('h1', {}, 'Users'), linkBtn('#/', '‹ Stories')),
        h('div', { class: 'list' }, users.map(u => h('div', { class: 'item' }, h('div', { class: 't', style: 'flex:1' }, u.name), h('div', { class: 's' }, u.admin ? 'admin' : 'player')))), form));
}

// ---------- routing ----------
// ---------- settings ----------
// Drawn from the server's list of fields; each change is saved as it is made.
async function settingsPage() {
    let v = await call('/api/settings');
    const status = h('div', { class: 'muted small', role: 'status', 'aria-live': 'polite' });
    const save = async (key, value, el) => {
        status.textContent = 'Saving…';
        try { v = await call('/api/settings', { method: 'POST', json: { [key]: value } }); status.textContent = 'Saved. It applies from the next turn.'; }
        catch (x) { status.textContent = x.message; if (el) { if (el.type === 'checkbox') el.checked = !el.checked; else el.value = v.values[key]; } }
    };
    const field = f => {
        const val = v.values[f.key];
        const id = `set-${f.key}`;
        if (f.type === 'bool') {
            const box = h('input', { type: 'checkbox', id, ...(val !== false ? { checked: true } : {}) });
            box.addEventListener('change', () => save(f.key, box.checked, box));
            return h('label', { class: 'set-row', for: id }, box, h('span', {}, f.label));
        }
        let input;
        if (f.type === 'int') input = h('input', { id, type: 'number', inputmode: 'numeric', min: f.min, max: f.max, value: val, class: 'set-num' });
        else {
            const opts = f.type === 'choice' ? f.choices
                : f.type === 'profile' ? [['', `The story model${v.story ? ` (${v.story.model})` : ''}`], ...v.profiles.map(p => [p.id, p.name])]
                : v.workflows.map(w => [w, w.replace(/\.json$/, '')]);
            if (f.type === 'workflow' && !opts.length) return h('p', { class: 'muted small' }, 'No ComfyUI workflows yet: bring your SillyTavern setup over.');
            input = h('select', { id, class: 'select' }, opts.map(([o, t]) => h('option', { value: o, ...(o === val ? { selected: true } : {}) }, t)));
        }
        input.addEventListener('change', () => save(f.key, f.type === 'int' ? Number(input.value) : input.value, input));
        return h('div', { class: 'set-field' }, h('label', { class: 'lbl', for: id }, f.label), h('div', { class: 'set-ctl' }, input, f.unit ? h('span', { class: 'muted small' }, f.unit) : null));
    };
    const groups = [...new Set(v.fields.map(f => f.group))];
    const conns = v.connections ? h('div', { class: 'card' }, h('div', { class: 'lbl' }, 'Model connections (shared by everyone)'),
        v.connections.map(c => connectionForm(c)),
        h('p', { class: 'muted small' }, 'Keys stay on the server: leave the key empty to keep the one that is set.')) : null;
    show(h('div', { class: 'page settings' },
        h('div', { class: 'top' }, h('h1', {}, 'Settings'), linkBtn('#/', '‹ Stories')),
        status,
        readingCard(v),
        groups.map(g => h('section', { class: 'card' }, h('div', { class: 'lbl' }, g), v.fields.filter(f => f.group === g).map(field))),
        await libraryCard(),
        conns));
}
// v0.99.22: the campaign library: what it holds, newer copies from a file or from SillyTavern's library.
async function libraryCard() {
    const box = h('section', { class: 'card lib' });
    const said = h('div', { class: 'muted small', role: 'status', 'aria-live': 'polite' });
    const tell = r => {
        const parts = [];
        if (r.added?.length) parts.push(`Added: ${r.added.join(', ')}.`);
        if (r.kept?.length && !r.added?.length) parts.push(`Already up to date (${[...new Set(r.kept)].join(', ')}).`);
        if (r.refused?.length) parts.push(`Not added: ${r.refused.join(' ')}`);
        said.textContent = parts.join(' ') || 'Nothing changed.';
    };
    const paint = async (r = null) => {
        let lib;
        try { lib = await call('/api/campaign-library'); } catch (x) { fill(box, h('p', { class: 'muted small' }, x.message)); return; }
        const kinds = [['campaign', 'Campaigns'], ['world', 'Worlds'], ['pack', 'Packs']];
        const file = h('input', { type: 'file', accept: '.json,application/json', class: 'sr-file', id: 'lib-file' });
        file.addEventListener('change', async () => {
            const f = file.files?.[0];
            if (!f) return;
            said.textContent = 'Adding…';
            try { const x = await call('/api/campaign-library', { method: 'POST', raw: await f.text() }); await paint(x); } catch (x) { said.textContent = x.message; }
        });
        const pull = lib.canPull ? h('button', { class: 'btn small', type: 'button', onclick: async e => {
            const b = e.currentTarget; b.disabled = true; said.textContent = 'Looking in SillyTavern\'s library…';
            try { const x = await call('/api/campaign-library/sillytavern', { method: 'POST' }); await paint(x); } catch (x) { said.textContent = x.message; b.disabled = false; }
        } }, 'Get newer from SillyTavern') : null;
        fill(box, h('div', { class: 'lbl' }, 'Campaign library'),
            h('p', { class: 'muted small' }, 'New stories start from these. A story already going keeps its copy until you choose "Update to …" in its ⋯ menu. A newer version always wins; an older one is never put back.'),
            kinds.map(([k, label]) => { const list = lib.items.filter(x => x.kind === k); return list.length ? h('div', { class: 'lib-group' }, h('div', { class: 'small muted' }, label), list.map(x => h('div', { class: 'lib-row' }, h('span', {}, x.title), h('span', { class: 'muted small' }, x.version)))) : null; }),
            lib.items.length ? null : h('p', { class: 'muted small' }, 'The library is empty.'),
            h('div', { class: 'row-btns' }, pull, h('label', { class: 'btn small', for: 'lib-file' }, 'Add a file…'), file),
            said);
        if (r) tell(r);
    };
    await paint();
    return box;
}
// ---------- review: what the tracker could not apply, repairs, slips, the player's own fixes ----------
async function reviewPage(id, said = '') {
    const r = await call(`/api/chats/${id}/review`);
    const status = h('p', { class: 'muted small', role: 'status' }, said);
    const act = async (body, btn) => {
        if (btn) btn.disabled = true;
        status.textContent = '';
        let x;
        try { x = await call(`/api/chats/${id}/review`, { method: 'POST', json: body }); }
        catch (e) { status.textContent = e.message; if (btn) btn.disabled = false; return; }
        await reviewPage(id, x.error ?? (x.applied ? `Applied ${x.applied} change${x.applied === 1 ? '' : 's'}.` : 'Done.'));
    };
    const json = (v, rows = 3) => h('textarea', { class: 'persona-desc code', rows, spellcheck: 'false' }, JSON.stringify(v, null, 1));
    const where = idx => idx >= 0 ? `Message #${idx}` : 'Message no longer in the story';
    const btn = (label, on, cls = 'btn small') => { const b = h('button', { class: cls, type: 'button' }, label); b.addEventListener('click', () => on(b)); return b; };
    const items = r.items.map(it => {
        const ta = json(it.op);
        return h('div', { class: 'card rv' }, h('div', { class: 'muted small' }, `${where(it.idx)} · ${it.reason}`), ta,
            h('div', { class: 'row-btns' }, btn('Dismiss', b => act({ action: 'dismiss', i: it.i }, b)),
                btn('Apply', b => { let op; try { op = JSON.parse(ta.value); } catch { status.textContent = 'That is not valid JSON.'; return; } act({ action: 'apply', i: it.i, op }, b); }, 'btn small gold')));
    });
    const own = json({ op: 'char.move', char: 'Name', to: 'Place' }, 4);
    own.value = '';
    own.placeholder = '{"op": "char.move", "char": "Robin Hale", "to": "Harbor View"}';
    show(h('div', { class: 'page settings review' },
        h('div', { class: 'top' }, h('h1', {}, 'Review tracking'), linkBtn(`#/chat/${id}`, '‹ Story')),
        h('p', { class: 'muted' }, r.title ?? ''),
        status,
        !r.engine ? h('p', { class: 'muted' }, 'This story has no tracked world.') : [
            r.lost.length ? h('section', { class: 'card' }, h('div', { class: 'lbl' }, 'Your fixes on a removed reply'),
                h('p', { class: 'muted small' }, 'Changes you made by hand (or with a button) on a reply that was later deleted or regenerated, so they no longer count. Restore puts them on the latest message, at the current story time.'),
                r.lost.map(e => h('div', { class: 'rv' }, h('div', { class: 'muted small' }, e.idx != null ? `Was on message #${e.idx}` : 'Was on a reply that is gone'), h('pre', { class: 'rv-code' }, e.ops.map(o => JSON.stringify(o)).join('\n')),
                    h('div', { class: 'row-btns' }, btn('Dismiss', b => act({ action: 'dismiss-lost', i: e.i }, b)), btn('Restore', b => act({ action: 'restore-lost', i: e.i }, b), 'btn small gold'))))) : null,
            h('section', { class: 'card' }, h('div', { class: 'lbl' }, `Waiting for review${r.items.length ? ` (${r.items.length})` : ''}`),
                h('p', { class: 'muted small' }, 'Changes the tracker proposed but the engine refused, with the reason. Fix the change if needed and apply it, or dismiss it.'),
                items.length ? items : h('p', { class: 'muted small' }, 'Nothing waiting.'),
                items.length > 1 ? h('div', { class: 'row-btns' }, btn('Dismiss all', b => confirm('Dismiss everything waiting for review?') && act({ action: 'clear' }, b))) : null),
            r.repairs.length ? h('section', { class: 'card' }, h('div', { class: 'lbl' }, 'Replies repaired'),
                h('p', { class: 'muted small' }, 'Wrong words the continuity check swapped for true ones. Undo puts the reply back as the model wrote it.'),
                r.repairs.map(x => h('div', { class: 'rv' }, h('div', { class: 'muted small' }, `Message #${x.idx}`), x.changes.map(c => h('div', { class: 'small' }, `"${c.find}" → "${c.fix || '(removed)'}"`)),
                    x.canUndo ? h('div', { class: 'row-btns' }, btn('Undo', b => act({ action: 'undo-repair', key: x.key }, b))) : null))) : null,
            r.slips.length ? h('section', { class: 'card' }, h('div', { class: 'lbl' }, 'Continuity slips'),
                h('p', { class: 'muted small' }, 'Things a reply said that the story contradicts. The next reply was told what is true; to fix the reply itself, edit it or regenerate it.'),
                r.slips.map(x => h('div', { class: 'rv' }, h('div', { class: 'muted small' }, String(x.at).replace('T', ' ').slice(0, 16)), h('div', { class: 'small' }, `Said: ${x.said}`), h('div', { class: 'small' }, `True: ${x.truth}`)))) : null,
            h('section', { class: 'card' }, h('div', { class: 'lbl' }, 'Fix by hand'),
                h('p', { class: 'muted small' }, 'One change, or a list of them, as JSON (see OPS-REFERENCE; an AI assistant can write one for you). It applies after the latest message and stays if that reply is regenerated.'),
                own, h('div', { class: 'row-btns' }, btn('Apply', b => { let op; try { op = JSON.parse(own.value); } catch { status.textContent = 'That is not valid JSON.'; return; } act({ action: 'ops', op }, b); }, 'btn small gold'))),
        ]));
}
// Personas that share a name (SillyTavern keeps several) are told apart by the start of their description.
function personaLabel(p, all) {
    if (all.filter(x => x.name === p.name).length < 2) return p.name;
    const d = p.description.replace(/\s+/g, ' ').trim();
    return `${p.name} (${d ? `${d.slice(0, 28)}${d.length > 28 ? '…' : ''}` : 'no description'})`;
}
// Personas: who you play. The description is what the story model reads about your character.
async function personasPage() {
    const { personas } = await call('/api/library');
    const form = p => {
        const err = h('div', { class: 'err small', role: 'alert' });
        const f = h('form', { class: 'card persona-form' },
            h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Name'), h('input', { name: 'name', value: p?.name ?? '', required: true, maxlength: 80, autocomplete: 'off' })),
            h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Description: who they are, how they look, what the story should know'), h('textarea', { name: 'description', rows: 6, class: 'persona-desc' }, p?.description ?? '')),
            h('div', { class: 'row-btns' }, err, h('button', { class: 'btn small gold', type: 'submit' }, p ? 'Save' : 'Add persona')));
        f.addEventListener('submit', async e => {
            e.preventDefault();
            err.textContent = '';
            const d = Object.fromEntries(new FormData(f));
            try { await call(p ? `/api/personas/${p.id}` : '/api/personas', { method: 'POST', json: d }); if (p) err.textContent = 'Saved. Stories read it from their next turn.'; else route(); }
            catch (x) { err.textContent = x.message; }
        });
        return f;
    };
    show(h('div', { class: 'page settings' },
        h('div', { class: 'top' }, h('h1', {}, 'Personas'), linkBtn('#/', '‹ Stories')),
        h('p', { class: 'muted' }, 'Who you play. Pick one for a story when you start it, or from the story\u2019s menu (Who you play…).'),
        personas.map(form),
        h('div', { class: 'lbl' }, 'A new persona'),
        form(null)));
}
function connectionForm(c) {
    const err = h('div', { class: 'err small', role: 'alert' });
    const inp = (name, label, value, extra = {}) => h('label', { class: 'field' }, h('span', { class: 'lbl' }, label), h('input', { name, value: value ?? '', autocomplete: 'off', ...extra }));
    const f = h('form', { class: 'conn' }, h('div', { class: 't' }, c.id === 'main' ? `${c.name} · the story model` : c.name),
        h('div', { class: 'grid2' }, inp('model', 'Model', c.model), inp('url', 'Address', c.url), inp('key', c.hasKey ? 'Key (set; type to replace)' : 'Key (none set)', '', { type: 'password', autocomplete: 'new-password' })),
        h('div', { class: 'row-btns' }, err, h('button', { class: 'btn small gold', type: 'submit' }, 'Save')));
    f.addEventListener('submit', async e => {
        e.preventDefault();
        err.textContent = '';
        const d = Object.fromEntries(new FormData(f));
        if (!d.key) delete d.key;
        try { await call(`/api/connections/${encodeURIComponent(c.id)}`, { method: 'POST', json: d }); err.textContent = 'Saved.'; f.elements.key.value = ''; }
        catch (x) { err.textContent = x.message; }
    });
    return f;
}

async function route() {
    document.body.classList.remove('phone-open');
    try {
        const who = await call('/api/me');
        me = who.user;
        applyReading(who.reading);
    } catch (e) {
        if (e.status !== 401) return show(h('div', { class: 'gate' }, h('p', { class: 'err' }, e.message)));
        const { needsAdmin } = await call('/api/setup');
        return needsAdmin ? setupPage() : signInPage();
    }
    const hash = location.hash;
    try {
        const rv = hash.match(/^#\/chat\/(\d+)\/review$/);
        if (rv) return await reviewPage(rv[1]);
        const chat = hash.match(/^#\/chat\/(\d+)$/);
        if (chat) return await chatPage(chat[1]);
        if (hash === '#/users' && me.admin) return await usersPage();
        if (hash === '#/settings') return await settingsPage();
        if (hash === '#/personas') return await personasPage();
        return await chatsPage();
    } catch (e) {
        show(h('div', { class: 'page' }, h('p', { class: 'err' }, e.message), h('a', { href: '#/' }, 'Back to your stories')));
    }
}
addEventListener('hashchange', route);
route();
