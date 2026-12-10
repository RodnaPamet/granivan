-- Step 0e (spec 2.2.3, plan §5.7): the start check and the readiness check of every
-- process read current_database() and the database_binding row. Step 0d granted SELECT to
-- its five ledger roles; this grants it to the two other roles 0e connects with. SELECT
-- only: database_binding stays append-only and written once by its own migration.
GRANT SELECT ON public.database_binding TO desk, validator_review;
