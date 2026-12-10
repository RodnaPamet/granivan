// Identifier quoting for the few statements that cannot take parameters (CREATE ROLE,
// CREATE DATABASE, GRANT ... ON DATABASE). Only granivan's own names pass.
export function quoteIdent(name: string): string {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(name)) throw new Error(`quoteIdent: ${JSON.stringify(name)} is not a granivan identifier`);
  return `"${name}"`;
}

/** A literal for a value already checked to hold no quote (a SCRAM verifier, a JSON marker). */
export function quoteLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}
