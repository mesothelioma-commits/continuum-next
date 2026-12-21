// v0.79: prompts for the photos and videos taken in the story. Each one is rebuilt from the story
// as it stood at the message where it was taken (photos) or where a take started, a beat began or
// a moment was marked (videos), with what that camera saw. Generated pictures are kept in the
// chat's settings (not the story state) and shown in the Media tab.

import * as store from './store.js';
import { messageKey } from './state/history.js';
import { frame } from './state/media.js';
import { directShot, imagineCommand, videoPrompt } from './director.js';

const MAX_FRAMES = 12;
const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
const chat = () => store.ctx().chat || [];
/** The open chat as findFrames reads it (a test passes its own). */
export function chatEnv() {
    return {
        now: store.current()?.state ?? null,
        length: chat().length,
        opsAt: i => store.meta()?.turns?.[messageKey(chat()[i])]?.ops ?? [],
        stateAt: i => store.current(chat().slice(0, i + 1))?.state ?? null,
    };
}

/** The first message after which `has(state)` holds (the story only adds media, marks and beats). */
function firstWhere({ length, stateAt }, has) {
    let lo = 0, hi = length - 1;
    if (hi < 0 || !has(stateAt(hi))) return -1;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (has(stateAt(mid))) hi = mid; else lo = mid + 1;
    }
    return lo;
}

/** A photo's shot from its title when no camera said it ("close", "selfie"…). */
function shotFromTitle(t) {
    const x = String(t ?? '').toLowerCase();
    return /\bselfie\b/.test(x) ? 'selfie' : /\bpov\b/.test(x) ? 'pov' : /\bclose\b|close-?up/.test(x) ? 'close' : /\bwide\b|full[- ]length|full body/.test(x) ? 'wide' : 'medium';
}

/**
 * The frames of a photo or video: [{ key, label, index, shot }], where shot is what directShot and
 * videoPrompt need ({ people, holder, shot, kind, moment }) and index the message it was at.
 */
export function mediaFrames(mediaId) {
    return findFrames(chatEnv(), mediaId);
}

export function findFrames(env, mediaId) {
    const { now, length, opsAt, stateAt } = env;
    const m = now?.media?.[mediaId];
    if (!m) return [];
    if (m.kind === 'photo' || !m.project) {
        let i = Array.from({ length }, (_, k) => k).find(k => opsAt(k).some(o => o.op === 'media.add' && same(o.title, m.title))) ?? -1;
        if (i < 0) i = firstWhere(env, s => !!s?.media?.[mediaId]);
        if (i < 0) return [];
        const ops = opsAt(i);
        const at = ops.findIndex(o => o.op === 'media.add' && same(o.title, m.title));
        const cam = ops.slice(0, at < 0 ? ops.length : at).reverse().find(o => o.op === 'camera.set' && o.shot);
        const s = stateAt(i);
        const holder = (cam?.holder && Object.values(s.characters).find(c => same(c.name, cam.holder) || c.id === cam.holder)?.id) || m.by[0] || null;
        const people = m.shows.length ? m.shows : [];
        const shot = cam?.shot ?? (holder && people.length === 1 && people[0] === holder ? 'selfie' : shotFromTitle(m.title));
        return [{ key: 'photo', label: m.kind === 'photo' ? 'The photo' : 'The recording', index: i, shot: { people, holder, shot, kind: m.kind === 'photo' ? 'photo' : 'video', moment: m.detail || m.title } }];
    }
    // A video for a project: the takes of its shoot (or the camera that recorded it).
    const proj = now.projects?.[m.project];
    const sh = Object.values(now.shoots ?? {}).find(x => x.project === m.project);
    const forProject = o => (o.project && (same(o.project, proj?.title) || same(o.project, m.project))) || (o.shoot && sh && (same(o.shoot, sh.title) || same(o.shoot, sh.id)));
    const picks = [];
    let rolling = false;
    for (let i = 0; i < length && picks.length < MAX_FRAMES * 2; i++) {
        for (const o of opsAt(i)) {
            if (o.op === 'camera.set' && o.on === true && forProject(o)) { if (!rolling) picks.push({ i, why: 'start' }); rolling = true; }
            else if (o.op === 'shoot.start' && forProject(o)) { if (!rolling) picks.push({ i, why: 'start' }); rolling = true; }
            else if (rolling && o.op === 'shoot.beat') picks.push({ i, why: 'beat' });
            else if (rolling && o.op === 'shoot.mark') picks.push({ i, why: 'mark', note: o.note });
            else if (rolling && (o.op === 'shoot.wrap' || (o.op === 'camera.set' && o.on === false && (forProject(o) || !o.project)))) { picks.push({ i: Math.max(0, i - 1), why: 'end' }); rolling = false; }
        }
    }
    const out = [];
    const seen = new Set();
    for (const p of picks) {
        const k = `${p.i}:${p.why}:${p.note ?? ''}`;
        if (seen.has(k) || out.length >= MAX_FRAMES) continue;
        seen.add(k);
        const s = stateAt(p.i);
        if (!s) continue;
        const cam = Object.values(s.cameras ?? {}).find(c => c.on && c.project === m.project) ?? Object.values(s.cameras ?? {}).find(c => c.project === m.project);
        const fr = cam ? frame(s, cam) : null;
        const shoot = sh && s.shoots?.[sh.id];
        const beat = shoot?.beats?.[shoot.beat]?.text ?? '';
        const note = p.why === 'mark' ? (p.note || shoot?.marks?.at(-1)?.note || '') : '';
        const label = p.why === 'start' ? 'Rolling' : p.why === 'end' ? 'Last moment' : p.why === 'mark' ? `Marked${note ? `: ${note}` : ''}` : `Beat ${(shoot?.beat ?? 0) + 1}${beat ? `: ${beat}` : ''}`;
        out.push({ key: `${p.i}-${p.why}${p.why === 'mark' ? `-${out.length}` : ''}`, label, index: p.i, shot: {
            people: fr ? fr.people.map(x => x.id) : (proj?.participants ?? []), holder: cam?.holder ?? null, shot: cam?.shot ?? 'medium', kind: 'video',
            moment: [note, beat].filter(Boolean).join('; '),
        } });
    }
    return out;
}

/** The still prompt, video prompt and size for one frame, in the chosen prompt style. */
export function framePrompts(f, env = chatEnv(), style = store.settings().promptStyle) {
    const s = env.stateAt(f.index);
    return s ? promptsFor(s, f, style) : null;
}

/** The prompts for a frame against one state (a storyboard and a live still use the story as it is now). */
export function promptsFor(s, f, style = 'tags') {
    style = style === 'sentences' ? 'sentences' : 'tags';
    const still = directShot(s, { ...f.shot, style });
    const video = f.shot.kind === 'video' ? videoPrompt(s, f.shot) : '';
    return { ...still, video };
}

/**
 * v0.80: a storyboard for a shoot: one frame per beat, from the plan (room, wardrobe, the beat's
 * framing), not from what anyone wears or does now. Who holds the camera follows the framing: POV
 * and selfie are the player's, otherwise the first crew member, or it is set down.
 */
export function storyboardFrames(s, shootId) {
    const sh = s?.shoots?.[shootId];
    if (!sh) return [];
    const me = Object.values(s.characters).find(c => c.player)?.id ?? null;
    const cast = (sh.cast ?? []).filter(id => s.characters[id]);
    const crew = (sh.crew ?? []).filter(id => s.characters[id]);
    const beats = sh.beats.length ? sh.beats : [{ text: sh.idea || sh.title }];
    return beats.slice(0, MAX_FRAMES).map((b, n) => {
        const angle = String(b.angle ?? '').toLowerCase();
        const shot = ['wide', 'medium', 'close', 'selfie', 'pov'].includes(angle) ? angle : shotFromTitle(`${angle} ${b.text}`);
        const holder = shot === 'pov' || shot === 'selfie' ? (cast.includes(me) ? me : cast[0] ?? null) : crew[0] ?? null;
        const people = shot === 'pov' ? cast.filter(id => id !== holder) : cast;
        return { key: `beat-${n + 1}`, label: `Beat ${n + 1}: ${b.text}`, shot: { people, holder, shot, kind: 'video', moment: b.text, plan: { room: sh.room ?? null, wardrobe: sh.wardrobe ?? '' } } };
    });
}

/** v0.80: the frame the rolling camera sees right now, for the director bar's Still button. */
export function liveFrame(s) {
    const sh = Object.values(s?.shoots ?? {}).find(x => x.status === 'active');
    const cam = Object.values(s?.cameras ?? {}).find(c => c.on) ?? null;
    if (!sh || !cam) return null;
    const fr = frame(s, cam);
    const beat = sh.beats?.[sh.beat]?.text ?? '';
    return { shootId: sh.id, key: 'live', label: beat ? `Beat ${sh.beat + 1}: ${beat}` : sh.title,
        shot: { people: fr.people.map(x => x.id), holder: cam.holder ?? null, shot: cam.shot ?? 'medium', kind: 'video', moment: beat } };
}

/** v0.80: generate and keep a picture under owner/key (owner: a media id or "shoot:<id>"). */
export async function generatePrompt(owner, key, p, keep = 6) {
    const cmd = imagineCommand({ prompt: p.prompt, negative: p.negative, width: p.width, height: p.height, quiet: true });
    const r = await store.ctx().executeSlashCommandsWithOptions(cmd, { handleParserErrors: true, handleExecutionErrors: true, source: 'continuum-next' });
    if (r?.isError) throw new Error(`Image Generation failed: ${r.errorMessage ?? 'unknown error'}`);
    const url = String(r?.pipe ?? '').trim();
    if (!url) throw new Error('Image Generation returned no picture. Check its settings and the ComfyUI server.');
    const m = store.meta();
    const art = ((m.mediaArt ??= {})[owner] ??= {});
    (art[key] ??= []).push(url);
    art[key] = art[key].slice(-keep);
    await store.save();
    return url;
}

/** v0.80: stills taken with the director bar while a video's shoot was rolling. */
export function liveStills(mediaId) {
    const now = store.current()?.state;
    const m = now?.media?.[mediaId];
    const sh = m?.project && Object.values(now.shoots ?? {}).find(x => x.project === m.project);
    return sh ? mediaArt(`shoot:${sh.id}`).live ?? [] : [];
}

/** Pictures generated for a media item: { [frameKey]: [url, ...] } (newest last). */
export function mediaArt(mediaId) {
    return store.meta()?.mediaArt?.[mediaId] ?? {};
}

/** Generate a picture for one frame with SillyTavern's Image Generation, kept out of the chat. */
export async function generateFrame(mediaId, f) {
    const p = framePrompts(f);
    if (!p) throw new Error('That moment is no longer in this chat');
    return generatePrompt(mediaId, f.key, p);
}
