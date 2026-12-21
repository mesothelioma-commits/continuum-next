// Builds car-workshop.pack.json. Prices are 2026 US Pacific Northwest (shop = parts and labor at
// an independent garage; by hand = parts only). Intervals follow common owner's-manual schedules
// for a 2000s compact sedan; symptoms are the ones owners describe.
import fs from 'fs';
const $ = d => Math.round(d * 100);
const part = (id, name, by, life, symptom, failure, fix, extra = {}) => ({ id, name, by, life, symptom, failure, fix, ...extra });
const fix = (work, hours, parts, shop, difficulty, tools) => ({ work, hours, partsCents: $(parts), shopCents: $(shop), skill: 'car repair', difficulty, tools });
const parts = [
    part('oil', 'Engine oil and filter', 'miles', 5000, 'the maintenance light is on: the oil change is due', 'the oil is low and black; the engine ticks on cold starts and the oil light flickers in turns',
        fix('oil change', 0.75, 42, 79, 10, 'a drain pan, a 17 mm wrench, a filter wrench and ramps or jack stands'), { warnAt: 0.8, failAt: 1.6, failRate: 0.3 }),
    part('wipers', 'Wiper blades', 'days', 365, 'the wipers streak and judder in the rain', 'a wiper blade has torn and smears the windshield',
        fix('new wiper blades', 0.2, 32, 55, 2, 'nothing'), { failRate: 0.8 }),
    part('brakes', 'Front brake pads and rotors', 'miles', 40000, 'the front brakes squeal when stopping (the wear indicators)', 'metal-on-metal grinding from the front brakes; the pedal shudders',
        fix('front brake pads and rotors', 2, 165, 420, 35, 'a jack and stands, a lug wrench, a C-clamp and a socket set'), { failRate: 0.5 }),
    part('tires', 'Tires', 'miles', 50000, 'the tires are near the wear bars; it slides a little on wet roads', 'a tire is worn through to the cords',
        fix('four new tires, mounted and balanced', 1, 520, 620, 90, 'a tire machine and balancer (a shop job)'), { failRate: 0.3 }),
    part('battery', 'Battery', 'days', 1825, 'it cranks slowly on cold mornings', 'the battery is dead: it clicks and will not start',
        fix('new battery', 0.5, 160, 210, 10, 'a 10 mm wrench'), { blocks: true, failRate: 1.2 }),
    part('mounts', 'Engine mounts', 'miles', 150000, 'it shudders at idle and clunks when shifting into drive (worn engine mounts)', 'a broken engine mount: a heavy clunk and vibration on every gear change',
        fix('replace engine mounts', 3, 180, 620, 55, 'a jack, a block of wood and a socket set with extensions'), { failRate: 0.15 }),
    part('plugs', 'Spark plugs', 'miles', 105000, 'a slight misfire and a rough idle', 'the check-engine light flashes: a misfire under load',
        fix('spark plugs', 1, 52, 240, 25, 'a spark plug socket, an extension and a torque wrench'), { failRate: 0.4 }),
    part('transmission', 'Transmission fluid', 'miles', 30000, 'shifts feel late and a little harsh', 'the transmission slips between gears',
        fix('transmission drain and fill', 0.75, 48, 129, 20, 'a 3/8 in. ratchet and a funnel'), { failRate: 0.2 }),
    part('coolant', 'Coolant', 'miles', 100000, 'the temperature gauge creeps up in traffic', 'it overheats: steam from under the hood',
        fix('coolant flush', 1, 35, 150, 15, 'a drain pan and a funnel'), { blocks: true, failRate: 0.25 }),
    part('alternator', 'Alternator', 'miles', 180000, 'the headlights dim at idle', 'the battery light comes on and the car dies on the road',
        fix('replace the alternator', 2, 210, 520, 45, 'a socket set, a serpentine belt tool and a multimeter'), { blocks: true, failRate: 0.3 }),
    part('ac', 'A/C compressor', 'miles', 170000, 'the A/C blows cool, not cold', 'the A/C blows warm air',
        fix('replace the A/C compressor and recharge', 3, 380, 1150, 75, 'refrigerant recovery equipment (a shop job)'), { failRate: 0.2 }),
];
const pack = {
    format: 'continuum-next/pack@1',
    id: 'car-workshop', title: 'Car and workshop', version: '1.0.1',
    describe: 'A high-mileage 2000s compact sedan: fuel, miles, eleven wearing parts with symptoms and failures, shop and by-hand repairs with a car-repair skill, and travel by car, bus, rideshare, ferry, bike or on foot. Bind it in the campaign with gear.fit on the car item (current readings) and skill.set for whoever works on it.',
    ops: [
        { op: 'gear.define', id: 'compact-sedan', name: '2000s compact sedan', kind: 'vehicle', fuelStat: 'fuel', fuelPrice: 'Gas',
          stats: [{ id: 'fuel', name: 'Fuel', unit: 'gal', max: 13.2, min: 0 }, { id: 'odometer', name: 'Odometer', unit: 'mi', min: 0 }],
          economy: { city: 25, highway: 33 }, parts,
          describe: 'A 2000s compact sedan: reliable, cheap to fix, and at high mileage things start to need attention.' },
    ],
    extractionNotes: 'Vehicles: when people drive somewhere, record travel with by set to the car (it moves the car, uses fuel and adds miles); walking to the next room is not travel, and never move a car with item.move. A fill-up is gear.fill (payFrom the account that pays). A repair or maintenance actually done is gear.service with the part id and by (shop, or the person who did it), payFrom when it is paid. Something breaking in the story is gear.set with the part and failed true. Time spent working on the car by hand is also skill.practice (car repair).',
    promptNotes: 'Vehicles and gear readings are real: a quarter tank is a quarter tank, and a problem listed there shows when it is used (sounds, warning lights, how it drives) and does not fix itself. A vehicle with no problem listed runs fine: never make up a reading or a fault.',
};
fs.writeFileSync(new URL('./car-workshop.pack.json', import.meta.url), JSON.stringify(pack, null, 2) + '\n');
console.log(`car-workshop ${pack.version}: ${parts.length} parts`);
