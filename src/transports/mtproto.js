/**
 * User-account transport (Telegram MTProto, i.e. a real account rather than a bot).
 *
 * Deliberately not wired to a live session yet. Running as a person's own
 * account is a different authority level from a bot token: it can read and send
 * in every chat that account is in, and Telegram applies spam limits and
 * number bans to it. Turning it on is a decision for the account owner, made
 * once, with the exact scope written down.
 *
 * What it will need when switched on (see README "Adding an MTProto account"):
 *   api_id / api_hash  from my.telegram.org
 *   session            created once with a login code the owner types
 *   allowlist          chat ids this transport may read, so the hub cannot
 *                      quietly become a mirror of someone's whole inbox
 *
 * The class already satisfies the transport interface, so a config entry with
 * kind "mtproto" fails loudly instead of silently doing nothing.
 */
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
    throw new Error(
      `transport ${this.id}: the MTProto user-account transport is not enabled in this build. ` +
      'It needs api_id/api_hash from my.telegram.org, a one-time login code, and an explicit chat allowlist. ' +
      'Bot transports work today; see README "Adding an MTProto account".',
    );
  }

  async stop() {}

  async send() {
    throw new Error(`transport ${this.id}: MTProto transport is not enabled`);
  }
}
