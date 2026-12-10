import fs from 'node:fs';
import path from 'node:path';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

/**
 * Structured JSON logger. Writes one JSON object per line to stderr-style
 * console output and, when logFile is set, appends the same lines to a file.
 * Never pass secrets in `extra`: this logger does not redact.
 */
export function createLogger({ logFile = null, level = 'info' } = {}) {
  const min = LEVELS[level] ?? LEVELS.info;
  if (logFile) fs.mkdirSync(path.dirname(logFile), { recursive: true });

  const write = (lvl, msg, extra) => {
    if ((LEVELS[lvl] ?? 20) < min) return;
    const record = { ts: new Date().toISOString(), level: lvl, msg, ...(extra || {}) };
    const line = JSON.stringify(record);
    if (logFile) {
      try { fs.appendFileSync(logFile, line + '\n'); } catch { /* logging must never crash the hub */ }
    }
    if (lvl === 'error') console.error(line);
    else console.log(line);
  };

  return {
    debug: (m, e) => write('debug', m, e),
    info: (m, e) => write('info', m, e),
    warn: (m, e) => write('warn', m, e),
    error: (m, e) => write('error', m, e),
  };
}
