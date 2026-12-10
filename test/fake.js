export class FakeTransport {
  constructor(id, { label } = {}) {
    this.id = id;
    this.kind = 'fake';
    this.label = label || id;
    this.sent = [];
    this.onMessage = null;
    this.sequence = 1000;
  }

  get address() {
    return `fake:${this.id}`;
  }

  async start(onMessage) {
    this.onMessage = onMessage;
  }

  async stop() {}

  async send(chatId, text, opts = {}) {
    this.sequence += 1;
    this.sent.push({ chatId, text, opts, messageId: this.sequence });
    return { messageId: this.sequence };
  }

  push(partial) {
    const msg = {
      transportId: this.id,
      chatId: 42,
      chatType: 'private',
      chatTitle: 'Source chat',
      fromId: 7,
      fromName: 'Ravi',
      fromIsBot: false,
      messageId: 1,
      replyToId: null,
      text: 'hello',
      ...partial,
    };
    return this.onMessage(msg);
  }
}
