// v0.99.44: the posting schedule: set by hand, told to the story, filmed and posted by Skip ahead.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { ideaPrompt, parseIdeas, plainIdea, postPlanLines, slots, videoOps, weekStart, weekStatus } from '../src/state/postplan.js';
import { nextStop, skipLine, videoCount, videoPlan } from '../app/skip.mjs';
import { diffMinutes, addMinutes } from '../src/clock.js';

const AUD = { discovery: 1000, reach: 0, halfLife: 12, followRate: 0.05, subRate: 0.02, buyRate: 0.02, churn: 0.2, variance: 0, subPriceCents: 1000 };
function world(time = '2026-10-21T12:54') {
    const s = buildBase({
        format: CAMPAIGN_FORMAT, id: 'pp', title: 'PP', version: '1.0.0',
        start: { time, ops: [
            { op: 'place.add', name: 'Harbor View' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
            { op: 'char.add', name: 'Robin Hale', location: 'Harbor View' },
            { op: 'account.add', id: 'biz', name: 'Business', cents: 0 },
            { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'latenight', priceCents: 1500, payoutAccount: 'biz' },
            { op: 'audience.config', outlet: 'Starlight', ...AUD },
        ] },
    });
    ok(s, { op: 'stance.set', who: 'Robin Hale', what: 'Shower sex', stance: 'loves' });
    ok(s, { op: 'stance.set', who: 'Robin Hale', what: 'Choking', stance: 'hard limit' });
    return s;
}
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };
const no = (s, op, src = 'user') => assert.equal(applyOp(s, op, { src }).ok, false, `${op.op} should fail`);
const PLAN = { op: 'post.plan', outlet: 'Starlight', perWeek: 3, cast: ['Sam Carter', 'Robin Hale'] };

test('v0.99.44: post.plan is set by hand only, spreads the days, checks its fields; 0 turns it off', () => {
    const s = world();
    no(s, PLAN, 'model');
    no(s, { ...PLAN, days: ['mon', 'wed'] });
    no(s, { ...PLAN, time: '7pm' });
    no(s, { ...PLAN, cast: [] });
    ok(s, PLAN);
    assert.deepEqual(s.postPlans.starlight.days, ['mon', 'wed', 'fri']);
    assert.equal(s.postPlans.starlight.time, '19:00');
    ok(s, { ...PLAN, perWeek: 0 });
    assert.equal(s.postPlans.starlight, undefined);
});

test('v0.99.44: weeks start Monday; slots fall on the plan\'s days at its time', () => {
    assert.equal(weekStart('2026-10-21T12:54:00'), '2026-10-19T00:00:00');
    assert.equal(weekStart('2026-10-25T23:00:00'), '2026-10-19T00:00:00');
    const plan = { days: ['mon', 'wed', 'fri'], time: '19:00' };
    assert.deepEqual(slots(plan, '2026-10-21T12:54:00', '2026-10-28T12:54:00'), ['2026-10-21T19:00:00', '2026-10-23T19:00:00', '2026-10-26T19:00:00']);
});

test('v0.99.44: the story is told the schedule and when one is due today; a post covers it', () => {
    const s = world();
    ok(s, PLAN);
    let w = weekStatus(s, s.postPlans.starlight);
    assert.equal(w.total, 3);
    assert.equal(w.dueToday, true, 'Monday was missed and Wednesday is today');
    assert.equal(w.behind, 2);
    let line = postPlanLines(s)[0];
    assert.match(line, /3 videos a week \(Monday, Wednesday, Friday, up by 7 PM\) with Sam and Robin\. This week: 0 of 3 posted\. One is due today/);
    assert.match(renderPrompt(s, { budget: 20000 }).text, /Posting schedule on Starlight/);
    for (const op of videoOps(s, s.postPlans.starlight, { title: 'Steam', idea: 'Shower.', minutes: 15 }, '2026-10-21T19:00:00')) ok(s, op);
    for (const op of videoOps(s, s.postPlans.starlight, { title: 'Steam two', idea: '', minutes: 15 }, '2026-10-21T19:00:00')) ok(s, op);
    w = weekStatus(s, s.postPlans.starlight);
    assert.equal(w.posted, 2);
    assert.equal(w.dueToday, false);
    assert.match(postPlanLines(s)[0], /2 of 3 posted\. Next one due Friday, October 23/);
});

test('v0.99.44: Skip ahead stops at each posting time and posts what is due, once', () => {
    const s = world();
    ok(s, PLAN);
    const from = s.clock.now, end = addMinutes(from, 7 * 24 * 60);
    assert.deepEqual(videoCount(s, from, end), { starlight: 3 });
    const made = [];
    for (let i = 0; i < 40; i++) {
        for (const { plan, slot } of videoPlan(s, from)) {
            const idea = plainIdea(slot, 1);
            for (const op of videoOps(s, plan, idea, slot)) ok(s, op);
            made.push({ title: idea.title, outlet: 'Starlight', day: slot.slice(0, 10), cast: 'Sam and Robin', at: s.clock.now });
        }
        const now = s.clock.now;
        if (diffMinutes(now, end) <= 0) break;
        const stop = nextStop(s, end, { videos: true });
        ok(s, { op: 'clock.advance', minutes: Math.max(1, diffMinutes(now, stop)) });
    }
    assert.deepEqual(made.map(m => m.at), ['2026-10-21T19:00:00', '2026-10-23T19:00:00', '2026-10-26T19:00:00'], 'posted at the slot times');
    const rel = Object.values(s.projects).filter(p => p.release);
    assert.equal(rel.length, 3);
    assert.ok(rel.every(p => p.participants.length === 2 && p.quality === 5));
    assert.ok(Object.values(s.media).filter(m => m.project).every(m => m.purpose === 'channel'));
    const line = skipLine({ from, to: end, accepted: [], delivered: [], paid: [], replied: 0, videos: made });
    assert.match(line, /3 new videos filmed and posted on Starlight with Sam and Robin on the posting schedule: "Wednesday session, Oct 21"/);
});

test('v0.99.44: ideas come from their likes and never a hard limit; the answer is cleaned', () => {
    const s = world();
    ok(s, PLAN);
    const { prompt } = ideaPrompt(s, s.postPlans.starlight, 3);
    assert.match(prompt, /Robin Hale: likes Shower sex \(loves\)\. Never: Choking\./);
    assert.match(prompt, /exactly 6 items/, 'three spare, in case some bring in a guest');
    assert.match(prompt, /no guests, friends, other creators, collaborations, threesomes/);
    const got = parseIdeas('Sure!\n[{"title":"Steam \\"room\\"","idea":"x","minutes":200},{"title":"steam room"},{"title":"Second"}]', 3, { taken: ['Second'] });
    assert.deepEqual(got, [{ title: 'Steam room', idea: 'x', minutes: 20 }]);
    assert.deepEqual(parseIdeas('nonsense', 2), []);
});
