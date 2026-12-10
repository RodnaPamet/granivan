// Which commit a migration-safety run compares against: "main" before this change
// (Step 0c2). Pure; the git reads are the caller's.
//
// - pull_request: GITHUB_SHA is the merge commit of the head into the base tip, so its
//   first parent is main as this change would land on it.
// - push to main: github.event.before, the tip before the push.
// - workflow_dispatch on main: the parent of the tip.
// Anything else, or a base that cannot be found, is refused: never a vacuous pass.
import { BaseError } from './migration-changes.ts';

export interface BaseInput {
  readonly event: string;
  readonly ref: string;
  /** The parents of HEAD, as git lists them. */
  readonly headParents: readonly string[];
  /** github.event.before on a push. */
  readonly before: string;
}

const SHA = /^[0-9a-f]{40}$/;

export function resolveBase(i: BaseInput): string {
  switch (i.event) {
    case 'pull_request': {
      if (i.headParents.length !== 2) throw new BaseError('MIGRATION_BASE_MISSING', `a pull_request head with ${i.headParents.length} parents is not a merge commit`);
      return i.headParents[0] as string;
    }
    case 'push': {
      if (i.ref !== 'refs/heads/main') throw new BaseError('MIGRATION_BASE_MISSING', `a push to ${i.ref} is not checked`);
      if (!SHA.test(i.before) || /^0+$/.test(i.before)) throw new BaseError('MIGRATION_BASE_MISSING', `the push has no earlier tip (before=${JSON.stringify(i.before)})`);
      return i.before;
    }
    case 'workflow_dispatch': {
      if (i.ref !== 'refs/heads/main') throw new BaseError('MIGRATION_DISPATCH_NOT_MAIN', `${i.ref} is checked by its pull request`);
      const parent = i.headParents[0];
      if (parent === undefined) throw new BaseError('MIGRATION_BASE_MISSING', 'main\'s tip has no parent in this checkout');
      return parent;
    }
    default:
      throw new BaseError('MIGRATION_BASE_MISSING', `the event ${JSON.stringify(i.event)} has no base`);
  }
}
