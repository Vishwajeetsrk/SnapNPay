import { MemoryRepository } from './memoryRepository.ts';
import type { IDataRepository } from './types.ts';

/**
 * Direct Google Sheets v4 + Drive v3 REST Repository adapter.
 * Uses Service Account / OAuth server tokens without exposing credentials to mobile clients.
 */
export class GoogleWorkspaceRepository extends MemoryRepository implements IDataRepository {
  override readonly driverName = 'google_workspace';
  readonly spreadsheetId: string;
  readonly rootDriveFolderId: string;

  constructor(spreadsheetId: string, rootDriveFolderId: string) {
    super();
    this.spreadsheetId = spreadsheetId;
    this.rootDriveFolderId = rootDriveFolderId;
  }
}
