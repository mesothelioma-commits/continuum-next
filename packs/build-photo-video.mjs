// Builds photo-video.pack.json. Prices are 2026 US estimates (shop = a camera shop's service price;
// by hand = parts only). Lifetimes are typical for budget creator gear: tripod locks and clamps by
// uses, LEDs and drives by hours, cables by years, a camera's shutter by shots.
import fs from 'fs';
const $ = d => Math.round(d * 100);
const part = (id, name, by, life, symptom, failure, fix, extra = {}) => ({ id, name, by, life, symptom, failure, fix, ...extra });
const fix = (work, hours, parts, shop, difficulty, tools, skill = 'electronics repair') => ({ work, hours, partsCents: $(parts), shopCents: $(shop), skill, difficulty, tools });

const tripod = {
    op: 'gear.define', id: 'tripod', name: 'Tripod', kind: 'camera support', words: ['tripod', 'phone clamp', 'phone mount'],
    stats: [],
    parts: [
        part('locks', 'Leg locks', 'uses', 800, 'a leg lock slips: the shot sags slowly unless it is tightened hard', 'a leg lock has cracked: one leg will not hold its height',
            fix('replace the tripod', 0.1, 35, 35, 0, 'nothing', ''), { failRate: 0.5 }),
        part('clamp', 'Phone clamp', 'uses', 600, 'the phone clamp spring is weak: the phone tilts in landscape', 'the phone clamp has snapped',
            fix('new phone clamp', 0.1, 12, 12, 0, 'nothing', ''), { blocks: true, failRate: 0.6 }),
    ],
    describe: 'A budget tripod with a phone clamp: each setup counts as a use (gear.use uses).',
};
const ringLight = {
    op: 'gear.define', id: 'ring-light', name: 'Ring light', kind: 'light', words: ['ring light', 'ring-light', 'ringlight', 'lighting', 'catchlight'],
    stats: [],
    parts: [
        part('leds', 'LEDs', 'hours', 15000, 'a few LEDs have dimmed: the ring lights unevenly and casts a slight green tint', 'a section of the ring is dead: a dark arc in every catchlight',
            fix('replace the ring light', 0.1, 40, 40, 0, 'nothing', ''), { failRate: 0.3 }),
        part('cable', 'USB cable and switch', 'days', 1460, 'it flickers when the cable is touched', 'it will not turn on',
            fix('replace the cable and switch', 0.5, 8, 25, 15, 'a soldering iron and heat-shrink', 'soldering'), { blocks: true, failRate: 0.5 }),
        part('clamp', 'Stand clamp', 'uses', 700, 'the clamp droops: the light slowly tips forward', 'the clamp has stripped: the light will not stay up',
            fix('new light stand', 0.1, 20, 20, 0, 'nothing', ''), { failRate: 0.5 }),
    ],
    describe: 'A small USB ring light on a stand: hours lit (gear.use hours), setups (gear.use uses).',
};
const drive = {
    op: 'gear.define', id: 'portable-drive', name: 'Portable hard drive', kind: 'storage', words: ['external drive', 'external disk', 'hard drive', 'backup', 'back up', 'footage', 'storage', 'transfer', 'copy the files'],
    stats: [{ id: 'free', name: 'Space free', unit: 'GB', max: 1000, min: 0, low: 100 }],
    parts: [
        part('drive', 'Drive mechanism', 'hours', 20000, 'it clicks now and then and copies stall', 'the drive is not recognized: anything only on it is gone',
            fix('replace the drive', 0.2, 60, 60, 0, 'nothing', ''), { failRate: 0.35 }),
        part('cable', 'USB cable', 'days', 1460, 'it disconnects if the cable is nudged mid-copy', 'the cable has failed: the drive will not mount',
            fix('new USB cable', 0.1, 9, 9, 0, 'nothing', ''), { blocks: true, failRate: 0.5 }),
    ],
    describe: 'A 1 TB portable hard drive: hours spinning (gear.use hours); the space free is a reading (gear.set stats free). About 1 GB per minute of 1080p phone video, 3–4 GB per minute of 4K.',
};
const camera = {
    op: 'gear.define', id: 'mirrorless-camera', name: 'Mirrorless camera', kind: 'camera', words: ['camera', 'mirrorless', 'lens', 'shutter', 'sensor', 'sd card', 'viewfinder', 'autofocus'],
    stats: [{ id: 'card', name: 'SD card free', unit: 'GB', max: 128, min: 0, low: 10 }],
    parts: [
        part('shutter', 'Shutter', 'uses', 100000, 'the shutter sounds a little rough', 'the shutter has failed: error on every shot',
            fix('replace the shutter', 2, 180, 350, 80, 'a camera repair bench (a shop job)', 'photography'), { failRate: 0.3 }),
        part('sensor', 'Sensor dust', 'days', 120, 'dust spots show in skies and walls at small apertures', 'dark spots on every frame',
            fix('clean the sensor', 0.5, 15, 60, 45, 'a sensor swab kit and a blower', 'photography'), { failRate: 0.4 }),
        part('battery', 'Battery', 'uses', 400, 'the battery drains in about forty minutes of video', 'the battery will not hold a charge',
            fix('new battery', 0.1, 45, 45, 0, 'nothing', ''), { failRate: 0.5 }),
        part('card', 'SD card', 'days', 1460, 'the card throws the odd write error', 'card error: the last clips are corrupt',
            fix('new SD card', 0.1, 25, 25, 0, 'nothing', ''), { failRate: 0.4 }),
    ],
    describe: 'A used mirrorless camera: shots and battery charges are uses (gear.use uses); the sensor gathers dust with time.',
};
const mic = {
    op: 'gear.define', id: 'microphone-kit', name: 'Microphone kit', kind: 'audio', words: ['mic', 'microphone', 'lav', 'lavalier', 'audio'],
    stats: [],
    parts: [
        part('cable', 'Mic cable', 'uses', 500, 'it crackles when the cable moves', 'it cuts out: no sound',
            fix('repair the cable', 0.5, 5, 25, 20, 'a soldering iron, heat-shrink and wire strippers', 'soldering'), { failRate: 0.5 }),
        part('windscreen', 'Foam windscreen', 'days', 365, 'the foam is crumbling: breathy pops on every p and b', 'the foam is gone: harsh pops and breath noise',
            fix('new windscreens', 0.1, 6, 6, 0, 'nothing', ''), { failRate: 0.5 }),
    ],
    describe: 'A lavalier or phone microphone kit: each session is a use (gear.use uses).',
};

const task = (id, name, skill, difficulty, hours, tools, parts, shop, good, botched, words = []) =>
    ({ op: 'task.define', id, name, skill, difficulty, hours, tools, partsCents: $(parts), ...(shop ? { shopCents: $(shop) } : {}), good, botched, words });
const tasks = [
    task('light-setup', 'Set up lighting for a shoot', 'lighting', 25, 0.5, 'the lights they have', 0, 0,
        'even, flattering light with no harsh shadows', 'shadows under the eyes and a hot spot on the skin until someone moves the light', ['set up the light', 'set up lighting', 'lighting', 'ring light', 'key light']),
    task('frame-shot', 'Frame and focus the shot', 'photography', 15, 0.1, 'a camera or phone', 0, 0,
        'sharp, well framed, nothing important cut off', 'focus hunts and the frame cuts off the top of a head; it needs reframing', ['framing', 'frame the shot', 'camera angle', 'in focus', 'out of focus']),
    task('photo-set', 'Shoot a photo set', 'photography', 20, 1, 'a camera or phone', 0, 0,
        'a handful of keepers with real life in them', 'mostly soft or awkward frames; one or two are usable', ['photo set', 'photoshoot', 'photo shoot', 'take photos', 'take pictures']),
    task('handheld', 'Film handheld', 'film', 30, 0.25, 'a camera or phone', 0, 0,
        'steady, smooth footage', 'shaky footage that is hard to watch in places', ['handheld', 'hand-held', 'pov', 'filming by hand']),
    task('audio', 'Record clean audio', 'audio', 30, 0.25, 'a microphone or phone', 0, 0,
        'clear voices with no hum or echo', 'room echo and a fridge hum under everything', ['record audio', 'audio', 'sound check', 'mic check']),
    task('edit-video', 'Edit a video (cut, trim, titles)', 'editing', 25, 3, 'a computer and the editing software', 0, 0,
        'a tight, watchable cut', 'a jump cut in the wrong place and audio drifting out of sync in one stretch; it needs another pass', ['edit', 'editing', 'cut the video', 'timeline', 'rough cut']),
    task('color', 'Color-correct footage', 'editing', 40, 1, 'a computer and the editing software', 0, 0,
        'natural skin tones that match from shot to shot', 'skin goes orange in one shot and grey in the next', ['color correct', 'color-correct', 'color grade', 'grading', 'white balance']),
    task('blur', 'Blur a face or tattoo through an edit', 'editing', 45, 1, 'a computer and the editing software', 0, 0,
        'the blur tracks cleanly through every movement', 'the blur slips for a few frames and what it hides shows', ['blur', 'pixelate', 'censor', 'hide the tattoo', 'hide her face', 'hide his face']),
    task('retouch', 'Retouch photos', 'photography', 35, 1.5, 'a computer and photo software', 0, 0,
        'clean, natural-looking edits', 'over-smoothed skin that looks plastic', ['retouch', 'touch up', 'lightroom', 'photoshop']),
    task('export', 'Export and back up a video', 'editing', 10, 0.5, 'a computer and the drive', 0, 0,
        'exported cleanly and copied to the drive', 'the export fails partway and has to run again', ['export', 'render', 'back it up', 'upload']),
];

const pack = {
    format: 'continuum-next/pack@1',
    id: 'photo-video', title: 'Photo and video gear', version: '1.0.1',
    describe: 'Creator gear: a tripod with a phone clamp, a ring light, a portable hard drive, a used mirrorless camera and a microphone kit, each with wearing parts, symptoms and failures; and ten skilled jobs (lighting, framing, photo sets, handheld filming, audio, editing, color, blurring faces or tattoos, retouching, exporting) settled by skill against difficulty. Uses the skills photography, film, editing, lighting and audio. Bind it in the campaign with gear.fit on the gear they own.',
    ops: [tripod, ringLight, drive, camera, mic, ...tasks],
    extractionNotes: 'Shoots: each time the tripod or ring light is set up is gear.use uses 1 on it; hours a light is actually on, a drive copying or a camera filming are gear.use hours. A space or card reading the text states is gear.set stats (free or card, in GB). One of the listed skilled jobs actually done (lighting set up, a video edited, a blur done) is task.do; do not add skill.practice for it.',
    promptNotes: 'Creator gear behaves as its readings say: a slipping tripod sags, a dim ring light tints, a nearly full drive cannot take a long shoot. A skilled job listed as settled goes the way it says. Gear with no reading shown works and has room: never make up free space, file sizes or a fault, or make storage a worry.',
};
fs.writeFileSync(new URL('./photo-video.pack.json', import.meta.url), JSON.stringify(pack, null, 2) + '\n');
console.log(`photo-video ${pack.version}: ${pack.ops.filter(o => o.op === 'gear.define').length} profiles, ${tasks.length} jobs`);
