import type { BackendEnv } from '../config/env.ts';
import { AppsScriptBridgeRepository } from './appsScriptBridgeRepository.ts';
import { GoogleWorkspaceRepository } from './googleWorkspaceRepository.ts';
import { MemoryRepository } from './memoryRepository.ts';
import { PostgresRepository } from './postgresRepository.ts';
import type { IDataRepository } from './types.ts';

export function createRepository(env: BackendEnv): IDataRepository {
  if (env.dbDriver === 'apps_script' && env.appsScriptBridgeUrl) {
    return new AppsScriptBridgeRepository(env.appsScriptBridgeUrl, env.bridgeSharedSecret, env.bridgeServiceActorEmail);
  }
  if (env.dbDriver === 'google_workspace' && env.googleSpreadsheetId) {
    return new GoogleWorkspaceRepository(env.googleSpreadsheetId, env.googleRootDriveFolderId);
  }
  if (env.dbDriver === 'postgres' && env.databaseUrl) {
    return new PostgresRepository(env.databaseUrl);
  }
  return new MemoryRepository();
}
