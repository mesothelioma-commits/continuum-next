// Automatic tracking: after an AI reply, ask the same model for state changes.

import { packText, resolveActs } from './packs.js';
import { buildExtractionPrompt, cameBack, catchUpSync, durationOff, morningSync, parseOps, partOfDaySync, screen, sendGuard, skipSync, spokenTimeOff } from './extract.js';
import { applyOp } from './state/ops.js';
import { clone, messageKey, offStory, stampKeys } from './state/history.js';
import { chatActions, chatId, ctx, meta, settings, setTurn, stateBefore, save, invalidate, turnFor, replaceMessageText } from './store.js';
import { CHECK_SYSTEM, allFactLines, buildCheckPrompt, parseCheck, redoLines, repairReply } from './repair.js';
import { echoSlips } from './echo.js';
import { fanQuoteSlips, refileComment } from './fanquote.js';
import { composedDrafts, sendDrafts } from './fansend.js';
import { AGENCY_SYSTEM, agencyFixPrompt, movesToFix, parseAgencyFix, playerPronoun } from './agency.js';
import { renderPrompt } from './render.js';
import { actionOpsFor, dealtOpsFor, matchActions } from './actions.js';
import { applyJob, buildJobPrompt, cleanSummary, nextJob } from './chapters.js';
import { cutoff } from './inject.js';
import { callModel } from './model.js';
import { writeFans } from './fanwriter.js';
import { writeNpcs } from './npcwriter.js';
import { writeOutfits } from './outfitwriter.js';
import { writeAutopilot } from './autopilotwriter.js';
import { writePersonas } from './personawriter.js';
import { checkPeople } from './peoplewriter.js';
import { shownOps } from './state/outfits.js';
import { mealOps } from './state/meals.js';
import { writeNews } from './newswriter.js';
import { publicPart } from './state/world.js';
import { formatClock, formatLong, spokenClock } from './clock.js';
import { host } from './host.js';

const inFlight = new Set();
let listeners = [];

export function onTrackerChange(fn) {
    listeners.push(fn);
}

function notify() {
    for (const fn of listeners) try { fn(); } catch (e) { console.error('[Continuum Next]', e); }
}

export function busy() {
    return inFlight.size > 0;
}

function generating() {
    const sp = ctx().streamingProcessor;
    return !!(sp && !sp.isFinished);
}

/** Which earlier messages to show the model with message `index`: the player message(s) right before it. */
function exchange(chat, index) {
    const out = [chat[index]];
    for (let i = index - 1; i >= 0 && out.length < 3; i--) {
        const m = chat[i];
        if (offStory(m)) continue;
        if (!m.is_user) break;
        out.unshift(m);
    }
    return out;
}

/**
 * Track message `index`. `force` re-runs even if it was tracked already.
 * Returns {applied, review} or null when skipped.
 */
/** Messages kept in view for the review queue: about 20 replies and the player's messages between them. */
export const REVIEW_WINDOW = 40;

/** A rejected change nobody needs to look at: the engine already did it, or it is about someone not there. */
export function harmless(r) {
    const why = String(r?.reason ?? '');
    if (why === 'A happening in the same answer already changes this meter') return true;
    if (/ is not in the same place$/.test(why) || why === 'Contact needs two people') return true;
    if (r?.op?.op === 'thread.set' && /^Unknown thread /.test(why) && ['done', 'dropped', undefined].includes(r.op.status)) return true;
    return false;
}

export async function track(index, { force = false } = {}) {
    const m = meta();
    const chat = ctx().chat || [];
    const msg = chat[index];
    if (!m?.enabled || offStory(msg) || msg.is_user || !String(msg.mes || '').trim()) return null;
    stampKeys(chat);
    let key = messageKey(msg);
    if (inFlight.has(key)) return null;
    if (!force && turnFor(index)?.tracked) return null;

    // v0.99.92 (audit LLM-102): the lock is released by the key it was taken with. A repaired reply gets a new
    // key below, and the old one stayed held for good, so the tracker looked busy until a reload.
    const lock = key;
    inFlight.add(lock);
    notify();
    try {
        const before = stateBefore(index);
        const msgs = exchange(chat, index);
        const userMsgs = msgs.filter(x => x.is_user);
        // Ops already recorded by action buttons in the player's message(s).
        const already = [];
        let timeSet = false;
        for (const u of userMsgs) {
            const t = m.turns[messageKey(u)];
            for (const op of t?.ops || []) {
                already.push(op);
                if (op.op === 'clock.advance' || op.op === 'clock.set') timeSet = true;
            }
        }
        const { systemPrompt, prompt } = buildExtractionPrompt(before, msgs, {
            campaignNotes: [m.campaign?.extractionNotes, packText(before, m.packs).extractionNotes].filter(Boolean).join('\n\n'),
            alreadyRecorded: already.map(({ src, ...o }) => o),
        });

        const raw = await callModel({ systemPrompt, prompt, maxTokens: settings().responseLength, purpose: 'track' });

        // The chat may have changed while we waited (swipe, new chat). Keys keep this safe:
        // we attach results to the message content we read, wherever it is now.
        if (meta() !== m) return null;

        let proposed, parseError = null;
        try {
            proposed = parseOps(raw);
        } catch (e) {
            proposed = [];
            parseError = e.message;
        }
        // v0.99.92 (audit LLM-101): an answer that cannot be read changes nothing. It used to go on as an
        // empty answer, so a forced re-track threw away the turn's good tracking. Whatever the turn had
        // stays; the turn is left as it was (untracked ones can be tracked again).
        if (parseError) {
            m.lastExtraction = { at: Date.now(), key, raw: String(raw).slice(0, 8000), parseError, accepted: 0, review: 0, call: m.usage?.last ?? null, kept: true };
            await save();
            if (settings().toasts) host().notify('warning', `Tracking could not read the model's answer (${parseError}); nothing was changed for this reply. To try again: Re-track it in the panel, or in the app open the reply's … menu, Edit, and save it.`);
            return { failed: true, error: parseError };
        }
        // v0.68: act.set names acts and positions in words; the switched-on packs' catalogs fill them in.
        const acts = resolveActs(proposed, m.packs);
        proposed = acts.ops;
        const screened = screen(proposed, { timeAlreadySet: timeSet, already, state: before });
        const dropped = screened.dropped;
        if (acts.dropped.length) dropped.push({ op: { op: 'act.set', note: 'automatic correction' }, reason: `Not in the switched-on packs' catalog, left out of the act: ${acts.dropped.join(', ')}` });
        const guarded = sendGuard(screened.keep, msgs.map(x => x.mes));
        for (const n of guarded.notes) dropped.push({ op: { op: 'fans.draft', note: 'automatic correction' }, reason: n });
        const skip = skipSync(before, guarded.ops, userMsgs.map(x => x.mes).join('\n'), { timeAlreadySet: timeSet });
        if (skip.note) dropped.push({ op: { op: 'clock.set', note: 'automatic correction' }, reason: skip.note });
        const part = partOfDaySync(before, skip.ops, userMsgs.map(x => x.mes).join('\n'), { timeAlreadySet: timeSet || !!skip.note });
        if (part.note) dropped.push({ op: { op: 'clock.set', note: 'automatic correction' }, reason: part.note });
        const sync = morningSync(before, part.ops, msg.mes);
        if (sync.note) dropped.push({ op: { op: 'clock.set', note: 'automatic correction' }, reason: sync.note });
        // v0.99.61: the narration says the time, or someone out until a time comes back after a skip.
        const caught = timeSet || skip.note || part.note || sync.note ? { ops: sync.ops, note: null } : catchUpSync(before, sync.ops, msg.mes, userMsgs.map(x => x.mes).join('\n'));
        const keep = caught.ops;
        if (caught.note) dropped.push({ op: { op: 'clock.set', note: 'automatic correction' }, reason: caught.note });

        // Try them on the state as it was before this message.
        const scratch = clone(before);
        const limits = { maxAdvanceMinutes: settings().maxAdvanceMinutes };
        const accepted = [], review = [...dropped];
        const ahead = before.worldAhead ?? [];
        for (const op of keep) {
            // Another story set in the same world already wrote this place's or business's future.
            const pub = ahead.length ? publicPart(scratch, op) : null;
            const clash = pub?.entity && ahead.find(a => a.entity === pub.entity);
            if (clash) {
                review.push({ op, reason: `${clash.campaign || 'Another story'} in ${before.campaign?.world?.title ?? 'this world'} already has "${clash.text}" on ${formatLong(clash.at)}. This may contradict it: accept it by hand if it fits.` });
                continue;
            }
            // v0.98: a reply to a comment goes under the fan the reply names.
            const moved = msg.is_user ? null : refileComment(scratch, op, msg.mes);
            const use = moved ? moved.op : op;
            if (moved) review.push({ op: { op: 'comment.set', note: 'automatic correction' }, reason: moved.note });
            const r = applyOp(scratch, use, { src: 'model', limits });
            if (r.ok) accepted.push({ ...use, src: 'model' });
            else review.push({ op: use, reason: r.reason });
        }

        // v0.98.4: "I send it" sends the draft a character wrote earlier; words typed out for a fan
        // in this reply become a draft (or are sent, when the reply shows them going out).
        const sends = [...sendDrafts(scratch, userMsgs.map(x => x.mes).join('\n'), accepted)];
        for (const op of sends) { const r = applyOp(scratch, op, { src: 'model', limits }); if (r.ok) accepted.push({ ...op, src: 'model' }); }
        if (!msg.is_user) for (const op of composedDrafts(scratch, msg.mes, msg.name, accepted)) {
            const r = applyOp(scratch, op, { src: 'model', limits });
            if (r.ok) accepted.push({ ...op, src: 'model' });
        }

        // v0.99.33: someone the reply shows back within reach, left in another room by tracking.
        if (!msg.is_user) for (const op of cameBack(scratch, msg.mes)) {
            if (accepted.some(o => o.op === 'char.move' && String(o.char).toLowerCase() === op.char.toLowerCase())) continue;
            const r = applyOp(scratch, op, { src: 'model', limits });
            if (r.ok) { accepted.push({ ...op, src: 'model' }); review.push({ op: { ...op, note: 'automatic correction' }, reason: `The reply shows ${op.char.split(' ')[0]} here, within reach; tracking still had them in another room, so they were moved to ${op.to}.` }); }
        }

        // v0.99.91: a meal the messages show, when tracking recorded none.
        for (const { _kind, ...op } of mealOps(scratch, [...userMsgs.map(x => ({ text: x.mes, user: true })), ...(msg.is_user ? [] : [{ text: msg.mes, user: false }])], accepted)) {
            const r = applyOp(scratch, op, { src: 'model', limits });
            if (r.ok) { accepted.push({ ...op, src: 'model' }); review.push({ op: { ...op, note: 'automatic correction' }, reason: `The messages show ${op.owner.split(' ')[0]} eating (a ${_kind}); tracking had not lowered hunger, so it was.` }); }
        }

        // v0.99.37: picked clothes the reply names have now been shown (Outfits pack).
        if (!msg.is_user) for (const op of shownOps(scratch, msg.mes)) {
            const r = applyOp(scratch, op, { src: 'model', limits });
            if (r.ok) accepted.push({ ...op, src: 'model' });
        }

        // v0.98: slips the engine finds itself (fan quotes) and the separate continuity check's.
        if (!msg.is_user && settings().continuityCheck !== false) {
            const found = [...fanQuoteSlips(scratch, msg.mes)];
            // v0.99.17: the player's own words, given to someone else.
            {
                const i0 = chat.indexOf(msg), upto = i0 < 0 ? index : i0;
                const story = chat.slice(0, upto).filter(x => !offStory(x));
                const lastUser = [...story].reverse().find(x => x.is_user)?.mes ?? '';
                const pl = Object.values(before.characters ?? {}).find(c => c.player);
                found.push(...echoSlips(msg.mes, lastUser, story.filter(x => !x.is_user).slice(-3).map(x => x.mes), { playerName: pl?.name || ctx().name1 || '', pronoun: playerPronoun(before) ?? '' }));
            }
            if (settings().continuityCall !== false) {
                try {
                    const idx = chat.indexOf(msg);
                    const earlier = chat.slice(0, idx < 0 ? index : idx).filter(x => !offStory(x)).slice(-8).map(x => ({ name: x.is_user ? (x.name ?? 'Player') : 'Story', text: x.mes }));
                    const notes = `${renderPrompt(before, { budget: 16000, latestText: msg.mes, header: '' }).text.trim()}\n\nAll facts (backstory and everything established):\n${allFactLines(before)}`;
                    // Reasoning models think before answering: leave room for it.
                    const raw = await callModel({ systemPrompt: CHECK_SYSTEM, prompt: buildCheckPrompt(notes, earlier, msg.mes, `the story reply, written under ${msg.name}'s card`, Object.values(before.characters ?? {}).find(c => c.player)?.name || ctx().name1 || ''), maxTokens: Math.max(4000, settings().responseLength || 0), purpose: 'check' });
                    if (meta() !== m) return null;
                    found.push(...parseCheck(raw));
                } catch (e) {
                    console.warn('[Continuum Next] continuity check failed', e);
                }
            }
            const have = accepted.filter(o => o.op === 'slip.add');
            for (const op of found) {
                if (have.some(h => h.said.toLowerCase() === op.said.toLowerCase() || (h.find && op.find && (h.find.includes(op.find) || op.find.includes(h.find))))) continue;
                const r = applyOp(scratch, op, { src: 'model', limits });
                if (r.ok) { const o = { ...op, src: 'model' }; accepted.push(o); have.push(o); }
            }
        }

        // v0.77.1: the reply says a time of day the clock does not show.
        const spoke = msg.is_user ? null : spokenTimeOff(scratch.clock.now, msg.mes);
        // v0.99.55: the clock already holds any time the reply skipped, so a time still off is a slip:
        // the words are put right in the reply ("One-thirteen" at 10:17 AM, with an hour "left" until
        // one). The old choice (move the clock to it) stays only when reply repair is off.
        const fixSpoken = spoke && settings().replyRepair !== false && settings().continuityCheck !== false;
        if (fixSpoken) {
            const said = spoke.said.replace(/^it(?:'s|’s| is| was)\s+(?:(?:what,?|only|already|just|nearly|almost|about|around|barely|gone|past|like|not even|still|now)\s+)*/i, '');
            const word = spokenClock(spoke.now);
            const fix = /^[A-Z]/.test(said) ? word.charAt(0).toUpperCase() + word.slice(1) : word;
            const op = { op: 'slip.add', said, truth: `the clock says ${formatClock(spoke.now)}`, find: said, fix, engine: 'time' };
            const r = applyOp(scratch, op, { src: 'model', limits });
            if (r.ok) accepted.push({ ...op, src: 'model' });
        }
        // v0.99.59: how long is left until someone comes back, said wrong ("fifty minutes until Robin's
        // home" with nearly two hours to go): put right in the reply, or offered for review.
        const dur = msg.is_user ? null : durationOff(scratch, msg.mes);
        if (dur) {
            const fix = /^[A-Z]/.test(dur.said) ? dur.fix.charAt(0).toUpperCase() + dur.fix.slice(1) : dur.fix;
            const op = { op: 'slip.add', said: dur.said, truth: `${dur.who} is back in ${dur.fix} (${dur.left} min)`, find: dur.said, fix, engine: 'time' };
            if (settings().replyRepair !== false && settings().continuityCheck !== false) { const r = applyOp(scratch, op, { src: 'model', limits }); if (r.ok) accepted.push({ ...op, src: 'model' }); }
            else review.push({ op, reason: `The reply says "${dur.said}" until ${dur.who} is back, but it is ${dur.fix}. Edit the reply.` });
        }
        if (spoke && !fixSpoken) review.push({ op: { op: 'clock.set', to: spoke.at.slice(0, 16) },
            reason: `The reply says "${spoke.said}", but the clock says ${formatClock(spoke.now)}. Apply moves the clock to ${formatClock(spoke.at)}; dismiss keeps the clock (then edit the reply).` });

        let idxNow = (ctx().chat || []).findIndex(x => messageKey(x) === key);
        const record = { tracked: true, ops: accepted, rejectedCount: review.length };
        // v0.97: repair the reply itself: swap the exact wrong words of each slip for the true ones.
        let repaired = [];
        if (idxNow >= 0 && settings().replyRepair !== false && settings().continuityCheck !== false) {
            const target = ctx().chat[idxNow];
            const slips = accepted.filter(o => o.op === 'slip.add' && o.find);
            const r = repairReply(target.mes, slips);
            for (const x of r.skipped) review.push({ op: { op: 'slip.add', find: x.find, note: 'automatic correction' }, reason: `Reply repair left "${x.find}" as it was: ${x.why}. Edit the reply by hand if it is wrong.` });
            if (r.done.length) {
                record.orig = target.mes;
                record.repairs = r.done;
                for (const o of slips) if (r.done.some(d => d.find === o.find)) o.fixed = true;
                await replaceMessageText(idxNow, r.text);
                if (meta() !== m) return null;
                idxNow = (ctx().chat || []).indexOf(target);
                key = messageKey(target);
                repaired = r.done;
            }
        }
        // v0.98.8: a reply that moved the player's character beyond their message is rewritten there,
        // not only corrected next time (a model can ignore the standing line once and keep going).
        if (!msg.is_user && idxNow >= 0 && settings().replyRepair !== false && settings().playerAgency !== false && settings().continuityCall !== false) {
            const target = ctx().chat[idxNow];
            const pl = Object.values(scratch.characters ?? {}).find(c => c.player);
            const pname = pl?.name || ctx().name1 || '';
            const said = userMsgs.map(x => x.mes).join('\n');
            const moves = pname ? movesToFix(target.mes, pname, playerPronoun(scratch), said) : [];
            if (moves.length) {
                try {
                    const raw = await callModel({ systemPrompt: AGENCY_SYSTEM, prompt: agencyFixPrompt(target.mes, pname, said, moves), maxTokens: Math.max(4000, settings().responseLength || 0), purpose: 'check' });
                    if (meta() !== m) return null;
                    const r = repairReply(target.mes, parseAgencyFix(raw));
                    for (const x of r.skipped) review.push({ op: { op: 'slip.add', find: x.find, note: 'automatic correction' }, reason: `Keeping your character yours left "${x.find}" as it was: ${x.why}. Edit the reply by hand if it moves your character.` });
                    if (r.done.length) {
                        record.orig ??= target.mes;
                        record.repairs = [...(record.repairs ?? []), ...r.done];
                        await replaceMessageText(idxNow, r.text);
                        if (meta() !== m) return null;
                        idxNow = (ctx().chat || []).indexOf(target);
                        key = messageKey(target);
                        repaired = [...repaired, ...r.done];
                    }
                } catch (e) {
                    console.warn('[Continuum Next] agency repair failed', e);
                }
            }
        }
        if (idxNow >= 0) setTurn(idxNow, record);
        else m.turns[key] = { ...record, at: Date.now() };

        // v0.99.16: a reply built on a mistake (it forgot what was just settled) is written again with
        // the correction. The app does it at once; in SillyTavern the next Regenerate carries it.
        let redo = null;
        if (!msg.is_user && idxNow >= 0) {
            const story = ctx().chat || [];
            const prev = [...story.slice(0, idxNow)].reverse().find(x => !offStory(x));
            const lines = settings().replyRepair !== false && settings().continuityCheck !== false ? redoLines(accepted.filter(o => o.op === 'slip.add')) : [];
            if (lines.length && prev) {
                const again = m.redo?.after === messageKey(prev);
                redo = m.redo = { after: messageKey(prev), reply: key, lines, tries: again ? (m.redo.tries ?? 0) + 1 : 0, at: Date.now() };
            } else if (m.redo) delete m.redo;
        }

        // Review queue entries remember which message they belong to. v0.70.8: harmless leftovers
        // (already done, or about someone who is not there) are not queued, and entries for messages
        // more than about 20 replies back, or swiped away, are cleared.
        const recent = new Set((ctx().chat || []).slice(-REVIEW_WINDOW).map(messageKey));
        m.review = (m.review || []).filter(r => r.key !== key && recent.has(r.key));
        for (const r of review) if (!harmless(r)) m.review.push({ key, op: r.op, reason: r.reason, at: Date.now() });
        if (m.review.length > 100) m.review.splice(0, m.review.length - 100);

        m.lastExtraction = { at: Date.now(), key, raw: String(raw).slice(0, 8000), parseError, accepted: accepted.length, review: review.length, call: m.usage?.last ?? null };
        invalidate();
        await save();
        if (settings().toasts) {
            // v0.70.5: changes left for review wait quietly in the Review tab (its count shows there):
            // most are harmless leftovers, and a pop-up after nearly every reply was noise.
            if (parseError) host().notify('warning', `Tracking failed to read the model's answer: ${parseError}`);
            if (repaired.length) host().notify('info', repaired.map(d => `"${d.find}" → "${d.fix || '(removed)'}"`).join('\n'), `Fixed in this reply (undo in the Review tab)`, { timeOut: 8000 });
            if (redo && !host().autoRedo) host().notify('warning', `${accepted.filter(o => o.op === 'slip.add' && o.whole).map(o => `${o.said} — in fact ${o.truth}`).join('\n')}\nRegenerate it: the new reply is told what is true.`, 'This reply goes the wrong way', { timeOut: 20000 });
        }
        return { applied: accepted.length, review: review.length };
    } catch (e) {
        console.error('[Continuum Next] tracking failed', e);
        if (meta() === m) {
            m.lastExtraction = { at: Date.now(), key, raw: '', parseError: String(e?.message || e), accepted: 0, review: 0 };
            await save();
        }
        if (settings().toasts) host().notify('error', `Tracking failed: ${e?.message || e}`);
        return null;
    } finally {
        inFlight.delete(lock);
        notify();
    }
}

let timer = null;

/** Debounced: track the latest AI message once generation has finished. */
export function scheduleTrack(delay = 600, forChat = chatId()) {
    clearTimeout(timer);
    timer = setTimeout(async () => {
        // v0.99.92 (audit ST-101): for the chat that asked. Switched to another meanwhile, nothing runs (that
        // chat's own messages schedule their own); each step after a wait checks again.
        const same = () => chatId() === forChat;
        if (!same()) return;
        if (generating()) return scheduleTrack(1000, forChat);
        if (!meta()?.enabled || !settings().autoTrack) return;
        const chat = ctx().chat || [];
        const i = chat.length - 1;
        if (i <= 0) return; // never auto-track the greeting
        const msg = chat[i];
        if (offStory(msg) || msg.is_user) return;
        await track(i);
        for (const step of [maintainChapters, writeFans, writeNpcs, writeOutfits, writeAutopilot, writePersonas, checkPeople, writeNews]) {
            if (!same()) return;
            await step();
        }
    }, delay);
}

let summarizing = false;

/**
 * Write or merge story-so-far summaries for messages leaving the context.
 * Runs a few jobs at most per call; each is one quiet call to the same model.
 */
export async function maintainChapters({ maxJobs = 3, force = false } = {}) {
    const m = meta();
    if (!m?.enabled || summarizing || (!settings().chapters && !force)) return 0;
    summarizing = true;
    notify();
    let done = 0;
    try {
        for (let n = 0; n < maxJobs; n++) {
            if (generating() || meta() !== m) break;
            const chat = ctx().chat || [];
            const job = nextJob(m.chapters, chat, force ? Math.max(cutoff(), chat.length) : cutoff(), { size: settings().chapterSize || 16 });
            if (!job) break;
            const { systemPrompt, prompt } = buildJobPrompt(job, chat);
            // v0.99.92 (audit LLM-103): the keys as they are now; the messages are the same objects later, so an
            // edit made while the model writes shows only against this copy.
            const was = chat.slice(job.start, job.end + 1).map(messageKey);
            const raw = await callModel({ systemPrompt, prompt, maxTokens: 400, purpose: 'summary' });
            if (meta() !== m) break;
            const now = ctx().chat || [];
            // The covered messages must not have changed while we waited.
            if (now.length <= job.end || now.slice(job.start, job.end + 1).some((x, i) => messageKey(x) !== was[i])) break;
            m.chapters = applyJob(m.chapters, now, job, cleanSummary(raw));
            done++;
            await save();
        }
    } catch (e) {
        console.error('[Continuum Next] summary failed', e);
        if (settings().toasts) host().notify('warning', `Story summary failed: ${e?.message || e}`);
    } finally {
        summarizing = false;
        notify();
    }
    return done;
}

export function summarizingNow() {
    return summarizing;
}

/** Record action-button lines in a player message. Called on MESSAGE_SENT. */
export async function recordActions(index) {
    const m = meta();
    const msg = (ctx().chat || [])[index];
    if (!m?.enabled || !msg?.is_user) return;
    // Most messages carry no button line: then the state is not needed at all.
    const actions = chatActions();
    const dealtOps = dealtOpsFor(msg.mes);
    if (!dealtOps.length && !matchActions(msg.mes, actions).length) return;
    const ops = [...actionOpsFor(msg.mes, actions, stateBefore(index)), ...dealtOps];
    if (!ops.length) return;
    const limits = { maxAdvanceMinutes: settings().maxAdvanceMinutes };
    const scratch = clone(stateBefore(index));
    const keep = [];
    for (const op of ops) {
        const r = applyOp(scratch, op, { src: 'action', limits });
        if (r.ok) keep.push({ ...op, src: 'action' });
        else m.review.push({ key: messageKey(msg), op, reason: r.reason, at: Date.now() });
    }
    setTurn(index, { tracked: true, ops: keep });
    await save();
}
