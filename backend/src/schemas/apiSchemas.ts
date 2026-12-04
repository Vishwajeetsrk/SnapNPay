import { z } from 'zod';

export const emailSchema = z.string().trim().toLowerCase().email('A valid email address is required.');

export const expenseCreateSchema = z.object({
  clientRequestId: z.string().trim().min(1, 'clientRequestId is required.'),
  expenseDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'expenseDate must be YYYY-MM-DD.'),
  enteredAmount: z.coerce
    .number()
    .finite('enteredAmount must be a finite number.')
    .positive('enteredAmount must be greater than 0.')
    .max(100000, 'enteredAmount cannot exceed 100,000.'),
  expenseType: z.string().trim().min(1, 'expenseType is required.'),
  location: z.string().trim().min(1, 'location is required.'),
  cciName: z.string().trim().optional().default(''),
  modeOfTransport: z.string().trim().optional().default(''),
  projectAdmin: z.string().trim().optional().default(''),
  expenseDetails: z.string().trim().min(3, 'expenseDetails must be at least 3 characters.'),
  comments: z.string().trim().optional().default(''),
});

export const documentUploadSchema = z.object({
  filename: z.string().trim().min(1).default('receipt.bin'),
  mimeType: z.string().trim().min(1),
  base64Content: z.string().min(1),
  recordId: z.string().trim().optional().default('UNLINKED'),
  kind: z.enum(['BILL', 'GPAY', 'REPORT']).optional().default('BILL'),
});

export const brandingPatchSchema = z.object({
  appName: z.string().trim().optional(),
  organizationName: z.string().trim().optional(),
  shortName: z.string().trim().optional(),
  tagline: z.string().trim().optional(),
  supportEmail: z.string().trim().optional(),
  logoUrl: z.string().trim().optional(),
  primaryColor: z.string().trim().optional(),
  secondaryColor: z.string().trim().optional(),
});
