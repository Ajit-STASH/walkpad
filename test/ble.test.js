import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeError, uuid } from '../ble.js';

test('describeError handles bare values Bluefy throws', () => {
  assert.equal(describeError(2), 'number 2');
  assert.equal(describeError(undefined), 'undefined');
  const e = new Error('boom'); e.name = 'NetworkError';
  assert.equal(describeError(e), 'NetworkError boom');
  assert.equal(describeError({}), '{}');
});

test('uuid expands 16-bit ids', () => {
  assert.equal(uuid(0xfba0), '0000fba0-0000-1000-8000-00805f9b34fb');
  assert.equal(uuid(0xff01), '0000ff01-0000-1000-8000-00805f9b34fb');
});
