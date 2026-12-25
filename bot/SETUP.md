# Setting up the bot

About 15 minutes. You only do this once. Never paste a token into a chat: tokens go only into GitHub's secret settings (step 3).

## 1. Create the bot (Telegram)

1. Open **@BotFather** and send `/newbot`.
2. Name: `Dilmurod's IELTS Vocabulary`
3. Username: something ending in `bot`, for example `DilmurodVocabBot`.
4. BotFather replies with a **token** (looks like `123456:ABC...`). Keep that chat open; you need it in step 3.

The command menu and description are filled in automatically when the bot is deployed. You can add a profile picture with `/setuserpic`.

## 2. Create a free Cloudflare account and a token

1. Sign up at **dash.cloudflare.com** (free plan, no card needed).
2. In the left menu, open **Workers & Pages** once. If it asks you to choose a subdomain, pick any name.
3. Go to **My Profile** (top right) → **API Tokens** → **Create Token**.
4. Next to **Edit Cloudflare Workers**, press **Use template**.
5. Under **Permissions**, check for **Account · D1 · Edit**. If it isn't listed, press **+ Add more** and add it.
6. **Account Resources:** your account. **Zone Resources:** All zones.
7. Press **Continue to summary** → **Create Token**, and keep that page open.

## 3. Save both tokens in GitHub

In the repository: **Settings** → **Secrets and variables** → **Actions** → **New repository secret**. Add two secrets:

| Name | Value |
|---|---|
| `TELEGRAM_BOT_TOKEN` | the token from BotFather |
| `CLOUDFLARE_API_TOKEN` | the token from Cloudflare |

## 4. Deploy

**Actions** tab → **Deploy Telegram bot** → **Run workflow** → **Run workflow**. Wait for the green tick (1 to 2 minutes). After this, every change to the bot deploys by itself.

## 5. Connect your channels

1. Open your bot in Telegram and press **Start**.
2. In your channel: **Manage channel** → **Administrators** → **Add admin** → find your bot. Keep **Invite users via link** (or **Add subscribers**) switched on, then save.
3. The bot messages you with two buttons. In the channel people must join, tap **Require it for the trainer**. In the channel whose join requests it should approve, tap **Auto-approve join requests**. If it's one channel, tap both.

The first person who adds the bot as an admin becomes its owner, so do this right after deploying.

Join requests only arrive from invite links that have **Request admin approval** switched on. The bot can't see requests sent before it became an admin, so approve those by hand once.

## Your commands

- `/settings`: which channel is checked, which one is auto-approved, and the optional welcome message for approved members.
- `/stats`: users, people with reminders on, new this week, approvals this week.
- `/broadcast`: send any message to all users. You see a preview and confirm before anything goes out.

## Tracking your ads

Give each ad its own link, such as `t.me/DilmurodVocabBot?start=ad_jasurbek`. `/stats` shows how many people came from each link. Use letters, digits, `_` or `-` after `start=`.

## Optional settings

**Settings** → **Secrets and variables** → **Actions** → **Variables** tab, then run the deploy again:

| Name | Example | What it does |
|---|---|---|
| `DEFAULT_REMIND_TIME` | `19:00` | First reminder time for new learners (Tashkent). Default 20:00. |
| `ADMIN_IDS` | `123456789` | Telegram IDs allowed to use admin commands, comma-separated. Send `/myid` to the bot to see yours. |
| `SITE_URL` | | Only if the trainer moves to a new address. |

## Free plan limits

The bot sends about 40 reminders a minute, because Cloudflare's free plan allows 50 outside calls each time it runs (every minute). So 1,000 learners set to 20:00 all get theirs by about 20:25. A reminder that can't go out within 3 hours is skipped for that day, which means one reminder time can hold about 7,000 learners on the free plan. Learners who pick different times spread the load further.
