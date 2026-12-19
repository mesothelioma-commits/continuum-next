import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, composeCampaign, CAMPAIGN_FORMAT, WORLD_FORMAT } from '../src/campaign.js';
import { derive, messageKey } from '../src/state/history.js';
import { publicPart } from '../src/state/world.js';
import { renderPrompt } from '../src/render.js';

const world = {
    format: WORLD_FORMAT, id: 'harbor-town', title: 'Harbor Town', version: '1.0.0',
    start: { ops: [
        { op: 'place.add', name: 'Harbor Town', kind: 'city' },
        { op: 'place.add', name: 'Dockside', parent: 'Harbor Town', kind: 'district' },
        { op: 'place.add', name: 'Net House', parent: 'Dockside', kind: 'dining', hours: '17–22' },
        { op: 'place.add', name: 'Flat 3', parent: 'Dockside', kind: 'apartment' },
        { op: 'place.add', name: 'Kitchen', parent: 'Flat 3', kind: 'room' },
        { op: 'business.add', id: 'inkwell', name: 'Inkwell Tattoo', kind: 'tattoo studio' },
    ] },
};
const story = (id, time, who) => buildBase(composeCampaign({
    format: CAMPAIGN_FORMAT, id: 'story-' + id, title: id === 'a' ? 'Story A' : 'Story B', version: '1.0.0',
    world: { id: 'harbor-town' },
    start: { time, ops: [{ op: 'char.add', name: who, player: true, location: 'Flat 3' }] },
}, world));
const msg = (mes, user = false) => ({ is_user: user, name: user ? 'P' : 'N', mes });

function chatA() {
    const base = story('a', '2026-11-01T10:00', 'Sam Carter');
    const chat = [msg('hello', true), msg('Inkwell closes for good.'), msg('Kitchen talk.')];
    const turns = {
        [messageKey(chat[1])]: { tracked: true, ops: [
            { op: 'clock.advance', minutes: 60, src: 'model' },
            { op: 'city.event', text: 'Inkwell Tattoo shuts its doors', src: 'model' },
            { op: 'business.set', business: 'inkwell', person: 'Mo Reyes', src: 'model' },
        ] },
        [messageKey(chat[2])]: { tracked: true, ops: [
            { op: 'place.add', name: 'Pantry', parent: 'Kitchen', kind: 'room', src: 'model' },
            { op: 'place.add', name: 'Pier Bakery', parent: 'Dockside', kind: 'bakery', src: 'model' },
        ] },
    };
    return { base, chat, turns };
}

test('a chat finds the changes it makes to the shared world, with their story time', () => {
    const { base, chat, turns } = chatA();
    const { rows } = derive(base, chat, turns);
    const shared = rows.flatMap(r => r.world ?? []);
    assert.deepEqual(shared.map(x => x.text), ['Inkwell Tattoo shuts its doors', 'Inkwell Tattoo: Mo Reyes', 'New in Dockside: Pier Bakery (bakery)']);
    assert.equal(shared[0].at, '2026-11-01T11:00:00');
    // A room inside a home is this story's own business.
    assert.equal(publicPart(base, { op: 'place.add', name: 'Pantry', parent: 'Kitchen' }), null);
});

test('another story takes them in when its clock gets there, and is warned before', () => {
    const a = chatA();
    const { rows } = derive(a.base, a.chat, a.turns);
    const entries = rows.flatMap(r => (r.world ?? []).map(x => ({ ...x, chat: 'chat-a', campaign: 'Story A', key: r.key })));

    const baseB = story('b', '2026-10-20T09:00', 'Robin Hale');
    const chat = [msg('start', true), msg('weeks pass')];
    const turns = { [messageKey(chat[1])]: { tracked: true, ops: [{ op: 'clock.advance', minutes: 1440, src: 'model' }] } };
    const early = derive(baseB, chat, turns, undefined, { world: entries, chatId: 'chat-b' }).state;
    assert.equal(early.businesses.inkwell.person, null);
    assert.equal(early.worldAhead.length, 3);
    assert.ok(early.worldAhead.some(a => a.entity === 'business:inkwell'));

    const later = { [messageKey(chat[1])]: { tracked: true, ops: [{ op: 'clock.set', time: '2026-11-05T09:00', src: 'user' }] } };
    const s = derive(baseB, chat, later, undefined, { world: entries, chatId: 'chat-b' }).state;
    assert.equal(s.businesses.inkwell.person, 'Mo Reyes');
    assert.ok(s.places['pier-bakery']);
    assert.equal(s.city.log[0].text, 'Inkwell Tattoo shuts its doors');
    assert.equal(s.city.log[0].at, '2026-11-01T11:00:00', 'kept at the time it happened');
    assert.equal(s.worldAhead.length, 0);
    assert.match(renderPrompt(s, { budget: 8000, recentText: '' }).text, /Around Harbor Town lately[\s\S]*shuts its doors/);
});

test('a branch or a continued chat does not apply its own changes twice', () => {
    const a = chatA();
    const { rows } = derive(a.base, a.chat, a.turns);
    const entries = rows.flatMap(r => (r.world ?? []).map(x => ({ ...x, chat: 'chat-a', campaign: 'Story A' })));
    // A branch carries the same messages and ops under another chat id.
    const { state, rows: branchRows } = derive(a.base, a.chat, a.turns, undefined, { world: entries, chatId: 'chat-a-branch' });
    assert.equal(state.city.log.length, 1);
    assert.ok(branchRows.every(r => !r.conflicts.length), JSON.stringify(branchRows.flatMap(r => r.conflicts)));
    assert.equal(Object.values(state.places).filter(p => p.name === 'Pier Bakery').length, 1);
});
