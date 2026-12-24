// Builds npcs.pack.json: a switchable pack that gives people the story makes up (a fan met in
// person, someone at a bar, a neighbor) a full profile, written once by the background model from
// what the story already said about them, with their age, background and identity locked.
// Names no people or places.
import fs from 'fs';

const options = [
    { id: 'auto', label: 'Write profiles on their own', kind: 'toggle', default: true,
        describe: 'After a reply, the background model profiles one new person who has none yet (one call per person, not per reply). Off: only when you ask in the People app.' },
];

const ops = [
    { op: 'npc.config', on: true },
    { op: 'npc.config', if: { auto: false }, auto: false },
];

const pack = {
    format: 'continuum-next/pack@1',
    id: 'npcs', title: 'NPC profiles', version: '1.0.0', kind: 'switchable', adult: true,
    describe: 'People the story makes up as it goes get a full profile once, written from what the story already said about them: age, pronouns, where they are from, job, looks, background, personality, voice, anatomy, what they would and would not do, and an In bed profile like the campaign\u2019s characters. Their age, origin and job are locked; only you change them. The story is given a one-line identity while they are in the scene and a shorter one when they are elsewhere; their In bed profile only during sex. The campaign\u2019s own characters are never touched.',
    options,
    ops,
    rules: [],
    promptNotes: '',
    extractionNotes: 'NPC profiles: someone\u2019s age, where they are from and their job are kept in their profile; do not record them again as facts, and never change them.',
};
fs.writeFileSync(new URL('./npcs.pack.json', import.meta.url), JSON.stringify(pack, null, 2) + '\n');
console.log(`npcs ${pack.version}: ${options.length} options, ${ops.length} ops`);
