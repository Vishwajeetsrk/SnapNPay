import type { BackendEnv } from '../config/env.ts';
import { AppsScriptBridgeRepository } from './appsScriptBridgeRepository.ts';
import { GoogleWorkspaceRepository } from './googleWorkspaceRepository.ts';
import { MemoryRepository } from './memoryRepository.ts';
import { PostgresRepository } from './postgresRepository.ts';
import type { IDataRepository } from './types.ts';

export function createRepository(env: BackendEnv): IDataRepository {
  if (env.dbDriver === 'apps_script') {
    if (!env.appsScriptBridgeUrl && env.environment === 'PRODUCTION') {
      throw new Error('APPS_SCRIPT_BRIDGE_URL is required when DB_DRIVER=apps_script.');
    }
    if (env.appsScriptBridgeUrl) {
      return new AppsScriptBridgeRepository(
        env.appsScriptBridgeUrl,
        env.bridgeSharedSecret,
        env.bridgeServiceActorEmail
      );
    }
  }
  if (env.dbDriver === 'google_workspace') {
    if (env.environment === 'PRODUCTION') {
      throw new Error('DB_DRIVER=google_workspace direct adapter is not yet implemented for PRODUCTION; use DB_DRIVER=apps_script.');
    }
    if (env.googleSpreadsheetId) {
      return new GoogleWorkspaceRepository(env.googleSpreadsheetId, env.googleRootDriveFolderId);
    }
  }
  if (env.dbDriver === 'postgres') {
    if (env.environment === 'PRODUCTION') {
      throw new Error('DB_DRIVER=postgres SQL adapter is not yet implemented for PRODUCTION; use DB_DRIVER=apps_script.');
    }
    if (env.databaseUrl) {
      return new PostgresRepository(env.databaseUrl);
    }
  }
  if (env.environment === 'PRODUCTION' && env.dbDriver === 'memory') {
    throw new Error('DB_DRIVER=memory is not allowed in PRODUCTION; configure DB_DRIVER=apps_script.');
  }
  return new MemoryRepository();
}
