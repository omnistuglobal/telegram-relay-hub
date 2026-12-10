import { resolveSecret } from '../secrets.js';
import { BotApiTransport } from './botapi.js';
import { ReplayTransport } from './replay.js';
import { MtprotoTransport } from './mtproto.js';

function secret(ref, at) {
  try {
    return resolveSecret(ref);
  } catch (error) {
    throw new Error(`${at}: ${error.message}`);
  }
}

/** The only place transport kinds are listed. Adding a bot or a replay feed is config-only. */
export function createTransport(cfg, { log, at = `transport ${cfg.id}` }) {
  switch (cfg.kind) {
    case 'botapi':
      return new BotApiTransport({
        id: cfg.id,
        label: cfg.label,
        mode: cfg.mode || 'poll',
        apiBase: cfg.apiBase,
        webhookSecret: cfg.webhookSecret,
        token: secret(cfg.token, `${at}.token`),
        log,
      });
    case 'replay':
      return new ReplayTransport({ id: cfg.id, label: cfg.label, inbox: cfg.inbox, outbox: cfg.outbox, log });
    case 'mtproto':
      return new MtprotoTransport({
        id: cfg.id,
        label: cfg.label,
        apiId: cfg.apiId ? secret(cfg.apiId, `${at}.apiId`) : null,
        apiHash: cfg.apiHash ? secret(cfg.apiHash, `${at}.apiHash`) : null,
        session: cfg.session ? secret(cfg.session, `${at}.session`) : null,
        allowlist: cfg.allowlist || [],
        log,
      });
    default:
      throw new Error(`unknown transport kind: ${cfg.kind}`);
  }
}
