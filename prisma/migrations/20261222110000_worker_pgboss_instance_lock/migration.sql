-- Fix of Step 0f's queue grants (20261210210200_queue_grants_and_tables): pg-boss's supervisor
-- prunes the instance registry on every pass, with or without its own registration
-- (registerInstance is off here). Of its two statements, deleteOldInstances is a plain DELETE,
-- which the worker's SELECT and DELETE cover; trimDeadInstances locks the rows it ranks with
-- FOR UPDATE SKIP LOCKED before it deletes them, and Postgres refuses a row lock without UPDATE
-- on at least one column of the table (42501). So about a minute after start every worker
-- logged queue.error with SQLSTATE 42501, and every minute after.
--
-- One column is enough for the lock, so the worker gets UPDATE on one: stopped_on, the column
-- pg-boss's own stop writes. Marking a row stopped is less than deleting it, which the worker
-- could already do. The group role covers worker_paper and worker_live alike, as Step 0f's
-- grants do.

GRANT UPDATE (stopped_on) ON pgboss.instance TO worker;
