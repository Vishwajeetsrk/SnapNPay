import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeBase64Payload } from '../src/utils/base64.ts';

const SAMPLE_BYTES = Buffer.from('SnapNPay-Receipt-Payload').toString('base64');

test('normalizeBase64Payload handles JPEG, PNG, WebP, PDF, raw, single-prefixed, and double-prefixed payloads', () => {
  const jpeg = normalizeBase64Payload(`data:image/jpeg;base64,${SAMPLE_BYTES}`, 'image/jpeg');
  assert.equal(jpeg.mimeType, 'image/jpeg');
  assert.equal(jpeg.rawBase64, SAMPLE_BYTES);

  const png = normalizeBase64Payload(`data:image/png;base64,${SAMPLE_BYTES}`, 'image/png');
  assert.equal(png.mimeType, 'image/png');
  assert.equal(png.rawBase64, SAMPLE_BYTES);

  const webp = normalizeBase64Payload(`data:image/webp;base64,${SAMPLE_BYTES}`, 'image/webp');
  assert.equal(webp.mimeType, 'image/webp');
  assert.equal(webp.rawBase64, SAMPLE_BYTES);

  const pdf = normalizeBase64Payload(`data:application/pdf;base64,${SAMPLE_BYTES}`, 'application/pdf');
  assert.equal(pdf.mimeType, 'application/pdf');
  assert.equal(pdf.rawBase64, SAMPLE_BYTES);

  const doublePrefixed = normalizeBase64Payload(
    `data:image/jpeg;base64,data:image/jpeg;base64,${SAMPLE_BYTES}`,
    'image/jpeg'
  );
  assert.equal(doublePrefixed.mimeType, 'image/jpeg');
  assert.equal(doublePrefixed.rawBase64, SAMPLE_BYTES);

  const raw = normalizeBase64Payload(SAMPLE_BYTES, 'image/png');
  assert.equal(raw.mimeType, 'image/png');
  assert.equal(raw.rawBase64, SAMPLE_BYTES);
});

test('normalizeBase64Payload rejects empty and invalid Base64 inputs', () => {
  assert.throws(() => normalizeBase64Payload('', 'image/jpeg'), /empty/i);
  assert.throws(() => normalizeBase64Payload('data:image/jpeg;base64,', 'image/jpeg'), /empty/i);
  assert.throws(() => normalizeBase64Payload('not!valid@base64#', 'image/jpeg'), /not valid Base64/i);
});
