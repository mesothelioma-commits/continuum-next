// Starting a customized story in SillyTavern (v0.65): the AI's lead needs a character card and the
// player's lead a persona with their name. Continuum makes both from the campaign when they are
// missing and reuses them by name afterwards, so the player sets nothing up in SillyTavern.

import { castCampaign } from '../cast.js';
import { chatId, ctx } from '../store.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const MARK = 'Made by Continuum Next';

async function slash(cmd) {
    const r = await ctx().executeSlashCommandsWithOptions(cmd, { handleParserErrors: true, handleExecutionErrors: true, source: 'continuum-next' });
    if (r?.isError) throw new Error(r.errorMessage || `${cmd.split(' ')[0]} failed`);
    return r?.pipe ?? '';
}
// Slash command arguments are quoted; quotes and pipes inside a name would break the command.
const q = s => `"${String(s).replace(/["|\\{}]/g, '')}"`;

const cardIndex = name => (ctx().characters ?? []).findIndex(c => c?.name === name);

async function createCard(campaign, role) {
    const card = role.card ?? {};
    const form = new FormData();
    form.append('ch_name', role.name);
    for (const k of ['description', 'personality', 'scenario', 'first_mes', 'mes_example']) form.append(k, card[k] ?? '');
    form.append('creator_notes', `${MARK} for ${campaign.title}. The story's state comes from the campaign, not this card.`);
    form.append('creator', 'Continuum Next');
    form.append('tags', 'continuum-next');
    form.append('talkativeness', '0.5');
    form.append('fav', 'false');
    const res = await fetch('/api/characters/create', { method: 'POST', headers: ctx().getRequestHeaders({ omitContentType: true }), body: form, cache: 'no-cache' });
    if (!res.ok) throw new Error(`SillyTavern did not create the card for ${role.name} (${res.status})`);
    await ctx().getCharacters();
}

async function waitForChat(from) {
    for (let n = 0; n < 60 && chatId() === from; n++) await sleep(250);
    if (chatId() === from) throw new Error('The new chat did not open');
    await sleep(300);
}

/**
 * Get the chat ready for a cast campaign, then call enable(picks) in it.
 * - The AI's lead: if this chat is already with a card of that name, it is used as it is.
 *   Otherwise their card is found by name (or made from the campaign) and a new chat opens with it.
 * - The player's lead: a persona with their name is selected (made if missing) and locked to the chat.
 */
export async function startCastChat(campaign, picks, enable, { onStep = () => {} } = {}) {
    const cc = castCampaign(campaign, picks);
    const roles = cc._cast?.roles ?? [];
    const ai = roles.find(r => !r.player), me = roles.find(r => r.player);
    const c = ctx();
    const here = c.characters?.[c.characterId]?.name;
    if (ai?.card && here !== ai.name) {
        let i = cardIndex(ai.name);
        if (i < 0) {
            onStep(`Making a character card for ${ai.name}…`);
            await createCard(campaign, ai);
            i = cardIndex(ai.name);
            if (i < 0) throw new Error(`The card for ${ai.name} was made but SillyTavern does not list it yet. Reload the page and try again.`);
        }
        onStep(`Opening a new chat with ${ai.name}…`);
        const from = chatId();
        await ctx().selectCharacterById(i);
        if (chatId() === from) await waitForChat(from);
        // Their latest chat may already hold a story: start a fresh one.
        const chat = ctx().chat ?? [];
        if (chat.some(m => m.is_user) || ctx().chatMetadata?.continuumNext) {
            const before = chatId();
            await slash('/newchat');
            await waitForChat(before);
        }
    }
    if (me?.name) {
        onStep(`Setting your persona to ${me.name}…`);
        const personas = ctx().powerUserSettings?.personas ?? {};
        if (!Object.values(personas).includes(me.name)) await slash(`/persona-create name=${q(me.name)}`);
        await slash(`/persona-set mode=lookup ${q(me.name)}`);
        await slash('/persona-lock type=chat on');
    }
    onStep('Starting the story…');
    await enable(picks);
}
