-- Step 1g0 (item 7; architecture §3.4, §5.5; OD-88): the worker places the calendar hold.
--
-- The worker's daily calendar check, and a cycle refused because the session table does not
-- cover its day, hold the account REDUCING with CALENDAR_NOT_COVERED (Step 1g0 items 4 and 6).
-- The worker gets INSERT on the four columns a hold names and nothing else on trading_trigger:
-- no SELECT, no UPDATE (it can never clear a hold; only executor clears, after the owner's
-- signed lift, Step 1g), and DELETE and TRUNCATE stay refused for every role by the table's
-- trigger. held_at and held_by are stamped by the database (trading_trigger_stamp), so the
-- row names the worker's login role. Step 1g's stale-data hold uses the same grant.

GRANT INSERT (account_id, code, scope, structure_id) ON trading_trigger TO worker;
