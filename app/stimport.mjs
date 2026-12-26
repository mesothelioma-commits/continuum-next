// Reading what the app takes over from SillyTavern: character cards (PNG), personas, the story
// model's connection and prompt preset, saved connection profiles, and the engine's settings.
import { inflateSync } from 'node:zlib';

/** The text chunks of a PNG file ({ keyword: Buffer }). */
export function pngText(buf) {
    const out = {};
    if (!Buffer.isBuffer(buf) || buf.readUInt32BE(0) !== 0x89504e47) return out;
    for (let i = 8; i + 8 <= buf.length;) {
        const n = buf.readUInt32BE(i), type = buf.toString('latin1', i + 4, i + 8), d = buf.subarray(i + 8, i + 8 + n);
        i += 12 + n;
        if (type === 'tEXt') {
            const z = d.indexOf(0);
            out[d.toString('latin1', 0, z)] = d.subarray(z + 1);
        } else if (type === 'zTXt') {
            const z = d.indexOf(0);
            try { out[d.toString('latin1', 0, z)] = inflateSync(d.subarray(z + 2)); } catch { /* unreadable chunk */ }
        } else if (type === 'IEND') break;
    }
    return out;
}

/** A character card's fields (V2 or V3, as SillyTavern writes them), or null. */
export function readCard(buf) {
    const t = pngText(buf);
    for (const key of ['ccv3', 'chara']) {
        if (!t[key]) continue;
        try {
            const j = JSON.parse(Buffer.from(t[key].toString('latin1'), 'base64').toString('utf8'));
            const d = j.data ?? j;
            if (!d?.name) continue;
            return {
                name: String(d.name),
                description: String(d.description ?? ''),
                personality: String(d.personality ?? ''),
                scenario: String(d.scenario ?? ''),
                first_mes: String(d.first_mes ?? ''),
                mes_example: String(d.mes_example ?? ''),
                system_prompt: String(d.system_prompt ?? ''),
                post_history_instructions: String(d.post_history_instructions ?? ''),
                alternate_greetings: Array.isArray(d.alternate_greetings) ? d.alternate_greetings.map(String) : [],
                depth_prompt: d.extensions?.depth_prompt?.prompt ? { prompt: String(d.extensions.depth_prompt.prompt), depth: Number(d.extensions.depth_prompt.depth ?? 4), role: String(d.extensions.depth_prompt.role ?? 'system') } : null,
                creator_notes: String(d.creator_notes ?? ''),
            };
        } catch { /* try the other chunk */ }
    }
    return null;
}

/** SillyTavern's personas: [{ avatar, name, description, position, depth, role }]. */
export function readPersonas(settings) {
    const pu = settings?.power_user ?? {};
    return Object.entries(pu.personas ?? {}).map(([avatar, name]) => {
        const d = pu.persona_descriptions?.[avatar] ?? {};
        return { avatar, name: String(name), description: String(d.description ?? ''), position: Number(d.position ?? 0), depth: Number(d.depth ?? 2), role: Number(d.role ?? 0), characters: (d.connections ?? []).filter(c => c.type === 'character').map(c => String(c.id)) };
    });
}

/**
 * The small YAML SillyTavern's "include body parameters" box takes: `key: value` lines, nested maps
 * by indentation, values as JSON, numbers, booleans or bare strings. Anything else is refused.
 */
export function parseYamlish(text) {
    const root = {};
    const stack = [{ indent: -1, obj: root }];
    for (const raw of String(text ?? '').split(/\r?\n/)) {
        if (!raw.trim() || raw.trim().startsWith('#')) continue;
        const indent = raw.match(/^ */)[0].length;
        const m = raw.trim().match(/^("?)([^":]+)\1\s*:\s*(.*)$/);
        if (!m) throw new Error(`Cannot read the line "${raw.trim()}"`);
        while (stack.length > 1 && indent <= stack.at(-1).indent) stack.pop();
        const parent = stack.at(-1).obj, key = m[2].trim(), v = m[3].trim();
        if (v === '') { parent[key] = {}; stack.push({ indent, obj: parent[key] }); continue; }
        parent[key] = scalar(v);
    }
    return root;
}
function scalar(v) {
    if (/^(true|false)$/i.test(v)) return v.toLowerCase() === 'true';
    if (/^null$/i.test(v)) return null;
    if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
    if (/^["[{]/.test(v)) { try { return JSON.parse(v); } catch { /* a quoted string YAML-style */ } }
    if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'");
    return v;
}

const PRESET_KEYS = ['temperature', 'frequency_penalty', 'presence_penalty', 'top_p', 'top_k', 'top_a', 'min_p', 'repetition_penalty', 'openai_max_context', 'openai_max_tokens', 'names_behavior', 'squash_system_messages',
    'new_chat_prompt', 'new_example_chat_prompt', 'continue_nudge_prompt', 'impersonation_prompt', 'wi_format', 'scenario_format', 'personality_format', 'send_if_empty', 'seed', 'reasoning_effort', 'custom_include_body', 'custom_exclude_body', 'stream_openai'];

/** A prompt preset: the prompts, their order (the global order), and the samplers. */
export function readPreset(o, { name = '' } = {}) {
    const order = (o.prompt_order ?? []).find(x => x.character_id === 100001) ?? (o.prompt_order ?? [])[0];
    const p = { name: name || o.preset_settings_openai || 'Imported', prompts: (o.prompts ?? []).map(x => ({ identifier: x.identifier, name: x.name, role: x.role ?? 'system', content: x.content ?? '', marker: !!x.marker, system_prompt: !!x.system_prompt, injection_position: Number(x.injection_position ?? 0), injection_depth: Number(x.injection_depth ?? 4), injection_order: Number(x.injection_order ?? 100) })), order: (order?.order ?? []).map(x => ({ identifier: x.identifier, enabled: !!x.enabled })) };
    for (const k of PRESET_KEYS) if (k in o) p[k] = o[k];
    // SillyTavern's live settings name some samplers differently from its preset files.
    const LIVE = { temp_openai: 'temperature', freq_pen_openai: 'frequency_penalty', pres_pen_openai: 'presence_penalty', top_p_openai: 'top_p', top_k_openai: 'top_k', top_a_openai: 'top_a', min_p_openai: 'min_p', repetition_penalty_openai: 'repetition_penalty' };
    for (const [live, k] of Object.entries(LIVE)) if (live in o) p[k] = o[live];
    p.extra = o.custom_include_body ? parseYamlish(o.custom_include_body) : {};
    return p;
}

/** The connection secrets SillyTavern keeps: the active value of a key (old and new file layouts). */
export function secretValue(secrets, key) {
    const v = secrets?.[key];
    if (typeof v === 'string') return v;
    if (Array.isArray(v)) return String((v.find(x => x.active) ?? v[0])?.value ?? '');
    return '';
}

/** Stopping strings the user set (a JSON list or plain text). */
export function stopStrings(pu) {
    try { const a = JSON.parse(pu?.custom_stopping_strings ?? '[]'); return Array.isArray(a) ? a.map(String).filter(Boolean) : []; } catch { return []; }
}

const sameService = (a, b) => { try { return new URL(String(a)).origin === new URL(String(b)).origin; } catch { return String(a) === String(b); } };

/**
 * Everything the app needs from SillyTavern's settings.json (and secrets.json): the story
 * connection with its live samplers, the saved connection profiles (with their presets), the
 * engine's own settings, the personas. Keys stay on the server.
 */
export function readStSetup(settings, secrets, presetFiles = {}) {
    const o = settings?.oai_settings ?? {};
    if (o.chat_completion_source && o.chat_completion_source !== 'custom') throw new Error(`The app talks to OpenAI-style APIs; this SillyTavern uses ${o.chat_completion_source}`);
    const key = secretValue(secrets, 'api_key_custom');
    const story = { id: 'main', name: 'Story model', url: String(o.custom_url ?? ''), model: String(o.custom_model ?? ''), key, preset: readPreset(o), stop: stopStrings(settings?.power_user) };
    const profiles = (settings?.extension_settings?.connectionManager?.profiles ?? [])
        .filter(p => p.api === 'custom')
        // v0.99.92 (audit SEC-102): the story's key goes only with a profile on the same service.
        .map(p => ({ id: p.id, name: p.name, url: String(p['api-url'] || story.url), model: String(p.model ?? ''), key: sameService(p['api-url'] || story.url, story.url) ? key : '', preset: presetFiles[p.preset] ? readPreset(presetFiles[p.preset], { name: p.preset }) : story.preset, stop: p['stop-strings'] ? stopStrings({ custom_stopping_strings: p['stop-strings'] }) : story.stop }));
    return {
        story,
        profiles,
        engine: structuredClone(settings?.extension_settings?.continuumNext ?? {}),
        personas: readPersonas(settings),
        prefer: { characterPrompt: settings?.power_user?.prefer_character_prompt !== false, characterJailbreak: settings?.power_user?.prefer_character_jailbreak !== false },
    };
}
