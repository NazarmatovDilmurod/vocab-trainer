#!/usr/bin/env bash
# Deploys the bot to Cloudflare and connects it to Telegram.
# Runs in GitHub Actions. Needs these environment variables:
#   CLOUDFLARE_API_TOKEN, TELEGRAM_BOT_TOKEN   (required, from GitHub secrets)
#   ADMIN_IDS, SITE_URL, DEFAULT_REMIND_TIME   (optional, from GitHub variables)
set -euo pipefail
cd "$(dirname "$0")/.."

: "${CLOUDFLARE_API_TOKEN:?missing CLOUDFLARE_API_TOKEN secret}"
: "${TELEGRAM_BOT_TOKEN:?missing TELEGRAM_BOT_TOKEN secret}"
export WRANGLER_SEND_METRICS=false
DB_NAME="vocab-trainer-bot"
WRANGLER="npx --no-install wrangler"

echo "1/5 Checking the Telegram token"
ME=$(curl -sS "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getMe")
if [ "$(echo "$ME" | jq -r '.ok')" != "true" ]; then
  echo "::error::Telegram rejected the bot token. Copy it again from BotFather into the TELEGRAM_BOT_TOKEN secret."
  exit 1
fi
echo "Bot: @$(echo "$ME" | jq -r '.result.username')"

echo "2/5 Finding or creating the database"
DB_ID=$($WRANGLER d1 list --json | jq -r --arg n "$DB_NAME" '.[] | select(.name == $n) | .uuid' | head -n1)
if [ -z "$DB_ID" ]; then
  $WRANGLER d1 create "$DB_NAME" >/dev/null
  DB_ID=$($WRANGLER d1 list --json | jq -r --arg n "$DB_NAME" '.[] | select(.name == $n) | .uuid' | head -n1)
fi
[ -n "$DB_ID" ] || { echo "::error::Could not create the D1 database."; exit 1; }
sed -i "s/__D1_DATABASE_ID__/${DB_ID}/" wrangler.toml
$WRANGLER d1 execute "$DB_NAME" --remote --file schema.sql --yes >/dev/null

echo "3/5 Deploying the worker"
VARS=()
[ -n "${ADMIN_IDS:-}" ] && VARS+=(--var "ADMIN_IDS:${ADMIN_IDS}")
[ -n "${SITE_URL:-}" ] && VARS+=(--var "SITE_URL:${SITE_URL}")
[ -n "${DEFAULT_REMIND_TIME:-}" ] && VARS+=(--var "DEFAULT_REMIND_TIME:${DEFAULT_REMIND_TIME}")
OUT=$($WRANGLER deploy "${VARS[@]}" 2>&1) || { echo "$OUT"; exit 1; }
echo "$OUT" | grep -v -i token || true
URL=$(echo "$OUT" | grep -oE 'https://[A-Za-z0-9.-]+\.workers\.dev' | head -n1)
if [ -z "$URL" ]; then
  echo "::error::No workers.dev address found. In Cloudflare, open Workers & Pages once and pick a subdomain, then run this again."
  exit 1
fi
echo "Worker: $URL"

echo "4/5 Saving the bot token in Cloudflare"
TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT
jq -n --arg t "$TELEGRAM_BOT_TOKEN" '{BOT_TOKEN: $t}' > "$TMP"
$WRANGLER secret bulk "$TMP" >/dev/null

echo "5/5 Connecting Telegram to the worker"
SECRET=$(printf %s "webhook:${TELEGRAM_BOT_TOKEN}" | sha256sum | cut -c1-48)
API="https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}"
WEBHOOK=$(jq -n --arg url "$URL/webhook" --arg s "$SECRET" \
  '{url: $url, secret_token: $s, allowed_updates: ["message", "callback_query", "my_chat_member", "chat_join_request"], max_connections: 40}')
RES=$(curl -sS -X POST "$API/setWebhook" -H 'content-type: application/json' -d "$WEBHOOK")
[ "$(echo "$RES" | jq -r '.ok')" = "true" ] || { echo "::error::setWebhook failed: $(echo "$RES" | jq -r '.description')"; exit 1; }

COMMANDS='{"commands":[
  {"command":"start","description":"Get the vocabulary trainer"},
  {"command":"time","description":"Change your reminder time"},
  {"command":"stop","description":"Turn reminders off"},
  {"command":"help","description":"What I can do"},
  {"command":"privacy","description":"What I keep about you"}]}'
curl -sS -X POST "$API/setMyCommands" -H 'content-type: application/json' -d "$COMMANDS" >/dev/null
# Fill in the bot's profile text only if you haven't written your own in BotFather.
if [ -z "$(curl -sS "$API/getMyDescription" | jq -r '.result.description // ""')" ]; then
  curl -sS -X POST "$API/setMyDescription" -H 'content-type: application/json' \
    -d '{"description":"Free IELTS vocabulary trainer: 3,766 essential words with Uzbek meanings, a level test and smart daily reviews. Tap Start to get access."}' >/dev/null
fi
# The bio on the bot's profile (Telegram allows 120 characters).
SHORT_DESC="10 minutes a day to the 3,766 words behind 90%+ of everyday English. Free trainer by Dilmurod, IELTS 9.0 ×2."
RES=$(curl -sS -X POST "$API/setMyShortDescription" -H 'content-type: application/json' \
  -d "$(jq -n --arg d "$SHORT_DESC" '{short_description: $d}')")
[ "$(echo "$RES" | jq -r '.ok')" = "true" ] || echo "::warning::Could not set the bot's bio: $(echo "$RES" | jq -r '.description')"

echo "Done. Open @$(echo "$ME" | jq -r '.result.username') in Telegram and press Start."
