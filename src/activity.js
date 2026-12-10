/**
 * Last-message bookkeeping for the health route.
 *
 * Scope is one warm function instance. Telegram exposes no durable "last
 * delivery" timestamp, so this is reported as what it is rather than dressed up
 * as a durable fact. The authoritative liveness signal is webhook
 * pending_update_count and last_error_date from Telegram itself.
 */
export const activity = { at: null, chatId: null };

export function noteMessage(chatId) {
  activity.at = new Date().toISOString();
  activity.chatId = chatId ?? null;
}
