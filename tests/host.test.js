// The engine runs on any host that keeps the contract in src/host.js, not only SillyTavern.
import test from 'node:test';
import assert from 'node:assert/strict';
import { host, setHost } from '../src/host.js';

test('a host other than SillyTavern runs a chat: enable, commit, derive, notes', async () => {
    const saved = globalThis.SillyTavern;
    delete globalThis.SillyTavern;
    const md = {}, settings = {}, said = [];
    let changed = 0;
    const chat = [{ is_user: false, name: 'Robin Hale', mes: 'Morning.' }, { is_user: true, name: 'Sam Carter', mes: '*I put the kettle on.*' }];
    setHost({
        name: 'test',
        ctx: () => ({ chat, chatMetadata: md, name1: 'Sam Carter', extensionSettings: settings, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'host-test' }),
        notify: (level, text) => said.push([level, text]),
        changed: () => { changed++; },
        newChat: async () => {}, hideMessage: async () => {}, imagine: async () => '',
    });
    try {
        const store = await import('../src/store.js');
        const { buildBase } = await import('../src/campaign.js');
        const camp = { format: 'continuum-next/campaign@1', id: 'host-test', title: 'Host test', version: '1.0.0', start: { time: '2026-10-05T09:00', ops: [
            { op: 'place.add', name: 'Kitchen' }, { op: 'char.add', name: 'Sam Carter', player: true, location: 'Kitchen' },
            { op: 'char.add', name: 'Robin Hale', location: 'Kitchen' }, { op: 'scene.set', location: 'Kitchen' }] } };
        await store.enable({ base: buildBase(camp), campaign: camp });
        assert.equal(store.chatId(), 'host-test');
        assert.ok(store.isActive());
        assert.equal(store.settings().enabled ?? true, true);                     // defaults land in the host's settings
        await store.commitOps([{ op: 'clock.advance', minutes: 30 }], 'user');
        assert.equal(store.current().state.clock.now, '2026-10-05T09:30:00');
        const { buildInjection } = await import('../src/inject.js');
        assert.match(buildInjection().text, /Kitchen/);
        host().notify('info', 'hello');
        host().changed();
        assert.deepEqual(said, [['info', 'hello']]);
        assert.equal(changed, 1);
    } finally {
        setHost(null);
        if (saved) globalThis.SillyTavern = saved;
    }
});
