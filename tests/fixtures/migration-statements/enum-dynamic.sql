DO $$
BEGIN
  EXECUTE format('ALTER TYPE %I ADD VALUE %L', 'leg_side', 'NEW');
END $$;
