import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { derive, messageKey } from '../src/state/history.js';
import { renderPrompt } from '../src/render.js';
import { applyOp } from '../src/state/ops.js';
import { runRules, test as cond, fill } from '../src/rules.js';

const camp = rules => ({
    format: CAMPAIGN_FORMAT, id: 'rules-test', title: 'R', version: '1.0.0',
    start: {
        time: '2026-10-05T09:00', ops: [
            { op: 'place.add', name: 'Flat' }, { op: 'place.add', name: 'Kitchen', parent: 'Flat' }, { op: 'place.add', name: 'Lounge', parent: 'Flat' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Lounge' },
            { op: 'char.add', name: 'Robin Hale', location: 'Lounge' },
            { op: 'item.add', name: 'Navy robe', kind: 'garment', wornBy: 'Robin' },
            { op: 'meter.define', id: 'alcohol', name: 'Alcohol', max: 20 },
            { op: 'account.add', name: 'Checking', cents: 25000 },
            { op: 'debt.set', debt: 'Rent', cents: 250000, due: '2026-10-05T12:00' },
        ],
    },
    rules,
});

const turnChat = (...opLists) => {
    const chat = [], turns = {};
    opLists.forEach((ops, i) => {
        const m = { is_user: false, name: 'Robin', mes: `m${i}` };
        chat.push(m);
        turns[messageKey(m)] = { ops: ops.map(o => ({ ...o, src: 'model' })) };
    });
    return { chat, turns };
};

test('wildcard notes apply per character and show in the prompt', () => {
    const s = buildBase(camp([{ id: 'drunk', when: { meter: 'alcohol', owner: '*', atLeast: 5 }, note: '{{ownerName}} is too drunk for new agreements.' }]));
    applyOp(s, { op: 'meter.set', owner: 'Robin', meter: 'alcohol', value: 6 });
    const t = renderPrompt(s).text;
    assert.match(t, /Current conditions:\n- Robin Hale is too drunk/);
    assert.doesNotMatch(t, /Sam Carter is too drunk/);
});

test('then-ops fire once on the rising edge, and swiping the cause away undoes them', () => {
    const base = buildBase(camp([{ id: 'late-rent', when: { debt: 'Rent', overdue: true }, then: [{ op: 'thread.add', title: 'Rent is overdue' }, { op: 'event.add', title: 'Late fee', at: '{{now+1d}}' }] }]));
    assert.equal(Object.keys(base.threads).length, 0);
    const { chat, turns } = turnChat([{ op: 'clock.advance', minutes: 60 }], [{ op: 'clock.advance', minutes: 180 }], [{ op: 'clock.advance', minutes: 30 }]);
    const d = derive(base, chat, turns);
    assert.equal(Object.values(d.state.threads).filter(t => t.title === 'Rent is overdue').length, 1, 'fired exactly once');
    assert.equal(d.state.schedule['late-fee'].at, '2026-10-06T13:00:00');
    const before = derive(base, chat.slice(0, 1), turns);
    assert.equal(Object.keys(before.state.threads).length, 0, 'not fired before the cause');
});

test('repeat rules fire again after the condition clears', () => {
    const base = buildBase(camp([{ id: 'tipsy', repeat: true, when: { meter: 'alcohol', owner: 'Robin', atLeast: 2 }, then: [{ op: 'memory.add', text: 'Robin got tipsy at {{now}}' }] }]));
    const { chat, turns } = turnChat(
        [{ op: 'meter.add', owner: 'Robin', meter: 'alcohol', delta: 3 }],
        [{ op: 'meter.add', owner: 'Robin', meter: 'alcohol', delta: -3 }, { op: 'clock.advance', minutes: 60 }],
        [{ op: 'meter.add', owner: 'Robin', meter: 'alcohol', delta: 3 }]);
    assert.equal(derive(base, chat, turns).state.memories.length, 2);
});

test('conditions: location, company, clothing, time of day, money, combinators', () => {
    const s = buildBase(camp([]));
    assert.equal(cond(s, { char: 'Robin', at: 'Flat', with: 'Sam' }), true);
    assert.equal(cond(s, { char: 'Robin', wearing: 'robe' }), true);
    assert.equal(cond(s, { char: 'Robin', wearingNothing: true }), false);
    assert.equal(cond(s, { hour: { from: 22, to: 6 } }), false);
    assert.equal(cond(s, { all: [{ account: 'Checking', below: 30000 }, { not: { debt: 'Rent', overdue: true } }] }), true);
    applyOp(s, { op: 'char.move', char: 'Robin', to: 'Kitchen' });
    assert.equal(cond(s, { char: 'Robin', with: 'Sam' }), false);
    assert.equal(cond(s, { char: 'Nobody', at: 'Flat' }), false, 'unknown names are false, not errors');
    assert.equal(fill('{{now+90m}}', s), '2026-10-05T10:30:00');
});

test('bad rules are rejected at import', () => {
    assert.throws(() => buildBase(camp([{ id: 'xx', when: { meter: 'alcohol' } }])), /needs "then" or "note"/);
    assert.throws(() => buildBase(camp([{ id: 'xx', when: { after: '2026-01-01T00:00' }, then: [{ op: 'char.move', char: 'Ghost', to: 'Lounge' }] }])), /Unknown character/);
});

test('rule.set disables a rule by hand but not from the model', () => {
    const s = buildBase(camp([{ id: 'nn', when: { after: '2026-01-01T00:00' }, note: 'always' }]));
    assert.equal(applyOp(s, { op: 'rule.set', rule: 'nn', enabled: false }, { src: 'model' }).ok, false);
    assert.equal(applyOp(s, { op: 'rule.set', rule: 'nn', enabled: false }).ok, true);
    assert.doesNotMatch(renderPrompt(s).text, /always/);
});

test('debt due-soon window and lookup by title', () => {
    const s = buildBase(camp([]));
    assert.equal(cond(s, { debt: 'Rent', dueWithinHours: 2 }), false);
    assert.equal(cond(s, { debt: 'Rent', dueWithinHours: 4 }), true);
    applyOp(s, { op: 'thread.add', title: 'Find work' });
    assert.equal(applyOp(s, { op: 'thread.set', thread: 'Find work', status: 'done' }).ok, true);
    assert.equal(cond(s, { thread: 'Find work', status: 'done' }), true);
});
