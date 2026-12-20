# User guide

Everything a player needs: turning Continuum Next on, what each tab shows, the settings, and common workflows. Continuum Next is AI-generated software; see the [README](../README.md#ai-generation).

- [First chat](#first-chat)
- [What happens while you play](#what-happens-while-you-play)
- [The panel, tab by tab](#the-panel-tab-by-tab)
- [Settings](#settings)
- [Workflows](#workflows)
- [Costs](#costs)
- [Troubleshooting](#troubleshooting)

## First chat

1. Install the extension (see the [README](../README.md#install)) and hard-refresh the browser.
2. Open a chat with any character.
3. Open the panel from the wand menu (**Continuum Next**) or by typing `/cn`.
4. In **Setup**, choose a campaign from the library, or **Empty world** to start blank, and press **Turn on**.

The extension does nothing in chats where it is off. Turning it off keeps the chat's record, so turning it on again picks up where it was.

## What happens while you play

- **Before each AI reply** the current state is added to the prompt. It is trimmed to your budget, keeping what is relevant to the last few messages.
- **After each AI reply** a short tracking call reads the exchange and proposes changes. Each proposal is checked; anything that doesn't fit goes to **Review**.
- **Swipes, edits, deletes and branches** just work. The state follows the messages that are in the chat now.
- **Action buttons** (if the campaign has them) appear above the message box. Each one adds an exact line to your draft and records its effect, such as paying a bill or starting a recording, so the tracker doesn't have to guess.

## The panel, tab by tab

Everything shown can be edited by hand. Every hand edit is recorded on the latest message, so it follows swipes like everything else.

| Tab | What it shows and lets you do |
|---|---|
| **Scene** | Time, weather, where the scene is, who is present, the scene summary, open threads. Move the clock, change the scene. |
| **People** | Each character: where they are, appearance, posture and position, clothing by body zone, what they know and believe, voice sheet. |
| **Body** | Measurements turned into physical facts, contact between people, marks, cycles, traits, and fluids where a story uses them. With a narration pack that has a catalog: what two people are doing ("Doing: … Blowjob, Kneeling in front; On the couch"), a form to set or end it by hand (positions that don't fit the act are greyed out), and each person's anatomy (read from the story or set by hand). |
| **Items** | Every tracked object: who holds or wears it, where it is, its gear readings and worn parts. Fix, refill and service gear here. |
| **Places** | Places and how they nest (room in house in town), opening hours, the map and travel times. |
| **Stats & money** | Meters (energy, hunger, soreness…), skills, accounts, debts, bills, prices, jobs and shifts. |
| **Story** | Facts with who knows them, relationship values and status, firsts, drives, story-so-far chapters, timers. |
| **Life** | Habits with their days, hours and places and how this week is going; texts, deliveries, recurring bills. |
| **Agreements** | Proposals, answers, terms and limits, and each person's current capacity to consent. Stances: how each person feels about doing things (hard limit to favorite), which *Their own choices* answers your messages from; change them in place or add one. Also lists standing go-aheads (something one person may do without asking), with Used it and Take back. |
| **Business** | Outlets (platforms), projects, recordings, releases, audience, fans, marketing, and the **Fan desk** pop-up. |
| **City** | The world's residents, businesses, the city calendar and local news, and changes shared by other stories in the same world. |
| **Picture** | The Scene Director: builds an image prompt from the state for SillyTavern's Image Generation. |
| **Style** | Reply style presets and a measurement of your recent replies (length, dialogue share). |
| **Packs** | Narration packs for this chat: switch each on or off and set its options (tone, pace, modules, your own lines…); the next reply follows. *Their own choices* makes other characters answer what your message has them do, from how they feel about it and the moment. Shows where an intimate scene stands (flirting, foreplay, sex, close, climax, afterglow) and lets you add packs from the library. Adult packs start off and ask once before they go on. A pack with a catalog lists its acts, positions and places with how each is written. |
| **Review** | Changes the tracker proposed that failed a check, each with the reason. **Accept** (after fixing), or **Dismiss**. |
| **Health** | Checks that catch slow problems in long chats: summaries falling behind, recent facts cut from the prompt, prompt size, untracked replies, refused time jumps, a clock behind the story, Review piling up, replies shrinking, voice drift, slow rebuilds. Most come with a fix button. |
| **Prompt** | The exact text sent to the story model, and the tracker's last prompt and raw answer. The first place to look when something seems off. |
| **Setup** | Turn on or off, choose or update the campaign, library import and export, **Update rules and buttons**, **Continue in a new chat**, export and import this chat's state. |
| **Author** | Write or edit a campaign, starting blank, from a library campaign, or from this chat's current world. **Check** builds it and lists problems; save to the library or download. |

## Settings

In **Extensions → Continuum Next**:

| Setting | Default | Meaning |
|---|---|---|
| Track each AI reply automatically | on | One extra call per reply. Off: track by hand from the panel. |
| Model for tracking and story summaries | story model | A Connection Manager profile for tracking. A cheaper, fast model works well. |
| If that model fails, use the story model instead | on | Fallback for the tracking call. |
| Tracking reply length (tokens) | 900 | Room for the tracker's answer. |
| Longest time jump automatic tracking may record | 1440 minutes | Bigger jumps go to Review. Time skips you write yourself are always allowed. |
| Size the state block from the model's context length | on | Uses a share of the context (default 15%). Off: a fixed number of characters (default 4000). |
| Insert state / Depth / Role | in chat, depth 1, system | Where the state block goes in the prompt. |
| Reply-style guidance depth | 0 | Where the closing note goes: the scene and "Your turn" (your latest message quoted, and the reply length). 0 is right after the last message. The reply-style rules and voices go with the state notes. |
| Default reply style for new chats | Balanced | See the Style tab. |
| Summarize older messages before they leave the context | on | One extra call per block of messages (default 16). |
| Show notifications / Show campaign action buttons | on | |
| During sex or a close look, add the scene notes to your latest message | on | For models that weigh the end of the prompt most. Only changes what the model gets. |
| Let the model write fan comments / town news | on | Optional prose writers, one extra call each when there is something new. The engine decides what happens; these only phrase it. |

The drawer also shows tracking usage and estimated cost per chat.

## Workflows

**A tracking mistake.** Open **Prompt** to see what the tracker returned, then fix the state by hand in the right tab, or accept the corrected op in **Review**. Hand edits are kept even if the message is re-tracked.

**A new campaign version.** When a campaign in your library is newer than the one a chat started from, **Setup** offers **Update rules and buttons**. It brings in new rules, buttons, gear, habits and corrections without touching anything that happened in play.

**A long story.** When a chat gets heavy, **Setup → Continue in a new chat** moves the story into a fresh chat with the same character. It carries the current state and a summary of what happened.

**Sharing a world.** Campaigns that name the same world share its history. Noticeable changes in one story, such as a business opening or a resident moving, reach the others when their clocks get there.

**Several browsers or devices.** The library syncs through your SillyTavern server. Each web address keeps its own browser copy, so open the panel once on each to sync.

## Costs

With tracking on, each AI reply makes one more call, usually a few thousand prompt tokens and a few hundred out. Chapter summaries add one call per block of messages. Use a cheaper tracking model to cut the cost; the settings drawer shows actual usage.

## Troubleshooting

| Problem | Look at |
|---|---|
| The AI forgets something the panel shows | **Prompt**: is it in the state block? If not, the budget dropped it. Raise the budget share, or mention it so relevance ranks it up. |
| The state is wrong after a reply | **Prompt** (tracker's answer) and **Review**. Fix by hand; report repeat mistakes as issues. |
| Nothing is tracked | Is it turned on in **Setup**? Is a tracking profile failing? Check **Health**, and the browser console. |
| A campaign update didn't appear | Hard-refresh (Ctrl+Shift+R), then **Update rules and buttons**. The version is shown in the update toast. |
| The panel doesn't open | Hard-refresh; check that the extension is enabled under Extensions → Manage extensions. |

Please report bugs as GitHub issues, with the Prompt tab output and any Review entries. Remove anything private first.
