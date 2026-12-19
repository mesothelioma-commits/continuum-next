import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { renderPrompt } from '../src/render.js';
import { buildExtractionPrompt } from '../src/extract.js';
import { encounterPass } from '../src/state/encounters.js';

const POOL = {
    first: ['Jordan', 'Avery', 'Quinn'], last: ['Vale', 'Marsh', 'Reyes'],
    looks: ['short dark hair, freckles'], styles: ['black slip dress'], manners: ['Dry, quick to laugh'],
    reasons: ['Out after a long week.'], jobs: ['a sound engineer'],
    interests: ['being watched', 'teasing', 'long kisses', 'praise'], limits: ['wants condoms with men'],
};
// Monday, October 5, 2026, 8 PM
function base(chance = 1, extra = {}) {
    return buildBase({
        format: CAMPAIGN_FORMAT, id: 'enc', title: 'E', version: '1.0.0',
        start: { time: '2026-10-05T20:00', ops: [
            { op: 'place.add', name: 'Apartment' },
            { op: 'place.add', name: 'Harbor Row' },
            { op: 'place.add', name: 'Brass Rail', parent: 'Harbor Row', kind: 'bar', hours: '16–01' },
            { op: 'char.add', name: 'Sam Carter', player: true, location: 'Apartment' },
            { op: 'char.add', name: 'Robin Hale', location: 'Apartment' },
            { op: 'scene.set', location: 'Apartment' },
            { op: 'encounter.config', id: 'bar-night', kinds: ['bar', 'club'], chance, needs: ['Robin'], ages: [24, 30],
              drawnTo: [{ who: 'Robin', from: 0 }, { who: 'Sam', from: 60 }], pool: POOL, note: 'Robin and Sam have talked about this before.', ...extra },
        ] },
    });
}
const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.equal(r.ok, true, `${JSON.stringify(op)}: ${r.reason}`); encounterPass(s); return r; };
const open = s => Object.values(s.encounters ?? {}).find(e => e.status === 'open');
const text = (s, recent = '') => renderPrompt(s, { budget: 12000, recentText: recent }).text;

test('at a bar with everyone needed there, a stranger appears once per visit, drawn to Robin first and Sam later', () => {
    const s = base();
    encounterPass(s);
    assert.equal(open(s), undefined); // at home: nothing
    ok(s, { op: 'char.move', char: 'Sam', to: 'Brass Rail' });
    assert.equal(open(s), undefined); // Robin is not there yet
    ok(s, { op: 'char.move', char: 'Robin', to: 'Brass Rail' });
    const e = open(s);
    assert.ok(e, 'someone is there');
    assert.ok(e.age >= 24 && e.age <= 30);
    assert.match(e.who, /^(Jordan|Avery|Quinn) (Vale|Marsh|Reyes)$/);
    assert.ok(Object.values(s.residents).some(r => r.name === e.who), 'she is a resident of the world');
    let t = text(s);
    assert.match(t, new RegExp(`Someone here tonight:\\n- ${e.who}, ${e.age}, is at Brass Rail tonight`));
    assert.match(t, /Right now she is drawn to Robin: she notices Robin, finds reasons to talk, flirts\. She is curious about Sam but holds back for now/);
    assert.match(t, /She would go home with them if the night goes well[^\n]*Nobody films or photographs her unless she clearly agrees/);
    assert.match(t, /Robin and Sam have talked about this before\./);
    assert.match(JSON.stringify(buildExtractionPrompt(s, [{ name: 'Sam', mes: 'Another round?', is_user: true }])), new RegExp(`Stranger at this venue: ${e.who}`));
    ok(s, { op: 'clock.advance', minutes: 75 });
    assert.match(text(s), /Right now she is drawn to Robin and Sam: she has warmed to both of them/);
    // Another step in the same visit does not roll again.
    ok(s, { op: 'clock.advance', minutes: 5 });
    assert.equal(Object.values(s.encounters).length, 1);
});

test('she leaves with them as a character, or stays behind when they go home without her', () => {
    const s = base();
    ok(s, { op: 'char.move', char: 'Sam', to: 'Brass Rail' });
    ok(s, { op: 'char.move', char: 'Robin', to: 'Brass Rail' });
    const e = open(s);
    ok(s, { op: 'char.add', name: e.who, location: 'Brass Rail' });
    // One message moves all three; the check runs after the whole message.
    for (const who of ['Sam', 'Robin', e.who]) assert.equal(applyOp(s, { op: 'char.move', char: who, to: 'Apartment' }, { src: 'model' }).ok, true);
    encounterPass(s);
    assert.equal(s.encounters[e.id].status, 'with-them');
    assert.doesNotMatch(text(s), /Someone here tonight/);

    const t = base();
    ok(t, { op: 'char.move', char: 'Sam', to: 'Brass Rail' });
    ok(t, { op: 'char.move', char: 'Robin', to: 'Brass Rail' });
    const f = open(t);
    ok(t, { op: 'char.move', char: 'Sam', to: 'Apartment' });
    assert.equal(t.encounters[f.id].status, 'parted');
});

test('the roll is fixed by the visit: chance 0 never, a closed bar never, and replays meet the same person', () => {
    const s = base(0);
    ok(s, { op: 'char.move', char: 'Sam', to: 'Brass Rail' });
    ok(s, { op: 'char.move', char: 'Robin', to: 'Brass Rail' });
    assert.equal(open(s), undefined);
    const c = base(1);
    ok(c, { op: 'clock.set', time: '2026-10-06T10:00' }, 'user'); // 16–01: closed in the morning
    ok(c, { op: 'char.move', char: 'Sam', to: 'Brass Rail' });
    ok(c, { op: 'char.move', char: 'Robin', to: 'Brass Rail' });
    assert.equal(open(c), undefined);
    const a = base(), b = base();
    for (const x of [a, b]) { ok(x, { op: 'char.move', char: 'Sam', to: 'Brass Rail' }); ok(x, { op: 'char.move', char: 'Robin', to: 'Brass Rail' }); }
    assert.deepEqual(open(a), open(b));
    const r = applyOp(base(), { op: 'encounter.config', id: 'x', kinds: ['bar'], pool: POOL }, { src: 'model' });
    assert.equal(r.ok, false);
    assert.equal(applyOp(base(), { op: 'encounter.config', id: 'y', kinds: ['bar'], ages: [17, 30], pool: POOL }, { src: 'campaign' }).ok, false);
});

test('her limits read cleanly, and encounter.end closes one by hand', () => {
    const s = base();
    ok(s, { op: 'char.move', char: 'Sam', to: 'Brass Rail' });
    ok(s, { op: 'char.move', char: 'Robin', to: 'Brass Rail' });
    assert.match(text(s), /Her own limits: wants condoms with men\.\n/);
    assert.equal(applyOp(s, { op: 'encounter.end' }, { src: 'model' }).ok, false);
    ok(s, { op: 'encounter.end' }, 'user');
    assert.doesNotMatch(text(s), /Someone here tonight/);
});
