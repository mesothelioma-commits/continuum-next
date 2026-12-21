// Builds creator-platforms.pack.json: a switchable pack that brings adult creator platforms into a
// chat. It defines four general platforms (a subscription fan site, a clip store, a free tube site
// people can browse and watch, and a live cam site); a world or campaign can define its own (they
// show up beside these). A chat picks which platforms are on, how fast audiences find a new
// creator, the fees, and how busy the fans are. Names no people or places; every site is made up.
import fs from 'fs';

const ch = (id, label) => ({ id, label });
const options = [
    { id: 'speed', label: 'Audience speed', kind: 'choice', default: 'normal', choices: [ch('slow', 'Slow (half the new viewers)'), ch('normal', 'Normal'), ch('fast', 'Fast (twice the new viewers)')],
        describe: 'How quickly strangers find a new creator on every platform.' },
    { id: 'fees', label: 'Fees', kind: 'choice', default: 'usual', choices: [ch('lower', 'Lower (half)'), ch('usual', 'Each platform\'s usual fee'), ch('higher', 'Higher (half again)')],
        describe: 'The platforms\' cut of every sale and tip.' },
    { id: 'fans', label: 'Fan activity', kind: 'choice', default: 'normal', choices: [ch('quiet', 'Quiet (half)'), ch('normal', 'Normal'), ch('busy', 'Busy (twice)')],
        describe: 'How much fans comment, message and ask for things.' },
];

// Shared by the paid sites: fans who write, tip and ask for customs. {name} and {other} are the people in the videos.
const fanPhrases = {
    praise: ['You two actually like each other and it shows', 'This feels real. Not like the studio stuff', 'Best thing on here this week', 'Watched it three times. No regrets', 'So natural, so hot', '{name} is unreal 🔥'],
    request: ['Shower one next please 🙏', 'Longer version? I\'d pay double', 'Let {name} take charge next time', 'One in the morning light, sleepy and slow', 'Do one where you talk to the camera'],
    question: ['Are you two a couple for real?', 'Do you do customs?', 'Is there a longer cut of "{title}"?', 'Will there be one this week?', 'Is that a real apartment or a set?'],
    critique: ['A bit dark in the middle', 'Sound was quiet, had to max my volume', 'Short for the price tbh', 'Camera angle hid the best bit'],
    creepy: ['What city is this? 👀', '{name} message me privately', 'How much to meet in person?'],
    message: ['Just found you. Genuinely the best channel on here', 'Not asking for anything, just wanted to say you\'re lovely', 'When\'s the next one?', 'Saw you on a forum thread and had to sub', 'You seem like real people. That\'s rare'],
    tip: ['For "{title}". Worth every cent 💜', 'Coffee money. Make another one', 'A little extra for the next one'],
    names: ['night_owl', 'quietfan', 'blue_hour', 'lowkey_lurker', 'driftwood', 'coffee_cat', 'patient_one', 'rainy_sunday', 'slowburn', 'atlas_m', 'minty', 'second_shift', 'tidepool', 'old_soul', 'pinecone', 'satin_rope', 'late_bloomer', 'saltwater'],
};
const fans = { commentRate: 0.02, dmPerSubDay: 0.03, dmPerFollowerDay: 0.004, requestShare: 0.2, callShare: 0.05, tipShare: 0.2, tipMinCents: 300, tipMaxCents: 2500, phrases: fanPhrases };
const sites = [
    // account: how their own account there grows (reach: followers who see a post; grow: viewers who follow; decay: lost per idle day).
    { name: 'Lustboard', note: 'huge general adult forum; lots of views, few stay', reach: 2, follow: 0.5, sub: 0.4, buy: 0.5, fatigue: 1.5, account: { reach: 0.2, grow: 0.02, decay: 0.03 } },
    { name: 'Real Couples', note: 'niche board for real couples; small but loyal', reach: 0.6, follow: 1.8, sub: 2, buy: 1.8, fatigue: 0.6, limitPerWeek: 2, account: { reach: 0.5, grow: 0.05, decay: 0.005 } },
    { name: 'Chirp', note: 'fast social feed; big bursts that tire quickly', reach: 1.5, follow: 1, sub: 0.6, buy: 0.5, fatigue: 2, account: { reach: 0.25, grow: 0.04, decay: 0.02 } },
];
// Paid ads, per platform (charged to the account the platform pays into; the chat's fees setting scales them).
const ads = {
    plushpass: [
        { id: 'spotlight', name: 'Discover spotlight', note: 'a day at the top of Plushpass Discover', costCents: 2500, views: 2500, follow: 1.2, sub: 1.5, buy: 1, halfLife: 24 },
        { id: 'chirp-boost', name: 'Boosted post on Chirp', site: 'Chirp', note: 'a paid push of their latest post', costCents: 1500, views: 2000, follow: 1, sub: 0.7, buy: 0.6, halfLife: 12 },
    ],
    clipcellar: [
        { id: 'featured', name: 'Featured in store', note: 'a day on the ClipCellar front page', costCents: 2000, views: 3000, follow: 1, sub: 0, buy: 1.5, halfLife: 24 },
        { id: 'top-search', name: 'Top of search', note: 'first result for its tags for half a day', costCents: 1000, views: 1200, follow: 1, sub: 0, buy: 2, halfLife: 12 },
    ],
    tubelust: [
        { id: 'promoted', name: 'Promoted video', note: 'shown beside popular videos for half a day', costCents: 1500, views: 8000, follow: 0.6, sub: 0, buy: 0, halfLife: 12 },
        { id: 'banner', name: 'Homepage banner', note: 'the Tubelust front page for a few hours', costCents: 4000, views: 25000, follow: 0.5, sub: 0, buy: 0, halfLife: 8 },
    ],
    lamplight: [
        { id: 'front-slot', name: 'Front-page live slot', note: 'during a show: on the front page for half an hour', costCents: 1000, views: 120, live: true, minutes: 30 },
        { id: 'featured-show', name: 'Featured performer', note: 'during a show: the featured tile for an hour', costCents: 2500, views: 350, live: true, minutes: 60 },
    ],
};

// The free tube site's catalogue: every video on it is made from these lists, the same all day.
// All performers are adults; nothing here is about age, family roles or anyone unwilling.
const catalog = {
    tags: ['amateur', 'real couple', 'homemade', 'first time on camera', 'POV', 'shower', 'morning sex', 'outdoor', 'blowjob', 'cowgirl', 'doggy', 'missionary',
        'squirting', 'creampie', 'lesbian', 'threesome', 'massage', 'lingerie', 'tattooed', 'curvy', 'big tits', 'petite', 'hairy', 'masturbation', 'toys', 'kissing',
        'romantic', 'rough (agreed)', 'cumshot', 'quickie', 'bathroom', 'car', 'hotel', 'camping', 'rain'],
    titles: [
        '{adj} {act} with my {partner}', '{partner} wakes me up with {act}', '{adj} {act} in the {place}', 'We finally filmed it: {act}', '{act} before work',
        'She can\'t stay quiet: {adj} {act}', 'Our first {tag} video', '{adj} {tag} — real couple', '{act} in the {place} (almost got caught)', 'Slow {act}, no cuts',
        '{tag}: {adj} and messy', 'He films me {act2}', 'Long weekend, {place}, {act}', 'POV: your {partner} after {time}', '{adj} {act} after {time}',
    ],
    words: {
        adj: ['sloppy', 'slow', 'hot', 'sweaty', 'lazy', 'intense', 'messy', 'loud', 'quiet', 'sensual', 'rough', 'giggly', 'needy', 'passionate', 'sleepy'],
        act: ['sex', 'riding', 'blowjob', 'fucking', 'eating her out', 'sixty-nine', 'fingering', 'shower sex', 'kitchen counter sex', 'face sitting', 'handjob', 'making out'],
        act2: ['riding him', 'touching myself', 'in the shower', 'with my favorite toy', 'from behind', 'on the balcony'],
        partner: ['girlfriend', 'boyfriend', 'wife', 'husband', 'roommate', 'best friend', 'fuck buddy', 'neighbor'],
        place: ['kitchen', 'shower', 'car', 'hotel room', 'tent', 'living room', 'balcony', 'laundry room', 'hot tub', 'office'],
        time: ['date night', 'the gym', 'a long shift', 'two glasses of wine', 'a week apart'],
    },
    creators: ['peach_and_ink', 'lazysundaysxx', 'northwest_couple', 'maple.and.moan', 'thatwetcouple', 'mossandmischief', 'cozy_corruption', 'bedhead_bunny', 'tidal.lovers',
        'two_in_the_pines', 'quietneighbors', 'saltandsugar_xo', 'nightshift_nina', 'loudupstairs', 'cabinfever.couple', 'redhead_rider', 'blissfulbrunette', 'theinkedpair'],
    describe: [
        'A {adj} homemade clip in the {place}, phone propped on something: {act}, plenty of laughing, and one fumbled moment they kept in.',
        'Handheld and a bit shaky, the {partner} filming: {adj} {act} in the {place}, with talking to the camera between breaths.',
        'One take, no cuts, decent light in the {place}: {adj} {act}, a lot of kissing, and a messy finish they both grin about.',
        '{adj} {act} filmed from the {place} doorway; she notices the camera halfway through and gets louder.',
        'Close and intimate in the {place}: mostly faces and hands, {adj} {act}, whispering, ending with both of them out of breath.',
    ],
    minMinutes: 4, maxMinutes: 38,
};

const ops = [
    { op: 'platform.define', id: 'plushpass', name: 'Plushpass', kind: 'subscription', on: false,
        about: 'A subscription fan site: monthly subscribers plus pay-per-view videos, fan messages and custom requests.',
        feePct: 20, holdHours: 72, settleHour: 9, minPayoutCents: 2000, priceCents: 1299, suggested: ['price', 'sub'],
        detail: 'Plushpass suggests $9.99 a month for subscriptions and $12.99 a video for pay-per-view; creators set their own. It keeps 20%.',
        audience: { discovery: 300, reach: 0.5, halfLife: 48, followRate: 0.05, subRate: 0.02, buyRate: 0.02, churn: 0.2, variance: 0.5, subPriceCents: 999, subReach: 0.9, subRateSubs: 0.04, subBuyRate: 0.25, churnPerPost: 0.03, churnFloor: 0.08, churnIdle: 0.3, promoViews: 500, promoHalfLife: 24, promoFatigue: 0.35 },
        marketing: { sites, ads: ads.plushpass, phrases: { post: ['New on {handle}: "{title}"', '"{title}" is up. Link in profile', 'Real couple, no script: "{title}"'] } },
        fans },
    { op: 'platform.define', id: 'clipcellar', name: 'ClipCellar', kind: 'clips', on: false,
        about: 'A clip store: single videos only, no subscriptions; a big store crowd, a bigger cut.',
        feePct: 35, holdHours: 48, settleHour: 9, minPayoutCents: 2500, priceCents: 899, suggested: ['price'],
        detail: 'ClipCellar sells single clips only (it suggests $8.99) and keeps 35%. Its store search brings more strangers than a fan site does, but there are no subscribers.',
        audience: { discovery: 700, reach: 0.3, halfLife: 72, followRate: 0.02, subRate: 0, buyRate: 0.025, churn: 0, variance: 0.5, promoViews: 400, promoHalfLife: 24, promoFatigue: 0.35 },
        marketing: { sites, ads: ads.clipcellar, phrases: { post: ['New clip on {handle}: "{title}"', '"{title}" is in the store'] } },
        fans: { ...fans, dmPerSubDay: 0, requestShare: 0.3, callShare: 0 } },
    { op: 'platform.define', id: 'tubelust', name: 'Tubelust', kind: 'tube', on: false,
        about: 'A free tube site: anyone can browse and watch; uploads earn a little ad money and send viewers to your paid channels.',
        feePct: 45, holdHours: 24 * 14, settleHour: 9, minPayoutCents: 5000,
        detail: 'Tubelust is free to watch. Uploaders get ad money per view (it keeps 45% of it) and a link to their paid channels.',
        audience: { discovery: 6000, reach: 0.2, halfLife: 36, followRate: 0.003, subRate: 0, buyRate: 0, churn: 0, variance: 0.7, crowding: 0.3, promoViews: 1500, promoHalfLife: 24, promoFatigue: 0.35 },
        tube: { adCentsPer1000: 80, funnel: 0.008, catalog },
        marketing: { sites, ads: ads.tubelust, phrases: { post: ['Free on {handle}: "{title}"', '"{title}" — full video free on Tubelust', 'New upload: "{title}"'] } },
        fans: { commentRate: 0.01, dmPerSubDay: 0, dmPerFollowerDay: 0.001, requestShare: 0, callShare: 0, tipShare: 0, phrases: { ...fanPhrases, tip: [], request: ['Do you have a paid page?', 'Full version where?', 'More of {name} please'] } } },
    { op: 'platform.define', id: 'lamplight', name: 'Lamplight Live', kind: 'cam', on: false,
        about: 'A live cam site: go live, and viewers tip during the show.',
        feePct: 50, holdHours: 24, settleHour: 9, minPayoutCents: 2000,
        detail: 'Lamplight Live pays in tips during live shows and keeps half. Followers come back for the next show.',
        audience: { discovery: 0 },
        marketing: { sites: [], ads: ads.lamplight },
        cam: { discovery: 45, reach: 0.25, leave: 0.08, tipRate: 0.04, tipMinCents: 100, tipMaxCents: 2500, followRate: 0.05,
            names: ['nightowl', 'lamplighter', 'slow_hand', 'rainy_day', 'cozybear', 'tidewatcher', 'quiet_m', 'lurker', 'silverfox', 'oldsoul', 'kestrel', 'jt_moon'],
            requests: ['say hi to the camera', 'kiss her', 'take it slow', 'show the tattoos', 'more of that', 'say my name', 'turn around', 'closer to the camera', 'what\'s your favorite position?', 'one more song before bed?'] } },
    { op: 'platform.config', if: { speed: 'slow' }, speed: 0.5 },
    { op: 'platform.config', if: { speed: 'fast' }, speed: 2 },
    { op: 'platform.config', if: { fees: 'lower' }, fees: 0.5 },
    { op: 'platform.config', if: { fees: 'higher' }, fees: 1.5 },
    { op: 'platform.config', if: { fans: 'quiet' }, fans: 0.5 },
    { op: 'platform.config', if: { fans: 'busy' }, fans: 2 },
];

const pack = {
    format: 'continuum-next/pack@1',
    id: 'creator-platforms', title: 'Creator platforms', version: '1.1.0', kind: 'switchable', adult: true, platforms: true,
    describe: 'Adult creator platforms: a subscription fan site, a clip store, a free tube site to browse and watch, and a live cam site, plus any platform the world or campaign defines (like a city\'s own site). Switch each one on for this chat; audiences, sales, tips and fans are simulated. Choose how fast audiences find you, the fees and how busy fans are.',
    options,
    ops,
    actions: [],
    rules: [],
    promptNotes: '',
    extractionNotes: 'Platforms: a finished sign-up is outlet.set registered with the handle. Posting a video is project.release on the platform the story names (a clip store sells single videos; a tube site\'s posts are free). Going live on a cam site is live.start, the end of the show live.end; tips come by themselves. Opening a tube site or searching it is tube.browse; putting a video on is tube.watch with its id from Tube sites. Never record views, sales, tips or viewers.',
};
fs.writeFileSync(new URL('./creator-platforms.pack.json', import.meta.url), JSON.stringify(pack, null, 2) + '\n');
console.log(`creator-platforms ${pack.version}: ${ops.filter(o => o.op === 'platform.define').length} platforms, ${options.length} options`);
