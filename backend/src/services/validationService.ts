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
      !activeLists.get('type of expense')!.has(parsed.data.expenseType.toLowerCase())
    ) {
      errors.push(`Unsupported Type of Expense "${parsed.data.expenseType}".`);
    }
    if (activeLists.has('location') && !activeLists.get('location')!.has(parsed.data.location.toLowerCase())) {
      errors.push(`Unsupported Location "${parsed.data.location}".`);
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
  const cleanMime = String(mimeType || '').trim().toLowerCase();
  const supported = new Set([
    'image/jpeg',
    'image/jpg',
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
  const maxBytes = branding.maxFileMb * 1024 * 1024;
  if (buffer.length > maxBytes) {
    throw new ValidationError(`File "${safeFilename}" exceeds ${branding.maxFileMb} MB limit.`);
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
