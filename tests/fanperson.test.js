import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { voiceLines } from '../src/state/voice.js';
import { cleanPerson, fanHistory, fanPerson, parsePerson, personOps, personPrompt, storyMentions } from '../src/state/fanperson.js';
import { writerPrompt } from '../src/state/fantext.js';
import { charId } from '../src/state/model.js';

const AUD = { discovery: 1000, reach: 0, halfLife: 12, followRate: 0.05, subRate: 0.02, buyRate: 0.02, churn: 0.2, variance: 0, subPriceCents: 1000 };
function world() {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'fp', title: 'FP', version: '1.0.0',
        start: { time: '2026-10-05T09:00', ops: [
            { op: 'place.add', name: 'Studio' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Studio' },
            { op: 'char.add', name: 'Robin Hale', location: 'Studio' },
            { op: 'account.add', id: 'biz', name: 'Business', cents: 0 },
            { op: 'outlet.add', name: 'Starlight', registered: true, handle: 'latenight', priceCents: 1500, payoutAccount: 'biz' },
            { op: 'audience.config', outlet: 'Starlight', ...AUD },
            { op: 'fans.config', outlet: 'Starlight', dmPerSubDay: 0, dmPerFollowerDay: 0, requestShare: 0, callShare: 0, tipShare: 0 },
        ] },
    });
}
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); return r; };
const ACTS = [{ id: 'vaginal', label: 'Vaginal sex' }, { id: 'blowjob', label: 'Blowjob' }, { id: 'anal', label: 'Anal sex' }];
const DRAFT = {
    name: 'Mara Lind', age: 19, gender: 'woman', pronouns: 'she/her', anatomy: ['vulva', 'breasts'],
    looks: 'Short, curvy, dark bob.', style: 'Band shirts.', job: 'Barista', about: 'Lives alone, night owl.',
    personality: 'eager, chatty, a bit pushy', manner: 'Talks fast, lowercase energy.', phrases: ['ok but'], never: ['"Indeed."'], examples: ['ok but you two are unreal'],
    stances: [{ what: 'Vaginal sex', act: 'vaginal', stance: 'loves' }, { what: 'Being filmed', act: null, stance: 'enjoys' }, { what: 'Anal sex', act: 'anal', stance: 'hard limit' }, { what: 'Choking', act: 'choking', stance: 'adores' }],
    bed: { speed: 'quick', comesFrom: ['vaginal', 'made-up'], fast: ['blowjob'], slow: [], multiple: true, recovery: 10, moves: ['warm: kisses first'], tells: ['close: swears'], likes: ['praise'], noes: ['spitting'], talk: 'Chatty.' },
};

test('v0.89: a drafted person is cleaned: an adult, known acts only, valid stances, no clashing name', () => {
    const p = parsePerson('```json\n' + JSON.stringify(DRAFT) + '\n```', { acts: ACTS, taken: ['Robin Hale'] });
    assert.equal(p.age, 21);
    assert.equal(p.stances.length, 3); // "adores" is no stance
    assert.equal(p.stances[0].act, 'vaginal');
    assert.equal(p.stances.find(x => x.what === 'Being filmed').act, null);
    assert.deepEqual(p.bed.comesFrom, ['vaginal']);
    assert.equal(cleanPerson({ ...DRAFT, name: 'Robin Hale' }, { acts: ACTS, taken: ['Robin Hale'] }).name.startsWith('Robin Hale '), true);
    assert.equal(cleanPerson({ ...DRAFT, name: 'Mara' }, { acts: ACTS }), null);
    assert.equal(parsePerson('no json here', { acts: ACTS }), null);
});

test('v0.89: the prompt reads the whole history with the fan; saving links the handle, hides them until they turn up', () => {
    const s = world();
    ok(s, { op: 'project.add', id: 'a', title: 'First', participants: ['Robin Hale', 'Sam Carter'] });
    ok(s, { op: 'project.release', project: 'a', outlet: 'Starlight' });
    const c = applyOp(s, { op: 'comment.add', user: 'marrow58', kind: 'request', text: 'do one where you talk to the camera' }, { src: 'user' }).id;
    ok(s, { op: 'comment.set', comment: c, reply: 'We will talk about it.', by: 'Robin' });
    ok(s, { op: 'fan.dm', to: c, text: 'What are you picturing?', by: 'Sam' });
    const o = s.outlets.starlight;
    assert.deepEqual(fanHistory(s, o, 'marrow58').map(h => h.who), ['marrow58', 'Robin', 'Sam']);
    const { prompt, systemPrompt } = personPrompt(s, o, 'marrow58', { acts: ACTS });
    assert.match(prompt, /- Sam \(private message\): What are you picturing\?/);
    assert.match(prompt, /vaginal \(Vaginal sex\)/);
    assert.match(systemPrompt, /age 21 or older/);

    const p = cleanPerson(DRAFT, { acts: ACTS });
    for (const op of personOps(o, 'marrow58', p)) ok(s, op);
    const id = charId(s, 'Mara Lind');
    assert.equal(fanPerson(s, o, 'MARROW58').id, id);
    assert.equal(charId(s, '@marrow58'), id);
    assert.equal(s.stances[id] && Object.keys(s.stances[id]).length, 3);
    assert.equal(s.bed.profiles[id].speed, 'quick');
    assert.equal(s.voices[id].manner, 'Talks fast, lowercase energy.');
    // Not met: the story sees a handle, not their voice or traits.
    const text = renderPrompt(s, { budget: 20000 }).text;
    assert.match(text, /Mara Lind: the fan "marrow58" on Starlight, not met in person yet/);
    assert.doesNotMatch(text, /eager, chatty/);
    assert.ok(!voiceLines(s).some(l => l.includes('Mara')));
    // Their fan messages are written in their voice.
    const x = { id: 'zz', at: s.clock.now, user: 'marrow58', kind: 'message', text: 'hi' };
    assert.match(writerPrompt(s, null, [{ o, x }]).prompt, /writes like this person: Talks fast/);
    // They turn up: now they are a character like any other.
    ok(s, { op: 'char.move', char: 'marrow58', to: 'Studio' }, 'model');
    assert.match(renderPrompt(s, { budget: 20000, recentText: 'Mara' }).text, /Mara Lind — Personality: in a word: eager, chatty/);
    assert.ok(voiceLines(s).some(l => l.includes('Mara')));
    // The tracker cannot make a fan a person.
    assert.equal(applyOp(s, { op: 'fan.person', outlet: 'Starlight', user: 'x', who: 'Robin' }, { src: 'model' }).ok, false);
});

test('v0.98.3: the draft reads how the story talks about the fan, and takes the gender the player picks', () => {
    const texts = [
        '"Nothing from kestrel yet," she says. "Get kestrel\'s reply if she\'s come back overnight."',
        'kestrel_m: "okay since you asked"',
        '*I show Robin my conversation with kestrel22 on Starlight*',
        'Nothing about anyone here.',
    ];
    const lines = storyMentions(texts, 'kestrel22');
    assert.equal(lines.length, 2);
    assert.match(lines[0], /if she's come back overnight/);
    assert.ok(!lines.some(l => /okay since you asked/.test(l)), 'another fan (kestrel_m) is not this one');
    const s = world();
    ok(s, { op: 'project.add', id: 'a', title: 'First', participants: ['Robin Hale', 'Sam Carter'] });
    ok(s, { op: 'project.release', project: 'a', outlet: 'Starlight' });
    applyOp(s, { op: 'comment.add', user: 'kestrel22', kind: 'praise', text: 'So good' }, { src: 'user' });
    const { prompt } = personPrompt(s, s.outlets.starlight, 'kestrel22', { acts: ACTS, mentions: lines, gender: 'woman' });
    assert.match(prompt, /How the story already talks about kestrel22 \(keep what these lines establish, above all whether the characters call them "she" or "he"\):\n- …/);
    assert.match(prompt, /This person is a woman \(she\/her\)\. Make them exactly that\./);
    assert.doesNotMatch(personPrompt(s, s.outlets.starlight, 'kestrel22', { acts: ACTS }).prompt, /This person is|How the story already/);
});
