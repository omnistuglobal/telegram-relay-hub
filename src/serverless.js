import { BotApiTransport } from './transports/botapi.js';
import { Hub } from './hub.js';
import { RelayStore } from './store.js';
import { createLogger } from './logger.js';

/**
 * Builds the same Hub the poller runs, from env vars only.
 *
 * Transport ids are a fixed list so the position used inside a stateless ref
 * never shifts. Adding a bot is: set <ID>_BOT_TOKEN and <ID>_WEBHOOK_SECRET,
 * then point that bot's setWebhook at /api/webhook?id=<ID>. No code change.
 */
export const TRANSPORT_IDS = ['hub', 'second'];

const log = createLogger({ level: process.env.LOG_LEVEL || 'info' });

export function envFor(id) {
  const prefix = id.toUpperCase();
  return {
    id,
    token: process.env[`${prefix}_BOT_TOKEN`] || null,
    secret: process.env[`${prefix}_WEBHOOK_SECRET`] || (id === 'hub' ? process.env.WEBHOOK_SECRET : null) || null,
    label: process.env[`${prefix}_BOT_LABEL`] || (id === 'hub' ? 'Control bot' : id),
  };
}

let ready = null;

export function buildHub() {
  if (ready) return ready;
  ready = (async () => {
    const transports = new Map();
    for (const id of TRANSPORT_IDS) {
      const env = envFor(id);
      if (!env.token) continue;
      transports.set(id, new BotApiTransport({ id, label: env.label, mode: 'webhook', token: env.token, log }));
    }
    if (!transports.size) throw new Error('no bot token in the environment (expected HUB_BOT_TOKEN)');
    const config = {
      controlChatId: String(process.env.CONTROL_CHAT_ID || ''),
      deliveryTransport: 'hub',
      stateless: true,
      refSecret: process.env.REF_SECRET,
      limits: {
        maxMessageChars: Number(process.env.MAX_MESSAGE_CHARS || 4000),
        perSourcePerMinute: Number(process.env.PER_SOURCE_PER_MINUTE || 20),
        perSourcePerHour: Number(process.env.PER_SOURCE_PER_HOUR || 200),
      },
    };
    const hub = new Hub({ config, transports, store: new RelayStore('/tmp/relays.json'), log });
    await hub.start();
    return hub;
  })();
  return ready;
}
