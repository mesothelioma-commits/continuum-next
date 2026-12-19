# Building with an AI assistant

Continuum Next was written almost entirely by an AI model (Claude, in Claude Code), directed and play-tested by a person. It is designed to be extended the same way. This guide is for two readers:

- **You**, asking an assistant to make a pack, a campaign or an engine module. [Prompts you can use](#prompts-you-can-use) are below.
- **The assistant** doing the work. It should read [The assistant's rules](#the-assistants-rules) and the guide for the kind of work. Coding agents also read [AGENTS.md](../AGENTS.md) automatically.

- [Which kind of work?](#which-kind-of-work)
- [Prompts you can use](#prompts-you-can-use)
- [The assistant's rules](#the-assistants-rules)
- [Verification before handing back](#verification-before-handing-back)
- [Mistakes AI authors make here](#mistakes-ai-authors-make-here)
- [Working with an assistant that can't run code](#working-with-an-assistant-that-cant-run-code)

## Which kind of work?

| You want | Make a | Needs code? | Guide |
|---|---|---|---|
| A new kind of equipment, recipe, workout, hobby, job with outcomes | **Pack** | No: JSON, usually built by a small script | [PACK-AUTHORING.md](PACK-AUTHORING.md) |
| A story setup: people, places, money, rules, buttons | **Campaign** | No: JSON | [CAMPAIGN-AUTHORING.md](CAMPAIGN-AUTHORING.md) |
| A shared city or setting for several stories | **World** | No: JSON | [CAMPAIGN-AUTHORING.md § Worlds](CAMPAIGN-AUTHORING.md#worlds-one-setting-many-campaigns) |
| Something the engine can't track yet | **Engine module** | Yes: JavaScript in `src/state/` | [EXTENDING-THE-ENGINE.md](EXTENDING-THE-ENGINE.md) |

Always try a pack or campaign first. Most ideas fit existing ops; [OPS-REFERENCE.md](OPS-REFERENCE.md) lists all of them.

## Prompts you can use

Give the assistant this repository, either as a checkout or by attaching the docs and the relevant files. Then use or adapt these prompts.

### A new pack

> Read `docs/PACK-AUTHORING.md` and the existing packs in `packs/`, especially `build-kitchen-garden.mjs` and `build-fitness-outdoors.mjs`. Write a new pack, **`<id>`**, for **`<topic, e.g. "a home aquarium: tank, filter, heater, fish that need feeding, water changes">`**.
>
> - Use `build-<id>.mjs` to generate `packs/<id>.pack.json`.
> - Base lives, intervals and prices on ordinary real-world guidance, and cite the source of each number in a comment.
> - Name no people or places.
> - Write trigger words as specific phrases, and test that everyday sentences don't trigger them.
> - Add `tests/<id>.test.js` with a tiny made-up campaign, covering readings over time, at least two jobs, and the trigger words.
> - Run `npm test` and `node tools/release-check.mjs`. Add the pack to the README table and a CHANGELOG line.
> - Tell me which numbers are guesses.

### A campaign

> Read `docs/CAMPAIGN-AUTHORING.md` and `examples/tavern-night.continuum.json`. Write a campaign file for this setup: **`<who, where, when, the situation, what the player character is>`**.
>
> - Start the clock at **`<date and time>`**.
> - Include the places, characters with appearances and clothing, money and debts, open threads, and the facts each person knows.
> - Include **`<packs to use>`** and fit the items the story establishes.
> - Add rules for anything that must always or never happen: **`<e.g. "the landlord refuses any extension">`**.
> - Mark every detail you invented, as opposed to taking from my description. Don't fill in anything I left open. List it as an open question instead.
> - Check it builds: `node -e` with `checkCampaign` and `buildBase` from `src/campaign.js`, with no problems reported.

### An engine module

> Read `docs/ARCHITECTURE.md`, `docs/EXTENDING-THE-ENGINE.md` and `AGENTS.md`. Add engine support for **`<feature>`** in a new module `src/state/<module>.js`.
>
> - Follow the recipe's nine steps.
> - Keep the module pure, and refuse model-sent ops that define the world.
> - Write the prompt lines so the story model knows what it means now, and stays quiet when nothing matters.
> - Add tests, regenerate `docs/OPS-REFERENCE.md`, update the docs and CHANGELOG, raise the version, and run `node tools/release-check.mjs`.
> - Explain any change to existing behaviour.

### Fixing what happened in a chat

> Here is the Prompt tab output and the Review queue from a chat where **`<what went wrong>`**. Find whether the state was wrong, the tracker missed or misreported it, or the prompt didn't tell the story model clearly enough. Fix the cause in the engine, pack or campaign, not just this chat. Add a test that would have caught it.

## The assistant's rules

These hold for every kind of work in this repository.

1. **Read before writing.** Read the guide for the kind of work and at least one existing example of the same kind, then check the ops you plan to use in [OPS-REFERENCE.md](OPS-REFERENCE.md). Never invent an op or a field. `applyOp` refuses unknown ops, and unknown fields are silently ignored.
2. **Content is data; the engine has no content.** Packs name no people or places. Campaigns contain no code. Engine code and tests use made-up names, by convention "Robin Hale", "Sam Carter", "Harbor View" and "Harbor Gym".
3. **The model proposes; code decides.** New ops validate every field before changing anything, and fail with a message that says what is valid. Ops that define the world refuse `src === 'model'`.
4. **Deterministic.** No `Math.random()` and no wall-clock time in the engine. Uncertain outcomes hash stable inputs, so replays match exactly. Card deals in `games.js` are the one exception, and they store their result in the op.
5. **Don't fill unknowns.** If the person's material leaves something open, leave it open and say so. Label your defaults as defaults, in a comment in a build script or a `note` field in a campaign.
6. **Write for the story model.** Prompt text is short, concrete and physical, says what something means now, and leaves room for the characters to choose. See [Prompt-writing guidance](EXTENDING-THE-ENGINE.md#prompt-writing-guidance-for-new-features).
7. **Test it.** Every pack and module gets a test file. Every bug fix gets a test that fails without the fix.
8. **Keep the docs true.** Update the guide that covers what you changed. Regenerate `docs/OPS-REFERENCE.md` with `node tools/gen-ops-reference.mjs` whenever ops or their fields change. Add a CHANGELOG entry.
9. **Report honestly.** Say what you tested and what you didn't, which numbers are guesses, and anything you were unsure about. If a check fails, say so; never claim a passing run you didn't see.

## Verification before handing back

Run these and read the output:

```bash
npm test                          # all tests pass
node tools/gen-ops-reference.mjs  # if ops or fields changed
node tools/release-check.mjs      # private-word scan, tests, regression (if present); says "Ready to publish"
```

For a pack or campaign, also build it once and look at what the story model would see:

```bash
node --input-type=module -e "
import fs from 'fs';
import { buildBase, checkCampaign } from './src/campaign.js';
import { renderPrompt } from './src/render.js';
const c = JSON.parse(fs.readFileSync('path/to/campaign.json', 'utf8'));
console.log(checkCampaign(c));
console.log(renderPrompt(buildBase(c), { budget: 20000, recentText: 'words that should trigger your pack' }).text);
"
```

Read that prompt as the story model would. Is everything true? Does anything important say what it means now? Is anything printed that doesn't matter?

## Mistakes AI authors make here

These all happened while building this project, and each one shipped before it was caught:

| Mistake | What happened | Avoid it by |
|---|---|---|
| Everyday trigger words | "split", "run" and "lift" made the fitness pack fire on "split the rent", "run out of milk" and "lift her bag" | Use specific phrases; test against ordinary sentences |
| Keys built from answers | A converter keyed 300 profile facts by their values ("favorite", "high", "essential"), so dozens fired on any line and the useful facts were crowded out | Key a fact by its topic; check the most common keys in the build output |
| A passive prompt line | Habits were tracked for weeks but never came up in stories | Say when and where it is due and what the person would normally do |
| Stating the wrong status | A sentence said an event was "due" when it was still "pending", so a rule never fired | Check status values in the code; test the rule at the starting time |
| Duplicating existing data | A new "lifting" habit duplicated an existing "moderate weights" one | Search the campaign for what already exists before adding |
| A short search taken as absence | A cut-off search line hid "he enjoys cooking and grilling" in a character sheet, and the AI wrongly said the setting never mentions grilling | Read whole lines and sections before stating that something is absent |
| A side effect leaking into the prompt | Skills created by a new op were not marked hidden, so a skill list appeared in every prompt | Render the prompt after a change and read it |
| A claim without a check | "Applies to existing chats" was claimed before anyone tested it | Test "Update rules and buttons" with a chat built from the previous version |

## Working with an assistant that can't run code

A chat assistant without a terminal can still write packs and campaigns. Then:
- Give it this guide, the relevant authoring guide, [OPS-REFERENCE.md](OPS-REFERENCE.md) and one existing pack or campaign as an example.
- Ask for the JSON (or build script) **and** a list of the numbers it guessed.
- Import the result with **Setup → Import campaign or world file…**. The import builds the file and reports the reason if it fails.
- Then open the campaign in the **Author** tab and press **Check**, which builds the opening world and lists any problems. Paste errors back to the assistant until both are clean.
- Play a few messages and look at the **Prompt** tab to see what the story model receives.
