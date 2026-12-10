// The statement splitter sees statements, not text: quotes, dollar bodies and comments
// hide nothing and invent nothing.
import { classifyStatement, splitSqlStatements } from './migration-sql.ts';

const kinds = (sql: string) => splitSqlStatements(sql).map((s) => [s.text.slice(0, 24), classifyStatement(s), s.inDo]);

test('quotes, E-strings, quoted identifiers, dollar bodies and comments', () => {
  const sql = `SELECT 'a;b', E'it\\'s;', "x;y" FROM t; -- COMMIT;
/* COMMIT; /* nested */ */ CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $fn$ BEGIN COMMIT; END $fn$;
SELECT 2`;
  expect(splitSqlStatements(sql).map((s) => s.text.slice(0, 15))).toEqual(["SELECT 'a;b', E", 'CREATE FUNCTION', 'SELECT 2']);
  expect(kinds(sql).every(([, k]) => k === 'other')).toBe(true);
});

test('a COMMIT after a comment line, and one after a dollar body, are found', () => {
  expect(kinds('-- harmless\nCOMMIT;')).toEqual([['COMMIT', 'transaction-control', false]]);
  expect(kinds("SELECT $$;$$;COMMIT;")).toEqual([
    ['SELECT $$;$$', 'other', false],
    ['COMMIT', 'transaction-control', false],
  ]);
});

test('a DO body is split, and a COMMIT inside it is found; its BEGIN and END are not', () => {
  const sql = `DO $$ DECLARE n int; BEGIN IF true THEN PERFORM 1; END IF; COMMIT; END $$;`;
  const k = kinds(sql);
  expect(k[0]).toEqual(['DO $$ DECLARE n int; BEG', 'other', false]);
  expect(k.filter(([, kind]) => kind === 'transaction-control')).toEqual([['COMMIT', 'transaction-control', true]]);
});

test('statements that cannot run in a transaction', () => {
  expect(kinds('CREATE INDEX CONCURRENTLY i ON t (a); VACUUM t; CREATE DATABASE x').map(([, k]) => k)).toEqual([
    'not-transactional',
    'not-transactional',
    'not-transactional',
  ]);
});
