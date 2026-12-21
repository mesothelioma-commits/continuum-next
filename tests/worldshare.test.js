import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { worldEntriesFor } from '../src/state/history.js';

test('a chat not shared with the world leaves out its own campaign\'s entries, not other campaigns\' (0.71.0)', () => {
    const entries = [
        { id: 'a', campaign: 'Story One', chat: 'main', text: 'A bar opens' },
        { id: 'b', campaign: 'Story Two', chat: 'other', text: 'A street fair' },
    ];
    assert.equal(worldEntriesFor(entries, { shared: true, campaign: 'Story One' }).length, 2);
    assert.deepEqual(worldEntriesFor(entries, { shared: false, campaign: 'Story One' }).map(e => e.id), ['b']);
    assert.equal(worldEntriesFor(null, { shared: false, campaign: 'Story One' }), null);
});

test('a chat not shared writes nothing to the world history, and its switch is in the City tab (0.71.0)', () => {
    const sync = fs.readFileSync(new URL('../src/worldsync.js', import.meta.url), 'utf8');
    assert.match(sync, /store\.sharesWorld\(\) \? ownEntries\(w\) : \[\]/);
    const panel = fs.readFileSync(new URL('../src/ui/panel.js', import.meta.url), 'utf8');
    assert.match(panel, /data-cn-share-world/);
    const store = fs.readFileSync(new URL('../src/store.js', import.meta.url), 'utf8');
    assert.match(store, /meta\(\)\?\.shareWorld !== false/);
});
