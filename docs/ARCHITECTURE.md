# Architecture

How Continuum Next works inside: the data model, the path of a change from the AI's reply to the prompt, and where each piece of code lives. Read this before changing the engine; read [EXTENDING-THE-ENGINE.md](EXTENDING-THE-ENGINE.md) for a step-by-step recipe.

- [Principles](#principles)
- [The two layers](#the-two-layers)
- [State is derived](#state-is-derived)
- [Ops](#ops)
- [Time passing: tick](#time-passing-tick)
- [After each message: passes and rules](#after-each-message-passes-and-rules)
- [Tracking: from reply to ops](#tracking-from-reply-to-ops)
- [Rendering: from state to prompt](#rendering-from-state-to-prompt)
- [Campaigns, worlds, packs and the library](#campaigns-worlds-packs-and-the-library)
- [Updating a chat to a new campaign version](#updating-a-chat-to-a-new-campaign-version)
- [Determinism](#determinism)
- [Background writers](#background-writers)
- [File map](#file-map)

## Principles

1. **Every change is an op.** Nothing writes state directly: not the UI, not the tracker, not a campaign. An op is validated, then applied.
2. **The model proposes; code decides.** The AI suggests ops. Code checks them against the current state and refuses anything impossible, sending it to the Review queue.
3. **State is derived from the chat.** It is never saved as a whole; it is rebuilt from the starting state plus the ops attached to the messages currently in the chat.
4. **Outcomes are settled by code, not by the story model.** Skilled jobs, audience waves, part failures and card games use seeded randomness, so the AI narrates results instead of choosing them, and a replay gives the same answer.
5. **Content is data.** Campaigns, worlds and packs are JSON. The engine contains no story content.

## The two layers

| Layer | Files | Rule |
|---|---|---|
| **Pure engine** | `src/state/*`, `src/clock.js`, `src/render.js`, `src/extract.js`, `src/campaign.js`, `src/cast.js`, `src/rules.js`, `src/packs.js`, `src/attempts.js`, `src/author.js`, `src/director.js`, `src/handoff.js`, `src/actions.js`, `src/dates.js`, `src/dashboard.js` | No SillyTavern, no DOM, no network. Runs in Node for the tests. |
| **Host glue** | `src/host.js` (the only door to the host: SillyTavern today, the Continuum app later; see [HOST.md](HOST.md)), `index.js`, `src/store.js`, `src/tracker.js`, `src/inject.js`, `src/model.js`, `src/library.js`, `src/worldsync.js`, `src/chapters.js`, `src/continue.js`, `src/turnprep.js`, `src/fanwriter.js`, `src/newswriter.js`, `src/health.js`, `src/style.js`, `src/ui/*` | Reads and writes chat metadata, calls models, draws the panel. |

Keep new logic in the pure layer whenever possible. It can then be tested with `node --test`.

## State is derived

Per chat, SillyTavern's chat metadata holds one record under the key `continuumNext`:

```
chatMetadata.continuumNext = {
  enabled, campaign: { id, title, version, actions, extractionNotes, promptNotes, style },
  base,            // the starting state (the campaign built once, then updated by "Update rules and buttons")
  turns: {         // ops per message, keyed by a hash of the message content
    "<messageKey>": { tracked: true, ops: [ {op…, src:'model'|'user'|'action'} ], rejectedCount }
  },
  review: [ … ],   // ops the tracker proposed that failed validation
  usage, chapters, lastExtraction, …
}
```

`derive(base, chat, turns)` in `src/state/history.js` replays the chat:

```
state = clone(base)
for each message in the chat (skipping system and picture messages):
    for each op in turns[messageKey(message)]:
        applyOp(state, op)
    after-message passes (physical, knowledge, camera) and campaign rules
```

Because ops are keyed by **message content**:
- a swipe shows a different message, which has different ops
- an edit changes the key, so the message is re-tracked
- deleting a message removes its ops
- a branch copies the metadata

Replays are cached as snapshots every 50 messages plus the last two. Each snapshot is fingerprinted by everything before it, so only what changed is replayed. A 600-message chat replays in under a second; a new reply replays one message.

## Ops

An op is `{ "op": "family.verb", …fields }`. All ops live in one table, `OPS` in `src/state/ops.js`. Modules contribute their own families: `GEAR_OPS`, `LIFE_OPS`, `TASK_OPS` and so on are merged into it at load time.

```js
applyOp(state, op, { src, limits })   // → { ok: true, id } or { ok: false, reason }
```

- `src` is who sent it: `'campaign'`, `'user'` (hand edits and buttons), `'model'` (the tracker) or `'action'`.
- An op whose name is not in `MODEL_OPS` is refused when `src === 'model'`. Many ops also refuse the model inside their own code, for example "Skill levels are set by the campaign or by hand".
- An op that throws (`fail('…')`) returns `{ ok: false, reason }`. **`applyOp` does not roll back**: an op must finish every check before it changes anything, so a refused op leaves the state as it was. The tracker also tries each op on a scratch copy first.
- `limits.maxAdvanceMinutes` caps how far the tracker may move the clock in one go (the user's setting, 1440 by default).

[OPS-REFERENCE.md](OPS-REFERENCE.md) lists all ops with their fields, generated from the code.

## Time passing: tick

`clock.advance` and `clock.set` call `tick(state, from, to)`. It runs, in order:

- meter decay toward each meter's rest value, except while contact holds it
- schedule events falling due
- platform payouts
- marks wearing off
- contacts ending
- recurring bills
- deliveries arriving
- drives growing
- audience waves
- businesses
- payroll
- city life (residents and venues moving on)
- off-screen upkeep (people eat and use the bathroom between scenes)
- gear aging: days-based wear, stat drift, always-on hours, skill rust
- putting down cups and food someone was holding

A new time-based system adds its step to `tick`. It must be deterministic: the same `from`, `to` and state always give the same result.

## After each message: passes and rules

After a message's ops, `derive` runs:

- `physicalPass`: contact, positions, what each person can see, first sights
- `knowledgePass`: beliefs, last-seen places
- `cameraPass`: who is in a running camera's frame
- `runRules` (`src/rules.js`): the campaign's data-only rules

A rule is `{ id, title, when: <condition>, then?: [ops], note?: "text" }`:
- `then` runs once each time the condition turns true. It is undone automatically when its cause is swiped away, because rules re-run on every replay.
- `note` is sent to the AI for as long as the condition is true, in the prompt's "Current conditions" block.

Conditions test meters, the clock, events, threads, debts, accounts, projects, outlets, deals, facts and character positions. Campaigns use rules for story constraints, such as "this call has a fixed outcome" or "any name they agree on is available".

## Tracking: from reply to ops

`src/tracker.js`, `track(index)`, after each AI reply:

1. **Build the prompt.** `buildExtractionPrompt(stateBefore, exchange)` in `src/extract.js` lists the current state the tracker needs (people, items, meters, jobs, timers…), the allowed ops with one-line formats, and the rules for using them. It also includes the campaign's and packs' `extractionNotes` and the ops action buttons already recorded for the player's message.
2. **Call the model.** `callModel` in `src/model.js` uses the story model, or a separate tracking profile from the Connection Manager, falling back to the story model.
3. **Parse:** `parseOps` reads a JSON array out of the answer.
4. **Screen:** `screen()` drops duplicates and resolves loose references, such as a scene place named "kitchen / living room". It also adds safety-net ops, such as a first kiss the model forgot to record as a milestone.
5. **Guards:**
   - `sendGuard` keeps a reply to a fan as a draft when nobody in the text actually sends it.
   - `skipSync` and `morningSync` correct the clock when the player wrote a time skip or the reply says it's morning.
6. **Try each op** on a scratch copy of the state before the message. Successes are recorded on the message's turn. Failures go to `review` with the reason.
7. **Save** the metadata and invalidate the derived state.

The tracker never sees its own earlier mistakes as fact. Refused ops stay out of the state until a person accepts them in the Review tab.

## Rendering: from state to prompt

`renderPrompt(state, { budget, recentText, latestText })` in `src/render.js`:

1. `sections()` builds labelled sections. Each section has a **priority** (0 = never dropped, such as time and place) and lines.
2. Lines are ranked by `relevance()` to the recent messages, who is present and where the scene is. A shared word counts by how rare it is across the story's facts and memories (`rarityOf`), and words in the newest message count 1.5×. Keyed facts fire only on useful keys: `usefulKeys()` ignores generic words and any key carried by more than 4% of keyed facts. A fact whose keys hit gets a bonus.
3. The 12 most relevant facts form "Established facts" (priority 2); the rest are "More facts" (priority 4). Facts known only to the one AI-played character are marked `*`, explained once in a key line; facts everyone present knows carry no label.
4. `pack()` fits everything into the budget, one priority level at a time from the lowest: it trims that level's lists to their three most relevant lines, and at levels 3 and below then drops its sections whole, before touching anything more important. A last pass trims the remaining levels to one line and drops sections, never priority 0.

`src/inject.js` puts the result in SillyTavern's extension prompt slot `continuum-next`, followed by the reply-style rules and voice sheets. `continuum-next-style` (after the player's message by default) holds only the scene focus note and the closing turn: the player's latest message quoted and the reply length. A small model weighs the last lines most, so nothing else goes there. The budget is 15% of the model's context by default, between 2,000 and 16,000 characters.

Some blocks appear only when relevant. Gear readings, skilled jobs and timers show when the conversation is about them. A routine shows when it's the usual time or someone is falling behind. "Where they stand" shows when both people in a relationship are present.

## Campaigns, worlds, packs and the library

| Format | `format` value | What it is |
|---|---|---|
| Campaign | `continuum-next/campaign@1` | Starting ops, rules, action buttons, notes, style; may name a world and include packs |
| World | `continuum-next/world@1` | A shared setting: places, residents, prices, calendar, climate, map |
| Pack | `continuum-next/pack@1` | Reusable definitions (gear, jobs, meters) without people or places |
| Bundle | `continuum-next/bundle@1` | A world and a campaign in one file, for sharing |

`composeCampaign(campaign, world)` puts the world's ops before the campaign's. `withPacks` then puts each pack's ops first. `buildBase` runs the result into a fresh state.

The library (`src/library.js`) keeps campaigns and worlds in the browser's IndexedDB and syncs them with a shared folder on the SillyTavern server (`user/files/continuum-library.json` plus one file per item). The newer version wins. It syncs when the page loads, and again right before a chat starts a campaign or updates to a newer one.

## Updating a chat to a new campaign version

`refreshCampaign(campaign)` in `src/store.js` runs when the user presses **Update rules and buttons**. It brings a chat's **base** up to date without touching anything played:

- Rules, actions, notes, style, gear profiles, jobs, the map and voice sheets follow the campaign.
- New places, residents, outlets, meters, habits, geared items and skills are added. Existing values stay.
- Habit days, hours and places follow the campaign.
- The campaign's `corrections` (`[{ from, to }]` exact text pairs) reword starting limits, facts and character notes that an older version wrote.

Anything a player changed during play is an op on a message, so it still applies on top of the updated base.

## Determinism

Randomness comes from a hash of stable inputs, never from `Math.random()` in the engine:

- **Skilled jobs:** the result of a person's next try is `hash(job | person | tries so far)` compared with the odds, so it is known before they try. The AI is shown it.
- **Part failures:** hashed on item, part, use and time.
- **Audience waves, fans and city life:** seeded the same way.
- **Card games** are the one exception. A deal draws real randomness (crypto) once, when the player presses the button, and the dealt cards are stored in the op. A replay reads the stored deal, so it still matches.

The tests and the regression check depend on this. Replaying a recorded chat must give byte-identical prompts.

## Background writers

After tracking, optional quiet calls write prose the simulation has already decided on:
- `src/fanwriter.js`: fan comments and messages from their gists, and auto-replies to comments in the creators' voices
- `src/newswriter.js`: local news articles from headlines
- `src/chapters.js`: story-so-far summaries before messages leave the context

They never decide outcomes; they only put decided things into words.

## File map

### Pure engine (`src/state/`)

| File | Holds |
|---|---|
| `ops.js` | The op table, `applyOp`, `MODEL_OPS`, `tick`, and the core ops for clock, places, characters, items, meters, money, relationships, facts, story, agreements and productions |
| `model.js` | The empty state shape and name lookups (`lookup`, `charId`, `itemId`, `fail`) |
| `history.js` | `derive`, message keys, snapshots |
| `gear.js` | Gear profiles, parts, stats and drift, skills and rust, skilled jobs, timers, travel |
| `life.js` | Opening hours, bills, deliveries, texts, habits and routine cues |
| `physical.js` | Measurements, positions, contact, coverage, sight, light |
| `acts.js` | Sex acts and positions from narration packs' catalogs: act.set, act.end, anatomy |
| `permits.js` | Standing go-aheads: something one person may do without asking; brought up when left unused |
| `stances.js` | How someone feels about doing something, how willing they are right now (`willingness`), stance shifts, and pushing past a no |
| `knowledge.js` | Beliefs, outdated facts, last seen |
| `bonds.js` | Relationship status track, firsts, drives |
| `body.js` | Marks, cycles, traits, macros |
| `fluids.js` | Body fluids with amounts |
| `production.js` | Outlets, projects, recording, releases, sales, payouts |
| `media.js` | Audience simulation, cameras, framing, privacy |
| `fans.js`, `fantext.js` | Comments, inbox, tips, requests, calls; model-written fan text and auto-reply prompts |
| `fanperson.js` | "Meet this fan": the prompt that drafts the person behind a fan handle, cleaning the draft, and the ops that bring them in |
| `marketing.js` | Promotion sites and ads |
| `business.js`, `services.js` | Businesses with loyalty tiers; services found across stories |
| `economy.js` | Venue offers, prices, jobs and shifts, payroll |
| `residents.js`, `citylife.js`, `cityops.js` | People of the world; the city moving on between scenes |
| `calendar.js`, `newstext.js` | City calendar, climate, news |
| `world.js` | Shared world history across stories |
| `voice.js` | Voice sheets and phrases to avoid |
| `games.js` | Card games dealt fairly by code |

### Pure engine (`src/`)

| File | Holds |
|---|---|
| `campaign.js` | Formats, `checkCampaign`, `composeCampaign`, `withPacks`, `buildBase` |
| `cast.js` | Lead roles, their versions, pairings and customizable fields: `checkCast`, `castFields`, `castCampaign` (fills placeholders and adds the picks as start ops) |
| `rules.js` | Rule conditions, `runRules`, `activeNotes` |
| `render.js` | Prompt sections, relevance, budget packing |
| `extract.js` | The tracker's prompt, parsing, screening and guards |
| `clock.js`, `dates.js` | Time arithmetic; dates written in the story |
| `actions.js` | Campaign action buttons |
| `author.js` | Turning a chat's world into a campaign |
| `director.js` | Image prompts from state |
| `handoff.js` | Carrying a story into a new chat |

### SillyTavern glue

| File | Holds |
|---|---|
| `index.js` | Entry point: events, slash command, interceptor |
| `src/store.js` | Chat metadata, settings, derive cache, `commitOps`, `refreshCampaign` |
| `src/tracker.js` | The tracking pipeline |
| `src/inject.js` | Prompt slots and context measurement |
| `src/model.js` | Model calls, tracking profile, usage and cost |
| `src/library.js`, `src/worldsync.js` | Campaign library; shared world history files |
| `src/chapters.js`, `src/continue.js` | Summaries; continuing in a new chat |
| `src/style.js` | Reply style presets and measurement |
| `src/tics.js` | Pet phrases a character repeats over their last 50 replies, one-word sentences included ("Right."), and gestures the narration keeps giving them over the last 30, and `untic`, which takes the one-word tics and gestures out of the copy of earlier replies the model reads (pure: text in, phrases out) |
| `src/timeskip.js` | v0.93: the minutes the player's newest message skips ("two hours later", an activity told as done), put on the clock before the reply by `src/turnprep.js` (pure: text in, minutes out) |
| `src/turnprep.js` | What happens before a story reply in any host: the skip goes on the clock (called by SillyTavern's generation interceptor and the app's play loop) |
| `src/fansend.js` | v0.98.4: words a character types out for the fan in focus become a draft (or are sent, when the reply shows them going out), and the player saying they send it sends the draft (pure) |
| `src/fanquote.js` | v0.98: fan quote check (a quote checked against what the fan wrote) and filing a comment answer under the fan the reply names (pure) |
| `src/repair.js` | v0.97: reply repair, swapping a slip's exact wrong words in a reply for the true ones; v0.98: the separate continuity check's prompt and answer (pure: text in, text out) |
| `src/agency.js` | v0.94: the line that keeps the player's character the player's, and the check of the last reply for moves the story wrote for them (pure: text in, lines out) |
| `src/weekday.js` | v0.94.1: the weekday a reply calls "today", checked against the story clock, and put right in the model's copy of earlier replies (pure: text in, text out) |
| `src/health.js` | Long-chat health checks |
| `src/ui/*` | The panel and its tabs, settings drawer, action bar, fan desk, pop-ups |
