// In bed (v0.85): sex profiles, arousal that builds from acts, climax control in the prompt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { bedPass, bedLines } from '../src/state/bed.js';

function base({ on = true, climax = 'mixed', discover = false } = {}) {
    const s = buildBase({
        format: CAMPAIGN_FORMAT, id: 'bed-test', title: 'B', version: '1.0.0',
        start: {
            time: '2026-10-05T21:00', ops: [
                { op: 'place.add', name: 'Bedroom' },
                { op: 'char.add', name: 'Sam Carter', player: true, location: 'Bedroom' },
                { op: 'char.add', name: 'Robin Hale', location: 'Bedroom' },
                { op: 'scene.set', location: 'Bedroom' },
                { op: 'meter.define', id: 'arousal', name: 'Arousal', private: true, min: 0, max: 100, bands: [{ atLeast: 0, text: '' }] },
                { op: 'meter.set', owner: 'Sam', meter: 'arousal', value: 0 },
                { op: 'meter.set', owner: 'Robin', meter: 'arousal', value: 0 },
                { op: 'anatomy.set', who: 'Sam', has: ['penis'] },
                { op: 'anatomy.set', who: 'Robin', has: ['vulva', 'breasts'] },
                { op: 'bed.profile', who: 'Robin', speed: 'average', comesFrom: ['cunnilingus', 'fingering'], fast: ['cunnilingus'],
                    moves: ['warm: kisses down her thighs first', 'worked: slow licks before her clit', 'close: flat of the tongue on her clit, slow'],
                    tells: ['close: goes quiet and grips the sheet'], noes: ['being rushed'], talk: 'low, bossy, short orders' },
                ...(on ? [{ op: 'bed.config', on: true, climax, discover }] : []),
            ],
        },
    });
    return s;
}
const ok = (s, op, src = 'user') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); return r; };
const spec = (id, family, contact, needs) => ({ act: { id, label: id, family, contact, needs } });
const oral = s => ok(s, { op: 'act.set', a: 'Sam', b: 'Robin', act: 'cunnilingus', spec: spec('cunnilingus', 'oral', 'oral', { b: ['vulva'] }), minutes: 60 });
const vaginal = s => ok(s, { op: 'act.set', a: 'Sam', b: 'Robin', act: 'vaginal', spec: spec('vaginal', 'penetration', 'intercourse', { a: ['penis'], b: ['vulva'] }), minutes: 600 });
const tick = (s, m) => { ok(s, { op: 'clock.advance', minutes: m }); bedPass(s); };
const a = (s, who) => s.meters[who].arousal;

test('arousal builds from the act, at the profile\'s pace; nothing without the pack', () => {
    const s = base();
    bedPass(s);
    oral(s);
    tick(s, 5);
    // Receiving oral 2.6/min, cunnilingus fast ×1.6: about 21 in five minutes.
    assert.ok(a(s, 'robin-hale') > 18 && a(s, 'robin-hale') < 24, String(a(s, 'robin-hale')));
    assert.ok(a(s, 'sam-carter') > 0 && a(s, 'sam-carter') < 5, 'giving oral is slow for the giver');
    const off = base({ on: false });
    bedPass(off); oral(off); tick(off, 5);
    assert.equal(a(off, 'robin-hale'), 0);
});

test('a skip counts at most twenty minutes, and without what makes her come she stops at close', () => {
    const s = base();
    bedPass(s);
    vaginal(s);
    tick(s, 40);
    assert.ok(a(s, 'robin-hale') <= 36.1, 'twenty minutes at most');
    tick(s, 20); tick(s, 20);
    assert.equal(a(s, 'robin-hale'), 89, 'penetration alone: close, never over');
    const t = bedLines(s, ['sam-carter', 'robin-hale']).join('\n');
    assert.match(t, /this alone won’t make Robin come: needs cunnilingus or fingering/);
    oral(s);
    tick(s, 5);
    assert.ok(a(s, 'robin-hale') > 89);
});

test('the prompt gives the band, the tells and one want at a time; the player\'s orgasm is theirs', () => {
    const s = base();
    bedPass(s);
    oral(s);
    ok(s, { op: 'meter.set', owner: 'Robin', meter: 'arousal', value: 82 });
    bedPass(s);
    const t = renderPrompt(s, { budget: 24000 }).text;
    assert.match(t, /nobody below "close" comes in this reply/);
    assert.match(t, /Robin Hale: close \(82\/100\); tells now: goes quiet and grips the sheet; what Robin wants next[^:]*: flat of the tongue on her clit, slow/);
    assert.match(t, /Robin in bed: never: being rushed\. in bed talks: low, bossy, short orders/);
    assert.match(t, /Sam Carter \(player\): [^\n]*whether and when Sam comes is the player’s call/);
    // Worked up: the first want, then the next one after a reply.
    const w = base();
    bedPass(w); oral(w);
    ok(w, { op: 'meter.set', owner: 'Robin', meter: 'arousal', value: 30 });
    bedPass(w);
    assert.equal(w.bed.current['robin-hale'], 'kisses down her thighs first');
    ok(w, { op: 'meter.set', owner: 'Robin', meter: 'arousal', value: 65 });
    bedPass(w);
    assert.equal(w.bed.current['robin-hale'], 'slow licks before her clit');
});

test('an orgasm is noticed; recovery holds a man back; climax modes change the rule', () => {
    const s = base();
    ok(s, { op: 'bed.profile', who: 'Sam', recovery: 20 });
    bedPass(s);
    oral(s);
    ok(s, { op: 'meter.set', owner: 'Sam', meter: 'arousal', value: 90 }); bedPass(s);
    ok(s, { op: 'meter.set', owner: 'Sam', meter: 'arousal', value: 15 }); bedPass(s);
    assert.ok(s.bed.came['sam-carter']);
    tick(s, 5);
    assert.equal(a(s, 'sam-carter'), 15, 'no build while recovering');
    assert.match(bedLines(s, ['sam-carter', 'robin-hale']).join('\n'), /needs about 15 more minutes/);
    const p = base({ climax: 'player' });
    bedPass(p); oral(p); tick(p, 5);
    assert.match(bedLines(p, ['sam-carter', 'robin-hale'])[0], /Nobody comes unless the player’s message makes them/);
});

test('discover mode marks what the prompt showed as found out; the tracker cannot set a profile', () => {
    const s = base({ discover: true });
    bedPass(s); oral(s);
    ok(s, { op: 'meter.set', owner: 'Robin', meter: 'arousal', value: 82 });
    bedPass(s);
    assert.deepEqual(s.bed.revealed['robin-hale'].sort(), ['being rushed', 'flat of the tongue on her clit, slow', 'goes quiet and grips the sheet', 'low, bossy, short orders'].sort());
    assert.equal(applyOp(s, { op: 'bed.profile', who: 'Robin', speed: 'quick' }, { src: 'model' }).ok, false);
    ok(s, { op: 'bed.reveal', who: 'Robin' });
    assert.ok(s.bed.revealed['robin-hale'].includes('kisses down her thighs first'));
});

test('the In bed pack switches it on with its options; profile fields from the panel accept blanks', async () => {
    const { withChatPacks } = await import('../src/packs.js');
    const { default: pack } = await import('../packs/in-bed.pack.json', { with: { type: 'json' } });
    const s = withChatPacks(base({ on: false }), { 'in-bed': { on: true, pack, options: { climax: 'player', discover: true } } }, (st, op) => applyOp(st, op, { src: 'campaign' }));
    assert.deepEqual(s.bed.config, { on: true, climax: 'player', discover: true });
    ok(s, { op: 'bed.profile', who: 'Robin', speed: ' Quick ' });
    assert.equal(s.bed.profiles['robin-hale'].speed, 'quick');
    ok(s, { op: 'bed.profile', who: 'Robin', speed: '', recovery: '' });
    assert.equal(s.bed.profiles['robin-hale'].speed, undefined);
});
