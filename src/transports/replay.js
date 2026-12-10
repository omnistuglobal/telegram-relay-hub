import fs from 'node:fs';
import path from 'node:path';

/**
 * A transport with no network: it replays inbound messages from a JSONL file
 * and records everything the hub sends back into another JSONL file.
 *
 * It exists so the hub can be exercised end to end without another account, and
 * so "add a transport" can be proven to be config-only.
 */
export class ReplayTransport {
  constructor({ id, label, inbox, outbox, log }) {
    this.id = id;
    this.kind = 'replay';
    this.label = label || id;
    this.inbox = inbox;
    this.outbox = outbox;
    this.log = log;
    this.onMessage = null;
    this.offset = 0;
    this.timer = null;
    this.sequence = 0;
    this.buffer = '';
  }

  get address() {
    return `replay:${path.basename(this.inbox || 'inbox')}`;
  }

  async start(onMessage) {
    this.onMessage = onMessage;
    try {
      this.offset = fs.statSync(this.inbox).size;
    } catch {
      this.offset = 0;
    }
    fs.mkdirSync(path.dirname(this.outbox), { recursive: true });
    this.timer = setInterval(() => this.#drain(), 400);
    this.timer.unref?.();
    this.log.info('replay.ready', { transport: this.id, inbox: this.inbox, outbox: this.outbox });
  }

  async stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  #drain() {
    let size;
    try {
      size = fs.statSync(this.inbox).size;
    } catch {
      return;
    }
    if (size < this.offset) this.offset = 0; // file was truncated
    if (size === this.offset) return;
    const fd = fs.openSync(this.inbox, 'r');
    const length = size - this.offset;
    const buf = Buffer.alloc(length);
    fs.readSync(fd, buf, 0, length, this.offset);
    fs.closeSync(fd);
    this.offset = size;
    this.buffer += buf.toString('utf8');
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let payload;
      try {
        payload = JSON.parse(trimmed);
      } catch {
        this.log.warn('replay.bad_line', { transport: this.id });
        continue;
      }
      this.sequence += 1;
      const msg = {
        transportId: this.id,
        chatId: payload.chatId ?? 0,
        chatType: payload.chatType || 'private',
        chatTitle: payload.chatTitle || String(payload.chatId ?? ''),
        fromId: payload.fromId ?? null,
        fromName: payload.fromName || 'replay user',
        fromIsBot: false,
        messageId: payload.messageId ?? this.sequence,
        replyToId: null,
        text: payload.text ?? '',
        date: Math.floor(Date.now() / 1000),
      };
      this.onMessage(msg);
    }
  }

  async send(chatId, text, opts = {}) {
    this.sequence += 1;
    const record = { ts: new Date().toISOString(), chatId, text, replyTo: opts.replyTo ?? null, messageId: this.sequence };
    fs.appendFileSync(this.outbox, JSON.stringify(record) + '\n');
    this.log.info('replay.sent', { transport: this.id, chat_id: chatId, chars: String(text).length });
    return { messageId: this.sequence };
  }
}
