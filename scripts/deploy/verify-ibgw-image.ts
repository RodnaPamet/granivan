// Usage: node scripts/deploy/verify-ibgw-image.ts [--pin deploy/ibgw/image.yaml] [--compose deploy/compose.paper.yml]
// Step 1b0 item 1: refuses (exit 1, one line) unless the compose file runs the gateway image
// by the digest deploy/ibgw/image.yaml pins, and cosign verifies that digest's keyless
// signature against the recorded publisher identity. Run by `make paper-up` before
// `docker compose up`; it needs cosign on the PATH (deploy/README.md). Never run in CI.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ImageRefusedError, composeProblems, readPin, verifyImage, type CosignRunner } from './lib/ibgw-image.ts';

const args = process.argv.slice(2);
const flag = (name: string, fallback: string): string => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] !== undefined ? (args[i + 1] as string) : fallback;
};
const root = resolve(import.meta.dirname, '..', '..');
const pinFile = resolve(root, flag('--pin', 'deploy/ibgw/image.yaml'));
const composeFile = resolve(root, flag('--compose', 'deploy/compose.paper.yml'));

const cosign: CosignRunner = (a) => {
  const r = spawnSync('cosign', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return { status: r.status ?? 1, stdout: r.stdout ?? '' };
};

try {
  const pin = readPin(readFileSync(pinFile, 'utf8'));
  const problems = composeProblems(composeFile, readFileSync(composeFile, 'utf8'), pin);
  if (problems.length > 0) throw new ImageRefusedError(`IBGW_IMAGE_PIN_INVALID: ${problems[0]}`);
  verifyImage(pin, cosign);
  process.stdout.write(`verified ${pin.image}@${pin.digest} (${pin.tag})\n`);
} catch (err) {
  process.stderr.write(`refused ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
}
