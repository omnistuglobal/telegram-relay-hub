/**
 * User-account transport (Telegram MTProto, a real account rather than a bot).
 *
 * Deliberately not wired to a live session. Running as a person's own account is
 * a different authority level from a bot token: it can read and send in every
 * chat that account is in, and Telegram applies spam limits and number bans to
 * it. Turning it on is the account owner's decision, made once, with the scope
 * written down.
 *
 * The class satisfies the transport interface so a config entry with kind
 * "mtproto" fails loudly with one readable line instead of doing nothing.
 */
const NEEDED = 'Cannot start yet. Send api_id and api_hash from my.telegram.org, one login code that you type yourself, '
  + 'and the chat ids this transport may read, then add them to this transport in config.json.';

export class MtprotoTransport {
  constructor({ id, label, apiId, apiHash, session, allowlist = [], log }) {
    this.id = id;
    this.kind = 'mtproto';
    this.label = label || id;
    this.apiId = apiId;
    this.apiHash = apiHash;
    this.session = session;
    this.allowlist = allowlist;
    this.log = log;
    this.ready = false;
  }

  get address() {
    return 'mtproto (not enabled)';
  }

  async start() {
    this.log.warn('mtproto.not_configured', { transport: this.id, missing: this.#missing() });
    throw new Error(`transport ${this.id}: ${NEEDED}`);
  }

  async stop() {}

  async send() {
    throw new Error(`transport ${this.id}: ${NEEDED}`);
  }

  #missing() {
    const missing = [];
    if (!this.apiId) missing.push('api_id');
    if (!this.apiHash) missing.push('api_hash');
    if (!this.session) missing.push('session');
    if (!this.allowlist || this.allowlist.length === 0) missing.push('allowlist');
    return missing;
  }
}
