import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/state/ops.js';
import { headerDate } from '../src/dates.js';
import { morningSync, skipSync } from '../src/extract.js';

const now = '2026-10-07T18:32:00';
const state = { clock: { now } };

test('the day a message opens on', () => {
    assert.equal(headerDate('*Time skip: Thursday, October 8 to Sunday night, October 11.*\n*We stick to the plan…*', now).at, '2026-10-11T21:00:00');
    assert.equal(headerDate('*Time skip: Monday, October 12. At 7 PM we post "Morning Light" on the site.*', now).at, '2026-10-12T19:00:00');
    assert.equal(headerDate('*Friday, October 16. At 7 PM we post "Just Robin".*', now).at, '2026-10-16T19:00:00');
    assert.equal(headerDate('*I open the inbox. 23 new: video call request (Monday, October 12, 2026, 10:00 PM)*', now), null);
    assert.equal(headerDate('"Let\'s do it on October 20," she says.', now), null);
    assert.equal(headerDate('Time skip: January 3.', '2026-12-28T10:00:00').at, '2027-01-03T09:00:00');
});

test('a named later day moves the clock first, unless the model already went there', () => {
    const ops = [{ op: 'clock.advance', minutes: 1 }, { op: 'project.release', project: 'p' }, { op: 'clock.advance', minutes: 1440 }];
    const r = skipSync(state, ops, '*Time skip: Monday, October 12. At 7 PM we post it.*');
    assert.deepEqual(r.ops[0], { op: 'clock.set', time: '2026-10-12T19:00:00' });
    assert.equal(r.ops.length, 4);
    assert.match(r.note, /Monday, October 12/);
    const there = [{ op: 'clock.set', time: '2026-10-12T19:05:00' }, { op: 'project.release', project: 'p' }];
    assert.equal(skipSync(state, there, 'Time skip: Monday, October 12. At 7 PM we post it.').ops, there);
    assert.equal(skipSync(state, ops, 'Time skip: Monday, October 12.', { timeAlreadySet: true }).ops, ops);
    assert.equal(skipSync(state, ops, 'He looks at her.').ops, ops);
});

test('a multi-day skip that mentions mornings is not mistaken for waking up', () => {
    const skip = [{ op: 'clock.advance', minutes: 4 * 1440 + 60 }];
    assert.equal(morningSync(state, skip, 'Every morning they check the page over coffee.').ops, skip);
    const night = [{ op: 'clock.advance', minutes: 600 }];
    assert.equal(morningSync(state, night, 'She wakes up next to him.').ops[0].op, 'clock.set');
});

test('lowering the time-jump limit after a skip keeps the recorded skip', async () => {
    const { derive } = await import('../src/state/history.js');
    const { emptyState } = await import('../src/state/model.js');
    const base = emptyState();
    base.clock.now = now;
    const chat = [{ mes: 'hi', is_user: false, send_date: 'a' }, { mes: 'Time skip', is_user: true, send_date: 'b' }, { mes: 'Days pass.', is_user: false, send_date: 'c' }];
    const { messageKey } = await import('../src/state/history.js');
    const turns = { [messageKey(chat[2])]: { tracked: true, ops: [{ op: 'clock.advance', minutes: 4 * 1440, src: 'model' }] } };
    const r = derive(base, chat, turns, { maxAdvanceMinutes: 1440 });
    assert.equal(r.state.clock.now, '2026-10-11T18:32:00');
    assert.equal(r.rows[2].conflicts.length, 0);
});
