// Compares effective EXECUTE privileges with the grant manifest (Step 0d, spec 2.1.4):
// a role holds EXECUTE on a function in public exactly when the function is on
// SECURITY_DEFINER_FUNCTIONS or INVOKER_FUNCTION_GRANTS and the role's base is in its
// executableBy. A function on both lists is a problem, and so is an invoker entry that is
// SECURITY DEFINER. Pure, so the planted-manifest test runs it without a database.
import type { InvokerFunctionGrants, SecurityDefinerFunction } from '../../packages/db/src/grants.ts';
import type { RoleBase } from '../../packages/db/src/roles.ts';

export interface FunctionPrivilegeRow {
  /** A group role, a LOGIN role or 'public'. */
  readonly role: string;
  readonly schema: string;
  readonly name: string;
  readonly identityArgs: string;
  readonly securityDefiner: boolean;
  readonly ok: boolean;
}

export function functionGrantProblems(
  rows: readonly FunctionPrivilegeRow[],
  baseOf: (role: string) => RoleBase | null,
  secdef: readonly SecurityDefinerFunction[],
  invoker: readonly InvokerFunctionGrants[],
): string[] {
  const problems = new Set<string>();
  const key = (f: { schema: string; name: string; identityArgs: string }) => `${f.schema}.${f.name}(${f.identityArgs})`;
  const secdefKeys = new Map(secdef.map((f) => [key(f), f]));
  const invokerKeys = new Map(invoker.map((f) => [key(f), f]));
  for (const k of secdefKeys.keys()) if (invokerKeys.has(k)) problems.add(`function ${k} is on both lists`);
  for (const r of rows) {
    const k = key(r);
    const entry = secdefKeys.get(k) ?? invokerKeys.get(k);
    if (invokerKeys.has(k) && r.securityDefiner) problems.add(`function ${k} is on INVOKER_FUNCTION_GRANTS but is SECURITY DEFINER`);
    const base = baseOf(r.role);
    const want = entry !== undefined && base !== null && entry.executableBy.includes(base);
    if (r.ok !== want) problems.add(`function ${k}: ${r.role} EXECUTE is ${r.ok}`);
  }
  const seen = new Set(rows.map(key));
  for (const k of invokerKeys.keys()) if (!seen.has(k)) problems.add(`function ${k} is on INVOKER_FUNCTION_GRANTS but not in the database`);
  return [...problems];
}
