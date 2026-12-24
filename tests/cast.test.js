// Cast (v0.65): roles, versions, pairings and customizable fields.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBase, checkCampaign } from '../src/campaign.js';
import { castCampaign, castFields, checkCast, defaultPicks, fillCast, pairingNames, profileFrom, withProfile } from '../src/cast.js';
import { renderPrompt } from '../src/render.js';

const campaign = () => ({
    format: 'continuum-next/campaign@1', id: 'roles', title: 'Roles', version: '1.0.0',
    promptNotes: '{friend} is {lead}\'s oldest friend. {Friend.he} trusts {lead.him}; {lead.his} jokes make {friend.him} laugh.',
    start: { time: '2026-10-05T09:00:00', ops: [
        { op: 'place.add', name: 'Flat' },
        { op: 'char.add', id: '{lead.id}', name: '{lead.full}', location: 'Flat', description: '{lead.age}-year-old {lead.man}' },
        { op: 'char.add', id: '{friend.id}', name: '{friend.full}', location: 'Flat' },
        { op: 'fact.add', text: '{friend} borrows {lead.his} sweatshirts.', about: '{friend.id}' },
        { op: 'scene.set', location: 'Flat' }] },
    rules: [{ id: 'voice', title: 'Voice', when: { all: [] }, note: 'Play {partner} well; {player} decides for {player.himself}.' }],
    cast: {
        roles: [
            { id: 'lead', label: 'The lead', player: true, versions: [
                { id: 'sam', name: 'Sam Carter', short: 'Sam', pronouns: 'he', char: 'sam-carter', age: 30 },
                { id: 'sasha', name: 'Sasha Carter', pronouns: 'she', char: 'sasha-carter', age: 30, defaults: { hair: 'long black hair' } }] },
            { id: 'friend', label: 'The friend', aiOps: [{ op: 'fact.add', text: 'The story voices {friend}.' }], versions: [
                { id: 'robin', name: 'Robin Hale', pronouns: 'she', char: 'robin-hale', age: 30 },
                { id: 'rory', name: 'Rory Hale', pronouns: 'he', char: 'rory-hale', age: 30 }] }],
        pairings: [
            { id: 'mf', label: 'Man + woman', versions: { lead: 'sam', friend: 'robin' } },
            { id: 'mm', label: 'Man + man', versions: { lead: 'sam', friend: 'rory' }, defaults: { 'lead.orientation': 'bisexual' } },
            { id: 'ff', label: 'Woman + woman', versions: { lead: 'sasha', friend: 'robin' } }],
        fields: [
            { id: 'name', role: 'lead', mark: 'open' },
            { id: 'age', role: 'lead', mark: 'range', min: 25, max: 35 },
            { id: 'pronouns', role: 'lead', mark: 'locked' },
            { id: 'hair', role: 'lead', mark: 'open', tab: 'look', default: 'short brown hair', ops: [{ op: 'char.set', char: '{lead.id}', appearance: '{value}' }] },
            { id: 'orientation', role: 'lead', mark: 'choice', options: ['straight', 'bisexual', 'gay'], default: 'straight', ops: [{ op: 'fact.add', text: '{lead} is {value}.', about: '{lead.id}' }] },
            { id: 'snores', role: 'lead', kind: 'toggle', mark: 'open', ops: [{ op: 'fact.add', text: '{lead} snores.' }] },
            { id: 'name', role: 'friend', mark: 'locked' }],
    },
});

test('a cast checks out, and mistakes are named', () => {
    assert.deepEqual(checkCampaign(campaign()), []);
    const bad = campaign().cast;
    bad.roles[0].id = 'player';
    bad.pairings[0].versions.friend = 'nobody';
    bad.fields[3].ops = "nope";
    const errs = checkCast(bad).join('\n');
    assert.match(errs, /reserved placeholder/);
    assert.match(errs, /pairings\[0\]\.versions\.friend/);
    assert.match(errs, /fields\[3\]\.ops/);
});

test('no picks: the first pairing, the first player role, every default', () => {
    const s = buildBase(campaign());
    assert.equal(s.characters['sam-carter'].name, 'Sam Carter');
    assert.equal(s.characters['sam-carter'].player, true);
    assert.equal(s.characters['robin-hale'].player, false);
    assert.equal(s.characters['sam-carter'].appearance, 'short brown hair');
    assert.equal(s.characters['sam-carter'].description, '30-year-old man');
    assert.ok(Object.values(s.facts).some(f => f.text === 'Robin borrows his sweatshirts.'));
    assert.ok(Object.values(s.facts).some(f => f.text === 'Sam is straight.'));
    assert.ok(!Object.values(s.facts).some(f => f.text === 'Sam snores.'));
    assert.deepEqual(s.cast.roles.map(r => [r.id, r.name, r.player]), [['lead', 'Sam Carter', true], ['friend', 'Robin Hale', false]]);
    // Campaign text the chat keeps (notes, buttons) is filled when the campaign is cast.
    assert.equal(castCampaign(campaign()).promptNotes, "Robin is Sam's oldest friend. She trusts him; his jokes make her laugh.");
    const t = renderPrompt(s, { budget: 20000, recentText: '' }).text;
    assert.match(t, /Play Robin well; Sam decides for himself\./);
});

test('a pairing, a rename, a value out of range and the player playing the other role', () => {
    const picks = { pairing: 'ff', player: 'friend', values: { 'lead.name': 'Sasha Quinn', 'lead.age': 50, 'lead.hair': 'a buzz cut', 'lead.pronouns': 'he', 'lead.snores': true, 'friend.name': 'Nope' } };
    const s = buildBase(campaign(), { picks });
    const lead = s.characters['sasha-carter'];
    assert.equal(lead.name, 'Sasha Quinn');
    assert.equal(lead.description, '35-year-old woman');       // clamped to the range; pronouns are locked
    assert.equal(lead.appearance, 'a buzz cut');
    assert.equal(lead.player, false);
    assert.equal(s.characters['robin-hale'].player, true);
    assert.equal(s.characters['robin-hale'].name, 'Robin Hale'); // locked name
    assert.ok(Object.values(s.facts).some(f => f.text === 'Sasha snores.'));
    assert.ok(Object.values(s.facts).some(f => f.text === 'The story voices Robin.') === false); // aiOps run only for the AI's role
    const t = renderPrompt(s, { budget: 20000, recentText: '' }).text;
    assert.match(t, /Play Sasha well; Robin decides for herself\./);
});

test('pairing defaults, version defaults, and the AI role\'s ops', () => {
    const mm = castCampaign(campaign(), { pairing: 'mm' });
    const s = buildBase(mm);
    assert.ok(Object.values(s.facts).some(f => f.text === 'Sam is bisexual.'));
    assert.ok(Object.values(s.facts).some(f => f.text === 'The story voices Rory.'));
    const ff = castFields(campaign().cast, { pairing: 'ff' });
    assert.equal(ff.find(f => f.key === 'lead.hair').value, 'long black hair');
    assert.equal(ff.find(f => f.key === 'lead.name').value, 'Sasha Carter');
    assert.equal(pairingNames(campaign().cast, 'mm'), 'Sam Carter + Rory Hale');
    assert.deepEqual(defaultPicks(campaign().cast), { pairing: 'mf', versions: { lead: 'sam', friend: 'robin' }, player: 'lead', values: {} });
});

test('placeholders that belong to someone else are left alone', () => {
    const table = { lead: { '': 'Sam', he: 'he' } };
    assert.equal(fillCast('{lead} {{player}} {handle} {title} {a} {lead.nope} {Lead.He}', table), 'Sam {{player}} {handle} {title} {a} {lead.nope} He');
});

test('a saved profile keeps only what was changed, and loads into the same version only', () => {
    const cast = campaign().cast;
    const picks = { pairing: 'mf', values: { 'lead.name': 'Sam Ortiz', 'lead.hair': 'a buzz cut', 'lead.age': 30 } };
    const prof = profileFrom(cast, picks, 'lead', { campaign: 'roles' });
    assert.deepEqual(prof, { name: 'Sam Ortiz', campaign: 'roles', role: 'lead', version: 'sam', values: { name: 'Sam Ortiz', hair: 'a buzz cut' } });
    const loaded = withProfile(cast, { pairing: 'mm', values: { 'lead.hair': 'old', 'friend.name': 'x' } }, prof);
    assert.deepEqual(loaded.values, { 'friend.name': 'x', 'lead.name': 'Sam Ortiz', 'lead.hair': 'a buzz cut' });
    // A woman's version of the lead does not take a man's profile.
    assert.deepEqual(withProfile(cast, { pairing: 'ff' }, prof).values, {});
});

test('a version\'s character card is filled in for the chat, and kept out of the story state', () => {
    const c = campaign();
    c.cast.roles[1].versions[0].card = { description: '{friend.full} is {lead}\'s oldest friend.', first_mes: '{Friend.he} waves at {{user}}.' };
    const cc = castCampaign(c, { pairing: 'mf' });
    assert.deepEqual(cc._cast.roles[1].card, { description: "Robin Hale is Sam's oldest friend.", first_mes: 'She waves at {{user}}.' });
    const s = buildBase(c, { picks: { pairing: 'mf' } });
    assert.equal(s.cast.roles[1].card, undefined);
    c.cast.roles[1].versions[0].card = { nope: 'x' };
    assert.match(checkCast(c.cast).join(), /card may hold/);
});

test('version words and field values fill placeholders; rules can test the cast', () => {
    const c = campaign();
    c.cast.roles[1].versions[0].words = { trade: 'lingerie' };
    c.cast.roles[1].versions[1].words = { trade: 'menswear' };
    c.promptNotes = '{Friend} sold {friend.trade}. {Lead} is {lead.orientation}.';
    c.rules.push({ id: 'only-robin', title: 'Robin', when: { cast: { friend: 'robin', player: 'lead' } }, note: 'Robin note.' },
        { id: 'not-mf', title: 'MM', when: { cast: { pairing: ['mm', 'ff'] } }, note: 'Same-sex note.' });
    assert.equal(castCampaign(c, { pairing: 'mm' }).promptNotes, 'Rory sold menswear. Sam is bisexual.');
    const notes = s => renderPrompt(s, { budget: 20000, recentText: '' }).text;
    assert.match(notes(buildBase(c)), /Robin note\./);
    assert.doesNotMatch(notes(buildBase(c)), /Same-sex note/);
    assert.match(notes(buildBase(c, { picks: { pairing: 'mm' } })), /Same-sex note\./);
    assert.doesNotMatch(notes(buildBase(c, { picks: { pairing: 'mf', player: 'friend' } })), /Robin note/);
});

test('toggles fill text, versions relabel and hide fields, rules read field values', () => {
    const c = campaign();
    c.cast.fields.push({ id: 'gush', role: 'friend', kind: 'toggle', mark: 'open', default: true, onText: '{Friend} gushes when {friend.he} comes.', offText: '' },
        { id: 'cup', role: 'friend', mark: 'open', default: 'C', label: 'Size' });
    c.cast.roles[1].versions[1].hide = ['cup'];
    c.cast.roles[1].versions[0].labels = { cup: 'Bra cup' };
    c.promptNotes = '{friend.gush}';
    c.rules.push({ id: 'gush', title: 'G', when: { cast: { 'friend.gush': true } }, note: 'Gush rule.' });
    assert.equal(castCampaign(c, { pairing: 'mm' }).promptNotes, 'Rory gushes when he comes.');
    assert.equal(castCampaign(c, { pairing: 'mm', values: { 'friend.gush': false } }).promptNotes, '');
    assert.equal(castFields(c.cast, { pairing: 'mf' }).find(f => f.key === 'friend.cup').label, 'Bra cup');
    assert.equal(castFields(c.cast, { pairing: 'mm' }).find(f => f.key === 'friend.cup'), undefined);
    const notes = s => renderPrompt(s, { budget: 20000, recentText: '' }).text;
    assert.match(notes(buildBase(c)), /Gush rule/);
    assert.doesNotMatch(notes(buildBase(c, { picks: { values: { 'friend.gush': false } } })), /Gush rule/);
});

test('a toggle fills several places; a hidden field leaves its places empty', () => {
    const c = campaign();
    c.cast.fields.push({ id: 'gush', role: 'friend', kind: 'toggle', mark: 'open', default: true, texts: { gushNote: 'Gush note. ', gushFilm: '{Friend.he} gushes on camera. ' } });
    c.cast.roles[1].versions[1].hide = ['gush'];
    c.promptNotes = '[{friend.gushnote}{friend.gushFilm}]';
    assert.equal(castCampaign(c).promptNotes, '[Gush note. She gushes on camera. ]');
    assert.equal(castCampaign(c, { values: { 'friend.gush': false } }).promptNotes, '[]');
    assert.equal(castCampaign(c, { pairing: 'mm' }).promptNotes, '[]');
});

test('v0.99.22: Continuum\'s library checks a cast campaign as it is played, with the names filled in', async () => {
    const { openDb } = await import('../app/db.mjs');
    const { createUser } = await import('../app/auth.mjs');
    const { addToLibrary } = await import('../app/library.mjs');
    const c = campaign();
    // 600 characters once filled ("Robin" is 5), but longer with the placeholder ("{friend}" is 8).
    c.rules.push({ id: 'long', title: 'Long', when: { all: [] }, note: Array(100).fill('{friend}').join(' ') });
    assert.ok(c.rules.at(-1).note.length > 600 && castCampaign(c, undefined).rules.at(-1).note.length <= 600);
    const db = openDb(':memory:');
    const u = createUser(db, { name: 'tester', password: 'correct horse' });
    const r = addToLibrary(db, u, c);
    assert.deepEqual(r.refused, []);
    assert.equal(r.added.length, 1);
});
