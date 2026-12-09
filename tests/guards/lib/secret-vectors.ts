// evals/secret-patterns/vectors.json, typed, and .secret-patterns, loaded: the shared
// inputs of the secret-scan guards. A must_fire text is built from its parts at test
// time, so that no file in the repository carries a planted secret whole.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadSecretPatterns, type SecretPattern } from '../../../scripts/ci/lib/secret-scan.ts';
import { REPO_ROOT } from '../../helpers/repo-files.ts';

export const SECRET_FAMILIES = ['alpaca', 'ibkr', 'thetadata', 'anthropic', 'jev', 'ed25519', 'apns', 'generic'] as const;
export type SecretFamily = (typeof SECRET_FAMILIES)[number];

export interface MustFire {
  name: string;
  family: SecretFamily;
  rules: string[];
  text: string;
}

export interface MustNotFire {
  name: string;
  text: string;
}

export const VECTORS_PATH = 'evals/secret-patterns/vectors.json';

interface RawVectors {
  format: string;
  must_fire: { name: string; family: SecretFamily; rules: string[]; parts: string[] }[];
  must_not_fire: MustNotFire[];
}

export function readSecretVectors(): { format: string; mustFire: MustFire[]; mustNotFire: MustNotFire[] } {
  const raw = JSON.parse(readFileSync(resolve(REPO_ROOT, VECTORS_PATH), 'utf8')) as RawVectors;
  return {
    format: raw.format,
    mustFire: raw.must_fire.map((v) => ({ name: v.name, family: v.family, rules: v.rules, text: v.parts.join('') })),
    mustNotFire: raw.must_not_fire,
  };
}

export function readRepoSecretPatterns(): SecretPattern[] {
  return loadSecretPatterns(readFileSync(resolve(REPO_ROOT, '.secret-patterns'), 'utf8'));
}
