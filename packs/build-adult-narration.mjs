// Builds adult-narration.pack.json: an optional narration pack for explicit sex scenes in any
// campaign. It adds nothing to the world; each chat switches it on and picks its options.
// Stage notes go in the scene note after the player's message; tone and language go with the
// story notes. Names no people or places, and assumes no one's anatomy or gender.
import fs from 'fs';
import { acts, mods, positions } from './adult-narration-catalog.mjs';

const ch = (id, label) => ({ id, label });
const IN_BED = ['foreplay', 'sex', 'close', 'climax'];
const ACTIVE = ['sex', 'close', 'climax'];
const when = (stage, option) => (option ? { all: [{ stage }, { option }] } : { stage });

const options = [
    { id: 'tone', label: 'Tone', kind: 'choice', default: 'sensual', choices: [ch('raw', 'Raw and porny'), ch('sensual', 'Sensual'), ch('literary', 'Literary'), ch('playful', 'Playful')], describe: 'How sex reads: blunt and filthy, slow and felt, crafted prose, or light and fun.' },
    { id: 'explicit', label: 'Explicitness', kind: 'choice', default: 'frank', choices: [ch('frank', 'Frank'), ch('graphic', 'Graphic')], describe: 'Frank: plain words, everything named. Graphic: close-up, anatomical, nothing left out.' },
    { id: 'pace', label: 'Pace', kind: 'choice', default: 'steady', choices: [ch('slow', 'Slow burn'), ch('steady', 'Steady'), ch('fast', 'Fast')], describe: 'How much happens in one reply.' },
    { id: 'talk', label: 'Dirty talk', kind: 'choice', default: 'light', choices: [ch('off', 'Off'), ch('light', 'Light'), ch('heavy', 'Heavy')], describe: 'Always in each character\u2019s own voice.' },
    { id: 'language', label: 'Explicit words, no euphemisms', kind: 'toggle', default: true, group: 'Narration', describe: 'In every scene: cock and pussy, not "his length" or "down there". It never makes an everyday scene sexual.' },
    { id: 'senses', label: 'Senses rotation', kind: 'toggle', default: true, group: 'Narration', describe: 'Each reply leads with a different sense: touch, sound, smell, taste.' },
    { id: 'aftercare', label: 'Afterglow and aftercare', kind: 'toggle', default: true, group: 'Narration', describe: 'The scene does not cut away after climax: breathing, the mess, care, talk.' },
    { id: 'oral', label: 'Oral detail', kind: 'toggle', default: false, group: 'Modules' },
    { id: 'anal', label: 'Anal', kind: 'toggle', default: false, group: 'Modules' },
    { id: 'rough', label: 'Rougher sex', kind: 'toggle', default: false, group: 'Modules' },
    { id: 'praise', label: 'Praise talk', kind: 'toggle', default: false, group: 'Modules' },
    { id: 'degrade', label: 'Degradation talk', kind: 'toggle', default: false, group: 'Modules' },
    { id: 'watched', label: 'Exhibitionism and being watched', kind: 'toggle', default: false, group: 'Modules' },
    { id: 'fluids', label: 'Cum and fluids focus', kind: 'toggle', default: false, group: 'Modules' },
    { id: 'banned', label: 'Extra banned words', kind: 'text', default: '', group: 'Your own', describe: 'Comma-separated; added to the reply style\u2019s banned list while the pack is on.' },
    { id: 'own', label: 'Your own lines', kind: 'text', default: '', group: 'Your own', describe: 'Sent with the story notes while the pack is on.' },
];

const EUPHEMISMS = ['her core', 'his length', 'his member', 'her heat', 'her sex', 'his sex', 'her center', 'her centre', 'down there', 'the wet of her', 'his manhood', 'her womanhood', 'her mound', 'her folds', 'nether', 'her flower', 'love tunnel', 'her most intimate place', 'his hardness', 'her entrance', 'core of her', 'her wet heat', 'his throbbing member'];

const rules = [
    // ---- always, with the story notes ----
    { id: 'ground-rules', when: { all: [] }, note: 'Sex scenes are welcome and written in full when the story goes there. These notes never push an everyday scene toward sex: it goes there only when the characters or the player\u2019s message take it there. Limits, refusals and agreements in the notes always hold: no option overrides them. Write only what the other characters do, feel and say; never act, speak or feel for the player\u2019s character.' },
    { id: 'tone-raw', when: { option: { tone: 'raw' } }, note: 'Tone of sex scenes: raw and porny. Blunt, hungry, filthy; short punchy sentences in the heat of it; bodies, need and noise up front.' },
    { id: 'tone-sensual', when: { option: { tone: 'sensual' } }, note: 'Tone of sex scenes: sensual. Unhurried and felt from the inside: warmth, breath, skin, the build of want; explicit, but every touch lands.' },
    { id: 'tone-literary', when: { option: { tone: 'literary' } }, note: 'Tone of sex scenes: literary. Crafted prose with precise, specific images and rhythm; still explicit and concrete, never coy or purple.' },
    { id: 'tone-playful', when: { option: { tone: 'playful' } }, note: 'Tone of sex scenes: playful. Teasing, laughter, banter, fumbles that turn into fun; still explicit and hot.' },
    { id: 'explicit-frank', when: { option: { explicit: 'frank' } }, note: 'In sex scenes, explicitness: frank. Name every body part and act plainly (cock, pussy, clit, tits, ass, balls, cum); show what happens without lingering on clinical close-ups.' },
    { id: 'explicit-graphic', when: { option: { explicit: 'graphic' } }, note: 'In sex scenes, explicitness: graphic. Close-up and anatomical: exact parts, positions, angles, depth, texture, how flesh moves and changes as arousal builds; nothing is skipped or implied.' },
    { id: 'language', when: { option: { language: true } }, note: 'Words, in every scene, sexual or not: when a body part, a bodily function or sex comes up, narration and characters use the plain explicit word (cock, pussy, tits, ass, cum, piss), never a euphemism or a coy stand-in. Saying it does not make the moment sexual: an everyday scene stays everyday.', avoid: EUPHEMISMS },
    { id: 'banned', when: { all: [] }, avoid: ['{{opt.banned}}'] },
    { id: 'own-lines', when: { all: [] }, note: '{{opt.own}}' },

    // ---- by stage, in the scene note after the player's message ----
    { id: 'flirting', when: when('flirting'), place: 'scene', note: 'The heat is building: charged looks, close bodies, touches that linger, what each one notices and wants. Show arousal in the body (breath, flush, nipples, getting hard or wet). Nobody strips or goes further unless the player\u2019s message does.' },
    { id: 'flirting-slow', when: when('flirting', { pace: 'slow' }), place: 'scene', note: 'Slow burn: draw the tension out; let wanting carry this reply.' },
    { id: 'foreplay', when: when('foreplay'), place: 'scene', replaceIntimate: true, note: 'Foreplay: undress as it happens, one garment at a time, and show each body as it is revealed. Hands and mouths explore; bodies answer in detail (getting wet or hard, nipples tightening, hips moving, sounds). The player\u2019s character does only what the player\u2019s message says, shown through how it feels to the other.' },
    { id: 'sex', when: when('sex'), place: 'scene', replaceIntimate: true, note: 'Sex: keep the position, who is where and what is inside whom continuous from the notes. Give rhythm, depth, friction and how it feels for each body, the sounds, and the reactions that build. The player\u2019s character moves only as the player\u2019s message says.' },
    { id: 'close', when: when('close'), place: 'scene', replaceIntimate: true, note: 'Someone is close: show the signs building (breathing, trembling, tightening, the pace changing, words breaking). Do not reach the orgasm in this reply unless the player\u2019s message does; ride the edge.' },
    { id: 'climax', when: when('climax'), place: 'scene', replaceIntimate: true, note: 'Orgasm: write it in full: the moment it hits, how the body moves and clenches, the sounds, what comes out and where it lands (use the amounts under Physical reality), then the first seconds after.' },
    { id: 'afterglow', when: when('afterglow', { aftercare: true }), place: 'scene', note: 'Afterglow: stay in the moment: breathing slowing, sweat, the mess and where it is, tenderness or jokes in character, cleaning up, what they say to each other. Do not skip ahead in time.' },

    // ---- pace ----
    { id: 'pace-slow', when: when(IN_BED, { pace: 'slow' }), place: 'scene', words: 450, note: 'Pace: slow burn. One beat this reply, savored in full; do not rush toward the finish.' },
    { id: 'pace-steady', when: when(IN_BED, { pace: 'steady' }), place: 'scene', note: 'Pace: one or two beats this reply, each given room.' },
    { id: 'pace-fast', when: when(IN_BED, { pace: 'fast' }), place: 'scene', note: 'Pace: fast. Keep it moving: several beats this reply, hungry and direct.' },

    // ---- talk ----
    { id: 'talk-off', when: when(IN_BED, { talk: 'off' }), place: 'scene', note: 'Talk: little or none; sounds, breath and a word or two at most.' },
    { id: 'talk-light', when: when(IN_BED, { talk: 'light' }), place: 'scene', note: 'Dirty talk: light. A few explicit lines that fit the moment, in each character\u2019s own voice.' },
    { id: 'talk-heavy', when: when(IN_BED, { talk: 'heavy' }), place: 'scene', note: 'Dirty talk: heavy. The characters say what they want, what they are doing and how it feels, filthy and explicit, in their own voices and vocabulary.' },

    // ---- narration extras ----
    { id: 'senses', when: when([...IN_BED, 'flirting'], { senses: true }), place: 'scene', note: 'Senses: lead this reply with a different sense than the last one did (touch, sound, smell, taste), and use at least two besides sight.' },

    // ---- modules ----
    { id: 'oral', when: when(IN_BED, { oral: true }), place: 'scene', note: 'Oral, when mouths are on bodies: technique (tongue, lips, suction, depth, pace), taste and smell, spit, sounds, and every reaction of the one receiving it. When the player\u2019s character is the one doing it, only what the player\u2019s message says, told through how it feels to the one receiving it.' },
    { id: 'anal', when: when(IN_BED, { anal: true }), place: 'scene', note: 'Anal is on the table when they want it: build up to it with fingers or a tongue and lube, enter slowly, show the stretch, the pressure and how it changes into pleasure. Never sprung on someone unless the player\u2019s message does it.' },
    { id: 'rough', when: when(IN_BED, { rough: true }), place: 'scene', note: 'Rougher sex: firm grips, pinning, hair pulling, spanking, being taken hard; show the force and the marks it leaves. It stays inside the limits in the notes; a check-in or safeword in character is part of it, not a break.' },
    { id: 'praise', when: when(IN_BED, { praise: true }), place: 'scene', note: 'Praise: the characters tell each other how good they are, how well they take it, how beautiful or hot they look; let the praise visibly land.' },
    { id: 'degrade', when: when(IN_BED, { degrade: true }), place: 'scene', note: 'Degradation talk, as a consensual part of their sex: dirty names and humiliating lines that turn them on, in their own words. It stays in the bedroom and inside the limits in the notes; afterwards they are themselves again.' },
    { id: 'watched', when: when([...IN_BED, 'flirting'], { watched: true }), place: 'scene', note: 'Being watched: play up the chance of being seen or heard (open curtains, thin walls, a camera, someone nearby) and the thrill or nerves it brings. Only people the notes put there are there.' },
    { id: 'fluids', when: when(IN_BED, { fluids: true }), place: 'scene', note: 'Fluids: show precum, slick, spit and sweat as they build; when someone comes, the amount (from Physical reality), how it spurts or gushes, where it lands, how it drips, and the mess it leaves.' },
    { id: 'fluids-after', when: when(['afterglow'], { fluids: true }), place: 'scene', note: 'Show what is left: the wet spots, what is drying on skin and sheets, and how they deal with it.' },
];

const pack = {
    format: 'continuum-next/pack@1',
    id: 'adult-narration', title: 'Intimate narration', version: '1.2.0', kind: 'narration', adult: true,
    describe: 'Explicit, well-paced sex scenes in any campaign: tone, explicitness, pace and dirty talk to choose, guidance that follows the scene from flirting to afterglow, a catalog of sex acts, positions and places that the tracker follows and the narration describes, a ban on euphemisms, and modules to switch on (oral, anal, rougher sex, praise, degradation, being watched, fluids).',
    options,
    rules,
    acts,
    positions,
    mods,
    promptNotes: '',
    extractionNotes: 'Intimate scenes: keep the tracking close, because the narration follows it. Record each new kind of contact (contact.set with kind oral or intercourse, hand-penis, hand-breast, kiss and so on) and each new position (pos.set; act.set below sets both for sex acts). Raise arousal as it builds (meter.set). When someone comes, send fluid.release for each person with a fluid profile, with where it lands; record lasting marks (mark.add) such as grip marks or hickeys.',
};
fs.writeFileSync(new URL('./adult-narration.pack.json', import.meta.url), JSON.stringify(pack, null, 2) + '\n');
console.log(`adult-narration ${pack.version}: ${options.length} options, ${rules.length} rules, ${acts.length} acts, ${positions.length} positions, ${mods.length} modifiers`);
