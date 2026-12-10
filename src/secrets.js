import fs from 'node:fs';

/**
 * Secrets are never stored in the repo or in config.json. config.json holds a
 * reference and the value is resolved at start-up:
 *   env:NAME        read process.env.NAME
 *   file:/path      read the first line of a 0600 file (vault-injected)
 *   inline:VALUE    literal (only for throwaway test tokens)
 */
export function resolveSecret(ref) {
  if (!ref || typeof ref !== 'string') throw new Error('missing secret reference');
  if (ref.startsWith('env:')) {
    const name = ref.slice(4);
    const value = process.env[name];
    if (!value) throw new Error(`secret env var ${name} is empty`);
    return value.trim();
  }
  if (ref.startsWith('file:')) {
    const file = ref.slice(5);
    const value = fs.readFileSync(file, 'utf8').split('\n')[0].trim();
    if (!value) throw new Error(`secret file ${file} is empty`);
    return value;
  }
  if (ref.startsWith('inline:')) return ref.slice(7).trim();
  throw new Error(`unsupported secret reference (expected env:/file:/inline:): ${ref.slice(0, 10)}...`);
}

/** Show enough of a token to identify it, never enough to use it. */
export function maskSecret(value) {
  if (!value) return '';
  const [head, tail] = String(value).split(':');
  if (tail) return `${head}:****${tail.slice(-4)}`;
  return `****${String(value).slice(-4)}`;
}
