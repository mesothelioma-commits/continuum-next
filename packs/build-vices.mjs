// Builds vices.pack.json: a switchable pack for drinking, smoking and party drugs. Each substance
// comes on over time, wears off at its own rate, leaves a hangover or comedown after a big night,
// builds tolerance with regular use, and has a line for mixing with others. A chat switches the
// pack on in the Packs tab and picks which substances are in play. Names no people or places.
import fs from 'fs';

const ch = (id, label) => ({ id, label });
const B = (atLeast, text) => ({ atLeast, text });
const F = (id, name, amount, onsetMin, effects) => ({ id, name, amount, onsetMin, ...(effects ? { effects } : {}) });
const A = (peakAtLeast, hours, text) => ({ peakAtLeast, hours, text });
// A stash: what it comes in, how much it holds (in the substance's unit), which forms it feeds, its price in cents.
const S = (id, name, holds, forms, cents) => ({ id, name, holds, forms, cents });
const C = (afterHours, text) => ({ afterHours, text });

const options = [
    { id: 'alcohol', label: 'Alcohol', kind: 'toggle', default: true, group: 'In play', describe: 'Beer, wine, shots and cocktails.' },
    { id: 'cannabis', label: 'Cannabis', kind: 'toggle', default: true, group: 'In play', describe: 'Joints, bong hits, vape pulls and edibles (which take over an hour to come on).' },
    { id: 'caffeine', label: 'Caffeine', kind: 'toggle', default: true, group: 'In play', describe: 'Coffee, espresso, tea and energy drinks.' },
    { id: 'nicotine', label: 'Nicotine', kind: 'toggle', default: false, group: 'In play', describe: 'Cigarettes, nicotine vapes and cigars.' },
    { id: 'party', label: 'MDMA and cocaine', kind: 'toggle', default: false, group: 'In play', describe: 'Pills and lines, with a comedown after.' },
    { id: 'psychedelics', label: 'Psychedelics', kind: 'toggle', default: false, group: 'In play', describe: 'Mushrooms and LSD: long, deep trips and a tender afterglow.' },
    { id: 'supply', label: 'Supply and cost', kind: 'toggle', default: false, group: 'Extras',
        describe: 'Bottles, eighths and packs run out as they are used, and buying more costs money at typical prices. A drink at a bar takes nothing from home.' },
    { id: 'cravings', label: 'Cravings and dependence', kind: 'toggle', default: false, group: 'Extras',
        describe: 'A regular (tolerance built up) who goes without wants it, more the longer it goes: a want, never an order.' },
    { id: 'hangovers', label: 'Hangovers and comedowns', kind: 'choice', default: 'normal',
        choices: [ch('none', 'None'), ch('light', 'Light (half as long)'), ch('normal', 'Normal'), ch('harsh', 'Harsh (half again as long)'), ch('brutal', 'Brutal (twice as long)')],
        describe: 'How long the morning after lasts. Only a real night brings one on.' },
];

const SCALE = { none: 0, light: 0.5, harsh: 1.5, brutal: 2 };

const substances = [
    { if: { alcohol: true }, id: 'alcohol', name: 'Alcohol', unit: 'drinks', max: 20, clearPerHour: 1,
        describe: 'Standard drinks: a beer, a glass of wine or a shot is one.',
        bands: [B(0.5, 'tipsy'), B(3, 'buzzed: loose, louder, warm'), B(5, 'drunk: clumsy hands, slower words, bold'), B(8, 'very drunk: unsteady, slurring, poor coordination and memory'), B(12, 'dangerously drunk: can barely stand, may be sick or pass out')],
        forms: [F('beer', 'Beer', 1, 20, { bladder: 20, thirst: -15 }), F('wine', 'Glass of wine', 1, 20, { bladder: 12, thirst: -10 }), F('shot', 'Shot', 1, 10, { bladder: 4 }), F('cocktail', 'Cocktail', 1.5, 20, { bladder: 10, thirst: -5 })],
        after: [A(3, 4, 'a little rough: dry mouth, dull head'), A(5, 8, 'hungover: headache, dry mouth, queasy, light and noise hurt'), A(8, 14, 'badly hungover: pounding head, nausea, wiped out')],
        tolerance: { perUse: 0.02, max: 0.6, fadeDays: 21, text: 'a practiced drinker: it shows less than the count says' },
        stashes: [S('wine-bottle', 'Bottle of wine', 5, ['wine'], 1800), S('six-pack', 'Six-pack of beer', 6, ['beer'], 1400), S('liquor-bottle', 'Bottle of liquor', 17, ['shot', 'cocktail'], 3200)],
        dependentAt: 0.5, cravings: [C(20, 'wants a drink'), C(48, 'shaky and short-tempered without a drink')],
        mixes: [{ with: 'cannabis', text: 'crossfaded: the high hits harder, dizzy, the room may spin' }, { with: 'cocaine', text: 'the coke masks how drunk they are: they feel sharper than they are and drink faster' }, { with: 'mdma', text: 'the roll goes muddy and they dry out fast: they need water' }] },
    { if: { cannabis: true }, id: 'cannabis', name: 'Cannabis', unit: 'hits', max: 12, halfLifeMin: 150,
        describe: 'A bong hit is one; a puff of a joint or a vape pull is half; an edible is three and comes on slowly.',
        bands: [B(0.5, 'a little high: relaxed, giggly'), B(2, 'high: slow, hungry, everything funny or fascinating'), B(5, 'very high: heavy-lidded, losing the thread mid-sentence'), B(9, 'greened out: dizzy, sweaty, anxious, needs to lie down')],
        forms: [F('bong', 'Bong hit', 1, 5), F('joint', 'Puff of a joint', 0.5, 5), F('vape', 'Vape pull', 0.5, 5), F('edible', 'Edible (10 mg)', 3, 75, { hunger: 10 })],
        after: [A(5, 6, 'foggy: slow, dry-eyed, hungry')],
        tolerance: { perUse: 0.03, max: 1.5, fadeDays: 14, text: 'a daily smoker: it takes a lot more to get them really high' },
        stashes: [S('eighth', 'Eighth of weed', 14, ['bong', 'joint'], 3500), S('vape-cart', 'Weed vape cartridge', 20, ['vape'], 4000), S('gummies', 'Pack of edibles', 30, ['edible'], 2500)],
        dependentAt: 0.8, cravings: [C(12, 'wants to smoke'), C(36, 'irritable, restless and sleeping badly without weed')],
        mixes: [{ with: 'mushrooms', text: 'the weed deepens the trip and can tip it into overwhelming' }, { with: 'lsd', text: 'the weed deepens the trip and can tip it into overwhelming' }] },
    { if: { caffeine: true }, id: 'caffeine', name: 'Caffeine', unit: 'cups', max: 10, halfLifeMin: 300,
        describe: 'A cup of coffee or an espresso is one; tea is half; an energy drink one and a half.',
        bands: [B(1, 'caffeinated: alert'), B(3, 'wired: talking fast, restless'), B(5, 'jittery: racing heart, shaky hands, can\u2019t sit still')],
        forms: [F('coffee', 'Cup of coffee', 1, 20, { bladder: 12, thirst: -20 }), F('espresso', 'Espresso', 1, 10, { bladder: 4 }), F('tea', 'Cup of tea', 0.5, 20, { bladder: 10, thirst: -20 }), F('energy-drink', 'Energy drink', 1.5, 15, { bladder: 15, thirst: -15 })],
        after: [A(3, 3, 'caffeine crash: tired, foggy, a little headachy')],
        tolerance: { perUse: 0.05, max: 1, fadeDays: 7, text: 'a heavy coffee drinker: it barely touches them' },
        stashes: [S('coffee-bag', 'Bag of coffee', 40, ['coffee', 'espresso'], 1600), S('energy-pack', 'Four-pack of energy drinks', 6, ['energy-drink'], 1000)],
        dependentAt: 0.5, cravings: [C(14, 'needs coffee: headachy and slow'), C(30, 'caffeine withdrawal: pounding head, foggy')] },
    { if: { nicotine: true }, id: 'nicotine', name: 'Nicotine', unit: 'cigarettes', max: 10, halfLifeMin: 120,
        describe: 'A cigarette is one; a vape pull a fifth; a cigar two.',
        bands: [B(0.5, 'a nicotine buzz: calm, a little light-headed'), B(3, 'too much nicotine: queasy, clammy, head spinning')],
        forms: [F('cigarette', 'Cigarette', 1, 2), F('nic-vape', 'Nicotine vape pull', 0.2, 2), F('cigar', 'Cigar', 2, 5)],
        tolerance: { perUse: 0.1, max: 2, fadeDays: 10, text: 'a regular smoker: no buzz anymore, just relief' },
        stashes: [S('cigarettes', 'Pack of cigarettes', 20, ['cigarette'], 1200), S('nic-vape-pen', 'Nicotine vape', 40, ['nic-vape'], 2000), S('cigar-box', 'Box of cigars', 10, ['cigar'], 4000)],
        dependentAt: 0.6, cravings: [C(2, 'wants a cigarette'), C(8, 'craving one hard: irritable, fidgety, distracted')] },
    { if: { party: true }, id: 'mdma', name: 'MDMA', unit: 'pills', max: 4, halfLifeMin: 180,
        describe: 'A pill is one; half a pill a half. Comes on in about 45 minutes.',
        bands: [B(0.2, 'a warm glow: chatty, open'), B(0.6, 'rolling: euphoric, touch feels amazing, loves everyone, jaw tight'), B(1.5, 'rolling hard: overheated, eyes wobbling, jaw clenching, needs water and air')],
        forms: [F('pill', 'Pill', 1, 45, { thirst: 20 }), F('half-pill', 'Half a pill', 0.5, 40, { thirst: 10 })],
        after: [A(0.5, 24, 'the comedown: low, drained, flat, a little sad'), A(1.5, 48, 'a hard comedown: empty, teary, exhausted')],
        tolerance: { perUse: 0.3, max: 2, fadeDays: 30, text: 'used too often lately: the magic is fading' },
        stashes: [S('pills', 'Baggie of pills', 2, ['pill', 'half-pill'], 4000)],
        mixes: [{ with: 'cocaine', text: 'the coke fights the roll: edgy and heart racing instead of warm' }] },
    { if: { party: true }, id: 'cocaine', name: 'Cocaine', unit: 'lines', max: 10, halfLifeMin: 45,
        describe: 'A line is one; a bump half. Hits in minutes, fades within the hour.',
        bands: [B(0.5, 'a sharp lift: alert, confident'), B(2, 'high: talking fast, restless, sniffing, sure of everything'), B(5, 'too much: heart pounding, jaw grinding, paranoid edges')],
        forms: [F('line', 'Line', 1, 3), F('bump', 'Bump', 0.5, 2)],
        after: [A(2, 4, 'coming down: flat, irritable, wanting another line'), A(5, 10, 'a hard comedown: anxious, wrecked, can\u2019t sleep')],
        tolerance: { perUse: 0.05, max: 1, fadeDays: 7, text: 'used to it: it takes more lines to get there' },
        stashes: [S('coke-gram', 'Gram of coke', 10, ['line', 'bump'], 8000)],
        dependentAt: 0.6, cravings: [C(24, 'keeps thinking about another line')] },
    { if: { psychedelics: true }, id: 'mushrooms', name: 'Mushrooms', unit: 'grams', max: 8, halfLifeMin: 120,
        describe: 'Dried grams; about an hour to come on, four to six hours in all.',
        bands: [B(0.3, 'a little lit up: colors brighter, giggly'), B(1, 'tripping: patterns breathe, time stretches, feelings run deep'), B(3, 'tripping hard: the world melts, the self loosens; needs a calm place and a steady friend')],
        forms: [F('mushrooms', 'Gram of mushrooms', 1, 50), F('mushroom-tea', 'Cup of mushroom tea', 1, 25, { thirst: -15, bladder: 10 })],
        after: [A(1, 12, 'the afterglow: tired, tender, thoughtful')],
        tolerance: { perUse: 0.5, max: 3, fadeDays: 5, text: 'tripped recently: it hits softer' },
        stashes: [S('mushroom-eighth', 'Eighth of mushrooms', 3.5, ['mushrooms', 'mushroom-tea'], 3000)],
        mixes: [{ with: 'lsd', text: 'both at once: an overwhelming, unpredictable trip' }] },
    { if: { psychedelics: true }, id: 'lsd', name: 'LSD', unit: 'tabs', max: 4, halfLifeMin: 240,
        describe: 'A tab is one; half a tab a half. About an hour to come on, eight to twelve hours in all.',
        bands: [B(0.2, 'a light shimmer: everything a bit more interesting'), B(0.6, 'tripping: visuals, time stretching, everything profound'), B(1.5, 'tripping hard: lost in it, hard to talk, needs a calm place and a steady friend')],
        forms: [F('tab', 'Tab', 1, 60), F('half-tab', 'Half a tab', 0.5, 60)],
        after: [A(0.6, 10, 'the afterglow: wrung out, can\u2019t sleep yet, reflective')],
        tolerance: { perUse: 0.6, max: 3, fadeDays: 5, text: 'tripped recently: it hits softer' },
        stashes: [S('tabs', 'Strip of tabs', 5, ['tab', 'half-tab'], 5000)] },
];

const ops = [
    ...substances.map(({ if: cond, ...d }) => ({ op: 'substance.define', if: cond, ...d })),
    ...Object.entries(SCALE).map(([k, v]) => ({ op: 'substance.config', if: { hangovers: k }, afterScale: v })),
    { op: 'substance.config', if: { supply: true }, supply: true },
    { op: 'substance.config', if: { cravings: true }, cravings: true },
    // What a stash costs at a store, liquor store, dispensary or from a dealer (only with supply on).
    ...substances.flatMap(x => (x.stashes ?? []).map(st => ({ op: 'price.set', if: { supply: true, [Object.keys(x.if)[0]]: true }, item: st.name, cents: st.cents, per: 'each' }))),
];

const btn = (id, label, cond, draft, form) => ({ id, label, group: 'Vices', if: cond, draft, ops: [{ op: 'substance.use', who: '{{player}}', form }] });
const actions = [
    btn('beer', 'Beer', { alcohol: true }, '*I drink a beer.*', 'beer'),
    btn('wine', 'Wine', { alcohol: true }, '*I drink a glass of wine.*', 'wine'),
    btn('shot', 'Shot', { alcohol: true }, '*I take a shot.*', 'shot'),
    btn('cocktail', 'Cocktail', { alcohol: true }, '*I drink a cocktail.*', 'cocktail'),
    btn('bong', 'Bong hit', { cannabis: true }, '*I take a hit from the bong.*', 'bong'),
    btn('joint', 'Joint', { cannabis: true }, '*I take a puff from the joint.*', 'joint'),
    btn('vape', 'Vape', { cannabis: true }, '*I take a pull from the vape pen.*', 'vape'),
    btn('edible', 'Edible', { cannabis: true }, '*I eat an edible.*', 'edible'),
    btn('coffee', 'Coffee', { caffeine: true }, '*I drink a cup of coffee.*', 'coffee'),
    btn('cigarette', 'Cigarette', { nicotine: true }, '*I smoke a cigarette.*', 'cigarette'),
    btn('pill', 'Pill', { party: true }, '*I take a pill.*', 'pill'),
    btn('line', 'Line', { party: true }, '*I do a line.*', 'line'),
    btn('mushrooms', 'Mushrooms', { psychedelics: true }, '*I eat a gram of mushrooms.*', 'mushrooms'),
    btn('tab', 'Tab', { psychedelics: true }, '*I put a tab on my tongue.*', 'tab'),
];

const rules = [
    // Only while someone has something in them (a meter the options left out is simply absent).
    { id: 'let-it-show', when: { any: substances.map(x => ({ meter: x.id, owner: '*', atLeast: 0.2 })) },
        note: 'Under the influence: let each person\u2019s level show in how they talk, move and choose, at the strength listed for them now, and no stronger or weaker. Nobody sobers up, comes on or comes down faster than the clock says; an edible or a pill that has not kicked in yet is felt as nothing, or barely. The morning after is felt until it is listed as over.' },
];

const pack = {
    format: 'continuum-next/pack@1',
    id: 'vices', title: 'Vices', version: '1.1.0', kind: 'switchable', adult: false,
    describe: 'Drinking, smoking and party drugs, tracked over time: each takes its real time to come on and wear off, a big night brings a hangover or comedown, regular use builds tolerance, and mixing two has its own effect. Pick which ones are in play; each brings its own buttons.',
    options,
    ops,
    actions,
    rules,
    promptNotes: '',
    extractionNotes: 'Vices: every drink, hit, puff, pull, pill, line or tab actually taken in these messages is substance.use with who and form, one per person (count for several: two shots is count 2). A shared joint is one joint puff per pull, for each person who pulls on it. Nothing for drinks only offered, poured or held, or for a use that only gets talked about.',
};
fs.writeFileSync(new URL('./vices.pack.json', import.meta.url), JSON.stringify(pack, null, 2) + '\n');
console.log(`vices ${pack.version}: ${substances.length} substances, ${actions.length} buttons, ${options.length} options`);
