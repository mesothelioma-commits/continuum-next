# Instructions for AI coding agents

This repository is an AI-generated SillyTavern extension, and AI agents are expected to keep working on it. Read this file first, then the guide for your task.

## What this is

Continuum Next tracks a roleplay's world state, such as time, places, people, items, money, knowledge, gear and habits. It feeds that state to the story model and validates the tracking model's proposed changes in code. Plain ES modules, no build step, no dependencies. Node 22.13+ for tests (the app uses the built-in node:sqlite).

## Where to start

| Task | Read |
|---|---|
| Any engine change | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), then [docs/EXTENDING-THE-ENGINE.md](docs/EXTENDING-THE-ENGINE.md) |
| A pack (gear, jobs, meters) | [docs/PACK-AUTHORING.md](docs/PACK-AUTHORING.md) and the `packs/build-*.mjs` scripts |
| A campaign or world | [docs/CAMPAIGN-AUTHORING.md](docs/CAMPAIGN-AUTHORING.md) and `examples/` |
| Any of the above, as an AI | [docs/AI-AUTHORING.md](docs/AI-AUTHORING.md): rules, verification, known mistakes |
| The exact fields of an op | [docs/OPS-REFERENCE.md](docs/OPS-REFERENCE.md), generated from the code |

## Commands

```bash
npm test                          # all unit tests; must pass
node tools/gen-ops-reference.mjs  # regenerate docs/OPS-REFERENCE.md after changing ops or their fields
node tools/release-check.mjs      # private-word scan + tests + regression replay; must say "Ready to publish"
```

## Hard rules

1. **Every state change is an op** validated in `src/state/`. Never write state from the UI, the tracker or a campaign directly.
2. **`applyOp` does not roll back.** An op finishes all its checks before it mutates anything.
3. **Pure modules stay pure.** `src/state/*`, `src/render.js`, `src/extract.js`, `src/campaign.js`, `src/rules.js`, `src/clock.js` and the others listed in ARCHITECTURE.md import nothing from SillyTavern, the DOM or `src/store.js`.
4. **The model proposes; code decides.** Only ops in `MODEL_OPS` may come from the tracker. Ops that define the world refuse `ctx.src === 'model'`.
5. **Deterministic engine.** No `Math.random()` and no `Date.now()` in `src/state/`. Hash stable inputs for uncertain outcomes. The one exception is `games.js`: a card deal draws real randomness once, when the player presses the button, and stores the dealt cards in the op, so replays still match.
6. **No story content in the engine.** Tests and docs use made-up names: "Robin Hale", "Sam Carter", "Harbor View", "Harbor Gym". Packs name no people or places. Lore packs about real fiction (a film series, a game) are kept outside this repository, like campaigns.
7. **Don't invent unknowns.** Leave what the source material leaves open, and label defaults as defaults.
8. **Keep docs and tests in step.** Every change gets a test. Every user-visible change gets a CHANGELOG line and a `manifest.json` version bump. Every op change gets a regenerated `docs/OPS-REFERENCE.md`.
9. **Report what you verified.** State which commands you ran and their results. Never claim a pass you did not see.

## Style

- Two-space JSON, four-space JS, single quotes, semicolons, ES modules.
- Comments explain *why*. A one-line header comment at the top of each file says what it holds.
- Text that reaches a prompt is short, concrete and physical, and says what a reading means now.
