-- "Carried over from last year" and "Taken this year before using this app" count only in the leave year in which they were written down.
-- leave_as_of is the day they were written down. Empty = not known: they always count, as before.
ALTER TABLE staff ADD COLUMN leave_as_of TEXT;
UPDATE staff SET leave_as_of = date('now') WHERE leave_carried <> 0 OR leave_used_before <> 0;
