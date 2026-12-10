import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { Hub } from '../src/hub.js';
import { RelayStore } from '../src/store.js';
import { FakeTransport } from './fake.js';

const CONTROL = 999;

function build({ transports: extra = [], limits = undefined } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-test-'));
  const log = { debug() {}, info() {}, warn() {}, error() {} };
  const control = new FakeTransport('control');
  const first = new FakeTransport('first');
  const second = new FakeTransport('second');
  const transports = new Map([['control', control], ['first', first], ['second', second]]);
  for (const transport of extra) transports.set(transport.id, transport);
  const store = new RelayStore(path.join(dir, 'relays.json'));
  const config = { controlChatId: CONTROL, deliveryTransport: 'control', ...(limits ? { limits } : {}) };
  const hub = new Hub({ config, transports, store, log });
  return { hub, store, control, first, second, transports, dir };
}

test('relays an inbound message into the control chat and keeps a link', async () => {
  const { hub, control, first, store } = build();
  await hub.start();
  await first.push({ chatId: 42, text: 'price list please' });

  assert.equal(control.sent.length, 1);
  const relayed = control.sent[0];
  assert.equal(String(relayed.chatId), String(CONTROL));
  assert.match(relayed.text, /price list please/);
  assert.match(relayed.text, /first/);

  const record = store.byControlId(relayed.messageId);
  assert.ok(record, 'relay record stored against the control-chat message id');
  assert.equal(record.chatId, 42);
  assert.equal(record.transportId, 'first');
  assert.match(relayed.text, new RegExp(record.ref));
});

test('a reply in the control chat goes back through the source transport', async () => {
  const { hub, control, first } = build();
  await hub.start();
  await first.push({ chatId: 42, text: 'hi' });
  const relayMessageId = control.sent[0].messageId;

  await control.push({ chatId: CONTROL, replyToId: relayMessageId, text: 'here is the price list' });

  assert.equal(first.sent.length, 1);
  assert.equal(first.sent[0].chatId, 42);
  assert.equal(first.sent[0].text, 'here is the price list');
  const confirmation = control.sent.at(-1);
  assert.match(confirmation.text, /sent to/);
});

test('/to <ref> routes without using Telegram reply', async () => {
  const { hub, control, first, store } = build();
  await hub.start();
  await first.push({ chatId: 42, text: 'hi' });
  const { ref } = store.byControlId(control.sent[0].messageId);

  await control.push({ chatId: CONTROL, text: `/to ${ref} answered by ref` });

  assert.equal(first.sent.length, 1);
  assert.equal(first.sent[0].text, 'answered by ref');
});

test('/to <transport> uses the latest chat on that transport', async () => {
  const { hub, control, second } = build();
  await hub.start();
  await second.push({ chatId: 555, chatTitle: 'Second source', text: 'yo' });

  await control.push({ chatId: CONTROL, text: '/to second routed by transport name' });

  assert.equal(second.sent.length, 1);
  assert.equal(second.sent[0].chatId, 555);
});

test('two transports keep their replies separate', async () => {
  const { hub, control, first, second } = build();
  await hub.start();
  await first.push({ chatId: 11, text: 'from first' });
  await second.push({ chatId: 22, text: 'from second' });
  const [firstRelay, secondRelay] = control.sent;

  await control.push({ chatId: CONTROL, replyToId: secondRelay.messageId, text: 'answer to second' });
  await control.push({ chatId: CONTROL, replyToId: firstRelay.messageId, text: 'answer to first' });

  assert.equal(first.sent.length, 1);
  assert.equal(second.sent.length, 1);
  assert.equal(first.sent[0].chatId, 11);
  assert.equal(second.sent[0].chatId, 22);
  assert.equal(second.sent[0].text, 'answer to second');
});

test('a message in the control chat with no reply and no command is not relayed anywhere', async () => {
  const { hub, control, first } = build();
  await hub.start();
  await control.push({ chatId: CONTROL, text: 'just thinking out loud' });

  assert.equal(first.sent.length, 0);
  assert.equal(control.sent.length, 1);
  assert.match(control.sent[0].text, /Control hub/);
});

test('messages authored by a bot are ignored, so two bots cannot loop', async () => {
  const { hub, control, first } = build();
  await hub.start();
  await first.push({ chatId: 42, fromIsBot: true, text: 'bot chatter' });
  assert.equal(control.sent.length, 0);
});

test('a reply to a message the hub no longer holds says so instead of sending blind', async () => {
  const { hub, control, first } = build();
  await hub.start();
  await control.push({ chatId: CONTROL, replyToId: 424242, text: 'orphan reply' });

  assert.equal(first.sent.length, 0);
  assert.match(control.sent.at(-1).text, /not a relay link/);
});

test('media-only messages still relay something readable', async () => {
  const { hub, control, first } = build();
  await hub.start();
  await first.push({ chatId: 42, text: '' });
  assert.match(control.sent[0].text, /\(no text\)/);
});

test('an empty command list is harmless', async () => {
  const { hub, control } = build();
  await hub.start();
  await control.push({ chatId: CONTROL, text: '/list' });
  assert.match(control.sent.at(-1).text, /No open relay links/);
});

test('group service messages are not relayed as noise', async () => {
  const { hub, control, first } = build();
  await hub.start();
  await first.push({ chatId: -100123, chatType: 'supergroup', text: '', isService: true });
  assert.equal(control.sent.length, 0);
});

test('a noisy source is rate limited instead of flooding the control chat', async () => {
  const { hub, control, first } = build({ limits: { perSourcePerMinute: 2 } });
  await hub.start();
  await first.push({ chatId: 42, text: 'one' });
  await first.push({ chatId: 42, text: 'two' });
  await first.push({ chatId: 42, text: 'three' });
  assert.equal(control.sent.length, 2);
});

test('the rate limit is per source, so one loud chat does not silence another', async () => {
  const { hub, control, first, second } = build({ limits: { perSourcePerMinute: 1 } });
  await hub.start();
  await first.push({ chatId: 42, text: 'one' });
  await first.push({ chatId: 42, text: 'two' });
  await second.push({ chatId: 7, text: 'from the other transport' });
  assert.equal(control.sent.length, 2);
  assert.match(control.sent[1].text, /from the other transport/);
});

test('an over-long message is cut and the cut is marked', async () => {
  const { hub, control, first } = build({ limits: { maxMessageChars: 10 } });
  await hub.start();
  await first.push({ chatId: 42, text: 'x'.repeat(40) });
  const text = control.sent[0].text;
  assert.match(text, /\[\.\.\. 30 characters cut by the hub\]/);
});
