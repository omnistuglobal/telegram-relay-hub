import fs from 'node:fs';

const KINDS = new Set(['botapi', 'replay', 'mtproto']);
const DEFAULT_LIMITS = { maxMessageChars: 4000, perSourcePerMinute: 20, perSourcePerHour: 200 };

function fail(message) {
  throw new Error(message);
}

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

/**
 * Every error names the field that is wrong, so a bad config entry is a one-line
 * fix rather than a hunt through the file.
 */
export function loadConfig(configPath = process.env.CONFIG_PATH || './config.json') {
  let raw;
  if (fs.existsSync(configPath)) {
    raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } else {
    raw = envConfig();
    if (!raw) fail(`no config: ${configPath} not found and HUB_BOT_TOKEN is not set`);
  }

  if (raw.controlChatId === undefined || raw.controlChatId === null || raw.controlChatId === '') {
    fail('controlChatId is required: put your own numeric Telegram id at the top of config.json');
  }
  if (!Number.isFinite(Number(raw.controlChatId))) {
    fail(`controlChatId must be a number, got "${raw.controlChatId}"`);
  }

  if (!Array.isArray(raw.transports) || raw.transports.length === 0) {
    fail('transports must list at least one transport, for example { "id": "hub", "kind": "botapi", "token": "env:HUB_BOT_TOKEN" }');
  }

  const seen = new Map();
  raw.transports.forEach((transport, index) => {
    const at = `transports[${index}]`;
    if (!transport || typeof transport !== 'object') fail(`${at} must be an object`);
    if (!transport.id) fail(`${at}.id is required (the short name used in /to <transport>)`);
    if (seen.has(transport.id)) fail(`${at}.id "${transport.id}" is already used by transports[${seen.get(transport.id)}]; ids must be unique`);
    seen.set(transport.id, index);
    if (!transport.kind) fail(`${at}.kind is required (botapi, replay or mtproto)`);
    if (!KINDS.has(transport.kind)) fail(`${at}.kind "${transport.kind}" is not supported; use botapi, replay or mtproto`);
    if (transport.kind === 'botapi') {
      if (!transport.token) fail(`${at}.token is required for kind "botapi": use "env:NAME" or "file:/path", never the token itself`);
      if (transport.mode && !['poll', 'webhook'].includes(transport.mode)) {
        fail(`${at}.mode "${transport.mode}" is not supported; use poll or webhook`);
      }
    }
    if (transport.kind === 'replay') {
      if (!transport.inbox) fail(`${at}.inbox is required for kind "replay" (the JSONL file it reads)`);
      if (!transport.outbox) fail(`${at}.outbox is required for kind "replay" (the JSONL file it writes)`);
    }
    if (transport.kind === 'mtproto' && !Array.isArray(transport.allowlist)) {
      fail(`${at}.allowlist must be a list of chat ids for kind "mtproto" (empty means the transport stays off)`);
    }
  });

  const delivery = raw.deliveryTransport || raw.transports[0].id;
  if (!seen.has(delivery)) {
    fail(`deliveryTransport "${delivery}" does not match any transports[].id (configured: ${[...seen.keys()].join(', ')})`);
  }

  if (raw.stateless && !(raw.refSecret || process.env.REF_SECRET)) {
    fail('stateless mode needs a refSecret (or the REF_SECRET env var) so reply refs can be signed');
  }

  const limits = { ...DEFAULT_LIMITS, ...(raw.limits || {}) };
  for (const key of Object.keys(DEFAULT_LIMITS)) {
    const value = Number(limits[key]);
    if (!Number.isFinite(value) || value <= 0) fail(`limits.${key} must be a positive number, got "${limits[key]}"`);
    limits[key] = value;
  }

  return {
    ...raw,
    controlChatId: String(raw.controlChatId),
    deliveryTransport: delivery,
    stateless: Boolean(raw.stateless),
    refSecret: raw.refSecret || process.env.REF_SECRET || null,
    limits,
    storePath: raw.storePath || './data/relays.json',
    logLevel: raw.logLevel || 'info',
    logFile: raw.logFile || null,
    server: raw.server || { enabled: false },
  };
}
