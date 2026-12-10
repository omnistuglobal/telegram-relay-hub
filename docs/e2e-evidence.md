# Live test evidence

Run: 2026-12-10, 07:52-07:53 IST. Real Telegram, not a mock.

Test bot: @omnistu_relay_hub_bot (id 9005156160), created for this test. The live @omnistubot was never touched: its token was not used, no webhook was set, and this bot polls with its own token.

Source chat: a private test group, "Hub Test Source", with only the account owner and the test bot in it. Control chat: the owner's DM with the test bot (chat id redacted below).

## Direction 1: inbound message reaches the control chat

```
07:52:49  group message sent, message_id 3, text "Bhai ye message group se aa raha hai - relay test."
07:52:49  hub.inbound  transport=hub chat_id=-100XXXXXXXXXX chat_type=supergroup from=AA message_id=3 chars=50 control_chat=false
07:52:50  hub.relayed  ref=cjnu2 transport=hub control_message_id=4 chars=50
07:52:50  control chat now holds message 8390:
          in: Hub Test Bot | Hub Test Source
          AA: Bhai ye message group se aa raha hai - relay test.
          reply to this message, or /to cjnu2 <text>
```

## Direction 2: the reply goes back through the source account

```
07:53:01  owner replies in the control chat: message 8391, reply_to 8390, text "Reply from the control chat: relay confirmed."
07:53:01  hub.inbound  chat_id=1085XXXXXX23 control_chat=true reply_to=4 chars=45
07:53:02  hub.routed   ref=cjnu2 transport=hub chat_id=-100XXXXXXXXXX message_id=4 chars=45
07:53:02  the group now holds message 4, sent by the bot (sender_id 9005156160), text "Reply from the control chat: relay confirmed."
```

## A second transport, added by config only

A "replay" transport was already listed in config.json. One JSON line appended to its inbox file:

```
07:53:11  hub.inbound  transport=replay chat_id=777000 from=Replay User chars=45
07:53:12  hub.relayed  ref=t8qr5 transport=replay control_message_id=7
07:53:20  owner replies: hub.routed ref=t8qr5 transport=replay chat_id=777000 message_id=2
07:53:20  replay outbox: {"chatId":777000,"text":"Reply routed to the replay transport"}
```

Both directions and the second transport ran in one continuous process, with no code change between them.

## Free deployment (GitHub Actions), dispatch run

Run 48456156339, `workflow_dispatch`, conclusion success. Job log:

```
02:24:40  hub.max_runtime seconds=50
02:24:40  botapi.ready  transport=hub bot_id=9005156160 username=omnistu_relay_hub_bot token=9005156160:****yMWc
02:24:41  botapi.poll.start
02:24:41  hub.ready control_chat_id=*** delivery_transport=hub transports=["hub"]
02:25:30  hub.shutdown reason=max-runtime
```

It booted on GitHub's runner, authenticated to Telegram with the repo secret, started long polling, and exited cleanly at the runtime limit. Secrets are masked in the log by GitHub.


## Free always-on deployment (Vercel webhook), real messages

Bot @omnistu_relay_hub_bot switched from polling to a webhook on Vercel's free plan.
Endpoint https://tg-relay-hub.vercel.app/api/webhook , secret header enforced.

```
health: bot_id=9005156160 bot_username=omnistu_relay_hub_bot
        webhook.url=https://tg-relay-hub.vercel.app/api/webhook pending=0

02:49:37  group message 5 posted as the owner
02:49:37  relayed copy arrives in the control chat as message 8445, latency 1628 ms
          text: "in: Control bot | Hub Test Source / AA: Webhook test: deployed hub, one real message. /
                 reply to this message, or /to AP___xXLhZr9DIywHIY <text>"
02:49:38  reply sent in the control chat
02:49:38  lands in the group as message 6 sent by the bot (sender_id 9005156160), latency 1167 ms
```

The ref `AP___xXLhZr9DIywHIY` is a stateless signed ref: the reply was routed by a
process that had never seen the original message, reading the origin out of the
reply payload itself.

Latency includes the test driver polling at 250 ms.

Final clean measurement after the last redeploy, with a unique tag on each message
so nothing can match an older one:

```
08:23:13  group message 12 posted
08:23:14  relayed into the control chat as message 8462, inbound latency 1175 ms
08:23:15  reply lands in the group as message 13 from bot 9005156160, outbound latency 708 ms
```

Secret gate, checked against the live endpoint: no secret header returns 403, wrong
secret returns 403, correct secret returns 200. One transient 403 window during the
redeploy left Telegram retrying a single update; `pending_update_count` returned to 0
after the fix and the retried update was delivered.

## What did not happen

- No GitHub Actions cron fire ever appeared. Checked 02:25, 02:31, 02:33, 02:35, 02:38,
  02:41, 02:47 UTC against a 10 minute schedule. The workflow was valid and active (the
  dispatch run proves it). The poller workflow was then disabled on purpose, because a
  webhook and getUpdates cannot coexist on one bot.
- @omnistubot was never touched: separate bot, own token, no webhook, no code path that
  reads its token.
