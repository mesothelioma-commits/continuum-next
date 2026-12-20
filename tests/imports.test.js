// Every pure module loads on its own: catches import cycles that only work in one load order.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const pure = [...readdirSync('src/state').map(f => `src/state/${f}`),
    ...['render.js', 'extract.js', 'campaign.js', 'rules.js', 'clock.js', 'style.js', 'dashboard.js', 'attempts.js', 'packs.js'].map(f => `src/${f}`)].filter(f => f.endsWith('.js'))
    .filter(f => !/from ['"][^'"]*(script\.js|extensions\.js)['"]/.test(readFileSync(f, 'utf8')));

test('each pure module loads by itself', () => {
    for (const f of pure) {
        try { execFileSync(process.execPath, ['--input-type=module', '-e', `await import('./${f}')`], { stdio: 'pipe' }); }
        catch (e) { assert.fail(`${f} fails when loaded first: ${String(e.stderr).split('\n').find(l => /Error/.test(l))}`); }
    }
});
