// Builds outfits.pack.json: a switchable pack that dresses people when the story has not said what
// they wear. The background model picks from their description, facts and the clothes they own, the
// place, the hour, the weather and the day's plans (src/state/outfits.js). Names no people or places.
import fs from 'fs';

const options = [
    { id: 'auto', label: 'Pick outfits on their own', kind: 'toggle', default: true,
        describe: 'After a reply, when someone in the scene has no clothes recorded, the background model picks what they have on (one call, only when someone needs it). Off: only when you ask in the People app.' },
];

const ops = [
    { op: 'outfit.config', on: true },
    { op: 'outfit.config', if: { auto: false }, auto: false },
];

const pack = {
    format: 'continuum-next/pack@1',
    id: 'outfits', title: 'Outfits', version: '1.0.0', kind: 'switchable', adult: false,
    describe: 'When someone in the scene has no clothes recorded, the background model picks what they are wearing: from their description, facts and the clothes they own, the place, the hour, the weather and the day\u2019s plans (gym clothes before the gym, a shoot\u2019s wardrobe on a filming day, sleepwear or nothing in bed). The pick is real clothing the story keeps to, marked as picked until the story shows it; anything the story puts on them instead replaces it. Pick or re-pick anyone from the People app.',
    options,
    ops,
    rules: [],
    promptNotes: '',
    extractionNotes: 'Outfits: clothes marked [picked, not yet described] are already on. When the story describes them, there is nothing to record; when it shows the person in something else, record what it shows as usual (that replaces the pick).',
};
fs.writeFileSync(new URL('./outfits.pack.json', import.meta.url), JSON.stringify(pack, null, 2) + '\n');
console.log(`outfits ${pack.version}: ${options.length} options, ${ops.length} ops`);
