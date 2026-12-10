# Telegram relay hub

One small service between several Telegram accounts and one chat.

Every message that arrives on a connected account is copied into a single control chat. You answer it there, and the answer goes back out through the account it came from. Adding another bot, or later a real user account, is a config entry, not a code change.

Plain Node 20 or newer. No dependencies.

## How it works

```
account A (bot token)  --\
account B (bot token)  --->  hub  --->  your control chat
account C (MTProto)    --/     |             |
                               \-------------+-- reply leaves through the source account
```

For each message it copies, the hub keeps a link from the copy in the control chat back to the chat it came from. You answer by replying to that copy in Telegram, or by typing `/to <ref> <text>`. Both go through the same link table, kept in `data/relays.json`.

## Quick start

1. Create a bot. Open @BotFather, send `/newbot`, choose a name and a username ending in `bot`, and keep the token it returns.
2. Open a chat with the new bot and press Start. A bot can only write to someone who started it.
3. If the bot should read ordinary group messages, send `/setprivacy` to @BotFather, pick the bot, choose Disable. With privacy on it only sees commands and mentions.
4. Configure:

```bash
cp config.example.json config.json
mkdir -p ~/.secrets
printf '%s' 'PASTE_THE_TOKEN' > ~/.secrets/hub.token
chmod 600 ~/.secrets/hub.token
```

Then in `config.json` set `controlChatId` to your own numeric id and keep `deliveryTransport` pointing at the bot that will deliver into that chat.

5. Run:

```bash
npm start
```

To find your numeric id: send the bot any message, then open
`https://api.telegram.org/bot<token>/getUpdates` and read `message.chat.id`.

## Commands in the control chat

```
/to <ref> <text>         answer a specific relayed message
/to <transport> <text>   answer the latest chat seen on that transport
/list                    open relay links
/help                    short reminder
```

Replying to a relayed message needs no command.

## Config

```json
{
  "controlChatId": 123456789,
  "deliveryTransport": "hub",
  "logLevel": "info",
  "logFile": "./logs/hub.jsonl",
  "storePath": "./data/relays.json",
  "transports": [
    { "id": "hub",    "kind": "botapi", "label": "Control bot", "mode": "poll", "token": "file:/home/you/.secrets/hub.token" },
    { "id": "second", "kind": "botapi", "label": "Second bot",  "mode": "poll", "token": "env:SECOND_BOT_TOKEN" },
    { "id": "replay", "kind": "replay", "label": "Replay feed", "inbox": "./data/replay-in.jsonl", "outbox": "./data/replay-out.jsonl" }
  ]
}
```

| field | meaning |
| --- | --- |
| `controlChatId` | the chat that receives every relayed message and where you type replies |
| `deliveryTransport` | which transport posts into the control chat |
| `transports[].id` | the name you use in `/to <transport>` |
| `transports[].kind` | `botapi`, `replay`, or `mtproto` |
| `transports[].token` | `env:NAME` or `file:/path`. Never a literal token |
| `mode` | `poll` (long polling, no public URL) or `webhook` |

## Adding another bot

Add one object to `transports` and restart:

```json
{ "id": "sales", "kind": "botapi", "label": "Sales bot", "mode": "poll", "token": "env:SALES_BOT_TOKEN" }
```

Its messages then appear in the control chat tagged `in: Sales bot`, and replies go back through it. No code change.

## Running it for free

**GitHub Actions poller.** `.github/workflows/poll.yml` runs the hub for nine minutes out of every ten. Add two repo secrets, `HUB_BOT_TOKEN` and `CONTROL_CHAT_ID`, and it works with no server and no card. Two caveats: GitHub's scheduler is best effort and often starts a few minutes late, so replies can lag; and the link table only survives because the workflow restores `data/` from the Actions cache.

**A free web service.** Any host that runs `node src/index.js` and gives you a URL. For webhook mode set `"mode": "webhook"` plus `"webhookSecret"` on the transport, then point Telegram at it yourself:

```bash
curl -F "url=https://YOUR-HOST/webhook/hub?secret=YOUR_SECRET" \
     "https://api.telegram.org/bot<token>/setWebhook"
```

One bot cannot use polling and a webhook at the same time, so pick one mode per transport.

## Webhook mode on a free host (this is what runs now)

Polling needs a process that stays alive. A webhook needs only an HTTPS endpoint, so it fits a free serverless host with no card. The deployed instance runs on Vercel's free plan at `https://tg-relay-hub.vercel.app`:

| route | what it does |
| --- | --- |
| `POST /api/webhook` | receives Telegram updates. Rejects any request whose `X-Telegram-Bot-Api-Secret-Token` header does not match `WEBHOOK_SECRET` |
| `GET /api/health` | bot id and username from Telegram, webhook url, `pending_update_count`, `last_error_date`, and the last message this warm instance handled |

Same hub core as the poller: same routing, same limits, same config shape. No forked logic.

### Stateless reply refs

A serverless reply arrives in a different process than the message it answers, so a local link table would be empty. Instead the ref in the footer carries the origin itself: one byte of transport index, eight bytes of chat id, and a five byte HMAC, base64url encoded to 19 characters. A reply is routed by reading the footer of the message being replied to, so nothing has to be remembered between invocations. A tampered ref fails the HMAC and the hub says so instead of sending.

```
reply to this message, or /to AP___xXLhZr9DIywHIY <text>
```

### Deploy it

```bash
export VERCEL_TOKEN=...            # account token
export HUB_BOT_TOKEN=...           # bot token
export CONTROL_CHAT_ID=...         # your numeric id
export WEBHOOK_SECRET=$(openssl rand -hex 24)
export REF_SECRET=$(openssl rand -hex 24)
python3 scripts/deploy_vercel.py   # creates the project, sets env vars, deploys
curl -F "url=https://YOUR-PROJECT.vercel.app/api/webhook" \
     -F "secret_token=$WEBHOOK_SECRET" \
     -F 'allowed_updates=["message"]' \
     "https://api.telegram.org/bot$HUB_BOT_TOKEN/setWebhook"
```

One bot cannot use a webhook and `getUpdates` at the same time, so disable any poller on the same token first. The hub itself refuses to poll a bot that already has a webhook, and never sets one on its own.

Two host notes: a Vercel deployment URL (`*-<hash>-*.vercel.app`) sits behind Vercel Authentication and will 302 Telegram away, so point the webhook at the project alias (`https://YOUR-PROJECT.vercel.app`). And `last_message_at` on the health route only covers the warm instance that handled it, because Telegram exposes no durable delivery timestamp; `pending_update_count` and `last_error_date` are the durable signals.

### Measured latency (real messages, not a local run)

| direction | measured |
| --- | --- |
| group message to the control chat | 1.6 s |
| reply in the control chat back to the group | 1.2 s |

Both numbers include the test driver's own 250 ms polling granularity.

## Guard rails

```json
"limits": { "maxMessageChars": 4000, "perSourcePerMinute": 20, "perSourcePerHour": 200 }
```

- A source over its limit is dropped, not queued, and the log line `hub.skip.rate_limited` names the transport, the chat and both counts.
- A message longer than `maxMessageChars` is cut, with `[... N characters cut by the hub]` left in the text and `hub.truncate` in the log.
- Every skip writes one log line: `hub.skip.bot_author`, `hub.skip.service_message`, `hub.skip.rate_limited`.
- A config mistake names the field, for example `transports[1].token is required for kind "botapi": use "env:NAME" or "file:/path", never the token itself`.

## Rules built in

- The hub never calls `setWebhook`. At start it reads `getWebhookInfo` and refuses to poll a bot that already has a webhook, so it cannot take updates away from whatever else owns that bot.
- Messages written by a bot are ignored, so two connected bots cannot echo each other.
- Service messages (joined, left, pinned, created) are dropped.
- The control chat is never a relay source. A message you type there is a command, a reply, or a request for help. It cannot be forwarded back out to itself.
- Tokens come from `env:` or `file:` references at start-up. `config.json`, `data/`, `logs/` and `.secrets/` are gitignored, and the log only ever prints a masked token.

## Tests

```bash
npm test
```

19 tests over routing, reply matching, transport isolation, loop guards, and config validation.

## Limits

- Text only. A photo or file is noted as `(no text)` and not forwarded as media.
- One control chat.
- The MTProto user-account transport is a stub. See below.
- The link table is a file. On a host with no persistent disk, back it with one, or a reply typed after a restart cannot be matched to its message.

## Adding an MTProto account (not enabled in this build)

Running as a real account instead of a bot needs three things from the account owner:

1. `api_id` and `api_hash` from my.telegram.org.
2. One login: the phone number plus the code Telegram sends. That step belongs to the owner. Nobody should do it for them.
3. An allowlist of chat ids the transport may read. Without it the hub becomes a mirror of an entire inbox.

The transport answers a start attempt with one line saying exactly that, so nothing silently pretends to work.

The difference matters. A bot writes as a bot, and only to chats that started it. An account writes as the person, in every chat that account is in, and Telegram applies its spam limits and number bans to that account. `src/transports/mtproto.js` holds the transport interface and refuses to start until those three things exist, so switching it on is a deliberate step rather than an accident.
