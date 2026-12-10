DO $body$
DECLARE n int;
BEGIN
  INSERT INTO t VALUES (1);
  COMMIT;
END $body$;
