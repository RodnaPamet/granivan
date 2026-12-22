// @granivan/executor: the VAULT sender (Step 1e). The reconciler is Step 1e2's.
export const PACKAGE_NAME = '@granivan/executor';
export { createExecutor, type Executor, type PassReport } from './run.ts';
export { JOURNAL_TRANSITIONS, WORKING_STATES } from './journal.ts';
export { UNKNOWN_SCOPE } from './send.ts';
