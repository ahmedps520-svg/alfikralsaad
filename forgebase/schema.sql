-- الفكر الصاعد · ForgeBase (SQLite) schema
-- Every table has row-level security ON with NO policies, so the public anon key
-- cannot read or write anything directly. All access goes through the `api` edge
-- function (forgebase/functions/api/index.js), which checks PINs, passwords and sessions.
-- Check-in selfies are stored in a PRIVATE storage bucket named `selfies` (no policies);
-- the admin dashboard gets short-lived signed URLs from the edge function.

CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  company_name TEXT NOT NULL DEFAULT 'الفكر الصاعد',
  timezone TEXT NOT NULL DEFAULT 'Asia/Riyadh',
  grace_minutes INTEGER NOT NULL DEFAULT 15,
  weekend_days TEXT NOT NULL DEFAULT '5',          -- weekly days off, 0=Sunday … 6=Saturday (used by reports)
  company_email TEXT,
  company_phone TEXT,
  admin_username TEXT NOT NULL DEFAULT 'AlfikrAlsaad',
  gm_phone TEXT,                                   -- general manager's mobile (printed reports)
  admin_pass_hash TEXT,                            -- PBKDF2 hash
  email_code_hash TEXT,                            -- emailed password-recovery code (PBKDF2 hash)
  email_code_expires TEXT,
  email_code_tries INTEGER NOT NULL DEFAULT 0,
  recovery_hash TEXT                               -- PBKDF2 hash of the one-time recovery code
);
INSERT OR IGNORE INTO settings (id) VALUES (1);

CREATE TABLE IF NOT EXISTS employees (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  national_id TEXT UNIQUE,  -- national ID / Iqama (10 digits): the employee's sign-in number
  phone TEXT,               -- contact mobile (WhatsApp reminders), e.g. 0501234567
  phone_key TEXT UNIQUE,    -- last 9 digits of the mobile; sign-in fallback while national_id is empty
  job_title TEXT,
  department TEXT,
  pin_hash TEXT NOT NULL,   -- PBKDF2 hash, used for sign-in
  pin_enc TEXT,             -- AES-GCM encrypted copy (key: PIN_KEY secret) so the admin can view it
  shift_start TEXT NOT NULL DEFAULT '08:00',
  shift_end TEXT NOT NULL DEFAULT '16:00',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS attendance (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL,
  work_date TEXT NOT NULL,
  check_in TEXT,
  check_out TEXT,
  in_lat REAL, in_lng REAL, in_accuracy REAL, in_site TEXT, in_photo TEXT,      -- first check-in; photo = path in the private `selfies` bucket
  out_lat REAL, out_lng REAL, out_accuracy REAL, out_site TEXT, out_photo TEXT,  -- last check-out
  status TEXT NOT NULL DEFAULT 'present',   -- from the FIRST check-in of the day
  last_in TEXT,                             -- set while the employee is checked in
  worked_minutes INTEGER NOT NULL DEFAULT 0, -- sum of all in→out periods that day
  UNIQUE (employee_id, work_date)
);

-- Every print (check-in or check-out) ever made, with its selfie and position.
CREATE TABLE IF NOT EXISTS punches (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL,
  work_date TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('in','out')),
  at TEXT NOT NULL,
  lat REAL, lng REAL, accuracy REAL,
  site TEXT,
  photo TEXT,
  car INTEGER -- selfie taken inside a car: 1 yes, 0 no, NULL not checked yet
);
CREATE INDEX IF NOT EXISTS punches_emp_idx ON punches (employee_id, at);
CREATE INDEX IF NOT EXISTS punches_at_idx ON punches (at);
CREATE INDEX IF NOT EXISTS attendance_date_idx ON attendance (work_date);

-- Live location points shared by the Android app's foreground service DURING a shift only
-- (with the employee's consent). emp_location_ping stores a row only while attendance.last_in
-- is set; off-shift nothing is written. Points older than 45 days are deleted automatically.
CREATE TABLE IF NOT EXISTS locations (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL,
  work_date TEXT NOT NULL,
  at TEXT NOT NULL,
  lat REAL NOT NULL, lng REAL NOT NULL,
  accuracy REAL, speed REAL, battery INTEGER
);
CREATE INDEX IF NOT EXISTS locations_emp_at_idx ON locations (employee_id, at);
CREATE INDEX IF NOT EXISTS locations_date_idx ON locations (work_date);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('admin','employee')),
  employee_id TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT,   -- when the sign-in happened
  device TEXT,       -- user-agent of the device that signed in (shown to the admin)
  ip TEXT
);

CREATE TABLE IF NOT EXISTS login_attempts (
  id INTEGER PRIMARY KEY,
  ident TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS login_attempts_idx ON login_attempts (ident, at);

-- Safety papers: the employee photographs the pages, the app builds one PDF on the phone,
-- and it is stored in the PRIVATE storage bucket `documents` (PDF only, no policies).
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL,
  title TEXT NOT NULL,
  note TEXT,
  pages INTEGER NOT NULL DEFAULT 1,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  path TEXT NOT NULL,          -- path in the `documents` bucket
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS documents_emp_idx ON documents (employee_id, created_at);
CREATE INDEX IF NOT EXISTS documents_created_idx ON documents (created_at);

-- Location problems reported by employees' phones (error code, browser/app, permission state),
-- so HR can see why someone cannot check in. Max 30 per employee per day.
CREATE TABLE IF NOT EXISTS client_logs (
  id TEXT PRIMARY KEY,
  employee_id TEXT,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,
  code TEXT, message TEXT, device TEXT, platform TEXT, in_app INTEGER, permission TEXT
);
CREATE INDEX IF NOT EXISTS client_logs_at_idx ON client_logs (at);

-- SMS via Taqnyat: settings.sms_token_enc (AES-GCM with PIN_KEY, write-only from the dashboard)
-- and settings.sms_sender. Every reminder sent is logged (one per employee per day unless forced).
-- ALTER TABLE settings ADD COLUMN sms_token_enc TEXT;  ALTER TABLE settings ADD COLUMN sms_sender TEXT;
CREATE TABLE IF NOT EXISTS sms_log (
  id TEXT PRIMARY KEY,
  employee_id TEXT, phone TEXT, work_date TEXT, at TEXT NOT NULL,
  kind TEXT NOT NULL, status TEXT NOT NULL, message_id TEXT, cost TEXT, error TEXT
);
CREATE INDEX IF NOT EXISTS sms_log_emp_date_idx ON sms_log (employee_id, work_date);

-- Staff housing for the red "clocked in at the housing" flag: JSON [{name, lat, lng}] (100 m radius).
-- ALTER TABLE settings ADD COLUMN housing TEXT;
-- In-car check of each selfie (assets/car-check.js):
-- ALTER TABLE punches ADD COLUMN car INTEGER;
