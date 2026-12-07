import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isUsableClientId,
  mapAuthErrorToStructured,
  maskClientId,
  NativeOAuthError,
} from '../src/services/authErrors.ts';
import {
  formatNetworkFailureMessage,
  redactHeadersForDevLog,
  validateApiEndpointUrl,
} from '../src/config/envRules.ts';

test('Mobile Auth error mapping covers OAuth, Network, and Backend codes cleanly', () => {
  const apiUrl = 'https://api.example.org';

  assert.equal(isUsableClientId('your-web-client-id.apps.googleusercontent.com'), false);
  assert.equal(isUsableClientId('791536-abc.apps.googleusercontent.com'), true);
  assert.equal(maskClientId('791536-abcdefghijklmnopqrstuvwxyz.apps.googleusercontent.com').startsWith('...'), true);

  const oauth1 = mapAuthErrorToStructured(new NativeOAuthError('SNP-OAUTH-001', 'Missing config'), apiUrl);
  assert.equal(oauth1.errorCode, 'SNP-OAUTH-001');
  assert.equal(oauth1.canRetry, true);

  const oauth2 = mapAuthErrorToStructured(new NativeOAuthError('SNP-OAUTH-002', 'DEVELOPER_ERROR'), apiUrl);
  assert.equal(oauth2.errorCode, 'SNP-OAUTH-002');

  const oauth3 = mapAuthErrorToStructured(new NativeOAuthError('SNP-OAUTH-003', 'Cancelled'), apiUrl);
  assert.equal(oauth3.errorCode, 'SNP-OAUTH-003');

  const net1 = mapAuthErrorToStructured({ status: 0, errorCode: 'SNP-NET-001', message: 'Network fail' }, apiUrl);
  assert.equal(net1.errorCode, 'SNP-NET-001');
  assert.match(net1.whatHappened, /temporarily unavailable/i);
  assert.doesNotMatch(net1.why, /api\.example\.org/);

  const devNet1 = mapAuthErrorToStructured({ status: 0, errorCode: 'SNP-DEV-NET-001', message: 'Dev unreachable' }, apiUrl);
  assert.equal(devNet1.errorCode, 'SNP-DEV-NET-001');
  assert.match(devNet1.whatHappened, /cannot reach the local development server/i);

  const net2 = mapAuthErrorToStructured({ status: 0, errorCode: 'SNP-NET-002', message: 'Timeout' }, apiUrl);
  assert.equal(net2.errorCode, 'SNP-NET-002');

  const auth4 = mapAuthErrorToStructured(
    { status: 403, errorCode: 'SNP-AUTH-004', message: 'Inactive', requestId: 'REQ-1' },
    apiUrl
  );
  assert.equal(auth4.errorCode, 'SNP-AUTH-004');
  assert.equal(auth4.canRetry, false);
  assert.equal(auth4.requestId, 'REQ-1');

  const auth5 = mapAuthErrorToStructured(
    { status: 403, errorCode: 'SNP-AUTH-003', message: 'Only official work email accounts are allowed.' },
    apiUrl
  );
  assert.equal(auth5.errorCode, 'SNP-AUTH-005');
});

test('Environment URL guardrails block port 8081, block LAN/HTTP in PRODUCTION, and redact headers', () => {
  assert.equal(validateApiEndpointUrl('http://192.168.50.10:4000', 'DEV'), 'http://192.168.50.10:4000');
  assert.equal(validateApiEndpointUrl(undefined, 'DEV', true), 'http://10.0.2.2:4000');
  assert.throws(() => validateApiEndpointUrl('http://192.168.50.10:8081', 'DEV'), /8081/);
  assert.throws(() => validateApiEndpointUrl('http://192.168.50.10:4000', 'PRODUCTION'), /HTTPS/);
  assert.throws(() => validateApiEndpointUrl('https://192.168.50.10', 'PRODUCTION'), /local or LAN/);
  assert.equal(
    validateApiEndpointUrl('https://snapnpaygodreams.vercel.app/', 'PRODUCTION'),
    'https://snapnpaygodreams.vercel.app'
  );

  const masked = redactHeadersForDevLog({
    'Content-Type': 'application/json',
    Authorization: 'Bearer secret-jwt',
    Cookie: 'sid=abc',
  });
  assert.equal(masked.Authorization, '[REDACTED]');
  assert.equal(masked.Cookie, '[REDACTED]');
  assert.equal(masked['Content-Type'], 'application/json');

  const prodFail = formatNetworkFailureMessage('https://snapnpaygodreams.vercel.app', 'PRODUCTION');
  assert.doesNotMatch(prodFail.message, /vercel\.app|192\.168|8081|4000/);
  const devFail = formatNetworkFailureMessage('http://192.168.50.10:4000', 'DEV');
  assert.equal(devFail.errorCode, 'SNP-DEV-NET-001');
});
