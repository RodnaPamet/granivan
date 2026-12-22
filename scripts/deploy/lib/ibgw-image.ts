// The IB Gateway image check (Step 1b0 item 1; Step 5a item 1; OD-09): the deploy pulls
// the image only by the digest deploy/ibgw/image.yaml records, and only after cosign has
// verified its keyless signature against the publisher's workflow identity recorded
// there. Pure: the cosign run is injected, so the tests plant every mismatch.
import { parse } from 'yaml';

export interface ImagePin {
  readonly image: string;
  readonly tag: string;
  readonly digest: string;
  readonly identity: string;
  readonly issuer: string;
}

export interface CosignResult {
  readonly status: number;
  readonly stdout: string;
}

/** Runs `cosign <args>` and returns its exit status and standard output. */
export type CosignRunner = (args: readonly string[]) => CosignResult;

const DIGEST = /^sha256:[0-9a-f]{64}$/;
const IMAGE = /^[a-z0-9.-]+\/[a-z0-9._/-]+$/;
const IDENTITY = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/\.github\/workflows\/[A-Za-z0-9_.-]+\.ya?ml@refs\/tags\/[A-Za-z0-9_.-]+$/;
const ISSUER = 'https://token.actions.githubusercontent.com';

export class ImageRefusedError extends Error {}

/** The pin in deploy/ibgw/image.yaml, or a refusal naming what is wrong with it. */
export function readPin(text: string): ImagePin {
  const doc = parse(text) as Record<string, unknown> | null;
  const cosign = (doc?.cosign ?? {}) as Record<string, unknown>;
  const pin = {
    image: String(doc?.image ?? ''),
    tag: String(doc?.tag ?? ''),
    digest: String(doc?.digest ?? ''),
    identity: String(cosign.certificate_identity ?? ''),
    issuer: String(cosign.certificate_oidc_issuer ?? ''),
  };
  if (!IMAGE.test(pin.image)) throw new ImageRefusedError('IBGW_IMAGE_PIN_INVALID: the image is not a registry path');
  if (!DIGEST.test(pin.digest)) throw new ImageRefusedError('IBGW_IMAGE_PIN_INVALID: the image is not pinned by a sha256 digest');
  if (!IDENTITY.test(pin.identity)) throw new ImageRefusedError("IBGW_IMAGE_PIN_INVALID: the signing identity is not a GitHub workflow at a tag");
  if (pin.issuer !== ISSUER) throw new ImageRefusedError("IBGW_IMAGE_PIN_INVALID: the OIDC issuer is not GitHub Actions'");
  return pin;
}

/** The image reference the deploy pulls: by digest, never by tag. */
export const pinnedReference = (pin: ImagePin): string => `${pin.image}@${pin.digest}`;

/** The cosign arguments: verify the keyless signature of the digest against the identity. */
export function cosignArgs(pin: ImagePin): string[] {
  return ['verify', pinnedReference(pin), '--certificate-identity', pin.identity, '--certificate-oidc-issuer', pin.issuer, '--output', 'json'];
}

/**
 * Verify the pinned image with `cosign`. Refuses when cosign fails (a signature by another
 * identity or none), when its answer is not JSON, or when a verified signature covers
 * another digest than the pin.
 */
export function verifyImage(pin: ImagePin, run: CosignRunner): void {
  const result = run(cosignArgs(pin));
  if (result.status !== 0) throw new ImageRefusedError('IBGW_IMAGE_SIGNATURE_MISMATCH: cosign did not verify the signature against the recorded identity');
  let entries: unknown;
  try {
    entries = JSON.parse(result.stdout);
  } catch {
    throw new ImageRefusedError('IBGW_IMAGE_SIGNATURE_MISMATCH: cosign answered something other than JSON');
  }
  if (!Array.isArray(entries) || entries.length === 0) throw new ImageRefusedError('IBGW_IMAGE_SIGNATURE_MISMATCH: cosign verified no signature');
  for (const entry of entries as unknown[]) {
    const digest = (((entry as Record<string, unknown>).critical as Record<string, unknown> | undefined)?.image as Record<string, unknown> | undefined)?.['docker-manifest-digest'];
    if (digest !== pin.digest) throw new ImageRefusedError('IBGW_IMAGE_DIGEST_MISMATCH: a verified signature covers another digest than the pin');
  }
}

/** Every compose reference to the gateway image must be the pinned reference. */
export function composeProblems(file: string, text: string, pin: ImagePin): string[] {
  const out: string[] = [];
  for (const [i, line] of text.split('\n').entries()) {
    const m = /^\s*image:\s*["']?([^"'\s#]+)/.exec(line);
    if (m?.[1]?.startsWith(pin.image) === true && m[1] !== pinnedReference(pin)) out.push(`${file}:${i + 1}: the gateway image is not the pinned digest`);
  }
  return out;
}
