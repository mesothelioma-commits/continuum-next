import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp, dealStatus } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { test as cond } from '../src/rules.js';

function base() {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'deals-test', title: 'D', version: '1.0.0',
        start: {
            time: '2026-10-05T09:00', ops: [
                { op: 'place.add', name: 'Lounge' },
                { op: 'char.add', name: 'Sam Carter', player: true, location: 'Lounge' },
                { op: 'char.add', name: 'Robin Hale', location: 'Lounge' },
                { op: 'meter.define', id: 'alcohol', name: 'Alcohol', max: 20 },
                { op: 'limit.set', who: 'Robin', text: 'No injury, coercion or deliberate pain' },
            ],
        },
        capacity: { meter: 'alcohol', owner: '*', atLeast: 5 },
    });
}
const ok = (s, op, src = 'model') => assert.equal(applyOp(s, op, { src }).ok, true, JSON.stringify(op));
const st = s => dealStatus(Object.values(s.deals)[0]);

test('proposal needs everyone’s yes; proposer counts as yes', () => {
    const s = base();
    ok(s, { op: 'deal.propose', title: 'Film a video for STARLIGHT', by: 'Robin', with: ['Sam'], terms: ['faces in'] });
    assert.equal(st(s), 'pending');
    assert.match(renderPrompt(s).text, /PROPOSED, not agreed yet: Film a video for STARLIGHT — terms: faces in \[Robin Hale: yes, Sam Carter: no answer yet\]/);
    ok(s, { op: 'deal.respond', deal: 'film-a-video-for-starlight', who: 'Sam', answer: 'yes' });
    assert.equal(st(s), 'agreed');
});

test('changing terms resets the other answers; withdrawing un-agrees', () => {
    const s = base();
    ok(s, { op: 'deal.propose', title: 'Shoot tonight', by: 'Robin', with: 'present' });
    ok(s, { op: 'deal.respond', deal: 'Shoot tonight', who: 'Sam', answer: 'yes' });
    ok(s, { op: 'deal.terms', deal: 'Shoot tonight', by: 'Robin', add: ['no condom'] });
    assert.equal(st(s), 'pending', 'Sam must re-agree to new terms');
    ok(s, { op: 'deal.respond', deal: 'Shoot tonight', who: 'Sam', answer: 'yes' });
    assert.equal(st(s), 'agreed');
    ok(s, { op: 'deal.withdraw', deal: 'Shoot tonight', who: 'Robin' });
    assert.equal(st(s), 'withdrawn');
    assert.match(renderPrompt(s).text, /WITHDRAWN: Shoot tonight/);
});

test('a yes given while impaired needs a sober re-check', () => {
    const s = base();
    applyOp(s, { op: 'meter.set', owner: 'Robin', meter: 'alcohol', value: 6 });
    ok(s, { op: 'deal.propose', title: 'Post it tonight', by: 'Sam', with: ['Robin'] });
    ok(s, { op: 'deal.respond', deal: 'Post it tonight', who: 'Robin', answer: 'yes' });
    assert.equal(st(s), 'recheck');
    assert.match(renderPrompt(s).text, /AGREED WHILE IMPAIRED, needs a sober re-check: Post it tonight .*Robin Hale: yes \(impaired\)/);
    applyOp(s, { op: 'meter.set', owner: 'Robin', meter: 'alcohol', value: 0 });
    ok(s, { op: 'deal.respond', deal: 'Post it tonight', who: 'Robin', answer: 'yes' });
    assert.equal(st(s), 'agreed', 'a sober yes clears it');
});

test('limits are always sent; rules can check agreement status; closed deals leave the prompt', () => {
    const s = base();
    assert.match(renderPrompt(s).text, /Limits:\n- Robin Hale: No injury, coercion or deliberate pain \(firm\)/);
    ok(s, { op: 'deal.propose', title: 'Pick a name', by: 'Robin', with: ['Sam'] });
    ok(s, { op: 'deal.respond', deal: 'Pick a name', who: 'Sam', answer: 'no' });
    assert.equal(cond(s, { deal: 'Pick a name', status: 'declined' }), true);
    ok(s, { op: 'deal.close', deal: 'Pick a name', status: 'cancelled' });
    assert.doesNotMatch(renderPrompt(s).text, /Pick a name/);
    assert.equal(applyOp(s, { op: 'deal.respond', deal: 'Nope', who: 'Sam', answer: 'yes' }, { src: 'model' }).ok, false);
    assert.equal(applyOp(s, { op: 'deal.respond', deal: 'Pick a name', who: 'Sam', answer: 'sure' }, { src: 'model' }).ok, false);
    assert.equal(applyOp(s, { op: 'capacity.set', when: null }, { src: 'model' }).ok, false);
});
