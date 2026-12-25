// Builds own-choices.pack.json: a narration pack for any campaign that keeps other characters'
// choices their own. What the player's message has another character do is read as the player's
// attempt (src/attempts.js), and that character answers it from their stances and the moment.
// Nothing is taken out of the player's message. Names no people or places.
import fs from 'fs';

const ch = (id, label) => ({ id, label });

const options = [
    // v1.1.0: Firm (the default) says every message that the others decide what they do; Lighter is the 1.0 behaviour.
    { id: 'strict', label: 'What your narration of others counts as', kind: 'choice', default: 'firm', choices: [ch('firm', 'Firm: only what you try and hope; they decide everything they do and say'), ch('hope', 'Lighter: they go along unless it is against their stances')],
        describe: 'Firm tells the story, every message, that the others make their own choices, with each one\'s mood and what they do not want. Lighter steps in only when your message names them or something they dislike.' },
    { id: 'say', label: 'How they say no', kind: 'choice', default: 'character', choices: [ch('character', 'Their own way (playful to firm, as they feel)'), ch('gentle', 'Always gently'), ch('direct', 'Always plainly')],
        describe: 'The tone of a no or a not now. A hard limit is always firm.' },
    { id: 'maybe', label: 'Can a maybe become a yes?', kind: 'choice', default: 'moment', choices: [ch('moment', 'Yes, in the moment, on their terms'), ch('talk', 'Only by talking it over outside the moment'), ch('never', 'No: anything short of yes is a no')],
        describe: 'For things they dislike or have no strong feeling about. Things they like are a yes; hard limits never move; an agreement both said a sober yes to is a yes.' },
    { id: 'pushing', label: 'Pushing past a no has lasting effects', kind: 'toggle', default: true,
        describe: 'Pressing again after a no costs trust and adds resentment; they remember it for 12 hours, and a third push ends the scene.' },
    { id: 'general', label: 'Everything written for others is a hope', kind: 'toggle', default: true,
        describe: 'Small things they would do anyway still happen; the rest is theirs to decide.' },
];

const rules = [
    { id: 'own-will', when: { option: { general: true } },
        note: 'The player writes only for their own character. Everyone else keeps their own will: what the player\u2019s message says another character does, says, feels or knows is the player\u2019s hope or attempt, and they go along only when it fits who they are and how they feel right now. Small, in-character things simply happen; anything they would not do, they do not do, and the reply shows their reaction in the story, never a note outside it.' },
    { id: 'answers', when: { option: { general: false } },
        note: 'Other characters keep their own will. When a scene note says how they answer the player\u2019s message, that answer stands: write it in the story, in their voice, never as a note outside it.' },
];

const pack = {
    format: 'continuum-next/pack@1',
    id: 'own-choices', title: 'Their own choices', version: '1.1.0', kind: 'narration', adult: false, attempts: true,
    describe: 'Other characters keep their own will. Your message writes only for your character: what it says the others do, say or feel is what you try and hope for, and the reply decides what they really do from who they are and how they feel right now. When your message has someone do something they would not (a sex act they dislike, money they do not have, a secret they do not know, agreeing to something), the reply shows them answering it in the story: yes, yes on their terms, not now, or no, from how they feel about it and the moment. Nothing in your message is hidden from the story model. Pushing past a no can cost trust.',
    options,
    rules,
    promptNotes: '',
    extractionNotes: 'Their own choices: what the player\u2019s message has another character do is only an attempt; record what the reply shows actually happened. Pushing has lasting effects in this chat: {{opt.pushing}}. If yes, send push.record when a character clearly said no and the player\u2019s character pressed again in the same stretch (asked again, kept going, pressed); never for a first ask. If no, never send push.record.',
};
fs.writeFileSync(new URL('./own-choices.pack.json', import.meta.url), JSON.stringify(pack, null, 2) + '\n');
console.log(`own-choices ${pack.version}: ${options.length} options, ${rules.length} rules`);
