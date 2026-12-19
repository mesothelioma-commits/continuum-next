import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { test as cond } from '../src/rules.js';
import { cycleDay } from '../src/state/body.js';

function base(extra = {}) {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'body-test', title: 'B', version: '1.0.0',
        start: {
            time: '2026-10-05T09:00', ops: [
                { op: 'place.add', name: 'Bedroom' },
                { op: 'char.add', name: 'Sam Carter', player: true, location: 'Bedroom' },
                { op: 'char.add', name: 'Robin Hale', location: 'Bedroom' },
                { op: 'scene.set', location: 'Bedroom' },
                { op: 'item.add', name: 'Bed sheets', at: 'Bedroom' },
                { op: 'meter.define', id: 'arousal', name: 'Arousal', private: true, decayPerHour: 30, bands: [{ atLeast: 0, text: '' }, { atLeast: 40, text: 'aroused' }, { atLeast: 75, text: 'very aroused' }] },
                { op: 'meter.define', id: 'recovery', name: 'Recovery', decayPerHour: 90, bands: [{ atLeast: 0, text: '' }, { atLeast: 1, text: 'recovering after orgasm (cannot get hard again yet)' }] },
                { op: 'meter.define', id: 'bladder', name: 'Bladder', rest: 100, decayPerHour: 10, bands: [{ atLeast: 0, text: '' }, { atLeast: 60, text: 'needs to pee' }] },
                { op: 'meter.set', owner: 'Robin', meter: 'bladder', value: 0 },
                { op: 'cycle.set', id: 'robin-cycle', owner: 'Robin', name: 'Menstrual cycle', length: 28, day1: '2026-10-01T00:00', phases: [{ from: 1, to: 5, name: 'period', text: 'on her period' }, { from: 14, to: 14, name: 'ovulation', text: '' }] },
                { op: 'trait.set', who: 'Robin', group: 'Personality', name: 'playfulness', value: 'High' },
                { op: 'trait.set', who: 'Sam', group: 'Body', name: 'semen volume', value: 'about 10 ml' },
                { op: 'trait.set', who: 'Sam', group: 'Personality', name: 'humor', value: 'High', shared: true },
            ],
        },
        macros: [
            { id: 'orgasm', describe: 'someone climaxes', ops: [{ op: 'meter.set', owner: '{{who}}', meter: 'arousal', value: 10 }, { op: 'meter.set', owner: '{{who}}', meter: 'recovery', value: 100 }] },
            { id: 'ejaculate', describe: 'he ejaculates somewhere', params: ['on'], ops: [{ op: 'mark.add', on: '{{on}}', what: 'semen', where: '{{where}}' }, { op: 'meter.set', owner: '{{who}}', meter: 'recovery', value: 100 }] },
            { id: 'pee', describe: 'uses the bathroom', ops: [{ op: 'meter.set', owner: '{{who}}', meter: 'bladder', value: 0 }] },
            { id: 'shower', describe: 'showers', ops: [{ op: 'mark.clear', on: '{{who}}', by: 'wash' }] },
        ],
        ...extra,
    });
}
const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); return r; };

test('marks stay until washed; things get marks too; expiring marks fade', () => {
    const s = base();
    ok(s, { op: 'macro', id: 'ejaculate', who: 'Sam', on: 'Robin', where: 'stomach' });
    ok(s, { op: 'mark.add', on: 'Bed sheets', what: 'wet spot', clearedBy: ['change', 'wash'] });
    ok(s, { op: 'mark.add', on: 'Robin', what: 'flushed skin', where: 'chest', hours: 0.5 });
    let t = renderPrompt(s).text;
    assert.match(t, /Robin Hale: .*on body: semen \(stomach\); flushed skin \(chest\)/);
    assert.match(t, /Marks on things here:\n- Bed sheets: wet spot/);
    assert.equal(cond(s, { mark: 'semen', on: 'Robin' }), true);
    ok(s, { op: 'clock.advance', minutes: 40 });
    assert.doesNotMatch(renderPrompt(s).text, /flushed skin/);
    ok(s, { op: 'macro', id: 'shower', who: 'Robin' });
    assert.doesNotMatch(renderPrompt(s).text, /semen \(stomach\)/);
    assert.match(renderPrompt(s).text, /wet spot/, 'a shower does not clean the sheets');
});

test('macros: recovery after orgasm decays; unknown or bad happenings are rejected', () => {
    const s = base();
    ok(s, { op: 'macro', id: 'orgasm', who: 'Sam' });
    assert.match(renderPrompt(s).text, /Sam Carter \(player\): .*recovering after orgasm/);
    ok(s, { op: 'clock.advance', minutes: 70 });
    assert.doesNotMatch(renderPrompt(s).text, /recovering after orgasm/);
    assert.equal(applyOp(s, { op: 'macro', id: 'nope', who: 'Sam' }, { src: 'model' }).ok, false);
    assert.equal(applyOp(s, { op: 'macro', id: 'ejaculate', who: 'Sam' }, { src: 'model' }).ok, false, 'needs "on"');
    assert.equal(applyOp(s, { op: 'macro', id: 'pee', who: 'Sam', x: '{{now}}' }, { src: 'model' }).ok, false);
});

test('private meters and traits: shown for AI characters, hidden for the player unless shared', () => {
    const s = base();
    ok(s, { op: 'meter.set', owner: 'Robin', meter: 'arousal', value: 80 });
    ok(s, { op: 'meter.set', owner: 'Sam', meter: 'arousal', value: 80 });
    const t = renderPrompt(s).text;
    assert.match(t, /Robin Hale: .*very aroused/);
    assert.doesNotMatch(t.split('\n').find(l => l.startsWith('- Sam Carter')), /aroused/);
    assert.match(t, /Robin Hale — Personality: playfulness: High/);
    assert.match(t, /Sam Carter — Personality: humor: High/);
    assert.doesNotMatch(t, /semen volume/);
});

test('bladder fills with time; cycle day and phase follow the clock', () => {
    const s = base();
    assert.equal(cycleDay(s, s.cycles['robin-cycle']), 5);
    assert.match(renderPrompt(s).text, /Robin Hale: .*on her period/);
    assert.equal(cond(s, { cycle: 'robin-cycle', phase: 'period' }), true);
    ok(s, { op: 'clock.advance', minutes: 7 * 60 });
    assert.match(renderPrompt(s).text, /needs to pee/);
    ok(s, { op: 'macro', id: 'pee', who: 'Robin' });
    assert.doesNotMatch(renderPrompt(s).text, /needs to pee/);
    ok(s, { op: 'clock.set', time: '2026-10-07T09:00' }, 'user');
    assert.doesNotMatch(renderPrompt(s).text, /on her period/, 'day 7');
    ok(s, { op: 'cycle.start', cycle: 'robin-cycle' });
    assert.equal(cycleDay(s, s.cycles['robin-cycle']), 1);
    assert.equal(applyOp(s, { op: 'cycle.set', cycle: 'robin-cycle', day1: null }, { src: 'model' }).ok, false);
});

test('campaign validation rejects bad macros', () => {
    assert.throws(() => base({ macros: [{ id: 'x', ops: [] }] }), /macros\[0\]/);
});

test('happening without optional fields; marks on untracked objects land on the room', () => {
    const s = base();
    ok(s, { op: 'macro', id: 'ejaculate', who: 'Sam', on: 'the couch' });
    const t = renderPrompt(s).text;
    assert.match(t, /Marks on things here:\n- Bedroom: semen \(the couch\)/);
    assert.doesNotMatch(t, /\{\{/);
});

test('keyed traits appear only when their trigger words come up', () => {
    const s = base();
    ok(s, { op: 'trait.set', who: 'Robin', group: 'Body', name: 'squirting', value: 'often', keys: ['wet', 'orgasm'] }, 'user');
    assert.doesNotMatch(renderPrompt(s, { recentText: 'Want some coffee?' }).text, /squirting/);
    assert.match(renderPrompt(s, { recentText: 'She is so wet.' }).text, /Robin Hale — Body: squirting: often/);
});
