// v0.99.46: where the player is, the story sees a venue's whole price list (with notes), not just eight items.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { offerText } from '../src/state/economy.js';

test('v0.99.46: the whole price list shows where the player is; elsewhere eight', () => {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'of', title: 'OF', version: '1.0.0', start: { time: '2026-11-06T12:00', ops: [
        { op: 'place.add', name: 'Harbor View' },
        { op: 'place.add', name: 'Harbor Gym', parent: 'Harbor View', kind: 'venue', hours: '06–22' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor Gym' },
    ] } });
    for (let i = 1; i <= 20; i++) assert.ok(applyOp(s, { op: 'venue.offer', place: 'Harbor Gym', item: `Item ${i}`, cents: i * 100, ...(i === 20 ? { note: 'per hour' } : {}) }, { src: 'campaign' }).ok);
    assert.doesNotMatch(offerText(s.places['harbor-gym'] ?? Object.values(s.places).find(p => p.name === 'Harbor Gym')), /Item 9/);
    const text = renderPrompt(s, { budget: 30000 }).text;
    assert.match(text, /Item 19 \$19/);
    assert.match(text, /Item 20 \$20(\.00)? \(per hour\)/);
});
