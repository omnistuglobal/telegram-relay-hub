import { activity } from './activity.js';

let cache = { at: 0, body: null };

async function call(token, method) {
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`);
    return await response.json();
  } catch (error) {
    return { ok: false, description: String(error.message || error) };
  }
}

/**
 * Health payload. Bot identity and webhook state come from Telegram, so they are
 * durable facts. last_message_at can only come from the process that handled the
 * message, so it is labelled with its scope instead of pretending otherwise.
 */
export async function buildHealth(token, startedAt = null) {
  const now = Date.now();
  if (!cache.body || now - cache.at > 15000) {
    const [me, info] = await Promise.all([call(token, 'getMe'), call(token, 'getWebhookInfo')]);
    cache = { at: now, body: { me, info } };
  }
  const { me, info } = cache.body;
  return {
    ok: Boolean(me.ok) && Boolean(info.ok),
    bot_id: me.result ? me.result.id : null,
    bot_username: me.result ? me.result.username : null,
    webhook: {
      url: info.result ? info.result.url : null,
      pending_update_count: info.result ? info.result.pending_update_count : null,
      last_error_date: info.result ? info.result.last_error_date : null,
      last_error_message: info.result ? info.result.last_error_message : null,
    },
    last_message_at: activity.at,
    last_message_chat_id: activity.chatId,
    last_message_at_scope: 'this warm function instance only; Telegram exposes no durable delivery timestamp',
    instance_started_at: startedAt,
    now: new Date(now).toISOString(),
  };
}
