import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { derive, messageKey } from '../src/state/history.js';
import { knowledgePass, staleViews } from '../src/state/knowledge.js';

function base() {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'know', title: 'K', version: '1.0.0',
        start: { time: '2026-10-05T10:00', ops: [
            { op: 'place.add', name: 'Apartment' },
            { op: 'place.add', name: 'Living room', parent: 'Apartment' },
            { op: 'place.add', name: 'Kitchen', parent: 'Apartment' },
            { op: 'place.add', name: 'Bedroom', parent: 'Apartment' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Living room' },
            { op: 'char.add', name: 'Robin Hale', location: 'Living room' },
            { op: 'scene.set', location: 'Living room' },
            { op: 'item.add', name: 'Glass bong', at: 'Living room' },
            { op: 'item.add', name: 'Ring light', at: 'Bedroom' },
            { op: 'fact.add', id: 'call', text: 'The agency call is at 10 AM', knownBy: 'all' },
        ] },
    });
}
const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); return r; };
const no = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, false, `${JSON.stringify(op)} should fail`); return r; };
const prompt = (s, recent = '') => renderPrompt(s, { budget: 8000, recentText: recent }).text;

test('beliefs carry certainty and source; wrong ones tell the narrator the truth', () => {
    const s = base();
    ok(s, { op: 'belief.set', who: 'Robin', text: 'Sam has a crush on Nina', certainty: 'suspects', source: 'guess' });
    ok(s, { op: 'belief.set', who: 'Robin', text: 'Sam already paid his half of the internet bill', certainty: 'sure', source: 'told', wrong: true, truth: 'he has not paid it yet' });
    const t = prompt(s);
    assert.match(t, /What they believe:\nWrite each character from what they believe, not from the truth/);
    assert.match(t, /- Robin suspects: Sam has a crush on Nina \[guess\]/);
    assert.match(t, /- Robin is sure: Sam already paid his half of the internet bill \[told\] \(wrong: actually he has not paid it yet; Robin does not know\)/);
    no(s, { op: 'belief.set', who: 'Robin', text: 'x', certainty: 'certain' });
    // updating by text keeps one belief
    ok(s, { op: 'belief.set', who: 'Robin', text: 'Sam has a crush on Nina', certainty: 'believes' });
    assert.equal(Object.values(s.beliefs).filter(b => /crush/.test(b.text)).length, 1);
});

test('the player character\'s beliefs are tracked but not put in the prompt', () => {
    const s = base();
    ok(s, { op: 'belief.set', who: 'Sam', text: 'Robin is nervous about filming', certainty: 'suspects' });
    assert.doesNotMatch(prompt(s), /nervous about filming/);
});

test('confirming a belief makes it knowledge; a wrong one cannot be confirmed', () => {
    const s = base();
    const id = ok(s, { op: 'belief.set', who: 'Robin', text: 'The landlord replied by email', certainty: 'believes' }).id;
    ok(s, { op: 'belief.confirm', belief: id });
    assert.ok(!s.beliefs[id]);
    const f = Object.values(s.facts).find(x => x.text === 'The landlord replied by email');
    assert.deepEqual(f.knownBy, ['robin-hale']);
    const w = ok(s, { op: 'belief.set', who: 'Robin', text: 'The bong is broken', wrong: true }).id;
    no(s, { op: 'belief.confirm', belief: w });
    ok(s, { op: 'belief.drop', belief: w });
    assert.ok(!s.beliefs[w]);
});

test('outdated knowledge: a fact changes while someone is out of the room', () => {
    const s = base();
    ok(s, { op: 'char.move', char: 'Robin', to: 'Kitchen' });
    ok(s, { op: 'fact.change', fact: 'call', text: 'The agency moved the call to 11 AM' }); // only Sam is in the scene
    const f = s.facts.call;
    assert.deepEqual(f.knownBy, ['sam-carter']);
    const b = Object.values(s.beliefs).find(x => x.who === 'robin-hale');
    assert.equal(b.text, 'The agency call is at 10 AM');
    assert.equal(b.outdated, true);
    ok(s, { op: 'char.move', char: 'Robin', to: 'Living room' });
    assert.match(prompt(s), /- Robin still thinks \(out of date\): The agency call is at 10 AM \(wrong: actually The agency moved the call to 11 AM; Robin does not know\)/);
    // telling her explicitly
    const s2 = base();
    ok(s2, { op: 'fact.change', fact: 'call', text: 'The call is at 11 AM', toldTo: ['Robin', 'Sam'] });
    assert.equal(Object.keys(s2.beliefs).length, 0);
    no(s2, { op: 'fact.change', fact: 'call', text: 'The call is at 11 AM' });
});

test('last seen: what moved while she was out of the room', () => {
    const s = base();
    knowledgePass(s);
    // Robin goes to the kitchen; Sam carries the bong to the bedroom and stays there
    ok(s, { op: 'char.move', char: 'Robin', to: 'Kitchen' }); knowledgePass(s);
    ok(s, { op: 'item.move', item: 'Glass bong', at: 'Bedroom' });
    ok(s, { op: 'char.move', char: 'Sam', to: 'Bedroom' }); knowledgePass(s);
    ok(s, { op: 'scene.set', location: 'Kitchen' });
    const t = prompt(s, 'Where did the bong go?');
    assert.match(t, /- Robin last saw Sam in the Living room and does not know Sam has since gone to the Bedroom/);
    assert.match(t, /- Robin thinks the Glass bong is still in the Living room \(it is now in the Bedroom\)/);
    // items only when the conversation is about them
    assert.doesNotMatch(prompt(s, 'Coffee?'), /Glass bong/);
    // she walks back to the living room: she sees the bong is gone and Sam is not there
    ok(s, { op: 'char.move', char: 'Robin', to: 'Living room' }); knowledgePass(s);
    assert.equal(staleViews(s, 'robin-hale', { words: ['bong'] }).length, 0);
    // then into the bedroom: she knows where both are again
    ok(s, { op: 'char.move', char: 'Robin', to: 'Bedroom' }); knowledgePass(s);
    assert.equal(s.lastSeen['robin-hale'].items['glass-bong'], 'bedroom');
    assert.equal(s.lastSeen['robin-hale'].people['sam-carter'], 'bedroom');
});

test('the dark hides what moved; last seen replays with the chat', () => {
    const s = base();
    ok(s, { op: 'light.set', place: 'Living room', light: 'dark' });
    ok(s, { op: 'item.move', item: 'Glass bong', at: 'Kitchen' });
    knowledgePass(s);
    assert.equal(s.lastSeen['robin-hale'].items['glass-bong'], 'living-room'); // in the dark she did not see it go
    ok(s, { op: 'light.set', place: 'Living room', light: 'lit' });
    knowledgePass(s);
    assert.equal(s.lastSeen['robin-hale'].items['glass-bong'], undefined);     // lights on: she notices it is gone
    const b = base();
    const chat = [{ name: 'Robin', mes: 'hi', is_user: false }, { name: 'Sam', mes: 'be right back', is_user: true }];
    const turns = { [messageKey(chat[1])]: { ops: [{ op: 'char.move', char: 'Sam', to: 'Kitchen', src: 'model' }] } };
    const d = derive(b, chat, turns).state;
    assert.equal(d.lastSeen['robin-hale'].people['sam-carter'], undefined); // she watched him go
    assert.equal(d.characters['sam-carter'].location, 'kitchen');
});

test('a correction by hand reaches everyone: nobody keeps the old version as an outdated belief (0.70.2)', () => {
    const s = base();
    ok(s, { op: 'char.move', char: 'Robin', to: 'Kitchen' });
    ok(s, { op: 'fact.change', fact: 'call', text: 'The agency moved the call to 11 AM' }, 'user');
    assert.equal(Object.values(s.beliefs ?? {}).filter(b => b.outdated).length, 0);
});
