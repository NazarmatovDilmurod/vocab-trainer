# Vocabulary trainer bot

Telegram bot for [Dilmurod's IELTS | Vocabulary Trainer](https://nazarmatovdilmurod.github.io/vocab-trainer/). Runs free on Cloudflare Workers with a D1 database. Setup steps: [SETUP.md](SETUP.md).

What it does:

- `/start` checks that the user is in the required channel (public or private), then sends the trainer link.
- Approves join requests to the chosen channel. People who never used the bot first get the owner's welcome message (set with `/welcome`) with a button that starts the bot; people who were waiting in the bot get the trainer as soon as they're approved.
- Sends each learner a daily reminder at the time they choose (`/time`, `/stop`), 40 a minute, skipping people who blocked the bot.
- Owner tools: `/stats` (with counts per `?start=` link), `/broadcast` (preview and confirm first), `/settings`.
- `/privacy` explains what is stored and lets users delete their data.

Code layout:

- `src/index.js`: webhook and the every-minute cron job
- `src/bot.js`: routes updates to features; add a feature by writing a module with `{ commands, callbacks }` and listing it in `FEATURES`
- `src/features/`: `access` (/start, membership), `reminders`, `admin`, `channels` (admin rights, join requests), `welcome`, `info`
- `src/texts.js`: every message the bot sends
- `src/db.js` and `schema.sql`: storage
- `scripts/deploy.sh`: used by `.github/workflows/deploy-bot.yml`

Tests: `npm install && npm test` (Node 22.5 or newer; uses an in-memory SQLite database and a fake Telegram API).
