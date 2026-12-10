import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { loadConfig } from '../src/config.js';
import { resolveSecret, maskSecret } from '../src/secrets.js';

function writeConfig(body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-'));
  const file = path.join(dir, 'config.json');
  fs.writeFileSync(file, JSON.stringify(body));
  return file;
}

const base = {
  controlChatId: 123,
  deliveryTransport: 'a',
  transports: [{ id: 'a', kind: 'botapi', token: 'env:TOKEN_A' }],
};

test('accepts a minimal config and normalises ids to strings', () => {
  const config = loadConfig(writeConfig(base));
  assert.equal(config.controlChatId, '123');
  assert.equal(config.deliveryTransport, 'a');
});

test('rejects duplicate transport ids', () => {
  const file = writeConfig({ ...base, transports: [...base.transports, { id: 'a', kind: 'replay', inbox: 'x', outbox: 'y' }] });
  assert.throws(() => loadConfig(file), /duplicate transport id/);
});

test('rejects an unknown transport kind', () => {
  const file = writeConfig({ ...base, transports: [{ id: 'a', kind: 'carrier-pigeon' }] });
  assert.throws(() => loadConfig(file), /unknown kind/);
});

test('rejects a delivery transport that is not configured', () => {
  const file = writeConfig({ ...base, deliveryTransport: 'nope' });
  assert.throws(() => loadConfig(file), /not one of the configured transports/);
});

test('rejects a bot transport with no token reference', () => {
  const file = writeConfig({ ...base, transports: [{ id: 'a', kind: 'botapi' }] });
  assert.throws(() => loadConfig(file), /needs a token reference/);
});

test('adds a second transport with no code change', () => {
  const file = writeConfig({
    ...base,
    transports: [
      ...base.transports,
      { id: 'b', kind: 'botapi', token: 'env:TOKEN_B' },
      { id: 'c', kind: 'replay', inbox: 'i.jsonl', outbox: 'o.jsonl' },
    ],
  });
  const config = loadConfig(file);
  assert.deepEqual(config.transports.map((t) => t.id), ['a', 'b', 'c']);
});

test('resolves env and file secret references and masks tokens', () => {
  process.env.HUB_TEST_SECRET = '123456:abcdefghijklmnop';
  assert.equal(resolveSecret('env:HUB_TEST_SECRET'), '123456:abcdefghijklmnop');
  assert.equal(maskSecret('123456:abcdefghijklmnop'), '123456:****mnop');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sec-'));
  const file = path.join(dir, 'token');
  fs.writeFileSync(file, '999:zzzzzzzz\n');
  assert.equal(resolveSecret(`file:${file}`), '999:zzzzzzzz');
  assert.throws(() => resolveSecret('plainvalue'), /unsupported secret reference/);
});
