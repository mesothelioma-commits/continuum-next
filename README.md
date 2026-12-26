# Continuum Next

> [!IMPORTANT]
> **This plugin is AI-generated.** Nearly all of its code, tests and documentation were written by an AI model (Anthropic's Claude, working in Claude Code), directed, play-tested and reviewed by a human. Read the code before you trust it with anything that matters, the same as any third-party extension. See [AI generation](#ai-generation) below.

> [!WARNING]
> **For adults.** Continuum Next is a general roleplay engine. It can also track intimate contact, arousal and consent for mature stories. Those features only act when a story uses them. No explicit story content ships with the plugin.

Continuum Next is a [SillyTavern](https://github.com/SillyTavern/SillyTavern) extension that keeps a roleplay's world consistent. It tracks:

- the in-story clock, weather and schedule
- places, and who and what is where
- clothing, objects and their wear
- needs and other meters
- money, debts and work
- relationships, and who knows what
- agreements and consent
- habits, skills, gear and much more

Before every AI reply it adds a compact, relevance-ranked summary of that state to the prompt. After every AI reply it asks a model what changed. It validates every proposed change in code before accepting it.

The extension is entirely client-side: no server plugin, no restart. The same engine also runs in [Continuum](#continuum-the-app), its own web app.

## Contents

- [Continuum, the app](#continuum-the-app)
- [How it works](#how-it-works)
- [Install](#install)
- [Quick start](#quick-start)
- [What it tracks](#what-it-tracks)
- [Campaigns, worlds and packs](#campaigns-worlds-and-packs)
- [Documentation](#documentation)
- [Making packs and modules with an AI](#making-packs-and-modules-with-an-ai)
- [Develop](#develop)
- [AI generation](#ai-generation)
- [License](#license)

## Continuum, the app

Continuum Next also runs outside SillyTavern, in **Continuum**, its own web app ([`app/`](app/)). It was built because some of what the engine needed was hard to do inside SillyTavern:

- a reply stopped when the phone slept or you switched apps
- the chat screen was not designed around a world tracker
- there was no place for in-story tools such as a phone, a fan page or a bank

In Continuum:

- **The server writes and tracks each reply**, even if you close the page.
- **The story takes the whole screen.** The clock, the place and who is here sit on top.
- **Your character's phone holds the story's systems as apps:** fans, texts, bank, calendar, people, map, shoots and more, only those the story uses. The phone acts in the story for you: pay a bill, answer a fan, deliver a request, skip ahead. A story without phones gets a journal instead.
- **Several people can sign in**, each with their own chats.
- **It brings over a SillyTavern setup:** chats, characters, personas and model connections. It exports a chat back to SillyTavern's format, written the way SillyTavern writes it (a file SillyTavern saved comes back byte for byte; one edited by hand, with Windows line endings or other spacing, comes back in SillyTavern's own layout).

It runs as a Docker container beside SillyTavern. See [app/README.md](app/README.md) to set it up.

## How it works

1. **The state is derived, never stored as one blob.** It is the campaign's starting state plus the changes ("ops") recorded for each message currently in the chat, in order. So:
   - **Swipe:** the state follows the visible swipe, and swiping back restores it with no new call.
   - **Delete** a message: its changes disappear.
   - **Edit** a message: it is re-tracked, and your hand edits on it are kept.
   - **Branch:** each branch carries its own copy.
2. **After each AI reply,** a short extra call asks a model (the story model, or a cheaper one you choose) what changed. The answer comes back as structured ops.
3. **The model proposes; code decides.** Every op is validated by `applyOp`. Anything that doesn't check out goes to the **Review** queue instead of being guessed, such as an unknown item, a backward clock or an oversized time jump.
4. **Before each generation,** the state is rendered into a prompt block, trimmed to a budget by relevance to the last few messages.
5. **You can see and edit everything by hand** in the side panel.

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains each step in detail.

## Install

SillyTavern → **Extensions** → **Install extension** → paste this repository's URL:

```
https://github.com/mesothelioma-commits/continuum-next
```

Or copy this folder to `data/<user>/extensions/continuum-next` and hard-refresh the browser (Ctrl+Shift+R).

Requirements:
- a recent SillyTavern (1.12 or later)
- any chat model, the same one you write with or a separate one for tracking
- for pictures only: SillyTavern's Image Generation extension (the Picture tab, and **Picture prompts** on each photo and video in the dashboard's Media tab: a prompt for each moment as the story's camera saw it, a Generate button that keeps the picture out of the chat, and a plain-language prompt for outside video tools; a Still button on the shoot bar and a Storyboard for planned shoots)

### Match faces (optional)

In Continuum Next's settings, **Faces in pictures → Match faces** keeps one person's face in picture prompts' Generate, Still and Storyboard, from the photo portrait you uploaded for them in the dashboard. It needs:
- Image Generation set to ComfyUI, with an SDXL model
- [ComfyUI_IPAdapter_plus](https://github.com/cubiq/ComfyUI_IPAdapter_plus), with `ip-adapter-plus-face_sdxl_vit-h.safetensors` in `models/ipadapter` and `CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors` in `models/clip_vision`
- the small node in `extras/comfyui/cn_load_image_base64.py` copied into ComfyUI's `custom_nodes` (it reads the portrait sent with the picture; restart ComfyUI after copying)

Shots of two or more people use the prompt alone: one face picture would land on everyone.

## Quick start

1. Open a chat. Open **Continuum Next** from the wand menu, or type `/cn`.
2. In **Setup**, pick a campaign (or *Empty world*) and press **Turn on**. It does nothing in chats where it is off.
3. Play. The **Prompt** tab shows exactly what is sent and what the tracker returned. **Review** shows anything the tracker wasn't sure about.

[docs/USER-GUIDE.md](docs/USER-GUIDE.md) covers every tab and setting.

## What it tracks

| Area | Examples |
|---|---|
| Time and place | Clock with time jumps, weather and climate, schedule and appointments, opening hours, travel time |
| People | Positions, posture, clothing by body zone, measurements turned into physical facts, contact, sight lines |
| Knowledge | Facts with who knows them, beliefs that can be wrong or outdated, where people last saw things |
| Needs and meters | Energy, hunger, intoxication, soreness, or any meter a campaign defines, with bands and decay |
| Money | Accounts, debts, bills, payments, wages and shifts, prices, platform fees and payouts |
| Relationships | Values both ways, a status track that moves one step at a time, firsts that never replay, drives |
| Agreements | Proposals, answers, terms, limits, and capacity to consent (for example when drunk) |
| Daily life | Weekly habits with usual times and places, texts, deliveries, recurring bills |
| Gear and skills | Equipment that wears out part by part, fuel and supplies, kitchen timers, skills that grow with practice and rust, skilled jobs whose outcome is settled before the story tells it |
| Creative business | Productions, cameras and framing, releases, audience growth, fans, marketing |
| A shared world | Residents, businesses, a city calendar, news, and a world history several stories can share |

## Campaigns, worlds and packs

- A **campaign** is one JSON file with no code: a starting world written as a list of ops, plus rules, action buttons and guidance for the tracker. See [docs/CAMPAIGN-AUTHORING.md](docs/CAMPAIGN-AUTHORING.md) and [examples/](examples/).
- A **world** is a shared setting: places, residents, prices, a calendar. Several campaigns can use the same world.
- A **pack** is reusable content a campaign includes, such as gear profiles, skilled jobs and meters. Packs never name people or places; the campaign binds them. See [docs/PACK-AUTHORING.md](docs/PACK-AUTHORING.md).

Packs included in [`packs/`](packs/):

| Pack | What it adds |
|---|---|
| `car-workshop` | A compact sedan with fuel, mileage and 11 wearing parts; repairs and travel |
| `computers-electronics` | Desktop, laptop, always-on home server, smartphone; 12 skilled jobs |
| `photo-video` | Tripod, ring light, portable drive, mirrorless camera, microphone kit; 10 skilled jobs |
| `kitchen-garden` | Potted herbs that dry out and grow, a pantry that runs out and spoils, oven, knife, grill, kitchen timers; 11 skilled jobs |
| `fitness-outdoors` | Muscle soreness, yoga mat, running shoes, hiking boots; 10 workout jobs that count toward habits |
| `adult-studio` | 18+. Twelve kinds of adult video for the Shoots planner (beats, length, wardrobe, how each plays on set) and score weights tuned for that audience |
| `adult-narration` | 18+, narration pack, off until switched on per chat in the **Packs** tab. Explicit sex scenes in any campaign: tone, explicitness, pace and dirty talk to choose; guidance that follows the scene from flirting to afterglow; a catalog of 21 sex acts, 45 positions and 19 places and props that the tracker follows and each reply describes; a ban on euphemisms; modules for oral, anal, rougher sex, praise, degradation, being watched and fluids |
| `own-choices` | Narration pack, off until switched on per chat (a campaign can carry it on). Other characters keep their own will: what your message has them do is your attempt, and they answer it (yes, yes on their terms, not now, no) from their stances and the moment. Nothing in your message is hidden from the story model. Options: how they say no, whether a maybe can become a yes, lasting effects of pushing, and treating everything written for others as a hope. |
| `creator-platforms` | Switchable pack (18+), off until switched on per chat. Creator platforms: a subscription fan site, a clip store, a free tube site people browse and watch, and a live cam site, plus any platform the world or campaign defines. Switch each platform on per chat; choose audience speed, fees and fan activity. Each platform has its own paid ads, and promotion sites let the characters keep accounts whose followers grow from their posts. |
| `vices` | Switchable pack, off until switched on per chat. Drinking, smoking and party drugs tracked over time: each takes its real time to come on and wear off, a big night brings a hangover or comedown, regular use builds tolerance, and mixing two has its own effect. Options: which are in play (alcohol, cannabis and caffeine by default; nicotine, MDMA and cocaine, psychedelics), how hard hangovers hit, supply and cost (bottles and eighths run out), and cravings for regulars who go without. Each brings its own buttons. |
| `lore-adult` | 18+, lore pack, off until switched on per chat. Real-world reference sent only when its terms come up (at most three a reply): lube and what goes with which toys and condoms, toys and their materials and cleaning, kink gear and safety, condoms, STI testing, birth control, vasectomy, squirting, the G-spot and prostate, porn terms, and how creator work runs (pricing, customs, camming, promotion, IDs and releases, leaks, privacy, taxes). Facts only; what characters do stays with the story |
| `in-bed` | 18+, switchable pack, off until switched on per chat. Sex scenes follow each person's body: arousal builds from what is being done to them at their profile's pace, the story gets their band (warming up, worked up, close, on the edge), tells and next want, and nobody comes before "close" unless your message makes them. Profiles are edited in the People tab; they can be discovered as you play |
| `outfits` | Switchable pack, off until switched on per chat. When someone in the scene has no clothes recorded, the background model picks what they are wearing from their description, facts and the clothes they own, the place, the hour, the weather and the day's plans (one call, only when someone needs it). The pick is real clothing marked as picked until the story shows it; anything the story puts on them instead replaces it. Pick or re-pick anyone from the Continuum app's People screen |
| `complete-people` | Switchable pack, off until switched on per chat. Everyone in the scene has the basics (gender, pronouns, age, anatomy, looks), read from wherever the chat keeps them (the campaign's cast, an NPC profile, body measurements and facts). What is truly missing is filled from what the story says, else by one background model call, and locked against tracking. The Continuum app's People screen shows each person's basics and what is missing (also clothes, an In bed profile or love languages when those packs are on), with Fill in now and a form to set them |
| `lore-lingerie` | 18+, lore pack, off until switched on per chat. Detailed descriptions of lingerie sent only when its terms come up: every kind of bra and panty, teddies, bodysuits, babydolls, chemises, slips, negligees, robes, corsets and bustiers, stockings, garters, fishnets and hosiery, fabrics and laces, accessories, costumes, men's underwear, how pieces go on and come off, the marks they leave, care, cost, and how each looks on camera |
| `lore-cannabis` | Lore pack, off until switched on per chat. Real-world reference on marijuana sent only when its terms come up (at most three a reply): strains and terpenes, indica and sativa, THC and CBD, how weed smells and good versus bad bud; joints, blunts, bongs, pipes, packing a bowl, grinders and kief, vaporizers, vape pens, dabs, edibles and tinctures, cleaning glass; and how it feels and doses: the high, munchies, cottonmouth, couch lock, greening out, first times, tolerance and breaks, sex, memory, the morning after. Experienced smokers handle it like regulars and newcomers like newcomers. No law or prices; pairs with `vices` |

The **Author** tab builds campaigns inside SillyTavern. You can start from the world of the chat you are playing.

## Documentation

| Document | For |
|---|---|
| [USER-GUIDE.md](docs/USER-GUIDE.md) | Players: every tab, setting and workflow |
| [PLAYER-GUIDE.md](docs/PLAYER-GUIDE.md) | Players: how to phrase messages so filming, clothes, sex, time and money are tracked, and fixing misses |
| [CAMPAIGN-AUTHORING.md](docs/CAMPAIGN-AUTHORING.md) | Writing campaigns and worlds, with examples of the ops |
| [PACK-AUTHORING.md](docs/PACK-AUTHORING.md) | Writing packs: gear, parts, stats, skilled jobs, timers |
| [AI-AUTHORING.md](docs/AI-AUTHORING.md) | Having an AI assistant write packs, campaigns or engine modules, with ready prompts |
| [EXTENDING-THE-ENGINE.md](docs/EXTENDING-THE-ENGINE.md) | Adding a new engine module (a family of ops) end to end |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the engine works inside |
| [OPS-REFERENCE.md](docs/OPS-REFERENCE.md) | Every op, generated from the code |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each version |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Ground rules for changes, by people or AI |
| [AGENTS.md](AGENTS.md) | Instructions an AI coding agent reads first |

## Making packs and modules with an AI

This project was built with an AI, and it is meant to be extended the same way. [docs/AI-AUTHORING.md](docs/AI-AUTHORING.md) has:
- prompts you can give an assistant for a new pack, campaign or engine module
- what the assistant must check before handing work back
- the mistakes AI authors make most often here

Coding agents such as Claude Code, Codex or Cursor read [AGENTS.md](AGENTS.md) automatically.

## Develop

```bash
npm test                          # 240+ unit tests (Node 22.13+, the version the app image uses; no dependencies)
node tools/release-check.mjs      # what a release contains, private-word scan, tests, regression
node tools/gen-ops-reference.mjs  # regenerate docs/OPS-REFERENCE.md after changing ops
bash tools/deploy.sh              # copy to a SillyTavern host over SSH (HOST=, ST_DIR=, or tools/deploy.local.env)
```

There are no build steps and no dependencies. The code is plain ES modules, loaded by SillyTavern as is.

## AI generation

This repository is an experiment in building a substantial, dependable plugin almost entirely with an AI model:

- **Who wrote what.** Anthropic's Claude wrote the code, tests, packs and documentation in Claude Code sessions. A human set the goals, play-tested every version in real chats, reported problems and approved each design decision.
- **How it is checked.** Every change runs the unit tests, a private-content scan, and a regression replay of a long real chat, to confirm nothing changed that wasn't meant to.
- **What that means for you.** The code has not had a line-by-line human audit. It runs only in your browser and calls only your own SillyTavern server and the model you configure, but read it before relying on it.
- **Reporting problems.** Bugs are welcome as issues. Include the Prompt tab's output and the Review queue if tracking went wrong.

## License

[MIT](LICENSE).
