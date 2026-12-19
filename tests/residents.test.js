import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, composeCampaign, CAMPAIGN_FORMAT, WORLD_FORMAT } from '../src/campaign.js';
import { applyOp } from '../src/state/ops.js';
import { derive, messageKey } from '../src/state/history.js';
import { residentLines } from '../src/state/residents.js';
import { renderPrompt } from '../src/render.js';

const world = {
    format: WORLD_FORMAT, id: 'harbor-town', title: 'Harbor Town', version: '1.0.0',
    start: { ops: [
        { op: 'place.add', name: 'Harbor Town', kind: 'city' },
        { op: 'place.add', name: 'Dockside', parent: 'Harbor Town', kind: 'district' },
        { op: 'place.add', name: 'Brass Tap', parent: 'Dockside', kind: 'bar', hours: '16–01' },
        { op: 'place.add', name: 'Ferry Office', parent: 'Dockside', kind: 'transit', hours: '05–23' },
        { op: 'place.add', name: 'Flat 3', parent: 'Dockside', kind: 'apartment' },
        { op: 'resident.add', name: 'Dana Wolfe', age: 37, job: 'ferry dispatcher', look: 'cropped auburn hair', manner: 'frank, friendly', work: 'Ferry Office', home: 'Dockside' },
        { op: 'resident.add', name: 'Theo Grant', job: 'bartender', work: 'Brass Tap', routine: [{ days: 'thu-sat', from: '18:00', to: '02:00', place: 'Brass Tap', doing: 'behind the bar' }] },
    ] },
};
const story = (time, who = 'Sam Carter') => buildBase(composeCampaign({
    format: CAMPAIGN_FORMAT, id: 'story', title: 'Story', version: '1.0.0', world: { id: 'harbor-town' },
    start: { time, ops: [{ op: 'char.add', name: who, player: true, location: 'Brass Tap' }] },
}, world));
const ok = (s, op, src = 'model') => { const r = applyOp(s, op, { src }); assert.ok(r.ok, `${op.op}: ${r.reason}`); };

test('residents show up by routine or workplace, and when they are mentioned', () => {
    const fri = story('2026-10-09T21:00'); // a Friday
    const { around, named } = residentLines(fri, 'Did you hear from Dana?');
    assert.match(around.join('\n'), /Theo Grant \(bartender\) is usually here at this time: behind the bar/);
    assert.match(named.join('\n'), /Dana Wolfe, 37, ferry dispatcher\. Looks: cropped auburn hair\. Manner: frank, friendly\. \(works at Ferry Office, lives in Dockside\)/);
    const mon = story('2026-10-05T21:00'); // a Monday: not his night
    assert.equal(residentLines(mon, '').around.length, 0);
});

test('the tracker can note and update residents, not rewrite their routine', () => {
    const s = story('2026-10-09T21:00');
    ok(s, { op: 'resident.note', resident: 'Dana', text: 'Got engaged to her girlfriend' });
    ok(s, { op: 'resident.set', resident: 'Dana Wolfe', job: 'harbor pilot' });
    assert.equal(applyOp(s, { op: 'resident.set', resident: 'Theo Grant', routine: [] }, { src: 'model' }).ok, false);
    ok(s, { op: 'resident.add', name: 'Ivy Moss', job: 'barista', work: 'Brass Tap' });
    assert.match(renderPrompt(s, { budget: 8000, recentText: 'Dana texted' }).text, /Lately: 2026-10-09: Got engaged/);
});

test('what happens to a resident in one story reaches the others at that time', () => {
    const a = story('2026-10-09T21:00');
    const chatA = [{ is_user: true, name: 'P', mes: 'hi' }, { is_user: false, name: 'N', mes: 'Dana says she is moving.' }];
    const turnsA = { [messageKey(chatA[1])]: { tracked: true, ops: [
        { op: 'resident.note', resident: 'Dana Wolfe', text: 'Moving to the coast next month', src: 'model' },
        { op: 'resident.add', name: 'Ivy Moss', job: 'barista', work: 'Brass Tap', src: 'model' },
    ] } };
    const entries = derive(a, chatA, turnsA).rows.flatMap(r => (r.world ?? []).map(x => ({ ...x, chat: 'a', campaign: 'Story A' })));
    assert.deepEqual(entries.map(e => e.entity), ['resident:dana wolfe', 'resident:ivy moss']);

    const b = story('2026-10-12T10:00', 'Robin Hale');
    const s = derive(b, [{ is_user: true, name: 'P', mes: 'start' }], {}, undefined, { world: entries, chatId: 'b' }).state;
    const dana = Object.values(s.residents).find(r => r.name === 'Dana Wolfe');
    assert.deepEqual(dana.notes.map(n => [n.at, n.text, n.from]), [['2026-10-09T21:00:00', 'Moving to the coast next month', 'Story A']]);
    assert.ok(Object.values(s.residents).some(r => r.name === 'Ivy Moss'));
});
