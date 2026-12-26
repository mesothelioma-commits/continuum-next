import test from 'node:test';
import assert from 'node:assert/strict';

// A minimal SillyTavern: settings, chat metadata, generateRaw, Connection Manager.
const calls = [];
let profileReply = null;
globalThis.toastr = { warning() {}, info() {}, error() {} };
globalThis.SillyTavern = {
    getContext: () => ctx,
};
const ctx = {
    extensionSettings: {},
    chatMetadata: { continuumNext: { enabled: true, turns: {} } },
    saveSettingsDebounced() {},
    async getTokenCountAsync(t) { return Math.ceil(String(t).length / 4); },
    async generateRaw({ prompt, responseLength }) { calls.push({ via: 'main', responseLength }); return '{"ops":[]}'; },
    ConnectionManagerRequestService: {
        getSupportedProfiles: () => [{ id: 'local', name: 'Local Kobold', api: 'koboldcpp', model: 'gemma' }, { id: 'cloud', name: 'Cheap cloud', api: 'openai', model: 'small' }],
        async sendRequest(id, messages, maxTokens, custom) {
            calls.push({ via: id, messages, maxTokens, custom });
            if (profileReply instanceof Error) throw profileReply;
            return profileReply;
        },
    },
};

const { callModel, textOf, usageOf, costOf, profiles } = await import('../src/model.js');
const { settings } = await import('../src/store.js');

test('reads text and usage from chat- and text-completion responses', () => {
    assert.equal(textOf({ choices: [{ message: { content: 'hi' } }] }), 'hi');
    assert.equal(textOf({ choices: [{ text: 'yo' }] }), 'yo');
    assert.equal(textOf({ results: [{ text: 'kobold' }] }), 'kobold');
    assert.deepEqual(usageOf({ usage: { prompt_tokens: 1200, completion_tokens: 300 } }), { in: 1200, out: 300 });
    assert.equal(usageOf({ choices: [] }), null);
    assert.equal(profiles().length, 2);
});

test('default: the story model, timed and counted, free until priced', async () => {
    calls.length = 0;
    const out = await callModel({ systemPrompt: 'sys', prompt: 'x'.repeat(4000), maxTokens: 900 });
    assert.equal(out, '{"ops":[]}');
    assert.equal(calls[0].via, 'main');
    const last = ctx.chatMetadata.continuumNext.usage.last;
    assert.equal(last.via, 'the story model');
    assert.equal(last.estimated, true);
    assert.ok(last.in >= 1000);
    assert.equal(last.cost, 0);
    settings().prices = { main: { inPerM: 0.5, outPerM: 2 } };
    assert.equal(costOf('main', 1_000_000, 500_000), 1.5);
});

test('a chosen profile is used, with the API\'s own token usage and its own price', async () => {
    calls.length = 0;
    const s = settings();
    s.trackerProfile = 'cloud';
    s.prices.cloud = { inPerM: 0.1, outPerM: 0.4 };
    const before = s.usageTotals?.track?.calls ?? 0; // v0.99.92 (audit TEST-201): counted from here, so it passes run alone
    profileReply = { choices: [{ message: { content: '{"ops":[{"op":"clock.advance","minutes":3}]}' } }], usage: { prompt_tokens: 5000, completion_tokens: 250 } };
    const out = await callModel({ systemPrompt: 'sys', prompt: 'p', maxTokens: 900, purpose: 'track' });
    assert.match(out, /clock.advance/);
    assert.equal(calls[0].via, 'cloud');
    assert.equal(calls[0].maxTokens, 900);
    assert.deepEqual(calls[0].messages.map(m => m.role), ['system', 'user']);
    assert.equal(calls[0].custom.extractData, false);
    const m = ctx.chatMetadata.continuumNext;
    assert.equal(m.usage.last.via, 'Cheap cloud');
    assert.equal(m.usage.last.estimated, false);
    assert.equal(m.usage.last.in, 5000);
    assert.ok(Math.abs(m.usage.last.cost - (5000 * 0.1 + 250 * 0.4) / 1e6) < 1e-12);
    assert.equal(s.usageTotals.track.calls, before + 1);
});

test('if the profile fails: fall back to the story model, or report the failure', async () => {
    const s = settings();
    s.trackerProfile = 'local';
    profileReply = new Error('API request failed', { cause: new Error('connection refused') });
    calls.length = 0;
    const out = await callModel({ systemPrompt: 's', prompt: 'p', maxTokens: 400, purpose: 'summary' });
    assert.equal(out, '{"ops":[]}');
    assert.deepEqual(calls.map(c => c.via), ['local', 'main']);
    assert.match(ctx.chatMetadata.continuumNext.usage.last.note, /Local Kobold failed \(connection refused\); used the story model/);
    s.trackerFallback = false;
    await assert.rejects(callModel({ systemPrompt: 's', prompt: 'p', maxTokens: 400 }), /Local Kobold failed: connection refused/);
    assert.ok(ctx.chatMetadata.continuumNext.usage.track.failed >= 1);
    // An empty answer counts as a failure too
    s.trackerFallback = true;
    profileReply = { choices: [{ text: '   ' }] };
    calls.length = 0;
    await callModel({ systemPrompt: 's', prompt: 'p', maxTokens: 400 });
    assert.deepEqual(calls.map(c => c.via), ['local', 'main']);
    // A deleted profile: fall back quietly
    s.trackerProfile = 'gone';
    calls.length = 0;
    await callModel({ systemPrompt: 's', prompt: 'p', maxTokens: 400 });
    assert.deepEqual(calls.map(c => c.via), ['main']);
});
