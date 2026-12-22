import { test } from 'node:test';
import assert from 'node:assert/strict';
import { americanize } from '../src/style.js';
import { allAmerican } from '../src/state/voice.js';

test('v0.77.4: americanize puts British words the American way, keeping case', () => {
    assert.equal(americanize("Because if this is a bloke with a big sword I'm going to need more."), "Because if this is a guy with a big sword I'm going to need more.");
    assert.equal(americanize('Go on then. Get your arse on the telly, Mum says.'), 'Go on. Get your ass on the TV, Mom says.');
    assert.equal(americanize("It's half eight and I'm knackered and skint. Five quid, a quid."), "It's eight-thirty and I'm wiped out and broke. Five bucks, a buck.");
    assert.equal(americanize('Back at the flat, a proper one. I reckon. Do you fancy a drink? Can\'t be arsed.'), "Back at the apartment, a real one. I think. Do you want a drink? Can't be bothered.");
    // American words and other uses stay as they are.
    const keep = 'She lies flat on her back, palms flat, half an hour later, half past nine, a brilliant guy, the sorted laundry.';
    assert.equal(americanize(keep), keep);
});

test('v0.77.4: allAmerican only when no voice is British', () => {
    assert.equal(allAmerican({ voices: { a: { dialect: 'ordinary American English' } } }), true);
    assert.equal(allAmerican({ voices: { a: { dialect: 'ordinary American English' }, b: { dialect: 'London, working class' } } }), false);
    assert.equal(allAmerican({ voices: {} }), false);
});

test('v0.77.4: americanHistory changes the copy for the model, never the saved messages or the player', async () => {
    globalThis.SillyTavern ??= { getContext: () => ({ chat: [], chatMetadata: {}, extensionSettings: {} }) };
    const { americanHistory } = await import('../src/inject.js');
    const saved = [{ is_user: true, mes: 'You bloke.' }, { is_user: false, mes: 'Shift your arse, bloke.' }];
    const copy = [...saved];
    const n = americanHistory(copy, { voices: { a: { dialect: 'American' } } });
    assert.equal(n, 1);
    assert.equal(copy[1].mes, 'Shift your ass, guy.');
    assert.equal(copy[0].mes, 'You bloke.');
    assert.equal(saved[1].mes, 'Shift your arse, bloke.');
    assert.equal(americanHistory([...saved], { voices: { a: { dialect: 'British' } } }), 0);
});

test('v0.79.1: trainers and car parks become sneakers and parking lots', async () => {
    const { americanize } = await import('../src/style.js');
    assert.equal(americanize('Her trainers are in the car park.'), 'Her sneakers are in the parking lot.');
});

test('v0.79.1: a word that opens the last three replies is named, a pronoun is not', async () => {
    const { repeatedOpener } = await import('../src/style.js');
    const { closingNote } = await import('../src/inject.js');
    assert.equal(repeatedOpener(['*She grins.* "Right. Go."', '"Right, then."', 'She nods. "Right. Ten."']), 'Right');
    assert.equal(repeatedOpener(['"Right. Go."', '"Okay."', '"Right."']), '');
    assert.equal(repeatedOpener(['"I know."', '"I do."', '"I will."']), '');
    assert.equal(repeatedOpener(['"Right."', '"Right."']), '');
    assert.match(closingNote({ opener: 'Right' }), /do not use "Right" this reply/);
});

test('v0.81.1: an opener in three of the last five replies is named', async () => {
    const { repeatedOpener } = await import('../src/style.js');
    assert.equal(repeatedOpener(['"So, yes."', '"Right."', '"Okay."', '"Right, fine."', '"Right. Go."']), 'Right');
    assert.equal(repeatedOpener(['"So."', '"Right."', '"Okay."', '"Fine."', '"Right."']), '');
});

test('v0.84.3: the body word, trousers and "round his" go American; the insult stays', () => {
    assert.equal(americanize('Her cunt tightens round his fingers.'), 'Her pussy tightens around his fingers.');
    assert.equal(americanize('— cunt clenching in waves'), '— pussy clenching in waves');
    assert.equal(americanize('"You cunt," she says.'), '"You cunt," she says.');
    assert.equal(americanize('A good bra and knickers; her trousers.'), 'A good bra and panties; her pants.');
    assert.equal(americanize('her round ass; she turns round'), 'her round ass; she turns round');
});

test('v0.84.4: "never British" in a dialect still reads as American', () => {
    assert.equal(allAmerican({ voices: { a: { dialect: 'American English, never British' } } }), true);
    assert.equal(allAmerican({ voices: { a: { dialect: 'American English' }, b: { dialect: 'British, from Leeds' } } }), false);
});

test('v0.86.1: "full stop" as the punctuation mark, and "we\'re stood", put the American way', () => {
    assert.equal(americanize('But put a full stop in the middle of it. Full stops after each line.'), 'But put a period in the middle of it. Periods after each line.');
    assert.equal(americanize("Since we're stood here and I'm sat down."), "Since we're standing here and I'm sitting down.");
    const keep = 'The car came to a full stop at the light.';
    assert.equal(americanize(keep), keep);
});
