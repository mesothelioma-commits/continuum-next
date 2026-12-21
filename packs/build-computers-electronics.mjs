// Builds computers-electronics.pack.json. Prices are 2026 US estimates (shop = parts and labor at an
// independent repair counter; by hand = parts only). Lifetimes are typical for consumer hardware:
// fans and drives by powered-on hours, batteries by charge cycles or years, thermal paste by years.
import fs from 'fs';
const $ = d => Math.round(d * 100);
const part = (id, name, by, life, symptom, failure, fix, extra = {}) => ({ id, name, by, life, symptom, failure, fix, ...extra });
const fix = (work, hours, parts, shop, difficulty, tools, skill = 'pc building') => ({ work, hours, partsCents: $(parts), shopCents: $(shop), skill, difficulty, tools });
const PC_WORDS = ['pc', 'computer', 'desktop', 'rig', 'tower', 'gaming', 'game', 'steam', 'monitor', 'gpu', 'graphics card', 'fps', 'boot', 'reboot', 'crash', 'blue screen', 'fan', 'overheat', 'ssd', 'hard drive', 'workstation'];
const LAPTOP_WORDS = ['laptop', 'notebook', 'charger', 'editing', 'edit', 'render', 'export', 'upload', 'premiere', 'davinci', 'resolve', 'capcut', 'laptop battery', 'trackpad', 'hinge'];
const SERVER_WORDS = ['server', 'nas', 'plex', 'jellyfin', 'backup', 'raid', 'homelab', 'home lab', 'self-host', 'docker', 'media server', 'ups'];
const PHONE_WORDS = ['cracked screen', 'phone screen', 'charging port', 'phone battery', 'phone died', 'phone dies', 'phone is dead', 'screen protector'];

const desktop = {
    op: 'gear.define', id: 'gaming-desktop', name: 'Gaming desktop', kind: 'computer', words: PC_WORDS,
    stats: [{ id: 'free', name: 'Storage free', unit: 'GB', max: 2000, min: 0, low: 100 }],
    parts: [
        part('dust', 'Dust in fans and heatsinks', 'hours', 1500, 'the fans are loud and it runs hot under load', 'it thermal-throttles: games stutter and it shuts off under heavy load',
            fix('blow out the dust', 0.5, 10, 60, 5, 'a can of compressed air and a screwdriver'), { failRate: 0.4 }),
        part('paste', 'CPU thermal paste', 'days', 1825, 'the CPU runs hot even with clean fans', 'the CPU hits 100 °C and throttles hard',
            fix('repaste the CPU', 1, 12, 80, 20, 'thermal paste, isopropyl alcohol and a screwdriver'), { failRate: 0.3 }),
        part('fans', 'Case and CPU fans', 'hours', 30000, 'a fan rattles or grinds at startup', 'a fan has stopped; temperatures climb',
            fix('replace a fan', 0.75, 25, 70, 10, 'a screwdriver and zip ties'), { failRate: 0.4 }),
        part('psu', 'Power supply', 'hours', 45000, 'coil whine and the odd reboot under load', 'it will not power on: the power supply is dead',
            fix('replace the power supply', 1.5, 90, 170, 25, 'a screwdriver and cable ties'), { blocks: true, failRate: 0.3 }),
        part('ssd', 'Boot SSD', 'days', 2555, 'slow boots and a drive-health warning', 'it will not boot: the boot drive is not found',
            fix('new SSD and a clean install', 3, 70, 180, 30, 'a screwdriver, a USB stick with the installer'), { blocks: true, failRate: 0.25 }),
        part('hdd', 'Storage hard drive', 'hours', 35000, 'the hard drive clicks now and then and copies are slow', 'the storage drive is dead: anything not backed up is gone',
            fix('replace the storage drive', 1, 60, 150, 15, 'a screwdriver and SATA cables'), { failRate: 0.3 }),
        part('gpu', 'Graphics card', 'hours', 30000, 'the graphics card fans buzz and games show the odd glitch', 'graphical artifacts and crashes in games',
            fix('replace the graphics card (used)', 0.75, 300, 380, 15, 'a screwdriver'), { failRate: 0.25 }),
        part('cmos', 'Motherboard (CMOS) battery', 'days', 2555, 'the clock resets after it is unplugged', 'BIOS settings are lost on every boot',
            fix('replace the CMOS battery', 0.25, 4, 40, 5, 'a CR2032 coin cell'), { failRate: 0.5 }),
    ],
    describe: 'A gaming desktop: wears by powered-on hours (gear.use) and by age.',
};
const laptop = {
    op: 'gear.define', id: 'laptop', name: 'Laptop', kind: 'computer', words: LAPTOP_WORDS,
    stats: [{ id: 'free', name: 'Storage free', unit: 'GB', max: 512, min: 0, low: 40 }],
    parts: [
        part('battery', 'Battery', 'uses', 500, 'the battery lasts about an hour; it lives on the charger', 'it dies the moment it is unplugged',
            fix('replace the battery', 1, 55, 89, 25, 'a precision screwdriver set and a spudger', 'electronics repair'), { warnAt: 0.8, failRate: 0.6 }),
        part('dust', 'Dust in the fan', 'hours', 1200, 'the fan whirs loudly and the base gets hot', 'it overheats and slows to a crawl during exports',
            fix('clean the fan', 0.75, 10, 60, 20, 'compressed air and a precision screwdriver set', 'electronics repair'), { failRate: 0.4 }),
        part('paste', 'Thermal paste', 'days', 1825, 'it runs hot even after a cleaning', 'it throttles under any real load',
            fix('repaste the CPU', 1.5, 12, 90, 40, 'thermal paste, isopropyl alcohol and a precision screwdriver set', 'electronics repair'), { failRate: 0.3 }),
        part('hinge', 'Screen hinge', 'days', 2190, 'the hinge creaks and the screen wobbles', 'a hinge mount has cracked; the screen flops back',
            fix('replace the hinge', 1.5, 35, 120, 45, 'a precision screwdriver set, a spudger and patience', 'electronics repair'), { failRate: 0.3 }),
        part('charger', 'Charger cable', 'days', 1460, 'the charger cable is fraying near the plug; it charges only at an angle', 'the charger has stopped working',
            fix('new charger', 0.1, 35, 35, 0, 'nothing', 'electronics repair'), { blocks: true, failRate: 0.5 }),
        part('ssd', 'SSD', 'days', 2555, 'it takes ages to boot and freezes for a second now and then', 'it will not boot: the drive is not found',
            fix('new SSD and a clean install', 2.5, 60, 160, 30, 'a precision screwdriver set and a USB installer', 'electronics repair'), { blocks: true, failRate: 0.25 }),
    ],
    describe: 'A laptop: the battery wears by charge cycles (gear.use uses), the fan by hours of real work, the rest with age.',
};
const server = {
    op: 'gear.define', id: 'home-server', name: 'Home server (NAS)', kind: 'computer', words: SERVER_WORDS, alwaysOn: true,
    stats: [{ id: 'free', name: 'Storage free', unit: 'TB', max: 16, min: 0, low: 1 }],
    parts: [
        part('drive', 'Data drives', 'hours', 40000, 'one drive reports reallocated sectors; the array warns', 'a drive has failed: the array is degraded until it is replaced',
            fix('swap the failed drive and rebuild', 1, 180, 260, 25, 'a screwdriver; the rebuild runs overnight', 'sysadmin'), { failRate: 0.35 }),
        part('fans', 'Fans', 'hours', 35000, 'a fan has started to whine', 'a fan has stopped; the drives run hot',
            fix('replace a fan', 0.5, 20, 60, 10, 'a screwdriver'), { failRate: 0.4 }),
        part('ups', 'UPS battery', 'days', 1095, 'the UPS beeps on its self-test', 'the UPS battery is dead: a power blip will take the server down hard',
            fix('replace the UPS battery', 0.5, 45, 90, 5, 'nothing', 'sysadmin'), { failRate: 0.5 }),
        part('updates', 'Updates and maintenance', 'days', 90, 'updates are piling up and the dashboard nags', 'a service stopped after an old update chain broke',
            fix('update and tidy the server', 1.5, 0, 0, 30, 'an evening at the keyboard', 'sysadmin'), { warnAt: 0.8, failRate: 0.3 }),
    ],
    describe: 'A home server that runs all the time: wears by hours with the clock unless switched off.',
};
const phone = {
    op: 'gear.define', id: 'smartphone', name: 'Smartphone', kind: 'phone', words: PHONE_WORDS,
    stats: [],
    parts: [
        part('battery', 'Battery', 'days', 1100, 'the battery is worn: it barely lasts the day', 'it shuts off at 20% and needs the charger all day',
            fix('replace the battery', 0.75, 35, 89, 40, 'a heat pad, suction cup, precision drivers and adhesive', 'electronics repair'), { warnAt: 0.8, failRate: 0.5 }),
        part('port', 'Charging port', 'days', 730, 'lint in the charging port: it charges only if the cable sits just right', 'it will not charge',
            fix('clean the charging port', 0.2, 0, 20, 5, 'a wooden toothpick and a flashlight', 'electronics repair'), { blocks: true, failRate: 0.4 }),
        part('screen', 'Screen', 'days', 36500, '', 'the screen is cracked',
            fix('replace the screen', 1.5, 90, 149, 50, 'a heat pad, suction cup, precision drivers and adhesive', 'electronics repair'), {}),
    ],
    describe: 'A smartphone: the battery ages, lint fills the port; a cracked screen only happens in the story (gear.set failed).',
};

const task = (id, name, skill, difficulty, hours, tools, parts, shop, good, botched, words = []) =>
    ({ op: 'task.define', id, name, skill, difficulty, hours, tools, partsCents: $(parts), ...(shop ? { shopCents: $(shop) } : {}), good, botched, words });
const tasks = [
    task('solder-kit', 'Solder a through-hole kit', 'soldering', 15, 2, 'a soldering iron, solder, flux and flush cutters', 20, 0,
        'every joint is shiny and it works first time', 'a cold joint: it works only when pressed; it needs reflowing', ['solder', 'soldering', 'kit']),
    task('solder-smd', 'Solder surface-mount parts', 'soldering', 55, 2, 'a fine-tip iron or hot air, flux, tweezers and a magnifier', 15, 0,
        'the tiny parts sit straight and it works', 'a bridged pin or a part knocked loose: it does not work yet', ['surface-mount', 'smd', 'hot air']),
    task('fix-cable', 'Repair a cable or replace a connector', 'soldering', 20, 0.75, 'a soldering iron, heat-shrink and wire strippers', 5, 0,
        'the cable works and the repair is neat', 'it works but only at an angle; the joint needs redoing', ['cable', 'connector', 'wire']),
    task('build-pc', 'Build a PC from parts', 'pc building', 30, 4, 'a screwdriver, an anti-static strap and a USB installer', 0, 150,
        'it posts on the first try and runs cool', 'it will not post: a loose cable or unseated RAM to track down', ['build', 'assemble', 'parts']),
    task('upgrade-pc', 'Install an upgrade (RAM, drive or graphics card)', 'pc building', 10, 0.75, 'a screwdriver', 0, 60,
        'the new part is recognized and working', 'the new part is not recognized until it is reseated', ['upgrade', 'ram', 'install']),
    task('clean-install', 'Clean-install an operating system', 'sysadmin', 20, 2, 'a USB stick with the installer', 0, 100,
        'a clean, fast system with everything set up again', 'drivers fight it and a few things need setting up again', ['reinstall', 'windows', 'linux', 'install']),
    task('setup-server', 'Set up a home server (storage, media, backups)', 'sysadmin', 40, 6, 'the server hardware and a spare evening', 0, 0,
        'shares, media and backups all work', 'it runs, but backups are failing quietly until someone checks', ['server', 'nas', 'plex', 'backup']),
    task('network', 'Set up the home network (router, mesh Wi-Fi)', 'sysadmin', 25, 1.5, 'the router app and a cable', 0, 120,
        'strong Wi-Fi in every room', 'one room still drops the connection', ['wifi', 'wi-fi', 'router', 'network']),
    task('smart-home', 'Add a smart-home device and automation', 'home automation', 25, 1, 'the hub app and a screwdriver', 30, 0,
        'it works and the automation fires when it should', 'the automation fires at the wrong times until it is fixed', ['smart', 'automation', 'alexa', 'home assistant', 'smart bulb', 'smart plug']),
    task('phone-screen', 'Replace a phone screen', 'electronics repair', 50, 1.5, 'a heat pad, suction cup, precision drivers and adhesive', 90, 149,
        'the new screen works and touch is perfect', 'a corner does not respond to touch: the ribbon needs reseating', ['screen', 'cracked']),
    task('data-recovery', 'Recover files from a failing drive', 'sysadmin', 60, 4, 'a second drive and recovery software', 0, 300,
        'nearly everything comes back', 'some files are gone for good', ['recover', 'recovery', 'lost files']),
    task('diagnose', 'Diagnose a computer problem', 'pc building', 25, 1, 'a USB stick with tools', 0, 60,
        'the real cause is found', 'it points at the wrong part; the problem comes back', ['diagnose', 'troubleshoot', 'figure out']),
];

const pack = {
    format: 'continuum-next/pack@1',
    id: 'computers-electronics', title: 'Computers and electronics', version: '1.0.1',
    describe: 'A gaming desktop, a laptop, a home server and a smartphone, each with wearing parts, symptoms and failures; shop or by-hand repairs; and twelve skilled jobs (soldering, PC building, server and network setup, smart-home, screen repair, data recovery) whose results are settled by skill against difficulty. Bind it in the campaign with gear.fit on the devices and skill.set for whoever works on them.',
    ops: [desktop, laptop, server, phone, ...tasks],
    extractionNotes: 'Computers: real time someone spends gaming, editing, rendering or working on a computer is gear.use with hours on that item (a laptop also gets uses 1 for each full charge it runs through). A repair actually done is gear.service with the part id and by (shop, or the person). Something breaking in the story (a dropped phone, a dead drive) is gear.set with the part and failed true; a storage reading the text states is gear.set stats free. One of the listed skilled jobs actually done is task.do (it counts as practice; do not add skill.practice for it).',
    promptNotes: 'Computers and devices behave as their readings say: a worn battery dies early, a loud fan means heat, a failing drive can lose what is not backed up. A skilled job listed as settled goes the way it says. A device with no reading shown works and has room: never make up free space, file sizes, battery or a fault, or make storage a worry.',
};
fs.writeFileSync(new URL('./computers-electronics.pack.json', import.meta.url), JSON.stringify(pack, null, 2) + '\n');
console.log(`computers-electronics ${pack.version}: ${pack.ops.filter(o => o.op === 'gear.define').length} profiles, ${tasks.length} jobs`);
