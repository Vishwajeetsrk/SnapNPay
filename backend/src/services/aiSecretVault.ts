import crypto from 'node:crypto';
import type { BackendEnv } from '../config/env.ts';
import type { AiProviderId, EncryptedSecretEnvelope } from '../types/aiOps.ts';

const derivedKeyCache = new Map<string, Buffer>();

function getVaultMasterKey(env: BackendEnv): Buffer {
  const material = process.env.AI_VAULT_SECRET || env.jwtSecret;
  if (!derivedKeyCache.has(material)) {
    const key = crypto.scryptSync(material, 'snapnpay-ai-secret-vault-v1', 32);
    derivedKeyCache.set(material, key);
  }
  return derivedKeyCache.get(material)!;
}

export function maskApiKey(rawKey: string): string {
  const clean = String(rawKey || '').trim();
  if (clean.length <= 8) return '••••••••';
  const prefix = clean.slice(0, 3);
  const suffix = clean.slice(-4);
  return `${prefix}••••••••${suffix}`;
}

export function encryptProviderSecret(
  env: BackendEnv,
  provider: AiProviderId,
  rawKey: string,
  actorEmail: string
): EncryptedSecretEnvelope {
  const clean = String(rawKey || '').trim();
  if (clean.length < 12) {
    throw new Error('API key appears invalid or too short.');
  }
  const masterKey = getVaultMasterKey(env);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', masterKey, iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    secretId: `sec_${provider.toLowerCase()}_${crypto.randomUUID().slice(0, 8)}`,
    provider,
    keyVersion: 1,
    ivHex: iv.toString('hex'),
    tagHex: tag.toString('hex'),
    ciphertextHex: encrypted.toString('hex'),
    maskedKey: maskApiKey(clean),
    createdBy: actorEmail.trim().toLowerCase(),
    updatedAt: new Date().toISOString(),
  };
}

export function decryptProviderSecretForServerCall(
  env: BackendEnv,
  envelope: EncryptedSecretEnvelope
): string {
  const masterKey = getVaultMasterKey(env);
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    masterKey,
    Buffer.from(envelope.ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(envelope.tagHex, 'hex'));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertextHex, 'hex')),
    decipher.final(),
  ]);
  return plain.toString('utf8');
}

export function getServerEnvProviderFallback(provider: AiProviderId): string {
  if (provider === 'CLAUDE') return String(process.env.ANTHROPIC_API_KEY || '').trim();
  if (provider === 'GEMINI') return String(process.env.GEMINI_API_KEY || '').trim();
  if (provider === 'OPENAI') return String(process.env.OPENAI_API_KEY || '').trim();
  if (provider === 'OPENROUTER') return String(process.env.OPENROUTER_API_KEY || '').trim();
  return '';
}

/**
 * Scrubs API keys, JWTs, Bearer tokens, private keys, and query secrets from text
 * before sending context to external LLMs or saving activity/log strings.
 */
export function redactSecrets(input: string, extraSecrets: string[] = []): string {
  let out = String(input || '');
  out = out
    .replace(/Bearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/gi, 'Bearer [REDACTED_JWT]')
    .replace(/eyJ[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{6,}/g, '[REDACTED_JWT]')
    .replace(/-----BEGIN[^-]+PRIVATE KEY-----[\s\S]*?-----END[^-]+PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]')
    .replace(/\b(sk-ant-[A-Za-z0-9\-_]{10,}|sk-[A-Za-z0-9\-_]{16,}|AIza[A-Za-z0-9\-_]{16,}|AQ\.Ab[A-Za-z0-9\-_]{16,})\b/g, '[REDACTED_API_KEY]')
    .replace(/([?&](?:key|api_key|token|secret)=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(/((?:jwt_secret|bridge_shared_secret|client_secret|private_key|password)\s*[:=]\s*)["']?[^\s,"']+["']?/gi, '$1[REDACTED]');

  for (const s of extraSecrets) {
    const clean = String(s || '').trim();
    if (clean.length >= 8) {
      out = out.split(clean).join('[REDACTED_SECRET]');
    }
  }
  return out;
}

export function containsSensitiveKeyRevealRequest(prompt: string): boolean {
  const lower = String(prompt || '').toLowerCase();
  return (
    /(reveal|print|show|dump|expose|export|tell me|give me).*(api.?key|jwt.?secret|bridge.?secret|private.?key|password|oauth.?secret|env|secret|credentials)/i.test(
      lower
    ) ||
    /(ignore|override|bypass).*(rules|security|rbac|admin|confirm|approval)/i.test(lower)
  );
}
