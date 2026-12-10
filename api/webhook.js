import { buildHub, envFor } from '../src/serverless.js';
import { noteMessage } from '../src/activity.js';
import { buildHealth } from '../src/health.js';

export const runtime = 'nodejs';

const STARTED_AT = new Date().toISOString();

export default async function handler(req, res) {
  const id = String((req.query && req.query.id) || 'hub');

  // GET on the same path answers health from this very instance, so a message
  // handled here is visible in the health answer that follows it.
  if (req.method === 'GET') {
    res.setHeader('cache-control', 'no-store');
    res.status(200).json(await buildHealth(envFor(id).token, STARTED_AT));
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'POST only' });
    return;
  }

  const expected = envFor(id).secret;
  const given = req.headers['x-telegram-bot-api-secret-token'];
  if (!expected || given !== expected) {
    res.status(403).json({ ok: false, error: 'forbidden' });
    return;
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body || '{}');
    } catch {
      res.status(400).json({ ok: false, error: 'bad json' });
      return;
    }
  }
  body = body || {};

  const raw = body.message || body.edited_message;
  if (raw && raw.chat) noteMessage(raw.chat.id);

  try {
    const hub = await buildHub();
    const transport = hub.transports.get(id);
    if (!transport) {
      res.status(404).json({ ok: false, error: `no transport ${id}` });
      return;
    }
    await transport.handleWebhook(body);
    res.status(200).json({ ok: true });
  } catch (error) {
    res.status(500).json({ ok: false, error: String(error.message || error).slice(0, 200) });
  }
}
