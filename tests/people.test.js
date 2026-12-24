// Complete people (v0.99.39): where the basics are read from, what is missing, filling from the chat's own
// text, the model's answer, and the lock against tracking.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { checkPack, withChatPacks } from '../src/packs.js';
import { anatomyOf } from '../src/state/acts.js';
import { identityOf, inferPerson, parsePeople, peopleCandidates, peopleGaps, peoplePrompt, personOps } from '../src/state/people.js';

const pack = JSON.parse(readFileSync(new URL('../packs/complete-people.pack.json', import.meta.url), 'utf8'));

function base(on = true) {
    const b = buildBase({
        format: CAMPAIGN_FORMAT, id: 'people', title: 'P', version: '1.0.0',
        start: { time: '2026-10-10T19:00', ops: [
            { op: 'place.add', name: 'Harbor View' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View', description: 'Sam is 34 years old. He fixes boats and he keeps his word.', appearance: 'Tall, broad, short dark hair.' },
            { op: 'char.add', name: 'Robin Hale', location: 'Harbor View', description: 'Robin runs the cafe. She is warm and quick, and her laugh fills the room.' },
            { op: 'char.add', name: 'Jo Park', location: 'Harbor View' },
            { op: 'scene.set', location: 'Harbor View' },
        ] },
    });
    return on ? withChatPacks(b, { 'complete-people': { on: true, pack, options: {} } }, (st, op) => applyOp(st, op, { src: 'campaign' })) : b;
}
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); return r; };

test('the pack is valid; gaps are listed per person; off, nobody is a candidate', () => {
    assert.deepEqual(checkPack(pack), []);
    assert.deepEqual(peopleCandidates(base(false)), []);
    const s = base();
    assert.deepEqual(peopleGaps(s, 'sam-carter'), ['gender', 'pronouns', 'anatomy', 'age', 'clothes']);
    assert.deepEqual(peopleGaps(s, 'jo-park'), ['gender', 'pronouns', 'anatomy', 'age', 'looks', 'clothes']);
    assert.deepEqual(peopleCandidates(s).sort(), ['jo-park', 'robin-hale', 'sam-carter']);
});

test('what the chat says fills age, pronouns, gender and (assumed) anatomy without a model', () => {
    const s = base();
    const sam = inferPerson(s, 'sam-carter');
    assert.deepEqual({ age: sam.age, gender: sam.gender, pronouns: sam.pronouns, anatomy: sam.anatomy, assumed: sam.assumed }, { age: 34, gender: 'man', pronouns: 'he/him', anatomy: ['penis'], assumed: ['anatomy'] });
    for (const o of personOps(s, 'sam-carter', sam, 'story')) ok(s, o);
    assert.deepEqual(peopleGaps(s, 'sam-carter'), ['clothes']);
    assert.deepEqual([...anatomyOf(s, 'sam-carter')], ['penis']);
    assert.deepEqual(s.people['sam-carter'].assumed, ['anatomy']);
    const robin = inferPerson(s, 'robin-hale');
    assert.equal(robin.pronouns, 'she/her');
    assert.equal(robin.age, undefined);
    // Nothing said about Jo: nothing invented.
    assert.deepEqual(inferPerson(s, 'jo-park'), { assumed: [] });
    // The prompt line and the lock: tracking cannot change it.
    assert.match(renderPrompt(s, { budget: 20000 }).text, /who: 34, man \(he\/him\)/);
    assert.equal(applyOp(s, { op: 'person.set', who: 'Sam Carter', age: 50 }, { src: 'model' }).ok, false);
    // Set by the player: anatomy no longer only assumed.
    ok(s, { op: 'person.set', who: 'Sam Carter', notAssumed: ['anatomy'] });
    assert.deepEqual(s.people['sam-carter'].assumed, []);
});

test('the model fills only what is still missing; the campaign cast and NPC profiles count as known', () => {
    const s = base();
    const { prompt } = peoplePrompt(s, ['jo-park', 'robin-hale'], { texts: ['Jo waves from the counter.'] });
    assert.match(prompt, /Jo Park\n  Nothing known yet/);
    assert.match(prompt, /Jo waves from the counter/);
    const got = parsePeople(s, ['jo-park', 'robin-hale'], 'Jo Park | 29 | nonbinary | they/them | vulva, breasts | Short, wiry, buzzed bleached hair.\nRobin | 17 | woman | she/her | vulva, breasts | -');
    assert.deepEqual(got['jo-park'], { age: 29, gender: 'nonbinary', pronouns: 'they/them', anatomy: ['vulva', 'breasts'], looks: 'Short, wiry, buzzed bleached hair.' });
    // Robin's 17 is refused (adults only); her looks were left as -.
    assert.deepEqual(got['robin-hale'], { gender: 'woman', pronouns: 'she/her', anatomy: ['vulva', 'breasts'] });
    // Cast values: a campaign character's age and pronouns are already known.
    s.cast = { picks: {}, values: { 'lead.age': 40, 'lead.pronouns': 'she' }, roles: [{ id: 'lead', char: 'robin-hale' }] };
    assert.deepEqual(identityOf(s, 'robin-hale'), { age: 40, gender: 'woman', pronouns: 'she/her', looks: null, from: { age: 'campaign', pronouns: 'campaign', gender: 'campaign' } });
    assert.ok(!peopleGaps(s, 'robin-hale').includes('age'));
});

test('a campaign update adds the In bed profiles it now writes to a chat that lacks them, keeping the chat\u2019s own (store)', async () => {
    const md = {};
    globalThis.SillyTavern = { getContext: () => ({ chatMetadata: md, chat: [], extensionSettings: {}, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'bed-refresh' }) };
    const store = await import('../src/store.js');
    const camp = extra => ({ format: CAMPAIGN_FORMAT, id: 'bed-refresh', title: 'B', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
        { op: 'char.add', name: 'Robin Hale' }, { op: 'char.add', name: 'Sam Carter', player: true }, ...extra] } });
    const old = camp([{ op: 'bed.profile', who: 'Sam Carter', speed: 'quick' }]);
    store.enable({ base: buildBase(old), campaign: old });
    await store.refreshCampaign({ ...camp([{ op: 'bed.profile', who: 'Robin Hale', speed: 'slow', multiple: true }, { op: 'bed.profile', who: 'Sam Carter', speed: 'average' }]), version: '1.0.1' });
    const s = store.current().state;
    assert.equal(s.bed.profiles['robin-hale'].speed, 'slow');
    assert.equal(s.bed.profiles['sam-carter'].speed, 'quick');
});
