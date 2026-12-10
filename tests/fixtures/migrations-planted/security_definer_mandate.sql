-- Planted: a SECURITY DEFINER function that writes mandate, executable by worker.
CREATE FUNCTION public.planted_write_mandate() RETURNS void LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, public AS $$
BEGIN
  INSERT INTO mandate (id) VALUES (1);
END $$;
GRANT EXECUTE ON FUNCTION public.planted_write_mandate() TO worker;
