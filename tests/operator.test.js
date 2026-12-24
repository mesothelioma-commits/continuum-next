// v0.99.52: a skilled camera operator lifts a video's score.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { operatorBonus, OPERATOR_MAX } from '../src/state/kit.js';

test('v0.99.52: camerawork skill gives up to 8 points; nothing under 20', () => {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'op', title: 'OP', version: '1.0.0', start: { time: '2026-11-06T10:00', ops: [
        { op: 'char.add', name: 'Sam Carter', player: true }, { op: 'char.add', name: 'Robin Hale' }, { op: 'char.add', name: 'Alex Moore' },
    ] } });
    assert.equal(operatorBonus(s, ['robin-hale']).points, 0);
    assert.ok(applyOp(s, { op: 'skill.set', who: 'Robin Hale', skill: 'camerawork', level: 10 }, { src: 'user' }).ok);
    assert.equal(operatorBonus(s, ['robin-hale']).points, 0, 'too new to count');
    assert.ok(applyOp(s, { op: 'skill.set', who: 'Alex Moore', skill: 'camerawork', level: 90 }, { src: 'user' }).ok);
    const b = operatorBonus(s, ['robin-hale', 'alex-moore']);
    assert.equal(b.who, 'alex-moore'); assert.equal(b.points, OPERATOR_MAX);
    assert.equal(applyOp(s, { op: 'skill.set', who: 'Alex Moore', skill: 'camerawork', level: 80 }, { src: 'model' }).ok, false, 'only by hand');
});
