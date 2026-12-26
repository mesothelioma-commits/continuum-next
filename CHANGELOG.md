# Changelog

## 0.99.93

Round two of the outside code audit.

- Time skips: only what your message tells as done moves the clock before the reply. Plans, questions, "if…" and "not" no longer do ("I'll hit the gym after dinner" used to skip two hours).
- Replies: your newest message is always sent to the model, however long; if it and the story notes are more than the model's context holds, a warning says so. A reply whose stream broke off is kept but marked, with a warning to regenerate.
- Tracking: a long reply keeps its ending for tracking (the latest events were cut off after 6000 characters). The same clock advance written twice in one answer counts once (the repeat goes to Review). A reply saved just before the app stopped is tracked before the next turn. Fixed the tracker staying "busy" after it repaired a reply.
- Facts that have ended are left out of the continuity check, the personality builder and campaigns made from a chat.
- Who the player is can only be changed by the campaign or by hand, never by tracking.
- Memories: a removed memory stays the right one on replay, even after an earlier one was removed.
- Money and time: final pay with no account to go to is kept and paid once there is one. An event moved to a time already past is due. Impossible times (February 30, 25:00) are refused instead of rolling into another day. Meters decay the same in many small steps as in one long one. The weekly news column uses only news that has happened.
- Fan writer: an answer that changes a price (a $20 custom as $200) is not used.
- Continue in a new chat: the newest message keeps its end in the handoff.
- App: picking another version of a reply brings that version's details and redraws the world for it. A settings change with one refused value changes nothing. The Stories page's buttons wrap on narrow phones. Pictures from SillyTavern are shown only to the account whose chats have them. A saved model key is sent only to the service it was saved for.
- Library: two campaigns whose ids make the same file name ("worldsight", "world-sight") each keep their own file. A campaign carrying a pack in a format this version cannot read is refused instead of quietly losing it.
- Shared worlds: one story's changes at the same moment keep their order; a second publish while one runs is no longer lost; world and news loaded for one account are never shown to another.
- Smaller: a lost reply's own fixes are offered even when it shares one with a newer reply; removing someone keeps what is at a place of the same id; a campaign of the world alone exports who is where, not their details; cost totals count every kind of background call; usage is counted in the chat that made the call; the release check reads test results on newer Node and lists checks that did not run.

## 0.99.92

Fixes from an outside code audit: places where the saved story could quietly come out wrong.

- Tracking: when the model's answer cannot be read at all, nothing about the message changes and a warning says so. Before, the message's tracking was wiped and it counted as done. **Track this message again** retries.
- Engine: an operation that is refused leaves everything exactly as it was. Some did half their work first (a trip moved people, then failed on the fare), so the story kept the half.
- Repeated messages: a message that says word for word what an earlier one said ("Continue", the same line twice) has its own tracking. Before, both shared one, so what happened in one counted twice, and deleting one took the other's away. Chats saved before keep their tracking.
- Long time skips: every bill in the skip is charged, each on its own date. More than 60 at once used to stop the rest without a word.
- Sales: no more than 500 sales are kept per outlet, and now only paid ones are dropped. A sale still waiting to clear could be dropped and never paid.
- Meals: only the people who eat have their hunger lowered by the automatic meal correction, not everyone in the scene. Someone who skips the meal ("she isn't hungry") keeps theirs.
- App: deleting the open chat forgets it at once. A new chat could get the deleted chat's number, and the old chat's session could then save over it.
- Tests need Node 22.13 or newer (as the app's image already uses); `npm test` runs them.

## 0.99.91

Fixes from an audit of a long chat: state that stayed true long after the story moved on.

- Appointments: being at a named venue (a shop, studio, clinic…) around an appointment's time marks it done. One played out in full stayed "due, has not happened" for eight weeks.
- Schedule: accepted fan calls and meetups are listed with their date, so the story knows what is booked. Repeated "due now" lines for the same thing are shown once.
- In view: body facts whose text starts with the person's name ("Sam — …") now belong to them, so piercings and marks recorded that way show. Within each part of the body, piercings and marks come first, and "no piercings" is dropped where one is recorded.
- Hands: something carried for twelve story hours is set down where its holder is.
- Threads: a thread nobody touched in thirty story days is dropped (missions and goals stay).
- Relationships: a summary not updated for three weeks shows the date it was written, and scores not changed for thirty days are left out. The tracker now sees the summaries with their dates, and pairs who have had sex but have no status yet are pointed out to it.
- People: an NPC profile older than thirty days shows its job "as of" its date, and how they first came in as just that. What someone off-scene was doing is dropped after twelve hours.
- Leaving a business (studio, shop, clinic, salon…) no longer takes the people who work there along with the scene.
- Contacts end when the scene moves to another room (holding hands excepted).
- Skills: other words for a skill find the same one ("camerawork" is film). A job shows only the people whose skill level is known, instead of "none (0/100), it goes wrong".
- Meals: when the messages show someone eating and tracking lowered no hunger, hunger drops for everyone in the scene (a meal by 45, a snack by 15), noted as an automatic correction.
- Phones and cameras that are held, off and unused for an hour are no longer listed as cameras in the scene.
- Sponsors: a lapsed deal reads "will not work with them again" only while the sponsor is burned.
- Story notes: a header left with nothing under it is dropped; repeated fan news lines are shown once.

## 0.99.90

- App: a **Reading** card in Settings sets the story's typeface (ten to pick from, OpenDyslexic among them, bundled with the app), text size (12–32 px), and a color each for plain text, *text in asterisks* and "text in quotes". A preview shows the change as you make it; it follows you to every device and the model never sees it. **Back to the defaults** puts it all back.

## 0.99.89

- Replies: sentences a model glued together ("Deal.Noted.File it…") get their space back, in new replies in the app and in the history the model reads, so it stops copying the habit.

## 0.99.88

- Tracking: the player character's posture, activity and mood are kept up to date too (what they do in their own message counts), and a change of posture comes with activity and mood.
- Tracking: a looping or overlong posture from the tracker ("… no — she lies against him. no — …") is cut back to its first sentence and 300 characters.
- Story notes: a mood set before someone's latest change of position is shown as "earlier … (may have passed)", like the activity (0.99.81).
- Autopilot: replies keep up with a backlog: up to 12 comments and 12 fan messages at a time (4 normally), every story hour while 20 or more are waiting, questions and requests first.
- Skip ahead: no call or meetup is booked when it would clash with another booking (half an hour clear each side), and meetups are left when the autopilot has them off.

## 0.99.87

- Tracking: a name or value the tracker sends as a one-item list (`"who": ["Sam Carter"]`) is read as that value. Those changes used to be thrown away (marks, fluids, contacts ending).
- Tracking: a mood, activity or position written inside a posture ("collapsed on his chest; mood: spent") goes to its own field, so the old mood and activity no longer linger next to the new posture.
- Tracking: a happening about someone that only says who it landed on ("squirt" on someone) is about the one person in an act with them, instead of being thrown away.

## 0.99.86

- New op `sponsor.forgive` (by hand only): a sponsor burned by a lapsed deal is willing to work together again, so new offers can come.

## 0.99.85

- Skip ahead: a second cash deal from the same sponsor gets a video or photo-set title of its own ("… video (Feb 12)"). It used to reuse the first one's title, the post was refused as a duplicate at every stop ("scheduled videos could not be posted"), and the deal lapsed unpaid.

## 0.99.84

- Video ideas (Skip ahead, scheduled and banked videos) are read from the first complete list in the model's answer. A model that rambled on after its list (more code blocks, "final answer" arrays) used to spoil the whole answer, and every video got a plain title like "Monday session, Dec 21".

## 0.99.83

- Skip ahead no longer lets banked videos take the schedule's posting times while it films the schedule itself: the bank is held through the skip and goes up afterwards, when nobody films. `clock.advance` takes `holdBank: true` (by hand or Skip ahead only).
- Scheduled and banked video ideas keep to the rooms of the cast's home (the place whose rooms hold most of their things), so no video is set in a room the home does not have.

## 0.99.82

- Banked videos: finished videos filmed ahead and kept back for the posting schedule (for a break in filming). At each posting time the next banked video goes up by itself, dated then, and the story is told nobody needs to film while the bank lasts. The phone's posting schedule shows what is banked.
- Skip ahead: "Also film extra videos to bank" (0–40). They are filmed along the skip with the schedule's cast (ideas from the same model call), and the summary says how many were banked.
- New op `post.bank` (by hand or Skip ahead only): bank a finished video, or take it out.

## 0.99.81

- What someone was doing, when it was set before their latest change of position, is shown as "earlier, before that change of position … (may be over)". Someone got off a piercing table while "being examined" stayed as current, and the reply put her back on it.
- A scene summary older than ten minutes says when it was true ("as of 11:33 AM; things have moved on since").

## 0.99.80

- When the player's message goes to a known place ("we step inside the studio"), the reply that answers it gets that place's description and the people working there now. The scene had not moved yet, so the model made up the room and a member of staff.
- The world's people who work at or are usually at the scene's place are shown with their age, looks and manner, ranked higher, and the story is told to use them, not invent other staff.
- Someone bared at the hips with no grooming on record is marked "not on record (it is not anyone else's)". A reply gave one woman the other's grooming.
- Someone out at a business in only sleepwear or underwear is flagged: unless the story meant it, they dressed before leaving, and the reply says what they have on. Street clothes they took off there (a fitting, a piercing table) count as dressed.

## 0.99.79

- Sending the phone's skip summary ("Time skipped from … to …") no longer moves the clock again. Its words ("videos filmed", "the shower set") were read as a movie and a shower, and a skip landing at 10 AM became 12:20 PM. "Film" now counts as a movie only when it is something watched ("the film is over"), never "ready to film".

## 0.99.78

- Autopilot: a booked call is no longer held off-screen when its time comes, since the story is going on and the record would say everyone was on a call during the scene. Its time puts it under **Waiting for you** with **Take the call now**, **Move it to tomorrow, same time** or **Cancel it**; left unanswered for two hours, the fan's call is missed. On Auto, calls are still booked by themselves.
- The reply is told about a call or meetup booked to start within the hour, or due and waiting, so someone can notice the time. It happens only if the player takes it.
- New op `request.move` (by hand or the phone only): move an accepted call or meetup to a new time, or cancel it.

## 0.99.77

- An income split shares out only income: channel payouts, meetup cash and cash sponsorships. Money put into the split account any other way (a house sale, a gift, a transfer from the bank app) now stays there as the account's own. Before, the next payout shared it out with the payout, so a one-off deposit ended up in everyone's checking.

## 0.99.76

- Their own choices pack 1.1.0: a new setting, **What your narration of others counts as**, Firm by default. With every message, the reply is told that the player writes only for their own character: what the message says the others do, say or feel is only what the player tries and hopes for, and each of them decides from who they are and how they feel right now (their mood, what they are doing and what they do not want are named). Lines written for them are only the gist. Before, the pack spoke up only when a character's name opened a clause or the message named a stance, so "she melts into my arms" went through as written. **Lighter** keeps the old behaviour.
- The pack now finds who is present when the scene names a whole building and the player is in one of its rooms.
- Continuum app, People → a person: **What they will and won't do** lists their stances (remove one with ×), and **Suggest more** drafts new ones from what is known about them (card, personality, in-bed profile, facts), including dislikes and firm limits and everyday things like money and being filmed. Untick or change any, then **Keep ticked**; nothing is saved until then.

## 0.99.75

- The "then and now" line ("Eight days ago we were strangers to all this. Now look at us") is named in the reply's style notes whenever one of the last 30 replies used it, so the story stops measuring how far everyone has come. It had turned up in about one reply in twenty, often with the time span wrong.

## 0.99.74

- Waiting on a reply ends when you meet the person: once you are in the same room as them, or in rooms of the same home or building, the wait is over. Before, a wait started by a text stayed open through the whole meeting, and the story kept writing that person texting from across the room.

## 0.99.73

- Autopilot for the fan page (new op `autopilot.set`, player only; Continuum app: fan app → Auto tab). Off until switched on; runs after each reply. Each part is Auto, Ask or Off: custom requests within a price limit (accepted after an hour, sent once made), bigger requests, calls (no clashes; on Auto held at their time), meetups (Ask or Off only), promos and a paid ad for each new video, sponsorship offers (store credit is always asked), bills, and comment and message replies every three story hours. Auto items wait two story hours on a Coming up list where the player can do them now or take them over; Ask items wait for a yes; everything can be paused. A daily report counts what it did, and once a story day a crew member the player picks may mention it in the story. What it did is told to the story as already handled; requests from creepy fans always wait for the player.

## 0.99.72

- Where you are: when the scene is set to a building you are inside (the tower, while you stand in its penthouse), "here" is now the place you are in. Before, nobody in the penthouse counted as present, the story was not given the penthouse's layout, and the Outfits pack dressed no one.
- After a night, clothes go back to a bedroom shared by name ("Robin and Sam's bedroom"); before, they stayed wherever the person had been.

## 0.99.71

- Skip ahead: a skip of 12 hours or more ends its summary by saying the moment before the skip is over, how long ago it was, and that "yesterday" and "today" now mean the days around the new time. After a month's skip the story had carried on the same shopping trip and counted days from before the skip.

## 0.99.70

- Texts: **Show in chat** in a conversation puts the person's latest text in the message box, quoted, with who the player shows it to (everyone in the same place), and marks it read, so the story sees the words.

## 0.99.69

- Skip ahead's scheduled videos keep to the posting schedule's cast. The idea prompt says only the cast appears (no guests, friends, other creators, collaborations or threesomes), asks for three spare ideas, and an idea that brings in a guest or names another character is dropped for a spare. Before, a skip could post a video with an unnamed guest the story then had to guess about.

## 0.99.68

- Adult studio pack 2.0.0: 114 kinds of video instead of 12, under 11 headings (everyday and intimate, teases and solo, POV and camera play, oral and specific acts, roleplay, kink and power play, toys, games and challenges, places and getaways, guests and collabs, free and promo). The first twelve keep their ids. The switchable copy follows.
- `shoot.concept` takes an optional `group` (a heading). The Shoots planner in Continuum and the SillyTavern shoot bar list kinds under their headings.
- With a long list the story is offered 14 kinds a day, a different handful each day and ones not filmed lately first, and the tracker is told to name the kind rather than being given every id.

## 0.99.67

- Skip ahead can market the new videos: **Promote each new video** posts about each new video on the player's promotion accounts as the posting agent does (keeping each site's weekly limit), so the accounts stay active and stop losing followers; **Paid ad on each new video** runs the chosen ad on each until a budget for the skip is spent, paid from the Business account if there is one (the ads setting goes back to what it was afterwards). The summary says how many posts went up, how the accounts' followers moved and what the ads cost.

## 0.99.66

- Every pack can go in the library and be switched on in any chat. The pack check accepted only some definitions in a switchable pack: it now also takes `persona.config` (the Personalities pack was refused by the library), `gear.define`, `task.define`, `shoot.concept` and `shoot.scoring`.
- New `packs/build-chat-copies.mjs`: a switchable copy (`<id>-chat`) of each campaign gear pack (Adult studio, Car and workshop, Computers and electronics, Fitness and outdoors, Kitchen and herbs, Photo and video gear). The originals stay campaign building blocks, merged when a campaign is built.

## 0.99.65

- New switchable pack **Personalities** (`packs/personalities.pack.json`): a deeper personality per person (core: traits, values, attachment, core belief; 2–4 contradictions; how they act in nine situations; formative history; growth), built by the background model from what the story says plus an optional seed, with the made-up parts marked. Kept in full; the Present line carries only what the scene calls for (core, up to two situations matched from the recent story, else "secure", one contradiction turning with the hour, the latest approved change). Ops: `persona.config`, `persona.set` (by hand or the builder), `persona.tried`, `persona.suggest` (the tracker, for real turning points; waits for the player), `persona.answer`.
- The campaign's own characters (those present when the pack is switched on) are built only when asked and only to fill gaps; made-up people seen in the player's scene on three story days are built on their own after a reply (option `auto`).
- Phone → People: each person's personality, Build (with a seed), an editable draft to save or discard, Edit, and suggested changes to accept or dismiss (counted on the app's badge).

## 0.99.64

- Phone: a **GPS** app (Continuum app). A map of the story's city from the world's district layout (`travel.map` coords), a pin for every place people can go (colored by kind, with filter chips) and a list by district. A place shows its kind, district, hours and whether it is open now, its price range from its own price list (else its price level), some prices, who is there, and its description. **Go there** offers walking (under an hour), the bus, a rideshare and the player's own vehicles with minutes and cost, and who comes along; it puts a line in the message, and the trip (`travel`, `scene.set`) happens when that line is sent.
- Bank: tap an account for its own screen: balance, whose it is, how it grows, earned so far, month-by-month results and its history; savings and investments are set there (kind, interest, average return, swings).
- A business named by its own words plus another word for what it is ("Low Tide Dispensary") is the place the world has ("Low Tide Cannabis Co."), when the words for what each is agree; before, the tracker made an empty second place, off the map.

## 0.99.63

- "Lingerie" at home leaves out sports, t-shirt, running and nursing bras: the first real suggestion was a stretch sports bra.

## 0.99.62

- What someone chooses to wear at home. New op `outfit.prefer` (`who`, `home`: `"lingerie"` or a list of words, `note?`, `clear?`), by hand or the campaign. When the last messages show them getting dressed at home, the scene note names a set from their own clothes (a top, a bottom and an extra, a different set each hour) and says those, or others of that kind, come first; heading out, it goes underneath. The Outfits pack is shown those pieces first and told the choice. Before, a standing rule lost to some 600 clothes in the room: dressing after a shower, the model reached for bike shorts.

## 0.99.61

- The clock catches up with the story. When the narration says the time now ("The lock turns at 1:06") and it is ahead of where the tracker's ops leave the clock, the clock goes to it; spoken lines, plans, estimates and anything with until, tomorrow, booked or due are left alone. When the player skips ahead ("Eventually Robin walks in") and someone out until a time comes back, the clock goes to that time. Before, "The lock turns at 1:06" came with a 40-minute advance that left the clock at 12:22.

## 0.99.60

- Who says each line: new `src/speakers.js` credits each quote in a reply to whoever speaks it (a tag after it, else the person the narration is following), not to the card's character. The pet-phrase tracker now counts each character's own lines.
- British voices are kept. A dialect such as "Northern English (Leeds)" or "Yorkshire" now counts as British; before, only words like "British" or "London" did, so a Leeds character's "mum", "reckon" and "proper" were rewritten American in the history the model reads and flagged as drift. In an American story with a British character, her spoken lines keep their words and everything else is still made American.
- Fuller voice sheets: `voice.set` takes `rhythm`, `humor`, `notices`, `affection`, `flirts`, `argues`, `unlike` and `bits` (jokes and words that are theirs alone). With two or more voices, the notes tell the model no two sound alike and not to hand one person's jokes, words, rhythm or humor to another.
- Shared bits are named: one character's listed bit in another's mouth, and a phrase two characters both keep saying (given to whoever says it most). The storyteller's own habits (leaning in conspiratorially, a wicked grin, waggling eyebrows, "and I quote", ALL-CAPS shouting in dialogue) are named when they turn up in three of the last eight replies, for everyone.
- A narration style per campaign: new op `narration.set` (`voice`, `rhythm`, `description`, `humor`, `avoid`), by the campaign or by hand, sent with every reply, so two stories on the same model do not read alike. Words in `avoid` are checked in recent replies.

## 0.99.59

- How long is left until someone who is out comes back, said wrong in a reply ("fifty minutes until Robin's key hits the lock" or "our secret for a whole hour" with nearly two hours to go), is put right in the reply like a wrong clock time ("nearly two hours"), or offered for review when reply repair is off. It is read in a sentence that names them or says home, back, key or door, and is off by more than 20 minutes and a quarter of the time left.

## 0.99.58

- Second leads hold steady. New op `char.profile` (by hand only) stores a written profile for someone who is not the card's character: looks, voice, history, habits, likes. Profiles go into every prompt under "Who they are", never cut for space, with a line saying each person's history, family, job, body and words are theirs alone. Before, a second lead had only a line of identity and the card's character filled the gaps.
- The tracker reads each reply as "Story reply (written under <card>'s card; anyone may speak or act in it)", not under the card character's name, and is told to credit each fact to whoever the text shows saying or doing it. Labeled with the card's name, a story another character told about her own mother was saved as the card character's. Chapter summaries and the reply check label replies the same way.
- A fact about someone who is away, recorded from a scene they are not in and not known to them ("Robin showed her mother the video" while Robin was at the gym), is held for review with who was there, not saved.

## 0.99.57

- Skip ahead runs up to 31 days in one go (was 14).
- Skip ahead takes care of sponsorships: it says yes to cash offers as they arrive (not from a sponsor they let down) and films and posts the sponsored video two days after the yes, or the day before it is due if sooner, so the sponsor pays. Store-credit deals, a shopping spree then a shoot with what was bought, are the story's to play: they are left alone and named in the summary. A box on the Skip ahead screen turns it off.
- Skip ahead answers about ten comments a week skipped (up to forty) and the private messages waiting (up to forty), ten to a model call, in the creators' voices. Before, it answered ten comments and no messages.

## 0.99.56

- Savings and investment accounts: `account.grow` (by hand) makes an account earn on the 1st of each month. Savings pay interest (APY, 4% unless set). Investments move with a simulated market (7.5% a year on average, 15% volatility unless set): up most months, sometimes down, and the same on every replay. Each month's change is in the ledger; the story and the phone's Bank app show what each account is and how it did last month.
- Savings and investments are never drawn on to pay bills, by Skip ahead or by a purchase that names no account.

## 0.99.55

- A time said with its minutes in words ("One-thirteen", "ten-oh-five", "four forty-five") is caught like "half seven" already was. At 10:17 AM a character checked the time and said "One-thirteen", and it went through.
- A spoken time the clock doesn't show is now put right in the reply itself: the clock already counts any time the reply skipped, so what is left is a slip. Before, it only went to review with an offer to move the clock to the wrong time. With reply repair off, the old review stays.

## 0.99.54

- Someone out until a stated time (the tracker's "<Name> back home" event) is now marked OUT on their own line under Elsewhere, with the time and a plain rule: they don't walk in, call out or appear before then unless the player's message brings them back or they text first. A housemate who left for the gym "back by one" walked back in eighteen minutes later, because the return time was only on the schedule.
- Coming back to the player closes that event, so it never comes due later with them already home. The tracker also says what someone went out to do ("at the gym") when it moves them out.

## 0.99.53

- A video's own page: on the fan app's **Stats**, tap a video to see its numbers and every comment on it, oldest first, with replies; newer comments keep their buttons (reply, pin, message, delete, block). The "on …" line of a comment in **Comments** opens the same page.
- Comments are no longer thrown away: the newest 300 stay live as before, and older ones move to an archive on the channel (up to 3,000) that the video pages read. Replaying a chat brings back the comments it had dropped.

## 0.99.52

- Camera work counts: someone in a shoot's crew with the `camerawork` skill (set by hand with `skill.set`) adds up to 8 points to its score, as a "Camera work" line. Videos made by the posting schedule during a skip get the same lift from the best camera operator who isn't in them.

## 0.99.51

- The tracker can no longer move someone to nowhere (`char.move` with no `to`): it once did that to a character asleep on the couch, the story stopped seeing her there, and it had her wake up in her own room.
- What someone was doing stays in the room they left: moving to another room clears their activity unless the move gives a new one (`char.move` takes `activity`). A character marked "sleeping" was still "sleeping" standing at the breakfast counter. The same holds when the scene moves everyone along with the player.

## 0.99.50

- Something bought off a price list is named for what it is: "Strain: Wedding Cake (indica…)" sold by the eighth becomes "Wedding Cake, an eighth", not "Strain".

## 0.99.49

- A campaign update now brings the world's sponsors into a chat that started before them (a sponsor that dropped the chat stays dropped), and adds gear grades to prices the chat already had.

## 0.99.48

- **Sponsorships.** Businesses pay a channel to feature them. A world or campaign defines sponsors (`sponsor.add`: local, with a shop, or an outside brand; the channel size it waits for; its pay rate; what it wants posted). An offer (`sponsor.offer`, by hand or from the sponsor) arrives as a text from the business, now or at a later time: cash when the post goes up, or store credit at its shop. The characters (or the phone) answer it: `sponsor.accept`, `sponsor.decline`, or `sponsor.counter` once for more (the sponsor agrees up to its own ceiling). Store credit pays first when anyone buys off that shop's price list (`kit.buy`), and what's unspent stays for later visits.
- Accepted deals have a due date; the sponsor nudges three days and one day before it. Missed, the deal falls through, unspent credit is cancelled and that sponsor never offers again. The post that delivers it is `sponsor.deliver` (the tracker or the phone); cash goes to the channel's payout account (an income split shares it out).
- As a channel grows, sponsors whose bar it clears send offers on their own: one chance a day, larger for bigger channels, at most two open at once, offers sized by followers.
- Phone: a **Deals** tab in the channel app (Accept, Decline, Ask for more, Mark delivered; credit left and what it bought). The prompt lists offers and deals on.

## 0.99.47

- **Creator gear that counts.** A price list item can carry a gear role and grade (`venue.offer` `kit: { role: camera | audio | light, grade 1–10 }`, set by the world, never by the story). Buying it (`kit.buy`, from the tracker or by hand) charges the listed price, puts it in the story and adds it to their kit; `kit.set` grades something they own by hand.
- The best camera, audio and lighting they own add up to 12 points to a video's score (camera 5, audio 4, light 3) above a phone, its mic and a basic ring light, which add nothing. It shows as a "Gear" part in the shoot score; a quality the story gives a recording gets it on top; Skip ahead's scheduled videos get it too, without counting it twice.
- The prompt lists their creator gear and what it adds.

## 0.99.46

- Where the player is, the story now sees the venue's whole price list (up to 80 items, with notes such as "from" or "per hour"), not just the first eight, so a shop with a large inventory can be priced in full.

## 0.99.45

- **Income split** (Continuum app, Bank → Income split…; op `money.split`, by hand only): money landing in a shared account (a channel's payouts, cash from a paid meetup, a cash-out) first keeps back what the bills need (bills already arrived and unpaid, plus each bill due within 31 days by default), then moves each set percentage to its account; the rest stays as the account's own share and is never split again. Spending from the account comes out of that share first. Setting it splits what is there now.
- The story is told the split rule, so it doesn't narrate money moving by hand.
- Skip ahead pays bills from an account with an income split first, so the bill money comes from where it was kept.

## 0.99.44

- **Posting schedule** for a channel (Continuum app, channel app → Posting schedule…): how many videos a week (1–7), which days (spread over the week by default), the time they go up by, and who is in them. Set by hand only (op `post.plan`).
- The story is told the schedule and this week's count ("This week: 1 of 3 posted"), and when one is due today that the characters plan, film and post one when it suits the story.
- **Skip ahead** stops at each posting time and films and posts that day's video, with its project, footage and an average quality (the channel's past average, else 5). One background model call per skip picks what each video is (title, one-line idea, length) from the cast's likes, never a hard limit or a dislike, and not repeating earlier titles; if it fails, plain titles are used. At most one per posting day; a day missed before the skip is not made up. The summary names the videos.

## 0.99.43

- A custom made for one fan stays theirs. When a delivered request was filmed as a project, the project was never linked to it, so it stayed "recorded; NOT posted anywhere yet" and the story later posted it on the channel with the next videos. Delivering a request now links the project it was filmed as (the op can name it; otherwise the one unposted project whose title names the fan). The story is told it is that fan's custom, already sent and private, its footage is no longer marked for the channel, and the story cannot post it. Posting one by hand still works.
- Sending a custom's footage to the fan who ordered it links its project the same way.

## 0.99.42

- A fan who has become a person in the story and is in it now (met, staying with the cast) no longer writes to the channel as a simulated fan. A fan linked with "Meet this fan" was still picked as a returning regular, so a guest sleeping in the apartment sent a paid birthday request through the inbox. Their simulated messages and comments now go to another regular (or a new fan) while they are in the story. Before they have turned up, their handle still writes, in their voice, as before. Only the messages that would have been theirs change.

## 0.99.41

- A day-long time skip that ends at dusk stays that evening. A reply's montage opened on "late morning" and ended on the couch at dusk; the waking-up rule (a long skip that mentions the morning lands at 7:30 AM) moved it to the next morning. Now whichever part of the day a reply names last decides: dusk, evening, night or bedtime leaves the clock where the reply put it.
- "We spend the rest of the day …" in the player's message takes the clock to the evening at least, like "later that evening".
- Fixed "Next on the clock" saying "4 h 45 min ago" for something still to come more than an hour away.
- Weather is as of when it was set: after four hours of story time it is no longer shown until someone sets it again ("Sunrise breaking" was still the weather at dusk).

## 0.99.40

- An agreed plan tied to a day ("ten minutes tonight before Saturday's meet") now reads as past once that day has gone: it is listed as "AGREED, and its day has passed". Before, it stayed a plain AGREED plan for a week and the story brought it up as still to come. Every agreement or proposal from an earlier day also shows the day it was made.
- A weekday named in a fact, a thread or a plan counts like "tonight" or "tomorrow": a fact from an earlier day that names one says when it was said, and a thread whose named day has passed moves to "Plans whose day has passed".

## 0.99.39

- New switchable pack **Complete people** (`packs/complete-people.pack.json`, off until switched on per chat). Everyone in the scene has the basics: gender, pronouns, age, anatomy and looks. Each is read from wherever the chat keeps it (set by hand, an NPC profile, the campaign's cast values, body measurements and facts). What is missing is filled after a reply: first from the chat's own text (an age written out, pronouns from how the description and facts refer to them, anatomy from gender, marked assumed), then with one background model call for what is left. Saved as the player's `person.set` and `anatomy.set`, so tracking cannot change them; the prompt shows them as a "who:" line. People the NPC pack will profile wait for it.
- Continuum app: People marks "missing: …" on each person (also clothes, an In bed profile or love languages when those packs are on); each person has **Basics**: what is known, **Fill in now**, and a form for age, gender, pronouns and anatomy.
- A campaign update now adds In bed profiles the campaign writes to a chat that lacks them (a chat begun before the campaign had them); a profile the chat already has stays.
- New ops `person.config`, `person.set`, `person.tried`.

## 0.99.38

- Outfits pack: no outfit is picked on its own while sex is happening (recorded touching or an act, or explicit words in the latest two story lines); only the People buttons pick then. The pick prompt now says anyone shown having sex or bared for it is naked, and asks for clothes only: a made-up piece that covers nothing (jewelry, a piercing) is dropped. Re-picking (or picking "naked") now also takes off picked jewelry. A pick had dressed someone mid-scene in lingerie and a second copy of their piercing.

## 0.99.37

- New switchable pack **Outfits** (`packs/outfits.pack.json`, off until switched on per chat). When someone in the scene has no clothes recorded (not someone known naked), the background model picks what they are wearing after a reply: from their description, facts about their clothes, the clothes they own and have put away, the place, the hour, the weather, the day's events and a shoot plan's wardrobe, and the latest story lines. One call for everyone who needs it, only when someone does; anyone picked for is not asked about again for six hours. Picks may also be "naked" (asleep in bed, say).
- A pick is real worn clothing (closet pieces are taken from where they are kept), marked "[picked, not yet described]" in the prompt until a reply names it. A garment the story puts on them over the same part of the body replaces the pick: a closet piece goes back where it was, a made-up piece goes away.
- Continuum app: phone → People has **Dress everyone here** (people with unknown or only picked clothes; the story's own clothes stay) and, on each person, **Pick an outfit** / **Pick another outfit** (replaces what they have on). Picked pieces show "picked, not yet in the story".
- New ops `outfit.config`, `outfit.pick`, `outfit.tried` (by the pack, the writer or by hand) and `outfit.shown` (tracking).

## 0.99.36

- The prompt's Projects list now says how many videos (or other projects) have been made and how many are posted, and that any shoot still to come is the next one, never the first; a guest's first time on set is only theirs. A story that listed each video but never totaled them had called the fifth one "his first proper film".

## 0.99.35

- New lore pack **Lore: Marijuana** (`packs/lore-cannabis.pack.json`, off until switched on per chat): real-world reference sent only when its terms come up, at most three entries a reply. It covers strains and terpenes, ways to use it and the gear (joints to dabs, edibles and tinctures), and how it feels and doses (the high, munchies, greening out, tolerance, sex, the morning after). Its note has experienced smokers handle it like regulars and newcomers like newcomers. Everyday words (a knee joint, a coffee grinder, a waxing appointment, dabbing at tears) bring nothing. No law or prices; how high anyone is stays with the story and the Vices pack.

## 0.99.34

- The Continuum app's People screen shows what everyone is wearing. The list gives each person a "wearing:" line, you included (you are always listed first now). Tapping someone shows each piece they have on with its notes, what they carry, and which parts are bare or see-through. "Nothing recorded" means the story decides.
- When a story has no scene set, the app and the prompt count the player's own place as where the story is.

## 0.99.33

Fixes from an audit of a long story (1,381 messages):

- A campaign update that renamed a room ("Bathroom" to a named person's bathroom) added the room a second time, so every move there failed as ambiguous. Places now keep their ids across updates: a renamed place takes its new name, and copies made this way fold back into the original, with whatever was in them.
- A place the story names for the first time is filed sensibly. A restaurant named while the scene was a room at home used to become a room of the home; now it goes in the town. "Bedroom doorway" or "bedroom nightstand" is that bedroom, and a venue's patio or parking belongs to the venue.
- Moving the scene takes the people in it along. A scene moved to brunch, or to the bedroom ("we're all in my bedroom now"), used to leave everyone behind. A reply that leaves someone behind still moves them separately.
- The prompt's **Present** list follows the player. When tracking moved the player but not the scene, the list came out empty while two people were in the same room. A cutaway the story sets on purpose still stands.
- When a reply shows someone back within reach (a kiss, leaning over a shoulder) while tracking still has them alone in another room of the home, they are moved to the player. Someone calling from the other room is not moved.
- When the story turns up, tracking can no longer invent a second person for a fan the player already made a person ("Meet this fan").
- A plan tied to a day that has passed ("buy cuffs before tomorrow's shoot") is listed under **Plans whose day has passed** instead of as still to do. A proposal nobody answered for a day reads as an old proposal.
- Something delivered to where they were (desserts to go at a restaurant) counts as collected once they leave, instead of "waiting" for days.
- An unread text on someone else's phone shows its day when it is not from today. One older than two days is no longer shown, since they would have read it.

## 0.99.32

- New switchable pack **Love languages** for any story: each person has the love languages they feel most loved through and the ones they show love through, in order (`love.set`, by the campaign or the player, never the tracker). People in the scene carry one short line of them, and a rule has them show love their own way and visibly respond to gestures in their own language. Everyone knows their own. A short reference on the five languages goes to the story only when they come up.
- With the NPC profiles pack also on, the profile writer gives made-up people their love languages.
- The Continuum app's People screen lists you first, shows everyone's love languages, and sets them in order.

## 0.99.31

- In the Continuum app, when your message is the last one with no reply after it (the reply failed, or you deleted it), the button under the story reads **Write the reply** and writes one. Before, Regenerate only showed under a reply, so there was no way to get one without sending again.
- The app's server log records why a turn failed.

## 0.99.30

- A fan request that arrives during a time skip gets its full 72 hours to answer from when the skip ends. A three-day skip used to expire requests you never saw.
- The Continuum app's phone shows **While you were away** for a day after a skip of six hours or more: comments, messages and requests that came in (how many are waiting, how many expired) and what was earned.
- The Continuum app's phone has **Skip ahead…**, a testing tool: it moves the story clock by the hours or days you choose and does the minimum on the fan page along the way. It accepts new requests (except from fans who wrote something creepy), sends made things, holds calls and paid meetups at their booked time, pays bills that come due, and answers up to 10 comments at the end. A summary goes into your message box, saying that each meetup stayed a simple paid meetup, so the story builds nothing more on it.

## 0.99.29

- The Continuum app's fan page has the rest of the fan desk: **Meet this fan** (draft the person behind a handle, review and edit it, then save), **Auto-reply** on Comments (the model answers 3, 5 or 10 unanswered comments in the creators' voices), **Tag a business** on comments and conversations, and a **Shops** tab with each business's referrals, perks and tagging on a release.
- In the app, a button that failed after a wait (Get newer from SillyTavern, Bring it up) stayed greyed out: it reads its button before the wait now.

## 0.99.28

- The phone's fan page has a **Stats** tab: followers, subscribers, views and earnings, and each video newest first with its views, copies sold, sales and the new subscribers it brought. **Bring it up** writes those numbers into your message, shown to whoever is with you, so the story can discuss them.

## 0.99.27

- Someone who leaves home without the player is now moved out in the same reply (to where they're going, or to town), and a stated return ("back by one") becomes an event. A housemate who left for the gym stayed in the entry hall for the engine, so the story treated her as still home and brought her back hours early.
- The wrong-weekday check also catches the mood of the day: "the apartment's Sunday hush" or "lazy Sunday contentment" on a Monday is put right in what the model reads, and the next reply is told the real day.
- Reply repair matches words the checker quoted without the reply's *italics* marks, and keeps the italics balanced. A reply that gave the player's character lines of dialogue was left as it was, because the quote didn't match "word for word".

## 0.99.26

- **NPC profiles pack** (`packs/npcs.pack.json`, switchable): people the story makes up get a full profile once, written by the background model from the lines where they appeared and the facts about them, keeping what the story established and listing contradictions. It covers age, pronouns, origin, job, home, ties, looks, background, personality, voice, anatomy, stances and an In bed profile. Existing anatomy, voice sheets, stances and In bed profiles are kept. One call per new person after a reply (`src/npcwriter.js`), or on demand; the model answers in a one-field-per-line format (long JSON came back broken from a real tracking model), and a second short call writes the In bed profile when the first left it blank.
- New ops `npc.config` (pack), `npc.profile` (locked identity: the tracker cannot set it) and `npc.tried`. While a profiled person is in the scene, the Present line starts with `who:` and their identity; when they are elsewhere, they get a short identity. Character descriptions were never in the prompt before, so made-up people had nothing lasting there.
- Continuum app: People lists who the story made up, with their profile, **Write profile now** / **Rewrite profile**, and the player's own corrections.

## 0.99.25

- **Minimum payments:** a debt can have a minimum payment due by its date (`debt.set` `min`), such as a credit card. The story notes, Needs you, the objective bar and the Bank app show the minimum, and Pay suggests it. Paying down the balance counts toward the minimum first; once it is met, nothing more is due until the next bill.
- **Bill notice:** `bill.set` `noticeDays` adds a bill to its debt that many days before it is due, with the debt's due date set to the bill's day. `min: true` makes a bill add a new minimum to a card instead of adding to the balance.
- Campaign export keeps a bill's debt, notice and minimum.

## 0.99.24

- The objective bar (rent, for example) now counts shared accounts, such as a business account that platform payouts go to, as well as each person's own accounts. Accounts whose name says the money is held or set aside (pending payouts, a tax reserve) still don't count. Before, money earned into a shared account never showed against the bill.

## 0.99.23

- A planned shoot whose video got filmed another way (a camera rolling on its project, a take logged, the video posted) is now closed as filmed, at its first take or its release. Before, the plan stayed open and the story notes kept calling it "not filmed yet", so characters offered to film a video that was already out.

## 0.99.22 (2026-12-24)
- Continuum: a campaign library on the Settings page (campaigns, worlds, packs): add a campaign file or bundle, or take what is newer in SillyTavern's library (admin). Newer versions win; older ones are never put back. A campaign with a cast is checked with its names filled in, as it is played.
- Continuum: a story whose campaign (or world) has a newer copy in the library offers **Update to …** in its ⋯ menu: the engine's update, as SillyTavern's "Update rules and buttons", keeping everything played.

## 0.99.21 (2026-12-24)
- Continuum: a new release reaches phones on the first reload, even behind a proxy that keeps scripts and styles for a while (Nginx Proxy Manager's "Cache Assets"). The page asks for app.js and app.css under a fingerprint of their contents.
- Continuum: pictures from SillyTavern chats come from `/api/st-image?f=…` instead of an address ending in `.png`, which such a proxy would cache and could hand to someone who isn't signed in.

## 0.99.20 (2026-12-24)
- Continuum: the phone opens from a round button in the top bar, with its count of what's new, in place of the bar along the bottom of the screen. On a narrow screen the top bar drops the weekday and tightens the faces so the time always shows.

## 0.99.19 (2026-12-24)
- Turning the phone no longer drops you at a random spot in the chat, in Continuum or in SillyTavern. The chat remembers the message you were reading (or that you were at the bottom) and puts you back there once the new width settles. Browsers without scroll anchoring, such as Safari on iPhone, were hit hardest.

## 0.99.18 (2026-12-24)
- Continuum's fan app has the fan desk's tools. Fans: one conversation per fan (comments, messages both ways, requests), with a reply or private message, Offer a price (what, total, days, hours for a meetup), Talk about this (puts the conversation in front of everyone here) and Done, and Block. Requests: Accept or Turn down (with the drafted reply when there is one), Counter (per minute for a call, per hour for a meetup), a call or meetup done for so long, and a private message to the fan. Comments: send or discard a drafted reply, pin, delete, a private message to the commenter, block. Show in chat puts a line in your message that shows one item to whoever is here.
- An open request older than the newest 40 messages still shows in the Requests tab.

## 0.99.17 (2026-12-24)
- Continuity: a reply that gives the player's own words to someone else ("She said 'more frequently than Sundays'" when the player had just said it) is caught by the engine itself, not only by the continuity check, and written again like any reply that goes the wrong way. The check also looks for words or wishes given to the wrong person.

## 0.99.16 (2026-12-24)
- Continuity: the check now catches a reply that forgets what was just settled for right now (whose turn it is, an agreed order such as who showers first, what someone said they would do next), including someone dressing when it was still their turn to shower.
- A reply built on a mistake, where changing a few words cannot make it right, is no longer patched word by word. Continuum writes it again at once with the correction ("Writing the reply again: …"; the wrong one stays as an earlier version, and it is tried again only once). In SillyTavern a warning says what went wrong, and the next Regenerate is told what is true.

## 0.99.15 (2026-12-24)
- Continuity: the core of the story notes can no longer be cut for space. Who is here, where they stand, relationships, limits, agreements, standing permissions, current conditions, bodies and contact, the most relevant established facts, memories and character traits, and the summaries of older messages always reach the model; only the rest (more facts, town news, prices, marketing and so on) is trimmed to fit. Before, a fixed 4,000-character size left a long story's notes with the time and the room and nothing else, and replies guessed (who was tied up, who said what).
- A warning shows once per chat when a fixed size cuts the story notes, with the setting that sizes them from the model's context.
- Continuum's settings have the switch for sizing the story notes from the model's context, and the fixed size for when it is off.
- Continuum: a setting saved while a chat is open now reaches that chat, and the open chat no longer saves its old copy of the settings back over it.
- A rule's note for "anyone" (such as needing the bathroom) speaks only for people in the scene, not for someone elsewhere or never met.
- A filmed video in the notes carries what happens in it, from its shoot plan, marked as the player's words when it says "me".
- An open thread from an earlier day says when it was opened, so its "today" or "tomorrow" reads as that day's.
- Fan items already listed as unanswered are not listed again as new, and the same promotion post in the last day is listed once with how many.

## 0.99.14 (2026-12-24)
- Continuum (the app) has the shoot tools. The phone's Shoots app plans a video (start from a kind of video, beats with minutes and framing, room, wardrobe, props, who is in it and who helps), starts, edits or drops a plan, pitches it into your message, edits a filmed shoot with its score (pick the editor and the thumbnail and see the score change), posts it with a price, and shows its takes. Videos finished in the story without the shoot tools are under Ready to post.
- While a shoot is on set, a director bar sits above the message box: Record and Cut, Next beat, Angle (framing, hand the camera over, set it down, pick the camera), Retake, Mark, Out of character, Keep it or Back to plan when it goes off script, and Wrap. What happens in the room is a line in your message that counts when you send it ("On send: Record"); marks and beats change at once. It shrinks to one line.
- Fixed: a phone or camera someone was holding was never offered as a camera for a shoot, and things people carried were never listed as props (also in SillyTavern's director bar and Shoots screen).
- Fixed: the phone bar showed a stray "}" after a fan's message.

## 0.99.13 (2026-12-24)
- When someone's hips are uncovered, the scene notes say what their body has ("body has: vulva, breasts"); with anatomy set by hand (`anatomy.set`), they also say what it lacks ("no penis"). A reply can no longer give a character parts the story never gave them, which happened with characters added mid-story whose description said nothing of their body.

## 0.99.12 (2026-12-24)
- The app has the Review tab: open "Review tracking…" from the story's ⋯ menu. It lists the changes the tracker proposed but the engine refused, with the reason; correct one and apply it, or dismiss it. It also shows repaired replies (with Undo), continuity slips, your fixes lost from a removed reply (Restore), and a box to apply your own fix as JSON.

## 0.99.11 (2026-12-24)
- Less clutter on the app's story screen: the top bar is solid, so the story no longer shows through it. A reply's fixes fold into one "Fixed in this reply" line you can open, plain notices fade after ten seconds, and every notice can be dismissed. The objective chip (rent) shows only when it is due within three days or overdue. The phone bar names a fan once.
- You can leave the app while a reply is written: the server finishes and saves it either way. If the connection drops (the phone sleeps, you switch apps), the page now catches up from the server when it can, instead of reporting an error and putting your sent message back in the box.
- SillyTavern's "?" silhouette placeholder no longer shows as a character's or persona's picture; the app shows their initial instead.

## 0.99.10 (2026-12-24)
- The Continuum app has a Personas page: make a persona, or change one's name and description (what the story model reads about who you play). Other fields brought over from SillyTavern stay, and stories playing as it follow its new name.
- A story's menu has "Who you play…": switch the persona for that story from the next turn. Personas that share a name show the start of their description.

## 0.99.9 (2026-12-24)
- The Continuum app has a Settings page: the model for tracking, which checks run, what the model reads, fan and news writing, and the picture workflow, each saved as you change it and checked on the server. An admin also edits the shared model connections there (model, address, and a write-only key).
- The app can be added to a phone's home screen: a web app manifest, a stand-in icon (a gold C until the real art is made) and room for the status bar when it runs full screen.
- The player guide has a section on playing in the app.

## 0.99.8 (2026-12-24)
- Pictures in the Continuum app: "Picture this scene…" in the story's menu offers the director's views (the scene, wide, portrait, close-up, through your eyes, the room only). ComfyUI makes the picture with your SillyTavern Image Generation settings and workflow while the story goes on, and it lands in the story like a SillyTavern picture (left out of what the model reads). The engine's own /imagine works in the app too. Pictures in chats brought over from SillyTavern now show.
- Bringing your SillyTavern setup over also takes Image Generation's settings (only those for pictures, never a stored password) and your ComfyUI workflows.
- Regenerate refuses when the last message is a picture, instead of replacing it.

## 0.99.7 (2026-12-24)
- The Continuum app's phone gets a Story so far app: the summaries of an earlier chat (when this one continues it) and of this chat's older parts, in the story's own type.
- A story with no fan page, money or texts keeps a journal instead of a phone, as the approved design has it: the same apps (calendar, people, map, story so far) with a book's look, opened from the journal tab. Nothing about it is tied to one campaign: the story's own data decides.

## 0.99.6 (2026-12-24)
- In the Continuum app you can write and send your next move as soon as the reply is in: tracking, summaries, fan messages and news run on after it ("Updating the world…"), and a move sent meanwhile waits on the server ("Waiting for the world to catch up…") and goes out once the world is up to date, so the model never writes from a stale world. The phone's buttons wait the same way instead of saying the story is busy.

## 0.99.5 (2026-12-24)
- The Continuum app can continue a story in a new chat, as the extension does: the older story is summarized, a new chat with the same character and persona starts from the world as it stands, and the last stretch is handed to the model until the first exchange is done. The new chat says where it came from, with a link back. It is in the story's own menu (the … in the top bar, or beside the title on a wide screen), with Rename and Save as a SillyTavern file.
- What you were typing on the app's phone is kept when a reply finishes and the phone redraws.

## 0.99.4 (2026-12-24)
- The Continuum app's phone now does things, as the player: pay a debt or move money in the bank app; text someone (the text also goes into your next message, so the story sees it); reply to fan messages and comments, accept or turn down a fan's request and mark it delivered to get paid; mark messages read. Each button is one of the player's own ops, checked by the engine like the dashboard's; the browser only names the action.

## 0.99.3 (2026-12-24)
- The Continuum app gets its story stage, the layout chosen from the design options: the story reads like a book under the time, place and who is here; the next event and the objective sit above the writing box; the player's phone pulls up from the bottom (on a wide screen the scene is on the left and the phone stays open on the right). The phone has an app for each kind of thing the story keeps, and only those: the fan page, texts, bank, calendar, people, map and shoots.
- New in the app: start a story (character, who you play, a campaign from the library, the opening greeting), edit, hide and delete messages (an edited reply is tracked again, and your own ops follow your edited words), and your message shows the moment you send it. A second send while a turn is running gets a clear "still busy" instead of stopping the first.

## 0.99.2 (2026-12-24)
- The Continuum app can play: write a message and the reply streams in; Regenerate keeps the old reply as a version you can go back to; Stop keeps what was written. After each reply the engine tracks it and runs summaries, fans, news and the shared world's history on the server, as it does in SillyTavern. The story prompt is built as SillyTavern builds it (checked against a real request: the same instructions in the same order and the same recent history word for word). An admin brings over the SillyTavern setup in one step: characters, personas, model connections with their presets, the engine's settings, and the world's history and news; keys stay on the server.
- The extension reads and writes the shared world, news and library files through its host, and the time-skip step before a reply lives in src/turnprep.js, so SillyTavern and the app run the same code. Nothing changes in play.

## 0.99.1 (2026-12-24)
- First step of the Continuum app (app/, see app/README.md): a web server that runs the engine itself, with accounts for several people, chat import from SillyTavern (upload, or from its data folder) and export back byte for byte, and a read-only story view with the world's clock, place, objective, money and what needs you. Replay points are saved in the app's database, so a long chat opens fast after the first time. The SillyTavern extension is unchanged.

## 0.99.0 (2026-12-24)
- The engine reaches SillyTavern only through one host layer (src/host.js, docs/HOST.md). Toasts, panel refreshes, opening a new chat, hiding a message and making a picture go through it, so the same engine can run in the Continuum app on its own server. Nothing changes for players.

## 0.98.13 (2026-12-23)
- A light the story turns off or dims ("she kills the lamp") now lasts for that visit only. When the scene moves to another room, it goes back to the room's own light. Before, a bedroom stayed dark for days, so the reply was told "nobody can see details" and got none of the body details there: a model then confused a pussy piercing with a navel ring.
- Fingers on someone's pussy in the player's message ("tease her clit", "explore it with my fingers") count as touching their hips for that reply, so piercings and grooming there reach the reply that starts it, even in the dark. The tracker can record it as the contact kind hand-pussy.

## 0.98.12 (2026-12-23)
- Delivering a fan's request closes the open threads and schedule entries for making it: ones that name the fan and that kind of work (filming, recording or sending a custom; a meetup; a call). Before, "Film the fan's custom" stayed due after the video was sent and paid for, and the story kept planning the shoot.

## 0.98.11 (2026-12-23)
- Fan platforms are silent in the story: the notes give only how many messages and comments wait unopened, with no lock-screen previews, and say never to show a phone buzzing or a fan's message arriving. Before, the previews had a fan's message light up a phone in nearly every scene. Fans come up when someone opens the platform or the player puts a conversation in focus.

## 0.98.10 (2026-12-23)
- Continuity check: what the player wrote happened, and a wait, plan or appointment the notes still show as pending counts as done once a message shows it done. Before, "the notes are right" let a stale wait (still waiting on a salon's reply) overrule the player's message that the appointment happened, and reply repair rewrote "that was today already" into "that's still coming".

## 0.98.9 (2026-12-23)
- Continuity check: the message right before the reply is read whole (up to 8000 characters), and older messages keep their end instead of their start. Before, a long reply was cut at 1500 characters, so "she sinks onto his cock" at its end was unseen, and the check "fixed" the next reply back to the earlier position.
- Continuity check: never lists where people are, their positions, clothes or what their bodies are doing right now; those change from message to message.

## 0.98.8 (2026-12-23)
- A reply that writes the player's character's moves beyond the player's message ("He glances at the lock screen", "the first drag of his tongue") is fixed in place: the check model rewrites just those words so the others act instead, and reply repair swaps them in (undo in the Review tab). Before, the reply stayed as written and only the next reply was told. Runs with "Keep the player's character the player's", reply repair and the continuity call on; only when the engine spots such a sentence.

## 0.98.7 (2026-12-23)
- New op `fan.rename` (by hand only): rename a fan, or merge them into another fan by renaming to that fan's handle. Their comments, messages, regular status, block and linked person move with them; each item keeps the handle it was written under, so the fan writer's words for it stay.

## 0.98.6 (2026-12-23)
- `fans.config` `variety`: every new fan gets a name of their own (never another fan's with different digits, like "pinecone" and "pinecone98"; made-up names from word lists share no word with recent fans), and canned comment and message lines skip the last 60 used. Off unless set, so existing chats replay exactly as before.
- Fan writer: sees the last 25 comments and 15 fan messages (was 12 comments) and is told each item needs its own angle and opening, with spent stock openers named.

## 0.98.5 (2026-12-23)
- Fan writer: a fan's answer to something the channel wrote takes only the mood of its canned gist, never the gist's price. Before, the check on the writer's words required the gist's dollar amount, so "so what do I get for $50?" forced "$50" into answers about a $350 custom, and words without it were thrown away (the canned line showed instead).
- The writer now sees the fan's own custom (what, price, status) when they answer, and an answer may only name amounts already in the conversation.

## 0.98.4 (2026-12-23)
- A message a character types out in a reply while a fan's item is in focus is kept as a draft for that fan, and sent when the reply shows it going out. When the player then says they send it ("I send the message"), the draft is sent. Before, the tracker often missed it, because the words were in the previous reply.
- Sending a video, photos or audio to the fan who ordered it delivers their accepted custom, and they pay.
- A take on a camera nobody holds ("the camera it was shot on") can be sent by anyone in the story; before, nobody could send it.

## 0.98.3 (2026-12-23)
- Meet this fan: the draft reads the story's lines that mention the fan (up to eight, newest), so it keeps what the story already says about them, above all whether the characters call them "she" or "he". Before, it read only what the fan wrote, and a fan the story called "she" could come out a man.
- The draft screen has a choice of who is behind the handle (as the story has them, a woman, a man, nonbinary); Regenerate uses it, and a draft that comes back as another gender is tried once more, then flagged.

## 0.98.2 (2026-12-23)
- Every open request on the fan desk has a message box: a private message to that fan about it, without answering the request. Before, a fan who had only sent a request could not be messaged anywhere (the Messages tab leaves out fans with nothing but a request).

## 0.98.1 (2026-12-23)
- A core fact shows even when it has keywords and none came up in the recent messages (keyed facts otherwise wait for a keyword).

## 0.98.0 (2026-12-23)
- Fan quote check: when a reply puts a fan's name next to a quote, the engine compares it with what that fan really wrote. A misquote is swapped for the fan's real words (or noted, when the words were another fan's or the fan wrote nothing), and the next reply is told.
- A reply to a comment is filed under the fan the reply names: when the tracker picks the same words from another fan (two "Short for the price" comments), the answer moves to the right fan's comment.
- Separate continuity check: one extra call to the tracking model after each reply, with one job: list what the reply got wrong against the notes, every fact and the recent messages (where earlier messages disagree with the notes, the notes win), with the exact words and the fix. Its findings go through reply repair. A setting turns it off.
- "core" facts: a fact tagged `core` (by the campaign or by hand; `fact.set` can now set tags, never from the tracker) is always in the notes. Long notes used to trim backstory such as when the characters lost their jobs.
- Platform money in the notes also says when all the held money will have cleared.

## 0.97.0 (2026-12-23)
- Reply repair: a continuity slip can carry the exact wrong words and the true ones (`slip.add` `find`/`fix`), and the engine swaps them in the reply itself, so the reply on screen is corrected right away. Only exact, single matches of a few words change (at most three per reply); what can't be swapped goes to the Review tab, and the next reply is corrected as before. A toast says what changed; the Review tab lists repaired replies with an Undo. A setting turns it off.
- The tracker is asked to check every reply for slips (past events, how long ago, dates, money, accounts, who said what).
- The player guide explains choosing a steadier model for tracking when the story model makes things up.

## 0.96.0 (2026-12-23)
- Continuity check: the tracker may note a slip (`slip.add`: what the reply claimed, what is true) when a reply plainly contradicts the notes or the chat: a past event that never happened, a wrong time span, a fan's words or request that differ from the platform page. The next reply gets a short correction, and the panel's Review tab lists the slips. A setting turns it off.
- Platform money in the notes now says what can be cashed out, the payout minimum (and that less than it can't be withdrawn), and when the next held sales clear and are paid out.

## 0.95.0 (2026-12-23)
- Cash out: the dashboard's Fans page has an Earnings card (ready to cash out, on hold, paid out) with a "Cash out $X" button, and the platform page's Earnings has the same button. It sends what has cleared to the payout account now, from the platform's minimum; held sales stay held, and the card says when the next ones clear. The automatic daily payouts are unchanged.
- `outlet.payout` takes only cleared money (before, it paid out held sales too), says when the next sales clear when nothing has, and may come from the tracker when someone cashes out in the story ("I hit withdraw"). The side panel's button is now "Cash out $X", cleared money only.

## 0.94.4 (2026-12-23)
- Dashboard, Fans on a phone: the studio card took most of the screen and the fan desk got the sliver left over, its list scrolling inside a few lines. Now the page scrolls past the card and the desk is as tall as the screen between the header and the menu.

## 0.94.3 (2026-12-23)
- Fix: with paid meetups on (0.90), a fan's ordinary request could come out as a meetup with no due date, which threw an error and made the whole clock move fail. Time then did not pass at all (a two-hour skip was dropped). Meetups now come only from their own branch.

## 0.94.2 (2026-12-23)
- Fans never text a phone. The tracker can no longer record a text or an awaited reply between someone and a fan username (a reply on the platform had been logged as a phone text to another fan, and the model then invented that fan's answers).
- The fan-news filter knows a fan by their short name too ("marrow" is marrow58), so a fact like "marrow confirmed… and asked for…" that the platform does not have is no longer saved.
- A fact that says "tonight", "tomorrow", "today" or "this morning" shows the day it was said once that day is over ("(said Wednesday, October 7)"), so yesterday's "tonight" no longer reads as today.
- The facts note adds: what happened before is only what the notes and the chat show; never invent a past event ("yesterday I…").

## 0.94.1 (2026-12-22)
- The last line the model reads gives the day of the week with the time: "If anyone mentions the day or time, it is Thursday, 9:23 AM."
- When one of the last three replies called today another weekday ("on a Friday morning", "it's Friday", "happy Friday"), the next reply is told "Today is Thursday, not Friday." Plans for another day ("on Friday we film") are left alone.
- In the copy of earlier replies the model reads, a reply that called its own day another weekday says the real one, so the mistake is not copied. The saved chat is unchanged. Setting: `dayHistory` (on).

## 0.94.0 (2026-12-22)
- The player's character is the player's. Every reply's closing notes say so: write what the others do, say and feel and how the player's message lands on them; never add the player's character's next move, words or thoughts. Setting: `playerAgency` (on).
- A check of the last reply: when it moved the player's character past their message ("he tongues up to her clit…" after a message that stopped at the underwear), the next reply gets a correction quoting it. What the player's own message did may be retold; watching them in a video does not count; with no pronoun in the cast picks, only their name counts.
- Intimate narration pack 1.2.0: the foreplay, sex and oral notes say the player's character does only what the player's message says, told through how it feels to the other.
- Fix: the pet-phrase reminders (0.86) never fired in a chat, for the same reason as the tone check: they were handed the off-story filter.

## 0.93.2 (2026-12-22)
- Fix: the tone check (0.92's "flatter than they really are" and 0.93.1's "leaned on giggling") never fired in a chat. It was handed the filter for off-story messages, so it read none of the story replies. It now reads them.

## 0.93.1 (2026-12-22)
- The tone check works both ways. When one of a character's tone signs (a giggle, a laugh) shows in three of their last four replies, the next reply is told it has turned into filler: none of it in the narration, the fun comes from what they say, and a quiet or tender beat is them too. A model that follows the notes closely no longer piles up giggles.
- In the copy of earlier replies the model reads, a laugh as a sentence of its own ("She giggles.") comes out when it shows in three of the last ten replies, like other repeated gestures. The saved chat is unchanged.

## 0.93.0 (2026-12-22)
- Time the player's message skips counts before the reply. "Two hours later", "after half an hour", or an activity told as done (a movie, episodes, a nap, the gym, yoga, a run, a meal, a shower, shopping) moves the clock first, recorded on the player's message, so fans, texts and routines have happened by the time a character looks. A toast says how much; the tracker then leaves the time of that turn alone. A skip of half an hour or more also sets down a fan conversation that was on the table. Suggestions in speech ("how about a movie?") and things only started do not count. Setting: `autoSkip` (on).
- The notes always say what anyone opening a fan platform finds: exactly what is new since they last looked, or "nothing new", and who has not answered a message, reply or offer yet. A character who checks the page on their own no longer finds made-up replies.
- The tracker can no longer save a scene summary or a to-do saying a fan answered (the summary is dropped, the rest of the scene kept), as it already could not save one as a fact.

## 0.92.0 (2026-12-22)
- Personality that holds. A voice can now give a character a **home mood** (`home`: the mood they come back to) and **tone signs** (`tone: { signs, drift }`: words that show their personality in a reply, such as laughs, teasing or "!", and words that show it slipping).
- The story notes show a passing mood beside the home one ("mood: dry, calm (usually bubbly; back to it once this passes)"), and the tracker is told a passing mood goes back to the usual one, so one flat reply no longer sets the next.
- Tone check: when at most one of a character's last four replies shows their tone signs, the last lines before the reply remind the model who they are, with one of their example lines. It stops by itself once they are back. Setting: `toneCheck` (on).

## 0.91.1 (2026-12-22)
- The model's copy of earlier replies also loses a character's habit of turning to someone by name to give a direction ("And Sam — read it to me first" becomes "Read it to me first") once it shows in one reply in ten, stage-beat filler lines ("A pause while she works through it.") once they fill a third of the replies, and repeated gestures from one reply in seven (was one in five). The chat itself is unchanged.

## 0.91.0 (2026-12-22)
- Fan desk: the Inbox tab is now **Messages**, one card per fan with the whole conversation in order (their comments, your public replies, private messages both ways, offers and requests), a reply box under it and a "waiting for you" mark when they wrote last.
- **💬 Talk about this** on a conversation puts only that fan's whole conversation in front of the characters; everything else on the page is held back ("N others wait for later") until **✓ Done with this one** or another conversation is opened. The story model sees one thing at a time.
- **💲 Offer a price**: name your price (and days to deliver) for a custom a fan asked for in messages. It becomes a request, and the fan answers a while later: usually yes at a fair price for the channel's size, sometimes a haggle (a lower price you then accept, decline or counter), sometimes no. The answer arrives as their message, in their words. A paid meetup can be offered too, priced for the whole evening (total, hours, and when). New op `request.offer`; the tracker can record it too, when the story shows a price sent.

## 0.90.1 (2026-12-22)
- A character no longer turns into a manager. The tracker had written dozens of passing instructions as "<Name>'s rule…" facts ("Sam isn't to…", "read it to me first"), and the story model, reading a rulebook in that character's name, played them restating and enforcing rules. The tracker now records only what both agreed to keep, as what they agreed, never one person's rule or a plan for the next hour; and the facts section says settled things show quietly, with nobody reciting or enforcing them.

## 0.90.0 (2026-12-22)
- Fan prices follow the real market. The starting prices already match beginner creators' rates (custom video $60–200, photo sets $25–60, calls $4–8 a minute). Now offers rise with subscribers, as real creators' rates do: ×1.75 from 100 subscribers, ×3.5 from 1,000, ×6 from 10,000 (calls by the square root of that); `priceGrowth` (0–1) turns it down.
- Wealthy fans: with `richShare` set (fans.config), that share of requests come from a wealthy fan offering 3 to 6 times as much, and the fan writer makes them sound like it.
- High-end clientele: `premium` (0–1) for later in a story: offers ×2.5, and 40% fewer requests and calls.
- Paid meetups: with `meets: 1` (fans.config), fans may offer to pay to meet in person, from 10 subscribers on (`meetShare` of messages, 3% by default). The price is by the hour, from surveyed independent companion rates (median about $300 an hour): $180–420 an hour for a new channel, 1 to 3 hours, growing with the channel; a wealthy fan offers 3 to 6 times that, sometimes for a whole night. You counter by the hour, and the money is paid in person into the payout account, with no platform fee. The fan desk and panel show hours at an hourly rate and take the hours you actually met.
- The fan writer no longer adds a price to a fan's words when the fan's message has none (a comment suggesting a video idea had offered "15 bucks", which the story then used).

## 0.89.0 (2026-12-22)
- Fan desk: **🤝 Meet this fan** on a comment or message drafts the person behind the handle for a meetup, in one model call, from everything the fan wrote and everything the channel wrote back. The draft has a full name, an age of 21 or older, gender, anatomy, looks, a job and life, a personality, a voice sheet, 8 to 14 stances (mostly sex acts from the switched-on catalog, with at least one hard limit) and an In bed profile. A fan who wrote creepy things is pushy in personality, with real limits. You review the draft and can edit any field or regenerate it; nothing is saved until you press Save. Saving records it as your own changes.
- Until they turn up, the story knows them only by their handle: no name, traits or voice in the prompt, and no texting. The tracker moves the same character in when they arrive, under their handle or their name, instead of adding a new one. Their later fan messages are written in their voice. The fan desk shows their name beside the handle.
- Auto-reply (0.88.0) no longer picks its comments with randomness inside the engine's state code; the button press brings it, as the engine's rules require.

## 0.88.1 (2026-12-22)
- Fan answers: a fan's message back after a reply or a private message now answers what was said to them. It had been a canned line picked at random ("so when can we meet?" in answer to "what did you have in mind?"). A fan who was asked a question always answers it, and the fan writer gets the channel's words, the fan's earlier comment and the order to answer the question with concrete details; the canned line only sets the fan's mood. When a comment got both a public reply and a private message, only the private message gets an answer. A fan counts as creepy only for creepy comments written before they were answered (a later one had turned an earlier answer creepy). Answers already in a chat are fixed too.

## 0.88.0 (2026-12-22)
- Fan desk: **✨ Auto-reply** on the Comments tab answers 3, 5 or 10 unanswered comments, picked at random from the newest 40, in one model call. Each reply is written as one of the channel's creators in their own voice: a character from their voice sheet, the player from lines they have said in the story. The replies are recorded as if typed on the desk, so they bring the usual regulars, kept subscribers and shares. Comments from a fan who wrote anything creepy are never picked. Replies stay public-safe: nothing off camera, no promises of videos, customs, prices or meetups.

## 0.87.2 (2026-12-22)
- Notes size: when the notes are sized from the model's context, they may now take up to 64,000 characters (was 24,000). A long story's notes (marketing, releases, prices, older facts) had passed 24,000 and were cut even when the context had room for them. With a 65,536-token context and the share at 20%, about 46,000 characters fit.

## 0.87.1 (2026-12-22)
- Habits: the model kept writing "Right." and "her eyebrows go up" while the prompt told it not to, because nearly every earlier reply it reread still had them. Now, in the copy of the chat the model reads, a character's one-word tics (said as a sentence, or opening one: "Right, but…") and repeated gestures are taken out of their earlier replies, along with one-word lines their voice sheet bans. Your saved chat is not changed. A setting turns it off.

## 0.87.0 (2026-12-22)
- Pet phrases: a word said as a whole sentence again and again ("Right." opening most replies) now counts as a pet phrase. It needs twice the usual share, so an everyday "Yeah." now and then does not.
- Repeated gestures: when the narration keeps giving a character the same gesture ("her eyebrows go up", "she tips her head") in a fifth or more of their last 30 replies, the reply is told to leave it out and show their reactions another way. It is a reminder only, with nothing to ban.

## 0.86.8 (2026-12-22)
- Marketing: promotion sites have only the rules the campaign gives them (such as posting limits). The prompt says so, and the tracker no longer records rules a character "reads" on a site (a required consent statement, no editing), which had become facts the story then kept to.

## 0.86.7 (2026-12-22)
- Marketing: when the tracker records again a promotion post already made (with a dashboard button or by hand on the message before), the same video on the same site within 2 hours, it is not counted as a second post. A second post had cost views to site fatigue and used up a weekly posting slot, risking a ban. It also fixes ones already in a chat. The same account recorded again (any capitals, with or without @) is nothing new instead of waiting in Review.

## 0.86.6 (2026-12-22)
- Standing go-aheads: one the tracker recorded the wrong way round ("Robin may film Robin", when Sam gave Robin the go-ahead to film Sam) is turned round, so the right character is told to use it. It also fixes ones already in a chat. The tracker is told which name is which, and that a blanket permission is always a go-ahead, never only a fact.

## 0.86.5 (2026-12-22)
- Dashboard: a page for the fan platform's creator dashboard, named after the platform (a top tab on wide screens; under More on a phone or a foldable's front screen). It shows followers, subscribers and views; each posted video, newest first, with its price, views, sales, money, comments, quality and how far along its views are; **What fans see in it**, the description fans react to, written from the messages recorded on camera; earnings (on hold, ready, paid out, with the fee, hold and minimum payout); prices; and a link to Shoots when a finished video is not posted yet.

## 0.86.4 (2026-12-22)
- The tracker posts a video when the story posts it: it no longer needs an agreed release agreement first (a video posted in the story waited in Review for one). A linked agreement that someone declined or withdrew still stops it.

## 0.86.3 (2026-12-22)
- Dashboard, Shoots: a **Ready to post** list for videos finished in the story but not posted, with the same Post form (title, platform, price) as a filmed shoot. A video made without the shoot tools, or planned there and then filmed in the story, had no Post button anywhere; the tracker can post one only when a release agreement is agreed, so it waited in Review.

## 0.86.2 (2026-12-22)
- Dashboard on a phone or a foldable's front screen: the bottom bar's last button is now **More** when the chat has Texts, Media, Shoots, Video sites or Marketing, and opens a page with each of them and the Tracker. Those pages were only in the wide layout's top tabs, so the front screen could not reach them. More carries the unread texts badge.

## 0.86.1 (2026-12-22)
- American stories: "full stop" as the punctuation mark ("put a full stop in the middle") becomes "period", and "we're stood" or "I'm sat" becomes "standing" or "sitting", in the copy of earlier replies the model reads; both also count as British slips for the dialect check. A car coming to a full stop is left alone.

## 0.86.0 (2026-12-22)
- Tic tracker: a phrase a character says in many of their last 50 replies ("Here's what I'll say about…", "properly") is named in the reply prompt so the next reply says it another way, and listed under their Voice in the People tab with **Ban** (adds it, quoted, to their Never list, which replies are checked against) and **Fine** (it is how they talk: not flagged again). The recent-replies repetition check missed phrases that spread slowly over hundreds of messages. Everyday speech, names and places ("in the car") are not counted.
- Habits on the voice sheet: "topic words: what they do" lines (`habits` in `voice.set`, edited in People, then Voice), sent only when a topic word comes up in the last few messages, such as "title, caption, description: pitches three ideas at once".
- A voice sheet list that is full, or an entry that is too long, is no longer cut without a word: what was dropped is noted on the sheet, shown in the People tab with each list's count (for example "16/16 full"), and flagged in the Health tab until that field is set again.

## 0.85.1 (2026-12-22)
- An edited video that is not posted yet tells the story that naming and describing it is the fun part: ideas get thrown around and built on, and a good-enough title is picked fast. Given only the edit's weak spots, a character graded every title idea instead of pitching her own.

## 0.85.0 (2026-12-21)
- New pack: In bed: arousal and climax (`in-bed`, 18+, switchable, off until switched on per chat). Arousal builds each story minute from the act or contact someone is in, at the pace of their sex profile: some acts work fast on them, some slowly, and some can't finish them alone (they stop at "close"). The prompt gives each person's band (warming up, worked up, close, on the edge) with their tells for it and what they want next, one move at a time in order, plus their likes, no's and how they talk in bed. Options: who decides when someone comes (mixed by default: nobody comes before "close", and from "on the edge" they come unless someone holds back; or only your messages; or their body), discover profiles as you play, and tracking your own character's arousal (shown in their body; when they come is always your call). An orgasm is noticed when arousal drops from close; someone who can come again stays worked up, and someone who needs time builds nothing until it has passed.
- Sex profiles (`bed.profile`, set by the campaign or by hand) are edited in the People tab under each character's **In bed**. With discover on, the tab lists only what has come up in a scene, with the whole profile behind a spoilers toggle and a "Mark all as found out" button (`bed.reveal`).

## 0.84.4 (2026-12-21)
- A mark on a part of the body that clothes now cover says so ("— under clothes now, not visible"): with dried come still listed on his chest, a reply kept writing him bare-chested after he had buttoned a shirt over it.
- A dialect that says what someone is not ("American, never British") is not read as that dialect.
- The American speech line for American voices also names panties, pants and pussy, never knickers or trousers.

## 0.84.3 (2026-12-21)
- When every voice in the story is American, the facts, notes and summaries in Continuum's prompt get the same British-to-American wording as the earlier replies. They are written from the model's own replies, so a saved "a good bra and knickers" kept teaching it British words every turn. Lore entries are left as written.
- The British-to-American wording also covers the body word ("her cunt" becomes "her pussy"; the insult "you cunt" stays as written), "trousers" (pants) and "round his/her" (around). "Cunt" counts toward the "keep American English" cue.

## 0.84.2 (2026-12-21)
- Someone known to have nothing on is shown as "wearing: nothing (naked)" instead of "(nothing recorded)", which the model could read as unknown: a reply had invented knickers under a dropped robe and the tracker kept them as a fact. A look that says naked counts too.
- A worn thing put away in another room (yesterday's towel taken to the laundry) no longer marks its wearer naked: what they have on is unknown until the story says. Taking it off where they are still does.

## 0.84.1 (2026-12-21)
- A time skip of an hour or more now counts the routine of someone away from the player's character when its hours pass inside the skip (she left for work at 9:30 and the story skipped to 6:15 PM: her workday counts). Someone who stays with the player is the scene, and the story says what they did. Before, only skips of 12 hours or more counted, so a librarian who went to work all Saturday was told she had "skipped work".

## 0.84.0 (2026-12-21)
- Lore packs no longer share one limit of three entries: each pack sends at most its own few (its `loreLimit`), so a lingerie-heavy scene can't crowd out a Star Wars or toy entry. All packs together send at most 6 entries and 5,000 characters, both new settings in the Settings tab (Lore entries a reply, Lore characters a reply).
- Entries named in the newest message go first, so the slots go to what was just brought up rather than what has been talked about for a while. A pack's note is sent only when one of its entries is.

## 0.83.0 (2026-12-21)
- New pack: Lore: Lingerie (`lore-lingerie`, 18+, off until switched on). 86 entries describing lingerie in detail: bra styles, fit and closures, panty cuts, one-pieces, sleepwear and robes, corsets and shapewear, stockings, garters and hosiery, fabrics and laces, trims and accessories, costumes, men's underwear, dressing and undressing, the marks it leaves, care, cost, and how it reads on camera. Keys avoid everyday words, so Christmas stockings, a bathrobe or a shoelace bring nothing.
- Lore: Sex, toys and adult work 1.1.0: its lingerie entry moved to the new pack.

## 0.82.0 (2026-12-21)
- New pack: Lore: Sex, toys and adult work (`lore-adult`, 18+, off until switched on). 54 reference entries sent only when their terms come up: lube kinds and what each is safe with, vibrators, wands, suction toys, dildos, anal toys, strap-ons, cock rings, strokers, toy materials and cleaning, restraints, impact, clamps, wax, breath-play risks, safewords and aftercare, condoms, STI testing, birth control, vasectomy, squirting, lingerie, porn terms, and creator pricing, customs, camming, IDs and releases, leaks, privacy and taxes. Keys avoid everyday words, so "plug in my phone" or "coconut oil" in a recipe bring nothing.

## 0.81.2 (2026-12-21)
- After a time skip across a night (or of most of a day), what everyone wore goes back to their bedroom: the story says what they have on now. Glasses and jewelry stay on. A three-day skip had left a librarian in her work cardigan at a Friday dinner where the story put her in a sweater and jeans.
- A skip of a day or more counts meals as well as sleep, and a routine whose hours passed whole inside a skip of 12 hours or more counts as done (a skip from Tuesday to Friday had her "behind" at work).
- Upkeep rules can apply at or under a reading (`below`), for meters that run down, such as hygiene.

## 0.81.1 (2026-12-21)
- A regenerated reply keeps the fixes pasted on the reply it replaced, as a new swipe already did. A fix pasted on a reply and then regenerated had been lost.
- Rules can have a `closing` line: one short reminder sent at the very end of what the story model reads, after the player's message, while the rule is active.
- The repeated-opener note fires when three of the last five replies open with the same word (it needed three in a row).

## 0.81.0 (2026-12-21)
- Match faces: a new setting (Faces in pictures) keeps one person's face in pictures made with Generate, Still and Storyboard, from the photo portrait uploaded for them in the dashboard, through ComfyUI and IP-Adapter (PLUS FACE). It uses Image Generation's model and sampler, and saves the picture beside SillyTavern's own. Shots of two or more people, and people with no uploaded portrait, use the prompt alone. Face strength is a setting (0.6 by default).
- ComfyUI needs one small node for it, in extras/comfyui (see the README).

## 0.80.0 (2026-12-21)
- Director bar: **Still** (while the camera rolls) makes a picture of what that camera sees right now, kept out of the chat. The last few show in the bar, and the video's Picture prompts in the Media tab list them under "Stills taken while filming" once the take is recorded.
- Shoots: **Storyboard** on a planned or running shoot gives one picture prompt per beat from the plan (room, wardrobe, the beat's framing), with Generate, Copy prompt and Copy video prompt. What anyone wears or does right now is left out. POV and selfie beats are filmed by the player; other beats by whoever helps, or with the camera set down.

## 0.79.1 (2026-12-21)
- When a character's last three replies all open their speech with the same filler word ("Right."), the closing note tells the story model not to use it this reply. A reply copies the habits of the ones above it, so one tic had grown to 20 of 30 replies.
- American English: "trainers" becomes "sneakers" and "car park" becomes "parking lot", in the history sent to the model and in the style check.

## 0.79.0 (2026-12-21)
- Picture prompts for photos and videos taken in the story. In the dashboard's Media tab each photo and video has **Picture prompts**: a photo gets one moment, a video one for when the camera started rolling, each beat, each marked moment and its last moment. Each is rebuilt from the story as it stood at that message, with what that camera saw: who held it (or that it was set down), the framing (wide, medium, close, selfie, POV), a vertical phone or a horizontal set-down frame, visible clothing and skin, marks, the act and position, light and the room. The photo's title or the beat leads the prompt.
- **Generate** renders it with SillyTavern's Image Generation without posting it in the chat; the pictures show as thumbnails on the photo or video (kept in the chat's settings, up to six per moment). **Copy prompt**, and for videos **Copy video prompt**: plain sentences about what moves over about five seconds and how the camera moves, for outside video tools.
- New setting: picture prompts as tags (SDXL models) or plain sentences (Flux and newer).

## 0.78.2 (2026-12-21)
- The time notes say when the story began and which day it is ("This story began Monday, October 5, 2026, 9:15 AM: today is its day 2 (22 hours in)"). A reply on the second morning said "we're six days in". Not for a chat continued from another.
- A "for this scene" fact also ends six story hours after it was noted, not only when the scene moves: at home all day, Monday's scene notes were still sent on Tuesday. A fact whose text says "It's for this scene." (the tracker sometimes writes that instead of until:"scene") is now a scene fact, without those words or a trailing [id].
- British "be sat", "be stood" and "I'd quite like" are flagged, and put the American way in the earlier replies the model reads.

## 0.78.1 (2026-12-21)
- The story's notes name a released video by its listing title, the video it is and which release it was ("Real first timers" (the video "First night", their first release)), in the projects list, the platform's comments and the comments they have read. A planned shoot says it is not filmed yet, nobody has seen it and no comment is about it. A fan comment saying it "felt like I shouldn't have been watching" was taken to be about a planned voyeur video. The player's own narration keeps the plain listing title.

## 0.78.0 (2026-12-21)
- Lore packs: a pack can carry `lore`, real-world reference entries keyed on names, sent under [Reference] only when those names come up in the last four messages: at most three a reply (the pack's `loreLimit`) and about 2,600 characters, the best match first. Names match in any case; an everyday word written with a capital ("Force") matches only as written. See PACK-AUTHORING.

## 0.77.4 (2026-12-21)
- When every character's voice is American, the earlier story replies reach the model with British words put the American way (bloke → guy, arse → ass, telly → TV, mum → mom, "go on then" → "go on", "half eight" → "eight-thirty", and more). The saved chat and the player's messages are not changed. A model copies its own earlier replies, so one slip became the character's voice. On by default; a checkbox in the settings turns it off.
- The British-word check and the American voice line also know "bloke", "can't be arsed" and "knickers".

## 0.77.3 (2026-12-21)
- The current time is now also in the last lines the model reads before it writes, said the American way ("seven-thirty"). With it only at the top, a reply still answered "It's what, eight? Half eight." at 7:30 PM.
- The time check reads every time a reply says, including a time said on its own ("Half eight.") and "it's what, eight?", and flags the first one more than 30 minutes off.

## 0.77.2 (2026-12-21)
- The tracker keeps a planned video's details (who does what on camera, order, props, light, dry runs) in that video's plan instead of filing each one as a fact or thread, where the story kept going back over them every reply.
- Updating a chat's campaign gives each drive the campaign's current wording (what it moves someone to do); how strong it is stays the chat's own.
- Moods are recorded as feelings (giggly, cozy, nervous), not work modes like "practical" or "focused", unless the story shows someone all business.
- American characters' voice sheets now say how to say things the American way (TV, ass, mom, "seven-thirty"; never telly, arse, "half seven", "go on then", "sorted"). The British-drift check no longer fires on "palms flat" or "Miss Fancy", and now catches arse, "go on then", "half seven", gutted, skint and more.

## 0.77.1 (2026-12-21)
- Time talk: the story is told that whenever anyone says or checks the time, it is the clock's time. A reply that still says another time of day more than 30 minutes off ("it's only about half seven" at 5:56 PM) goes to the Review tab with the time it said: Apply moves the clock there, Dismiss keeps the clock.
- The tracker is told that a shower or bath taken together (or both cleaning up) is a happening for each person in it. Before, only one of them was washed and the other kept every mark from before.

## 0.77.0 (2026-12-21)
- Accounts on promotion sites: `social.join` (when the story shows the sign-up), `social.set`, `social.leave`. Posts from a site where they have an account also reach its followers, and its followers grow from each post's views; a quiet week starts a slow fade, and breaking a site's posting limit costs followers. The story is told the exact follower counts; the tracker never records them.
- Ads on every platform: a cam site's live ads bring viewers into a running show; on a tube site, views from ads earn ad money. A creator platform's ad prices follow the chat's fees setting.
- Dashboard: a Marketing screen and tile: sites and accounts (make one there), Post now, ads (on/off, run now, every release), the posting agent and where traffic comes from. Every button also writes a line into your message.
- Creator platforms pack 1.1.0: two ads per platform (Plushpass Discover spotlight and a boosted Chirp post; ClipCellar Featured in store and Top of search; Tubelust Promoted video and Homepage banner; Lamplight Live Front-page live slot and Featured performer), Tubelust links can be posted on promotion sites, and each promotion site has its own account growth (Lustboard fast and fickle, Real Couples slow and loyal, Chirp in between).

## 0.76.1 (2026-12-21)
- Fixes you applied by hand (or with a button) on a reply that was later deleted or regenerated no longer vanish without a word: the Review tab lists them under "Your fixes on a removed reply" with Restore (puts them on the latest message) and Dismiss, and the tab's count includes them. Swipes still carry fixes over as before. Turns now remember their message number, and swipe versions are no longer pruned as stray turns.

## 0.76.0 (2026-12-20)
- Creator platforms: `platform.define` describes a platform (from a world, a campaign or a pack); a switchable pack with `platforms: true` switches each one on per chat in the Packs tab, with its options scaling audience speed, fees and fan activity (`platform.config`). A campaign's own channel is `platform.channel` (registered, handle, numbers, payout account, its own fan and post phrases). A platform with a registered channel or a posted video in the chat cannot be switched off. An older chat keeps the outlet it already has, and campaign refresh brings in the platform definitions.
- Platform kinds: a clip store sells single videos only; a free tube site's posts are free, earn ad money per view and send some viewers on to the creator's paid channels; a cam site runs live shows (`live.start`, `live.end`) with viewers and tips simulated in 5-minute steps and paid like sales.
- Browsing a tube site: a catalogue of other people's videos built from the platform's word lists, the same all story day. `tube.browse`, `tube.watch` and `tube.stop`; the story gets "On screen" (the page of results or the video playing) and is told not to invent others. Live shows put a "Live" block with the counter and the latest tips at the top.
- Dashboard: a Video sites screen and tile (browse, search, watch, go live and end the show).
- Creator platforms pack 1.0.0 (18+): Plushpass (subscriptions), ClipCellar (clips), Tubelust (free tube site with a catalogue), Lamplight Live (cam), all off until switched on.

## 0.75.4 (2026-12-20)
- Once a channel has videos, talk about it or its numbers puts its real dashboard figures at the top of the prompt as the only numbers on the page. Before, "0 sold" sat only in the project list and the story found three, then four, sales on a first video.
- The tracker no longer records views, sales or buyers as facts, threads or scene summaries; those come only from the platform.

## 0.75.3 (2026-12-20)
- Posting a video on a channel registers the channel (and keeps a handle the tracker gives). A chat where the account was made in the story but only written down as a fact had its post refused, so the channel stayed unregistered, the Stats button never appeared and nothing counted views or sales.
- The tracker is told that a finished sign-up or profile is `outlet.set registered`, never a fact, and turns about accounts, profiles and publishing now bring it the platform rules.
- The "nothing posted there yet: 0 views, 0 sales" line now also covers a channel the state never registered, so the story can't make up buyers for it.

## 0.75.2 (2026-12-20)
- Updating a chat's campaign brings in where each person starts with substances and how each is on them (tolerance, last use, profiles), when the chat has none of its own yet. A chat that already has them keeps its own.

## 0.75.1 (2026-12-20)
- A campaign can set someone's tolerance, last use (`lastUse`: "now" or a time) and how they are on a substance before a switchable pack defines it: a campaign's start runs before the chat's packs. They wait, unused, until the substance is defined. A level still needs the substance.

## 0.75.0 (2026-12-20)
- Supply: a substance can list what it comes in (a bottle holds 5 drinks, an eighth about 14 hits). `substance.stock` (tracker) adds one when someone buys or brings one home; each use draws from one the person carries or one where they are, and the item says how much is left, then "empty". A drink at a bar takes nothing from home. Only when `substance.config` has `supply: true`.
- Cravings: a regular (tolerance at the substance's `dependentAt`) who goes without wants it, more the longer it goes, shown in *Under the influence* as a want, never an order. Only with `cravings: true`. `substance.set` can set when someone last had some.
- Vices pack 1.1.0: options *Supply and cost* and *Cravings and dependence* (both off by default), 15 stashes with typical prices, and cravings for alcohol, cannabis, caffeine, nicotine and cocaine.

## 0.74.0 (2026-12-20)
- New switchable pack **Vices** (`vices` 1.0.0): alcohol, cannabis, caffeine, nicotine, MDMA, cocaine, mushrooms and LSD, each with forms, levels, after-effects, tolerance and mixes, and 14 buttons. Options pick which are in play and how hard hangovers and comedowns hit. A note tells the story model to let levels show, only while someone has something in them.
- Tolerance now comes from earlier use: a use adds to it about six hours later, so a heavy night does not soften itself. Gains fade from when they arrive.
- A level that halves over time ends once it falls below half the substance's first level, so the morning after starts when it should.
- *Still coming on* is shown only for forms that take 20 minutes or more (an edible, a pill), not for a hit that lands in minutes.

## 0.73.0 (2026-12-20)
- Switchable packs (`"kind": "switchable"`): switched on or off per chat in the Packs tab with options, like narration packs, but they may also define substances, meters and prices, and bring their own buttons. Each op and button can be gated by the pack's options (`if`). Switching one or changing an option applies to the whole chat at once.
- `substance.config`: how hard after-effects hit (`afterScale`: 0 none, 1 as defined, 2 double), and switches for supply and cravings.

## 0.72.0 (2026-12-20)
- Substances: a pack or campaign defines what people drink, smoke or take (`substance.define`): forms with how much each counts and how long it takes to come on, how fast the body clears it, levels, after-effects such as a hangover or comedown, tolerance that builds with use and fades with breaks, and lines for mixing two. The tracker reports uses with `substance.use`; the engine works out each person's level over time and keeps it in a meter of the same id, so rules and buttons still work. The story prompt gets an *Under the influence* block: where each person present is, what is still coming on, after-effects, mixes, and how that person is on it (`substance.profile`). `substance.set` corrects a level by hand. A use a button already recorded is not counted twice.

## 0.71.0 (2026-12-20)
- A per-chat switch in the City tab: *Share this chat with the world*. On (the default), a chat writes its public changes to its world's shared history as before. Off, it writes nothing, takes out what it wrote earlier, and leaves out changes from other chats of its own campaign (another timeline of the same story); changes from other campaigns still arrive. For old saves, test runs and alternate timelines, so only the main chats shape the world.
- A fan site is listed for other stories only once it is registered, and from the time it was registered. Before, an unregistered channel was listed as open for business from the story's first minute.

## 0.70.8 (2026-12-20)
- Review queue: harmless leftovers are no longer queued (a change a happening already made, a position or touch for someone who is not there, closing a thread that does not exist), and entries for messages more than about 20 replies back, or swiped away, are cleared.
- Two items with one name: the one the person in the change owns is theirs, and with no person named, the one on someone in the scene. Before, "Smartphone" with one each was always a question.
- A long title's whole slug finds its record (ids are cut at 48 characters, and the tracker often writes the full slug).

## 0.70.7 (2026-12-20)
- Tracker: directions and notes for a job in progress (how to cut, frame, set up or word something) are not recorded as facts, threads or memories; they are done when the job is. From a play-test where one character's notes on an edit became facts and a memory, and every later reply repeated them.

## 0.70.6 (2026-12-20)
- Reply style: replies say what something is, plainly, without "it's not X, it's Y" or "that's not nothing, that's Y" contrasts, and never "not nothing". A model habit that kept coming back in play.

## 0.70.5 (2026-12-20)
- No pop-up after a reply just because some tracked changes were left for review: they wait in the Review tab, whose count shows them. Pop-ups stay for tracking that failed. Before, "N change(s) tracked, N need review" appeared after nearly every reply, mostly for harmless leftovers.

## 0.70.4 (2026-12-20)
- Gear packs (car and workshop, computers and electronics, kitchen and herbs, photo and video gear) 1.0.1: a device or vehicle with no reading shown works and has room, and replies never make up a reading, a shortage or a fault. Before, the notes told replies to act on readings that were not in the prompt, and a character made up the free space on a laptop and turned a file copy into a storage problem.

## 0.70.3 (2026-12-20)
- Swipes keep what the player did by hand: a new version of a reply takes the hand ops (director bar, planner, pasted fixes) of the versions it replaced. Before, a shoot planned and started on a reply that was then swiped vanished, so the recording never reached the Media tab.
- Tracker: the camera examples no longer carry an example person's name (the tracker had created a camera called "Robin's phone"); a camera is one already in STATE or the device by its owner's real name, and recording that has started or is still running in the reply needs `on: true`.

## 0.70.2 (2026-12-20)
- A fact changed by hand (`fact.change` from the player or the panel) now reaches everyone, so nobody is left with the old version as an out-of-date belief. Before, a correction pasted while a character was in another room made the prompt say they "still think" the old version.
- The afterglow note ends 20 minutes after the last orgasm unless someone is known to be still bare (then an hour), so a scene that has showered, dressed or moved on is no longer pulled back to the mess.

## 0.70.1 (2026-12-20)
- Tracker: threads only for goals someone committed to, never one plan split into several threads, and never a thread to buy something they already own (a reply that forgets an owned item is not news). One character's suggestion is not recorded as their "rule", and a money total that contradicts the accounts is not a fact. From a play-test where small logistics in replies became threads and "rules" that kept the next replies circling back to them.

## 0.70.0 (2026-12-20)
- Stances: how a character feels about doing something (a pack catalog act or any topic), on a ladder from hard limit to favorite. Set by the campaign or by hand (`stance.set`).
- Willingness in the moment: the engine works out whether a character answers yes, yes on conditions, not now, or no, from their stance, arousal, stress, trust and resentment toward the other person, whether it was asked or presumed, recent pushing and impairment. Hard limits and firm limits are always no; an agreement both said a sober yes to is a yes; a strong dislike never gives way in the moment. Deterministic, so swipes agree.
- Stances change through the story, one step a day at most (`stance.shift`); a hard limit only with an agreement, and the story never creates one.
- Reading the player's message as attempts (`src/attempts.js`): an act from a pack's catalog (and any position or modifier they have a stance on), any other stance by its words, money handed over (checked against their accounts), knowing something, agreeing to something, and anything else the message has another character do. Asked or suggested counts differently from written as happening; negated mentions and quoted speech are not narration. An act nobody has a stance on is never held back by a cold arousal meter: only a clear no gets a line.
- New narration pack **Their own choices** (`own-choices`, not adult-only): turns on answering the player's message. The answers go after the player's message, where the model weighs them most; an act the other turns down is not also narrated as happening. Options: how they say no (their own way, gently, plainly), whether a maybe can become a yes (in the moment, only by talking it over, never), lasting effects of pushing, and the general "it is the player's hope" line. A pack declares this with `"attempts": true`.
- Agreements tab: a Stances section per person: change a stance in place, remove it, add one (with a catalog entry and other words), see how it changed in the story, and who pushed past whose no in the last 12 hours.
- The tracker can no longer record an act over someone's hard or firm limit (the player still can, by hand).
- Stances take `words`: other ways a message says the same thing.
- Intimate narration 1.1.1: more ways to say anal ("slide into her ass", "your ass"), which a shorter vaginal phrase used to win.
- Pushing past a no (`push.record`) costs trust and adds resentment, more with each push and double over a hard limit. The story is told the character remembers it for 12 hours, and a third push ends the scene.

## 0.69.0 (2026-12-19)
- Standing go-aheads: something one person may do without asking first ("photograph me whenever you want"). The tracker records them being given (`permit.add`), used (`permit.use`) and taken back (`permit.end`); they are listed for the story model. One left unused for its hours (24 by default) while both people are together is brought up as "Use it now": the one who has it acts on it on their own initiative when a moment fits. Never pushed for the player's character. Listed in the Agreements tab with Used it, Take back and a form to add one.
- New releases say how far along they are ("4 hours in, about 7% of the views it will get so far: a new release finds most of its viewers and buyers over its first 3 days, so early numbers say little"), in the prompt and the panel, so hours-old numbers are not read as a verdict.
- Updating a chat from the campaign now brings in the campaign's current drive wording and settings (the starting level stays).

## 0.68.0 (2026-12-19)
- Narration packs can carry a catalog of sex acts, positions and modifiers (places, props). While one is on, the tracker records what two people are doing with the new `act.set` op ("Sam and Robin: vaginal sex, reverse cowgirl, on the couch") and `act.end` when they stop. The engine checks the catalog and that the bodies fit (a blowjob needs a penis; a strap-on does for penetrating), swaps the roles when only the other way fits, and sets the contact and both people's poses.
- The prompt shows the act ("Doing: …"), and the sex-scene note narrates it from the pack ("Right now: …" plus how to write that act and position). An act of the hands family counts as foreplay, any other as sex.
- New op `anatomy.set` (campaign or by hand): what someone's body has, when measurements and body facts don't say.
- Intimate narration 1.1.0 carries the catalog: 21 acts (vaginal, anal, pegging, blowjob, deepthroat, face-fucking, eating pussy, rimming, sixty-nine, handjob, fingering, fisting, toys, titjob, grinding, scissoring, thigh sex, mutual and watched masturbation, and more), 45 positions in seven groups (on the back, on top, from behind, on the side, standing, oral, hands and touching) and 19 places and props (bed, couch, table, counter, wall, shower, car, mirror, strap-on, pillow, pinned wrists, lube, blindfold…), each with how to narrate it. Its names only mean sex, so everyday talk sets nothing off.
- Anatomy: a part counts as missing only when set by hand or when the other kind of genitals is known (knowing someone has breasts says nothing about the rest). A Christina piercing counts as a vulva. New act families `mutual` (sixty-nine, mutual masturbation) and `watch` (touching themselves for the other). Up to 30 `words` per entry.
- The player's message names the person nearest the act when several are present, and does nothing when the one named is not in the room.
- Panel: the Body tab shows what two people are doing, with a form to set or end it by hand (positions that don't fit the act are greyed out; where and with what as checkboxes) and each person's anatomy (from the story, or set by hand). The Packs tab lists a pack's catalog with how each entry is written.
- The player's message counts for the reply that answers it: an act, a position or a place from the catalog ("I flip her onto her stomach") starts or changes what is going on, with the roles kept from the act they are in or worked out from the bodies. Nothing is stored; the tracker records what happened. Questions, negations, a place or prop alone, and a position with nothing intimate going on start nothing.

## 0.67.1 (2026-12-19)
- Narration packs no longer reach into everyday scenes: the flirting stage needs a kiss, a lap, flirty words in the player's message, or closeness while someone is clearly worked up. A cuddle while watching a movie, a hug, or arousal left over from earlier no longer count, and anatomy words alone are everyday talk.
- Masturbation, solo or watched, now counts as sex for the stages (once someone's genitals are bare or someone is clearly aroused), so close and climax follow it. "Blow my load" and "shoot my load" count as coming.
- Intimate narration 1.0.1: explicit words apply in every scene, sexual or not (cock and pussy, never a euphemism), and saying them never makes an everyday scene sexual; the explicitness setting applies to sex scenes only; the pack says outright that it never pushes an everyday scene toward sex.

## 0.67.0 (2026-12-19)
- Narration packs: packs that only shape what the story model and the tracker are told, with options (toggles, choices, your own text). Each chat switches them on or off and changes their options at any time; the next reply follows. Their rules can test the pack's own options. A pack marked adult starts off and asks for a confirmation the first time it is switched on in a chat.
- Narration packs can key their notes to where an intimate scene stands: flirting, foreplay, sex, close, climax or afterglow, worked out from contact, arousal, releases and fresh marks (and what the player's newest message implies). Their notes can go in the scene note after the player's message, add phrases to the banned list, replace the engine's own sex-scene line, and ask for a longer minimum. Pack notes can be up to 2,000 characters.
- New **Packs** tab in the panel: each narration pack this chat has, with its on/off switch, its options (choices, switches and text boxes, grouped), the scene's current stage, and packs from the library to add. An adult pack asks for a confirmation the first time it is switched on in a chat. Setup's import now also takes pack files.
- New pack **Intimate narration** (`adult-narration` 1.0.0, 18+): explicit sex scenes for any campaign, off until switched on in a chat. Options: tone (raw and porny, sensual, literary, playful), explicitness (frank, graphic), pace (slow burn, steady, fast), dirty talk (off, light, heavy), explicit words with a ban on euphemisms, senses rotation, afterglow and aftercare, and modules for oral, anal, rougher sex, praise talk, degradation talk, exhibitionism and being watched, and cum and fluids; plus your own banned words and lines. Limits and refusals in the notes always win over any option.
- The sex-scene note's "use these" list only takes notes about bodies: rules such as "Hard rule: …" or text where something "comes up" no longer slip in.
- A scene note that only adds guidance (a pack's flirting note) no longer drops the usual reply length; only a scene that sets its own length does.
- A campaign can carry narration packs and say which start on (`packSettings`); the library can hold them on their own, so any chat can add one. A continued chat keeps its packs and options. The screen to choose them comes in a later version.
- Fixed: a chat started from the library missed its packs' story and tracking notes (kitchen, car, fitness, electronics, camera, studio) until the next campaign update.

## 0.66.0 (2026-12-19)
- Replies follow your latest message and keep their length. After your message the model now reads only the scene note and a closing "Your turn": your message quoted and the reply length (with a correction when replies have run short). The reply-style rules and voice sheets moved up with the story notes. Before, about 4,000 characters of rules came after your message, and a small model skipped what you had just done and copied the short replies above it.
- Time skips you write are kept. "We sleep until the alarm at 3 PM", "meet back later that night": when the tracker stops short of that time, the clock goes there first. The tracker can set the clock to a time of day ("15:00", "8 PM": the next time the clock reaches it), its instructions now show how, and a time written as "at" is accepted.
- The time box in the panel changes nothing until you press Set time. It used to set the clock on every hour or minute change, so correcting a time took several jumps.
- Fans' words come only from the platform. The tracker can no longer save what a fan wrote, offered or asked as a fact, and when the talk turns to it the story notes say which private messages to fans have no answer yet, so a fan's reply (or a price) is not invented.

## 0.65.1 (2026-12-19)
- Continuity in the reply style: characters refer back only to what was really said or done in the chat or the story notes, never an invented earlier conversation, and don't ask to hear something they have just seen or read.
- A fact meant for one scene ("for tonight…") now ends for good when the scene moves on. Before, it came back whenever the story returned to the same room, so last night's rules applied again the next morning. A fact that has ended can be recorded again, so a rule meant to last can be stated for good.

## 0.65.0 (2026-12-19)
- Customize before the story starts. A campaign can define its leads (`cast`): the versions each role can be played as, pairings of them, and which fields a player may change (open, a choice, a range, or locked). Picks are applied once, at the start.
- Turning a chat on with such a campaign opens the Customize screen: choose the pairing and which lead you play, then edit each character by section (identity, look, body, personality, preferences). Phone first.
- Saved profiles keep a customized character for the next story with the same campaign; they are stored with the extension's settings, so every device sees them.
- Name and pronoun placeholders (`{lead}`, `{Lead.he}`, `{partner.his}`…) fill the campaign's text, rules, notes and buttons with the chosen names. "Update rules and buttons" keeps the picks a chat started with.
- On Start, Continuum opens a chat with the AI's lead (finding their character card by name, or making one from the campaign) and selects a persona with your lead's name, locked to the chat.
- A version can bring its own words (`{friend.trade}` → lingerie or menswear), its own field labels, and hide fields that do not apply to it (a counterpart without a vasectomy has no vasectomy field). A field a version hides fills its placeholder with nothing.
- On/off fields can carry text for either state (`texts`), so notes and rules can say what the toggle means (`{friend.climaxNote}`); every field's value is a placeholder too (`{lead.height}`).
- Rules can test the cast: `{ "cast": { "pairing": "mm" } }`, a role's version (`"friend": "rory"`), who the player plays (`"player": "lead"`), or a field's value (`"friend.squirts": true`).
- The Customize screen has a Skills section.

## 0.64.0 (2026-12-19)
- Shoots, step 4: concepts and the adult-studio pack. A concept is a kind of video to start a plan from: its beats (with the cast's names filled in), length, idea, wardrobe, props and how it plays on set. Pick one under "Start from" in the full planner or "Kind of video" in the quick planner; the tracker can also plan from one it hears in the story.
- When the talk turns to making a video and nothing is planned, the story notes list the kinds of video they could pitch, so either character can pitch one that suits them.
- A pack or campaign can set how the score weighs its parts (shoot.scoring), and a concept can carry its own weights.
- New pack: adult-studio 1.0.0, twelve concepts for amateur adult creators (POV wake-up, shower, lingerie try-on, solo, massage, quickie, full scene, strangers roleplay, new toy, mirror, behind the scenes, with a guest), scored the way that audience watches: natural moments 25, light, angles and editing 15 each, thumbnail and beats 10, retakes and length 5.
- Rules can test `{ "shoot": "on" }` (also "planned" or "any"), for notes that only matter while filming.
- "Update rules and buttons" brings a campaign's concepts and scoring into an existing chat.

## 0.63.0 (2026-12-19)
- Shoots, step 3: edit, score and post. A filmed shoot has "Edit & score" on the Shoots screen: choose who edits (with their editing skill) and which marked moment is the thumbnail, and see the score out of 100 before committing, with a bar and a tip for each part: light, angle variety, beats covered, natural moments (marked moments and unplanned turns you kept), retakes, editing, thumbnail and length against the plan. It also shows how long the cut runs and about how long editing takes.
- Editing sets the video's quality from the score (78 → 7.8), which is what views, follows, sales and fan reactions already go by, and makes the project ready to post. You can edit again until it is posted.
- "Post" puts it on a registered platform, pay per view or for subscribers, at the price you agreed (a platform price you never chose must be typed in). Editing and posting each add a line to your message, so the story knows.
- Takes now remember their light (lit, dim or dark), for the score.
- The story notes say when a video is filmed but not edited, or edited but not posted, and how the edit came out. The tracker can record an edit it reads in the story.
- The prompt section is "On set" while filming and "Shoots" otherwise.

## 0.62.0 (2026-12-19)
- Shoots, step 2: the full planner, in the dashboard's new Shoots screen (a tab on wide screens; the Shoots tile, the quick planner's "Full planner" button, or 🎬 Shoot while the dashboard is open). A plan has a title, channel or private, the idea, where, wardrobe and props, a target length, and beats you can add, reorder and remove, each with its own minutes and framing. The planned length, what the beats add up to and the likely final cut update as you type.
- Who is in it starts sensibly: you and whoever has a filming agreement with you (a video, the channel, recording) are in it, even from the next room; anyone else here is helping. Other agreements, like a night out, make no one cast. With no filming agreement yet, everyone here is in it.
- Either of you can lead: "Pitch" puts your plan into your message as an in-story pitch, and "Ask … for an idea" asks the other character to pitch; the tracker saves a plan anyone describes in the story.
- The list shows the shoot on set, plans waiting (start, edit, pitch, drop) and filmed shoots with their takes (length, beats, framing, retakes crossed out), which beats got filmed, and the marked moments.
- Plans can be edited and renamed after saving. Save & start always starts the plan you just saved.

## 0.61.0 (2026-12-19)
- Shoots, step 1 of the filming package. "🎬 Shoot" in the action bar plans a video: title, for the channel or just for them, a one-line idea, a target length, beats (one per line, with minutes if wanted), and who is in it and who is helping. A channel shoot is a project, with the beats as its script; a private one never is.
- The director bar sits above the message box while a shoot is on set: recording or not and for how long, the camera and framing, the current and next beat, and the video's length (planned, and the likely final cut). Record, Cut, Angle (wide, medium, close, POV, selfie, hand the camera to someone, set it down), Retake and Out of character put a line in your message and record their change when it is sent; Next beat, Mark and the off-script choices (keep it, back to the plan) are recorded at once. Wrap ends the shoot. It shrinks to one line, and on a phone its buttons scroll in one row.
- Takes follow the cameras, whether a button or the story turned them on: a camera the story starts in the room during a channel shoot joins it. Each take keeps its beats, framings and minutes; a retake is left out of the cut.
- The story notes say what is being filmed, whether it is recording, the beat to play and how it ends, who is crew, and when everyone is out of character or off the plan. The tracker may plan, start, advance, mark off-script and wrap a shoot it reads in the story.
- New framing: pov (the holder's own view).

## 0.60.2 (2026-12-19)
- One video stays one project. When the tracker adds "X — take 1" while "X" is still unreleased, or starts or stops recording under a guessed id ("x-take-1", "x-3"), it is the same project. Before, one shoot became three projects, and the take landed on an empty one with no participants or agreement. A title's own number ("X 2") is still a different video.
- A phone stopped without a recorded start leaves no extra private clip while a project is being filmed; the take is the footage.
- Soap, shampoo, a washcloth, lotion or a lighter in someone's hand is put down within half an hour, like a cup.

## 0.60.1 (2026-12-19)
- A rideshare, bus or ferry ride is always paid: when the tracker names no payer, the first person going who has an account pays the fare. Before, a ride home with no payer named cost nothing.
- The tracker now sees the prices at the venue the player is in, and is told to record each drink, meal or ticket someone actually buys (from whoever pays), and to use travel rather than a plain move for going out.
- A phone handed over and aimed at someone, then stopped, leaves its clip in Media even when the tracker never recorded pressing record (the clip runs from when it was readied, at most three hours). The tracker is also told plainly that starting to film is on:true.

## 0.60.0 (2026-12-19)
- Chance encounters at venues. A campaign can set up someone the player may meet at a bar or club: how likely per visit, who must be there, whom she is drawn to and when that changes over the night, and the lists she is built from (names, looks, clothes, manner, job, why she is out, interests, limits). One roll per visit, fixed by the visit, so replays meet the same person. She is added to the world as a resident, the story notes describe her and whom she is drawn to right now, she does not push and can be turned down, and nobody films her unless she agrees. The tracker gets her exact name so she joins as the same person if she goes home with them.
- "Update rules & buttons from library" brings a campaign's encounter setup into chats that started before it.

## 0.59.2 (2026-12-19)
- A registered channel with nothing posted is stated near the top of the story notes ("Platform facts") whenever the recent messages name it or talk about views, followers, sales, the channel or the profile: it has 0 views, followers, subscribers and sales until a video is actually posted, time passing or promotion elsewhere does not change that, and no activity on it is described. Lower in the notes, the story still invented first views and buyers during a time skip.

## 0.59.1 (2026-12-19)
- Portraits editor: the framing slider has the dashboard’s own look instead of SillyTavern’s grey bar, and the photo button’s label is centered.

## 0.59.0 (2026-12-19)
- Portraits: replace any character's picture with your own photo. The Photo button on the portrait (or the tile editor, ✎) lists the main characters and anyone with a picture: choose a photo from the device, drag the framing slider to set what part shows, or go back to the campaign's picture. Photos are shrunk (at most 1400 px, WebP) and stored in SillyTavern's user files; the choice is kept per campaign in the extension settings, so every device sees it. Replacing or resetting deletes the old upload.
- The story no longer assumes a finished video is online: an unposted project says "NOT posted anywhere yet", and a registered channel with no releases is listed with the projects as "registered but EMPTY: nothing has been posted there yet" (the Platforms section, which also says so, is often trimmed first). In one chat the story described a video "sitting there unseen" on a channel it had never been posted to.
- The portrait tile can switch between the characters who have a picture (the arrow button), so the player's own portrait can be shown too; the choice is remembered.

## 0.58.1 (2026-12-19)
- Prices nobody chose: a campaign can mark a platform's prices as only its suggestion (`outlet.add`/`outlet.set` `suggested: ["price", "sub"]`, campaign or by hand). While they are open, the story is told, once there is a channel or a video to post, that the video price and the subscription price are still to be decided together; the tracker sees them as "only the platform's suggestion"; the story cannot post anything there until both are chosen (a price said for that one video is enough for the video, not for the subscription); and Needs you shows "Choose … prices". Setting a price in the story or by hand makes it theirs. Campaigns without `suggested` work as before.
- Dashboard: in the Fans view, a Prices card shows each price (or "not chosen", with the platform's suggestion), lets you save the prices you decided on (adding a line to your message), and, for a chat started before this, a "We never actually chose these" button turns the current numbers back into suggestions.
- Routines: the note puts the current time next to the deadline ("It is 12:20 PM now; Robin can still start any time until 2 PM"), because "has to start by 2 PM" was read as the time of day.

## 0.58.0 (2026-12-19)
- Photos, videos and voice clips are now things in the world, each with every copy: on which device (a phone, laptop, external drive, SD card, thumb drive, or anywhere the story names), who holds it (a character, someone in town, or anyone from outside this story), and how it got there. New ops: `media.add`, `media.set`, `media.copy` (copy or move), `media.send` (by text, email, AirDrop or a message app; by text it also shows in the texts), `media.upload` and `media.delete`.
- Cameras fill it in by themselves: a camera photo is taken by whoever holds the camera and sits on that device; a project's take is a video recorded by everyone in the project ("both" for a channel video unless the story says otherwise), on the camera that shot it; a private clip filmed with no project becomes a video too.
- The story sees a "Photos and videos" section: what exists, who took it, who is in it, whether it is private or for the channel, and where every copy is. Only listed copies exist, so nobody shows or watches what they do not have.
- Dashboard: a Media tab and a "Photos and videos" tile. Record a photo, video or voice clip on your own device; then send it to anyone (a text with it shows in your texts), copy or move it to another device or a place you name, upload it, mark it private or for the channel, or delete one copy or all. Each action also adds a line to your message, so the story sees it.

## 0.57.1 (2026-12-19)
- Routines: 45 minutes into the usual time, if nobody has mentioned it in the last few messages, the note asks for it in this reply: the character brings it up (going now, later, or skipping and why). Any mention of it, or of its place, turns that off.
- Facts the story established in play in the last two story days now outrank the campaign's background facts and always join the most relevant ones, so this session's continuity is not cut first. Before, campaign facts that matched a keyword (and starting facts that carry a time) crowded them into the "More facts" section, which goes first when space is short: in one long chat 20 of 25 recent facts were cut; now 1 is. Facts added in play are marked (`played`).
- The "Recent facts are being cut" warning (and every other health warning) pops up at most once a day per chat, remembered across page reloads, instead of each time the count crosses the line. The Health tab still shows the current state.

## 0.57.0 (2026-12-19)
- Texts that happen on their own, in any campaign. When someone is waiting to hear back (a message, a voicemail, "I'll get back to you"), the tracker records the wait (`await.add`) and the engine picks when the reply comes: a person within an hour or a few, in waking hours; a business in weekday office hours. At that time the story is told the reply arrives as a text now, and writes what it says from what it knows; a reply to the player shows only the lock-screen preview until they open it. The text closes the wait; `await.done` ends one another way (they called instead, or the waiting stops).
- A new Phones note: people who are not in the scene, characters and the world's residents tied to someone who is (friends, family, a building manager, a work contact), may text when they have a real reason, at most one unprompted text in a few hours of story time. It is among the first notes dropped when the prompt is short of space.
- Story dashboard, step 6: a **Texts** tile and screen. Conversations by person, newest first, with unread counts; opening one marks it read. Send a text as your character: it is recorded and added to your message, and if they are not in the scene the engine waits for their reply. A "Waiting on a reply" list, with Answered and Stop waiting, and a form to add a wait by hand. Unread texts in Needs you open the Texts screen; wide screens get a Texts tab with the chat beside it.
- The dashboard keeps the caret in the box you are typing in when it redraws.

## 0.56.1 (2026-12-19)
- Needs you: a due time on another day shows its weekday and date ("Tuesday, October 6, 12:00 PM"), not only the time.

## 0.56.0 (2026-12-19)
- Story dashboard, step 5: the **Needs you** tile, near the top on every screen size. It lists what is due, waiting or running late, most urgent first, each with a button to the place that deals with it (Money, Fan desk, Chat or the tracker): debts due within a week and bills not on autopay due within 3 days, events starting within the hour or overdue, finished timers, your unread texts, new fan requests and unread fan messages and comments, a character's routine on its last call, and agreements to ask about again. Hidden when nothing is waiting.
- A layout you arranged before now gets tiles added in later versions at their usual place, once; turn one off and it stays off.

## 0.55.0 (2026-12-19)
- Routines with usual hours now have a deadline. While it is the usual time, the story is told the latest start that still fits an hour's session (for example "has to start by 2 PM") and that the character brings it up at the next natural pause: going, going later, or skipping and why. In the last 90 minutes it becomes a last call: in that reply the character heads out or says they are skipping. Once the window closes without it, the day counts as skipped, and the story hears it (and whether it puts them behind for the week).
- Dashboard: the Today tile shows "start by" next to a routine that is on now, and "last call" and "missed" tags.

## 0.54.0 (2026-12-19)
- Story dashboard, step 4: the fan desk inside the dashboard. Fans (bottom bar, top tabs, the studio tile or the action bar's Fans button while the dashboard is open) shows the desk in the dashboard; on an open foldable or a computer the chat stays beside it. "Show in chat" puts the line in your message and, on a phone screen, switches to the chat. Replies you are writing survive redraws. Outside the dashboard the desk opens as before.
- The studio tile shows the channel's handle, followers, subscribers, views, earnings (on hold, cleared, paid out), videos out, what is recording now, and what is waiting (requests, messages, comments).

## 0.53.1 (2026-12-19)
- Fixes for the chat inside the dashboard: it went missing when the window widened from foldable to computer size with the chat open, and leaving it scrolled the chat back to the top.

## 0.53.0 (2026-12-19)
- Story dashboard, step 3: chat inside the dashboard. On a phone or a foldable's front screen, Chat (or "Continue the chat" on the latest-message tile) opens the chat full-screen with the dashboard's bar still below it; on an open foldable or a computer the middle column is the chat itself. It is SillyTavern's own chat moved into the dashboard while it is shown and put back when you leave or close, so sending, swipes, editing, the message menus and the action bar all work as usual. Redraws while you play change only the tiles around it: what you are typing, the keyboard and the scroll position stay.

## 0.52.2 (2026-12-19)
- The campaign's sex-scene note (`physical.config` intimateNote) now arrives with the foreplay that starts it ("Sex is starting"), not one reply later: when someone is being touched while their hips are bare (or legs spread with only thin fabric over them), or when the player's message mentions underwear coming off, inner thighs, nudity or genitals alongside touching or kissing. A reply written in that gap called a character's pussy "the wet of her" because the note was not yet in the prompt.

## 0.52.1 (2026-12-19)
- Fix: the dashboard's "Right now" meters were squashed flat. Five dashboard style names were also used by the Tracker panel's stylesheet; the dashboard now has its own.

## 0.52.0 (2026-12-19)
- Story dashboard, step 2: a Money screen (from the new Money button, the objective tile or the Accounts tile) with every account by person, what is owed with a Pay button, moving money between accounts, bills and the latest entries. Payments and moves are recorded at the latest message like changes in the Tracker panel, and are checked first (no paying more than is owed or more than an account holds).
- New tiles: Accounts, Today (today's schedule, routines and where they stand, timers), Right now (the main character's meters with what each reading means) and You two (your statuses, open and agreed agreements, standing permissions). Dashboards you already arranged keep their tiles; add the new ones with the pencil.

## 0.51.1 (2026-12-19)
- Story dashboard: on wide screens the middle column shows the last eight messages instead of one. Fixes: tiles in a side column were squeezed instead of scrolling, gold buttons showed pale text, a theme could set the small text in italics, and the tile editor opened scrolled down.

## 0.51.0 (2026-12-19)
- Story dashboard: a full-screen window over SillyTavern with tiles for the time and place (over a picture of where the scene is, by day or night), the next thing on the clock, the main money objective, the main character with your status together, the latest message, the studio with its fan desk, and the campaign's quick actions. Open it from the extensions menu (Story dashboard), the ▦ Dashboard button above the message box, or `/cnd`.
- Three layouts by width: one column on a phone or a wide foldable's front screen, and three columns with the latest message in the middle on an open foldable or a computer. Edit (the pencil) turns tiles on or off and moves them; each screen size keeps its own choice.
- Campaigns can set `dashboard`: which character the portrait follows, which debt is the objective, and pictures for places, characters and the studio (see CAMPAIGN-AUTHORING.md). Without it, the dashboard still works, with plain tiles.

## 0.50.1 (2026-12-18)
- When the tracker marks a scheduled event done before its time (it allows up to 10 minutes early), the clock now moves to the event's time. A story waited for a 10:00 call and made it, but the clock stayed at 9:53.

## 0.50.0 (2026-12-18)
- A pair can hold several statuses. `milestone.config` takes `keep`: statuses that stay once reached (e.g. "best friends"), shown first: "best friends + friends with benefits", or "ended (still best friends)". Rules testing for a kept status still match. New op `rel.keep` drops a kept status (or brings it back); the People tab shows kept statuses with a ✕.
- Fix: a status containing "end" inside a word ("friends") counted as an ending, so the tracker could jump straight to any "friends" status without the one-step check.

## 0.49.1 (2026-12-18)
- The next scheduled event within six hours is now the second line of the state block, with the exact minutes left and a note that times said in earlier messages are out of date. A model had a character say "forty minutes" with fourteen left, counting down from a number in the opening message.

## 0.49.0 (2026-12-18)
Audit release: the right facts reach the story model, in fewer characters, and the tracker prompt is about 17% smaller on average (25% in quiet scenes).
- Relevance: shared words count by how rare they are across the story's facts and memories, and words in the newest message count 1.5×.
- Trigger keys: generic words and keys carried by more than 4% of keyed facts are ignored. A fact whose keys hit ranks higher instead of every keyed fact getting the same bonus.
- The 12 most relevant facts now rank with open threads (priority 2); the rest stay low. Character traits, relationships, memories, money and objects in the room moved up to priority 2; the city calendar and public sites moved down to 3.
- Packing works one priority level at a time from the lowest, dropping low sections whole before trimming more important ones. Before, a busy story could cut its facts to two lines while keeping three lines of every city listing.
- Shorter fact labels: none when everyone present knows a fact; `*` with one key line for what only the AI-played character knows. "Name (private) — " becomes "Name — ".
- The tracker restating a fact in nearly the same words updates the old fact to the newer wording instead of adding a copy. It sees the facts the messages touch as well as the newest, and is told to use fact.change for changed facts.
- `fact.add` takes `until`: "scene" (ends when the scene moves to another place) or a time. The tracker uses it for one-occasion rules ("for in here", "tonight").
- The tracker prompt carries only the operation groups and rules a scene needs (cameras and projects, fans and business, city, gear and travel), chosen from the messages and from what is live in the state; the stable core comes first so prompt caching can work. Meters that share a description are listed once.
- Update rules and buttons also updates the trigger words of starting facts.
- Fix: `fact.add` could leave a half-written fact when its zone was invalid.
- Fix: an import cycle (residents → city life → history → operations) crashed any tool that loaded the tracker module first. `hash` moved to its own module; a test now loads every pure module on its own.

## 0.48.0 (2026-12-18)
- Standing permissions. A lasting permission one person gives another ("photograph me whenever you want") gets its own prompt section that is never cut for space, and the AI is told the holder may act on it on their own initiative, within its terms. Before, such a permission was an ordinary fact and was often cut once the scene moved on.
- The tracker records new standing permissions with `tags: ["permission"]`. Facts saved before this release are recognized by their wording.

## 0.47.1 (2026-12-18)
- The state block now tells the model that where the character card, scenario or World Info disagree with it, the block is newer and wins. An older card was overriding updated campaign details.
- When the scene is in a room, the block names the home it belongs to, with that place's description (for example whose apartment it is).

## 0.47.0 (2026-12-18)
- Relationship statuses can have other names. `milestone.config` takes `aliases` (`{"fwb":"friends with benefits"}`), and a status written as "name (other name)" matches if either part does.
- Rules can test a pair's status: `{"bond":{"between":[a,b],"status":"…"}}`. Use it to tell the AI what a status means while it holds.

## 0.46.1 (2026-12-18)
- Reply style tells the story model to read the player's tone. A joke, a tease or a deliberately absurd suggestion gets a reaction as a joke, not adopted as a real option, unless the player shows they mean it. Characters also keep their own opinions on shared decisions instead of handing the choice to the player.
- Found in a play test: a joke channel name, suggested right after the character banned water puns, was typed in as a candidate and handed back as "your call".

## 0.46.0 (2026-12-18)
- Research-based standard amounts for a woman's releases, used by `fluid.set` when a campaign leaves them out (`FLUID_REFERENCE` in `src/state/fluids.js`):
  - squirt: 60 ml (25–150)
  - climax-pee: 30 ml (10–100)
  - leak: 3 ml (1–10)
- All three draw on the bladder. The sources are noted in the code: an ultrasound study, a survey, a systematic review and pad-test definitions.

## 0.45.5 (2026-12-18)
- Update rules and buttons gives a chat's starting traits and body-fluid profiles (how often, how much) the campaign's current values. When each fluid last happened is kept, and changes made in play still apply on top.

## 0.45.4 (2026-12-18)
- Update rules and buttons brings more of a newer campaign version into an existing chat:
  - New items of any kind (before, only new gear), unless the chat already has an item by that name.
  - New starting facts.
  - The current wording of starting facts the campaign has reworded.
  - Things that changed in play are recorded on messages and still apply on top.

## 0.45.3 (2026-12-18)
- Events that are due now get their own "Due now" block at the top of the prompt, which the budget never drops.
  - For the first three hours, the people involved must deal with it in the reply: do it, or notice the time and say why it waits. After 15 minutes it adds that they know they're running late.
  - After three hours it becomes a loose end, with its date, to bring up when it fits.
  - Before, a due event was one passive "should notice" line in the middle of the schedule. A play test passed a 10 AM call with no mention of it.
- Update rules and buttons now gives upcoming and due events the campaign's current wording. A chat started on an older campaign version kept "Outcome unknown until it happens" after the campaign had corrected it.

## 0.45.2 (2026-12-18)
- First public release on GitHub. The README marks the project as AI-generated and for adults.
- New documentation:
  - user guide
  - architecture
  - pack authoring
  - building with an AI assistant, with ready prompts
  - extending the engine
  - a generated reference of every op (`tools/gen-ops-reference.mjs`)
  - AGENTS.md for coding agents
- A CI workflow runs the tests and checks that the ops reference is current.
- The manifest links to the repository and credits AI generation. No behaviour changes.

## 0.45.1 (2026-12-18)
- Campaigns can carry `corrections: [{ from, to }]`, exact wording fixes that Update rules and buttons applies to a chat's starting limits, facts and character notes (for text an older campaign version gave the chat).

## 0.45.0 (2026-12-18)
- Habits can have usual days and hours (`days`, `hours`) and a place. When it is someone's usual time and they have not been yet, a "Routine" prompt block says so; when they have fallen behind for the week (more sessions left than usual days), it says that too. The weekly line now shows when and where, and no longer calls habits "not obligations".
- Update rules and buttons brings habit times and places into existing chats.
- Starting a campaign and Update rules and buttons now check the shared library for newer versions first; a tab left open no longer starts a chat from an old copy. The update toast shows the version.
- Fitness-outdoors pack 1.0.1: gym sessions and runs also count toward "moderate weights", "weights", "running" and "walks, occasional runs" habits.

## 0.44.0 (2026-12-18)
- Fitness-outdoors pack 1.0.0: a muscle soreness meter that fades over a day or two; a yoga mat, running shoes (by miles) and hiking boots that wear out; ten skilled jobs (yoga session, advanced pose, gym session, heavy lift, 5 km run, long run, day hike, summit hike, rain hike, partner stretching). Skills: yoga, strength, running, hiking.
- Jobs can change the doer's meters (`effects`, plus `botchedEffects` on a botch), count toward their habit (`habit`), and wear the doer's own gear (`wear: {profile, by, amount}`).
- Fix: skills first created by `skill.set` (the kitchen and fitness skills) were listed on the character's line in the prompt; they are hidden like the others now. Existing chats are fixed by Update rules and buttons.

## 0.43.0 (2026-12-18)
- Kitchen-garden pack 1.0.0: potted herbs that dry out, wilt, recover and grow on the clock; a pantry and fridge (groceries that partly spoil, baking staples) restocked at per-unit prices; an oven, a chef's knife and a gas grill with wearing parts; 11 skilled jobs (cookies, bread, cake, pastry, quick meal, dinner, cooking for guests, tricky sauces, grilling, harvesting and propagating herbs). Skills: baking, cooking, grilling, gardening.
- Gear stats can change by themselves each day (`perDay`), optionally only while another stat holds (`while`, `elsePerDay`), with `lowText`, `zeroText` and a `ready` level that is mentioned unprompted.
- `gear.fill` works for any stat, paying the stat's own price (`price` name or `unitCents`).
- Jobs can use up gear stats (`consumes`; a try is refused when there is not enough) and start a kitchen timer.
- Kitchen timers: `timer.start` / `timer.stop`, and a "Timers" prompt block that counts down, says when something is done and when it has been left too long.
- Update rules and buttons now adds geared items new in the campaign to existing chats.

## 0.42.0
- **Photo and video gear pack** (`packs/photo-video.pack.json`): a tripod with a phone clamp, a ring light, a portable hard drive, a used mirrorless camera and a microphone kit, each with wearing parts, symptoms and failures; and ten skilled jobs: setting up lighting, framing and focus, a photo set, handheld filming, clean audio, editing, color correction, blurring a face or tattoo through an edit, retouching, and exporting. It uses the skills photography, film, editing, lighting and audio.
- Gear the scene is about gets a line even when nothing is wrong ("in good working order", or "works; showing its age" with the worn parts).
- Trigger phrases match inflected words too ("frames the shot" finds "frame the shot").
- A part replaced by simply buying a new one needs no skill, so it no longer names one in the scene.

## 0.41.1
Fixes from a Day One chat audit:
- A tracked scene made of several existing places ("Living room / Robin's bedroom doorway") no longer becomes a new place, which left everyone listed as elsewhere. The scene stays where the player is.
- A watched first that the story shows (a kiss between two people) but the tracker did not record is recorded once by the engine. Firsts from before the story ("kissed in high school") do not count.
- The tracker records the player character's own yes to a proposal ("sounds like a good idea", or willingly doing what was proposed).
- An agreed payment plan now changes the debt: the next installment's amount and date, and a debt for each later one.

## 0.41.0
- **Computers and electronics pack** (`packs/computers-electronics.pack.json`): a gaming desktop, a laptop, a home server and a smartphone, each with wearing parts (dust, thermal paste, fans, power supply, drives, batteries, hinges, chargers, charging ports, screens), symptoms, failures and shop or by-hand repairs; and twelve skilled jobs: soldering a kit or surface-mount parts, cable repair, building or upgrading a PC, a clean OS install, a home server, the home network, smart-home automation, a phone screen, data recovery and diagnosis.
- **Skilled jobs.** `task.define` (pack or campaign: skill, difficulty, hours, tools, parts and shop prices, what happens when it goes right or wrong) and `task.do` (from the story: who did it, or a shop). Whether a try goes right is settled before the story tells it: when the scene is about a job, the prompt says how it goes if each person present tries now, and `task.do` records that same result unless the text plainly shows otherwise. A job done is practice. The Items tab lists the jobs with a button per person.
- **Gear for more than cars.** A gear profile can name the `words` that make a scene about it (so computers are not shown when someone drives), run `alwaysOn` (a home server wears by the clock; `gear.set` `on: false` switches it off), and give a stat a `low` mark that shows on its own ("Storage free 30 GB of 512, running low"). Two devices with one name are told apart by owner.
- The tracker is told the parts of each piece of gear and the skilled jobs it can record.

## 0.40.0
- **Packs.** Ready-made content any campaign can carry (`packs: [...]` in the campaign file, format `continuum-next/pack@1`): their ops run before the campaign's own start ops, and their happenings, rules and notes join the campaign's. Updating a chat to a campaign version with a new pack brings it in. The first one, `packs/car-workshop.pack.json`, is a high-mileage 2000s compact sedan.
- **Gear.** `gear.define` gives a kind of thing its stats (fuel, odometer…) and parts that wear by miles, hours, uses or days, each with the symptom it shows when due, what happens if it fails (some stop it from being used), and how it is fixed: at a shop or by hand, with prices, hours, tools, a skill and a difficulty. `gear.fit` puts it on an item with current readings. The story records `gear.fill` (fuel, paid from an account at the price list's price), `gear.service` (by a shop or a person; by hand, skill against difficulty decides whether it goes right, and it is practice), `gear.set` (something broke, or a reading) and `gear.use`. The prompt shows the readings in plain words ("about a quarter tank, about 90 mi of range"), problems and their symptoms always, and, when the scene is about it, what is due soon and what fixing it costs. The Items tab shows each part's wear with Shop / By hand / Broke buttons.
- **Skills** are the campaign's `skill-…` meters: `skill.practice` raises one with diminishing returns, a skill left alone for a month slowly rusts (never below 70% of its best), and the scene names a skill when it is in play (beginner, learning, competent, skilled, expert, master).
- **Travel.** A world map (`travel.map`: district coordinates in miles, road factor, fares) gives distances; `travel` moves people by car, bus, rideshare, ferry, bike or on foot, with time by mode and rush hour. By car it uses fuel by the car's economy, adds miles, wears parts (a part past its life may fail on the way), refuses a trip the tank cannot make or a car that cannot be driven, and parks it at the destination's own parking. When the text names a place, the prompt gives the trip times from here.

## 0.39.0
- **Faster long chats.** The state is still derived by replaying the chat, but snapshots are kept along the way (every 50 messages, newest ten, plus the last two messages). A new reply, a swipe or a retrack of the last reply now replays one message instead of the whole chat (about 25 times faster on a 600-message chat); an edit further back replays from the snapshot before it. A snapshot is used only when everything up to it is unchanged (starting state, world entries, time-jump limit, every message and its ops), so the result is always what a full replay gives; tests hold it to that.
- Fixed: a memory removed by hand came back after the next replay, because a memory's id included the time it was recorded. Ids are now the same on every replay, and removals recorded before still find their memory.

## 0.38.0
- **Voice sheets.** A campaign (or you, in People → Voice) can give each character a short sheet for how they talk: dialect, manner, the names they use, how they get when upset, phrases that sound like them, things they never say, and example lines. The reply-style note carries the sheets of the characters the model writes (never the player's) from the first reply, so the voice holds from the start instead of being corrected after it drifts. A "never" entry written as a "quoted phrase" is checked against recent dialogue from the first reply on: if it turns up, the next reply gets a correction and the Health tab shows it. A voice in American English also turns on the British-drift check. Updating a chat to a newer campaign version brings in the campaign's voice sheets.

## 0.37.1
- Health: "Recent facts are being cut" no longer counts the campaign's starting facts (they come into the prompt when they are relevant), so a new chat does not raise a false alarm on day one.

## 0.37.0
- **Local news, written up.** After a reply, when the world has new headlines (from the campaign, a story or `news.add`) or a week with public happenings (venue news, closures), the model writes them up as short local-paper articles and a weekly "Around town" column, using only the facts given: no invented events, numbers, quotes or people, and no resident's private life. Articles go into one file per world on the server (`user/files/continuum-news-<world>.json`), so every story set in the world reads the same article and none is written twice. Each headline's one-line lede rides in the prompt's news lines; the City tab shows the articles. At most three per call, at most two tries per article; turn it off in Settings ("Let the model write up the town's news").

## 0.36.1
- Updating a chat to a newer campaign version now brings in the body fluid profiles it lacks (amounts and when each last happened stay as the chat has them), so the campaign's updated happenings work in a chat started on an older version.

## 0.36.0
- **Body fluids with amounts.** A character can have a profile per fluid (`fluid.set`: typical, low and high ml, how fast it refills, whether a fuller bladder means more, how fast it dries). `fluid.release` works out how much comes out from that profile (about half a second time soon after, more after a few days; the same amount on every replay) unless the story states one, and lands it as a mark that keeps its millilitres. More on the same spot adds up, it dries over time, and the prompt says how wet it is (a damp spot, a wet patch, soaked, drenched; on skin a trace, a little, wet, dripping; inside someone it stays and slowly leaks out). In an intimate scene the note says how much each person close to it would release now, and right after, how much did and where.

## 0.35.0
- **City life.** The world's residents and public places move on between scenes: dating, breakups and engagements between residents, trips and colds (away or sick people are not "around"), classes at real venues, pets, raises and rough weeks; venue news, and now and then a short renovation that closes the doors. It is deterministic per world and week, so every story set in the same world sees the same town, and a world can fix the start date (`citylife.start`). Canon is protected: never the story's characters, no moves or job changes for anyone tied to them, no partner for someone whose profile has one, and nothing for people a story added itself. Text never guesses anyone's pronouns.
- The prompt gains "In their circle lately" (news the characters would have heard), "Now:" and "Lately:" for people mentioned, and venue news under the town's recent happenings. The City tab lists the city's life.

## 0.34.1
- A story started over in a new chat no longer sees its own site or business, listed by the earlier chat, as another story's (even under a name the earlier chat picked later). Fans are never routed to the old chat.
- The release check also runs a maintainer's private regression replay when one sits beside the repo.

## 0.34.0
- **Health tab.** Long chats develop slow problems that only an audit used to find. The new Health tab checks the chat as it is now and says ok, watch or act, with a fix button where there is one:
  - story summaries falling behind what the model can no longer see;
  - recent facts cut from the prompt, and Continuum notes taking too much of the context;
  - the voice drifting (tics, returning gestures, dialect) and replies shrinking;
  - replies that were never tracked, refused time jumps, and a Review queue piling up;
  - fan comments the story keeps inventing, and answers aimed at comments already answered;
  - the clock falling behind a day the player named;
  - a raised time-jump limit left on, protection switched off, shared files unavailable, and a slow replay.
  When a check turns red while you play, a warning pops up once.
- **Time skips the player writes.** When the player's message opens on a later day ("Time skip: Monday, October 12. At 7 PM we post…"), the clock now goes there first, before anything that happens then. Previously the tracker could add a day at a time and releases landed days early.
- Fixed: a multi-day skip whose montage mentioned mornings was taken for waking up and cut to the next morning.
- Fixed: lowering the time-jump limit after a skip undid the recorded skip on replay. The limit guards what tracking may record, not what it already did.

## 0.33.3
- The story kept making up fan comments even with the real ones listed in the background notes. While the characters are on the page (comments, inbox, DMs, scrolling, the dashboard, or the site's name in the last two messages), the unanswered comments and messages that exist (newest eight, in full) and the rule never to invent others now ride in the [This scene] note on the player's message, which the model follows.

## 0.33.2
- **Voice drift.** In a long chat the model copies its own recent habits until a character sounds like someone else. The style monitor now also catches:
  - spoken tics: the same opener at the start of lines in most recent replies ("Right.", "God.");
  - gestures that keep coming back ("she tips her head");
  - British words and phrasing creeping into a story whose style asks for American speech.
  When any of these show, the style note also recalls each character's own personality, in a word, from their traits.

## 0.33.1
- Fix: replies landed on the wrong fan comments. When the characters went through the page, the story had no list of the comments there and made some up; the tracker then put the answer on some other comment, sometimes over a reply already sent. Now:
  - While the characters read the page, the story is shown the unanswered comments and messages that exist (newest ten), and told these are the only ones.
  - The tracker sees every unanswered comment (not only the newest five) and each message's words, and must match the words the story shows.
  - A comment or message the story reads out that is not on the page is recorded with its answer (`comment.add` / new `message.add` take `reply` and `by`).
  - The tracker can no longer overwrite a reply that was sent (by hand still can).

## 0.33.0
- **Shared library.** The campaign library is also kept on the SillyTavern server (the user's files folder: `continuum-library.json` plus one file per campaign or world), so every browser and every web address sees the same campaigns: import once, play anywhere. On load the browser's library and the shared one are merged both ways; the newer version always wins and nothing is replaced by an older one. Removing a campaign removes it for every browser. Setup shows the shared library's status, with a *Check now* link. When the server cannot be reached, the browser's own copy is used as before.

## 0.32.2
- Fix: when the prompt had no room for every established fact, equally relevant facts kept the oldest and cut the newest, so the latest things a long story established (feelings said out loud, plans, agreements) were the first to go. Facts now rank by relevance plus how recent they are, newest first on ties.
- The automatic prompt budget may now grow to 24,000 characters (was 16,000) on large context windows.

## 0.32.1
- The news leaves out a festival preview when a news story already covers it.

## 0.32.0
- **City calendar.** `calendar.add` / `calendar.set`: weekly, monthly, yearly and one-off public events with times, places and prices; a date can be called off. The prompt shows what is on here now, today's festivals and holidays, and the coming week when the talk turns to plans.
- **Weather.** `climate.set` gives a world monthly normals; each date gets a forecast seeded by the date, the same in every story. Today's forecast shows when the story has set no weather, tomorrow's when plans come up.
- **Local news.** `news.add`, plus the city's public happenings from every story and previews of coming festivals, shown when someone checks the news. Events, cancellations and news are shared through the world history; *Update from library* adds a newer world's calendar, climate and news.

## 0.31.1
- Fix: a pay-per-view release the tracker recorded with price 0 went out free even though the story had set a price. A 0 or missing price on a pay-per-view release now falls back to the project's price, then the outlet's. Chats replay with the right price.

## 0.31.0
- **Sites and businesses across stories.** Every story set in a shared world lists its fan sites and the businesses its characters own; any other story there can use them (`service.use`: subscribe, buy a video, tip, message, send a custom request, book). The use reaches the story that runs the service when its clock gets there, as an inbox item from a named person, a new subscriber or a sale, or a text to the business owner; the buyer pays from their own account.
- The owners' replies, answers to requests and deliveries travel back the same way and arrive as messages from the site (a delivery is charged then).
- **Locals find the site.** Now and then an adult resident of the world writes in under their real name: a message, a tip or a request. Only from when the chat is enabled or updated on, never back in time.
- `business.add` / `business.set` take `owner`. The world catches up as the clock moves within a message, so a later op in the same message can use what arrived. The City tab lists the other stories' sites and businesses.

## 0.30.1
- *Update from library* also fills in venue descriptions, price levels and prices a newer world defines, where the chat has none of its own.

## 0.30.0
- **Venues and prices.** A venue can carry the prices the story establishes there (`venue.offer`) and a price level (`venue.set`); the scene's venue line in the prompt shows them with its opening hours. Typical prices around town (`price.set`: rent, a coffee, a fare) appear when their words come up.
- **Work.** Jobs (`job.add`) can be taken (`job.take`), left (`job.leave`) and worked (`job.shift`): a worked shift pays into the worker's account at once, or on Friday's 17:00 payday for weekly jobs. The prompt always shows who works where; jobs going appear when the story talks about work, money or rent.
- Prices, jobs and price levels are shared through the world history; a hire or a quit is shared when the worker is a resident. *Update from library* adds jobs and prices a newer world defines. The City tab lists work, jobs, typical prices and venue prices.

## 0.29.1
- Resident profiles in the prompt say how they relate to others ("Robin Hale's closest friend").

## 0.29.0
- **Residents.** A world (or campaign) can define the people who live in it (`resident.add`: age, job, look, manner, home, workplace, routine, ties to others). The prompt shows residents named in the recent messages, with what has lately happened to them, and those likely at the scene's place now (by routine, or their workplace during opening hours).
- The tracker adds people the story introduces who could be met again, records established jobs, homes and looks (`resident.set`), and notes what noticeably happens to them (`resident.note`). All of it is shared through the world history, so the same person carries it into every campaign set in that world. Residents can be named by first name when only one has it.
- *Update from library* adds residents a newer world or campaign defines.

## 0.28.1
- *Update rules & buttons from library* no longer goes back to an older campaign or world. Each web address keeps its own library in the browser, so the same SillyTavern opened by IP address and by domain name can hold different versions; updating from an older copy used to replace newer settings (off-screen upkeep, sex-scene guidance, milestones). It now stops with a message, and the Setup tab warns when this browser's copy is older than the chat's.

## 0.28.0
- **Shared world history.** Chats set in the same world now share what noticeably changes in it: public happenings (new `city.event` op), new businesses and venues, a business's person or closing, a venue's hours. Each chat writes its changes with their story time to one file in SillyTavern's user files folder (`user/files/continuum-world-<id>.json`), through SillyTavern's own file endpoints (no server plugin). Other chats take a change in when their clock reaches it; recent ones appear in the prompt under *Around <world> lately*.
- Changes another story has already reached later than this chat are shown to the tracker as settled; a tracked change to the same place or business before then goes to Review.
- Swiping, editing or deleting a message takes its changes back out of the file. A branch or a continued chat does not apply its own changes twice.
- New *City* tab: the shared history, what is still ahead, and file status.
- Fix: a business's person named by the tracker was rejected when the chat was replayed.

## 0.27.0
- **Worlds.** A shared setting can be its own file (`continuum-next/world@1`): places, businesses and city facts that many campaigns are set in. A campaign names its world (`"world": {"id", "version"}`); when a chat starts, the world's content comes first and the campaign's after it. A missing or too-old world is reported by name.
- One import button takes campaigns, worlds, or a bundle of both (`continuum-next/bundle@1`). The Setup tab lists worlds and which campaign is set in which.
- *Update rules & buttons from library* also brings in places and businesses added in a newer version of the chat's world.
- `business.set` takes `knownBy`, so a campaign can say who in its story knows a business the world defines.

## 0.26.0
- **Scripts for recordings.** A project can hold the plan agreed for what happens on camera: roles, beats and how it ends. The tracker records it when the characters plan a shoot (`project.set` with `script`), and it can be typed in the project's card. While the camera is rolling, the scene note tells the model the characters are acting that plan and must keep to it, ending included, until the player steps out of it. Before, only "the camera is rolling" reached the model, so a character playing asleep could wake up mid-take.

## 0.25.3
- **Scene notes on the player's turn.** During sex or a close look, the *[This scene]* note is added to the end of the player's latest message, marked out of character, in the copy of the chat the prompt is built from. Some models (DeepSeek among them) give a system note little weight and follow the player's own turn. The saved chat is unchanged. Setting: "add the scene notes to the end of your latest message" (on by default).
- While a scene note is active, the usual Length and Dialogue lines are left out of the reply style, so they don't contradict it.

## 0.25.2
- A close look at someone's bare body also sets the reply's length (300 words or more) and keeps dialogue to a fifth, as during sex. Otherwise the usual dialogue share kept such replies short when the other person is silent.

## 0.25.1
- **Naked by description.** When the tracker writes that someone is naked (in their posture or look, or "finds Robin naked" in the scene summary) without recording the undressing, their clothes come off. Jewelry stays. "Half naked" and similar phrases don't count.
- **Seen from behind.** Turned away no longer hides the hips of someone lying down with legs drawn up or apart, bent forward, or on all fours.
- **A close look gets its details.** When the player's message looks at, or films, someone's bare sex or breasts, a *[This scene]* block lists the body details there (piercings, grooming) and asks for them in the reply, even when no sex is happening.
- **Nakedness goes stale.** Known nakedness lasts 4 story hours. After that, with no clothing tracked, clothing is unknown again instead of "naked" for days. Jewelry alone no longer counts as clothing.

## 0.25.0
- **The model writes fan words.** The simulation still decides who writes, when, what kind of item it is, and any prices or deadlines. Its phrase text becomes the gist. After tracking (and when the fan desk opens), a background call rewrites new, unread items from the last two story days into words real fans would post: varied, explicit where it fits, about specific moments of the videos. Up to 8 items per call, two batches at most per turn.
- The first time fans talk about a video, one extra call describes what viewers saw, from the chat messages written while it was recorded. Fans use that description.
- Words are kept in the chat record (`fanText`), not as ops, and are laid over the state by item id and signature. A replay that produces a different item shows its own gist. A request whose words lose its price is rejected, and the gist stays. Items already read never change.
- Setting: "Let the model write new fan comments and messages" (on by default). Cost appears as "Fan words" in Model & cost.

## 0.24.1
- Fan desk: Post (tag), Tag on this release, Counter and the price fields did nothing in SillyTavern, because the page replaces the browser's `CSS` object, so `CSS.escape` is missing. The desk now finds its fields without it.

## 0.24.0
- **Businesses work by word of mouth.** Naming a business to a fan only tells that fan who to look up. The business never sees the site, so it never replies, follows back or reposts.
- A referral counts only when someone actually goes: about a quarter of the fans who asked and were told, and a small share of a tagged release's later viewers, get work done there 1–6 weeks later. A fan told twice counts once.
- Reaching a perk tier sends a phone text from the business to its client (`client`, default the player). The perk applies when they pay (`business.buy`).
- New campaign knobs per business: `askConvert` (default 0.25), `viewerRate` (0.0015). `reach` is gone. The tracker may record the person's name once the story establishes it (`business.set` with `person`).
- The fan desk Businesses tab shows times named, people who looked the business up, people who got work done there, and the next perk.

## 0.23.1
- The fan desk lists up to 100 items per tab (was 40), so older comments can still be answered and tagged.

## 0.23.0
- **Businesses.** A business in the world (`business.add`: name, kind, person, handle, place, about, knownBy, reach, perk tiers) can be tagged in a reply to a fan or on a release (`business.tag`). Tagged, it reacts after a few hours: it may follow back, thank them in the inbox, and repost the release to its own followers ("Shared by @handle" in the traffic report).
- **Referrals and perks.** A tagged reply sends a few people there over about three days, and a tagged release sends a share of the views it gets afterwards. A business tagged again within a week sends fewer. Reaching a tier unlocks its perk (a free touch-up, a discount), and the business sends an inbox message about it. `business.buy` pays a business from an account, and the best unused perk applies by itself.
- The story sees the businesses the characters know, how many people they sent and the perks earned. The tracker can introduce a new business, tag one when the story posts the tag, and record paying one.
- **Fan desk:** a 🏷 Tag button on comments and messages posts a reply with the tag. A Businesses tab shows referrals, the next perk and earned perks, and can tag a release.

## 0.22.0
- **Replying to fans matters more.** Four effects, all tunable in `fans.config`:
  - **Retention.** Replies in the last 30 days cut subscriber cancellations by up to `replyChurnCut` (15%) at `replyChurnFull` (10) replies. A reply to a subscriber counts double.
  - **Word of mouth.** A reply is sometimes shared (`shareChance` 20%, doubled for a pinned comment, +10% for a reply of 80+ characters). A sharing fan brings a small wave of new viewers (`shareMin`–`shareMax`, 40–160, scaled by quality). The wave shows as "Word of mouth" in the traffic report, and the story hears about it.
  - **Regulars.** Fans who got a reply write `loyalPick` (35%) of new messages, and tip and ask for requests `loyalBoost` (1.6×) as often, with their own phrases (`loyal`).
  - **Ignoring people.** Questions, requests and messages left unanswered past `ignoreHours` (48 h), up to two weeks old, each lower follows and subscriptions by `ignorePenalty` (1%), up to `ignoreMax` (10%).
  - The fan desk and the Business tab show a one-line summary: replies this week, unanswered, cancellations cut, shares, regulars.
- **Private messages.** `fan.dm` sends a fan a private message (from a comment, or anyone who wrote in), and they usually answer a while later. A fan who left a creepy comment answers in kind (`dmCreepy`), others with `dmReply`. The fan desk has ✉ Message on each comment.
- **Blocking.** `fan.block` hides a fan's comments and messages from then on, and they can't be messaged. Their later messages are kept hidden, so ids don't shift on replay. The fan desk has 🚫 Block.
- The tracker records a private message only when the story actually sends it.

## 0.21.5
- **Fan desk fix.** The desk uses a plain solid background. A layer in the theme's tint did not paint over the page under SillyTavern's transformed root element.

## 0.21.4
- **Fan desk fix.** SillyTavern puts a transform on the page's root element, which is 0 px tall. A fixed element pinned to all four edges therefore came out 0 px high, and its contents spilled over the chat with no background. The desk is now sized from the screen (100vw × 100dvh).

## 0.21.3
- The fan desk carries its own styles and a solid background color, so a phone holding an old copy of style.css still shows it opaque and on top.

## 0.21.2
- **Fan desk fix.** The desk has a solid background (a see-through theme tint let the chat show through) and sits above SillyTavern's top bar.
- **Replies are sent when the story sends them.** If the tracker records a reply or a request answer where nothing in the messages is sent ("I'll do it", talking it over), it becomes a draft instead. The review queue notes it, and the reply is recorded when the story shows it sent.
- **Deadlines in view.** Open requests show how long is left ("due Thursday 8:25 PM (in 1 day)"). When someone promises to make an accepted request at a set time ("I'll record it tonight"), the tracker is told to add it to the schedule.

## 0.21.1
- **Fan desk.** A 💬 Fans button in the action bar (with a count of what needs attention) opens a pop-up for requests, the inbox and comments. It fills the screen on phones and is a centered window on wide screens. It has one list at a time, a "Needs attention / All" filter and large buttons. Reply, send or discard a draft, accept, decline, counter, mark delivered, pin or delete. "👁 Show in chat" puts the line in your message and closes the desk. Replies written here are recorded as the player's.

## 0.21.0
- **Answering fans together.** Each comment, message and request in the Business tab has a 👁 Show button. It adds a line to your message ("*I show Robin the comment from …*"). When you send it, the full text goes to the story for three hours, with a note that the others have their own opinion: whether to answer, what to say, accept, decline or counter.
- **Drafts.** When a character suggests the words of a reply, the tracker keeps them as a draft (`fans.draft`) instead of sending them. The panel shows each draft with Send and Discard, and the reply form starts with the draft's words. A request can be accepted or declined with the draft sent along.
- **Who replied.** Replies record `by`, shown in the panel and the story ("↳ Robin: …").
- **Fans write back.** About half the fans who get a reply answer a few hours later (`thanks` phrases). Their messages take their own ids, so replaying a chat does not renumber anything.

## 0.20.6
- **Faster on phones in long chats.** Rebuilding the state replays every message. The same message list was rebuilt several times per turn (the prompt, the style block, the tracker). The last few results are now kept, so a turn rebuilds about twice instead of about six times.
- A sent message without a button line no longer rebuilds the state at all.
- The window redraws once after a burst of events, and no longer holds up SillyTavern while it sends.
- The item list builds its "where" choices once instead of once per row.

## 0.20.5
- An upkeep rule can be marked `awake`. It then does not apply to a skip that is a night's sleep, so nobody "eats something" in their sleep.

## 0.20.4
- **`wear.off`.** Someone takes off everything they wear, except what `keep` names (for example earrings). A campaign's shower happening can use it, so nobody showers in their underwear.
- **Cleaning clears room marks.** When a mark was put on the room because the thing itself was not tracked ("Sam's bed sheets" on the bedroom), clearing that thing clears the mark too.
- **Waking in the morning.** When the reply shows someone waking after a skip of four hours or more, and the clock would land outside 5–11 AM, the skip becomes a clock.set to 7:30 AM the next morning. The review queue notes it. The tracker is also told to set the clock to the time they wake.
- **Climaxes are not double-counted.** A meter change that a happening in the same answer already makes (arousal after an orgasm) is dropped. The tracker is told to record a climax only where it happens, and only once.
- **Declared relationships.** `rel.status` may skip steps with `declared: true`, when both say it outright ("we're a couple").

## 0.20.3
- **Sex-scene instructions moved to the end of the prompt.** The writing note used to sit deep inside the long state block, and the model mostly ignored it. During sex (and right after) a *[This scene]* block now follows the reply-style note. It holds:
  - the campaign's writing note
  - a length of at least the style's maximum (300 words or more), mostly physical description, with dialogue at most a fifth
  - the details to use now: body-response conditions, fresh fluids, and what is in view
- **Arousal can hold during sex.** A meter with `holdDuring` (a list of contact kinds) does not fade while its owner is in that kind of contact.
- **Rule condition `inContact`.** `{"char":"Name","inContact":["oral","intercourse"]}` is true while that person is in one of those kinds of contact.
- **Old posture and activity are dated.** When a character's posture or activity was last recorded six or more story minutes ago, the prompt says when it was true and that it may have changed.

## 0.20.2
- **Explicit-scene note from the campaign.** `physical.config` takes `intimateNote`, the campaign's own wording for how sex scenes are written. While sex is going on, or a fluid or mark is fresh, it replaces the engine's plain default.
- **Fresh fluids are shown.** Marks from the last ten story minutes on anyone or anything in the scene are listed under *Just happened, still fresh*. The AI is told to show them and the mess they leave. The sex-scene note stays on through the aftermath.

## 0.20.1
- **Oral sex and intercourse bare the hips.** Whatever covered the genitals comes off, or a robe or dress opens, even when the prose skips over it. Body details such as piercings and grooming then reach the prompt. For oral, `a` is whose mouth it is and `b` is whose genitals.
- **Sex scenes ask for concrete bodies.** While oral sex, intercourse or a hand on a breast or penis is going on (or the player's message starts it), the AI is told to write the bodies from the listed details: what is seen, felt, tasted, smelled and heard, and how bodies respond.
- **Contact lasts.** The tracker often gave a contact only the minutes that had just passed, so it ended before the next reply. Contact from the tracker now lasts at least its usual length, unless `contact.end` stops it.
- The player's message can anticipate oral sex and intercourse, as it already could hugs and kisses.

## 0.20.0
- **Body details in view.** Piercings, grooming, tattoos and other body details used to reach the AI only for ten minutes after first being seen, or when their trigger words came up. Now they are listed under *In view right now* for as long as that area is bare in front of someone else, or under their hand. The most intimate details come first. Grooming and other traits can be given a body `zone` by the campaign. The player's visible details are included, because the other character can see them.
- **Outfit changes.** When the tracker dresses someone, it takes off what the new item replaces (bra for bra, robe for robe), and getting dressed takes off a towel. The tracker is told to add a garment the story names rather than put on a different one.
- **Looks fade.** A look the tracker writes ("towel wrapped around her") is shown for two story hours, then dropped. Looks set by the campaign or by hand stay.
- **Hands.** Cups, glasses, food, cards and similar things in someone's hand are put down where they are after half an hour. Phones, bags and keys stay with their owner.
- **Off-screen upkeep** (`upkeep.config`). A time skip takes care of the bathroom, drinks and meals, and a skip across the night counts as sleep. The AI is told what was done off-screen.
- **Rooms.** The prompt names what is in the current room and the other rooms of the home. Someone in another room of the same home is shown as within earshot, but unable to see in. Clothes put away in a room are summed up instead of listed one by one.
- **Contact and needs guidance.** The tracker is told which contact kind fits (a hand around a penis is `hand-penis`, not `touch`) and how to record meals, drinks, bathroom trips and sleep.
- **No double counting.** When the tracker repeats a meter change that an action button already recorded (a shot), the repeat is dropped.
- **🃏 Deal a hand.** A new action-bar button deals a fair hand: five-card draw, Texas hold'em, high card, or dice. Pick the players and an optional stake. The result goes into your message and is recorded, and the AI is told to narrate it without changing who won. The prompt keeps a tally of hands won for the evening.
- Milestones from the day before read "yesterday", not "today".

## 0.19.3
- Housekeeping: a code comment no longer names a campaign character.

## 0.19.2
- **Posting limits.** Promotion sites can have a weekly posting limit (`limitPerWeek`). The posting agent keeps to it and skips the site that week. Breaking a limit by hand gets the account banned from that site for 30 days, and posts there reach nobody. The AI is told each site's limits and any bans. The Business tab shows bans and the posts the agent skipped.
- The tracker must name promotion sites. A description such as "the sites on the list" is rejected, with the known sites suggested. When the posting agent posts an older video (a test run, a repost), the tracker records it as a promotion by the agent.
- Fan comments and messages use the names of the people in a release: those on camera, else its participants, else the parties to its release agreement. If nobody is known, only lines without a name are used. Before, they could show the channel's name instead.

## 0.19.1
- **Posting often is modelled per audience.** Your other releases in the past week used to shrink a new release's whole wave. Now each audience has its own setting:
  - **strangers** (`crowding`): your own videos compete for the platform's "new" feed
  - **followers** (`followerFatigue`): busy feeds, so people skip some posts
  - **subscriber views** (`subFatigue`)
  - **subscriber pay-per-view buying** (`ppvFatigue`): only so much money to spend

  The defaults behave exactly as before. The Business tab's audience summary explains the settings in plain words.

## 0.19.0
- **Per-site promotion.** Every promotion post is tracked on its own, whether posted by hand, by the posting agent or as an ad. Each post has its own text, and the views, followers, subscribers, sales, comments and money it brought in. Sites have profiles: big general boards bring many views that rarely convert, while niche forums bring fewer that convert well. Each site's audience tires of repeat posts on its own, so spreading posts across sites keeps reach up.
- **Paid ads (optional).** Campaigns offer ad products with a cost, reach and conversion.
  - Switch paid ads on or off at any time.
  - Buy one now, or choose ads to run automatically on every release.
  - Ads are paid from the platform's payout account. An automatic ad the account can't pay for is skipped and noted.
- **Marketing analytics.** The Business tab gets a Marketing section:
  - ad switches and costs
  - the posting agent's sites, with add and remove buttons
  - totals by site, a breakdown by video, and a post log
- **📈 Check marketing** button: puts where the traffic comes from into your message.
- The tracker records decisions to switch ads on or off and ads actually bought. The AI is told the known sites and ad options, and what was posted in the last day.

## 0.18.0
- **Fans.** Platforms can have a fan simulation:
  - **Comments** on releases: praise, requests, questions, criticism, and creepy ones.
  - **An inbox** of messages and **tips**. Tips are paid at once.
  - **Custom requests** for personal videos, photo sets, audio clips and personal messages, each with a price and a deadline.
  - **Paid video and audio calls**, charged per minute.

  Requests can be accepted, declined or answered with a counter-offer, and the fan replies a few hours later. Accepted work pays when it is delivered, and calls pay when they take place. All of it replays exactly and goes through the platform's fees and payouts.
- **Notifications.** The AI sees lock-screen previews of unread messages, and the full text only after the characters open the inbox. A pop-up tells you when something new arrives.
- **📥 Inbox** button: puts new messages, tips and requests into your message and marks them read. **📊 Check the stats** now includes new comments and marks them read.
- Business tab: a Fans section per platform with requests (Accept, Decline, Counter, Delivered, Call done), the inbox with replies, and comments with Reply, Pin and Delete.
- Replying to fans slightly raises follow and subscribe rates for a week.
- The tracker records reading, replies, decisions on requests and deliveries, and comments the story quotes. It can't invent messages, tips or requests.

## 0.17.0
- **Subscriptions and pay-per-view.** Each release is either for subscribers (included in the monthly subscription) or pay-per-view (everyone buys it, subscribers too, and they buy far more often than strangers). Subscribers watch every new release. Regular posts for subscribers keep them; a month without one loses more.
- **Promotion.** `promo.run` records promotion posts on other sites, which bring a wave of new viewers over a day or two; promoting again within a week reaches fewer. A posting agent (`outlet.set autoPromote`) promotes every new release by itself.
- The tracker records how a release is sold, promotion posts and a running posting agent. The AI sees each release's type, the subscriber count, the subscription price and how long since the last post for subscribers.
- Business tab: choose how a release is sold, promote a release, set the posting agent's sites, and read the platform's rules in plain words.
- "Update rules & buttons from library" now brings a campaign's newer audience settings into existing chats (numbers already earned are kept; a subscription price set in the chat still applies).
- The stats line names each release's type and the subscribers it brought.

## 0.16.3
- **📊 Check the stats** button above the message box (when a platform is registered): puts what the dashboards show right now into your message (views, followers, subscribers, each release's views and sales, earnings after fees and what is on hold), so you can read it out in the story. Comments are not simulated; the AI invents those.
- Business tab: subscription price per month for platforms with an audience simulation (0 means subscribers pay nothing).

## 0.16.2
Fixes from a chat audit:
- When the tracker misses the player character following someone ("I follow her"), a touch or position with a person in the scene now brings the player into it, instead of refusing every touch and position after that. AI characters are never moved this way.
- Someone whose last worn item comes off is now known to be bare: cameras, the prompt and pictures no longer treat them as "clothing unknown". An appearance of "naked"/"nude" counts too.
- A released project can't be renamed by the tracker or recorded into again: a new video is a new project.
- The tracker can't pick up a stained item as if it were clean, or take a worn item off one person to dress another; names like "Towel [id]" are cleaned up.
- Happenings can have a `cooldown`: the tracker can't record a second shower or nap minutes after the first.
- New contact kinds: `oral`, `intercourse`.
- Tracker guidance: movement in the player's own message, new projects for new recordings, "the camera" means the one already set up, orgasm only for whoever climaxes, marks only for things physically on someone or something.

## 0.16.0
- **Author tab:** write a campaign in the panel: start blank, from a library campaign, or from the current chat's world (choose which parts; story-in-progress business such as agreements, projects and cameras is never taken). Edit details, the starting world, action buttons, AI notes, rules and happenings. **Check** builds the opening world and lists problems; buttons that fail at the start get a warning. Save to the library or download the file. The draft is kept in the browser.
- `src/author.js`: `campaignFromState`, `tryCampaign`, `blankCampaign` (pure, tested).
- JSON schema for campaign files (`schema/campaign.schema.json`), CONTRIBUTING, this changelog.
- `tools/release-check.mjs`: lists what a release contains, scans it for private words, runs the tests.
- `tools/deploy.sh` reads its target from `HOST`/`ST_DIR` or `tools/deploy.local.env`; `tools/audit-chat.mjs` works with any campaign.

## 0.15.0
- **Continue in a new chat:** summarize, carry the story state over, quote the last exchange word for word until the first reply in the new chat.

## 0.14.x
- **Scene Director:** picture prompts from the tracked scene (views, framing, visible clothing and tattoos) through SillyTavern's Image Generation.
- Fixes: stale poses, duplicate items, curly-quote names, camera photos, agreement closing rules.

## 0.13.0
- Separate tracking model (any Connection Manager profile), with fallback; timing, token and cost display.

## 0.12.0
- Audience and camera: platforms, releases, what is in frame while recording.

## 0.11.0
- Relationship milestones and status track; drives.

## 0.10.0
- Knowledge: beliefs, blind spots, outdated knowledge.

## 0.9.0
- Daily life: bills, habits, texts, orders, opening hours.

## 0.8.x
- Physical presence: body measurements, positions, contact, clothing coverage, light.

## 0.7.0
- Body: traits, marks, cycles, happenings (macros).

## 0.6.0
- Context: budgeted prompt block, chapter summaries.

## 0.5.0
- Business: projects, outlets, payouts.

## 0.4.0
- Agreements and limits.

## 0.3.0
- Reply style controls and presets.

## 0.2.0
- Declarative campaign rules.

## 0.1.0
- Core: derived state from per-message ops, validation and review queue, places, characters, items, meters, money, facts, threads, schedule, action buttons, campaign import.
