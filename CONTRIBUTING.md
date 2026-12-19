# Contributing

Thanks for helping. A few ground rules keep the engine dependable:

- **State changes are ops.** Every change, whether from the tracker, a button, a campaign or a hand edit, is an op validated in `src/state/`. New features add ops; they never write state directly from the UI.
- **Pure modules stay pure.** `src/state/`, `src/clock.js`, `src/render.js`, `src/extract.js`, `src/campaign.js`, `src/author.js`, `src/director.js` and `src/handoff.js` must not touch SillyTavern or the DOM, so they can be tested with Node.
- **No campaign content in the engine.** Names, places and story rules belong in campaign files. Tests use small made-up worlds.
- **The model proposes, code decides.** Anything the model sends that can't be validated goes to the Review queue rather than being guessed.
- **Campaigns are data.** A campaign file never contains code.

Before sending a change:

```bash
npm test
node tools/release-check.mjs   # what would be published, private-word scan, tests
```

Add a line to CHANGELOG.md for anything a user would notice.

## AI-generated code and AI contributions

This project is AI-generated. Most of it was written by Anthropic's Claude in Claude Code, directed and play-tested by a person. AI-assisted contributions are welcome on the same terms as any other:

- Agents should follow [AGENTS.md](AGENTS.md). People directing an assistant can start from the prompts in [docs/AI-AUTHORING.md](docs/AI-AUTHORING.md).
- Say in the pull request which parts an AI wrote and which commands were actually run, with their results.
- A pull request needs passing tests and a clean `node tools/release-check.mjs`, whoever or whatever wrote it.
- Never include real people, private chats or story content you don't have the right to share, in code, tests, packs or examples.

## Documentation

- Users: [docs/USER-GUIDE.md](docs/USER-GUIDE.md)
- Content: [docs/CAMPAIGN-AUTHORING.md](docs/CAMPAIGN-AUTHORING.md), [docs/PACK-AUTHORING.md](docs/PACK-AUTHORING.md)
- Engine: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/EXTENDING-THE-ENGINE.md](docs/EXTENDING-THE-ENGINE.md), [docs/OPS-REFERENCE.md](docs/OPS-REFERENCE.md). Regenerate the last one with `node tools/gen-ops-reference.mjs`.
