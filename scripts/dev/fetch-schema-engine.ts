// The Prisma schema engine for the dev stack's Node image (Step 1a2), checked against the
// hashes recorded in .github/toolchain/ as the CI setup action checks them (Step 0c): the .gz
// as fetched and the binary as unzipped. Prisma ships no expected hash, so nothing else may
// download it (npm ci runs with --ignore-scripts, and PRISMA_SCHEMA_ENGINE_BINARY names the
// file written here). Node built-ins only: it runs before npm ci.
//
//   node scripts/dev/fetch-schema-engine.ts <toolchain dir> <output file>
import { createHash } from 'node:crypto';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

const [toolchain, out] = process.argv.slice(2);
if (toolchain === undefined || out === undefined) throw new Error('usage: fetch-schema-engine.ts <toolchain dir> <output file>');
const target = process.arch === 'arm64' ? 'linux-arm64-openssl-3.0.x' : 'debian-openssl-3.0.x';
const commit = readFileSync(path.join(toolchain, 'prisma-engines.commit'), 'utf8').trim();
const hashes = new Map(
  readFileSync(path.join(toolchain, 'prisma-schema-engine.sha256'), 'utf8')
    .split('\n')
    .filter((l) => /^[0-9a-f]{64} {2}\S+$/.test(l))
    .map((l) => [l.slice(66), l.slice(0, 64)] as const),
);
const want = (name: string): string => {
  const h = hashes.get(`${target}/${name}`);
  if (h === undefined) throw new Error(`no sha256 recorded for ${target}/${name}`);
  return h;
};
const sha256 = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

const res = await fetch(`https://binaries.prisma.sh/all_commits/${commit}/${target}/schema-engine.gz`);
if (!res.ok) throw new Error(`schema-engine.gz: HTTP ${String(res.status)}`);
const gz = new Uint8Array(await res.arrayBuffer());
if (sha256(gz) !== want('schema-engine.gz')) throw new Error('schema-engine.gz: sha256 mismatch');
const bin = gunzipSync(gz);
if (sha256(bin) !== want('schema-engine')) throw new Error('schema-engine: sha256 mismatch');
writeFileSync(out, bin);
chmodSync(out, 0o555);
