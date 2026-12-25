// v0.99.60: characters and stories that do not sound alike: who says each line, British voices kept,
// fuller voice sheets, one character's bits kept theirs, storyteller habits named, and a narration
// style per campaign.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { speakerParts, speechBy, speakersOf } from '../src/speakers.js';
import { allAmerican, isBritishVoice, narrationLine, notAmericanIds, voiceLines } from '../src/state/voice.js';
import { americanizeStory, britishOutside } from '../src/style.js';
import { habitCues, sharedBitCues, chatTics } from '../src/tics.js';

const world = () => {
    const s = buildBase({ format: CAMPAIGN_FORMAT, id: 'va', title: 'VA', version: '1.0.0', start: { time: '2026-11-07T10:00', ops: [
        { op: 'place.add', name: 'Harbor View', kind: 'apartment' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
        { op: 'char.add', name: 'Robin Hale', location: 'Harbor View' },
        { op: 'char.add', name: 'Alex Moore', location: 'Harbor View' },
    ] } });
    const ok = op => assert.ok(applyOp(s, op, { src: 'user' }).ok, op.op);
    ok({ op: 'voice.set', who: 'Robin Hale', dialect: 'ordinary American English', manner: 'Bubbly.' });
    ok({ op: 'voice.set', who: 'Alex Moore', dialect: 'Northern English (Leeds)', manner: 'Nervous and funny.' });
    return s;
};

test('v0.99.60: who says each line', () => {
    const s = world(), people = speakersOf(s);
    const parts = speakerParts('*Alex laughs.* "My mum loved it." *She grins at Robin.*\n"Did she?" Robin asks. "Tell me." \n"She did," Alex says.', people).filter(p => p.kind === 'quote');
    assert.deepEqual(parts.map(p => p.who), ['alex-moore', 'robin-hale', 'robin-hale', 'alex-moore']);
});

test('v0.99.60: a Leeds voice is not American, and keeps her words while the rest is made American', () => {
    const s = world();
    assert.equal(isBritishVoice({ dialect: 'Northern English (Leeds)' }), true);
    assert.equal(isBritishVoice({ dialect: 'ordinary American English' }), false);
    assert.equal(isBritishVoice({ dialect: 'never British' }), false);
    assert.equal(allAmerican(s), false);
    assert.deepEqual(notAmericanIds(s), ['alex-moore']);
    const text = '*Alex beams.* "My mum would love the telly." *Robin snorts.* "Your mum and the telly, sure."';
    const out = americanizeStory(text, speakersOf(s), notAmericanIds(s));
    assert.match(out, /"My mum would love the telly\."/);
    assert.match(out, /"Your mom and the TV, sure\."/);
    assert.doesNotMatch(britishOutside(text, speakersOf(s), notAmericanIds(s)), /My mum/);
});

test('v0.99.60: fuller voice sheets, and a narration style per campaign', () => {
    const s = world();
    assert.ok(applyOp(s, { op: 'voice.set', who: 'Alex Moore', rhythm: 'Fast run-ons, then one short true line.', humor: 'Undercuts herself.', unlike: 'Robin builds bits; Alex deflates them.', bits: ['on record'] }, { src: 'user' }).ok);
    const line = voiceLines(s).find(l => l.startsWith('- Alex'));
    assert.match(line, /Rhythm: Fast run-ons/);
    assert.match(line, /Unlike the others: Robin builds bits/);
    assert.match(line, /Alex's own bits \(nobody else uses them\): "on record"/);
    assert.equal(applyOp(s, { op: 'narration.set', voice: 'Warm' }, { src: 'model' }).ok, false);
    assert.ok(applyOp(s, { op: 'narration.set', voice: 'Warm, close third person', humor: 'Light', avoid: ['a beat passes'] }, { src: 'user' }).ok);
    assert.equal(narrationLine(s), `This story's narration (its own; not how any other story reads): Voice: Warm, close third person. Humor: Light. Never in the narration: "a beat passes".`);
});

test('v0.99.60: a bit said by someone else is named, pet phrases go to who says them, storyteller habits are named', () => {
    const s = world();
    applyOp(s, { op: 'voice.set', who: 'Alex Moore', bits: ['on record'] }, { src: 'user' });
    const chat = [{ name: 'Robin Hale', mes: '"That is now on record," Robin says.' }];
    const c = sharedBitCues(s, chat);
    assert.match(c[0].text, /"on record" is Alex's bit, but Robin has said it/);
    // Alex's pet phrase, in replies written under Robin's card, is Alex's.
    const many = Array.from({ length: 12 }, (_, i) => ({ name: 'Robin Hale', mes: `*Alex shrugs.* "Here's the thing about plan number ${i}." "Sure, ${i}," Robin says.` }));
    const t = chatTics(s, many);
    assert.equal(t.length, 1);
    assert.equal(t[0].who, 'Alex');
    const replies = Array.from({ length: 8 }, () => '*She leans in conspiratorially.* "OKAY. CONTEXT. LISTEN to me."');
    assert.match(habitCues(replies)[0].text, /leaning in conspiratorially, ALL-CAPS shouting in dialogue/);
    assert.match(habitCues(['It was, a beat passes, fine.'], ['a beat passes']).at(-1).text, /never uses: "a beat passes"/);
});
