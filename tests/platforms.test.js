// Creator platforms (v0.76): defined by a world, campaign or pack; switched on per chat.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOp } from '../src/state/ops.js';
import { buildBase, composeCampaign } from '../src/campaign.js';
import { checkPack, packOptions, withChatPacks } from '../src/packs.js';
import { enabledPlatforms, lockedPlatforms } from '../src/state/platforms.js';
import { statsLine } from '../src/state/production.js';

const apply = (s, op) => { const r = applyOp(s, op, { src: 'campaign' }); if (!r.ok) throw new Error(r.reason); };
const choice = (id, label, def, ids) => ({ id, label, kind: 'choice', default: def, choices: ids.map(x => ({ id: x, label: x })) });
export const platformsPack = {
    format: 'continuum-next/pack@1', id: 'test-platforms', title: 'Test platforms', version: '1.0.0', kind: 'switchable', platforms: true,
    options: [choice('speed', 'Audience speed', 'normal', ['slow', 'normal', 'fast']), choice('fees', 'Fees', 'usual', ['lower', 'usual', 'higher']), choice('fans', 'Fan activity', 'normal', ['quiet', 'normal', 'busy'])],
    ops: [
        { op: 'platform.define', id: 'clipjar', name: 'ClipJar', kind: 'clips', on: false, feePct: 30, priceCents: 999, audience: { discovery: 300 } },
        { op: 'platform.config', if: { speed: 'fast' }, speed: 2 },
        { op: 'platform.config', if: { fees: 'higher' }, fees: 1.5 },
        { op: 'platform.config', if: { fans: 'busy' }, fans: 2 },
    ],
};
const world = {
    format: 'continuum-next/world@1', id: 'harbor', title: 'Harbor', version: '1.0.0',
    start: { ops: [
        { op: 'platform.define', id: 'starlight', name: 'Starlight', kind: 'subscription', feePct: 20, holdHours: 48, priceCents: 1299, suggested: ['price', 'sub'],
            audience: { discovery: 400, subPriceCents: 999 }, fans: { commentRate: 0.02 }, marketing: { sites: [{ name: 'OpenBoard', reach: 2 }] } },
    ] },
};
const camp = (extra = []) => composeCampaign({
    format: 'continuum-next/campaign@1', id: 'pt', title: 'Platform test', version: '1.0.0', world: { id: 'harbor' },
    start: { time: '2026-10-05T12:00:00', ops: [
        { op: 'place.add', name: 'Harbor View', kind: 'room' },
        { op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View' },
        { op: 'account.add', id: 'studio', name: 'Studio account', cents: 0 },
        ...extra,
    ] },
}, world);
const chat = (opts = {}, on = true) => ({ 'test-platforms': { on, options: packOptions(platformsPack, opts), pack: platformsPack } });

test('a platforms pack is checked like any switchable pack, and may define platforms (0.76.0)', () => {
    assert.deepEqual(checkPack(platformsPack), []);
    assert.match(checkPack({ ...platformsPack, kind: 'narration', ops: [] }).join(' '), /only on a switchable pack/);
    const s = buildBase(camp());
    const bad = applyOp(s, { op: 'platform.define', id: 'x1', name: 'X', kind: 'radio' }, { src: 'campaign' });
    assert.match(bad.reason, /kind must be one of/);
    const bad2 = applyOp(s, { op: 'platform.define', id: 'x2', name: 'X', kind: 'clips', feePct: 300 }, { src: 'campaign' });
    assert.match(bad2.reason, /X: feePct must be a number from 0 to 100/, 'a bad setting fails when it is defined');
    assert.match(applyOp(s, { op: 'platform.define', id: 'x3', name: 'X', kind: 'clips' }, { src: 'model' }).reason, /not allowed from automatic tracking/);
});

test('a world platform exists in a chat only while the pack has it on (0.76.0)', () => {
    const base = buildBase(camp());
    assert.equal(base.outlets?.starlight, undefined, 'a definition alone puts nothing in the story');
    assert.ok(base.platformDefs.starlight);
    const s = withChatPacks(base, chat(), apply);
    const o = s.outlets.starlight;
    assert.equal(o.kind, 'subscription');
    assert.equal(o.feePct, 20);
    assert.equal(o.audience.discovery, 400);
    assert.equal(o.payoutAccount, 'studio', 'no account named: the business-like or player account, else the first');
    assert.equal(s.outlets.clipjar, undefined, 'the pack\'s own platform is off by default');
    assert.equal(withChatPacks(base, chat({}, false), apply).outlets?.starlight, undefined, 'pack off: no platforms');
    const both = withChatPacks(base, chat({ 'platform-clipjar': true, 'platform-starlight': false }), apply);
    assert.deepEqual(Object.keys(both.outlets), ['clipjar']);
    assert.deepEqual(enabledPlatforms(both, packOptions(platformsPack, { 'platform-clipjar': true })).sort(), ['clipjar', 'starlight']);
});

test('the chat\'s options scale speed, fees and fan activity (0.76.0)', () => {
    const s = withChatPacks(buildBase(camp()), chat({ speed: 'fast', fees: 'higher', fans: 'busy' }), apply);
    const o = s.outlets.starlight;
    assert.equal(o.audience.discovery, 800);
    assert.equal(o.feePct, 30);
    assert.equal(o.fans.commentRate, 0.04);
});

test('a campaign sets its own channel on a world platform; an outlet the chat already has is kept (0.76.0)', () => {
    const base = buildBase(camp([{ op: 'platform.channel', platform: 'starlight', registered: true, handle: 'Harbor Lights', metrics: { followers: 12 }, payoutAccount: 'studio' }]));
    const s = withChatPacks(base, chat(), apply);
    assert.equal(s.outlets.starlight.registered, true);
    assert.equal(s.outlets.starlight.handle, 'Harbor Lights');
    assert.equal(s.outlets.starlight.metrics.followers, 12);
    // An older chat: the campaign made the outlet itself, before platforms existed.
    const old = buildBase(camp([{ op: 'outlet.add', id: 'starlight', name: 'Starlight', feePct: 25, registered: true, handle: 'Old' }]));
    const t = withChatPacks(old, chat(), apply);
    assert.equal(t.outlets.starlight.feePct, 25, 'kept as it is');
    assert.equal(t.outlets.starlight.handle, 'Old');
    assert.equal(t.outlets.starlight.kind, 'subscription');
});

test('a platform with a registered channel or a posted video is locked on (0.76.0)', () => {
    const s = withChatPacks(buildBase(camp()), chat({ 'platform-clipjar': true }), apply);
    assert.deepEqual(lockedPlatforms(s), []);
    apply(s, { op: 'outlet.set', outlet: 'starlight', registered: true });
    assert.deepEqual(lockedPlatforms(s), ['starlight']);
});

test('an older chat gets its campaign\'s platforms on refresh, keeps its own outlet, and cannot switch a busy platform off (store, 0.76.0)', async () => {
    const md = {};
    globalThis.SillyTavern = { getContext: () => ({ chatMetadata: md, chat: [], extensionSettings: {}, saveSettingsDebounced() {}, saveMetadata: async () => {}, getCurrentChatId: () => 'plat' }) };
    const store = await import('../src/store.js');
    // The chat started when its campaign made the outlet itself (and the channel was registered).
    const old = camp([{ op: 'outlet.add', id: 'starlight', name: 'Starlight', feePct: 25, registered: true, handle: 'Old' }]);
    store.enable({ base: buildBase(old), campaign: old });
    await store.addChatPack(platformsPack);
    await store.setChatPack('test-platforms', { on: true });
    await store.refreshCampaign({ ...camp(), version: '1.0.1' });
    const s = store.current().state;
    assert.ok(s.platformDefs.starlight, 'the world\'s platforms come in on refresh');
    assert.equal(s.outlets.starlight.handle, 'Old');
    assert.equal(s.outlets.starlight.feePct, 25);
    const list = store.chatPlatforms();
    assert.deepEqual(list.map(x => [x.id, x.on, x.locked]).sort(), [['clipjar', false, false], ['starlight', true, true]]);
    await assert.rejects(store.setChatPack('test-platforms', { options: { 'platform-starlight': false } }), /Starlight can't be switched off/);
    await assert.rejects(store.setChatPack('test-platforms', { on: false }), /can't be switched off/);
    await store.setChatPack('test-platforms', { options: { 'platform-clipjar': true } });
    assert.ok(store.current().state.outlets.clipjar);
});

// ---------- kinds (step 2) ----------
const tubeDef = { op: 'platform.define', id: 'freeflix', name: 'Freeflix', kind: 'tube', on: false, feePct: 45, audience: { discovery: 5000, halfLife: 24, variance: 0, followRate: 0.002 }, tube: { adCentsPer1000: 100, funnel: 0.01 } };
const kinds = () => {
    const pack = { ...platformsPack, ops: [...platformsPack.ops, tubeDef] };
    const s = withChatPacks(buildBase(camp()), { 'test-platforms': { on: true, options: packOptions(pack, { 'platform-clipjar': true, 'platform-freeflix': true }), pack } }, apply);
    for (const id of ['starlight', 'clipjar', 'freeflix']) apply(s, { op: 'outlet.set', outlet: id, registered: true });
    return s;
};
const post = (s, title, outlet, extra = {}) => { apply(s, { op: 'project.add', title }); return applyOp(s, { op: 'project.release', project: title, outlet, ...extra }, { src: 'user' }); };

test('a clip store sells single videos only; a tube site posts free videos (0.76.0)', () => {
    const s = kinds();
    assert.match(post(s, 'Clip A', 'clipjar', { access: 'subscribers' }).reason, /single videos only/);
    assert.match(applyOp(s, { op: 'outlet.set', outlet: 'clipjar', subPriceCents: 500 }, { src: 'user' }).reason, /no subscriptions/);
    assert.ok(post(s, 'Clip B', 'clipjar', { priceCents: 799 }).ok);
    assert.equal(s.projects['clip-b'].release.access, 'ppv');
    assert.ok(post(s, 'Tube A', 'freeflix', { priceCents: 999, access: 'ppv' }).ok, 'a tube post is free whatever was asked');
    assert.deepEqual([s.projects['tube-a'].release.access, s.projects['tube-a'].release.priceCents], ['free', 0]);
    assert.match(post(s, 'Free on paid', 'starlight', { access: 'free' }).reason, /Only a free tube site posts free videos/);
});

test('a free video earns ad money by views, sells nothing, and sends viewers to the paid channel (0.76.0)', () => {
    const s = kinds();
    assert.ok(post(s, 'Paid one', 'starlight', { priceCents: 1299 }).ok);
    const paidPromos = () => (s.outlets.starlight.promos ?? []).length;
    assert.equal(paidPromos(), 0);
    assert.ok(post(s, 'Teaser', 'freeflix').ok);
    assert.equal(paidPromos(), 1, 'the free video sends some viewers on to the paid channel\'s newest post');
    assert.equal(s.outlets.starlight.promos[0].total, Math.round(s.projects.teaser.wave.total * 0.01));
    apply(s, { op: 'clock.advance', minutes: 3 * 24 * 60 });
    const t = s.projects.teaser;
    assert.ok(t.views > 4000);
    assert.equal(t.sales, 0);
    // About $1 per 1,000 views, booked a dollar at a time (minus the site's 45% share when paid).
    assert.ok(t.adCents >= 400 && t.adCents <= t.views / 10, `ad money ${t.adCents} for ${t.views} views`);
    assert.match(statsLine(s), /"Teaser" \(free to watch\) [\d,]+ views, \$\d+(\.\d\d)? in ad money/);
});

// ---------- browsing a tube site (step 3) ----------
const catalog = {
    tags: ['harbor', 'sunset', 'kitchen', 'rain', 'music'],
    titles: ['{adj} {thing} at {place}', '{thing} in the {tag}'],
    words: { adj: ['Quiet', 'Loud', 'Late'], thing: ['dinner', 'dance', 'walk'], place: ['the pier', 'home'] },
    creators: ['robin_makes', 'harborlights', 'samsfeed'],
    describe: ['a {adj} {thing}, filmed in one take'],
    minMinutes: 6, maxMinutes: 18,
};
const tubeChat = () => {
    const pack = { ...platformsPack, ops: [...platformsPack.ops, { ...tubeDef, tube: { ...tubeDef.tube, catalog } }] };
    return withChatPacks(buildBase(camp()), { 'test-platforms': { on: true, options: packOptions(pack, { 'platform-freeflix': true }), pack } }, apply);
};

test('a tube site\'s catalogue is the same all day, searchable, and changes the next day (0.76.0)', async () => {
    const { tubeSearch, tubeVideo } = await import('../src/state/tube.js');
    const s = tubeChat();
    const o = s.outlets.freeflix;
    const a = tubeSearch(s, o), b = tubeSearch(s, o);
    assert.equal(a.videos.length, 8);
    assert.deepEqual(a, b, 'the same page each time');
    const v = a.videos[0];
    assert.deepEqual(tubeVideo(o, v.id), v, 'a video is the same for the same id');
    assert.ok(v.minutes >= 6 && v.minutes <= 18 && v.title && v.creator && v.shows);
    const rain = tubeSearch(s, o, 'rain');
    assert.ok(rain.total > 0 && rain.videos.every(x => x.tags.includes('rain') || /rain/i.test(x.title)));
    apply(s, { op: 'clock.advance', minutes: 24 * 60 });
    assert.notDeepEqual(tubeSearch(s, o).videos.map(x => x.title), a.videos.map(x => x.title), 'a new day, a new front page');
});

test('browsing and watching are told to the story; a video ends by itself (0.76.0)', async () => {
    const { tubeSearch } = await import('../src/state/tube.js');
    const { renderPrompt } = await import('../src/render.js');
    const s = tubeChat();
    const r = applyOp(s, { op: 'tube.browse', outlet: 'Freeflix', search: 'kitchen' }, { src: 'model' });
    assert.ok(r.ok, r.reason);
    const shown = tubeSearch(s, s.outlets.freeflix, 'kitchen').videos;
    let p = renderPrompt(s, { budget: 20000 }).text;
    assert.match(p, /On screen:\n- Sam is on Freeflix, searching "kitchen"/);
    assert.ok(p.includes(`"${shown[0].title}" by ${shown[0].creator}`));
    assert.match(p, /Do not invent other titles/);
    assert.ok(applyOp(s, { op: 'tube.watch', outlet: 'freeflix', title: shown[1].title }, { src: 'model' }).ok);
    assert.equal(s.watching.video.id, shown[1].id, 'picked by its title among what is on screen');
    p = renderPrompt(s, { budget: 20000 }).text;
    assert.match(p, /Sam is watching .* on Freeflix, 0 of \d+ min in\. What it shows: /);
    apply(s, { op: 'clock.advance', minutes: shown[1].minutes + 10 });
    assert.equal(s.watching, null, 'it ended');
    assert.match(applyOp(s, { op: 'tube.watch', outlet: 'freeflix', video: '2030-01-01:3' }, { src: 'model' }).reason, /No video/);
    assert.match(applyOp(s, { op: 'tube.browse', outlet: 'starlight' }, { src: 'model' }).reason, /not a tube site/);
});

// ---------- live cam shows (step 4) ----------
const camDef = { op: 'platform.define', id: 'glowcam', name: 'GlowCam', kind: 'cam', on: false, feePct: 50, holdHours: 24,
    cam: { discovery: 60, tipRate: 0.05, tipMinCents: 100, tipMaxCents: 2000, names: ['nightowl', 'harborfan'], requests: ['say hi to the camera'] } };
const camChat = () => {
    const pack = { ...platformsPack, ops: [...platformsPack.ops, camDef] };
    return withChatPacks(buildBase(camp()), { 'test-platforms': { on: true, options: packOptions(pack, { 'platform-glowcam': true }), pack } }, apply);
};

test('a live show builds an audience, tips arrive and are paid like sales, and it ends (0.76.0)', async () => {
    const { renderPrompt } = await import('../src/render.js');
    const s = camChat();
    assert.match(post(s, 'Nope', 'glowcam').reason, /go live there instead/);
    assert.ok(applyOp(s, { op: 'live.start', outlet: 'GlowCam', who: ['Sam'], title: 'Late chat' }, { src: 'model' }).ok);
    assert.equal(s.outlets.glowcam.registered, true, 'going live means the account exists');
    assert.match(applyOp(s, { op: 'live.start', outlet: 'glowcam' }, { src: 'model' }).reason, /Already live/);
    apply(s, { op: 'clock.advance', minutes: 60 });
    const l = s.live;
    assert.ok(l.peak > 20, `peak ${l.peak}`);
    assert.ok(l.tips.length > 0 && l.tipsCents === l.tips.reduce((a, t) => a + t.cents, 0));
    assert.equal(s.outlets.glowcam.grossCents, l.tipsCents, 'every tip is a sale on the platform');
    assert.ok(l.tips.every(t => t.cents >= 100 && t.cents <= 2000 && /^(nightowl|harborfan)\d*$/.test(t.name)));
    const p = renderPrompt(s, { budget: 20000 }).text;
    assert.match(p, /Live:\n- Sam is LIVE on GlowCam, "Late chat", 60 min in: \d+ watching now \(peak \d+\), \$[\d.]+ in tips from \d+ people/);
    assert.match(p, /Latest tips: /);
    assert.match(p, /do not invent others/);
    // The same show replays the same.
    const again = camChat();
    applyOp(again, { op: 'live.start', outlet: 'GlowCam', who: ['Sam'], title: 'Late chat' }, { src: 'model' });
    apply(again, { op: 'clock.advance', minutes: 60 });
    assert.deepEqual(again.live.tips, l.tips);
    assert.ok(applyOp(s, { op: 'live.end' }, { src: 'model' }).ok);
    assert.equal(s.live, null);
    assert.equal(s.outlets.glowcam.shows.length, 1);
    assert.match(statsLine(s), /GlowCam: .*1 show; last one 60 min, peak \d+ watching, \$[\d.]+ in tips/);
    // A show left running ends by itself after six hours.
    applyOp(s, { op: 'live.start', outlet: 'glowcam' }, { src: 'user' });
    apply(s, { op: 'clock.advance', minutes: 7 * 60 });
    assert.equal(s.live, null);
    assert.equal(s.outlets.glowcam.shows.at(-1).minutes, 6 * 60, 'it ends at six hours');
});

test('a campaign\'s channel adds its own fan and post phrases to the platform\'s (0.76.0)', () => {
    const w = structuredClone(world);
    w.start.ops[0].fans.phrases = { praise: ['Nice'], names: ['fan_a'] };
    w.start.ops[0].marketing.phrases = { post: ['New: "{title}"'] };
    const c = composeCampaign({ ...camp(), world: { id: 'harbor' }, start: { time: '2026-10-05T12:00:00', ops: [
        { op: 'char.add', name: 'Sam Carter', player: true },
        { op: 'platform.channel', platform: 'starlight', phrases: { praise: ['Harbor Lights forever'] }, postPhrases: ['Fresh from {handle}'] }] } }, w);
    const s = withChatPacks(buildBase(c), chat(), apply);
    assert.deepEqual(s.outlets.starlight.fans.phrases, { praise: ['Harbor Lights forever'], names: ['fan_a'] });
    assert.deepEqual(s.outlets.starlight.marketing.phrases.post, ['Fresh from {handle}']);
});

// ---------- ads on every platform (0.77.0) ----------
test('pack ads: prices follow the fees setting; a live ad brings viewers into a running show; tube ads earn ad money (0.77.0)', () => {
    const tube = { ...tubeDef, audience: { ...tubeDef.audience, promoViews: 1000 }, marketing: { sites: [], ads: [{ id: 'promoted', name: 'Promoted video', costCents: 1500, views: 8000, halfLife: 8 }] } };
    const cam = { ...camDef, marketing: { sites: [], ads: [{ id: 'slot', name: 'Front slot', costCents: 1000, views: 120, live: true, minutes: 30 }] } };
    const pack = { ...platformsPack, ops: [...platformsPack.ops, tube, cam] };
    const make = (fees = 'usual') => withChatPacks(buildBase(camp([{ op: 'money.tx', account: 'studio', cents: 10000, memo: 'start' }])),
        { 'test-platforms': { on: true, options: packOptions(pack, { 'platform-freeflix': true, 'platform-glowcam': true, fees }), pack } }, apply);
    assert.equal(make('higher').outlets.freeflix.marketing.ads[0].costCents, 2300, 'fees 1.5x, to the dollar');
    const s = make();
    assert.equal(s.outlets.freeflix.marketing.ads[0].costCents, 1500);
    // The live ad needs a show, cannot run on releases, and is paid from the platform's payout account.
    apply(s, { op: 'ads.set', outlet: 'glowcam', on: true });
    assert.match(applyOp(s, { op: 'ad.run', outlet: 'glowcam', ad: 'slot' }, { src: 'model' }).reason, /not live/);
    assert.match(applyOp(s, { op: 'ads.set', outlet: 'glowcam', auto: ['slot'] }, { src: 'model' }).reason, /during a live show/);
    apply(s, { op: 'live.start', outlet: 'glowcam', who: ['Sam'] });
    apply(s, { op: 'clock.advance', minutes: 5 });
    assert.ok(applyOp(s, { op: 'ad.run', outlet: 'glowcam', ad: 'slot' }, { src: 'model' }).ok);
    assert.equal(s.accounts.studio.cents, 9000);
    assert.match(applyOp(s, { op: 'ad.run', outlet: 'glowcam', ad: 'slot' }, { src: 'model' }).reason, /still running/);
    apply(s, { op: 'clock.advance', minutes: 40 });
    assert.ok(Math.abs(s.live.boost.brought - 120) < 30, `about 120 brought (${s.live.boost.brought})`);
    assert.ok(s.outlets.glowcam.promos.at(-1).views > 90, 'the ad shows its viewers in the traffic report');
    apply(s, { op: 'live.end' });
    // A promoted tube video: its views earn ad money like the upload's own.
    assert.ok(post(s, 'Free one', 'freeflix').ok);
    apply(s, { op: 'clock.advance', minutes: 3 * 24 * 60 });
    const before = s.projects['free-one'].adCents ?? 0;
    apply(s, { op: 'ads.set', outlet: 'freeflix', on: true });
    apply(s, { op: 'ad.run', outlet: 'freeflix', ad: 'promoted' });
    apply(s, { op: 'clock.advance', minutes: 2 * 24 * 60 });
    assert.ok(s.projects['free-one'].adCents - before >= 600, `8000 promoted views at $1/1000 earn about $8 (${s.projects['free-one'].adCents - before})`);
});

test('the Creator platforms pack: every platform has ads, every site can hold an account (1.1.0)', async () => {
    const fs = await import('node:fs');
    const pack = JSON.parse(fs.readFileSync(new URL('../packs/creator-platforms.pack.json', import.meta.url), 'utf8'));
    assert.deepEqual(checkPack(pack), []);
    for (const d of pack.ops.filter(o => o.op === 'platform.define')) assert.ok(d.marketing?.ads?.length >= 2, `${d.name} has ads`);
    const s = withChatPacks(buildBase(camp()), { 'creator-platforms': { on: true, options: packOptions(pack, Object.fromEntries(pack.ops.filter(o => o.op === 'platform.define').map(d => [`platform-${d.id}`, true]))), pack } }, apply);
    for (const id of ['plushpass', 'clipcellar', 'tubelust', 'lamplight']) assert.ok(s.outlets[id].marketing.ads.length >= 2, id);
    assert.ok(applyOp(s, { op: 'social.join', site: 'Chirp', handle: '@sam' }, { src: 'model' }).ok);
    assert.equal(s.outlets.plushpass.marketing.sites.find(x => x.name === 'Real Couples').account.grow, 0.05);
});
