import crypto from 'node:crypto';

/**
 * Stateless reply refs.
 *
 * A relayed message carries a ref in its footer. The ref itself names the
 * transport and the chat it came from, signed so it cannot be forged by
 * forwarding a doctored message. That means a reply can be routed with no
 * database at all, which is what a serverless webhook needs: the reply arrives
 * in a different process than the message it answers.
 *
 * Layout: [1 byte transport index][8 bytes chat id, big endian][5 byte HMAC] -> base64url
 */
const MAC_BYTES = 5;

export function makeRef(secret, transportId, chatId, transportIds) {
  const index = transportIds.indexOf(transportId);
  if (index < 0 || index > 255) throw new Error(`transport ${transportId} is not in the transport list`);
  const body = Buffer.alloc(9);
  body.writeUInt8(index, 0);
  body.writeBigInt64BE(BigInt(chatId), 1);
  const mac = crypto.createHmac('sha256', secret).update(body).digest().subarray(0, MAC_BYTES);
  return Buffer.concat([body, mac]).toString('base64url');
}

export function parseRef(secret, ref, transportIds) {
  if (!ref || typeof ref !== 'string') return null;
  let raw;
  try {
    raw = Buffer.from(ref, 'base64url');
  } catch {
    return null;
  }
  if (raw.length !== 9 + MAC_BYTES) return null;
  const body = raw.subarray(0, 9);
  const mac = raw.subarray(9);
  const expected = crypto.createHmac('sha256', secret).update(body).digest().subarray(0, MAC_BYTES);
  if (mac.length !== expected.length || !crypto.timingSafeEqual(mac, expected)) return null;
  const transportId = transportIds[body.readUInt8(0)];
  if (!transportId) return null;
  return { transportId, chatId: Number(body.readBigInt64BE(1)), ref };
}

/** Pull the ref out of the footer line the hub writes under every relayed message. */
export function refFromFooter(text) {
  const match = String(text || '').match(/\/to\s+([A-Za-z0-9_-]{4,64})/);
  return match ? match[1] : null;
}
