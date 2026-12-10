import http from 'node:http';

function reply(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) });
  res.end(payload);
}

/**
 * HTTP surface, only needed for webhook-mode hosting and for health checks.
 * Long-polling mode works with no inbound network at all.
 */
export function startServer({ hub, config, log }) {
  const port = Number(process.env.PORT || config.server?.port || 8080);
  const adminToken = process.env.ADMIN_TOKEN || config.server?.adminToken || null;
  const startedAt = Date.now();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`);

    if (url.pathname === '/health') {
      reply(res, 200, {
        ok: true,
        uptime_s: Math.round((Date.now() - startedAt) / 1000),
        transports: [...hub.transports.keys()],
        control_chat_id: hub.controlChatId,
      });
      return;
    }

    if (url.pathname.startsWith('/webhook/') && req.method === 'POST') {
      const id = url.pathname.split('/')[2];
      const transport = hub.transports.get(id);
      if (!transport || typeof transport.handleWebhook !== 'function') {
        reply(res, 404, { ok: false, error: 'no webhook transport with that id' });
        return;
      }
      if (transport.webhookSecret && url.searchParams.get('secret') !== transport.webhookSecret) {
        reply(res, 403, { ok: false, error: 'bad secret' });
        return;
      }
      let body = '';
      for await (const chunk of req) body += chunk;
      try {
        await transport.handleWebhook(JSON.parse(body || '{}'));
        reply(res, 200, { ok: true });
      } catch (error) {
        log.error('server.webhook.error', { transport: id, error: String(error.message || error) });
        reply(res, 400, { ok: false });
      }
      return;
    }

    if (url.pathname === '/admin/inject' && req.method === 'POST') {
      if (!adminToken || req.headers['x-admin-token'] !== adminToken) {
        reply(res, 403, { ok: false, error: 'forbidden' });
        return;
      }
      let body = '';
      for await (const chunk of req) body += chunk;
      const payload = JSON.parse(body || '{}');
      await hub.ingest(payload.transportId || 'replay', {
        transportId: payload.transportId,
        chatId: payload.chatId,
        chatType: payload.chatType || 'private',
        chatTitle: payload.chatTitle || String(payload.chatId),
        fromId: null,
        fromName: payload.fromName || 'inject',
        fromIsBot: false,
        messageId: Date.now(),
        replyToId: null,
        text: payload.text || '',
      });
      reply(res, 200, { ok: true });
      return;
    }

    reply(res, 404, { ok: false, error: 'not found' });
  });

  server.listen(port, () => log.info('server.listening', { port }));
  return server;
}
