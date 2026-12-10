-- Step 0c, item 5: the owner's command inbox. Append-only for every role; desk may
-- INSERT the four columns it supplies and nothing else (no SELECT, so no RETURNING).
-- received_at comes from the database clock and body_hash is the content id of the body
-- (domain granivan.owner-command/1, as packages/core contentId computes it); both are
-- set by the trigger, and desk cannot name them. account_id null means binding-wide.
CREATE TABLE owner_command (
  command_id  uuid PRIMARY KEY,
  account_id  text NULL REFERENCES account (account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  received_at timestamptz NOT NULL,
  body        text NOT NULL
    CONSTRAINT owner_command_body_is_object CHECK (body IS JSON OBJECT)
    CONSTRAINT owner_command_body_size CHECK (octet_length(body) <= 65536),
  body_hash   text NOT NULL CONSTRAINT owner_command_body_hash_shape CHECK (body_hash ~ '^[0-9a-f]{64}$'),
  assertion   text NULL
    CONSTRAINT owner_command_assertion_is_object CHECK (assertion IS NULL OR assertion IS JSON OBJECT)
    CONSTRAINT owner_command_assertion_size CHECK (assertion IS NULL OR octet_length(assertion) <= 16384)
);
CREATE INDEX owner_command_account_received ON owner_command (account_id, received_at);

CREATE FUNCTION owner_command_stamp() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public AS $$
BEGIN
  NEW.received_at := clock_timestamp();
  NEW.body_hash := encode(sha256(convert_to('granivan.owner-command/1', 'UTF8') || '\x00'::bytea
                                 || convert_to(NEW.body, 'UTF8')), 'hex');
  RETURN NEW;
END $$;

CREATE TRIGGER owner_command_stamp BEFORE INSERT ON owner_command
  FOR EACH ROW EXECUTE FUNCTION owner_command_stamp();

SELECT granivan_make_append_only('owner_command');

GRANT INSERT (command_id, account_id, body, assertion) ON owner_command TO desk;
