# Writing a pack

A **pack** is reusable content that any campaign can include: kinds of gear and how they wear out, skilled jobs and their odds, meters, and guidance for the AI. A pack never names people or places. The campaign that includes it decides who owns what and where it is.

The five packs in [`packs/`](../packs/) are complete, working examples. Each one has a `build-*.mjs` script and the `*.pack.json` it produces. This guide uses them throughout.

- [What a pack is](#what-a-pack-is)
- [Workflow](#workflow)
- [Gear profiles](#gear-profiles)
- [Skilled jobs](#skilled-jobs)
- [Meters, timers and other ops](#meters-timers-and-other-ops)
- [Guidance for the AI](#guidance-for-the-ai)
- [Binding a pack in a campaign](#binding-a-pack-in-a-campaign)
- [Testing a pack](#testing-a-pack)
- [Checklist](#checklist)

## What a pack is

```json
{
  "format": "continuum-next/pack@1",
  "id": "kitchen-garden",
  "title": "Kitchen and herbs",
  "version": "1.0.0",
  "describe": "One paragraph: what it adds, in plain words.",
  "ops": [ { "op": "gear.define", "...": "..." }, { "op": "task.define", "...": "..." } ],
  "extractionNotes": "Guidance for the tracking model (optional).",
  "promptNotes": "Guidance for the story model (optional).",
  "macros": [],
  "rules": []
}
```

- `ops` run before the campaign's own ops when a chat starts. The full order is: packs, then the world, then the campaign. So a campaign can fit and adjust anything a pack defines.
- `ops` may only use ops that make sense without a story yet: definitions such as `gear.define`, `task.define`, `meter.define` and `price.set`. Items and people belong to the campaign.
- `version` follows semantic versioning. Raise it whenever the pack changes; campaigns embed a copy, so the version tells authors which copy they have.
- Text is plain English, written for the AI to read: short, concrete, physical.

## Workflow

Write the pack as a small Node script that builds the JSON, as the included packs do. A script lets you use helpers, comment your sources, and regenerate after a change.

```bash
node packs/build-my-pack.mjs        # writes packs/my-pack.pack.json
node --test tests/my-pack.test.js   # your tests
npm test                            # everything
```

The skeleton of a build script:

```js
// Builds my-pack.pack.json. Sources for lives and prices: <say where numbers come from>.
import fs from 'fs';
const $ = d => Math.round(d * 100);                       // dollars → cents
const part = (id, name, by, life, symptom, failure, fix, extra = {}) => ({ id, name, by, life, symptom, failure, fix, ...extra });
const fix = (work, hours, parts, shop, difficulty, tools, skill = '') => ({ work, hours, partsCents: $(parts), shopCents: $(shop), skill, difficulty, tools });

const pack = {
    format: 'continuum-next/pack@1', id: 'my-pack', title: 'My pack', version: '1.0.0',
    describe: '…',
    ops: [ /* gear.define, task.define, meter.define … */ ],
    extractionNotes: '…',
    promptNotes: '…',
};
fs.writeFileSync(new URL('./my-pack.pack.json', import.meta.url), JSON.stringify(pack, null, 2) + '\n');
```

## Gear profiles

`gear.define` describes a *kind* of thing, such as a compact sedan, a laptop or a potted herb. The campaign then fits real items with it (`gear.fit`). A profile has **stats** (readings that go up and down) and **parts** (things that wear out).

```json
{
  "op": "gear.define", "id": "running-shoes", "name": "Running shoes", "kind": "fitness",
  "words": ["running shoes", "sneakers", "go for a run", "jog", "jogging"],
  "stats": [],
  "parts": [
    { "id": "cushion", "name": "Cushioning", "by": "miles", "life": 400,
      "symptom": "the cushioning is going flat: knees notice after a few miles",
      "failure": "the midsoles are dead: shins and knees ache after runs",
      "failRate": 0.3,
      "fix": { "work": "buy new running shoes", "hours": 0, "partsCents": 0, "shopCents": 13000, "skill": "", "difficulty": 0, "tools": "nothing" } }
  ],
  "describe": "Running shoes: miles run wear them out."
}
```

### Profile fields

| Field | Meaning |
|---|---|
| `id`, `name`, `kind` | Identity. `id` is what campaigns and jobs refer to. |
| `words` | Words and phrases that mean the scene is about this kind of gear. When recent messages contain one, the item's full readings go into the prompt. Each word may be inflected ("run" also matches "runs", "running"). **Avoid everyday words**: "split", "run" and "lift" fire on "split the rent", "run out" and "lift her bag". Prefer phrases. |
| `stats` | Up to 12 readings (see below). |
| `parts` | Up to 30 wearing parts (see below). |
| `fuelStat`, `fuelPrice` | The stat that is "fuel", and the name of the price (`price.set`) it costs per unit. A stat with id `fuel` is the fuel stat by default. |
| `economy` | `{ city, highway }` miles per unit of fuel, for vehicles (used by `travel`). |
| `alwaysOn` | The thing runs all the time (a home server): its `hours` parts wear with the clock unless switched off (`gear.set on:false`). |
| `describe` | One or two sentences for the AI and the panel. |

### Stats

```json
{ "id": "water", "name": "Soil moisture", "unit": "%", "max": 100, "min": 0,
  "perDay": -30, "low": 25, "lowText": "dry soil: needs watering", "unitCents": 0 }
```

| Field | Meaning |
|---|---|
| `id`, `name`, `unit`, `min`, `max` | The reading. `unit` `"%"` prints without a space and without "of max". |
| `low`, `lowText` | At or below `low` the reading is mentioned unprompted, with `lowText` (default "running low"). At its minimum without a `lowText` it says "none left". |
| `perDay` | Changes by itself each day: negative drains (soil drying, milk spoiling), positive grows (a plant growing). Applied in steps of at most six hours. |
| `while`, `elsePerDay` | `perDay` applies only while another stat holds, `{ "stat": "water", "atLeast": 15 }` (or `below`). Otherwise `elsePerDay` applies. This is how a plant recovers when watered and wilts when dry. |
| `zeroText` | Logged once when the stat reaches its minimum ("the herbs have died"). While at zero, `ready` text is suppressed. |
| `ready`, `readyText` | At or above `ready` it is mentioned unprompted ("full enough to harvest"). |
| `unitCents` or `price` | What `gear.fill` pays per unit: a fixed price, or the name of a world price. |

### Parts

| Field | Meaning |
|---|---|
| `by` | What wears it: `miles`, `hours`, `uses` or `days`. `days` age with the clock; `hours` with `gear.use hours` (or the clock, for always-on gear); `uses` with `gear.use uses` or a job's `wear`; `miles` with `travel` or a job's `wear`. |
| `life` | Expected life in that unit. |
| `warnAt`, `failAt` | Fractions of life where it becomes "soon" (default 0.85) and "failing" (default 1.5). At 1.0 it is "due". |
| `symptom` | What people notice when it comes due, written as something felt, heard or seen. |
| `failure` | What happens if it fails outright. Past its life, every stretch of use has a growing chance to fail, scaled by `failRate` (default 0.6). The chance is settled by a hash, so a replay gives the same result. |
| `blocks` | A failure stops the thing working (a dead battery). |
| `fix` | `{ work, hours, partsCents, shopCents, skill, difficulty, tools }`. A shop does it for `shopCents`; a person with `skill` can try it themselves (cost `partsCents`, with odds as for skilled jobs). Leave `skill` empty when the fix is simply buying a new one. |

Pick lives from ordinary guidance (manufacturer intervals, common rules of thumb) and say where they came from in a comment. Write symptoms as the story would show them: "the brakes squeal at every stop", not "brake wear 85%".

## Skilled jobs

`task.define` describes something a person can try that may go well or badly: a repair, a recipe, a workout. The outcome of each person's *next* try is settled in advance and shown to the AI, so the story tells what already happened instead of deciding it.

```json
{
  "op": "task.define", "id": "bake-bread", "name": "Bake bread from scratch",
  "skill": "baking", "difficulty": 40, "hours": 4, "tools": "", "partsCents": 0,
  "consumes": { "flour": 1.5, "yeast": 1 },
  "timer": { "what": "Dough rising", "minutes": 90, "overAfter": 90, "done": "doubled: ready to shape", "over": "over-proofed: it will collapse in the oven" },
  "good": "a crackling crust and an open crumb",
  "botched": "dense and pale; it rose too little",
  "words": ["bread", "dough", "loaf", "knead", "focaccia"]
}
```

| Field | Meaning |
|---|---|
| `skill` | The skill it uses. It becomes a hidden 0–100 meter (`skill-<name>`) when first used. |
| `difficulty` | 0–100. Odds of a good result are `0.6 + (level − difficulty) / 80`, clamped to 15–97%. So a skill equal to the difficulty succeeds 60% of the time. |
| `hours`, `tools`, `partsCents`, `shopCents` | Time, what is needed, material cost, and what a professional charges (for `by: "shop"`). |
| `good`, `botched` | The two outcomes, as the story would show them. A botch should be a plausible setback, not a disaster. |
| `words` | When recent messages mention one, the job and each present person's settled outcome go into the prompt. Same advice as for gear words. |
| `consumes` | Gear stats a try uses up, such as `{ "flour": 1.5 }`. Taken from the named item first, then any gear holding that stat. A try is refused if there isn't enough. |
| `timer` | Starts a timer when the job is done: `minutes` until done, `overAfter` minutes past done before it spoils, and `done` and `over` texts. |
| `effects`, `botchedEffects` | Meter changes for whoever did it, such as `{ "energy": -20, "soreness": 18 }`, plus extra on a botch. Meters the campaign lacks are skipped. |
| `habit` | Names of habits this counts toward, such as `["gym session", "lifting"]`. The doer's habit with one of these names is marked done. |
| `wear` | `{ "profile", "by", "amount" }`: wears the doer's own item of that profile (or a shared one), for example 3.1 miles on running shoes. |

Doing a job (`task.do`) records the result, practises the skill, and applies `consumes`, `timer`, `effects`, `habit` and `wear`. The tracker sends `task.do` when the story shows someone doing it.

## Meters, timers and other ops

- **Meters** (`meter.define`): a pack may define a meter its jobs affect, like `soreness` in `fitness-outdoors`. Give it bands with short, physical texts and a `decayPerHour` back to `rest`.
- **Timers** (`timer.start`, `timer.stop`): the tracker may start a timer for anything timed that isn't a listed job (a marinade). Jobs start their own.
- **Prices** (`price.set`): a pack may set reference prices its gear uses (`fuelPrice`, a stat's `price`). Prefer `unitCents` on the stat if the price is the pack's own.

Every op and its fields: [OPS-REFERENCE.md](OPS-REFERENCE.md).

## Switchable packs

A pack with `"kind": "switchable"` is switched on or off per chat in the Packs tab, like a narration pack, with the same `options`, `rules`, `promptNotes` and `extractionNotes`. Unlike a narration pack it may also:

- define things in `ops`: only `substance.define`, `substance.config`, `meter.define`, `price.set`, `platform.define`, `platform.config` and `bed.config` (the In bed pack's switch and options; the sex profiles themselves are `bed.profile`, set by the campaign or the player). They are applied at the start of the chat's replay while the pack is on, so switching it on or changing an option takes effect at once, for the whole chat.
- bring `actions` (buttons), in the same shape as a campaign's. A campaign button with the same id wins.
- gate any op or button with `if`, naming option values: `{ "if": { "cannabis": true } }`, `{ "if": { "hangovers": ["harsh", "brutal"] } }`. Every key must match.

A campaign carries a switchable pack in `packs` and may switch it on with `packSettings`, as for narration packs.

## Substances

`substance.define` describes something people drink, smoke or take. The engine does the rest: a use comes on over its form's `onsetMin`, the body clears it (`clearPerHour` at a steady rate, like alcohol, or `halfLifeMin`), and the level is kept in a meter of the same id, so rules such as `{ "meter": "alcohol", "atLeast": 5 }` and buttons keep working.

```json
{ "op": "substance.define", "id": "alcohol", "name": "Alcohol", "unit": "drinks", "max": 20, "clearPerHour": 1,
  "bands": [{ "atLeast": 0.5, "text": "tipsy" }, { "atLeast": 5, "text": "drunk" }],
  "forms": [{ "id": "beer", "name": "Beer", "amount": 1, "onsetMin": 20, "effects": { "bladder": 20 } }],
  "after": [{ "peakAtLeast": 5, "hours": 8, "text": "hungover: headache, dry mouth" }],
  "tolerance": { "perUse": 0.03, "max": 0.8, "fadeDays": 21, "text": "a seasoned drinker: it takes more to show" },
  "mixes": [{ "with": "cannabis", "text": "crossfaded: dizzy, the room tilts" }] }
```

- **forms**: each way to take it, with how much it counts (`amount`, in the substance's unit), how long until it is fully on (`onsetMin`, 0 for at once) and side effects on other meters (`effects`, applied only where the meter exists).
- **bands**: what a level feels like. Tolerance divides the level before the band is chosen: with tolerance 0.5, five drinks feel like 3.3.
- **after**: once the level reaches zero, the strongest after-effect whose `peakAtLeast` the night's peak reached lasts `hours`.
- **tolerance**: each use adds `perUse` × amount, up to `max`; it halves every `fadeDays` without use.
- **mixes**: a line shown while both are on.
- **stashes** (with `substance.config` `supply: true`): what it comes in, `{ id, name, holds, forms, cents }`. `holds` is in the substance's unit. The tracker sends `substance.stock` when someone buys or brings one home; each use then draws from a stash the person carries, one where they are, or one someone with them carries (open ones first). A drink at a bar finds none and takes nothing. The item shows what is left, then "empty".
- **cravings** and **dependentAt** (with `cravings: true`): once someone's tolerance reaches `dependentAt`, going `afterHours` without brings the strongest craving reached, shown as a want, never an order. Needs `tolerance`. `substance.set` with `lastUse` sets when a regular last had some.
- The tracker sends `substance.use` with `who` and `form` (and `count`). By hand, `substance.set` corrects a level or tolerance and `substance.profile` says how one person is on it ("gets giggly and affectionate"); campaigns set profiles too.


## Creator platforms

A platform's `marketing` takes the same `sites` and `ads` as `marketing.config` (CAMPAIGN-AUTHORING, Marketing), including each site's `account` settings and live ads for cam sites. The pack's fees option also scales ad prices.

A switchable pack with `"platforms": true` switches creator platforms on per chat. Platforms are defined with `platform.define` by the pack itself, by a world or by a campaign; a definition alone puts nothing in the story. The Packs tab shows one switch per defined platform (option keys `platform-<id>`); a platform's own `on` (default true) is its default. A platform with a registered channel or a posted video in the chat cannot be switched off there.

```json
{ "op": "platform.define", "id": "clipcellar", "name": "ClipCellar", "kind": "clips", "on": false,
  "about": "Shown in the Packs tab", "feePct": 35, "holdHours": 48, "settleHour": 9, "minPayoutCents": 2500,
  "priceCents": 899, "suggested": ["price"], "detail": "What the story knows about it",
  "audience": { "discovery": 700 }, "marketing": { "sites": [] }, "fans": { "commentRate": 0.02 } }
```

Kinds:

- `subscription`: subscriptions plus pay-per-view (as before).
- `clips`: single videos only; no subscriptions.
- `tube`: every post is free (`access: "free"`). `tube.adCentsPer1000` pays ad money per view; `tube.funnel` is the share of a free video's viewers sent on to the creator's newest paid post elsewhere. `tube.catalog` (`tags`, `titles`, `words`, `creators`, `describe`, `minMinutes`, `maxMinutes`) builds the site's other videos, the same all story day, which people browse (`tube.browse`) and watch (`tube.watch`).
- `cam`: live shows. `live.start` and `live.end`; `cam` holds `discovery`, `reach`, `leave`, `tipRate`, `tipMinCents`, `tipMaxCents`, `followRate`, `names` and `requests`. Tips are paid like sales.

`platform.config` (from the pack's options) multiplies `speed` (new viewers), `fees` and `fans` (comments and messages). A campaign sets its own channel with `platform.channel` (`registered`, `handle`, `metrics`, `payoutAccount`, and `phrases` / `postPhrases` added to the platform's fan and post phrases).

## Guidance for the AI

- `extractionNotes` go to the **tracking** model. Say exactly which op to send for which event in the story, and what *not* to send. For example: "One of the listed workouts actually done is task.do with who (it already changes energy and soreness, wears the gear and counts the habit; send no meter.add, skill.practice or habit.done for it)." The tracker follows these literally.
- `promptNotes` go to the **story** model with every reply. Keep them to one or two sentences about how readings should show up in the story.

## Binding a pack in a campaign

A campaign lists whole pack files and then fits its own items:

```js
import kitchenPack from './packs/kitchen-garden.pack.json' with { type: 'json' };
// campaign.packs = [kitchenPack]
// campaign.start.ops:
{ op: 'item.add', name: 'Herb pots', kind: 'equipment', owner: 'Robin', at: 'Kitchen' }
{ op: 'gear.fit', item: 'Herb pots', profile: 'herb-pots', stats: { water: 60, health: 85, growth: 50 }, parts: { soil: 200 } }
{ op: 'skill.set', who: 'Robin', skill: 'gardening', level: 48, note: 'grows herbs' }
```

- `gear.fit` stats default to each stat's max (or min); `parts` give how much of each part's life is already used.
- Fit only what the story establishes. If a setting doesn't have a grill, don't place the pack's grill; an unused profile costs nothing.
- Existing chats pick up new packs, profiles, jobs and geared items with **Setup → Update rules and buttons**.

## Narration packs

A narration pack (`"kind": "narration"`) adds nothing to the world. It only shapes what the story model and the tracker are told, so each chat can switch it on or off and change its options at any time, and the next reply follows. It carries no `ops`, `macros` or `actions`.

```json
{
  "format": "continuum-next/pack@1", "id": "my-narration", "title": "My narration", "version": "1.0.0",
  "kind": "narration", "adult": false, "describe": "One line for the pack list.",
  "options": [
    { "id": "tone", "label": "Tone", "kind": "choice", "default": "warm", "choices": [{ "id": "warm", "label": "Warm" }, { "id": "dry", "label": "Dry" }] },
    { "id": "senses", "label": "Senses rotation", "kind": "toggle", "default": true, "group": "Extras", "describe": "Shown under the switch." },
    { "id": "own", "label": "Your own lines", "kind": "text" }
  ],
  "promptNotes": "Always sent while the pack is on. {{opt.own}}",
  "extractionNotes": "Sent to the tracker while the pack is on.",
  "rules": [
    { "id": "dry-tone", "when": { "option": { "tone": "dry" } }, "note": "Keep the narration dry and understated." },
    { "id": "close-senses", "when": { "all": [{ "option": { "senses": true } }, { "char": "*", "inContact": ["kiss", "touch"] }] }, "note": "{{ownerName}} is touching someone: give one sense besides sight." }
  ]
}
```

- **Options** are `toggle` (true/false), `choice` (one of `choices`) or `text` (up to 1,000 characters). `group` and `describe` are for the pack screen. A chat stores its own values; a value the option does not allow falls back to the default.
- **Rules** are note-only (no `then`; notes up to 2,000 characters). Besides every usual condition, `{ "option": { "tone": "dry" } }` tests the pack's own options (a list allows several values). A rule note is sent while its condition holds.
- `{{opt.<id>}}` in a note becomes the option's value: a text option's words, a choice's id, or yes/no.
- **Scene stages:** `{ "stage": "sex" }` (or a list) holds while an intimate scene is at that stage: `flirting` (a kiss, a lap, flirty words in the player's message, or a hug, cuddle or touch while someone is at arousal 50+; a cuddle on the couch or arousal left over from earlier is not enough, and bare anatomy words are everyday talk), `foreplay` (hands on breasts or genitals, or touching with hips bare), `sex` (oral or intercourse, or someone masturbating, in the player's message or the reply before it, with someone's genitals bare or someone at arousal 50+), `close` (any of those with someone at arousal 90+, or the player's message says someone is close), `climax` (in bed and the player's newest message makes someone come: this is the reply that writes the orgasm), `afterglow` (contact over and someone came within the hour, or fresh marks with nobody worked up; arousal of someone who already came is not counted, since it is not lowered after an orgasm). A pee leak is not an orgasm. Contact the player's newest message implies counts for that reply. Negated words ("I don't always finish") do not count.
- **Where a note goes:** `"place": "story"` (the default) sends it with the story notes, above the chat. `"place": "scene"` puts it in the scene note right after the player's message, which the model weighs most: use it for what to write in this reply.
- **Other rule fields:** `"avoid": ["phrase", "{{opt.banned}}"]` adds phrases to the reply style's banned list while the rule holds (a text option splits on commas or lines). `"replaceIntimate": true` drops the engine's own "write the bodies concretely" line from the sex-scene note, for packs that say it their own way. `"words": 450` raises the sex-scene minimum length (100–1500).
- A rule needs at least one of `note`, `avoid`, `replaceIntimate` or `words`.
- **`adult: true`** marks adult content. Such a pack starts off, and switching it on in a chat asks the player to confirm once.
- **Where a chat gets it:** a campaign can carry it in `packs` (it is then listed in each of its chats, off unless the campaign's `packSettings` switches it on), or it can sit alone in the library (import the pack file), where any chat can add it.
- A newer copy of a pack keeps each chat's on/off and option values; new options take their defaults.

### Lore (reference entries)

A pack can carry `lore`: real-world reference, such as a film series, a game or a sport, sent to the story model only when its names come up in the last four messages, like lorebook entries. A small model's memory of such details is unreliable; the entries give it the facts.

```json
"loreLimit": 3,
"loreNote": "Starlight Saga facts: a character who is not a fan knows only the famous basics.",
"lore": [
  { "id": "robin-hale", "title": "Robin Hale", "keys": ["Robin Hale", "Hale"], "text": "The saga's hero, a pilot from Harbor View." }
]
```

- **Keys are names**, 1–20 of 2–40 characters. Names match in any case, so a player who types "robin hale" still gets the entry. An everyday word (force, empire, rebel, resistance, legends and the like) is refused in lowercase; written with a capital it matches only as written ("Force" fires on "the Force", not "don't force it"). Plurals and possessives match too. Everyday words (force, empire, rebel, droid, saber, episode and the like) are refused in lowercase; avoid common first names on their own.
- **Each pack sends at most `loreLimit` entries a reply** (1–8, default 3), so one pack cannot crowd out another. All lore packs together send at most the player's **Lore entries a reply** setting (default 6) and **Lore characters a reply** (default 5,000). Entries named in the newest message go first, then those with the most names in the recent messages. A pack's `loreNote` is sent only when one of its entries is.
- `text` is up to 1,200 characters; a pack holds up to 600 entries. Keep entries to well-established facts.
- They are sent under `[Reference]`, marked as accurate, with the note that a character knows only what the story says they know, plus the pack's `loreNote`. Who in a story is a fan belongs in the campaign.
- Lore works in any narration or switchable pack; a pack with only lore needs no options or rules.

### Answering the player's message (`attempts`)

A narration pack with `"attempts": true` makes the engine read the player's newest message as attempts (`src/attempts.js`): acts from any switched-on pack's catalog, other characters' stances by their words (`stance.set` with `words`), money handed over, knowing something, agreeing to something, and anything else the message has another character do. Each attempt gets the other character's answer from `willingness` in `src/state/stances.js`, and the lines go after the player's message. An act they turn down is not narrated as happening. The pack's options with these ids steer it:

| Option id | Kind | Values |
|---|---|---|
| `say` | choice | `character` (their own way), `gentle`, `direct` |
| `maybe` | choice | `moment` (a maybe can become a yes on their terms), `talk` (only by talking it over: conditions become not now), `never` (anything short of yes is no) |
| `general` | toggle | the "everything written for others is a hope" line |

Lasting effects of pushing come from the tracker's `push.record`; say in `extractionNotes` when to send it. See `packs/build-own-choices.mjs`.

### Acts, positions and modifiers

A narration pack can carry a catalog of sex acts, positions and modifiers (places and props). While the pack is on, the tracker records what two people are doing with `act.set`, naming entries by id, label or one of their `words`. The engine looks the names up in the catalog, checks that the bodies fit, and sets the contact and both people's poses. The reply's scene note then says, for example: "Right now: Sam (penetrating) and Robin (receiving): Vaginal sex, Cowgirl; On the couch." It adds each entry's `narrate` text after that.

```json
"acts": [
  { "id": "blowjob", "label": "Blowjob", "family": "oral", "contact": "oral", "needs": { "b": ["penis"] },
    "words": ["sucking off"], "narrate": "{a} works {b} with lips and tongue…", "when": { "option": { "oral": true } } }
],
"positions": [
  { "id": "reverse-cowgirl", "label": "Reverse cowgirl", "fits": ["penetration"],
    "a": { "pose": "lying down" }, "b": { "pose": "straddling", "facing": "away" },
    "narrate": "{b} faces {a}'s feet; {a} sees {b}'s back and ass and where they are joined; {b} sets the pace." }
],
"mods": [ { "id": "strap-on", "label": "Strap-on", "gives": "penis" }, { "id": "couch", "label": "On the couch" } ]
```

- **Roles:** `a` is the one penetrating (with a strap-on too), using the mouth or using the hands; `b` receives. Roles follow bodies, not genders. In `rub` and `watch` acts, both are equal.
- **`family`** is one of `penetration`, `oral`, `hands`, `rub`, `breasts`, `mutual` (both do the same to each other: sixty-nine, mutual masturbation) or `watch` (a touches themselves, b watches). A position's `fits` lists the families it works for; the tracker's position is dropped when it does not fit the act. Stages: an act of the `hands` family is foreplay, and every other family is sex.
- **`contact`** is the engine contact kind the act sets (`intercourse`, `oral`, `hand-penis`, `touch`, …), so fluids, touch and undressing work as before.
- **`needs`** lists the parts each role must have: `penis`, `vulva` or `breasts`. What a body has comes from `anatomy.set`, else from body measurements (penis sizes, bust) and body facts. A part counts as missing only when anatomy was set by hand, or when the other kind of genitals is known; knowing someone has breasts says nothing about the rest, and when nothing is known, nothing is refused. When only the other way round fits, the roles swap. A modifier with `"gives": "penis"` does for role `a`.
- **Positions** set each role's `pose` and `facing` (the same values as `pos.set`), with the two touching.
- **`narrate`** (up to 800 characters) may use `{a}` and `{b}` for first names, and `{{opt.<id>}}`. An entry's `when` (pack options) decides whether its narration is sent; the act is still recorded either way.
- **The player's message:** an act, position or modifier it names (by id, label or `words`; the longest phrase wins) shapes the reply that answers it: "Now (the player's message): …". A position alone goes on with the act they are in. Questions, negated phrases, a modifier alone, and a position while nothing intimate is going on (no kiss or sexual contact, nobody at arousal 50+) count for nothing. So give `words` that only mean sex ("rides me", not "ride").
- The tracker is told the catalog's ids. An `act.set` stores the entries it used, so replays need no pack. An act that no switched-on pack has is refused.

## Testing a pack

Write a test with a tiny made-up campaign (never real story content). The included `tests/kitchen.test.js` and `tests/fitness.test.js` are good templates:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { applyOp } from '../src/state/ops.js';
import { buildBase } from '../src/campaign.js';
import { gearLines, taskLines } from '../src/state/gear.js';

const pack = JSON.parse(fs.readFileSync(new URL('../packs/my-pack.pack.json', import.meta.url), 'utf8'));
const M = { src: 'model', limits: { maxAdvanceMinutes: 1e9 } };
const base = () => buildBase({ format: 'continuum-next/campaign@1', id: 't', title: 'T', version: '1.0.0', packs: [pack],
    start: { time: '2026-10-05T09:00:00', ops: [ { op: 'place.add', name: 'Home', kind: 'room' },
        { op: 'char.add', name: 'Robin Hale', location: 'Home' }, { op: 'scene.set', location: 'Home' } /* fit items here */ ] } });

test('wears out and says so', () => {
    const s = base();
    assert.ok(applyOp(s, { op: 'clock.advance', minutes: 30 * 1440 }, M).ok);
    assert.match(gearLines(s, 'the thing').join('\n'), /what the story should notice/);
});
```

Test at least:
- the readings over time
- one job's effect on stats and meters
- that the trigger words fire on the topic and not on everyday sentences

## Checklist

- [ ] No people, places or story names in the pack. Those belong to the campaign.
- [ ] Every number has a plausible source, noted in a comment in the build script.
- [ ] Symptoms, failures and job outcomes read as things the story can show.
- [ ] Trigger words are specific phrases, tested against everyday sentences.
- [ ] `extractionNotes` say which op to send for each event and which not to send.
- [ ] Tests pass: `npm test`.
- [ ] `version` raised; a line in CHANGELOG.md; the pack added to the table in the README.
