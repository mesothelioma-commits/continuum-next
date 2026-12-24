// The host the engine runs in. Today that is SillyTavern (the extension); the Continuum
// app will set its own host on its server. Everything outside src/ui/ reaches the host
// only through this module, so a host is this one contract (docs/HOST.md).
//
// ctx() returns an object shaped like SillyTavern's getContext(), limited to what the
// engine reads: chat, chatMetadata, name1, extensionSettings, saveSettingsDebounced,
// getCurrentChatId, saveMetadata, saveChat, setExtensionPrompt, streamingProcessor,
// generateRaw, ConnectionManagerRequestService, getTokenCountAsync, getRequestHeaders.
// The named methods below cover what SillyTavern does through slash commands, toasts and
// window events.

let current = null;

/** Use another host (the app's server, or a test). */
export function setHost(h) {
    current = h;
}

export function host() {
    return current ?? (current = sillyTavernHost());
}

/** SillyTavern, through its extension API. */
export function sillyTavernHost() {
    const st = () => globalThis.SillyTavern.getContext();
    const slash = async (cmd) => {
        const r = await st().executeSlashCommandsWithOptions(cmd, { handleParserErrors: true, handleExecutionErrors: true, source: 'continuum-next' });
        if (r?.isError) throw new Error(r.errorMessage || `${cmd.split(' ')[0]} failed`);
        return r;
    };
    return {
        name: 'sillytavern',
        ctx: st,
        /** A message for the player: level is info, warning or error. */
        notify(level, text, title = 'Continuum Next', opts = undefined) {
            globalThis.toastr?.[level]?.(text, title, opts);
        },
        /** The story's state changed outside a turn (fan writer, news, world sync): panels redraw. */
        changed() {
            globalThis.window?.dispatchEvent(new Event('cn:changed'));
        },
        /** Open a new, empty chat with the same character. */
        async newChat() {
            await slash('/newchat');
        },
        /** Keep message `index` out of what the model reads. */
        async hideMessage(index) {
            await slash(`/hide ${Number(index)}`);
        },
        /** Generate a picture from a prompt command (SillyTavern's /imagine); returns its url. */
        async imagine(cmd) {
            const r = await slash(cmd);
            return String(r?.pipe ?? '').trim();
        },
    };
}
