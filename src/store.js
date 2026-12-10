import fs from 'node:fs';
import path from 'node:path';

const ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';

export function newRef(length = 5) {
  let out = '';
  for (let i = 0; i < length; i += 1) out += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return out;
}

/**
 * Maps each relayed message that the hub posted into the control chat back to
 * the chat and transport it came from. File-backed so a restart does not lose
 * the links; pruned by age and size.
 */
export class RelayStore {
  constructor(file, { ttlMs = 7 * 864e5, max = 2000 } = {}) {
    this.file = file;
    this.ttlMs = ttlMs;
    this.max = max;
    this.data = { byControl: {} };
    this.load();
  }

  load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (parsed && typeof parsed === 'object' && parsed.byControl) this.data = parsed;
    } catch {
      this.data = { byControl: {} };
    }
    return this;
  }

  save() {
    if (this.readOnly) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data));
      fs.renameSync(tmp, this.file);
    } catch {
      // A serverless host may give us a read-only filesystem. Links then live in
      // memory only, which is exactly why stateless refs exist.
      this.readOnly = true;
    }
  }

  add(entry) {
    const record = { createdAt: new Date().toISOString(), ...entry };
    this.data.byControl[String(record.controlMessageId)] = record;
    this.prune();
    this.save();
    return record;
  }

  byControlId(controlMessageId) {
    return this.data.byControl[String(controlMessageId)] || null;
  }

  byRef(ref) {
    const wanted = String(ref || '').replace(/^#/, '').toLowerCase();
    if (!wanted) return null;
    for (const record of Object.values(this.data.byControl)) {
      if (record.ref === wanted) return record;
    }
    return null;
  }

  /** Most recent relayed chat seen on a given transport (for `/to <transport> <text>`). */
  latestForTransport(transportId) {
    let best = null;
    for (const record of Object.values(this.data.byControl)) {
      if (record.transportId !== transportId) continue;
      if (!best || record.createdAt > best.createdAt) best = record;
    }
    return best;
  }

  list(limit = 20) {
    return Object.values(this.data.byControl)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .slice(0, limit);
  }

  prune() {
    const now = Date.now();
    const entries = Object.entries(this.data.byControl);
    for (const [key, record] of entries) {
      if (now - Date.parse(record.createdAt) > this.ttlMs) delete this.data.byControl[key];
    }
    const remaining = Object.entries(this.data.byControl);
    if (remaining.length > this.max) {
      remaining
        .sort((a, b) => (a[1].createdAt < b[1].createdAt ? -1 : 1))
        .slice(0, remaining.length - this.max)
        .forEach(([key]) => delete this.data.byControl[key]);
    }
  }
}
