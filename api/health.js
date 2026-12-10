import { buildHealth } from '../src/health.js';

export const runtime = 'nodejs';

const STARTED_AT = new Date().toISOString();

export default async function handler(req, res) {
  const token = process.env.HUB_BOT_TOKEN;
  res.setHeader('cache-control', 'no-store');
  if (!token) {
    res.status(500).json({ ok: false, error: 'HUB_BOT_TOKEN is not set' });
    return;
  }
  res.status(200).json(await buildHealth(token, STARTED_AT));
}
