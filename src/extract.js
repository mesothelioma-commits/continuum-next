// Ask the RP model what changed in the latest exchange, as JSON ops.
// The model never writes state directly: its proposals are validated by ops.js,
// and anything that fails goes to the review queue.

import { tubeSearch } from './state/tube.js';
import { copyLabel } from './state/gallery.js';
import { headerDate } from './dates.js';
import { residentIndex } from './state/residents.js';
import { serviceIndex } from './state/services.js';
import { calendarIndex } from './state/calendar.js';
import { addMinutes, diffMinutes, formatClock, formatLong } from './clock.js';
import { MODEL_OPS, backEvents, clockTarget, factLive } from './state/ops.js';
import { sigWords } from './state/words.js';
import { statusText } from './state/bonds.js';
import { fanStateLine } from './state/fans.js';
import { charId, herePlace, playerId } from './state/model.js';
import { lightAt } from './state/physical.js';
import { HERE_OFFERS, offerText } from './state/economy.js';
import { shootTrackerLine } from './state/shoot.js';
import { stashGuide, substanceGuide } from './state/substances.js';

const OP_GUIDE = `Allowed operations (use names or ids exactly as listed in STATE):
{"op":"clock.advance","minutes":N}                       in-story minutes that passed during these messages
{"op":"clock.set","time":"2026-10-06T15:00"}             jump to a time; "time":"15:00" or "8 PM" means the next time the clock reaches it
{"op":"weather.set","text":"..."}
{"op":"scene.set","location":"Place","summary":"one line"}   where the main scene now is
{"op":"char.add","name":"...","location":"Place","appearance":"...","description":"..."}  new named person who matters
{"op":"char.move","char":"Name","to":"Place","posture":"..."}
{"op":"char.set","char":"Name","posture":"...","activity":"...","mood":"...","appearance":"..."}
{"op":"item.add","name":"...","kind":"garment|object|...","wornBy":"Name"|"carriedBy":"Name"|"at":"Place"}
{"op":"item.move","item":"Item","wornBy":"Name"|"carriedBy":"Name"|"at":"Place"|"nowhere":true}
{"op":"item.set","item":"Item","condition":"..."}  {"op":"item.remove","item":"Item"}   (consumed/destroyed)
{"op":"meter.add","owner":"Name","meter":"meter","delta":N}
{"op":"substance.use","who":"Name","form":"form","count":N}   someone drinks, smokes or takes one of the Substances in STATE (count defaults to 1)
{"op":"tube.browse","outlet":"id","search":"words","page":N}   someone opens a tube platform (the list under Tube sites) or searches it
{"op":"live.start","outlet":"id","who":["Name"],"title":"..."}   they actually go live on a cam platform   {"op":"live.end"}   the show ends (tips come by themselves; never record them)
{"op":"tube.watch","outlet":"id","video":"id"|"title":"..."}   someone puts on one of the videos on screen (Tube sites lists them with ids)   {"op":"tube.stop"}   they stop watching or close it
{"op":"substance.stock","stash":"stash","who":"Name"|"at":"Place","count":N}   someone buys or brings home one of the Stashes in STATE (a bottle, an eighth, a pack)
{"op":"money.tx","account":"Account","cents":-1250,"memo":"..."}   negative = spent
{"op":"debt.set","debt":"Name","cents":N,"due":"YYYY-MM-DDTHH:MM"}
{"op":"rel.add","from":"Name","to":"Name","key":"trust","delta":N}   {"op":"rel.set","from":"Name","to":"Name","summary":"..."}
{"op":"fact.add","text":"...","knownBy":["Name"]|"all","tags":["permission"]?,"until":"scene"|"<time>"?}   {"op":"fact.reveal","fact":"fact-id","to":["Name"]}
{"op":"belief.set","who":"Name","text":"...","certainty":"suspects|believes|sure","source":"saw|told|heard|guess|assumes","wrong":true,"truth":"..."}   someone suspects/assumes/is told something unverified or false (a lie, a misunderstanding)
{"op":"belief.confirm","belief":"id"}   it turns out true and they now know   {"op":"belief.drop","belief":"id"}   they find out it was wrong, or let it go
{"op":"fact.change","fact":"fact-id","text":"new version","toldTo":["Name"]}   a known fact changed; only toldTo learn it (others keep the old version)
{"op":"rel.status","between":["A","B"],"status":"...","because":"...","declared":true}   their relationship status changes (one step at a time, only when both clearly choose it; declared:true when both state it outright, e.g. "we're a couple", which may skip steps)
{"op":"rel.keep","between":["A","B"],"status":"best friends","keep":false,"because":"..."}   a status that stays underneath (listed with "+" in Milestones) itself ends, e.g. the friendship breaks; keep:true if it comes back
{"op":"milestone.add","between":["A","B"],"what":"first kiss on camera"}   a meaningful first between two people actually happened
{"op":"drive.shift","who":"Name","drive":"id","delta":-40,"why":"..."}   a drive is fed (negative, e.g. a long cuddle feeds closeness) or stirred up (positive)
{"op":"permit.add","who":"Name","from":"Name","what":"photograph or film Name any time for their own collection, just telling them","permit":"id"?}   someone gives another a standing go-ahead (who: the one who may now do it; from: the one who gave it) to do something without asking first (permit: an existing one being widened)   {"op":"permit.use","permit":"id"}   they just used it   {"op":"permit.end","permit":"id"}   the giver takes it back
{"op":"push.record","who":"Name","by":"Name","what":"..."}   after Name said no, the other pushed anyway (asked again, kept going, pressed)   {"op":"stance.shift","who":"Name","stance":"id","toward":"yes|no","why":"..."}   a listed stance moves one step: talked through calmly, tried and liked, or a bad experience
{"op":"camera.set","camera":"Name's phone","place":"Place"|"holder":"Name","target":"Name","shot":"wide|medium|close|selfie|pov","project":"id","on":true}   a camera is set up, picked up, aimed, started recording video (on true) or stopped (on false); camera: a camera already in STATE, else the device by its owner's real name ("Name's phone", "Name's camera"). Recording that has started (or is still running) in the reply needs on true even if nobody says "record"
{"op":"camera.set","camera":"Name's phone","holder":"Name","target":"Name","shot":"medium","photo":true}   a still photo is taken (no on: a photo does not start recording)
{"op":"shoot.plan","title":"...","concept":"id (optional, from Video concepts)","private":false,"idea":"...","beats":["...","..."],"cast":["Name"],"crew":["Name"],"length":15}   they actually settle the plan for a video they will film (update it by the same title)   {"op":"shoot.start"}   they actually begin the planned shoot   {"op":"shoot.wrap"}   they call it done
{"op":"shoot.beat","to":"next"}   the scene being filmed clearly finished the current beat and moved on to the next   {"op":"shoot.offscript","note":"..."}   what is being filmed clearly departs from the plan   {"op":"shoot.retake"}   they stop and go again on the same bit
{"op":"shoot.edit","shoot":"id","by":"Name"}   someone actually sits down and finishes editing a wrapped shoot (not just plans to)
{"op":"project.quality","project":"id","quality":2-8}   how well a recording turned out (5 is ordinary), before release
{"op":"privacy.set","who":"Name","face":"yes|no|undecided","tattoos":"yes|no","voice":"yes|no","because":"..."}   someone states what of them may be shown on camera
{"op":"thread.add","title":"...","detail":"..."}   {"op":"thread.set","thread":"id","status":"done|dropped"}
{"op":"event.add","title":"...","at":"YYYY-MM-DDTHH:MM","detail":"..."}   {"op":"event.set","event":"id","status":"done|missed|cancelled"}
{"op":"memory.add","text":"...","weight":1-5}   a significant moment worth remembering later
{"op":"deal.propose","title":"...","by":"Name","with":["Name"],"terms":["..."]}   someone proposes doing something together
{"op":"deal.respond","deal":"id","who":"Name","answer":"yes|no|maybe"}   {"op":"deal.withdraw","deal":"id","who":"Name"}
{"op":"deal.terms","deal":"id","by":"Name","add":["..."],"remove":["..."]}   {"op":"deal.close","deal":"id","status":"done|cancelled"}
{"op":"limit.set","who":"Name","text":"...","firm":true}   a personal boundary someone states
{"op":"macro","id":"happening id","who":"Name", ...fields}   a campaign happening listed below (preferred over hand-written ops when one fits)
{"op":"mark.add","on":"Name|item|place","what":"...","where":"body area or spot","clearedBy":["wash"]}   something physically on a person or thing (stain, dirt, paint, lube, spit) until cleaned; never a note or where an object is
{"op":"travel","who":"Name or [names]","to":"place","by":"vehicle item|walk|bike|bus|rideshare|ferry","payFrom":"account?"}   people actually go somewhere (moves them, and the car: fuel, miles, wear); not for walking between rooms
{"op":"gear.fill","item":"vehicle","amount":N,"payFrom":"account"}   filling up (amount in gallons; leave it out for a full tank)
{"op":"gear.service","item":"thing","part":"part id or job","by":"shop|Name","payFrom":"account"}   a part fixed or replaced (by a shop, or by someone by hand)
{"op":"gear.set","item":"thing","part":"part id","failed":true}   something on it broke in the story; or stats:{...} for a reading the text states
{"op":"skill.practice","who":"Name","skill":"skill","hours":N}   real time spent practicing or working at a skill
{"op":"gear.use","item":"thing","hours":N}   a computer or device actually in use for a stretch (gaming, rendering, editing); not for a quick look at a phone
{"op":"timer.start","what":"cookies in the oven","minutes":N,"overAfter":N}   something timed starts (a bake, a rise, a marinade); overAfter = minutes past done before it spoils   {"op":"timer.stop","what":"..."}   it is taken out or called off
{"op":"task.do","task":"job id","who":"Name","item":"thing?","payFrom":"account?"}   someone does one of the skilled jobs listed below (it also counts as practice); add "outcome":"good|botched" only if the text plainly shows how it went
{"op":"fluid.release","who":"Name","kind":"semen|squirt|...","on":"Name|item|place","where":"spot","ml":N}   a body fluid with a profile comes out (prefer the campaign's happening when there is one); ml only when the text states an amount, otherwise the engine works it out
{"op":"mark.clear","on":"Name|item|place","by":"wash","what":"..."}   cleaned off / washed / changed
{"op":"pos.set","who":"Name","pose":"standing|walking|seated|seated upright|reclining|lying down|kneeling|crouching|leaning forward|on all fours|straddling","legs":"crossed|uncrossed|tucked|spread","to":"Name","facing":"toward|away|side-on","distance":"touching|close|near|apart|across the room"}   where someone ends up, relative to another person
{"op":"contact.set","a":"Name","b":"Name","kind":"hug|kiss|hold-hands|hand-waist|hand-breast|hand-penis|hand-pussy|oral|intercourse|lap|side-by-side|cuddle|touch","minutes":N}   physical contact still going on; a = whose hand it is / who sits on whose lap / who starts the hug
{"op":"contact.end","a":"Name","b":"Name","kind":"..."}   that contact stops
{"op":"wear.set","item":"Item","open":true|false}   a robe, shirt or jacket opened or closed ("sheer":true for see-through fabric)
{"op":"wear.set","item":"Item","covers":["waist","hips"]}   what a wrap covers when it is not obvious: a towel around the waist covers waist and hips; wrapped under the arms it covers chest, waist, hips and back
{"op":"wear.off","who":"Name","keep":["earrings"]}   someone takes off everything they wear (to shower, bathe, get into bed naked); keep: what stays on
{"op":"light.set","place":"Place","light":"lit|dim|dark"}   lights turned off, dimmed or on
{"op":"order.add","items":["..."],"from":"shop","cents":N,"account":"Account","arrives":"YYYY-MM-DDTHH:MM"|hours,"to":"Place"}   something bought for delivery (paid now; it arrives on its own at that time)
{"op":"order.set","order":"id","status":"received|cancelled"}   delivery taken in / cancelled
{"op":"text.add","from":"Name","to":"Name","text":"..."}   a text message actually sent or received (anyone, even people not in STATE)
{"op":"text.read","who":"Name","from":"Name"}   someone reads their unread texts
{"op":"media.add","kind":"photo|video|audio","title":"...","by":"Name","shows":["Name"],"on":"Name's phone|device","purpose":"private|channel"}   a photo, video or voice clip is taken outside a project camera (a project's takes and camera.set photos are recorded automatically)
{"op":"media.copy","media":"id","to":"device or place","from":"device","move":true|false}   a file copied or moved to a drive, laptop, card, another phone
{"op":"media.send","media":"id","from":"Name","to":"Name","via":"text|email|airdrop|message","caption":"..."}   sent to someone (by text it shows in their texts)
{"op":"media.upload","media":"id","to":"site, cloud or server","public":true|false}   uploaded somewhere online (selling it on the channel is project.release)
{"op":"media.delete","media":"id","from":"device"}   a copy deleted ("all":true for every copy)
{"op":"await.add","who":"Name","from":"Name","about":"...","kind":"person|business"}   someone is now waiting to hear back from someone (a message or text sent, a call that ends "I'll get back to you"); the reply comes on its own later
{"op":"await.done","who":"Name","from":"Name","how":"answered|dropped"}   that wait ended another way: they called, said it in person, or the waiting person gives up
{"op":"habit.done","habit":"id"}   a listed habit actually happens (a gym session, a yoga class)
{"op":"cycle.start","cycle":"id"}   the story says day 1 began (e.g. a period started)
{"op":"trait.set","who":"Name","group":"...","name":"...","value":"..."}   a lasting trait or preference clearly revealed
{"op":"project.add","title":"...","kind":"video|photos|...","participants":["Name"],"deal":"release agreement id"}   a planned recording/creative project
{"op":"project.record","project":"id","on":true|false}   camera starts / stops   {"op":"project.set","project":"id","stage":"editing|ready|...","deal":"id"}
{"op":"project.asset","project":"id","label":"...","kind":"edit|photo|thumbnail"}   {"op":"project.release","project":"id","outlet":"id","access":"ppv|subscribers","priceCents":N,"title":"..."}   only when it is actually published; give the price and title the story chose (a clips platform sells single videos only; on a tube platform every post is free, no price)
{"op":"resident.add","name":"Full Name","age":N,"job":"...","look":"...","manner":"...","home":"Place","work":"Place"}   a newly named person who lives or works in the city and could be met again (a regular bartender, a neighbour), with only what the story says
{"op":"resident.set","resident":"Name","job":"...","work":"Place","home":"Place","look":"..."}   the story establishes or changes a resident's job, workplace, home or look
{"op":"resident.note","resident":"Name","text":"..."}   something noticeable happens to or about a resident that they and people around them would remember (moved, new job, engaged, hurt, met someone, saw something)
{"op":"sponsor.accept","deal":"sponsor name"} / {"op":"sponsor.decline","deal":"..."} / {"op":"sponsor.counter","deal":"...","cents":N}   a character answers a sponsorship offer listed under Sponsorships   {"op":"sponsor.deliver","deal":"...","project":"id"}   the sponsored photos or video are posted   {"op":"kit.buy","item":"as on the price list","place":"the shop, if not where they are","account":"account id"}   they BUY something listed under "Prices at": the price comes from the list (do not also add money.tx or item.add for it)   {"op":"venue.offer","place":"Place","item":"...","cents":N}   a price the story states at a venue (cents null takes it off)   {"op":"price.set","item":"...","cents":N,"per":"each|hour|month|night|person"}   a typical price around town the story establishes
{"op":"job.add","title":"...","place":"Place","payCents":N,"shiftHours":N,"schedule":"...","payday":"shift|weekly"}   a job going (a posting or an offer), pay per hour   {"op":"job.set","job":"id","open":false}   filled or withdrawn
{"op":"job.take","job":"id","who":"Name"}   someone is actually hired   {"op":"job.leave","job":"id","who":"Name"}   quits or is let go   {"op":"job.shift","job":"id","who":"Name","hours":N}   a shift actually worked (pay follows automatically; never also add money.tx for it)
{"op":"service.use","service":"Name","by":"Name","action":"subscribe|unsubscribe|buy|tip|message|request|book","text":"...","cents":N,"item":"video title","kind":"video|photos|audio|message|videoCall|audioCall"}   someone actually uses a listed site or business: subscribes, buys a video, tips, writes to it, sends a custom request (cents = price offered), books (only what the story shows them doing; for this story's own site, fans' items are already in the inbox)
{"op":"calendar.add","title":"...","when":"sat|tue,thu|2026-10-24|2026-10-24..2026-10-26","from":"19:00","to":"22:00","place":"Place","about":"..."}   a public event the story establishes (weekly or one-off)   {"op":"calendar.set","event":"id","cancel":"2026-10-24"}   called off that day
{"op":"news.add","headline":"...","text":"...","place":"Place"}   a local news story the story shows (an article, a broadcast, a viral local post)
{"op":"city.event","text":"...","place":"Place"}   a noticeable public happening in the city that others would hear about: a business opens or closes, a venue changes hands, a fire, a festival, a public incident (not private moments between characters)
{"op":"project.set","project":"id","script":"..."}   the plan they agree for what happens on camera: who plays what, the beats, and how it ends (write it whole; rewrite it whole when the plan changes)
{"op":"project.set","project":"id","priceCents":N,"title":"..."}   a price or title decided for a project (before or after release); stage is one of idea, planned, editing, ready, archived
{"op":"promo.run","outlet":"id","project":"id","sites":["site name"],"by":"agent"}   promotion actually goes up for a release on other sites (default: the newest release); "by":"agent" when the posting agent posts it (a test run, a repost of an older video)
{"op":"social.join","site":"site name","handle":"@name"}   they finish making their own account on a promotion site (a known site from Platforms); {"op":"social.set","site":"...","handle":"@new"} a new handle; {"op":"social.leave","site":"..."} they delete it
{"op":"fans.read","what":"all|inbox|comments"}   the characters actually open the inbox or read the comments
{"op":"fans.focus","item":"c12"}   someone shows a specific comment, message or request to the others, or reads it out
{"op":"fans.draft","item":"c12","text":"...","by":"Name"}   someone proposes the exact words of a reply that is not sent yet (or changes the draft)
{"op":"comment.set","comment":"c12","reply":"...","by":"Name","pinned":true,"removed":true}   they reply to, pin or delete a comment (by: who wrote or sent the reply)
{"op":"business.tag","business":"id","item":"c12"}   a reply that tells the fan which business to look up (item: the comment or message replied to), or {"business":"id","project":"id"} named on a release; only when it is actually posted
{"op":"business.buy","business":"id","what":"...","priceCents":N,"account":"id"}   they pay a business (earned perks apply by themselves)
{"op":"business.add","name":"...","kind":"...","person":"...","handle":"@...","owner":"Name"}   a business the story introduces that is not listed (owner: a character here who runs it; anyone in the city can then use it)
{"op":"business.set","business":"id","person":"Name"}   the story establishes who works there (the artist's name)
{"op":"fan.dm","to":"c12 or fan name","text":"...","by":"Name"}   someone sends a fan a private message (only when it is actually sent)
{"op":"fan.block","user":"fan name or id"}   they block a fan
{"op":"comment.add","project":"id","user":"name","text":"...","reply":"...","by":"Name"}   only when the story reads out or answers a comment that is not in the Fans list (put the answer in reply)   {"op":"message.add","user":"name","text":"...","reply":"...","by":"Name"}   the same for a message
A reply goes only on the item whose words the story shows (match the words, not just the order or the fan's name). Never put an answer on a different comment because it is nearby or recent; an item marked answered keeps its answer.
{"op":"message.reply","message":"m7","text":"...","by":"Name"}   they answer a fan's message (by: who wrote or sent it)
{"op":"request.answer","request":"m9","answer":"accept|decline|counter","priceCents":N,"text":"...","by":"Name"}   they decide on a custom request or call (priceCents only for a counter-offer; per minute for calls)
{"op":"request.offer","user":"fan_handle","kind":"video|photos|audio|message|meet","priceCents":N,"days":N,"hours":N,"at":"<time, a meetup>","text":"what it is","by":"Name"}   they send a fan their price for a custom worked out in messages (only when the story shows the price sent; the fan answers later)
{"op":"request.deliver","request":"m9","minutes":N,"project":"id"}   the finished item is actually sent, or the call actually took place (minutes for calls; project: the project it was filmed as, if any)
{"op":"outlet.set","outlet":"id","autoPromote":["site name"]}   a posting agent/automation is set up and running for these sites ([] when it is switched off)
{"op":"ads.set","outlet":"id","on":true,"auto":["ad id"]}   they decide to start (on:true) or stop (on:false) paid ads, or choose which ads run on every release
{"op":"ad.run","outlet":"id","ad":"ad id","project":"id"}   they actually buy one ad now (paid ads must be on)
{"op":"outlet.set","outlet":"id","registered":true,"handle":"..."}   {"op":"outlet.metric","outlet":"id","key":"followers","value":N}   only numbers the story states
{"op":"sale.record","project":"id","count":N}   sales the story states
{"op":"outlet.payout","outlet":"id"}   someone cashes out / withdraws the platform money in the story (only what has cleared moves; held sales stay held)
{"op":"slip.add","said":"what the newest reply claimed","truth":"what STATE or the earlier messages show","find":"the wrong words, copied exactly from the newest reply (a few words, appearing once)","fix":"what replaces them so the sentence is true and still reads naturally"}   continuity check (check every reply: past events, how long ago things happened, dates and days, money, accounts, who said what): a clear contradiction in the newest reply about the past, a time span, who someone is, or what a fan, a text or the money says (an event that never happened, \"since yesterday\" for something from this morning, a fan's words or request that differ from the platform page). Only plain contradictions of STATE or the messages, never style or guesses; at most 2.`;

const RULES = `Rules:
- Record only what the messages actually establish as having happened. Plans, wishes, questions, hypotheticals, refusals, lies and things that "almost" happen are NOT changes.
- Clothing: a garment taken off goes to "at" a place or "carriedBy" someone; putting one on is "wornBy". Do not treat bedding, furniture or body parts as garments. When someone changes into something, put on exactly what the story names: if that garment is not in ITEMS ("the green set" when only a blue set is listed), item.add it with wornBy and a plain name for each piece ("Green lace bra"), never put on a different garment instead. Getting dressed takes off a towel. A garment taken off in one message is not still on in the next.
- Hands: when someone puts down what they hold (a mug, cards, a glass), item.move it "at" the place. Something picked up is carriedBy.
- Time sync: if the messages show a scheduled event happening, or a character checks the clock and the story clearly treats it as later than the STATE time, put a clock.advance FIRST that brings the time up to it (e.g. the 10:00 call is being made → advance to 10:00).
- Time skips: when the player's message moves the story to a later day or date ("Time skip: Monday, October 12", "Friday evening"), put a clock.set to that date and time FIRST, before anything that happens then (a release, a call). Spread over several days, each message's events happen on the day it names, not on the STATE day.
- Time: include one clock.advance estimating how long the events and dialogue took in-story (roughly 1 minute per short exchange of dialogue; longer for described actions). Use 0 if essentially no time passed. Explicit waits ("an hour later") set the amount.
- Movement: when anyone goes to another place, including the player character in their own message ("I follow her", "I head to the kitchen"), char.move them. Someone who leaves home without the player (says goodbye and goes out the door) is moved out in that same reply: travel to where they are going first, or char.move to the town if it is unsaid or not open yet, with activity saying what they went to do ("at the gym"); nobody who has left stays in the entry hall or at the door. If they say when they will be back ("back by one"), event.add "<Name> back home" at that time. People who touch, kiss, sit together or have sex are in the same place: if STATE has them apart, move whoever came over.
- Posture/activity: after reading, record where each present character ENDS UP (char.set posture/activity/mood) whenever it differs from STATE. That includes the player character: what they do in their own message ("I turn over to watch", "I lie back") and in the reply changes their posture too. When the posture changes, give activity and mood in the same char.set; activity "" when what they were doing has stopped. A posture is one short sentence (under 200 characters), never a list of alternatives or second thoughts.
- Bodies: record where each present person ENDS UP with pos.set (pose; if near someone, to/facing/distance). Contact still going on at the end is contact.set; when it stops, contact.end. A brief touch that already ended needs no contact op. Never set body measurements.
- Contact kinds: use the most specific kind. A hand on or around a penis (holding, stroking, a hand job) is hand-penis; a hand on a breast is hand-breast; mouth on genitals is oral, with a = whose mouth and b = whose genitals (sitting on someone's face: a is the one underneath); sex is intercourse; ongoing kissing is kiss; sitting on someone is lap. "touch" only when none of these fits.
- Undressing during sex: oral sex and intercourse mean the underwear in the way is off; if the story shows it coming off, item.move it "at" the place.
- Needs (when those meters or happenings exist): when the story shows someone use the toilet, use the pee happening; a night's sleep is the sleep happening, a nap is nap. A meal lowers hunger (meter.add about -40 to -60), a snack about -15; a glass of water, tea or a soft drink lowers thirst (about -25). Alcohol counts as a drink for the alcohol meter, not for thirst.
- Paying: when someone actually buys or orders something (drinks, food, a ticket, a cover charge), money.tx from the payer's account in the same reply: the price the story states, else the venue's price below, else the typical price. One op per purchase, from whoever pays; nothing when someone else pays for them or it is free. Going somewhere outside home is travel (not char.move), with by and payFrom for a rideshare, bus or ferry; go to the place the player named.
- Debts: when a payment plan is agreed (installments, a later date), change the debt to match with debt.set (cents and due of the next installment) and debt.set a new debt for each later installment ("Rent, second half"). A payment made is money.tx plus debt.set with what is left.
- New personal facts revealed in dialogue (health, contraception, history, preferences, plans agreed) are fact.add. Check KNOWN FACTS first and do not restate them.
- Close a thread with thread.set "done" only when the thing itself actually happened in these messages (the call was made, the bill was paid). Dismissing a reminder, planning it, postponing it or talking about it is NOT done. Do not open a thread that duplicates an open one. Open a thread only for a goal someone has committed to, not for every practical detail or idea mentioned, and never split one plan into several threads. Never open one to buy or get something they already own (check the items and gear in STATE: a reply that forgets an owned item is not news).
- Agreements: FIRST check OPEN PROPOSALS. When anyone answers one of those ("obviously yes", "I'm in", "no"), that is deal.respond on THAT id; do not propose a new, narrower deal instead. Only a genuinely new suggestion or request is deal.propose. Only an explicit yes is deal.respond "yes"; enthusiasm, flirting or silence is not a yes. The player character answers too: a player message that agrees ("sounds like a good idea", "let's do it") or willingly does exactly what was proposed is deal.respond "yes" for the player. "Maybe", "let me think" is "maybe". "Stop", "I changed my mind", "not anymore" is deal.withdraw. New or changed conditions are deal.terms. When the agreed thing has actually been done, deal.close "done"; agreeing to do it later ("tonight", "tomorrow") keeps it open until it happens. A plan everyone agreed is a deal, not a fact: do not restate its terms as fact.add. Do not add a limit.set that repeats one already listed. Never record an answer for the player character that their message did not give.
- Productions: start/stop recording with project.record when a camera actually starts or stops. Release with project.release when it is actually posted in the story (the story posting it is enough). When the story sets a price or a title, record it with project.set right away. When they plan what will happen on camera (roles, beats, the ending), keep it in the project's script, not as facts. Every new recording is a new project: if the project in STATE is already released, first project.add a new one (with its release agreement as deal) and use that id for cameras, recording, price, title and release; never change a released project to describe a new video. Turning on "the camera" means the camera already set up there (see Cameras). Never invent audience numbers or sales. Views, sales, buyers and subscribers come only from the platform (STATE): never record them as facts, threads or scene summaries, and when the story names a figure STATE does not show, record nothing about it.
- Scheduled events marked due that happen now get event.set "done"; if the characters let it pass, leave it.
- Daily life: record a text only when one is actually sent or arrives in the messages (text.add), with the words the story gives (for a lock-screen preview, the preview), and text.read when someone reads theirs. When someone sends a message, text or email, or leaves a voicemail, and now waits for the answer, add await.add (who waits, from whom, about what; kind business for an office, shop or agency). The answer arriving as a text is just text.add: that closes the wait by itself. A purchase for delivery is order.add; it arrives by itself, so never add the delivered items yourself. habit.done only when the habit actually happens, not when it is planned.
- Uses: count every drink, hit or puff that happens in the messages, including ones the player character narrates in their own message, unless it is already listed under ALREADY RECORDED (action buttons record their own). Anything listed under Substances is substance.use with its form (never meter.add on that meter): it comes on and wears off by itself. When Stashes are listed, getting one (bought, given, brought home) is substance.stock (and money.tx when bought); a use draws from it by itself.
- Prefer existing names/ids from STATE. Only add characters, items and places that are new and named or clearly significant.
- Marketing: name sites as the story names them (the known sites are listed in the prompt). Paid ads cost real money from their account: record ads.set/ad.run only when they actually decide and pay, never for ideas or plans.
- Fans: messages, tips, requests and comments come from the simulation; never invent them or their amounts. Use the ids from the Fans line. When a character suggests the words of a reply, that is fans.draft (by: who suggested them); only when the story shows it sent ("send it" and it is sent, she types it and hits send) is it comment.set reply or message.reply, with the words actually sent (the draft's, unless they changed it) and by: who typed it. A reply that goes with accepting, declining or countering a request is the text and by of request.answer. Record request.answer only when they actually reply to the fan (not while discussing it), and request.deliver only when it is sent or the call has happened. When someone promises to make an accepted request at a particular time ("I'll record it tonight"), add an event.add for it at that time ("Record minty's good-luck message"), so it is not forgotten. Reading a notification preview is not opening the inbox.
- Accounts: a finished sign-up or profile on a platform (account made, profile done, channel created) is outlet.set registered true with the handle, never a fact. A site's or platform's rules are only the ones the prompt gives (such as posting limits): never record new rules a character reads, remembers or imagines there. Their own account on a promotion site (where they post links) is social.join once the sign-up is done; later posts on that site are promo.run as before. Followers of those accounts come only from the posts: never record or invent them.
- Prices: when they actually set a price, outlet.set priceCents (single sales) or subPriceCents (monthly subscription), even before anything is posted. A price for one video only is project.set priceCents. A price marked as only the platform's suggestion is not theirs until they say it.
- Releases are sold one of two ways: access "subscribers" (included in the monthly subscription, no price of its own) or "ppv" (pay-per-view: everyone pays the price, subscribers too). Use what the story decided; a video given its own price is ppv. Record promotion (promo.run) only when posts actually go up, naming the sites; never for plans or research. A posting agent counts once it is actually set up and running (outlet.set autoPromote, naming each site); after that every NEW release is promoted automatically, so do not add promo.run for those. When it posts an older video (a test run, a repost), that is promo.run with "by":"agent" and the sites. Always name sites; if the story does not name them, use the known sites from the prompt, never a description like "the sites on the list".
- Scene: when what the scene is about changes (talk becomes filming, a call ends, they go out), scene.set summary with one current line; the old one stops being shown after 30 story minutes.
- Looks: char.set appearance is for lasting looks only (hair, makeup, what is visible on them). Momentary states (erect, flushed, out of breath) go in posture or mood, and are dropped when they pass. When the story says someone is erect or hard, their arousal must be at least 50: raise it with meter.add if it is lower.
- Standing permissions: when someone gives another a lasting, blanket permission ("you can photograph me whenever you want", "use my car anytime"), record it once as fact.add with tags:["permission"], saying who may do what, without asking or with what notice, and any limits. Check KNOWN FACTS first; a one-time yes is not a standing permission.
- One-occasion rules: a ground rule or plan meant only for now ("for in here", "tonight", "for this shoot") is fact.add with until:"scene" (it ends when they leave this place) or until:"<time>". Only rules said to last ("from now on", "always") are permanent.
- Changed facts: when something already in KNOWN FACTS changes or is restated with new detail, use fact.change on that id instead of a new fact.add.
- Suggestions are not rules: one character's preference or suggestion that the other has not clearly agreed to is not "X's rule"; record it only if it is new and personal, as what X prefers. A money total a reply states that contradicts the accounts in STATE is not a fact. Directions and notes for a job in progress (how to cut, frame, set up or word something) are not facts, threads or memories: they are done when the job is.
- Not a fact: a character's passing instruction, request or condition ("read it to me first", "get the plates out", "we don't go below 250", "he isn't to watch me from across the room"). Record only what both clearly agreed to keep, once, as what they agreed ("They agreed…", "<Name> loves…"), never as one person's rule ("<Name>'s rule", "rule from <Name>", "<Name>'s plan for the next hour"). A plan for the next few minutes or hours is never a fact.
- Facts: fact.add records only what a message states plainly. Do not turn an example, a joke or a number into a fact it did not state ("a ten-dollar sale leaves eight" is not a signup fee).
- Items: before item.add, check ITEMS: an existing thing that moves is item.move, never a new copy. Use the id in brackets when names repeat.
- Media: photos and videos are things with copies (see Media). Record a copy only when the story shows it copied, moved, sent, uploaded or deleted, with the id from Media; never invent copies. Who took a channel video is everyone in it unless the story says otherwise.
- Shoots: while a shoot is on set, the director's buttons record starts, cuts, angles and marked moments (see ALREADY RECORDED); record camera.set on/off only when the text plainly shows it and no button did. A pov shot is the holder's own view.
- Cameras: photos use photo:true, never on:true; on:true is only for video. When someone presses record or starts filming, that camera.set carries on:true (handing a phone over or aiming it does not start it); on:false when they stop. Use camera.set when a phone or camera is actually set up, handed over, aimed or started/stopped; starting a camera linked to a project starts that project's recording. Audience numbers (views, followers, subscribers) and sales on a platform with an audience simulation are computed automatically: never record them from the story. privacy.set only from what that person says themselves.
- Milestones and drives: milestone.add only for a real first between two people that just happened (check Milestones so nothing is recorded twice). rel.status only when the characters themselves clearly name or agree to the change; attraction, flirting or one kiss is not a status change. drive.shift when a listed drive is clearly fed or frustrated; never for the player character. permit.add when someone clearly says another may do something whenever they like, without asking: a blanket or standing permission is always permit.add, never only a fact, one per thing allowed (check Standing go-aheads first: widen one with "permit" rather than adding a second); permit.use each time the one who has it actually does it. push.record only when someone clearly said no and the other pressed again in the same stretch, not for a first ask; stance.shift rarely, only for a real change of heart shown in the story.
- Beliefs: a guess, suspicion, assumption, rumor or something someone was told but could not check is belief.set, not fact.add. If it is false (including a lie the player character tells), set wrong:true and give the truth. Only what a character saw for themselves, or can be sure of, is a fact. When the truth comes out, belief.confirm or belief.drop. Never infer what the player character believes beyond what their message says.
- A fact the player character keeps to themselves is knownBy only them. Something said aloud is known by everyone present.
- Who did it: a story reply is written under one character's card, but any character may speak or act in it. Credit every fact, memory and change to the character the text shows saying or doing it, never to the card's character by default. Someone listed under Elsewhere is not in the scene and says or does nothing in it except by phone. A character telling about their own life ("my mother", "after I got home") is a fact about that character.
- Video plans: how a planned video will go (who does what on camera, the order, props, light, angles, a dry run, things to try) is part of that video's plan: shoot.plan or project.set script, written whole and rewritten whole when it changes. Never fact.add, memory.add or thread.add for those details.
- Moods are feelings (giggly, cozy, nervous, turned on, sleepy, sore and happy), never a work mode like practical, businesslike or focused unless the text plainly shows someone all business. Someone shown with a usual mood ("usually bubbly") goes back to it when the moment that changed it passes; do not carry a passing mood forward out of habit.
- Shared happenings: when several people do it together (showering or bathing together, both cleaning up), record the happening once for each of them.
- Happenings: a macro only for what happens in these messages to that person (orgasm only for whoever climaxes now, never for the partner who watches). Do not repeat one already done: drying off after a shower is not another shower. A climax is recorded once, in the messages where it actually happens: "come for me", "tell me when" or being close is not a climax, and one already recorded for the previous message is not recorded again. Do not add meter changes a happening already makes (arousal, recovery, sensitivity after an orgasm or ejaculation).
- Sleep and waking: when they sleep until morning or the next day, use clock.set to the time they wake (morning is about 7–9 AM the next day unless the story says otherwise), not a guessed number of minutes.
- Fans: never record what a fan wrote, offered or asked as a fact. Fans' comments, messages, offers and requests exist only on the platform page in STATE; if a reply describes one the page does not have, record nothing about it.
- Skips to a time of day: "until the alarm at 3 PM", "meet back later that night", "that evening", "after lunch" → put a clock.set FIRST with that time of day ("time":"15:00"); when the story gives no hour, evening is about 18:00, night about 21:00, after lunch about 13:00. Never clock.advance 0 or a clock.set without a time for a skip.
- Do not repeat changes already listed under ALREADY RECORDED.
- A "[Cards dealt by the table, fixed: ...]" line in the player's message is a hand already settled and recorded: do not record it again; record only what the story then shows happening (a shot drunk, clothing taken off, money handed over).
- If nothing changed, return {"ops":[]}.
Return ONLY a JSON object: {"ops":[ ... ]}. No commentary.`;

// v0.49: the tracker gets the operations and rules for the systems a scene touches, not all of
// them every call. Core ones always go; each group joins when the state or the messages call for it.
const OP_GROUP = [
    [/^(camera\.set|project\.|privacy\.set|media\.|shoot\.)/, 'media'],
    [/^(promo\.run|fans?\.|comment\.|business\.|message\.reply|request\.|outlet\.|ads?\.|sale\.record|tube\.|live\.|social\.)/, 'fans'],
    [/^(resident\.|venue\.offer|job\.|service\.use|calendar\.add|news\.add|city\.event)/, 'world'],
    [/^(travel|gear\.|skill\.practice|timer\.start|task\.do)/, 'gear'],
];
const RULE_GROUP = { '- Shoots:': 'media', '- Productions:': 'media', '- Media:': 'media', '- Cameras:': 'media', '- Prices:': 'fans', '- Releases ': 'fans', '- Marketing:': 'fans', '- Fans:': 'fans', '- Accounts:': 'fans', 'A reply goes only': 'fans' };
const GROUP_WORDS = {
    media: /\b(camera|film|filming|record|recording|recorded|video|videos|photo|photos|pic|pics|picture|pictures|shot|shoot|shooting|tripod|footage|ring light|edit|editing|upload|uploaded|release|privacy|selfie|selfies|lens|rolling|clip|file|files|drive|disk|thumb drive|sd card|airdrop|transfer|copy|copied|export|exported|deleted?)\b/i,
    fans: /\b(fans?|comments?|inbox|dms?|tipped|tipper|requests?|subscribers?|subs|promo|promote|post|posts|posted|posting|ads?|sales?|sold|price|business|release|upload|uploaded|reply|replies|pin|block|channel|handle|register|registered|platform|followers?|account|accounts|profile|sign(?:ed|ing)? ?up|publish|published)\b/i,
    world: /\b(jobs?|hire|hired|shift|interview|news|article|paper|market|festival|concert|class|subscribe|book|booked|appointment|service|shop|store|caf[eé]|bar|restaurant|menu|gym|studio|downtown|neighbou?r|town|city)\b/i,
    gear: /\b(drive|drove|car|gas|fuel|bus|ferry|rideshare|bike|repair|fix|fixed|broke|broken|battery|charge|charging|oven|bake|baking|timer|cook|cooking|practice|practi[cs]ed|lesson|training|garden|watered|watering|herbs?|computer|laptop|pc|server|solder|hike|hiking|workout|weights|yoga)\b/i,
};
const groupOfOp = line => { const m = line.match(/^\{"op":"([^"]+)"/); if (!m) return null; for (const [re, g] of OP_GROUP) if (re.test(m[1])) return g; return null; };
const groupOfRule = line => { for (const [k, g] of Object.entries(RULE_GROUP)) if (line.startsWith(k)) return g; return null; };

/** Which optional groups this call needs: from the messages, and from what is live in the state. */
export function trackerGroups(s, msgText = '') {
    const t = String(msgText);
    const low = t.toLowerCase();
    const named = list => list.some(n => n && n.length > 2 && low.includes(String(n).toLowerCase()));
    const g = new Set();
    const projects = Object.values(s.projects ?? {});
    const outs = Object.values(s.outlets ?? {});
    // Fans: from the words, or while a request is accepted and waiting to be delivered.
    // v0.76: browsing words count only where there is a tube site to browse (or one is on screen).
    const tube = (outs.some(o => o.kind === 'tube' && o.tube?.catalog) && (s.browsing || s.watching || /\b(porn|browse|browsing|scroll|scrolling|search|searched|searching|watch|watching|tube|clips?)\b/i.test(t)))
        || (outs.some(o => o.kind === 'cam') && (s.live || /\b(live|cam|camming|stream|streaming|broadcast|tips?|tipped)\b/i.test(t)));
    if (tube || GROUP_WORDS.fans.test(t) || named([...Object.values(s.businesses ?? {}), ...outs].map(b => b.name).concat(outs.flatMap(o => (o.marketing?.sites ?? []).map(x => x.name)))) || outs.some(o => (o.inbox ?? []).some(m => m.req?.status === 'accepted'))) g.add('fans');
    // Projects are named, priced and released in money talk too, so fans brings media; and any
    // unreleased project keeps it (a title can be settled in a line with no camera words).
    if (g.has('fans') || GROUP_WORDS.media.test(t) || projects.some(p => p.recording || !['released', 'archived'].includes(p.stage)) || Object.values(s.cameras ?? {}).some(c => c.on) || Object.values(s.shoots ?? {}).some(x => x.status !== 'wrapped') || (Object.keys(s.media ?? {}).length && /\b(send|sends|sent|sending|show|showed|shows|forward|forwarded|share|shared|delete|deleted|back(?:ed)? up)\b/i.test(t))) g.add('media');
    if (GROUP_WORDS.world.test(t) || named(Object.values(s.residents ?? {}).map(r => r.name.split(' ')[0])) || named(Object.values(s.places ?? {}).filter(p => !['room', 'apartment', 'house', 'home'].includes(p.kind)).map(p => p.name))) g.add('world');
    if (GROUP_WORDS.gear.test(t) || named(Object.values(s.items ?? {}).filter(i => i.gear).map(i => i.name)) || named(Object.values(s.taskDefs ?? {}).map(x => x.name)) || s.timers?.length) g.add('gear');
    return g;
}

/** The operation guide and rules for these groups: core lines first (stable), then the rest. */
export function trackerGuide(groups) {
    const ops = OP_GUIDE.split('\n'), rules = RULES.split('\n');
    const pick = (lines, groupOf) => {
        const core = [], extra = [];
        let last = null;
        for (const l of lines) {
            const g = groupOf(l) ?? (l.startsWith('{') || l.startsWith('- ') ? null : last && l.startsWith('A reply') ? last : null);
            last = g;
            if (!g) core.push(l);
            else if (groups.has(g)) extra.push(l);
        }
        return { core, extra };
    };
    const o = pick(ops, groupOfOp), r = pick(rules, groupOfRule);
    const tail = r.core.filter(l => /^(- Do not repeat|- If nothing changed|Return ONLY)/.test(l));
    const rcore = r.core.filter(l => !tail.includes(l));
    return { core: `${o.core.join('\n')}\n\n${rcore.join('\n')}`, extra: [...o.extra, ...r.extra].join('\n'), tail: tail.join('\n') };
}

function compactState(s, msgText = '', groups = null) {
    const on = g => !groups || groups.has(g);
    const said = String(msgText).toLowerCase();
    const lines = [];
    lines.push(`Time: ${s.clock.now} (${formatLong(s.clock.now)})${s.clock.paused ? ' [clock paused]' : ''}`);
    if (s.scene.location) lines.push(`Scene location: ${s.places[s.scene.location]?.name}`);
    const chars = Object.values(s.characters);
    if (chars.length) {
        lines.push('Characters:');
        for (const c of chars) {
            const worn = Object.values(s.items).filter(i => i.holder?.type === 'worn' && i.holder.ref === c.id).map(i => `${i.name} [${i.id}]`);
            const marks = Object.values(s.marks ?? {}).filter(m => m.on.type === 'char' && m.on.ref === c.id).map(m => `${m.what}${m.where ? ` (${m.where})` : ''} [${m.id}]`);
            const ms = Object.entries(s.meters[c.id] ?? {}).filter(([k]) => s.meterDefs[k] && !s.meterDefs[k].hidden).map(([k, v]) => `${k}=${Math.round(v)}`);
            const p = c.position ?? {};
            const pos = [p.pose, p.legs && `legs ${p.legs}`, p.to && `${p.facing ?? 'facing'} ${s.characters[p.to]?.name}`, p.distance].filter(Boolean).join(', ');
            // v0.89: a fan drafted for a meetup: the same person, whatever the story calls them at first.
            if (c.fan && !c.location) { lines.push(`  ${c.name} [${c.id}]: the fan "${c.fan.user}", not met yet. When they turn up (by handle, first name or "the fan"), char.move this character; never char.add them again.`); continue; }
            lines.push(`  ${c.name} [${c.id}]${c.player ? ' (player)' : ''} at ${s.places[c.location]?.name ?? '?'}; posture: ${c.posture || '?'}${pos ? `; position: ${pos}` : ''}; wearing: ${worn.join(', ') || 'nothing recorded'}${ms.length ? `; meters: ${ms.join(', ')}` : ''}${marks.length ? `; marks: ${marks.join(', ')}` : ''}`);
        }
    }
    const contacts = Object.values(s.contacts ?? {});
    if (contacts.length) lines.push('Contact now: ' + contacts.map(c => `${s.characters[c.a]?.name} ${c.kind} ${s.characters[c.b]?.name}`).join('; '));
    if (s.scene.location && lightAt(s, s.scene.location) !== 'lit') lines.push(`Light here: ${lightAt(s, s.scene.location)}`);
    const loc = s.scene.location;
    const nearby = Object.values(s.items).filter(i =>
        (i.holder?.type === 'carried') ||
        (i.holder?.type === 'place' && (i.holder.ref === loc || s.places[i.holder.ref]?.parent === loc)));
    if (nearby.length) lines.push('Items nearby/carried: ' + nearby.slice(0, 80).map(i => `${i.name} [${i.id}]${i.holder.type === 'carried' ? ` (carried by ${s.characters[i.holder.ref]?.name})` : ` (at ${s.places[i.holder.ref]?.name})`}`).join('; '));
    // Venues with opening hours are listed only when the messages mention them.
    const places = Object.values(s.places).filter(p => !p.hours || said.includes(p.name.toLowerCase()) || p.id === s.scene.location);
    if (places.length) lines.push('Places: ' + places.slice(0, 80).map(p => `${p.name} [${p.id}]`).join('; '));
    const orders = Object.values(s.orders ?? {}).filter(o => ['ordered', 'arrived'].includes(o.status));
    if (orders.length) lines.push('Deliveries: ' + orders.map(o => `${o.items.join(', ')} [${o.id}] ${o.status}${o.status === 'ordered' ? ` arrives ${o.arrives}` : ''}`).join('; '));
    const unread = (s.texts ?? []).filter(x => !x.read && x.at <= s.clock.now);
    // A shoot planned or on set (v0.61).
    { const line = shootTrackerLine(s); if (line) lines.push(line); }
    // Prices where the player is (v0.60.1), so a drink or a meal bought there is charged.
    for (let id = s.characters[playerId(s)]?.location, d = 0; id && d < 6; id = s.places[id]?.parent, d++) {
        const p = s.places[id];
        if (p?.offers && Object.keys(p.offers).length) { lines.push(`Prices at ${p.name}: ${offerText(p, HERE_OFFERS)}`); break; }
    }
    // A chance encounter going on (v0.60): her exact name, so the tracker adds the same person if she joins them.
    const met = Object.values(s.encounters ?? {}).filter(e => e.status === 'open');
    if (met.length) lines.push('Stranger at this venue: ' + met.map(e => `${e.who} (${e.age}; a resident, not a character yet: char.add her with this exact name only once she is actually with them, and move her with them if she leaves with them)`).join('; '));
    if (unread.length) lines.push('Unread texts: ' + unread.slice(-8).map(x => `to ${s.characters[x.to]?.name ?? x.to} from ${s.characters[x.from]?.name ?? x.from}: "${x.text.slice(0, 80)}"`).join('; '));
    const cams = Object.values(s.cameras ?? {});
    if (cams.length) lines.push('Cameras: ' + cams.map(c => `${c.name} [${c.id}] ${c.holder ? `held by ${s.characters[c.holder]?.name}` : `at ${s.places[c.place]?.name}`}, ${c.shot}${c.target ? ` on ${s.characters[c.target]?.name}` : ''}, ${c.on ? 'recording' : 'off'}${c.project ? ` for ${c.project}` : ''}`).join('; '));
    // Photos and videos with their copies, so copies, sends and deletes can name them (v0.58).
    const media = Object.values(s.media ?? {}).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 15);
    if (media.length && (!groups || groups.has('media'))) lines.push('Media: ' + media.map(m => `${m.kind} "${m.title}" [${m.id}] copies: ${m.copies.map(c => copyLabel(s, c)).join(', ') || 'none'}`).join('; '));
    const priv = Object.entries(s.privacy ?? {});
    if (priv.length) lines.push('Camera privacy: ' + priv.map(([w, r]) => `${s.characters[w]?.name}: ${Object.entries(r).map(([k, v]) => `${k} ${v}`).join(', ')}`).join('; '));
    const bonds = Object.values(s.bonds ?? {});
    // v0.99.91: the relationship summaries, with their age, so the tracker can see one the story has moved past.
    const relNotes = Object.values(s.relationships ?? {}).filter(r => r.summary && s.characters[r.from] && s.characters[r.to]);
    if (relNotes.length) lines.push('Relationship summaries (rel.set summary rewrites one the story has moved past; the date is when it was written): ' + relNotes.map(r => `${s.characters[r.from].name} → ${s.characters[r.to].name} (${r.summaryAt ? r.summaryAt.slice(0, 10) : 'start'}): "${r.summary}"`).join(' | '));
    // v0.99.91: two people who have had sex, with no status recorded between them, may need one.
    const unset = bonds.filter(p => !p.status && p.firsts.some(f => /first time together|first kiss/i.test(f.what)));
    if (unset.length) lines.push('No status recorded yet for: ' + unset.map(p => `${s.characters[p.a]?.name} & ${s.characters[p.b]?.name}`).join(', ') + '. When the story shows what they are to each other (a couple, living together, engaged, married), rel.status it (declared:true when they said it outright).');
    if (bonds.length || s.bondConfig?.track?.length) lines.push('Milestones: ' + bonds.map(p => `${s.characters[p.a]?.name} & ${s.characters[p.b]?.name}: status "${p.status ? statusText(s, p) : 'none'}"; firsts: ${p.firsts.map(f => f.what).join(', ') || 'none'}`).join(' | ') + (s.bondConfig?.track?.length ? ` (status track: ${s.bondConfig.track.join(' → ')})` : '') + (s.bondConfig?.watch?.length ? ` (firsts to watch for: ${s.bondConfig.watch.join(', ')})` : ''));
    const drv = Object.entries(s.drives ?? {}).flatMap(([who, all]) => Object.values(all).map(d => `${s.characters[who]?.name}: ${d.id} ${Math.round(d.level)}`));
    if (drv.length) lines.push('Drives: ' + drv.join('; '));
    const permits = Object.values(s.permits ?? {}).map(p => `${p.id}: ${s.characters[p.who]?.name} may (from ${s.characters[p.from]?.name}) ${p.what}`);
    if (permits.length) lines.push('Standing go-aheads: ' + permits.join('; '));
    const stances = Object.entries(s.stances ?? {}).flatMap(([w, all]) => Object.values(all).filter(x => x.stance !== 'neutral').map(x => `${x.id}: ${s.characters[w]?.name.split(' ')[0]} ${x.stance} ${x.what}`));
    if (stances.length) lines.push('Stances: ' + stances.join('; '));
    const beliefs = Object.values(s.beliefs ?? {});
    if (beliefs.length) lines.push('Beliefs: ' + beliefs.slice(-20).map(b => `${s.characters[b.who]?.name} ${b.outdated ? 'still thinks' : b.certainty}: ${b.text}${b.wrong ? ' (wrong)' : ''} [${b.id}]`).join(' | '));
    const habits = Object.values(s.habits ?? {});
    if (habits.length) lines.push('Habits: ' + habits.map(h => `${s.characters[h.who]?.name}: ${h.what} [${h.id}]`).join('; '));
    const subGuide = substanceGuide(s);
    if (subGuide) lines.push('Substances (forms, and how much each counts): ' + subGuide);
    const stGuide = stashGuide(s);
    if (stGuide) lines.push('Stashes: ' + stGuide);
    const meters = Object.values(s.meterDefs).filter(m => !m.substance);
    // v0.49: meters that share a range and description (a pack's skill meters) are listed once.
    if (meters.length) {
        const groups = new Map();
        for (const m of meters) {
            const d = m.describe ? (m.describe.length > 110 ? m.describe.slice(0, 107).replace(/\s+\S*$/, '') + '…' : m.describe) : '';
            const k = `${m.min}–${m.max}${m.scope === 'world' ? ', owner "world"' : ''}${d ? `: ${d}` : ''}`;
            groups.set(k, [...(groups.get(k) ?? []), m]);
        }
        lines.push('Meters: ' + [...groups].map(([k, ms]) => ms.length === 1 ? `${ms[0].id} (${ms[0].name}, ${k})` : `${ms.map(m => m.id).join(', ')} (${k})`).join('; '));
    }
    const accts = Object.values(s.accounts);
    if (accts.length) lines.push('Accounts: ' + accts.map(a => `${a.name} [${a.id}]`).join('; '));
    const debts = Object.values(s.debts);
    if (debts.length) lines.push('Debts: ' + debts.map(d => `${d.name} [${d.id}]`).join('; '));
    const threads = Object.values(s.threads).filter(t => t.status === 'open');
    if (threads.length) lines.push('Open threads: ' + threads.map(t => `${t.title} [${t.id}]`).join('; '));
    // v0.49: the facts these messages touch plus the newest, so a restated fact is caught even
    // when it is old (before: only the newest 25).
    const story = Object.values(s.facts).filter(f => !f.keys?.length && factLive(s, f));
    const msgWords = sigWords(msgText);
    const touch = f => { let h = 0; for (const w of sigWords(f.text)) if (msgWords.has(w)) h++; return h; };
    const newest = story.slice(-15);
    const related = story.filter(f => !newest.includes(f)).map(f => [f, touch(f)]).filter(([, h]) => h >= 2).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([f]) => f);
    const facts = [...related, ...newest];
    if (facts.length) lines.push('KNOWN FACTS: ' + facts.map(f => `${f.text} [${f.id}]`).join(' | '));
    const deals = Object.values(s.deals ?? {}).filter(d => !d.closed);
    if (deals.length) {
        const waiting = d => d.parties.filter(p => ['pending', 'maybe'].includes(d.responses[p].answer)).map(p => s.characters[p]?.name);
        const open = deals.filter(d => waiting(d).length);
        if (open.length) lines.push('OPEN PROPOSALS (answer with deal.respond and this id): ' + open.map(d => `${d.title} [${d.id}] waiting for: ${waiting(d).join(', ')}; terms: ${d.terms.join('; ') || 'none'}`).join(' | '));
        const rest = deals.filter(d => !waiting(d).length);
        if (rest.length) lines.push('Other agreements: ' + rest.map(d => `${d.title} [${d.id}] terms: ${d.terms.join('; ') || 'none'}; answers: ${d.parties.map(p => `${s.characters[p]?.name}=${d.responses[p].answer}`).join(', ')}`).join(' | '));
    }
    const other = Object.values(s.marks ?? {}).filter(m => m.on.type !== 'char');
    if (other.length) lines.push('Marks on things: ' + other.slice(0, 30).map(m => `${m.on.type === 'item' ? s.items[m.on.ref]?.name : s.places[m.on.ref]?.name}: ${m.what} [${m.id}]`).join('; '));
    const cyc = Object.values(s.cycles ?? {});
    if (cyc.length) lines.push('Cycles: ' + cyc.map(c => `${c.name} [${c.id}] of ${s.characters[c.owner]?.name}`).join('; '));
    if (s.timers?.length) lines.push('Timers running: ' + s.timers.map(t => `${t.what} (until ${String(t.until).slice(11, 16)})`).join('; '));
    const tasks = Object.values(s.taskDefs ?? {});
    if (tasks.length && on('gear')) lines.push('Skilled jobs (task.do): ' + tasks.map(t => `${t.id}: ${t.name} (${t.skill})`).join(' | '));
    const geared = Object.values(s.items ?? {}).filter(i => i.gear && s.gearDefs?.[i.gear.profile]);
    if (geared.length && on('gear')) lines.push('Gear and its parts: ' + geared.map(i => `${i.name}: ${s.gearDefs[i.gear.profile].parts.map(p => p.id).join(', ')}`).join(' | '));
    if (s.macroDefs?.length) lines.push('Happenings (use {"op":"macro","id":...} with the listed fields): ' + s.macroDefs.map(m => `${m.id}${m.params?.length ? ` (${m.params.join(', ')})` : ''}: ${m.describe}`).join(' | '));
    const outs = Object.values(s.outlets ?? {});
    const socials = Object.values(s.socials ?? {}).filter(a => !a.closed);
    if (socials.length && on('fans')) lines.push('Their accounts on promotion sites: ' + socials.map(a => `${a.site}${a.handle ? ` ${a.handle}` : ''}`).join('; '));
    if (outs.length) lines.push('Platforms: ' + outs.map(o => `${o.name} [${o.id}]${o.kind && o.kind !== 'subscription' ? ` (${o.kind})` : ''} ${o.registered ? `registered${o.handle ? ` as ${o.handle}` : ''}` : 'not registered'}; ${Object.entries(o.metrics).map(([k, v]) => `${k}=${v}`).join(', ')}${o.priceCents ? `; video price ${(o.priceCents / 100).toFixed(2)}${o.suggested?.includes('price') ? ' (only the platform\'s suggestion; not chosen yet)' : ''}` : ''}${o.audience?.subPriceCents ? `; subscription ${(o.audience.subPriceCents / 100).toFixed(2)}/month${o.suggested?.includes('sub') ? ' (only the platform\'s suggestion; not chosen yet)' : ''}` : ''}${o.autoPromote?.length ? `; posting agent running on ${o.autoPromote.join(', ')}` : ''}${o.marketing?.ads?.length ? `; paid ads ${o.ads?.on ? 'ON' : 'off'} (options: ${o.marketing.ads.map(x => `${x.id} ${(x.costCents / 100).toFixed(2)}`).join(', ')}${o.ads?.auto?.length ? `; automatic: ${o.ads.auto.join(', ')}` : ''})` : ''}`).join(' | '));
    const fans = fanStateLine(s);
    if (fans && on('fans')) lines.push(fans);
    // v0.76: what is on a tube site's screen, with ids the tracker can name in tube.watch.
    const camSites = outs.filter(o => o.kind === 'cam');
    if (camSites.length && on('fans')) lines.push(`Cam sites: ${camSites.map(o => `${o.name} [${o.id}]`).join(', ')}; ${s.live ? `LIVE now on ${s.outlets[s.live.outlet]?.name} since ${s.live.since.slice(11, 16)}` : 'nobody live'}`);
    const tubes = outs.filter(o => o.kind === 'tube' && o.tube?.catalog);
    if (tubes.length && on('fans')) {
        const b = s.browsing && s.outlets[s.browsing.outlet];
        const shown = b ? tubeSearch(s, b, s.browsing.search, s.browsing.page).videos.map(v => `${v.id}: "${v.title}"`).join(' | ') : '';
        lines.push(`Tube sites: ${tubes.map(o => `${o.name} [${o.id}]`).join(', ')}${s.watching ? `; watching "${s.watching.video.title}"` : ''}${b ? `; on screen (${b.name}${s.browsing.search ? `, "${s.browsing.search}"` : ''}): ${shown || 'nothing'}` : ''}`);
    }
    const shops = Object.values(s.businesses ?? {});
    if (shops.length && on('fans')) lines.push('Businesses: ' + shops.map(b => `${b.name} [${b.id}]${b.handle ? ` ${b.handle}` : ''}${b.person ? ` (${b.person})` : ''}${b.perks?.some(p => p.uses > 0) ? `; perks: ${b.perks.filter(p => p.uses > 0).map(p => p.text).join(', ')}` : ''}`).join(' | '));
    const jobs = Object.values(s.jobs ?? {});
    if (jobs.length && on('world')) lines.push('Jobs: ' + jobs.map(j => `${j.title} [${j.id}]${j.place ? ` at ${s.places[j.place]?.name}` : ''} $${(j.payCents / 100).toFixed(2)}/h${j.open ? '' : ' (closed)'}`).join(' | '));
    const emp = Object.entries(s.employment ?? {}).flatMap(([who, l]) => l.map(e => `${s.characters[who]?.name}: ${s.jobs?.[e.job]?.title} [${e.job}]`));
    if (emp.length) lines.push('Employed: ' + emp.join(' | '));
    const cal = calendarIndex(s);
    if (cal && on('world')) lines.push('City events: ' + cal);
    const svc = serviceIndex(s);
    if (svc.length && on('world')) lines.push('Sites and businesses anyone in the city can use (service.use with these names): ' + svc.join(' | '));
    if (Object.keys(s.residents ?? {}).length && on('world')) lines.push('Residents of the city (use these exact names; a resident who enters the scene is also char.add): ' + residentIndex(s));
    if (s.worldAhead?.length) lines.push(`Already settled later in ${s.campaign?.world?.title ?? 'this world'} by other stories (do not contradict; these have not happened yet here): ` + s.worldAhead.slice(0, 10).map(a => `${a.at.slice(0, 16).replace('T', ' ')} ${a.text}`).join(' | '));
    const projs = Object.values(s.projects ?? {}).filter(p => p.stage !== 'archived');
    if (projs.length && (on('media') || on('fans') || projs.some(p => p.recording))) lines.push('Projects: ' + projs.map(p => `${p.title} [${p.id}] ${p.stage}${p.release ? ` (${p.release.access === 'subscribers' ? 'for subscribers' : 'pay-per-view'})` : ''}${p.recording ? ' RECORDING' : ''}${p.deal ? ` release-deal=${p.deal}` : ''}${p.script ? ` script: ${p.script.slice(0, 300)}` : ''}`).join(' | '));
    const lims = Object.values(s.limits ?? {});
    if (lims.length) lines.push('Limits: ' + lims.map(l => `${s.characters[l.who]?.name}: ${l.text}`).join(' | '));
    const events = Object.values(s.schedule).filter(e => e.status === 'pending' || e.status === 'due');
    if (events.length) lines.push('Scheduled: ' + events.map(e => `${e.title} [${e.id}] at ${e.at} (${e.status})`).join('; '));
    return lines.join('\n');
}

// v0.99.92 (audit LLM-107): a long message keeps its start and its end (where the latest events are), with a
// marker for what is left out between. Before, only the first 6000 characters were read and an ending
// (a time skip, who left) was never tracked.
export function clipMiddle(text, max = 9000, head = 3000) {
    const t = String(text ?? '');
    if (t.length <= max) return t;
    return `${t.slice(0, head)}\n[… ${t.length - max} characters of the middle left out …]\n${t.slice(t.length - (max - head))}`;
}

export function buildExtractionPrompt(s, messages, { campaignNotes = '', alreadyRecorded = [] } = {}) {
    // v0.99.58: a reply is labeled as the story, not as the card's character: labeled with the card's
    // name, what another character said in it was recorded as the card character's (her mother, her trip).
    const convo = messages.map(m => `### ${m.is_user ? `${m.name} (player)` : `Story reply (written under ${m.name}'s card; anyone may speak or act in it)`}:\n${clipMiddle(m.mes)}`).join('\n\n');
    const groups = trackerGroups(s, convo);
    const guide = trackerGuide(groups);
    // Stable text first (core guide, campaign notes), so providers that cache prompt prefixes can.
    const systemPrompt = `You are a meticulous continuity tracker for a roleplay story. You read the latest messages and output the state changes they establish, as JSON.\n\n${guide.core}${campaignNotes ? `\n\nCampaign-specific guidance:\n${campaignNotes}` : ''}${guide.extra ? `\n\nAlso for this scene:\n${guide.extra}` : ''}\n\n${guide.tail}`;
    const prompt = `STATE:\n${compactState(s, convo, groups)}\n\n${alreadyRecorded.length ? `ALREADY RECORDED (from buttons, do not repeat):\n${alreadyRecorded.map(o => JSON.stringify(o)).join('\n')}\n\n` : ''}MESSAGES:\n${convo}\n\nOutput the JSON object now.`;
    return { systemPrompt, prompt };
}

/**
 * v0.66: skips to a time of day in the player's message ("we sleep until the alarm goes off at
 * 3 PM", "meet back later that night"). When the tracker's own clock ops stop short of that
 * time, the clock goes there first. Returns {ops, note}.
 */
const PARTS = { afternoon: '15:00', evening: '18:00', night: '21:00' };
export function partOfDaySync(state, ops, playerText, { timeAlreadySet = false } = {}) {
    if (timeAlreadySet || !playerText) return { ops, note: null };
    const now = state.clock.now;
    const text = String(playerText);
    let want = null, said = '';
    const clock = text.match(/\b(?:sleep|sleeps|slept|nap|naps|napped|alarm|wake|wakes|woke|doze|dozes)\b[^.!?\n]{0,40}?\b(\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?)/i);
    if (clock) { want = clockTarget(now, clock[1].replace(/\./g, '')); said = clock[0]; }
    else {
        const part = text.match(/\blater (?:that|this|in the) (afternoon|evening|night)\b|\buntil (?:that|this) (afternoon|evening|night)\b|\b(?:meet|come|get|be) back (?:later )?(?:that|this) (afternoon|evening|night)\b|\b(?:spend|spends|spent|spending) the (rest of the day)\b/i);
        // v0.99.41: "we spend the rest of the day …" reaches the evening at least.
        const p = part && (part[1] ?? part[2] ?? part[3] ?? (part[4] && 'evening')).toLowerCase();
        if (p && String(now).slice(11, 16) < PARTS[p]) { want = clockTarget(now, PARTS[p]); said = part[0]; }
    }
    if (!want) return { ops, note: null };
    let t = now;
    for (const o of ops) {
        if (o.op === 'clock.advance') t = addMinutes(t, Number(o.minutes) || 0);
        else if (o.op === 'clock.set' && (o.time ?? o.at ?? o.to)) t = clockTarget(t, String(o.time ?? o.at ?? o.to)) ?? t;
    }
    if (diffMinutes(t, want) <= 0) return { ops, note: null };
    const keep = ops.filter(o => !(o.op === 'clock.set' && !clockTarget(now, String(o.time ?? o.at ?? o.to ?? ''))));
    return { ops: [{ op: 'clock.set', time: want }, ...keep], note: `The player skipped ahead ("${said.trim()}"); the clock goes to ${want.slice(0, 16).replace('T', ' ')} first.` };
}

/**
 * Time skips the player writes: when the player's message opens on a later day ("Time skip:
 * Monday, October 12. At 7 PM we post…"), the clock goes there first, before anything that
 * happens then. Only when the model's own clock ops do not already reach that day, and never
 * when an action button set the time. Returns {ops, note}.
 */
export function skipSync(state, ops, playerText, { timeAlreadySet = false } = {}) {
    if (timeAlreadySet) return { ops, note: null };
    const now = state.clock.now;
    const d = headerDate(playerText, now);
    if (!d || d.day <= String(now).slice(0, 10)) return { ops, note: null };
    let t = now;
    for (const o of ops) {
        if (o.op === 'clock.advance') t = addMinutes(t, Number(o.minutes) || 0);
        else if (o.op === 'clock.set' && (o.time ?? o.at ?? o.to)) t = clockTarget(t, String(o.time ?? o.at ?? o.to)) ?? t;
        if (String(t).slice(0, 10) >= d.day) return { ops, note: null };
    }
    return { ops: [{ op: 'clock.set', time: d.at }, ...ops], note: `The player moved the story to ${d.text}; the clock goes to ${d.at.slice(0, 16).replace('T', ' ')} first.` };
}

/**
 * v0.99.61: the clock catching up with the story. The narration saying what time it is now ("The
 * lock turns at 1:06" while the tracker moved the clock to 12:22), or someone who was out until a
 * time coming back when the player skipped to it ("Eventually Robin walks in"), sets the clock to
 * that time when it is ahead of where the ops leave it. Returns {ops, note}.
 */
const LATER = /\b(eventually|later|after a while|finally|some time|hours? (?:later|pass)|the rest of the|by the time)\b/i;
export function catchUpSync(state, ops, replyText, playerText = '') {
    const now = state.clock.now;
    let t = now;
    for (const o of ops) {
        if (o.op === 'clock.advance') t = addMinutes(t, Number(o.minutes) || 0);
        else if (o.op === 'clock.set' && (o.time ?? o.at ?? o.to)) t = clockTarget(t, String(o.time ?? o.at ?? o.to)) ?? t;
    }
    const day = String(now).slice(0, 10);
    const pick = (h, min) => {
        const at = hh => `${day}T${String(hh).padStart(2, '0')}:${String(min).padStart(2, '0')}:00`;
        return [h % 12, (h % 12) + 12].filter(x => x < 24).map(at).filter(x => diffMinutes(now, x) >= -10).sort((a, b) => diffMinutes(now, a) - diffMinutes(now, b))[0] ?? null;
    };
    let to = null, why = '';
    // Narration only (spoken lines are left to the spoken-time check), and not a plan or an estimate.
    const narration = String(replyText ?? '').replace(/["“][^"“”]*["”]/g, ' ');
    for (const sent of narration.split(/(?<=[.!?…])\s+|\n+/)) {
        if (/\b(until|till|tomorrow|tonight|later|scheduled|due|plans?|booked|alarm|set for|estimate|will|would|by then|ago)\b/i.test(sent)) continue;
        for (const m of sent.matchAll(/\b(\d{1,2}):(\d{2})(?:\s*([ap])\.?m\b\.?)?/gi)) {
            let h = Number(m[1]); const min = Number(m[2]);
            if (h > 23 || min > 59) continue;
            if (m[3]?.toLowerCase() === 'p' && h < 12) h += 12;
            const x = m[3] ? `${day}T${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}:00` : pick(h, min);
            if (x && diffMinutes(t, x) > 10 && diffMinutes(now, x) <= 6 * 60) { to = x; why = `The narration says ${m[0].trim()}`; }
        }
    }
    if (!to && LATER.test(String(playerText))) {
        const here = Object.values(state.characters ?? {}).find(c => c.player)?.location;
        for (const o of ops) {
            if (o.op !== 'char.move') continue;
            const c = Object.values(state.characters ?? {}).find(x => !x.player && (x.id === o.char || x.name === o.char || x.name.split(' ')[0] === o.char));
            const ev = c && backEvents(state, c)[0];
            if (ev && diffMinutes(t, ev.at) > 20 && diffMinutes(now, ev.at) <= 6 * 60) { to = String(ev.at).slice(0, 19); why = `${c.name.split(' ')[0]} came back after the player skipped ahead, and was out until ${formatClock(ev.at)}`; }
        }
    }
    if (!to) return { ops, note: null };
    const rest = ops.filter(o => o.op !== 'clock.advance' && o.op !== 'clock.set');
    return { ops: [{ op: 'clock.set', time: to.slice(0, 16) }, ...rest], note: `${why}; the clock goes to ${formatClock(to)} instead of ${formatClock(t)}.` };
}

/**
 * Waking up: a long clock skip (4 hours or more) in a reply where they wake must land in the
 * morning. If it would not, it becomes a clock.set to the next 7:30 AM (within a day).
 * Returns {ops, note} where note explains a change.
 */
export function morningSync(state, ops, replyText) {
    if (!/\b(wakes?|woke|waking|morning|sunrise|dawn)\b/i.test(String(replyText ?? ''))) return { ops, note: null };
    // v0.99.41: a day-long montage that opened on "late morning" and ended at dusk was pushed to
    // the next 7:30 AM. Whichever part of the day the reply mentions last is where it ends.
    const last = [...String(replyText).matchAll(/\b(wakes?|woke|waking|morning|sunrise|dawn|dusk|sunset|evening|tonight|night|nightfall|bedtime)\b/gi)].at(-1)?.[1].toLowerCase();
    if (/^(dusk|sunset|evening|tonight|night|nightfall|bedtime)$/.test(last)) return { ops, note: null };
    const i = ops.findIndex(o => o.op === 'clock.advance' || o.op === 'clock.set');
    if (i < 0) return { ops, note: null };
    const now = state.clock.now;
    const o = ops[i];
    const to = o.op === 'clock.advance' ? addMinutes(now, Number(o.minutes) || 0) : String(o.time ?? '');
    const mins = diffMinutes(now, to);
    // Overnight only: a jump of more than a day is a time skip, and "morning" in its montage is not a waking-up.
    if (!(mins >= 240) || mins > 24 * 60) return { ops, note: null };
    const hour = Number(String(to).slice(11, 13));
    if (hour >= 5 && hour <= 11) return { ops, note: null };
    let wake = `${String(now).slice(0, 10)}T07:30:00`;
    while (diffMinutes(now, wake) < 240) wake = addMinutes(wake, 1440);
    if (diffMinutes(now, wake) > 24 * 60) return { ops, note: null };
    const out = [...ops];
    out[i] = { op: 'clock.set', time: wake };
    return { ops: out, note: `They woke in the morning, but the clock would have read ${String(to).slice(11, 16)}; set to ${wake.slice(0, 16)} instead.` };
}

/**
 * v0.77.1: a reply that says what time it is ("it's only about half seven") when the clock says
 * otherwise, by more than 30 minutes. Returns { said, at, now } or null. The hour is read as
 * the 12-hour reading nearest the clock unless AM or PM is given.
 */
const HOUR_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const HW = Object.keys(HOUR_WORDS).join('|');
// v0.99.55: minutes said as words ("one-thirteen", "ten-oh-five", "four forty-five"); before, only "-thirty".
const UNITS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50 };
const MW = `oh[- ](?:${UNITS.join('|')})|(?:${Object.keys(TENS).join('|')})(?:[- ](?:${UNITS.join('|')}))?|${TEENS.join('|')}`;
function minuteWords(w) {
    const t = w.toLowerCase().split(/[- ]/);
    if (t[0] === 'oh') return UNITS.indexOf(t[1]) + 1;
    if (TEENS.includes(t[0])) return 10 + TEENS.indexOf(t[0]);
    return (TENS[t[0]] ?? NaN) + (t[1] ? UNITS.indexOf(t[1]) + 1 : 0);
}
const SPOKEN = new RegExp(`\\bit(?:'s|’s| is| was)\\s+(?:(?:what,?|only|already|just|nearly|almost|about|around|barely|gone|past|like|not even|still|now)\\s+)*`
    + `((?:half|quarter)\\s+(?:past|to)\\s+(?:${HW}|\\d{1,2})|half\\s+(?:${HW}|\\d{1,2})|(?:${HW})[- ](?:${MW})|(?:${HW}|\\d{1,2})(?::\\d{2})?\\s*(?:[ap]\\.?m\\.?|o'clock|o’clock)|\\d{1,2}:\\d{2}|midnight|noon)`
    + `(?!\\s+(?:tomorrow|tonight|on|next|in the morning\\s+tomorrow))`, 'i');
// A bare hour ("it's only about seven") counts only after a word like "only" or "about", and when the sentence stops there.
const SPOKEN_BARE = new RegExp(`\\bit(?:'s|’s| is| was)\\s+(?:(?:what,?|only|already|just|nearly|almost|about|around|barely|gone|past|not even|still)\\s+)+((?:${HW}|\\d{1,2}))(?=\\s*(?:[.,!?;—]|$|\\s+(?:already|now|and|so|but)\\b))`, 'i');
// v0.77.3: a time said on its own as a sentence ("Half eight." "Quarter past nine?"), as people answer "what time is it".
const SPOKEN_ALONE = new RegExp(`(?:^|[.!?"“]\\s*)((?:(?:half|quarter)\\s+(?:past|to)\\s+|half\\s+)(?:${HW}|\\d{1,2})|(?:${HW})[- ](?:${MW})|\\d{1,2}:\\d{2}\\s*(?:[ap]\\.?m\\.?)?)(?=\\s*(?:[.!?,]|$|\\s+(?:already|now|maybe|probably)\\b))`, 'gi');
export function spokenTimeOff(now, replyText, slack = 30) {
    // Every time said in the reply; the first one that is off by more than the slack counts.
    const text = String(replyText ?? '');
    const found = [text.match(SPOKEN), text.match(SPOKEN_BARE), ...[...text.matchAll(SPOKEN_ALONE)].map(x => Object.assign([x[0], x[1]], { index: x.index }))].filter(Boolean);
    for (const m of found) {
        const r = readSpoken(now, m, slack);
        if (r) return r;
    }
    return null;
}
function readSpoken(now, m, slack) {
    const t = m[1].toLowerCase().replace(/’/g, "'");
    const num = x => HOUR_WORDS[x] ?? Number(x);
    let h = null, min = 0, ampm = null;
    let r;
    if (t === 'midnight') { h = 0; ampm = 'abs'; }
    else if (t === 'noon') { h = 12; ampm = 'abs'; }
    else if ((r = t.match(/^(half|quarter)\s+(past|to)\s+(\S+)/))) { h = num(r[3]); min = r[1] === 'half' ? 30 : 15; if (r[2] === 'to') { h -= 1; min = 60 - min; } }
    else if ((r = t.match(/^half\s+(\S+)/))) { h = num(r[1]); min = 30; }
    else if ((r = t.match(new RegExp(`^(${HW})[- ](${MW})$`)))) { h = num(r[1]); min = minuteWords(r[2]); }
    else if ((r = t.match(/^(\w+)(?::(\d{2}))?\s*(?:([ap])\.?m\.?|o'clock)?/))) { h = num(r[1]); min = Number(r[2] ?? 0); ampm = r[3] ?? null; }
    if (!Number.isFinite(h) || h < 0 || h > 23 || min > 59) return null;
    if (ampm === 'p' && h < 12) h += 12;
    if (ampm === 'a' && h === 12) h = 0;
    const day = String(now).slice(0, 10);
    const at = hh => `${day}T${String(((hh % 24) + 24) % 24).padStart(2, '0')}:${String(min).padStart(2, '0')}:00`;
    // The reading nearest the clock: this day, or across midnight either way.
    const options = [];
    for (const base of ampm || h > 12 ? [h] : [h % 12, (h % 12) + 12]) for (const shift of [-1440, 0, 1440]) options.push(addMinutes(at(base), shift));
    const best = options.sort((a, b) => Math.abs(diffMinutes(now, a)) - Math.abs(diffMinutes(now, b)))[0];
    const off = diffMinutes(now, best);
    if (Math.abs(off) <= slack) return null;
    return { said: m[0].replace(/^[\s.!?"“]+/, '').trim(), at: best, now, off };
}

/**
 * v0.99.59: how long is left until someone who is out comes back, said wrong ("fifty minutes until
 * Robin's key hits the lock" with nearly two hours to go; "it's our secret for a whole hour"). Read
 * in a sentence that names them, or says home, back, key or door, with until, till, before or left.
 * Off by more than 20 minutes and a quarter of what is left. Returns { said, fix, left, who } or null.
 */
const DUR_UNITS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const DUR_TEENS = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const DUR_TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const DUR_NUM = `\\d{1,3}|(?:${Object.keys(DUR_TENS).join('|')})(?:[- ](?:${Object.keys(DUR_UNITS).join('|')}))?|${Object.keys(DUR_TEENS).join('|')}|${Object.keys(DUR_UNITS).join('|')}`;
const DURATION = new RegExp(`\\b(?:(?:an?|one)\\s+(?:whole\\s+|full\\s+|entire\\s+)?hour(?:\\s+and\\s+a\\s+half)?|half\\s+an\\s+hour|(?:${DUR_NUM})(?:\\s+and\\s+a\\s+half)?\\s+(?:whole\\s+|full\\s+)?(?:hours?|hrs?)|(?:${DUR_NUM})\\s+(?:whole\\s+|full\\s+)?(?:minutes?|mins?))\\b`, 'gi');
function durWordsToNum(w) {
    if (/^\d+$/.test(w)) return Number(w);
    const t = w.toLowerCase().split(/[- ]/);
    return DUR_UNITS[t[0]] ?? DUR_TEENS[t[0]] ?? ((DUR_TENS[t[0]] ?? NaN) + (t[1] ? DUR_UNITS[t[1]] ?? 0 : 0));
}
function durMinutes(said) {
    const t = said.toLowerCase().replace(/\s+/g, ' ');
    const half = /and a half/.test(t) ? 30 : 0;
    if (/^half an hour/.test(t)) return 30;
    if (/^(an?|one) (whole |full |entire )?hour/.test(t)) return 60 + half;
    const r = t.match(/^(.+?) (?:and a half )?(?:whole |full )?(hours?|hrs?|minutes?|mins?)$/);
    if (!r) return NaN;
    const n = durWordsToNum(r[1]);
    return /^h/.test(r[2]) ? n * 60 + half : n;
}
const NUM_WORD = n => ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'][n] ?? String(n);
const MIN_WORD = n => n < 13 ? NUM_WORD(n) : n < 20 ? Object.keys(DUR_TEENS)[n - 10] : `${Object.keys(DUR_TENS)[Math.floor(n / 10) - 2]}${n % 10 ? `-${NUM_WORD(n % 10)}` : ''}`;
/** "nearly two hours", "about forty minutes", "an hour and a half" for a number of minutes. */
export function durationWords(left) {
    if (left < 55) { const m = Math.max(5, Math.round(left / 5) * 5); return `${left % 5 ? 'about ' : ''}${MIN_WORD(m)} minutes`; }
    const halves = Math.round(left / 30), r = halves * 30, h = Math.floor(halves / 2), half = halves % 2;
    const base = h === 1 && half ? 'an hour and a half' : h === 1 ? 'an hour' : half ? `${NUM_WORD(h)} and a half hours` : `${NUM_WORD(h)} hours`;
    return `${left < r - 4 ? 'nearly ' : left > r + 4 ? 'just over ' : ''}${base}`;
}
export function durationOff(s, replyText) {
    const now = s.clock?.now;
    const text = String(replyText ?? '');
    if (!now || !text) return null;
    const player = Object.values(s.characters ?? {}).find(c => c.player);
    for (const c of Object.values(s.characters ?? {})) {
        if (c.player || !c.location || c.location === player?.location) continue;
        const ev = backEvents(s, c)[0];
        if (!ev) continue;
        const left = diffMinutes(now, ev.at);
        if (!(left > 10)) continue;
        const first = c.name.split(' ')[0];
        for (const sent of text.split(/(?<=[.!?…])\s+|\n+|—|--/)) {
            if (!new RegExp(`\\b(${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}|home|back|key|door)\\b`, 'i').test(sent)) continue;
            if (!/\b(until|till|til|'til|’til|before|left|whole|our secret)\b/i.test(sent)) continue;
            for (const m of sent.matchAll(DURATION)) {
                const said = durMinutes(m[0]);
                if (!Number.isFinite(said)) continue;
                if (Math.abs(said - left) > Math.max(20, left / 4)) return { said: m[0], fix: durationWords(left), left, who: first };
            }
        }
    }
    return null;
}

// Something in the messages shows a reply actually going out to the fan.
const SENT = /\b(send|sends|sent|sending|hits? send|types?|typed|typing|posts?|posted|repl(?:y|ies|ied|ying)|writes? back|wrote back|answers?|answered|messages? (?:them|her|him|back))\b/i;
/**
 * A reply to a fan recorded where nobody sends anything ("I'll do it", talking it over)
 * becomes a draft: the words are kept, and the reply is recorded when the story sends it.
 * Returns {ops, notes}.
 */
export function sendGuard(ops, texts) {
    const all = [].concat(texts).map(t => String(t ?? '')).join('\n');
    if (SENT.test(all)) return { ops, notes: [] };
    const out = [], notes = [];
    for (const o of ops) {
        const reply = o.op === 'comment.set' && o.reply !== undefined ? { item: o.comment, text: o.reply }
            : o.op === 'message.reply' ? { item: o.message, text: o.text ?? o.reply }
            : o.op === 'request.answer' ? { item: o.request, text: o.text } : null;
        if (o.op === 'business.tag' && o.item) { notes.push(`The tag of ${o.business} was not posted yet; not recorded.`); continue; }
        if (o.op === 'request.offer') { notes.push(`The price for ${o.user} was not sent yet; not recorded.`); continue; }
        if (o.op === 'fan.dm') { notes.push(`The private message to ${o.to ?? o.user} was not sent yet; not recorded.`); continue; }
        if (!reply) { out.push(o); continue; }
        if (reply.text) out.push({ op: 'fans.draft', item: reply.item, text: reply.text, ...(o.by ? { by: o.by } : {}) });
        // Pin or delete alongside a comment reply still happen.
        if (o.op === 'comment.set' && (o.pinned !== undefined || o.removed !== undefined)) { const { reply: _r, by: _b, ...rest } = o; out.push(rest); }
        notes.push(`Nothing was sent to ${reply.item} yet; ${reply.text ? 'kept as a draft' : 'not recorded'} until the story sends it.`);
    }
    return { ops: out, notes };
}

/** Tolerant JSON extraction from model output. Returns an array of op objects, or throws. */
export function parseOps(raw) {
    let t = String(raw ?? '').trim();
    t = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    const start = t.search(/[[{]/);
    if (start < 0) throw new Error('No JSON in model output');
    const open = t[start], close = open === '{' ? '}' : ']';
    const end = t.lastIndexOf(close);
    if (end <= start) throw new Error('Unterminated JSON in model output');
    let body = t.slice(start, end + 1);
    let v;
    try {
        v = JSON.parse(body);
    } catch {
        body = body.replace(/,\s*([}\]])/g, '$1').replace(/[“”]/g, '"');
        v = JSON.parse(body);
    }
    const ops = Array.isArray(v) ? v : Array.isArray(v?.ops) ? v.ops : null;
    if (!ops) throw new Error('Model output has no "ops" array');
    return ops.filter(o => o && typeof o === 'object' && typeof o.op === 'string').slice(0, 60);
}

/**
 * Drop ops the model may not emit, a clock.advance when buttons already set the time, and
 * meter changes that repeat what a button already recorded (one each, in order).
 */
/**
 * v0.66: a fact saying a fan wrote, offered or asked something. The story invented a fan's reply
 * with a price ("harbor_fan9 wrote back… fifty dollars") and the tracker saved it as a fact, so the
 * made-up offer became canon. Fans' words come only from the platform's own page.
 */
/** Fan usernames on the platforms, with their short forms ("marrow58" → "marrow"); none that is a person's name. */
export function fanNames(state) {
    const out = new Set();
    const people = new Set(Object.values(state.characters ?? {}).flatMap(c => String(c.name ?? '').toLowerCase().split(/\s+/)));
    for (const o of Object.values(state.outlets ?? {}).filter(o => o.fans)) {
        for (const x of [...(o.comments ?? []), ...(o.inbox ?? [])]) {
            const u = String(x.user ?? '').toLowerCase();
            if (u.length < 3) continue;
            out.add(u);
            const short = u.replace(/[\d_.]+$/, '');
            if (short.length >= 4 && !people.has(short)) out.add(short);
        }
    }
    return out;
}

/** A text or awaited reply that puts a fan on someone's phone (fans reach them only on the platform). */
function fanPhone(state, o) {
    const fans = new Set([...fanNames(state)].filter(u => /\d|_|\./.test(u)));
    if (!fans.size) return false;
    const known = p => Object.values(state.characters ?? {}).some(c => c.name?.toLowerCase() === p || c.id === p) || Object.values(state.contacts ?? {}).some(c => String(c.name ?? '').toLowerCase() === p);
    return [o.from, o.to, o.who].some(p => { const v = String(p ?? '').toLowerCase().replace(/^@/, ''); return v && fans.has(v) && !known(v); });
}

/**
 * v0.99.58: a fact about someone who is away, that they are not told, recorded from a scene they are
 * not in ("Robin showed her mother the video" while Robin was at the gym and Sam told the story):
 * the reply was credited to the card's character. Not about where they are or a message from them.
 * Returns { name, here } or null.
 */
export function absentSubject(state, o) {
    const kb = Array.isArray(o.knownBy) ? o.knownBy : o.knownBy == null ? null : [o.knownBy];
    if (!kb || !kb.length || kb.includes('all')) return null;
    const text = String(o.text ?? '').trim();
    if (/\b(until|back|home|away|out|gym|text|texts|texted|messaged|called|phoned|left|went|will|plans?|wants?)\b/i.test(text)) return null;
    const player = Object.values(state.characters ?? {}).find(c => c.player);
    const loc = player?.location;
    if (!loc) return null;
    const people = Object.values(state.characters ?? {}).filter(c => !c.player);
    const lc = t => String(t).toLowerCase();
    const known = new Set(kb.map(lc));
    for (const c of people) {
        const names = [c.name, c.name.split(' ')[0]].filter(n => n.length >= 3);
        if (!names.some(n => new RegExp(`^${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:'s|’s)?\\b`).test(text))) continue;
        if (c.location === loc || known.has(lc(c.id)) || names.some(n => known.has(lc(n)))) return null;
        const here = people.filter(x => x.location === loc).map(x => x.name.split(' ')[0]);
        return here.length ? { name: c.name.split(' ')[0], here } : null;
    }
    return null;
}

export function fanClaim(state, text) {
    const outlets = Object.values(state.outlets ?? {}).filter(o => o.fans);
    if (!outlets.length) return false;
    const t = String(text ?? '');
    // v0.94.2: "marrow" is marrow58 too.
    const users = fanNames(state);
    const who = /\b(a|the|one|another|some) (fan|viewer|subscriber|buyer|follower|commenter|poster)s?\b|\bfans?\b/i.test(t)
        || [...t.toLowerCase().matchAll(/[a-z0-9_.]{3,}/g)].some(m => users.has(m[0]));
    return who && /\b(offer(ed|s)?|wrote( back)?|writes|messag(ed|es)|replied|repl(y|ies) from|asked|asks|request(ed|s)?|commented|tipped|will pay|would pay|pays)\b/i.test(t);
}

/** The person a new character's name or description says is a fan who already is someone. */
function fanTaken(state, o) {
    const said = `${o.name ?? ''} ${o.description ?? ''} ${o.notes ?? ''}`;
    return Object.values(state.characters ?? {}).find(c => {
        const user = c.fan?.user;
        return user && user.length >= 3 && new RegExp(`(^|[^\\w])@?${user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w])`, 'i').test(said);
    }) ?? null;
}

export function screen(ops, { timeAlreadySet = false, already = [], state = null } = {}) {
    const keep = [], dropped = [];
    // Meters a happening in this same answer already sets for that person.
    const covered = new Set();
    for (const o of ops) {
        if (o.op !== 'macro' || !state?.macroDefs) continue;
        const def = state.macroDefs.find(m => m.id === o.id);
        let who = null;
        try { who = o.who ? charId(state, o.who) : null; } catch { /* unknown */ }
        for (const sub of def?.ops ?? []) if (/^meter\.(set|add)$/.test(sub.op) && sub.owner === '{{who}}' && who) covered.add(`${who}|${sub.meter}`);
    }
    const who = ref => { try { return state ? charId(state, ref) : String(ref).toLowerCase(); } catch { return String(ref).toLowerCase(); } };
    // v0.72: a use a button already recorded is not counted twice either.
    const useKey = a => `${who(a.who)}|use:${String(a.form ?? a.substance ?? '').toLowerCase()}|${Number(a.count ?? 1)}`;
    const left = already.filter(a => a.op === 'meter.add' || a.op === 'substance.use').map(a => a.op === 'substance.use' ? useKey(a) : `${who(a.owner)}|${a.meter}|${Number(a.delta)}`);
    // v0.99.92 (audit LLM-104): the same clock advance twice in one answer is one estimate written twice (each
    // added up); the repeat goes to Review. Different advances (a shower, then the drive) all count.
    const advances = new Set();
    for (const o of ops) {
        const k = o.op === 'meter.add' ? `${who(o.owner)}|${o.meter}|${Number(o.delta)}` : o.op === 'substance.use' ? useKey(o) : null;
        if (!MODEL_OPS.has(o.op)) dropped.push({ op: o, reason: `"${o.op}" is not allowed from automatic tracking` });
        else if (timeAlreadySet && (o.op === 'clock.advance' || o.op === 'clock.set')) dropped.push({ op: o, reason: 'Time for this turn was already set by an action' });
        else if (o.op === 'clock.advance' && advances.has(Number(o.minutes))) dropped.push({ op: o, reason: `The same ${Number(o.minutes)}-minute advance is already in this answer; approve it if time really passed twice` });
        else if (k && left.includes(k)) { left.splice(left.indexOf(k), 1); }
        else if (k && covered.has(k.split('|').slice(0, 2).join('|'))) dropped.push({ op: o, reason: 'A happening in the same answer already changes this meter' });
        // v0.94.2: a fan never texts a phone: they write on the platform ("jules_x56" texting Sam's phone).
        else if ((o.op === 'text.add' || o.op === 'await.add') && state && fanPhone(state, o)) dropped.push({ op: o, reason: 'Fans write on the platform, never to a phone; what they send lives on the platform page' });
        // v0.93: nor a summary or to-do saying a fan answered when the page has no such answer.
        else if (o.op === 'thread.add' && state && fanClaim(state, `${o.title ?? ''} ${o.detail ?? ''}`) && !/\b(answer|reply|respond|message|send|write)\b/i.test(String(o.title ?? '').split(/\s+/)[0])) dropped.push({ op: o, reason: 'What fans write or ask lives on the platform page; this to-do described a fan message the page does not have' });
        else if (o.op === 'scene.set' && o.summary && state && fanClaim(state, o.summary)) { const { summary, ...rest } = o; dropped.push({ op: { op: 'scene.set', summary }, reason: 'The summary described a fan message or answer; what fans send lives on the platform page' }); keep.push(rest); }
        // v0.99.33: a fan the player already made a person ("Meet this fan") was added a second time under a
        // new name when they turned up, so two people were the same fan. Checked here, when a reply is
        // tracked, so chats that already have such a person still replay.
        else if (o.op === 'char.add' && state && fanTaken(state, o)) dropped.push({ op: o, reason: `The fan ${fanTaken(state, o).fan.user} is ${fanTaken(state, o).name}: move ${fanTaken(state, o).name} into the scene instead of adding someone new` });
        else if (o.op === 'fact.add' && state && absentSubject(state, o)) { const a = absentSubject(state, o); dropped.push({ op: o, reason: `${a.name} is not here and is not among those who know this: the story may have credited ${a.name} with what ${a.here.join(' or ')} said or did. Check who it was before keeping it` }); }
        else if (o.op === 'fact.add' && state && fanClaim(state, o.text)) dropped.push({ op: o, reason: 'What fans write, offer or ask lives on the platform page, not in facts; the story described a fan message the page does not have' });
        else { keep.push(o); if (o.op === 'clock.advance') advances.add(Number(o.minutes)); }
    }
    if (state) {
        for (const o of keep) if (o.op === 'scene.set' && o.location) o.location = sceneTarget(state, o.location, keep);
        keep.push(...missedFirsts(state, keep));
    }
    return { keep, dropped };
}

/**
 * "Living room / Robin's bedroom doorway": a scene made of places that exist is not a new place.
 * The scene stays where the player is (after this answer's moves) if that is one of them, else the first.
 */
export function sceneTarget(state, location, ops = []) {
    const parts = String(location).split(/\s*(?:\/|\||;|,|\band\b|\bor\b|→|->|—)\s*/i).map(x => x.trim()).filter(Boolean);
    if (parts.length < 2) return location;
    const find = name => {
        const n = name.toLowerCase().replace(/[’]/g, "'");
        const all = Object.values(state.places ?? {});
        return all.find(p => p.name.toLowerCase().replace(/[’]/g, "'") === n)
            ?? all.find(p => n.startsWith(p.name.toLowerCase().replace(/[’]/g, "'")) && p.name.length > 3);
    };
    const hits = parts.map(find).filter(Boolean);
    if (!hits.length) return location;
    const player = Object.values(state.characters ?? {}).find(c => c.player);
    let at = player?.location;
    for (const o of ops) if (o.op === 'char.move' && player && String(o.char).toLowerCase() === player.name.toLowerCase()) at = find(String(o.to))?.id ?? at;
    return (hits.find(p => p.id === at) ?? hits[0]).name;
}

/**
 * A watched first that this answer shows happening (a kiss between two people) but did not record:
 * add it, once. Firsts recorded as past history ("held hands and kissed in high school") do not count.
 */
const FIRST_WORDS = { kiss: /\bkiss/i, oral: /\boral\b/i, intercourse: /first time together|\bsex\b|make love|sleep together/i };
export function missedFirsts(state, ops) {
    const watch = state.bondConfig?.watch ?? [];
    if (!watch.length) return [];
    const out = [];
    const ids = ref => { try { return charId(state, ref); } catch { return null; } };
    for (const o of ops) {
        if (o.op !== 'contact.set' || !FIRST_WORDS[o.kind]) continue;
        const a = ids(o.a), b = ids(o.b);
        if (!a || !b || a === b) continue;
        const item = watch.find(w => FIRST_WORDS[o.kind].test(w));
        if (!item) continue;
        const pair = Object.values(state.bonds ?? {}).find(p => (p.a === a && p.b === b) || (p.a === b && p.b === a));
        const recorded = (pair?.firsts ?? []).some(f => !f.before && (f.what.toLowerCase() === item.toLowerCase() || FIRST_WORDS[o.kind].test(f.what)));
        const inThis = [...ops, ...out].some(x => x.op === 'milestone.add' && FIRST_WORDS[o.kind].test(String(x.what)));
        if (recorded || inThis) continue;
        out.push({ op: 'milestone.add', between: [state.characters[a].name, state.characters[b].name], what: item, src: 'model', auto: true });
    }
    return out;
}

/**
 * v0.99.33: someone the reply shows within reach of the player (a kiss, a hand squeezed, "Robin
 * emerges pink-faced") while tracking still has them in another room of the same home: tracking
 * often forgot the move when someone came back in, and the prompt then listed them as elsewhere.
 * Returns char.move ops to where the player is. Someone calling from another room does not count.
 */
const REACH = /\b(kiss(?:es)?|hugs?|squeez(?:es|ing)|grabs|takes (?:his|her|their|my) (?:hand|face|wrist)|climbs (?:into|onto|back)|sits (?:down )?(?:beside|next to|on|across)|settles (?:beside|next to|onto|into|against)|leans (?:in|into|against|over|across)|presses (?:a kiss|herself|himself|themself|close|against)|hands (?:him|her|them|me) |nudges|bumps (?:him|her|them)|cuddles|wraps (?:her|his|their) arms|straddles|lies (?:down )?(?:beside|next)|emerges|walks (?:back )?in|comes (?:back )?in|joins them|returns|steps (?:back )?in|pads (?:back )?in|appears in the doorway|sets (?:a|the|her|his) \w+ down (?:on|beside|in front))\b/i;
const NOT_HERE = /\bfrom (?:the|her|his|their) (?:\w+ )?(?:bathroom|bedroom|kitchen|hall|hallway|shower|other room|living room|balcony)|\b(?:calls|shouts|yells|hollers|texts|texted)\b|\bon the phone\b|through the (?:wall|door)|\b(?:muffled|distant)\b/i;
export function cameBack(state, replyText) {
    const player = Object.values(state.characters ?? {}).find(c => c.player);
    const here = herePlace(state);
    if (!player || !here) return [];
    const P = state.places ?? {};
    const building = id => { let p = P[id]; while (p && (p.kind === 'room' || !p.kind) && p.parent) p = P[p.parent]; return p?.id ?? null; };
    const home = building(here);
    if (!home) return [];
    const narration = [...String(replyText ?? '').matchAll(/\*([^*]+)\*/g)].map(m => m[1]).join('\n');
    const sentences = narration.split(/(?<=[.!?…])\s+|\n+/);
    const out = [];
    for (const c of Object.values(state.characters)) {
        if (c.player || !c.location || c.location === here || building(c.location) !== home) continue;
        // Someone with company where they are may be reaching for them, not coming back.
        if (Object.values(state.characters).some(o => o !== c && o.location === c.location)) continue;
        const first = c.name.split(' ')[0];
        if (first.length < 3) continue;
        // They are the one acting: the sentence opens with their name and the reaching comes soon after.
        const re = new RegExp(`^[\\s"“'—–-]*${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
        if (sentences.some(x => re.test(x) && REACH.test(x.slice(0, 110)) && !NOT_HERE.test(x))) out.push({ op: 'char.move', char: c.name, to: P[here].name });
    }
    return out;
}
