import { maskSecret } from '../secrets.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function chunk(text, size = 3800) {
  const out = [];
  let rest = String(text ?? '');
  while (rest.length > size) {
    let cut = rest.lastIndexOf('\n', size);
    if (cut < size * 0.5) cut = size;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n/, '');
  }
  if (rest.length) out.push(rest);
  return out;
}

/**
 * Telegram Bot API transport.
 *   mode "poll"    long-polls getUpdates (no public URL needed)
 *   mode "webhook" receives updates on /webhook/<id> from the HTTP server
 *
 * Safety: never sets a webhook. On start it reads getWebhookInfo and refuses to
 * poll if a webhook is already registered, because polling would steal updates
 * from whoever owns that webhook.
 */
export class BotApiTransport {
  constructor({ id, token, label, mode = 'poll', apiBase = 'https://api.telegram.org', webhookSecret = null, log }) {
    this.id = id;
    this.kind = 'botapi';
    this.label = label || id;
    this.mode = mode;
    this.apiBase = apiBase;
    this.token = token;
    this.webhookSecret = webhookSecret;
    this.log = log;
    this.offset = 0;
    this.stopped = false;
    this.onMessage = null;
    this.botId = null;
    this.username = null;
  }

  get address() {
    return this.username ? `@${this.username}` : null;
  }

  async start(onMessage) {
    this.onMessage = onMessage;
    const me = await this.call('getMe');
    this.botId = me.id;
    this.username = me.username;
    this.log.info('botapi.ready', { transport: this.id, bot_id: me.id, username: me.username, token: maskSecret(this.token) });

    const info = await this.call('getWebhookInfo');
    if (this.mode === 'poll' && info && info.url) {
      throw new Error(
        `transport ${this.id} already has a webhook (${info.url}); refusing to poll. ` +
        'Clear that webhook yourself if this is a bot you own, or run this transport in webhook mode.',
      );
    }
    if (this.mode === 'poll') {
      this.polling = this.#pollLoop();
    }
  }

  async stop() {
    this.stopped = true;
    if (this.polling) await this.polling.catch(() => {});
  }

  async #pollLoop() {
    this.log.info('botapi.poll.start', { transport: this.id, username: this.username });
    while (!this.stopped) {
      try {
        const updates = await this.call('getUpdates', {
          offset: this.offset,
          timeout: 20,
          allowed_updates: ['message', 'edited_message'],
        });
        if (!updates.length) await sleep(250);
        for (const update of updates) {
          this.offset = Math.max(this.offset, update.update_id + 1);
          const raw = update.message || update.edited_message;
          if (raw) this.#dispatch(raw);
        }
      } catch (error) {
        if (this.stopped) break;
        this.log.error('botapi.poll.error', { transport: this.id, error: String(error.message || error) });
        await sleep(3000);
      }
    }
  }

  #dispatch(raw) {
    const msg = normalize(this.id, raw);
    if (!msg) return;
    try {
      this.onMessage(msg);
    } catch (error) {
      this.log.error('botapi.dispatch.error', { transport: this.id, error: String(error.message || error) });
    }
  }

  /** HTTP server hands a webhook body here. */
  async handleWebhook(body) {
    const raw = body.message || body.edited_message || body.channel_post;
    if (!raw) return;
    this.#dispatch(raw);
  }

  async send(chatId, text, opts = {}) {
    const parts = chunk(text);
    let last = null;
    for (let i = 0; i < parts.length; i += 1) {
      const payload = {
        chat_id: chatId,
        text: parts[i],
        disable_web_page_preview: true,
        allow_sending_without_reply: true,
      };
      if (i === 0 && opts.replyTo) payload.reply_parameters = { message_id: opts.replyTo, allow_sending_without_reply: true };
      last = await this.call('sendMessage', payload);
    }
    return { messageId: last ? last.message_id : null };
  }

  async call(method, body = {}) {
    const url = `${this.apiBase}/bot${this.token}/${method}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }));
    if (!json.ok) {
      const detail = String(json.description || `HTTP ${res.status}`).replace(this.token, '<token>');
      throw new Error(`${method} failed: ${json.error_code || res.status} ${detail}`);
    }
    return json.result;
  }
}

export function normalize(transportId, raw) {
  if (!raw || !raw.chat) return null;
  const from = raw.from || {};
  const chat = raw.chat;
  const name = [from.first_name, from.last_name].filter(Boolean).join(' ') || from.username || String(from.id || chat.id);
  const chatTitle = chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.username || String(chat.id);
  const hasContent = Boolean(
    raw.text != null || raw.caption != null || raw.photo || raw.document || raw.voice ||
    raw.audio || raw.video || raw.video_note || raw.sticker || raw.animation ||
    raw.contact || raw.location || raw.poll,
  );
  return {
    transportId,
    isService: !hasContent,
    chatId: chat.id,
    chatType: chat.type || 'unknown',
    chatTitle,
    fromId: from.id ?? null,
    fromName: name,
    fromIsBot: Boolean(from.is_bot),
    messageId: raw.message_id,
    replyToId: raw.reply_to_message ? raw.reply_to_message.message_id : null,
    replyToText: raw.reply_to_message ? (raw.reply_to_message.text ?? raw.reply_to_message.caption ?? null) : null,
    text: raw.text ?? raw.caption ?? '',
    date: raw.date ?? null,
  };
}
