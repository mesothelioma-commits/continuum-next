// Substances (v0.72): onset, clearing, after-effects, tolerance, mixes, profiles and the tracker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, MODEL_OPS } from '../src/state/ops.js';
import { buildBase } from '../src/campaign.js';
import { renderPrompt } from '../src/render.js';
import { screen } from '../src/extract.js';

const M = { src: 'model', limits: { maxAdvanceMinutes: 1e9 } };
const U = { src: 'user', limits: { maxAdvanceMinutes: 1e9 } };
const DRINK = {
    op: 'substance.define', id: 'booze', name: 'Booze', unit: 'drinks', max: 20, clearPerHour: 1,
    bands: [{ atLeast: 0.5, text: 'tipsy' }, { atLeast: 3, text: 'buzzed' }, { atLeast: 5, text: 'drunk' }],
    forms: [{ id: 'pint', name: 'Pint', amount: 1, effects: { bladder: 20 } }, { id: 'double', name: 'Double', amount: 2 }],
    after: [{ peakAtLeast: 3, hours: 6, text: 'hungover: dry mouth, light hurts' }, { peakAtLeast: 8, hours: 12, text: 'badly hungover' }],
    tolerance: { perUse: 0.1, max: 1, fadeDays: 7, text: 'a regular: it takes more to show' },
    mixes: [{ with: 'herb', text: 'crossfaded: the room tilts' }],
};
const HERB = {
    op: 'substance.define', id: 'herb', name: 'Herb', unit: 'hits', max: 12, halfLifeMin: 90,
    bands: [{ atLeast: 0.5, text: 'a little high' }, { atLeast: 2, text: 'high' }],
    forms: [{ id: 'puff', name: 'Puff', amount: 0.5 }, { id: 'gummy', name: 'Gummy', amount: 3, onsetMin: 60 }],
};
function story() {
    return buildBase({
        format: 'continuum-next/campaign@1', id: 'sub-test', title: 'Sub test', version: '1.0.0',
        start: { time: '2026-10-05T20:00:00', ops: [
            { op: 'place.add', name: 'Harbor View', kind: 'room' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
            { op: 'char.add', name: 'Robin Hale', location: 'Harbor View' },
            { op: 'scene.set', location: 'Harbor View' },
            { op: 'meter.define', id: 'bladder', name: 'Bladder', min: 0, max: 100 },
            DRINK, HERB,
            { op: 'substance.profile', who: 'Robin Hale', substance: 'booze', text: 'gets loud and hugs everyone' },
        ] },
    });
}
const lvl = (s, id) => s.meters['robin-hale']?.[id];
const wait = (s, minutes) => assert.ok(applyOp(s, { op: 'clock.advance', minutes }, U).ok);

test('a drink counts at once, wears off at its steady rate, and sets off its side effects (0.72.0)', () => {
    const s = story();
    assert.ok(applyOp(s, { op: 'substance.use', who: 'Robin Hale', form: 'pint', count: 3 }, M).ok);
    assert.equal(lvl(s, 'booze'), 3);
    assert.equal(lvl(s, 'bladder'), 60);
    wait(s, 60);
    assert.equal(lvl(s, 'booze'), 2);
    assert.ok(applyOp(s, { op: 'substance.use', who: 'Robin', substance: 'booze', form: 'Double' }, M).ok);
    assert.equal(lvl(s, 'booze'), 4);
});

test('an edible comes on over its onset time; a half-life clears it gradually (0.72.0)', () => {
    const s = story();
    assert.ok(applyOp(s, { op: 'substance.use', who: 'Robin Hale', form: 'gummy' }, M).ok);
    assert.equal(lvl(s, 'herb') ?? 0, 0, 'nothing yet');
    const p = renderPrompt(s, { budget: 20000, recentText: '' }).text;
    assert.match(p, /still coming on \(Gummy taken at/);
    wait(s, 30);
    assert.ok(lvl(s, 'herb') > 1 && lvl(s, 'herb') < 2, `half on, less what cleared: ${lvl(s, 'herb')}`);
    wait(s, 30);
    const peak = lvl(s, 'herb');
    assert.ok(peak > 2 && peak < 3, `fully on: ${peak}`);
    wait(s, 90);
    assert.ok(Math.abs(lvl(s, 'herb') - peak / 2) < 0.05, 'half gone after one half-life');
});

test('a hangover follows a heavy night, sized by the peak, and ends on time (0.72.0)', () => {
    const s = story();
    applyOp(s, { op: 'substance.use', who: 'Robin Hale', form: 'double', count: 3 }, M);
    wait(s, 7 * 60);
    assert.equal(lvl(s, 'booze'), 0);
    const r = s.intake['robin-hale'].booze;
    assert.equal(r.after.text, 'hungover: dry mouth, light hurts');
    assert.match(renderPrompt(s, { budget: 20000, recentText: '' }).text, /hungover: dry mouth/);
    wait(s, 6 * 60);
    assert.equal(s.intake['robin-hale'].booze.after, undefined);
    // A light night leaves nothing.
    applyOp(s, { op: 'substance.use', who: 'Robin Hale', form: 'pint' }, M);
    wait(s, 120);
    assert.equal(s.intake['robin-hale'].booze.after, undefined);
});

test('tolerance from earlier use shifts how a level feels, and fades with a break (0.72.0, 0.74.0)', () => {
    const s = story();
    applyOp(s, { op: 'substance.use', who: 'Robin Hale', form: 'pint', count: 5 }, M);
    assert.equal(s.intake['robin-hale'].booze.tol, 0, 'tonight\u2019s drinks do not soften tonight');
    assert.match(renderPrompt(s, { budget: 20000, recentText: '' }).text, /drunk \(about 5 drinks/);
    wait(s, 6 * 60);
    assert.equal(s.intake['robin-hale'].booze.tol, 0.5);
    applyOp(s, { op: 'substance.use', who: 'Robin Hale', form: 'pint', count: 5 }, M);
    // 5 drinks with tolerance 0.5 feels like 3.3: buzzed, not drunk.
    const p = renderPrompt(s, { budget: 20000, recentText: '' }).text;
    assert.match(p, /buzzed \(about 5 drinks of booze in them\)/);
    assert.match(p, /a regular: it takes more to show/);
    assert.match(p, /how Robin is on it: gets loud and hugs everyone/);
    wait(s, 7 * 24 * 60);
    assert.ok(Math.abs(s.intake['robin-hale'].booze.tol - 0.5) < 0.02, `the second night\u2019s gain arrived, then a week halved it: ${s.intake['robin-hale'].booze.tol}`);
});

test('two substances on at once get their mix line; a level set by hand also clears (0.72.0)', () => {
    const s = story();
    applyOp(s, { op: 'substance.use', who: 'Robin Hale', form: 'pint', count: 2 }, M);
    applyOp(s, { op: 'substance.use', who: 'Robin Hale', form: 'puff', count: 4 }, M);
    assert.match(renderPrompt(s, { budget: 20000, recentText: '' }).text, /Robin, booze with herb: crossfaded: the room tilts/);
    applyOp(s, { op: 'meter.set', owner: 'Sam Carter', meter: 'booze', value: 2 }, U);
    wait(s, 60);
    assert.equal(s.meters['sam-carter'].booze, 1);
});

test('definitions and corrections are not the tracker\'s; bad uses change nothing (0.72.0)', () => {
    const s = story();
    assert.ok(MODEL_OPS.has('substance.use'));
    for (const op of ['substance.define', 'substance.set', 'substance.profile']) assert.ok(!MODEL_OPS.has(op));
    const before = JSON.stringify(s);
    assert.match(applyOp(s, { op: 'substance.use', who: 'Robin Hale', form: 'bottle' }, M).reason, /Unknown form "bottle"/);
    assert.match(applyOp(s, { op: 'substance.define', ...HERB, id: 'x' }, M).reason, /defined by a pack|not allowed from automatic tracking/);
    assert.match(applyOp(s, { ...HERB, id: 'bad', halfLifeMin: undefined }, U).reason, /clearPerHour .* or halfLifeMin/);
    assert.equal(JSON.stringify(s), before);
    assert.ok(applyOp(s, { op: 'substance.set', who: 'Robin Hale', substance: 'booze', level: 6, tolerance: 0 }, U).ok);
    assert.match(renderPrompt(s, { budget: 20000, recentText: '' }).text, /drunk \(about 6 drinks/);
});

test('the tracker is told the forms, and a use a button recorded is not counted again (0.72.0)', async () => {
    const s = story();
    const { trackerPromptFor } = await import('../src/extract.js').then(m => ({ trackerPromptFor: m.buildExtractionPrompt ?? m.extractionPrompt }));
    if (trackerPromptFor) {
        const p = JSON.stringify(trackerPromptFor(s, [{ is_user: true, mes: 'I pour us a pint.' }]) ?? '');
        assert.match(p, /Substances \(forms, and how much each counts\): booze \(pint, double = 2\)/);
    }
    const already = [{ op: 'substance.use', who: 'Sam Carter', form: 'pint' }];
    const { keep } = screen([{ op: 'substance.use', who: 'Sam Carter', form: 'pint' }, { op: 'substance.use', who: 'Robin Hale', form: 'pint' }], { already, state: s });
    assert.deepEqual(keep.filter(o => o.op === 'substance.use').map(o => o.who), ['Robin Hale']);
});

test('a campaign sets tolerance, last use and how someone is on it before a pack defines the substance (0.75.1)', () => {
    const s = buildBase({
        format: 'continuum-next/campaign@1', id: 'early', title: 'Early', version: '1.0.0',
        start: { time: '2026-10-05T20:00:00', ops: [
            { op: 'place.add', name: 'Harbor View', kind: 'room' },
            { op: 'char.add', name: 'Robin Hale', location: 'Harbor View' },
            { op: 'scene.set', location: 'Harbor View' },
            { op: 'substance.set', who: 'Robin Hale', substance: 'herb', tolerance: 1, lastUse: 'now' },
            { op: 'substance.profile', who: 'Robin Hale', substance: 'herb', text: 'goes quiet and smiley' },
        ] },
    });
    assert.equal(s.intake['robin-hale'].herb.tol, 1);
    assert.equal(s.intake['robin-hale'].herb.lastUse, '2026-10-05T20:00:00');
    assert.match(applyOp(s, { op: 'substance.set', who: 'Robin Hale', substance: 'herb', level: 2 }, U).reason, /Unknown substance "herb"/);
    applyOp(s, HERB, U);
    applyOp(s, { op: 'substance.use', who: 'Robin Hale', form: 'puff', count: 4 }, M);
    const p = renderPrompt(s, { budget: 20000, recentText: '' }).text;
    assert.match(p, /Robin, herb: a little high/, 'tolerance 1 halves 2 hits');
    assert.match(p, /how Robin is on it: goes quiet and smiley/);
});
