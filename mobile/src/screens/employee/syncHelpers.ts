import { flushOfflineQueue, loadOfflineQueue } from '../../services/offlineQueue';
import { readLocalFileAsBase64 } from '../../services/mediaPicker';

export { flushOfflineQueue, loadOfflineQueue };

export async function readLocalFileSafe(localUri: string): Promise<string> {
  if (!localUri) throw new Error('Local receipt file URI missing.');
  return readLocalFileAsBase64(localUri);
}
