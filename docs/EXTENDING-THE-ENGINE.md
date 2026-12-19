# Extending the engine

Use this guide when a pack or campaign can't express what you need, and the engine itself must learn something new. Typical cases are a new kind of thing to track, a new rule of time, or a new block in the prompt. Read [ARCHITECTURE.md](ARCHITECTURE.md) first.

Before writing a module, check that a pack can't already do it with existing ops. Gear stats with `perDay`, parts, skilled jobs with `effects` and `consumes`, meters with bands, timers, habits and campaign rules cover a great deal. [PACK-AUTHORING.md](PACK-AUTHORING.md) shows how.

## A worked example

The fitness pack needed skilled jobs to cost energy, build soreness, count toward habits and wear the doer's own shoes. That took four small engine changes, in the order below. You can follow the same order for any module:

| Step | Where | What changed |
|---|---|---|
| Fields on the op | `src/state/gear.js`, `task.define` | Accept `effects`, `botchedEffects`, `habit`, `wear` |
| Behaviour | `src/state/gear.js`, `task.do` | Apply meter changes, mark the habit done, wear the item |
| Tests | `tests/fitness.test.js` | A tiny campaign; assert meters, habit log and wear |
| Docs | `CHANGELOG.md`, `docs/PACK-AUTHORING.md`, regenerated `docs/OPS-REFERENCE.md` | Describe the new fields |

## Recipe: a new module

Suppose you add **plants that need repotting**, or **pets that need feeding**, or **a lease with a renewal date**: something with its own state, its own ops and its own prompt lines.

### 1. State and ops (`src/state/<module>.js`)

```js
// Pets: who owns which animal, when it was last fed and walked.
import { charId, fail, lookup } from './model.js';
import { diffMinutes } from '../clock.js';

/** { name, kind, owner, fedEveryHours? } — campaign or hand only */
function petAdd(s, op, ctx) {
    if (ctx.src === 'model') fail('Pets come from the campaign or by hand');
    const name = String(op.name ?? '').trim() || fail('Missing name');
    const owner = charId(s, op.owner);                              // throws on an unknown person
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    (s.pets ??= {})[id] = { id, name, kind: String(op.kind ?? 'dog'), owner, fedEveryHours: Number(op.fedEveryHours ?? 12), fedAt: s.clock.now };
    return id;
}
/** { pet } — the story shows someone feeding it */
function petFeed(s, op) {
    const id = lookup(s.pets ?? {}, op.pet) ?? fail(`Unknown pet "${op.pet}"`);  // validate first…
    s.pets[id].fedAt = s.clock.now;                                               // …then change
}
export const PET_OPS = { 'pet.add': petAdd, 'pet.feed': petFeed };
export const PET_MODEL_OPS = ['pet.feed'];

/** Prompt lines: only what matters now. */
export function petLines(s) {
    return Object.values(s.pets ?? {}).flatMap(p => {
        const h = diffMinutes(p.fedAt, s.clock.now) / 60;
        return h >= p.fedEveryHours ? [`- ${p.name} hasn't been fed for ${Math.round(h)} hours and is pestering for food`] : [];
    });
}
```

Rules for ops:
- **Validate everything before changing anything.** `applyOp` does not roll back.
- Refuse the model (`ctx.src === 'model'`) for anything that defines the world. The model should only report what happens in the story.
- Look names up with `lookup`, `charId` or `itemId`, which accept names, first names and ids. Fail with a message that says what *is* valid: `Unknown job "x" (one of: a, b, c)`.
- Keep text short and physical. It ends up in prompts.
- No `Math.random()`. If something is uncertain, hash stable inputs, as `rnd()` in `gear.js` does.
- Never import from `src/ui/`, `src/store.js` or anything that touches SillyTavern.

### 2. Register the ops (`src/state/ops.js`)

```js
import { PET_MODEL_OPS, PET_OPS } from './pets.js';
// in MODEL_OPS:   ...PET_MODEL_OPS,
// after the table: Object.assign(OPS, …, PET_OPS);
```

If your ops need other ops (paying money, moving items), follow the pattern of `LIFE_OPS` or `bindGearOps`: receive `OPS` instead of importing it, which avoids an import cycle.

If time should change your state, add a deterministic step to `tick()` in `ops.js`.

### 3. The empty state (`src/state/model.js`)

If you add a top-level key (`s.pets`), give it a default in the state shape, and use `??=` when you write it. Older chats don't have it yet.

### 4. Teach the tracker (`src/extract.js`)

- Add a one-line format for each model op to `OP_GUIDE`, in the style of its neighbours:
  `{"op":"pet.feed","pet":"name"}   someone feeds a pet in the story`
- In `compactState`, add a short line listing what the tracker may refer to, such as the pets by name.
- If the model tends to get something wrong, add one line to `RULES`. Keep it specific.

### 5. Show it to the story model (`src/render.js`)

```js
import { petLines } from './state/pets.js';
// in sections():
add(2, 'Pets', petLines(s));
```

The priority is 0 for never dropped, 1 for important now, and higher numbers for nice to have. Return no lines when nothing matters. Empty sections are skipped, and a quiet prompt is a better prompt.

### 6. Let people see and edit it (`src/ui/panel.js`)

Add a block to the tab where it belongs, as `gearBlock` and `taskBlock` do. Every button calls `commit({ op: … })`, so hand edits are ops too and replay like everything else. Escape all text with `esc()`.

### 7. Existing chats (`src/store.js`, `refreshCampaign`)

If campaigns can define your new things, decide what **Update rules and buttons** brings into a chat that started earlier. The usual policy is to add what the chat lacks and keep what it has.

### 8. Tests (`tests/<module>.test.js`)

Build a tiny campaign with made-up names. "Robin Hale" and "Sam Carter" are the convention. Assert on:
- the op's effect on state, including that a bad op is refused and changes nothing
- the prompt lines, using `renderPrompt(s, { budget: 20000, recentText: '' }).text`
- time passing, if your module ticks
- that `MODEL_OPS` contains exactly the ops the model should send

### 9. Documentation and release

- `node tools/gen-ops-reference.mjs` regenerates [OPS-REFERENCE.md](OPS-REFERENCE.md).
- Add worked examples to [CAMPAIGN-AUTHORING.md](CAMPAIGN-AUTHORING.md) for campaign-facing ops, and to [PACK-AUTHORING.md](PACK-AUTHORING.md) for pack-facing fields.
- Add a CHANGELOG entry under a new version, and raise `version` in `manifest.json`.
- Run `node tools/release-check.mjs`. It runs the tests, scans for private words and replays the regression chats when they exist.

## Prompt-writing guidance for new features

What the engine sends to the AI decides whether a feature works in play. Habits are an example: they were tracked correctly for weeks but never came up in stories. The prompt only said "gym 0 of 5 this week. Habits, not obligations." The fix was to say *when* it is time, *where*, and what the person would normally do.

- **Say what it means now, not what it is.** Write "It is the usual time for Robin's yoga; she would normally go or bring it up", not "yoga: 5/week".
- **Give the reason to act and the freedom not to.** For example: "unless something more pressing is happening; skipping it is a choice with a reason."
- **Show readings as the senses would.** Write "the brakes squeal at every stop", not "brakes 92% worn".
- **Mark fixed outcomes as author-only** when characters mustn't know them yet. For example: "Fixed outcome, for the author only (do not hint at it before the call)".
- **Stay quiet when nothing matters.** A section that always prints gets ignored.
