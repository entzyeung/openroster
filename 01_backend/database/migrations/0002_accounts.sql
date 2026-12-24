-- One account is one ward. Every ward table now starts with account_id, and links between rows include it,
-- so the database itself refuses a row that points into another ward. What was in the app becomes ward 1, the owner's.
PRAGMA defer_foreign_keys = on;

CREATE TABLE accounts (
  id INTEGER PRIMARY KEY, login TEXT NOT NULL COLLATE NOCASE UNIQUE, name TEXT NOT NULL DEFAULT '',
  key_hash TEXT NOT NULL DEFAULT '',          -- SHA-256 of a key the browser makes from the password (PBKDF2, 600,000 rounds). Empty = cannot sign in
  admin INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, must_change INTEGER NOT NULL DEFAULT 0,
  region TEXT CHECK (region IN ('uk','hk')),  -- empty until chosen at the first sign-in
  note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), last_seen TEXT
);
INSERT INTO accounts (id, login, admin, region) VALUES (1, 'owner', 1, CASE WHEN EXISTS (SELECT 1 FROM settings) THEN 'uk' END);

CREATE TABLE trial_requests (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, region TEXT NOT NULL CHECK (region IN ('uk','hk','other')),
  ward TEXT NOT NULL DEFAULT '', message TEXT NOT NULL DEFAULT '', lang TEXT NOT NULL DEFAULT 'en',
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','opened','declined')), account_id INTEGER,
  who TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

DROP INDEX requests_dates; DROP INDEX rosters_start; DROP INDEX changes_roster;
ALTER TABLE grades RENAME TO old_grades;
ALTER TABLE skills RENAME TO old_skills;
ALTER TABLE shifts RENAME TO old_shifts;
ALTER TABLE staff RENAME TO old_staff;
ALTER TABLE requests RENAME TO old_requests;
ALTER TABLE pairs RENAME TO old_pairs;
ALTER TABLE special_days RENAME TO old_special_days;
ALTER TABLE settings RENAME TO old_settings;
ALTER TABLE rosters RENAME TO old_rosters;
ALTER TABLE changes RENAME TO old_changes;

CREATE TABLE grades (
  account_id INTEGER NOT NULL REFERENCES accounts(id), id INTEGER NOT NULL, name TEXT NOT NULL, short TEXT NOT NULL,
  grp TEXT NOT NULL CHECK (grp IN ('registered','support','student')),
  senior INTEGER NOT NULL DEFAULT 0, junior INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, id)
);
CREATE TABLE skills (account_id INTEGER NOT NULL REFERENCES accounts(id), id INTEGER NOT NULL, name TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (account_id, id));
CREATE TABLE shifts (
  account_id INTEGER NOT NULL REFERENCES accounts(id), id INTEGER NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL,
  start TEXT NOT NULL, end TEXT NOT NULL, break_mins INTEGER NOT NULL DEFAULT 0,
  covers TEXT NOT NULL,                       -- JSON list drawn from am, pm, night; empty = office day, not on the ward floor
  colour TEXT NOT NULL DEFAULT 'day', active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, id)
);
CREATE TABLE staff (
  account_id INTEGER NOT NULL REFERENCES accounts(id), id INTEGER NOT NULL, name TEXT NOT NULL, grade_id INTEGER NOT NULL,
  contract TEXT NOT NULL DEFAULT 'permanent' CHECK (contract IN ('permanent','seasonal','bank','student')),
  weekly_hours REAL NOT NULL DEFAULT 37.5,    -- bank staff: the most hours they will do in a week
  counts INTEGER NOT NULL DEFAULT 1,          -- 0 = extra, never counted in the numbers
  can_lead INTEGER NOT NULL DEFAULT 0,
  not_counted_until TEXT, start_date TEXT, end_date TEXT,
  nights TEXT NOT NULL DEFAULT 'yes' CHECK (nights IN ('yes','no','only')),
  weekends INTEGER NOT NULL DEFAULT 1,
  days_off TEXT NOT NULL DEFAULT '[]',        -- JSON weekdays never worked, 0 = Monday
  blocked_shifts TEXT NOT NULL DEFAULT '[]',  -- JSON shift ids never worked
  prefers TEXT NOT NULL DEFAULT 'none' CHECK (prefers IN ('none','days','nights')),
  likes TEXT NOT NULL DEFAULT 'any' CHECK (likes IN ('any','long','short')),
  max_in_a_row INTEGER,                       -- blank = the ward limit
  skills TEXT NOT NULL DEFAULT '[]',          -- JSON skill ids
  leave_hours REAL NOT NULL DEFAULT 0, leave_carried REAL NOT NULL DEFAULT 0, leave_used_before REAL NOT NULL DEFAULT 0,
  hours_balance REAL NOT NULL DEFAULT 0,      -- opening balance: + worked extra, - owes hours
  note TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, grade_id) REFERENCES grades(account_id, id)
);
CREATE TABLE requests (
  account_id INTEGER NOT NULL REFERENCES accounts(id), id INTEGER NOT NULL, staff_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('annual_leave','day_off','work_shift','avoid_shift','study','absence')),
  start_date TEXT NOT NULL, end_date TEXT NOT NULL, shift_id INTEGER,
  hours REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined')),
  note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, staff_id) REFERENCES staff(account_id, id) ON DELETE CASCADE,
  FOREIGN KEY (account_id, shift_id) REFERENCES shifts(account_id, id)
);
CREATE TABLE pairs (
  account_id INTEGER NOT NULL REFERENCES accounts(id), id INTEGER NOT NULL, a_id INTEGER NOT NULL, b_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('apart_always','apart_try','together')),
  per_week REAL NOT NULL DEFAULT 2, until TEXT, CHECK (a_id <> b_id),
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, a_id) REFERENCES staff(account_id, id) ON DELETE CASCADE,
  FOREIGN KEY (account_id, b_id) REFERENCES staff(account_id, id) ON DELETE CASCADE
);
CREATE TABLE special_days (account_id INTEGER NOT NULL REFERENCES accounts(id), id INTEGER NOT NULL, date TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (account_id, id), UNIQUE (account_id, date));
CREATE TABLE settings (account_id INTEGER NOT NULL REFERENCES accounts(id), key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (account_id, key));
CREATE TABLE rosters (
  account_id INTEGER NOT NULL REFERENCES accounts(id), id INTEGER NOT NULL, start_date TEXT NOT NULL, days INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  staff_ids TEXT NOT NULL DEFAULT '[]', cells TEXT NOT NULL DEFAULT '{}', summary TEXT NOT NULL DEFAULT '{}',
  note TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), published_at TEXT,
  PRIMARY KEY (account_id, id)
);
CREATE TABLE changes (
  account_id INTEGER NOT NULL REFERENCES accounts(id), id INTEGER NOT NULL, roster_id INTEGER, at TEXT NOT NULL DEFAULT (datetime('now')),
  who TEXT NOT NULL DEFAULT '', what TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '[]', PRIMARY KEY (account_id, id)
);
CREATE INDEX changes_roster ON changes(account_id, roster_id, id);

INSERT INTO grades SELECT 1, id, name, short, grp, senior, junior, sort FROM old_grades;
INSERT INTO skills SELECT 1, id, name, sort FROM old_skills;
INSERT INTO shifts SELECT 1, id, code, name, start, end, break_mins, covers, colour, active, sort FROM old_shifts;
INSERT INTO staff SELECT 1, id, name, grade_id, contract, weekly_hours, counts, can_lead, not_counted_until, start_date, end_date, nights, weekends, days_off, blocked_shifts, prefers, likes, max_in_a_row, skills, leave_hours, leave_carried, leave_used_before, hours_balance, note, active FROM old_staff;
INSERT INTO requests SELECT 1, id, staff_id, kind, start_date, end_date, shift_id, hours, status, note, created_at FROM old_requests;
INSERT INTO pairs SELECT 1, id, a_id, b_id, kind, per_week, until FROM old_pairs;
INSERT INTO special_days SELECT 1, id, date, name FROM old_special_days;
INSERT INTO settings SELECT 1, key, value FROM old_settings;
INSERT INTO rosters SELECT 1, id, start_date, days, status, staff_ids, cells, summary, note, version, created_at, updated_at, published_at FROM old_rosters;
INSERT INTO changes SELECT 1, id, roster_id, at, who, what, detail FROM old_changes;

DROP TABLE old_changes; DROP TABLE old_rosters; DROP TABLE old_settings; DROP TABLE old_special_days; DROP TABLE old_pairs;
DROP TABLE old_requests; DROP TABLE old_staff; DROP TABLE old_shifts; DROP TABLE old_skills; DROP TABLE old_grades;
