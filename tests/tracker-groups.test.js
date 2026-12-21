// The tracker prompt carries only the operation groups a scene needs.
import test from 'node:test';
import assert from 'node:assert/strict';

test('the tracker gets only the operation groups a scene needs; core ones always', async () => {
    const { trackerGroups, trackerGuide, buildExtractionPrompt } = await import('../src/extract.js');
    const { emptyState } = await import('../src/state/model.js');
    const s = emptyState();
    assert.deepEqual([...trackerGroups(s, 'She pours coffee and sits down.')], []);
    assert.ok(trackerGroups(s, 'Set the tripod up and start recording.').has('media'));
    assert.ok(trackerGroups(s, 'Did anyone comment on the posts?').has('fans'));
    assert.ok(trackerGroups(s, 'Did anyone comment on the posts?').has('media'), 'fans brings media: releases and titles');
    assert.ok(trackerGroups(s, 'The car needs gas.').has('gear'));
    assert.ok(trackerGroups(s, 'I picked up a shift at the warehouse.').has('world'));
    const lean = trackerGuide(new Set()), full = trackerGuide(new Set(['media', 'fans', 'world', 'gear']));
    assert.match(lean.core, /"op":"fact\.add"/);
    assert.doesNotMatch(lean.core + lean.extra, /"op":"promo\.run"|"op":"travel"|- Fans:/);
    assert.match(full.extra, /"op":"promo\.run"[\s\S]*"op":"travel"|"op":"travel"[\s\S]*"op":"promo\.run"/);
    assert.match(full.extra, /- Fans:/);
    const p = buildExtractionPrompt(s, [{ name: 'A', mes: 'She pours coffee.' }]);
    assert.match(p.systemPrompt, /Return ONLY a JSON object/);
    assert.ok(p.systemPrompt.indexOf('Return ONLY') > p.systemPrompt.indexOf('"op":"fact.add"'));
});

test('the tracker keeps threads for committed goals and does not turn suggestions into rules (0.70.1)', async () => {
    const { buildExtractionPrompt } = await import('../src/extract.js');
    const { emptyState } = await import('../src/state/model.js');
    const p = JSON.stringify(buildExtractionPrompt(emptyState(), [{ name: 'Sam', mes: 'Sounds good.', is_user: true }]));
    assert.match(p, /never split one plan into several threads/);
    assert.match(p, /Never open one to buy or get something they already own/);
    assert.match(p, /Suggestions are not rules/);
    assert.match(p, /Directions and notes for a job in progress .* are not facts, threads or memories/);
});

test('the camera examples name no example person, and a running camera needs on true (0.70.3)', async () => {
    const { buildExtractionPrompt } = await import('../src/extract.js');
    const { emptyState } = await import('../src/state/model.js');
    const p = JSON.stringify(buildExtractionPrompt(emptyState(), [{ name: 'Sam', mes: 'I start the camera recording.', is_user: true }]));
    assert.doesNotMatch(p, /Robin's phone|Sam's phone/);
    assert.match(p, /camera already in STATE/); // the camera lines are in this prompt
    assert.match(p, /a camera already in STATE, else the device by its owner's real name/);
    assert.match(p, /Recording that has started \(or is still running\) in the reply needs on true/);
});

test('no pop-up for changes left for review, only for tracking that failed (0.70.5)', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync(new URL('../src/tracker.js', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /need review`/);
    assert.match(src, /Tracking failed to read the model's answer/);
});
