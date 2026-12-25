// v0.93: time the player's message skips counts before the reply; the page says what is new.
import test from 'node:test';
import assert from 'node:assert/strict';
import { playerSkip } from '../src/timeskip.js';
import { screen } from '../src/extract.js';

test('the player\'s message: explicit time and activities told as done move the clock; suggestions do not', () => {
    assert.equal(playerSkip('"explosions, sure." *we watch an action movie and have a few hits each. The movie is now over*').minutes, 120);
    assert.equal(playerSkip('*Two hours later we get back home*').minutes, 120);
    assert.equal(playerSkip('*after about half an hour she texts back*').minutes, 30);
    assert.equal(playerSkip('*We finish at the gym and head back home*').minutes, 90);
    assert.equal(playerSkip('*we watch three episodes and then the credits roll*').minutes, 135);
    assert.equal(playerSkip('"how about the bong and a movie?"'), null, 'a suggestion in speech');
    assert.equal(playerSkip('*I put a movie on and sit down next to her*'), null, 'started, not done');
    assert.equal(playerSkip('*I check the time. 9:40.*'), null);
});

test('the tracker may not save a summary saying a fan answered', () => {
    const state = { outlets: { v: { fans: {}, comments: [{ user: 'atlas_m65' }], inbox: [] } } };
    const { keep, dropped } = screen([{ op: 'scene.set', location: 'Living room', summary: 'Movie over; atlas_m65 has replied to the offer.' }], { state });
    assert.deepEqual(keep, [{ op: 'scene.set', location: 'Living room' }]);
    assert.equal(dropped.length, 1);
});

test('v0.94.2: a fan never texts a phone, and a short fan name ("marrow" for marrow58) still counts as fan news', () => {
    const state = { characters: { sam: { id: 'sam', name: 'Sam Carter' } }, outlets: { v: { fans: {}, comments: [{ user: 'marrow58' }, { user: 'jules_x56' }], inbox: [] } } };
    const { keep, dropped } = screen([
        { op: 'text.add', from: 'jules_x56', to: 'Sam Carter', text: 'ok ok here is what i was thinking' },
        { op: 'await.add', who: 'Sam Carter', from: 'jules_x56', about: 'her ideas' },
        { op: 'fact.add', text: 'marrow confirmed $300 and asked that Robin wear something bright.' },
        { op: 'text.add', from: 'Robin Hale', to: 'Sam Carter', text: 'Coffee?' },
    ], { state });
    assert.equal(dropped.length, 3);
    assert.deepEqual(keep.map(o => o.text), ['Coffee?']);
});

test('v0.99.79: the phone skip summary adds no time; "ready to film" is not a movie', () => {
    assert.equal(playerSkip('*Time skipped from Tuesday, December 8, 2026, 11:33 AM to Saturday, December 19, 2026, 10:00 AM. 4 new videos filmed and posted. Whatever we were doing after that is over. The studio, bedroom set, shower set and editing suite are ready to film.*'), null);
    assert.equal(playerSkip('After that we were done and ready to film.'), null);
    assert.equal(playerSkip('The film is over and we stretch.').minutes, 120);
    assert.equal(playerSkip('The movie ends.').minutes, 120);
});
