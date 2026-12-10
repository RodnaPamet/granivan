-- Test-only stand-ins for the authority tables of docs/roadmap/02-architecture.md §3.4,
-- which later steps build. The harness applies this file as the migrator to each
-- template before the migrations, so a migration that grants on one of these names
-- finds the table, and tests/guards/lib/authority-grants.ts can read the grants. A step
-- that builds one of these tables in a trading database removes its line here in the
-- same pull request (packages/db/CLAUDE.md).
CREATE TABLE device_registry (id bigint PRIMARY KEY);
CREATE TABLE mandate         (id bigint PRIMARY KEY);
CREATE TABLE ladder_state    (id bigint PRIMARY KEY);
CREATE TABLE slot_authority  (id bigint PRIMARY KEY);
CREATE TABLE trading_state   (id bigint PRIMARY KEY);
CREATE TABLE trading_trigger (id bigint PRIMARY KEY);
CREATE TABLE promotion       (id bigint PRIMARY KEY);
