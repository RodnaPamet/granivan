// Detectors over the process registry and the deploy/config files (G28, OD-91), for
// tests/guards/signing-key-declared-only-by-signers.test.ts and
// tests/guards/no-process-declares-a-migrator-secret.test.ts.
import { declaredSecrets, secretNameProblems, type ProcessEntry } from '../../../packages/core/src/process-registry.ts';
import { leaves } from '../../../packages/runtime/src/config/check.ts';
import type { YamlMap } from '../../../packages/runtime/src/config/strict-yaml.ts';

const SIGNERS = ['validator-paper', 'validator-live'];

/** Only the two validator signers declare a signing key; desk declares no key; order-path names end in their binding. */
export function signingKeyProblems(processes: Readonly<Record<string, ProcessEntry>>): string[] {
  const out: string[] = [];
  for (const [name, entry] of Object.entries(processes)) {
    for (const s of declaredSecrets(entry)) {
      if (s.kind === 'signing-key' && !SIGNERS.includes(name)) out.push(`${name} declares the signing key ${s.name}`);
      if (!entry.orderPath && s.kind !== 'db-password') out.push(`desk declares ${s.name}, which is not a database password`);
    }
    if (entry.orderPath) for (const bad of secretNameProblems(entry)) out.push(`${name} declares ${bad}, which does not end in its binding`);
  }
  for (const signer of SIGNERS) {
    const entry = processes[signer];
    if (entry === undefined || !declaredSecrets(entry).some((s) => s.kind === 'signing-key')) out.push(`${signer} declares no signing key`);
  }
  return out;
}

const MIGRATOR = /db-migrator-|\bmigrator_(paper|live)\b/;

/** No registry secret and no configuration value names the migrator or its secret file. */
export function migratorProblems(processes: Readonly<Record<string, ProcessEntry>>, configs: Readonly<Record<string, YamlMap>>): string[] {
  const out: string[] = [];
  for (const [name, entry] of Object.entries(processes)) {
    for (const s of declaredSecrets(entry)) if (MIGRATOR.test(s.name)) out.push(`${name} declares the migrator secret ${s.name}`);
  }
  for (const [file, doc] of Object.entries(configs)) {
    for (const [keyPath, v] of leaves(doc)) if (typeof v === 'string' && MIGRATOR.test(v)) out.push(`${file}: ${keyPath} names the migrator`);
  }
  return out;
}
