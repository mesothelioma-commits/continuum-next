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
