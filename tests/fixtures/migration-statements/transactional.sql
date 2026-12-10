-- COMMIT; in a comment, and in a string, are not statements
CREATE TABLE notes (body text DEFAULT 'COMMIT;');
CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF true THEN
    PERFORM 1;
  END IF;
END $$;
DO $$
BEGIN
  IF current_user IS NULL THEN
    RAISE EXCEPTION 'x';
  END IF;
END $$;
