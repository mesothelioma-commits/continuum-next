// The adult-narration pack: valid, rebuilt exactly by its script, and its notes follow stage and options.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkPack, packOptions, packText } from '../src/packs.js';
import { STAGES } from '../src/state/physical.js';
import { emptyState } from '../src/state/model.js';

const file = new URL('../packs/adult-narration.pack.json', import.meta.url);
const pack = JSON.parse(fs.readFileSync(file, 'utf8'));
const s = emptyState();
const run = (options, stage) => packText(s, { 'adult-narration': { on: true, options, pack } }, { stage });

test('the pack is a valid adult narration pack and its build script reproduces it', () => {
    assert.deepEqual(checkPack(pack), []);
    assert.equal(pack.kind, 'narration');
    assert.equal(pack.adult, true);
    const before = fs.readFileSync(file, 'utf8');
    execFileSync(process.execPath, [fileURLToPath(new URL('../packs/build-adult-narration.mjs', import.meta.url))]);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('defaults: sensual, frank, steady, light talk, explicit words, senses and aftercare; modules off', () => {
    assert.deepEqual(packOptions(pack), { tone: 'sensual', explicit: 'frank', pace: 'steady', talk: 'light', language: true, senses: true, aftercare: true, oral: false, anal: false, rough: false, praise: false, degrade: false, watched: false, fluids: false, banned: '', own: '' });
    const none = run({}, null);
    assert.equal(none.scene.lines.length, 0, 'no intimate scene, no scene notes');
    assert.match(none.notes.join('\n'), /Tone of sex scenes: sensual/);
    assert.match(none.notes.join('\n'), /explicitness: frank/);
    assert.ok(none.avoid.includes('her core') && none.avoid.includes('his length'));
});

test('each stage gets its own scene notes, and the engine\u2019s generic sex line is replaced from foreplay to climax', () => {
    const want = { flirting: /heat is building/, foreplay: /Foreplay: undress/, sex: /Sex: keep the position/, close: /Someone is close/, climax: /Orgasm: write it in full/, afterglow: /Afterglow: stay in the moment/ };
    for (const st of STAGES) {
        const r = run({}, st);
        assert.match(r.scene.lines.join('\n'), want[st], st);
        assert.equal(r.scene.replaceIntimate, ['foreplay', 'sex', 'close', 'climax'].includes(st), st);
    }
    assert.equal(run({ aftercare: false }, 'afterglow').scene.lines.length, 0);
});

test('options change what is said: pace, talk, tone, modules, banned words, own lines', () => {
    assert.equal(run({ pace: 'slow' }, 'sex').scene.words, 450);
    assert.match(run({ pace: 'fast' }, 'sex').scene.lines.join(), /several beats/);
    assert.match(run({ talk: 'heavy' }, 'sex').scene.lines.join(), /Dirty talk: heavy/);
    assert.match(run({ talk: 'off' }, 'sex').scene.lines.join(), /little or none/);
    assert.doesNotMatch(run({ talk: 'heavy' }, 'flirting').scene.lines.join(), /Dirty talk/, 'talk notes wait for the bedroom');
    assert.match(run({ tone: 'raw', explicit: 'graphic' }, null).notes.join(), /raw and porny[^]*explicitness: graphic/);
    const all = { oral: true, anal: true, rough: true, praise: true, degrade: true, watched: true, fluids: true };
    const sex = run(all, 'sex').scene.lines.join('\n');
    for (const re of [/^Oral/m, /^Anal/m, /^Rougher sex/m, /^Praise/m, /^Degradation talk/m, /^Being watched/m, /^Fluids/m]) assert.match(sex, re);
    assert.ok(sex.length < 3500, `everything on still fits: ${sex.length} chars`);
    assert.doesNotMatch(run({}, 'sex').scene.lines.join(), /^Oral|^Anal/m);
    assert.equal(run({ language: false }, null).avoid.length, 0);
    assert.deepEqual(run({ language: false, banned: 'moist, ministrations' }, null).avoid, ['moist', 'ministrations']);
    assert.match(run({ own: 'Keep the lights low.' }, null).notes.join(), /Keep the lights low\./);
});

test('the pack names no people or places and does not assume anyone\u2019s gender in its rules', () => {
    // The banned-word list names the euphemisms it bans; the notes themselves stay neutral.
    const notes = [...pack.rules.map(r => r.note ?? ''), pack.extractionNotes, pack.describe].join('\n');
    assert.doesNotMatch(notes, /\b(he|she|him|her|his|hers|himself|herself)\b/i);
});

// ---------- v1.1: the catalog of acts, positions and modifiers ----------
import { anticipateAct, resolveActs } from '../src/packs.js';
import { applyOp } from '../src/state/ops.js';
import { physicalLines } from '../src/state/physical.js';

test('the catalog: every entry narrates without assuming a gender, and no phrase belongs to two entries', () => {
    assert.ok(pack.acts.length >= 20 && pack.positions.length >= 40 && pack.mods.length >= 15);
    for (const list of ['acts', 'positions', 'mods']) {
        const seen = new Map();
        for (const e of pack[list]) {
            assert.ok(e.narrate, `${e.id} narrates`);
            assert.doesNotMatch(e.narrate, /\b(he|she|him|her|his|hers|himself|herself)\b/i, e.id);
            for (const w of [e.id.replace(/-/g, ' '), e.label, ...(e.words ?? [])].map(x => x.toLowerCase())) {
                assert.ok(!seen.has(w) || seen.get(w) === e.id, `"${w}" is in ${seen.get(w)} and ${e.id}`);
                seen.set(w, e.id);
            }
        }
    }
    const ex = run({}, null).extractionNotes;
    assert.match(ex, /Acts: vaginal, anal, pegging, blowjob/);
    assert.match(ex, /Positions: missionary, .*reverse-cowgirl/);
    assert.ok(ex.length < 3500, `tracker notes stay short: ${ex.length}`);
});

function couple() {
    const st = emptyState();
    st.clock.now = '2026-10-05T23:00:00';
    const go = op => { const r = applyOp(st, op, { src: 'user', limits: { maxAdvanceMinutes: 1e9 } }); assert.ok(r.ok, `${op.op}: ${r.reason}`); };
    go({ op: 'place.add', name: 'Bedroom', kind: 'room' });
    go({ op: 'char.add', name: 'Robin Hale', location: 'Bedroom' });
    go({ op: 'char.add', name: 'Sam Carter', player: true, location: 'Bedroom' });
    go({ op: 'scene.set', location: 'Bedroom' });
    go({ op: 'body.set', who: 'Sam', field: 'erectLength', value: 6, unit: 'in' });
    go({ op: 'fact.add', text: 'Robin Hale — Genitals: shaved vulva.', about: 'Robin', tags: ['body'], knownBy: ['Robin'] });
    go({ op: 'fact.add', text: 'Robin Hale — Bust: full breasts.', about: 'Robin', tags: ['body'], knownBy: ['Robin'] });
    return { st, go };
}
const cp = { 'adult-narration': { on: true, options: {}, pack } };
const set = o => resolveActs([{ op: 'act.set', ...o }], cp).ops[0];

test('real messages: the act, position and place come through with the right roles', () => {
    const { st, go } = couple();
    const see = msg => { const x = anticipateAct(st, cp, msg); return x && [x.act ?? '-', x.position?.id ?? '-', x.a.split('-')[0], ...x.mods.map(m => m.id)].join(' '); };
    // Cold start: an act named outright.
    assert.equal(see('*Robin drops to her knees and sucks my cock*'), 'blowjob kneeling-oral robin');
    assert.equal(see('*I push her back on the bed and eat her out*'), 'cunnilingus - sam bed');
    go(set({ a: 'Sam', b: 'Robin', act: 'vaginal', position: 'missionary' }));
    assert.equal(see('*I flip her onto her stomach*'), 'vaginal prone-bone sam');
    assert.equal(see('*She climbs on top of me and rides me slowly*'), 'vaginal cowgirl sam');
    assert.equal(see('*she turns around into reverse cowgirl*'), 'vaginal reverse-cowgirl sam');
    assert.equal(see('*I pull out, bend her over the kitchen counter and push back in*'), 'vaginal bent-over sam counter');
    assert.equal(see('*I pick her up and fuck her against the wall*'), 'vaginal lifted sam wall');
    assert.equal(see('*I put her legs on my shoulders*'), 'vaginal legs-on-shoulders sam');
    assert.equal(see('*She sits on my face*'), null, 'face-sitting does not fit the sex they are having');
    go({ op: 'act.end', a: 'Sam', b: 'Robin' });
    go({ op: 'contact.set', a: 'Sam', b: 'Robin', kind: 'kiss' });
    assert.equal(see('*She climbs up and sits on my face*'), '- facesitting sam', 'a position alone once they are intimate: Sam has the mouth');
});

test('everyday messages start nothing', () => {
    const { st } = couple();
    for (const msg of [
        '*I ride my bike to work and grind some coffee when I get there*',
        '*We sit on the couch and watch a movie*',
        '"My grandma was a missionary in Peru."',
        '*I put my phone on the bed and get on my knees to look for the charger*',
        '"Want to try sixty-nine tonight?"',
        '*I bought lube and condoms at the pharmacy*',
        '*She comes up from behind and covers my eyes*',
    ]) assert.equal(anticipateAct(st, cp, msg), null, msg);
});

test('the scene note with an act stays a readable size', () => {
    const { st, go } = couple();
    go(set({ a: 'Sam', b: 'Robin', act: 'vaginal', position: 'reverse-cowgirl', mods: ['couch', 'mirror'] }));
    assert.ok(physicalLines(st).presence.some(l => /Doing: Sam \(penetrating\) and Robin \(receiving\): Vaginal sex, Reverse cowgirl; On the couch, In front of a mirror/.test(l)));
    const all = { oral: true, anal: true, rough: true, praise: true, degrade: true, watched: true, fluids: true };
    const lines = packText(st, { 'adult-narration': { on: true, options: all, pack } }, { stage: 'sex' }).scene.lines;
    const now = lines.find(l => l.startsWith('Right now'));
    assert.match(now, /Robin straddles Sam facing Sam\u2019s feet/);
    assert.match(now, /Sam\u2019s cock in Robin\u2019s pussy/);
    assert.match(now, /cushions sliding/);
    assert.ok(lines.join('\n').length < 4500, `${lines.join('\n').length} chars`);
});
