// Builds personalities.pack.json: a switchable pack that gives people a deeper personality (a core,
// chosen contradictions, how they act by situation, the history that explains it, where they are
// heading), built by the background model and kept in full; the prompt gets only the lines the scene
// calls for. Growth comes as suggested changes the player accepts or dismisses. Names no people or places.
import fs from 'fs';

const options = [
    { id: 'auto', label: 'Build on their own', kind: 'toggle', default: true,
        describe: 'After a reply, the background model builds the personality of one made-up person who has been around on three story days and has none yet (one call per person). The campaign\u2019s own characters are only built when you ask, and only to fill gaps. Off: only when you press Build in the People app.' },
];

const ops = [
    { op: 'persona.config', on: true },
    { op: 'persona.config', if: { auto: false }, auto: false },
];

const rules = [
    {
        id: 'personalities',
        when: { option: {} },
        note: 'Personalities: someone with a "personality" line acts from it: their core belief and attachment shape what they want and fear, the situation lines say how they behave right now (with a tell others could notice), and a contradiction is part of them, not a mistake. Show it in what they do and say, never by naming it or explaining their psychology.',
    },
];

const pack = {
    format: 'continuum-next/pack@1',
    id: 'personalities', title: 'Personalities', version: '1.0.0', kind: 'switchable',
    describe: 'A deeper, more realistic personality for anyone: their traits, values, attachment and a core belief; two or three contradictions that make them feel real; how they act stressed, hurt, in a fight, jealous, secure, with strangers, drunk or high, at the center of attention and sad; the history that explains it; and where they are heading. Built by the background model from what the story says (plus a few words of yours, if you like), shown in the People app with the made-up parts marked, editable, and saved only when you say. The campaign\u2019s own characters only get what their story leaves open. Only the two to four lines the scene calls for go into the prompt. After big moments the story can suggest a change, for you to accept or dismiss.',
    options,
    ops,
    rules,
    promptNotes: '',
    extractionNotes: 'Personalities: when something in these messages changes how someone with a personality will feel or act from now on (a first, a betrayal, a confession, a fear faced, trust won or lost), propose it once with {"op":"persona.suggest","who":"Name","change":"one sentence: how they are different now","why":"what happened"}. Rarely: only real turning points, never moods, plans or one-off reactions. The player decides.',
};
fs.writeFileSync(new URL('./personalities.pack.json', import.meta.url), JSON.stringify(pack, null, 2) + '\n');
console.log(`personalities ${pack.version}: ${options.length} option, ${rules.length} rule`);
