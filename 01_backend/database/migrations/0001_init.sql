-- Ward roster database. No birthdays, addresses, phone numbers or health details are stored.
CREATE TABLE grades (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, short TEXT NOT NULL,
  grp TEXT NOT NULL CHECK (grp IN ('registered','support','student')),
  senior INTEGER NOT NULL DEFAULT 0, junior INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE skills (id INTEGER PRIMARY KEY, name TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE shifts (
  id INTEGER PRIMARY KEY, code TEXT NOT NULL, name TEXT NOT NULL,
  start TEXT NOT NULL, end TEXT NOT NULL, break_mins INTEGER NOT NULL DEFAULT 0,
  covers TEXT NOT NULL,                       -- JSON list drawn from am, pm, night; empty = office day, not on the ward floor
  colour TEXT NOT NULL DEFAULT 'day', active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE staff (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, grade_id INTEGER NOT NULL REFERENCES grades(id),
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
  note TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE requests (
  id INTEGER PRIMARY KEY, staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('annual_leave','day_off','work_shift','avoid_shift','study','absence')),
  start_date TEXT NOT NULL, end_date TEXT NOT NULL, shift_id INTEGER REFERENCES shifts(id) ON DELETE SET NULL,
  hours REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined')),
  note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX requests_dates ON requests(start_date, end_date);
CREATE TABLE pairs (
  id INTEGER PRIMARY KEY,
  a_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  b_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('apart_always','apart_try','together')),
  per_week REAL NOT NULL DEFAULT 2, until TEXT, CHECK (a_id <> b_id)
);
CREATE TABLE special_days (id INTEGER PRIMARY KEY, date TEXT NOT NULL UNIQUE, name TEXT NOT NULL);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- One row per roster. All shifts sit in one JSON value, so a save costs one row write.
CREATE TABLE rosters (
  id INTEGER PRIMARY KEY, start_date TEXT NOT NULL, days INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  staff_ids TEXT NOT NULL DEFAULT '[]', cells TEXT NOT NULL DEFAULT '{}', summary TEXT NOT NULL DEFAULT '{}',
  note TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), published_at TEXT
);
CREATE INDEX rosters_start ON rosters(start_date);
CREATE TABLE changes (
  id INTEGER PRIMARY KEY, roster_id INTEGER, at TEXT NOT NULL DEFAULT (datetime('now')), who TEXT NOT NULL DEFAULT '',
  what TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX changes_roster ON changes(roster_id, id);
CREATE TABLE login_fails (id INTEGER PRIMARY KEY, who TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX login_fails_who ON login_fails(who, at);
