# Writing a campaign

A campaign is one JSON file. It contains **no code**, so it is safe to share. Import it in Continuum Next → Setup → *Import campaign file*. When you turn Continuum Next on for a chat with a campaign selected, the campaign's starting world is copied into that chat.

```json
{
  "format": "continuum-next/campaign@1",
  "id": "tavern-night",
  "title": "Tavern Night",
  "version": "1.0.0",
  "author": "you",
  "description": "One line for the library.",
  "start": {
    "time": "1442-03-14T19:30",
    "ops": [ { "op": "place.add", "name": "The Gilded Goose" } ]
  },
  "actions": [
    { "id": "ale", "label": "Ale", "draft": "*I drink a mug of ale.*",
      "ops": [ { "op": "meter.add", "owner": "{{player}}", "meter": "drink", "delta": 1 } ] },
    { "id": "wait15", "label": "+15 min", "draft": "*Fifteen minutes pass.*", "minutes": 15 }
  ],
  "extractionNotes": "Guidance for the tracker: how your meters work, what counts as what.",
  "promptNotes": "Optional text always added after the state block."
}
```

- `id`: 2–64 characters, lowercase letters, digits and dashes. `version`: `1.2.3`.
- `start.time`: the in-story time, written `YYYY-MM-DDTHH:MM`. The clock has no real timezone.
- `start.ops`: operations applied in order to an empty world. If any operation fails, the import is refused and every problem is listed, so a broken campaign never loads half-built.
- `actions`: buttons above the message box. A button inserts its `draft` line into the message. When the message is sent, each line that **exactly** matches a draft counts once, up to 8 per message. The button's `ops` run, and `minutes` advances the clock. If action minutes set the time for a turn, the tracker doesn't add its own time estimate. `{{player}}` stands for the player character.
- `extractionNotes`: added to the tracker's instructions. Use them to explain your meters and rules.

## Worlds: one setting, many campaigns

A **world** is a separate file holding a shared setting: a city's places, its businesses, its residents and city-wide facts. Any number of campaigns can be set in the same world, so they share it instead of each copying it.

```json
{
  "format": "continuum-next/world@1",
  "id": "harbor-town",
  "title": "Harbor Town",
  "version": "1.0.0",
  "description": "A rainy port city.",
  "promptNotes": "Optional, sent with every campaign set here.",
  "extractionNotes": "Optional, for the tracker in every campaign set here.",
  "start": { "ops": [
    { "op": "place.add", "name": "Harbor Town", "kind": "city" },
    { "op": "place.add", "name": "Dockside", "parent": "Harbor Town", "kind": "district" },
    { "op": "business.add", "id": "inkwell", "name": "Inkwell Tattoo", "kind": "tattoo studio" }
  ] }
}
```

A campaign names its world, with the oldest version it works with:

```json
"world": { "id": "harbor-town", "version": "1.0.0" }
```

- When a chat starts, the world's ops run first and the campaign's after them. A campaign can refer to anything its world defines, and adjust it: `business.set` with `knownBy`, `client` or `about` says who in this story knows a business and what it means to them.
- The world's rules and happenings come before the campaign's. Its `promptNotes` and `extractionNotes` are put in front of the campaign's.
- A world has no `start.time`, `actions`, `style` or `capacity`: those belong to each campaign.
- Import the world before the campaign, or import a **bundle** that carries both: `{"format": "continuum-next/bundle@1", "items": [world, campaign]}`.
- Pressing *Update rules & buttons from library* in a chat also brings in places and businesses added in a newer version of its world. What already happened in the chat is not changed.

### Shared world history

Chats set in the same world share what noticeably changes in it. Each chat writes its changes, with the story time they happened, to one file in SillyTavern's user files folder: `user/files/continuum-world-<world id>.json`. Every browser and every chat set in that world reads the same file.

- **What is shared:** public happenings (`city.event`, with an optional `place`), new businesses (`business.add`), a business's person (`business.set` with `person`) or closing (`remove`), new places directly in a city or district (`place.add`), and a venue's opening hours (`place.set` with `hours`). Rooms in someone's home, who knows a business, and everything else stay in the story they happened in.
- **When:** another chat takes a change in when its own clock reaches the change's time. Its prompt lists recent happenings under *Around <world> lately*.
- **Ahead of you:** changes another story has already reached, later than this chat's clock, are shown to the tracker as settled. A tracked change to the same place or business before then goes to Review instead of being applied.
- **Undo:** each chat is the only source of its own changes. Swipe, edit or delete the message and its change leaves the file at the next write (a few seconds later).
- A branch or a chat continued from another does not apply its own changes twice.
- *Share this chat with the world* (City tab, on by default): switched off, a chat writes nothing to the history, its earlier entries are taken out, and changes from other chats of its own campaign are left out (they are another timeline of the same story). Changes from other campaigns still arrive. Use it for old saves, test runs and alternate timelines.
- The *City* tab shows the history, what is still ahead, and when the file was last read and written.

| Op | Fields |
|---|---|
| `city.event` | `text`, `place?`: a noticeable public happening in the world |

### Residents

The people who live in a world, whether or not they are in the current scene. Define them in the world (or a campaign); the tracker adds people the story introduces who could be met again.

| Op | Fields |
|---|---|
| `resident.add` | `name`, `age?`, `job?`, `look?`, `manner?`, `about?`, `home?`, `work?` (places), `routine?`, `ties?` |
| `resident.set` | `resident`, any of the above. The tracker may change only `job`, `work`, `home` and `look`. |
| `resident.note` | `resident`, `text`: something noticeable that happened to or about them |

- `routine`: `[{"days": "mon-fri", "from": "09:00", "to": "17:00", "place": "Library", "doing": "at the desk"}]`. Times past midnight work (`"from": "18:00", "to": "02:00"`). `days` is `daily`, a range or a list (`"sat,sun"`).
- `ties`: `[{"to": "Name", "text": "closest friend"}]`, how they relate to other people in the world.
- The prompt shows residents **named in the recent messages** (profile and what has lately happened to them), and those **likely here now**: their routine puts them at the scene's place, or, without a routine, it is their workplace during its opening hours.
- A resident who enters the scene is also added as a character with the same name; the resident record stays the lasting profile.
- Shared world history: new residents, changed jobs, homes and looks, and notes are shared with every chat set in the world, at the time they happened.

### Calendar, weather and news

| Op | Fields |
|---|---|
| `calendar.add` | `title`, `when`, `from?`/`to?` ("19:00"), `place?`, `about?`, `price?` |
| `calendar.set` | `event`, `cancel?` (a date: that day is off), `off?` (ended), `about?`, `place?`; by hand also `when`, `from`, `to` |
| `climate.set` | `months` `{ "1": { high, low, rain, note? }, … }` (°F; rain = chance of a wet day), `seed?` |
| `news.add` | `headline`, `text?`, `place?`, `at?` (campaign/world only) |

`when`: `sat`, `tue,thu`, `mon-thu`, `daily` (weekly) · `first fri`, `second sat`, `last sun` (monthly) · `fourth thu of nov` (yearly by weekday) · `10-31`, `07-17..07-19` (yearly by date) · `2026-10-24`, `2026-11-05..2026-11-08` (once). An event whose `to` is before its `from` runs past midnight.

- The prompt shows: events on now at or near the scene; yearly and one-off events today; the coming week and tomorrow's forecast when the talk turns to plans; today's forecast when the story has set no weather. Each date's forecast is seeded by the date, so every story in the world has the same weather that day.
- The news (when someone checks the news) carries news stories, the city's public happenings from every story (`city.event`), and festivals coming within ten days.
- The tracker may add weekly or one-off events and news stories; yearly festivals and the climate come from the world. Events, cancellations and news are shared with the world.

**Written-up news.** With the news writer on (Settings), the model writes each recent headline up as a short article, plus a weekly column from the week's public city-life happenings, using only the facts in the headline and its `text`. Give a headline a `text` with the facts you want in the article. Articles are shared by every story in the world (`user/files/continuum-news-<world>.json`).

### Platforms

A world can define the creator platforms its people use with `platform.define` (see PACK-AUTHORING, Creator platforms); every campaign set there shares them. A campaign sets its own channel on one with `platform.channel`. The platforms appear in a chat only while a pack with `"platforms": true` (Creator platforms) is on; carry it in the campaign's `packs` and switch it on in `packSettings`.

### Packs

A pack is ready-made content a campaign carries: `{"format": "continuum-next/pack@1", "id", "title", "version", "describe", "ops": [...], "macros"?, "rules"?, "extractionNotes"?, "promptNotes"?}`. Put whole pack files in the campaign's `packs` list. Their ops run first, so the campaign binds them with its own ops (for the car pack: `gear.fit` on the car item with its readings, and `skill.set` for whoever works on it). A pack should not name people or places; the campaign does. Packs shipped: `car-workshop` (a compact sedan), `computers-electronics` (desktop, laptop, home server, smartphone, and twelve skilled jobs), `photo-video` (tripod, ring light, portable drive, mirrorless camera, microphone kit, and ten skilled jobs), `kitchen-garden` (potted herbs, pantry and fridge, oven, chef's knife, gas grill, kitchen timers, and eleven skilled jobs that use up ingredients), `fitness-outdoors` (a soreness meter, yoga mat, running shoes, hiking boots, and ten workout jobs).

A `task.define` (v0.44) may also carry `effects: {meter: delta}` and `botchedEffects` (applied to whoever did it; meters the campaign lacks are skipped), `habit: ["what", ...]` (counts the doer's habit with that name) and `wear: {profile, by, amount}` (wears the doer's own item of that profile, or a shared one).

Gear stats (v0.43) may also carry `perDay` (change per day by themselves), `while: {stat, atLeast?, below?}` with `elsePerDay` (the rate when the condition fails), `lowText`, `zeroText` (logged once when it reaches its minimum), `ready` with `readyText` (mentioned unprompted once reached), and `unitCents` or `price` (what `gear.fill` pays per unit). A `task.define` may add `consumes: {stat: amount}` (taken from the named item first, then any gear holding that stat; a try is refused when there is not enough) and `timer: {what, minutes, overAfter?, done?, over?}`. The model may also send `timer.start` and `timer.stop`.

### City life

Between scenes, the world's residents live: two single people of similar age start seeing each other (and may later split up or get engaged), someone goes away for a few days or is home sick, takes up a class at a real venue, adopts a pet, gets a raise or has a rough week. Public places have their weeks too (a new menu, a busy week, a help-wanted sign), and now and then one closes for a short renovation, which its opening hours then show.

It is worked out from the world, the week and the person, like the weather, so every story set in the world sees the same town without sharing a file. Give the world a start date so stories that begin on different days agree:

```json
{ "op": "citylife.start", "since": "2026-08-24", "trips": ["in the capital for a few days", "on a work trip"] }
```

`trips` (optional) are the places people go; `rate` (optional, 0–0.3, default 0.07) is each person's weekly chance of news; `off: true` turns it off. Without a start date, a story's city life begins six weeks before its first scene.

What it never does: touch the story's own characters; move or change the job of anyone tied to them; give a partner to someone whose profile mentions one; involve people a story added itself (only the world's own residents take part). In the story prompt, news from the characters' circle shows as "In their circle lately", what happened to someone mentioned shows with their profile, and people who are away or sick are not "around".

### Sites and businesses across stories

A fan site (an outlet with an audience or fans) and a business a character owns (`business.add` with `owner`) are open to everyone in the world, in every story set there.

- Each story lists its own in the world history. Other stories see them in the prompt when they come up (a name, an owner, or words like subscribe, site, tip, custom), and in the City tab. Who runs a site stays private unless the outlet has `ownersKnown: true`; a business's owner is public.
- `service.use` `{service, by, action, text?, cents?, item?, kind?, minutes?, when?}`, action one of `subscribe`, `unsubscribe`, `buy`, `tip`, `message`, `request`, `book`. Used from another story, it is sent to the story that runs the service only, and lands there when that story's clock reaches it: a message, tip or request in the fan inbox from a named person (not a handle), a subscriber, a sale; for a business, a text to its owner and the payment. The person who used it pays from their checking account: subscriptions, purchases, tips and bookings at once, requests when delivered.
- Replies, answers to requests and deliveries go back the same way and arrive there as messages from the site, with the charge for a delivered request.
- Locals: from the time a chat is enabled or updated, an adult resident of the world now and then finds a story's fan site on their own and writes in under their real name (a message, a tip or a request). Nobody whose profile mentions the owners is picked.

### Venues, prices and work

| Op | Fields |
|---|---|
| `venue.offer` | `place`, `item`, `cents` (null takes it off), `note?`: a price at a venue |
| `venue.set` | `place`, `priceLevel` (`$` to `$$$$`) |
| `price.set` | `item`, `cents`, `per?` (`each`, `hour`, `day`, `week`, `month`, `night`, `person`), `note?`, `where?`: a typical price around town |
| `job.add` | `title`, `place?`, `payCents` (per hour), `shiftHours?`, `schedule?`, `about?`, `payday?` (`shift` or `weekly`), `open?` |
| `job.set` | `job`, any of the above |
| `job.take` / `job.leave` | `job`, `who`, `account?` |
| `job.shift` | `job`, `who`, `hours?`: a shift actually worked |

- Pay goes into the worker's account (`account` on `job.take`, else their account with "checking" in its name, else any account they own). A `weekly` job pays what it owes on Friday at 17:00 as the clock passes it; leaving pays what is owed.
- The prompt shows: the scene's venue with its price level and known prices; who works where (always); jobs going (when the recent messages talk about work, money or rent); typical prices whose words come up in the recent messages.
- The tracker records prices and jobs the story establishes, hires, quits and worked shifts. Prices, jobs and venue price levels are shared with the world; a hire or a quit is shared when the worker is a resident.

Editors that understand JSON Schema can check the outer shape with [`schema/campaign.schema.json`](../schema/campaign.schema.json). The ops themselves are checked when the campaign is built.

## The Author tab

You can also write a campaign inside SillyTavern: Continuum Next → **Author**.

- **Start from** a blank campaign, a campaign in your library, or **this chat's world as it is now**. From a chat you choose which parts to take: places and weather, people (with bodies, positions, limits, traits and relationships), items, facts and memories, money and platforms, open threads and upcoming events, meters, bonds and drives, rules and buttons. Platforms come without their sales or followers. Agreements, projects, cameras, beliefs, marks on bodies, texts and orders belong to a story in progress, so they are never taken, and chat messages are never included. The tab shows what was taken and what was left out.
- Edit the details, the start time, the starting ops (JSON), the action buttons, the notes for the AI, and the rules, happenings, capacity and style (JSON).
- **Check** builds the opening world exactly as an import would. It lists any problems, or summarizes the world (places, characters, player, items, meters, rules). It also presses each action button on the opening world and warns about any that fail there; such a button may still work later in a story, so saving is still allowed.
- **Save to library** makes it available in Setup. **Download file** gives you the `.continuum.json` to share.

The draft is kept in your browser until you discard it. Before you share a campaign made from a chat, read it through: it contains everything the chosen parts held, including private facts and character notes.

## Operations

Operations name things by name or id; character first names work when they're unambiguous. Ids are generated from names (`"Robin Hale"` → `robin-hale`), and you can set one with `"id"` on any `*.add`.

### Clock
| op | fields |
|---|---|
| `clock.advance` | `minutes` |
| `clock.set` | `time` |
| `clock.pause` | `paused` (true/false). Automatic tracking can't move a paused clock. |
| `weather.set` | `text` |

When the clock moves, meters decay and appointments whose time has passed become **due**.

### Places and scene
| op | fields |
|---|---|
| `place.add` | `name`, `parent?`, `kind?`, `detail?` |
| `place.set` | `place`, `name?`, `parent?`, `kind?`, `detail?` |
| `place.remove` | `place` |
| `scene.set` | `location?`, `summary?` |

Places nest: city → building → room → furniture. Characters, and items lying around, in a place and the places inside it are shown when the scene is there. Naming an unknown place in `char.move`, `scene.set` or an item's `at` creates it.

### Characters
| op | fields |
|---|---|
| `char.add` | `name`, `player?`, `location?`, `posture?`, `activity?`, `mood?`, `appearance?`, `description?`, `notes?`, `visual?` |
| `char.set` | `char` + any of the above |
| `char.move` | `char`, `to`, `posture?` |
| `char.remove` | `char` |

`visual` is the character's picture look for Scene Director images: age, sex and anything lasting their body facts do not say (for example `"31-year-old woman"`). Automatic tracking cannot change it.

Scene Director also reads these body facts, written as `Name — Label: value`: `Hair`, `Eye color`, `Skin tone`, `Body type` (or `Build`), `Facial hair`, `Freckles`, `Scars and marks`, and `Tattoos and locations`. Measurements and other facts never go into a picture prompt.

Exactly one character should have `"player": true`. Facts known only by the player are never sent to the AI.

### Items
| op | fields |
|---|---|
| `item.add` | `name`, `kind?`, `detail?`, `owner?`, `condition?`, `qty?`, and one of `wornBy` / `carriedBy` / `at` / `nowhere` |
| `item.move` | `item`, one of `wornBy` / `carriedBy` / `at` / `nowhere: true`; `from?` (a character) helps when names repeat |
| `item.set` | `item`, `name?`, `kind?`, `detail?`, `condition?`, `owner?`, `qty?` |
| `item.remove` | `item` |

### Meters
| op | fields |
|---|---|
| `meter.define` | `id?`, `name`, `min` (0), `max` (100), `scope` (`character`/`world`), `rest`, `decayPerHour`, `unit?`, `hidden?`, `describe?`, `bands?` |
| `meter.add` | `owner`, `meter`, `delta` |
| `meter.set` | `owner`, `meter`, `value` |

- `decayPerHour` moves the value toward `rest` as story time passes. A hunger meter with `rest: 100` rises on its own.
- `bands` turn numbers into words for the prompt: `[{"atLeast":0,"text":"exhausted"},{"atLeast":20,"text":"tired"},{"atLeast":45,"text":""}]`. An empty text means nothing is shown in that range.
- `hidden` meters are tracked and editable but never sent.
- World-scope meters use the owner `"world"`.
- Only campaigns and hand edits can define meters; automatic tracking cannot.

### Money
| op | fields |
|---|---|
| `account.add` | `name`, `owner?`, `cents` |
| `account.set` | `account`, `name?`, `owner?`, `cents?` |
| `money.tx` | `account`, `cents` (negative = spent), `memo?`; recorded in the ledger |
| `debt.set` | `debt` (name; created if new), `cents?`, `due?`, `owner?` |
| `debt.remove` | `debt` |

### Relationships and knowledge
| op | fields |
|---|---|
| `rel.set` | `from`, `to`, `summary?`, `values?` (`{"trust": 80}`) |
| `rel.add` | `from`, `to`, `key`, `delta` |
| `fact.add` | `text`, `knownBy` (`"all"` or a list of characters), `keys?`, `tags?`, `until?` (`"scene"`: the fact ends when the scene moves to another place; or a time) |
| `fact.reveal` | `fact`, `to` |
| `fact.set` / `fact.remove` | `fact`, … |

Relationships are directional, so A → B and B → A can differ.

**Keyed facts**: a fact with `keys` is sent only when one of those words appears in the last few messages, like a lorebook entry. Use keys for detail that matters only sometimes, such as body details, preferences and lore. Facts without keys are always sent.

Pick keys from the fact's **topic** ("hands", "cuddling", "tattoo"), never from its answer ("favorite", "high", "loves") or from everyday words ("back", "together", "time"). The engine ignores generic words and any key carried by more than 4% of the keyed facts, because hitting one says nothing about the scene.

**Core facts**: a fact tagged `core` (`"tags":["core"]`) is always in the notes, however long they get. Use it for the backstory replies lean on and a model would otherwise guess: when someone lost a job, how long two people have known each other, where they live. Keep it to a handful; only the campaign or the player can tag one.

**Standing permissions**: a fact tagged `permission` (`"tags":["permission"]`) is a lasting permission one person gave another, such as "Sam may photograph Robin whenever he likes". These are never cut for space. They appear in their own section, which tells the AI that the holder may act on one unprompted, within its terms. The tracker tags new ones itself. Untagged facts that say "standing permission", "blanket permission" or "permission to … anytime/whenever" count too.

Facts without keys can still be cut when the state block runs over its budget; the least relevant and oldest go first.

### Story
| op | fields |
|---|---|
| `thread.add` | `title`, `detail?`, `kind?` |
| `thread.set` | `thread`, `status` (`open`/`done`/`dropped`), `detail?` |
| `event.add` | `title`, `at`, `detail?` |
| `event.set` | `event`, `status` (`pending`/`due`/`done`/`missed`/`cancelled`), `at?` |
| `memory.add` | `text`, `weight` (1–5) |
| `memory.remove` | `memory` |
| `notes.set` | `text` (always sent) |

### Agreements and limits
| op | fields |
|---|---|
| `deal.propose` | `title`, `by`, `with` (list, or `"present"`), `terms?` (list) |
| `deal.respond` | `deal`, `who`, `answer` (`yes`/`no`/`maybe`), `note?` |
| `deal.withdraw` | `deal`, `who`, `note?` |
| `deal.terms` | `deal`, `by?`, `add?`, `remove?` |
| `deal.close` / `deal.reopen` | `deal`, `status` (`done`/`cancelled`) |
| `limit.set` | `who`, `text`, `firm` (default true) |
| `limit.remove` | `limit` |

How agreements work:
- A proposal is **agreed** only when every party has answered yes. The proposer counts as yes.
- Changing the terms resets everyone else's answer, so they have to agree to the new version.
- Anyone can withdraw at any time, and the agreement shows as withdrawn.
- Limits are always sent to the AI.

A campaign can define **capacity**, a rule condition checked for the person answering. A yes given while it holds is marked *needs a sober re-check* instead of *agreed*:

```json
"capacity": { "any": [ { "meter": "alcohol", "owner": "*", "atLeast": 5 } ] }
```

Rules can test an agreement with `{"deal":"Film a video","status":"agreed"}`. The statuses are `pending`, `agreed`, `recheck`, `declined`, `withdrawn`, `done` and `cancelled`.

### Productions and business
| op | fields |
|---|---|
| `outlet.add` *(campaign/hand only)* | `name`, `registered?`, `handle?`, `feePct`, `holdHours`, `settleHour?` (0–23; omit to pay each receipt as soon as it matures), `minPayoutCents?`, `payoutAccount`, `priceCents`, `metrics?` (`{"followers":0}`), `detail?` |
| `outlet.set` | `outlet`, `registered?`, `handle?`, `priceCents?`. Fee, hold, settlement and payout account can be changed by hand or by the campaign only. |
| `outlet.metric` | `outlet`, `key`, `value` or `delta`. The outlet must be registered. |
| `outlet.payout` *(hand only)* | `outlet`: pay out everything pending now |
| `project.add` | `title`, `kind?` (default `video`), `participants?`, `deal?` (release agreement), `stage?`, `notes?` |
| `project.set` | `project`, `title?`, `stage?`, `deal?`, `participants?`, `notes?`, `script?` (the plan agreed for what happens on camera; while recording, the characters keep to it) |
| `project.record` | `project`, `on` (true/false). Stopping adds a take with its length. |
| `project.asset` | `project`, `label`, `kind?`, `detail?` |
| `project.release` | `project`, `outlet`, `priceCents?`, `title?` |
| `sale.record` | `project` (released) or `outlet`, `count?`, `priceCents?`, `memo?` |

Stages: `idea`, `planned`, `recording`, `recorded`, `editing`, `ready`, `released`, `archived`.

How money flows:
- A sale takes off the platform fee and holds the net amount for `holdHours`.
- When the clock passes a settlement time (daily at `settleHour`), matured receipts are paid into `payoutAccount`. This only happens once at least `minPayoutCents` has matured.
- Payouts are derived from the clock like everything else, so swiping away a sale also removes its payout.

**Release:** automatic tracking releases a project when the story posts it. A release agreement (`project.set deal`) is optional: if one is linked and someone declined it or withdrew, the tracker cannot release the project. Releasing by hand from the panel is always allowed.

Rule conditions: `{"project":"First video","stage":"released","salesAtLeast":10}`, `{"project":"x","recording":true}`, `{"outlet":"starlight","registered":true}`, `{"outlet":"starlight","metric":"followers","atLeast":1000}`.

### Body, traits and happenings
| op | fields |
|---|---|
| `mark.add` | `on` (person, item or place), `what`, `where?`, `clearedBy?` (tags, default `["wash"]`), `hours?` (fades after). If `on` is not a tracked item, the mark goes on the current room with the name noted. |
| `gear.define` | Campaign or pack. `id`, `name`, `kind?`, `stats` (`[{id, name, unit, max?, min?}]`), `parts` (`[{id, name, by: miles|hours|uses|days, life, warnAt? (0.85), failAt? (1.5), failRate?, symptom, failure, blocks? (a failure stops it being used), fix: {work, hours, partsCents, shopCents, skill, difficulty 0–100, tools}}]`), `economy?` (`{city, highway}` mpg), `fuelStat?`, `fuelPrice?` (the price-list item for refuelling), `words?` (words that make a scene about this gear; without them, driving words), `alwaysOn?` (hours parts wear with the clock unless `gear.set` `on: false`). A stat's `low?` marks a reading that shows in the prompt by itself. |
| `gear.fit` | Campaign or by hand. `item`, `profile`, `stats` (current readings), `parts` (`{id: amount used since last replaced}`), `notes?`. |
| `gear.fill` · `gear.service` · `gear.set` · `gear.use` | From the story: fuel up (`amount?`, default to full; `payFrom?`), a part fixed (`part`, `by`: `shop` or a person, `payFrom?`, `outcome?`), a part broke (`part`, `failed: true`) or a reading (`stat`, `value`), use that wears parts (`hours?`, `uses?`). |
| `task.define` | Pack or campaign. `id`, `name`, `skill`, `difficulty` 0–100, `hours`, `tools?`, `partsCents?`, `shopCents?`, `good?` / `botched?` (what happens), `words?` (when the scene is about it). |
| `task.do` | From the story: `task`, `who` (or `by: "shop"`), `item?`, `payFrom?`, `hours?`, `outcome?` (only when the text shows it). The result is settled before the try (the prompt states it) and the job counts as practice. |
| `skill.set` · `skill.practice` | `who`, `skill` (a name; stored as the `skill-…` meter), `level` (campaign or by hand) or `hours` (practice, from the story). |
| `travel.map` | World. `coords` (`{district: [x, y]}` in miles), `road?` (1.35), `local?` (miles inside a district, 1.2), `fares?` (`{bus, ferry, rideshareBase, ridesharePerMile}` in cents). |
| `travel` | From the story. `who` (a name or a list), `to`, `by` (a vehicle item, or `walk`, `bike`, `bus`, `rideshare`, `ferry`), `payFrom?`, `miles?`. |
| `voice.set` | Campaign or by hand. `who`, `dialect?`, `manner?` (up to 1,000 characters), `names?` (what they call people), `upset?`, `phrases?` (list), `never?` (list; an entry in double quotes, like `"\"mate\""`, is a phrase the style monitor checks in dialogue; others are instructions), `examples?` (up to 4 lines in their voice: say they are not events), `habits?` (up to 8, each `"topic words: what they do"`, such as `"title, caption, description: pitches three ideas at once"`; a habit is sent only when one of its topic words is in the last few messages), `home?` (v0.92: the mood they come back to, such as `"bubbly"`; a passing mood is shown beside it), `tone?` (v0.92: `{ signs: [...], drift: [...] }`, up to 20 words each, such as signs `["laugh", "giggl", "tease", "!"]` and drift `["works her jaw"]`; when at most one of their last four replies shows two signs, the reply is reminded who they are, with one of their examples; v0.93.1: when one sign shows in three of the last four, the reply is told it has become filler instead), `clear?`. Limits: 10 phrases, 16 never entries and 4 examples, each entry up to 80 characters (examples 200). What does not fit is dropped and noted on the sheet; the People tab and the Health tab show it, so check a long list there. Sent with every reply for the characters the model writes, never for the player's character. Keep it to what makes them sound like themselves; their history belongs in facts. v0.99.60: `rhythm?`, `humor?`, `notices?` (what they see first), `affection?`, `flirts?`, `argues?` and `unlike?` (how they differ from the others), up to 300 characters each, and `bits?` (up to 8 jokes or words that are theirs alone; anyone else saying one in their last ten lines is named in the reply notes). With two or more voices the notes say no two sound alike. A dialect such as `"Northern English (Leeds)"` counts as British: in an American story, that character's spoken lines keep their own words. |
| `narration.set` | v0.99.60. Campaign or by hand. `voice?`, `rhythm?`, `description?`, `humor?` (up to 400 characters each), `avoid?` (up to 24 phrases the narration never uses; checked in the last three replies), `clear?`. How this story's narration reads, so two campaigns on the same model do not read alike. Sent with every reply. |
| `fluid.set` | Campaign or by hand. `who`, `kind` (id: `semen`, `squirt`, `leak`…), `typical`, `low?`, `high?` (ml; for `squirt`, `climax-pee` and `leak` any left out come from research-based standards: 60 (25–150), 30 (10–100) and 3 (1–10), drawing on the bladder), `label?` (what the mark is called), `verb?` ("comes", "squirts"), `often?` ("every time", "often, not every time"), `recoverHours?` (a second time soon after is about half; back to usual after this long), `bladder?` (a fuller bladder means more), `dryHours?` (default 3; half on skin), `dries?` (word once dry, e.g. "dried, tacky"). |
| `fluid.release` | `who`, `kind`, `on`, `where?`, `ml?` (only when the story states it), `clearedBy?`. The amount comes from the profile, the same on every replay. It lands as a mark that keeps its millilitres: more on the same spot adds up, it dries over time (inside someone it stays, slowly leaking out, and is gone after six hours), and the prompt says how wet it is: a damp spot, a wet patch, soaked, drenched; on skin a trace, a little, wet, dripping. While someone with a profile is close (arousal 70+) in an intimate scene, the scene note says how much would come out now; right after, how much did and where. Use it in a campaign happening: `{ "op": "fluid.release", "who": "{{who}}", "kind": "semen", "on": "{{on}}", "where": "{{where}}", "ml": "{{ml}}" }`. |
| `mark.clear` | `mark` (id), or `on` with `by?` (tag), `what?`, `where?` filters. Clearing nothing is not an error. |
| `cycle.set` *(campaign/hand)* | `id?`, `owner`, `name`, `length` (days), `day1` (date or null = inactive), `phases` `[{from,to,name,text}]`, `private?` |
| `cycle.start` | `cycle`: day 1 is today |
| `trait.set` | `who`, `group`, `name`, `value`, `shared?` (the player's traits are hidden from the AI unless shared), `keys?` (only shown when trigger words come up), `zone?` *(campaign/hand)*: the body area where it can be seen (`chest`, `waist`, `hips`, `back`, `legs`…). A zoned trait, such as grooming or a tattoo, is shown to the AI whenever that area is bare in front of someone, the player's included. |
| `upkeep.config` *(campaign/hand)* | `rules` `[{meter, after, above, set, text}]`, `sleep` `{after, set, add, text}`. See *Off-screen upkeep* below. |
| `trait.remove` | `who`, `group`, `name` |
| `macro` | `id`, `who?`, plus any fields the happening uses |

Meters accept `private: true`. A private meter is shown to the AI for AI-played characters but never for the player's own character, for example arousal.

**Happenings** (`macros`) are named bundles of ops. Both the tracker and the panel can invoke them, which is more reliable than having the model write the ops itself. Inside a happening:
- `{{who}}` is the character id and `{{whoName}}` their name.
- Any other `{{field}}` is filled from the op's fields, and a field that isn't given becomes empty.
- `params` lists the fields that are required.
- `cooldown` (minutes, optional): automatic tracking may not record the same happening for the same person again within that time. Use it for things that don't repeat minutes apart (a shower, a nap, a night's sleep), so drying off isn't counted as a second shower. Buttons and hand edits are not limited.

```json
"macros": [
  { "id": "pee", "label": "Uses the bathroom", "describe": "someone uses the toilet",
    "ops": [{ "op": "meter.set", "owner": "{{who}}", "meter": "bladder", "value": 0 }] },
  { "id": "shower", "describe": "someone showers", "cooldown": 45, "ops": [{ "op": "mark.clear", "on": "{{who}}", "by": "wash" }] }
]
```

Actions can call happenings too: `{"op":"macro","id":"shower","who":"{{player}}"}`.

**Off-screen upkeep.** A skip of the clock ("we play for an hour", "the next morning") hides ordinary upkeep. Without it, needs climb to the maximum and stay there. Each rule says: after a skip of at least `after` minutes, anyone whose `meter` is at or above `above` is set to `set`. A skip of at least `sleep.after` minutes that crosses 1–5 AM is a night's sleep: `sleep.set` sets meters and `sleep.add` changes them. Rules run first, then sleep, so `sleep.set` can leave someone needing the bathroom in the morning. The AI is told for 30 minutes what was taken care of off-screen.

```json
{ "op": "upkeep.config",
  "rules": [ { "meter": "bladder", "after": 45, "above": 55, "set": 10, "text": "used the bathroom" },
             { "meter": "thirst", "after": 60, "above": 55, "set": 20, "text": "had something to drink" } ],
  "sleep": { "after": 300, "set": { "energy": 100, "bladder": 75 }, "add": { "stress": -10 }, "text": "slept" } }
```

**Arousal during sex.** `meter.define` accepts `holdDuring`, a list of contact kinds; the meter does not fade while its owner is in one of them. Rules can test `{"char":"Name","inContact":["oral","intercourse"]}`.

**Sex scenes.** `physical.config` accepts `intimateNote` (up to 2000 characters): how sex scenes should be written in this campaign, for example how explicit to be and how to treat fluids and aftermath. It is sent while oral sex, intercourse or a hand on a breast or penis is going on, and while a mark from the last ten minutes is in the scene. Fresh marks are listed so the reply shows them.

**Body details in view.** Body facts with a `zone` (or one guessed from the text), and zoned traits, are listed for the AI under *In view right now* for as long as that area is bare in front of someone else, or under their hand. Bare measurements (a waist size) are left out; sizes of a penis are kept.

**Clothes.** When the tracker puts something on someone, it takes off what that replaces: a bra replaces a bra, briefs replace briefs, a robe replaces a robe, and getting dressed takes off a towel. Edits by hand may layer freely. Clothes and accessories that lie in a room and have never been moved count as put away. They are summed up, not listed.

Rule conditions: `{"cycle":"robin-cycle","phase":"period"}` (or `dayFrom`/`dayTo`) and `{"mark":"semen","on":"*"}`.

Reply style also accepts `avoid`: a list of words or phrases the AI must never use. They are sent with the style note and flagged by the watchdog.

## Rules

Rules give a campaign its own logic without code. Each rule has a condition (`when`). It can also have:
- `then`: ops that run once when the condition **becomes** true.
- `note`: text sent to the AI **for as long as** the condition is true.
- `closing` (optional, at most 240 characters): one short line that goes at the very end of what the story model reads, after the player's message, while the rule is active. Use it sparingly, for the one thing that keeps slipping (a character's tone). At most three closing lines are sent.

```json
"rules": [
  { "id": "rent-overdue", "title": "Rent overdue",
    "when": { "debt": "Rent", "overdue": true },
    "note": "Rent is overdue. The manager may knock.",
    "then": [ { "op": "event.add", "title": "Manager follows up", "at": "{{now+1d}}" } ] },
  { "id": "impaired",
    "when": { "meter": "alcohol", "owner": "*", "atLeast": 5 },
    "note": "{{ownerName}} is impaired; new agreements need a sober re-check." }
]
```

- `owner: "*"` checks the rule for every character separately. `{{owner}}` (an id) and `{{ownerName}}` refer to the matching character.
- `then` fires once. With `"repeat": true` it fires again each time the condition clears and comes back.
- Rules are re-run as the chat is replayed, so a swipe or deletion that removes the cause also removes the effect.
- Placeholders in rule ops and notes: `{{now}}`, `{{now+90m}}`, `{{now+2h}}`, `{{now+30d}}`, `{{player}}`.
- Each rule can be switched off by hand in Story → Rules. Automatic tracking cannot change rules.

### Physical presence
Bodies have measurements, people have positions relative to each other, and contact between them is tracked over time. From these, the engine works out concrete physical facts for the prose, so the player never has to narrate them. Examples: whether a hand closes around something, where a shorter person's head comes to in a hug, how much of a seat full thighs take up.

**Measurements** (campaign or hand edit only; the model cannot change them):
```json
{"op":"body.set","who":"Robin","unit":"in","values":{"height":66,"bust":40,"underbust":34,"waist":29,"hips":41,"thigh":25}}
{"op":"body.set","who":"Robin","unit":"mm","values":{"handLength":175,"palmWidth":76,"fingerLoop":145,"thighWidth":210}}
{"op":"body.set","who":"Sam","field":"weight","value":190,"unit":"lb"}
```
- Units: `mm`, `cm`, `m`, `in`, `ft`; weight in `kg` or `lb`.
- Fields:
  - `height`, `weight`, `chest`, `bust`, `underbust`, `waist`, `hips`, `thigh`, `arm`, `inseam`
  - `handLength`, `palmWidth`, `fingerLoop` (the circle the thumb and middle finger make)
  - `thighWidth`, `thighDepth`
  - `flaccidLength`, `flaccidCirc`, `erectLength`, `erectCirc`

Erection follows a meter: `{"op":"physical.config","erectMeter":"arousal","erectAt":50}`. These are the defaults.

**Positions** (the tracker records these):
```json
{"op":"pos.set","who":"Robin","pose":"seated","legs":"tucked","to":"Sam","facing":"toward","distance":"close"}
```
- `pose`: standing, walking, seated, seated upright, reclining, lying down, kneeling, crouching, leaning forward, on all fours, straddling
- `legs`: crossed, uncrossed, tucked, spread
- `facing`: toward, away, side-on
- `distance`: touching, close, near, apart, across the room

If no pose is set, it is guessed from the free-text `posture`.

**Contact** lasts a while, then lapses unless the tracker renews it:
```json
{"op":"contact.set","a":"Robin","b":"Sam","kind":"hand-penis","minutes":10}
{"op":"contact.end","a":"Robin","b":"Sam","kind":"hand-penis"}
```
- Kinds: `hug`, `kiss`, `hold-hands`, `hand-waist`, `hand-breast`, `hand-penis`, `lap`, `side-by-side`, `cuddle`, `touch`.
- `a` is the one doing it: whose hand it is, or who sits on whose lap.
- Contact ends on its own when time runs out or when either person leaves the room.

**Same-turn contact.** When the player's newest message says something like "I pull her into a hug" or "sit on my lap", that reply already gets the physical notes, marked "If this happens now". Nothing is stored until the tracker confirms it happened.

**Clothing coverage.** Each worn item covers body zones (`head`, `chest`, `waist`, `hips`, `back`, `arms`, `hands`, `legs`, `feet`), guessed from its name. The guesses can be overridden:
```json
{"op":"wear.set","item":"Navy robe","open":true}
{"op":"wear.set","item":"Mesh top","sheer":true}
{"op":"wear.set","item":"Wrap","covers":["chest","waist"]}
```
Coverage levels:
- **Open:** a robe or shirt no longer covers chest, waist or hips. An item whose `condition` says "open" counts as open.
- **Thin:** lace and chiffon show shape and the skin of legs, back and arms, but never chest or hip detail.
- **See-through:** only an explicit `sheer: true` shows everything under it.

**Light.** `{"op":"light.set","place":"Bedroom","light":"dim"}`, where the light is `lit`, `dim` or `dark`. When dark, nothing is seen. When dim, only bare skin is seen.

**Seeing is knowing.** A body fact can say whose body it describes and which zone must be visible:
```json
{"op":"fact.add","text":"Robin — Tattoo: roses on her inner right thigh","knownBy":["Robin"],"tags":["body"],"about":"Robin","zone":"legs"}
```
- When someone in the same room can see that zone (lit room, not covered, not facing away), they learn the fact.
- The next replies say they "see it for the first time". After ten in-story minutes it counts as known, not new.
- Touch works the same way. A hand on the penis, breast or waist, or sitting on a lap, reveals what is there. Visual-only details such as color, pigmentation and tattoos are never learned by touch.
- `zone: "any"` means visible whenever they share a room that is not dark.
- Tag a fact `told` (for example a weight or a bra size) if it can only be learned by being told.
- At campaign start, whatever people can already see of each other counts as known.

**Privacy.** The player's private measurements reach the AI only through these notes:
- what an AI character currently sees or touches
- or, for the player's body on its own, only when someone else is present to notice

**Limits.** The geometry is approximate: round cross-sections, and body landmarks as fractions of height. It is good for prose, not exact. The AI can still occasionally ignore a note.

### Audience growth
Give a platform an audience model and releases grow its numbers by themselves:
```json
{"op":"audience.config","outlet":"starlight","discovery":150,"reach":0.6,"halfLife":48,"followRate":0.05,"subRate":0.015,"buyRate":0.012,"churn":0.2,"variance":0.5,"subPriceCents":999}
```
- **Wave size.** Each release brings `discovery + reach × followers` views in total.
  - It is scaled by quality: `project.quality` runs 0–10, default 5, and the tracker may set 2–8.
  - Posting often divides it: each of your other releases in the last 7 days divides the strangers part by `1 + crowding × count` and the follower part by `1 + followerFatigue × count` (both default 0.5). `subFatigue` does the same for subscriber views, and `ppvFatigue` for how often subscribers buy a pay-per-view, counting other pay-per-view releases that week (both default 0: subscribers watch and buy every release).
  - It varies by up to ±`variance`. The variation is seeded by the release, so replays are identical.
- **Timing.** Half the views arrive within `halfLife` hours.
- **Conversion.** Views turn into followers, subscribers and purchases at the given rates.
- **Money.** Subscribers pay `subPriceCents` and renew every 30 days; `churn` is the share who cancel. Purchases use the release price. All of it goes through the platform's fee, hold and payout rules.
- **Simulated numbers.** The tracker can't type views, followers, subscribers or sales for a simulated platform. It can set prices when the story does (`outlet.set` `priceCents` / `subPriceCents`).

**Subscriptions and pay-per-view.** Each release is sold one of two ways: `project.release` with `"access":"subscribers"` (included in the monthly subscription, no price of its own) or `"access":"ppv"` (the default: everyone buys it, subscribers too). Extra settings turn on the two-tier model; leave them out and the platform behaves as described above.

```json
{"op":"audience.config","outlet":"starlight","discovery":400,"reach":0.5,"halfLife":48,"followRate":0.05,"subRate":0.02,"buyRate":0.02,"churn":0.2,"variance":0.5,"subPriceCents":999,
 "subReach":0.9,"subRateSubs":0.04,"subBuyRate":0.25,"churnPerPost":0.03,"churnFloor":0.08,"churnIdle":0.3,"promoViews":650,"promoHalfLife":24,"promoFatigue":0.35}
```

| Setting | Meaning |
|---|---|
| `subReach` | views per subscriber on every new release (subscribers come back for new posts) |
| `subRateSubs` | how often strangers subscribe after a release for subscribers (otherwise `subRate`) |
| `subBuyRate` | how often subscribers buy a pay-per-view release (otherwise `buyRate`) |
| `churnPerPost`, `churnFloor` | each release for subscribers in the last 30 days lowers the monthly cancel rate by `churnPerPost`, down to `churnFloor` |
| `churnIdle` | the monthly cancel rate after 30 days with nothing for subscribers |
| `promoViews`, `promoHalfLife` | strangers a promotion brings per site it is posted on, and how fast they arrive |
| `promoFatigue` | each promotion in the last 7 days divides the next one by `1 + promoFatigue × count` |

**Promotion.** `{"op":"promo.run","outlet":"starlight","project":"id","sites":["Board A","Board B"]}` records promotion posts that actually went up; without `project` it promotes the newest release. A posting agent is `{"op":"outlet.set","outlet":"starlight","autoPromote":["Board A"]}`: every later release is then promoted on those sites by itself (`[]` turns it off). The tracker records both when the story shows them happening.

### Marketing: promotion sites and paid ads
Each promotion post is tracked on its own: one post per site, with that site's reach and conversion. Every view, follower, subscriber, sale and comment is credited to the post that brought it.
```json
{"op":"marketing.config","outlet":"starlight",
 "sites":[{"name":"Big Board","note":"huge, general","reach":2,"follow":0.5,"sub":0.4,"buy":0.5,"fatigue":1.5,"aliases":["bigboard"]},
          {"name":"Couples Corner","note":"niche forum","reach":0.6,"follow":1.8,"sub":2.2,"buy":2,"fatigue":0.6}],
 "default":{"reach":0.7},
 "ads":[{"id":"boost","name":"Boosted post","site":"Big Board","costCents":2500,"views":400,"follow":0.8,"sub":0.5,"buy":0.6,"halfLife":8,"note":"quick burst"}],
 "phrases":{"post":["New from {handle}: \"{title}\""]}}
```
- **Sites.**
  - A post brings `promoViews × reach` strangers.
  - `follow`, `sub` and `buy` multiply the platform's conversion rates for those strangers.
  - `fatigue` scales how fast that site's audience tires of repeat posts within a week.
  - `limitPerWeek` (optional) is the site's posting rule. The agent keeps to it, and breaking it by hand bans the account there for 30 days.

  Sites the story names that aren't listed get the `default` profile; unset values are 1. A site matches by name, alias, or a name containing it. The AI is told the listed sites and their notes, so the story tends to use them.
- **Their own accounts on a site** (0.77). `social.join {site, handle}` makes one, when the story shows the sign-up done; one account serves every channel. A post from a site where they have an account also reaches `followers × account.reach` of its followers, and `account.grow` of each post's views follow the account. After a week with no posts it loses `account.decay` of its followers a day; breaking the site's weekly limit costs 15%. Defaults: `{"reach":0.3,"grow":0.03,"decay":0.01}`; set a site's own with `"account":{...}`, or `"accounts":false` for a site with anonymous posts only. `social.set` changes the handle (followers only by hand); `social.leave` deletes the account. The story is told each account's exact follower count, and the tracker never records followers.
- **Paid ads.** Each ad is a product with a cost and `views`, plus its own conversion multipliers and half-life.
  - Ads run only while switched on (`ads.set` with `on: true`), and you can switch them on or off at any time.
  - `ad.run` buys one ad now. `ads.set` with `auto: [ids]` runs those ads on every release.
  - The cost comes from the platform's payout account, or the account set with `ads.set account`. An automatic ad the account can't pay for is skipped and noted, never charged.
  - A live ad (`"live":true,"minutes":30`, for cam sites) runs only during a show and brings its `views` as viewers over its minutes; it can't run on releases. On a tube site, the views an ad brings earn ad money like the upload's own.
  - A creator platform's ad prices follow the chat's fees setting (0.77).
- **Marketing screen** (0.77). The dashboard's Marketing tab and tile show each channel's sites with your accounts (make one there), Post now, the ads (on/off, run now, run on every release), the posting agent's sites and where traffic comes from. Each button records the change and writes a line into your message.
- **Analytics.** The Business tab shows totals by site, by video (the platform's own audience vs. each site and ad) and a post log with each post's text. The 📈 Check marketing button puts the totals into your message. "Earned" counts sales and first-month subscriptions after the platform fee.

### Fans: comments, messages, tips, requests and calls
Give a platform a fan simulation and its audience starts talking back:
```json
{"op":"fans.config","outlet":"starlight","commentRate":0.02,"dmPerSubDay":0.03,"dmPerFollowerDay":0.004,
 "requestShare":0.2,"callShare":0.06,"tipShare":0.2,"tipMinCents":300,"tipMaxCents":2500,"answerHours":72,
 "menu":{"video":{"min":6000,"max":20000,"days":[3,5]},"videoCall":{"perMin":[400,800],"minutes":[10,30]},"audioCall":false},
 "phrases":{"praise":["{name} is unreal"],"video":["Could {name} make a video just for me? {price} by {due}."]}}
```
- **Comments.** About `commentRate` of each release's views leave a comment: praise, a request, a question, criticism, or something creepy. Better-quality releases get more praise. Some are marked as from a subscriber or a buyer.
- **Messages.** Each day, each subscriber writes with chance `dmPerSubDay` and each follower with `dmPerFollowerDay`. Of these messages:
  - `callShare` ask for a paid call
  - `requestShare` ask for custom work
  - `tipShare` come with a tip, paid at once
  - the rest are notes
- **Requests.** The kinds are `video`, `photos`, `audio`, `message` (a personal message), `videoCall` and `audioCall`. `menu` sets each kind's price range and days to deliver, or for calls the price per minute and the length; `false` turns a kind off.
  - A request nobody answers expires after `answerHours`.
  - A counter-offer is answered by the fan 2–8 hours later. A modest raise is usually accepted; a large one is refused.
  - An accepted request pays when it is delivered, and a call pays per minute when it takes place. Missing the deadline or the call time loses it.
- **Replies.** Replying to comments or messages raises follow and subscribe rates by `replyBoost` per reply in the last week, up to `replyBoostMax`.
- **Phrases.** These are lists of text keyed by kind:
  - comments: `praise`, `request`, `question`, `critique`, `creepy`
  - messages and tips: `message`, `tip`
  - requests: `video`, `photos`, `audio`, `personal`, `videoCall`, `audioCall`
  - the fan's answer to a counter-offer: `accept`, `refuse`
  - fan usernames: `names`

  Placeholders: `{name}` and `{other}` (people seen in the release), `{title}`, `{handle}`, `{price}`, `{minutes}` and `{due}`. Lists you leave out use built-in defaults.
- **What the AI sees.** It gets lock-screen previews of unread messages. It sees full messages and comments only once the characters have read them (the 📥 Inbox and 📊 Check the stats buttons record the reading).
- **What the tracker records.** Reading (`fans.read`), replies (`comment.set` / `message.reply`, with `by`: who wrote or sent it), decisions (`request.answer` accept / decline / counter, optionally with the `text` sent back) and delivery (`request.deliver`). It can also add a comment the story quotes (`comment.add`). It can't invent messages, tips or requests.
- **Answering together.** `fans.focus` brings one comment, message or request into the scene (the player's 👁 Show button does this). For three story hours its full text, any draft and any reply reach the story, with a note that the other characters have their own opinion and can suggest the words. Words someone proposes are kept as a draft (`fans.draft`, with `by`) until the story shows the reply sent. The panel can also send or discard a draft.
- **Fans write back.** About half the fans who get a reply answer a few hours later. The phrase list is `thanks` (`{name}` is whoever replied).
- **Why replying pays.** Replies raise follows and subscriptions (`replyBoost`, `replyBoostMax`) and cut cancellations (`replyChurnCut`, `replyChurnFull`). Sometimes they are shared and bring new viewers (`shareChance`, `shareMin`, `shareMax`), and they make regulars who write, tip and ask more (`loyalPick`, `loyalBoost`, phrases `loyal`). Unanswered questions, requests and messages cost follows (`ignoreHours`, `ignorePenalty`, `ignoreMax`). Set any of these with `fans.config`; 0 turns an effect off.
- **Cleaning up fans.** `{"op":"fan.rename","user":"pinecone98","to":"pinecone"}` merges a lookalike into an existing fan; a handle nobody has renames them. By hand only.
- **Variety.** `"variety": true` gives every new fan a name of their own (never another fan's name with different digits, and made-up names share no word with recent fans), and canned lines skip the last ones used. It is off unless set, so older chats replay unchanged; switch it on in a new campaign, or by hand in a running chat from that point on.
- **Businesses.** `{"op":"business.add","id":"inkwell","name":"Inkwell Tattoo","kind":"tattoo studio","person":"Jo Park","handle":"inkwell.tattoo","place":"Inkwell Tattoo","knownBy":["Sam"],"client":"Sam","tiers":[{"at":3,"text":"a free touch-up","pct":100},{"at":8,"text":"15% off the next piece","pct":15}]}`. Naming a business to a fan (`business.tag` with `item`) or on a release (`project`) tells people who to look up; the business never sees the site. A referral counts only when someone actually goes: `askConvert` (default 0.25) of fans who asked, `viewerRate` (0.0015) of a tagged release's later viewers, 1–6 weeks later. Each tier unlocks once at `at` referrals and the business texts its `client` (default the player); `pct` is the discount (100 = free), `uses` (default 1) how often it applies. Write tier text so it reads in a text to the client ("a free touch-up on the sleeve"). The model may add a business and name its person, not set tiers or rates. `business.buy` (`what`, `priceCents`, `account`) pays and uses the best perk.
- **Fan words.** Phrase lists give the gist of each comment and message. When the player turns on "Let the model write new fan comments and messages", the model rewrites new unread items in the background, keeping kind, prices and deadlines. Write phrases that state the intent clearly (a creepy comment should read as creepy), because the model keeps that meaning.
- **Private messages and blocking.** `fan.dm` (`to`: a comment or message id or the fan's name, `text`, `by`) messages a fan, who answers with `dmReply`, or `dmCreepy` if they left a creepy comment. `fan.block` hides a fan from then on.

### Camera framing
```json
{"op":"camera.set","camera":"Tripod phone","place":"Bedroom","target":"Robin","shot":"medium","project":"test-clip","on":true}
{"op":"privacy.set","who":"Sam","face":"undecided","tattoos":"no"}
```
- **Placement.** A camera is set up at a `place`, or held by a `holder`, who stays behind it unless the shot is a `selfie`.
- **What each shot frames:**
  - `wide`: everyone present
  - `medium`: the target, plus anyone close to or touching them
  - `close`: the target only
- **What the AI is told:** who is in frame, whose face shows (not when facing away), what is uncovered in shot, whether the light is too low, and who is out of frame.
- **Recording.** Switching a camera on with a `project` starts that project's recording. Each take logs who was on camera.
- **Privacy** can be `yes`, `no` or `undecided` for face, tattoos and voice. Conflicts are flagged while recording.
  - Tattoo locations are read from body facts that mention tattoos.
  - The tracker sets privacy only from what the person says, with a `because`.

### Milestones and drives
**Milestones** give each pair a status on the campaign's track, plus a log of firsts:
```json
{"op":"milestone.config","track":["best friends","attraction recognized","considering dating","relationship established","ended"],"watch":["first kiss as adults","first date"]}
{"op":"rel.status","between":["Robin","Sam"],"status":"best friends","since":null}
{"op":"milestone.add","between":["Robin","Sam"],"what":"kissed","before":true,"when":"high school"}
```
- The AI sees the current status and the firsts already reached, so it never replays a first as new.
- The tracker moves the status one step at a time, and only with a `because`. Moving to an ending status is always allowed. By hand, any status can be set.
- `watch` lists the firsts the tracker should look out for. They are never shown to the story AI, so they don't steer the plot.
- `before: true` (campaign or hand only) records history from before the story began.
- `keep` lists statuses that stay once reached, e.g. `"keep":["best friends"]`. A pair further along still holds them: the AI reads "best friends + friends with benefits", and an ending reads "ended (still best friends)". Rules that test for a kept status still match. If the kept status itself ends (a falling-out), `rel.keep` with `"keep":false` drops it; the tracker needs a `because`.
- `aliases` gives a status other names, e.g. `{"fwb":"friends with benefits"}`. A status written as `"name (other name)"` matches if either part does.
- Rules can test a pair's status: `{"bond":{"between":["Robin","Sam"],"status":"friends with benefits"}}` (or a list of statuses). Use it to tell the AI what a status means while it holds.

**Drives** are what pulls at an AI character:
```json
{"op":"drive.set","who":"Robin","drive":"closeness","level":40,"grow":1.5,"floor":0,"act":"a hug, sitting close"}
```
- Levels run 0–100. `grow` is points per story hour and can be negative to fade. `floor` is the lowest the level can go.
- The tracker eases or stirs a drive with `drive.shift`, by at most 50 at a time.
- Drives at 50 or above ("noticeable", "strong" at 70, "pressing" at 85) reach the AI as reasons to take initiative, never as obligations. The top three are shown.
- The player character's drives are never prompted.

### Beliefs and blind spots
**Facts** are things a character knows. **Beliefs** are things a character thinks, and they can be wrong:
```json
{"op":"belief.set","who":"Robin","text":"Sam already paid his half of the internet","certainty":"sure","source":"told","wrong":true,"truth":"he has not paid yet"}
```
- `certainty` is `suspects`, `believes` or `sure`.
- `source` is `saw`, `told`, `heard`, `guess`, `assumes` or `remembers`.
- An AI character's beliefs are written into the prompt, with the truth for the narrator, so the character acts on the mistake until they find out.
- The player character's beliefs are tracked but never put in the prompt.
- `belief.confirm` turns a belief into a known fact. `belief.drop` removes it.

**Outdated knowledge:** `{"op":"fact.change","fact":"call","text":"The call moved to 11 AM","toldTo":["Sam"]}`
- Only `toldTo` learn the new version. It defaults to everyone in the scene.
- Everyone else who knew the old version keeps it as an out-of-date belief.

**Last seen** is automatic and needs no AI call.
- Each character remembers where they last saw people and things (in light that isn't dark).
- When something moves while they are out of the room, the AI is told, for example "Robin thinks the glass bong is still in the living room (it is now in the bedroom)". Items appear only when the conversation mentions them.
- Walking back into the room updates what they know.

### Daily life
**Opening hours** go on any place: `{"op":"place.add","name":"Brass Rail","parent":"Harbor Row","kind":"bar","hours":"16–01"}`.
- Accepted formats: `07:00–17:00`, `07–17`, `09–17 weekdays`, `10–14 weekends`, `mon-fri 9-17; sat 10-14`, `16–01` (runs past midnight), `24h`, `Private`, `closed`.
- The AI is told whether the current place is open and when that changes.
- The same goes for any place with hours that the last few messages mention.
- The tracker only sees venues the messages mention, so large directories stay cheap.

**Recurring bills** (campaign or hand edit):
```json
{"op":"bill.set","name":"Internet","cents":7900,"day":12,"hour":9}
{"op":"bill.set","name":"Phone plan","cents":4500,"day":6,"account":"Robin checking","autopay":true}
{"op":"bill.set","name":"Cleaner","cents":6000,"every":"week","day":"fri"}
```
- On its day, a bill is added to the debt with the same name, or to `debt` if given, and that debt's due time is set.
- With `autopay` and an `account`, it is paid from that account instead.
- `graceDays` pushes the due time back. Missed days catch up when the clock jumps.

**Orders and deliveries:**
```json
{"op":"order.add","items":["Ring light"],"from":"Byte Market","cents":3900,"account":"Robin checking","arrives":"2026-10-07T14:00","to":"Entry hall"}
```
- The order is paid when it is placed.
- At the arrival time the items appear at the `to` place, which defaults to the scene location. The AI is told they are waiting until `order.set` marks them `received`.
- `arrives` can also be a number of hours from now.

**Texts:** `{"op":"text.add","from":"Nina Park","to":"Robin","text":"Brunch Saturday?","at":"2026-10-05T11:00"}`
- `from` and `to` can be anyone, even people who are not tracked.
- A future `at` makes the text arrive then.
- An AI character's unread texts reach the AI with their content. The player character's unread texts are only mentioned ("1 unread from Marcus"), so the player decides when to read them.
- `text.read` marks texts read.

**Wording corrections:** a campaign's top-level `corrections: [{"from": "old exact text", "to": "new text"}]` is applied by Update rules and buttons to an existing chat's starting limits, facts and character notes (description, appearance, notes). Use it when a new campaign version rewords something older chats already have.

**Habits:** `{"op":"habit.set","id":"robin-gym","who":"Robin","what":"gym session","perWeek":5,"days":[1,2,3,4,5,6],"hours":{"from":11,"to":15},"place":"Harbor Gym"}`
- The tracker records `habit.done` when one actually happens, and the AI sees "gym session 2 of 5 this week (Mon–Sat 11 AM–3 PM, Harbor Gym)".
- With `days` (1 = Monday) and `hours`, a "Routine" block tells the AI when it is the usual time and the habit is not done yet today, and when the person has fallen behind for the week. Give more usual days than `perWeek` to leave room for skipping one.
- Counts reset each Monday.
- The player character's habits are tracked but never prompted.

### Conditions
| condition | true when |
|---|---|
| `{"meter":"alcohol","owner":"Robin"\|"*"\|"{{player}}","atLeast":5}` | meter ≥ 5 (also `below`, `equals`) |
| `{"after":"2026-10-19T17:00"}` / `{"before":…}` | the clock is past / before a time |
| `{"hour":{"from":22,"to":6}}` | time of day (wraps past midnight) |
| `{"weekday":[0,6]}` | day of week, 0 = Sunday |
| `{"bond":{"between":["Robin","Sam"],"status":["dating","engaged"]}}` | the pair's relationship status is one of these |
| `{"shoot":"on"}` | a shoot is on set (`"planned"`: one is planned and waiting; `"any"`: either) |
| `{"debt":"Rent","overdue":true}` | unpaid and past its due time |
| `{"debt":"Rent","dueWithinHours":72}` | unpaid and due within 72 hours |
| `{"debt":"Rent","atLeast":100000}` / `{"account":"Checking","below":0}` | amounts in cents |
| `{"event":"Agency call","status":"due"}` | an event's status (a list is allowed) |
| `{"thread":"Find work","status":"done"}` | a thread's status |
| `{"fact":"fact-id"}` | the fact exists |
| `{"char":"Robin","at":"Kitchen"}` | in that place or anywhere inside it |
| `{"char":"Robin","with":"Sam"}` / `"alone":true` | same location as / nobody else there |
| `{"char":"Robin","wearing":"robe"}` / `"carrying":…` / `"wearingNothing":true` | item name, kind or detail contains the text |
| `{"rel":{"from":"Robin","to":"Sam","key":"trust","atLeast":80}}` | relationship value |
| `{"all":[…]}` / `{"any":[…]}` / `{"not":{…}}` | combine conditions |

A condition that names something that doesn't exist is simply false; it never raises an error.

## Story dashboard

The story dashboard (engine 0.51) shows tiles drawn from the state. A campaign can tune it with an optional `dashboard` object:

```json
"dashboard": {
  "focus": "Robin Hale",
  "objective": { "debt": "rent", "title": "Keep the apartment", "label": "Primary objective" },
  "art": {
    "base": "/user/files/continuum-art/my-campaign/",
    "places": {
      "living-room": { "day": "living-day.webp", "night": "living-night.webp" },
      "harbor-gym": "gym.webp",
      "boardwalk": { "night": "boardwalk-night.webp" }
    },
    "fallback": { "day": "city-day.webp", "night": "city-night.webp" },
    "characters": { "Robin Hale": "robin.webp" },
    "studio": "studio.webp"
  }
}
```

- `focus`: the character on the portrait tile. Default: the first character who is not the player.
- `objective`: the debt (by id or name) the objective tile tracks against the characters' own accounts. Default: the debt with the soonest due date.
- `art.places`: keys are place ids. The scene tile uses the scene's place, else the nearest place above it that has a picture (room, then home, then district), else `fallback`. Day is 7 AM to 7 PM by the story clock. A place with only a `night` picture passes daytime to the place above it.
- `art.characters`: keys are character names or ids. `art.studio`: the studio tile's picture.
- Files are plain names (letters, digits, `.`, `-`, `_`; `.webp`, `.png`, `.jpg` or `.avif`) inside `base`, a folder path served by SillyTavern such as `/user/files/…/`. Put the pictures in `data/default-user/user/files/` on the server. Leave the left third of place pictures dark and empty: the time is drawn there.
- Pictures are art for the screen. They do not change the story; the written descriptions stay the canon.
- The **Texts** tile and screen (engine 0.57) need no settings: the player's conversations, sending a text as the player, and the replies anyone is waiting on.
- The **Needs you** tile (engine 0.56) needs no settings. It lists, most urgent first: debts due within 7 days, bills not on autopay due within 3 days, events starting within the hour or past their time and not marked, finished timers, the player's unread texts, new fan requests and unread fan messages and comments, another character's routine on its last call, and agreements to ask about again. It is hidden when nothing is waiting.

## Cast: who the leads are, and what a player may change

A campaign can let the player choose who the leads are and customize them before the story starts. Nothing can be changed after the start. Add a `cast` section:

```json
"cast": {
  "roles": [
    { "id": "lead", "label": "The lead", "player": true, "versions": [
      { "id": "sam", "name": "Sam Carter", "short": "Sam", "pronouns": "he", "char": "sam-carter", "age": 30 },
      { "id": "sasha", "name": "Sasha Carter", "pronouns": "she", "char": "sasha-carter", "age": 30, "defaults": { "hair": "long black hair" } } ] },
    { "id": "friend", "label": "The friend", "aiOps": [], "versions": [
      { "id": "robin", "name": "Robin Hale", "pronouns": "she", "char": "robin-hale", "age": 30 } ] } ],
  "pairings": [
    { "id": "mf", "label": "Man + woman", "versions": { "lead": "sam", "friend": "robin" } },
    { "id": "ff", "label": "Woman + woman", "versions": { "lead": "sasha", "friend": "robin" }, "defaults": { "lead.orientation": "lesbian" } } ],
  "fields": [
    { "id": "name", "role": "lead", "mark": "open" },
    { "id": "age", "role": "lead", "mark": "range", "min": 25, "max": 35 },
    { "id": "pronouns", "role": "lead", "mark": "locked" },
    { "id": "hair", "role": "lead", "tab": "look", "mark": "open", "default": "short brown hair",
      "ops": [{ "op": "char.set", "char": "{lead.id}", "appearance": "{value}" }] } ]
}
```

- **Roles** are the leads. Each has one or more **versions** (who can fill it: a name, pronouns `he`, `she` or `they`, a character id, an age, and optional `ops` and `defaults`). `"player": true` marks the role the player takes by default; `"playable": false` keeps a role for the AI only. `playerOps` and `aiOps` run for the role the player takes and the one the AI plays.
- **Pairings** say which versions play together. The player picks one, then picks which role they play. Without pairings, each role's first version is used.
- **Fields** are what the customizer shows. Every field has a `mark`: `open` (type anything), `choice` (from `options`), `range` (a number from `min` to `max`) or `locked` (shown, not changed). `name`, `age` and `pronouns` are built in. Any other field lists `ops` that apply it, with `{value}` where the player's value goes; `kind` is `text`, `long`, `number`, `choice` or `toggle` (a toggle may give `offOps`), and `tab` is `identity`, `look`, `body`, `personality` or `preferences`. A field's default comes from the pairing's `defaults` (keyed `role.field`), then the version's `defaults`, then the field's own `default`.
- **Placeholders** in all of the campaign's text and ops: `{lead}` (the short name), `{lead.full}`, `{lead.first}`, `{lead.last}`, `{lead.age}`, `{lead.id}`, and pronoun words written in their "he" form: `{lead.he}`, `{lead.him}`, `{lead.his}`, `{lead.hers}`, `{lead.himself}`, `{lead.man}` (man, woman, person), `{lead.guy}`, `{lead.boy}`, `{lead.mr}`. A capital (`{Lead.he}`) capitalizes the word. `{player.…}` and `{partner.…}` mean the role the player took and the other one. With `they`, write verbs that agree (`they are`) or lock the pronouns.
- A version can carry a `card` (`description`, `personality`, `scenario`, `first_mes`, `mes_example`, with placeholders) for when the AI plays it. On Start, if the chat is not already with a character of that name, Continuum finds a SillyTavern card with that name or makes one from `card`, opens a new chat with it, and selects (or makes) a persona with the player's lead's name, locked to the chat. Without a `card`, the chat the player is in is used as it is.
- Picks are applied after all of the campaign's start ops, so they override what the campaign set. "Update rules and buttons" reads a newer campaign with the picks the chat started with.
- **Version words, labels and hiding.** A version's `words` are extra placeholders for its role (`"words": {"trade": "menswear"}` fills `{friend.trade}`). `labels` renames fields for that version (`{"bust": "Chest (inches)"}`), and `hide` lists fields that do not apply to it: they are not shown and their placeholders fill with nothing.
- **Field values as placeholders.** Every field's value is a placeholder (`{lead.height}`). A field's `kind` is `text`, `long`, `number`, `choice` or `toggle`; `tab` is `identity`, `look`, `body`, `personality`, `skills` or `preferences`. A field's `ops` run with `{value}` filled; a toggle runs `ops` when on and `offOps` when off. `texts` gives a toggle words for each state (`{"climaxNote": "…"}`, filled when on, empty when off), so notes and rules can follow it.
- **Rules can test the cast**: `{"cast": {"pairing": "mf"}}`, a role's version (`{"cast": {"friend": "robin"}}`), who the player plays (`{"cast": {"player": "lead"}}`) or a field (`{"cast": {"friend.squirts": true}}`). A list matches any of its values. A chat that started before its campaign had a cast is given the default cast by "Update rules and buttons".

## Shoots

A shoot is a planned video, filmed beat by beat. `shoot.plan` takes a `title`, `private` (just for the people in it; no project), an `idea`, `room`, `wardrobe`, `props`, `cast` and `crew` (people helping, not in it), `beats` (text, or `{ text, minutes, angle }`) and a target `length` in minutes. A channel shoot creates or uses a project and writes the beats into its script. Pass `shoot` (its id) to change or rename a saved plan. `shoot.start` puts it on set; `shoot.beat`, `shoot.mark`, `shoot.retake`, `shoot.ooc` and `shoot.offscript` direct it; `shoot.wrap` ends it; `shoot.edit` (`by`, `thumb`: a marked moment) scores the cut out of 100 (light, angle variety, beats covered, natural moments, retakes, the editor's `editing` skill, thumbnail, length against the plan) and sets the project's quality to a tenth of the score. Takes open and close with the cameras linked to it, so a shoot works whether the player uses the director bar or types. Concepts are kinds of video to start a plan from: `shoot.concept` with `id`, `name`, `describe`, `direction` (how the story plays it, shown on set), `beats` (`{a}` and `{b}` are the first two people in the cast), `length`, `wardrobe`, `props`, `cast` (how many people it needs) and optional `weights`. `shoot.plan` with `concept` fills whatever the plan leaves open. `shoot.scoring` sets how the score weighs its parts (`light`, `angles`, `beats`, `moments`, `retakes`, `editing`, `thumb`, `length`; scaled to 100). Both are definitions: packs and campaigns set them, the tracker cannot. When the talk turns to making a video and nothing is planned, the story notes list the concepts so a character can pitch one. The `adult-studio` pack has twelve.

`packs` may also hold narration packs (`"kind": "narration"`, see PACK-AUTHORING.md): they are listed in every chat of the campaign and stay off unless `packSettings` switches them on: `"packSettings": { "<pack id>": { "on": true, "options": { "tone": "raw" } } }`. Each chat can then change them.

Lengths: planned (the target, or the beats' minutes, 3 each by default), footage, and the likely final cut (kept takes less 12% for trimming).

## Chance encounters at venues

`encounter.config` sets up someone the player can meet at a bar, club or any other kind of place: `kinds` (place kinds) or `places`, a `chance` per visit (0–1), `needs` (people who must be there with the player), `gender`, `ages` ([min, max], at least 21), `drawnTo` (stages: whom she is drawn to, from how many minutes into the visit), `note` (what the story should know), and `pool`: lists of `first`, `last`, `looks`, `styles`, `manners`, `reasons`, `jobs`, `interests` and `limits` to build her from (`interestsPick` and `limitsPick` say how many).

The roll is made once per visit, from the visit itself, so a replay meets the same person and nobody can reroll it. A closed venue rolls nothing. When it hits, she becomes a resident of the world and the story notes say who she is, whom she is drawn to now, what she is into, her limits, and that she does not push and can be turned down. If she leaves with them, the tracker adds her as a character with that exact name; if they leave without her, the encounter ends. The setup follows the campaign: "Update rules & buttons from library" brings it into a chat that started before it existed. `encounter.end` ends one by hand.

## Prices the characters have not chosen

A platform's `priceCents` and its audience's `subPriceCents` are used as the prices. When they are only what the platform suggests and the characters should pick their own, add `"suggested": ["price", "sub"]` to the `outlet.add`. The story is then told the prices are still open once the channel is registered or a video waits to be posted, and nothing is posted there until both are set (`outlet.set priceCents` / `subPriceCents`, from the story or by hand).

## Photos and videos

Every photo, video and voice clip is kept with its copies (engine 0.58). Nothing needs setting up: cameras add takes and photos by themselves, and the tracker records copies, sends, uploads and deletes when the story shows them. Give the devices that hold files an owner (`item.add` with `owner`) so a copy on "Robin's phone" or "Sam's laptop" lands on the right item; a device with no owner shows as shared. A start op can place media that already exists:

```json
{ "op": "media.add", "kind": "photo", "title": "Graduation photo", "by": "Sam Carter", "shows": ["Robin Hale"], "on": "Robin's phone" }
```

Anything not in this list cannot be shown or watched in the story.

## Texts and replies people are waiting on

Texting works in every campaign with no setup (engine 0.57). People who are not in the scene, both characters and the world's residents tied to someone who is, may text when they have a reason, and the story is told who could. When the opening has someone waiting to hear back, start the chat with the wait so the reply comes by itself:

```json
{ "op": "await.add", "who": "Robin Hale", "from": "Harbor View office", "about": "the broken heater", "kind": "business" }
```

The engine picks when the answer comes, from stable inputs: a person within an hour or a few, in waking hours; a business in weekday office hours. Give `at` to fix the time instead. What the reply says is the story's to write; it arrives as a text, and the text closes the wait.

## Reply style

A campaign can set a default reply style for the chats that use it. Players can still change it per chat in the **Style** tab.

```json
"style": { "preset": "Detailed" }
"style": { "preset": "Custom", "min": 250, "max": 350, "pmin": 4, "pmax": 8, "dialogue": 55,
           "description": "Detailed", "emotion": "Expressive", "pace": "Deliberate",
           "initiative": "Balanced", "ending": "Natural", "custom": "Optional extra instruction." }
```

| field | values |
|---|---|
| `preset` | `Brief`, `Conversational`, `Balanced`, `Detailed`, `Extended`, `Dialogue-heavy`, `Custom` |
| `min`/`max`, `pmin`/`pmax` | target words / paragraphs |
| `dialogue` | target % of words spoken in dialogue |
| `description` | `Minimal`, `Light`, `Moderate`, `Detailed`, `Immersive` |
| `emotion` | `Understated`, `Natural`, `Expressive`, `Introspective` |
| `pace` | `Rapid`, `Natural`, `Deliberate`, `Slow` |
| `initiative` | `Reactive`, `Balanced`, `Proactive`, `Highly proactive` |
| `ending` | `Natural`, `Prefer actions or statements`, `Question when it fits`, `Leave an opening for the player` |
| `guardPlayer`, `watchLength`, `watchRepetition`, `watchQuestions`, `watchDialogue` | true/false (all default true) |

The watchdog measures the last few AI replies. It adds a one-line correction only when it sees a real pattern: three replies in a row too short or too long, repeated sentence openings or phrases, every reply ending in a question, or dialogue share far from the target.

## Tips

- Keep the always-sent material short. Push detail into keyed facts.
- Test by importing: errors name the exact `start.ops[N]` that failed.
- After turning the campaign on, open **Prompt** to see what the AI will receive.
