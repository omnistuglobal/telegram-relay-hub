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
