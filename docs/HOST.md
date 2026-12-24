# The host contract

Continuum Next runs inside a host. Today the host is SillyTavern, through its extension API. The Continuum app will be a second host, running the same engine on its own server.

Outside `src/ui/` and `index.js`, the engine reaches its host only through `src/host.js`:

```js
import { host, setHost } from './host.js';
host().ctx();                 // the chat and its settings (below)
host().notify('warning', 'text', 'title', { timeOut: 8000 });
host().changed();             // state changed outside a turn: panels redraw
await host().newChat();       // open a new, empty chat with the same character
await host().hideMessage(0);  // keep a message out of what the model reads
await host().imagine(cmd);    // make a picture; returns its url
await host().readFile(name);  // a shared file of this user's (world history, news, library): text or null
await host().writeFile(name, text);
```

`host()` defaults to SillyTavern. Another host calls `setHost(h)` once at startup.

## `ctx()`

`ctx()` returns an object shaped like SillyTavern's `getContext()`, limited to what the engine reads:

| Field | What it is |
|---|---|
| `chat` | The messages, oldest first: `{ name, is_user, is_system, mes, swipe_id, swipes, extra }` |
| `chatMetadata` | The chat's saved metadata; the engine keeps its record under `continuumNext` |
| `name1` | The player's persona name |
| `extensionSettings` | Settings saved for the user; the engine keeps its own under `continuumNext` |
| `saveSettingsDebounced()` | Save `extensionSettings` soon |
| `getCurrentChatId()` | The open chat's id, or null |
| `saveMetadata()`, `saveChat()` | Save the chat's metadata, or the whole chat |
| `setExtensionPrompt(key, text, position, depth, scan, role)` | Put the engine's notes into the next prompt |
| `streamingProcessor` | `{ isFinished }` while a reply is being written, else null |
| `generateRaw({ systemPrompt, prompt, responseLength })` | One call to the story model, no chat history |
| `ConnectionManagerRequestService` | Calls to other saved model connections (`getSupportedProfiles`, `sendRequest`) |
| `getTokenCountAsync(text)` | Tokens in a text, for the model in use |
| `getRequestHeaders()` | Headers for calls to the host's own server |

A field a host lacks makes the engine fall back where it can (for example, no `getTokenCountAsync` means a character estimate).

## The app's host

`app/play.mjs` is the Continuum app's host. It keeps one chat open in the engine at a time (turns wait in one queue), builds `ctx()` from the chat in its database, keeps shared files in the database, and calls the model services itself. It builds the story prompt the way SillyTavern does (`app/prompt.mjs`), from the notes the engine leaves with `setExtensionPrompt`.

## The test host

`tests/host.test.js` runs a chat on a plain object host, with no SillyTavern loaded: enable a campaign, commit ops, derive the state and build the notes. Keep it passing when the contract changes.
