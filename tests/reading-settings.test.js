// The app's Reading settings (v0.99.90): typeface, size and the three text colors, checked and kept
// beside the engine's settings without touching them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../app/db.mjs';
import { createUser } from '../app/auth.mjs';
import { READING_DEFAULT, readingOf, saveReading, saveSettings, settingsView } from '../app/settings.mjs';
import { saveUserSettings, userSettings } from '../app/setup.mjs';

test('reading settings: defaults, saving, refusing, reset, engine settings untouched', () => {
    const db = openDb(':memory:');
    const u = { id: createUser(db, { name: 'sam', password: 'correct horse' }), name: 'sam', admin: false };
    saveUserSettings(db, u.id, { autoTrack: false });
    assert.deepEqual(readingOf(db, u.id), READING_DEFAULT);

    const r = saveReading(db, u, { font: 'lora', size: 22, speech: '#e8b86a' });
    assert.equal(r.font, 'lora');
    assert.equal(r.size, 22);
    assert.equal(r.speech, '#E8B86A');
    assert.equal(r.action, READING_DEFAULT.action);
    assert.equal(userSettings(db, u.id).autoTrack, false, 'an engine setting is kept');

    assert.throws(() => saveReading(db, u, { font: 'comic' }), /Typeface/);
    assert.throws(() => saveReading(db, u, { size: 80 }), /12 to 32/);
    assert.throws(() => saveReading(db, u, { text: 'red' }), /#F3EAE0/);
    assert.throws(() => saveReading(db, u, { glow: true }), /Unknown/);
    assert.equal(readingOf(db, u.id).size, 22, 'a refused change saves nothing');

    // Through the settings screen's save, alongside an engine setting.
    const v = saveSettings(db, u, { reading: { action: '#C9B8AC' }, autoTrack: true });
    assert.equal(v.reading.action, '#C9B8AC');
    assert.equal(v.reading.font, 'lora');
    assert.equal(userSettings(db, u.id).autoTrack, true);
    assert.ok(settingsView(db, u).fonts.some(([f]) => f === 'opendyslexic'), 'the dyslexia font is offered');
    assert.equal(saveReading(db, u, { font: 'opendyslexic' }).font, 'opendyslexic');

    assert.deepEqual(saveReading(db, u, { reset: true }), READING_DEFAULT);
});

test('reading settings: a stored value that no longer checks out reads as the default', () => {
    const db = openDb(':memory:');
    const u = { id: createUser(db, { name: 'kim', password: 'correct horse' }), name: 'kim', admin: false };
    saveUserSettings(db, u.id, { reading: { font: 'gone', size: 3, text: 'blue', action: '#112233' } });
    const r = readingOf(db, u.id);
    assert.equal(r.font, READING_DEFAULT.font);
    assert.equal(r.size, READING_DEFAULT.size);
    assert.equal(r.text, READING_DEFAULT.text);
    assert.equal(r.action, '#112233');
});
