// v0.66 audit fixes: the closing turn, time-of-day clock targets, skip safety net, invented fan replies.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp, clockTarget } from '../src/state/ops.js';
import { fanClaim, partOfDaySync, screen } from '../src/extract.js';
import { closingNote } from '../src/inject.js';
import { renderPrompt } from '../src/render.js';

const base = () => buildBase({ format: CAMPAIGN_FORMAT, id: 'a8', title: 'A8', version: '1.0.0', start: { time: '2026-10-06T12:40', ops: [
    { op: 'place.add', name: 'Studio' },
    { op: 'char.add', name: 'Sam Carter', player: true, location: 'Studio' },
    { op: 'char.add', name: 'Robin Hale', location: 'Studio' },
    { op: 'account.add', id: 'biz', name: 'Business', cents: 0 },
    { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'latenight', priceCents: 1500, payoutAccount: 'biz' },
    { op: 'fans.config', outlet: 'Starlight' },
    { op: 'scene.set', location: 'Studio' }] } });

test('the closing turn quotes the player and asks for the style length, last', () => {
    const style = { enabled: true, min: 250, max: 350, pmin: 4, pmax: 8 };
    const t = closingNote({ style, playerName: 'Sam Carter', playerMsg: '*I read the message from driftwood*\n"look at this"', lengthCue: { kind: 'length', text: 'Recent replies have run short (about 56 words).' } });
    assert.match(t, /^\[Your turn\]\nReply to what Sam Carter just did and said, first and directly: "\*I read the message from driftwood\* "look at this""/);
    assert.match(t, /Length: about 250–350 words in 4–8 paragraphs\. .*do not match the length of earlier short replies/);
    assert.match(t.split('\n').at(-1), /^Correction: Recent replies have run short/);
    assert.doesNotMatch(closingNote({ style, playerName: 'Sam', playerMsg: 'hi', focus: true }), /Length/);
    assert.ok(closingNote({ style, playerName: 'Sam', playerMsg: 'x'.repeat(900) }).length < 800);
});

test('a clock target can be a time of day: the next time the clock reaches it', () => {
    assert.equal(clockTarget('2026-10-06T12:40', '15:00')?.slice(0, 16), '2026-10-06T15:00');
    assert.equal(clockTarget('2026-10-06T12:40', '3 PM')?.slice(0, 16), '2026-10-06T15:00');
    assert.equal(clockTarget('2026-10-06T12:40', '8:30 pm')?.slice(0, 16), '2026-10-06T20:30');
    assert.equal(clockTarget('2026-10-06T16:00', '15:00')?.slice(0, 16), '2026-10-07T15:00');
    assert.equal(clockTarget('2026-10-06T15:00', '15:00')?.slice(0, 16), '2026-10-06T15:00');
    assert.equal(clockTarget('2026-10-06T12:40', '2026-10-08T07:40')?.slice(0, 16), '2026-10-08T07:40');
    assert.equal(clockTarget('2026-10-06T12:40', 'later'), null);
});

test('clock.set from the tracker takes "at" or a time of day', () => {
    const s = base();
    assert.equal(applyOp(s, { op: 'clock.set', at: '2026-10-06T15:00:00' }, { src: 'model' }).ok, true);
    assert.equal(s.clock.now.slice(0, 16), '2026-10-06T15:00');
    assert.equal(applyOp(s, { op: 'clock.set', time: '21:00' }, { src: 'model' }).ok, true);
    assert.equal(s.clock.now.slice(0, 16), '2026-10-06T21:00');
    assert.equal(applyOp(s, { op: 'clock.set', minutes: 0 }, { src: 'model' }).ok, false);
});

test('a skip to a time of day in the player\u2019s message moves the clock when the tracker stops short', () => {
    const s = base();
    const a = partOfDaySync(s, [{ op: 'clock.advance', minutes: 1 }], '*we sleep until the alarm goes off at 3 PM*');
    assert.equal(a.ops[0].time.slice(0, 16), '2026-10-06T15:00');
    assert.match(a.note, /clock goes to 2026-10-06 15:00/);
    const b = partOfDaySync(s, [{ op: 'clock.advance', minutes: 0 }, { op: 'clock.set', minutes: 0 }], 'We go to the gym and meet back later that night to answer messages');
    assert.equal(b.ops[0].time.slice(0, 16), '2026-10-06T21:00');
    assert.equal(b.ops.filter(o => o.op === 'clock.set').length, 1, 'the empty clock.set is dropped');
    assert.equal(partOfDaySync(s, [{ op: 'clock.set', time: '2026-10-06T15:05' }], 'we nap until 3 PM').note, null, 'the tracker already got there');
    assert.equal(partOfDaySync(s, [], 'we have a meeting at 3 PM').note, null, 'a time alone is not a skip');
    assert.equal(partOfDaySync(s, [], 'we sleep until 3 PM', { timeAlreadySet: true }).note, null);
});

test('the tracker cannot save a fan\u2019s message or offer as a fact', () => {
    const s = base();
    s.outlets.starlight.inbox = [{ id: 'm1', user: 'harbor_fan9', kind: 'message', text: 'name your price' }];
    assert.equal(fanClaim(s, 'A fan offered fifty dollars for a twenty-minute talking video.'), true);
    assert.equal(fanClaim(s, 'harbor_fan9 wrote back asking for a talking video.'), true);
    assert.equal(fanClaim(s, 'Robin offered to cook dinner.'), false);
    const r = screen([{ op: 'fact.add', text: 'A fan offered fifty dollars for a talking video.' }, { op: 'fact.add', text: 'Robin likes the blue mug.' }], { state: s });
    assert.deepEqual(r.keep.map(o => o.text), ['Robin likes the blue mug.']);
    assert.match(r.dropped[0].reason, /lives on the platform page/);
});

test('a private message to a fan that has no answer is stated as unanswered when talk turns to it', () => {
    const s = base();
    s.outlets.starlight.inbox = [
        { id: 'c4', user: 'harbor_fan9', kind: 'message', text: 'name your price', at: '2026-10-06T10:00', read: true },
        { id: 'c4d', user: 'harbor_fan9', kind: 'dm', outbound: true, about: 'c4', by: 'Robin Hale', text: 'What are you after?', at: '2026-10-06T12:00', replyAt: '2026-10-06T12:00', read: true }];
    const t = renderPrompt(s, { budget: 20000, recentText: 'harbor_fan9 wrote back', latestText: '' }).text;
    assert.match(t, /Robin messaged harbor_fan9 on Starlight privately .*harbor_fan9 has NOT written back\. .*no offer or price from them exists/);
    s.outlets.starlight.inbox.push({ id: 'c4r', user: 'harbor_fan9', kind: 'message', about: 'c4', text: 'made my night', at: '2026-10-06T12:30' });
    const u = renderPrompt(s, { budget: 20000, recentText: 'harbor_fan9 wrote back', latestText: '' }).text;
    assert.doesNotMatch(u, /has NOT written back/);
    assert.match(u, /Since then harbor_fan9 has written only: "made my night"\. Nothing else from them exists: no other reply, offer or price/);
});
