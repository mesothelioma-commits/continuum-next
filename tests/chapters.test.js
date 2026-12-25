import test from 'node:test';
import assert from 'node:assert/strict';
import { applyJob, buildJobPrompt, chaptersOutOfView, cleanSummary, nextJob, validChapters } from '../src/chapters.js';

const chatOf = n => Array.from({ length: n }, (_, i) => ({ is_user: i % 2 === 1, name: i % 2 ? 'Sam' : 'Robin', mes: `message ${i}` }));
const run = (chat, cutoff, chapters = [], opts) => {
    for (let guard = 0; guard < 50; guard++) {
        const job = nextJob(chapters, chat, cutoff, opts);
        if (!job) return chapters;
        chapters = applyJob(chapters, chat, job, `${job.kind} ${job.start}-${job.end}`);
    }
    throw new Error('did not settle');
};

test('nothing to do while everything fits in context', () => {
    assert.equal(nextJob([], chatOf(200), 0), null);
});

test('summarizes full blocks shortly before they leave the context, never the newest messages', () => {
    const chat = chatOf(60);
    const ch = run(chat, 10); // messages 0–9 already out of view; lead 12 → may summarize through index 22
    assert.deepEqual(ch.map(c => [c.start, c.end]), [[0, 15]]);
    assert.equal(nextJob(ch, chat, 10), null, 'block 16–31 ends past the lead');
    const ch2 = run(chat, 25, ch);
    assert.deepEqual(ch2.map(c => [c.start, c.end]), [[0, 15], [16, 31]]);
    assert.equal(nextJob([], chatOf(20), 19), null, 'keepLast protects the newest messages');
});

test('editing an old message invalidates only its chapter, which is redone', () => {
    const chat = chatOf(80);
    let ch = run(chat, 50);
    assert.equal(ch.length, 3);
    chat[20] = { ...chat[20], mes: 'edited' };
    assert.equal(validChapters(ch, chat).length, 2);
    const job = nextJob(ch, chat, 50);
    assert.deepEqual([job.kind, job.start, job.end], ['summarize', 16, 31]);
    assert.equal(job.previous, 'summarize 0-15', 'the prompt gets the chapter before it as context');
    ch = run(chat, 50, ch);
    assert.equal(validChapters(ch, chat).length, 3);
    // deleting a message shifts everything after it: later chapters are redone
    const shorter = chat.filter((_, i) => i !== 5);
    assert.equal(validChapters(ch, shorter).length, 0);
});

test('long chats merge the oldest chapters so the list stays short', () => {
    const chat = chatOf(400);
    const ch = run(chat, 380);
    assert.ok(ch.length <= 11, `got ${ch.length}`);
    assert.ok(ch.some(c => c.level >= 1));
    assert.equal(ch[0].start, 0);
    for (let i = 1; i < ch.length; i++) assert.equal(ch[i].start, ch[i - 1].end + 1, 'contiguous');
    assert.ok(chaptersOutOfView(ch, chat, 380).length >= 1);
});

test('prompts and cleanup', () => {
    const chat = chatOf(40);
    const p = buildJobPrompt({ kind: 'summarize', start: 0, end: 3, previous: 'Earlier stuff.' }, chat);
    assert.match(p.prompt, /Story so far: Earlier stuff\./);
    assert.match(p.prompt, /Story: message 0\n\nSam: message 1/);
    assert.equal(cleanSummary('Summary: Robin\nlaughed.'), 'Robin laughed.');
    assert.throws(() => cleanSummary('  '));
});
