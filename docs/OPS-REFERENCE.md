# Operation reference

Generated from the code by `tools/gen-ops-reference.mjs` (engine 0.99.93). Do not edit by hand: change the code or its doc comments and regenerate.

Every change to the story state is an **op**: a JSON object with an `"op"` name and fields. Campaigns, packs, buttons, hand edits and the AI tracker all send ops, and `applyOp` in `src/state/ops.js` validates each one before it changes anything. See [ARCHITECTURE.md](ARCHITECTURE.md) for how ops flow, and [CAMPAIGN-AUTHORING.md](CAMPAIGN-AUTHORING.md) for worked examples of most of them.

Columns:
- **Fields**: the fields the op's code reads. Not all are required; the examples in the authoring guide show typical use.
- **AI may send**: whether the tracking model may propose it. Ops marked "no" are for campaigns, packs, buttons and hand edits only; the tracker's proposals of them are refused.
- **Guide**: whether [CAMPAIGN-AUTHORING.md](CAMPAIGN-AUTHORING.md) has an example.

245 ops in 43 modules; 153 may be sent by the AI tracker.

## `src/state/ops.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `clock.advance` | `minutes`, `holdBank` | yes | yes |  |
| `clock.set` | `time`, `at`, `to` | yes | yes |  |
| `clock.pause` | `paused` | no | yes |  |
| `weather.set` | `text` | yes | yes |  |
| `place.add` | `name`, `id`, `parent`, `kind`, `detail`, `hours` | yes | yes |  |
| `place.set` | `place`, `name`, `detail`, `kind`, `hours`, `parent` | yes | yes |  |
| `place.remove` | `place` | no | yes |  |
| `scene.set` | `location`, `summary` | yes | yes |  |
| `char.add` | `name`, `id`, `player`, `location` | yes | yes |  |
| `char.profile` | `char`, `text` | no | — |  |
| `char.set` | `char`, `name`, `player`, `appearance`, `posture`, `activity`, `location` | yes | yes |  |
| `char.move` | `char`, `to`, `activity`, `posture` | yes | yes |  |
| `char.remove` | `char` | no | yes |  |
| `item.add` | `name`, `wornBy`, `carriedBy`, `condition`, `id`, `kind`, `detail`, `owner`, `qty` | yes | yes |  |
| `item.move` | `from`, `wornBy`, `carriedBy`, `item` | yes | yes |  |
| `item.set` | `item`, `name`, `owner`, `qty` | yes | yes |  |
| `item.remove` | `item` | yes | yes |  |
| `meter.define` | `name`, `id`, `min`, `max`, `scope`, `rest`, `decayPerHour`, `unit`, `hidden`, `private`, `bands`, `describe`, `holdDuring` | no | yes |  |
| `meter.add` | `meter`, `owner`, `delta` | yes | yes |  |
| `meter.set` | `meter`, `owner`, `value` | yes | yes |  |
| `account.add` | `name`, `id`, `owner`, `cents` | no | yes |  |
| `account.set` | `account`, `name`, `cents`, `owner` | no | yes |  |
| `money.tx` | `account`, `cents`, `income`, `memo` | yes | yes | { account, cents, memo?, income? } — v0.99.77: money put into an account with an income split (a gift, a sale, a transfer) is that account's own and is never shared out by the split; only `income: true` (channel payouts, meetups, sponsorships) is. |
| `debt.set` | `debt`, `cents`, `min`, `due`, `owner`, `name` | yes | yes |  |
| `debt.remove` | `debt` | no | yes |  |
| `rel.set` | `from`, `to`, `summary`, `values` | yes | yes |  |
| `rel.add` | `from`, `to`, `key`, `delta` | yes | yes |  |
| `fact.add` | `text`, `until`, `zone`, `knownBy`, `id`, `tags`, `keys`, `about` | yes | yes |  |
| `fact.reveal` | `fact`, `to` | yes | yes |  |
| `fact.set` | `fact`, `tags`, `text`, `knownBy`, `keys` | no | yes |  |
| `fact.remove` | `fact` | no | yes |  |
| `thread.add` | `title`, `id`, `detail`, `kind` | yes | yes |  |
| `thread.set` | `thread`, `status`, `detail`, `title` | yes | yes |  |
| `event.add` | `title`, `at`, `id`, `detail` | yes | yes |  |
| `event.set` | `event`, `status`, `at`, `detail`, `title` | yes | yes |  |
| `memory.add` | `text`, `weight` | yes | yes |  |
| `slip.add` | `said`, `truth`, `find`, `fix`, `fixed`, `whole` | yes | — |  |
| `memory.remove` | `memory` | no | yes |  |
| `deal.propose` | `title`, `by`, `with`, `id`, `terms` | yes | yes |  |
| `deal.respond` | `deal`, `who`, `answer`, `note` | yes | yes |  |
| `deal.withdraw` | `deal`, `who`, `note` | yes | yes |  |
| `deal.terms` | `deal`, `by`, `add`, `remove` | yes | yes |  |
| `deal.close` | `deal`, `status` | yes | yes |  |
| `deal.reopen` | `deal` | no | yes |  |
| `limit.set` | `who`, `text`, `firm` | yes | yes |  |
| `limit.remove` | `limit` | no | yes |  |
| `capacity.set` | `when` | no | — |  |
| `rule.set` | `rule`, `enabled` | no | — |  |
| `notes.set` | `text` | no | yes |  |

## `src/state/production.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `outlet.add` | `name`, `id`, `registered`, `handle`, `feePct`, `holdHours`, `settleHour`, `minPayoutCents`, `payoutAccount`, `priceCents`, `detail`, `metrics`, `suggested` | no | yes |  |
| `outlet.set` | `outlet`, `suggested`, `registered`, `handle`, `priceCents`, `autoPromote`, `subPriceCents`, `feePct`, `holdHours`, `settleHour`, `minPayoutCents`, `payoutAccount` | yes | yes |  |
| `outlet.metric` | `outlet`, `key`, `value`, `delta` | yes | yes |  |
| `project.add` | `title`, `id`, `stage`, `kind`, `participants`, `deal`, `notes`, `script` | yes | yes |  |
| `project.set` | `project`, `title`, `priceCents`, `notes`, `script`, `access`, `kind`, `deal`, `participants`, `stage` | yes | yes |  |
| `project.record` | `on`, `project`, `title`, `kind` | yes | yes |  |
| `project.asset` | `project`, `kind`, `label`, `detail` | yes | yes |  |
| `project.release` | `project`, `outlet`, `access`, `priceCents`, `handle`, `title` | yes | yes |  |
| `promo.run` | `outlet`, `project`, `sites`, `by` | yes | yes | Posts on other sites point people to a release (default: the newest one). |
| `sale.record` | `project`, `outlet`, `count`, `priceCents`, `memo` | yes | yes |  |
| `outlet.payout` | `outlet` | yes | yes |  |

## `src/state/stances.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `stance.set` | `who`, `remove`, `what`, `stance`, `note`, `act`, `words` | no | — | Campaign or hand: { who, what, stance, act?, words?, note?, remove? } — how someone feels about doing something. act: a narration pack's catalog id it stands for. words: other ways a message says it ("record", "video" for filming). stance: one of STANCES. |
| `stance.shift` | `who`, `stance`, `why`, `toward`, `deal` | yes | — | Story: { who, stance, toward: 'yes'\|'no', why, deal? } — talking it through, trying it and liking it, or a bad time moves a stance one step. Once a day per stance. A hard limit moves only with `deal`: an open agreement they said a sober yes to. |
| `push.record` | `who`, `by`, `what` | yes | — | Story: { who, by, what } — `by` pushed again after `who` said no (asked again, kept going, pressed). Trust falls and resentment grows, more with each push and twice as much over a hard limit; at three pushes in PUSH_HOURS they end the scene. |

## `src/state/permits.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `permit.add` | `who`, `from`, `what`, `every`, `permit` | yes | — | { who, from, what, every?, permit? } — who may do what without asking; from: who gave it. every: story hours after which an unused go-ahead is brought up (default 24). permit: an existing one to widen or reword (the same two people), instead of adding another. |
| `permit.use` | `permit` | yes | — | { permit } — they just used it. |
| `permit.end` | `permit` | yes | — | { permit } — they just used it. */ 'permit.use'(s, op) { const p = s.permits[permitId(s, op.permit)]; p.lastUsed = s.clock.now; p.uses = (p.uses ?? 0) + 1; }, /** { permit } — the one who gave it takes it back. |

## `src/state/knowledge.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `belief.set` | `who`, `text`, `belief`, `certainty`, `source`, `wrong`, `truth`, `fact` | yes | yes |  |
| `belief.drop` | `who`, `belief` | yes | yes |  |
| `fact.change` | `fact`, `text`, `toldTo` | yes | yes | A fact changed. Only `toldTo` (default: everyone present; everyone for a change by hand) learn the new version. |
| `belief.confirm` | `who`, `belief` | yes | yes | The belief turns out true and is now known: it becomes (or joins) a fact. |

## `src/state/bonds.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `milestone.config` | `track`, `keep`, `watch`, `aliases` | no | yes | Campaign or hand: the status track and the firsts the tracker should watch for. |
| `rel.status` | `status`, `because`, `declared`, `since` | yes | yes |  |
| `rel.keep` | `status`, `keep`, `because` | yes | yes | v0.50: a kept status ends (or comes back) on its own, e.g. the friendship itself ends. |
| `milestone.add` | `what`, `before`, `at`, `when` | yes | yes |  |
| `milestone.remove` | `what` | no | — |  |
| `drive.set` | `who`, `drive`, `name`, `remove`, `level`, `grow`, `floor`, `act` | no | yes | Campaign or hand: define a drive. |
| `drive.shift` | `who`, `drive`, `delta`, `why` | yes | yes | A drive is fed (negative) or stirred up (positive) by what happened. |

## `src/state/marketing.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `marketing.config` | `outlet`, `off`, `sites`, `default`, `ads`, `phrases` | no | yes | Campaign or hand: known sites, ad products, post phrases. |
| `social.join` | `site`, `handle`, `followers` | yes | — | v0.77: they make an account on a promotion site (the story shows the sign-up done). |
| `social.set` | `site`, `handle`, `followers` | yes | yes | v0.77: a new handle; followers only by hand or from a campaign. |
| `social.leave` | `site` | yes | yes | v0.77: a new handle; followers only by hand or from a campaign. */ 'social.set'(s, op, ctx) { const a = accountOn(s, op.site ?? '') ?? fail(`No account on "${op.site}"`); if (op.handle != null) a.handle = String(op.handle).trim().slice(0, 60); if (op.followers != null) { if (ctx.src === 'model') fail('Followers come from the posts, not from the story'); a.followers = nonNeg(op.followers, 'followers'); } }, /** v0.77: they delete the account; its followers are gone. |
| `ads.set` | `outlet`, `on`, `auto`, `account` | yes | yes | v0.77: they delete the account; its followers are gone. */ 'social.leave'(s, op) { const a = accountOn(s, op.site ?? ''); if (!a \|\| a.closed) fail(`No account on "${op.site}"`); a.closed = s.clock.now; a.followers = 0; }, /** Opt in or out of paid ads (any time), choose which run on every release, and the account that pays. |
| `ad.run` | `outlet`, `ad`, `project` | yes | yes | Buy one ad now (paid ads must be switched on). Default: the newest release. |

## `src/state/body.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `upkeep.config` | `rules`, `sleep` | no | yes |  |
| `mark.add` | `where`, `on`, `what`, `hours`, `clearedBy` | yes | yes |  |
| `mark.clear` | `mark`, `on`, `by`, `what`, `where` | yes | yes |  |
| `cycle.set` | `cycle`, `day1`, `length`, `private`, `owner`, `name`, `phases`, `id` | no | yes |  |
| `cycle.start` | `cycle`, `owner` | yes | yes |  |
| `trait.set` | `who`, `group`, `name`, `value`, `keys`, `zone`, `shared` | yes | yes |  |
| `trait.remove` | `who`, `group`, `name`, `id` | no | yes |  |
| `macro` | `id` | yes | yes |  |

## `src/state/games.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `game.hand` | `game`, `summary`, `winners`, `stake` | no | — | The line the button puts into the player's message. */ export function handLine(result, stake) { return `[Cards dealt by the table, fixed: ${result.summary}${stake ? ` Stake: ${stake}.` : ''}]`; } export const GAME_OPS = { /** Record a hand the player dealt with the button. Never from automatic tracking. |

## `src/state/cityops.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `city.event` | `text`, `place`, `at`, `from` | yes | yes | A noticeable public happening in the city: a closure, an opening, a fire, a festival. |

## `src/state/residents.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `resident.add` | `name`, `id`, `inWorld` | yes | yes | A person who lives in the world. The tracker adds people the story introduces who could be met again. |
| `resident.set` | `resident`, `routine`, `ties`, `about`, `name` | yes | yes |  |
| `resident.note` | `resident`, `text`, `at`, `from` | yes | yes | Something noticeable that happened to or about a resident: they remember it, and so does the world. |

## `src/state/economy.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `venue.offer` | `place`, `item`, `kit`, `cents`, `remove`, `note` | yes | yes | A price the story establishes at a venue ("a pint is $8 here"). cents null removes it. |
| `venue.set` | `place`, `priceLevel` | yes | yes |  |
| `price.set` | `item`, `cents`, `remove`, `per`, `note`, `where` | yes | yes | A typical price around town: rent, a coffee, a ferry fare. |
| `job.add` | `title`, `place`, `id`, `payCents`, `shiftHours`, `schedule`, `about`, `payday`, `open` | yes | yes | A job going in the world (a posting, an offer, an agency's standing work). |
| `job.set` | `job`, `title`, `payCents`, `shiftHours`, `payday`, `open` | yes | yes |  |
| `job.take` | `job`, `who`, `account` | yes | yes | Someone is hired. |
| `job.leave` | `job`, `who` | yes | yes |  |
| `job.shift` | `job`, `who`, `hours` | yes | yes | A shift actually worked. Pay goes in now, or on Friday's payday for weekly jobs. |

## `src/state/calendar.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `calendar.add` | `title`, `when`, `id`, `place`, `from`, `to`, `about`, `price` | yes | yes | A public event: recurring or once. |
| `calendar.set` | `event`, `off`, `cancel`, `when`, `about`, `place` | yes | yes | Change an event, call off one date, or end it. |
| `climate.set` | `months`, `seed` | no | yes | Monthly normals: { "10": { high: 59, low: 47, rain: 0.55, note: "..." } } (°F, chance of rain). |
| `news.add` | `headline`, `text`, `at`, `place`, `from` | yes | yes | A local news story. |

## `src/state/citylife.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `citylife.start` | `since`, `off`, `trips`, `rate` | no | yes | A Monday 00:00 on or before t. */ function mondayOf(t) { const d = new Date(toMs(t)); const back = (d.getUTCDay() + 6) % 7; return addMinutes(`${String(t).slice(0, 10)}T00:00:00`, -back * 1440); } function worldKey(s) { return s.campaign?.world?.id ?? s.campaign?.id ?? 'world'; } export const CITYLIFE_OPS = { /** The world says from when its city has a life (and may name trips its people take). |

## `src/state/fluids.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `fluid.set` | `who`, `kind`, `typical`, `low`, `high`, `label`, `recoverHours`, `bladder`, `dryHours`, `dries`, `verb`, `often` | no | yes |  |
| `fluid.release` | `who`, `kind`, `ml`, `where`, `on`, `clearedBy` | yes | yes | Someone releases a fluid onto a person, thing or place. ml only when the story states it. |

## `src/state/voice.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `voice.set` | `who`, `clear`, `habits`, `dialect`, `manner`, `names`, `upset`, `phrases`, `never`, `examples`, `bits`, `home`, `tone` | no | yes | { who, dialect?, manner?, names?, upset?, phrases?[], never?[], examples?[], habits?[], home?, tone?: { signs[], drift?[] }, rhythm?, humor?, notices?, affection?, flirts?, argues?, unlike?, bits?[], clear? } |
| `narration.set` | `clear`, `avoid` | no | yes | v0.99.60: { voice?, rhythm?, description?, humor?, avoid?[], clear? } How this story's narration reads, its own and not any other story's: the campaign's or the player's, never the tracker's. |
| `voice.tic` | `who`, `phrase`, `ban`, `forms` | no | — | v0.86: { who, phrase, ban: true\|false } From the tic tracker: ban a phrase (it joins the Never list, quoted, so replies are checked for it) or mark it fine (it is not flagged again). |

## `src/state/gear.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `gear.define` | `id`, `stats`, `parts`, `name`, `kind`, `economy`, `fuelStat`, `fuelPrice`, `describe`, `words`, `alwaysOn` | no | yes | { id, name, kind?, stats:[{id,name,unit,max?,min?,fuel?}], parts:[{id,name,by,life,warnAt?,failAt?,symptom?,failure?,blocks?,fix:{work,hours,partsCents,shopCents,skill,difficulty,tools}}], economy?:{city,highway}, fuelStat? } |
| `gear.fit` | `item`, `profile`, `stats`, `parts`, `notes` | no | yes | { item, profile, stats:{id:value}, parts:{id:used}, notes? } |
| `gear.set` | `item`, `stats`, `stat`, `value`, `part`, `used`, `failed`, `notes`, `on` | yes | yes | By hand or from the story: { item, stats?:{id:value}, part?, used?, failed?, notes? } |
| `gear.fill` | `item`, `stat`, `amount`, `cents`, `payFrom` | yes | yes | Fuel up or top off: { item, amount? (default: to full), payFrom?, cents? (per unit; default the price list) } |
| `gear.service` | `item`, `part`, `by`, `outcome`, `payFrom` | yes | yes | A part fixed: { item, part, by?:'shop'\|person, payFrom?, outcome?:'good'\|'botched' } |
| `gear.use` | `item`, `hours`, `uses` | yes | yes | Use that wears parts without travel: { item, hours?, uses? } |
| `skill.set` | `who`, `skill`, `level`, `note`, `last` | no | yes | Use that wears parts without travel: { item, hours?, uses? } */ 'gear.use'(s, op) { const it = gearItem(s, op.item); if (op.hours) wear(s, it, 'hours', num(op.hours, 'hours', { min: 0, max: 48 }), `${s.clock.now}\|h`); if (op.uses) wear(s, it, 'uses', num(op.uses, 'uses', { min: 0, max: 100 }), `${s.clock.now}\|u`); }, /** { who, skill, level, note? } by hand or campaign |
| `skill.practice` | `who`, `skill`, `hours` | yes | yes | { who, skill, hours } |
| `travel.map` | `coords`, `road`, `local`, `fares`, `who`, `to`, `by`, `miles`, `payFrom` | no | yes | { who, skill, hours } */ 'skill.practice'(s, op) { const who = charId(s, op.who), name = str(op.skill, 40) \|\| fail('Missing skill'); practice(s, who, name, num(op.hours, 'hours', { min: 0.1, max: 12 })); }, /** World map: { coords:{place:[x,y]} (miles), road?, local?, fares?:{bus,ferry,rideshareBase,ridesharePerMile} } |
| `travel` | `who`, `to`, `by`, `miles`, `payFrom` | yes | yes | People go somewhere: { who, to, by: vehicle item \| walk \| bike \| bus \| rideshare \| ferry, payFrom?, miles? } |
| `task.define` | `id`, `name`, `skill`, `difficulty`, `hours`, `tools`, `partsCents`, `shopCents`, `good`, `botched`, `words`, `consumes`, `timer`, `effects`, `botchedEffects`, `wear`, `habit` | no | yes | The settled roll for this person's next try at this job. */ function taskRoll(s, def, who) { const tries = (s.taskLog ?? []).filter(x => x.task === def.id && x.who === who).length; const odds = taskOdds(skillLevel(s, who, def.skill), def.difficulty); return rnd(`${def.id}\|${who}\|${tries}`) < odds ? 'good' : 'botched'; } export const TASK_OPS = { /** { id, name, skill, difficulty, hours, tools?, partsCents?, shopCents?, good?, botched?, words? } |
| `task.do` | `task`, `by`, `who`, `item`, `outcome`, `hours`, `payFrom` | yes | yes | { task, who \| by:'shop', item?, payFrom?, hours?, outcome?:'good'\|'botched' } |
| `timer.start` | `who` | yes | yes | A kitchen timer: { what, minutes, overAfter?, done?, over?, who? } |
| `timer.stop` | `what` | yes | yes | A kitchen timer: { what, minutes, overAfter?, done?, over?, who? } */ 'timer.start'(s, op) { startTimer(s, { ...timerDef(op), who: op.who ? charId(s, op.who) : null }); }, /** { what } taken out, finished or called off |

## `src/state/bed.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `bed.config` | `on`, `climax`, `discover`, `playerArousal` | no | — | { on?, climax?: mixed \| player \| body, discover?, playerArousal? } — from a switchable pack's options. |
| `bed.profile` | `who`, `clear`, `speed`, `multiple`, `recovery`, `talk` | no | — | { who, speed?, comesFrom?[], fast?[], slow?[], multiple?, recovery?, moves?[], tells?[], likes?[], noes?[], talk?, clear? } moves and tells may start with a band: "warm:", "worked:", "close:", "edge:". Set by the campaign or by hand. |
| `bed.reveal` | `who`, `text` | no | — | { who, text? } — mark a profile line as found out (or, with no text, all of them); for discover mode. |

## `src/state/npc.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `npc.config` | `on`, `auto` | no | — | { on?, auto? } — from the NPC pack. Whoever is in the story when it is switched on is the campaign's. |
| `npc.profile` | `who`, `clear`, `age`, `conflicts` | no | — | { on?, auto? } — from the NPC pack. Whoever is in the story when it is switched on is the campaign's. */ 'npc.config'(s, op) { const c = (s.npcConf ??= {}); if (op.on != null) c.on = !!op.on; if (op.auto != null) c.auto = !!op.auto; if (op.on) c.skip = [...new Set([...(c.skip ?? []), ...Object.keys(s.characters ?? {})])]; }, /** { who, age?, gender?, pronouns?, from?, home?, job?, ties?, conflicts?, clear? } — by the player (or the NPC writer for them). |
| `npc.tried` | `who` | no | — | { who } — the NPC writer gave up on someone after a bad answer (counts tries). |

## `src/state/love.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `love.config` | `on` | no | — | The prompt line for someone present, or null: "love: feels loved through …; shows it through …". */ export function loveLine(s, id) { if (!loveConfig(s)) return null; const l = loveOf(s, id); if (!l \|\| !(l.receives?.length \|\| l.gives?.length)) return null; return `love languages: ${[l.receives?.length && `feels most loved through ${names(l.receives)}`, l.gives?.length && `shows love through ${names(l.gives)}`].filter(Boolean).join('; ')}`; } export const LOVE_OPS = { /** { on? } — from the Love languages pack. |
| `love.set` | `who`, `clear`, `receives`, `gives` | no | — | { on? } — from the Love languages pack. */ 'love.config'(s, op) { const c = (s.loveConf ??= {}); if (op.on != null) c.on = !!op.on; }, /** { who, receives?, gives?, clear? } — by the campaign, the player or the NPC writer. |

## `src/state/outfits.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `outfit.prefer` | `who`, `clear`, `home`, `note` | no | — | v0.99.62: { who, home: 'lingerie' \| [words], note?, clear? } What someone chooses to wear at home. By hand or the campaign. |
| `outfit.config` | `on`, `auto` | no | — | { on?, auto? } — by the Outfits pack. |
| `outfit.pick` | `who`, `wear`, `naked`, `replace` | no | — | { who, wear: [{ name, item?, detail? }], replace?, naked? } — by the outfit writer or by hand. item: a put-away piece they own (taken from where it is kept). replace: take off what they have on first (picks go back, the story's own clothes are put away). naked: known to be wearing nothing. |
| `outfit.tried` | `who` | no | — | { who } — the writer asked about someone and got nothing usable: wait before asking again. |
| `outfit.shown` | `item` | yes | — | { who } — the writer asked about someone and got nothing usable: wait before asking again. */ 'outfit.tried'(s, op) { const who = charId(s, op.who); (s.outfitConf ??= {}).tried = { ...(s.outfitConf.tried ?? {}), [who]: s.clock.now }; }, /** { item } — the story has shown a picked piece, so it is no longer only a pick. |

## `src/state/people.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `person.config` | `on`, `auto` | no | — | { on?, auto? } — by the Complete people pack. |
| `person.set` | `who`, `by`, `age`, `gender`, `pronouns`, `looks`, `clear`, `notAssumed`, `assumed` | no | — | { on?, auto? } — by the Complete people pack. */ 'person.config'(s, op, ctx) { if (ctx?.src === 'model') fail('Complete people is switched on by its pack'); const c = (s.peopleConf ??= {}); if (op.on != null) c.on = !!op.on; if (op.auto != null) c.auto = !!op.auto; }, /** { who, age?, gender?, pronouns?, looks?, by?: 'story' \| 'model' \| 'you', assumed?: [field], clear?: [field] } — by the player, or filled for them. Never from tracking: these are locked against it. |
| `person.tried` | `who` | no | — | { who } — the people check found nothing usable: wait before asking again. |

## `src/state/postplan.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `post.plan` | `outlet`, `perWeek`, `days`, `time`, `cast`, `access` | no | — | Monday 00:00 of the week `t` is in. */ export function weekStart(t) { const back = (ORDER.indexOf(dayOf(t)) + 7) % 7; return addMinutes(dateOf(t) + 'T00:00:00', -back * 24 * 60); } export const POSTPLAN_OPS = { /** { outlet, perWeek (0 = off), cast: [names], days?: ['mon',…], time?: 'HH:MM', access? } |
| `post.bank` | `outlet`, `project`, `remove` | no | — | v0.99.82: a finished video kept back for the posting schedule (filmed ahead, for a break in filming). { outlet, project } puts it at the back of the queue; { outlet, project, remove: true } takes it out. At each posting time the first banked video goes up by itself. By hand or Skip ahead only. |

## `src/state/split.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `money.split` | `account`, `off`, `shares`, `reserveDays` | no | — | { account, shares: [{ to, pct }], reserveDays? (31), off? } — the rest of each sum stays in `account`. |

## `src/state/growth.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `account.grow` | `account`, `kind`, `apy`, `mean`, `vol` | no | yes | { account, kind: 'savings'\|'invest'\|'off', apy? (savings, % a year, 4), mean? (invest, % a year, 7.5), vol? (invest, % a year, 15) } |

## `src/state/persona.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `persona.config` | `on`, `auto` | no | — | The builder's answer as a personality, or null. */ export function parsePersona(text) { const m = String(text ?? '').match(/\{[\s\S]*\}/); if (!m) return null; let raw; try { raw = JSON.parse(m[0]); } catch { return null; } const p = cleanPersona(raw); return p && !personaGaps(p).length ? p : null; } // ---------- ops ---------- export const PERSONA_OPS = { /** { on?, auto? } — by the Personalities pack. When it first goes on, the people already there are the campaign's own. |
| `persona.set` | `who`, `clear` | no | — | { who, core?, contradictions?, situations?, history?, growth?, new?, clear? } — by hand or the builder (saved as the player's). |
| `persona.tried` | `who` | no | — | { who } — a build that came back unusable (two tries per person, then it stops trying). |
| `persona.suggest` | `who`, `change`, `why` | yes | — | { who } — a build that came back unusable (two tries per person, then it stops trying). */ 'persona.tried'(s, op) { const id = charId(s, op.who); const c = (s.personaConf ??= {}); (c.tried ??= {})[id] = (c.tried[id] ?? 0) + 1; }, /** { who, change, why? } — the tracker: something in the story shifted how someone feels or acts for good. Waits for the player. |
| `persona.answer` | `suggestion`, `answer`, `text` | no | — | { suggestion, answer: 'accept'\|'dismiss', text? } — the player's answer; an accepted change is kept as one of their latest changes. |

## `src/state/kit.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `kit.buy` | `item`, `place`, `qty`, `owner`, `account` | yes | — | { item (as on the price list), place? (the shop; default where they are), account?, owner?, qty? } Pays the listed price from the account and puts the item in the story; a priced piece of creator gear joins their kit. |
| `kit.set` | `item`, `off` | no | — | By hand: { item, role, grade } marks something they own as creator gear; { item, off } unmarks it. |

## `src/state/deals.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `sponsor.add` | `name`, `place`, `pay`, `rate`, `deliver`, `id`, `local`, `business`, `person`, `category`, `about`, `minFollowers`, `minCents`, `maxCents`, `days` | no | — | A business that sponsors creators: { name, local?, place? (its shop: credit is spent there), business?, person? (who writes), category?, about?, minFollowers? (200), pay? 'cash'\|'credit', rate? [lo, hi] cents per follower, minCents?, maxCents?, deliver?: { kind: photos\|video, text }, days? (14) } |
| `sponsor.forgive` | `sponsor` | no | — | v0.99.86: { sponsor } by hand: a sponsor burned by a lapsed deal is willing to work together again (new offers can come). |
| `sponsor.offer` | `sponsor`, `outlet`, `to`, `pay`, `deliver`, `at`, `id`, `respondDays`, `who`, `days`, `text` | no | — | An offer: { sponsor, to (who it's for), pay: { kind: cash\|credit, cents }, deliver?: { kind, text }, who? (who takes part), days? (due after accepting), respondDays? (5), at? (a later time: it arrives then), text?, id? } |
| `sponsor.accept` | `deal` | yes | — | { deal } They say yes: the clock to deliver starts; store credit is theirs to spend. |
| `sponsor.decline` | `deal` | yes | — | { deal } They turn it down. |
| `sponsor.counter` | `deal`, `cents` | yes | — | { deal } They turn it down. */ 'sponsor.decline'(s, op) { const d = dealOf(s, op.deal); if (d.status !== 'offered') fail(`That deal is ${d.status}`); d.status = 'declined'; d.closed = s.clock.now; }, /** { deal, cents } Ask for more, once: the sponsor agrees up to its ceiling, else meets it there. |
| `sponsor.deliver` | `deal`, `project` | yes | — | { deal, project } The sponsored post is up: the released project it was. Cash is paid now. |

## `src/state/services.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `service.list` | `name`, `outlet`, `business`, `stamp`, `kind`, `owners`, `ownersKnown`, `about`, `place`, `subCents`, `ppv`, `menu` | no | — | A service run in another story (from the world history). |
| `service.use` | `action`, `by`, `service`, `cents`, `text`, `kind`, `item` | yes | yes | Someone uses a service: subscribe, unsubscribe, buy, tip, message, request, book. |
| `service.reply` | `to`, `service`, `text`, `cents`, `kind` | no | — | The owners' answer, arriving in the story of the person who used the service. |

## `src/state/physical.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `body.set` | `who`, `values`, `field`, `value`, `unit` | no | yes |  |
| `physical.config` | `erectMeter`, `erectAt`, `intimateNote` | no | yes |  |
| `pos.set` | `who`, `to` | yes | yes |  |
| `contact.set` | `a`, `b`, `kind`, `minutes` | yes | yes |  |
| `contact.end` | `a`, `b`, `kind` | yes | yes |  |
| `wear.set` | `item`, `open`, `sheer`, `covers` | yes | yes |  |
| `wear.off` | `who`, `keep` | yes | — | Someone takes off everything (a shower, bed). keep: words for what stays on (earrings, piercing jewelry). |
| `light.set` | `place`, `light` | yes | yes |  |

## `src/state/acts.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `act.set` | `a`, `b`, `spec`, `minutes` | yes | — | { a, b, act, position?, mods?, minutes?, spec } — a: the one penetrating, using the mouth or the hands; b: the one receiving. If the bodies only fit the other way round, the roles swap. |
| `act.end` | `a`, `b` | yes | — | { a, b? } — they stop (b left out: everything a is doing with anyone). |
| `anatomy.set` | `who`, `has` | no | — | { who, has: ['penis' \| 'vulva' \| 'breasts', …] \| null } — what someone's body has (null: read it from the story). |

## `src/state/life.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `bill.set` | `name`, `bill`, `id`, `remove`, `cents`, `every`, `day`, `hour`, `account`, `autopay`, `debt`, `graceDays`, `noticeDays`, `min`, `owner`, `next` | no | yes |  |
| `order.add` | `items`, `item`, `arrives`, `to`, `cents`, `account`, `from` | yes | yes |  |
| `order.set` | `order`, `status`, `arrives` | yes | yes |  |
| `text.add` | `from`, `to`, `text`, `at`, `read` | yes | yes |  |
| `await.add` | `who`, `from`, `about`, `kind`, `at` | yes | yes | { who, from, about, kind?: person\|business, at? } who is waiting to hear back from whom, about what. |
| `await.done` | `who`, `from`, `how` | yes | — | { who, from, how: answered\|dropped } the wait is over another way (a call, in person, given up). |
| `text.read` | `who`, `from` | yes | yes |  |
| `habit.set` | `who`, `what`, `id`, `remove`, `perWeek`, `when`, `place`, `private`, `days`, `hours` | no | yes |  |
| `habit.done` | `habit` | yes | yes |  |

## `src/state/media.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `audience.config` | `outlet`, `off` | no | yes | Campaign or hand: an outlet's audience model. |
| `project.quality` | `project`, `quality`, `gear` | yes | yes |  |
| `camera.set` | `camera`, `name`, `remove`, `on`, `photo`, `holder`, `target`, `place`, `shot`, `project`, `title` | yes | yes |  |
| `privacy.set` | `who`, `because` | yes | yes | Who may be shown. Set by the campaign, by hand, or by the tracker when someone states it (needs because). |

## `src/state/encounters.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `encounter.config` | `id`, `off`, `pool`, `places`, `kinds`, `ages`, `chance`, `needs`, `gender`, `drawnTo`, `interestsPick`, `limitsPick`, `note` | no | yes | Campaign or by hand. { id, kinds?: ['bar','club'], places?: [...], chance (0–1 per visit), needs?: [names who must be there with the player], gender?: 'woman', ages?: [min,max], drawnTo?: [{ who, from: minutes }], interestsPick?, limitsPick?, note?, pool: { first, last, looks, styles, manners, reasons, jobs, interests, limits }, off? } |
| `encounter.end` | `who` | no | yes | By hand: end an encounter (she leaves, or the night is over). |

## `src/state/substances.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `substance.define` | `id`, `name`, `max`, `clearPerHour`, `halfLifeMin`, `forms`, `after`, `tolerance`, `mixes`, `stashes`, `cravings`, `dependentAt`, `unit`, `describe`, `bands` | no | — | { id, name, unit?, max?, describe?, clearPerHour? \| halfLifeMin?, bands, forms: [{ id, name, amount, onsetMin?, effects?: { meter: delta } }], after?: [{ peakAtLeast, hours, text }], tolerance?: { perUse, max, fadeDays, text? }, mixes?: [{ with, text }] } |
| `substance.use` | `who`, `count` | yes | — | { who, substance?, form?, count? } the story shows someone drink, smoke or take something. |
| `substance.stock` | `stash`, `who`, `at`, `count` | yes | — | { stash, who?, count?, at? } someone gets a bottle, an eighth, a pack: carried by who, or left at a place. |
| `substance.set` | `who`, `substance`, `level`, `clear`, `tolerance`, `lastUse` | no | — | { who, substance, level?, tolerance?, clear? } a correction by hand. |
| `substance.config` | `afterScale` | no | — | { afterScale?, supply?, cravings? } how hard after-effects hit (0 none, 1 as defined, 2 double), and the optional parts. |
| `substance.profile` | `who`, `substance`, `text` | no | — | { who, substance, text } how this person is on it (campaign or by hand). |

## `src/state/platforms.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `platform.define` | `id`, `kind`, `name`, `feePct`, `on` | no | yes | A world, campaign or pack: a platform anyone in the setting could use. Nothing exists in the story until a chat switches it on (platform.enable, from the Creator platforms pack). |
| `platform.channel` | `platform` | no | yes | A campaign or by hand: its own channel on a platform (registered, handle, numbers, payout account). |
| `platform.config` | — | no | — | The chat's platform options (from the pack): audience speed, fees and fan activity, as multipliers. |
| `platform.enable` | `platforms` | no | — | Switch platforms on in this chat (from the pack's options). One already in the chat is kept as it is. |

## `src/state/tube.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `tube.browse` | `outlet`, `search`, `page`, `who` | yes | — | Someone opens the site or searches it (the tracker, or by hand). |
| `tube.watch` | `outlet`, `video`, `title`, `search`, `who` | yes | — | Someone opens the site or searches it (the tracker, or by hand). */ 'tube.browse'(s, op) { const o = tubeOf(s, op.outlet); const q = String(op.search ?? '').trim().slice(0, 80); s.browsing = { outlet: o.id, search: q, page: Math.max(0, Math.min(20, Math.round(Number(op.page) \|\| 0))), at: s.clock.now, who: viewers(s, op.who) }; }, /** Someone puts a video on: by its id, by its title among what is on screen, or the first match for a search. |
| `tube.stop` | — | yes | — | They stop watching, or close the site. |

## `src/state/live.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `live.start` | `outlet`, `who`, `title` | yes | — | They go live (the tracker when the story starts a show, or by hand). Going live means the account exists. |
| `live.end` | — | yes | — | The show ends. |

## `src/state/shoot.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `shoot.plan` | `title`, `beats`, `cast`, `crew`, `length`, `room`, `concept`, `shoot`, `private`, `idea`, `wardrobe`, `props`, `project` | yes | yes | { title, private?, idea?, room?, wardrobe?, props?, cast?, crew?, beats?: [text \| {text, minutes?, angle?}], length? (target minutes), project?, shoot? } Plans a shoot, or updates the plan with that title (or, with shoot, that plan: it may then be renamed). Beats: a given list replaces the plan's; while on set, the beat in progress keeps its place. |
| `shoot.start` | `shoot` | yes | yes | Start filming a planned shoot: it is the one on set until it wraps. |
| `shoot.beat` | `to` | yes | yes | Start filming a planned shoot: it is the one on set until it wraps. */ 'shoot.start'(s, op) { if (activeShoot(s)) fail(`"${activeShoot(s).title}" is still on set: wrap it first`); const sh = shootOf(s, op.shoot); if (sh.status === 'wrapped') fail(`"${sh.title}" is already wrapped`); sh.status = 'active'; sh.started = s.clock.now; s.shootOn = sh.id; return sh.id; }, /** The next (or a given) beat of the plan. |
| `shoot.mark` | `note`, `thumb` | no | yes | The next (or a given) beat of the plan. */ 'shoot.beat'(s, op) { const sh = activeShoot(s) ?? fail('No shoot is on set'); if (!sh.beats.length) fail('This shoot has no beats'); const to = op.to === 'back' ? sh.beat - 1 : op.to === undefined \|\| op.to === 'next' ? sh.beat + 1 : Math.round(Number(op.to)) - 1; if (!(to >= 0 && to < sh.beats.length)) fail(to >= sh.beats.length ? 'That was the last beat' : 'No such beat'); sh.beat = to; sh.offScript = null; }, /** A moment worth keeping: a highlight or a thumbnail. |
| `shoot.retake` | — | yes | yes | A moment worth keeping: a highlight or a thumbnail. */ 'shoot.mark'(s, op, ctx) { if (ctx?.src === 'model') fail('Moments are marked by the director'); const sh = activeShoot(s) ?? fail('No shoot is on set'); const open = sh.takes.find(t => !t.end); sh.marks.push({ at: s.clock.now, beat: sh.beat, take: open?.n ?? null, note: str(op.note, 200), thumb: !!op.thumb }); if (sh.marks.length > 40) sh.marks.shift(); }, /** Go again: the take so far is a retake (left out of the cut), and a new one starts here. |
| `shoot.ooc` | `on` | no | yes | Go again: the take so far is a retake (left out of the cut), and a new one starts here. */ 'shoot.retake'(s, op) { const sh = activeShoot(s) ?? fail('No shoot is on set'); const open = sh.takes.find(t => !t.end) ?? [...sh.takes].reverse().find(t => !t.retake) ?? fail('Nothing filmed yet to go again on'); open.retake = true; if (!open.end) { closeTake(s, sh, open); if (rollingFor(s, sh).length) openTake(s, sh); } }, /** Stepping out of the scene (the camera may keep rolling), and back in. |
| `shoot.offscript` | `resolve`, `note` | yes | yes | Stepping out of the scene (the camera may keep rolling), and back in. */ 'shoot.ooc'(s, op) { const sh = activeShoot(s) ?? fail('No shoot is on set'); sh.ooc = op.on === undefined ? !sh.ooc : !!op.on; }, /** The story went off the plan ({ note }); the director keeps it (the plan adapts) or goes back. |
| `shoot.wrap` | — | yes | yes | That's a wrap: cameras stop, the takes go to editing. |
| `shoot.edit` | `shoot`, `by`, `thumb` | yes | yes | { shoot?, by, thumb?: mark number (1-based) } The edit: who cuts it and which marked moment is the thumbnail. Scores the video and sets the project's quality; it is ready to post. Can be done again (a new cut) until the video is posted. |
| `shoot.concept` | `id`, `off`, `name`, `describe`, `direction`, `beats`, `length`, `wardrobe`, `props`, `cast`, `weights`, `tags`, `group` | no | yes | A kind of video a pack or campaign offers to start a plan from: { id, name, describe, direction? (how the story plays it), beats?: [text \| {text, minutes, angle}] with {a} and {b} for the first two cast members, length?, wardrobe?, props?, cast? (people it needs, default 2), weights? (score) } { id, off: true } removes one. |
| `shoot.scoring` | `weights` | no | yes | How the score weighs its parts: { weights: { light, angles, beats, moments, retakes, editing, thumb, length } } (scaled to 100). |
| `shoot.drop` | `shoot` | no | — | How the score weighs its parts: { weights: { light, angles, beats, moments, retakes, editing, thumb, length } } (scaled to 100). */ 'shoot.scoring'(s, op, ctx) { if (ctx?.src === 'model') fail('Scoring comes from the campaign or a pack'); s.shootScoring = op.weights ? { weights: weightsOf(op.weights) } : null; }, /** By hand: take a plan away (nothing filmed is lost: footage lives in Media). |

## `src/state/gallery.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `media.add` | — | yes | yes | { kind, title, by?, shows?, purpose?, project?, on?, holder?, minutes?, detail? } a photo, video or clip is taken. |
| `media.set` | `media`, `purpose`, `title`, `by`, `shows`, `detail` | yes | — | { kind, title, by?, shows?, purpose?, project?, on?, holder?, minutes?, detail? } a photo, video or clip is taken. */ 'media.add'(s, op) { return addMedia(s, op); }, /** { media, title?, purpose?, by?, shows?, detail? } |
| `media.copy` | `media`, `to`, `holder`, `from`, `move` | yes | — | { media, to, holder?, from?, move? } copied (or moved) to another device or place. |
| `media.send` | `media`, `to`, `via`, `from`, `caption` | yes | — | { media, from?, to, via?, caption? } sent to someone; by text it also shows in their texts. |
| `media.upload` | `media`, `to`, `public` | yes | — | { media, to, public? } uploaded to a site, a cloud folder or a server. Posting for sale is project.release. |
| `media.delete` | `media`, `all`, `from` | yes | — | { media, from?, all? } a copy deleted (or every copy). |

## `src/state/fans.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `fans.config` | `outlet`, `off`, `variety`, `menu`, `phrases` | no | yes | Campaign or hand: a platform's fan simulation. |
| `fans.read` | `what`, `outlet` | yes | yes | The characters open the inbox or the comments (marks them read). |
| `comment.add` | `outlet`, `project`, `id`, `user`, `kind`, `text`, `reply`, `by` | yes | yes | A comment the story quotes that the simulation has not produced. |
| `fan.rename` | `user`, `to`, `outlet` | no | yes | v0.98.7: by hand: rename a fan, or merge them into another fan ({ user, to, outlet? }). Every comment and message they wrote moves to the new handle; the old one is kept on each item (was), so words the fan writer already wrote for it stay. |
| `message.add` | `outlet`, `user`, `text`, `reply`, `by` | yes | — | A message the story reads out that is not in the inbox (and, optionally, the answer). |
| `fans.focus` | `clear`, `item`, `solo` | yes | yes | Someone brings a comment, message or request into the scene (shows it on a phone, reads it out): its full text goes to the story until they are done with it. |
| `fan.dm` | `to`, `user`, `text`, `by` | yes | yes | Someone messages a fan privately (a commenter, or anyone who wrote in). They answer later. |
| `fan.block` | `user`, `item`, `undo` | yes | yes | Block a fan: their comments and messages are hidden from now on. |
| `fan.person` | `outlet`, `user`, `who` | no | — | v0.89: by hand ("Meet this fan"): the character a fan's handle belongs to. { outlet, user, who } Their later fan messages are written in that person's voice, and the story knows them by the handle until they give their name. |
| `fans.draft` | `item`, `clear`, `text`, `by` | yes | yes | Exact words someone proposes for a reply, not sent yet. |
| `comment.set` | `comment`, `reply`, `replace`, `by`, `pinned`, `removed`, `read` | yes | yes |  |
| `message.reply` | `message`, `text`, `reply`, `replace`, `by` | yes | yes |  |
| `request.offer` | `outlet`, `user`, `to`, `kind`, `priceCents`, `days`, `id`, `hours`, `at`, `text`, `by` | yes | — | Answer a custom request or call: accept, decline, or counter with a price. */ /** v0.91: the channel names a price for something a fan wants (a custom worked out in messages). It becomes a request; the fan answers it a while later. |
| `request.answer` | `request`, `text`, `by`, `answer`, `callAt`, `priceCents` | yes | yes |  |
| `request.move` | `request`, `cancel`, `callAt` | no | — | v0.99.78: { request, callAt } moves an accepted call or meetup to a new time; { request, cancel: true } calls it off (the fan is told; nobody is paid). By hand or the autopilot, not the story. |
| `request.deliver` | `request`, `minutes`, `project` | yes | yes | The finished item is sent, or the call took place: the fan pays. |

## `src/state/autopilot.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `autopilot.set` | `on`, `paused`, `parts`, `maxCents`, `adId`, `voice`, `queue`, `drop`, `promoted`, `replied`, `mentioned`, `tally`, `log` | no | — |  |

## `src/state/business.js`

| Op | Fields | AI may send | Guide | What it does |
|---|---|---|---|---|
| `business.add` | `name`, `tiers`, `askConvert`, `viewerRate`, `id`, `client`, `kind`, `handle`, `person`, `about`, `place`, `knownBy`, `owner` | yes | yes | A business in the world. Perks (tiers) and rates are set by the campaign or by hand. |
| `business.set` | `business`, `owner`, `handle`, `client`, `knownBy`, `tiers`, `referrals`, `remove` | yes | yes |  |
| `business.tag` | `business` | yes | yes | They name a business in a reply to a fan (item) or on a release (project). The business is not notified; the fan now knows who to look up. A fan told twice counts once. |
| `business.buy` | `business`, `what`, `priceCents`, `perk`, `account` | yes | yes | They pay a business for something (a tattoo). The best unused perk applies: a discount lowers the price, a free one makes it cost nothing. Money leaves the account. |
