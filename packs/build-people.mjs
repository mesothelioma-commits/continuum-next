// Builds complete-people.pack.json: a switchable pack that makes sure everyone the story uses has a
// gender, pronouns, an age, anatomy and looks (and, in the scene, known clothes with the Outfits pack).
// Gaps are filled from what the chat already says, else by the background model, and locked against
// tracking (src/state/people.js). Names no people or places.
import fs from 'fs';

const options = [
    { id: 'auto', label: 'Fill gaps on their own', kind: 'toggle', default: true,
        describe: 'After a reply, anyone in the scene with a missing basic gets it filled: from what the chat already says first, then with one background model call for what is left (only when someone has a gap). Off: only when you press Fill in now in the People app.' },
];

const ops = [
    { op: 'person.config', on: true },
    { op: 'person.config', if: { auto: false }, auto: false },
];

const pack = {
    format: 'continuum-next/pack@1',
    id: 'complete-people', title: 'Complete people', version: '1.0.0', kind: 'switchable', adult: false,
    describe: 'Everyone in the scene has the basics: gender, pronouns, age, anatomy and looks. Each is read from wherever the chat already keeps it (the campaign\u2019s cast, an NPC profile, body measurements and facts); what is truly missing is filled from what the story says, else by the background model, and then locked: tracking never changes it, only you do, in the People app (which also shows what is missing, including clothes, an In bed profile or love languages when those packs are on).',
    options,
    ops,
    rules: [],
    promptNotes: '',
    extractionNotes: 'Complete people: someone\u2019s age, gender, pronouns and anatomy are kept by the engine; do not record them as facts again, and never change them.',
};
fs.writeFileSync(new URL('./complete-people.pack.json', import.meta.url), JSON.stringify(pack, null, 2) + '\n');
console.log(`complete-people ${pack.version}: ${options.length} options, ${ops.length} ops`);
