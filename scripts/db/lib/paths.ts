// The repository paths the migration checks read, resolved from this file's location so
// a copy of the work tree (the orchestrator's base tree) reads its own files.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const MIGRATIONS_DIR = join(REPO_ROOT, 'prisma', 'migrations');
export const SCHEMA_DIR = join(REPO_ROOT, 'prisma', 'schema');
export const GENERATED_CLIENT_DIR = join(REPO_ROOT, 'packages', 'db', 'src', 'generated', 'prisma');
export const PRISMA_CLI = join(REPO_ROOT, 'node_modules', 'prisma', 'build', 'index.js');
export const DIFF_CONFIG = join(REPO_ROOT, 'scripts', 'db', 'prisma-diff.config.ts');
