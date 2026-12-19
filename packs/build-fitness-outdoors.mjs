// Builds fitness-outdoors.pack.json. Gear lives are common guidance: running shoes about 400 miles,
// a yoga mat a year or two of regular practice, hiking boots several hundred trail days. Soreness is
// ordinary delayed muscle soreness: it fades over a day or two.
import fs from 'fs';
const $ = d => Math.round(d * 100);
const part = (id, name, by, life, symptom, failure, fix, extra = {}) => ({ id, name, by, life, symptom, failure, fix, ...extra });
const fix = (work, hours, parts, shop, difficulty, tools, skill = '') => ({ work, hours, partsCents: $(parts), shopCents: $(shop), skill, difficulty, tools });

const soreness = {
    op: 'meter.define', id: 'soreness', name: 'Muscle soreness', min: 0, max: 100, rest: 0, decayPerHour: 1.2,
    bands: [{ atLeast: 0, text: '' }, { atLeast: 20, text: 'a little stiff' }, { atLeast: 45, text: 'sore: feels it climbing stairs and sitting down' }, { atLeast: 70, text: 'very sore: moves carefully' }],
    describe: 'Muscle soreness after hard exercise; fades by itself over a day or two.',
};
const mat = {
    op: 'gear.define', id: 'yoga-mat', name: 'Yoga mat', kind: 'fitness', words: ['yoga mat'],
    stats: [],
    parts: [part('surface', 'Surface', 'uses', 500, 'the grip is wearing thin: hands slide in down dog', 'the surface is worn through and slippery',
        fix('replace the mat', 0, 0, 45, 0, 'nothing'), { failRate: 0.3 })],
    describe: 'A yoga mat: each session is a use.',
};
const shoes = {
    op: 'gear.define', id: 'running-shoes', name: 'Running shoes', kind: 'fitness', words: ['running shoes', 'sneakers', 'go for a run', 'jog', 'jogging'],
    stats: [],
    parts: [part('cushion', 'Cushioning', 'miles', 400, 'the cushioning is going flat: knees notice after a few miles', 'the midsoles are dead: shins and knees ache after runs',
        fix('buy new running shoes', 0, 0, 130, 0, 'nothing'), { failRate: 0.3 })],
    describe: 'Running shoes: miles run wear them out.',
};
const boots = {
    op: 'gear.define', id: 'hiking-boots', name: 'Hiking boots', kind: 'outdoor', words: ['hiking boots', 'boots', 'hike', 'trail', 'trailhead'],
    stats: [],
    parts: [
        part('tread', 'Tread', 'uses', 300, 'the tread is wearing smooth: slick on wet rock and roots', 'the tread is bald: slipping on every wet slope',
            fix('resole or replace the boots', 0, 0, 160, 0, 'nothing'), { failRate: 0.3 }),
        part('waterproofing', 'Waterproofing', 'days', 365, 'wet grass soaks through by midday', 'they leak: wet socks within the hour',
            fix('re-treat the waterproofing', 0.5, 12, 0, 5, 'waterproofing wax or spray'), { failRate: 0.4 }),
    ],
    describe: 'Hiking boots: each hike is a use; waterproofing wears with time.',
};

const task = (id, name, skill, difficulty, hours, effects, good, botched, words, extra = {}) =>
    ({ op: 'task.define', id, name, skill, difficulty, hours, tools: '', partsCents: 0, effects, good, botched, words, ...extra });
const tasks = [
    task('yoga-class', 'Yoga session', 'yoga', 15, 1.25, { energy: -10, soreness: 4 },
        'loose, warm and calm afterwards', 'a wobbly balance pose and a laugh; still a good session', ['yoga', 'flow class', 'vinyasa'],
        { habit: ['yoga'], wear: { profile: 'yoga-mat', by: 'uses', amount: 1 } }),
    task('advanced-pose', 'Advanced yoga pose (inversion, full split, deep backbend)', 'yoga', 65, 0.25, { energy: -3 },
        'held cleanly, steady and controlled', 'falls out of it; a tweaked hamstring', ['headstand', 'handstand', 'the splits', 'full split', 'backbend', 'inversion', 'crow pose'],
        { botchedEffects: { soreness: 25 } }),
    task('gym-session', 'Gym session (strength and cardio)', 'strength', 20, 1.25, { energy: -20, soreness: 18 },
        'a solid workout; pleasantly worked', 'a sluggish session; cut short', ['gym', 'workout', 'work out', 'lifting', 'weights', 'squats', 'deadlift'],
        { habit: ['gym session', 'lifting', 'moderate weights', 'weights'] }),
    task('heavy-lift', 'Heavy lift (a personal best)', 'strength', 60, 0.25, { energy: -8, soreness: 10 },
        'a clean new personal best', 'the form breaks down: a tweaked lower back', ['personal best', 'max out', 'one rep max', 'heavy set'],
        { botchedEffects: { soreness: 30 } }),
    task('run-5k', 'Run 5 km', 'running', 25, 0.5, { energy: -18, soreness: 12 },
        'an easy rhythm the whole way', 'a side stitch at the halfway mark; walks some of it', ['go for a run', 'a run', 'jog', 'jogging', '5k', 'running route'],
        { habit: ['walks, occasional runs', 'running'], wear: { profile: 'running-shoes', by: 'miles', amount: 3.1 } }),
    task('long-run', 'Long run (10 miles)', 'running', 60, 1.75, { energy: -40, soreness: 30 },
        'strong to the end', 'hits the wall at mile seven and limps home', ['long run', '10 miles', 'half marathon'],
        { habit: ['walks, occasional runs', 'running'], wear: { profile: 'running-shoes', by: 'miles', amount: 10 }, botchedEffects: { soreness: 15 } }),
    task('day-hike', 'Day hike', 'hiking', 25, 4, { energy: -30, soreness: 18 },
        'good pace, great views, back before dark', 'a wrong fork adds an hour and a sore ankle', ['hike', 'hiking', 'trail', 'trailhead'],
        { habit: ['hiking'], wear: { profile: 'hiking-boots', by: 'uses', amount: 1 }, botchedEffects: { soreness: 12 } }),
    task('summit-hike', 'Steep summit hike', 'hiking', 60, 7, { energy: -50, soreness: 35 },
        'the summit, and the legs to get back down', 'turns back short of the top, legs shaking', ['summit', 'peak', 'scramble', 'ridge hike'],
        { habit: ['hiking'], wear: { profile: 'hiking-boots', by: 'uses', amount: 1 }, botchedEffects: { soreness: 15 } }),
    task('trail-in-rain', 'Hike in the rain', 'hiking', 45, 3, { energy: -30, soreness: 15 },
        'wet, muddy and happy', 'a slide on wet rock: a muddy fall and a bruised hip', ['rain hike', 'hike in the rain', 'muddy trail'],
        { habit: ['hiking'], wear: { profile: 'hiking-boots', by: 'uses', amount: 1 }, botchedEffects: { soreness: 15 } }),
    task('spot-stretch', 'Partner stretching or assisted yoga', 'yoga', 30, 0.5, { soreness: -15 },
        'a deep, relieving stretch', 'pushed a little too far: a twinge', ['partner stretch', 'stretch me', 'help me stretch', 'assisted stretch', 'stretching'],
        { botchedEffects: { soreness: 20 } }),
];

const pack = {
    format: 'continuum-next/pack@1',
    id: 'fitness-outdoors', title: 'Fitness and outdoors', version: '1.0.1',
    describe: 'Muscle soreness that builds with hard exercise and fades over a day or two; a yoga mat, running shoes and hiking boots that wear out with use; and ten skilled jobs (yoga sessions, advanced poses, gym sessions, heavy lifts, 5 km and long runs, day hikes, summit hikes, rain hikes, partner stretching) that cost energy, build soreness, wear the gear and count toward the person\'s exercise habits. Skills: yoga, strength, running, hiking.',
    ops: [soreness, mat, shoes, boots, ...tasks],
    extractionNotes: 'Fitness: one of the listed workouts actually done is task.do with who (it already changes energy and soreness, wears the gear and counts the habit; send no meter.add, skill.practice or habit.done for it). Massage, a hot bath or rest days lower soreness with meter.add (soreness, negative).',
    promptNotes: 'Soreness and energy are real: after a hard session people move a little differently and may skip the next one. Outdoor plans meet the actual weather.',
};
fs.writeFileSync(new URL('./fitness-outdoors.pack.json', import.meta.url), JSON.stringify(pack, null, 2) + '\n');
console.log(`fitness-outdoors ${pack.version}: ${pack.ops.filter(o => o.op === 'gear.define').length} profiles, ${tasks.length} jobs`);
