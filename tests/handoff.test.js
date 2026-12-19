import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHandoff, handoffDone, handoffText } from '../src/handoff.js';
import { applyJob } from '../src/chapters.js';

const msg = (name, mes, user = false, extra = {}) => ({ name, mes, is_user: user, is_system: false, ...extra });
function chatOf(n) {
    const c = [msg('Robin', 'Greeting: Monday 9:15, a coffin drawn around $250.')];
    for (let i = 1; i <= n; i++) c.push(i % 2 ? msg('Sam', `Sam line ${i}`, true) : msg('Robin', `Robin line ${i}`));
    return c;
}

test('the handoff quotes the last exchange exactly and says who speaks next', () => {
    const chat = chatOf(6);
    chat.push(msg('Sam', 'Which title do you like better, "Salt and Paper" or "Late Shift"?', true));
    chat.push(msg('Robin', 'The second one. Definitely the second.'));
    const h = buildHandoff({ chat, maxChars: 80 });
    assert.deepEqual(h.quotes.map(q => q.text).slice(-2), ['Which title do you like better, "Salt and Paper" or "Late Shift"?', 'The second one. Definitely the second.']);
    assert.equal(h.awaiting, null);
    assert.equal(h.nextPlayer, 'Sam');
    const t = handoffText(h);
    assert.match(t, /do not repeat, re-answer/);
    assert.match(t, /Sam \(player\): Which title/);
    assert.match(t, /Sam \(the player\) speaks next/);
});

test('an unanswered player message is flagged; generated pictures and hidden messages are skipped', () => {
    const chat = chatOf(4);
    chat.push(msg('Robin', 'two people, medium shot', false, { extra: { media: [{ title: 'two people, medium shot', source: 'generated' }] } }));
    chat.push(msg('System', 'note', false, { is_system: true }));
    chat.push(msg('Sam', 'So, tonight?', true));
    const h = buildHandoff({ chat });
    assert.equal(h.awaiting, 'Robin');
    assert.ok(!h.quotes.some(q => /medium shot|note/.test(q.text)));
    assert.match(handoffText(h), /has not been answered yet: Robin replies/);
});

test('summaries cover older messages; the quotes start after them; a gap is reported', () => {
    const chat = chatOf(40);
    let chapters = applyJob([], chat, { kind: 'summarize', start: 0, end: 15, previous: '' }, 'They planned the first video.');
    chapters = applyJob(chapters, chat, { kind: 'summarize', start: 16, end: 31, previous: '' }, 'They filmed it and released it.');
    const h = buildHandoff({ chat, chapters, maxChars: 60 });
    assert.deepEqual(h.earlier, ['They planned the first video.', 'They filmed it and released it.']);
    assert.ok(h.quotes[0].i > 31);
    assert.ok(h.gap > 0, 'messages 32.. before the quotes are not covered');
    const roomy = buildHandoff({ chat, chapters, maxChars: 5000 });
    assert.equal(roomy.gap, 0);
    assert.equal(roomy.quotes[0].i <= 32, true);
});

test('the quotes end after the first exchange in the new chat; the summaries stay; swipes keep them', () => {
    const h = buildHandoff({ chat: chatOf(4), chapters: applyJob([], chatOf(4), { kind: 'summarize', start: 0, end: 3, previous: '' }, 'Earlier things.') });
    const greeting = msg('Robin', 'Greeting', false, { is_system: true });
    assert.equal(handoffDone([greeting]), false);
    assert.equal(handoffDone([greeting, msg('Sam', 'Hi again', true)]), false);
    assert.equal(handoffDone([greeting, msg('Sam', 'Hi again', true), msg('Robin', 'Reply')]), false, 'a swipe of this reply still gets the quotes');
    assert.equal(handoffDone([greeting, msg('Sam', 'Hi again', true), msg('Robin', 'Reply'), msg('Sam', 'Next', true)]), true);
    assert.equal(handoffDone([greeting, msg('Robin', 'Owed reply'), msg('Sam', 'Next', true)]), true);
    h.retired = Date.now();
    const t = handoffText(h);
    assert.match(t, /^Earlier in the story \(before this chat\):\n- Earlier things\.$/);
});
