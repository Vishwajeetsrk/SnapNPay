import ImagePicker, { type Image as CropPickerImage } from 'react-native-image-crop-picker';
import { errorCodes, isErrorWithCode, keepLocalCopy, pick, types as docTypes } from '@react-native-documents/picker';
import RNFS from 'react-native-fs';

export type UploadStage = 'PREPARING' | 'COMPRESSING' | 'UPLOADING' | 'VERIFYING' | 'COMPLETE' | 'FAILED';

export type AttachmentKind = 'BILL' | 'GPAY' | 'COMMENT';

export interface SelectedReceiptFile {
  id: string;
  kind: AttachmentKind;
  filename: string;
  mimeType: string;
  fileSize: number;
  localUri: string;
  base64Content: string;
  stage: UploadStage;
  progress: number;
  errorMessage?: string;
  driveFileId?: string;
  driveUrl?: string;
}

export const MAX_BILL_FILES = 5;
export const MAX_GPAY_FILES = 1;
const ALLOWED_MIME_SET = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf']);

function makeFileId(): string {
  return `FILE-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function normalizeLocalFileUri(uri?: string): string {
  const s = String(uri || '').trim();
  if (!s) return '';
  if (/^(https?:\/\/|data:|file:\/\/|content:\/\/|ph:\/\/|assets-library:\/\/)/i.test(s)) return s;
  return s.startsWith('/') ? `file://${s}` : s;
}

export function resolvePreviewImageUri(att: {
  mimeType?: string;
  base64Content?: string;
  localUri?: string;
  driveUrl?: string;
}): string | undefined {
  const mime = String(att.mimeType || 'image/jpeg').toLowerCase();
  if (att.base64Content && mime.startsWith('image/')) {
    return `data:${mime};base64,${att.base64Content}`;
  }
  const local = normalizeLocalFileUri(att.localUri);
  if (local && mime.startsWith('image/')) return local;
  return undefined;
}

async function persistDraftFileCopy(sourceUri: string, filename: string): Promise<string> {
  const cleanSrc = String(sourceUri || '').replace(/^file:\/\//, '');
  if (!cleanSrc) return sourceUri;
  try {
    const dir = `${RNFS.DocumentDirectoryPath}/snapnpay_drafts`;
    if (!(await RNFS.exists(dir))) {
      await RNFS.mkdir(dir);
    }
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    const dest = `${dir}/${Date.now()}_${safeName}`;
    if (cleanSrc !== dest && (await RNFS.exists(cleanSrc))) {
      await RNFS.copyFile(cleanSrc, dest);
      return `file://${dest}`;
    }
  } catch {
    // Non-fatal: keep original URI cleanly
  }
  return normalizeLocalFileUri(sourceUri);
}

function mapCropResult(
  asset: CropPickerImage,
  kind: AttachmentKind,
  fallbackPrefix: string
): SelectedReceiptFile {
  const mimeType = asset.mime || 'image/jpeg';
  const rawName = asset.filename || asset.path.split('/').pop() || `${fallbackPrefix}.jpg`;
  return {
    id: makeFileId(),
    kind,
    filename: rawName,
    mimeType: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType,
    fileSize: Number(asset.size || 0),
    localUri: normalizeLocalFileUri(asset.path),
    base64Content: asset.data || '',
    stage: 'PREPARING',
    progress: 100,
    errorMessage: 'Ready to upload on Submit.',
  };
}

/**
 * Launches native camera or gallery; supports multi-select from gallery (up to maxSelect)
 * and single-shot crop/rotate for camera or single attachments.
 */
export async function captureOrPickReceiptImages(
  source: 'camera' | 'gallery',
  kind: AttachmentKind,
  maxSelect = 1
): Promise<SelectedReceiptFile[]> {
  const prefix = kind === 'GPAY' ? 'payment-proof' : kind === 'COMMENT' ? 'comment-photo' : 'receipt';
  const allowMulti = source === 'gallery' && maxSelect > 1;
  const baseOptions = {
    mediaType: 'photo' as const,
    includeBase64: true,
    compressImageQuality: 0.65,
    compressImageMaxWidth: 1024,
    compressImageMaxHeight: 1024,
  };

  try {
    if (allowMulti) {
      const assets = await ImagePicker.openPicker({
        ...baseOptions,
        multiple: true,
        maxFiles: maxSelect,
        cropping: false,
      });
      const list = Array.isArray(assets) ? assets : assets ? [assets] : [];
      const mappedList: SelectedReceiptFile[] = [];
      for (const asset of list.slice(0, maxSelect)) {
        const mapped = mapCropResult(asset, kind, prefix);
        if (!mapped.base64Content && mapped.localUri) {
          mapped.base64Content = await RNFS.readFile(mapped.localUri.replace(/^file:\/\//, ''), 'base64');
        }
        mapped.localUri = await persistDraftFileCopy(mapped.localUri, mapped.filename);
        mappedList.push(mapped);
      }
      return mappedList;
    }

    const singleOptions = {
      ...baseOptions,
      cropping: true,
      freeStyleCropEnabled: true,
      showCropGuidelines: true,
      enableRotationGesture: true,
      cropperStatusBarColor: '#142847',
      cropperToolbarColor: '#1C3150',
      cropperToolbarWidgetColor: '#FFFFFF',
      cropperActiveWidgetColor: '#FF8A45',
      cropperToolbarTitle: 'Adjust Crop & Rotation',
      cropperCancelText: 'Cancel',
      cropperChooseText: 'Done',
      hideBottomControls: false,
    };
    const asset = source === 'camera' ? await ImagePicker.openCamera(singleOptions) : await ImagePicker.openPicker(singleOptions);
    if (!asset || Array.isArray(asset)) return [];
    const mapped = mapCropResult(asset, kind, prefix);
    if (!mapped.base64Content && mapped.localUri) {
      mapped.base64Content = await RNFS.readFile(mapped.localUri.replace(/^file:\/\//, ''), 'base64');
    }
    mapped.localUri = await persistDraftFileCopy(mapped.localUri, mapped.filename);
    return [mapped];
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'E_PICKER_CANCELLED') return [];
    throw err;
  }
}

export async function captureOrPickReceiptImage(
  source: 'camera' | 'gallery',
  kind: AttachmentKind
): Promise<SelectedReceiptFile | null> {
  const res = await captureOrPickReceiptImages(source, kind, 1);
  return res[0] || null;
}

/**
 * Re-opens an existing local photo inside native crop/rotate editor ("Edit / Rotate / Replace Preview").
 */
export async function editReceiptImageCropRotate(file: SelectedReceiptFile): Promise<SelectedReceiptFile | null> {
  try {
    const edited = await ImagePicker.openCropper({
      path: file.localUri,
      mediaType: 'photo',
      freeStyleCropEnabled: true,
      enableRotationGesture: true,
      includeBase64: true,
      compressImageQuality: 0.72,
      compressImageMaxWidth: 1200,
      compressImageMaxHeight: 1200,
      cropperStatusBarColor: '#142847',
      cropperToolbarColor: '#1C3150',
      cropperToolbarWidgetColor: '#FFFFFF',
      cropperActiveWidgetColor: '#FDBF08',
      cropperToolbarTitle: 'Adjust Crop & Rotation',
      cropperCancelText: 'Cancel',
      cropperChooseText: 'Done',
      hideBottomControls: false,
    });
    if (!edited) return null;
    const next = mapCropResult(edited, file.kind, 'receipt-edited');
    if (!next.base64Content && next.localUri) {
      next.base64Content = await RNFS.readFile(next.localUri.replace(/^file:\/\//, ''), 'base64');
    }
    return { ...next, id: file.id, progress: 100, stage: 'PREPARING', errorMessage: 'Ready to upload on Submit.' };
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'E_PICKER_CANCELLED') return null;
    throw err;
  }
}

/**
 * Opens native Android/iOS document picker (PDF, JPEG, PNG, WebP) with multi-select support
 * and reads base64 for verified upload.
 */
export async function pickReceiptDocumentFiles(
  kind: AttachmentKind,
  maxFileMb = 10,
  maxSelect = 1
): Promise<SelectedReceiptFile[]> {
  try {
    const results = await pick({
      type: [docTypes.pdf, docTypes.images],
      allowMultiSelection: maxSelect > 1,
    });
    if (!results || results.length === 0) return [];

    const out: SelectedReceiptFile[] = [];
    const slice = results.slice(0, Math.max(1, maxSelect));

    for (const picked of slice) {
      if (!picked) continue;
      const mimeType = (picked.type || 'application/pdf').toLowerCase();
      if (!ALLOWED_MIME_SET.has(mimeType)) {
        throw new Error(`Unsupported file type "${mimeType}". Allowed: JPEG, PNG, WebP, or PDF.`);
      }

      const sizeBytes = Number(picked.size || 0);
      const effectiveMaxMb = mimeType === 'application/pdf' ? Math.max(15, maxFileMb) : Math.max(10, maxFileMb);
      if (sizeBytes > effectiveMaxMb * 1024 * 1024) {
        throw new Error('File is too large. Maximum allowed size is 10 MB for images and 15 MB for PDFs.');
      }

      const fallbackName = picked.name || (mimeType === 'application/pdf' ? 'receipt.pdf' : 'receipt.jpg');
      const [copied] = await keepLocalCopy({
        files: [{ uri: picked.uri, fileName: fallbackName }],
        destination: 'documentDirectory',
      });
      const rawUri = copied.status === 'success' ? copied.localUri : picked.uri;
      const localUri = await persistDraftFileCopy(rawUri, fallbackName);

      // For single image selection, open the cropper; for multi-select, keep fast direct upload (user can still Crop / Rotate each).
      if (slice.length === 1 && mimeType.startsWith('image/')) {
        try {
          const compressed = await ImagePicker.openCropper({
            path: localUri,
            mediaType: 'photo',
            cropping: true,
            freeStyleCropEnabled: true,
            showCropGuidelines: true,
            enableRotationGesture: true,
            includeBase64: true,
            compressImageQuality: 0.65,
            compressImageMaxWidth: 1024,
            compressImageMaxHeight: 1024,
            cropperStatusBarColor: '#142847',
            cropperToolbarColor: '#1C3150',
            cropperToolbarWidgetColor: '#FFFFFF',
            cropperActiveWidgetColor: '#FF8A45',
            cropperToolbarTitle: 'Adjust Crop & Rotation',
            cropperCancelText: 'Cancel',
            cropperChooseText: 'Done',
            hideBottomControls: false,
          });
          if (compressed) {
            const prefix = kind === 'GPAY' ? 'payment-proof' : kind === 'COMMENT' ? 'comment-photo' : 'receipt';
            const mapped = mapCropResult(compressed, kind, prefix);
            if (!mapped.base64Content && mapped.localUri) {
              mapped.base64Content = await RNFS.readFile(mapped.localUri.replace(/^file:\/\//, ''), 'base64');
            }
            out.push(mapped);
            continue;
          }
        } catch (cropErr) {
          const code = (cropErr as { code?: string })?.code;
          if (code === 'E_PICKER_CANCELLED') continue;
        }
      }

      const cleanPath = localUri.replace(/^file:\/\//, '');
      const base64Content = await RNFS.readFile(cleanPath, 'base64');
      out.push({
        id: makeFileId(),
        kind,
        filename: fallbackName,
        mimeType: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType,
        fileSize: sizeBytes || Math.round((base64Content.length * 3) / 4),
        localUri,
        base64Content,
        stage: 'PREPARING',
        progress: 0,
      });
    }
    return out;
  } catch (err) {
    if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) {
      return [];
    }
    throw err;
  }
}

export async function pickReceiptDocumentFile(
  kind: AttachmentKind,
  maxFileMb = 10
): Promise<SelectedReceiptFile | null> {
  const res = await pickReceiptDocumentFiles(kind, maxFileMb, 1);
  return res[0] || null;
}

export async function readLocalFileAsBase64(localUri: string): Promise<string> {
  if (!localUri) throw new Error('Local receipt file URI is missing.');
  const clean = localUri.replace(/^file:\/\//, '');
  try {
    const exists = await RNFS.exists(clean);
    if (exists) {
      return await RNFS.readFile(clean, 'base64');
    }
  } catch (err) {
    console.warn('[Storage] File exists check failed:', err);
  }
  if (localUri.startsWith('content://')) {
    return await RNFS.readFile(localUri, 'base64');
  }
  throw new Error('Receipt photo file is no longer on device storage. Please re-attach receipt image.');
}
