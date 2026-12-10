import { newRef } from './store.js';
import { makeRef, parseRef, refFromFooter } from './refs.js';

export const HELP_TEXT = [
  'Control hub',
  '',
  'Reply to any relayed message and your answer goes back through the account it came from.',
  '/to <ref> <text>       answer a specific relayed message by its ref',
  '/to <transport> <text>  answer the latest chat seen on that transport',
  '/list                  open relay links',
  '/help                  this message',
].join('\n');

/**
 * The hub is transport-agnostic. It knows two chat ids: the control chat (where
 * everything lands and where replies are typed) and, per relayed message, the
 * origin chat. Transports only move messages.
 *
 * Two ways to remember where a relayed message came from:
 *  - stateful (default): a link table on disk, keyed by the control-chat message id
 *  - stateless: a signed ref written into the relayed message itself, read back
 *    from Telegram's reply payload. Required on serverless hosts, where the
 *    reply is handled by a different process than the message it answers.
 */
export class Hub {
  constructor({ config, transports, store, log }) {
    this.config = config;
    this.transports = transports;
    this.store = store;
    this.log = log;
    this.delivery = transports.get(config.deliveryTransport);
    if (!this.delivery) throw new Error(`delivery transport ${config.deliveryTransport} is not configured`);
    this.controlChatId = String(config.controlChatId);
    this.limits = { maxMessageChars: 4000, perSourcePerMinute: 20, perSourcePerHour: 200, ...(config.limits || {}) };
    this.windows = new Map();
    this.stateless = Boolean(config.stateless);
    this.refSecret = config.refSecret || null;
    if (this.stateless && !this.refSecret) throw new Error('stateless mode needs a refSecret (set REF_SECRET)');
    this.transportIds = [...transports.keys()];
  }

  async start() {
    for (const [id, transport] of this.transports) {
      await transport.start((msg) => {
        Promise.resolve(this.ingest(id, msg)).catch((error) => {
          this.log.error('hub.ingest.error', { transport: id, error: String(error.message || error) });
        });
      });
      this.log.info('hub.transport.started', {
        transport: id,
        kind: transport.kind,
        label: transport.label,
        address: transport.address || null,
      });
    }
    this.log.info('hub.ready', {
      control_chat_id: this.controlChatId,
      delivery_transport: this.config.deliveryTransport,
      stateless: this.stateless,
      transports: [...this.transports.keys()],
    });
  }

  async stop() {
    for (const transport of this.transports.values()) {
      try {
        await transport.stop();
      } catch (error) {
        this.log.warn('hub.transport.stop.error', { transport: transport.id, error: String(error.message || error) });
      }
    }
  }

  async ingest(transportId, msg) {
    if (!msg || msg.chatId === undefined || msg.chatId === null) return;
    if (msg.fromIsBot) {
      this.log.debug('hub.skip.bot_author', { transport: transportId, chat_id: msg.chatId });
      return;
    }
    if (msg.isService) {
      this.log.info('hub.skip.service_message', { transport: transportId, chat_id: msg.chatId, reason: 'service message, nothing to relay' });
      return;
    }
    const text = String(msg.text || '').trim();
    const isControl = String(msg.chatId) === this.controlChatId;
    this.log.info('hub.inbound', {
      transport: transportId,
      chat_id: msg.chatId,
      chat_type: msg.chatType,
      from: msg.fromName,
      message_id: msg.messageId,
      reply_to: msg.replyToId ?? null,
      chars: text.length,
      control_chat: isControl,
    });
    if (isControl) return this.#handleControl(transportId, msg, text);

    const allowance = this.#allow(transportId, msg.chatId);
    if (!allowance.allowed) {
      this.log.warn('hub.skip.rate_limited', {
        transport: transportId,
        chat_id: msg.chatId,
        minute_count: allowance.minuteCount,
        hour_count: allowance.hourCount,
        per_minute: this.limits.perSourcePerMinute,
        per_hour: this.limits.perSourcePerHour,
        reason: 'source over its rate limit, message dropped',
      });
      return;
    }
    return this.#relayToControl(transportId, msg, text);
  }

  /** Sliding-window limiter per transport and chat, so one noisy source cannot flood the control chat. */
  #allow(transportId, chatId) {
    const key = `${transportId}:${chatId}`;
    const now = Date.now();
    let window = this.windows.get(key);
    if (!window || now - window.hourStart >= 3600e3) {
      window = { hourStart: now, hourCount: 0, minuteStart: now, minuteCount: 0 };
    }
    if (now - window.minuteStart >= 60e3) {
      window.minuteStart = now;
      window.minuteCount = 0;
    }
    window.minuteCount += 1;
    window.hourCount += 1;
    this.windows.set(key, window);
    return {
      allowed: window.minuteCount <= this.limits.perSourcePerMinute && window.hourCount <= this.limits.perSourcePerHour,
      minuteCount: window.minuteCount,
      hourCount: window.hourCount,
    };
  }

  async #relayToControl(transportId, msg, text) {
    const transport = this.transports.get(transportId);
    const ref = this.#refFor(transportId, msg.chatId);
    let relayed = text;
    const cap = this.limits.maxMessageChars;
    if (relayed.length > cap) {
      const dropped = relayed.length - cap;
      relayed = `${relayed.slice(0, cap)}\n[... ${dropped} characters cut by the hub]`;
      this.log.warn('hub.truncate', { transport: transportId, chat_id: msg.chatId, original_chars: text.length, cap });
    }
    const body = [
      `in: ${transport.label} | ${msg.chatTitle}`,
      `${msg.fromName}: ${relayed || '(no text)'}`,
      '',
      `reply to this message, or /to ${ref} <text>`,
    ].join('\n');

    const sent = await this.delivery.send(this.controlChatId, body);
    if (!sent || !sent.messageId) {
      this.log.error('hub.relay.no_message_id', { transport: transportId, ref });
      return;
    }
    if (!this.stateless) {
      this.store.add({
        ref,
        transportId,
        chatId: msg.chatId,
        chatTitle: msg.chatTitle,
        chatType: msg.chatType,
        fromName: msg.fromName,
        sourceMessageId: msg.messageId,
        controlMessageId: sent.messageId,
      });
    }
    this.log.info('hub.relayed', {
      ref,
      transport: transportId,
      chat_id: msg.chatId,
      control_message_id: sent.messageId,
      chars: text.length,
    });
  }

  async #handleControl(transportId, msg, text) {
    if (text.startsWith('/')) return this.#command(transportId, msg, text);

    if (msg.replyToId) {
      const target = this.#resolveReply(msg);
      if (!target) {
        await this.delivery.send(this.controlChatId, 'That message is not a relay link I can read (it may have expired). Reply to a newer relayed message, or use /to <transport> <text>.', { replyTo: msg.messageId });
        return;
      }
      if (!text) {
        await this.delivery.send(this.controlChatId, 'Nothing to send: reply with text.', { replyTo: msg.messageId });
        return;
      }
      return this.#route(target, text, msg.messageId);
    }

    await this.delivery.send(this.controlChatId, HELP_TEXT, { replyTo: msg.messageId });
  }

  /** Reply-to first, then the signed ref carried in the replied message's footer. */
  #resolveReply(msg) {
    const record = this.store.byControlId(msg.replyToId);
    if (record) {
      return { transportId: record.transportId, chatId: record.chatId, chatTitle: record.chatTitle, ref: record.ref };
    }
    const ref = refFromFooter(msg.replyToText);
    if (!ref) return null;
    return this.#resolveRef(ref);
  }

  async #command(transportId, msg, text) {
    const [head, ...rest] = text.split(/\s+/);
    const command = head.toLowerCase().split('@')[0];
    const args = rest.join(' ').trim();

    if (command === '/help' || command === '/start') {
      await this.delivery.send(this.controlChatId, HELP_TEXT, { replyTo: msg.messageId });
      return;
    }

    if (command === '/list') {
      const rows = this.store.list(10).map((r) => `${r.ref}  ${r.transportId}  ${r.chatTitle}  ${r.fromName}`);
      await this.delivery.send(this.controlChatId, rows.length ? `Open relay links:\n${rows.join('\n')}` : 'No open relay links.', { replyTo: msg.messageId });
      return;
    }

    if (command === '/to') {
      const [target, ...remainder] = args.split(/\s+/);
      const body = remainder.join(' ').trim();
      if (!target || !body) {
        await this.delivery.send(this.controlChatId, 'Usage: /to <ref|transport> <text>', { replyTo: msg.messageId });
        return;
      }
      let record = this.#resolveRef(target);
      if (!record) {
        const latest = this.store.latestForTransport(target);
        if (latest) record = { transportId: latest.transportId, chatId: latest.chatId, chatTitle: latest.chatTitle, ref: latest.ref };
      }
      if (!record) {
        await this.delivery.send(this.controlChatId, `No relay link for "${target}". Use /list to see open refs.`, { replyTo: msg.messageId });
        return;
      }
      return this.#route(record, body, msg.messageId);
    }

    await this.delivery.send(this.controlChatId, `Unknown command ${command}.\n\n${HELP_TEXT}`, { replyTo: msg.messageId });
  }

  #refFor(transportId, chatId) {
    if (this.stateless) return makeRef(this.refSecret, transportId, chatId, this.transportIds);
    return this.#uniqueRef();
  }

  #resolveRef(token) {
    if (this.stateless) {
      const parsed = parseRef(this.refSecret, token, this.transportIds);
      if (parsed) return { ...parsed, chatTitle: String(parsed.chatId) };
    }
    const record = this.store.byRef(token);
    if (record) {
      return { transportId: record.transportId, chatId: record.chatId, chatTitle: record.chatTitle, ref: record.ref };
    }
    return null;
  }

  async #route(target, text, controlMessageId) {
    const transport = this.transports.get(target.transportId);
    if (!transport) {
      this.log.error('hub.route.missing_transport', { ref: target.ref, transport: target.transportId });
      await this.delivery.send(this.controlChatId, `Cannot send: transport ${target.transportId} is not configured.`, { replyTo: controlMessageId });
      return;
    }
    try {
      const sent = await transport.send(target.chatId, text);
      this.log.info('hub.routed', {
        ref: target.ref,
        transport: target.transportId,
        chat_id: target.chatId,
        message_id: sent ? sent.messageId : null,
        chars: text.length,
      });
      await this.delivery.send(this.controlChatId, `sent to ${target.chatTitle || target.chatId} via ${transport.label}`, { replyTo: controlMessageId });
    } catch (error) {
      this.log.error('hub.route.error', { ref: target.ref, transport: target.transportId, error: String(error.message || error) });
      await this.delivery.send(this.controlChatId, `send failed via ${transport.label}: ${String(error.message || error).slice(0, 200)}`, { replyTo: controlMessageId });
    }
  }

  #uniqueRef() {
    for (let i = 0; i < 20; i += 1) {
      const ref = newRef();
      if (!this.store.byRef(ref)) return ref;
    }
    return newRef(8);
  }
}
