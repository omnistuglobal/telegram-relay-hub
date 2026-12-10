import fs from 'node:fs';

const KINDS = new Set(['botapi', 'replay', 'mtproto']);

function envConfig() {
  // Minimal config for ephemeral hosting (GitHub Actions, a free web service).
  if (!process.env.HUB_BOT_TOKEN) return null;
  return {
    controlChatId: process.env.CONTROL_CHAT_ID,
    deliveryTransport: 'hub',
    logLevel: process.env.LOG_LEVEL || 'info',
    logFile: process.env.LOG_FILE || null,
    storePath: process.env.STORE_PATH || './data/relays.json',
    transports: [
      {
        id: 'hub',
        kind: 'botapi',
        label: process.env.HUB_BOT_LABEL || 'Control bot',
        token: 'env:HUB_BOT_TOKEN',
        mode: process.env.HUB_BOT_MODE || 'poll',
      },
      ...(process.env.SECOND_BOT_TOKEN
        ? [{
            id: 'second',
            kind: 'botapi',
            label: process.env.SECOND_BOT_LABEL || 'Second bot',
            token: 'env:SECOND_BOT_TOKEN',
            mode: 'poll',
          }]
        : []),
    ],
    server: { enabled: Boolean(process.env.PORT), port: Number(process.env.PORT || 0) },
  };
}

export function loadConfig(configPath = process.env.CONFIG_PATH || './config.json') {
  let raw;
  if (fs.existsSync(configPath)) {
    raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } else {
    raw = envConfig();
    if (!raw) throw new Error(`no config: ${configPath} not found and HUB_BOT_TOKEN is not set`);
  }

  if (!raw.controlChatId) throw new Error('config.controlChatId is required (the chat that receives every relayed message)');
  if (!Array.isArray(raw.transports) || raw.transports.length === 0) throw new Error('config.transports must list at least one transport');

  const seen = new Set();
  for (const t of raw.transports) {
    if (!t.id) throw new Error('every transport needs an id');
    if (seen.has(t.id)) throw new Error(`duplicate transport id: ${t.id}`);
    if (!KINDS.has(t.kind)) throw new Error(`transport ${t.id}: unknown kind "${t.kind}" (expected ${[...KINDS].join(', ')})`);
    if (t.kind === 'botapi' && !t.token) throw new Error(`transport ${t.id}: botapi needs a token reference`);
    seen.add(t.id);
  }

  const delivery = raw.deliveryTransport || raw.transports[0].id;
  if (!seen.has(delivery)) throw new Error(`deliveryTransport "${delivery}" is not one of the configured transports`);

  return {
    ...raw,
    controlChatId: String(raw.controlChatId),
    deliveryTransport: delivery,
    storePath: raw.storePath || './data/relays.json',
    logLevel: raw.logLevel || 'info',
    logFile: raw.logFile || null,
    server: raw.server || { enabled: false },
  };
}
