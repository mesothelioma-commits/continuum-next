# Continuum (the app)

A web app that runs the Continuum Next engine on its own server instead of inside SillyTavern. Several people can sign in, and each has their own chats. It is being built in steps; this step reads stories:

- accounts: the first one (the admin) is made in the browser with a setup code from the server's log; the admin adds everyone else
- import a SillyTavern chat file (.jsonl) by upload, or, for the admin, straight from a SillyTavern data folder mounted read-only
- export a chat back to SillyTavern's format, byte for byte
- read a chat in the story view, with the world's clock, place, objective, money and what needs you
- the world is rebuilt on the server, and replay points are saved so a long chat opens fast after the first time

Writing, regenerating, characters and personas, and the full screens come next.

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
| `SECURE_COOKIES` | (off) | `1` when the app is served over HTTPS, so the sign-in cookie is only sent over HTTPS |

## Docker

```bash
docker build -f app/Dockerfile -t continuum .
docker run -d --name continuum -p 8130:8130 \
  -v /path/to/continuum-data:/data \
  -v /path/to/SillyTavern/data:/st:ro -e ST_DATA=/st \
  -e SECURE_COOKIES=1 continuum
```

Put it behind a reverse proxy with HTTPS before opening it to the internet. Then open it, enter the setup code from `docker logs continuum`, and make the admin account.

## Security

- Passwords are stored as scrypt hashes. Sessions are random tokens, and the database keeps only their SHA-256.
- Five failed sign-ins for a name from one address lock that pair out for fifteen minutes.
- Requests that change anything must come from the app's own pages (Origin check, SameSite cookies).
- Each chat belongs to one user; no one else can open it. Only admins manage users or import from the SillyTavern folder.
- Chat text is never inserted as HTML.
