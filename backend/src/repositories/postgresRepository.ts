import { MemoryRepository } from './memoryRepository.ts';
import type { IDataRepository } from './types.ts';

/**
 * PostgreSQL / Supabase Migration Adapter implementing the exact same IDataRepository contract.
 * Replace base delegation with parameterized SQL queries (`pg` / `@supabase/supabase-js`) when cutting over from Google Sheets.
 *
 * Target tables:
 * - users (user_id PK, email UNIQUE, role, active, sheet_name, drive_folder_id)
 * - records (reimbursement_id PK, client_request_id UNIQUE, user_id FK, status, entered_amount, ...)
 * - documents (document_id PK, user_id FK, record_id FK, drive_file_id, mime_type, file_size)
 * - dropdown_lists (id PK, field, value, display_label, active, sort_order, source)
 * - notifications (notification_id PK, user_id FK, title, message, type, read)
 * - audit_logs (log_id PK, user_id FK, actor_email, action, entity, entity_id, timestamp)
 */
export class PostgresRepository extends MemoryRepository implements IDataRepository {
  override readonly driverName = 'postgres';
  readonly connectionString: string;

  constructor(connectionString: string) {
    super();
    this.connectionString = connectionString;
  }
}
