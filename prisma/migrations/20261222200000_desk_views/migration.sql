-- Step 1h: the desk's read projections (architecture §3.2 DESK "read projections", §3.4, §9.1,
-- §9.2; G37, G44).
--
-- The desk reads nothing but these views (and the three account columns it already reads,
-- Step 0c), and appends to owner_command (Step 0c). Each view is a projection: it names its
-- columns, joins the account's alias, and leaves out every column that can carry the broker
-- account number or bytes another licence class owns (G19, G37):
--   - order_journal.order_body carries account_ref (the broker's account number): the view
--     builds the order's form from its legs, quantity, net limit, price effect and time in
--     force only; pre_send_positions and venue_quote_sha256 are left out;
--   - order_journal_event.evidence (the broker's own records) is left out;
--   - ledger_record.payload is read for recorder.cycle records only, and only the fields a
--     cycle's outcome needs (never its reconciled records, which carry the account read);
--     payload_refs is left out;
--   - reconciliation.body is read for its structures only.
-- Timestamps are rendered on the database as canonical instant text (microseconds, Z), and
-- sequence numbers as text, so no JSON number reaches the API (G1).
--
-- 1. desk_cycle: one row per sealed recorder.cycle record (G26: refusals and no-trade cycles
--    alike), with its refusal code and stage.
-- 2. desk_order: one row per order_journal row, with its order form.
-- 3. desk_journal_event: one row per order_journal_event, without its evidence.
-- 4. desk_position: one row per reconciliation, with its structures.
-- 5. desk_trigger: every trading_trigger row, held or cleared.
-- 6. desk_ledger_tail: an account chain's (chain_id, seq, type, written_at, record_hash), the SSE
--    tail's source (§9.2: an event carries projection and seq; a client resumes with
--    Last-Event-ID). No payload.
-- desk holds SELECT on the six views and nothing on the tables under them: the views run with
-- their owner's privileges, and none is updatable by desk (no INSERT, UPDATE or DELETE grant).

CREATE VIEW desk_cycle AS
SELECT r.chain_id,
       r.seq::text AS seq,
       to_char(r.written_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS written_at,
       a.account_id,
       a.alias AS account_alias,
       p.doc ->> 'cycle_id' AS cycle_id,
       p.doc ->> 'admitted_at' AS admitted_at,
       p.doc ->> 'outcome' AS outcome,
       CASE WHEN p.doc -> 'refusal' ->> 'status' = 'PRESENT' THEN p.doc -> 'refusal' ->> 'code' END AS refusal_code,
       CASE WHEN p.doc -> 'refusal' ->> 'status' = 'PRESENT' THEN p.doc -> 'refusal' ->> 'stage' END AS refusal_stage,
       p.doc ->> 'origin' AS origin,
       p.doc ->> 'plumbing_only' AS plumbing_only,
       CASE WHEN p.doc -> 'proposal' ->> 'status' = 'PRESENT' THEN p.doc -> 'proposal' ->> 'seq' END AS proposal_seq
  FROM public.ledger_record r
  JOIN public.account a ON a.account_id = r.chain_id
  CROSS JOIN LATERAL (SELECT r.payload::jsonb AS doc) p
 WHERE r.type = 'recorder.cycle';

CREATE VIEW desk_order AS
SELECT o.client_order_id,
       o.account_id,
       a.alias AS account_alias,
       o.binding,
       o.venue,
       o.intent,
       o.structure_id,
       o.origin,
       o.state,
       to_char(o.reserved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS reserved_at,
       to_char(o.send_attempted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS send_attempted_at,
       to_char(o.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at,
       jsonb_build_object(
         'legs', b.doc -> 'legs',
         'quantity', b.doc -> 'quantity',
         'net_limit', b.doc -> 'net_limit',
         'price_effect', b.doc -> 'price_effect',
         'time_in_force', b.doc -> 'time_in_force'
       )::text AS order_form
  FROM public.order_journal o
  JOIN public.account a ON a.account_id = o.account_id
  CROSS JOIN LATERAL (SELECT o.order_body::jsonb AS doc) b;

CREATE VIEW desk_journal_event AS
SELECT e.event_id::text AS event_id,
       e.account_id,
       a.alias AS account_alias,
       e.client_order_id,
       e.kind,
       e.from_state,
       e.to_state,
       to_char(e.recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS recorded_at
  FROM public.order_journal_event e
  JOIN public.account a ON a.account_id = e.account_id;

CREATE VIEW desk_position AS
SELECT r.reconciliation_id::text AS reconciliation_id,
       r.account_id,
       a.alias AS account_alias,
       r.reason,
       r.outcome,
       to_char(r.reconciled_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS reconciled_at,
       COALESCE(r.body::jsonb -> 'structures', '[]'::jsonb)::text AS structures
  FROM public.reconciliation r
  JOIN public.account a ON a.account_id = r.account_id;

CREATE VIEW desk_trigger AS
SELECT t.trigger_id::text AS trigger_id,
       t.account_id,
       a.alias AS account_alias,
       t.code,
       t.scope,
       t.structure_id,
       to_char(t.held_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS held_at,
       t.held_by,
       to_char(t.cleared_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cleared_at
  FROM public.trading_trigger t
  JOIN public.account a ON a.account_id = t.account_id;

CREATE VIEW desk_ledger_tail AS
SELECT r.chain_id,
       r.seq,
       r.type,
       to_char(r.written_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS written_at,
       r.record_hash
  FROM public.ledger_record r
  JOIN public.account a ON a.account_id = r.chain_id;

GRANT SELECT ON desk_cycle, desk_order, desk_journal_event, desk_position, desk_trigger, desk_ledger_tail TO desk;
