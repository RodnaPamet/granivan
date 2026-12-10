// The configuration reader (Step 0e, spec 2.0): the only I/O behind the pure checker. It
// reads the configuration file, lists the secrets directory, lstats the declared files the
// checker judges at start, and reads the bytes of the start-required ones. A file with the
// `readiness-checked` or `live-connection` policy is neither opened nor stat-ed here: the
// signing key is the readiness check's, and desk's live password stays untouched while the
// brake holds (spec 2.3, 2.5.1).
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { declaredSecrets, type ProcessEntry } from '@granivan/core';
import { SECRET_MAX_BYTES, type SecretStat, type SecretsSnapshot } from './check.ts';
import { ConfigRefusal } from './refusal.ts';

export interface SecretsFs {
  readdir(dir: string): string[];
  lstat(file: string): SecretStat;
  read(file: string): Uint8Array;
}

export const nodeSecretsFs: SecretsFs = {
  readdir: (dir) => readdirSync(dir),
  lstat: (file) => {
    const s = lstatSync(file);
    return { isFile: s.isFile(), isSymbolicLink: s.isSymbolicLink(), mode: s.mode, size: s.size };
  },
  read: (file) => readFileSync(file),
};

/** The names in the secrets directory; an absent directory holds none. */
export function listSecretsDir(root: string, fs: SecretsFs = nodeSecretsFs): string[] {
  try {
    return fs.readdir(root);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw new ConfigRefusal('SECRET_FILE_INVALID', 'the secrets directory cannot be listed');
  }
}

/**
 * The one reader of a secret's bytes: only a name this process declares start-required.
 * Any other name, another process's included, is SECRET_NOT_IN_ZONE before any file is opened.
 */
export function readDeclaredSecret(root: string, entry: ProcessEntry, name: string, fs: SecretsFs = nodeSecretsFs): Uint8Array {
  const d = declaredSecrets(entry).find((s) => s.name === name);
  if (d === undefined || d.policy !== 'start-required') {
    throw new ConfigRefusal('SECRET_NOT_IN_ZONE', `${entry.name} may not read secret ${name}`, { secretName: name });
  }
  try {
    return fs.read(path.join(root, name));
  } catch {
    throw new ConfigRefusal('SECRET_FILE_INVALID', `secret ${name} cannot be read`, { secretName: name });
  }
}

export function readSecretsSnapshot(root: string, entry: ProcessEntry, fs: SecretsFs = nodeSecretsFs): SecretsSnapshot {
  const names = listSecretsDir(root, fs);
  const stats = new Map<string, SecretStat>();
  const contents = new Map<string, Uint8Array>();
  for (const d of declaredSecrets(entry)) {
    if (d.policy !== 'start-required' && d.policy !== 'checked-if-present') continue;
    if (!names.includes(d.name)) continue;
    const file = path.join(root, d.name);
    let st: SecretStat;
    try {
      st = fs.lstat(file);
    } catch {
      throw new ConfigRefusal('SECRET_FILE_INVALID', `secret ${d.name} cannot be read`, { secretName: d.name });
    }
    stats.set(d.name, st);
    if (d.policy !== 'start-required' || !st.isFile || st.isSymbolicLink || (st.mode & 0o777) !== 0o400) continue;
    if (st.size < 1 || st.size > SECRET_MAX_BYTES) continue;
    contents.set(d.name, readDeclaredSecret(root, entry, d.name, fs));
  }
  return { names, stats, contents };
}

/** The configuration file's text; it must be an absolute path to a readable file. */
export function readConfigText(file: string, read: (f: string) => string = (f) => readFileSync(f, 'latin1')): string {
  if (!path.isAbsolute(file)) throw new ConfigRefusal('CONFIG_REFUSED', '--config must be an absolute path', { keyPath: '--config' });
  try {
    return read(file);
  } catch {
    throw new ConfigRefusal('CONFIG_REFUSED', `${path.basename(file)}: the configuration file cannot be read`, { file: path.basename(file) });
  }
}
