// Narration packs (v0.67): options, per-chat switching, campaign defaults, library files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, CAMPAIGN_FORMAT, checkCampaign, unpackFile, withPacks } from '../src/campaign.js';
import { PACK_FORMAT, checkPack, packOptions, packText, seedPacks } from '../src/packs.js';

const pack = (extra = {}) => ({
    format: PACK_FORMAT, id: 'mood-pack', title: 'Mood pack', version: '1.0.0', kind: 'narration', adult: true,
    describe: 'Test narration.',
    options: [
        { id: 'tone', label: 'Tone', kind: 'choice', default: 'warm', choices: [{ id: 'warm', label: 'Warm' }, { id: 'raw', label: 'Raw' }] },
        { id: 'senses', label: 'Senses rotation', kind: 'toggle', default: true },
        { id: 'extra', label: 'Your own lines', kind: 'text' },
    ],
    promptNotes: 'Mood pack is on. Extra: {{opt.extra}}',
    extractionNotes: 'Track moods.',
    rules: [
        { id: 'warm-tone', when: { option: { tone: 'warm' } }, note: 'Keep it warm.' },
        { id: 'raw-tone', when: { option: { tone: 'raw' } }, note: 'Keep it raw.' },
        { id: 'senses-close', when: { all: [{ option: { senses: true } }, { char: 'Robin', with: 'Sam' }] }, note: 'Rotate the senses while Robin is close.' },
        { id: 'each', when: { all: [{ option: { senses: true } }, { char: '*', at: 'Studio' }] }, note: '{{ownerName}} is in the studio.' },
    ],
    ...extra,
});
const camp = (extra = {}) => ({
    format: CAMPAIGN_FORMAT, id: 'pk', title: 'Pk', version: '1.0.0',
    packs: [pack()],
    start: { time: '2026-10-05T09:00', ops: [
        { op: 'place.add', name: 'Studio' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Studio' },
        { op: 'char.add', name: 'Robin Hale', location: 'Studio' },
        { op: 'scene.set', location: 'Studio' }] },
    ...extra,
});

test('a narration pack is checked: options, note-only rules, and option names its rules test', () => {
    assert.deepEqual(checkPack(pack()), []);
    const bad = checkPack(pack({ ops: [{ op: 'place.add', name: 'X' }], options: [{ id: 'tone', label: 'Tone', kind: 'choice', choices: [{ id: 'a', label: 'A' }] }], rules: [{ id: 'r', when: { option: { mood: 'x' } }, note: 'x'.repeat(2001), then: [{ op: 'fact.add' }] }] }));
    assert.ok(bad.some(e => /no ops/.test(e)));
    assert.ok(bad.some(e => /at least two/.test(e)));
    assert.ok(bad.some(e => /option "mood" the pack does not have/.test(e)));
    assert.ok(bad.some(e => /only add notes/.test(e)));
    assert.ok(bad.some(e => /max 2000/.test(e)));
    assert.match(checkPack({ ...pack(), kind: undefined }).join(), /only narration packs/);
});

test('options take their defaults, and only values the option allows', () => {
    assert.deepEqual(packOptions(pack()), { tone: 'warm', senses: true, extra: '' });
    assert.deepEqual(packOptions(pack(), { tone: 'raw', senses: 0, extra: 'Slow.' }), { tone: 'raw', senses: false, extra: 'Slow.' });
    assert.equal(packOptions(pack(), { tone: 'nope' }).tone, 'warm');
    assert.equal(packOptions(pack(), { extra: 'x'.repeat(5000) }).extra.length, 1000);
});

test('a switched-off pack adds nothing; switched on, its notes follow its options and the scene', () => {
    const s = buildBase(camp());
    const off = packText(s, { 'mood-pack': { on: false, options: {}, pack: pack() } });
    assert.deepEqual([off.notes, off.promptNotes, off.extractionNotes], [[], '', '']);
    const on = packText(s, { 'mood-pack': { on: true, options: { extra: 'Linger.' }, pack: pack() } });
    assert.deepEqual(on.notes, ['Keep it warm.', 'Rotate the senses while Robin is close.', 'Sam Carter is in the studio.', 'Robin Hale is in the studio.']);
    assert.equal(on.promptNotes, 'Mood pack is on. Extra: Linger.');
    assert.equal(on.extractionNotes, 'Track moods.');
    assert.deepEqual(on.on, ['mood-pack@1.0.0']);
    const raw = packText(s, { 'mood-pack': { on: true, options: { tone: 'raw', senses: false }, pack: pack() } });
    assert.deepEqual(raw.notes, ['Keep it raw.']);
    assert.equal(s.packOptions, undefined, 'the state itself is not touched');
});

test('a campaign carries narration packs off unless its packSettings switch them on; they are not built into the world', () => {
    const c = camp();
    assert.deepEqual(checkCampaign(c), []);
    assert.equal(withPacks(c)._packs.length, 0, 'not merged like content packs');
    assert.equal(withPacks(c).promptNotes ?? '', '');
    assert.deepEqual(seedPacks(c)['mood-pack'], { on: false, options: { tone: 'warm', senses: true, extra: '' }, pack: pack(), from: 'campaign' });
    const on = camp({ packSettings: { 'mood-pack': { on: true, options: { tone: 'raw' } } } });
    assert.deepEqual(checkCampaign(on), []);
    assert.equal(seedPacks(on)['mood-pack'].on, true);
    assert.equal(seedPacks(on)['mood-pack'].options.tone, 'raw');
    assert.match(checkCampaign(camp({ packSettings: { other: { on: true } } })).join(), /carries no narration pack "other"/);
    assert.match(checkCampaign(camp({ packs: [pack({ options: 'x' })] })).join(), /pack mood-pack: options must be an array/);
});

test('a newer pack copy from the campaign keeps the chat\u2019s own on/off and options', () => {
    const chat = seedPacks(camp());
    chat['mood-pack'] = { ...chat['mood-pack'], on: true, options: { tone: 'raw', senses: false, extra: 'Mine.' } };
    const newer = pack({ version: '1.1.0', options: [...pack().options, { id: 'pace', label: 'Pace', kind: 'choice', choices: [{ id: 'slow', label: 'Slow' }, { id: 'fast', label: 'Fast' }] }] });
    const next = seedPacks(camp({ packs: [newer] }), chat)['mood-pack'];
    assert.equal(next.pack.version, '1.1.0');
    assert.equal(next.on, true);
    assert.deepEqual(next.options, { tone: 'raw', senses: false, extra: 'Mine.', pace: 'slow' });
    assert.equal(seedPacks(camp(), { 'mood-pack': next })['mood-pack'].pack.version, '1.1.0', 'never goes back to an older copy');
});

test('a file can hold narration packs next to campaigns and worlds', () => {
    const u = unpackFile({ format: 'continuum-next/bundle@1', items: [pack(), camp(), { format: 'continuum-next/world@1', id: 'w1', title: 'W', version: '1.0.0' }] });
    assert.deepEqual([u.packs.length, u.campaigns.length, u.worlds.length], [1, 1, 1]);
    assert.deepEqual(unpackFile(pack()).packs.map(p => p.id), ['mood-pack']);
});

test('a chat switches packs on and off; an adult pack needs a confirmation once; any chat can add a library pack', async () => {
    const md = {};
    globalThis.SillyTavern = { getContext: () => ({ chatMetadata: md, chat: [], extensionSettings: {}, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'pk' }) };
    const store = await import('../src/store.js');
    const c = camp();
    await store.enable({ base: buildBase(c), campaign: { id: c.id, title: c.title, version: c.version }, packs: seedPacks(c) });
    await assert.rejects(store.setChatPack('mood-pack', { on: true }), /adult content: confirm/);
    await store.setChatPack('mood-pack', { on: true, adultOk: true });
    assert.match(store.packNotes(store.current().state).notes.join(), /Keep it warm/);
    await store.setChatPack('mood-pack', { on: false });
    await store.setChatPack('mood-pack', { on: true }); // confirmed once for this chat
    await store.setChatPack('mood-pack', { options: { tone: 'raw' } });
    assert.match(store.packNotes(store.current().state).notes.join(), /Keep it raw/);
    const plain = pack({ id: 'plain-pack', title: 'Plain', adult: false });
    await store.addChatPack(plain);
    assert.equal(store.chatPacks()['plain-pack'].on, false);
    await store.setChatPack('plain-pack', { on: true });
    await store.removeChatPack('plain-pack');
    assert.equal(store.chatPacks()['plain-pack'], undefined);
    await store.removeChatPack('mood-pack');
    assert.equal(store.chatPacks()['mood-pack'].on, false, 'a campaign\u2019s pack is only switched off');
    await assert.rejects(store.addChatPack({ ...plain, kind: 'content' }), /Pack invalid/);
});

test('the Packs tab lists the chat\u2019s packs, asks before an adult pack goes on, and saves options', async () => {
    const md = {};
    globalThis.SillyTavern = { getContext: () => ({ chatMetadata: md, chat: [], extensionSettings: {}, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'tab' }) };
    const store = await import('../src/store.js');
    const { packsTab, packsChange, packsClick } = await import('../src/ui/packs-tab.js');
    const c = camp();
    await store.enable({ base: buildBase(c), campaign: { id: c.id, title: c.title, version: c.version }, packs: seedPacks(c) });
    const html = packsTab();
    assert.match(html, /Mood pack/);
    assert.match(html, /18\+/);
    assert.match(html, /Switch it on to set its options/);
    const ui = answer => ({ confirmBox: async () => answer, toast() {}, refresh() {} });
    const sw = { dataset: { packOn: 'mood-pack' }, checked: true };
    assert.equal(await packsChange(sw, ui(false)), true);
    assert.equal(sw.checked, false, 'declined: the switch goes back off');
    assert.equal(store.chatPacks()['mood-pack'].on, false);
    await packsChange({ dataset: { packOn: 'mood-pack' }, checked: true }, ui(true));
    assert.equal(store.chatPacks()['mood-pack'].on, true);
    await packsChange({ dataset: { pack: 'mood-pack', packOpt: 'tone' }, value: 'raw' }, ui(true));
    await packsChange({ dataset: { pack: 'mood-pack', packOpt: 'senses' }, checked: false }, ui(true));
    assert.deepEqual(store.chatPacks()['mood-pack'].options, { tone: 'raw', senses: false, extra: '' });
    assert.match(packsTab(), /<option value="raw" selected>/);
    assert.equal(await packsChange({ dataset: {} }, ui(true)), false, 'other fields are not its business');
    assert.equal(await packsClick({ dataset: { cn: 'close' } }, ui(true)), false);
});
