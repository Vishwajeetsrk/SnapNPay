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
    localUri: asset.path,
    base64Content: asset.data || '',
    stage: 'PREPARING',
    progress: 0,
  };
}

/**
 * Launches native camera or gallery with built-in crop, rotate, preview, and JPEG compression.
 */
export async function captureOrPickReceiptImage(
  source: 'camera' | 'gallery',
  kind: AttachmentKind
): Promise<SelectedReceiptFile | null> {
  const options = {
    mediaType: 'photo' as const,
    cropping: true,
    freeStyleCropEnabled: true,
    showCropGuidelines: true,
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
  };

  try {
    const asset = source === 'camera' ? await ImagePicker.openCamera(options) : await ImagePicker.openPicker(options);
    if (!asset || Array.isArray(asset)) return null;
    const prefix = kind === 'GPAY' ? 'payment-proof' : kind === 'COMMENT' ? 'comment-photo' : 'receipt';
    const mapped = mapCropResult(asset, kind, prefix);
    if (!mapped.base64Content && mapped.localUri) {
      mapped.base64Content = await RNFS.readFile(mapped.localUri.replace(/^file:\/\//, ''), 'base64');
    }
    return mapped;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'E_PICKER_CANCELLED') return null;
    throw err;
  }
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
    return { ...next, id: file.id };
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'E_PICKER_CANCELLED') return null;
    throw err;
  }
}

/**
 * Opens native Android/iOS document picker (PDF, JPEG, PNG, WebP) and reads base64 for verified upload.
 */
export async function pickReceiptDocumentFile(
  kind: AttachmentKind,
  maxFileMb = 10
): Promise<SelectedReceiptFile | null> {
  try {
    const results = await pick({
      type: [docTypes.pdf, docTypes.images],
      allowMultiSelection: false,
    });
    const picked = results[0];
    if (!picked) return null;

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
      destination: 'cachesDirectory',
    });
    const localUri = copied.status === 'success' ? copied.localUri : picked.uri;

    if (mimeType.startsWith('image/')) {
      try {
        const compressed = await ImagePicker.openCropper({
          path: localUri,
          mediaType: 'photo',
          cropping: true,
          freeStyleCropEnabled: true,
          showCropGuidelines: true,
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
        if (compressed) {
          const prefix = kind === 'GPAY' ? 'payment-proof' : kind === 'COMMENT' ? 'comment-photo' : 'receipt';
          const mapped = mapCropResult(compressed, kind, prefix);
          if (!mapped.base64Content && mapped.localUri) {
            mapped.base64Content = await RNFS.readFile(mapped.localUri.replace(/^file:\/\//, ''), 'base64');
          }
          return mapped;
        }
      } catch (cropErr) {
        const code = (cropErr as { code?: string })?.code;
        if (code === 'E_PICKER_CANCELLED') return null;
      }
    }

    const cleanPath = localUri.replace(/^file:\/\//, '');
    const base64Content = await RNFS.readFile(cleanPath, 'base64');

    return {
      id: makeFileId(),
      kind,
      filename: fallbackName,
      mimeType: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType,
      fileSize: sizeBytes || Math.floor((base64Content.length * 3) / 4),
      localUri,
      base64Content,
      stage: 'PREPARING',
      progress: 0,
    };
  } catch (err) {
    if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) return null;
    throw err;
  }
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
