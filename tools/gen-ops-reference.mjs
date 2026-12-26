// Writes docs/OPS-REFERENCE.md from the code itself, so the reference cannot drift from the engine.
// For each op: the module that defines it, the fields its code reads, whether the AI tracker may send
// it, whether it refuses the model outright, and its doc comment when it has one.
// Usage: node tools/gen-ops-reference.mjs        (run it whenever ops change; release-check does)
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { OPS, MODEL_OPS } = await import(pathToFileURL(path.join(root, 'src/state/ops.js')).href);
const dir = path.join(root, 'src/state');
const files = ['ops.js', ...fs.readdirSync(dir).filter(f => f.endsWith('.js') && f !== 'ops.js').sort()];
const texts = Object.fromEntries(files.map(f => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));
const authoring = fs.readFileSync(path.join(root, 'docs/CAMPAIGN-AUTHORING.md'), 'utf8');

function locate(name) {
    for (const f of files) {
        const t = texts[f];
        const i = t.indexOf(`'${name}'(`);
        if (i < 0) continue;
        // The body runs to the next op key at the same indentation (or the end of the object).
        const rest = t.slice(i);
        const next = rest.slice(1).search(/\n {4}(?:'[a-z][\w-]*\.[\w.-]+'|[a-z]\w*)\(s\b/);
        const body = next < 0 ? rest.slice(0, 4000) : rest.slice(0, next + 1);
        const before = t.slice(Math.max(0, i - 600), i);
        const m = before.match(/\/\*\*([\s\S]*?)\*\/\s*$/);
        const doc = m ? m[1].replace(/^\s*\*\s?/gm, ' ').replace(/\s+/g, ' ').trim() : '';
        const fields = [...new Set([...body.matchAll(/\bop\.([A-Za-z_]\w*)/g)].map(x => x[1]))].filter(x => !x.startsWith('_'));
        // v0.99.92 (audit DOC-005): an unconditional refusal anywhere at the handler's top level (8 spaces in), not
        // only in its first lines; one inside a condition (some fields only) does not make the op hand-only.
        const refusesModel = /^ {8}if \(ctx\??\.src === 'model'\) fail\(/m.test(body);
        return { file: `src/state/${f}`, doc, fields, refusesModel };
    }
    return { file: '?', doc: '', fields: [], refusesModel: false };
}

const groups = new Map();
for (const name of Object.keys(OPS)) {
    const info = locate(name);
    const model = MODEL_OPS.has(name) && !info.refusesModel;
    const documented = authoring.includes(`"${name}"`) || authoring.includes('`' + name + '`');
    const row = { name, ...info, model, documented };
    groups.set(info.file, [...(groups.get(info.file) ?? []), row]);
}

const cell = t => String(t).replace(/\|/g, '\\|');
const out = [
    '# Operation reference',
    '',
    `Generated from the code by \`tools/gen-ops-reference.mjs\` (engine ${JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')).version}). Do not edit by hand: change the code or its doc comments and regenerate.`,
    '',
    'Every change to the story state is an **op**: a JSON object with an `"op"` name and fields. Campaigns, packs, buttons, hand edits and the AI tracker all send ops, and `applyOp` in `src/state/ops.js` validates each one before it changes anything. See [ARCHITECTURE.md](ARCHITECTURE.md) for how ops flow, and [CAMPAIGN-AUTHORING.md](CAMPAIGN-AUTHORING.md) for worked examples of most of them.',
    '',
    'Columns:',
    '- **Fields**: the fields the op\'s code reads. Not all are required; the examples in the authoring guide show typical use.',
    '- **AI may send**: whether the tracking model may propose it. Ops marked "no" are for campaigns, packs, buttons and hand edits only; the tracker\'s proposals of them are refused.',
    '- **Guide**: whether [CAMPAIGN-AUTHORING.md](CAMPAIGN-AUTHORING.md) has an example.',
    '',
    `${Object.keys(OPS).length} ops in ${groups.size} modules; ${[...groups.values()].flat().filter(r => r.model).length} may be sent by the AI tracker.`,
    '',
];
for (const [file, rows] of groups) {
    out.push(`## \`${file}\``, '', '| Op | Fields | AI may send | Guide | What it does |', '|---|---|---|---|---|');
    for (const r of rows) out.push(`| \`${r.name}\` | ${r.fields.map(f => `\`${f}\``).join(', ') || '—'} | ${r.model ? 'yes' : 'no'} | ${r.documented ? 'yes' : '—'} | ${cell(r.doc)} |`);
    out.push('');
}
fs.writeFileSync(path.join(root, 'docs/OPS-REFERENCE.md'), out.join('\n'));
const missing = [...groups.values()].flat().filter(r => r.file === '?');
console.log(`docs/OPS-REFERENCE.md: ${Object.keys(OPS).length} ops${missing.length ? `; NOT FOUND: ${missing.map(r => r.name).join(', ')}` : ''}`);
