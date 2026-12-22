// `granivan hard-caps`: the host-console stub signer of the v0 entry hard caps (Step 1e item 7;
// §6.4.4; G12, G28). Step 4c renames it `granivan mandate sign`; Step 4h retires it.
//
//   granivan hard-caps keygen --private-key <path> --public-key <path>
//   granivan hard-caps sign   --private-key <path> --body <body.json> --out <signed.json>
//   granivan hard-caps verify --public-key <path> --file <signed.json>
//
// The private key lives in a file readable by the operator account only, outside every
// container mount and outside the repository; it is never read from an environment variable
// or a prompt, only from the path --private-key names. A key file with any group or other
// permission bit, or inside a git work tree, is refused (HARD_CAPS_KEY_UNSAFE) before a byte
// of it is read. Only the public half (`hard-caps-public-key-paper`, the name executor-paper's
// registry entry declares) is mounted into the Executor.
//
// `sign` checks the body against HardCapsBody and signs its content id
// (`granivan.hard-caps/1`) with Ed25519, the Step 0b suite the ticket uses
// (packages/core/src/hard-caps.ts). Every file is written exclusively: nothing is overwritten.
// Output names paths and the caps' content id, never a byte of a key.
import { existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { GranivanError, PROCESSES, canonicalJsonText, generateKeyPairPem, hardCapsId, privateKeyFromPem, publicKeyFromPem, signHardCaps, verifyHardCaps } from '@granivan/core';
import { HardCapsBody } from '@granivan/core/schemas/executor.ts';

/** The public half's file name, as executor-paper's registry entry declares it. */
export const PAPER_HARD_CAPS_PUBLIC_KEY = (() => {
  const entry = PROCESSES['executor-paper'];
  const decl = entry?.orderPath === true ? entry.secrets.find((s) => s.kind === 'hard-caps-public-key') : undefined;
  if (decl === undefined) throw new GranivanError('CONFIG_REFUSED', 'executor-paper declares no hard-caps public key');
  return decl.name;
})();

export interface Io {
  out(line: string): void;
}

const args = (detail: string): GranivanError => new GranivanError('CONSOLE_ARGS_INVALID', detail);

/** The nearest directory at or above `dir` holding a `.git` entry, or null. */
function workTreeOf(dir: string): string | null {
  let at = dir;
  for (;;) {
    if (existsSync(path.join(at, '.git'))) return at;
    const up = path.dirname(at);
    if (up === at) return null;
    at = up;
  }
}

/** Refuses a key path inside a git work tree (the file need not exist yet). */
function refuseInsideRepository(file: string): void {
  const dir = realpathSync(path.dirname(path.resolve(file)));
  const tree = workTreeOf(dir);
  if (tree !== null) throw new GranivanError('HARD_CAPS_KEY_UNSAFE', `${file} is inside the git work tree ${tree}; keep the stub signer's key outside every repository`);
}

/** Refuses a private-key file that is not a regular file or that any other account may read. */
export function refuseUnsafeKeyFile(file: string): void {
  refuseInsideRepository(file);
  let st;
  try {
    st = lstatSync(file);
  } catch {
    throw new GranivanError('HARD_CAPS_KEY_UNSAFE', `${file} cannot be read`);
  }
  if (!st.isFile()) throw new GranivanError('HARD_CAPS_KEY_UNSAFE', `${file} is not a regular file`);
  if ((st.mode & 0o077) !== 0) throw new GranivanError('HARD_CAPS_KEY_UNSAFE', `${file} has group or other permission bits (mode ${(st.mode & 0o777).toString(8)}); it must be readable by the operator only`);
}

export function writeExclusive(file: string, text: string, mode: number): void {
  try {
    writeFileSync(file, text, { mode, flag: 'wx' });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') throw args(`${file} exists; nothing is overwritten`);
    throw args(`${file} cannot be written`);
  }
}

export function keygen(privatePath: string, publicPath: string, io: Io): void {
  if (path.basename(publicPath) !== PAPER_HARD_CAPS_PUBLIC_KEY) throw args(`the public key's file must be named ${PAPER_HARD_CAPS_PUBLIC_KEY}`);
  refuseInsideRepository(privatePath);
  if (existsSync(privatePath) || existsSync(publicPath)) throw args('a key file exists; nothing is overwritten');
  const pair = generateKeyPairPem();
  writeExclusive(privatePath, pair.privatePem, 0o400);
  writeExclusive(publicPath, pair.publicPem, 0o400);
  io.out(`hard-caps keygen: wrote ${privatePath} (operator only) and ${publicPath} (mount into executor-paper)`);
}

export function sign(privatePath: string, bodyPath: string, outPath: string, io: Io): void {
  refuseUnsafeKeyFile(privatePath);
  let body: unknown;
  try {
    body = JSON.parse(readFileSync(bodyPath, 'utf8')) as unknown;
  } catch {
    throw args(`${bodyPath} is absent or not JSON`);
  }
  const parsed = HardCapsBody.safeParse(body);
  if (!parsed.success) throw new GranivanError('SCHEMA_INVALID', `${bodyPath} is not a hard-caps body (${parsed.error.issues.map((i) => i.path.join('.')).join(', ')})`);
  let key: Uint8Array;
  try {
    key = privateKeyFromPem(readFileSync(privatePath, 'utf8'));
  } catch {
    throw new GranivanError('HARD_CAPS_KEY_UNSAFE', `${privatePath} is not one Ed25519 private key`);
  }
  const signed = signHardCaps(key, parsed.data);
  writeExclusive(outPath, canonicalJsonText(signed), 0o444);
  io.out(`hard-caps sign: wrote ${outPath}, caps ${hardCapsId(parsed.data)}`);
}

export function verify(publicPath: string, filePath: string, io: Io): boolean {
  let pub: Uint8Array;
  let signed: unknown;
  try {
    pub = publicKeyFromPem(readFileSync(publicPath, 'utf8'));
    signed = JSON.parse(readFileSync(filePath, 'utf8')) as unknown;
  } catch {
    throw args('the public key or the hard-caps file is absent or unreadable');
  }
  const v = verifyHardCaps(pub, signed);
  io.out(v.ok ? `hard-caps verify: ok, caps ${hardCapsId(v.caps.body)}` : `hard-caps verify: HARD_CAPS_UNVERIFIED (${v.reason})`);
  return v.ok;
}

/** `granivan hard-caps <sub> ...`; returns the exit status. */
export function hardCapsCommand(argv: readonly string[], io: Io): number {
  const [sub, ...rest] = argv;
  const { values } = (() => {
    try {
      return parseArgs({
        args: [...rest],
        options: { 'private-key': { type: 'string' }, 'public-key': { type: 'string' }, body: { type: 'string' }, out: { type: 'string' }, file: { type: 'string' } },
        strict: true,
        allowPositionals: false,
      });
    } catch {
      throw args('unknown or malformed option');
    }
  })();
  const need = (k: keyof typeof values): string => {
    const v = values[k];
    if (typeof v !== 'string' || v === '') throw args(`--${k} is required`);
    return v;
  };
  switch (sub) {
    case 'keygen':
      keygen(need('private-key'), need('public-key'), io);
      return 0;
    case 'sign':
      sign(need('private-key'), need('body'), need('out'), io);
      return 0;
    case 'verify':
      return verify(need('public-key'), need('file'), io) ? 0 : 1;
    default:
      throw args('usage: granivan hard-caps keygen|sign|verify');
  }
}
