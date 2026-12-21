// The IB Gateway image check (Step 1b0 item 1): the pin, the cosign verification and the
// compose reference, each with a planted mismatch. Nothing here runs cosign or reaches a
// registry (G49): the runner is a stub that answers as cosign does.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ImageRefusedError, composeProblems, cosignArgs, readPin, verifyImage, type CosignResult } from './ibgw-image.ts';

const root = resolve(import.meta.dirname, '..', '..', '..');
const PIN_TEXT = readFileSync(resolve(root, 'deploy/ibgw/image.yaml'), 'utf8');
const PIN = readPin(PIN_TEXT);
const OTHER = `sha256:${'0'.repeat(64)}`;

const answer = (digest: string): CosignResult => ({
  status: 0,
  stdout: JSON.stringify([{ critical: { identity: { 'docker-reference': PIN.image }, image: { 'docker-manifest-digest': digest }, type: 'cosign container image signature' }, optional: {} }]),
});

test('the recorded pin names the image by digest and the publisher workflow as the identity', () => {
  expect(PIN.image).toBe('ghcr.io/gnzsnz/ib-gateway');
  expect(PIN.digest).toMatch(/^sha256:[0-9a-f]{64}$/);
  expect(PIN.identity).toMatch(/^https:\/\/github\.com\/gnzsnz\/ib-gateway-docker\/\.github\/workflows\/publish\.yml@refs\/tags\//);
  expect(cosignArgs(PIN)).toEqual(['verify', `${PIN.image}@${PIN.digest}`, '--certificate-identity', PIN.identity, '--certificate-oidc-issuer', 'https://token.actions.githubusercontent.com', '--output', 'json']);
});

test('a signature cosign verifies over the pinned digest passes', () => {
  const seen: (readonly string[])[] = [];
  verifyImage(PIN, (a) => {
    seen.push(a);
    return answer(PIN.digest);
  });
  expect(seen).toHaveLength(1);
});

test.each([
  ['a signature by another identity (cosign fails)', (): CosignResult => ({ status: 1, stdout: '' }), 'IBGW_IMAGE_SIGNATURE_MISMATCH'],
  ['a verified signature over another digest', () => answer(OTHER), 'IBGW_IMAGE_DIGEST_MISMATCH'],
  ['no signature at all', (): CosignResult => ({ status: 0, stdout: '[]' }), 'IBGW_IMAGE_SIGNATURE_MISMATCH'],
  ['an answer that is not JSON', (): CosignResult => ({ status: 0, stdout: 'Verification OK' }), 'IBGW_IMAGE_SIGNATURE_MISMATCH'],
])('a planted %s is refused', (_n, run, code) => {
  expect(() => verifyImage(PIN, run)).toThrow(ImageRefusedError);
  expect(() => verifyImage(PIN, run)).toThrow(code);
});

test.each([
  ['a tag in place of the digest', PIN_TEXT.replace(PIN.digest, 'latest'), 'not pinned by a sha256 digest'],
  ['another signing identity form', PIN_TEXT.replace('/.github/workflows/publish.yml@refs/tags/', '/.github/workflows/publish.yml@refs/heads/'), 'not a GitHub workflow at a tag'],
  ['another OIDC issuer', PIN_TEXT.replace('https://token.actions.githubusercontent.com', 'https://accounts.google.com'), 'not GitHub Actions'],
])('a pin with %s is refused', (_n, text, problem) => {
  expect(() => readPin(text)).toThrow(problem);
});

test('the paper compose file runs the pinned digest, and a planted tag reference is reported', () => {
  const compose = readFileSync(resolve(root, 'deploy/compose.paper.yml'), 'utf8');
  expect(composeProblems('deploy/compose.paper.yml', compose, PIN)).toEqual([]);
  const planted = compose.replace(`${PIN.image}@${PIN.digest}`, `${PIN.image}:latest`);
  expect(composeProblems('deploy/compose.paper.yml', planted, PIN)).toHaveLength(1);
  const otherDigest = compose.replace(PIN.digest, OTHER);
  expect(composeProblems('deploy/compose.paper.yml', otherDigest, PIN)).toHaveLength(1);
});
