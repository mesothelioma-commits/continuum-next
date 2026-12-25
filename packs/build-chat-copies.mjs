// Builds a switchable copy of each campaign gear pack (gear, skilled jobs, shoot ideas), so any chat can
// switch it on from the library. The originals stay campaign building blocks, merged when a campaign
// is built. Run after the gear packs' own build scripts. Names no people or places.
import fs from 'fs';

const SOURCES = ['adult-studio', 'car-workshop', 'computers-electronics', 'fitness-outdoors', 'kitchen-garden', 'photo-video'];
for (const id of SOURCES) {
    const src = JSON.parse(fs.readFileSync(new URL(`./${id}.pack.json`, import.meta.url), 'utf8'));
    const pack = {
        format: src.format,
        id: `${id}-chat`, title: src.title, version: src.version, kind: 'switchable',
        ...(id === 'adult-studio' ? { adult: true } : {}),
        describe: `${src.describe} Switch it on in any chat; a campaign that already includes it needs nothing more. Gear works on items fitted with it; skilled jobs and ideas work straight away.`,
        options: [],
        ops: src.ops,
        rules: [],
        promptNotes: src.promptNotes ?? '',
        extractionNotes: src.extractionNotes ?? '',
    };
    fs.writeFileSync(new URL(`./${pack.id}.pack.json`, import.meta.url), JSON.stringify(pack, null, 2) + '\n');
    console.log(`${pack.id} ${pack.version}: ${pack.ops.length} ops`);
}
