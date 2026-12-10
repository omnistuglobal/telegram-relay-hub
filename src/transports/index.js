import { resolveSecret } from '../secrets.js';
import { BotApiTransport } from './botapi.js';
import { ReplayTransport } from './replay.js';
import { MtprotoTransport } from './mtproto.js';

/** The only place transport kinds are listed. Adding a bot or a replay feed is config-only. */
export function createTransport(cfg, { log }) {
  switch (cfg.kind) {
    case 'botapi':
      return new BotApiTransport({
        id: cfg.id,
        label: cfg.label,
        mode: cfg.mode || 'poll',
        apiBase: cfg.apiBase,
        webhookSecret: cfg.webhookSecret,
        token: resolveSecret(cfg.token),
        log,
      });
    case 'replay':
      return new ReplayTransport({ id: cfg.id, label: cfg.label, inbox: cfg.inbox, outbox: cfg.outbox, log });
    case 'mtproto':
      return new MtprotoTransport({
        id: cfg.id,
        label: cfg.label,
        apiId: cfg.apiId ? resolveSecret(cfg.apiId) : null,
        apiHash: cfg.apiHash ? resolveSecret(cfg.apiHash) : null,
        session: cfg.session ? resolveSecret(cfg.session) : null,
        allowlist: cfg.allowlist || [],
        log,
      });
    default:
      throw new Error(`unknown transport kind: ${cfg.kind}`);
  }
}
