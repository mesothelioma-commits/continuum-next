// The story model's prompt, built the way SillyTavern builds a chat-completion prompt from a
// preset: the preset's prompts in their order, the character card and persona in their slots,
// the chat history newest-first until the context is full, notes injected at a depth, and the
// example dialogues in whatever room is left.

// About 4.2 characters a token: SillyTavern's count for the same story prompt (65,536 tokens held
// 270,568 characters of English prose), so the app keeps as much history as it did.
export const estimateTokens = text => Math.ceil(String(text ?? '').length / 4.2);
const msgTokens = m => estimateTokens(m.content) + 4 + (m.name ? estimateTokens(m.name) : 0);

const ROLES = ['system', 'user', 'assistant'];
const roleName = r => (typeof r === 'number' ? ROLES[r] ?? 'system' : ROLES.includes(r) ? r : 'system');

/** SillyTavern's common macros ({{char}}, {{user}}, {{newline}}, comments, dates). Others are left as they are. */
export function macros(text, v) {
    const now = v.now ?? new Date();
    const map = {
        char: v.char, user: v.user, persona: v.persona ?? '', description: v.description ?? '', personality: v.personality ?? '', scenario: v.scenario ?? '',
        mesexamples: v.mesExamples ?? '', newline: '\n', original: v.original ?? '', model: v.model ?? '',
        time: now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }), date: now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
        weekday: now.toLocaleDateString('en-US', { weekday: 'long' }), isotime: now.toTimeString().slice(0, 5), isodate: now.toISOString().slice(0, 10),
    };
    let s = String(text ?? '').replace(/\{\{\/\/[\s\S]*?\}\}/g, '');
    s = s.replace(/\{\{([a-zA-Z]+)\}\}/g, (all, k) => (k.toLowerCase() in map ? String(map[k.toLowerCase()] ?? '') : all));
    s = s.replace(/<USER>/gi, v.user).replace(/<BOT>/gi, v.char).replace(/<CHAR>/gi, v.char);
    return s.replace(/\s*\{\{trim\}\}\s*/g, '');
}

/** Example dialogues: blocks split at <START>, each line group a turn of the user or the character. */
export function exampleBlocks(text, user, char) {
    const blocks = [];
    for (const part of String(text ?? '').split(/<START>/i).map(x => x.trim()).filter(Boolean)) {
        const turns = [];
        for (const line of part.split('\n')) {
            const u = line.startsWith(`${user}:`), c = line.startsWith(`${char}:`);
            if (u || c) turns.push({ role: 'system', name: u ? 'example_user' : 'example_assistant', content: line.slice((u ? user : char).length + 1).trim() });
            else if (turns.length) turns.at(-1).content += `\n${line}`;
        }
        for (const t of turns) t.content = t.content.trim();
        if (turns.length) blocks.push(turns);
    }
    return blocks;
}

/**
 * The messages to send.
 * - `chat`: the story's messages as the model should see them (hidden ones already left out)
 * - `ext`: notes from the engine and the card: { key: { value, position, depth, role } };
 *   position 1 puts a note in the chat `depth` messages from the end, 0 and 2 near the top
 * Returns { messages, first } where `first` is the index in `chat` of the oldest message that fit.
 */
export function buildPrompt({ preset, card, persona, chat, ext = {}, prefer = { characterPrompt: true, characterJailbreak: true }, maxContext, maxTokens, now }) {
    const user = persona?.name ?? 'User', char = card.name;
    const v = { char, user, persona: persona?.description ?? '', description: card.description, personality: card.personality, scenario: card.scenario, mesExamples: card.mes_example, now };
    const sub = t => macros(t, v);
    const byId = Object.fromEntries(preset.prompts.map(p => [p.identifier, p]));
    const budget = (maxContext ?? preset.openai_max_context ?? 8192) - (maxTokens ?? preset.openai_max_tokens ?? 512);

    // Notes in the chat at a depth, as SillyTavern groups them: per depth, system then user then
    // assistant; extension notes joined in key order.
    const inChat = [];
    for (const [key, e] of Object.entries(ext).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
        if (!e?.value?.trim()) continue;
        if (Number(e.position) === 1) inChat.push({ depth: Number(e.depth) || 0, role: roleName(Number(e.role)), content: sub(e.value).trim(), key });
    }
    const top = Object.entries(ext).filter(([, e]) => e?.value?.trim() && [0, 2].includes(Number(e.position))).map(([, e]) => ({ role: 'system', content: sub(e.value).trim() }));
    for (const o of preset.order) {
        const p = byId[o.identifier];
        if (o.enabled && p && !p.marker && p.injection_position === 1 && p.content?.trim()) inChat.push({ depth: p.injection_depth, role: roleName(p.role), content: sub(p.content).trim(), order: p.injection_order });
    }
    if (persona?.description && Number(persona.position) === 4) inChat.push({ depth: persona.depth ?? 2, role: roleName(persona.role ?? 0), content: sub(persona.description).trim() });

    // The history newest first, with the depth notes spliced in, then turned back around.
    const history = chat.map((m, i) => ({ role: m.extra?.type === 'narrator' ? 'system' : m.is_user ? 'user' : 'assistant', content: sub(String(m.mes ?? '')).replace(/\r/g, ''), i: m._i ?? i })).reverse();
    const maxDepth = Math.max(-1, ...inChat.map(x => x.depth));
    let inserted = 0;
    for (let d = 0; d <= maxDepth; d++) {
        const here = [];
        for (const role of ROLES) {
            const text = inChat.filter(x => x.depth === d && x.role === role).map(x => x.content).join('\n');
            if (text) here.push({ role, content: text, injected: true });
        }
        if (here.length) { history.splice(d + inserted, 0, ...here); inserted += here.length; }
    }

    // The fixed prompts, in the preset's order.
    const parts = [];
    for (const o of preset.order) {
        if (!o.enabled) continue;
        const p = byId[o.identifier];
        const id = o.identifier;
        if (id === 'chatHistory' || id === 'dialogueExamples') { parts.push({ slot: id }); continue; }
        let content = '';
        if (id === 'main') content = prefer.characterPrompt && card.system_prompt ? macros(card.system_prompt, { ...v, original: p?.content ?? '' }) : sub(p?.content ?? '');
        else if (id === 'jailbreak') content = prefer.characterJailbreak && card.post_history_instructions ? macros(card.post_history_instructions, { ...v, original: p?.content ?? '' }) : sub(p?.content ?? '');
        else if (id === 'personaDescription') content = persona?.description && Number(persona.position ?? 0) === 0 ? sub(persona.description) : '';
        else if (id === 'charDescription') content = sub(card.description);
        else if (id === 'charPersonality') content = card.personality ? sub((preset.personality_format ?? '{{personality}}').replace(/\{\{personality\}\}/gi, card.personality)) : '';
        else if (id === 'scenario') content = card.scenario ? sub((preset.scenario_format ?? '{{scenario}}').replace(/\{\{scenario\}\}/gi, card.scenario)) : '';
        else if (id === 'worldInfoBefore' || id === 'worldInfoAfter') content = '';
        else if (p && !p.marker && p.injection_position !== 1) content = sub(p.content ?? '');
        if (content.trim()) parts.push({ msg: { role: id === 'main' || id === 'jailbreak' ? 'system' : roleName(p?.role ?? 'system'), content } });
        if (id === 'main') for (const t of top) parts.push({ msg: t });
    }

    // Room: fixed prompts first, then the history newest first, then example dialogues.
    let used = parts.reduce((n, x) => n + (x.msg ? msgTokens(x.msg) : 0), 0);
    const newChat = { role: 'system', content: sub(preset.new_chat_prompt ?? '[Start a new Chat]') };
    if (newChat.content) used += msgTokens(newChat);
    // v0.99.92 (audit LLM-105): everything up to and including the newest chat message is always sent (the notes
    // placed after it and the message itself): stopping at the first that did not fit could leave out the
    // player's own words. Older messages fill what room is left. `over` says the must-sends alone did not fit.
    const kept = [];
    const lastChat = history.findIndex(m => m.i != null);
    let over = false;
    for (const [k, m] of history.entries()) {
        const t = msgTokens(m);
        if (used + t > budget) {
            if (k > lastChat) break;
            over = true;
        }
        used += t;
        kept.push(m);
    }
    kept.reverse();
    const first = kept.find(m => m.i != null)?.i ?? chat.length;
    const examples = [];
    for (const block of exampleBlocks(sub(card.mes_example), user, char)) {
        const head = { role: 'system', content: sub(preset.new_example_chat_prompt ?? '[Example Chat]') };
        const t = [head, ...block].reduce((n, m) => n + msgTokens(m), 0);
        if (used + t > budget) break;
        used += t;
        examples.push(head, ...block);
    }

    let messages = [];
    for (const x of parts) {
        if (x.msg) messages.push(x.msg);
        else if (x.slot === 'dialogueExamples') messages.push(...examples);
        else if (x.slot === 'chatHistory') {
            if (newChat.content) messages.push(newChat);
            messages.push(...kept.map(({ role, content }) => ({ role, content })));
        }
    }
    messages = messages.map(m => ({ ...m, content: m.content.replace(/\r/g, '') }));
    return { messages, first, tokens: used, over };
}

/** The request body for an OpenAI-style chat completion, with the preset's samplers and extra fields. */
export function requestBody(conn, messages, { stream = false, maxTokens, temperature } = {}) {
    const p = conn.preset ?? {};
    const body = {
        model: conn.model, messages, stream,
        max_tokens: maxTokens ?? p.openai_max_tokens ?? 1024,
        temperature: temperature ?? p.temperature,
        presence_penalty: p.presence_penalty, frequency_penalty: p.frequency_penalty, top_p: p.top_p,
        ...(p.top_k ? { top_k: p.top_k } : {}),
        ...(conn.stop?.length ? { stop: conn.stop } : {}),
        ...(p.extra ?? {}),
    };
    for (const k of Object.keys(body)) if (body[k] === undefined) delete body[k];
    return body;
}
