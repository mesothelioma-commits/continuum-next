// Builds in-bed.pack.json: a switchable pack for sex scenes that follow each person's body. Arousal
// builds each story minute from what is being done to them, at the pace their sex profile sets;
// the story model gets their band (warming up, worked up, close, on the edge), their tells, and
// what they want next, and nobody comes before "close" unless the player's message makes them.
// Profiles come from the campaign (bed.profile) or the player (the People tab). Names no people or places.
import fs from 'fs';

const ch = (id, label) => ({ id, label });

const options = [
    { id: 'climax', label: 'Who decides when someone comes', kind: 'choice', default: 'mixed',
        choices: [ch('mixed', 'Mixed: they can come on their own, never before "close"'), ch('player', 'Only my messages'), ch('body', 'Their body: "on the edge" means they come')],
        describe: 'Your own character\u2019s orgasm is always your call. Your message can always make someone come.' },
    { id: 'discover', label: 'Discover profiles as you play', kind: 'toggle', default: false,
        describe: 'The People tab hides each character\u2019s sex profile until it shows up in a scene (what they want, their tells, their no\u2019s). The story model always knows it.' },
    { id: 'player-arousal', label: 'Track my character\u2019s arousal', kind: 'toggle', default: true,
        describe: 'The story shows how close your character is in their body (breath, how hard or wet); when they come stays your call.' },
];

const ops = [
    { op: 'bed.config', on: true },
    { op: 'bed.config', if: { climax: 'player' }, climax: 'player' },
    { op: 'bed.config', if: { climax: 'body' }, climax: 'body' },
    { op: 'bed.config', if: { climax: 'mixed' }, climax: 'mixed' },
    { op: 'bed.config', if: { discover: true }, discover: true },
    { op: 'bed.config', if: { 'player-arousal': false }, playerArousal: false },
];

const pack = {
    format: 'continuum-next/pack@1',
    id: 'in-bed', title: 'In bed: arousal and climax', version: '1.0.0', kind: 'switchable', adult: true,
    describe: 'Sex scenes follow each person\u2019s body. Arousal builds from what is being done to them, at the pace their profile sets (some acts work fast on someone, some slowly, and some can\u2019t finish them alone). The story is told how close each person is, their tells, and what they want next, one move at a time. Nobody comes before "close" unless your message makes them; your own character\u2019s orgasm is always yours to decide. Needs an Arousal meter from the campaign. Edit profiles in the People tab.',
    options,
    ops,
    rules: [],
    promptNotes: '',
    extractionNotes: 'In bed: the engine raises arousal from the acts and contacts you record, so record what is being done (act.set) and leave arousal to it during sex; add arousal yourself only for clear signs outside an act (a look, a dare, words). When someone comes, use the orgasm happening as usual.',
};
fs.writeFileSync(new URL('./in-bed.pack.json', import.meta.url), JSON.stringify(pack, null, 2) + '\n');
console.log(`in-bed ${pack.version}: ${options.length} options, ${ops.length} ops`);
