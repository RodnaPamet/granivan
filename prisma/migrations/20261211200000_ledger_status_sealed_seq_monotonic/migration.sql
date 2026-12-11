-- Step 0H-review (finding F3): last_sealed_seq only rises. The verifiers' tail cross-check
-- compares a chain's last seq with the highest last_sealed_seq of its ledger_status rows
-- (OD-86); while a row's own role could lower its value, a cut tail could be hidden by the
-- sealer role that wrote it. A sealer seals increasing seqs on its own row, so GREATEST
-- (which ignores the first NULL) changes nothing for a correct writer. CREATE OR REPLACE
-- keeps the owner, the SECURITY DEFINER, the search_path and the grants of Step 0d's
-- function; only the body changes.
CREATE OR REPLACE FUNCTION public.ledger_status_write(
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
    last_sealed_seq    = CASE WHEN p_event = 'SUCCESS' THEN GREATEST(s.last_sealed_seq, p_sealed_seq)
                              ELSE s.last_sealed_seq END,
    last_success_at    = CASE WHEN p_event = 'SUCCESS' THEN v_now ELSE s.last_success_at END,
    last_failure_at    = CASE WHEN p_event = 'FAILURE' THEN v_now ELSE s.last_failure_at END,
    failure_code       = CASE WHEN p_event = 'FAILURE' THEN p_failure_code ELSE s.failure_code END
  WHERE s.chain_id = p_chain_id AND s.process_name = p_process_name;
  RETURN public.ledger_instant_text(v_now);
END $$;
