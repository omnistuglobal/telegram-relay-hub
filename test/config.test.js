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
  assert.throws(() => loadConfig(file), /transports\[1\]\.id "a" is already used by transports\[0\]; ids must be unique/);
});

test('rejects an unknown transport kind', () => {
  const file = writeConfig({ ...base, transports: [{ id: 'a', kind: 'carrier-pigeon' }] });
  assert.throws(() => loadConfig(file), /transports\[0\]\.kind "carrier-pigeon" is not supported/);
});

test('rejects a delivery transport that is not configured', () => {
  const file = writeConfig({ ...base, deliveryTransport: 'nope' });
  assert.throws(() => loadConfig(file), /deliveryTransport "nope" does not match any transports\[\]\.id/);
});

test('rejects a bot transport with no token reference', () => {
  const file = writeConfig({ ...base, transports: [{ id: 'a', kind: 'botapi' }] });
  assert.throws(() => loadConfig(file), /transports\[0\]\.token is required for kind "botapi"/);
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

test('errors name the exact field that is wrong', () => {
  const file = writeConfig({ ...base, transports: [...base.transports, { id: 'c', kind: 'replay', inbox: 'i.jsonl' }] });
  assert.throws(() => loadConfig(file), /transports\[1\]\.outbox is required for kind "replay"/);
  const missingChat = writeConfig({ transports: base.transports });
  assert.throws(() => loadConfig(missingChat), /controlChatId is required/);
});

test('limits default and are validated', () => {
  const config = loadConfig(writeConfig(base));
  assert.equal(config.limits.maxMessageChars, 4000);
  assert.equal(config.limits.perSourcePerMinute, 20);
  const bad = writeConfig({ ...base, limits: { maxMessageChars: 0 } });
  assert.throws(() => loadConfig(bad), /limits\.maxMessageChars must be a positive number/);
});

test('a broken secret reference names the transport and the field', async () => {
  const { createTransport } = await import('../src/transports/index.js');
  const log = { info() {}, warn() {}, error() {}, debug() {} };
  assert.throws(
    () => createTransport({ id: 'x', kind: 'botapi', token: 'env:NO_SUCH_VAR_XYZ' }, { log, at: 'transports[3]' }),
    /transports\[3\]\.token: secret env var NO_SUCH_VAR_XYZ is empty/,
  );
});

test('the MTProto transport refuses to start with one readable line naming what is missing', async () => {
  const { MtprotoTransport } = await import('../src/transports/mtproto.js');
  const log = { info() {}, warn() {}, error() {}, debug() {} };
  const transport = new MtprotoTransport({ id: 'me', log });
  await assert.rejects(() => transport.start(), (error) => {
    assert.match(error.message, /api_id and api_hash from my\.telegram\.org/);
    assert.match(error.message, /one login code that you type yourself/);
    assert.match(error.message, /chat ids this transport may read/);
    return true;
  });
});
