import test from 'node:test';
import assert from 'node:assert/strict';
import { healthChecks, healthCounts } from '../src/health.js';
import { rangeHash } from '../src/chapters.js';

const msg = (i, user) => ({ is_user: user, mes: user ? 'He nods.' : 'word '.repeat(i < 40 ? 200 : 60), send_date: String(i) });
const chat = Array.from({ length: 120 }, (_, i) => msg(i, i % 2 === 1));
const rows = chat.map((x, i) => ({ index: i, key: 'k' + i, conflicts: [], tracked: !x.is_user && i !== 118 && i !== 116 && i !== 114 }));
const state = { clock: { now: '2026-10-16T22:00:00' }, facts: {}, outlets: {} };
for (let i = 0; i < 10; i++) state.facts['f' + i] = { id: 'f' + i, text: `Recent fact number ${i} about the week`, at: '2026-10-16T12:00:00', keys: [] };

test('a long chat with gaps: summaries, cut facts, untracked replies, raised jump limit, shrinking replies', () => {
    const checks = healthChecks({
        chat, rows, state,
        meta: { chapters: [{ start: 0, end: 15, text: 'x' }], review: [{ key: 'k119', op: { op: 'clock.advance', minutes: 7000 }, reason: 'Advance of 7000 min exceeds the 1440 min limit for automatic tracking' }] },
        settings: { autoTrack: true, chapters: true, maxAdvanceMinutes: 7200 },
        cutoff: 60, contextTokens: 32768,
        injection: { text: 'Recent fact number 1 about the week' },
        styleCues: [{ kind: 'repetition', text: 'In dialogue, stop opening lines with "Right."' }],
    });
    const by = Object.fromEntries(checks.map(c => [c.id, c]));
    assert.equal(by.summaries.level, 'act');
    assert.equal(by.summaries.fix.action, 'summarize');
    assert.equal(by.facts.level, 'act');
    assert.equal(by.tracking.level, 'act');
    assert.equal(by.tracking.fix.index, 118);
    assert.equal(by.jumps.level, 'act');
    assert.match(by.jumps.detail, /#119/);
    assert.equal(by.limit.fix.action, 'limit-reset');
    assert.equal(by.voice.level, 'watch');
    assert.equal(by.length.level, 'watch');
    assert.equal(checks[0].level, 'act'); // problems first
    assert.deepEqual(healthCounts(checks), { act: 4, watch: 3 });
});

test('a healthy chat says so', () => {
    const fine = rows.map(r => ({ ...r, tracked: !chat[r.index].is_user }));
    const healthy = chat.map(x => ({ ...x, mes: x.is_user ? x.mes : 'word '.repeat(150) }));
    const checks = healthChecks({
        chat: healthy, rows: fine, state,
        meta: { chapters: [{ start: 0, end: 59, text: 'x', hash: rangeHash(healthy, 0, 59) }] },
        settings: { autoTrack: true, chapters: true, maxAdvanceMinutes: 1440 },
        cutoff: 60, contextTokens: 32768,
        injection: { text: Object.values(state.facts).map(f => f.text).join('\n') }, styleCues: [],
    });
    assert.deepEqual(healthCounts(checks), { act: 0, watch: 0 });
    assert.ok(checks.every(c => c.level === 'ok'));
});

test('invented fan comments and refused overwrites show up', () => {
    const s = { ...state, outlets: { site: { comments: [1, 2, 3].map(i => ({ id: 'a' + i, at: '2026-10-16T10:00:00', added: true })), inbox: [] } } };
    const r = rows.map(x => x.index === 111 ? { ...x, conflicts: [{ op: { op: 'comment.set' }, reason: 'c4 (x: "hi") was already answered: "yes".' }] } : x);
    const checks = healthChecks({ chat, rows: r, state: s, meta: {}, settings: { autoTrack: true, chapters: true }, styleCues: [] });
    const by = Object.fromEntries(checks.map(c => [c.id, c]));
    assert.equal(by.fans.level, 'watch');
    assert.match(by['fans-overwrite'].detail, /#111/);
});

test('the campaign\'s starting facts are not counted as recent facts being cut on day one', () => {
    const checks = healthChecks({
        chat, rows, state, meta: { base: { facts: state.facts } }, settings: {},
        injection: { text: '' }, styleCues: [],
    });
    assert.equal(checks.find(c => c.id === 'facts').level, 'ok');
});
