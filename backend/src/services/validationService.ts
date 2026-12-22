import { emailSchema, expenseCreateSchema } from '../schemas/apiSchemas.ts';
import type { OrganizationBranding } from '../types/domain.ts';

export class ValidationError extends Error {
  readonly code = 'SNP-VALID-001';
  readonly status = 400;
  readonly details: string[];

  constructor(message: string, details: string[] = []) {
    super(message);
    this.details = details;
  }
}

export function validateEmail(email: unknown): string {
  const res = emailSchema.safeParse(email);
  if (!res.success) {
    throw new ValidationError(res.error.issues[0]?.message || 'A valid email address is required.');
  }
  return res.data;
}

function splitMultiValues(raw: string): string[] {
  const parts: string[] = [];
  let buf = '';
  let depth = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (ch === ',' && depth === 0) {
      const t = buf.trim();
      if (t) parts.push(t);
      buf = '';
    } else {
      buf += ch;
    }
  }
  const last = buf.trim();
  if (last) parts.push(last);
  return parts;
}

function hasAllowedSelections(raw: string, allowedSet: Set<string>, allowMulti: boolean): boolean {
  const clean = raw.trim();
  if (!clean) return true;
  const lower = clean.toLowerCase();
  if (allowedSet.has(lower)) return true;
  if (!allowMulti) {
    let prefixMatch = 0;
    for (const opt of allowedSet) {
      if (opt.startsWith(`${lower} (`)) prefixMatch++;
    }
    return prefixMatch === 1;
  }
  const parts = splitMultiValues(clean);
  if (!parts.length) return false;
  return parts.every((p) => {
    const pl = p.toLowerCase();
    if (allowedSet.has(pl)) return true;
    let pm = 0;
    for (const opt of allowedSet) {
      if (opt.startsWith(`${pl} (`)) pm++;
    }
    return pm === 1;
  });
}

export function validateExpensePayload(
  input: Record<string, unknown>,
  activeLists: Map<string, Set<string>>,
  branding?: OrganizationBranding
) {
  const parsed = expenseCreateSchema.safeParse(input);
  const errors: string[] = parsed.success ? [] : parsed.error.issues.map((i) => i.message);

  if (parsed.success) {
    const maxAmt = branding?.maxAmountInr || 100000;
    if (parsed.data.enteredAmount > maxAmt) {
      errors.push(`enteredAmount cannot exceed ${maxAmt}.`);
    }
    if (branding && !branding.allowFutureDates) {
      const todayIst = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
      if (parsed.data.expenseDate > todayIst) {
        errors.push('Expense date cannot be in the future.');
      }
    }
    if (
      activeLists.has('type of expense') &&
      !hasAllowedSelections(parsed.data.expenseType, activeLists.get('type of expense')!, true)
    ) {
      errors.push(`Unsupported Type of Expense "${parsed.data.expenseType}".`);
    }
    if (
      activeLists.has('location') &&
      !hasAllowedSelections(parsed.data.location, activeLists.get('location')!, true)
    ) {
      errors.push(`Unsupported Location "${parsed.data.location}".`);
    }
    if (
      parsed.data.cciName &&
      activeLists.has('cci name') &&
      !hasAllowedSelections(parsed.data.cciName, activeLists.get('cci name')!, true)
    ) {
      errors.push(`Unsupported CCI Name "${parsed.data.cciName}".`);
    }
    if (parsed.data.modeOfTransport) {
      const allowedTransportSet = activeLists.get('mode of transport') || new Set(['app-based', 'local', 'scooter']);
      if (!hasAllowedSelections(parsed.data.modeOfTransport, allowedTransportSet, true)) {
        errors.push(`Unsupported Mode of Transport "${parsed.data.modeOfTransport}".`);
      }
    }
    if (branding?.requireCciForTravel && /intercity|intracity|travel/i.test(parsed.data.expenseType) && !parsed.data.cciName) {
      errors.push('CCI Name is required for travel expenses.');
    }
    if (branding?.requireProjectAdmin && !parsed.data.projectAdmin) {
      errors.push('Project / Admin is required.');
    }
  }

  if (errors.length || !parsed.success) {
    throw new ValidationError(errors.join(' '), errors);
  }

  return parsed.data;
}

export function sanitizeUploadFilename(filename: string): string {
  const base = String(filename || '')
    .replace(/\\/g, '/')
    .split('/')
    .pop() || '';
  const cleaned = base
    .replace(/\.\.+/g, '.')
    .replace(/[\x00-\x1f<>:"|?*]/g, '_')
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    throw new ValidationError('Invalid upload filename.');
  }
  const lower = cleaned.toLowerCase();
  if (/\.(html?|xhtml|svg|xml|js|mjs|cjs|exe|bat|cmd|ps1|sh|php|py|dll|apk|jar|vbs|scr)$/i.test(lower)) {
    throw new ValidationError('Executable, archive/script, or HTML/SVG file types are not permitted.');
  }
  return cleaned;
}

export function validateUploadedFile(
  filename: string,
  mimeType: string,
  base64Content: string,
  branding: OrganizationBranding
): { buffer: Buffer; mimeType: string; fileSize: number; safeFilename: string } {
  const safeFilename = sanitizeUploadFilename(filename);
  const rawMime = String(mimeType || '').trim().toLowerCase();
  const cleanMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const supported = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
    ...branding.allowedMimeTypes.map((m) => m.toLowerCase()),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ]);
  if (!supported.has(cleanMime)) {
    throw new ValidationError(`Unsupported file type "${mimeType}".`);
  }
  const cleanB64 = String(base64Content || '').replace(/^data:[^;]+;base64,/, '');
  const buffer = Buffer.from(cleanB64, 'base64');
  if (!buffer.length) {
    throw new ValidationError(`Empty file "${safeFilename}".`);
  }
  const isPdf = cleanMime === 'application/pdf';
  const defaultLimitMb = isPdf ? 15 : 10;
  const configuredMb = Number(branding.maxFileMb || 0);
  const effectiveMaxMb = Math.max(defaultLimitMb, configuredMb);
  const maxBytes = effectiveMaxMb * 1024 * 1024;
  if (buffer.length > maxBytes) {
    throw new ValidationError('File is too large. Maximum allowed size is 10 MB for images and 15 MB for PDFs.');
  }

  const headHex = buffer.subarray(0, 12).toString('hex').toLowerCase();
  const headAscii = buffer.subarray(0, 5).toString('ascii');
  if (cleanMime === 'application/pdf' && headAscii !== '%PDF-') {
    throw new ValidationError('File content does not match PDF signature.');
  }
  if (cleanMime === 'image/png' && !headHex.startsWith('89504e47')) {
    throw new ValidationError('File content does not match PNG signature.');
  }
  if (cleanMime === 'image/jpeg' && !headHex.startsWith('ffd8ff')) {
    throw new ValidationError('File content does not match JPEG signature.');
  }
  if (cleanMime === 'image/webp' && (buffer.subarray(0, 4).toString('ascii') !== 'RIFF' || buffer.subarray(8, 12).toString('ascii') !== 'WEBP')) {
    throw new ValidationError('File content does not match WEBP signature.');
  }
  if (
    (cleanMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      cleanMime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') &&
    !headHex.startsWith('504b0304')
  ) {
    throw new ValidationError('File content does not match Office OpenXML signature.');
  }

  return { buffer, mimeType: cleanMime, fileSize: buffer.length, safeFilename };
}
