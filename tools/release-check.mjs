// Before publishing: list the files a release contains, scan them for private words,
// and run the tests. Private words live in tools/private-words.txt (one per line,
// never published). Usage: node tools/release-check.mjs
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ignore = readFileSync(path.join(root, '.gitignore'), 'utf8').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'));
const ignored = rel => ignore.some(p => p.endsWith('/') ? rel === p.slice(0, -1) || rel.startsWith(p) : rel === p);

const files = [];
(function walk(dir) {
    for (const name of readdirSync(dir)) {
        if (name === '.git') continue;
        const full = path.join(dir, name), rel = path.relative(root, full).replace(/\\/g, '/');
        if (ignored(rel) || ignored(`${rel}/`)) continue;
        statSync(full).isDirectory() ? walk(full) : files.push(rel);
    }
})(root);

const listFile = path.join(root, 'tools/private-words.txt');
const words = existsSync(listFile) ? readFileSync(listFile, 'utf8').split('\n').map(w => w.trim()).filter(w => w && !w.startsWith('#')) : [];
const hits = [];
for (const f of files) {
    const text = readFileSync(path.join(root, f), 'utf8');
    for (const w of words) {
        const re = new RegExp(`(^|[^A-Za-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-z0-9])`, 'i');
        text.split('\n').forEach((line, i) => { if (re.test(line)) hits.push(`${f}:${i + 1}: "${w}"`); });
    }
}

console.log(`${files.length} files would be published:\n  ${files.join('\n  ')}`);
if (!words.length) console.log('\n(no tools/private-words.txt: private-word scan skipped)');
if (hits.length) {
    console.log(`\nPRIVATE WORDS FOUND (${hits.length}):\n  ${hits.slice(0, 60).join('\n  ')}`);
    process.exitCode = 1;
} else if (words.length) console.log(`\nNo private words found (${words.length} checked).`);

const manifest = JSON.parse(readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const log = existsSync(path.join(root, 'CHANGELOG.md')) ? readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8') : '';
if (!log.includes(`## ${manifest.version}`)) { console.log(`\nCHANGELOG.md has no entry for ${manifest.version}`); process.exitCode = 1; }

try {
    const tests = files.filter(f => /^tests\/.*\.test\.js$/.test(f)).map(f => JSON.stringify(f)).join(' ');
    // v0.99.92 (audit TEST-002): TAP asked for by name (newer Node prints another format by default), and a
    // run whose counts cannot be read, or that ran nothing, is a failure.
    const out = execSync(`node --test --test-reporter=tap ${tests}`, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const pass = Number(out.match(/# pass (\d+)/)?.[1]), fail = Number(out.match(/# fail (\d+)/)?.[1]);
    if (!Number.isFinite(pass) || !Number.isFinite(fail) || !pass || fail) { console.log('\nTESTS: could not confirm they passed'); process.exitCode = 1; }
    else console.log(`\nTests: # pass ${pass}, # fail ${fail}`);
} catch (e) {
    console.log(`\nTESTS FAILED:\n${String(e.stdout).split('\n').filter(l => l.startsWith('not ok')).join('\n')}`);
    process.exitCode = 1;
}
// Optional: a maintainer's own regression run beside the repo (real chats replayed against a
// frozen baseline). Not part of the project; skipped when absent.
const skipped = [];
if (!words.length) skipped.push('private-word scan (no tools/private-words.txt)');
const regression = path.join(root, '..', 'regression', 'run.mjs');
if (!existsSync(regression)) skipped.push('regression replay (no ../regression/run.mjs)');
if (existsSync(regression)) {
    try {
        const out = execSync(`node ${JSON.stringify(regression)}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
        console.log(`\n${out.trim().split('\n').at(-1)}`);
    } catch (e) {
        console.log(`\nREGRESSION CHANGED:\n${String(e.stdout).trim()}`);
        process.exitCode = 1;
    }
}
console.log(process.exitCode ? '\nNot ready to publish.' : skipped.length ? `\nReady to publish, but these checks did not run:\n  ${skipped.join('\n  ')}` : '\nReady to publish.');
