# Continuum (the app)

A web app that runs the Continuum Next engine on its own server instead of inside SillyTavern. Several people can sign in, and each has their own chats. It is being built in steps; so far:

- accounts: the first one (the admin) is made in the browser with a setup code from the server's log; the admin adds everyone else
- import a SillyTavern chat file (.jsonl) by upload, or, for the admin, straight from a SillyTavern data folder mounted read-only
- export a chat back to SillyTavern's format, byte for byte
- read a chat in the story view, with the world's clock, place, objective, money and what needs you
- the world is rebuilt on the server, and replay points are saved so a long chat opens fast after the first time
- play: write, and the reply streams in; Regenerate writes a new version and keeps the old ones (switch between them with the arrows); Stop keeps what was written
- after each reply the engine tracks it, writes summaries, fans and news, and updates the shared world's history, as in SillyTavern
- bring over a SillyTavern setup (admin): characters, personas, model connections with their prompt presets and samplers, the engine's settings, and the shared world's history and news. Keys stay on the server

The story prompt is built the way SillyTavern builds a chat-completion prompt (`app/prompt.mjs`): the preset's prompts in order, persona and card in their slots, example dialogues, the engine's notes at their depth, and as much history as the context holds. Model services must speak the OpenAI chat-completion API (Venice, OpenRouter, a local server).

- start a story: pick a character, who you play, a campaign from the library (or none) and the opening greeting
- edit a message (your own ops follow the new words; an edited reply is tracked again), hide it from the story, delete it, or delete from it on
- the story stage: on a phone the story fills the screen, with time, place and who is here on top, the next event and the objective above the writing box, and the player's phone pulled up from the bottom; on a wide screen the scene and who is here sit on the left and the phone stays open on the right
- the phone has an app for each kind of thing the story keeps, only those it has: the fan page (messages, requests, comments), texts, bank, calendar, people, map and shoots

- the phone's Story so far app holds the summaries; a story with no fans, money or texts gets a journal (the same apps, a book's look) instead of a phone
- pictures: "Picture this scene…" in the story's menu (the scene, wide, portrait, close-up, through your eyes, the room only), made by your ComfyUI with SillyTavern's Image Generation settings and workflow, and kept in the story; pictures in chats brought over from SillyTavern show too
- Personas: make and edit them; switch who you play in a story
- Settings: engine settings per player; an admin edits the shared model connections (keys write-only)
- add it to a phone's home screen (manifest and icon; full screen once served over HTTPS)
- the phone acts as the player: pay a debt, move money, send a text (also put in the next message), answer fans and their requests
- continue a story in a new chat (the story's … menu), rename it, or save it as a SillyTavern file

Still to come: more background work between sessions.

## Run it

Node 22.13 or newer (it uses the built-in `node:sqlite`).

```bash
node app/server.mjs
```

| Setting | Default | What it does |
|---|---|---|
| `PORT` | `8130` | The port to listen on |
| `CONTINUUM_DB` | `app/data/continuum.sqlite` | The database file |
| `ST_DATA` | (none) | A SillyTavern `data` folder to import chats from (read-only is enough) |
| `COMFY_URL` | (SillyTavern's ComfyUI address) | Where the app reaches ComfyUI for pictures, when that differs from SillyTavern's setting (another container, another host) |
| `SECURE_COOKIES` | (off) | `1` when the app is served over HTTPS, so the sign-in cookie is only sent over HTTPS |

## Docker

```bash
docker build -f app/Dockerfile -t continuum .
docker run -d --name continuum -p 8130:8130 \
  -v /path/to/continuum-data:/data \
  -v /path/to/SillyTavern/data:/st:ro -e ST_DATA=/st \
  -e SECURE_COOKIES=1 continuum
```

Pictures: the app calls ComfyUI the way SillyTavern does. If ComfyUI listens only on the host's `127.0.0.1` (as it does when it runs with host networking), run the app with `--network host` instead of `-p 8130:8130`, or set `COMFY_URL` to an address the container can reach.

Put it behind a reverse proxy with HTTPS before opening it to the internet. Then open it, enter the setup code from `docker logs continuum`, and make the admin account.

## Security

- Passwords are stored as scrypt hashes. Sessions are random tokens, and the database keeps only their SHA-256.
- Five failed sign-ins for a name from one address lock that pair out for fifteen minutes.
- Requests that change anything must come from the app's own pages (Origin check, SameSite cookies).
- Each chat belongs to one user; no one else can open it. Only admins manage users or import from the SillyTavern folder.
- Chat text is never inserted as HTML.
