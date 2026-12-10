import { loadConfig } from './config.js';
import { createLogger } from './logger.js';
import { RelayStore } from './store.js';
import { Hub } from './hub.js';
import { createTransport } from './transports/index.js';
import { startServer } from './server.js';

const config = loadConfig();
const log = createLogger({ logFile: process.env.LOG_FILE || config.logFile, level: process.env.LOG_LEVEL || config.logLevel });
const store = new RelayStore(process.env.STORE_PATH || config.storePath);

const transports = new Map();
config.transports.forEach((transportConfig, index) => {
  transports.set(transportConfig.id, createTransport(transportConfig, { log, at: `transports[${index}]` }));
});

const hub = new Hub({ config, transports, store, log });
let server = null;

const shutdown = async (reason) => {
  log.info('hub.shutdown', { reason });
  if (server) server.close();
  await hub.stop();
  process.exit(0);
};

process.on('SIGINT', () => shutdown('sigint'));
process.on('SIGTERM', () => shutdown('sigterm'));

const maxRuntime = Number(process.env.MAX_RUNTIME_SECONDS || config.maxRuntimeSeconds || 0);
if (maxRuntime > 0) {
  setTimeout(() => shutdown('max-runtime'), maxRuntime * 1000).unref();
  log.info('hub.max_runtime', { seconds: maxRuntime });
}

await hub.start();

if (config.server?.enabled || process.env.PORT) {
  server = startServer({ hub, config, log });
}
