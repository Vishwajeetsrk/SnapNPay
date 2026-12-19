-- SnapNPay PostgreSQL / Supabase Production Schema
-- Fast source-of-truth operational DB with Google Sheets & Drive as async finance mirror.

CREATE TABLE IF NOT EXISTS users (
  user_id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  role TEXT NOT NULL DEFAULT 'EMPLOYEE',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  sheet_name TEXT DEFAULT '',
  drive_folder_id TEXT DEFAULT '',
  default_project TEXT DEFAULT '',
  avatar_url TEXT DEFAULT '',
  fcm_token TEXT DEFAULT '',
  expo_push_token TEXT DEFAULT '',
  version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expenses (
  reimbursement_id TEXT PRIMARY KEY,
  client_request_id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(user_id),
  email TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  sheet_name TEXT DEFAULT '',
  target_row INTEGER,
  expense_date DATE NOT NULL,
  expense_type TEXT NOT NULL,
  location TEXT NOT NULL,
  cci_name TEXT DEFAULT '',
  mode_of_transport TEXT DEFAULT '',
  expense_details TEXT NOT NULL,
  project_admin TEXT DEFAULT '',
  entered_amount NUMERIC(12, 2) NOT NULL,
  ocr_amount NUMERIC(12, 2),
  difference NUMERIC(12, 2),
  amount_check TEXT NOT NULL DEFAULT 'PENDING',
  comments TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PROCESSING',
  drive_sync_status TEXT NOT NULL DEFAULT 'PENDING',
  sheet_sync_status TEXT NOT NULL DEFAULT 'PENDING',
  drive_file_id TEXT DEFAULT '',
  drive_url TEXT DEFAULT '',
  gpay_file_id TEXT DEFAULT '',
  gpay_url TEXT DEFAULT '',
  comment_file_id TEXT DEFAULT '',
  comment_url TEXT DEFAULT '',
  error_code TEXT DEFAULT '',
  error_message TEXT DEFAULT '',
  retry_count INTEGER NOT NULL DEFAULT 0,
  version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expenses_user_updated ON expenses(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_version ON expenses(version);
CREATE INDEX IF NOT EXISTS idx_expenses_sheet_sync ON expenses(sheet_sync_status) WHERE sheet_sync_status <> 'SYNCED';

CREATE TABLE IF NOT EXISTS expense_attachments (
  attachment_id TEXT PRIMARY KEY,
  reimbursement_id TEXT,
  client_request_id TEXT,
  user_id TEXT NOT NULL REFERENCES users(user_id),
  kind TEXT NOT NULL DEFAULT 'BILL',
  sha256 TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size BIGINT NOT NULL,
  drive_file_id TEXT DEFAULT '',
  drive_url TEXT DEFAULT '',
  upload_status TEXT NOT NULL DEFAULT 'QUEUED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, client_request_id, kind, sha256)
);

CREATE TABLE IF NOT EXISTS sync_jobs (
  job_id TEXT PRIMARY KEY,
  job_type TEXT NOT NULL, -- DRIVE_UPLOAD | SHEET_SYNC | EMAIL_NOTIFY
  reimbursement_id TEXT,
  status TEXT NOT NULL DEFAULT 'QUEUED', -- QUEUED | PROCESSING | COMPLETED | FAILED_RETRYABLE
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT DEFAULT '',
  next_retry_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS dropdown_options (
  id TEXT PRIMARY KEY,
  field TEXT NOT NULL,
  value TEXT NOT NULL,
  display_label TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'ADMIN',
  version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  notification_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(user_id),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT NOT NULL,
  read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  log_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  old_status TEXT DEFAULT '',
  new_status TEXT DEFAULT '',
  metadata TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
