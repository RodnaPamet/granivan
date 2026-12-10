CREATE TYPE leg_side AS ENUM ('BUY', 'SELL');
ALTER TYPE leg_side ADD VALUE 'CLOSE';
-- a comment that mentions ALTER TYPE leg_side ADD VALUE 'X' BEFORE 'BUY'; is not a statement
ALTER TYPE leg_side ADD VALUE IF NOT EXISTS 'CLOSE';
CREATE TYPE pgboss.job_state AS ENUM ('created', 'active');
