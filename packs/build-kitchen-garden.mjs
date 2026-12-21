// Builds kitchen-garden.pack.json. Prices are 2026 US grocery estimates. Times follow ordinary home
// recipes (cookies bake about 12 minutes, a yeast dough rises about 90). Potted herbs indoors dry out
// in about three days, wilt after that and grow back after a harvest in a week or two.
import fs from 'fs';
const $ = d => Math.round(d * 100);
const part = (id, name, by, life, symptom, failure, fix, extra = {}) => ({ id, name, by, life, symptom, failure, fix, ...extra });
const fix = (work, hours, parts, shop, difficulty, tools, skill = '') => ({ work, hours, partsCents: $(parts), shopCents: $(shop), skill, difficulty, tools });

const herbs = {
    op: 'gear.define', id: 'herb-pots', name: 'Potted herbs', kind: 'plant', words: ['herb', 'herbs', 'houseplant', 'basil', 'mint', 'rosemary', 'thyme', 'parsley', 'cilantro', 'chives', 'water the', 'windowsill', 'herb pots'],
    stats: [
        { id: 'water', name: 'Soil moisture', unit: '%', max: 100, min: 0, perDay: -30, low: 25, lowText: 'dry soil: needs watering', unitCents: 0 },
        { id: 'health', name: 'Health', unit: '%', max: 100, min: 0, perDay: 10, elsePerDay: -20, while: { stat: 'water', atLeast: 15 }, low: 45, lowText: 'wilting, yellowing leaves', zeroText: 'the herbs have died' },
        { id: 'growth', name: 'Growth', unit: '%', max: 100, min: 0, perDay: 5, elsePerDay: 0, while: { stat: 'health', atLeast: 50 }, ready: 60, readyText: 'full enough to harvest a good handful' },
    ],
    parts: [
        part('soil', 'Potting soil', 'days', 365, 'the soil is tired and compacted; growth is slow', 'the soil is exhausted: leaves come in small and pale',
            fix('repot with fresh soil', 0.75, 12, 0, 25, 'fresh potting soil and a bigger pot', 'gardening'), { failRate: 0.3 }),
    ],
    describe: 'Potted kitchen herbs: soil dries by about 30% a day, health falls when it is dry and recovers when watered, and they grow while healthy. Water with gear.fill stat water.',
};
const pantry = {
    op: 'gear.define', id: 'pantry', name: 'Pantry and fridge', kind: 'food', words: ['pantry', 'fridge', 'groceries', 'grocery', 'flour', 'sugar', 'butter', 'eggs', 'milk', 'yeast', 'ingredients', 'cupboard', 'nothing to eat'],
    stats: [
        { id: 'groceries', name: 'Groceries', unit: 'meals for two', max: 28, min: 0, low: 4, lowText: 'the fridge is nearly empty', unitCents: 1000, perDay: -0.4 },
        { id: 'flour', name: 'Flour', unit: 'lb', max: 10, min: 0, low: 1.5, unitCents: 90 },
        { id: 'sugar', name: 'Sugar', unit: 'lb', max: 4, min: 0, low: 0.75, unitCents: 100 },
        { id: 'butter', name: 'Butter', unit: 'sticks', max: 8, min: 0, low: 2, unitCents: 125 },
        { id: 'eggs', name: 'Eggs', unit: 'eggs', max: 18, min: 0, low: 3, unitCents: 40 },
        { id: 'milk', name: 'Milk', unit: 'cups', max: 16, min: 0, low: 2, unitCents: 25, perDay: -0.25 },
        { id: 'yeast', name: 'Yeast', unit: 'packets', max: 6, min: 0, low: 1, unitCents: 75 },
    ],
    parts: [],
    describe: 'What is in the kitchen: a week of groceries for two is about 21 meals ($10 a meal for two), and a little spoils each day. Restock with gear.fill (stat and amount; it pays per unit).',
};
const oven = {
    op: 'gear.define', id: 'oven', name: 'Oven', kind: 'appliance', words: ['oven', 'preheat', 'bake', 'baking', 'broil', 'stove'],
    stats: [],
    parts: [
        part('thermostat', 'Thermostat', 'days', 1825, 'it runs about 25 °F hot: things brown early', 'it runs wildly hot: bakes burn at the edges and stay raw inside',
            fix('building maintenance recalibrates it', 1, 0, 0, 40, 'an oven thermometer and the service manual', 'electronics repair'), { failRate: 0.3 }),
        part('element', 'Bake element', 'hours', 2500, 'the bottom heats unevenly: one side browns first', 'the bake element has burnt out: no heat from the bottom',
            fix('building maintenance replaces the element', 1, 45, 0, 35, 'a screwdriver and a nut driver, power off at the breaker', 'electronics repair'), { blocks: true, failRate: 0.4 }),
        part('seal', 'Door seal', 'days', 2555, 'heat leaks around the door: bakes take longer', 'the door seal is torn: it struggles to reach temperature',
            fix('replace the door seal', 0.5, 25, 0, 10, 'nothing'), { failRate: 0.3 }),
    ],
    describe: 'An apartment oven: hours baking (gear.use hours) and age. Repairs in a rental are the building\'s (shop = building maintenance, no charge).',
};
const knife = {
    op: 'gear.define', id: 'chefs-knife', name: "Chef's knife", kind: 'tool', words: ['knife', 'chop', 'dice', 'slice', 'mince', 'sharpen'],
    stats: [],
    parts: [
        part('edge', 'Edge', 'uses', 120, 'the edge is dull: it squashes tomatoes and slides off onion skin', 'it is dangerously dull: it slips instead of cutting',
            fix('sharpen the knife', 0.5, 0, 10, 20, 'a whetstone', 'cooking'), { failRate: 0.5 }),
    ],
    describe: 'A chef\'s knife: each meal cooked is a use (gear.use uses 1).',
};
const grill = {
    op: 'gear.define', id: 'gas-grill', name: 'Gas grill', kind: 'grill', words: ['grill', 'grilling', 'barbecue', 'bbq', 'propane'], fuelStat: 'propane', fuelPrice: 'Propane refill',
    stats: [{ id: 'propane', name: 'Propane', unit: 'lb', max: 20, min: 0, low: 3, lowText: 'the propane tank is nearly empty', unitCents: 150 }],
    parts: [
        part('grates', 'Grates', 'uses', 150, 'the grates are crusted: food sticks and tears', 'the grates have rusted through in spots',
            fix('scrub or replace the grates', 0.5, 40, 0, 5, 'a grill brush'), { failRate: 0.3 }),
        part('igniter', 'Igniter', 'uses', 400, 'the igniter clicks a few times before it catches', 'the igniter is dead: it needs a lighter',
            fix('replace the igniter', 0.5, 18, 0, 20, 'a screwdriver', 'electronics repair'), { failRate: 0.5 }),
    ],
    describe: 'A small gas grill: each cookout is a use; propane is used by gear.fill and drained with gear.set.',
};

const timer = (what, minutes, overAfter, done, over) => ({ what, minutes, ...(overAfter != null ? { overAfter } : {}), done, over });
const task = (id, name, skill, difficulty, hours, consumes, good, botched, words, extra = {}) =>
    ({ op: 'task.define', id, name, skill, difficulty, hours, tools: '', partsCents: 0, consumes, good, botched, words, ...extra });
const tasks = [
    task('bake-cookies', 'Bake cookies', 'baking', 15, 1, { flour: 0.6, sugar: 0.5, butter: 2, eggs: 1 },
        'golden edges and soft middles', 'they spread into one flat sheet; still edible', ['cookies', 'cookie'],
        { timer: timer('Cookies in the oven', 12, 4, 'golden at the edges; take them out', 'burnt on the bottom') }),
    task('bake-bread', 'Bake bread from scratch', 'baking', 40, 4, { flour: 1.5, yeast: 1 },
        'a crackling crust and an open crumb', 'dense and pale; it rose too little', ['bread', 'dough', 'loaf', 'knead', 'focaccia'],
        { timer: timer('Dough rising', 90, 90, 'doubled: ready to shape', 'over-proofed: it will collapse in the oven') }),
    task('bake-cake', 'Bake a layer cake', 'baking', 45, 3, { flour: 0.75, sugar: 0.75, butter: 2, eggs: 4, milk: 1 },
        'level layers, a moist crumb, smooth frosting', 'domed layers and frosting sliding off the side', ['cake', 'frosting', 'cupcake'],
        { timer: timer('Cake in the oven', 30, 8, 'a skewer comes out clean', 'dry and over-browned') }),
    task('pastry', 'Make pastry (pie crust or croissants)', 'baking', 60, 3, { flour: 0.75, butter: 3 },
        'flaky layers that shatter when bitten', 'the butter melted in: tough and greasy', ['pastry', 'croissant', 'pie crust', 'pie', 'tart'],
        { timer: timer('Pastry chilling', 30, null, 'cold enough to roll', '') }),
    task('quick-meal', 'Cook a quick meal', 'cooking', 10, 0.5, { groceries: 1 },
        'simple and good', 'a little overdone, eaten anyway', ['sandwich', 'quick meal', 'scrambled eggs', 'grilled cheese', 'ramen']),
    task('dinner', 'Cook dinner from scratch', 'cooking', 30, 1.5, { groceries: 1 },
        'a dinner worth sitting down for', 'one part burns while the other is still underdone', ['cook dinner', 'make dinner', 'cooking dinner', 'making dinner', 'stir-fry', 'pasta sauce']),
    task('guests', 'Cook for guests', 'cooking', 45, 3, { groceries: 3 },
        'everything lands on the table hot and at once', 'the main is late and the sides go cold', ['dinner party', 'cook for', 'guests over', 'have people over']),
    task('sauce', 'Make a tricky sauce (hollandaise, caramel)', 'cooking', 55, 0.5, { eggs: 2, butter: 2 },
        'silky and glossy', 'it splits (or the caramel seizes); start over', ['hollandaise', 'caramel', 'beurre blanc', 'sauce']),
    task('grill', 'Grill dinner', 'grilling', 25, 1, { groceries: 1 },
        'a good char and juicy inside', 'charred outside and underdone in the middle', ['grill', 'grilling', 'barbecue', 'bbq']),
    task('harvest', 'Harvest herbs', 'gardening', 5, 0.1, { growth: 20 },
        'a fragrant handful, cut just above the leaves', 'cut too low on one stem; that plant sulks for a week', ['harvest', 'snip', 'fresh basil', 'fresh herbs']),
    task('propagate', 'Propagate or repot herbs', 'gardening', 30, 0.75, {},
        'the cuttings root and new pots are thriving', 'transplant shock: droopy for a few days', ['propagate', 'cuttings', 'repot']),
];

const pack = {
    format: 'continuum-next/pack@1',
    id: 'kitchen-garden', title: 'Kitchen and herbs', version: '1.0.1',
    describe: 'Potted herbs that dry out, wilt, recover and grow on the clock; a pantry and fridge with groceries and baking staples that run out and partly spoil, restocked at per-unit prices; an oven, a chef\'s knife and a gas grill with wearing parts; kitchen timers that finish and spoil on time; and eleven skilled jobs (cookies, bread, cake, pastry, quick meals, dinner, cooking for guests, tricky sauces, grilling, harvesting and propagating herbs) that use up ingredients. Skills: baking, cooking, grilling, gardening.',
    ops: [herbs, pantry, oven, knife, grill, ...tasks],
    extractionNotes: 'Kitchen: watering the herbs is gear.fill on them with stat water. Buying groceries or staples is gear.fill on the pantry with the stat and amount (payFrom the account that pays). One of the listed cooking, baking or herb jobs actually done is task.do (it uses the ingredients and starts its timer); do not add skill.practice for it. Something timed that is not a listed job (a marinade, a pot of beans) is timer.start; taking something out or calling it off is timer.stop. Food eaten from the fridge without cooking a listed job is gear.set on the pantry (stats groceries, the new amount).',
    promptNotes: 'Kitchen readings are real: an empty pantry means a store run or takeout, a timer left too long spoils what is in it, and herbs that are not watered wilt. Never make up a shortage that is not listed.',
};
fs.writeFileSync(new URL('./kitchen-garden.pack.json', import.meta.url), JSON.stringify(pack, null, 2) + '\n');
console.log(`kitchen-garden ${pack.version}: ${pack.ops.filter(o => o.op === 'gear.define').length} profiles, ${tasks.length} jobs`);
