-- Step 0f: the worker's own queue tables, its heartbeat functions, and its grants on the
-- pg-boss schema. Only the worker group holds anything here (G48): the Executor and the
-- Validator take no work from the queue. Every object is schema-qualified; no file-level
-- search_path is set (it would stay in force for the rest of the runner's transaction).

-- One row per job class and idempotency key: the claim that makes a run happen once.
CREATE TABLE public.job_idempotency (
  job_class        text        NOT NULL CONSTRAINT job_idempotency_job_class CHECK (job_class ~ '^[a-z][a-z0-9-]{0,62}$'),
  idempotency_key  text        NOT NULL CONSTRAINT job_idempotency_key CHECK (length(idempotency_key) BETWEEN 1 AND 200 AND idempotency_key ~ '^[A-Za-z0-9:._-]+$'),
  enqueued_at      timestamptz NOT NULL DEFAULT now(),
  job_id           uuid        NULL,
  completed_at     timestamptz NULL,
  completed_job_id uuid        NULL,
  failed_at        timestamptz NULL,
  failed_code      text        NULL CONSTRAINT job_idempotency_failed_code CHECK (failed_code ~ '^[A-Z][A-Z0-9_]{0,63}$'),
  CONSTRAINT job_idempotency_pkey PRIMARY KEY (job_class, idempotency_key),
  CONSTRAINT job_idempotency_completed_pair CHECK ((completed_at IS NULL) = (completed_job_id IS NULL)),
  CONSTRAINT job_idempotency_failed_pair CHECK ((failed_at IS NULL) = (failed_code IS NULL)),
  CONSTRAINT job_idempotency_one_outcome CHECK (completed_at IS NULL OR failed_at IS NULL)
);

-- Proof of work: one row per worker process and job class, written only after a real run.
CREATE TABLE public.worker_heartbeat (
  process_name     text        NOT NULL CONSTRAINT worker_heartbeat_process CHECK (process_name ~ '^worker-(paper|live)$'),
  job_class        text        NOT NULL CONSTRAINT worker_heartbeat_job_class CHECK (job_class ~ '^[a-z][a-z0-9-]{0,62}$'),
  watch_since      timestamptz NOT NULL DEFAULT now(),
  last_job_id      uuid        NULL,
  last_finished_at timestamptz NULL,
  CONSTRAINT worker_heartbeat_pkey PRIMARY KEY (process_name, job_class)
);

-- The only writer of worker_heartbeat: database time, the caller's own process only.
CREATE FUNCTION public.worker_heartbeat_record(p_job_class text, p_job_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  INSERT INTO public.worker_heartbeat (process_name, job_class, last_job_id, last_finished_at)
  VALUES (pg_catalog.replace(session_user, '_', '-'), p_job_class, p_job_id, pg_catalog.now())
  ON CONFLICT (process_name, job_class) DO UPDATE
    SET last_job_id = EXCLUDED.last_job_id, last_finished_at = pg_catalog.now();
$$;

-- At start, for every watched class: the row from which staleness is measured.
CREATE FUNCTION public.worker_heartbeat_watch(p_job_class text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  INSERT INTO public.worker_heartbeat (process_name, job_class)
  VALUES (pg_catalog.replace(session_user, '_', '-'), p_job_class)
  ON CONFLICT DO NOTHING;
$$;

REVOKE ALL ON FUNCTION public.worker_heartbeat_record(text, uuid), public.worker_heartbeat_watch(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.worker_heartbeat_record(text, uuid), public.worker_heartbeat_watch(text) TO worker;

GRANT SELECT, INSERT, UPDATE ON public.job_idempotency TO worker;
GRANT SELECT ON public.worker_heartbeat TO worker;

-- pg-boss, for the features the adapter turns on (supervise, schedule; no LISTEN, no
-- instance registry, no queue stats, no warnings, no reindex). Derived from its SQL
-- builders and proved by running every path as worker (tests/db/queue-runtime-grants.test.ts).
GRANT USAGE ON SCHEMA pgboss TO worker;
GRANT SELECT, INSERT, UPDATE, DELETE ON pgboss.job, pgboss.job_common, pgboss.queue, pgboss.schedule,
  pgboss.subscription, pgboss.job_dependency TO worker;
GRANT SELECT ON pgboss.version, pgboss.bam TO worker;
GRANT UPDATE (cron_on, flow_on, reindex_on, monitor_backoff_on) ON pgboss.version TO worker;
GRANT SELECT, DELETE ON pgboss.instance TO worker;
GRANT EXECUTE ON FUNCTION pgboss.create_queue(text, jsonb), pgboss.job_now() TO worker;
