import assert from 'node:assert/strict';
import test from 'node:test';
import { readerOrigin } from '../src/reader-config.js';

test('reader configuration supports own hosting and local development', () => {
  assert.equal(readerOrigin(' https://reader.example/ ', { required: true }), 'https://reader.example');
  assert.equal(readerOrigin('http://localhost:5174'), 'http://localhost:5174');
  assert.equal(readerOrigin(''), '');
});

test('publishing rejects missing, local, ChatGPT-hosted and malformed readers', () => {
  for (const value of ['', 'http://localhost:5174', 'https://example.chatgpt.site',
    'https://chatgpt.site', 'http://reader.example', 'https://user:pass@reader.example',
    'https://reader.example/api', 'https://reader.example/?token=secret', 'not a URL']) {
    assert.throws(() => readerOrigin(value, { required: true }), undefined, value);
  }
});
