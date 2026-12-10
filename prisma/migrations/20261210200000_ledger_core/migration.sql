-- Step 0d: the ledger core (docs/plans/prep/0c-0f/0d-spec.md §2.1-2.6). The chain table,
-- its one append function, the per-(chain, process) writable signal of OD-86 and its one
-- write function, the verdict function both languages call, the record hash in SQL, and
-- the vendor_blob tables of G43. Every function names its objects schema-qualified, runs
-- with a fixed search_path, and has PUBLIC's default EXECUTE revoked before the five
-- ledger roles are granted it. The single-writer guard
-- (tests/guards/ledger-writes-only-through-the-ledger-package.test.ts) allows the write
-- constructs below in this file only.

DO $$ BEGIN
  IF pg_catalog.getdatabaseencoding() <> 'UTF8' THEN
    RAISE EXCEPTION 'LEDGER_DATABASE_NOT_UTF8' USING DETAIL = pg_catalog.getdatabaseencoding();
  END IF;
END $$;

-- 2.1.1: payload and payload_refs are text: jsonb reorders keys and refuses \u0000, so the
-- stored form would differ from the hashed bytes. No foreign key on chain_id: 'system' is
-- not an account; ledger_append checks the chain.
CREATE TABLE public.ledger_record (
  chain_id       text        NOT NULL
    CONSTRAINT ledger_record_chain_id CHECK (chain_id = 'system' OR chain_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  seq            bigint      NOT NULL CONSTRAINT ledger_record_seq CHECK (seq >= 1),
  prev_hash      text        NOT NULL CONSTRAINT ledger_record_prev_hash CHECK (prev_hash ~ '^[0-9a-f]{64}$'),
  record_hash    text        NOT NULL CONSTRAINT ledger_record_record_hash CHECK (record_hash ~ '^[0-9a-f]{64}$'),
  type           text        NOT NULL
    CONSTRAINT ledger_record_type CHECK (type ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*(\.[a-z][a-z0-9]*(-[a-z0-9]+)*)*$' AND octet_length(type) <= 128),
  schema_version integer     NOT NULL CONSTRAINT ledger_record_schema_version CHECK (schema_version >= 1),
  payload        text        NOT NULL,
  payload_refs   text        NOT NULL,
  written_at     timestamptz NOT NULL,
  spool_id       text        NOT NULL
    CONSTRAINT ledger_record_spool_id CHECK (spool_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  CONSTRAINT ledger_record_pkey PRIMARY KEY (chain_id, seq),
  CONSTRAINT ledger_record_spool_id_key UNIQUE (spool_id)
);
SELECT granivan_make_append_only('ledger_record');

-- 2.2: the record hash, pure, so a test can feed it golden fields (0d2 relies on it). Text
-- becomes bytes only through convert_to(x, 'UTF8'), never a bytea cast (which reads
-- backslash escapes).
CREATE FUNCTION public.ledger_hash_field(v text) RETURNS bytea
  LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path = pg_catalog, pg_temp
  AS $$ SELECT pg_catalog.int4send(pg_catalog.octet_length(pg_catalog.convert_to(v, 'UTF8')))
               || pg_catalog.convert_to(v, 'UTF8') $$;
REVOKE ALL ON FUNCTION public.ledger_hash_field(text) FROM PUBLIC;

CREATE FUNCTION public.ledger_record_hash(
  p_chain_id text, p_seq bigint, p_prev_hash text, p_type text, p_schema_version integer,
  p_payload text, p_payload_refs text, p_written_at text, p_spool_id text) RETURNS text
  LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path = pg_catalog, pg_temp
  AS $$ SELECT pg_catalog.encode(pg_catalog.sha256(
      pg_catalog.convert_to('granivan.ledger-record/1', 'UTF8')
      || public.ledger_hash_field(p_chain_id)  || public.ledger_hash_field(p_seq::text)
      || public.ledger_hash_field(p_prev_hash) || public.ledger_hash_field(p_type)
      || public.ledger_hash_field(p_schema_version::text)
      || public.ledger_hash_field(p_payload)   || public.ledger_hash_field(p_payload_refs)
      || public.ledger_hash_field(p_written_at) || public.ledger_hash_field(p_spool_id)), 'hex') $$;
REVOKE ALL ON FUNCTION public.ledger_record_hash(text, bigint, text, text, integer, text, text, text, text) FROM PUBLIC;

CREATE FUNCTION public.ledger_instant_text(t timestamptz) RETURNS text
  LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path = pg_catalog, pg_temp
  AS $$ SELECT pg_catalog.to_char(t AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') $$;
REVOKE ALL ON FUNCTION public.ledger_instant_text(timestamptz) FROM PUBLIC;

-- The closed licence list (§16), once in SQL; ledger_append alone calls it. The table
-- CHECKs below list the same values as literals (a CHECK that calls a function needs
-- EXECUTE for every inserter). licence-enum.test.ts compares all three with LicenceClass.
CREATE FUNCTION public.ledger_licence_classes() RETURNS text[]
  LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, pg_temp
  AS $$ SELECT ARRAY['OWN','IBKR','ALPACA_BROKERAGE','ALPACA_MSA','THETADATA','PUBLIC']::text[] $$;
REVOKE ALL ON FUNCTION public.ledger_licence_classes() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.ledger_hash_field(text),
  public.ledger_record_hash(text, bigint, text, text, integer, text, text, text, text),
  public.ledger_instant_text(timestamptz), public.ledger_licence_classes()
  TO worker, validator, executor, registrar, updater;

-- 2.3: the one append path. The lock is two int4 keys: the namespace 'ledg' and the first
-- 32 bits of SHA-256(chain_id). written_at is clock_timestamp() read after the lock, so
-- overlapping transactions store it in seq order. Canonical form is checked by the
-- sealing APIs and the verifier, not here.
CREATE FUNCTION public.ledger_append(
  p_chain_id text, p_type text, p_schema_version integer, p_payload text, p_payload_refs text,
  p_spool_id text, p_lock_timeout_ms integer)
RETURNS TABLE (seq bigint, record_hash text, written_at text, replayed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_old public.ledger_record%ROWTYPE;
  v_last_seq bigint; v_last_hash text; v_last_at timestamptz;
  v_at timestamptz; v_at_text text; v_seq bigint; v_prev text; v_hash text;
  v_saved_lock_timeout text; v_ref json;
BEGIN
  IF p_chain_id IS NULL OR p_type IS NULL OR p_schema_version IS NULL OR p_payload IS NULL
     OR p_payload_refs IS NULL OR p_spool_id IS NULL OR p_lock_timeout_ms IS NULL
     OR p_lock_timeout_ms < 1 OR p_lock_timeout_ms > 60000 THEN
    RAISE EXCEPTION 'LEDGER_ARGUMENT_INVALID' USING ERRCODE = '22023';
  END IF;
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'LEDGER_ISOLATION_INVALID' USING ERRCODE = '25001',
      DETAIL = pg_catalog.current_setting('transaction_isolation');
  END IF;
  IF NOT (p_payload IS JSON OBJECT) THEN
    RAISE EXCEPTION 'LEDGER_PAYLOAD_INVALID' USING ERRCODE = '22023';
  END IF;
  IF NOT (p_payload_refs IS JSON ARRAY) THEN
    RAISE EXCEPTION 'LEDGER_PAYLOAD_REFS_INVALID' USING ERRCODE = '22023';
  END IF;
  FOR v_ref IN SELECT e FROM pg_catalog.json_array_elements(p_payload_refs::json) AS e LOOP
    IF pg_catalog.json_typeof(v_ref) <> 'object'
       OR (SELECT pg_catalog.array_agg(k ORDER BY k) FROM pg_catalog.json_object_keys(v_ref) AS k)
          IS DISTINCT FROM ARRAY['licence','sha256']::text[]
       OR pg_catalog.json_typeof(v_ref -> 'sha256') <> 'string'
       OR pg_catalog.json_typeof(v_ref -> 'licence') <> 'string'
       OR NOT ((v_ref ->> 'sha256') ~ '^[0-9a-f]{64}$') THEN
      RAISE EXCEPTION 'LEDGER_PAYLOAD_REFS_INVALID' USING ERRCODE = '22023';
    END IF;
    IF NOT ((v_ref ->> 'licence') = ANY (public.ledger_licence_classes())) THEN
      RAISE EXCEPTION 'LEDGER_LICENCE_UNKNOWN' USING ERRCODE = '22023', DETAIL = v_ref ->> 'licence';
    END IF;
  END LOOP;
  IF p_chain_id <> 'system'
     AND NOT EXISTS (SELECT 1 FROM public.account a WHERE a.account_id = p_chain_id) THEN
    RAISE EXCEPTION 'LEDGER_CHAIN_UNKNOWN' USING ERRCODE = '22023';
  END IF;

  v_saved_lock_timeout := pg_catalog.current_setting('lock_timeout');
  PERFORM pg_catalog.set_config('lock_timeout', p_lock_timeout_ms::text || 'ms', true);
  PERFORM pg_catalog.pg_advisory_xact_lock(1818584167,
    ('x' || pg_catalog.substr(pg_catalog.encode(pg_catalog.sha256(
       pg_catalog.convert_to(p_chain_id, 'UTF8')), 'hex'), 1, 8))::bit(32)::integer);
  PERFORM pg_catalog.set_config('lock_timeout', v_saved_lock_timeout, true);

  SELECT * INTO v_old FROM public.ledger_record r WHERE r.spool_id = p_spool_id;
  IF FOUND THEN
    IF v_old.chain_id <> p_chain_id OR v_old.type <> p_type OR v_old.schema_version <> p_schema_version
       OR v_old.payload <> p_payload OR v_old.payload_refs <> p_payload_refs THEN
      RAISE EXCEPTION 'LEDGER_SPOOL_CORRUPT' USING ERRCODE = '23505',
        DETAIL = 'spool_id repeated with different content';
    END IF;
    RETURN QUERY SELECT v_old.seq, v_old.record_hash, public.ledger_instant_text(v_old.written_at), true;
    RETURN;
  END IF;

  SELECT r.seq, r.record_hash, r.written_at INTO v_last_seq, v_last_hash, v_last_at
    FROM public.ledger_record r WHERE r.chain_id = p_chain_id ORDER BY r.seq DESC LIMIT 1;
  v_at := pg_catalog.clock_timestamp();
  IF v_last_at IS NOT NULL AND v_at < v_last_at THEN
    RAISE EXCEPTION 'LEDGER_CLOCK_REGRESSION' USING ERRCODE = '22008';
  END IF;
  v_seq := COALESCE(v_last_seq, 0) + 1;
  v_prev := COALESCE(v_last_hash, pg_catalog.repeat('0', 64));
  v_at_text := public.ledger_instant_text(v_at);
  v_hash := public.ledger_record_hash(p_chain_id, v_seq, v_prev, p_type, p_schema_version,
                                      p_payload, p_payload_refs, v_at_text, p_spool_id);
  INSERT INTO public.ledger_record (chain_id, seq, prev_hash, record_hash, type, schema_version,
                                    payload, payload_refs, written_at, spool_id)
    VALUES (p_chain_id, v_seq, v_prev, v_hash, p_type, p_schema_version,
            p_payload, p_payload_refs, v_at, p_spool_id);
  RETURN QUERY SELECT v_seq, v_hash, v_at_text, false;
END
$$;
REVOKE ALL ON FUNCTION public.ledger_append(text, text, integer, text, text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ledger_append(text, text, integer, text, text, text, integer)
  TO worker, validator, executor, registrar, updater;

GRANT SELECT ON public.ledger_record TO worker, validator, executor, registrar, updater;

-- 2.5 (OD-86): one row per (chain, sealing process), updated in place and only through
-- ledger_status_write, bound to the LOGIN role (session_user) that created it.
-- last_attempt records the order of the writes, not of the clock (a clock that steps
-- back cannot hide a failure behind an earlier success).
CREATE TABLE public.ledger_status (
  chain_id           text        NOT NULL
    CONSTRAINT ledger_status_chain_id CHECK (chain_id = 'system' OR chain_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  process_name       text        NOT NULL
    CONSTRAINT ledger_status_process_name CHECK (process_name ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*$' AND octet_length(process_name) <= 63),
  owner_role         text        NOT NULL,
  last_attempt       text        NULL CONSTRAINT ledger_status_last_attempt CHECK (last_attempt IN ('SUCCESS', 'FAILURE')),
  last_sealed_seq    bigint      NULL CONSTRAINT ledger_status_last_sealed_seq CHECK (last_sealed_seq >= 1),
  last_success_at    timestamptz NULL,
  last_failure_at    timestamptz NULL,
  failure_code       text        NULL CONSTRAINT ledger_status_failure_code CHECK (failure_code ~ '^[A-Z][A-Z0-9_]{0,63}$'),
  sealer_seen_at     timestamptz NOT NULL,
  oldest_unsealed_at timestamptz NULL,
  created_at         timestamptz NOT NULL,
  CONSTRAINT ledger_status_pkey PRIMARY KEY (chain_id, process_name),
  CONSTRAINT ledger_status_failure_pair CHECK ((last_failure_at IS NULL) = (failure_code IS NULL)),
  CONSTRAINT ledger_status_success_pair CHECK ((last_success_at IS NULL) = (last_sealed_seq IS NULL)),
  CONSTRAINT ledger_status_attempt_pair CHECK ((last_attempt IS NULL) = (last_success_at IS NULL AND last_failure_at IS NULL))
);
GRANT SELECT ON public.ledger_status TO worker, validator, executor, registrar, updater;
-- Seam check S1 (2026-12-10): the sealer's start check reads the binding.
GRANT SELECT ON public.database_binding TO worker, validator, executor, registrar, updater;

CREATE FUNCTION public.ledger_status_write(
  p_chain_id text, p_process_name text, p_event text, p_sealed_seq bigint,
  p_failure_code text, p_oldest_unsealed_at timestamptz)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_now timestamptz := pg_catalog.clock_timestamp(); v_owner text;
BEGIN
  IF p_chain_id IS NULL OR p_process_name IS NULL OR p_event IS NULL
     OR p_event NOT IN ('SEEN', 'SUCCESS', 'FAILURE')
     OR (p_event = 'SUCCESS') <> (p_sealed_seq IS NOT NULL)
     OR (p_event = 'FAILURE') <> (p_failure_code IS NOT NULL)
     OR p_oldest_unsealed_at > v_now THEN
    RAISE EXCEPTION 'LEDGER_ARGUMENT_INVALID' USING ERRCODE = '22023';
  END IF;
  SELECT s.owner_role INTO v_owner FROM public.ledger_status s
    WHERE s.chain_id = p_chain_id AND s.process_name = p_process_name FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.ledger_status (chain_id, process_name, owner_role, sealer_seen_at,
                                      oldest_unsealed_at, created_at)
      VALUES (p_chain_id, p_process_name, session_user::text, v_now, p_oldest_unsealed_at, v_now)
      ON CONFLICT (chain_id, process_name) DO NOTHING;
    SELECT s.owner_role INTO v_owner FROM public.ledger_status s
      WHERE s.chain_id = p_chain_id AND s.process_name = p_process_name FOR UPDATE;
  END IF;
  IF v_owner <> session_user::text THEN
    RAISE EXCEPTION 'LEDGER_STATUS_NOT_OWNER' USING ERRCODE = '42501',
      DETAIL = pg_catalog.format('row (%s, %s) belongs to another role', p_chain_id, p_process_name);
  END IF;
  UPDATE public.ledger_status s SET
    sealer_seen_at     = v_now,
    oldest_unsealed_at = p_oldest_unsealed_at,
    last_attempt       = CASE WHEN p_event = 'SEEN' THEN s.last_attempt ELSE p_event END,
    last_sealed_seq    = CASE WHEN p_event = 'SUCCESS' THEN p_sealed_seq ELSE s.last_sealed_seq END,
    last_success_at    = CASE WHEN p_event = 'SUCCESS' THEN v_now ELSE s.last_success_at END,
    last_failure_at    = CASE WHEN p_event = 'FAILURE' THEN v_now ELSE s.last_failure_at END,
    failure_code       = CASE WHEN p_event = 'FAILURE' THEN p_failure_code ELSE s.failure_code END
  WHERE s.chain_id = p_chain_id AND s.process_name = p_process_name;
  RETURN public.ledger_instant_text(v_now);
END $$;
REVOKE ALL ON FUNCTION public.ledger_status_write(text, text, text, bigint, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ledger_status_write(text, text, text, bigint, text, timestamptz)
  TO worker, validator, executor, registrar, updater;

-- The one verdict rule for TypeScript and Python, read against the database clock. A row
-- created by another LOGIN role is never trusted (UNKNOWN/NOT_OWNER).
CREATE FUNCTION public.ledger_writable(p_chain_id text, p_process_name text,
                                       p_seen_limit_ms integer, p_unsealed_limit_ms integer)
RETURNS TABLE (verdict text, reason text)
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
  WITH now_ AS (SELECT pg_catalog.clock_timestamp() AS t),
       row_ AS (SELECT s.* FROM public.ledger_status s
                 WHERE s.chain_id = p_chain_id AND s.process_name = p_process_name),
       v AS (
         SELECT CASE
           WHEN p_seen_limit_ms IS NULL OR p_seen_limit_ms < 1
             OR p_unsealed_limit_ms IS NULL OR p_unsealed_limit_ms < 1         THEN 'LIMIT_INVALID'
           WHEN r.chain_id IS NULL                                             THEN 'NO_ROW'
           WHEN r.owner_role <> session_user::text                             THEN 'NOT_OWNER'
           WHEN r.last_attempt = 'FAILURE'                                     THEN 'LATEST_ATTEMPT_FAILED'
           WHEN r.sealer_seen_at < n.t - pg_catalog.make_interval(secs => p_seen_limit_ms / 1000.0)
                                                                               THEN 'SEALER_STALE'
           WHEN r.oldest_unsealed_at IS NOT NULL
            AND r.oldest_unsealed_at < n.t - pg_catalog.make_interval(secs => p_unsealed_limit_ms / 1000.0)
                                                                               THEN 'UNSEALED_TOO_OLD'
           ELSE 'OK' END AS reason
         FROM now_ n LEFT JOIN row_ r ON true)
  SELECT CASE v.reason WHEN 'OK' THEN 'WRITABLE'
                       WHEN 'LIMIT_INVALID' THEN 'UNKNOWN' WHEN 'NO_ROW' THEN 'UNKNOWN'
                       WHEN 'NOT_OWNER' THEN 'UNKNOWN'
                       ELSE 'UNWRITABLE' END, v.reason
  FROM v
$$;
REVOKE ALL ON FUNCTION public.ledger_writable(text, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ledger_writable(text, text, integer, integer)
  TO worker, validator, executor, registrar, updater;

-- 2.6 (G43, G19): vendor-licensed bytes by hash. UPDATE is refused for every role; DELETE
-- stays open for Step 6h's purge. IBKR-class bytes have their own table, readable and
-- writable by validator and executor only (SELECT is needed by put's ON CONFLICT).
CREATE FUNCTION public.vendor_blob_refuse_update() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN RAISE EXCEPTION 'VENDOR_BLOB_IMMUTABLE' USING ERRCODE = 'restrict_violation'; END $$;
REVOKE ALL ON FUNCTION public.vendor_blob_refuse_update() FROM PUBLIC;

CREATE TABLE public.vendor_blob (
  licence   text        NOT NULL
    CONSTRAINT vendor_blob_licence CHECK (licence IN ('OWN', 'ALPACA_BROKERAGE', 'ALPACA_MSA', 'THETADATA', 'PUBLIC')),
  sha256    text        NOT NULL CONSTRAINT vendor_blob_sha256 CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  bytes     bytea       NOT NULL,
  stored_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  CONSTRAINT vendor_blob_hash CHECK (sha256 = pg_catalog.encode(pg_catalog.sha256(bytes), 'hex')),
  CONSTRAINT vendor_blob_licence_sha256_key UNIQUE (licence, sha256)
);
CREATE TABLE public.vendor_blob_ibkr (
  licence   text        NOT NULL CONSTRAINT vendor_blob_ibkr_licence CHECK (licence = 'IBKR'),
  sha256    text        NOT NULL CONSTRAINT vendor_blob_ibkr_sha256 CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  bytes     bytea       NOT NULL,
  stored_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  CONSTRAINT vendor_blob_ibkr_hash CHECK (sha256 = pg_catalog.encode(pg_catalog.sha256(bytes), 'hex')),
  CONSTRAINT vendor_blob_ibkr_licence_sha256_key UNIQUE (licence, sha256)
);
CREATE TRIGGER vendor_blob_no_update BEFORE UPDATE ON public.vendor_blob
  FOR EACH ROW EXECUTE FUNCTION public.vendor_blob_refuse_update();
CREATE TRIGGER vendor_blob_ibkr_no_update BEFORE UPDATE ON public.vendor_blob_ibkr
  FOR EACH ROW EXECUTE FUNCTION public.vendor_blob_refuse_update();
GRANT SELECT, INSERT ON public.vendor_blob_ibkr TO validator, executor;
