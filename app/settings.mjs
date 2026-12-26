// The settings screen: which engine settings a player may change in the app, how each reads, and
// checking what comes back. The screen is drawn from FIELDS, so a setting is added here only.
import { DEFAULT_SETTINGS } from '../src/store.js';
import { IMAGE_SETTINGS, WORKFLOW_PREFIX, connection, listConnections, readUserFile, saveConnection, saveUserSettings, userSettings, writeUserFile } from './setup.mjs';
import { inTransaction } from './db.mjs';

/** { key, type: 'bool' | 'int' | 'choice', label, group, min, max, choices } */
export const FIELDS = [
    { group: 'Tracking', key: 'trackerProfile', type: 'profile', label: 'Model for tracking and story summaries' },
    { group: 'Tracking', key: 'trackerFallback', type: 'bool', label: 'If that model fails, use the story model instead' },
    { group: 'Tracking', key: 'autoTrack', type: 'bool', label: 'Track each reply automatically (one extra call per reply)' },
    { group: 'Tracking', key: 'chapters', type: 'bool', label: 'Summarize older messages before they leave what the model can read (one extra call now and then)' },
    { group: 'Tracking', key: 'autoSkip', type: 'bool', label: 'Time skips in your message ("two hours later", "the movie is over") move the clock before the reply' },
    { group: 'Tracking', key: 'maxAdvanceMinutes', type: 'int', min: 60, max: 30 * 24 * 60, unit: 'minutes', label: 'The longest one reply may move the clock' },
    { group: 'Keeping replies true', key: 'continuityCheck', type: 'bool', label: 'Continuity check: notice when a reply contradicts the story (an event that never happened, a wrong time span), and tell the next reply what is true' },
    { group: 'Keeping replies true', key: 'continuityCall', type: 'bool', label: 'A separate, more careful continuity check: one extra short call after each reply' },
    { group: 'Keeping replies true', key: 'replyRepair', type: 'bool', label: 'Reply repair: when the check finds a slip, swap the wrong words in the reply for the true ones' },
    { group: 'Keeping replies true', key: 'playerAgency', type: 'bool', label: 'Your character is yours: replies never add your character\u2019s moves, words or thoughts; one that does is fixed and corrected next time' },
    { group: 'Keeping replies true', key: 'toneCheck', type: 'bool', label: 'Tone check: remind the model who a character is when their replies go flat or lean on one habit' },
    { group: 'What the model reads', key: 'untic', type: 'bool', label: 'Earlier replies reach the model without a character\u2019s worn-out habits, so it stops copying them (your saved chat is not changed)' },
    { group: 'What the model reads', key: 'dayHistory', type: 'bool', label: 'Earlier replies reach the model with a wrong weekday put right (your saved chat is not changed)' },
    { group: 'What the model reads', key: 'americanHistory', type: 'bool', label: 'When every character speaks American English, earlier replies reach the model with British words put the American way' },
    { group: 'What the model reads', key: 'sceneInUserTurn', type: 'bool', label: 'During sex or a close look, put the scene notes at the end of your latest message (some models ignore system notes)' },
    { group: 'What the model reads', key: 'autoBudget', type: 'bool', label: 'Size the story\u2019s state from the model\u2019s context length (when off, the fixed size below is used, and a long story\u2019s notes are cut)' },
    { group: 'What the model reads', key: 'budget', type: 'int', min: 2000, max: 64000, unit: 'characters', label: 'Fixed size for the story\u2019s state, when not sized automatically' },
    { group: 'What the model reads', key: 'budgetPct', type: 'int', min: 5, max: 40, unit: '% of the context', label: 'Room for the story\u2019s state' },
    { group: 'The world', key: 'fanWriter', type: 'bool', label: 'Let the model write new fan comments and messages (one extra call per batch)' },
    { group: 'The world', key: 'newsWriter', type: 'bool', label: 'Let the model write up the town\u2019s news (shared by every story in the world)' },
    { group: 'Pictures', key: 'promptStyle', type: 'choice', choices: [['tags', 'Tags (SDXL models)'], ['sentences', 'Sentences (newer models)']], label: 'Picture prompts are written as' },
    { group: 'Pictures', key: 'workflow', type: 'workflow', label: 'ComfyUI workflow' },
];

// v0.99.90: how the story reads: typeface, size, and a color for plain text, *actions* and "speech".
// Kept with the player's settings, so it follows them to every device; the engine never reads it.
export const READING_FONTS = [
    ['newsreader', 'Newsreader (book serif, the default)'], ['literata', 'Literata (e-reader serif)'], ['lora', 'Lora (soft serif)'],
    ['merriweather', 'Merriweather (sturdy serif)'], ['garamond', 'EB Garamond (classic serif)'], ['georgia', 'Georgia (built in)'],
    ['inter', 'Inter (clean sans)'], ['atkinson', 'Atkinson Hyperlegible (easy to read)'], ['opendyslexic', 'OpenDyslexic (made for dyslexia)'], ['system', 'Your device\u2019s own font'],
];
export const READING_DEFAULT = { font: 'newsreader', size: 18, text: '#F3EAE0', action: '#F3EAE0', speech: '#F3EAE0' };
const HEX = /^#[0-9a-f]{6}$/i;

/** The player's reading settings, every part filled (a stored value that no longer checks out reads as the default). */
export function readingOf(db, userId) {
    const r = userSettings(db, userId).reading ?? {};
    return {
        font: READING_FONTS.some(([v]) => v === r.font) ? r.font : READING_DEFAULT.font,
        size: Number.isInteger(r.size) && r.size >= 12 && r.size <= 32 ? r.size : READING_DEFAULT.size,
        ...Object.fromEntries(['text', 'action', 'speech'].map(k => [k, HEX.test(r[k] ?? '') ? r[k].toUpperCase() : READING_DEFAULT[k]])),
    };
}

/** Check and save a change to the reading settings; { reset: true } puts all of them back. */
export function saveReading(db, user, change = {}) {
    const cur = userSettings(db, user.id);
    const next = change?.reset ? {} : { ...readingOf(db, user.id) };
    for (const [k, v] of Object.entries(change?.reset ? {} : change ?? {})) {
        if (k === 'font') { if (!READING_FONTS.some(([f]) => f === v)) throw new Error('Typeface: not one of the choices'); next.font = v; }
        else if (k === 'size') { const n = Number(v); if (!Number.isInteger(n) || n < 12 || n > 32) throw new Error('Text size: a whole number from 12 to 32'); next.size = n; }
        else if (['text', 'action', 'speech'].includes(k)) { if (!HEX.test(String(v))) throw new Error('A color is written like #F3EAE0'); next[k] = String(v).toUpperCase(); }
        else throw new Error(`Unknown reading setting: ${k}`);
    }
    saveUserSettings(db, user.id, { ...cur, reading: next });
    return readingOf(db, user.id);
}

/** What the settings screen shows: the fields, the current values, the choices for models and workflows. */
export function settingsView(db, user) {
    const cur = { ...DEFAULT_SETTINGS, ...userSettings(db, user.id) };
    let sd = {};
    try { sd = JSON.parse(readUserFile(db, user.id, IMAGE_SETTINGS) ?? '{}'); } catch { sd = {}; }
    const workflows = db.prepare('SELECT name FROM files WHERE user_id = ? AND name LIKE ?').all(user.id, `${WORKFLOW_PREFIX}%`).map(r => r.name.slice(WORKFLOW_PREFIX.length)).sort();
    const connections = listConnections(db);
    return {
        fields: FIELDS,
        values: { ...Object.fromEntries(FIELDS.filter(f => f.key in cur).map(f => [f.key, cur[f.key]])), workflow: sd.comfy_workflow ?? '' },
        profiles: connections.filter(c => c.id !== 'main').map(c => ({ id: c.id, name: `${c.name} (${c.model})` })),
        story: connections.find(c => c.id === 'main') ?? null,
        workflows,
        pictures: !!sd.source,
        reading: readingOf(db, user.id),
        fonts: READING_FONTS,
        readingDefault: READING_DEFAULT,
        // Connections are shared by everyone: only an admin sees their addresses.
        connections: user.admin ? connections : null,
    };
}

/** Check and save changed settings; unknown keys and wrong values are refused, not guessed. */
export function saveSettings(db, user, changes = {}) {
    // v0.99.92 (audit APP-105): all or nothing: one refused value leaves every setting as it was (the reading
    // settings were saved before a later value was refused).
    return inTransaction(db, () => saveSettingsNow(db, user, changes));
}

function saveSettingsNow(db, user, changes) {
    const view = settingsView(db, user);
    const next = { ...userSettings(db, user.id) };
    let workflow = null;
    for (const [key, value] of Object.entries(changes ?? {})) {
        if (key === 'reading') { saveReading(db, user, value); next.reading = userSettings(db, user.id).reading; continue; }
        const f = FIELDS.find(x => x.key === key);
        if (!f) throw new Error(`Unknown setting: ${key}`);
        if (f.type === 'bool') {
            if (typeof value !== 'boolean') throw new Error(`${f.label}: on or off`);
            next[key] = value;
        } else if (f.type === 'int') {
            const n = Number(value);
            if (!Number.isInteger(n) || n < f.min || n > f.max) throw new Error(`${f.label}: a whole number from ${f.min} to ${f.max}`);
            next[key] = n;
        } else if (f.type === 'choice') {
            if (!f.choices.some(([v]) => v === value)) throw new Error(`${f.label}: not one of the choices`);
            next[key] = value;
        } else if (f.type === 'profile') {
            if (value !== '' && !view.profiles.some(p => p.id === value)) throw new Error('That model connection does not exist');
            next[key] = value;
        } else if (f.type === 'workflow') {
            if (!view.workflows.includes(value)) throw new Error('That workflow is not in the app');
            workflow = value;
        }
    }
    saveUserSettings(db, user.id, next);
    if (workflow) {
        let sd = {};
        try { sd = JSON.parse(readUserFile(db, user.id, IMAGE_SETTINGS) ?? '{}'); } catch { sd = {}; }
        writeUserFile(db, user.id, IMAGE_SETTINGS, JSON.stringify({ ...sd, comfy_workflow: workflow }));
    }
    return settingsView(db, user);
}

/** An admin changes a shared model connection: its name, address or model, or (write-only) its key. */
export function editConnection(db, user, id, { name, url, model, key } = {}) {
    if (!user.admin) throw Object.assign(new Error('Only an admin changes model connections'), { code: 403 });
    const c = connection(db, id);
    if (!c) throw Object.assign(new Error('No such connection'), { code: 404 });
    const next = { ...c, key: '' }; // an empty key keeps the stored one
    if (name !== undefined) next.name = String(name).trim().slice(0, 80) || c.name;
    if (url !== undefined) {
        if (!/^https?:\/\/[^\s]+$/.test(String(url).trim())) throw new Error('The address must start with http:// or https://');
        next.url = String(url).trim();
    }
    if (model !== undefined) {
        if (!String(model).trim()) throw new Error('Name the model');
        next.model = String(model).trim().slice(0, 200);
    }
    if (key !== undefined && String(key).trim()) next.key = String(key).trim();
    saveConnection(db, next);
    return listConnections(db);
}
