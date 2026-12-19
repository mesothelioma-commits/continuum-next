import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { fanLines, fanStateLine } from '../src/state/fans.js';

const AUD = { discovery: 1000, reach: 0, halfLife: 12, followRate: 0.05, subRate: 0.02, buyRate: 0.02, churn: 0.2, variance: 0, subPriceCents: 1000 };
function page() {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'replies', title: 'R', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'place.add', name: 'Studio' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Studio' },
        { op: 'char.add', name: 'Robin Hale', location: 'Studio' },
        { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'latenight', priceCents: 1500 },
        { op: 'audience.config', outlet: 'Starlight', ...AUD },
        { op: 'fans.config', outlet: 'Starlight', dmPerSubDay: 0.5, dmPerFollowerDay: 0 },
        { op: 'project.add', id: 'a', title: 'A' },
        { op: 'project.release', project: 'a', outlet: 'Starlight' },
    ] } });
    for (let i = 0; i < 3; i++) applyOp(s, { op: 'clock.advance', minutes: 1440 }, { src: 'user' });
    return s;
}
const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };

test('a comment the story reads out that is not on the page is added with its answer, with its answer', () => {
    const a = page(), b = page();
    const r = ok(a, { op: 'comment.add', user: 'curious_cat', text: 'Is the vibrator in the next one?', reply: 'It\'s in there.', by: 'Robin' });
    const x = a.outlets.starlight.comments.find(c => c.id === r.id);
    assert.equal(x.reply, 'It\'s in there.');
    assert.equal(x.replyBy, 'Robin Hale');
    void b;
    const m = ok(a, { op: 'message.add', user: 'pair_of_us', text: 'Would you film with another couple?', reply: 'Not yet.' });
    assert.equal(a.outlets.starlight.inbox.find(x => x.id === m.id).reply, 'Not yet.');
});

test('the tracker cannot overwrite an answer that was sent', () => {
    const s = page();
    const c = s.outlets.starlight.comments[0];
    ok(s, { op: 'comment.set', comment: c.id, reply: 'Thank you!' });
    const r = applyOp(s, { op: 'comment.set', comment: c.id, reply: 'Not yet, we are still new.' }, { src: 'model' });
    assert.equal(r.ok, false);
    assert.match(r.reason, /already answered/);
    assert.equal(c.reply, 'Thank you!');
    ok(s, { op: 'comment.set', comment: c.id, reply: 'Edited by hand' }, 'user');
});

test('going through the page, the story sees the unanswered comments that exist; the tracker sees them all', () => {
    const s = page();
    const o = s.outlets.starlight;
    assert.ok(o.comments.length > 10);
    assert.doesNotMatch(fanLines(s, 'They make dinner.').join('\n'), /still unanswered/);
    const lines = fanLines(s, 'She scrolls through the comments.').join('\n');
    assert.match(lines, /still unanswered \(these are the only comments/);
    const oldest = o.comments[0];
    assert.match(fanStateLine(s), new RegExp(`\\[${oldest.id}\\]`), 'older unanswered comments stay findable');
});

test('on the page, the note on the player message lists what exists; elsewhere it stays out', async () => {
    const { pageNote } = await import('../src/state/fans.js');
    const s = page();
    const note = pageNote(s, 'She opens the inbox and scrolls the comments.');
    assert.match(note, /^On Starlight right now, unanswered \(newest first\):/);
    assert.match(note, /Never invent a comment, message, question or request/);
    assert.ok(note.split('\n').filter(l => l.startsWith('- ')).length <= 8);
    assert.equal(pageNote(s, 'He sends her a text message about dinner.'), null);
    assert.ok(pageNote(s, 'Anything new on Starlight?'));
});
