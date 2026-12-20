// Cast (v0.65): a campaign's lead roles, the versions each can be played as, and the fields a player
// may customize before the story starts. The author marks every field open, a choice or locked;
// the player's picks become ordinary start ops and fill name and pronoun placeholders in the
// campaign's own text, so the rest of the engine never needs to know a customizer exists.

const ID_RE = /^[a-z][a-z0-9-]{0,31}$/;
// Placeholders other parts of the engine fill later; a role must not take one of these names.
const RESERVED = new Set(['value', 'handle', 'title', 'name', 'other', 'a', 'b', 'player', 'partner', 'char', 'user']);
export const MARKS = ['open', 'choice', 'range', 'locked'];
export const KINDS = ['text', 'long', 'number', 'choice', 'toggle'];
export const TABS = ['identity', 'look', 'body', 'personality', 'skills', 'preferences'];

const PRONOUNS = {
    he: { he: 'he', him: 'him', his: 'his', hers: 'his', himself: 'himself', man: 'man', guy: 'guy', boy: 'boy', mr: 'Mr.' },
    she: { he: 'she', him: 'her', his: 'her', hers: 'hers', himself: 'herself', man: 'woman', guy: 'girl', boy: 'girl', mr: 'Ms.' },
    they: { he: 'they', him: 'them', his: 'their', hers: 'theirs', himself: 'themself', man: 'person', guy: 'person', boy: 'kid', mr: 'Mx.' },
};
export const PRONOUN_CHOICES = Object.keys(PRONOUNS);

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const str = (v, max) => typeof v === 'string' && v.length <= max;

/** Problems with a campaign's cast section (empty = fine). */
export function checkCast(cast) {
    if (cast == null) return [];
    if (!isObj(cast)) return ['cast must be an object'];
    const errs = [];
    const roles = Array.isArray(cast.roles) ? cast.roles : [];
    if (!roles.length) errs.push('cast.roles must list at least one role');
    const roleIds = new Set();
    roles.forEach((r, i) => {
        const at = `cast.roles[${i}]`;
        if (!ID_RE.test(r?.id ?? '')) { errs.push(`${at}.id must be lowercase letters, digits or dashes, starting with a letter`); return; }
        if (RESERVED.has(r.id)) errs.push(`${at}.id "${r.id}" is a reserved placeholder name`);
        if (roleIds.has(r.id)) errs.push(`${at}.id "${r.id}" is used twice`);
        roleIds.add(r.id);
        if (!str(r.label ?? '', 80)) errs.push(`${at}.label must be text`);
        const vs = Array.isArray(r.versions) ? r.versions : [];
        if (!vs.length) errs.push(`${at}.versions must list at least one version`);
        const vIds = new Set();
        vs.forEach((v, j) => {
            const vat = `${at}.versions[${j}]`;
            if (!ID_RE.test(v?.id ?? '')) errs.push(`${vat}.id invalid`);
            else if (vIds.has(v.id)) errs.push(`${vat}.id "${v.id}" is used twice`);
            vIds.add(v?.id);
            if (!str(v?.name, 80) || !v.name.trim()) errs.push(`${vat}.name is required`);
            if (!PRONOUNS[v?.pronouns]) errs.push(`${vat}.pronouns must be one of ${PRONOUN_CHOICES.join(', ')}`);
            if (v?.char != null && !/^[a-z0-9][a-z0-9-]{0,63}$/.test(v.char)) errs.push(`${vat}.char must be a character id`);
            if (v?.labels != null && !isObj(v.labels)) errs.push(`${vat}.labels must map field ids to labels`);
            if (v?.hide != null && !Array.isArray(v.hide)) errs.push(`${vat}.hide must list field ids`);
            if (v?.words != null && (!isObj(v.words) || Object.entries(v.words).some(([k, x]) => !/^[a-z][a-zA-Z0-9]*$/.test(k) || typeof x !== 'string')))
                errs.push(`${vat}.words must map placeholder names to text`);
            if (v?.age != null && !(Number.isInteger(v.age) && v.age >= 18 && v.age <= 120)) errs.push(`${vat}.age must be a whole number 18–120`);
            if (v?.ops != null && !Array.isArray(v.ops)) errs.push(`${vat}.ops must be an array`);
            if (v?.defaults != null && !isObj(v.defaults)) errs.push(`${vat}.defaults must be an object`);
            if (v?.card != null && (!isObj(v.card) || Object.entries(v.card).some(([k, x]) => !['description', 'personality', 'scenario', 'first_mes', 'mes_example'].includes(k) || !str(x, 40000))))
                errs.push(`${vat}.card may hold description, personality, scenario, first_mes and mes_example (text)`);
        });
        for (const k of ['playerOps', 'aiOps']) if (r[k] != null && !Array.isArray(r[k])) errs.push(`${at}.${k} must be an array`);
    });
    const versionOf = (role, id) => roles.find(r => r.id === role)?.versions?.find(v => v.id === id);
    const pairings = cast.pairings == null ? [] : cast.pairings;
    if (!Array.isArray(pairings)) errs.push('cast.pairings must be an array');
    else pairings.forEach((p, i) => {
        const at = `cast.pairings[${i}]`;
        if (!ID_RE.test(p?.id ?? '')) errs.push(`${at}.id invalid`);
        if (!str(p?.label, 80) || !p.label) errs.push(`${at}.label is required`);
        if (!isObj(p?.versions)) { errs.push(`${at}.versions must map each role to a version`); return; }
        for (const r of roles) if (!versionOf(r.id, p.versions[r.id])) errs.push(`${at}.versions.${r.id} must name a version of that role`);
        if (p.ops != null && !Array.isArray(p.ops)) errs.push(`${at}.ops must be an array`);
        if (p.defaults != null && !isObj(p.defaults)) errs.push(`${at}.defaults must be an object`);
    });
    const fieldIds = new Set();
    (Array.isArray(cast.fields) ? cast.fields : cast.fields == null ? [] : (errs.push('cast.fields must be an array'), [])).forEach((f, i) => {
        const at = `cast.fields[${i}]`;
        if (!ID_RE.test(f?.id ?? '')) { errs.push(`${at}.id invalid`); return; }
        if (!roleIds.has(f.role)) errs.push(`${at}.role must name a role`);
        const key = `${f.role}.${f.id}`;
        if (fieldIds.has(key)) errs.push(`${at}: ${key} is defined twice`);
        fieldIds.add(key);
        if (!MARKS.includes(f.mark)) errs.push(`${at}.mark must be one of ${MARKS.join(', ')}`);
        const builtin = ['name', 'age', 'pronouns'].includes(f.id);
        if (!builtin && !KINDS.includes(f.kind ?? 'text')) errs.push(`${at}.kind must be one of ${KINDS.join(', ')}`);
        if (f.tab != null && !TABS.includes(f.tab)) errs.push(`${at}.tab must be one of ${TABS.join(', ')}`);
        if (f.mark === 'choice' && !(Array.isArray(f.options) && f.options.length)) errs.push(`${at}: a choice needs options`);
        if (f.mark === 'range' && !(Number.isFinite(f.min) && Number.isFinite(f.max) && f.min <= f.max)) errs.push(`${at}: a range needs min and max`);
        // A field with no ops is still useful: its value fills {role.field} placeholders.
        if (f.ops != null && !Array.isArray(f.ops)) errs.push(`${at}.ops must be an array`);
        if (f.offOps != null && !Array.isArray(f.offOps)) errs.push(`${at}.offOps must be an array`);
    });
    return errs;
}

/** The pick a player makes when they change nothing: the first pairing, the first playable role. */
export function defaultPicks(cast) {
    const roles = cast.roles ?? [];
    const pairing = cast.pairings?.[0] ?? null;
    const versions = pairing ? { ...pairing.versions } : Object.fromEntries(roles.map(r => [r.id, r.versions[0].id]));
    const player = (roles.find(r => r.player) ?? roles.find(r => r.playable !== false) ?? roles[0])?.id ?? null;
    return { pairing: pairing?.id ?? null, versions, player, values: {} };
}

/** Which roles the player may take. */
export const playableRoles = cast => (cast.roles ?? []).filter(r => r.playable !== false);

/** The fields of one role, with the values they hold for these picks (defaults filled in). */
export function castFields(cast, picks) {
    const p = normalizePicks(cast, picks);
    const pairing = cast.pairings?.find(x => x.id === p.pairing);
    const out = [];
    for (const r of cast.roles) {
        const v = r.versions.find(x => x.id === p.versions[r.id]);
        const builtin = { name: v.name, age: v.age ?? null, pronouns: v.pronouns };
        for (const f of (cast.fields ?? []).filter(x => x.role === r.id && !(v.hide ?? []).includes(x.id))) {
            const key = `${r.id}.${f.id}`;
            const dflt = pairing?.defaults?.[key] ?? v.defaults?.[f.id] ?? (f.id in builtin ? builtin[f.id] : f.default ?? (f.kind === 'toggle' ? false : ''));
            const given = p.values[key];
            out.push({ ...f, ...(v.labels?.[f.id] ? { label: v.labels[f.id] } : {}), key, default: dflt, value: f.mark === 'locked' || given === undefined ? dflt : cleanValue(f, given, dflt) });
        }
    }
    return out;
}

// A value the field's mark allows, or its default.
function cleanValue(f, v, dflt) {
    const kind = f.id === 'age' ? 'number' : f.id === 'pronouns' ? 'choice' : f.kind ?? 'text';
    if (f.id === 'pronouns' && !PRONOUNS[v]) return dflt;
    if (f.mark === 'choice') return (f.options ?? []).some(o => (o?.value ?? o) === v) ? v : dflt;
    if (kind === 'number' || f.mark === 'range') {
        const n = Number(v);
        if (!Number.isFinite(n)) return dflt;
        return f.mark === 'range' ? Math.min(f.max, Math.max(f.min, n)) : n;
    }
    if (kind === 'toggle') return !!v;
    const t = String(v ?? '').trim().slice(0, f.kind === 'long' ? 4000 : f.id === 'name' ? 80 : 400);
    return f.id === 'name' && !t ? dflt : t;
}

function normalizePicks(cast, picks = {}) {
    const d = defaultPicks(cast);
    const pairing = picks.pairing && cast.pairings?.find(x => x.id === picks.pairing);
    const versions = { ...d.versions };
    if (pairing) Object.assign(versions, pairing.versions);
    else if (!cast.pairings?.length) for (const r of cast.roles) if (r.versions.some(v => v.id === picks.versions?.[r.id])) versions[r.id] = picks.versions[r.id];
    const player = playableRoles(cast).some(r => r.id === picks.player) ? picks.player : d.player;
    return { pairing: pairing ? pairing.id : d.pairing, versions, player, values: isObj(picks.values) ? picks.values : {} };
}

// Placeholder words per role: {lead} the short name, {lead.full}, {lead.first}, {lead.last}, {lead.age},
// {lead.id}, and pronoun words written in their "he" form ({lead.he}, {lead.him}, {lead.his},
// {lead.hers}, {lead.himself}, {lead.man}…); a capital ({Lead.he} or {lead.He}) capitalizes the result.
function tokensFor(role, version, fields, allFields = []) {
    const val = id => fields.find(f => f.role === role.id && f.id === id)?.value;
    const full = val('name') ?? version.name;
    const parts = full.trim().split(/\s+/);
    const pro = PRONOUNS[val('pronouns') ?? version.pronouns] ?? PRONOUNS.they;
    const age = val('age') ?? version.age ?? '';
    // The version's own words ({friend.trade}) and every field's value ({friend.orientation}) are placeholders too;
    // the built-in names and pronouns win over them.
    const own = Object.fromEntries(Object.entries(version.words ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    // A toggle's placeholder is its onText or offText (a sentence that is there or not).
    const shown = f => (f.kind === 'toggle' ? (f.value ? f.onText ?? '' : f.offText ?? '') : String(f.value ?? ''));
    const tok = id => id.replace(/-/g, '').toLowerCase();
    const vals = {};
    // A field this version hides leaves its placeholders empty.
    for (const f of allFields.filter(x => x.role === role.id && !['name', 'age', 'pronouns'].includes(x.id))) {
        vals[tok(f.id)] = '';
        for (const k of Object.keys(f.texts ?? {})) vals[tok(k)] = '';
    }
    for (const f of fields.filter(x => x.role === role.id && !['name', 'age', 'pronouns'].includes(x.id))) {
        vals[tok(f.id)] = shown(f);
        // A toggle can fill more than one place: texts { name: 'shown when on' }.
        for (const [k, t] of Object.entries(f.texts ?? {})) vals[tok(k)] = f.value ? t : '';
    }
    return { ...vals, ...own, '': version.short && full === version.name ? version.short : parts[0], full, first: parts[0], last: parts.length > 1 ? parts[parts.length - 1] : '', age: String(age), id: version.char ?? '', ...pro };
}

const TOKEN_RE = /(?<!\{)\{([A-Za-z][a-z0-9-]*)(?:\.([A-Za-z]+))?\}(?!\})/g;

/** Replace role placeholders in any JSON value. Unknown placeholders are left for whoever fills them. */
export function fillCast(v, table) {
    if (typeof v === 'string') return v.replace(TOKEN_RE, (m, role, key = '') => {
        const t = table[role.toLowerCase()];
        if (!t) return m;
        const out = t[key.toLowerCase()];
        if (out == null) return m;
        const cap = /[A-Z]/.test(role[0]) || /[A-Z]/.test(key[0] ?? '');
        return cap ? out.charAt(0).toUpperCase() + out.slice(1) : out;
    });
    if (Array.isArray(v)) return v.map(x => fillCast(x, table));
    if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fillCast(x, table)]));
    return v;
}

// "{value}" alone keeps the value's type (a number stays a number); inside text it becomes text.
function fillValue(v, value) {
    if (v === '{value}') return value;
    if (typeof v === 'string') return v.split('{value}').join(String(value ?? ''));
    if (Array.isArray(v)) return v.map(x => fillValue(x, value));
    if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fillValue(x, value)]));
    return v;
}

/**
 * The campaign as these picks make it: placeholders filled everywhere, and the chosen versions,
 * the pairing, every field's value and who plays whom added as start ops after the campaign's own.
 * A campaign with no cast comes back unchanged.
 */
export function castCampaign(c, picks) {
    if (!c?.cast || c._cast) return c;
    const errs = checkCast(c.cast);
    if (errs.length) throw new Error(`Cast invalid:\n- ${errs.join('\n- ')}`);
    const cast = c.cast;
    const p = normalizePicks(cast, picks);
    const fields = castFields(cast, p);
    const pairing = cast.pairings?.find(x => x.id === p.pairing);
    const table = {};
    for (const r of cast.roles) table[r.id] = tokensFor(r, r.versions.find(v => v.id === p.versions[r.id]), fields, cast.fields ?? []);
    if (p.player) {
        table.player = table[p.player];
        const other = cast.roles.find(r => r.id !== p.player);
        if (other) table.partner = table[other.id];
    }
    const extra = [];
    for (const r of cast.roles) {
        const v = r.versions.find(x => x.id === p.versions[r.id]);
        extra.push(...(v.ops ?? []));
    }
    extra.push(...(pairing?.ops ?? []));
    for (const f of fields) {
        if (f.mark === 'locked' || !f.ops) continue;
        if (f.kind === 'toggle') extra.push(...fillValue(f.value ? f.ops : f.offOps ?? [], f.value));
        else if (f.value !== '' && f.value != null) extra.push(...fillValue(f.ops, f.value));
    }
    for (const r of cast.roles) {
        const v = r.versions.find(x => x.id === p.versions[r.id]);
        extra.push(...((r.id === p.player ? r.playerOps : r.aiOps) ?? []));
        if (v.char) extra.push({ op: 'char.set', char: v.char, name: table[r.id].full, player: r.id === p.player });
    }
    const { cast: _drop, ...rest } = c;
    // Until nothing changes (at most four rounds): a version's words and a toggle's text may hold placeholders of their own.
    const fill = v => { let a = v; for (let i = 0; i < 4; i++) { const b = fillCast(a, table); if (JSON.stringify(b) === JSON.stringify(a)) break; a = b; } return a; };
    const filled = fill(rest);
    filled.start = { ...(filled.start ?? {}), ops: [...(filled.start?.ops ?? []), ...fill(extra)] };
    filled._cast = {
        picks: p,
        // Every field's value as played, for rules ({ cast: { 'friend.squirts': true } }).
        values: Object.fromEntries(fields.map(f => [f.key, f.value])),
        roles: cast.roles.map(r => {
            const v = r.versions.find(x => x.id === p.versions[r.id]);
            // The character card SillyTavern shows for this lead, when the AI plays them (filled in, not kept in the story state).
            return { id: r.id, label: r.label, version: v.id, char: table[r.id].id, name: table[r.id].full, player: r.id === p.player, ...(v.card ? { card: fillCast(v.card, table) } : {}) };
        }),
    };
    return filled;
}

/** The labels a picker shows for a pairing: "Sam Carter + Robin Hale". */
export function pairingNames(cast, pairingId) {
    const pr = cast.pairings?.find(x => x.id === pairingId);
    return cast.roles.map(r => r.versions.find(v => v.id === (pr?.versions?.[r.id] ?? r.versions[0].id))?.name).join(' + ');
}

/** Which version fills a role under these picks. */
export function versionFor(cast, picks, roleId) {
    const p = normalizePicks(cast, picks);
    return cast.roles.find(r => r.id === roleId)?.versions.find(v => v.id === p.versions[roleId]) ?? null;
}

/**
 * A saved profile (v0.65): one customized character, kept for the next story. It belongs to one
 * version of one role in one campaign, and holds only what the player changed from the defaults.
 */
export function profileFrom(cast, picks, roleId, { campaign, name }) {
    const v = versionFor(cast, picks, roleId);
    const values = {};
    for (const f of castFields(cast, picks)) {
        if (f.role !== roleId || f.mark === 'locked') continue;
        if (f.value !== f.default) values[f.id] = f.value;
    }
    return { name: String(name || values.name || v.name).slice(0, 80), campaign, role: roleId, version: v.id, values };
}

/** The picks with a saved profile's values put into its role (other roles are untouched). */
export function withProfile(cast, picks, profile) {
    const p = normalizePicks(cast, picks);
    if (versionFor(cast, p, profile.role)?.id !== profile.version) return p;
    const values = Object.fromEntries(Object.entries(p.values).filter(([k]) => !k.startsWith(`${profile.role}.`)));
    for (const [k, v] of Object.entries(profile.values ?? {})) values[`${profile.role}.${k}`] = v;
    return { ...p, values };
}

/** Picks as normalized against the cast (pairing, versions and player filled in). */
export const cleanPicks = (cast, picks) => normalizePicks(cast, picks);
