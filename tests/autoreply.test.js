import test from 'node:test';
import assert from 'node:assert/strict';
import { replyPicks, replyPrompt, parseReplies, spokenSamples } from '../src/state/fantext.js';

const state = () => ({
    clock: { now: '2026-10-07T10:00' },
    characters: {
        robin: { id: 'robin', name: 'Robin Hale', description: 'Cheerful and bold. Works at the marina.' },
        sam: { id: 'sam', name: 'Sam Carter', player: true, description: 'Quiet, dry humor. Former mechanic.' },
    },
    projects: { p1: { id: 'p1', title: 'First', participants: ['robin', 'sam'], release: { outlet: 'v', at: '2026-10-06T10:00', title: 'Our first' } } },
    outlets: { v: { id: 'v', name: 'Fanpage', handle: '@rs', fans: {}, inbox: [], comments: [
        { id: 'c1', at: '2026-10-06T11:00', user: 'a', kind: 'praise', text: 'loved it', project: 'p1' },
        { id: 'c2', at: '2026-10-06T12:00', user: 'b', kind: 'creepy', text: 'where do you live', project: 'p1' },
        { id: 'c3', at: '2026-10-06T13:00', user: 'b', kind: 'praise', text: 'nice', project: 'p1' },
        { id: 'c4', at: '2026-10-06T14:00', user: 'c', kind: 'question', text: 'more soon?', project: 'p1' },
        { id: 'c5', at: '2026-10-06T15:00', user: 'd', kind: 'praise', text: 'wow', project: 'p1', reply: 'thanks' },
        { id: 'c6', at: '2026-10-08T15:00', user: 'e', kind: 'praise', text: 'from the future', project: 'p1' },
    ] } },
});

test('v0.88: auto-reply picks unanswered comments, never creepy fans or ones not posted yet', () => {
    const picks = replyPicks(state(), { n: 10, rand: () => 0.5 });
    assert.deepEqual(picks.map(p => p.x.id).sort(), ['c1', 'c4']);
    assert.equal(replyPicks(state(), { n: 1, rand: () => 0.3 }).length, 1);
    assert.throws(() => replyPicks(state(), { n: 1 }));
});

test('v0.88: the prompt carries both voices, the player\'s own lines and no job', () => {
    const s = state();
    const picks = replyPicks(s, { n: 5, rand: () => 0.5 });
    const { systemPrompt, prompt } = replyPrompt(s, s.outlets.v, picks, { voices: ['- Robin: Bubbly and loud. Never: "Right."'], playerLines: spokenSamples(['"we can smooth that jump out later" he says']) });
    assert.match(systemPrompt, /Sam and Robin|Robin and Sam/);
    assert.match(prompt, /- Robin: Bubbly and loud/);
    assert.match(prompt, /- Sam: Quiet, dry humor\. Things Sam has said in private.*smooth that jump out later/);
    assert.doesNotMatch(prompt, /mechanic|marina/);
    assert.match(prompt, /id c1; user a; kind praise; on "Our first"\n {2}comment: loved it/);
});

test('v0.88: parsed replies name a creator; an unknown name falls back to one of them', () => {
    const s = state();
    const picks = replyPicks(s, { n: 5, rand: () => 0.5 });
    const out = parseReplies('```json\n{"c1": {"by": "Robin", "reply": "Thank you!!"}, "c4": {"by": "Zed", "reply": "Soon-ish 😏"}}\n```', picks, s);
    assert.deepEqual(out.map(r => [r.x.id, r.reply]).sort(), [['c1', 'Thank you!!'], ['c4', 'Soon-ish 😏']]);
    assert.equal(out.find(r => r.x.id === 'c1').by, 'Robin Hale');
    assert.ok(['Robin Hale', 'Sam Carter'].includes(out.find(r => r.x.id === 'c4').by));
    assert.deepEqual(parseReplies('not json', picks, s), []);
});
