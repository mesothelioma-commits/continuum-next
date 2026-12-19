import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { derive, messageKey } from '../src/state/history.js';

// Regressions from the Day One chat audit (2026-12-17).
function base() {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'a4', title: 'A', version: '1.0.0',
        start: { time: '2026-10-05T09:15', ops: [
            { op: 'place.add', name: 'Living room' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Living room' },
            { op: 'char.add', name: 'Robin Hale', location: 'Living room' },
            { op: 'scene.set', location: 'Living room', summary: 'Robin just suggested a video. No agreement yet. Sam speaks next.' },
            { op: 'deal.propose', id: 'video', title: 'Make a video together', by: 'Robin', with: ['Sam'] },
        ] },
    });
}
const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); return r; };

test('the opening scene summary stops being shown after 30 story minutes', () => {
    const s = base();
    assert.match(renderPrompt(s, { budget: 6000 }).text, /Scene: Robin just suggested a video/);
    ok(s, { op: 'clock.advance', minutes: 31 }, 'user');
    assert.doesNotMatch(renderPrompt(s, { budget: 6000 }).text, /Scene: /);
    ok(s, { op: 'scene.set', summary: 'Filming on the rug.' });
    assert.match(renderPrompt(s, { budget: 6000 }).text, /Scene: Filming on the rug\./);
    // Old saves without a time: dated from the starting state when derived.
    const old = base(); delete old.scene.summaryAt;
    const chat = [{ name: 'Robin', mes: 'hi', is_user: false }];
    const d = derive(old, chat, { [messageKey(chat[0])]: { ops: [{ op: 'clock.advance', minutes: 120, src: 'model' }] } }).state;
    assert.doesNotMatch(renderPrompt(d, { budget: 6000 }).text, /Scene: /);
});

test('recording an agreement that was never added as a project adds the project', () => {
    const s = base();
    ok(s, { op: 'project.record', project: 'video', on: true });
    const p = Object.values(s.projects)[0];
    assert.equal(p.title, 'Make a video together');
    assert.equal(p.deal, 'video');
    assert.equal(p.recording, true);
    ok(s, { op: 'clock.advance', minutes: 60 }, 'user');
    ok(s, { op: 'project.record', project: p.id, on: false });
    assert.match(p.assets[0].detail, /^60 min/);
});

test('clearing a mark tolerates extra detail the tracker adds in brackets', () => {
    const s = base();
    ok(s, { op: 'mark.add', on: 'Sam', what: 'squirt', where: 'mouth and chin', clearedBy: ['wash'] });
    ok(s, { op: 'mark.add', on: 'Sam', what: 'wet from squirting', where: 'face', clearedBy: ['wash'] });
    ok(s, { op: 'mark.clear', on: 'Sam', by: 'wash', what: 'squirt (mouth and chin)' });
    assert.equal(Object.keys(s.marks).length, 0);
});

test('a price and title set in the story carry into the release, and can change after it', () => {
    const s = base();
    ok(s, { op: 'account.add', name: 'Business', cents: 0 }, 'campaign');
    ok(s, { op: 'outlet.add', id: 'starlight', name: 'STARLIGHT', registered: true, priceCents: 1299, payoutAccount: 'Business' }, 'campaign');
    ok(s, { op: 'deal.respond', deal: 'video', who: 'Sam', answer: 'yes' });
    ok(s, { op: 'project.add', id: 'v1', title: 'Working title', deal: 'video' });
    ok(s, { op: 'project.set', project: 'v1', priceCents: 1000, title: 'First Time, Mutual Pleasure' });
    ok(s, { op: 'project.release', project: 'v1', outlet: 'starlight' });
    assert.equal(s.projects.v1.release.priceCents, 1000);
    assert.equal(s.projects.v1.release.title, 'First Time, Mutual Pleasure');
    ok(s, { op: 'project.set', project: 'v1', priceCents: 1499 });
    assert.equal(s.projects.v1.release.priceCents, 1499);
});
