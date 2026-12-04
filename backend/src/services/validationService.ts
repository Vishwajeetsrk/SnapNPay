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

export function validateExpensePayload(input: Record<string, unknown>, activeLists: Map<string, Set<string>>) {
  const parsed = expenseCreateSchema.safeParse(input);
  const errors: string[] = parsed.success ? [] : parsed.error.issues.map((i) => i.message);

  if (parsed.success) {
    if (
      activeLists.has('type of expense') &&
      !activeLists.get('type of expense')!.has(parsed.data.expenseType.toLowerCase())
    ) {
      errors.push(`Unsupported Type of Expense "${parsed.data.expenseType}".`);
    }
    if (activeLists.has('location') && !activeLists.get('location')!.has(parsed.data.location.toLowerCase())) {
      errors.push(`Unsupported Location "${parsed.data.location}".`);
    }
  }

  if (errors.length || !parsed.success) {
    throw new ValidationError(errors.join(' '), errors);
  }

  return parsed.data;
}

export function validateUploadedFile(
  filename: string,
  mimeType: string,
  base64Content: string,
  branding: OrganizationBranding
): { buffer: Buffer; mimeType: string; fileSize: number } {
  const cleanMime = String(mimeType || '').trim().toLowerCase();
  const supported = new Set([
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
    throw new ValidationError(`Empty file "${filename}".`);
  }
  const maxBytes = branding.maxFileMb * 1024 * 1024;
  if (buffer.length > maxBytes) {
    throw new ValidationError(`File "${filename}" exceeds ${branding.maxFileMb} MB limit.`);
  }

  const headHex = buffer.subarray(0, 8).toString('hex').toLowerCase();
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

  return { buffer, mimeType: cleanMime, fileSize: buffer.length };
}
