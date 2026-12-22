// The paper ticket key pair, made once (Step 1d item 6, G28, G41).
//
//   node deploy/keys/ticket-keys.ts --signing-key <validator-paper's secrets dir>/ticket-signing-key-paper
//       --public-key <executor-paper's secrets dir>/ticket-public-key-paper
//
// Draws a fresh Ed25519 pair and writes the private key (PKCS#8 PEM) to validator-paper's
// declared signing-key path and the public key (SPKI PEM) to executor-paper's declared
// public-key path, each mode 0400, the mode their readiness checks require. The file names
// must be the paper names the process registry declares: no live key exists in this phase.
// It never overwrites a key: when both files are there and are halves of one pair it keeps
// them; one file alone, or two that do not match, is refused for a person to resolve. It
// prints the paths it wrote and never a byte of either key. The private key never enters
// the repository, CI or a log; tests draw throwaway keys (generateKeyPairPem).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { generateKeyPairPem, keysMatch, privateKeyFromPem, publicKeyFromPem } from '../../packages/core/src/ed25519-pem.ts';
import { PROCESSES } from '../../packages/core/src/process-registry.ts';

const declared = (processName: string, kind: string): string => {
  const entry = PROCESSES[processName];
  const decl = entry?.orderPath === true ? entry.secrets.find((s) => s.kind === kind) : undefined;
  if (decl === undefined) throw new Error(`${processName} declares no ${kind}`);
  return decl.name;
};

/** The paper file names, as the registry declares them for validator-paper and executor-paper. */
export const PAPER_SIGNING_KEY = declared('validator-paper', 'signing-key');
export const PAPER_PUBLIC_KEY = declared('executor-paper', 'ticket-public-key');

/**
 * Writes a fresh pair to the two paths, or keeps a matching pair already there. Returns
 * which; throws (naming the path, never a key byte) on any other state.
 */
export function writeTicketKeyPair(signingPath: string, publicPath: string): 'written' | 'kept' {
  if (path.basename(signingPath) !== PAPER_SIGNING_KEY) throw new Error(`the signing key's file must be named ${PAPER_SIGNING_KEY}`);
  if (path.basename(publicPath) !== PAPER_PUBLIC_KEY) throw new Error(`the public key's file must be named ${PAPER_PUBLIC_KEY}`);
  const haveSigning = existsSync(signingPath);
  const havePublic = existsSync(publicPath);
  if (haveSigning && havePublic) {
    if (keysMatch(privateKeyFromPem(readFileSync(signingPath, 'utf8')), publicKeyFromPem(readFileSync(publicPath, 'utf8')))) return 'kept';
    throw new Error(`${signingPath} and ${publicPath} are not halves of one key pair; remove both to draw a new pair`);
  }
  if (haveSigning || havePublic) throw new Error(`only ${haveSigning ? signingPath : publicPath} exists; remove it to draw a new pair`);
  const pair = generateKeyPairPem();
  writeFileSync(signingPath, pair.privatePem, { mode: 0o400, flag: 'wx' });
  writeFileSync(publicPath, pair.publicPem, { mode: 0o400, flag: 'wx' });
  return 'written';
}

function main(): void {
  const { values } = parseArgs({ options: { 'signing-key': { type: 'string' }, 'public-key': { type: 'string' } }, strict: true });
  const signing = values['signing-key'];
  const pub = values['public-key'];
  if (signing === undefined || pub === undefined) throw new Error('usage: ticket-keys.ts --signing-key <path> --public-key <path>');
  const outcome = writeTicketKeyPair(signing, pub);
  process.stdout.write(`ticket-keys: ${outcome} ${signing} and ${pub}\n`);
}

if (import.meta.main) main();
