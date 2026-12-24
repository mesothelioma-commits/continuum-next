// Continuum app screens: setup, sign-in, chats and import, a read-only story view, users.
// Pages are built with DOM calls and textContent only: chat text never becomes HTML.

const app = document.getElementById('app');

function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs ?? {})) {
        if (v == null || v === false) continue;
        if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k === 'class') el.className = v;
        else if (k === 'style') el.style.cssText = v;
        else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    return el;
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

const show = (...nodes) => app.replaceChildren(...nodes);
const go = hash => { location.hash = hash; };
const money = c => `${c < 0 ? '-' : ''}$${(Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: Math.abs(c) % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const when = ms => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
let me = null;

// ---------- story text: paragraphs, *actions* in italics ----------
function storyBody(text) {
    const body = h('div', { class: 'body' });
    for (const para of String(text).split(/\n\s*\n|\n/).map(p => p.trim()).filter(Boolean)) {
        const p = h('p');
        String(para).split(/(\*[^*]+\*)/).forEach(bit => {
            if (/^\*[^*]+\*$/.test(bit)) p.append(h('em', {}, bit.slice(1, -1)));
            else if (bit) p.append(bit);
        });
        body.append(p);
    }
    return body;
}

// ---------- gate ----------
function gate(title, fields, button, onSubmit, extra = null) {
    const err = h('div', { class: 'err', role: 'alert' });
    const form = h('form', { onsubmit: async e => {
        e.preventDefault();
        err.textContent = '';
        const data = Object.fromEntries(new FormData(form));
        try { await onSubmit(data); } catch (x) { err.textContent = x.message; }
    } },
        h('h1', {}, title),
        extra,
        fields.map(([name, label, type, auto]) => h('div', { class: 'field' }, h('label', { for: `f-${name}` }, label), h('input', { id: `f-${name}`, name, type, autocomplete: auto, required: true }))),
        err,
        h('button', { class: 'btn gold', type: 'submit' }, button));
    show(h('div', { class: 'gate' }, form));
}

const signInPage = () => gate('Continuum', [['name', 'Name', 'text', 'username'], ['password', 'Password', 'password', 'current-password']], 'Sign in',
    async d => { await call('/api/login', { method: 'POST', json: d }); route(); });

const setupPage = () => gate('Welcome', [['code', 'Setup code', 'text', 'off'], ['name', 'Your name', 'text', 'username'], ['password', 'Password (10 or more characters)', 'password', 'new-password']], 'Make the admin account',
    async d => { await call('/api/setup', { method: 'POST', json: d }); route(); },
    h('p', { class: 'muted' }, 'The setup code is in the server\u2019s log. This account can add everyone else.'));

// ---------- chats ----------
async function chatsPage() {
    const { chats } = await call('/api/chats');
    const list = h('div', { class: 'list' }, chats.length ? chats.map(c => h('a', { class: 'item', href: `#/chat/${c.id}` },
        h('div', { style: 'flex:1;min-width:0' }, h('div', { class: 't' }, c.title), h('div', { class: 's' }, [c.character, c.persona && `as ${c.persona}`, `${c.count} messages`, `added ${when(c.created)}`].filter(Boolean).join(' · '))),
    )) : h('p', { class: 'muted' }, 'No chats yet. Import one below.'));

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
        fromSt.append(h('p', { class: 'muted', style: 'margin:0' }, 'To play here, first bring over your setup: characters, personas, the model connections and their settings, and the shared world\u2019s history and news. Running it again updates them.'),
            h('div', { style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap' }, pick, h('button', { class: 'btn small gold', onclick: async e => {
                e.target.disabled = true; out.textContent = 'Bringing it over…';
                try { const r = await call('/api/import/sillytavern/setup', { method: 'POST', json: { stUser: pick.value } }); out.textContent = `Done: ${r.characters} characters, ${r.personas} personas, ${r.connections} model connections${r.keySet ? ' (with the key)' : ' (no key found)'}, ${r.files} world files.`; } catch (x) { out.textContent = x.message; }
                e.target.disabled = false;
            } }, 'Bring over my setup'), out),
            h('div', { class: 'lbl', style: 'margin-top:8px' }, 'Chats'));
        const byChar = new Map();
        for (const c of st) (byChar.get(c.character) ?? byChar.set(c.character, []).get(c.character)).push(c);
        for (const [ch, files] of byChar) fromSt.append(h('details', {}, h('summary', {}, `${ch} (${files.length})`),
            h('div', { class: 'list', style: 'margin-top:8px' }, files.slice(0, 30).map(c => h('div', { class: 'item' },
                h('div', { style: 'flex:1;min-width:0' }, h('div', { class: 't', style: 'font-size:13px;word-break:break-all' }, c.file), h('div', { class: 's' }, `${(c.size / 1e6).toFixed(1)} MB · changed ${when(c.modified)}`)),
                h('button', { class: 'btn small', onclick: async e => {
                    e.target.disabled = true; e.target.textContent = 'Importing…';
                    try { const { id } = await call('/api/import/sillytavern', { method: 'POST', json: { path: c.path } }); go(`#/chat/${id}`); } catch (x) { e.target.textContent = x.message; }
                } }, 'Import a copy'))))));
    }).catch(x => { fromSt.lastChild.textContent = x.message; });

    show(h('div', { class: 'page' },
        h('div', { class: 'top' }, h('h1', {}, 'Your stories'), h('div', { style: 'display:flex;gap:8px' },
            me.admin && h('a', { class: 'btn small', href: '#/users', style: 'display:inline-flex;align-items:center;text-decoration:none;color:inherit' }, 'Users'),
            h('button', { class: 'btn small', onclick: async () => { await call('/api/logout', { method: 'POST' }); route(); } }, `Sign out ${me.name}`))),
        list, upload, me.admin && fromSt));
}

// ---------- one chat: read and play ----------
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

function messageEl(m, { onVersion } = {}) {
    const el = h('article', { class: `msg ${m.system ? 'sys' : m.user ? 'user' : 'ai'}`, 'data-i': m.i },
        h('div', { class: 'lbl who' }, m.user ? `You · ${m.name}` : m.name), storyBody(m.text));
    if (!m.user && !m.system && m.versions > 1 && onVersion) el.append(h('div', { class: 'versions' },
        h('button', { class: 'btn small', 'aria-label': 'Earlier version', disabled: m.version <= 1, onclick: () => onVersion(m.i, m.version - 1) }, '‹'),
        h('span', { class: 'muted' }, `${m.version} of ${m.versions}`),
        h('button', { class: 'btn small', 'aria-label': 'Later version', disabled: m.version >= m.versions, onclick: () => onVersion(m.i, m.version + 1) }, '›')));
    return el;
}

function sidePanel(v, o) {
    const side = h('aside', { class: 'side' });
    if (!v.engine) side.append(h('p', { class: 'muted' }, 'Continuum Next is not on in this chat, so there is no world to show.'));
    if (o?.objective) side.append(h('div', { class: 'lbl' }, o.objective.label ?? 'Objective'), h('div', { class: 'card' },
        h('div', { style: 'font-weight:600' }, o.objective.title), h('div', { class: 'bar' }, h('div', { style: `width:${Math.max(0, Math.min(100, o.objective.pct ?? 0))}%` })),
        h('div', { class: 'row' }, h('span', {}, `${money(o.objective.onHand)} of ${money(o.objective.owed)}`), h('span', {}, o.objective.dueText ?? '')),
        o.objective.leftText && h('div', { class: 'muted', style: 'font-size:12.5px' }, o.objective.leftText)));
    if (o?.next) side.append(h('div', { class: 'lbl' }, 'Next'), h('div', { class: 'card' }, h('div', { style: 'font-weight:600' }, o.next.title), h('div', { class: 'muted' }, o.next.at)));
    if (o?.needs?.items?.length) side.append(h('div', { class: 'lbl' }, 'Needs you'), o.needs.items.map(n => h('div', { class: 'note' }, h('div', { style: 'font-weight:600' }, n.text), n.detail && h('div', { class: 'muted' }, n.detail))));
    if (o?.money) side.append(h('div', { class: 'lbl' }, 'Money'), h('div', { class: 'card' },
        [...(o.money.shared ?? []), ...(o.money.people ?? []).flatMap(p => p.accounts)].map(a => h('div', { class: 'row' }, h('span', {}, a.name), h('span', { style: 'color:var(--text)' }, money(a.cents))))));
    return side;
}

async function chatPage(id, last = 60) {
    let v = await call(`/api/chats/${id}?last=${last}`);
    let busy = false;
    const when = h('div', { class: 'when' }), where = h('div', { class: 'where' });
    const setStatus = o => { when.textContent = o?.scene ? `${o.scene.date} · ${o.scene.time}` : v.title; where.textContent = o?.scene?.place ?? v.character ?? ''; };
    setStatus(v.overview);
    let side = sidePanel(v, v.overview);
    const notes = h('div', { class: 'notes', role: 'status', 'aria-live': 'polite' });
    const note = (text, level = 'info') => { notes.append(h('div', { class: `note ${level}` }, text)); };

    const onVersion = async (i, version) => {
        if (busy) return;
        try { const m = await call(`/api/chats/${id}/version`, { method: 'POST', json: { index: i, version } }); msgs.querySelector(`[data-i="${i}"]`)?.replaceWith(messageEl(m, { onVersion })); } catch (x) { note(x.message, 'error'); }
    };
    const msgs = h('div', { class: 'msgs' },
        v.from > 0 && h('button', { class: 'btn small more', onclick: () => chatPage(id, last + 100) }, `Show earlier (${v.from} more)`),
        v.messages.map(m => messageEl(m, { onVersion })));

    const input = h('textarea', { class: 'composer-input', rows: 3, 'aria-label': `What ${v.persona ?? 'you'} says or does`, placeholder: `What ${v.persona ?? 'you'} says or does…` });
    const sendBtn = h('button', { class: 'btn gold', type: 'submit' }, 'Send');
    const regenBtn = h('button', { class: 'btn', type: 'button', onclick: () => run('regenerate') }, 'Regenerate');
    const stopBtn = h('button', { class: 'btn', type: 'button', hidden: true, onclick: () => call(`/api/chats/${id}/stop`, { method: 'POST' }).catch(() => {}) }, 'Stop');
    const state = h('span', { class: 'muted composer-state' });
    const setBusy = (b, label = '') => { busy = b; sendBtn.disabled = b; regenBtn.disabled = b; stopBtn.hidden = !b; state.textContent = label; };

    async function run(kind) {
        if (busy || !v.canPlay) return;
        const text = input.value.trim();
        if (kind === 'send' && !text) return;
        notes.replaceChildren();
        setBusy(true, 'Writing…');
        let live = null, liveBody = null, raw = '';
        const startLive = () => {
            if (kind === 'regenerate') { const lastAi = [...msgs.querySelectorAll('article.msg')].at(-1); if (lastAi?.classList.contains('ai')) lastAi.remove(); }
            live = h('article', { class: 'msg ai live' }, h('div', { class: 'lbl who' }, v.character), liveBody = h('div', { class: 'body' }));
            msgs.append(live);
        };
        try {
            await streamCall(`/api/chats/${id}/${kind}`, kind === 'send' ? { text } : {}, (ev, d) => {
                if (ev === 'user') { input.value = ''; msgs.append(messageEl(d)); startLive(); }
                else if (ev === 'text') { if (!live) startLive(); raw += d; liveBody.replaceWith(liveBody = storyBody(raw)); live.append(liveBody); window.scrollTo(0, document.body.scrollHeight); }
                else if (ev === 'reply') { const el = messageEl(d, { onVersion }); live ? live.replaceWith(el) : msgs.append(el); live = el; setBusy(true, 'Updating the world…'); }
                else if (ev === 'note') note(d.text, d.level);
                else if (ev === 'done') { if (d.message && live) live.replaceWith(live = messageEl(d.message, { onVersion })); if (d.overview) { setStatus(d.overview); const s2 = sidePanel(v, d.overview); side.replaceWith(s2); side = s2; } }
                else if (ev === 'error') note(d.error, 'error');
            });
        } catch (x) { note(x.message, 'error'); }
        if (live?.classList.contains('live') && !raw) live.remove();
        setBusy(false);
        input.focus();
    }

    const composer = h('form', { class: 'composer', onsubmit: e => { e.preventDefault(); run('send'); } },
        v.canPlay ? [input, h('div', { class: 'composer-row' }, state, h('div', { style: 'display:flex;gap:8px' }, stopBtn, regenBtn, sendBtn))] : h('p', { class: 'muted' }, v.needs));
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); run('send'); } });

    show(h('div', { class: 'stage' },
        h('section', { class: 'story' },
            h('header', { class: 'status' },
                h('a', { href: '#/', class: 'btn small', style: 'display:inline-flex;align-items:center;text-decoration:none;color:inherit', 'aria-label': 'Back to your stories' }, '‹ Stories'),
                h('div', { style: 'text-align:right' }, when, where)),
            msgs, notes, composer),
        side));
    window.scrollTo(0, document.body.scrollHeight);
}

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
    show(h('div', { class: 'page' }, h('div', { class: 'top' }, h('h1', {}, 'Users'), h('a', { href: '#/', class: 'btn small', style: 'display:inline-flex;align-items:center;text-decoration:none;color:inherit' }, '‹ Stories')),
        h('div', { class: 'list' }, users.map(u => h('div', { class: 'item' }, h('div', { class: 't', style: 'flex:1' }, u.name), h('div', { class: 's' }, u.admin ? 'admin' : 'player')))), form));
}

// ---------- routing ----------
async function route() {
    try {
        me = (await call('/api/me')).user;
    } catch (e) {
        if (e.status !== 401) return show(h('div', { class: 'gate' }, h('p', { class: 'err' }, e.message)));
        const { needsAdmin } = await call('/api/setup');
        return needsAdmin ? setupPage() : signInPage();
    }
    const hash = location.hash;
    try {
        const chat = hash.match(/^#\/chat\/(\d+)$/);
        if (chat) return await chatPage(chat[1]);
        if (hash === '#/users' && me.admin) return await usersPage();
        return await chatsPage();
    } catch (e) {
        show(h('div', { class: 'page' }, h('p', { class: 'err' }, e.message), h('a', { href: '#/' }, 'Back to your stories')));
    }
}
addEventListener('hashchange', route);
route();
