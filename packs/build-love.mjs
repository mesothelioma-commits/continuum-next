// Builds love-languages.pack.json: a switchable pack for any story. Each person has the love
// languages they feel most loved through and the ones they show love through (love.set, by the
// campaign, the player or the NPC writer); the people present carry one short line of them, and the
// rule says how that shapes what they do. Reference entries explain the five languages, sent only
// when the story talks about them. Names no people or places.
import fs from 'fs';

const ops = [{ op: 'love.config', on: true }];

const rules = [
    {
        id: 'love-languages',
        when: { option: {} },
        note: 'Love languages: someone with a "love languages" line shows love in their own ways and feels it most through the first ones they receive. Show it in what they do, rarely by naming it: touch reaches for a hand or leans in; words says the specific, earned thing; quality time puts the phone down and makes room; acts of service quietly handles something; gifts brings back the small thing that shows they were thought of. A gesture in someone\u2019s own language visibly lands; one they rank low lands softer. Everyone knows their own; someone else\u2019s only once the story has shown it, though close friends of long standing read each other well.',
    },
];

const E = (id, title, keys, text) => ({ id, title, keys, text });
const lore = [
    E('love-languages', 'The five love languages', ['love language', 'love languages', 'five love languages', '5 love languages', 'Gary Chapman', 'love language quiz'],
        'The five love languages are a popular framework from Gary Chapman\u2019s 1992 book The Five Love Languages: the idea that people give and feel love in different main ways. The five are words of affirmation, quality time, acts of service, receiving gifts and physical touch. Most people have a primary and a secondary one, and the way someone shows love is often the way they want to receive it, but not always. Couples often take the free online quiz together and compare results. It is self-help, not settled psychology: research gives it little support, and some people treat it as a fun shorthand, some swear by it, some roll their eyes. The common lesson is practical: love someone the way they feel it, not only the way you would.'),
    E('love-words', 'Love language: words of affirmation', ['words of affirmation', 'love language is words', 'verbal affirmation'],
        'Words of affirmation: feeling loved through what is said and written: specific compliments, praise, thanks, encouragement, "I\u2019m proud of you", "I love you" said often, notes and texts out of the blue. Specific beats generic ("the way you handled that call was brilliant" over "you\u2019re great"). What hurts most: criticism, harsh words, sarcasm at their expense, and silence, things that go unsaid. To love them: say the appreciation out loud, notice effort, praise them in front of others, leave a note. They tend to show love the same way: generous with praise and reassurance.'),
    E('love-time', 'Love language: quality time', ['quality time', 'love language is time', 'undivided attention'],
        'Quality time: feeling loved through undivided attention: being fully present together, phones down, eye contact, real conversation, shared activities, walks, cooking together, a planned evening or a lazy morning that is about the two of them. Length matters less than focus. What hurts most: distraction (half-listening, scrolling while they talk), cancelled plans, being fit in around everything else. To love them: make time on purpose, protect it, ask questions and listen to the answers, do things together.'),
    E('love-service', 'Love language: acts of service', ['acts of service', 'love language is service'],
        'Acts of service: feeling loved when someone does things to ease their load: making coffee before they wake, handling a chore they hate, fixing the thing that broke, running the errand, taking care of them when they are sick. Doing it unasked, and without keeping score, is what counts. What hurts most: laziness, broken promises to help, making more work for them, help given with resentment. To love them: notice what weighs on them and take it off their plate. They tend to show love by doing things rather than saying them, which a words person can miss.'),
    E('love-gifts', 'Love language: receiving gifts', ['receiving gifts', 'love language is gifts', 'gift giving love language'],
        'Receiving gifts: feeling loved through tangible tokens that show they were thought of: the snack they mentioned once, a souvenir, a flower, a small thing picked up on the way home, a well-chosen present on the day. It is the thought and the being-remembered that matters, not the price. What hurts most: a forgotten birthday or anniversary, a careless last-minute gift, gifts that show the giver never listened. To love them: remember the small things they say and bring them back as objects; mark occasions. They tend to give thoughtful little gifts themselves and keep the ones they receive.'),
    E('love-touch', 'Love language: physical touch', ['physical touch', 'love language is touch', 'physical affection'],
        'Physical touch: feeling loved through touch: holding hands, hugs, a hand on the back or knee, sitting close, cuddling on the couch, kisses hello and goodbye, playing with their hair, a back rub, and for partners sex and closeness afterward. Small casual touches through the day matter as much as big moments. What hurts most: coldness, being pushed away or untouched for long stretches, touch withheld in anger. To love them: reach for them often, without it always leading anywhere. They tend to show love by touch too, so they are often the ones who initiate it.'),
    E('love-mismatch', 'Love languages: when two people differ', ['love language mismatch', 'different love languages', 'speak different love languages', 'our love languages'],
        'When two people\u2019s love languages differ, both can be trying hard and neither feels it: one cleans the whole kitchen (acts of service) while the other wanted to hear "I missed you" (words); one plans a quiet night in (quality time) while the other wanted a hug at the door (touch). The fix is learning the other\u2019s language and using it on purpose, and naming what lands ("when you did X I felt really loved"). Someone can give in one language and need another; a giver of acts of service may feel unseen if no one says thank you. In a group of three or more, each person still has their own, so the same gesture lands differently on each.'),
];

const pack = {
    format: 'continuum-next/pack@1',
    id: 'love-languages', title: 'Love languages', version: '1.0.0', kind: 'switchable',
    describe: 'Each person has the love languages they feel most loved through and the ones they show love through (words of affirmation, quality time, acts of service, gifts, physical touch). The people in the scene carry one short line of them, and they act on it: they show love their own way, and a gesture in someone\u2019s own language visibly lands. Everyone knows their own. The campaign or you set them (People app); people the story makes up get theirs from the NPC profiles pack. Reference on the five languages is sent only when the story talks about them.',
    options: [],
    ops,
    rules,
    loreLimit: 3,
    loreNote: 'Love languages: use these to understand what is meant; each person\u2019s own languages are on their line under Present.',
    lore,
    promptNotes: '',
    extractionNotes: 'Love languages are kept in each person\u2019s profile; do not record them again as facts.',
};
fs.writeFileSync(new URL('./love-languages.pack.json', import.meta.url), JSON.stringify(pack, null, 2) + '\n');
console.log(`love-languages ${pack.version}: ${rules.length} rule, ${lore.length} lore entries`);
